import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { WebSocket } from 'ws';
import { createApp } from '../app.js';
import { attachSessionWebSocketServer, type SessionWsHandle, WS_CLOSE_UNAUTHORIZED } from '../ws/sessionServer.js';
import { createAccessAuth } from './accessAuth.js';

const CODE = 'judge-code-2026';
const SECRET = 'x'.repeat(40);
const authEnv = { NODE_ENV: 'production', PARLEY_ACCESS_CODE: CODE, PARLEY_SESSION_SECRET: SECRET };

describe('access auth (unit)', () => {
  it('is open outside production unless forced', () => {
    assert.equal(createAccessAuth({ NODE_ENV: 'development' }).required, false);
    assert.equal(createAccessAuth({ NODE_ENV: 'development', PARLEY_REQUIRE_AUTH: '1' }).required, true);
  });

  it('fails closed in production without code/secret', () => {
    const auth = createAccessAuth({ NODE_ENV: 'production' });
    assert.equal(auth.required, true);
    assert.equal(auth.configured, false);
    assert.equal(auth.verifyCode(''), false);
    assert.equal(auth.issueToken(), null);
  });

  it('issues tokens that verify, and rejects tampered or foreign ones', () => {
    const auth = createAccessAuth(authEnv);
    assert.equal(auth.verifyCode(CODE), true);
    assert.equal(auth.verifyCode('wrong-code-0000'), false);
    const issued = auth.issueToken();
    assert.ok(issued);
    assert.equal(auth.verifyToken(issued.token), true);
    assert.equal(auth.verifyToken(`${issued.token}x`), false);
    const [, nonce, sig] = issued.token.split('.');
    assert.equal(auth.verifyToken(`9999999999.${nonce}.${sig}`), false);
    const other = createAccessAuth({ ...authEnv, PARLEY_SESSION_SECRET: 'y'.repeat(40) }).issueToken();
    assert.equal(auth.verifyToken(other?.token), false);
  });
});

describe('access auth (HTTP + WebSocket)', () => {
  let server: http.Server;
  let wsHandle: SessionWsHandle;
  let baseUrl: string;
  let wsUrl: string;
  const accessAuth = createAccessAuth(authEnv);

  before(async () => {
    process.env.NODE_ENV = 'test';
    const { app, config } = createApp(
      {
        corsAllowedOrigins: new Set(),
        corsAllowAnyOrigin: true,
        rateLimitMax: 200,
        getProviderSecret: () => '',
        getTelegramChatId: () => '',
        sttProvider: 'unconfigured',
        llmProvider: 'unconfigured',
        telegramProvider: 'unconfigured',
      },
      { accessAuth },
    );
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    wsHandle = attachSessionWebSocketServer(server, config, { accessAuth });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('bind failed');
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsUrl = `ws://127.0.0.1:${addr.port}/ws/session`;
  });

  after(async () => {
    await wsHandle.closeAll();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const login = async (code: string) =>
    fetch(`${baseUrl}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://even.example' },
      body: JSON.stringify({ code }),
    });

  it('reports auth=required on /health', async () => {
    const body = (await (await fetch(`${baseUrl}/health`)).json()) as { auth?: string };
    assert.equal(body.auth, 'required');
  });

  it('rejects /api without a token and with a forged token (401)', async () => {
    assert.equal((await fetch(`${baseUrl}/api/phrasebook`)).status, 401);
    const forged = await fetch(`${baseUrl}/api/phrasebook`, { headers: { Authorization: 'Bearer 1.2.3' } });
    assert.equal(forged.status, 401);
  });

  it('rejects a wrong access code (401) and accepts the right one', async () => {
    assert.equal((await login('nope-nope-nope')).status, 401);
    const ok = await login(CODE);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('access-control-allow-credentials'), null);
    const { token } = (await ok.json()) as { token: string };
    const res = await fetch(`${baseUrl}/api/phrasebook`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200);
  });

  const waitClose = (ws: WebSocket) =>
    new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)));

  it('closes a WebSocket that sends a bad token with 4401', async () => {
    const ws = new WebSocket(wsUrl);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', token: 'bad' })));
    assert.equal(await waitClose(ws), WS_CLOSE_UNAUTHORIZED);
  });

  it('closes a WebSocket that skips auth and sends controls with 4401', async () => {
    const ws = new WebSocket(wsUrl);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'ping' })));
    assert.equal(await waitClose(ws), WS_CLOSE_UNAUTHORIZED);
  });

  it('starts the session after a valid first-frame token', async () => {
    const { token } = (await (await login(CODE)).json()) as { token: string };
    const ws = new WebSocket(wsUrl);
    const ready = new Promise<string>((resolve) =>
      ws.on('message', (data) => resolve((JSON.parse(data.toString()) as { type: string }).type)),
    );
    ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', token })));
    assert.equal(await ready, 'session_ready');
    ws.close();
  });
});
