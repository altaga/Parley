import type { ServerConfig } from '../config.js';
import {
  buildFewShot,
  buildSystemPrompt,
  LANG_NAMES,
  type ConversationTurn,
  type ExtractedContact,
  type SessionBriefing,
  type SessionConfig,
} from '../domain/protocol.js';
import { safeFetch } from '../lib/safeFetch.js';

export interface CoachStreamCallbacks {
  onGloss: (gloss: string) => void;
  onSuggestion: (index: 1 | 2 | 3, text: string) => void;
  onConferenceDelta: (translated: string, keyTerms?: string) => void;
  onBridgeAlert: (note: string, suggestions: string[]) => void;
  onFirstToken?: () => void;
}

export interface TakeawaysResult {
  bullets: string[];
  questions: string[];
}

export interface CoachProvider {
  readonly providerName: string;
  streamTurn(
    utterance: string,
    history: ReadonlyArray<ConversationTurn>,
    config: SessionConfig,
    callbacks: CoachStreamCallbacks,
    signal: AbortSignal,
  ): Promise<void>;
  generateTakeaways(
    history: ReadonlyArray<ConversationTurn>,
    config: SessionConfig,
    signal: AbortSignal,
  ): Promise<TakeawaysResult>;
  generateSessionBriefing(
    history: ReadonlyArray<ConversationTurn>,
    savedPhrases: ReadonlyArray<string>,
    config: SessionConfig,
    signal: AbortSignal,
  ): Promise<SessionBriefing>;
}

export class CoachNotConfiguredError extends Error {
  readonly code = 'LLM_NOT_CONFIGURED';
  constructor(message = 'MINIMAX_API_KEY is not configured on the server.') {
    super(message);
    this.name = 'CoachNotConfiguredError';
  }
}

