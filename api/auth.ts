import { allow, hasValidSession, isSameOrigin, issueSessionCookie, json, readJson, verifyAccessCode } from './_lib/guard.js';

export function GET(request: Request): Response {
  return json(200, { authenticated: hasValidSession(request) });
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json(403, { error: 'Forbidden' });
  if (!allow(request, 'auth', 8, 10 * 60_000)) return json(429, { error: 'Too many attempts' });

  const body = await readJson(request, 512);
  if (!body || !verifyAccessCode(body.code)) return json(401, { error: 'Invalid access code' });

  const cookie = issueSessionCookie();
  if (!cookie) return json(503, { error: 'Service unavailable' });
  return json(200, { authenticated: true }, { 'Set-Cookie': cookie });
}
