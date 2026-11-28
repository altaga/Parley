import {
  DEFAULT_SESSION_CONFIG,
  sanitizeSessionPatch,
  type ConversationTurn,
  type TelegramCardPayload,
} from '../server/src/domain/protocol.js';
import { CoachNotConfiguredError, MiniMaxCoachProvider } from '../server/src/providers/coach.js';
import { createTelegramClient, LINK_NONCE_RE, TelegramNotConfiguredError } from '../server/src/providers/telegram.js';
import { gate, json, readJson, signChatLink, upstreamConfig, verifyChatLink, preflight } from './_lib/guard.js';

export const OPTIONS = preflight;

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

/**
 * POST /api/telegram?op=link  { nonce }  — viewer pairing. The page opened
 * `t.me/<bot>?start=<nonce>`; once that private chat pressed Start we return a signed link
 * (`chatId.exp.sig`) the client sends back as `link` so summaries go to the viewer's own chat.
 * Polled every few seconds, hence its own rate-limit bucket.
 */
async function linkViewerChat(body: Record<string, unknown> | null): Promise<Response> {
  const nonce = typeof body?.nonce === 'string' ? body.nonce : '';
  if (!LINK_NONCE_RE.test(nonce)) return json(400, { error: 'Invalid link code' });
  const client = createTelegramClient(upstreamConfig());
  try {
    const found = await client.findStartChat(nonce);
    if (!found) return json(200, { linked: false });
    const link = signChatLink(found.chatId);
    if (!link) return json(503, { error: 'Service unavailable' });
    await client.sendTextTo(
      found.chatId,
      '✅ <b>Parley connected</b>\nYour session summaries will arrive in this chat.',
    );
    return json(200, { linked: true, link, name: found.name });
  } catch (err) {
    if (err instanceof TelegramNotConfiguredError) return json(503, { error: 'Telegram Bot is not configured' });
    return json(502, { error: 'Telegram upstream request failed' });
  }
}

export async function POST(request: Request): Promise<Response> {
  const isLink = new URL(request.url).searchParams.get('op') === 'link';
  const denied = gate(request, isLink ? 'telegram-link' : 'telegram-op', isLink ? 45 : 20, 60_000);
  if (denied) return denied;

  const body = await readJson(request, 48_000);
  if (isLink) return linkViewerChat(body);

  const action = typeof body?.action === 'string' ? body.action : '';
  const serverCfg = upstreamConfig();
  const client = createTelegramClient(serverCfg);
  // Viewer's own chat when they linked Telegram; otherwise the owner chat (TELEGRAM_CHAT_ID).
  const hasLink = typeof body?.link === 'string' && body.link.length > 0;
  const viewerChat = hasLink ? verifyChatLink(body?.link) : null;
  if (hasLink && !viewerChat) return json(409, { error: 'Telegram link expired. Connect again.', relink: true });
  const toChat = viewerChat ?? undefined;
  const canSend = Boolean(toChat) || client.isConfigured();

  if (action === 'briefing') {
    if (!serverCfg.getProviderSecret('minimax')) {
      return json(503, { error: 'LLM service unconfigured' });
    }
    const rawHistory = Array.isArray(body?.history) ? body.history : [];
    const history: ConversationTurn[] = rawHistory.slice(-48).flatMap((t) => {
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
      if (canSend) {
        const sent = await client.sendCard(
          {
          kind: 'briefing',
          mode: sessionCfg.mode,
          briefing,
          scenario: sessionCfg.scenario,
          langPair: `${sessionCfg.targetLang.toUpperCase()}->${sessionCfg.nativeLang.toUpperCase()}`,
          },
          toChat,
        );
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

  if (!canSend) {
    return json(503, { error: 'Telegram Bot is not configured' });
  }

  try {
    if (action === 'sync') {
      if (!client.isConfigured()) return json(503, { error: 'Telegram Bot is not configured' });
      return json(200, { result: await client.syncCommands() });
    }

    if (action === 'send') {
      const card = body?.card as TelegramCardPayload | undefined;
      if (!card || typeof card !== 'object' || !VALID_KINDS.has(card.kind)) {
        return json(400, { error: 'Invalid Telegram card payload' });
      }
      return json(200, await client.sendCard(card, toChat));
    }

    return json(400, { error: 'Unsupported Telegram action' });
  } catch (err) {
    if (err instanceof TelegramNotConfiguredError) {
      return json(503, { error: err.message });
    }
    return json(502, { error: 'Telegram upstream request failed' });
  }
}
