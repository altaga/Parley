/**
 * In-memory access session for the public backend.
 *
 * The bearer token lives only in this module's closure: never localStorage, sessionStorage,
 * IndexedDB, or the Even background-state store. Closing the app forgets it and the phone
 * asks for the access code again. Provider keys never reach the app at all.
 */
let token: string | null = null;
let expiresAt = 0;
const listeners = new Set<() => void>();

export function getAuthToken(): string | null {
  if (token && Date.now() >= expiresAt) clearAuthToken();
  return token;
}

export function setAuthToken(next: string, expiresInSec: number): void {
  token = next;
  // Renew a minute early so a long session never sends an expired token.
  expiresAt = Date.now() + Math.max(0, expiresInSec - 60) * 1000;
  for (const fn of listeners) fn();
}

export function clearAuthToken(): void {
  if (token === null) return;
  token = null;
  expiresAt = 0;
  for (const fn of listeners) fn();
}

export function onAuthChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Headers for an authenticated REST call (empty when the backend runs open in dev). */
export function authHeaders(): Record<string, string> {
  const t = getAuthToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
}
