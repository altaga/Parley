import { WebSocket } from 'ws';
import type { ServerConfig } from '../config.js';
import type { LangCode } from '../domain/protocol.js';
import { safeFetch } from '../lib/safeFetch.js';

export interface SttFinalMeta {
  speakerId?: number;
  peakRms?: number;
}

export interface SttCallbacks {
  onInterim: (text: string, startedAtMs: number) => void;
  /** `speechEndedAtMs` is when the speaker stopped talking; latency metrics are measured from it. */
  onFinal: (text: string, speechEndedAtMs: number, meta?: SttFinalMeta) => void;
  onTelemetry?: (bytes: number, rms: number) => void;
  onError?: (message: string) => void;
}

export function extractDominantSpeaker(
  words?: ReadonlyArray<{ speaker?: number }>,
): number | undefined {
  if (!words || words.length === 0) return undefined;
  const counts = new Map<number, number>();
  let bestId: number | undefined;
  let bestCount = 0;
  for (const w of words) {
    if (typeof w.speaker !== 'number' || !Number.isFinite(w.speaker)) continue;
    const next = (counts.get(w.speaker) ?? 0) + 1;
    counts.set(w.speaker, next);
    if (next > bestCount) {
      bestCount = next;
      bestId = w.speaker;
    }
  }
  return bestId;
}

export interface SttSession {
  readonly providerName: string;
  pushPcm(chunk: Buffer): void;
  flush(): void;
  updateLanguage(lang: LangCode): void;
  close(): void;
}

export class SttNotConfiguredError extends Error {
  readonly code = 'STT_NOT_CONFIGURED';
  constructor(message = 'DEEPGRAM_API_KEY is not configured on the server.') {
    super(message);
    this.name = 'SttNotConfiguredError';
  }
}

/** Computes root-mean-square energy (0..1) for signed 16-bit little-endian PCM. */
export function computePcm16Rms(pcm: Buffer): number {
  const sampleCount = Math.floor(pcm.byteLength / 2);
  if (sampleCount === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const sample = pcm.readInt16LE(i * 2) / 32768;
    sumSq += sample * sample;
  }
  return Math.sqrt(sumSq / sampleCount);
}

/** Wraps raw s16le 16 kHz mono PCM into a 44-byte RIFF/WAVE Buffer. */
export function wrapPcm16AsWavBuffer(pcm: Buffer, sampleRate = 16_000, channels = 1): Buffer {
  const header = Buffer.alloc(44);
  const blockAlign = channels * 2;
  const byteRate = sampleRate * blockAlign;
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.byteLength, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.byteLength, 40);
  return Buffer.concat([header, pcm]);
}

function mapDeepgramLanguage(lang: LangCode): string {
  switch (lang) {
    case 'ja':
      return 'ja';
    case 'es':
      return 'es';
    case 'fr':
      return 'fr';
    case 'de':
      return 'de';
    default:
      return 'en';
  }
}

/**
 * Fail-closed STT session when `DEEPGRAM_API_KEY` is absent.
 * Emits raw mic telemetry if audio arrives and surfaces an explicit configuration error.
 */
export class UnconfiguredSttSession implements SttSession {
  readonly providerName = 'unconfigured';
  private notified = false;
  private lastTelemetryAt = 0;

  constructor(private readonly callbacks: SttCallbacks) {}

  pushPcm(chunk: Buffer): void {
    if (chunk.byteLength === 0) return;
    const now = Date.now();
    if (now - this.lastTelemetryAt >= 250) {
      this.lastTelemetryAt = now;
      const rms = computePcm16Rms(chunk);
      this.callbacks.onTelemetry?.(chunk.byteLength, Math.round(rms * 1000) / 1000);
    }
    if (!this.notified) {
      this.notified = true;
      this.callbacks.onError?.('Deepgram STT is not configured. Set DEEPGRAM_API_KEY in server/.env.');
    }
  }

  flush(): void {
    // No active stream to flush.
  }

