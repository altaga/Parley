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

export interface ModeMeta {
  id: AppMode;
  shortLabel: string;
  label: string;
  defaultMic: MicSource;
  summary: string;
}

export interface ScenarioMeta {
  id: ScenarioId;
  shortLabel: string;
  label: string;
  summary: string;
}

export interface LevelMeta {
  id: CefrLevel;
  label: string;
  summary: string;
}

export interface LanguagePair {
  id: string;
  nativeLang: LangCode;
  targetLang: LangCode;
  label: string;
}

export interface PlacementQuestion {
  id: number;
  tier: CefrLevel;
  prompt: string;
  options: [string, string, string];
  correctIndex: 0 | 1 | 2;
}

export interface PlacementResult {
  score: number;
  total: number;
  level: CefrLevel;
  summary: string;
}

export const MODES: ReadonlyArray<ModeMeta> = [
  {
    id: 'conversation',
    shortLabel: 'CONV',
    label: 'Conversation Copilot',
    defaultMic: 'glasses',
    summary: 'Live gloss + 3 natural replies calibrated to your level and scenario.',
  },
  {
    id: 'conference',
    shortLabel: 'CONF',
    label: 'Conference Prompter',
    defaultMic: 'phone',
    summary: 'Continuous large-hall translation feed while watching slides + Q&A takeaways.',
  },
  {
    id: 'presenter',
    shortLabel: 'PRES',
    label: 'Presenter Cue & Q&A',
    defaultMic: 'glasses',
    summary: 'Glanceable talk bullets synced from Telegram with instant Q&A bridge replies.',
  },
  {
    id: 'bridge',
    shortLabel: 'COACH',
    label: 'Language Coach',
    defaultMic: 'glasses',
    summary: 'Classroom listen mode: translates speech into your language and explains rare words or idioms.',
  },
];

export const SCENARIOS: ReadonlyArray<ScenarioMeta> = [
  { id: 'casual', shortLabel: 'CASUAL', label: 'Casual / Social', summary: 'Small talk, friends, warm natural flow' },
  { id: 'networking', shortLabel: 'NETWK', label: 'Networking / Events', summary: 'Icebreakers, intros, follow-ups' },
  { id: 'technical', shortLabel: 'TECH', label: 'Technical / Engineering', summary: 'Systems, product, architecture terms' },
  { id: 'formal', shortLabel: 'FORMAL', label: 'Formal / Executive', summary: 'Clients, leadership, polite etiquette' },
  { id: 'academic', shortLabel: 'ACAD', label: 'Academic / Conference Q&A', summary: 'Talks, panels, thoughtful questions' },
  { id: 'everyday', shortLabel: 'DAILY', label: 'Everyday / Travel', summary: 'Restaurants, transit, hotels, errands' },
  { id: 'debate', shortLabel: 'DEBATE', label: 'Debate / Nuanced Opinion', summary: 'Tactful agreement & polite hedging' },
  { id: 'empathic', shortLabel: 'EMPATH', label: 'Empathic / Cultural', summary: 'Gratitude, apologies, personal rapport' },
  { id: 'custom', shortLabel: 'CUSTOM', label: 'Custom Event Context', summary: 'Uses your custom event note' },
];

export const LEVELS: ReadonlyArray<LevelMeta> = [
  { id: 'A2', label: 'A2 · Foundation', summary: 'Concise native gloss + short simple target replies' },
  { id: 'B1', label: 'B1 · Intermediate', summary: 'Helps on fast/tricky parts + natural daily replies' },
  { id: 'B2', label: 'B2 · Upper-Int', summary: 'Explains idioms/jargon + fluent idiomatic replies' },
  { id: 'C1', label: 'C1 · Advanced', summary: 'Zero translation; nuanced diplomacy & vocabulary' },
];