/** Strips `<think>...</think>` blocks from complete LLM text responses. */
export function stripThinking(content: string | null | undefined): string {
  if (!content) return '';
  return content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

/**
 * Stateful streaming filter that removes `<think>...</think>` blocks even when
 * opening or closing tags are split across SSE chunks.
 */
export function createThinkStreamFilter(): {
  push: (chunk: string) => string;
  flush: () => string;
} {
  let inThink = false;
  let buffer = '';
  const OPEN_TAG = '<think>';
  const CLOSE_TAG = '</think>';

  function push(chunk: string): string {
    buffer += chunk;
    let out = '';

    while (buffer.length > 0) {
      if (inThink) {
        const closeIdx = buffer.toLowerCase().indexOf(CLOSE_TAG);
        if (closeIdx !== -1) {
          buffer = buffer.slice(closeIdx + CLOSE_TAG.length);
          inThink = false;
          continue;
        }
        if (buffer.length > CLOSE_TAG.length) {
          buffer = buffer.slice(buffer.length - CLOSE_TAG.length);
        }
        break;
      }

      const openIdx = buffer.toLowerCase().indexOf(OPEN_TAG);
      if (openIdx !== -1) {
        out += buffer.slice(0, openIdx);
        buffer = buffer.slice(openIdx + OPEN_TAG.length);
        inThink = true;
        continue;
      }

      let holdLen = 0;
      const lower = buffer.toLowerCase();
      for (let k = Math.min(OPEN_TAG.length - 1, buffer.length); k >= 1; k -= 1) {
        if (OPEN_TAG.startsWith(lower.slice(buffer.length - k))) {
          holdLen = k;
          break;
        }
      }
      out += buffer.slice(0, buffer.length - holdLen);
      buffer = buffer.slice(buffer.length - holdLen);
      break;
    }

    return out;
  }

  function flush(): string {
    if (inThink) {
      buffer = '';
      return '';
    }
    const rest = buffer;
    buffer = '';
    return rest;
  }

  return { push, flush };
}

/**
 * Selects MiniMax request parameters per model.
 * Live HUD turns keep thinking disabled on MiniMax-M3 for low first-token latency;
 * grounding comes from prompts. MiniMax-M3.1-Flash always thinks — use effort=low.
 */
export function buildMiniMaxRequestOptions(model: string): {
  reasoning: Record<string, unknown>;
  anthropicReasoning: Record<string, unknown>;
  streamMaxTokens: number;
  takeawaysMaxTokens: number;
} {
  const normalized = model.trim();
  if (/^minimax-m3\.1-flash$/i.test(normalized)) {
    return {
      reasoning: { reasoning_effort: 'low' },
      anthropicReasoning: { output_config: { effort: 'low' } },
      streamMaxTokens: 700,
      takeawaysMaxTokens: 600,
    };
  }
  if (/^minimax-m3$/i.test(normalized)) {
    return {
      reasoning: { thinking: { type: 'disabled' } },
      anthropicReasoning: { thinking: { type: 'disabled' } },
      streamMaxTokens: 320,
      takeawaysMaxTokens: 420,
    };
  }
  return {
    reasoning: { reasoning_effort: 'low' },
    anthropicReasoning: { output_config: { effort: 'low' } },
    streamMaxTokens: 700,
    takeawaysMaxTokens: 600,
  };
}

const FOREIGN_SCRIPTS = /[\u0400-\u04ff\u0900-\u097f\u0e00-\u0e7f\uac00-\ud7af\u0600-\u06ff]/;
const SIMPLIFIED_ONLY =
  /[买吗还颜确销为这个们说对时长发东过现经开关么问请观业动电门见头书车马鸟鱼龙爱觉实态认识啊吧呢哦呀嘛很样让谁]/;
// Chinese function words that slip into Japanese output. 是 is allowed only inside Japanese compounds (是非, 是正, 是認).
const CHINESE_WORDS = /(就是|那就|自己的|的工作|怎么|什么|没有|可以的|的话|特点|是(?![非正認々]))/;
const DECORATIVE_SYMBOLS = /[*ωΩ∀▽ε＾°ᴗ◕✧♡♪~]/;

/** All kanji in JIS X 0208 (Japanese kanji whitelist derived from EUC-JP). */
const JIS_KANJI: ReadonlySet<string> = (() => {
  const set = new Set<string>();
  try {
    const decoder = new TextDecoder('euc-jp');
    for (let lead = 0xb0; lead <= 0xf4; lead += 1) {
      for (let trail = 0xa1; trail <= 0xfe; trail += 1) {
        const ch = decoder.decode(Uint8Array.of(lead, trail));
        if (ch.length === 1 && /[\u4e00-\u9fff]/.test(ch)) set.add(ch);
      }
    }
  } catch {
    set.clear();
  }
  return set;
})();

function isCleanPureJapanese(core: string): boolean {
  if (SIMPLIFIED_ONLY.test(core) || DECORATIVE_SYMBOLS.test(core) || CHINESE_WORDS.test(core)) return false;
  // Allow ASCII / ideographic commas so Words-mode cue lists pass purity checks.
  if (/[^\u3040-\u30ff\u4e00-\u9fff\u3000-\u303f！？～…\s0-9A-Za-z.!?'%"’“”–—\/%\-,、]/.test(core)) return false;
  if (/[A-Za-z]/.test(core.replace(/\b[A-Z0-9]{2,6}\b/g, '').replace(/\b(ms)\b/g, ''))) return false;
  if (/[:：]/.test(core) || /^\s*(なし|無し)[。.]?\s*$/.test(core)) return false;
  const han = core.match(/[\u4e00-\u9fff]/g) ?? [];
  if (JIS_KANJI.size > 1000 && han.some((c) => !JIS_KANJI.has(c))) return false;
  const kana = (core.match(/[\u3040-\u30ff]/g) ?? []).length;
  if (han.length >= 4 && kana / (kana + han.length) < 0.3) return false;
  return kana + han.length > 0;
}

const ROMAJI_ENGLISH_LEAK =
  /\b(came|come|went|going|here|there|happy|meet|today|tomorrow|please|thanks|sorry|from|what|where|when|why|how|this|that|with|have|has|had|are|was|were|will|would|could|should|just|like|good|very|much|more|time|work|nice|interesting|sounds|tell|really|awesome|cool|okay|yeah|sure|great|amazing|wow|and|you)\b/i;

function isCleanRomaji(segment: string): boolean {
  const s = segment.trim();
  // Allow Hepburn honorific hyphens (o- / go-) without opening the door to random a-b compounds.
  const withoutHonorificHyphens = s.replace(/\b([og])-/gi, '$1');
  return (
    /^[A-Za-z0-9\s.,!?'"’\-āīūēōĀĪŪĒŌ]+$/.test(s) &&
    /[A-Za-z]{2,}/.test(s) &&
    !/(?:^|\s)[A-Z][a-z][A-Z][a-z]/.test(s) &&
    !/\b[a-z]{2,}-[a-z]{2,}\b/i.test(withoutHonorificHyphens) &&
    !/\bc(?!h)|[qvx]/i.test(s) &&
    !ROMAJI_ENGLISH_LEAK.test(s)
  );
}

/** Looser romaji check for Words-mode cue stems (allows common loanwords like cafe). */
function isCleanRomajiCue(segment: string): boolean {
  const s = segment.trim();
  if (!s) return false;
  return (
    /^[A-Za-z0-9\s!?'\-āīūēōĀĪŪĒŌ]+$/.test(s) &&
    /[A-Za-z]{2,}/.test(s) &&
    !/(?:^|\s)[A-Z][a-z][A-Z][a-z]/.test(s) &&
    !/[qvx]/i.test(s) &&
    !ROMAJI_ENGLISH_LEAK.test(s)
  );
}

/** Split cue lists on commas that are not inside Romaji (日本語) parentheses. */
function splitCueSegments(text: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let depth = 0;
  for (const ch of text) {
    if (ch === '(' || ch === '（') depth += 1;
    else if (ch === ')' || ch === '）') depth = Math.max(0, depth - 1);
    if ((ch === ',' || ch === '、') && depth === 0) {
      if (buf.trim()) parts.push(buf.trim());
      buf = '';
      continue;
    }
    buf += ch;
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

function isCleanRomajiJaPair(segment: string): boolean {
  const pair = /^(.+?)\s*[（(]([^()（）]+)[)）]\s*$/.exec(segment.trim());
  if (!pair) return false;
  const left = pair[1]!.trim();
  const right = pair[2]!.trim();
  return (
    ((isCleanRomaji(left) || isCleanRomajiCue(left)) && isCleanPureJapanese(right)) ||
    (isCleanPureJapanese(left) && (isCleanRomaji(right) || isCleanRomajiCue(right)))
  );
}

function isCleanJaCueList(text: string, allowRomaji: boolean): boolean {
  const parts = splitCueSegments(text);
  if (parts.length === 0) return false;
  if (allowRomaji) {
    // Preferred Words shape: "Aruku (歩く), O-susume (おすすめ)" (1–3 pairs).
    if (parts.every((p) => isCleanRomajiJaPair(p))) return true;
    // Legacy bare-romaji cue lists still accepted if ≥2 stems.
    return parts.length >= 2 && parts.every((p) => isCleanRomajiCue(p) || isCleanPureJapanese(p));
  }
  return parts.length >= 2 && parts.every((p) => isCleanPureJapanese(p));
}

/**
 * Guards against model language leakage (Chinese, Cyrillic, Devanagari, decorative kaomoji,
 * or stray CJK in non-Japanese target text). Allows `Romaji (日本語)` pairs when `allowRomaji` is true,
 * and comma-separated Words-mode cue lists for Japanese.
 */
export function isCleanTargetText(
  text: string,
  targetLang: SessionConfig['targetLang'],
  allowRomaji = false,
): boolean {
  if (FOREIGN_SCRIPTS.test(text)) return false;
  if (targetLang === 'ja') {
    if (allowRomaji) {
      if (isCleanRomajiJaPair(text)) return true;
      // Words mode: "Aruku (歩く), O-susume (おすすめ)" or legacy bare romaji lists.
      if (isCleanJaCueList(text, true)) return true;
      return false;
    }
    if (/[(（][^)）]*[A-Za-z][^)）]*[)）]/.test(text)) return false;
    if (isCleanJaCueList(text, false)) return true;
    const core = text.replace(/[(（][^)）]*[)）]/g, ' ');
    return isCleanPureJapanese(core);
  }
  if (/(?:^|\s)[A-Z][a-z][A-Z][a-z]/.test(text) || /(?:^|\s)-[a-z]+,/i.test(text)) return false;
  // Latin targets (en/es/fr/de): keep accents, punctuation, and orthographic marks intact.
  return !/[\u3040-\u30ff\u4e00-\u9fff]/.test(text);
}

/** Coach tip: may quote a foreign lemma before "—", then explain in nativeLang. */
export function isCleanCoachTip(text: string, nativeLang: SessionConfig['nativeLang']): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const parts = trimmed.split(/\s+[—–]\s+/);
  if (parts.length >= 2) {
    const explanation = parts.slice(1).join(' — ').trim();
    return explanation.length > 0 && isCleanTargetText(explanation, nativeLang);
  }
  return isCleanTargetText(trimmed, nativeLang);
}

const HEDGE_COPIES = 3;

function mergeSameRole(
  messages: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const out: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const m of messages) {
    const last = out.at(-1);
    if (last && last.role === m.role) last.content = `${last.content}\n${m.content}`;
    else out.push({ ...m });
  }
  if (out[0]?.role === 'assistant') out.unshift({ role: 'user', content: '(conversation start)' });
  return out;
}

export function buildTurnMessages(
  utterance: string,
  history: ReadonlyArray<ConversationTurn>,
  sessionConfig: SessionConfig,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const recent = history.slice(-6);
  const last = recent.at(-1);
  const prior =
    last && last.speaker === 'other' && last.text.trim() === utterance.trim()
      ? recent.slice(0, -1)
      : recent;

  const grounding =
    sessionConfig.mode === 'conversation'
      ? [
          '',
          sessionConfig.replyStyle === 'words'
            ? sessionConfig.targetLang === 'ja' && sessionConfig.nativeLang !== 'ja'
              ? 'Reminder: output two SMART cue lists of 2-3 "Romaji (日本語)" pairs each (comma-separated, no full sentences). Example: "Aruku (歩く), O-susume (おすすめ)". Advance from Partner\'s nouns/asks. Never invent wearer facts.'
              : sessionConfig.targetLang === 'ja'
                ? 'Reminder: output two SMART cue lists of 3-5 short Japanese stems separated by "、" or commas (no full sentences). Advance from Partner\'s nouns/asks. Never invent wearer facts.'
                : 'Reminder: output two SMART comma-separated cue lists (3-5 high-leverage words/stems each) that ADVANCE the talk from Partner\'s exact nouns and asks. Keep all accents/diacritics (café, über, Größe). No sentences. No empty fillers. Never invent wearer facts, plans, opinions, numbers, or commitments.'
            : 'Reminder: output two SMART complete speakable sentences that ADVANCE the talk with specific next moves grounded ONLY in Partner\'s words. Infer their real ask; prefer forks, constraints, and concrete follow-ups. Keep all accents/diacritics for French/German/Spanish. No empty agreement or vague praise. Never invent wearer facts, plans, opinions, numbers, or commitments.',
        ]
      : sessionConfig.mode === 'bridge' || sessionConfig.mode === 'presenter'
        ? [
            '',
            'Reminder: suggest only safe replies grounded in Partner\'s words. Never invent wearer facts, plans, opinions, numbers, or commitments.',
          ]
        : [];

  const userContent =
    prior.length > 0
      ? [
          'Recent conversation:',
          ...prior.map((t) => `${t.speaker === 'self' ? 'Wearer' : 'Partner'}: ${t.text}`),
          '',
          'Latest partner utterance:',
          utterance,
          ...grounding,
        ].join('\n')
      : grounding.length > 0
        ? [utterance, ...grounding].join('\n')
        : utterance;

  return mergeSameRole([...buildFewShot(sessionConfig), { role: 'user', content: userContent }]);
}

export function parseCoachLine(
  rawLine: string,
  config: SessionConfig,
  callbacks: CoachStreamCallbacks,
  bridgeState: { status: 'unknown' | 'clear' | 'assist'; note: string; suggestions: string[] },
): void {
  const line = rawLine.trim().replace(/^[-•*]\s+/, '').replace(/\*\*/g, '').trim();
  if (!line) return;

  if (config.mode === 'conference') {
    if (/^TR:/i.test(line)) {
      const translated = line.replace(/^TR:\s*/i, '').trim();
      if (translated && isCleanTargetText(translated, config.nativeLang)) callbacks.onConferenceDelta(translated);
      return;
    }
    if (/^TERM:/i.test(line)) {
      const term = line.replace(/^TERM:\s*/i, '').trim();
      if (term && !/^(none|ninguno|ninguna|keine|aucun|aucune|なし|無し|-|—)\.?$/i.test(term)) {
        callbacks.onConferenceDelta('', term);
      }
      return;
    }
    // Continuation line when the model wraps a long translation without repeating `TR:`.
    if (!/^[A-Z]{2,8}:/.test(line) && isCleanTargetText(line, config.nativeLang)) {
      callbacks.onConferenceDelta(line);
    }
    return;
  }

  if (config.mode === 'bridge') {
    // Legacy STATUS lines from older Rescue prompts — ignore quietly.
    if (/^STATUS:/i.test(line)) return;
    if (/^NOTE:/i.test(line)) {
      const note = line.replace(/^NOTE:\s*/i, '').trim();
      if (note && isCleanTargetText(note, config.nativeLang)) {
        bridgeState.status = 'assist';
        bridgeState.note = note;
        callbacks.onGloss(note);
      }
      return;
    }
    if (/^GLOSS:/i.test(line)) {
      const gloss = line.replace(/^GLOSS:\s*/i, '').trim();
      if (gloss && gloss.toLowerCase() !== 'none' && isCleanTargetText(gloss, config.nativeLang)) {
        bridgeState.status = 'assist';
        bridgeState.note = gloss;
        callbacks.onGloss(gloss);
      }
      return;
    }
    const tip = /^([12])[:.)]\s*(.+)$/.exec(line);
    if (tip) {
      const text = tip[2]!.trim().replace(/\s+/g, ' ');
      // Tips explain in nativeLang; foreign lemma before an em dash is allowed.
      if (text && isCleanCoachTip(text, config.nativeLang)) {
        bridgeState.status = 'assist';
        bridgeState.suggestions.push(text);
      }
      return;
    }
    return;
  }

  if (/^GLOSS:/i.test(line)) {
    const gloss = line.replace(/^GLOSS:\s*/i, '').trim();
    if (gloss && gloss.toLowerCase() !== 'none' && isCleanTargetText(gloss, config.nativeLang)) {
      callbacks.onGloss(gloss);
    }
    return;
  }

  const numbered = /^([123])[:.)]\s*(.+)$/.exec(line);
  if (numbered) {
    const idx = Number(numbered[1]) as 1 | 2 | 3;
    let text = numbered[2].trim().replace(/\s+/g, ' ');
    const allowJaRomaji =
      config.mode === 'conversation' && config.targetLang === 'ja' && config.nativeLang !== 'ja';
    if (!isCleanTargetText(text, config.targetLang, allowJaRomaji)) {
      // Model often wraps good Romaji (日本語) cues in prose — salvage the pairs.
      if (allowJaRomaji) {
        const salvaged = extractJaRomajiCueList(text);
        if (!salvaged) return;
        text = salvaged;
      } else {
        return;
      }
    }
    if (text) {
      callbacks.onSuggestion(idx, text);
    }
  }
}

