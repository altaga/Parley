import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { encodePcm16ToWav } from './audio.js';

describe('encodePcm16ToWav', () => {
  it('writes a valid 44-byte RIFF/WAVE PCM s16le 16kHz mono header', () => {
    const pcm = new Uint8Array([0x10, 0x00, 0xf0, 0xff]);
    const wav = encodePcm16ToWav(pcm, 16_000, 1);
    assert.equal(wav.byteLength, 48);

    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const ascii = (start: number, len: number) =>
      String.fromCharCode(...wav.subarray(start, start + len));
    assert.equal(ascii(0, 4), 'RIFF');
    assert.equal(view.getUint32(4, true), 40);
    assert.equal(ascii(8, 4), 'WAVE');
    assert.equal(ascii(12, 4), 'fmt ');
    assert.equal(view.getUint32(24, true), 16_000);
    assert.equal(view.getUint16(34, true), 16);
    assert.equal(ascii(36, 4), 'data');
    assert.equal(view.getUint32(40, true), 4);
  });
});
