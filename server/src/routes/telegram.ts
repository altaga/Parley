import express, { Router, type NextFunction, type Request, type Response } from 'express';
import type { TelegramCardPayload } from '../domain/protocol.js';
import { requireAllowedFields } from '../middleware/pipeline.js';
import { TelegramNotConfiguredError, type TelegramClient } from '../providers/telegram.js';
import type { PhrasebookStore } from './phrasebook.js';

const VALID_CARD_KINDS = new Set<TelegramCardPayload['kind']>(['phrase', 'takeaways', 'bridge', 'session_note']);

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

export function createTelegramRouter(telegramClient: TelegramClient, phrasebookStore?: PhrasebookStore): Router {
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
          error: 'Field "kind" must be one of: phrase, takeaways, bridge, session_note.',
          requestId: res.locals.requestId,
        });
        return;
      }

      const cleanList = (val: unknown): string[] | undefined =>
        Array.isArray(val)
          ? val.filter((v): v is string => typeof v === 'string').map((v) => v.trim().slice(0, 200)).filter(Boolean).slice(0, 6)
          : undefined;

      const card: TelegramCardPayload = {
        kind,
        phrase: typeof body.phrase === 'string' ? body.phrase.trim().slice(0, 200) : undefined,
        gloss: typeof body.gloss === 'string' ? body.gloss.trim().slice(0, 200) : undefined,
        bullets: cleanList(body.bullets),
        questions: cleanList(body.questions),
        note: typeof body.note === 'string' ? body.note.trim().slice(0, 200) : undefined,
        suggestions: cleanList(body.suggestions),
        scenario: typeof body.scenario === 'string' ? body.scenario.trim().slice(0, 32) : undefined,
        level: typeof body.level === 'string' ? body.level.trim().slice(0, 8) : undefined,
        langPair: typeof body.langPair === 'string' ? body.langPair.trim().slice(0, 20) : undefined,
      };

      const hasContent =
        Boolean(card.phrase || card.gloss || card.note) ||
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
