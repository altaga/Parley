import crypto from 'node:crypto';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { requireAllowedFields } from '../middleware/pipeline.js';
import type { TelegramClient } from '../providers/telegram.js';

export interface PhrasebookEntry {
  id: string;
  phrase: string;
  gloss: string;
  mode: string;
  scenario: string;
  level: string;
  lang: string;
  createdAt: string;
}

export interface PhrasebookStore {
  list(): ReadonlyArray<PhrasebookEntry>;
  add(input: Omit<PhrasebookEntry, 'id' | 'createdAt'>): PhrasebookEntry;
  remove(id: string): boolean;
}

const MAX_PHRASEBOOK_ENTRIES = 100;

export function createPhrasebookStore(): PhrasebookStore {
  const entries: PhrasebookEntry[] = [];

  return {
    list() {
      return entries;
    },
    add(input) {
      const item: PhrasebookEntry = {
        id: crypto.randomUUID(),
        phrase: input.phrase.trim().slice(0, 160),
        gloss: input.gloss.trim().slice(0, 160),
        mode: input.mode.trim().slice(0, 24) || 'conversation',
        scenario: input.scenario.trim().slice(0, 24) || 'casual',
        level: input.level.trim().slice(0, 8) || 'B1',
        lang: input.lang.trim().slice(0, 12) || 'en',
        createdAt: new Date().toISOString(),
      };
      const existingIdx = entries.findIndex(
        (e) => e.phrase.toLowerCase() === item.phrase.toLowerCase() && e.lang === item.lang,
      );
      if (existingIdx >= 0) {
        entries.splice(existingIdx, 1);
      }
      entries.unshift(item);
      if (entries.length > MAX_PHRASEBOOK_ENTRIES) {
        entries.length = MAX_PHRASEBOOK_ENTRIES;
      }
      return item;
    },
    remove(id) {
      const idx = entries.findIndex((e) => e.id === id);
      if (idx < 0) return false;
      entries.splice(idx, 1);
      return true;
    },
  };
}

export function createPhrasebookRouter(store: PhrasebookStore, telegramClient?: TelegramClient): Router {
  const router = Router();

  router.get('/phrasebook', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      items: store.list(),
    });
  });

  router.post(
    '/phrasebook',
    (req: Request, res: Response, next: NextFunction) => {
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
    },
    express.json({ limit: '32kb' }),
    requireAllowedFields(['phrase', 'gloss', 'mode', 'scenario', 'level', 'lang', 'pushToTelegram']),
    async (req: Request, res: Response) => {
      const body = req.body as Record<string, unknown>;
      const phrase = typeof body.phrase === 'string' ? body.phrase.trim().slice(0, 160) : '';
      if (!phrase) {
        res.status(400).json({
          ok: false,
          error: 'Field "phrase" must be a non-empty string.',
          requestId: res.locals.requestId,
        });
        return;
      }

      const item = store.add({
        phrase,
        gloss: typeof body.gloss === 'string' ? body.gloss.trim().slice(0, 160) : '',
        mode: typeof body.mode === 'string' ? body.mode.trim().slice(0, 24) : 'conversation',
        scenario: typeof body.scenario === 'string' ? body.scenario.trim().slice(0, 24) : 'casual',
        level: typeof body.level === 'string' ? body.level.trim().slice(0, 8) : 'B1',
        lang: typeof body.lang === 'string' ? body.lang.trim().slice(0, 12) : 'en',
      });

      let telegramPushed = false;
      if (body.pushToTelegram === true && telegramClient?.isConfigured()) {
        try {
          await telegramClient.sendCard({
            kind: 'phrase',
            phrase: item.phrase,
            gloss: item.gloss,
            scenario: item.scenario,
            level: item.level,
            langPair: item.lang,
          });
          telegramPushed = true;
        } catch {
          telegramPushed = false;
        }
      }

      res.status(201).json({
        ok: true,
        item,
        telegramPushed,
      });
    },
  );

  router.delete('/phrasebook/:id', (req: Request, res: Response) => {
    const id = String(req.params.id ?? '');
    if (!store.remove(id)) {
      res.status(404).json({
        ok: false,
        error: 'Phrasebook entry not found.',
        requestId: res.locals.requestId,
      });
      return;
    }

    res.json({ ok: true });
  });

  return router;
}
