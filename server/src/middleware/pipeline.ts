import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** BOPLA (API3:2023) mass-assignment guard enforcing explicit top-level JSON field allowlists. */
export function requireAllowedFields(allowedKeys: ReadonlyArray<string>): RequestHandler {
  const allowed = new Set(allowedKeys);
  return (req: Request, res: Response, next: NextFunction): void => {
    const body = req.body;
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({
        ok: false,
        error: 'Request body must be a JSON object.',
        requestId: res.locals.requestId,
      });
      return;
    }

    const unexpected = Object.keys(body as Record<string, unknown>).filter((key) => !allowed.has(key));
    if (unexpected.length > 0) {
      res.locals.policyDecision = 'deny_unexpected_fields';
      res.status(400).json({
        ok: false,
        error: `Unexpected request field(s): ${unexpected.join(', ')}`,
        requestId: res.locals.requestId,
      });
      return;
    }

    next();
  };
}
