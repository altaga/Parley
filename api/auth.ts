import {
  allow,
  BEARER_TTL_S,
  hasValidSession,
  isSameOrigin,
  issueBearerToken,
  issueSessionCookie,
  json,
  openAccessEnabled,
  preflight,
  readJson,
  verifyAccessCode,
} from './_lib/guard.js';

export const OPTIONS = preflight;

export function GET(request: Request): Response {
  return json(200, { authenticated: hasValidSession(request) });
}

/**
 * Exchange the access code for a session.
 * - default (web emulator, same-origin): `__Host-` HttpOnly cookie.
 * - `{ mode: "token" }` (packaged G2 app, cross-origin): bearer token returned in the body.
 *   No ambient credential is created, so the same-origin CSRF check does not apply.
 */
export async function POST(request: Request): Promise<Response> {
  if (!allow(request, 'auth', 8, 10 * 60_000)) return json(429, { error: 'Too many attempts' });

  const body = await readJson(request, 512);
  const tokenMode = body?.mode === 'token';
  if (!tokenMode && !isSameOrigin(request)) return json(403, { error: 'Forbidden' });

  // Public demo access (web page + packaged G2 app): no code, gated only by the PARLEY_G2_OPEN
  // kill switch (unset -> denied) plus the per-IP limits on this route and every gated function.
  if (body?.anonymous === true) {
    if (!openAccessEnabled()) return json(401, { error: 'Access code required' });
    if (tokenMode) {
      const token = issueBearerToken();
      if (!token) return json(503, { error: 'Service unavailable' });
      return json(200, { authenticated: true, token, expiresInSec: BEARER_TTL_S });
    }
    const cookie = issueSessionCookie();
    if (!cookie) return json(503, { error: 'Service unavailable' });
    return json(200, { authenticated: true }, { 'Set-Cookie': cookie });
  }

  if (!body || !verifyAccessCode(body.code)) return json(401, { error: 'Invalid access code' });

  if (tokenMode) {
    const token = issueBearerToken();
    if (!token) return json(503, { error: 'Service unavailable' });
    return json(200, { authenticated: true, token, expiresInSec: BEARER_TTL_S });
  }

  const cookie = issueSessionCookie();
  if (!cookie) return json(503, { error: 'Service unavailable' });
  return json(200, { authenticated: true }, { 'Set-Cookie': cookie });
}
