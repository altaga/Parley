import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { VALID_LANGS, type LangCode } from '../domain/protocol.js';
import type { ServerConfig } from '../config.js';
import { SttNotConfiguredError, transcribeAudioBuffer } from '../providers/stt.js';

const ALLOWED_AUDIO_MIME_TYPES = [
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/pcm',
  'audio/webm',
  'audio/mpeg',
  'application/octet-stream',
];

function extractBaseContentType(headerValue: string | undefined): string {
  if (!headerValue) return '';
  return headerValue.split(';')[0]?.trim().toLowerCase() ?? '';
}

export function createSttRouter(config: ServerConfig): Router {
  const router = Router();

  router.post(
    '/stt',
    (req: Request, res: Response, next: NextFunction) => {
      const contentType = extractBaseContentType(req.headers['content-type']);
      if (!ALLOWED_AUDIO_MIME_TYPES.includes(contentType)) {
        res.status(415).json({
          ok: false,
          error: 'Unsupported Media Type. Expected audio/wav, audio/pcm, audio/webm, audio/mpeg, or application/octet-stream.',
          requestId: res.locals.requestId,
        });
        return;
      }
      next();
    },
    express.raw({ limit: '5mb', type: ALLOWED_AUDIO_MIME_TYPES }),
    async (req: Request, res: Response) => {
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'Audio payload must be non-empty.',
          requestId: res.locals.requestId,
        });
        return;
      }

      const rawLang = typeof req.query.lang === 'string' ? req.query.lang.trim().toLowerCase() : 'en';
      if (!VALID_LANGS.has(rawLang as LangCode)) {
        res.status(400).json({
          ok: false,
          error: 'Unsupported language query parameter.',
          requestId: res.locals.requestId,
        });
        return;
      }

      try {
        const contentType = extractBaseContentType(req.headers['content-type']) || 'audio/wav';
        const utterances = await transcribeAudioBuffer(body, contentType, rawLang as LangCode, config);
        res.json({ ok: true, utterances });
      } catch (err) {
        if (err instanceof SttNotConfiguredError) {
          res.status(503).json({
            ok: false,
            error: err.message,
            requestId: res.locals.requestId,
          });
          return;
        }
        res.status(502).json({
          ok: false,
          error: 'Speech transcription failed upstream.',
          requestId: res.locals.requestId,
        });
      }
    },
  );

  return router;
}