export const LANGUAGE_PAIRS: ReadonlyArray<LanguagePair> = [
  { id: 'en-ja', nativeLang: 'en', targetLang: 'ja', label: 'EN -> JA' },
  { id: 'en-es', nativeLang: 'en', targetLang: 'es', label: 'EN -> ES' },
  { id: 'en-de', nativeLang: 'en', targetLang: 'de', label: 'EN -> DE' },
  { id: 'en-fr', nativeLang: 'en', targetLang: 'fr', label: 'EN -> FR' },
  { id: 'es-en', nativeLang: 'es', targetLang: 'en', label: 'ES -> EN' },
  { id: 'es-ja', nativeLang: 'es', targetLang: 'ja', label: 'ES -> JA' },
];

export const DEFAULT_PRESENTER_CUES: string[] = [
  'Problem: phones break eye contact during live talks',
  'Parley streams quiet cues onto the G2 HUD',
  'Covers casual, technical, formal & conference halls',
  'Telegram syncs script cues & captures takeaways',
  'Open Q&A — tap for instant bridge phrasing',
];

export const SAMPLE_TURN_PROMPTS: Readonly<Record<AppMode, { en: string; ja: string }>> = {
  conversation: {
    en: 'We are shipping our new hardware SDK next month, though memory limits on BLE were tough.',
    ja: '来月新しいハードウェアSDKをリリースしますが、BLEのメモリ制限が大変でした。',
  },
  conference: {
    en: 'On this slide, moving inference to the edge reduced latency from 900ms down to under 180ms.',
    ja: 'このスライドでは、エッジ推論によって遅延を900ミリ秒から180ミリ秒以下に削減した結果を示しています。',
  },
  presenter: {
    en: 'Interesting demo—how do you keep the glasses from falling behind when someone speaks fast?',
    ja: '面白いデモですね。早口のときにメガネの表示が遅れないようどう工夫していますか？',
  },
  bridge: {
    en: 'To be candid, the whole rollout turned into a double-edged sword once edge cases piled up.',
    ja: '正直なところ、エッジケースが増えて諸刃の剣になってしまいました。',
  },
};

const EN_PLACEMENT_BANK: ReadonlyArray<PlacementQuestion> = [
  {
    id: 1,
    tier: 'A2',
    prompt: 'You want someone to repeat more slowly:',
    options: [
      'Could you say that a bit slower?',
      'Repeat me fast again please.',
      'I am slow for listening you.',
    ],
    correctIndex: 0,
  },
  {
    id: 2,
    tier: 'A2',
    prompt: 'At a meetup, you ask what they work on:',
    options: [
      'What brings you to work here?',
      'What kind of projects are you working on?',
      'Tell me your job function now.',
    ],
    correctIndex: 1,
  },
  {
    id: 3,
    tier: 'B1',
    prompt: 'Smooth transition when changing topics:',
    options: [
      'Stop that, new subject.',
      'Speaking of that, how did you test it?',
      'In another hand, let us jump.',
    ],
    correctIndex: 1,
  },
  {
    id: 4,
    tier: 'B1',
    prompt: 'A speaker mentions "off the top of my head":',
    options: [
      'Without checking notes first',
      'Forgotten completely',
      'Written on the top slide',
    ],
    correctIndex: 0,
  },
  {
    id: 5,
    tier: 'B1',
    prompt: 'Polite technical clarification during a chat:',
    options: [
      'Your explanation is unclear.',
      'Just to make sure I follow—you mean local?',
      'Why you did not explain better?',
    ],
    correctIndex: 1,
  },
  {
    id: 6,
    tier: 'B2',
    prompt: 'Tactful disagreement in a product discussion:',
    options: [
      'No, that metric fails completely.',
      'I see your point, though latency might suffer.',
      'I disagree all of your idea.',
    ],
    correctIndex: 1,
  },
  {
    id: 7,
    tier: 'B2',
    prompt: 'Natural meaning of "ballpark figure":',
    options: [
      'An exact audited total',
      'A stadium venue capacity',
      'A rough approximate estimate',
    ],
    correctIndex: 2,
  },
  {
    id: 8,
    tier: 'B2',
    prompt: 'Polite Q&A question at a conference:',
    options: [
      'How do you envision this scaling at load?',
      'Does it even scale or crash?',
      'Tell us why scaling is broken.',
    ],
    correctIndex: 0,
  },
  {
    id: 9,
    tier: 'C1',
    prompt: 'Diplomatic way to defer a sensitive decision:',
    options: [
      'Let us table that until we check the data.',
      'We cancel this talk right now.',
      'Put it on the table and forget it.',
    ],
    correctIndex: 0,
  },
  {
    id: 10,
    tier: 'C1',
    prompt: 'Nuance of "a double-edged sword" in strategy:',
    options: [
      'Unnecessary duplicate work',
      'A benefit that also introduces a tradeoff',
      'A strictly harmful mistake',
    ],
    correctIndex: 1,
  },
];

