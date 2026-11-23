import { AudioInputSource } from '@evenrealities/even_hub_sdk';
import type { G2BridgeClient } from './bridge';
import { G2_PCM_BITS_PER_SAMPLE, G2_PCM_CHANNELS, G2_PCM_SAMPLE_RATE } from './constants';

export interface G2RecordedAudio {
  pcm: Uint8Array;
  wavBytes: Uint8Array;
  wavBlob: Blob;
  durationMs: number;
}

/** Encodes raw signed 16-bit little-endian PCM bytes into a standard RIFF/WAVE file buffer. */
export function encodePcm16ToWav(
  pcm: Uint8Array,
  sampleRate = G2_PCM_SAMPLE_RATE,
  channels = G2_PCM_CHANNELS,
): Uint8Array {
  const bytesPerSample = G2_PCM_BITS_PER_SAMPLE / 8;
  const blockAlign = channels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = pcm.byteLength;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, G2_PCM_BITS_PER_SAMPLE, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  const out = new Uint8Array(buffer);
  out.set(pcm, 44);
  return out;
}

export class G2AudioRecorder {
  private chunks: Uint8Array[] = [];
  private totalBytes = 0;
  private active = false;

  get isRecording(): boolean {
    return this.active;
  }

  async start(client: G2BridgeClient, source: AudioInputSource = AudioInputSource.Glasses): Promise<boolean> {
    this.chunks = [];
    this.totalBytes = 0;
    const ok = await client.setAudioEnabled(true, source);
    this.active = ok;
    return ok;
  }

  pushChunk(pcm: Uint8Array): void {
    if (!this.active || pcm.byteLength === 0) return;
    this.chunks.push(pcm);
    this.totalBytes += pcm.byteLength;
  }

  async stop(client: G2BridgeClient): Promise<G2RecordedAudio> {
    this.active = false;
    try {
      await client.setAudioEnabled(false);
    } catch {
      // Allow callers to inspect captured audio even if stop fails.
    }

    const pcm = new Uint8Array(this.totalBytes);
    let offset = 0;
    for (const chunk of this.chunks) {
      pcm.set(chunk, offset);
      offset += chunk.byteLength;
    }
    this.chunks = [];
    this.totalBytes = 0;

    const wavBytes = encodePcm16ToWav(pcm);
    const wavBuffer = wavBytes.buffer.slice(wavBytes.byteOffset, wavBytes.byteOffset + wavBytes.byteLength) as ArrayBuffer;
    const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });
    const bytesPerSecond = G2_PCM_SAMPLE_RATE * G2_PCM_CHANNELS * (G2_PCM_BITS_PER_SAMPLE / 8);
    const durationMs = Math.round((pcm.byteLength / bytesPerSecond) * 1000);

    return { pcm, wavBytes, wavBlob, durationMs };
  }
}
