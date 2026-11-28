/** Shared spectral voiceprint helpers for /test and the G2 web emulator. */

export const VOICEPRINT_STORAGE_KEY = 'parley_voiceprint_v1';
export const VOICEPRINT_STORE_KEY = 'parley_voiceprint_v2';
export const DEFAULT_THRESHOLD = 0.93;
/** Bump when the print math changes — older stored prints are discarded (re-enroll). */
export const FEATURE_VERSION = 2;
/** Max relative pitch deviation from the enrolled voice still counted as "you". */
export const PITCH_TOLERANCE = 0.18;
/** One mic setup for enroll, /test and Live Chat so the print is measured on the same channel. */
export const MIC_CONSTRAINTS = Object.freeze({
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: 1,
});
/**
 * Fixed English enrollment line — speak this aloud during enroll.
 * Dense vowel/consonant coverage for spectral self-filter calibration (~5–7 s).
 */
export const ENROLL_PASSPHRASE =
  'My voice stays clear while I read every bright vowel out loud today.';
/** Max enroll window — finishes early once Deepgram confirms the full passphrase. */
export const ENROLL_MS = 10_000;
/** Start live passphrase checks after this much audio (avoid mid-line false completes). */
export const ENROLL_EARLY_CHECK_AFTER_MS = 4500;
/** Minimum gap between live Deepgram passphrase checks. */
export const ENROLL_EARLY_CHECK_EVERY_MS = 1500;
/** Fraction of passphrase words that must appear — high so early-stop needs nearly the full line. */
export const ENROLL_PASSPHRASE_MIN_SCORE = 0.82;
/** Anchor words that strongly confirm the enrollment line (need ≥3). */
export const ENROLL_PASSPHRASE_ANCHORS = ['voice', 'clear', 'bright', 'vowel', 'loud'];
/**
 * Closing words of the line — require most of these so we do not stop after
 * "…bright vowel" before "out loud today" is spoken.
 */
export const ENROLL_PASSPHRASE_TAIL = ['vowel', 'out', 'loud', 'today'];

/** Lowercase, strip accents/punctuation for passphrase matching. */
export function normalizeEnrollText(input) {
  return String(input || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Score how closely a transcript matches the enrollment passphrase.
 * Requires high word coverage + anchors + nearly the full closing tail.
 * @returns {{ score: number, matched: string[], missing: string[], anchorsHit: number, tailHit: number, ok: boolean }}
 */
export function scorePassphraseMatch(transcript, passphrase = ENROLL_PASSPHRASE) {
  const heard = normalizeEnrollText(transcript);
  const target = normalizeEnrollText(passphrase);
  const targetWords = target.split(' ').filter((w) => w.length > 1);
  if (!heard || targetWords.length === 0) {
    return { score: 0, matched: [], missing: targetWords, anchorsHit: 0, tailHit: 0, ok: false };
  }
  const heardWords = new Set(heard.split(' ').filter(Boolean));
  const matched = targetWords.filter((w) => heardWords.has(w));
  const missing = targetWords.filter((w) => !heardWords.has(w));
  const score = matched.length / targetWords.length;
  const anchorsHit = ENROLL_PASSPHRASE_ANCHORS.filter((w) => heardWords.has(w)).length;
  const tailHit = ENROLL_PASSPHRASE_TAIL.filter((w) => heardWords.has(w)).length;
  // Must hear the closing "today" — strongest signal the full line was finished.
  const ok =
    score >= ENROLL_PASSPHRASE_MIN_SCORE &&
    anchorsHit >= 3 &&
    tailHit >= 3 &&
    heardWords.has('today');
  return { score, matched, missing, anchorsHit, tailHit, ok };
}
export const FRAME = 512;
export const HOP = 256;
export const TARGET_SR = 16_000;
export const BANDS = 32;
export const F_MIN = 80;
export const F_MAX = 4000;
export const VOICE_RMS = 0.018;

function hann(n) {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i += 1) w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
  return w;
}

const HANN = hann(FRAME);

function fftRadix2(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < len / 2; j += 1) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + len / 2] * wRe - im[i + j + len / 2] * wIm;
        const vIm = re[i + j + len / 2] * wIm + im[i + j + len / 2] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + len / 2] = uRe - vRe;
        im[i + j + len / 2] = uIm - vIm;
        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }
}

function hzToBin(hz, sampleRate) {
  return Math.max(1, Math.floor((hz * FRAME) / sampleRate));
}

