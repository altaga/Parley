import {
  DEFAULT_THRESHOLD,
  ENROLL_MS,
  ENROLL_EARLY_CHECK_AFTER_MS,
  ENROLL_EARLY_CHECK_EVERY_MS,
  ENROLL_PASSPHRASE,
  MIC_CONSTRAINTS,
  PITCH_TOLERANCE,
  TARGET_SR,
  clearVoiceProfile,
  cosineSimilarity,
  encodePcm16kWav,
  extractVoiceprint,
  loadVoiceProfile,
  profilePrintVector,
  saveVoiceProfile,
  scoreAgainstProfile,
  scorePassphraseMatch,
  stripSelfVoice,
} from './voiceprint.js';

const COMPARE_MS = 4000;

const $ = (id) => document.getElementById(id);

/** @type {import('./voiceprint.js').VoiceProfile | null} */
let profile = loadVoiceProfile();
/** @type {MediaStream | null} */
let stream = null;
/** @type {AudioContext | null} */
let audioCtx = null;
/** @type {ScriptProcessorNode | null} */
let processor = null;
/** @type {MediaStreamAudioSourceNode | null} */
let source = null;
/** @type {GainNode | null} */
let mute = null;

let mode = 'idle';
let enrollSamples = [];
let enrollStartedAt = 0;
let enrollPhraseCheckInFlight = false;
let enrollLastPhraseCheckAt = 0;
let enrollGen = 0;
let ring = new Float32Array(0);
let lastDecisionAt = 0;
/** @type {'me' | 'friend' | null} */
let recTarget = null;
let recSamples = [];
let recStartedAt = 0;
/** @type {{ me: Float32Array | null, friend: Float32Array | null }} */
const compareSamples = { me: null, friend: null };

/** Threshold from the slider — local to this page; Live Chat always uses DEFAULT_THRESHOLD. */
function testThreshold() {
  const v = Number($('threshold').value);
  return Number.isFinite(v) ? v : DEFAULT_THRESHOLD;
}

function formatPitch(hz) {
  return hz ? `${Math.round(hz)} Hz` : '—';
}

/** "+12% ✓" style delta of a pitch against the enrolled pitch. */
function pitchDelta(hz) {
  if (!profile?.pitchHz || !hz) return '—';
  const d = hz / profile.pitchHz - 1;
  const ok = Math.abs(d) <= PITCH_TOLERANCE;
  return `${d >= 0 ? '+' : ''}${Math.round(d * 100)}% ${ok ? '(like you)' : '(different)'}`;
}

function showGate(msg) {
  $('gate').hidden = false;
  $('lab').hidden = true;
  $('status').textContent = 'Locked';
  const err = $('gate-error');
  if (msg) {
    err.textContent = msg;
    err.hidden = false;
  } else {
    err.hidden = true;
  }
}

function showLab() {
  $('gate').hidden = true;
  $('lab').hidden = false;
  $('status').textContent = profile ? 'Profile loaded' : 'Ready';
  syncProfileUi();
}

function setVerdict(eyebrow, main, detail, tone) {
  const box = document.querySelector('.test-verdict');
  box.classList.remove('pass', 'filter', 'idle');
  box.classList.add(tone);
  $('verdict-eyebrow').textContent = eyebrow;
  $('verdict').textContent = main;
  $('verdict-detail').textContent = detail;
}

function pushLog(text) {
  const log = $('log');
  const li = document.createElement('li');
  li.textContent = `${new Date().toLocaleTimeString()} · ${text}`;
  log.prepend(li);
  while (log.children.length > 12) log.lastElementChild?.remove();
}

function syncProfileUi() {
  const threshold = DEFAULT_THRESHOLD;
  $('live-threshold').textContent = DEFAULT_THRESHOLD.toFixed(2);
  $('threshold-val').textContent = testThreshold().toFixed(2);
  $('listen-btn').disabled = !profile;
  $('clear-btn').disabled = !profile;
  if (profile) {
    $('enroll-note').textContent = `Saved · ${profile.frames || '?'} frames · pitch ${formatPitch(profile.pitchHz)} · threshold ${threshold.toFixed(2)} · ${new Date(profile.enrolledAt).toLocaleString()}`;
    $('enroll-meter').style.inlineSize = '100%';
    setVerdict('LOADED', 'Browser profile ready', 'Same print the emulator Live Chat will use. Start listening to verify.', 'idle');
  } else {
    $('enroll-note').textContent = 'No voiceprint yet.';
    $('enroll-meter').style.inlineSize = '0%';
    setVerdict('WAITING', 'Enroll first', 'Capture your voiceprint before testing the filter.', 'idle');
  }
  renderCompare();
}

