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
  sendCard(card: TelegramCardPayload): Promise<{ messageId: number; sentAt: string }>;
  syncCommands(): Promise<TelegramCueSyncResult>;
}

export type FetchLike = (target: string | URL, options: SafeFetchOptions) => Promise<globalThis.Response>;

interface TelegramUpdate {
  update_id?: number;
  message?: {
    chat?: { id?: number | string };
    text?: string;
  };
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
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
    const lines = [`<b>Parley · Bridge Rescue</b>${badge}`];
    if (card.note?.trim()) lines.push(`<i>Nuance:</i> ${escapeHtml(card.note.trim())}`);
    for (const sug of (card.suggestions ?? []).slice(0, 4)) {
      if (sug.trim()) lines.push(`→ ${escapeHtml(sug.trim())}`);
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
            ? 'Parley · Rescue Summary'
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

    async sendCard(card: TelegramCardPayload): Promise<{ messageId: number; sentAt: string }> {
      const { token, chatId } = requireCredentials();
      const html = formatTelegramCardHtml(card);
      const result = await callBotApi<{ message_id: number; date?: number }>(token, 'sendMessage', {
        chat_id: chatId,
        text: html,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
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