function frameRms(samples, offset) {
  let sum = 0;
  for (let i = 0; i < FRAME; i += 1) {
    const v = samples[offset + i] || 0;
    sum += v * v;
  }
  return Math.sqrt(sum / FRAME);
}

function frameBands(samples, offset, sampleRate) {
  const re = new Float32Array(FRAME);
  const im = new Float32Array(FRAME);
  for (let i = 0; i < FRAME; i += 1) {
    re[i] = (samples[offset + i] || 0) * HANN[i];
  }
  fftRadix2(re, im);

  const binLo = hzToBin(F_MIN, sampleRate);
  const binHi = Math.min(FRAME / 2 - 1, hzToBin(F_MAX, sampleRate));
  const bands = new Float32Array(BANDS);
  const span = binHi - binLo + 1;
  let total = 0;
  for (let b = 0; b < BANDS; b += 1) {
    const start = binLo + Math.floor((b * span) / BANDS);
    const end = binLo + Math.floor(((b + 1) * span) / BANDS) - 1;
    let energy = 0;
    let count = 0;
    for (let k = start; k <= end; k += 1) {
      energy += re[k] * re[k] + im[k] * im[k];
      count += 1;
    }
    bands[b] = energy / Math.max(1, count);
    total += bands[b];
  }
  // Level-invariant: each band becomes its share of the frame's energy before the log,
  // so mic gain / AGC / distance no longer moves the print.
  const inv = total > 0 ? 1 / total : 0;
  for (let b = 0; b < BANDS; b += 1) bands[b] = Math.log(bands[b] * inv + 1e-6);
  return bands;
}

/** Remove the mean, then L2-normalize — cosine of two centered prints is their correlation. */
function centerAndNormalize(vec) {
  let mean = 0;
  for (let i = 0; i < vec.length; i += 1) mean += vec[i];
  mean /= vec.length || 1;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i += 1) out[i] = vec[i] - mean;
  return l2Normalize(out);
}

export function l2Normalize(vec) {
  let sum = 0;
  for (let i = 0; i < vec.length; i += 1) sum += vec[i] * vec[i];
  const norm = Math.sqrt(sum) || 1;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i += 1) out[i] = vec[i] / norm;
  return out;
}

export function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
}

export function downsampleToTarget(input, fromRate, targetRate = TARGET_SR) {
  if (fromRate === targetRate) return Float32Array.from(input);
  const ratio = fromRate / targetRate;
  const outLen = Math.floor(input.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    out[i] = input[Math.floor(i * ratio)] || 0;
  }
  return out;
}

export function extractVoiceprint(pcm, sampleRate = TARGET_SR) {
  const mono = downsampleToTarget(pcm, sampleRate, TARGET_SR);
  const acc = new Float32Array(BANDS);
  let frames = 0;
  let peakRms = 0;
  for (let off = 0; off + FRAME <= mono.length; off += HOP) {
    const rms = frameRms(mono, off);
    if (rms > peakRms) peakRms = rms;
    if (rms < VOICE_RMS) continue;
    const bands = frameBands(mono, off, TARGET_SR);
    for (let i = 0; i < BANDS; i += 1) acc[i] += bands[i];
    frames += 1;
  }
  if (frames < 8) return { print: null, frames, peakRms, pitchHz: null };
  for (let i = 0; i < BANDS; i += 1) acc[i] /= frames;
  return { print: centerAndNormalize(acc), frames, peakRms, pitchHz: estimatePitchHz(mono, TARGET_SR) };
}

/**
 * Pearson correlation of two band vectors (mean removed first).
 * Unlike raw cosine, this ignores the shared positive offset every speech spectrum has,
 * so it reflects spectral *shape* differences between speakers. Diagnostic only.
 */
export function centeredCorrelation(a, b) {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < a.length; i += 1) {
    ma += a[i];
    mb += b[i];
  }
  ma /= a.length;
  mb /= b.length;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    const da = a[i] - ma;
    const db = b[i] - mb;
    dot += da * db;
    na += da * da;
    nb += db * db;
  }
  const denom = Math.sqrt(na * nb);
  return denom > 0 ? dot / denom : 0;
}

const PITCH_FRAME = 640; // 40 ms @ 16 kHz — fits two periods of a 70 Hz voice.
const PITCH_MIN_HZ = 70;
const PITCH_MAX_HZ = 400;

/**
 * Median fundamental frequency (Hz) over voiced frames via normalized autocorrelation.
 * Returns null when too few frames are clearly voiced. Diagnostic only.
 */
