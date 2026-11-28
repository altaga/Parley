import { SpeakerSeparator } from '../../../server/src/lib/speakerSeparator';
import { DEFAULT_PRESENTER_CUES } from '../domain/catalog';
import { encodePcm16ToWav } from '../g2/audio';
import { G2_PCM_SAMPLE_RATE } from '../g2/constants';
import { resolveApiBaseUrl } from './api';
import { authHeaders, clearAuthToken, getAuthToken } from './authSession';
import { getTelegramLink, setTelegramLink } from './telegramLink';
import type { ServerStreamEvent, SessionConfigPayload, TelegramSyncResultPayload } from './sessionSocket';

/**
 * Session transport over the Vercel BFF (`/api/stt`, `/api/coach`, `/api/takeaways`,
 * `/api/telegram`), for the packaged `.ehpk` where no WebSocket server exists.
 *
 * It mirrors `server/src/ws/sessionServer.ts`: G2 PCM is cut into utterances with a simple
 * energy VAD, transcribed by Deepgram (pre-recorded), and each partner line runs one MiniMax
 * coach turn streamed as NDJSON. It emits the same `ServerStreamEvent`s as the WebSocket, so
 * the controller and HUD do not change. Differences: no interim transcripts, and a reply
 * starts after the speaker pauses (~1.2 s) instead of word by word.
 */
export interface SessionTransport {
  connect(): void;
  close(): void;
  sendPcm(pcm: Uint8Array): boolean;
  sendControl(payload: Record<string, unknown>): void;
}

interface Turn {
  speaker: 'self' | 'other';
  text: string;
  ts: number;
}

const BYTES_PER_MS = (G2_PCM_SAMPLE_RATE * 2) / 1000;
/** int16 RMS above this counts as speech (~0.012 full scale, same as the web emulator). */
const SPEECH_RMS = 400;
const END_OF_SPEECH_SILENCE_MS = 1200;
const MAX_UTTERANCE_MS = 9000;
const MIN_UTTERANCE_MS = 500;
const MAX_HISTORY_TURNS = 10;
const MAX_PENDING_BYTES = BYTES_PER_MS * 12_000;

const DEFAULT_CONFIG: SessionConfigPayload = {
  mode: 'conversation',
  scenario: 'networking',
  level: 'B1',
  nativeLang: 'en',
  targetLang: 'ja',
  customContext: '',
  phoneticAid: true,
  replyStyle: 'phrases',
  presenterCues: [...DEFAULT_PRESENTER_CUES],
  activeCueIndex: 0,
  micSource: 'glasses',
};

function rmsInt16(pcm: Uint8Array): number {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const n = Math.floor(pcm.byteLength / 2);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    const v = view.getInt16(i * 2, true);
    sum += v * v;
  }
  return Math.sqrt(sum / n);
}

class UnauthorizedError extends Error {}

export class RestSessionClient implements SessionTransport {
  private open = false;
  private config: SessionConfigPayload = { ...DEFAULT_CONFIG, presenterCues: [...DEFAULT_CONFIG.presenterCues] };
  private providers = { stt: 'checking', llm: 'checking', telegram: 'checking' };
  private history: Turn[] = [];
  private readonly separator = new SpeakerSeparator();
  private turnId = 0;
  private activeAbort: AbortController | null = null;
  private generation = 0;
  private conferenceQueue: Promise<unknown> = Promise.resolve();
  private sttQueue: Promise<unknown> = Promise.resolve();
  private chunks: Uint8Array[] = [];
  private bufferedBytes = 0;
  private hadSpeech = false;
  private silenceMs = 0;

  constructor(
    private readonly onEvent: (event: ServerStreamEvent) => void,
    private readonly onStatus: (connected: boolean) => void,
    private readonly onUnauthorized: () => void = () => undefined,
  ) {}

  connect(): void {
    if (this.open) return;
    void this.probe();
  }

  private async probe(): Promise<void> {
    try {
      const res = await fetch(`${resolveApiBaseUrl()}/api/health`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = (await res.json()) as { providers?: { stt: string; llm: string; telegram: string } };
        if (data.providers) this.providers = data.providers;
      }
    } catch {
      // Report the real state: not connected. The controller shows "reconnecting".
      this.onStatus(false);
      return;
    }
    if (!getAuthToken()) {
      this.onUnauthorized();
      return;
    }
    this.open = true;
    this.onStatus(true);
    this.emitReady();
  }

  close(): void {
    this.open = false;
    this.generation += 1;
    this.activeAbort?.abort();
    this.resetBuffer();
  }

  private emit(event: ServerStreamEvent): void {
    if (this.open) this.onEvent(event);
  }

