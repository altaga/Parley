import express, { Router, type Request, type Response } from 'express';
import type { AccessAuth } from '../lib/accessAuth.js';
import { createRateLimiter } from '../middleware/security.js';

/** POST /api/auth/session — exchange the access code for an in-memory bearer token. */
export function createAuthRouter(auth: AccessAuth): Router {
  const router = Router();
  // Brute-force cap per client IP, independent of the global limiter.
  const limiter = createRateLimiter({ max: 8, windowMs: 10 * 60_000 });

  router.post('/auth/session', limiter, express.json({ limit: '1kb' }), (req: Request, res: Response) => {
    if (!auth.required) {
      res.json({ ok: true, token: null, expiresInSec: 0, authRequired: false });
      return;
    }
    if (!auth.configured) {
      res.locals.policyDecision = 'deny_auth_unconfigured';
      res.status(503).json({ ok: false, error: 'Service unavailable.', requestId: res.locals.requestId });
      return;
    }
    const code = (req.body as { code?: unknown } | undefined)?.code;
    if (!auth.verifyCode(code)) {
      res.locals.policyDecision = 'deny_access_code';
      res.status(401).json({ ok: false, error: 'Invalid access code.', requestId: res.locals.requestId });
      return;
    }
    const issued = auth.issueToken();
    if (!issued) {
      res.status(503).json({ ok: false, error: 'Service unavailable.', requestId: res.locals.requestId });
      return;
    }
    res.json({ ok: true, token: issued.token, expiresInSec: issued.expiresInSec, authRequired: true });
  });

  return router;
}