/** Pull up to 3 clean `Romaji (日本語)` pairs out of a messy coach line. */
function extractJaRomajiCueList(text: string): string | null {
  const re =
    /([A-Za-z][A-Za-z0-9\s'’\-āīūēōĀĪŪĒŌ]*?)\s*[（(]([^()（）]+)[)）]/g;
  const pairs: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null && pairs.length < 3) {
    const cand = `${match[1]!.trim()} (${match[2]!.trim()})`;
    if (isCleanRomajiJaPair(cand)) pairs.push(cand);
  }
  if (pairs.length === 0) return null;
  return pairs.join(', ');
}

function isCleanBriefingDraft(draft: string, targetLang?: SessionConfig['targetLang']): boolean {
  if (!draft || FOREIGN_SCRIPTS.test(draft)) return false;
  if (targetLang === 'ja') {
    if (SIMPLIFIED_ONLY.test(draft) || CHINESE_WORDS.test(draft) || DECORATIVE_SYMBOLS.test(draft)) {
      return false;
    }
    const stripped = draft.replace(/@[A-Za-z0-9_]+/g, '');
    if (/(?:^|\s)[A-Za-z]{2,}\s*[:：]/.test(stripped)) return false;
    if (/\b[a-z]{3,}\b/.test(stripped)) return false;
    if (!/[\u3040-\u30ff]/.test(stripped)) return false;
    const han = draft.match(/[\u4e00-\u9fff]/g) ?? [];
    if (JIS_KANJI.size > 1000 && han.some((c) => !JIS_KANJI.has(c))) return false;
  } else if (targetLang && /[\u3040-\u30ff\u4e00-\u9fff]/.test(draft)) {
    return false;
  }
  return true;
}

/** Parses and sanitizes structured JSON output for `SessionBriefing` (strips `<think>` and code fences). */
export function parseSessionBriefingJson(rawText: string, targetLang?: SessionConfig['targetLang']): SessionBriefing {
  const cleaned = stripThinking(rawText)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const jsonSlice = firstBrace >= 0 && lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned;

  const parsed = JSON.parse(jsonSlice) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Model returned non-object session briefing.');
  }

  const cleanStr = (val: unknown, maxLen: number): string =>
    typeof val === 'string' ? val.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen) : '';
  const cleanStrArray = (val: unknown, maxItems: number, maxLen: number): string[] =>
    Array.isArray(val)
      ? val.map((item) => cleanStr(item, maxLen)).filter(Boolean).slice(0, maxItems)
      : [];

  const title = cleanStr(parsed.title, 120);
  const summary = cleanStrArray(parsed.summary, 5, 200);
  const highlights = cleanStrArray(parsed.highlights, 6, 140);
  const actionItems = cleanStrArray(parsed.actionItems, 6, 160);
  const keyTerms = cleanStrArray(parsed.keyTerms, 8, 80);
  const rawDraft = cleanStr(parsed.followUpDraft, 220);
  const followUpDraft = rawDraft && isCleanBriefingDraft(rawDraft, targetLang) ? rawDraft : undefined;

  const contacts: ExtractedContact[] = Array.isArray(parsed.contacts)
    ? parsed.contacts
        .slice(0, 8)
        .flatMap((c): ExtractedContact[] => {
          if (!c || typeof c !== 'object') return [];
          const rec = c as Record<string, unknown>;
          const name = cleanStr(rec.name, 80);
          if (!name) return [];
          const role = cleanStr(rec.role, 80) || undefined;
          const company = cleanStr(rec.company, 80) || undefined;
          const roleOrCompany = cleanStr(rec.roleOrCompany, 100) || undefined;
          const contact = cleanStr(rec.contact, 120) || undefined;
          return [
            {
              name,
              ...(role ? { role } : {}),
              ...(company ? { company } : {}),
              ...(roleOrCompany ? { roleOrCompany } : {}),
              ...(contact ? { contact } : {}),
            },
          ];
        })
    : [];

  if (!title && summary.length === 0) {
    throw new Error('Model returned empty session briefing.');
  }

  return {
    title: title || 'Session Summary',
    summary,
    contacts,
    ...(highlights.length > 0 ? { highlights } : {}),
    actionItems,
    keyTerms,
    ...(followUpDraft ? { followUpDraft } : {}),
  };
}