export function estimatePitchHz(pcm, sampleRate = TARGET_SR) {
  const x = downsampleToTarget(pcm, sampleRate, TARGET_SR);
  const minLag = Math.floor(TARGET_SR / PITCH_MAX_HZ);
  const maxLag = Math.ceil(TARGET_SR / PITCH_MIN_HZ);
  const pitches = [];
  for (let off = 0; off + PITCH_FRAME + maxLag <= x.length; off += PITCH_FRAME / 2) {
    let energy = 0;
    for (let i = 0; i < PITCH_FRAME; i += 1) energy += x[off + i] * x[off + i];
    if (Math.sqrt(energy / PITCH_FRAME) < VOICE_RMS) continue;
    let bestLag = 0;
    let best = 0;
    for (let lag = minLag; lag <= maxLag; lag += 1) {
      let num = 0;
      let e2 = 0;
      for (let i = 0; i < PITCH_FRAME; i += 1) {
        const v = x[off + i + lag];
        num += x[off + i] * v;
        e2 += v * v;
      }
      const r = num / (Math.sqrt(energy * e2) || 1);
      if (r > best) {
        best = r;
        bestLag = lag;
      }
    }
    if (best >= 0.6 && bestLag > 0) pitches.push(TARGET_SR / bestLag);
  }
  if (pitches.length < 5) return null;
  pitches.sort((p, q) => p - q);
  return pitches[Math.floor(pitches.length / 2)];
}

/**
 * @typedef {{ version: 1, enabled: boolean, threshold: number, print: number[], enrolledAt: string, frames: number, passphraseScore?: number }} VoiceProfile
 */

/** Encode mono float32 PCM @ 16 kHz as a WAV ArrayBuffer for Deepgram REST. */
export function encodePcm16kWav(samples) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (o, s) => {
    for (let i = 0; i < s.length; i += 1) v.setUint8(o + i, s.charCodeAt(i));
  };
  w(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  w(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, TARGET_SR, true);
  v.setUint32(28, TARGET_SR * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  }
  return buf;
}

function clampThreshold(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_THRESHOLD;
  return Math.min(0.95, Math.max(0.55, value));
}

function sanitizeProfile(parsed) {
  // Prints from older feature versions are level-dependent and not comparable — force re-enroll.
  if (!parsed || parsed.featureVersion !== FEATURE_VERSION) return null;
  if (!Array.isArray(parsed.print) || parsed.print.length !== BANDS) return null;
  const print = parsed.print.map((n) => Number(n)).filter((n) => Number.isFinite(n));
  if (print.length !== BANDS) return null;
  const pitch = Number(parsed.pitchHz);
  return {
    version: 1,
    featureVersion: FEATURE_VERSION,
    enabled: parsed.enabled !== false,
    threshold: DEFAULT_THRESHOLD,
    print,
    pitchHz: Number.isFinite(pitch) && pitch > 0 ? pitch : null,
    enrolledAt: typeof parsed.enrolledAt === 'string' ? parsed.enrolledAt : new Date().toISOString(),
    frames: typeof parsed.frames === 'number' ? parsed.frames : 0,
  };
}

/** Migrate accidental multi-profile v2 store back to a single active print. */
function migrateFromV2() {
  try {
    const raw = localStorage.getItem(VOICEPRINT_STORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 2 || !Array.isArray(parsed.profiles) || parsed.profiles.length === 0) {
      return null;
    }
    const active =
      parsed.profiles.find((p) => p.id === parsed.activeId) || parsed.profiles[0];
    return sanitizeProfile({
      version: 1,
      featureVersion: active.featureVersion,
      pitchHz: active.pitchHz,
      enabled: parsed.enabled !== false,
      threshold: active.threshold,
      print: active.print,
      enrolledAt: active.enrolledAt,
      frames: active.frames,
    });
  } catch {
    return null;
  }
}

