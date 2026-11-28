import { MiniMaxCoachProvider } from '../server/src/providers/coach.js';
import { DEFAULT_SESSION_CONFIG, sanitizeSessionPatch, type ConversationTurn } from '../server/src/domain/protocol.js';
import { corsHeaders, gate, json, readJson, upstreamConfig, preflight } from './_lib/guard.js';

export const OPTIONS = preflight;

export const maxDuration = 30;

function cleanHistory(raw: unknown): ConversationTurn[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(-6).flatMap((t) => {
    if (!t || typeof t !== 'object') return [];
    const { speaker, text } = t as { speaker?: unknown; text?: unknown };
    if (typeof text !== 'string' || !text.trim()) return [];
    return [{ speaker: speaker === 'self' ? ('self' as const) : ('other' as const), text: text.trim().slice(0, 280), ts: Date.now() }];
  });
}

/** Streams NDJSON events: start, gloss, suggestion, conference, bridge, done | error. */
export async function POST(request: Request): Promise<Response> {
  const denied = gate(request, 'coach', 40, 60_000);
  if (denied) return denied;

  const body = await readJson(request);
  const utterance = typeof body?.utterance === 'string' ? body.utterance.trim().slice(0, 600) : '';
  if (!body || !utterance) return json(400, { error: 'Invalid request' });

  const config = sanitizeSessionPatch(DEFAULT_SESSION_CONFIG, body.config as never);
  const serverConfig = upstreamConfig();
  if (!serverConfig.getProviderSecret('minimax')) return json(503, { error: 'Service unavailable' });
  const provider = new MiniMaxCoachProvider(serverConfig);

  const history = config.mode === 'conference' ? [] : cleanHistory(body.history);

  const encoder = new TextEncoder();
  const startedAt = Date.now();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: Record<string, unknown>) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      let firstTokenMs = 0;
      try {
        send({ type: 'start' });
        await provider.streamTurn(
          utterance,
          history,
          config,
          {
            onFirstToken: () => {
              firstTokenMs = Date.now() - startedAt;
            },
            onGloss: (gloss) => send({ type: 'gloss', gloss }),
            onSuggestion: (index, text) => send({ type: 'suggestion', index, text }),
            onConferenceDelta: (translated, keyTerms) => send({ type: 'conference', translated, keyTerms }),
            onBridgeAlert: (note, suggestions) => send({ type: 'bridge', note, suggestions }),
          },
          request.signal,
        );
        send({ type: 'done', firstTokenMs, totalMs: Date.now() - startedAt });
      } catch {
        send({ type: 'error', message: 'Coach stream failed.' });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      ...corsHeaders(),
    },
  });
}
