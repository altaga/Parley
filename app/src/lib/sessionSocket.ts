import type { AppMode, CefrLevel, LangCode, MicSource, ScenarioId } from '../domain/catalog';
import { resolveApiBaseUrl } from './api';
import { clearAuthToken, getAuthToken } from './authSession';

/** Server close code for a missing/invalid/expired token. */
const WS_CLOSE_UNAUTHORIZED = 4401;

export type ReplyStyle = 'words' | 'phrases';

export interface SessionConfigPayload {
  mode: AppMode;
  scenario: ScenarioId;
  level: CefrLevel;
  nativeLang: LangCode;
  targetLang: LangCode;
  customContext: string;
  phoneticAid: boolean;
  replyStyle: ReplyStyle;
  presenterCues: string[];
  activeCueIndex: number;
  micSource: MicSource;
}

export interface TelegramSyncResultPayload {
  cues?: string[];
  clearCues?: boolean;
  customContext?: string;
  scenario?: ScenarioId;
  level?: CefrLevel;
  phrasesAdded: string[];
  processedCount: number;
  ignoredCount: number;
}

export interface ExtractedContact {
  name: string;
  roleOrCompany?: string;
  contact?: string;
}

export interface SessionBriefing {
  title: string;
  summary: string[];
  contacts: ExtractedContact[];
  actionItems: string[];
  keyTerms: string[];
  followUpDraft?: string;
}

export type ServerStreamEvent =
  | {
      type: 'session_ready';
      providers: { stt: string; llm: string; telegram: string };
      config: SessionConfigPayload;
    }
  | { type: 'transcript_interim'; text: string; speaker: 'other' | 'self'; ts: number }
  | { type: 'transcript_final'; text: string; speaker: 'other' | 'self'; ts: number }
  | { type: 'coach_start'; turnId: number }
  | { type: 'coach_gloss'; turnId: number; gloss: string }
  | { type: 'coach_suggestion'; turnId: number; index: 1 | 2 | 3; text: string }
  | { type: 'coach_done'; turnId: number }
  | { type: 'conference_delta'; turnId: number; translated: string; keyTerms?: string }
  | { type: 'conference_takeaways'; bullets: string[]; questions: string[] }
  | { type: 'bridge_alert'; turnId: number; note: string; suggestions: string[] }
  | { type: 'telegram_sent'; kind: string; messageId: number }
  | { type: 'briefing_ready'; briefing: SessionBriefing; telegramSent: boolean; messageId?: number }
  | { type: 'telegram_synced'; result: TelegramSyncResultPayload; config: SessionConfigPayload }
  | { type: 'latency_metrics'; turnId: number; sttMs: number; firstTokenMs: number; totalMs: number }
  | { type: 'mic_telemetry'; bytes: number; rms: number }
  | { type: 'error'; message: string }
  | { type: 'pong'; ts: number };

export function resolveWsUrl(): string {
  const configured = resolveApiBaseUrl();
  if (configured) {
    const parsed = new URL(configured);
    const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProto}//${parsed.host}/ws/session`;
  }
  const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${window.location.host}/ws/session`;
}

export class SessionSocketClient {
  private ws: WebSocket | null = null;
  private closedByUser = false;
  private reconnectDelayMs = 600;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingJsonQueue: string[] = [];

  constructor(
    private readonly onEvent: (event: ServerStreamEvent) => void,
    private readonly onStatus: (connected: boolean) => void,
    /** Called when the server rejects the token; reconnecting stops until a new login. */
    private readonly onUnauthorized: () => void = () => undefined,
  ) {}

  connect(): void {
    this.closedByUser = false;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const ws = new WebSocket(resolveWsUrl());
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      // The token travels in the first frame, never in the URL (no proxy/access-log leaks).
      const token = getAuthToken();
      if (token) ws.send(JSON.stringify({ type: 'auth', token }));
      this.reconnectDelayMs = 600;
      this.onStatus(true);
      while (this.pendingJsonQueue.length > 0 && ws.readyState === WebSocket.OPEN) {
        const next = this.pendingJsonQueue.shift();
        if (next) ws.send(next);
      }
    };

    ws.onmessage = (evt) => {
      if (typeof evt.data !== 'string') return;
      try {
        const parsed = JSON.parse(evt.data) as ServerStreamEvent;
        this.onEvent(parsed);
      } catch {
        // Ignore malformed server frame.
      }
    };

    ws.onclose = (evt) => {
      this.ws = null;
      this.onStatus(false);
      if (evt.code === WS_CLOSE_UNAUTHORIZED) {
        this.closedByUser = true;
        clearAuthToken();
        this.onUnauthorized();
        return;
      }
      if (!this.closedByUser) {
        this.scheduleReconnect();
      }
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(5000, Math.round(this.reconnectDelayMs * 1.5));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  sendPcm(pcm: Uint8Array): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    if (this.ws.bufferedAmount > 64_000) return false;
    this.ws.send(pcm);
    return true;
  }

  sendControl(payload: Record<string, unknown>): void {
    const serialized = JSON.stringify(payload);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(serialized);
      return;
    }
    if (this.pendingJsonQueue.length < 10) {
      this.pendingJsonQueue.push(serialized);
    }
  }

  close(): void {
    this.closedByUser = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }
}
