import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig } from '../config.js';
import { DEFAULT_SESSION_CONFIG, buildSystemPrompt } from '../domain/protocol.js';
import {
  buildMiniMaxRequestOptions,
  buildSessionBriefingPrompts,
  buildTurnMessages,
  CoachNotConfiguredError,
  createCoachProvider,
  createThinkStreamFilter,
  isCleanTargetText,
  parseCoachLine,
  parseSessionBriefingJson,
  stripThinking,
} from './coach.js';

describe('coach streaming think-tag filter, language purity & MiniMax options', () => {
  it('strips complete <think> blocks and split-chunk <think> tags without leaking thought text', () => {
    assert.equal(
      stripThinking('<think>internal reasoning</think>\nGLOSS: Quick cue\n1: Sounds great!'),
      'GLOSS: Quick cue\n1: Sounds great!',
    );

    const filter = createThinkStreamFilter();
    const chunks = ['<thi', 'nk>hidden ', 'reasoning</th', 'ink>\nGLOSS: Ready\n1: Tell me more!'];
    let out = '';
    for (const chunk of chunks) {
      out += filter.push(chunk);
    }
    out += filter.flush();

    assert.equal(out.trim(), 'GLOSS: Ready\n1: Tell me more!');
  });

  it('parses gloss and numbered suggestions incrementally', () => {
    const gotGloss: string[] = [];
    const gotSuggestions: Array<[number, string]> = [];
    const bridgeState = { status: 'unknown' as const, note: '', suggestions: [] };

    const callbacks = {
      onGloss: (g: string) => gotGloss.push(g),
      onSuggestion: (i: 1 | 2 | 3, t: string) => gotSuggestions.push([i, t]),
      onConferenceDelta: () => undefined,
      onBridgeAlert: () => undefined,
    };

    const cfg = { ...DEFAULT_SESSION_CONFIG, targetLang: 'en' as const, nativeLang: 'en' as const };
    parseCoachLine('GLOSS: Asking about BLE latency', cfg, callbacks, bridgeState);
    parseCoachLine('1: What latency target are you aiming for?', cfg, callbacks, bridgeState);
    parseCoachLine('2: How did BLE handle delta compression?', cfg, callbacks, bridgeState);
    parseCoachLine('3: That sounds super fast!', cfg, callbacks, bridgeState);

    assert.deepEqual(gotGloss, ['Asking about BLE latency']);
    assert.equal(gotSuggestions.length, 3);
  });

  it('disables thinking for MiniMax-M3 and falls back to low effort for adaptive models', () => {
    const m3Opts = buildMiniMaxRequestOptions('MiniMax-M3');
    assert.deepEqual(m3Opts.anthropicReasoning, { thinking: { type: 'disabled' } });
    assert.equal(m3Opts.streamMaxTokens, 180);
    assert.equal(m3Opts.takeawaysMaxTokens, 240);

    const flashOpts = buildMiniMaxRequestOptions('MiniMax-M3.1-Flash');
    assert.deepEqual(flashOpts.anthropicReasoning, { output_config: { effort: 'low' } });
    assert.equal(flashOpts.streamMaxTokens, 700);
    assert.equal(flashOpts.takeawaysMaxTokens, 600);
  });

  it('rejects simplified Chinese, Cyrillic and Latin leakage inside Japanese suggestions', () => {
    assert.equal(isCleanTargetText('そうですね、もう少し詳しく教えてください。', 'ja'), true);
    assert.equal(isCleanTargetText('買い物 (かいもの) にいきましたか？', 'ja'), true);
    assert.equal(isCleanTargetText('那我们可以聊聊细节吗？', 'ja'), false);
    assert.equal(isCleanTargetText('これは test です。', 'ja'), false);
    assert.equal(isCleanTargetText('Привет!', 'en'), false);
    assert.equal(isCleanTargetText('MeFf -no, Mall?', 'es'), false);
    assert.equal(isCleanTargetText('WebSocket latency looks solid.', 'es'), true);
    assert.equal(isCleanTargetText('Hontou ni kimochi ii desu ne! (本当に気持ちいいですね！)', 'ja', true), true);
    assert.equal(isCleanTargetText('Oai dekite ureshii desu! (お会いできて嬉しいです！)', 'ja', true), true);
    assert.equal(isCleanTargetText('O-mei dekite ureshii desu! (お会いできて嬉しいです！)', 'ja', true), false);
    assert.equal(isCleanTargetText('Toukyou kara came mashita. (東京から来ました。)', 'ja', true), false);
    assert.equal(isCleanTargetText('これは test です。', 'ja', true), false);
    assert.equal(isCleanTargetText('Hontou ni kimochi ii desu ne! (那我们可以？)', 'ja', true), false);
  });

  it('fails closed when MINIMAX_API_KEY is missing', async () => {
    const cfg = loadConfig({});
    const coach = createCoachProvider(cfg);
    assert.equal(coach.providerName, 'unconfigured');
    await assert.rejects(
      () =>
        coach.streamTurn(
          'Hello',
          [],
          DEFAULT_SESSION_CONFIG,
          {
            onGloss: () => undefined,
            onSuggestion: () => undefined,
            onConferenceDelta: () => undefined,
            onBridgeAlert: () => undefined,
          },
          AbortSignal.timeout(1000),
        ),
      CoachNotConfiguredError,
    );
  });

  it('parses SessionBriefing JSON cleanly, strips <think>/fences, and caps arrays', () => {
    const raw = `<think>extracting contacts</think>\n\`\`\`json
{
  "title": "Edge AI Hardware Talk",
  "summary": ["Bullet 1", "Bullet 2", "Bullet 3", "Bullet 4", "Bullet 5", "Overflow 6"],
  "contacts": [
    {"name": "Kenji Sato", "role": "Staff Eng", "company": "EdgeLabs", "contact": "kenji@edgelabs.dev"},
    {"name": "", "roleOrCompany": "ignored"}
  ],
  "highlights": ["180ms BLE latency", "Launch Q2 2026"],
  "actionItems": ["Send SDK benchmark link"],
  "keyTerms": ["BLE", "Edge Inference"],
  "followUpDraft": "Kenji-san, great talk—sharing our benchmark repo here!"
}
\`\`\``;
    const briefing = parseSessionBriefingJson(raw);
    assert.equal(briefing.title, 'Edge AI Hardware Talk');
    assert.equal(briefing.summary.length, 5);
    assert.equal(briefing.contacts.length, 1);
    assert.equal(briefing.contacts[0]?.name, 'Kenji Sato');
    assert.equal(briefing.contacts[0]?.role, 'Staff Eng');
    assert.equal(briefing.contacts[0]?.company, 'EdgeLabs');
    assert.equal(briefing.contacts[0]?.contact, 'kenji@edgelabs.dev');
    assert.deepEqual(briefing.highlights, ['180ms BLE latency', 'Launch Q2 2026']);
    assert.deepEqual(briefing.actionItems, ['Send SDK benchmark link']);
    assert.equal(briefing.followUpDraft, 'Kenji-san, great talk—sharing our benchmark repo here!');

    const emptyContacts = parseSessionBriefingJson('{"title":"Quick Chat","summary":["Discussed latency"],"contacts":[],"actionItems":[],"keyTerms":[]}');
    assert.equal(emptyContacts.contacts.length, 0);

    const leakedDraft = parseSessionBriefingJson(
      '{"title":"Tokyo Meetup","summary":["BLE latency test"],"contacts":[],"actionItems":[],"keyTerms":[],"followUpDraft":"今日はお会いできて、很有になりました。"}',
      'ja',
    );
    assert.equal(leakedDraft.followUpDraft, undefined);

    const englishHeaderDraft = parseSessionBriefingJson(
      '{"title":"Tokyo Meetup","summary":["BLE latency test"],"contacts":[],"actionItems":[],"keyTerms":[],"followUpDraft":"Kenjiさん subjected: オンデバイス量子化のベンチマーク結果を金曜日に共有します。"}',
      'ja',
    );
    assert.equal(englishHeaderDraft.followUpDraft, undefined);

    const cleanJaDraft = parseSessionBriefingJson(
      '{"title":"Tokyo Meetup","summary":["BLE latency test"],"contacts":[],"actionItems":[],"keyTerms":[],"followUpDraft":"Kenjiさん、本日はありがとうございました。金曜日に結果をお送りします。"}',
      'ja',
    );
    assert.equal(cleanJaDraft.followUpDraft, 'Kenjiさん、本日はありがとうございました。金曜日に結果をお送りします。');
  });

  it('keeps self history inside user context and deduplicates the trailing partner utterance', () => {
    const cfg = { ...DEFAULT_SESSION_CONFIG, targetLang: 'es' as const, nativeLang: 'en' as const };
    const msgs = buildTurnMessages(
      'Hoy me queda muy bien a las 5 de la tarde',
      [
        { speaker: 'other', text: 'A qué hora nos vemos hoy?', ts: 1 },
        { speaker: 'self', text: 'Nos vemos a las cinco', ts: 2 },
        { speaker: 'other', text: 'Hoy me queda muy bien a las 5 de la tarde', ts: 3 },
      ],
      cfg,
    );

    assert.ok(msgs.length >= 1);
    const last = msgs.at(-1);
    assert.equal(last?.role, 'user');
    assert.ok(msgs.every((m) => m.role !== 'assistant' || !m.content.includes('Nos vemos a las cinco')));
    assert.match(last?.content ?? '', /Partner: A qué hora nos vemos hoy\?/);
    assert.match(last?.content ?? '', /Wearer: Nos vemos a las cinco/);
    assert.equal(
      (last?.content ?? '').match(/Hoy me queda muy bien a las 5 de la tarde/g)?.length,
      1,
    );
  });

  it('keeps wrapped conference translation lines instead of dropping them', () => {
    const got: string[] = [];
    const terms: string[] = [];
    const bridgeState = { status: 'unknown' as const, note: '', suggestions: [] };
    const cfg = {
      ...DEFAULT_SESSION_CONFIG,
      mode: 'conference' as const,
      targetLang: 'es' as const,
      nativeLang: 'en' as const,
    };
    const callbacks = {
      onGloss: () => undefined,
      onSuggestion: () => undefined,
      onConferenceDelta: (t: string, term?: string) => {
        if (t) got.push(t);
        if (term) terms.push(term);
      },
      onBridgeAlert: () => undefined,
    };

    parseCoachLine('TR: We measured latency in three scenarios.', cfg, callbacks, bridgeState);
    parseCoachLine('The bottleneck was Bluetooth, not the model.', cfg, callbacks, bridgeState);
    parseCoachLine('TERM: latencia', cfg, callbacks, bridgeState);

    assert.deepEqual(got, ['We measured latency in three scenarios.', 'The bottleneck was Bluetooth, not the model.']);
    assert.deepEqual(terms, ['latencia']);
  });

  it('normalizes bullet and bold markdown wrappers in parseCoachLine', () => {
    const gotGloss: string[] = [];
    const gotSuggestions: Array<[number, string]> = [];
    const bridgeState = { status: 'unknown' as const, note: '', suggestions: [] };
    const cfg = { ...DEFAULT_SESSION_CONFIG, targetLang: 'es' as const, nativeLang: 'en' as const };
    const callbacks = {
      onGloss: (g: string) => gotGloss.push(g),
      onSuggestion: (i: 1 | 2 | 3, t: string) => gotSuggestions.push([i, t]),
      onConferenceDelta: () => undefined,
      onBridgeAlert: () => undefined,
    };

    parseCoachLine('- **GLOSS:** Fits well at five today', cfg, callbacks, bridgeState);
    parseCoachLine('**1:** ¡Perfecto, a las cinco!', cfg, callbacks, bridgeState);
    parseCoachLine('2: ¿En qué lugar te parece?', cfg, callbacks, bridgeState);

    assert.deepEqual(gotGloss, ['Fits well at five today']);
    assert.deepEqual(gotSuggestions, [
      [1, '¡Perfecto, a las cinco!'],
      [2, '¿En qué lugar te parece?'],
    ]);
  });

  it('handles directional Japanese formatting in conversation mode (EN->JA pure kanji/kana vs JA->EN Romaji + Japanese)', () => {
    const bridgeState1 = { status: 'unknown' as const, note: '', suggestions: [] };
    const glossEnToJa: string[] = [];
    const sugsEnToJa: string[] = [];
    const cfgEnToJa = { ...DEFAULT_SESSION_CONFIG, mode: 'conversation' as const, targetLang: 'en' as const, nativeLang: 'ja' as const };
    parseCoachLine('GLOSS: 今朝のデモはどうだったか聞いています。', cfgEnToJa, {
      onGloss: (g) => glossEnToJa.push(g),
      onSuggestion: (_i, t) => sugsEnToJa.push(t),
      onConferenceDelta: () => undefined,
      onBridgeAlert: () => undefined,
    }, bridgeState1);
    parseCoachLine('1: Really well, they loved the live latency.', cfgEnToJa, {
      onGloss: (g) => glossEnToJa.push(g),
      onSuggestion: (_i, t) => sugsEnToJa.push(t),
      onConferenceDelta: () => undefined,
      onBridgeAlert: () => undefined,
    }, bridgeState1);
    assert.deepEqual(glossEnToJa, ['今朝のデモはどうだったか聞いています。']);
    assert.deepEqual(sugsEnToJa, ['Really well, they loved the live latency.']);

    const glossPunct: string[] = [];
    parseCoachLine(
      'GLOSS: ここで会えて嬉しいです — スマートグラス向けにSDKで何を作っていますか？',
      cfgEnToJa,
      {
        onGloss: (g) => glossPunct.push(g),
        onSuggestion: () => undefined,
        onConferenceDelta: () => undefined,
        onBridgeAlert: () => undefined,
      },
      bridgeState1,
    );
    assert.deepEqual(glossPunct, [
      'ここで会えて嬉しいです — スマートグラス向けにSDKで何を作っていますか？',
    ]);

    const bridgeState2 = { status: 'unknown' as const, note: '', suggestions: [] };
    const glossJaToEn: string[] = [];
    const sugsJaToEn: string[] = [];
    const cfgJaToEn = { ...DEFAULT_SESSION_CONFIG, mode: 'conversation' as const, targetLang: 'ja' as const, nativeLang: 'en' as const };
    const cb2 = {
      onGloss: (g: string) => glossJaToEn.push(g),
      onSuggestion: (_i: 1 | 2 | 3, t: string) => sugsJaToEn.push(t),
      onConferenceDelta: () => undefined,
      onBridgeAlert: () => undefined,
    };
    parseCoachLine('GLOSS: Saying they are happy to meet you today.', cfgJaToEn, cb2, bridgeState2);
    parseCoachLine('1: Kochira koso, ureshii desu! (こちらこそ、嬉しいです！)', cfgJaToEn, cb2, bridgeState2);
    parseCoachLine('2: 今日はよろしくお願いします。', cfgJaToEn, cb2, bridgeState2);
    assert.deepEqual(glossJaToEn, ['Saying they are happy to meet you today.']);
    assert.deepEqual(sugsJaToEn, ['Kochira koso, ureshii desu! (こちらこそ、嬉しいです！)']);
  });

  it('parses bridge/Rescue JA->EN with Romaji (日本語) suggestions and rejects bare kanji lines', () => {
    const bridgeState = { status: 'unknown' as const, note: '', suggestions: [] as string[] };
    const cfg = { ...DEFAULT_SESSION_CONFIG, mode: 'bridge' as const, targetLang: 'ja' as const, nativeLang: 'en' as const };
    const cb = {
      onGloss: () => undefined,
      onSuggestion: () => undefined,
      onConferenceDelta: () => undefined,
      onBridgeAlert: () => undefined,
    };

    parseCoachLine('STATUS: assist', cfg, cb, bridgeState);
    parseCoachLine('NOTE: Polite deferral ("take it back to review").', cfg, cb, bridgeState);
    parseCoachLine('1: Shouchi shimashita, omachi shite imasu. (承知しました、お待ちしています。)', cfg, cb, bridgeState);
    parseCoachLine('2: 承知しました。', cfg, cb, bridgeState);

    assert.equal(bridgeState.status, 'assist');
    assert.equal(bridgeState.note, 'Polite deferral ("take it back to review").');
    assert.deepEqual(bridgeState.suggestions, ['Shouchi shimashita, omachi shite imasu. (承知しました、お待ちしています。)']);
  });

  it('builds strict Output-language summary prompts without conflicting target-language drafts', () => {
    const cfg = {
      ...DEFAULT_SESSION_CONFIG,
      mode: 'conference' as const,
      targetLang: 'es' as const,
      nativeLang: 'en' as const,
    };
    const { systemPrompt, userPrompt } = buildSessionBriefingPrompts(
      [{ speaker: 'other', text: 'Soy Carlos Vega, arquitecto en NovaCloud.', ts: 1 }],
      [],
      cfg,
    );
    assert.match(systemPrompt, /OUTPUT LANGUAGE \(STRICT\):.*strictly in English/i);
    assert.doesNotMatch(systemPrompt, /followUpDraft/);
    assert.match(userPrompt, /Required output language: English/);
    assert.match(userPrompt, /strictly in English \(translating from Spanish as needed\)/);
  });

  it('builds Rescue lifeline system prompt with 3-part card and Romaji rules for JA->EN', () => {
    const prompt = buildSystemPrompt({
      ...DEFAULT_SESSION_CONFIG,
      mode: 'bridge',
      targetLang: 'ja',
      nativeLang: 'en',
    });
    assert.match(prompt, /STATUS: clear/);
    assert.match(prompt, /STATUS: assist/);
    assert.match(prompt, /Rescue intent/);
    assert.match(prompt, /NOTE:/);
    assert.match(prompt, /Romaji \(日本語\)/);
  });
});
