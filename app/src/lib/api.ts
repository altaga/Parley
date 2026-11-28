import { authHeaders, clearAuthToken, setAuthToken } from './authSession';

export type ApiErrorKind = 'auth' | 'rate_limit' | 'client' | 'not_implemented' | 'upstream' | 'network';

export class ApiError extends Error {
  readonly status: number;
  readonly kind: ApiErrorKind;

  constructor(message: string, status: number, kind: ApiErrorKind) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.kind = kind;
  }
}

export interface HealthResponse {
  ok: boolean;
  service: string;
  status?: string;
  providers?: {
    stt: string;
    llm: string;
    telegram: string;
  };
  /** `required` when the backend enforces the access-code login. */
  auth?: 'required' | 'open';
}

export interface PhrasebookItem {
  id: string;
  phrase: string;
  gloss: string;
  mode: string;
  scenario: string;
  level: string;
  lang: string;
  createdAt: string;
}

export interface TelegramStatusResponse {
  configured: boolean;
  botUsername?: string;
}

export interface TelegramSyncResponse {
  cues?: string[];
  clearCues?: boolean;
  customContext?: string;
  scenario?: string;
  level?: string;
  phrasesAdded: string[];
  processedCount: number;
  ignoredCount: number;
}

/**
 * `ws` (default): Express + `/ws/session` backend (local dev, simulator, self-hosted).
 * `rest`: Vercel BFF only (`VITE_SESSION_TRANSPORT=rest`), used by the packaged `.ehpk`.
 */
export const SESSION_TRANSPORT: 'ws' | 'rest' = import.meta.env?.VITE_SESSION_TRANSPORT === 'rest' ? 'rest' : 'ws';

/** Per-session phrasebook for the REST transport (the Express store is in-memory too). */
const localPhrasebook: PhrasebookItem[] = [];

export function resolveApiBaseUrl(): string {
  const configured = import.meta.env?.VITE_API_BASE_URL;
  return configured ? configured.replace(/\/+$/, '') : '';
}

function classifyHttpStatus(status: number): ApiErrorKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'rate_limit';
  if (status === 501) return 'not_implemented';
  if (status >= 400 && status < 500) return 'client';
  return 'upstream';
}

/** Throw a typed error; a 401 also drops the in-memory token so the UI asks for the code again. */
async function failResponse(response: Response): Promise<never> {
  if (response.status === 401) clearAuthToken();
  throw new ApiError(await parseErrorMessage(response), response.status, classifyHttpStatus(response.status));
}

/** Packaged builds with `VITE_OPEN_ACCESS=1` connect without asking anyone for a code. */
export const OPEN_ACCESS = import.meta.env?.VITE_OPEN_ACCESS === '1';

/** Request a code-less token (works only while the backend's PARLEY_G2_OPEN switch is on). */
export function loginAnonymously(): Promise<void> {
  return loginWithAccessCode('', 6000, true);
}

/** Exchange the access code for an in-memory session token. */
export async function loginWithAccessCode(code: string, timeoutMs = 6000, anonymous = false): Promise<void> {
  const baseUrl = resolveApiBaseUrl();
  let response: Response;
  try {
    // Express: /api/auth/session · Vercel BFF: /api/auth
    response = await fetch(`${baseUrl}${SESSION_TRANSPORT === 'rest' ? '/api/auth' : '/api/auth/session'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'parley-g2-app' },
      // `mode: token` makes the Vercel BFF return a bearer token instead of a cookie.
      body: JSON.stringify(anonymous ? { mode: 'token', anonymous: true } : { code, mode: 'token' }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new ApiError(err instanceof Error ? err.message : 'Backend unreachable', 0, 'network');
  }
  if (!response.ok) await failResponse(response);
  const data = (await response.json()) as { token?: string | null; expiresInSec?: number };
  if (typeof data.token === 'string' && data.token) {
    setAuthToken(data.token, typeof data.expiresInSec === 'number' ? data.expiresInSec : 3600);
  }
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: unknown };
    if (typeof data.error === 'string' && data.error.trim()) {
      return data.error;
    }
  } catch {
    // Non-JSON upstream error bodies fall back to HTTP status text.
  }
  return `HTTP ${response.status} ${response.statusText}`.trim();
}

export async function checkHealth(timeoutMs = 3000): Promise<HealthResponse> {
  const baseUrl = resolveApiBaseUrl();
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${SESSION_TRANSPORT === 'rest' ? '/api/health' : '/health'}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Backend proxy unreachable';
    throw new ApiError(msg, 0, 'network');
  }

  if (!response.ok) await failResponse(response);

  return (await response.json()) as HealthResponse;
}

export async function listPhrasebook(timeoutMs = 4000): Promise<PhrasebookItem[]> {
  if (SESSION_TRANSPORT === 'rest') return [...localPhrasebook];
  const baseUrl = resolveApiBaseUrl();
  const response = await fetch(`${baseUrl}/api/phrasebook`, {
    method: 'GET',
    headers: { Accept: 'application/json', ...authHeaders() },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) await failResponse(response);
  const data = (await response.json()) as { items?: PhrasebookItem[] };
  return data.items ?? [];
}

export async function savePhrasebookItem(
  input: Omit<PhrasebookItem, 'id' | 'createdAt'> & { pushToTelegram?: boolean },
  timeoutMs = 5000,
): Promise<PhrasebookItem> {
  if (SESSION_TRANSPORT === 'rest') {
    const { pushToTelegram: _push, ...fields } = input;
    const item: PhrasebookItem = { ...fields, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    const dup = localPhrasebook.findIndex((p) => p.phrase.toLowerCase() === item.phrase.toLowerCase() && p.lang === item.lang);
    if (dup >= 0) localPhrasebook.splice(dup, 1);
    localPhrasebook.unshift(item);
    if (localPhrasebook.length > 100) localPhrasebook.length = 100;
    return item;
  }
  const baseUrl = resolveApiBaseUrl();
  const response = await fetch(`${baseUrl}/api/phrasebook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'parley-g2-app',
      ...authHeaders(),
    },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) await failResponse(response);
  const data = (await response.json()) as { item: PhrasebookItem };
  return data.item;
}

export async function getTelegramStatus(timeoutMs = 4000): Promise<TelegramStatusResponse> {
  const baseUrl = resolveApiBaseUrl();
  const response = await fetch(`${baseUrl}${SESSION_TRANSPORT === 'rest' ? '/api/telegram' : '/api/telegram/status'}`, {
    method: 'GET',
    headers: { Accept: 'application/json', ...authHeaders() },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) await failResponse(response);
  return (await response.json()) as TelegramStatusResponse;
}

export async function syncTelegramCommands(timeoutMs = 6000): Promise<TelegramSyncResponse> {
  const baseUrl = resolveApiBaseUrl();
  const rest = SESSION_TRANSPORT === 'rest';
  const response = await fetch(`${baseUrl}${rest ? '/api/telegram' : '/api/telegram/sync'}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'parley-g2-app',
      ...authHeaders(),
    },
    body: rest ? JSON.stringify({ action: 'sync' }) : '{}',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) await failResponse(response);
  const data = (await response.json()) as { result: TelegramSyncResponse };
  return data.result;
}
