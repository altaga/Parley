export type AppMode = 'conversation' | 'conference' | 'presenter' | 'bridge';

export type ScenarioId =
  | 'casual'
  | 'networking'
  | 'technical'
  | 'formal'
  | 'academic'
  | 'everyday'
  | 'debate'
  | 'empathic'
  | 'custom';

export type CefrLevel = 'A2' | 'B1' | 'B2' | 'C1';
export type LangCode = 'en' | 'es' | 'ja' | 'fr' | 'de';
export type MicSource = 'glasses' | 'phone';
/** Live Chat suggestion shape: cue words vs full speakable lines. */
export type ReplyStyle = 'words' | 'phrases';

export interface SessionConfig {
  mode: AppMode;
  scenario: ScenarioId;
  level: CefrLevel;
  nativeLang: LangCode;
  targetLang: LangCode;
  customContext: string;
  phoneticAid: boolean;
  replyStyle: ReplyStyle;
  presenterCues: string[];
  activeCueIndex: number;
  micSource: MicSource;
}

export interface ConversationTurn {
  speaker: 'other' | 'self';
  text: string;
  ts: number;
}

export interface ExtractedContact {
  name: string;
  role?: string;
  company?: string;
  roleOrCompany?: string;
  contact?: string;
}

export interface SessionBriefing {
  title: string;
  summary: string[];
  contacts: ExtractedContact[];
  highlights?: string[];
  actionItems: string[];
  keyTerms: string[];
  followUpDraft?: string;
}

export interface TelegramCardPayload {
  kind: 'phrase' | 'takeaways' | 'bridge' | 'session_note' | 'briefing';
  mode?: AppMode;
  phrase?: string;
  gloss?: string;
  bullets?: string[];
  questions?: string[];
  note?: string;
  suggestions?: string[];
  briefing?: SessionBriefing;
  scenario?: string;
  level?: string;
  langPair?: string;
}

export interface TelegramCueSyncResult {
  cues?: string[];
  clearCues?: boolean;
  customContext?: string;
  scenario?: ScenarioId;
  level?: CefrLevel;
  phrasesAdded: string[];
  processedCount: number;
  ignoredCount: number;
}

export type ClientWsMessage =
  | { type: 'configure'; config: Partial<SessionConfig> }
  | { type: 'request_rescue'; promptHint?: string }
  | { type: 'request_takeaways' }
  | { type: 'submit_utterance'; text: string; speaker?: 'other' | 'self' }
  | { type: 'telegram_send'; card: TelegramCardPayload }
  | { type: 'telegram_send_briefing' }
  | { type: 'telegram_sync' }
  | { type: 'clear_history' }
  | { type: 'ping' };

export type ServerWsEvent =
  | {
      type: 'session_ready';
      providers: { stt: string; llm: string; telegram: string };
      config: SessionConfig;
    }
  | { type: 'transcript_interim'; text: string; speaker: 'other' | 'self'; ts: number }
  | { type: 'transcript_final'; text: string; speaker: 'other' | 'self'; ts: number }
  | { type: 'coach_start'; turnId: number }
  | { type: 'coach_gloss'; turnId: number; gloss: string }
  | { type: 'coach_suggestion'; turnId: number; index: 1 | 2 | 3; text: string }
  | { type: 'coach_done'; turnId: number }
  | { type: 'conference_delta'; turnId: number; translated: string; keyTerms?: string }
  | { type: 'conference_takeaways'; bullets: string[]; questions: string[] }
  | { type: 'bridge_alert'; turnId: number; note: string; suggestions: string[] }
  | { type: 'telegram_sent'; kind: TelegramCardPayload['kind']; messageId: number }
  | { type: 'briefing_ready'; briefing: SessionBriefing; telegramSent: boolean; messageId?: number }
  | { type: 'telegram_synced'; result: TelegramCueSyncResult; config: SessionConfig }
  | {
      type: 'latency_metrics';
      turnId: number;
      sttMs: number;
      firstTokenMs: number;
      totalMs: number;
    }
  | { type: 'mic_telemetry'; bytes: number; rms: number }
  | { type: 'error'; message: string }
  | { type: 'pong'; ts: number };

