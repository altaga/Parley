export type SttProviderName = 'deepgram' | 'unconfigured';
export type LlmProviderName = 'minimax' | 'unconfigured';
export type TelegramProviderName = 'telegram' | 'unconfigured';

export interface ServerConfig {
  readonly port: number;
  readonly nodeEnv: string;
  readonly corsAllowedOrigins: ReadonlySet<string>;
  /** `CORS_ALLOWED_ORIGINS=*`: any origin, never with credentials. Only honored when bearer auth is required. */
  readonly corsAllowAnyOrigin: boolean;
  /** Number of trusted reverse-proxy hops for client IPs (rate limits). */
  readonly trustProxyHops: number;
  readonly rateLimitMax: number;
  readonly rateLimitWindowMs: number;
  readonly rateLimitReportOnly: boolean;
  readonly upstreamAllowedHosts: ReadonlySet<string>;
  readonly sttProvider: SttProviderName;
  readonly llmProvider: LlmProviderName;
  readonly telegramProvider: TelegramProviderName;
  readonly minimaxModel: string;
  readonly minimaxBaseUrl: string;
  readonly getProviderSecret: (provider: 'deepgram' | 'minimax' | 'telegram') => string;
  readonly getTelegramChatId: () => string;
}

const DEFAULT_PORT = 8787;
const DEFAULT_CORS_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173';
const DEFAULT_UPSTREAM_HOSTS = 'api.deepgram.com,api.minimax.io,api.telegram.org';
const DEFAULT_RATE_LIMIT_MAX = 120;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;

function parseBoundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw || raw.trim() === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return fallback;
  }
  return parsed;
}

function parseOriginList(raw: string | undefined): Set<string> {
  const value = raw?.trim() ? raw : DEFAULT_CORS_ORIGINS;
  const origins = new Set<string>();
  for (const item of value.split(',')) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    try {
      const url = new URL(trimmed);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        origins.add(url.origin);
      }
    } catch {
      // Ignore malformed origin entries so bad input never widens CORS.
    }
  }
  return origins;
}

function parseHostList(raw: string | undefined): Set<string> {
  const value = raw?.trim() ? raw : DEFAULT_UPSTREAM_HOSTS;
  const hosts = new Set<string>();
  for (const item of value.split(',')) {
    const normalized = item.trim().toLowerCase().replace(/\.$/, '');
    if (normalized) {
      hosts.add(normalized);
    }
  }
  return hosts;
}

/**
 * Loads runtime configuration from environment variables without exposing secrets
 * or private chat IDs as enumerable properties on the returned object.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const secretMap = {
    deepgram: env.DEEPGRAM_API_KEY?.trim() ?? '',
    minimax: env.MINIMAX_API_KEY?.trim() ?? '',
    telegram: env.TELEGRAM_BOT_TOKEN?.trim() ?? '',
  };
  const telegramChatId = env.TELEGRAM_CHAT_ID?.trim() ?? '';
  const minimaxBaseUrl = (env.MINIMAX_BASE_URL?.trim() || 'https://api.minimax.io/v1').replace(/\/+$/, '');

  return {
    port: parseBoundedInt(env.PORT, DEFAULT_PORT, 1, 65535),
    nodeEnv: env.NODE_ENV?.trim() || 'development',
    corsAllowedOrigins: parseOriginList(env.CORS_ALLOWED_ORIGINS),
    // Bearer tokens are not ambient credentials, so "*" cannot be used for CSRF-style abuse;
    // still refuse it unless auth is enforced, so an open dev server never widens CORS.
    corsAllowAnyOrigin:
      env.CORS_ALLOWED_ORIGINS?.trim() === '*' &&
      (env.NODE_ENV === 'production' || env.PARLEY_REQUIRE_AUTH === '1'),
    trustProxyHops: parseBoundedInt(env.TRUST_PROXY_HOPS, 0, 0, 5),
    rateLimitMax: parseBoundedInt(env.RATE_LIMIT_MAX, DEFAULT_RATE_LIMIT_MAX, 1, 100_000),
    rateLimitWindowMs: parseBoundedInt(env.RATE_LIMIT_WINDOW_MS, DEFAULT_RATE_LIMIT_WINDOW_MS, 1000, 3_600_000),
    rateLimitReportOnly: env.RATE_LIMIT_REPORT_ONLY === 'true',
    upstreamAllowedHosts: parseHostList(env.UPSTREAM_ALLOWED_HOSTS),
    sttProvider: secretMap.deepgram ? 'deepgram' : 'unconfigured',
    llmProvider: secretMap.minimax ? 'minimax' : 'unconfigured',
    telegramProvider: secretMap.telegram && telegramChatId ? 'telegram' : 'unconfigured',
    minimaxModel: env.MINIMAX_MODEL?.trim() || 'MiniMax-M3',
    minimaxBaseUrl,
    getProviderSecret(provider) {
      return secretMap[provider];
    },
    getTelegramChatId() {
      return telegramChatId;
    },
  };
}