function downsample(input, fromRate) {
  if (fromRate === TARGET_SR) return Float32Array.from(input);
  const ratio = fromRate / TARGET_SR;
  const outLen = Math.floor(input.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i += 1) out[i] = input[Math.floor(i * ratio)] || 0;
  return out;
}

function appendRing(chunk) {
  const next = new Float32Array(ring.length + chunk.length);
  next.set(ring, 0);
  next.set(chunk, ring.length);
  const keep = TARGET_SR * 2;
  ring = next.length > keep ? next.slice(next.length - keep) : next;
}

async function ensureMic() {
  if (stream) return;
  stream = await navigator.mediaDevices.getUserMedia({ audio: { ...MIC_CONSTRAINTS } });
  const Ctx = window.AudioContext || window.webkitAudioContext;
  audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') await audioCtx.resume();
  source = audioCtx.createMediaStreamSource(stream);
  processor = audioCtx.createScriptProcessor(4096, 1, 1);
  mute = audioCtx.createGain();
  mute.gain.value = 0;
  processor.onaudioprocess = onAudio;
  source.connect(processor);
  processor.connect(mute);
  mute.connect(audioCtx.destination);
}

function teardownMic() {
  mode = 'idle';
  try { processor?.disconnect(); } catch { /* ignore */ }
  try { source?.disconnect(); } catch { /* ignore */ }
  try { mute?.disconnect(); } catch { /* ignore */ }
  processor = null;
  source = null;
  mute = null;
  if (audioCtx) {
    void audioCtx.close().catch(() => undefined);
    audioCtx = null;
  }
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
  ring = new Float32Array(0);
  enrollSamples = [];
  recTarget = null;
  recSamples = [];
  $('listen-btn').disabled = !profile;
  $('stop-btn').disabled = true;
  $('enroll-btn').disabled = false;
  $('rec-me-btn').disabled = false;
  $('rec-friend-btn').disabled = false;
}

function onAudio(ev) {
  if (!audioCtx || mode === 'idle') return;
  const mono = downsample(ev.inputBuffer.getChannelData(0), audioCtx.sampleRate);

  if (mode === 'enroll') {
    enrollSamples.push(Float32Array.from(mono));
    const elapsed = Date.now() - enrollStartedAt;
    $('enroll-meter').style.inlineSize = `${Math.min(100, (elapsed / ENROLL_MS) * 100)}%`;
    $('enroll-note').textContent = `Listening for the line… ${Math.ceil((ENROLL_MS - elapsed) / 1000)}s left (early stop OK).`;
    if (elapsed >= ENROLL_MS) finishEnroll();
    else void maybeEarlyFinishTestEnroll(enrollGen);
    return;
  }

  if (mode === 'record' && recTarget) {
    recSamples.push(Float32Array.from(mono));
    const elapsed = Date.now() - recStartedAt;
    $('rec-meter').style.inlineSize = `${Math.min(100, (elapsed / COMPARE_MS) * 100)}%`;
    $('rec-note').textContent = `Recording ${recTarget === 'me' ? 'ME' : 'FRIEND'}… ${Math.ceil((COMPARE_MS - elapsed) / 1000)}s`;
    if (elapsed >= COMPARE_MS) finishCompareRecording();
    return;
  }

  if (mode === 'listen' && profile) {
    appendRing(mono);
    const now = Date.now();
    if (now - lastDecisionAt < 450) return;
    lastDecisionAt = now;
    if (ring.length < TARGET_SR * 0.7) return;

    const thr = testThreshold();
    const result = scoreAgainstProfile(ring, TARGET_SR, profile, thr);
    $('rms').textContent = result.peakRms.toFixed(3);
    if (result.frames < 6) {
      setVerdict('QUIET', 'Not enough voice', 'Speak a bit louder or closer to the mic.', 'idle');
      $('score').textContent = '—';
      $('corr').textContent = '—';
      $('pitch').textContent = '—';
      return;
    }
    const pitch = result.pitchHz;
    const isSelf = result.match;
    $('score').textContent = result.score.toFixed(3);
    $('corr').textContent = pitchDelta(pitch);
    $('pitch').textContent = formatPitch(pitch);
    const extra = `${formatPitch(pitch)} ${pitchDelta(pitch)}`;
    if (isSelf) {
      setVerdict('FILTERED', 'YOU (self)', 'Matches enrolled voiceprint — would skip coach.', 'filter');
      pushLog(`SELF ${result.score.toFixed(3)} ≥ ${thr.toFixed(2)} + pitch · ${extra}`);
    } else {
      setVerdict('PASS', 'OTHER (partner)', 'Does not match your print — would run coach.', 'pass');
      pushLog(`OTHER ${result.score.toFixed(3)}${result.score >= thr ? ' (pitch differs)' : ` < ${thr.toFixed(2)}`} · ${extra}`);
    }
  }
}