export const VALID_MODES = new Set<AppMode>(['conversation', 'conference', 'presenter', 'bridge']);
export const VALID_SCENARIOS = new Set<ScenarioId>([
  'casual',
  'networking',
  'technical',
  'formal',
  'academic',
  'everyday',
  'debate',
  'empathic',
  'custom',
]);
export const VALID_LEVELS = new Set<CefrLevel>(['A2', 'B1', 'B2', 'C1']);
export const VALID_LANGS = new Set<LangCode>(['en', 'es', 'ja', 'fr', 'de']);
export const VALID_MIC_SOURCES = new Set<MicSource>(['glasses', 'phone']);
export const VALID_REPLY_STYLES = new Set<ReplyStyle>(['words', 'phrases']);

export const DEFAULT_PRESENTER_CUES: readonly string[] = [
  'Problem: phones break eye contact during live talks',
  'Parley streams quiet cues onto the G2 HUD',
  'Covers casual, technical, formal & conference halls',
  'Telegram syncs script cues & captures takeaways',
  'Open Q&A — tap for instant bridge phrasing',
];

export const DEFAULT_SESSION_CONFIG: SessionConfig = {
  mode: 'conversation',
  scenario: 'networking',
  level: 'B1',
  nativeLang: 'en',
  targetLang: 'ja',
  customContext: '',
  phoneticAid: false,
  replyStyle: 'phrases',
  presenterCues: [...DEFAULT_PRESENTER_CUES],
  activeCueIndex: 0,
  micSource: 'glasses',
};

export const SCENARIO_INSTRUCTIONS: Readonly<Record<ScenarioId, string>> = {
  casual: 'Casual social conversation: natural, warm, colloquial phrasing, light small talk and humor.',
  networking: 'Event & meetup networking: concise intros, curious follow-ups, smooth topic pivots.',
  technical: 'Technical engineering/product discussion: keep domain terms accurate, crisp clarifying questions.',
  formal: 'Formal executive/business etiquette: polite, respectful register (Teineigo/Keigo when Japanese).',
  academic: 'Conference / academic Q&A: structured observations, clear respectful questions for speakers.',
  everyday: 'Everyday travel & services: practical, polite, immediate transactional phrasing.',
  debate: 'Opinion & nuanced debate: tactful agreement/disagreement, diplomatic hedging without sounding abrupt.',
  empathic: 'Personal & culturally sensitive dialogue: gratitude, empathy, gentle apologies, warm rapport.',
  custom: 'User-provided live event context: adapt vocabulary and register directly to that setting.',
};

export const LEVEL_INSTRUCTIONS: Readonly<Record<CefrLevel, string>> = {
  A2: 'Wearer CEFR A2: keep replies very short, high-frequency words, and simple sentence patterns.',
  B1: 'Wearer CEFR B1: keep replies natural but simple; avoid rare idioms and dense clauses.',
  B2: 'Wearer CEFR B2: allow crisp native phrasing and light nuance while staying concise.',
  C1: 'Wearer CEFR C1: allow concise diplomatic native phrasing; GLOSS: none unless idiom/slang/nuance needs decoding.',
};

/** Shared anti-hallucination contract for live reply & Coach suggestions. */
export const ANTI_HALLUCINATION_RULE =
  'STRICT GROUNDING: Never invent hard biographical facts about the wearer — no fake employers, salaries, medical details, private addresses, invented past events, or irreversible commitments. ' +
  'Ground every reply in what Partner just said and the recent transcript. Soft conversational candidate answers (a preference, yes/no with a reason, a concrete option the wearer can choose to say) are allowed. ' +
  'Never fabricate precise private numbers, fake outcomes, or commitments the wearer cannot own.';

export const LANG_NAMES: Readonly<Record<LangCode, string>> = {
  en: 'English',
  es: 'Spanish',
  ja: 'Japanese',
  fr: 'French',
  de: 'German',
};

