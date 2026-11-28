import type { ServerConfig } from '../config.js';
import {
  VALID_LEVELS,
  VALID_SCENARIOS,
  type CefrLevel,
  type ScenarioId,
  type TelegramCardPayload,
  type TelegramCueSyncResult,
} from '../domain/protocol.js';
import { safeFetch, type SafeFetchOptions } from '../lib/safeFetch.js';

export class TelegramNotConfiguredError extends Error {
  readonly code = 'TELEGRAM_NOT_CONFIGURED';
  constructor(message = 'TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID must both be configured on the server.') {
    super(message);
    this.name = 'TelegramNotConfiguredError';
  }
}

export interface TelegramStatus {
  configured: boolean;
  botUsername?: string;
}

export interface TelegramClient {
  isConfigured(): boolean;
  getStatus(): Promise<TelegramStatus>;
  /** Send to the owner chat, or to `toChatId` (a viewer who linked their Telegram). */
  sendCard(card: TelegramCardPayload, toChatId?: string): Promise<{ messageId: number; sentAt: string }>;
  syncCommands(): Promise<TelegramCueSyncResult>;
  /** Private chat that sent `/start <nonce>` to the bot, if any (deep-link pairing). */
  findStartChat(nonce: string): Promise<{ chatId: string; name: string } | null>;
  sendTextTo(chatId: string, html: string): Promise<{ messageId: number }>;
}

export type FetchLike = (target: string | URL, options: SafeFetchOptions) => Promise<globalThis.Response>;

interface TelegramUpdate {
  update_id?: number;
  message?: {
    chat?: { id?: number | string; type?: string; first_name?: string };
    text?: string;
  };
}

/** Deep-link payloads we accept: https://core.telegram.org/bots/features#deep-linking */
export const LINK_NONCE_RE = /^[A-Za-z0-9_-]{16,48}$/;

/**
 * Finds the private chat that pressed Start on `t.me/<bot>?start=<nonce>`. Only exact
 * `/start <nonce>` from a private chat matches, so a nonce cannot bind a group or channel.
 */
