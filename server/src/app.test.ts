import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from './app.js';
import { isRestrictedIp, safeFetch, SsrfBlockedError } from './lib/safeFetch.js';

describe('parley-server security and endpoints', () => {
  let server: http.Server;
  let baseUrl: string;

  before(async () => {
    process.env.NODE_ENV = 'test';
    const { app } = createApp({
      corsAllowedOrigins: new Set(['http://localhost:5173']),
      rateLimitMax: 50,
      rateLimitWindowMs: 60_000,
      getProviderSecret: () => '',
      getTelegramChatId: () => '',
      sttProvider: 'unconfigured',
      llmProvider: 'unconfigured',
      telegramProvider: 'unconfigured',
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (!addr || typeof addr === 'string') {
          throw new Error('Failed to bind test server');
        }
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('serves GET /health with hardening headers, provider states, and no x-powered-by', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.ok(res.headers.get('ratelimit-policy'));
    assert.ok(res.headers.get('ratelimit'));

    const body = (await res.json()) as {
      ok: boolean;
      service: string;
      status: string;
      providers: { stt: string; llm: string; telegram: string };
    };
    assert.equal(body.ok, true);
    assert.equal(body.service, 'parley-server');
    assert.equal(body.status, 'ready');
    assert.equal(body.providers.stt, 'unconfigured');
    assert.equal(body.providers.llm, 'unconfigured');
    assert.equal(body.providers.telegram, 'unconfigured');
  });

  it('allows allowlisted CORS origin with Vary: Origin and rejects unknown origins', async () => {
    const okRes = await fetch(`${baseUrl}/health`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    assert.match(okRes.headers.get('vary') ?? '', /Origin/i);

    const blockedRes = await fetch(`${baseUrl}/api/phrasebook`, {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ phrase: 'Hello' }),
    });
    assert.equal(blockedRes.status, 403);
    assert.equal(blockedRes.headers.get('access-control-allow-origin'), null);
  });

  it('rejects Sec-Fetch-Site: cross-site on mutating routes without allowlisted Origin', async () => {
    const res = await fetch(`${baseUrl}/api/phrasebook`, {
      method: 'POST',
      headers: {
        'Sec-Fetch-Site': 'cross-site',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ phrase: 'Hello' }),
    });
    assert.equal(res.status, 403);
  });

  it('validates BOPLA allowlist and supports CRUD on /api/phrasebook', async () => {
    const badRes = await fetch(`${baseUrl}/api/phrasebook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phrase: 'Sounds great!', admin: true }),
    });
    assert.equal(badRes.status, 400);

    const createRes = await fetch(`${baseUrl}/api/phrasebook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phrase: 'Could you elaborate on the memory limits?',
        gloss: 'Ask for technical depth',
        mode: 'conversation',
        scenario: 'technical',
        level: 'B1',
        lang: 'en',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { ok: boolean; item: { id: string } };
    assert.equal(created.ok, true);

    const listRes = await fetch(`${baseUrl}/api/phrasebook`);
    assert.equal(listRes.status, 200);
    const listed = (await listRes.json()) as { ok: boolean; items: Array<{ id: string }> };
    assert.ok(listed.items.some((i) => i.id === created.item.id));

    const delRes = await fetch(`${baseUrl}/api/phrasebook/${created.item.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
  });

  it('fails closed on unconfigured /api/stt and /api/telegram/* routes without leaking stacks', async () => {
    const badMimeRes = await fetch(`${baseUrl}/api/stt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"test":1}',
    });
    assert.equal(badMimeRes.status, 415);

    const wavBytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]);
    const sttRes = await fetch(`${baseUrl}/api/stt?lang=en`, {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      body: wavBytes,
    });
    assert.equal(sttRes.status, 503);

    const tgStatus = await fetch(`${baseUrl}/api/telegram/status`);
    assert.equal(tgStatus.status, 200);
    const tgBody = (await tgStatus.json()) as { configured: boolean };
    assert.equal(tgBody.configured, false);

    const tgSend = await fetch(`${baseUrl}/api/telegram/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'phrase', phrase: 'Hi' }),
    });
    assert.equal(tgSend.status, 503);

    const malformedRes = await fetch(`${baseUrl}/api/phrasebook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(malformedRes.status, 400);
    const text = await malformedRes.text();
    assert.doesNotMatch(text, /SyntaxError|at\s+\w+\s*\(/);
  });

  it('enforces rate limiting with 429 and Retry-After', async () => {
    const { app: tightApp } = createApp({
      corsAllowedOrigins: new Set(['http://localhost:5173']),
      rateLimitMax: 2,
      rateLimitWindowMs: 60_000,
    });
    const tightServer = await new Promise<http.Server>((resolve) => {
      const s = tightApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const addr = tightServer.address();
      if (!addr || typeof addr === 'string') throw new Error('No address');
      const url = `http://127.0.0.1:${addr.port}/health`;

      const r1 = await fetch(url);
      const r2 = await fetch(url);
      const r3 = await fetch(url);

      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(r3.status, 429);
      assert.ok(r3.headers.get('retry-after'));
    } finally {
      await new Promise<void>((resolve, reject) => {
        tightServer.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
});

describe('safeFetch SSRF protection', () => {
  const allowedHosts = new Set(['api.minimax.io', '169.254.169.254', '127.0.0.1', '::1']);

  it('identifies restricted IP ranges accurately', () => {
    assert.equal(isRestrictedIp('169.254.169.254'), true);
    assert.equal(isRestrictedIp('127.0.0.1'), true);
    assert.equal(isRestrictedIp('10.0.0.1'), true);
    assert.equal(isRestrictedIp('172.16.5.4'), true);
    assert.equal(isRestrictedIp('192.168.1.10'), true);
    assert.equal(isRestrictedIp('::1'), true);
    assert.equal(isRestrictedIp('fe80::1'), true);
    assert.equal(isRestrictedIp('::ffff:169.254.169.254'), true);
    assert.equal(isRestrictedIp('8.8.8.8'), false);
  });

  it('blocks non-allowlisted hosts, metadata IPs, loopback IPs, and restricted DNS answers', async () => {
    await assert.rejects(() => safeFetch('https://evil.example/data', { allowedHosts }), SsrfBlockedError);

    await assert.rejects(
      () => safeFetch('http://169.254.169.254/latest/meta-data/', { allowedHosts, allowHttpForTests: true }),
      SsrfBlockedError,
    );

    await assert.rejects(
      () => safeFetch('http://127.0.0.1:8787/health', { allowedHosts, allowHttpForTests: true }),
      SsrfBlockedError,
    );

    await assert.rejects(
      () => safeFetch('http://[::1]/', { allowedHosts, allowHttpForTests: true }),
      SsrfBlockedError,
    );

    await assert.rejects(
      () =>
        safeFetch('https://api.minimax.io/v1/chat/completions', {
          allowedHosts,
          lookupFn: async () => [{ address: '10.0.0.5', family: 4 }],
        }),
      SsrfBlockedError,
    );
  });
});