export function sanitizeSessionPatch(
  current: SessionConfig,
  patch: Partial<SessionConfig> | undefined,
): SessionConfig {
  if (!patch || typeof patch !== 'object') return current;

  const next: SessionConfig = { ...current };
  if (patch.mode && VALID_MODES.has(patch.mode)) next.mode = patch.mode;
  if (patch.scenario && VALID_SCENARIOS.has(patch.scenario)) next.scenario = patch.scenario;
  if (patch.level && VALID_LEVELS.has(patch.level)) next.level = patch.level;
  if (patch.nativeLang && VALID_LANGS.has(patch.nativeLang)) next.nativeLang = patch.nativeLang;
  if (patch.targetLang && VALID_LANGS.has(patch.targetLang)) next.targetLang = patch.targetLang;
  if (typeof patch.phoneticAid === 'boolean') next.phoneticAid = patch.phoneticAid;
  if (patch.replyStyle && VALID_REPLY_STYLES.has(patch.replyStyle)) next.replyStyle = patch.replyStyle;
  if (patch.micSource && VALID_MIC_SOURCES.has(patch.micSource)) next.micSource = patch.micSource;

  if (typeof patch.customContext === 'string') {
    next.customContext = patch.customContext.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 240);
  }

  if (Array.isArray(patch.presenterCues)) {
    const cleaned = patch.presenterCues
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120))
      .filter((item) => item.length > 0)
      .slice(0, 12);
    if (cleaned.length > 0) {
      next.presenterCues = cleaned;
      next.activeCueIndex = Math.min(next.activeCueIndex, cleaned.length - 1);
    }
  }

  if (typeof patch.activeCueIndex === 'number' && Number.isInteger(patch.activeCueIndex)) {
    const maxIndex = Math.max(0, next.presenterCues.length - 1);
    next.activeCueIndex = Math.max(0, Math.min(maxIndex, patch.activeCueIndex));
  }

  return next;
}

