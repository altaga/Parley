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

export interface SessionConfig {
  mode: AppMode;
  scenario: ScenarioId;
  level: CefrLevel;
  nativeLang: LangCode;
  targetLang: LangCode;
  customContext: string;
  phoneticAid: boolean;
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
  A2: 'User has basic foundation: give a 1-line concept in native language + 2 very basic, easy conversation-keeper ideas in target language (never invent personal facts).',
  B1: 'User is intermediate: give a 1-line concept in native language + 2 natural, simple conversation-keeper ideas in target language (never invent personal facts).',
  B2: 'User is upper-intermediate: give a 1-line concept/nuance in native language + 2 crisp open conversation-keeper ideas in target language (never invent personal facts).',
  C1: 'User is advanced: skip obvious translation (GLOSS: none unless idiom/nuance) + 2 concise diplomatic conversation-keeper ideas in target language (never invent personal facts).',
};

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
        ? `Write Japanese HUD translation in natural kana and kanji only (no romaji). Keep ${targetName} replies clean ASCII/Latin + standard accents.`
        : 'Keep output clean ASCII/Latin + standard accents; no emoji or markdown.';

  const purityRule = needJaRomaji
    ? `LANGUAGE PURITY: write GLOSS strictly in ${nativeName}. Write replies 1 and 2 strictly as Hepburn romaji + Japanese kanji/kana in parentheses. ` +
      'Never output simplified Chinese characters, Hindi, Cyrillic, or Korean.'
    : `LANGUAGE PURITY: write ${targetName} text only in ${targetName} and ${nativeName} text only in ${nativeName}. ` +
      `Never output Chinese (simplified), Hindi, Cyrillic, Korean or stray English words unless the target language uses them. ` +
      (config.targetLang === 'ja' || config.nativeLang === 'ja'
        ? 'Japanese text must use kana plus Japanese kanji forms (e.g. 買, 点, 気), never simplified Chinese characters or romaji.'
        : '');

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
      `Output EXACTLY 4 plain lines, each under 56 chars, zero markdown:`,
      `GLOSS: <1-line summary of the audience question in ${nativeName}>`,
      `1: <bridge/buying-time phrase in ${targetName}>`,
      `2: <direct answer starter tying back to the slide in ${targetName}>`,
      `3: <concise follow-up check in ${targetName}>`,
      phoneticRule,
      purityRule,
    ].join('\n');
  }

  if (config.mode === 'bridge') {
    const replySpec = needJaRomaji
      ? 'formatted strictly as "Romaji (日本語)", max 62 chars total'
      : 'max 54 chars';
    return [
      `You are Parley Rescue, an instant conversational lifeline for a speaker fluent in ${targetName} who froze, missed what was just said, or hit a tricky idiom.`,
      `Passive buffer rule: if the speech is plain literal everyday talk AND does NOT contain "Rescue intent" or "Explicit rescue requested", output ONLY:`,
      `STATUS: clear`,
      `Lifeline rule: if the speech contains an idiom, slang, indirect/polite refusal, figurative expression, dense jargon, OR mentions "Rescue intent" or "Explicit rescue requested", ALWAYS output EXACTLY these 4 lines (zero markdown):`,
      `STATUS: assist`,
      `NOTE: <clear 1-line plain explanation in ${nativeName} of what they just meant, asked, or implied>`,
      `1: <immediate natural bridge / stalling phrase in ${targetName} matching the requested rescue intent so the wearer buys 3 seconds without freezing, ${replySpec}>`,
      `2: <confident, concrete recovery reply or clarifying follow-up in ${targetName} tailored to what they just said, ${replySpec}>`,
      phoneticRule,
      purityRule,
    ].join('\n');
  }

  const replyConstraint = needJaRomaji
    ? 'short natural phrase formatted strictly as "Romaji (日本語)", max 58 chars total'
    : '4-9 words, max 42 chars Latin / 18 chars Japanese';

  return [
    `You are Parley, a real-time heads-up communication copilot for someone speaking fluent, natural, well-structured ${targetName}.`,
    `Glasses HUD output language for what they said: ${nativeName}. Scenario: ${scenarioRule} ${customNote}`,
    `Write every reply like an articulate native ${targetName} speaker—natural, idiomatic, concise, well-structured, and never dumbed down.`,
    `Output EXACTLY 3 plain lines, zero markdown, zero quotes, sized for a 576x288 glasses display:`,
    `GLOSS: <complete, faithful, natural translation of EVERYTHING they just said into ${nativeName} on one single line—include every detail, time, name and question, never summarize or omit anything>`,
    `1: <natural, well-structured native reaction or direct reply in ${targetName}, ${replyConstraint}, never invent personal facts>`,
    `2: <natural, well-structured follow-up question in ${targetName} advancing the chat without repeating their question, ${replyConstraint}>`,
    phoneticRule,
    purityRule,
  ].join('\n');
}

/** One-turn few-shot example anchoring MiniMax-M3 in clean conversation & rescue formats. */
export function buildFewShot(config: SessionConfig): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (config.mode === 'bridge' && config.targetLang === 'ja' && config.nativeLang !== 'ja') {
    return [
      { role: 'user', content: 'その件については、いったん持ち帰って検討させてください。' },
      {
        role: 'assistant',
        content: [
          'STATUS: assist',
          `NOTE: ${
            config.nativeLang === 'es'
              ? 'Expresión cortés para posponer: "déjame revisarlo con mi equipo".'
              : 'Polite indirect deferral: "let us take this back to review internally."'
          }`,
          '1: Shouchi shimashita, omachi shite imasu. (承知しました、お待ちしています。)',
          '2: Itsu goro ohenji itadakemasu ka? (いつ頃お返事いただけますか？)',
        ].join('\n'),
      },
    ];
  }
  if (config.mode !== 'conversation') return [];
  if (config.targetLang === 'ja') {
    if (config.nativeLang !== 'ja') {
      return [
        { role: 'user', content: '今日はいい天気ですね。' },
        {
          role: 'assistant',
          content: [
            `GLOSS: ${config.nativeLang === 'es' ? 'Dice que hoy hace muy buen clima.' : 'Saying the weather is really nice today.'}`,
            '1: Hontou ni kimochi ii desu ne! (本当に気持ちいいですね！)',
            '2: Shuumatsu wa nani ka yotei arimasu ka? (週末は何か予定ありますか？)',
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
          reading ? '1: 本当に気持ちいいですね。(ほんとうにきもちいいですね。)' : '1: 本当に気持ちいいですね。',
          reading ? '2: 週末は何か予定ありますか？(しゅうまつはなにかよていありますか？)' : '2: 週末は何か予定ありますか？',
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
          '1: Really well, they loved the live latency.',
          '2: Which part caught their attention most?',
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
          '1: Me gustaría cenar tranquilo por el centro.',
          '2: ¿Conoces algún buen lugar cerca?',
        ].join('\n'),
      },
    ];
  }
  return [];
}