  updateLanguage(_lang: LangCode): void {
    // No active stream to reopen.
  }

  close(): void {
    // No active socket to tear down.
  }
}

/**
 * Deepgram Nova-3 real-time WebSocket STT session.
 * Streams raw 16 kHz linear16 PCM directly without disk I/O.
 */
export class DeepgramSttSession implements SttSession {
  readonly providerName = 'deepgram';
  private socket: WebSocket | null = null;
  private isOpen = false;
  private closed = false;
  private pendingChunks: Buffer[] = [];
  private activeLang: LangCode;
  private utteranceStartedAt: number | null = null;
  private lastVoiceAt = 0;
  private lastTelemetryAt = 0;
  private utterancePeakRms = 0;

  constructor(
    private readonly apiKey: string,
    private readonly allowedHosts: ReadonlySet<string>,
    lang: LangCode,
    private readonly callbacks: SttCallbacks,
  ) {
    this.activeLang = lang;
    this.connect();
  }

  private connect(): void {
    if (this.closed) return;
    const host = 'api.deepgram.com';
    if (!this.allowedHosts.has(host)) {
      this.callbacks.onError?.(`Upstream host "${host}" is not in UPSTREAM_ALLOWED_HOSTS.`);
      return;
    }

    const params = new URLSearchParams({
      model: 'nova-3',
      encoding: 'linear16',
      sample_rate: '16000',
      channels: '1',
      interim_results: 'true',
      endpointing: '300',
      utterance_end_ms: '1000',
      smart_format: 'true',
      diarize: 'true',
      language: mapDeepgramLanguage(this.activeLang),
    });

    const url = `wss://${host}/v1/listen?${params.toString()}`;
    const ws = new WebSocket(url, {
      headers: { Authorization: `Token ${this.apiKey}` },
    });
    this.socket = ws;

    ws.on('open', () => {
      if (this.closed || this.socket !== ws) return;
      this.isOpen = true;
      for (const chunk of this.pendingChunks) {
        ws.send(chunk);
      }
      this.pendingChunks = [];
    });

    ws.on('message', (raw) => {
      if (this.closed || this.socket !== ws) return;
      try {
        const payload = JSON.parse(raw.toString()) as {
          type?: string;
          is_final?: boolean;
          speech_final?: boolean;
          channel?: {
            alternatives?: Array<{
              transcript?: string;
              words?: Array<{ speaker?: number }>;
            }>;
          };
        };
        if (payload.type !== 'Results') return;
        const alt = payload.channel?.alternatives?.[0];
        const transcript = alt?.transcript?.trim() ?? '';
        if (!transcript) return;
        const startedAt = this.utteranceStartedAt ?? Date.now();
        if (payload.is_final || payload.speech_final) {
          this.utteranceStartedAt = null;
          const peakRms = this.utterancePeakRms;
          this.utterancePeakRms = 0;
          const speakerId = extractDominantSpeaker(alt?.words);
          this.callbacks.onFinal(transcript, this.lastVoiceAt || startedAt, {
            ...(speakerId !== undefined ? { speakerId } : {}),
            ...(peakRms > 0 ? { peakRms: Math.round(peakRms * 1000) / 1000 } : {}),
          });
        } else {
          this.callbacks.onInterim(transcript, startedAt);
        }
      } catch {
        // Ignore malformed upstream frame.
      }
    });

    ws.on('error', () => {
      if (!this.closed && this.socket === ws) {
        this.callbacks.onError?.('Deepgram STT socket error.');
      }
    });

    ws.on('close', () => {
      if (this.socket === ws) {
        this.isOpen = false;
      }
    });
  }