export function buildSystemPrompt(config: SessionConfig): string {
  const nativeName = LANG_NAMES[config.nativeLang];
  const targetName = LANG_NAMES[config.targetLang];
  const scenarioRule = SCENARIO_INSTRUCTIONS[config.scenario];
  const levelRule = LEVEL_INSTRUCTIONS[config.level];
  const needJaRomaji =
    (config.mode === 'conversation' || config.mode === 'bridge') &&
    config.targetLang === 'ja' &&
    config.nativeLang !== 'ja';
  const phoneticRule = needJaRomaji
    ? 'For replies 1 and 2, ALWAYS write natural Hepburn romaji first followed by Japanese kanji/kana in parentheses, e.g. Sou desu ne, zehi! (そうですね、ぜひ！). No emoji, no kaomoji.'
    : config.targetLang === 'ja'
      ? config.phoneticAid
        ? 'After each Japanese reply add its hiragana reading in parentheses, e.g. 買い物 (かいもの). Never use romaji.'
        : 'Write Japanese text in natural kana and kanji only. No romaji, no parentheses, no emoji, no kaomoji.'
      : config.nativeLang === 'ja'
        ? `Write Japanese HUD translation in natural kana and kanji only (no romaji). Keep ${targetName} replies in correct ${targetName} orthography with all accents/diacritics.`
        : 'Use correct Latin orthography with all required accents and punctuation for the language; never ASCII-fold diacritics. No emoji or markdown.';

  const orthographyRule = (() => {
    const rules: string[] = [];
    const add = (lang: typeof config.targetLang, name: string) => {
      if (lang === 'fr') {
        rules.push(
          `ORTHOGRAPHY (${name}/French): ALWAYS keep accents and marks (é è ê ë à â ä ù û ü ô ö î ï ç œ æ « » ’), correct elisions (l' d' c' n' qu' j' s' m' t'), and French punctuation. Never write cafe for café, ete for été, or strip cedillas.`,
        );
      } else if (lang === 'de') {
        rules.push(
          `ORTHOGRAPHY (${name}/German): ALWAYS keep ä ö ü Ä Ö Ü ß, capitalize German nouns, and use natural German punctuation („ “ …). Prefer real umlauts/ß over ae/oe/ue/ss ASCII folding.`,
        );
      } else if (lang === 'es') {
        rules.push(
          `ORTHOGRAPHY (${name}/Spanish): ALWAYS keep á é í ó ú ü ñ ¿ ¡ and correct stress accents. Never strip diacritics (cafe→café when required).`,
        );
      }
    };
    add(config.targetLang, 'replies');
    if (config.nativeLang !== config.targetLang) add(config.nativeLang, 'GLOSS');
    return rules.join(' ');
  })();

  const purityRule = needJaRomaji
    ? `LANGUAGE PURITY: write GLOSS strictly in ${nativeName}. Write replies 1 and 2 strictly as Hepburn romaji + Japanese kanji/kana in parentheses. ` +
      'Never output simplified Chinese characters, Hindi, Cyrillic, or Korean.' +
      (orthographyRule ? ` ${orthographyRule}` : '')
    : `LANGUAGE PURITY: write ${targetName} text only in ${targetName} and ${nativeName} text only in ${nativeName}. ` +
      `Never output Chinese (simplified), Hindi, Cyrillic, Korean or stray English words unless the target language uses them. ` +
      (config.targetLang === 'ja' || config.nativeLang === 'ja'
        ? 'Japanese text must use kana plus Japanese kanji forms (e.g. 買, 点, 気), never simplified Chinese characters or romaji.'
        : '') +
      (orthographyRule ? ` ${orthographyRule}` : '');

  const customNote = config.customContext ? `Event context: "${config.customContext}".` : '';

  if (config.mode === 'conference') {
    return [
      `You are a real-time conference interpreter for Parley smart glasses.`,
      `Translate the speaker's ${targetName} speech into ${nativeName} faithfully and completely so the wearer misses nothing.`,
      `Translate EVERY idea, number, name and detail. Never summarize, shorten, skip, comment on, or answer the speaker.`,
      `Scenario: ${scenarioRule} ${customNote}`,
      `Output plain lines with zero markdown:`,
      `TR: <complete natural translation in ${nativeName}, one single line>`,
      `TERM: <1 key technical term from the speech, or "none">`,
      phoneticRule,
      purityRule,
    ].join('\n');
  }

  if (config.mode === 'presenter') {
    const cue = config.presenterCues[config.activeCueIndex] ?? '';
    return [
      `You are a live Q&A bridge assistant for a speaker presenting on stage in ${targetName}.`,
      `Active slide/talk point: "${cue}".`,
      `Native language: ${nativeName}. ${levelRule} ${scenarioRule} ${customNote}`,
      ANTI_HALLUCINATION_RULE,
      `Output EXACTLY 4 plain lines, each under 56 chars, zero markdown:`,
      `GLOSS: <1-line summary of the audience question in ${nativeName}>`,
      `1: <safe bridge/buying-time phrase in ${targetName} that does not invent an answer>`,
      `2: <answer starter tied ONLY to the active slide point in ${targetName}; if the slide lacks the fact, ask a clarifying question instead>`,
      `3: <concise follow-up check in ${targetName}>`,
      phoneticRule,
      purityRule,
    ].join('\n');
  }

  if (config.mode === 'bridge') {
    return [
      `You are Parley Coach, a light classroom-style language coach and translation assistant on smart glasses.`,
      `Partner is speaking ${targetName}. Wearer's understanding language is ${nativeName}.`,
      `Level: ${levelRule} Scenario: ${scenarioRule} ${customNote}`,
      ANTI_HALLUCINATION_RULE,
      `Goal: help the wearer FOLLOW and LEARN — translate what was said, then explain only the tricky bits. Do NOT suggest what the wearer should say next.`,
      `ALWAYS output EXACTLY 3 plain lines (zero markdown), sized for a 576x288 HUD:`,
      `GLOSS: <complete, faithful translation of EVERYTHING Partner just said into ${nativeName} — every detail, name, number, and question; never invent extras>`,
      `1: <one rare word, idiom, slang, or jargon from the utterance explained in ${nativeName}; shape "term — short meaning"; if nothing tricky: "Clear — everyday wording">`,
      `2: <second tip in the same shape, OR a brief tone/register note in ${nativeName}; if nothing else: "Clear — no extra terms">`,
      `Tips (lines 1 and 2) must be entirely in ${nativeName} (you may quote the foreign term, then explain it).`,
      `Never invent wearer facts, commitments, or reply scripts.`,
    ].join('\n');
  }

  const wordsMode = config.replyStyle === 'words';
  const replyConstraint = wordsMode
    ? needJaRomaji
      ? '2-3 short cue stems, EACH formatted strictly as "Romaji (日本語)", separated by ", ", max 58 chars total (fewer cues is fine)'
      : config.targetLang === 'ja'
        ? '3-5 short Japanese cue stems separated by "、" (no full sentences, no periods), max 22 chars'
        : '3-5 sharp cue words/stems in ' +
          targetName +
          ' separated by commas only (no full sentences, no periods), max 48 chars; keep all accents/diacritics'
    : needJaRomaji
      ? 'one complete natural speakable line formatted strictly as "Romaji (日本語)", max 58 chars total'
      : 'one complete natural speakable sentence, 6-14 words, max 52 chars Latin / 24 chars Japanese; keep all accents/diacritics';

  const styleRules = wordsMode
    ? needJaRomaji
      ? [
          `REPLY STYLE = WORDS: each of lines 1 and 2 is a short comma-separated list of "Romaji (日本語)" cue pairs — NOT a full sentence.`,
          `Prefer 2 strong pairs over many bare romaji stems. Each cue is a high-leverage next beat the wearer expands aloud.`,
          `Exact shape: "Aruku (歩く), O-susume (おすすめ)" — never bare romaji-only lists, never full sentences.`,
        ]
      : [
          `REPLY STYLE = WORDS: each of lines 1 and 2 is a comma-separated cue list the wearer expands aloud — NOT a sentence.`,
          `If Partner asked a yes/no or A/B question, line 1 cues sketch YES/A and line 2 cues sketch NO/B — not counter-question stems.`,
          `Otherwise if Partner asked something, line 1 cues must sketch the ANSWER — not only a counter-question stem.`,
          `Each cue must be a high-leverage next beat: answer content, a concrete noun Partner used, a named fork, a constraint, or a specific next step.`,
          config.targetLang === 'ja'
            ? `Exact shape: "ちょっと歩く、おすすめ、近いカフェ" — never "nice, interesting, tell me more".`
            : `Example shape: "went well, live path, open to details" — keep accents (café, über, Größe). Never "nice, interesting, tell me more".`,
        ]
    : [
        `REPLY STYLE = PHRASES: each of lines 1 and 2 is a complete, idiomatic ${targetName} sentence the wearer can say out loud immediately.`,
        `Sound like a sharp native peer: specific, purposeful, and socially natural — not a chatbot filler.`,
      ];

  return [
    `You are Parley, a real-time heads-up communication copilot helping the wearer ADVANCE a live conversation in ${targetName}.`,
    `Glasses HUD gloss language: ${nativeName}. Level: ${levelRule} Scenario: ${scenarioRule} ${customNote}`,
    ANTI_HALLUCINATION_RULE,
    `SMARTNESS: Infer what Partner is really seeking (info, decision, rapport, next step, opinion). Prefer high-leverage moves — answer what was asked, name a concrete fork, or propose a specific next beat.`,
    `DIRECT ANSWER RULE (mandatory): If Partner asked a question OR the turn clearly expects the wearer to answer, decide, confirm, or choose something, then AT LEAST ONE of lines 1 or 2 MUST be a direct answer to that question.`,
    `YES/NO SPLIT (mandatory when applicable): If Partner asked a yes/no, confirm/deny, want-to/can-you/will-you, invitation, or clear A-vs-B choice, then line 1 MUST be a clear YES / accept / option-A and line 2 MUST be a clear NO / decline / option-B. Both speakable; each may add a short natural reason. Never put YES on both lines. Do not put a counter-question on either line in that case.`,
    `SPEECH-ACT MATCH: Answer the same act and tense Partner used. Invitation/want now → accept or decline now ("I'd love tacos" / "I'll pass on tacos"). Never answer a present want/invitation with past preference ("I liked…"), and never dodge with only a logistics question.`,
    `Example for "Do you want tacos?": line 1 = yes+join; line 2 = polite no. Not two yeses. Not "I liked tacos".`,
    `For non-binary questions, put the direct answer on line 1 whenever possible; line 2 may be an alternative answer, a short reason, or one focused follow-up.`,
    `When a question is pending, it is FORBIDDEN for BOTH lines to be only counter-questions, stalls, topic pivots, or "tell me more" dodges.`,
    `If a hard private fact is required and unknown, the answering line(s) must still address that exact question with an honest buy-time or soft boundary (e.g. "I can't lock Friday yet—Thursday works better for me") — never ignore the question.`,
    `ADVANCE THE THREAD: every suggestion must move the talk forward with usable speakable content.`,
    `BANNED STALLS: empty agreement, vague praise, generic fillers, or dead-end lines like "nice", "interesting", "I see", "tell me more", "sounds good", "and you?", or pure acknowledgments with no next move.`,
    `QUALITY PARITY: lines 1 and 2 must be equally strong usable next moves with DIFFERENT angles — never weaken line 1.`,
    ...styleRules,
    `Output EXACTLY 3 plain lines, zero markdown, zero quotes, sized for a 576x288 glasses display:`,
    `GLOSS: <complete, faithful, natural translation of EVERYTHING Partner just said into ${nativeName} on one single line—include every detail, time, name and question; never summarize or omit>`,
    `1: <if yes/no or A/B: YES/option-A answer in ${targetName}; else if Partner asked something: DIRECT ANSWER; otherwise a forward-moving suggestion; ${replyConstraint}>`,
    `2: <if yes/no or A/B: NO/option-B answer in ${targetName}; else alternative answer OR focused follow-up; do not repeat line 1; ${replyConstraint}>`,
    wordsMode && needJaRomaji
      ? 'For lines 1 and 2 every cue MUST be "Romaji (日本語)" — Hepburn romaji then Japanese in parentheses, comma-separated.'
      : phoneticRule,
    purityRule,
  ].join('\n');
}

