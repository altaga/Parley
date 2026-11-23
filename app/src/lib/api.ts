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

export function resolveApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  return configured ? configured.replace(/\/+$/, '') : '';
}

function classifyHttpStatus(status: number): ApiErrorKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'rate_limit';
  if (status === 501) return 'not_implemented';
  if (status >= 400 && status < 500) return 'client';
  return 'upstream';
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
    response = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Backend proxy unreachable';
    throw new ApiError(msg, 0, 'network');
  }

  if (!response.ok) {
    throw new ApiError(await parseErrorMessage(response), response.status, classifyHttpStatus(response.status));
  }

  return (await response.json()) as HealthResponse;
}

export async function listPhrasebook(timeoutMs = 4000): Promise<PhrasebookItem[]> {
  const baseUrl = resolveApiBaseUrl();
  const response = await fetch(`${baseUrl}/api/phrasebook`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new ApiError(await parseErrorMessage(response), response.status, classifyHttpStatus(response.status));
  }
  const data = (await response.json()) as { items?: PhrasebookItem[] };
  return data.items ?? [];
}

export async function savePhrasebookItem(
  input: Omit<PhrasebookItem, 'id' | 'createdAt'> & { pushToTelegram?: boolean },
  timeoutMs = 5000,
): Promise<PhrasebookItem> {
  const baseUrl = resolveApiBaseUrl();
  const response = await fetch(`${baseUrl}/api/phrasebook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'parley-g2-app',
    },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new ApiError(await parseErrorMessage(response), response.status, classifyHttpStatus(response.status));
  }
  const data = (await response.json()) as { item: PhrasebookItem };
  return data.item;
}

export async function getTelegramStatus(timeoutMs = 4000): Promise<TelegramStatusResponse> {
  const baseUrl = resolveApiBaseUrl();
  const response = await fetch(`${baseUrl}/api/telegram/status`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new ApiError(await parseErrorMessage(response), response.status, classifyHttpStatus(response.status));
  }
  return (await response.json()) as TelegramStatusResponse;
}

export async function syncTelegramCommands(timeoutMs = 6000): Promise<TelegramSyncResponse> {
  const baseUrl = resolveApiBaseUrl();
  const response = await fetch(`${baseUrl}/api/telegram/sync`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'parley-g2-app',
    },
    body: '{}',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new ApiError(await parseErrorMessage(response), response.status, classifyHttpStatus(response.status));
  }
  const data = (await response.json()) as { result: TelegramSyncResponse };
  return data.result;
}
