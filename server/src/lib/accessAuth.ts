import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Access-code login for the public G2 backend.
 *
 * The packaged `.ehpk` runs in the Even App WebView on a different origin than this server,
 * so SameSite cookies are never sent. Instead the phone exchanges the access code for a
 * short-lived HMAC-signed bearer token that the app keeps in memory only (never Web Storage).
 * REST calls send it as `Authorization: Bearer`, and `/ws/session` expects it in the first
 * text frame (never in the URL). Provider keys never leave the server.
 */
export interface AccessAuth {
  /** True when every `/api` route and `/ws/session` require a token. */
  readonly required: boolean;
  /** False when auth is required but the code/secret are missing: fail closed. */
  readonly configured: boolean;
  verifyCode(input: unknown): boolean;
  issueToken(): { token: string; expiresInSec: number } | null;
  verifyToken(token: unknown): boolean;
}

export const TOKEN_TTL_SEC = 12 * 60 * 60;
const MIN_CODE_LEN = 8;
const MIN_SECRET_LEN = 32;
const MAX_TOKEN_LEN = 256;

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function createAccessAuth(env: NodeJS.ProcessEnv = process.env): AccessAuth {
  const code = env.PARLEY_ACCESS_CODE?.trim() ?? '';
  const secret = env.PARLEY_SESSION_SECRET?.trim() ?? '';
  const required = env.NODE_ENV === 'production' || env.PARLEY_REQUIRE_AUTH === '1';
  const configured = code.length >= MIN_CODE_LEN && secret.length >= MIN_SECRET_LEN;
  const sign = (payload: string) => createHmac('sha256', secret).update(payload).digest('base64url');

  return {
    required,
    configured,
    verifyCode(input) {
      if (!configured || typeof input !== 'string' || input.length > 128) return false;
      const h = (v: string) => createHmac('sha256', 'parley-code').update(v).digest();
      return timingSafeEqual(h(input.trim()), h(code));
    },
    issueToken() {
      if (!configured) return null;
      const payload = `${Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC}.${randomBytes(12).toString('base64url')}`;
      return { token: `${payload}.${sign(payload)}`, expiresInSec: TOKEN_TTL_SEC };
    },
    verifyToken(token) {
      if (!configured || typeof token !== 'string' || token.length > MAX_TOKEN_LEN) return false;
      const parts = token.split('.');
      if (parts.length !== 3) return false;
      const [exp, nonce, sig] = parts;
      if (!safeEqual(sig, sign(`${exp}.${nonce}`))) return false;
      return Number(exp) > Date.now() / 1000;
    },
  };
}

export function bearerFrom(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

/** Authenticate before anything else touches the request (REC-API-14). Fails closed. */
export function createRequireAuth(auth: AccessAuth): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!auth.required) {
      next();
      return;
    }
    if (!auth.configured) {
      res.locals.policyDecision = 'deny_auth_unconfigured';
      res.status(503).json({ ok: false, error: 'Service unavailable.', requestId: res.locals.requestId });
      return;
    }
    if (!auth.verifyToken(bearerFrom(req))) {
      res.locals.policyDecision = 'deny_auth';
      res.status(401).json({ ok: false, error: 'Unauthorized.', requestId: res.locals.requestId });
      return;
    }
    next();
  };
}
