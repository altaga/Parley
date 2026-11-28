import crypto from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** Sets baseline hardening headers and disables content sniffing / framing. */
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}

/** Exact-origin CORS guard emitting `Vary: Origin`. */
export function createCorsMiddleware(allowedOrigins: ReadonlySet<string>, allowAny = false): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.vary('Origin');

    const originHeader = req.headers.origin;
    if (!originHeader) {
      next();
      return;
    }

    let normalizedOrigin: string | null = null;
    try {
      normalizedOrigin = new URL(originHeader).origin;
    } catch {
      normalizedOrigin = null;
    }

    const isAllowed = normalizedOrigin !== null && (allowAny || allowedOrigins.has(normalizedOrigin));
    if (!isAllowed) {
      res.locals.policyDecision = 'deny_cors_origin';
      res.status(403).json({
        ok: false,
        error: 'Origin not allowed.',
        requestId: res.locals.requestId,
      });
      return;
    }

    // Never paired with Access-Control-Allow-Credentials: auth is a bearer header, not a cookie.
    res.setHeader('Access-Control-Allow-Origin', normalizedOrigin!);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With, X-CSRF-Token');
    res.setHeader('Access-Control-Max-Age', '600');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  };
}

/** Rejects `Sec-Fetch-Site: cross-site` on mutating requests unless carrying an allowlisted Origin. */
export function createSecFetchSiteGuard(allowedOrigins: ReadonlySet<string>, allowAny = false): RequestHandler {
  const mutatingMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!mutatingMethods.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const fetchSite = req.headers['sec-fetch-site'];
    if (fetchSite !== 'cross-site') {
      next();
      return;
    }

    const originHeader = req.headers.origin;
    let originAllowed = false;
    if (typeof originHeader === 'string') {
      try {
        originAllowed = allowAny || allowedOrigins.has(new URL(originHeader).origin);
      } catch {
        originAllowed = false;
      }
    }

    if (!originAllowed) {
      res.locals.policyDecision = 'deny_cross_site';
      res.status(403).json({
        ok: false,
        error: 'Cross-site state-changing request rejected.',
        requestId: res.locals.requestId,
      });
      return;
    }

    next();
  };
}

export interface RateLimiterOptions {
  readonly max: number;
  readonly windowMs: number;
  readonly reportOnly?: boolean;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

/** Sliding-window rate limiter emitting IETF `RateLimit-Policy`, `RateLimit`, and `Retry-After`. */
export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  const buckets = new Map<string, RateBucket>();
  const windowSec = Math.max(1, Math.ceil(options.windowMs / 1000));

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    if (buckets.size > 5000) {
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= now) {
          buckets.delete(key);
        }
      }
    }

    const callerKey =
      typeof res.locals.callerId === 'string' && res.locals.callerId
        ? `caller:${res.locals.callerId}`
        : `ip:${req.ip || req.socket.remoteAddress || 'unknown'}`;

    let bucket = buckets.get(callerKey);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(callerKey, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, options.max - bucket.count);
    const resetSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

    res.setHeader('RateLimit-Policy', `"default";q=${options.max};w=${windowSec}`);
    res.setHeader('RateLimit', `"default";r=${remaining};t=${resetSec}`);

    if (bucket.count > options.max) {
      if (options.reportOnly) {
        res.locals.policyDecision = 'rate_limit_report_only';
        next();
        return;
      }

      res.locals.policyDecision = 'deny_rate_limit';
      res.setHeader('Retry-After', String(resetSec));
      res.status(429).json({
        ok: false,
        error: 'Rate limit exceeded. Retry later.',
        requestId: res.locals.requestId,
      });
      return;
    }

    next();
  };
}

/** Structured token-free request telemetry (REC-API-18). Never logs headers, cookies, tokens, or URLs. */
export function requestTelemetry(req: Request, res: Response, next: NextFunction): void {
  const startNs = process.hrtime.bigint();
  const requestId = crypto.randomUUID();
  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  res.on('finish', () => {
    if (process.env.NODE_ENV === 'test') return;
    const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
    const route = req.baseUrl ? `${req.baseUrl}${req.route?.path ?? ''}` : (req.route?.path ?? req.path);
    const record = {
      ts: new Date().toISOString(),
      service: 'parley-server',
      requestId,
      clientId: typeof res.locals.callerId === 'string' ? res.locals.callerId : 'anonymous',
      method: req.method,
      route,
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
      policyDecision:
        typeof res.locals.policyDecision === 'string'
          ? res.locals.policyDecision
          : res.statusCode < 400
            ? 'allow'
            : 'deny',
    };
    console.info(JSON.stringify(record));
  });

  next();
}

/** Fail-closed Express error handler hiding stack traces and internal hosts (A10:2025). */
export function failClosedErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
  const errObj = err as { type?: string; status?: number };

  if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
    res.status(413).json({
      ok: false,
      error: 'Request payload exceeds size limit.',
      requestId,
    });
    return;
  }

  if (err instanceof SyntaxError && errObj?.status === 400) {
    res.status(400).json({
      ok: false,
      error: 'Malformed JSON payload.',
      requestId,
    });
    return;
  }

  res.status(500).json({
    ok: false,
    error: 'Internal server error.',
    requestId,
  });
}
