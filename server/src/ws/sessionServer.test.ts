import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { WebSocket } from 'ws';
import { createApp } from '../app.js';
import type { ServerWsEvent, SessionConfig } from '../domain/protocol.js';
import type { CoachProvider } from '../providers/coach.js';
import type { SttSession } from '../providers/stt.js';
import type { TelegramClient } from '../providers/telegram.js';
import { attachSessionWebSocketServer, type SessionWsHandle } from './sessionServer.js';

interface BufferedSocket {
  ws: WebSocket;
  backlog: ServerWsEvent[];
}

function openSocket(url: string, origin?: string): Promise<BufferedSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, origin ? { headers: { Origin: origin } } : undefined);
    const backlog: ServerWsEvent[] = [];
    ws.on('message', (raw) => {
      backlog.push(JSON.parse(raw.toString()) as ServerWsEvent);
    });
    ws.once('open', () => resolve({ ws, backlog }));
    ws.once('error', (err) => reject(err));
  });
}

function collectUntil(
  sock: BufferedSocket,
  predicate: (events: ServerWsEvent[]) => boolean,
  timeoutMs = 3000,
): Promise<ServerWsEvent[]> {
  return new Promise((resolve, reject) => {
    const events: ServerWsEvent[] = sock.backlog.splice(0, sock.backlog.length);
    if (predicate(events)) {
      resolve(events);
      return;
    }

    const timer = setTimeout(() => {
      sock.ws.off('message', onMsg);
      reject(new Error(`Timed out collecting WS events; received: ${events.map((e) => e.type).join(', ')}`));
    }, timeoutMs);

    const onMsg = (raw: WebSocket.RawData) => {
      const parsed = JSON.parse(raw.toString()) as ServerWsEvent;
      sock.backlog.pop();
      events.push(parsed);
      if (predicate(events)) {
        clearTimeout(timer);
        sock.ws.off('message', onMsg);
        resolve(events);
      }
    };
    sock.ws.on('message', onMsg);
  });
}

