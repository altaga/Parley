import {
  DEFAULT_SESSION_CONFIG,
  sanitizeSessionPatch,
  type ConversationTurn,
  type TelegramCardPayload,
} from '../server/src/domain/protocol.js';
import { CoachNotConfiguredError, MiniMaxCoachProvider } from '../server/src/providers/coach.js';
import { createTelegramClient, TelegramNotConfiguredError } from '../server/src/providers/telegram.js';
import { gate, json, readJson, upstreamConfig } from './_lib/guard.js';

export const maxDuration = 25;

const VALID_KINDS = new Set<TelegramCardPayload['kind']>(['phrase', 'takeaways', 'bridge', 'session_note', 'briefing']);

export async function GET(request: Request): Promise<Response> {
  const denied = gate(request, 'telegram-status', 20, 60_000);
  if (denied) return denied;

  const client = createTelegramClient(upstreamConfig());
  try {
    return json(200, await client.getStatus());
  } catch {
    return json(502, { configured: true, error: 'Upstream Telegram error' });
  }
}

export async function POST(request: Request): Promise<Response> {
  const denied = gate(request, 'telegram-op', 20, 60_000);
  if (denied) return denied;

  const body = await readJson(request, 32_000);
  const action = typeof body?.action === 'string' ? body.action : '';
  const serverCfg = upstreamConfig();
  const client = createTelegramClient(serverCfg);

  if (action === 'briefing') {
    if (!serverCfg.getProviderSecret('minimax')) {
      return json(503, { error: 'LLM service unconfigured' });
    }
    const rawHistory = Array.isArray(body?.history) ? body.history : [];
    const history: ConversationTurn[] = rawHistory.slice(-24).flatMap((t) => {
      if (!t || typeof t !== 'object') return [];
      const rec = t as Record<string, unknown>;
      const text = typeof rec.text === 'string' ? rec.text.trim().slice(0, 280) : '';
      return text ? [{ speaker: rec.speaker === 'self' ? ('self' as const) : ('other' as const), text, ts: Date.now() }] : [];
    });
    if (history.length === 0) {
      return json(400, { error: 'At least one transcript turn is required' });
    }
    const savedPhrases = Array.isArray(body?.savedPhrases)
      ? body.savedPhrases.filter((p): p is string => typeof p === 'string').map((p) => p.trim().slice(0, 160)).filter(Boolean).slice(0, 6)
      : [];
    const sessionCfg = sanitizeSessionPatch(DEFAULT_SESSION_CONFIG, body?.config as never);

    try {
      const briefing = await new MiniMaxCoachProvider(serverCfg).generateSessionBriefing(
        history,
        savedPhrases,
        sessionCfg,
        request.signal,
      );
      let telegramSent = false;
      let messageId: number | undefined;
      if (client.isConfigured()) {
        const sent = await client.sendCard({
          kind: 'briefing',
          briefing,
          scenario: sessionCfg.scenario,
          level: sessionCfg.level,
          langPair: `${sessionCfg.nativeLang.toUpperCase()}->${sessionCfg.targetLang.toUpperCase()}`,
        });
        telegramSent = true;
        messageId = sent.messageId;
      }
      return json(200, { briefing, telegramSent, ...(messageId !== undefined ? { messageId } : {}) });
    } catch (err) {
      if (err instanceof CoachNotConfiguredError) {
        return json(503, { error: 'LLM service unconfigured' });
      }
      return json(502, { error: 'Failed to generate or send session briefing' });
    }
  }

  if (!client.isConfigured()) {
    return json(503, { error: 'Telegram Bot is not configured' });
  }

  try {
    if (action === 'sync') {
      return json(200, { result: await client.syncCommands() });
    }

    if (action === 'send') {
      const card = body?.card as TelegramCardPayload | undefined;
      if (!card || typeof card !== 'object' || !VALID_KINDS.has(card.kind)) {
        return json(400, { error: 'Invalid Telegram card payload' });
      }
      return json(200, await client.sendCard(card));
    }

    return json(400, { error: 'Unsupported Telegram action' });
  } catch (err) {
    if (err instanceof TelegramNotConfiguredError) {
      return json(503, { error: err.message });
    }
    return json(502, { error: 'Telegram upstream request failed' });
  }
}
