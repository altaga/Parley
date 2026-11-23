import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getPlacementQuestions,
  LANGUAGE_PAIRS,
  MODES,
  SCENARIOS,
  scorePlacementTest,
} from './catalog.js';

describe('domain catalog and adaptive placement test', () => {
  it('defines all 4 G2 operating modes, 8+1 scenarios, and all 5 languages', () => {
    assert.deepEqual(
      MODES.map((m) => m.id),
      ['conversation', 'conference', 'presenter', 'bridge'],
    );
    assert.equal(SCENARIOS.length, 9);
    assert.ok(SCENARIOS.some((s) => s.id === 'custom'));
    const targets = new Set(LANGUAGE_PAIRS.map((p) => p.targetLang));
    for (const lang of ['en', 'ja', 'es', 'fr', 'de'] as const) {
      assert.ok(targets.has(lang));
    }
  });

  it('scores 10-question banks accurately across A2, B1, B2, and C1', () => {
    for (const lang of ['en', 'ja', 'es'] as const) {
      const qs = getPlacementQuestions(lang);
      assert.equal(qs.length, 10);

      const allWrong = qs.map((q) => ((q.correctIndex + 1) % 3) as number);
      assert.equal(scorePlacementTest(allWrong, qs).level, 'A2');

      const mid = qs.map((q, i) => (i < 5 ? q.correctIndex : ((q.correctIndex + 1) % 3)));
      assert.equal(scorePlacementTest(mid, qs).level, 'B1');

      const upper = qs.map((q, i) => (i < 7 ? q.correctIndex : ((q.correctIndex + 1) % 3)));
      assert.equal(scorePlacementTest(upper, qs).level, 'B2');

      const top = qs.map((q) => q.correctIndex);
      assert.equal(scorePlacementTest(top, qs).level, 'C1');
    }
  });
});