export function findStartUpdate(
  updates: ReadonlyArray<TelegramUpdate>,
  nonce: string,
): { chatId: string; name: string } | null {
  if (!LINK_NONCE_RE.test(nonce)) return null;
  for (let i = updates.length - 1; i >= 0; i -= 1) {
    const msg = updates[i].message;
    const text = typeof msg?.text === 'string' ? msg.text.trim() : '';
    if (text !== `/start ${nonce}`) continue;
    if (msg?.chat?.type && msg.chat.type !== 'private') continue;
    if (msg?.chat?.id === undefined) continue;
    return { chatId: String(msg.chat.id), name: (msg.chat.first_name ?? '').slice(0, 40) };
  }
  return null;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Telegram limits: CopyTextButton text is 1–256 characters; keep share links well under URL limits. */
const COPY_TEXT_MAX = 256;
const SHARE_TEXT_MAX = 900;

/**
 * Buttons under a session briefing that act on its follow-up draft: "Send follow-up" opens
 * Telegram's share sheet with the draft prefilled, so the user picks the person they met and
 * sends it; "Copy follow-up" copies the draft. Returns undefined when there is no draft.
 */
export function buildFollowUpKeyboard(
  card: TelegramCardPayload,
): { inline_keyboard: Array<Array<Record<string, unknown>>> } | undefined {
  if (card.kind !== 'briefing') return undefined;
  const draft = card.briefing?.followUpDraft?.trim();
  if (!draft) return undefined;
  const rows: Array<Array<Record<string, unknown>>> = [];
  if (draft.length <= SHARE_TEXT_MAX) {
    rows.push([{ text: 'Send follow-up', url: `https://t.me/share/url?url=${encodeURIComponent(draft)}` }]);
  }
  if (draft.length <= COPY_TEXT_MAX) {
    rows.push([{ text: 'Copy follow-up', copy_text: { text: draft } }]);
  }
  return rows.length > 0 ? { inline_keyboard: rows } : undefined;
}

export function formatTelegramCardHtml(card: TelegramCardPayload): string {
  const headerMeta = [card.scenario, card.kind === 'briefing' ? undefined : card.level, card.langPair]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => escapeHtml(v.trim()))
    .join(' · ');
  const badge = headerMeta ? ` (${headerMeta})` : '';

  if (card.kind === 'phrase') {
    const lines = [`<b>Parley · Saved Phrase</b>${badge}`];
    if (card.phrase?.trim()) lines.push(`• <code>${escapeHtml(card.phrase.trim())}</code>`);
    if (card.gloss?.trim()) lines.push(`<i>Meaning:</i> ${escapeHtml(card.gloss.trim())}`);
    return lines.join('\n');
  }

  if (card.kind === 'takeaways') {
    const lines = [`<b>Parley · Conference Takeaways</b>${badge}`];
    for (const bullet of (card.bullets ?? []).slice(0, 6)) {
      if (bullet.trim()) lines.push(`• ${escapeHtml(bullet.trim())}`);
    }
    const questions = (card.questions ?? []).filter((q) => q.trim());
    if (questions.length > 0) {
      lines.push('');
      lines.push('<b>Audience Q&amp;A Prompts:</b>');
      for (const q of questions.slice(0, 6)) {
        lines.push(`? ${escapeHtml(q.trim())}`);
      }
    }
    return lines.join('\n');
  }

  if (card.kind === 'bridge') {
    const lines = [`<b>Parley · Coach</b>${badge}`];
    if (card.note?.trim()) lines.push(`<i>Translation:</i> ${escapeHtml(card.note.trim())}`);
    for (const sug of (card.suggestions ?? []).slice(0, 4)) {
      if (sug.trim()) lines.push(`Tip: ${escapeHtml(sug.trim())}`);
    }
    return lines.join('\n');
  }

  if (card.kind === 'briefing' && card.briefing) {
    const b = card.briefing;
    const heading =
      card.mode === 'conference'
        ? 'Parley · Conference Summary'
        : card.mode === 'conversation'
          ? 'Parley · Live Chat Summary'
          : card.mode === 'bridge'
            ? 'Parley · Coach Summary'
            : 'Parley · Session Briefing';
    const lines = [`<b>${heading}</b>${badge}`, `<b>${escapeHtml(b.title)}</b>`];

    if (b.summary.length > 0) {
      lines.push('', '<b>Summary</b>');
      for (const s of b.summary.slice(0, 5)) {
        if (s.trim()) lines.push(`• ${escapeHtml(s.trim())}`);
      }
    }

    if (b.contacts.length > 0) {
      lines.push('', '<b>People, Companies &amp; Roles</b>');
      for (const c of b.contacts.slice(0, 8)) {
        const affilRaw = [c.role?.trim(), c.company?.trim()].filter(Boolean).join(' @ ') || c.roleOrCompany?.trim() || '';
        const affil = affilRaw ? ` — ${escapeHtml(affilRaw)}` : '';
        const detail = c.contact?.trim() ? ` · <code>${escapeHtml(c.contact.trim())}</code>` : '';
        lines.push(`• <b>${escapeHtml(c.name.trim())}</b>${affil}${detail}`);
      }
    }

    if ((b.highlights ?? []).length > 0) {
      lines.push('', '<b>Key Details</b>');
      for (const h of (b.highlights ?? []).slice(0, 6)) {
        if (h.trim()) lines.push(`▪ ${escapeHtml(h.trim())}`);
      }
    }

    if (b.actionItems.length > 0) {
      lines.push('', '<b>Action Items</b>');
      for (const item of b.actionItems.slice(0, 6)) {
        if (item.trim()) lines.push(`☐ ${escapeHtml(item.trim())}`);
      }
    }

    if (b.keyTerms.length > 0) {
      lines.push('', `<b>Key Terms:</b> ${b.keyTerms.slice(0, 8).map((t) => escapeHtml(t.trim())).join(' · ')}`);
    }

    if (b.followUpDraft?.trim()) {
      lines.push('', '<b>Follow-Up Draft</b>', `<code>${escapeHtml(b.followUpDraft.trim())}</code>`);
    }

    return lines.join('\n');
  }

  const lines = [`<b>Parley · Live Note</b>${badge}`];
  if (card.note?.trim()) lines.push(escapeHtml(card.note.trim()));
  if (card.phrase?.trim()) lines.push(escapeHtml(card.phrase.trim()));
  return lines.join('\n');
}

/**
 * Parses incoming Telegram messages strictly from the configured owner chat ID (`chatId`).
 * Messages from any other chat ID are rejected (counted as ignored) so untrusted callers cannot
 * inject prompts or presenter cues onto the G2 display.
 */
export function parseTelegramUpdates(
  updates: ReadonlyArray<TelegramUpdate>,
  expectedChatId: string,
): { result: TelegramCueSyncResult; maxUpdateId: number | null } {
  const cues: string[] = [];
  let clearCues = false;
  let customContext: string | undefined;
  let scenario: ScenarioId | undefined;
  let level: CefrLevel | undefined;
  const phrasesAdded: string[] = [];
  let processedCount = 0;
  let ignoredCount = 0;
  let maxUpdateId: number | null = null;

  for (const upd of updates) {
    if (typeof upd.update_id === 'number') {
      maxUpdateId = maxUpdateId === null ? upd.update_id : Math.max(maxUpdateId, upd.update_id);
    }

    const msgChatId = upd.message?.chat?.id !== undefined ? String(upd.message.chat.id).trim() : '';
    const text = typeof upd.message?.text === 'string' ? upd.message.text.trim() : '';
    if (!text) continue;

    if (!expectedChatId || msgChatId !== expectedChatId) {
      ignoredCount += 1;
      continue;
    }

    processedCount += 1;
    const match = /^\/(cue|clearcues|context|phrase|scenario|level)(?:@\w+)?(?:\s+([\s\S]+))?$/i.exec(text);
    if (!match) continue;

    const cmd = match[1].toLowerCase();
    const arg = (match[2] ?? '').replace(/[\r\n\t]+/g, ' ').trim();

    if (cmd === 'clearcues') {
      cues.length = 0;
      clearCues = true;
    } else if (cmd === 'cue' && arg) {
      cues.push(arg.slice(0, 120));
    } else if (cmd === 'context' && arg) {
      customContext = arg.slice(0, 240);
    } else if (cmd === 'phrase' && arg) {
      phrasesAdded.push(arg.slice(0, 160));
    } else if (cmd === 'scenario') {
      const candidate = arg.toLowerCase() as ScenarioId;
      if (VALID_SCENARIOS.has(candidate)) {
        scenario = candidate;
      }
    } else if (cmd === 'level') {
      const candidate = arg.toUpperCase() as CefrLevel;
      if (VALID_LEVELS.has(candidate)) {
        level = candidate;
      }
    }
  }

  const result: TelegramCueSyncResult = {
    ...(cues.length > 0 ? { cues: cues.slice(-12) } : {}),
    ...(clearCues ? { clearCues: true } : {}),
    ...(customContext !== undefined ? { customContext } : {}),
    ...(scenario !== undefined ? { scenario } : {}),
    ...(level !== undefined ? { level } : {}),
    phrasesAdded,
    processedCount,
    ignoredCount,
  };

  return { result, maxUpdateId };
}