const JA_PLACEMENT_BANK: ReadonlyArray<PlacementQuestion> = [
  {
    id: 1,
    tier: 'A2',
    prompt: 'Ask politely to speak a bit slower:',
    options: [
      'Mou sukoshi yukkuri onegaishimasu',
      'Hayaku hanashite kudasai',
      'Kikimasen deshita yo',
    ],
    correctIndex: 0,
  },
  {
    id: 2,
    tier: 'A2',
    prompt: 'Polite first-time greeting at an event:',
    options: [
      'Hajimemashite, yoroshiku onegaishimasu',
      'Otsukaresama, sayonara',
      'Gomen, namae wa nani?',
    ],
    correctIndex: 0,
  },
  {
    id: 3,
    tier: 'B1',
    prompt: 'Ask what field someone is building in:',
    options: [
      'Donna bunya no project wo shite imasu ka?',
      'Shigoto wa doko desu ka?',
      'Nani wo kaimashita ka?',
    ],
    correctIndex: 0,
  },
  {
    id: 4,
    tier: 'B1',
    prompt: 'Meaning of "Naruhodo, tashika ni":',
    options: [
      'I completely disagree',
      'I see, that makes a lot of sense',
      'Let us leave early',
    ],
    correctIndex: 1,
  },
  {
    id: 5,
    tier: 'B1',
    prompt: 'Confirm you understood a detail correctly:',
    options: [
      'Sore wa machigai desu ne',
      'Tsumari, on-device de ugoku to iu koto desu ka?',
      'Zenzen wakarimasen',
    ],
    correctIndex: 1,
  },
  {
    id: 6,
    tier: 'B2',
    prompt: 'Polite way to ask a question at a conference:',
    options: [
      'Shitsumon shitemo yoroshii deshou ka?',
      'Ima kotaete kudasai',
      'Sore wa dame ja nai?',
    ],
    correctIndex: 0,
  },
  {
    id: 7,
    tier: 'B2',
    prompt: 'Meaning of "Chotto kento sasete kudasai":',
    options: [
      'Confirmed immediately',
      'Let me think it over / review it politely',
      'Refused permanently',
    ],
    correctIndex: 1,
  },
  {
    id: 8,
    tier: 'B2',
    prompt: 'Tactful technical nuance ("tradeoff"):',
    options: [
      'Ryoumen no kadai ga arimasu ne',
      'Subete kanpeki desu',
      'Mondai wa zero desu',
    ],
    correctIndex: 0,
  },
  {
    id: 9,
    tier: 'C1',
    prompt: 'Respectful Keigo to thank a keynote speaker:',
    options: [
      'Kichou na go-kouen arigatou gozaimashita',
      'Hanashi yokatta yo',
      'Mata kondo ne',
    ],
    correctIndex: 0,
  },
  {
    id: 10,
    tier: 'C1',
    prompt: 'Nuance of "Sasuga desu ne" in business:',
    options: [
      'That was careless',
      'Impressive, just as expected from your team',
      'Please hurry up',
    ],
    correctIndex: 1,
  },
];

