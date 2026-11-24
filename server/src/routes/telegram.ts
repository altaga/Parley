import express, { Router, type NextFunction, type Request, type Response } from 'express';
import {
  DEFAULT_SESSION_CONFIG,
  sanitizeSessionPatch,
  type ConversationTurn,
  type SessionBriefing,
  type TelegramCardPayload,
} from '../domain/protocol.js';
import { requireAllowedFields } from '../middleware/pipeline.js';
import { CoachNotConfiguredError, type CoachProvider } from '../providers/coach.js';
import { TelegramNotConfiguredError, type TelegramClient } from '../providers/telegram.js';
import type { PhrasebookStore } from './phrasebook.js';

const VALID_CARD_KINDS = new Set<TelegramCardPayload['kind']>([
  'phrase',
  'takeaways',
  'bridge',
  'session_note',
  'briefing',
]);

function requireJson(req: Request, res: Response, next: NextFunction): void {
  const contentType = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase();
  if (contentType !== 'application/json') {
    res.status(415).json({
      ok: false,
      error: 'Unsupported Media Type. Expected application/json.',
      requestId: res.locals.requestId,
    });
    return;
  }
  next();
}

export function createTelegramRouter(
  telegramClient: TelegramClient,
  phrasebookStore?: PhrasebookStore,
  coachProvider?: CoachProvider,
): Router {
  const router = Router();

  router.get('/telegram/status', async (_req: Request, res: Response) => {
    if (!telegramClient.isConfigured()) {
      res.json({ ok: true, configured: false });
      return;
    }
    try {
      const status = await telegramClient.getStatus();
      res.json({ ok: true, ...status });
    } catch {
      res.status(502).json({
        ok: false,
        configured: true,
        error: 'Unable to reach Telegram Bot API.',
        requestId: res.locals.requestId,
      });
    }
  });

  router.post(
    '/telegram/send',
    requireJson,
    express.json({ limit: '32kb' }),
    requireAllowedFields([
      'kind',
      'phrase',
      'gloss',
      'bullets',
      'questions',
      'note',
      'suggestions',
      'briefing',
      'scenario',
      'level',
      'langPair',
    ]),
    async (req: Request, res: Response) => {
      if (!telegramClient.isConfigured()) {
        res.status(503).json({
          ok: false,
          error: 'Telegram Bot is not configured. Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.',
          requestId: res.locals.requestId,
        });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const kind = typeof body.kind === 'string' ? (body.kind as TelegramCardPayload['kind']) : undefined;
      if (!kind || !VALID_CARD_KINDS.has(kind)) {
        res.status(400).json({
          ok: false,
          error: 'Field "kind" must be one of: phrase, takeaways, bridge, session_note, briefing.',
          requestId: res.locals.requestId,
        });
        return;
      }

      const cleanList = (val: unknown): string[] | undefined =>
        Array.isArray(val)
          ? val.filter((v): v is string => typeof v === 'string').map((v) => v.trim().slice(0, 200)).filter(Boolean).slice(0, 6)
          : undefined;

      let briefing: SessionBriefing | undefined;
      if (kind === 'briefing' && body.briefing && typeof body.briefing === 'object') {
        const raw = body.briefing as Record<string, unknown>;
        const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 100) : '';
        const summary = cleanList(raw.summary) ?? [];
        const actionItems = cleanList(raw.actionItems) ?? [];
        const keyTerms = cleanList(raw.keyTerms) ?? [];
        const contacts = Array.isArray(raw.contacts)
          ? raw.contacts.slice(0, 6).flatMap((c) => {
              if (!c || typeof c !== 'object') return [];
              const r = c as Record<string, unknown>;
              const name = typeof r.name === 'string' ? r.name.trim().slice(0, 80) : '';
              if (!name) return [];
              const roleOrCompany =
                typeof r.roleOrCompany === 'string' && r.roleOrCompany.trim()
                  ? r.roleOrCompany.trim().slice(0, 100)
                  : undefined;
              const contact =
                typeof r.contact === 'string' && r.contact.trim() ? r.contact.trim().slice(0, 120) : undefined;
              return [{ name, ...(roleOrCompany ? { roleOrCompany } : {}), ...(contact ? { contact } : {}) }];
            })
          : [];
        const followUpDraft =
          typeof raw.followUpDraft === 'string' && raw.followUpDraft.trim()
            ? raw.followUpDraft.trim().slice(0, 220)
            : undefined;
        if (title || summary.length > 0) {
          briefing = {
            title: title || 'Session Briefing',
            summary,
            contacts,
            actionItems,
            keyTerms,
            ...(followUpDraft ? { followUpDraft } : {}),
          };
        }
      }

      const card: TelegramCardPayload = {
        kind,
        phrase: typeof body.phrase === 'string' ? body.phrase.trim().slice(0, 200) : undefined,
        gloss: typeof body.gloss === 'string' ? body.gloss.trim().slice(0, 200) : undefined,
        bullets: cleanList(body.bullets),
        questions: cleanList(body.questions),
        note: typeof body.note === 'string' ? body.note.trim().slice(0, 200) : undefined,
        suggestions: cleanList(body.suggestions),
        briefing,
        scenario: typeof body.scenario === 'string' ? body.scenario.trim().slice(0, 32) : undefined,
        level: typeof body.level === 'string' ? body.level.trim().slice(0, 8) : undefined,
        langPair: typeof body.langPair === 'string' ? body.langPair.trim().slice(0, 20) : undefined,
      };

      const hasContent =
        Boolean(card.phrase || card.gloss || card.note || card.briefing) ||
        Boolean(card.bullets?.length || card.questions?.length || card.suggestions?.length);
      if (!hasContent) {
        res.status(400).json({
          ok: false,
          error: 'Card payload contains no text to send.',
          requestId: res.locals.requestId,
        });
        return;
      }

      try {
        const sent = await telegramClient.sendCard(card);
        res.json({ ok: true, ...sent });
      } catch (err) {
        if (err instanceof TelegramNotConfiguredError) {
          res.status(503).json({ ok: false, error: err.message, requestId: res.locals.requestId });
          return;
        }
        res.status(502).json({
          ok: false,
          error: 'Telegram Bot send failed upstream.',
          requestId: res.locals.requestId,
        });
      }
    },
  );

  router.post(
    '/telegram/briefing',
    requireJson,
    express.json({ limit: '48kb' }),
    requireAllowedFields(['history', 'savedPhrases', 'config', 'pushToTelegram']),
    async (req: Request, res: Response) => {
      if (!coachProvider || coachProvider.providerName === 'unconfigured') {
        res.status(503).json({
          ok: false,
          error: 'MINIMAX_API_KEY is not configured on the server.',
          requestId: res.locals.requestId,
        });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const pushToTelegram = body.pushToTelegram === true;
      if (pushToTelegram && !telegramClient.isConfigured()) {
        res.status(503).json({
          ok: false,
          error: 'Telegram Bot is not configured. Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.',
          requestId: res.locals.requestId,
        });
        return;
      }

      const history: ConversationTurn[] = Array.isArray(body.history)
        ? body.history.slice(-24).flatMap((t) => {
            if (!t || typeof t !== 'object') return [];
            const rec = t as Record<string, unknown>;
            const text = typeof rec.text === 'string' ? rec.text.trim().slice(0, 280) : '';
            if (!text) return [];
            return [{ speaker: rec.speaker === 'self' ? ('self' as const) : ('other' as const), text, ts: Date.now() }];
          })
        : [];
      if (history.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'At least one transcript turn is required to extract a briefing.',
          requestId: res.locals.requestId,
        });
        return;
      }

      const savedPhrases = Array.isArray(body.savedPhrases)
        ? body.savedPhrases.filter((p): p is string => typeof p === 'string').map((p) => p.trim().slice(0, 160)).filter(Boolean).slice(0, 6)
        : (phrasebookStore?.list().slice(0, 6).map((p) => p.phrase) ?? []);
      const sessionCfg = sanitizeSessionPatch(DEFAULT_SESSION_CONFIG, body.config as never);

      try {
        const briefing = await coachProvider.generateSessionBriefing(
          history,
          savedPhrases,
          sessionCfg,
          AbortSignal.timeout(15_000),
        );

        let telegramSent = false;
        let messageId: number | undefined;
        if (telegramClient.isConfigured() && body.pushToTelegram !== false) {
          const sent = await telegramClient.sendCard({
            kind: 'briefing',
            briefing,
            scenario: sessionCfg.scenario,
            level: sessionCfg.level,
            langPair: `${sessionCfg.nativeLang.toUpperCase()}->${sessionCfg.targetLang.toUpperCase()}`,
          });
          telegramSent = true;
          messageId = sent.messageId;
        }

        res.json({ ok: true, briefing, telegramSent, ...(messageId !== undefined ? { messageId } : {}) });
      } catch (err) {
        if (err instanceof CoachNotConfiguredError || err instanceof TelegramNotConfiguredError) {
          res.status(503).json({ ok: false, error: err.message, requestId: res.locals.requestId });
          return;
        }
        res.status(502).json({
          ok: false,
          error: 'Failed to extract or deliver session briefing.',
          requestId: res.locals.requestId,
        });
      }
    },
  );

  router.post('/telegram/sync', async (_req: Request, res: Response) => {
    if (!telegramClient.isConfigured()) {
      res.status(503).json({
        ok: false,
        error: 'Telegram Bot is not configured. Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.',
        requestId: res.locals.requestId,
      });
      return;
    }

    try {
      const result = await telegramClient.syncCommands();
      if (phrasebookStore) {
        for (const phrase of result.phrasesAdded) {
          phrasebookStore.add({
            phrase,
            gloss: 'Synced from Telegram',
            mode: 'conversation',
            scenario: result.scenario ?? 'networking',
            level: result.level ?? 'B1',
            lang: 'target',
          });
        }
      }
      res.json({ ok: true, result });
    } catch (err) {
      if (err instanceof TelegramNotConfiguredError) {
        res.status(503).json({ ok: false, error: err.message, requestId: res.locals.requestId });
        return;
      }
      res.status(502).json({
        ok: false,
        error: 'Telegram Bot sync failed upstream.',
        requestId: res.locals.requestId,
      });
    }
  });

  return router;
}