export function buildSessionBriefingPrompts(
  history: ReadonlyArray<ConversationTurn>,
  savedPhrases: ReadonlyArray<string>,
  sessionConfig: SessionConfig,
): { systemPrompt: string; userPrompt: string } {
  const recentTurns = history
    .slice(-48)
    .map((t) => `${t.speaker === 'self' ? 'Wearer' : 'Speaker'}: ${t.text.trim()}`)
    .filter(Boolean);
  if (recentTurns.length === 0) {
    throw new Error('No conversation or conference transcript captured yet to summarize.');
  }

  const nativeName = LANG_NAMES[sessionConfig.nativeLang];
  const targetName = LANG_NAMES[sessionConfig.targetLang];
  const phrasesBlock = savedPhrases.length > 0 ? `\nSaved phrases:\n- ${savedPhrases.slice(0, 6).join('\n- ')}` : '';
  const contextLine = sessionConfig.customContext ? `\nEvent context: ${sessionConfig.customContext}` : '';
  const modeLabel =
    sessionConfig.mode === 'conference'
      ? 'Conference'
      : sessionConfig.mode === 'conversation'
        ? 'Live Chat'
        : sessionConfig.mode === 'bridge'
          ? 'Coach'
          : sessionConfig.mode;

  const systemPrompt = [
    `You are Parley Summary Extractor for ${modeLabel} sessions. Output ONLY valid JSON (no markdown fences, no commentary).`,
    'Schema:',
    '{"title":"string","summary":["string"],"contacts":[{"name":"string","role":"string","company":"string","contact":"string"}],"highlights":["string"],"actionItems":["string"],"keyTerms":["string"]}',
    `OUTPUT LANGUAGE (STRICT): Translate and write "title", "summary" (3-4 crisp executive bullets under 130 chars each), "highlights", "actionItems", descriptive "keyTerms", and each contact's job "role" strictly in ${nativeName} — even if the transcript is in ${targetName}.`,
    `Never copy ${targetName} sentences untranslated into "title", "summary", "highlights", or "actionItems".`,
    'Preserve proper person names, company/organization names, emails, @handles, URLs, numbers, and technical acronyms (e.g. PCM, WebSocket, 16 kHz, 180 ms).',
    'Populate "contacts" with EVERY person explicitly named along with their job "role", "company" / organization, and "contact" (@handle, email, or URL). Always capture company and role whenever mentioned.',
    'Populate "highlights" with concrete facts from the transcript: dates, times, deadlines, venues, prices, metrics, products, commitments. Prefer calendar/clock details when spoken.',
    'STRICT ANTI-HALLUCINATION RULE: Populate "contacts", "highlights", "actionItems", and "keyTerms" ONLY from details explicitly stated in the transcript. Use [] when none exist. Never invent names, companies, roles, dates, times, or numbers.',
  ].join('\n');

  const userPrompt = [
    `Mode: ${modeLabel} | Scenario: ${sessionConfig.scenario} | Transcript language: ${targetName} | Required output language: ${nativeName}${contextLine}`,
    '',
    'Transcript:',
    recentTurns.join('\n') + phrasesBlock,
    '',
    `IMPORTANT: Write every field in the JSON ("title", "summary", "role", "highlights", "actionItems", descriptive "keyTerms") strictly in ${nativeName} (translating from ${targetName} as needed).`,
  ].join('\n');

  return { systemPrompt, userPrompt };
}

