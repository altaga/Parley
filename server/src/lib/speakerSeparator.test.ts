import assert from 'node:assert/strict';
import test from 'node:test';
import { SpeakerSeparator, computeTextOverlap } from './speakerSeparator.js';
import { extractDominantSpeaker } from '../providers/stt.js';

test('computeTextOverlap handles English and Japanese punctuation and casing', () => {
  assert.equal(
    computeTextOverlap('Yes, let us follow up on Tuesday.', 'yes let us follow up on tuesday'),
    1,
  );
  assert.ok(
    computeTextOverlap('来週の火曜日にまたお話ししましょう。', '来週の火曜日にお話ししましょう') >= 0.62,
  );
  assert.ok(computeTextOverlap('What time is the flight?', 'We should review the contract.') < 0.25);
});

test('SpeakerSeparator catches self-echo within 12s TTL and expires after TTL', () => {
  const sep = new SpeakerSeparator();
  const t0 = 100_000;
  sep.recordShownSuggestions(['Yes, let us meet on Tuesday afternoon.'], t0);

  const hit = sep.classify('Yes let us meet on Tuesday afternoon', undefined, t0 + 3_000);
  assert.equal(hit.speaker, 'self');
  assert.equal(hit.reason, 'echo');
  assert.ok((hit.overlapScore ?? 0) >= 0.62);

  // Short partner backchannel should not trigger false positive echo
  const shortPartner = sep.classify('Yes', undefined, t0 + 4_000);
  assert.equal(shortPartner.speaker, 'other');
  assert.equal(shortPartner.reason, 'default_other');

  // After 12s TTL, the suggestion expires
  const expired = sep.classify('Yes, let us meet on Tuesday afternoon.', undefined, t0 + 12_500);
  assert.equal(expired.speaker, 'other');
  assert.equal(expired.reason, 'default_other');
});

test('SpeakerSeparator locks selfSpeakerId after echo and separates future turns by speakerId', () => {
  const sep = new SpeakerSeparator();
  const t0 = 200_000;
  sep.recordShownSuggestions(['わかりました、資料を送ります。'], t0);

  // Partner speaks first (speaker 0)
  const firstOther = sep.classify('いつ資料を送ってもらえますか？', { speakerId: 0, peakRms: 0.05 }, t0 + 500);
  assert.equal(firstOther.speaker, 'other');
  assert.equal(firstOther.reason, 'default_other');

  // Wearer repeats shown Japanese suggestion (speaker 1) -> echo locks speakerId 1 as self
  const wearerEcho = sep.classify('わかりました資料を送ります', { speakerId: 1, peakRms: 0.06 }, t0 + 2_000);
  assert.equal(wearerEcho.speaker, 'self');
  assert.equal(wearerEcho.reason, 'echo');
  assert.equal(sep.getLockedSelfSpeakerId(), 1);

  // Subsequent non-echo utterance from speaker 1 -> diarize_self
  const wearerFreeSpeech = sep.classify('明日の午前中で大丈夫です。', { speakerId: 1, peakRms: 0.06 }, t0 + 20_000);
  assert.equal(wearerFreeSpeech.speaker, 'self');
  assert.equal(wearerFreeSpeech.reason, 'diarize_self');

  // Subsequent utterance from speaker 0 -> diarize_other
  const partnerNext = sep.classify('ありがとうございます。', { speakerId: 0, peakRms: 0.05 }, t0 + 22_000);
  assert.equal(partnerNext.speaker, 'other');
  assert.equal(partnerNext.reason, 'diarize_other');
});

test('SpeakerSeparator locks loudest near-field speaker when RMS asymmetry >= 1.8x and mean >= 0.08', () => {
  const sep = new SpeakerSeparator();
  const t0 = 300_000;

  // First speaker (remote/partner) quiet
  const partner1 = sep.classify('Can you hear me okay?', { speakerId: 0, peakRms: 0.04 }, t0);
  assert.equal(partner1.speaker, 'other');
  assert.equal(partner1.reason, 'default_other');

  // Second speaker (wearer close to temple mic) >= 1.8x louder and >= 0.08
  const wearer1 = sep.classify('Yes I can hear you clearly.', { speakerId: 1, peakRms: 0.16 }, t0 + 1_500);
  assert.equal(wearer1.speaker, 'self');
  assert.equal(wearer1.reason, 'rms_lock_self');
  assert.equal(sep.getLockedSelfSpeakerId(), 1);

  // Follow-up from speaker 0 stays other
  const partner2 = sep.classify('Great, let us start.', { speakerId: 0, peakRms: 0.04 }, t0 + 3_000);
  assert.equal(partner2.speaker, 'other');
  assert.equal(partner2.reason, 'diarize_other');
});

test('extractDominantSpeaker returns majority speaker across Deepgram word tokens', () => {
  assert.equal(extractDominantSpeaker(undefined), undefined);
  assert.equal(extractDominantSpeaker([]), undefined);
  assert.equal(
    extractDominantSpeaker([{ speaker: 1 }, { speaker: 0 }, { speaker: 1 }, { speaker: 1 }]),
    1,
  );
  assert.equal(extractDominantSpeaker([{ speaker: 2 }, { speaker: 2 }, { speaker: 0 }]), 2);
});

test('SpeakerSeparator matches spoken Japanese against Romaji (日本語) suggestions', () => {
  const sep = new SpeakerSeparator();
  const t0 = 400_000;
  sep.recordShownSuggestions(['Hontou ni kimochi ii desu ne! (本当に気持ちいいですね！)'], t0);
  const res = sep.classify('本当に気持ちいいですね', { speakerId: 1, peakRms: 0.08 }, t0 + 2_000);
  assert.equal(res.speaker, 'self');
  assert.equal(res.reason, 'echo');
});
