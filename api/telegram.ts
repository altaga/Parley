import type { TelegramCardPayload } from '../server/src/domain/protocol.js';
import { createTelegramClient, TelegramNotConfiguredError } from '../server/src/providers/telegram.js';
import { gate, json, readJson, upstreamConfig } from './_lib/guard.js';

export const maxDuration = 15;

const VALID_KINDS = new Set<TelegramCardPayload['kind']>(['phrase', 'takeaways', 'bridge', 'session_note']);

export async function GET(request: Request): Promise<Response> {
  const denied = gate(request, 'telegram-status', 20, 60_000);
  if (denied) return denied;

  const client = createTelegramClient(upstreamConfig());
  try {
    return json(200, await client.getStatus());
  } catch {
    return json(502, { configured: true, error: 'Upstream Telegram error' });
  }
}

export async function POST(request: Request): Promise<Response> {
  const denied = gate(request, 'telegram-op', 20, 60_000);
  if (denied) return denied;

  const body = await readJson(request, 24_000);
  const action = typeof body?.action === 'string' ? body.action : '';
  const client = createTelegramClient(upstreamConfig());

  if (!client.isConfigured()) {
    return json(503, { error: 'Telegram Bot is not configured' });
  }

  try {
    if (action === 'sync') {
      return json(200, { result: await client.syncCommands() });
    }

    if (action === 'send') {
      const card = body?.card as TelegramCardPayload | undefined;
      if (!card || typeof card !== 'object' || !VALID_KINDS.has(card.kind)) {
        return json(400, { error: 'Invalid Telegram card payload' });
      }
      return json(200, await client.sendCard(card));
    }

    return json(400, { error: 'Unsupported Telegram action' });
  } catch (err) {
    if (err instanceof TelegramNotConfiguredError) {
      return json(503, { error: err.message });
    }
    return json(502, { error: 'Telegram upstream request failed' });
  }
}