function analyzeSample(pcm) {
  const { print, frames, peakRms, pitchHz } = extractVoiceprint(pcm, TARGET_SR);
  const profVec = profile ? profilePrintVector(profile) : null;
  // Same window-by-window decision Live Chat makes before sending audio to Deepgram.
  const live = profile && print ? stripSelfVoice(pcm, profile) : null;
  return {
    print,
    frames,
    peakRms,
    pitch: pitchHz,
    score: profVec && print ? cosineSimilarity(profVec, print) : null,
    live,
  };
}

function cell(text, className) {
  const td = document.createElement('td');
  td.textContent = text;
  if (className) td.className = className;
  return td;
}

function renderCompare() {
  const body = $('compare-body');
  const rows = [];
  const results = {};
  for (const key of /** @type {const} */ (['me', 'friend'])) {
    const pcm = compareSamples[key];
    if (!pcm) continue;
    const r = analyzeSample(pcm);
    results[key] = r;
    const tr = document.createElement('tr');
    tr.append(cell(key === 'me' ? 'ME' : 'FRIEND'));
    if (!r.print) {
      tr.append(cell('too quiet'), cell('—'), cell('—'), cell(formatPitch(r.pitch)), cell(String(r.frames)));
    } else if (r.score === null) {
      tr.append(cell('no profile'), cell('—'), cell('—'), cell(formatPitch(r.pitch)), cell(String(r.frames)));
    } else {
      const total = r.live.windows.length;
      const self = r.live.droppedSelf > 0 && r.live.keptVoiced === 0;
      const label = self
        ? `YOU · ${r.live.droppedSelf}/${total} dropped`
        : `OTHER · ${r.live.droppedSelf}/${total} dropped`;
      tr.append(
        cell(r.score.toFixed(3)),
        cell(label, self ? 'is-self' : 'is-other'),
        cell(pitchDelta(r.pitch)),
        cell(formatPitch(r.pitch)),
        cell(String(r.frames)),
      );
    }
    rows.push(tr);
  }
  if (rows.length === 0) {
    const tr = document.createElement('tr');
    const td = cell('Record both samples to compare.', 'muted');
    td.colSpan = 6;
    tr.append(td);
    rows.push(tr);
  }
  body.replaceChildren(...rows);

  const summary = $('compare-summary');
  const me = results.me;
  const friend = results.friend;
  if (me?.print && friend?.print) {
    const directCos = cosineSimilarity(me.print, friend.print);
    const pitchGap =
      me.pitch && friend.pitch
        ? `${Math.round((Math.abs(me.pitch - friend.pitch) / Math.min(me.pitch, friend.pitch)) * 100)}% apart`
        : 'pitch unclear';
    const gap = me.score !== null && friend.score !== null ? (me.score - friend.score).toFixed(3) : '—';
    summary.textContent =
      `ME vs FRIEND directly: spectral score ${directCos.toFixed(3)} · ` +
      `pitch ${formatPitch(me.pitch)} vs ${formatPitch(friend.pitch)} (${pitchGap}). ` +
      `Margin between you and friend on the filter score: ${gap}.`;
  } else {
    summary.textContent = '';
  }
}

function finishCompareRecording() {
  if (mode !== 'record' || !recTarget) return;
  const total = recSamples.reduce((n, c) => n + c.length, 0);
  const pcm = new Float32Array(total);
  let o = 0;
  for (const c of recSamples) {
    pcm.set(c, o);
    o += c.length;
  }
  const who = recTarget;
  compareSamples[who] = pcm;
  teardownMic();
  $('rec-meter').style.inlineSize = '0%';
  $('rec-note').textContent = `${who === 'me' ? 'ME' : 'FRIEND'} recorded (${(total / TARGET_SR).toFixed(1)}s).`;
  renderCompare();
}

