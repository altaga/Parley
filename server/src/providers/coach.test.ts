import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig } from '../config.js';
import { DEFAULT_SESSION_CONFIG } from '../domain/protocol.js';
import {
  buildMiniMaxRequestOptions,
  CoachNotConfiguredError,
  createCoachProvider,
  createThinkStreamFilter,
  isCleanTargetText,
  parseCoachLine,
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
});
