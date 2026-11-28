import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type { ServerConfig } from '../config.js';
import {
  DEFAULT_PRESENTER_CUES,
  DEFAULT_SESSION_CONFIG,
  sanitizeSessionPatch,
  type ClientWsMessage,
  type ConversationTurn,
  type LangCode,
  type ServerWsEvent,
  type SessionConfig,
} from '../domain/protocol.js';
import { createCoachProvider, type CoachProvider } from '../providers/coach.js';
import { createSttSession, type SttCallbacks, type SttSession } from '../providers/stt.js';
import { createTelegramClient, type TelegramClient } from '../providers/telegram.js';
import type { PhrasebookStore } from '../routes/phrasebook.js';
import { SpeakerSeparator } from '../lib/speakerSeparator.js';
import { createAccessAuth, type AccessAuth } from '../lib/accessAuth.js';

const MAX_CONCURRENT_SOCKETS = 20;
const IDLE_TIMEOUT_MS = 300_000;
const MAX_MESSAGES_PER_SEC = 45;
const MAX_HISTORY_TURNS = 10;
/** An unauthenticated socket must present its token within this window. */
const AUTH_DEADLINE_MS = 5_000;
/** Application close code the client maps to "ask for the access code again". */
export const WS_CLOSE_UNAUTHORIZED = 4401;

function sendJson(ws: WebSocket, event: ServerWsEvent): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(event));
  }
}

