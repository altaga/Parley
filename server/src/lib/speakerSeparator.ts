export interface SpeakerMeta {
  speakerId?: number;
  peakRms?: number;
}

export interface SpeakerClassification {
  speaker: 'self' | 'other';
  reason:
    | 'echo'
    | 'diarize_self'
    | 'diarize_other'
    | 'rms_lock_self'
    | 'rms_lock_other'
    | 'default_other';
  overlapScore?: number;
}

const ECHO_TTL_MS = 12_000;
const ECHO_OVERLAP_THRESHOLD = 0.62;
const RMS_RATIO_THRESHOLD = 1.8;
const RMS_MIN_LOUDEST_MEAN = 0.08;
const CJK_REGEX = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;

function normalizeText(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toCjkBigrams(text: string, cjkOnly = false): Set<string> {
  const source = text.replace(/\s+/g, '');
  const chars = cjkOnly ? Array.from(source).filter((ch) => CJK_REGEX.test(ch)) : Array.from(source);
  const bigrams = new Set<string>();
  if (chars.length === 0) return bigrams;
  if (chars.length === 1) {
    bigrams.add(chars[0]!);
    return bigrams;
  }
  for (let i = 0; i < chars.length - 1; i++) {
    bigrams.add(`${chars[i]!}${chars[i + 1]!}`);
  }
  return bigrams;
}

function toWordTokens(text: string): Set<string> {
  return new Set(text.split(' ').filter((w) => w.length > 0));
}

function computeSetOverlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  if (intersection === 0) return 0;
  const union = a.size + b.size - intersection;
  const jaccard = union > 0 ? intersection / union : 0;
  const minSize = Math.min(a.size, b.size);
  if (minSize >= 3) {
    const containment = intersection / minSize;
    return Math.max(jaccard, containment);
  }
  return jaccard;
}

export function computeTextOverlap(a: string, b: string): number {
  const normA = normalizeText(a);
  const normB = normalizeText(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const hasCjkA = CJK_REGEX.test(normA);
  const hasCjkB = CJK_REGEX.test(normB);
  if (hasCjkA || hasCjkB) {
    const cjkOnly = hasCjkA && hasCjkB;
    return computeSetOverlap(toCjkBigrams(normA, cjkOnly), toCjkBigrams(normB, cjkOnly));
  }
  return computeSetOverlap(toWordTokens(normA), toWordTokens(normB));
}

export class SpeakerSeparator {
  private shownSuggestions: Array<{ text: string; ts: number }> = [];
  private selfSpeakerId: number | null = null;
  private rmsBySpeaker = new Map<number, { sum: number; count: number }>();

  recordShownSuggestions(texts: readonly string[], now = Date.now()): void {
    this.pruneExpired(now);
    for (const raw of texts) {
      const text = raw.trim();
      if (!text) continue;
      this.shownSuggestions.push({ text, ts: now });
    }
  }

  isSelfEcho(utterance: string, now = Date.now()): { matched: boolean; score: number } {
    this.pruneExpired(now);
    let maxScore = 0;
    for (const entry of this.shownSuggestions) {
      const score = computeTextOverlap(utterance, entry.text);
      if (score > maxScore) maxScore = score;
    }
    return {
      matched: maxScore >= ECHO_OVERLAP_THRESHOLD,
      score: Math.round(maxScore * 1000) / 1000,
    };
  }

  classify(
    utterance: string,
    meta?: SpeakerMeta,
    now = Date.now(),
  ): SpeakerClassification {
    const speakerId = meta?.speakerId;
    const peakRms = meta?.peakRms;

    if (speakerId !== undefined && peakRms !== undefined && peakRms > 0) {
      const existing = this.rmsBySpeaker.get(speakerId) ?? { sum: 0, count: 0 };
      existing.sum += peakRms;
      existing.count += 1;
      this.rmsBySpeaker.set(speakerId, existing);
    }

    const echo = this.isSelfEcho(utterance, now);
    if (echo.matched) {
      if (speakerId !== undefined) {
        this.selfSpeakerId = speakerId;
      }
      return {
        speaker: 'self',
        reason: 'echo',
        overlapScore: echo.score,
      };
    }

    let lockedViaRms = false;
    if (this.selfSpeakerId === null && this.rmsBySpeaker.size >= 2) {
      const ranked = Array.from(this.rmsBySpeaker.entries())
        .map(([id, stats]) => ({ id, mean: stats.sum / stats.count }))
        .sort((a, b) => b.mean - a.mean);

      const loudest = ranked[0];
      const second = ranked[1];
      if (
        loudest &&
        second &&
        loudest.mean >= RMS_MIN_LOUDEST_MEAN &&
        loudest.mean >= second.mean * RMS_RATIO_THRESHOLD
      ) {
        this.selfSpeakerId = loudest.id;
        lockedViaRms = true;
      }
    }

    if (speakerId !== undefined && this.selfSpeakerId !== null) {
      if (speakerId === this.selfSpeakerId) {
        return {
          speaker: 'self',
          reason: lockedViaRms ? 'rms_lock_self' : 'diarize_self',
        };
      }
      return {
        speaker: 'other',
        reason: lockedViaRms ? 'rms_lock_other' : 'diarize_other',
      };
    }

    return {
      speaker: 'other',
      reason: 'default_other',
    };
  }

  getLockedSelfSpeakerId(): number | null {
    return this.selfSpeakerId;
  }

  reset(): void {
    this.shownSuggestions = [];
    this.selfSpeakerId = null;
    this.rmsBySpeaker.clear();
  }

  private pruneExpired(now: number): void {
    this.shownSuggestions = this.shownSuggestions.filter((item) => now - item.ts <= ECHO_TTL_MS);
  }
}