async function startCompareRecording(who) {
  if (mode !== 'idle') stopListen();
  try {
    await ensureMic();
  } catch {
    $('rec-note').textContent = 'Microphone permission denied.';
    return;
  }
  mode = 'record';
  recTarget = who;
  recSamples = [];
  recStartedAt = Date.now();
  $('rec-me-btn').disabled = true;
  $('rec-friend-btn').disabled = true;
  $('listen-btn').disabled = true;
  $('enroll-btn').disabled = true;
}

function mergeEnrollPcm() {
  const totalLen = enrollSamples.reduce((n, c) => n + c.length, 0);
  const pcm = new Float32Array(totalLen);
  let o = 0;
  for (const chunk of enrollSamples) {
    pcm.set(chunk, o);
    o += chunk.length;
  }
  return pcm;
}

async function maybeEarlyFinishTestEnroll(gen) {
  if (mode !== 'enroll' || gen !== enrollGen || enrollPhraseCheckInFlight) return;
  const elapsed = Date.now() - enrollStartedAt;
  if (elapsed < ENROLL_EARLY_CHECK_AFTER_MS) return;
  if (Date.now() - enrollLastPhraseCheckAt < ENROLL_EARLY_CHECK_EVERY_MS) return;
  const pcm = mergeEnrollPcm();
  if (pcm.length < TARGET_SR * 2) return;
  enrollLastPhraseCheckAt = Date.now();
  enrollPhraseCheckInFlight = true;
  try {
    const res = await fetch('/api/stt?lang=en', {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      credentials: 'same-origin',
      body: encodePcm16kWav(pcm),
    });
    if (!res.ok || mode !== 'enroll' || gen !== enrollGen) return;
    const data = await res.json();
    const transcript = Array.isArray(data.utterances)
      ? data.utterances.map((u) => u.text).join(' ').trim()
      : '';
    const match = scorePassphraseMatch(transcript, ENROLL_PASSPHRASE);
    if (!match.ok) return;
    const finalPcm = mergeEnrollPcm();
    enrollSamples = [];
    mode = 'idle';
    $('enroll-btn').disabled = true;
    void verifyAndSaveEnroll(finalPcm, match);
  } catch {
    /* keep recording */
  } finally {
    enrollPhraseCheckInFlight = false;
  }
}

function finishEnroll() {
  if (mode !== 'enroll') return;
  const pcm = mergeEnrollPcm();
  enrollSamples = [];
  mode = 'idle';
  $('enroll-btn').disabled = true;
  $('stop-btn').disabled = true;
  $('enroll-note').textContent = 'Checking enrollment phrase with Deepgram…';
  setVerdict('VERIFYING', 'Checking phrase', 'Transcribing with Deepgram Nova-3…', 'idle');
  void verifyAndSaveEnroll(pcm);
}

async function verifyAndSaveEnroll(pcm, knownMatch = null) {
  const { print, frames, peakRms, pitchHz } = extractVoiceprint(pcm, TARGET_SR);
  if (!print) {
    $('enroll-btn').disabled = false;
    $('enroll-note').textContent = `Enroll failed — too little voiced audio (frames=${frames}, rms=${peakRms.toFixed(3)}).`;
    setVerdict('FAILED', 'No voiceprint', 'Enrollment did not capture enough speech energy.', 'idle');
    teardownMic();
    return;
  }

  let match = knownMatch;
  if (!match) {
    let transcript = '';
    try {
      const res = await fetch('/api/stt?lang=en', {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        credentials: 'same-origin',
        body: encodePcm16kWav(pcm),
      });
      if (!res.ok) throw new Error(res.status === 503 ? 'Speech service unavailable' : 'STT failed');
      const data = await res.json();
      transcript = Array.isArray(data.utterances)
        ? data.utterances.map((u) => u.text).join(' ').trim()
        : '';
    } catch (e) {
      $('enroll-btn').disabled = false;
      $('enroll-note').textContent = e.message || 'Could not verify phrase.';
      setVerdict('FAILED', 'Verify failed', 'Deepgram could not confirm the English line.', 'idle');
      teardownMic();
      return;
    }
    match = scorePassphraseMatch(transcript, ENROLL_PASSPHRASE);
    if (!match.ok) {
      $('enroll-btn').disabled = false;
      const heard = transcript ? `Heard: “${transcript.slice(0, 90)}”` : 'Heard nothing clear.';
      $('enroll-note').textContent = `Phrase not detected (${Math.round(match.score * 100)}%). ${heard}`;
      setVerdict('FAILED', 'Phrase missing', 'Read the English enrollment line and try again.', 'idle');
      teardownMic();
      return;
    }
  }

  profile = saveVoiceProfile({
    version: 1,
    enabled: true,
    threshold: Number($('threshold').value) || DEFAULT_THRESHOLD,
    print: Array.from(print),
    pitchHz,
    enrolledAt: new Date().toISOString(),
    frames,
    passphraseScore: Number(match.score.toFixed(3)),
  });
  $('enroll-btn').disabled = false;
  syncProfileUi();
  setVerdict(
    'ENROLLED',
    `Phrase ${Math.round(match.score * 100)}%`,
    'Stored in this browser for the emulator Live Chat filter.',
    'idle',
  );
  $('status').textContent = 'Profile saved';
  teardownMic();
}