/** Fail-closed coach provider when `MINIMAX_API_KEY` is missing. */
export class UnconfiguredCoachProvider implements CoachProvider {
  readonly providerName = 'unconfigured';

  async streamTurn(): Promise<void> {
    throw new CoachNotConfiguredError();
  }

  async generateTakeaways(): Promise<TakeawaysResult> {
    throw new CoachNotConfiguredError();
  }

  async generateSessionBriefing(): Promise<SessionBriefing> {
    throw new CoachNotConfiguredError();
  }
}

/**
 * Real MiniMax streaming coach via Anthropic-compatible SSE (`/anthropic/v1/messages`).
 * Thinking stays disabled on MiniMax-M3 for live HUD latency. Coach/presenter Japanese
 * turns use multi-stream hedging for language-purity; Live Chat stays single-stream so
 * the HUD does not sit busy while 3 copies race and purity-filter each other away.
 */
export class MiniMaxCoachProvider implements CoachProvider {
  readonly providerName = 'minimax';
  private readonly anthropicUrl: string;
  private readonly model: string;
  private readonly apiKey: string;

  constructor(private readonly config: ServerConfig) {
    this.apiKey = config.getProviderSecret('minimax');
    this.model = config.minimaxModel;
    this.anthropicUrl = `${new URL(config.minimaxBaseUrl).origin}/anthropic/v1/messages`;
  }

