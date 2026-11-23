import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fitMultiline, fitSingleLine } from './textFit.js';

describe('textFit pixel layout guards', () => {
  it('truncates single lines within inner pixel width budget', () => {
    const fitted = fitSingleLine(
      'This is an extra long conference header that would overflow 576 pixels on Even Realities G2 smart glasses display.',
      240,
      4,
    );
    assert.ok(fitted.length > 0 && fitted.length < 70);
  });

  it('caps multiline content height to container line capacity and preserves tail in tailMode', () => {
    const lines = Array.from({ length: 12 }, (_, i) => `Line ${i + 1} translated speech content`).join('\n');
    const headFit = fitMultiline(lines, 576, 120, 6, false);
    const tailFit = fitMultiline(lines, 576, 120, 6, true);

    assert.ok(headFit.split('\n').length <= 4);
    assert.ok(tailFit.split('\n').length <= 4);
    assert.ok(headFit.includes('Line 1'));
    assert.ok(tailFit.includes('Line 12'));
  });
});