async function startEnroll() {
  try {
    await ensureMic();
  } catch {
    $('enroll-note').textContent = 'Microphone permission denied.';
    return;
  }
  mode = 'enroll';
  enrollSamples = [];
  enrollStartedAt = Date.now();
  enrollLastPhraseCheckAt = 0;
  enrollPhraseCheckInFlight = false;
  enrollGen += 1;
  $('enroll-btn').disabled = true;
  $('listen-btn').disabled = true;
  $('stop-btn').disabled = true;
  $('clear-btn').disabled = true;
  $('enroll-meter').style.inlineSize = '0%';
  const phraseEl = $('enroll-passphrase');
  if (phraseEl) phraseEl.textContent = ENROLL_PASSPHRASE;
  setVerdict('ENROLLING', 'Read the line', 'Finishes early when Deepgram hears it (max 10s).', 'idle');
  $('status').textContent = 'Enrolling…';
}

async function startListen() {
  if (!profile) return;
  try {
    await ensureMic();
  } catch {
    setVerdict('ERROR', 'Mic blocked', 'Allow microphone access and retry.', 'idle');
    return;
  }
  mode = 'listen';
  ring = new Float32Array(0);
  lastDecisionAt = 0;
  $('listen-btn').disabled = true;
  $('enroll-btn').disabled = true;
  $('stop-btn').disabled = false;
  setVerdict('LISTENING', 'Say something', 'Your voice should FILTER; another person should PASS.', 'idle');
  $('status').textContent = 'Listening';
}

function stopListen() {
  teardownMic();
  setVerdict('STOPPED', 'Listening paused', profile ? 'Profile kept in this browser.' : 'Enroll first.', 'idle');
  $('status').textContent = profile ? 'Profile loaded' : 'Ready';
  $('score').textContent = '—';
  $('rms').textContent = '—';
}

function clearPrint() {
  stopListen();
  clearVoiceProfile();
  profile = null;
  $('log').replaceChildren();
  syncProfileUi();
}

$('threshold').addEventListener('input', () => {
  $('threshold-val').textContent = testThreshold().toFixed(2);
  renderCompare();
});

$('rec-me-btn').addEventListener('click', () => {
  void startCompareRecording('me');
});
$('rec-friend-btn').addEventListener('click', () => {
  void startCompareRecording('friend');
});
$('rec-clear-btn').addEventListener('click', () => {
  compareSamples.me = null;
  compareSamples.friend = null;
  $('rec-note').textContent = 'No samples yet.';
  renderCompare();
});

$('enroll-btn').addEventListener('click', () => {
  void startEnroll();
});
$('listen-btn').addEventListener('click', () => {
  void startListen();
});
$('stop-btn').addEventListener('click', stopListen);
$('clear-btn').addEventListener('click', clearPrint);

$('gate-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('gate-error');
  err.hidden = true;
  try {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ code: $('code').value }),
    });
    $('code').value = '';
    if (res.ok) {
      showLab();
      return;
    }
    err.textContent = res.status === 429 ? 'Too many attempts. Wait a few minutes.' : 'Invalid code.';
  } catch {
    err.textContent = 'Could not reach the server.';
  }
  err.hidden = false;
});

async function boot() {
  try {
    const res = await fetch('/api/auth', { credentials: 'same-origin' });
    const data = await res.json();
    if (data.authenticated) {
      showLab();
      return;
    }
    // Public demo: code-less session while the backend's open-access switch is on.
    const anon = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ anonymous: true }),
    });
    if (anon.ok) showLab();
    else showGate();
  } catch {
    showGate('Could not reach the server.');
  }
}

void boot();
