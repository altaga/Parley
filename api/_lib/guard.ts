import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { loadConfig, type ServerConfig } from '../../server/src/config.js';

/**
 * Shared Zero Trust guards for the Parley Vercel BFF functions:
 * - web emulator: signed HttpOnly session cookie (`__Host-parley`) + same-origin CSRF check;
 * - packaged G2 app (cross-origin Even WebView): the same signed value as a bearer token,
 *   held in memory on the phone and sent as `Authorization: Bearer`;
 * plus a per-instance sliding limiter and fail-closed responses.
 */
export const COOKIE_NAME = '__Host-parley';
/** Signed session lifetime after access-code login (~1 hour). */
const SESSION_TTL_S = 60 * 60;
/** Bearer lifetime for the packaged G2 app (kept in memory only on the phone). */
export const BEARER_TTL_S = 12 * 60 * 60;

function sessionSecret(): string | null {
  const secret = process.env.PARLEY_SESSION_SECRET ?? '';
  return secret.length >= 32 ? secret : null;
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function verifyAccessCode(input: unknown): boolean {
  const expected = process.env.PARLEY_ACCESS_CODE ?? '';
  if (expected.length < 8 || typeof input !== 'string' || input.length > 128) return false;
  const h = (v: string) => createHmac('sha256', 'parley-code').update(v).digest();
  return timingSafeEqual(h(input), h(expected));
}

/** Signed `exp.nonce.sig` value shared by the cookie and the bearer token. */
function issueSignedValue(ttlS: number): string | null {
  const secret = sessionSecret();
  if (!secret) return null;
  const payload = `${Math.floor(Date.now() / 1000) + ttlS}.${randomBytes(12).toString('base64url')}`;
  return `${payload}.${sign(payload, secret)}`;
}

function verifySignedValue(value: string): boolean {
  const secret = sessionSecret();
  if (!secret || value.length > 256) return false;
  const parts = value.split('.');
  if (parts.length !== 3) return false;
  const [exp, nonce, sig] = parts;
  if (!safeEqual(sig, sign(`${exp}.${nonce}`, secret))) return false;
  return Number(exp) > Date.now() / 1000;
}

export function issueSessionCookie(): string | null {
  const value = issueSignedValue(SESSION_TTL_S);
  if (!value) return null;
  return `${COOKIE_NAME}=${value}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_S}`;
}

/**
 * Bearer token for the packaged G2 app. The Even App WebView is cross-origin, so SameSite
 * cookies never reach us; the phone holds this token in memory and sends it as a header.
 */
export function issueBearerToken(): string | null {
  return issueSignedValue(BEARER_TTL_S);
}

function bearerFrom(request: Request): string | null {
  const header = request.headers.get('authorization') ?? '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() || null : null;
}

/** True when the request carries a valid bearer token (not an ambient credential, so no CSRF). */
export function hasValidBearer(request: Request): boolean {
  const token = bearerFrom(request);
  return token !== null && verifySignedValue(token);
}

/** Linked-Telegram capability lifetime (one hackathon judging window and then some). */
const CHAT_LINK_TTL_S = 30 * 24 * 60 * 60;

/**
 * Signed capability `chatId.exp.sig` proving the viewer pressed Start on our bot from that
 * chat. The client stores it and sends it back; the server only ever sends to chat IDs it
 * signed, so the bot cannot be pointed at arbitrary chats.
 */
export function signChatLink(chatId: string): string | null {
  const secret = sessionSecret();
  if (!secret || !/^-?\d{1,20}$/.test(chatId)) return null;
  const payload = `${chatId}.${Math.floor(Date.now() / 1000) + CHAT_LINK_TTL_S}`;
  return `${payload}.${sign(`tg-link:${payload}`, secret)}`;
}

export function verifyChatLink(value: unknown): string | null {
  const secret = sessionSecret();
  if (!secret || typeof value !== 'string' || value.length > 160) return null;
  const parts = value.split('.');
  if (parts.length !== 3) return null;
  const [chatId, exp, sig] = parts;
  if (!/^-?\d{1,20}$/.test(chatId)) return null;
  if (!safeEqual(sig, sign(`tg-link:${chatId}.${exp}`, secret))) return null;
  return Number(exp) > Date.now() / 1000 ? chatId : null;
}

/** Public demo switch: code-less sessions for the web page and the packaged G2 app. */
export function openAccessEnabled(): boolean {
  return process.env.PARLEY_G2_OPEN === '1';
}

export function authDisabled(): boolean {
  return process.env.PARLEY_AUTH_DISABLED === '1';
}

export function hasValidSession(request: Request): boolean {
  if (authDisabled()) return true;
  if (hasValidBearer(request)) return true;
  const cookie = request.headers.get('cookie') ?? '';
  const match = cookie.split(/;\s*/).find((c) => c.startsWith(`${COOKIE_NAME}=`));
  if (!match) return false;
  return verifySignedValue(match.slice(COOKIE_NAME.length + 1));
}

export function isSameOrigin(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const buckets = new Map<string, { count: number; resetAt: number }>();

export function allow(request: Request, scope: string, max: number, windowMs: number): boolean {
  const ip = (request.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim();
  const key = `${scope}:${ip}`;
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 5000) buckets.clear();
    return true;
  }
  bucket.count += 1;
  return bucket.count <= max;
}

/**
 * CORS for the packaged G2 app. Allow-Origin is "*" because the Even WebView origin is not
 * documented. It is safe here: Access-Control-Allow-Credentials is never sent, so browsers
 * never attach the cookie cross-origin; cross-origin callers must present a bearer token,
 * and cookie sessions still require same-origin in gate().
 */
const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Requested-With',
  'Access-Control-Max-Age': '600',
};

export function corsHeaders(): Record<string, string> {
  return { ...CORS_HEADERS };
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: corsHeaders() });
}

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS_HEADERS, ...headers },
  });
}

export function gate(request: Request, scope: string, max: number, windowMs: number): Response | null {
  // Cookie sessions must be same-origin (CSRF). Bearer calls carry no ambient credential.
  if (!hasValidBearer(request) && !isSameOrigin(request)) return json(403, { error: 'Forbidden' });
  if (!hasValidSession(request)) return json(401, { error: 'Unauthorized' });
  if (!allow(request, scope, max, windowMs)) return json(429, { error: 'Too many requests' });
  return null;
}

export function upstreamConfig(): ServerConfig {
  return loadConfig({
    ...process.env,
    NODE_ENV: 'production',
    UPSTREAM_ALLOWED_HOSTS: 'api.minimax.io,api.deepgram.com,api.telegram.org',
  });
}

export async function readJson(request: Request, maxBytes = 16_000): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  if (text.length > maxBytes) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