  async streamTurn(
    utterance: string,
    history: ReadonlyArray<ConversationTurn>,
    sessionConfig: SessionConfig,
    callbacks: CoachStreamCallbacks,
    signal: AbortSignal,
  ): Promise<void> {
    if (!this.apiKey) throw new CoachNotConfiguredError();

    // Hedge only where purity failures are costly (Coach / Prompter). Live Chat is latency-sensitive.
    const hedge =
      (sessionConfig.targetLang === 'ja' || sessionConfig.nativeLang === 'ja') &&
      (sessionConfig.mode === 'presenter' || sessionConfig.mode === 'bridge');

    const seen = { first: false, gloss: false, bridge: false, slots: new Set<number>() };
    const merged: CoachStreamCallbacks = {
      onFirstToken: () => {
        if (!seen.first) {
          seen.first = true;
          callbacks.onFirstToken?.();
        }
      },
      onGloss: (gloss) => {
        if (!seen.gloss) {
          seen.gloss = true;
          callbacks.onGloss(gloss);
        }
      },
      onSuggestion: (index, text) => {
        if (!seen.slots.has(index)) {
          seen.slots.add(index);
          callbacks.onSuggestion(index, text);
        }
      },
      onConferenceDelta: callbacks.onConferenceDelta,
      onBridgeAlert: (note, suggestions) => {
        if (!seen.bridge && suggestions.length > 0) {
          seen.bridge = true;
          callbacks.onBridgeAlert(note, suggestions);
        }
      },
    };

    if (!hedge) {
      await this.streamOnce(utterance, history, sessionConfig, merged, signal);
      // Live Chat JA→romaji: one quiet retry only if purity filtering left no reply at all, so a
      // missing second reply never doubles the wait for the first one.
      const needsJaRetry =
        sessionConfig.mode === 'conversation' &&
        sessionConfig.targetLang === 'ja' &&
        sessionConfig.nativeLang !== 'ja' &&
        seen.slots.size === 0 &&
        !signal.aborted;
      if (needsJaRetry) {
        await this.streamOnce(utterance, history, sessionConfig, merged, signal);
      }
      return;
    }

    const results = await Promise.allSettled(
      Array.from({ length: HEDGE_COPIES }, () => this.streamOnce(utterance, history, sessionConfig, merged, signal)),
    );
    if (results.every((r) => r.status === 'rejected')) {
      throw (results[0] as PromiseRejectedResult).reason;
    }
  }

