import { resolveApiBaseUrl } from './api';
import { authHeaders } from './authSession';

/**
 * Viewer Telegram link for the Vercel BFF: the phone opens `t.me/<bot>?start=<nonce>`, the
 * viewer presses Start, and `/api/telegram?op=link` returns a server-signed link (a capability to
 * send to that chat, not a login). Summaries then go to the viewer's own chat.
 */
const STORAGE_KEY = 'parley_tg_link_v1';
let link = '';
let name = '';

try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as { link?: unknown; name?: unknown } | null;
  if (saved && typeof saved.link === 'string') {
    link = saved.link;
    name = typeof saved.name === 'string' ? saved.name : '';
  }
} catch {
  // Storage unavailable: the link lives for this app session only.
}

export function getTelegramLink(): { link: string; name: string } {
  return { link, name };
}

export function setTelegramLink(next: string, nextName = ''): void {
  link = next;
  name = nextName;
  try {
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify({ link: next, name: nextName }));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function newLinkNonce(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Poll until the viewer pressed Start (max ~2 min). Resolves true once linked. */
export async function waitForTelegramLink(nonce: string, timeoutMs = 120_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2500));
    try {
      const res = await fetch(`${resolveApiBaseUrl()}/api/telegram?op=link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'parley-g2-app', ...authHeaders() },
        body: JSON.stringify({ nonce }),
        signal: AbortSignal.timeout(10_000),
      });
      const data = (await res.json()) as { linked?: boolean; link?: string; name?: string };
      if (res.ok && data.linked && typeof data.link === 'string') {
        setTelegramLink(data.link, typeof data.name === 'string' ? data.name : '');
        return true;
      }
      if (!res.ok && res.status !== 429) return false;
    } catch {
      // keep polling
    }
  }
  return false;
}