export function loadVoiceProfile() {
  try {
    const raw = localStorage.getItem(VOICEPRINT_STORAGE_KEY);
    if (raw) {
      const profile = sanitizeProfile(JSON.parse(raw));
      if (profile) return profile;
    }
    const migrated = migrateFromV2();
    if (migrated) {
      saveVoiceProfile(migrated);
      localStorage.removeItem(VOICEPRINT_STORE_KEY);
      return migrated;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveVoiceProfile(profile) {
  const payload = sanitizeProfile({
    version: 1,
    featureVersion: FEATURE_VERSION,
    enabled: profile.enabled !== false,
    threshold: DEFAULT_THRESHOLD,
    print: profile.print,
    pitchHz: profile.pitchHz,
    enrolledAt: profile.enrolledAt || new Date().toISOString(),
    frames: profile.frames || 0,
  });
  if (!payload) throw new Error('Invalid voiceprint length');
  localStorage.setItem(VOICEPRINT_STORAGE_KEY, JSON.stringify(payload));
  localStorage.removeItem(VOICEPRINT_STORE_KEY);
  return payload;
}

export function clearVoiceProfile() {
  localStorage.removeItem(VOICEPRINT_STORAGE_KEY);
  localStorage.removeItem(VOICEPRINT_STORE_KEY);
}

export function profilePrintVector(profile) {
  if (!profile?.print || profile.print.length !== BANDS) return null;
  return Float32Array.from(profile.print);
}

/** True when `pitchHz` sits within ±PITCH_TOLERANCE of the enrolled pitch. */
export function pitchMatches(profilePitch, pitchHz) {
  if (!profilePitch || !pitchHz) return false;
  const ratio = pitchHz / profilePitch;
  return ratio >= 1 - PITCH_TOLERANCE && ratio <= 1 + PITCH_TOLERANCE;
}

/**
 * Self-voice decision: spectral shape ≥ threshold AND pitch near the enrolled pitch.
 * If the window has no measurable pitch (unvoiced / too short) it is NOT treated as self,
 * so a partner is never dropped on weak evidence.
 */
export function scoreAgainstProfile(pcm, sampleRate, profile, thresholdOverride) {
  const printVec = profilePrintVector(profile);
  const threshold = thresholdOverride ?? profile?.threshold ?? DEFAULT_THRESHOLD;
  if (!printVec) return { match: false, score: 0, frames: 0, peakRms: 0, pitchHz: null, pitchOk: false, threshold };
  const { print, frames, peakRms, pitchHz } = extractVoiceprint(pcm, sampleRate);
  if (!print || frames < 6) return { match: false, score: 0, frames, peakRms, pitchHz, pitchOk: false, threshold };
  const score = cosineSimilarity(printVec, print);
  // Profiles enrolled without a measurable pitch fall back to spectral-only.
  const pitchOk = profile.pitchHz ? pitchMatches(profile.pitchHz, pitchHz) : true;
  return {
    match: score >= threshold && pitchOk,
    score,
    frames,
    peakRms,
    pitchHz,
    pitchOk,
    threshold,
  };
}

/** ~0.8 s windows: short enough to separate turns, long enough for a stable pitch. */
export const SEGMENT_SAMPLES = 12_800;
/** Short windows give noisier spectra — lower spectral bar, pitch gate still required. */
export const SEGMENT_THRESHOLD = 0.8;

/**
 * Split a 16 kHz chunk into windows and drop only the ones that match the enrolled voice,
 * so the partner's speech survives when both people talk inside one chunk.
 * @returns {{ kept: Float32Array, keptSpeech: number, keptVoiced: number, droppedSelf: number, windows: object[] }}
 */
export function stripSelfVoice(pcm16k, profile, windowSamples = SEGMENT_SAMPLES) {
  // Always slice: a whole-chunk score averages both speakers and can hide the partner.
  const windows = [];
  const keptParts = [];
  let keptLen = 0;
  let keptSpeech = 0;
  let keptVoiced = 0;
  let droppedSelf = 0;
  for (let off = 0; off < pcm16k.length; off += windowSamples) {
    let end = Math.min(pcm16k.length, off + windowSamples);
    // Fold a short tail into this window instead of scoring a sliver.
    if (pcm16k.length - end < windowSamples / 2) end = pcm16k.length;
    const slice = pcm16k.subarray(off, end);
    const r = scoreAgainstProfile(slice, TARGET_SR, profile, SEGMENT_THRESHOLD);
    windows.push({ start: off, end, ...r });
    if (r.match) {
      droppedSelf += 1;
    } else {
      keptParts.push(slice);
      keptLen += slice.length;
      if (r.frames >= 6) keptSpeech += 1;
      // Voiced, non-matching window = real evidence of another speaker.
      if (r.frames >= 6 && r.pitchHz) keptVoiced += 1;
    }
    if (end === pcm16k.length) break;
  }
  const kept = new Float32Array(keptLen);
  let o = 0;
  for (const p of keptParts) {
    kept.set(p, o);
    o += p.length;
  }
  return { kept, keptSpeech, keptVoiced, droppedSelf, windows };
}