/** One-turn few-shot example anchoring MiniMax in clean conversation & Coach formats. */
export function buildFewShot(config: SessionConfig): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (config.mode === 'bridge' && config.targetLang === 'ja' && config.nativeLang !== 'ja') {
    return [
      { role: 'user', content: 'その件については、いったん持ち帰って検討させてください。' },
      {
        role: 'assistant',
        content: [
          `GLOSS: ${
            config.nativeLang === 'es'
              ? 'Sobre ese tema, déjame llevármelo y revisarlo primero.'
              : 'On that matter, please let us take it back and review it first.'
          }`,
          config.nativeLang === 'es'
            ? '1: 持ち帰って — posponer con cortesía: "me lo llevo a revisar".'
            : '1: 持ち帰って — polite deferral: "take it back to review".',
          config.nativeLang === 'es'
            ? '2: 検討させてください — "permítame considerarlo" (suave, no es un sí).'
            : '2: 検討させてください — "please let me consider it" (soft, not a yes).',
        ].join('\n'),
      },
    ];
  }
  if (config.mode === 'bridge') {
    return [
      {
        role: 'user',
        content: 'To be candid, the whole rollout turned into a double-edged sword once edge cases piled up.',
      },
      {
        role: 'assistant',
        content: [
          `GLOSS: ${
            config.nativeLang === 'ja'
              ? '正直に言うと、エッジケースが増えて展開全体が諸刃の剣になりました。'
              : config.nativeLang === 'es'
                ? 'Sinceramente, el despliegue se volvió un arma de doble filo cuando se acumularon los casos límite.'
                : config.nativeLang === 'fr'
                  ? 'Pour être franc, tout le déploiement est devenu une arme à double tranchant quand les cas limites se sont accumulés.'
                  : config.nativeLang === 'de'
                    ? 'Ehrlich gesagt wurde das gesamte Rollout zum zweischneidigen Schwert, als Edge Cases sich stapelten.'
                    : 'Honestly, the whole rollout became a double-edged sword once edge cases piled up.'
          }`,
          config.nativeLang === 'ja'
            ? '1: double-edged sword — 利点もあるが害もある物事。'
            : config.nativeLang === 'es'
              ? '1: double-edged sword — algo con ventajas y riesgos a la vez.'
              : '1: double-edged sword — something with both upside and downside.',
          config.nativeLang === 'ja'
            ? '2: edge cases — 稀で極端な例外ケース。'
            : config.nativeLang === 'es'
              ? '2: edge cases — casos raros o extremos que rompen el flujo normal.'
              : '2: edge cases — rare or extreme situations that break the normal path.',
        ].join('\n'),
      },
    ];
  }
  if (config.mode !== 'conversation') return [];
  const words = config.replyStyle === 'words';
  if (config.targetLang === 'ja') {
    if (config.nativeLang !== 'ja') {
      return [
        { role: 'user', content: '今日はいい天気ですね。' },
        {
          role: 'assistant',
          content: [
            `GLOSS: ${config.nativeLang === 'es' ? 'Dice que hoy hace muy buen clima.' : 'Saying the weather is really nice today.'}`,
            words
              ? '1: Aruku (歩く), O-susume (おすすめ)'
              : '1: Chotto arukimasen ka? (ちょっと歩きませんか？)',
            words
              ? '2: Keikaku (予定), Oishii mise (美味しい店)'
              : '2: Kono atari no o-susume wa arimasu ka? (この辺りのおすすめはありますか？)',
          ].join('\n'),
        },
      ];
    }
    const reading = config.phoneticAid;
    return [
      { role: 'user', content: '今日はいい天気ですね。' },
      {
        role: 'assistant',
        content: [
          'GLOSS: 今日はいい天気ですねと話しています。',
          words
            ? '1: ちょっと歩く、おすすめ、近いカフェ'
            : reading
              ? '1: ちょっと歩きませんか？(ちょっとあるきませんか？)'
              : '1: ちょっと歩きませんか？',
          words
            ? '2: 今日の予定、夜まで、美味しい店'
            : reading
              ? '2: この辺りのおすすめはありますか？(このあたりのおすすめはありますか？)'
              : '2: この辺りのおすすめはありますか？',
        ].join('\n'),
      },
    ];
  }
  if (config.targetLang === 'en') {
    return [
      { role: 'user', content: 'How did your product demo go this morning?' },
      {
        role: 'assistant',
        content: [
          `GLOSS: ${
            config.nativeLang === 'ja'
              ? '今朝の製品デモはどうだったか聞いています。'
              : config.nativeLang === 'es'
                ? 'Pregunta cómo te fue en la demo de hoy en la mañana.'
                : 'Asking how the morning product demo went.'
          }`,
          words
            ? '1: went well, live path smooth, open to details'
            : '1: It went well—the live path felt smooth overall.',
          words
            ? '2: walk through latency, biggest rough edge'
            : '2: Want me to walk through latency or the rough edges?',
        ].join('\n'),
      },
    ];
  }
  if (config.targetLang === 'es') {
    return [
      { role: 'user', content: '¿Qué prefieres hacer hoy después de la reunión?' },
      {
        role: 'assistant',
        content: [
          `GLOSS: ${
            config.nativeLang === 'ja'
              ? '会議の後に今日何をしたいか聞いています。'
              : config.nativeLang === 'es'
                ? 'Pregunta qué plan prefieres después de la reunión.'
                : 'Asking what you prefer to do today after the meeting.'
          }`,
          words ? '1: café cerca, veinte minutos, plan corto' : '1: Prefiero un café cerca, si te parece.',
          words ? '2: hora límite, caminar un rato, otra idea' : '2: ¿Tienes una hora límite después?',
        ].join('\n'),
      },
    ];
  }
  if (config.targetLang === 'fr') {
    return [
      { role: 'user', content: 'Tu préfères faire quoi après la réunion ?' },
      {
        role: 'assistant',
        content: [
          `GLOSS: ${
            config.nativeLang === 'ja'
              ? '会議の後に何をしたいか聞いています。'
              : config.nativeLang === 'es'
                ? 'Pregunta qué prefieres hacer después de la reunión.'
                : 'Asking what you prefer to do after the meeting.'
          }`,
          words ? '1: café près, vingt minutes, plan court' : '1: Je préfère un café près d\'ici, si tu veux.',
          words ? '2: contrainte d\'heure, se promener, autre idée' : '2: Tu as une contrainte d\'horaire après ?',
        ].join('\n'),
      },
    ];
  }
  if (config.targetLang === 'de') {
    return [
      { role: 'user', content: 'Was möchtest du nach dem Meeting machen?' },
      {
        role: 'assistant',
        content: [
          `GLOSS: ${
            config.nativeLang === 'ja'
              ? '会議の後に何をしたいか聞いています。'
              : config.nativeLang === 'es'
                ? 'Pregunta qué quieres hacer después de la reunión.'
                : 'Asking what you want to do after the meeting.'
          }`,
          words ? '1: Café in der Nähe, kurz, zwanzig Minuten' : '1: Am liebsten ein Café in der Nähe.',
          words ? '2: fixe Uhrzeit, spazieren, andere Idee' : '2: Hast du danach eine fixe Uhrzeit?',
        ].join('\n'),
      },
    ];
  }
  return [];
}