  pushPcm(chunk: Buffer): void {
    if (this.closed || chunk.byteLength === 0) return;
    const now = Date.now();
    const rms = computePcm16Rms(chunk);
    if (now - this.lastTelemetryAt >= 120) {
      this.lastTelemetryAt = now;
      this.callbacks.onTelemetry?.(chunk.byteLength, Math.round(rms * 1000) / 1000);
    }
    if (rms > this.utterancePeakRms) {
      this.utterancePeakRms = rms;
    }
    if (rms > 0.02) {
      this.lastVoiceAt = now;
      if (this.utteranceStartedAt === null) this.utteranceStartedAt = now;
    }

    if (this.socket && this.isOpen && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(chunk);
    } else if (this.pendingChunks.length < 40) {
      this.pendingChunks.push(chunk);
    }
  }

  flush(): void {
    if (this.socket && this.isOpen && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'Finalize' }));
    }
  }

  updateLanguage(lang: LangCode): void {
    if (this.activeLang === lang) return;
    this.activeLang = lang;
    const prev = this.socket;
    this.socket = null;
    this.isOpen = false;
    if (prev) {
      if (prev.readyState === WebSocket.OPEN) prev.close();
      else prev.terminate();
    }
    this.connect();
  }

  close(): void {
    this.closed = true;
    const ws = this.socket;
    this.socket = null;
    this.isOpen = false;
    if (!ws) return;
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'CloseStream' }));
      } catch {
        // Ignore close-time write errors.
      }
      ws.close();
    } else if (ws.readyState === WebSocket.CONNECTING) {
      ws.terminate();
    }
  }
}

export interface TimedUtterance {
  start: number;
  end: number;
  text: string;
  speaker?: number;
}

/**
 * Transcribes a pre-recorded audio buffer (16 kHz WAV/PCM/audio) via Deepgram Nova-3 REST.
 * Throws `SttNotConfiguredError` when `DEEPGRAM_API_KEY` is missing.
 */
export async function transcribeAudioBuffer(
  audio: ArrayBuffer | Buffer,
  contentType: string,
  lang: LangCode,
  config: ServerConfig,
): Promise<TimedUtterance[]> {
  const apiKey = config.getProviderSecret('deepgram');
  if (!apiKey) {
    throw new SttNotConfiguredError();
  }

  const params = new URLSearchParams({
    model: 'nova-3',
    language: mapDeepgramLanguage(lang),
    smart_format: 'true',
    utterances: 'true',
    diarize: 'true',
  });
  const body = Buffer.isBuffer(audio)
    ? audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.byteLength) as ArrayBuffer
    : audio;

  const response = await safeFetch(`https://api.deepgram.com/v1/listen?${params.toString()}`, {
    method: 'POST',
    allowedHosts: config.upstreamAllowedHosts,
    timeoutMs: 25_000,
    headers: {
      Authorization: `Token ${apiKey}`,
      'Content-Type': contentType || 'audio/wav',
    },
    body,
  });

  if (!response.ok) {
    throw new Error(`Deepgram transcription failed (${response.status})`);
  }

  const data = (await response.json()) as {
    results?: {
      utterances?: Array<{
        start: number;
        end: number;
        transcript: string;
        speaker?: number;
      }>;
      channels?: Array<{ alternatives?: Array<{ transcript?: string }> }>;
    };
  };

  const utterances = (data.results?.utterances ?? [])
    .filter((u) => u.transcript?.trim())
    .map((u) => ({
      start: u.start,
      end: u.end,
      text: u.transcript.trim().slice(0, 1200),
      ...(typeof u.speaker === 'number' ? { speaker: u.speaker } : {}),
    }));

  if (utterances.length > 0) return utterances;

  const fallbackText = data.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ?? '';
  if (!fallbackText) return [];
  return [{ start: 0, end: 0, text: fallbackText.slice(0, 1200) }];
}

export function createSttSession(
  config: ServerConfig,
  lang: LangCode,
  callbacks: SttCallbacks,
): SttSession {
  const key = config.getProviderSecret('deepgram');
  if (key) {
    return new DeepgramSttSession(key, config.upstreamAllowedHosts, lang, callbacks);
  }
  return new UnconfiguredSttSession(callbacks);
}