export function createTelegramClient(config: ServerConfig, fetchFn: FetchLike = safeFetch): TelegramClient {
  let lastUpdateId = 0;

  function requireCredentials(): { token: string; chatId: string } {
    const token = config.getProviderSecret('telegram');
    const chatId = config.getTelegramChatId();
    if (!token || !chatId) {
      throw new TelegramNotConfiguredError();
    }
    return { token, chatId };
  }

  async function callBotApi<T>(token: string, method: string, body?: Record<string, unknown>): Promise<T> {
    const res = await fetchFn(`https://api.telegram.org/bot${token}/${method}`, {
      method: body ? 'POST' : 'GET',
      allowedHosts: config.upstreamAllowedHosts,
      timeoutMs: 8000,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      // Never include request URLs or tokens in error messages.
      throw new Error(`Telegram API ${method} failed (${res.status})`);
    }
    const json = (await res.json()) as { ok?: boolean; result?: T; description?: string };
    if (!json.ok || json.result === undefined) {
      throw new Error(`Telegram API ${method} rejected request`);
    }
    return json.result;
  }

  return {
    isConfigured() {
      return Boolean(config.getProviderSecret('telegram') && config.getTelegramChatId());
    },

    async getStatus(): Promise<TelegramStatus> {
      const token = config.getProviderSecret('telegram');
      const chatId = config.getTelegramChatId();
      if (!token || !chatId) {
        return { configured: false };
      }
      const me = await callBotApi<{ username?: string }>(token, 'getMe');
      return { configured: true, botUsername: me.username };
    },

    async findStartChat(nonce: string): Promise<{ chatId: string; name: string } | null> {
      const token = config.getProviderSecret('telegram');
      if (!token) throw new TelegramNotConfiguredError();
      // Negative offset reads the newest updates without confirming them for the owner's /sync,
      // and keeps Telegram's pending queue bounded.
      const updates = await callBotApi<TelegramUpdate[]>(token, 'getUpdates', {
        offset: -100,
        limit: 100,
        timeout: 0,
        allowed_updates: ['message'],
      });
      return findStartUpdate(updates, nonce);
    },

    async sendTextTo(chatId: string, html: string): Promise<{ messageId: number }> {
      const token = config.getProviderSecret('telegram');
      if (!token) throw new TelegramNotConfiguredError();
      const result = await callBotApi<{ message_id: number }>(token, 'sendMessage', {
        chat_id: chatId,
        text: html,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      });
      return { messageId: result.message_id };
    },

    async sendCard(card: TelegramCardPayload, toChatId?: string): Promise<{ messageId: number; sentAt: string }> {
      const owner = toChatId ? null : requireCredentials();
      const token = owner?.token ?? config.getProviderSecret('telegram');
      if (!token) throw new TelegramNotConfiguredError();
      const chatId = toChatId ?? owner!.chatId;
      const html = formatTelegramCardHtml(card);
      const replyMarkup = buildFollowUpKeyboard(card);
      const result = await callBotApi<{ message_id: number; date?: number }>(token, 'sendMessage', {
        chat_id: chatId,
        text: html,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
      return {
        messageId: result.message_id,
        sentAt: new Date((result.date ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
      };
    },

    async syncCommands(): Promise<TelegramCueSyncResult> {
      const { token, chatId } = requireCredentials();
      const updates = await callBotApi<TelegramUpdate[]>(token, 'getUpdates', {
        offset: lastUpdateId > 0 ? lastUpdateId + 1 : undefined,
        limit: 25,
        timeout: 0,
        allowed_updates: ['message'],
      });
      const { result, maxUpdateId } = parseTelegramUpdates(updates, chatId);
      if (maxUpdateId !== null) {
        lastUpdateId = maxUpdateId;
      }
      return result;
    },
  };
}
