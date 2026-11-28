import { VALID_LANGS, type LangCode } from '../server/src/domain/protocol.js';
import { SttNotConfiguredError, transcribeAudioBuffer } from '../server/src/providers/stt.js';
import { gate, json, upstreamConfig, preflight } from './_lib/guard.js';

export const OPTIONS = preflight;

export const maxDuration = 30;

const MAX_BYTES = 4_200_000;

/** Pre-recorded STT for uploaded audio clips (16 kHz mono WAV). Returns timed utterances. */
export async function POST(request: Request): Promise<Response> {
  const denied = gate(request, 'stt', 40, 60_000);
  if (denied) return denied;

  const lang = (new URL(request.url).searchParams.get('lang') ?? '').trim().toLowerCase() as LangCode;
  if (!VALID_LANGS.has(lang)) return json(400, { error: 'Invalid language parameter' });

  const audio = await request.arrayBuffer();
  if (audio.byteLength < 1000 || audio.byteLength > MAX_BYTES) {
    return json(413, { error: 'Audio exceeds allowed size' });
  }

  const config = upstreamConfig();
  try {
    const utterances = await transcribeAudioBuffer(audio, 'audio/wav', lang, config);
    return json(200, { utterances });
  } catch (err) {
    if (err instanceof SttNotConfiguredError) {
      return json(503, { error: 'Speech service unconfigured' });
    }
    return json(502, { error: 'Upstream transcription failure' });
  }
}
