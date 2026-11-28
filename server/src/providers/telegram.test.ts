import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig } from '../config.js';
import {
  createTelegramClient,
  escapeHtml,
  findStartUpdate,
  buildFollowUpKeyboard,
  formatTelegramCardHtml,
  parseTelegramUpdates,
  TelegramNotConfiguredError,
} from './telegram.js';

describe('Telegram bidirectional provider & authorization', () => {
  it('filters updates strictly to the configured owner chat ID and parses commands', () => {
    const updates = [
      { update_id: 100, message: { chat: { id: 999999 }, text: '/cue Malicious injection' } },
      { update_id: 101, message: { chat: { id: 12345 }, text: '/cue First talk bullet' } },
      { update_id: 102, message: { chat: { id: 12345 }, text: '/cue Second talk bullet' } },
      { update_id: 103, message: { chat: { id: 12345 }, text: '/context Tokyo AI Summit hallway' } },
      { update_id: 104, message: { chat: { id: 12345 }, text: '/phrase Sumimasen, mou ichido' } },
      { update_id: 105, message: { chat: { id: 12345 }, text: '/scenario technical' } },
      { update_id: 106, message: { chat: { id: 12345 }, text: '/level B2' } },
    ];

    const { result, maxUpdateId } = parseTelegramUpdates(updates, '12345');
    assert.equal(maxUpdateId, 106);
    assert.equal(result.ignoredCount, 1);
    assert.equal(result.processedCount, 6);
    assert.deepEqual(result.cues, ['First talk bullet', 'Second talk bullet']);
    assert.equal(result.customContext, 'Tokyo AI Summit hallway');
    assert.deepEqual(result.phrasesAdded, ['Sumimasen, mou ichido']);
    assert.equal(result.scenario, 'technical');
    assert.equal(result.level, 'B2');
  });

  it('adds Send and Copy follow-up buttons only to briefings with a draft', () => {
    const base = { title: 'Meetup', summary: [], contacts: [], actionItems: [], keyTerms: [] };
    const kb = buildFollowUpKeyboard({ kind: 'briefing', briefing: { ...base, followUpDraft: 'Great to meet you, Kenji & team!' } });
    assert.ok(kb);
    const send = kb.inline_keyboard[0]?.[0] as { text: string; url: string };
    assert.equal(send.text, 'Send follow-up');
    assert.equal(send.url, `https://t.me/share/url?url=${encodeURIComponent('Great to meet you, Kenji & team!')}`);
    const copy = kb.inline_keyboard[1]?.[0] as { copy_text: { text: string } };
    assert.equal(copy.copy_text.text, 'Great to meet you, Kenji & team!');
    assert.equal(buildFollowUpKeyboard({ kind: 'briefing', briefing: { ...base, followUpDraft: '  ' } }), undefined);
    assert.equal(buildFollowUpKeyboard({ kind: 'phrase', phrase: 'Hi' }), undefined);
    const long = buildFollowUpKeyboard({ kind: 'briefing', briefing: { ...base, followUpDraft: 'x'.repeat(300) } });
    assert.equal(long?.inline_keyboard.length, 1);
  });

  it('escapes HTML safely when formatting outbound cards', () => {
    assert.equal(escapeHtml('<script>alert("x")</script> &'), '&lt;script&gt;alert("x")&lt;/script&gt; &amp;');
    const html = formatTelegramCardHtml({
      kind: 'takeaways',
      bullets: ['Moved <edge> inference under 180ms'],
      questions: ['How did you profile latency?'],
      scenario: 'technical',
      level: 'B1',
      langPair: 'EN->JA',
    });
    assert.match(html, /Parley · Conference Takeaways/);
    assert.match(html, /&lt;edge&gt;/);

    const briefingHtml = formatTelegramCardHtml({
      kind: 'briefing',
      mode: 'conference',
      scenario: 'networking',
      level: 'B1',
      langPair: 'EN->JA',
      briefing: {
        title: 'Tokyo AI Meetup & Kenji Chat',
        summary: ['Discussed BLE streaming under 180ms'],
        contacts: [
          { name: 'Kenji <Sato>', role: 'Staff Engineer', company: 'EdgeLabs', contact: '@kenji_edge' },
        ],
        highlights: ['Latency budget: 180ms end-to-end'],
        actionItems: ['Email BLE power benchmarks'],
        keyTerms: ['Edge inference', 'BLE deltas'],
        followUpDraft: 'Nice meeting you, Kenji!',
      },
    });
    assert.match(briefingHtml, /Parley · Conference Summary/);
    assert.doesNotMatch(briefingHtml, /· B1 ·/);
    assert.match(briefingHtml, /Kenji &lt;Sato&gt;<\/b> — Staff Engineer @ EdgeLabs/);
    assert.match(briefingHtml, /@kenji_edge/);
    assert.match(briefingHtml, /People, Companies &amp; Roles/);
    assert.match(briefingHtml, /Key Details/);
    assert.match(briefingHtml, /Latency budget: 180ms end-to-end/);
    assert.match(briefingHtml, /Follow-Up Draft/);

    const liveChatHtml = formatTelegramCardHtml({
      kind: 'briefing',
      mode: 'conversation',
      langPair: 'ES->EN',
      briefing: {
        title: 'Intro with Sofia',
        summary: ['Met Sofia at Booth 4'],
        contacts: [{ name: 'Sofia', roleOrCompany: 'PM @ CloudScale' }],
        actionItems: [],
        keyTerms: [],
      },
    });
    assert.match(liveChatHtml, /Parley · Live Chat Summary/);
    assert.match(liveChatHtml, /Sofia<\/b> — PM @ CloudScale/);

    const noContactHtml = formatTelegramCardHtml({
      kind: 'briefing',
      briefing: {
        title: 'Solo Keynote',
        summary: ['Covered edge deployment'],
        contacts: [],
        actionItems: [],
        keyTerms: [],
      },
    });
    assert.doesNotMatch(noContactHtml, /People, Companies &amp; Roles/);
    assert.doesNotMatch(noContactHtml, /Key Details/);
    assert.doesNotMatch(noContactHtml, /Action Items/);
  });

  it('fails closed when Telegram credentials are unconfigured', async () => {
    const cfg = loadConfig({});
    const client = createTelegramClient(cfg);
    assert.equal(client.isConfigured(), false);
    assert.deepEqual(await client.getStatus(), { configured: false });
    await assert.rejects(() => client.sendCard({ kind: 'phrase', phrase: 'Hi' }), TelegramNotConfiguredError);
    await assert.rejects(() => client.syncCommands(), TelegramNotConfiguredError);
  });

  it('sends cards and syncs updates using safeFetch injection cleanly', async () => {
    const cfg = loadConfig({
      TELEGRAM_BOT_TOKEN: '123456:fake-test-token',
      TELEGRAM_CHAT_ID: '12345',
      UPSTREAM_ALLOWED_HOSTS: 'api.telegram.org',
    });
    const calls: string[] = [];
    const client = createTelegramClient(cfg, async (target) => {
      const url = target.toString();
      calls.push(url);
      if (url.endsWith('/sendMessage')) {
        return new Response(JSON.stringify({ ok: true, result: { message_id: 42, date: 1700000000 } }), {
          status: 200,
        });
      }
      if (url.endsWith('/getUpdates')) {
        return new Response(
          JSON.stringify({
            ok: true,
            result: [{ update_id: 500, message: { chat: { id: 12345 }, text: '/cue Latency slide' } }],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true, result: { username: 'ParleyG2Bot' } }), { status: 200 });
    });

    const status = await client.getStatus();
    assert.deepEqual(status, { configured: true, botUsername: 'ParleyG2Bot' });

    const sent = await client.sendCard({ kind: 'phrase', phrase: 'Could we compare benchmarks?' });
    assert.equal(sent.messageId, 42);

    const synced = await client.syncCommands();
    assert.deepEqual(synced.cues, ['Latency slide']);
    assert.equal(calls.length, 3);
  });
});

describe('findStartUpdate (viewer deep-link pairing)', () => {
  const nonce = 'AbCdEf0123456789_-xy';
  const upd = (text: string, chat: Record<string, unknown>) => ({ update_id: 1, message: { text, chat } });

  it('returns the private chat that sent /start <nonce>', () => {
    const found = findStartUpdate([upd(`/start ${nonce}`, { id: 4242, type: 'private', first_name: 'Ana' })], nonce);
    assert.deepEqual(found, { chatId: '4242', name: 'Ana' });
  });

  it('ignores other nonces, groups, and malformed nonces', () => {
    assert.equal(findStartUpdate([upd('/start someoneElse1234567', { id: 1, type: 'private' })], nonce), null);
    assert.equal(findStartUpdate([upd(`/start ${nonce}`, { id: -100, type: 'group' })], nonce), null);
    assert.equal(findStartUpdate([upd('/start short', { id: 1, type: 'private' })], 'short'), null);
  });
});
