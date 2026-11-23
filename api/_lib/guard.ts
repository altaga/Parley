import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { loadConfig, type ServerConfig } from '../../server/src/config.js';

/**
 * Shared Zero Trust guards for the Parley web-emulator Vercel BFF functions:
 * signed HttpOnly session cookie (`__Host-parley`), same-origin CSRF check,
 * per-instance sliding limiter, and fail-closed responses.
 */
export const COOKIE_NAME = '__Host-parley';
const SESSION_TTL_S = 20 * 60;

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

export function issueSessionCookie(): string | null {
  const secret = sessionSecret();
  if (!secret) return null;
  const payload = `${Math.floor(Date.now() / 1000) + SESSION_TTL_S}.${randomBytes(8).toString('base64url')}`;
  const value = `${payload}.${sign(payload, secret)}`;
  return `${COOKIE_NAME}=${value}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_S}`;
}

export function authDisabled(): boolean {
  return process.env.PARLEY_AUTH_DISABLED === '1';
}

export function hasValidSession(request: Request): boolean {
  if (authDisabled()) return true;
  const secret = sessionSecret();
  if (!secret) return false;
  const cookie = request.headers.get('cookie') ?? '';
  const match = cookie.split(/;\s*/).find((c) => c.startsWith(`${COOKIE_NAME}=`));
  if (!match) return false;
  const value = match.slice(COOKIE_NAME.length + 1);
  const parts = value.split('.');
  if (parts.length !== 3) return false;
  const [exp, nonce, sig] = parts;
  if (!safeEqual(sig, sign(`${exp}.${nonce}`, secret))) return false;
  return Number(exp) > Date.now() / 1000;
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

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

export function gate(request: Request, scope: string, max: number, windowMs: number): Response | null {
  if (!isSameOrigin(request)) return json(403, { error: 'Forbidden' });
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
