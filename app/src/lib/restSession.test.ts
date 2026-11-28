import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { clearAuthToken, setAuthToken } from './authSession';
import { RestSessionClient } from './restSession';
import type { ServerStreamEvent } from './sessionSocket';

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;
const realFetch = globalThis.fetch;
const calls: Array<{ url: string; init?: RequestInit }> = [];

function installFetch(handler: Handler): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
}

const ndjson = (events: unknown[]) =>
  new Response(events.map((e) => JSON.stringify(e)).join('\n') + '\n', {
    headers: { 'Content-Type': 'application/x-ndjson' },
  });

/** 100 ms of 16 kHz int16 PCM: loud tone or silence. */
function pcmChunk(loud: boolean): Uint8Array {
  const n = 1600;
  const out = new Uint8Array(n * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < n; i += 1) view.setInt16(i * 2, loud ? Math.round(8000 * Math.sin(i / 3)) : 0, true);
  return out;
}

async function settle(ms = 30): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

describe('RestSessionClient (Vercel BFF transport)', () => {
  beforeEach(() => {
    calls.length = 0;
    setAuthToken('test.token.sig', 3600);
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    clearAuthToken();
  });

  it('cuts speech on silence, transcribes, then streams a coach turn with the WS event shapes', async () => {
    installFetch((url) => {
      if (url.endsWith('/api/health')) {
        return Response.json({ providers: { stt: 'deepgram', llm: 'minimax', telegram: 'telegram' } });
      }
      if (url.includes('/api/stt')) return Response.json({ utterances: [{ text: 'Where are you from?', speaker: 0 }] });
      if (url.endsWith('/api/coach')) {
        return ndjson([
          { type: 'start' },
          { type: 'gloss', gloss: 'Asks your origin' },
          { type: 'suggestion', index: 1, text: 'I am from Mexico.' },
          { type: 'done', firstTokenMs: 10, totalMs: 20 },
        ]);
      }
      return new Response('{}', { status: 404 });
    });

    const events: ServerStreamEvent[] = [];
    const status: boolean[] = [];
    const client = new RestSessionClient((e) => events.push(e), (s) => status.push(s));
    client.connect();
    await settle();
    assert.deepEqual(status, [true]);
    assert.equal(events[0]?.type, 'session_ready');

    for (let i = 0; i < 8; i += 1) client.sendPcm(pcmChunk(true)); // 0.8 s speech
    for (let i = 0; i < 13; i += 1) client.sendPcm(pcmChunk(false)); // 1.3 s silence -> flush
    await settle(80);

    const sttCall = calls.find((c) => c.url.includes('/api/stt'));
    assert.ok(sttCall, 'STT was called');
    assert.match(sttCall.url, /lang=ja/);
    assert.equal((sttCall.init?.headers as Record<string, string>).Authorization, 'Bearer test.token.sig');

    const types = events.map((e) => e.type).filter((t) => t !== 'mic_telemetry');
    assert.deepEqual(types, [
      'session_ready',
      'transcript_final',
      'coach_start',
      'coach_gloss',
      'coach_suggestion',
      'coach_done',
      'latency_metrics',
    ]);
  });

  it('does not send silence-only audio to STT', async () => {
    installFetch((url) =>
      url.endsWith('/api/health') ? Response.json({ providers: {} }) : new Response('{}', { status: 500 }),
    );
    const client = new RestSessionClient(() => undefined, () => undefined);
    client.connect();
    await settle();
    for (let i = 0; i < 30; i += 1) client.sendPcm(pcmChunk(false));
    await settle();
    assert.equal(calls.filter((c) => c.url.includes('/api/stt')).length, 0);
  });

  it('drops the token and asks for the code again on 401', async () => {
    installFetch((url) =>
      url.endsWith('/api/health')
        ? Response.json({ providers: {} })
        : new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }),
    );
    let unauthorized = 0;
    const client = new RestSessionClient(() => undefined, () => undefined, () => {
      unauthorized += 1;
    });
    client.connect();
    await settle();
    client.sendControl({ type: 'request_takeaways' });
    await settle();
    assert.equal(unauthorized, 1);
  });
});