  private emitReady(): void {
    this.emit({ type: 'session_ready', providers: { ...this.providers }, config: { ...this.config } });
  }

  private fail(err: unknown, fallback: string): void {
    if (err instanceof UnauthorizedError) {
      this.open = false;
      clearAuthToken();
      this.onStatus(false);
      this.onUnauthorized();
      return;
    }
    this.emit({ type: 'error', message: err instanceof Error && err.message ? err.message : fallback });
  }

  private async post(path: string, body: BodyInit, contentType: string, signal?: AbortSignal): Promise<Response> {
    const res = await fetch(`${resolveApiBaseUrl()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': contentType, 'X-Requested-With': 'parley-g2-app', ...authHeaders() },
      body,
      signal: signal ?? AbortSignal.timeout(30_000),
    });
    if (res.status === 401) throw new UnauthorizedError('Unauthorized');
    if (res.status === 409) {
      // Viewer's Telegram link expired: forget it; the next phone tap re-links.
      setTelegramLink('');
      throw new Error('Telegram link expired. Tap Send Session Briefing to reconnect.');
    }
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try {
        const data = (await res.json()) as { error?: unknown };
        if (typeof data.error === 'string' && data.error) message = data.error;
      } catch {
        // keep status text
      }
      throw new Error(message);
    }
    return res;
  }

  private postJson(path: string, payload: unknown, signal?: AbortSignal): Promise<Response> {
    return this.post(path, JSON.stringify(payload), 'application/json', signal);
  }

  // ---------- audio: energy VAD -> WAV utterances -> Deepgram ----------

  sendPcm(pcm: Uint8Array): boolean {
    if (!this.open) return false;
    const ms = pcm.byteLength / BYTES_PER_MS;
    const speaking = rmsInt16(pcm) >= SPEECH_RMS;
    this.emit({ type: 'mic_telemetry', bytes: pcm.byteLength, rms: Math.round(rmsInt16(pcm)) / 32768 });

    if (!this.hadSpeech && !speaking) return true; // drop leading silence
    if (this.bufferedBytes + pcm.byteLength > MAX_PENDING_BYTES) this.flushUtterance();
    this.chunks.push(pcm.slice());
    this.bufferedBytes += pcm.byteLength;
    if (speaking) {
      this.hadSpeech = true;
      this.silenceMs = 0;
    } else {
      this.silenceMs += ms;
    }
    const bufferedMs = this.bufferedBytes / BYTES_PER_MS;
    if ((this.hadSpeech && this.silenceMs >= END_OF_SPEECH_SILENCE_MS) || bufferedMs >= MAX_UTTERANCE_MS) {
      this.flushUtterance();
    }
    return true;
  }

  private resetBuffer(): void {
    this.chunks = [];
    this.bufferedBytes = 0;
    this.hadSpeech = false;
    this.silenceMs = 0;
  }

  private flushUtterance(): void {
    const total = this.bufferedBytes;
    const chunks = this.chunks;
    const hadSpeech = this.hadSpeech;
    this.resetBuffer();
    if (!hadSpeech || total / BYTES_PER_MS < MIN_UTTERANCE_MS) return;
    const pcm = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      pcm.set(c, offset);
      offset += c.byteLength;
    }
    const startedAtMs = Date.now();
    const generation = this.generation;
    // Serialize STT so transcripts and coach turns keep speaking order.
    this.sttQueue = this.sttQueue.then(() => this.transcribe(pcm, startedAtMs, generation));
  }

  private async transcribe(pcm: Uint8Array, startedAtMs: number, generation: number): Promise<void> {
    if (generation !== this.generation || !this.open) return;
    try {
      const wav = encodePcm16ToWav(pcm);
      const res = await this.post(
        `/api/stt?lang=${encodeURIComponent(this.config.targetLang)}`,
        new Blob([wav.slice().buffer as ArrayBuffer], { type: 'audio/wav' }),
        'audio/wav',
      );
      const data = (await res.json()) as { utterances?: Array<{ text?: string; speaker?: number }> };
      if (generation !== this.generation) return;
      for (const u of data.utterances ?? []) {
        const text = typeof u.text === 'string' ? u.text.trim().slice(0, 280) : '';
        if (!text) continue;
        const { speaker } = this.separator.classify(text, { speakerId: u.speaker });
        this.emit({ type: 'transcript_final', text, speaker, ts: Date.now() });
        this.runCoachTurn(text, startedAtMs, speaker);
      }
    } catch (err) {
      this.fail(err, 'Speech transcription failed.');
    }
  }

  // ---------- coach turns (mirrors sessionServer runCoachTurn/startTurn) ----------

  private runCoachTurn(text: string, startedAtMs: number, speaker: 'self' | 'other'): void {
    this.history.push({ speaker, text, ts: Date.now() });
    if (this.history.length > MAX_HISTORY_TURNS) this.history = this.history.slice(-MAX_HISTORY_TURNS);
    if (speaker === 'self' && this.config.mode === 'conversation') return;
    if (this.config.mode === 'conference') {
      const generation = this.generation;
      this.conferenceQueue = this.conferenceQueue.then(() =>
        generation === this.generation && this.open ? this.startTurn(text, startedAtMs, []) : undefined,
      );
      return;
    }
    void this.startTurn(text, startedAtMs, this.history);
  }

  private async startTurn(utterance: string, startedAtMs: number, history: Turn[]): Promise<void> {
    this.activeAbort?.abort();
    const abort = new AbortController();
    this.activeAbort = abort;
    this.turnId += 1;
    const turnId = this.turnId;
    const sttMs = Math.max(0, Date.now() - startedAtMs);
    let firstTokenMs = sttMs;
    this.emit({ type: 'coach_start', turnId });

    // Manual deadline (AbortSignal.any is missing on older iOS WebViews).
    const deadline = setTimeout(() => abort.abort(), 45_000);
    try {
      const res = await this.postJson(
        '/api/coach',
        { utterance, config: this.config, history: history.slice(-6) },
        abort.signal,
      );
      if (!res.body) throw new Error('Coach response stream failed.');
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffered = '';
      let firstSeen = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffered += decoder.decode(value, { stream: true });
        let nl = buffered.indexOf('\n');
        while (nl >= 0) {
          const line = buffered.slice(0, nl).trim();
          buffered = buffered.slice(nl + 1);
          nl = buffered.indexOf('\n');
          if (!line || abort.signal.aborted) continue;
          let evt: Record<string, unknown>;
          try {
            evt = JSON.parse(line) as Record<string, unknown>;
          } catch {
            continue;
          }
          if (!firstSeen && evt.type !== 'start') {
            firstSeen = true;
            firstTokenMs = Math.max(sttMs, Date.now() - startedAtMs);
          }
          this.handleCoachEvent(turnId, evt);
          if (evt.type === 'error') return;
        }
      }
      if (abort.signal.aborted) return;
      this.emit({ type: 'coach_done', turnId });
      this.emit({
        type: 'latency_metrics',
        turnId,
        sttMs,
        firstTokenMs,
        totalMs: Math.max(firstTokenMs, Date.now() - startedAtMs),
      });
    } catch (err) {
      if (!abort.signal.aborted) this.fail(err, 'Coach response stream failed.');
    } finally {
      clearTimeout(deadline);
    }
  }

  private handleCoachEvent(turnId: number, evt: Record<string, unknown>): void {
    switch (evt.type) {
      case 'gloss':
        if (typeof evt.gloss === 'string') this.emit({ type: 'coach_gloss', turnId, gloss: evt.gloss });
        return;
      case 'suggestion': {
        const index = evt.index;
        if ((index === 1 || index === 2 || index === 3) && typeof evt.text === 'string') {
          this.separator.recordShownSuggestions([evt.text]);
          this.emit({ type: 'coach_suggestion', turnId, index, text: evt.text });
        }
        return;
      }
      case 'conference':
        if (typeof evt.translated === 'string') {
          this.emit({
            type: 'conference_delta',
            turnId,
            translated: evt.translated,
            ...(typeof evt.keyTerms === 'string' ? { keyTerms: evt.keyTerms } : {}),
          });
        }
        return;
      case 'bridge': {
        const suggestions = Array.isArray(evt.suggestions)
          ? evt.suggestions.filter((s): s is string => typeof s === 'string')
          : [];
        this.separator.recordShownSuggestions(suggestions);
        this.emit({ type: 'bridge_alert', turnId, note: typeof evt.note === 'string' ? evt.note : '', suggestions });
        return;
      }
      case 'error':
        this.emit({ type: 'error', message: typeof evt.message === 'string' ? evt.message : 'Coach response stream failed.' });
        return;
      default:
    }
  }

  // ---------- control messages (mirrors sessionServer switch) ----------

  sendControl(payload: Record<string, unknown>): void {
    if (!this.open) return;
    switch (payload.type) {
      case 'ping':
        this.emit({ type: 'pong', ts: Date.now() });
        return;
      case 'configure':
        if (payload.config && typeof payload.config === 'object') {
          this.config = { ...this.config, ...(payload.config as Partial<SessionConfigPayload>) };
        }
        this.emitReady();
        return;
      case 'clear_history':
        this.history = [];
        this.separator.reset();
        this.generation += 1;
        this.activeAbort?.abort();
        this.resetBuffer();
        return;
      case 'submit_utterance': {
        const text = typeof payload.text === 'string' ? payload.text.trim().slice(0, 280) : '';
        if (!text) {
          this.emit({ type: 'error', message: 'Utterance text cannot be empty.' });
          return;
        }
        const speaker = payload.speaker === 'self' ? 'self' : 'other';
        const ts = Date.now();
        this.emit({ type: 'transcript_final', text, speaker, ts });
        this.runCoachTurn(text, ts, speaker);
        return;
      }
      case 'request_rescue':
        this.requestRescue(typeof payload.promptHint === 'string' ? payload.promptHint.trim() : '');
        return;
      case 'request_takeaways':
        void this.requestTakeaways();
        return;
      case 'telegram_send':
        void this.telegramSend(payload.card);
        return;
      case 'telegram_send_briefing':
        void this.telegramBriefing();
        return;
      case 'telegram_sync':
        void this.telegramSync();
        return;
      default:
        this.emit({ type: 'error', message: 'Unsupported control message type.' });
    }
  }

  private requestRescue(promptHint: string): void {
    if (this.config.mode === 'bridge') {
      const lastOther = promptHint || [...this.history].reverse().find((h) => h.speaker === 'other')?.text || '';
      if (!lastOther) {
        this.emit({ type: 'error', message: 'Nothing to translate yet — listen first.' });
        return;
      }
      void this.startTurn(lastOther.slice(0, 280), Date.now(), this.history);
      return;
    }
    const hint =
      promptHint.slice(0, 280) ||
      this.history.at(-1)?.text ||
      'No recent speech captured. Need a polite universal bridge phrase and a clarifying follow-up.';
    if (this.config.mode === 'presenter') {
      void this.startTurn(hint, Date.now(), this.history);
      return;
    }
    const prompt = [
      'Explicit rescue requested by wearer.',
      'Give two equally strong usable next lines with different angles.',
      'Never invent wearer facts, plans, opinions, numbers, or commitments.',
      `Recent speech: ${hint}`,
    ].join(' ');
    void this.startTurn(prompt, Date.now(), this.history);
  }

  private async requestTakeaways(): Promise<void> {
    try {
      const res = await this.postJson('/api/takeaways', { history: this.history, config: this.config });
      const data = (await res.json()) as { bullets?: string[]; questions?: string[] };
      this.emit({ type: 'conference_takeaways', bullets: data.bullets ?? [], questions: data.questions ?? [] });
    } catch (err) {
      this.fail(err, 'Failed to generate conference takeaways.');
    }
  }

  private async telegramSend(card: unknown): Promise<void> {
    if (!card || typeof card !== 'object') {
      this.emit({ type: 'error', message: 'Invalid Telegram card payload.' });
      return;
    }
    try {
      const res = await this.postJson('/api/telegram', { action: 'send', card, ...this.linkField() });
      const data = (await res.json()) as { messageId?: number };
      this.emit({
        type: 'telegram_sent',
        kind: String((card as { kind?: unknown }).kind ?? 'card'),
        messageId: typeof data.messageId === 'number' ? data.messageId : 0,
      });
    } catch (err) {
      this.fail(err, 'Failed to send card to Telegram.');
    }
  }

  private async telegramBriefing(): Promise<void> {
    try {
      const res = await this.postJson('/api/telegram', {
        action: 'briefing',
        history: this.history,
        savedPhrases: [],
        config: this.config,
        ...this.linkField(),
      });
      const data = (await res.json()) as {
        briefing: Extract<ServerStreamEvent, { type: 'briefing_ready' }>['briefing'];
        telegramSent?: boolean;
        messageId?: number;
      };
      this.emit({
        type: 'briefing_ready',
        briefing: data.briefing,
        telegramSent: Boolean(data.telegramSent),
        ...(typeof data.messageId === 'number' ? { messageId: data.messageId } : {}),
      });
      if (data.telegramSent && typeof data.messageId === 'number') {
        this.emit({ type: 'telegram_sent', kind: 'briefing', messageId: data.messageId });
      }
    } catch (err) {
      this.fail(err, 'Failed to extract or send session briefing.');
    }
  }

  /** Send to the viewer's linked chat when present (else the server uses the owner chat). */
  private linkField(): { link?: string } {
    const { link } = getTelegramLink();
    return link ? { link } : {};
  }

  private async telegramSync(): Promise<void> {
    try {
      const res = await this.postJson('/api/telegram', { action: 'sync' });
      const { result } = (await res.json()) as { result: TelegramSyncResultPayload };
      const patch: Partial<SessionConfigPayload> = {};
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
      this.config = { ...this.config, ...patch };
      this.emit({ type: 'telegram_synced', result, config: { ...this.config } });
    } catch (err) {
      this.fail(err, 'Failed to sync commands from Telegram.');
    }
  }
}
