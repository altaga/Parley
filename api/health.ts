import { allow, json, openAccessEnabled, preflight, upstreamConfig } from './_lib/guard.js';

export const OPTIONS = preflight;

/**
 * Public readiness probe for the packaged G2 app: which providers are configured (never their
 * keys) and how a client signs in. `auth: 'required'` means every other route needs a session
 * token; `accessCode` says whether getting that token needs the access code or works
 * anonymously (public judging mode). Shipped builds read `auth`, so its meaning stays fixed.
 */
export function GET(request: Request): Response {
  if (!allow(request, 'health', 60, 60_000)) return json(429, { error: 'Too many requests' });
  const config = upstreamConfig();
  const configured = Boolean(process.env.PARLEY_ACCESS_CODE && process.env.PARLEY_SESSION_SECRET);
  return json(200, {
    ok: configured,
    service: 'parley-bff',
    status: configured ? 'ready' : 'unconfigured',
    providers: {
      stt: config.sttProvider,
      llm: config.llmProvider,
      telegram: config.telegramProvider,
    },
    auth: 'required',
    accessCode: openAccessEnabled() ? 'not_required' : 'required',
    signIn: openAccessEnabled() ? 'anonymous' : 'access_code',
    transport: 'rest',
  });
}