function rejectUpgrade(socket: Duplex, statusCode: number, reason: string): void {
  if (!socket.destroyed) {
    socket.write(`HTTP/1.1 ${statusCode} ${reason}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  }
}

function isOriginAllowed(
  originHeader: string | undefined,
  allowedOrigins: ReadonlySet<string>,
  allowAny: boolean,
): boolean {
  // Origin is defense in depth only; non-browser clients can omit or forge it, so the
  // bearer token in the first frame is what actually authenticates the socket.
  if (!originHeader) return true;
  try {
    const origin = new URL(originHeader).origin;
    return allowAny || allowedOrigins.has(origin);
  } catch {
    return false;
  }
}

export interface SessionWsHandle {
  closeAll: () => Promise<void>;
}

export interface SessionWsDeps {
  coachProvider?: CoachProvider;
  sttFactory?: (config: ServerConfig, lang: LangCode, callbacks: SttCallbacks) => SttSession;
  telegramClient?: TelegramClient;
  phrasebookStore?: PhrasebookStore;
  accessAuth?: AccessAuth;
}

/**
 * Attaches the Zero-Trust streaming WebSocket server at `/ws/session` to an HTTP server.
 * Orchestrates Deepgram STT streaming, MiniMax-M3 coach responses, and Telegram Read/Write actions.
 */
export function attachSessionWebSocketServer(
  httpServer: http.Server,
  config: ServerConfig,
  deps?: SessionWsDeps,
): SessionWsHandle {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 64 * 1024,
  });

  const coachProvider = deps?.coachProvider ?? createCoachProvider(config);
  const sttFactory = deps?.sttFactory ?? createSttSession;
  const telegramClient = deps?.telegramClient ?? createTelegramClient(config);
  const phrasebookStore = deps?.phrasebookStore;
  const accessAuth = deps?.accessAuth ?? createAccessAuth();
  const activeSockets = new Set<WebSocket>();

  const handleUpgrade = (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    let pathname = '';
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      rejectUpgrade(socket, 400, 'Bad Request');
      return;
    }

    if (pathname !== '/ws/session') {
      rejectUpgrade(socket, 404, 'Not Found');
      return;
    }

    if (!isOriginAllowed(req.headers.origin, config.corsAllowedOrigins, config.corsAllowAnyOrigin)) {
      rejectUpgrade(socket, 403, 'Forbidden');
      return;
    }

    if (accessAuth.required && !accessAuth.configured) {
      rejectUpgrade(socket, 503, 'Service Unavailable');
      return;
    }

    if (activeSockets.size >= MAX_CONCURRENT_SOCKETS) {
      rejectUpgrade(socket, 503, 'Service Unavailable');
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  };

  httpServer.on('upgrade', handleUpgrade);

  const startSession = (ws: WebSocket) => {

    let sessionConfig: SessionConfig = { ...DEFAULT_SESSION_CONFIG };
    let history: ConversationTurn[] = [];
    const speakerSeparator = new SpeakerSeparator();
    let activeTurnId = 0;
    let activeAbort: AbortController | null = null;
    let conferenceQueue: Promise<unknown> = Promise.resolve();
    let queueGeneration = 0;
    let msgWindowCount = 0;
    let msgWindowStart = Date.now();
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        ws.close(1000, 'Idle timeout');
      }, IDLE_TIMEOUT_MS);
    };

    const runCoachTurn = (utterance: string, startedAtMs: number, speaker: 'other' | 'self') => {
      const trimmed = utterance.trim();
      if (!trimmed) return;

      history.push({ speaker, text: trimmed, ts: Date.now() });
      if (history.length > MAX_HISTORY_TURNS) {
        history = history.slice(-MAX_HISTORY_TURNS);
      }

      if (speaker === 'self' && sessionConfig.mode === 'conversation') {
        return;
      }

      if (sessionConfig.mode === 'conference') {
        const generation = queueGeneration;
        conferenceQueue = conferenceQueue.then(() =>
          generation === queueGeneration && ws.readyState === ws.OPEN
            ? startTurn(trimmed, startedAtMs, [])
            : undefined,
        );
        return;
      }

      void startTurn(trimmed, startedAtMs, history);
    };

    const startTurn = (trimmed: string, startedAtMs: number, turnHistory: ConversationTurn[]): Promise<void> => {
      activeAbort?.abort();
      const abort = new AbortController();
      activeAbort = abort;
      activeTurnId += 1;
      const turnId = activeTurnId;
      const sttDoneMs = Date.now();
      const sttMs = Math.max(0, sttDoneMs - startedAtMs);
      let firstTokenMs = sttMs;

      sendJson(ws, { type: 'coach_start', turnId });

      return coachProvider
        .streamTurn(
          trimmed,
          turnHistory,
          sessionConfig,
          {
            onFirstToken() {
              if (!abort.signal.aborted) {
                firstTokenMs = Math.max(sttMs, Date.now() - startedAtMs);
              }
            },
            onGloss(gloss) {
              if (!abort.signal.aborted) {
                sendJson(ws, { type: 'coach_gloss', turnId, gloss });
              }
            },
            onSuggestion(index, text) {
              if (!abort.signal.aborted) {
                speakerSeparator.recordShownSuggestions([text]);
                sendJson(ws, { type: 'coach_suggestion', turnId, index, text });
              }
            },
            onConferenceDelta(translated, keyTerms) {
              if (!abort.signal.aborted) {
                sendJson(ws, { type: 'conference_delta', turnId, translated, keyTerms });
              }
            },
            onBridgeAlert(note, suggestions) {
              if (!abort.signal.aborted) {
                speakerSeparator.recordShownSuggestions(suggestions);
                sendJson(ws, { type: 'bridge_alert', turnId, note, suggestions });
              }
            },
          },
          abort.signal,
        )
        .then(() => {
          if (abort.signal.aborted) return;
          const totalMs = Math.max(firstTokenMs, Date.now() - startedAtMs);
          sendJson(ws, { type: 'coach_done', turnId });
          sendJson(ws, {
            type: 'latency_metrics',
            turnId,
            sttMs,
            firstTokenMs,
            totalMs,
          });
        })
        .catch((err) => {
          if (!abort.signal.aborted) {
            const msg = err instanceof Error && err.message.includes('not configured')
              ? err.message
              : 'Coach response stream failed.';
            sendJson(ws, { type: 'error', message: msg });
          }
        });
    };

    const sttSession: SttSession = sttFactory(config, sessionConfig.targetLang, {
      onInterim(text) {
        sendJson(ws, {
          type: 'transcript_interim',
          text,
          speaker: 'other',
          ts: Date.now(),
        });
      },
      onFinal(text, startedAtMs, meta) {
        const { speaker } = speakerSeparator.classify(text, meta);
        sendJson(ws, {
          type: 'transcript_final',
          text,
          speaker,
          ts: Date.now(),
        });
        runCoachTurn(text, startedAtMs, speaker);
      },
      onTelemetry(bytes, rms) {
        sendJson(ws, { type: 'mic_telemetry', bytes, rms });
      },
      onError(message) {
        sendJson(ws, { type: 'error', message });
      },
    });

    const emitReady = () => {
      sendJson(ws, {
        type: 'session_ready',
        providers: {
          stt: sttSession.providerName,
          llm: coachProvider.providerName,
          telegram: telegramClient.isConfigured() ? 'telegram' : 'unconfigured',
        },
        config: sessionConfig,
      });
    };

    resetIdleTimer();
    queueMicrotask(emitReady);

    ws.on('message', (data, isBinary) => {
      resetIdleTimer();
      const now = Date.now();
      if (now - msgWindowStart >= 1000) {
        msgWindowStart = now;
        msgWindowCount = 0;
      }
      msgWindowCount += 1;
      if (msgWindowCount > MAX_MESSAGES_PER_SEC) {
        ws.close(1008, 'Message rate exceeded');
        return;
      }

      if (isBinary) {
        const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
        sttSession.pushPcm(chunk);
        return;
      }

      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(data.toString()) as ClientWsMessage;
      } catch {
        sendJson(ws, { type: 'error', message: 'Invalid JSON control frame.' });
        return;
      }

      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
        sendJson(ws, { type: 'error', message: 'Missing control message type.' });
        return;
      }

      switch (msg.type) {
        case 'ping':
          sendJson(ws, { type: 'pong', ts: Date.now() });
          return;

        case 'configure': {
          const prevLang = sessionConfig.targetLang;
          sessionConfig = sanitizeSessionPatch(sessionConfig, msg.config);
          if (sessionConfig.targetLang !== prevLang) {
            sttSession.updateLanguage(sessionConfig.targetLang);
          }
          emitReady();
          return;
        }

        case 'clear_history':
          history = [];
          speakerSeparator.reset();
          queueGeneration += 1;
          activeAbort?.abort();
          return;

        case 'submit_utterance': {
          const rawText = typeof msg.text === 'string' ? msg.text.trim().slice(0, 280) : '';
          if (!rawText) {
            sendJson(ws, { type: 'error', message: 'Utterance text cannot be empty.' });
            return;
          }
          const speaker = msg.speaker === 'self' ? 'self' : 'other';
          const ts = Date.now();
          sendJson(ws, { type: 'transcript_final', text: rawText, speaker, ts });
          runCoachTurn(rawText, ts, speaker);
          return;
        }

        case 'request_rescue': {
          if (sessionConfig.mode === 'bridge') {
            // Refresh Coach card for the last partner line (no duplicate history entry).
            const lastOther =
              (typeof msg.promptHint === 'string' && msg.promptHint.trim()) ||
              [...history].reverse().find((h) => h.speaker === 'other')?.text ||
              '';
            if (!lastOther) {
              sendJson(ws, { type: 'error', message: 'Nothing to translate yet — listen first.' });
              return;
            }
            void startTurn(lastOther.trim().slice(0, 280), Date.now(), history);
            return;
          }
          const hint =
            typeof msg.promptHint === 'string' && msg.promptHint.trim()
              ? msg.promptHint.trim().slice(0, 280)
              : history.at(-1)?.text ||
                'No recent speech captured. Need a polite universal bridge phrase and a clarifying follow-up.';
          if (sessionConfig.mode === 'presenter') {
            void startTurn(hint, Date.now(), history);
            return;
          }
          const prompt = [
            'Explicit rescue requested by wearer.',
            'Give two equally strong usable next lines with different angles.',
            'Never invent wearer facts, plans, opinions, numbers, or commitments.',
            `Recent speech: ${hint}`,
          ].join(' ');
          void startTurn(prompt, Date.now(), history);
          return;
        }

        case 'request_takeaways': {
          const abort = new AbortController();
          void coachProvider
            .generateTakeaways(history, sessionConfig, abort.signal)
            .then((res) => {
              sendJson(ws, {
                type: 'conference_takeaways',
                bullets: res.bullets,
                questions: res.questions,
              });
            })
            .catch((err) => {
              const message = err instanceof Error && err.message ? err.message : 'Failed to generate conference takeaways.';
              sendJson(ws, { type: 'error', message });
            });
          return;
        }

        case 'telegram_send': {
          if (!telegramClient.isConfigured()) {
            sendJson(ws, {
              type: 'error',
              message: 'Telegram Bot is not configured. Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.',
            });
            return;
          }
          if (!msg.card || typeof msg.card !== 'object') {
            sendJson(ws, { type: 'error', message: 'Invalid Telegram card payload.' });
            return;
          }
          void telegramClient
            .sendCard(msg.card)
            .then((sent) => {
              sendJson(ws, { type: 'telegram_sent', kind: msg.card.kind, messageId: sent.messageId });
            })
            .catch(() => {
              sendJson(ws, { type: 'error', message: 'Failed to send card to Telegram.' });
            });
          return;
        }

        case 'telegram_send_briefing': {
          const savedPhrases = phrasebookStore?.list().slice(0, 6).map((p) => p.phrase) ?? [];
          const abort = new AbortController();
          void coachProvider
            .generateSessionBriefing(history, savedPhrases, sessionConfig, abort.signal)
            .then(async (briefing) => {
              if (!telegramClient.isConfigured()) {
                sendJson(ws, { type: 'briefing_ready', briefing, telegramSent: false });
                sendJson(ws, {
                  type: 'error',
                  message: 'Briefing ready, but Telegram Bot is not configured.',
                });
                return;
              }
              const sent = await telegramClient.sendCard({
                kind: 'briefing',
                briefing,
                scenario: sessionConfig.scenario,
                level: sessionConfig.level,
                langPair: `${sessionConfig.nativeLang.toUpperCase()}->${sessionConfig.targetLang.toUpperCase()}`,
              });
              sendJson(ws, {
                type: 'briefing_ready',
                briefing,
                telegramSent: true,
                messageId: sent.messageId,
              });
              sendJson(ws, { type: 'telegram_sent', kind: 'briefing', messageId: sent.messageId });
            })
            .catch((err) => {
              const message =
                err instanceof Error && err.message ? err.message : 'Failed to extract or send session briefing.';
              sendJson(ws, { type: 'error', message });
            });
          return;
        }

        case 'telegram_sync': {
          if (!telegramClient.isConfigured()) {
            sendJson(ws, {
              type: 'error',
              message: 'Telegram Bot is not configured. Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.',
            });
            return;
          }
          void telegramClient
            .syncCommands()
            .then((result) => {
              const patch: Partial<SessionConfig> = {};
              if (result.clearCues) {
                patch.presenterCues = [...DEFAULT_PRESENTER_CUES];
                patch.activeCueIndex = 0;
              }
              if (result.cues && result.cues.length > 0) {
                patch.presenterCues = result.cues;
                patch.activeCueIndex = 0;
              }
              if (result.customContext !== undefined) patch.customContext = result.customContext;
              if (result.scenario) patch.scenario = result.scenario;
              if (result.level) patch.level = result.level;
              if (Object.keys(patch).length > 0) {
                sessionConfig = sanitizeSessionPatch(sessionConfig, patch);
              }
              if (phrasebookStore) {
                for (const phrase of result.phrasesAdded) {
                  phrasebookStore.add({
                    phrase,
                    gloss: 'Synced from Telegram',
                    mode: sessionConfig.mode,
                    scenario: sessionConfig.scenario,
                    level: sessionConfig.level,
                    lang: sessionConfig.targetLang,
                  });
                }
              }
              sendJson(ws, { type: 'telegram_synced', result, config: sessionConfig });
            })
            .catch(() => {
              sendJson(ws, { type: 'error', message: 'Failed to sync commands from Telegram.' });
            });
          return;
        }

        default:
          sendJson(ws, { type: 'error', message: 'Unsupported control message type.' });
      }
    });

    const cleanup = () => {
      activeSockets.delete(ws);
      if (idleTimer) clearTimeout(idleTimer);
      queueGeneration += 1;
      activeAbort?.abort();
      sttSession.close();
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);
  };

  wss.on('connection', (ws) => {
    activeSockets.add(ws);
    if (!accessAuth.required) {
      startSession(ws);
      return;
    }

    // Authenticate -> then start the session. Nothing (audio, controls, providers) runs before.
    const release = () => activeSockets.delete(ws);
    ws.once('close', release);
    const deadline = setTimeout(() => ws.close(WS_CLOSE_UNAUTHORIZED, 'Unauthorized'), AUTH_DEADLINE_MS);
    ws.once('message', (data, isBinary) => {
      clearTimeout(deadline);
      let token: unknown = null;
      if (!isBinary) {
        try {
          const parsed = JSON.parse(data.toString()) as { type?: unknown; token?: unknown };
          if (parsed.type === 'auth') token = parsed.token;
        } catch {
          token = null;
        }
      }
      if (!accessAuth.verifyToken(token)) {
        ws.close(WS_CLOSE_UNAUTHORIZED, 'Unauthorized');
        return;
      }
      ws.off('close', release);
      startSession(ws);
    });
  });

  return {
    async closeAll() {
      httpServer.off('upgrade', handleUpgrade);
      for (const ws of activeSockets) {
        ws.close(1001, 'Server shutting down');
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    },
  };
}