const ES_PLACEMENT_BANK: ReadonlyArray<PlacementQuestion> = [
  {
    id: 1,
    tier: 'A2',
    prompt: 'Ask politely to speak slower in Spanish:',
    options: [
      'Podrias hablar un poco mas despacio?',
      'Habla lento ahora.',
      'No oigo tu voz bien.',
    ],
    correctIndex: 0,
  },
  {
    id: 2,
    tier: 'A2',
    prompt: 'Friendly meetup introduction in Spanish:',
    options: [
      'Mucho gusto, en que proyecto trabajas?',
      'Hola, dame tu trabajo.',
      'Que haces aqui hoy?',
    ],
    correctIndex: 0,
  },
  {
    id: 3,
    tier: 'B1',
    prompt: 'Natural topic transition in Spanish:',
    options: [
      'A proposito de lo que comentabas...',
      'Cambiando bruto de tema...',
      'De otra manera cerrada...',
    ],
    correctIndex: 0,
  },
  {
    id: 4,
    tier: 'B1',
    prompt: 'Meaning of "ir al grano":',
    options: [
      'Grab lunch',
      'Get straight to the point',
      'Speak in circles',
    ],
    correctIndex: 1,
  },
  {
    id: 5,
    tier: 'B1',
    prompt: 'Polite technical clarification in Spanish:',
    options: [
      'No entendiste lo que preguntaba.',
      'Para confirmar, procesan el audio en servidor?',
      'Explica mejor por favor.',
    ],
    correctIndex: 1,
  },
  {
    id: 6,
    tier: 'B2',
    prompt: 'Courteous disagreement during a talk:',
    options: [
      'Estas totalmente equivocado.',
      'Tiene sentido, aunque me preocupa la latencia.',
      'No sirve ese enfoque.',
    ],
    correctIndex: 1,
  },
  {
    id: 7,
    tier: 'B2',
    prompt: 'Meaning of "quedarse en blanco":',
    options: [
      'Go blank / suddenly forget your words',
      'Wear formal attire',
      'Finish a presentation early',
    ],
    correctIndex: 0,
  },
  {
    id: 8,
    tier: 'B2',
    prompt: 'Clear audience Q&A question in Spanish:',
    options: [
      'Como manejan los picos de latencia en vivo?',
      'Por que falla tanto el sistema?',
      'Cuando arreglan eso?',
    ],
    correctIndex: 0,
  },
  {
    id: 9,
    tier: 'C1',
    prompt: 'Diplomatic deferral in an executive talk:',
    options: [
      'Conviene madurar ese punto con metricas reales.',
      'Lo dejamos botado por ahora.',
      'No queremos hacerlo.',
    ],
    correctIndex: 0,
  },
  {
    id: 10,
    tier: 'C1',
    prompt: 'Meaning of "arma de doble filo":',
    options: [
      'An advantage that also carries a tradeoff',
      'A completely safe tool',
      'An unsolvable bug',
    ],
    correctIndex: 0,
  },
];

export function getPlacementQuestions(targetLang: LangCode): ReadonlyArray<PlacementQuestion> {
  if (targetLang === 'ja') return JA_PLACEMENT_BANK;
  if (targetLang === 'es') return ES_PLACEMENT_BANK;
  return EN_PLACEMENT_BANK;
}

export function scorePlacementTest(
  answers: ReadonlyArray<number>,
  questions: ReadonlyArray<PlacementQuestion>,
): PlacementResult {
  let score = 0;
  const total = questions.length;
  for (let i = 0; i < total; i += 1) {
    if (answers[i] === questions[i]?.correctIndex) {
      score += 1;
    }
  }

  let level: CefrLevel = 'A2';
  let summary = 'Focus on concise glosses and short natural replies.';
  if (score >= 9) {
    level = 'C1';
    summary = 'Minimal clutter; nuance, idioms, and executive phrasing.';
  } else if (score >= 7) {
    level = 'B2';
    summary = 'Highlights idioms/jargon with fluent natural responses.';
  } else if (score >= 4) {
    level = 'B1';
    summary = 'Balanced support on tricky turns + everyday phrasing.';
  }

  return { score, total, level, summary };
}
