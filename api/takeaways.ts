import { MiniMaxCoachProvider } from '../server/src/providers/coach.js';
import { DEFAULT_SESSION_CONFIG, sanitizeSessionPatch, type ConversationTurn } from '../server/src/domain/protocol.js';
import { gate, json, readJson, upstreamConfig, preflight } from './_lib/guard.js';

export const OPTIONS = preflight;

export const maxDuration = 30;

export async function POST(request: Request): Promise<Response> {
  const denied = gate(request, 'takeaways', 10, 60_000);
  if (denied) return denied;

  const body = await readJson(request, 32_000);
  if (!body || !Array.isArray(body.history)) return json(400, { error: 'Invalid request' });

  const history: ConversationTurn[] = body.history.slice(-30).flatMap((t) => {
    const text = (t as { text?: unknown })?.text;
    return typeof text === 'string' && text.trim()
      ? [{ speaker: 'other' as const, text: text.trim().slice(0, 280), ts: Date.now() }]
      : [];
  });
  if (history.length === 0) return json(400, { error: 'No speech transcript captured yet' });

  const serverConfig = upstreamConfig();
  if (!serverConfig.getProviderSecret('minimax')) return json(503, { error: 'Service unavailable' });

  try {
    const result = await new MiniMaxCoachProvider(serverConfig).generateTakeaways(
      history,
      sanitizeSessionPatch(DEFAULT_SESSION_CONFIG, body.config as never),
      request.signal,
    );
    return json(200, result);
  } catch {
    return json(502, { error: 'Upstream takeaways failure' });
  }
}