describe('/ws/session streaming, security & Telegram integration', () => {
  let server: http.Server;
  let wsHandle: SessionWsHandle;
  let wsUrl: string;

  before(async () => {
    process.env.NODE_ENV = 'test';
    const { app, config, phrasebookStore } = createApp({
      corsAllowedOrigins: new Set(['http://localhost:5173']),
    });

    const testCoach: CoachProvider = {
      providerName: 'minimax',
      async streamTurn(_utterance, _history, cfg: SessionConfig, callbacks) {
        callbacks.onFirstToken?.();
        if (cfg.mode === 'conference') {
          callbacks.onConferenceDelta('Moving inference to edge dropped latency.', 'edge inference');
          return;
        }
        if (cfg.mode === 'bridge') {
          callbacks.onBridgeAlert('Discussing BLE packet bottlenecks.', [
            'How are you handling packet drops?',
            'Could you clarify the retry window?',
          ]);
          return;
        }
        callbacks.onGloss('Asking about memory and latency tradeoffs.');
        callbacks.onSuggestion(1, 'What was the toughest memory bottleneck?');
        callbacks.onSuggestion(2, 'How did delta updates affect battery?');
        callbacks.onSuggestion(3, 'Could we run that on the emulator today?');
      },
      async generateTakeaways() {
        return {
          bullets: ['Edge inference reduced latency below 180ms.'],
          questions: ['How do you benchmark power draw on device?'],
        };
      },
      async generateSessionBriefing() {
        return {
          title: 'BLE Tradeoffs Meetup',
          summary: ['Discussed BLE memory limits and delta streaming.'],
          contacts: [{ name: 'Alex Chen', roleOrCompany: 'CTO @ WearSync', contact: 'alex@wearsync.io' }],
          actionItems: ['Share memory profiling trace'],
          keyTerms: ['BLE', 'Delta compression'],
          followUpDraft: 'Great chatting today, Alex—sending the memory trace shortly.',
        };
      },
    };

    const testSttFactory = (
      _cfg: unknown,
      _lang: unknown,
      callbacks: { onTelemetry?: (b: number, r: number) => void },
    ): SttSession => ({
      providerName: 'deepgram',
      pushPcm(chunk) {
        callbacks.onTelemetry?.(chunk.byteLength, 0.12);
      },
      flush: () => undefined,
      updateLanguage: () => undefined,
      close: () => undefined,
    });

    const testTelegram: TelegramClient = {
      isConfigured: () => true,
      async getStatus() {
        return { configured: true, botUsername: 'ParleyTestBot' };
      },
      async sendCard() {
        return { messageId: 77, sentAt: new Date().toISOString() };
      },
      async findStartChat() {
        return null;
      },
      async sendTextTo() {
        return { messageId: 78 };
      },
      async syncCommands() {
        return {
          cues: ['Cue synced from Telegram'],
          customContext: 'Hackathon Demo Stage',
          phrasesAdded: ['Thanks for clarifying!'],
          processedCount: 3,
          ignoredCount: 0,
        };
      },
    };

    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    wsHandle = attachSessionWebSocketServer(server, config, {
      coachProvider: testCoach,
      sttFactory: testSttFactory,
      telegramClient: testTelegram,
      phrasebookStore,
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind WS test server');
    wsUrl = `ws://127.0.0.1:${addr.port}/ws/session`;
  });

  after(async () => {
    await wsHandle.closeAll();
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('rejects disallowed Origin on WebSocket upgrade', async () => {
    await assert.rejects(() => openSocket(wsUrl, 'https://evil.example'));
  });

  it('streams conversation suggestions, accepts binary PCM telemetry, and syncs/sends Telegram', async () => {
    const sock = await openSocket(wsUrl, 'http://localhost:5173');
    try {
      const initial = await collectUntil(sock, (evts) => evts.some((e) => e.type === 'session_ready'));
      assert.equal(initial[0]?.type, 'session_ready');

      const pcm = Buffer.alloc(3200);
      pcm.writeInt16LE(1200, 0);
      const telemetryWait = collectUntil(sock, (evts) => evts.some((e) => e.type === 'mic_telemetry'));
      sock.ws.send(pcm);
      const telemetryEvts = await telemetryWait;
      assert.ok(telemetryEvts.some((e) => e.type === 'mic_telemetry' && e.bytes === 3200));

      const turnWait = collectUntil(sock, (evts) => evts.some((e) => e.type === 'latency_metrics'));
      sock.ws.send(
        JSON.stringify({
          type: 'submit_utterance',
          text: 'We are testing BLE memory tradeoffs today.',
        }),
      );
      const evts = await turnWait;
      assert.ok(evts.some((e) => e.type === 'coach_gloss'));
      assert.equal(evts.filter((e) => e.type === 'coach_suggestion').length, 3);

      const syncWait = collectUntil(sock, (evts) => evts.some((e) => e.type === 'telegram_synced'));
      sock.ws.send(JSON.stringify({ type: 'telegram_sync' }));
      const syncEvts = await syncWait;
      const synced = syncEvts.find((e) => e.type === 'telegram_synced');
      assert.ok(synced && synced.type === 'telegram_synced');
      assert.deepEqual(synced.config.presenterCues, ['Cue synced from Telegram']);

      const sentWait = collectUntil(sock, (evts) => evts.some((e) => e.type === 'telegram_sent'));
      sock.ws.send(
        JSON.stringify({
          type: 'telegram_send',
          card: { kind: 'phrase', phrase: 'Could we run that on the emulator today?' },
        }),
      );
      const sentEvts = await sentWait;
      assert.ok(sentEvts.some((e) => e.type === 'telegram_sent' && e.messageId === 77));

      const briefingWait = collectUntil(
        sock,
        (evts) => evts.some((e) => e.type === 'briefing_ready') && evts.some((e) => e.type === 'telegram_sent'),
      );
      sock.ws.send(JSON.stringify({ type: 'telegram_send_briefing' }));
      const briefingEvts = await briefingWait;
      const readyEvt = briefingEvts.find((e) => e.type === 'briefing_ready');
      assert.ok(readyEvt && readyEvt.type === 'briefing_ready');
      assert.equal(readyEvt.telegramSent, true);
      assert.equal(readyEvt.briefing.contacts[0]?.name, 'Alex Chen');
    } finally {
      sock.ws.close();
    }
  });
});