  private async streamOnce(
    utterance: string,
    history: ReadonlyArray<ConversationTurn>,
    sessionConfig: SessionConfig,
    callbacks: CoachStreamCallbacks,
    signal: AbortSignal,
  ): Promise<void> {
    const opts = buildMiniMaxRequestOptions(this.model);
    const messages = buildTurnMessages(utterance, history, sessionConfig);

    const response = await safeFetch(this.anthropicUrl, {
      method: 'POST',
      allowedHosts: this.config.upstreamAllowedHosts,
      timeoutMs: 15_000,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        stream: true,
        temperature: 0.3,
        max_tokens:
          sessionConfig.mode === 'conference'
            ? Math.max(opts.streamMaxTokens, 420)
            : sessionConfig.mode === 'conversation'
              ? Math.max(opts.streamMaxTokens, 360)
              : sessionConfig.mode === 'bridge'
                ? Math.max(opts.streamMaxTokens, 340)
                : opts.streamMaxTokens,
        system: buildSystemPrompt(sessionConfig),
        messages,
        ...opts.anthropicReasoning,
      }),
    });

    if (!response.ok || !response.body) {
      throw new Error(`MiniMax stream failed (${response.status})`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const thinkFilter = createThinkStreamFilter();
    let sseBuffer = '';
    let lineBuffer = '';
    let sawFirstToken = false;
    const bridgeState: { status: 'unknown' | 'clear' | 'assist'; note: string; suggestions: string[] } = {
      status: 'unknown',
      note: '',
      suggestions: [],
    };

    const abortHandler = () => {
      void reader.cancel().catch(() => undefined);
    };
    signal.addEventListener('abort', abortHandler, { once: true });

    try {
      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;

        sseBuffer += decoder.decode(value, { stream: true });
        const events = sseBuffer.split(/\r?\n/);
        sseBuffer = events.pop() ?? '';

        for (const rawEvent of events) {
          const trimmed = rawEvent.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;

          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string } }>;
              type?: string;
              delta?: { type?: string; text?: string };
            };
            const rawDelta =
              parsed.choices?.[0]?.delta?.content ??
              (parsed.type === 'content_block_delta' && parsed.delta?.type === 'text_delta' ? parsed.delta.text : '') ??
              '';
            if (!rawDelta) continue;

            const visibleDelta = thinkFilter.push(rawDelta);
            if (!visibleDelta) continue;

            if (!sawFirstToken) {
              sawFirstToken = true;
              callbacks.onFirstToken?.();
            }

            lineBuffer += visibleDelta;
            const lines = lineBuffer.split(/\r?\n/);
            lineBuffer = lines.pop() ?? '';
            for (const completeLine of lines) {
              parseCoachLine(completeLine, sessionConfig, callbacks, bridgeState);
            }
          } catch {
            // Skip malformed SSE JSON frame.
          }
        }
      }

      if (!signal.aborted) {
        const tail = thinkFilter.flush();
        if (tail) {
          if (!sawFirstToken) {
            sawFirstToken = true;
            callbacks.onFirstToken?.();
          }
          lineBuffer += tail;
        }

        for (const rem of lineBuffer.split(/\r?\n/)) {
          if (rem.trim()) {
            parseCoachLine(rem, sessionConfig, callbacks, bridgeState);
          }
        }

        if (sessionConfig.mode === 'bridge' && bridgeState.status === 'assist') {
          callbacks.onBridgeAlert(
            bridgeState.note || 'Translation',
            bridgeState.suggestions.slice(0, 2),
          );
        }
      }
    } finally {
      signal.removeEventListener('abort', abortHandler);
    }
  }

  private async requestAnthropicMessage(
    systemPrompt: string,
    userPrompt: string,
    maxTokens: number,
    temperature: number,
  ): Promise<string> {
    if (!this.apiKey) throw new CoachNotConfiguredError();

    const opts = buildMiniMaxRequestOptions(this.model);
    const response = await safeFetch(this.anthropicUrl, {
      method: 'POST',
      allowedHosts: this.config.upstreamAllowedHosts,
      timeoutMs: 15_000,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        stream: false,
        temperature,
        max_tokens: Math.max(maxTokens, opts.takeawaysMaxTokens),
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        ...opts.anthropicReasoning,
      }),
    });

    if (!response.ok) {
      throw new Error(`MiniMax request failed (${response.status})`);
    }

    const data = (await response.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      choices?: Array<{ message?: { content?: string } }>;
    };
    return (
      data.content
        ?.filter((block) => block.type === 'text' && typeof block.text === 'string')
        .map((block) => block.text)
        .join('\n') ??
      data.choices?.[0]?.message?.content ??
      ''
    );
  }

  async generateTakeaways(
    history: ReadonlyArray<ConversationTurn>,
    sessionConfig: SessionConfig,
    _signal: AbortSignal,
  ): Promise<TakeawaysResult> {
    if (!this.apiKey) throw new CoachNotConfiguredError();

    const joined = history
      .slice(-12)
      .map((t) => t.text)
      .join(' ')
      .trim();
    if (!joined) {
      throw new Error('No conference transcript captured yet to summarize.');
    }

    const opts = buildMiniMaxRequestOptions(this.model);
    const systemPrompt =
      `The talk is in ${LANG_NAMES[sessionConfig.targetLang]}; the listener's native language is ${LANG_NAMES[sessionConfig.nativeLang]}. ` +
      `Summarize it in 2 crisp bullet lines written in ${LANG_NAMES[sessionConfig.nativeLang]} (prefix B:) and write 2 smart audience Q&A ` +
      `questions the listener can ask the speaker in ${LANG_NAMES[sessionConfig.targetLang]} (prefix Q:). ` +
      `Each line must be under 64 characters. No markdown, no other language.`;

    const rawText = await this.requestAnthropicMessage(
      systemPrompt,
      `Talk transcript:\n${joined}\n\nReminder: B: lines in ${LANG_NAMES[sessionConfig.nativeLang]}, Q: lines in ${LANG_NAMES[sessionConfig.targetLang]}.`,
      opts.takeawaysMaxTokens,
      0.25,
    );
    const content = stripThinking(rawText);

    const bullets: string[] = [];
    const questions: string[] = [];
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (/^B:/i.test(trimmed)) {
        const bullet = trimmed.replace(/^B:\s*/i, '').trim();
        if (bullet && isCleanTargetText(bullet, sessionConfig.nativeLang)) bullets.push(bullet);
      }
      if (/^Q:/i.test(trimmed)) {
        const question = trimmed.replace(/^Q:\s*/i, '').trim();
        if (question && isCleanTargetText(question, sessionConfig.targetLang)) questions.push(question);
      }
    }

    if (bullets.length === 0 && questions.length === 0) {
      throw new Error('Model returned no clean takeaway bullets or questions.');
    }

    return { bullets, questions };
  }

  async generateSessionBriefing(
    history: ReadonlyArray<ConversationTurn>,
    savedPhrases: ReadonlyArray<string>,
    sessionConfig: SessionConfig,
    _signal: AbortSignal,
  ): Promise<SessionBriefing> {
    if (!this.apiKey) throw new CoachNotConfiguredError();

    const { systemPrompt, userPrompt } = buildSessionBriefingPrompts(history, savedPhrases, sessionConfig);
    const rawText = await this.requestAnthropicMessage(
      systemPrompt,
      userPrompt,
      720,
      0.15,
    );

    return parseSessionBriefingJson(rawText, sessionConfig.targetLang);
  }
}

export function createCoachProvider(config: ServerConfig): CoachProvider {
  if (config.llmProvider === 'minimax' && config.getProviderSecret('minimax')) {
    return new MiniMaxCoachProvider(config);
  }
  return new UnconfiguredCoachProvider();
}
