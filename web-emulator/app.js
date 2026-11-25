// Parley Web Emulator: browser EMULATOR of the Even Realities G2 glasses.
// Mirrors the official evenhub-simulator: 576x288 monochrome display driven only by up / down / click / double_click.
// Zero secrets in browser JS; every upstream call routes through same-origin /api/* BFF functions.
const $ = (id) => document.getElementById(id);
const SPEECH_LANG = { en: 'en-US', es: 'es-MX', ja: 'ja-JP', de: 'de-DE', fr: 'fr-FR' };
const MAX_FILE_SECONDS = 90;

const MODES = [
  { id: 'conversation', label: 'Live Chat (1-on-1)', short: 'LIVE CHAT' },
  { id: 'conference', label: 'Conference (Talk + Summary)', short: 'CONFERENCE' },
  { id: 'presenter', label: 'Teleprompter (Notes + Q&A)', short: 'TELEPROMPTER' },
  { id: 'bridge', label: 'Rescue (Quiet Assist)', short: 'RESCUE' },
];

const SCENARIOS = [
  ['casual', 'Casual'],
  ['networking', 'Networking'],
  ['technical', 'Tech'],
  ['formal', 'Formal'],
  ['academic', 'Academic'],
  ['everyday', 'Everyday'],
  ['debate', 'Debate'],
  ['empathic', 'Empathic'],
];

const LEVELS = ['A2', 'B1', 'B2', 'C1'];
const LANG_CODES = ['en', 'es', 'ja', 'de', 'fr'];

const DEFAULT_CUES = [
  'Phones break eye contact in the moments that matter most.',
  'Parley puts a calm, real-time copilot right inside Even G2.',
  'Live Chat translates what they say and gives two crisp replies.',
  'Conference turns the full waveguide into an ordered translation stream.',
  'Telegram captures a structured summary with names, companies, and roles.',
  'Open Q&A — thank you all.',
];

const LIVE_PROMPTS = {
  ja: [
    {
      tag: 'Live Chat · Networking',
      targetMode: 'conversation',
      text: '初めまして、株式会社EdgeLabsでCTOをしている佐藤健司です。御社のスマートグラス向けAIを見に来ました。',
    },
    {
      tag: 'Conference · Tech Talk',
      targetMode: 'conference',
      text: 'Aether Roboticsのリードエンジニア高橋美咲です。音声からG2ディスプレイまで180ミリ秒未満で低遅延ストリーミング推論を動かしています。',
    },
    { tag: 'Rescue · Tricky Idiom', targetMode: 'bridge', text: 'その件については、いったん持ち帰って検討させてください。' },
  ],
  es: [
    {
      tag: 'Live Chat · Networking',
      targetMode: 'conversation',
      text: 'Mucho gusto, soy Sofía Mendoza, directora de producto en EdgeLabs. ¿Cómo conectan Parley con los lentes G2?',
    },
    {
      tag: 'Conference · Tech Talk',
      targetMode: 'conference',
      text: 'Soy Carlos Vega, arquitecto en NovaCloud: nuestra arquitectura transmite audio PCM de 16 kHz por WebSocket bajo 180 ms.',
    },
    { tag: 'Rescue · Tricky Idiom', targetMode: 'bridge', text: 'Para ir al grano, vamos a darle una vuelta antes de cerrar el trato.' },
  ],
  de: [
    {
      tag: 'Live Chat · Networking',
      targetMode: 'conversation',
      text: 'Freut mich, ich bin Lukas Weber, Product Lead bei EdgeLabs. Woran arbeitet Ihr Team aktuell?',
    },
    {
      tag: 'Conference · Tech Talk',
      targetMode: 'conference',
      text: 'Hier spricht Hannah Becker von Aether Robotics: Wir streamen Live-Sprache über einen Zero-Trust-Proxy unter 180 ms.',
    },
    { tag: 'Rescue · Tricky Idiom', targetMode: 'bridge', text: 'Lassen Sie uns das kurz auf den Punkt bringen, bevor wir entscheiden.' },
  ],
  fr: [
    {
      tag: 'Live Chat · Networking',
      targetMode: 'conversation',
      text: 'Enchanté, je suis Camille Laurent, chef de produit chez EdgeLabs. Quel cas d’usage privilégiez-vous sur les G2 ?',
    },
    {
      tag: 'Conference · Tech Talk',
      targetMode: 'conference',
      text: 'Ici Julien Moreau d’Aether Robotics : notre flux audio 16 kHz passe en temps réel sous les 180 ms.',
    },
    { tag: 'Rescue · Tricky Idiom', targetMode: 'bridge', text: 'On va remettre ça sur le métier pour éviter tout malentendu.' },
  ],
  en: [
    {
      tag: 'Live Chat · Networking',
      targetMode: 'conversation',
      text: 'Hi, I am Elena Rostova, VP of Product at EdgeLabs — great meeting you, what are you building for Even G2?',
    },
    {
      tag: 'Conference · Tech Talk',
      targetMode: 'conference',
      text: 'I am Marcus Chen, Staff Engineer at NovaCloud: we stream 16 kHz PCM audio into an ordered prompt under 180 ms.',
    },
    { tag: 'Rescue · Tricky Idiom', targetMode: 'bridge', text: 'Let us circle back and table that until we see the live numbers.' },
  ],
};

const GESTURE_LABELS = {
  up: '▲ UP',
  down: '▼ DOWN',
  click: '● CLICK',
  double_click: '●● DOUBLE',
};

const PROMPTER_SPEEDS = [
  { label: '0.6×', cps: 10, minMs: 1600, maxMs: 4800 },
  { label: '0.8×', cps: 13, minMs: 1300, maxMs: 3800 },
  { label: '1.0×', cps: 16.5, minMs: 1050, maxMs: 3000 },
  { label: '1.3×', cps: 21.5, minMs: 800, maxMs: 2300 },
  { label: '1.7×', cps: 28, minMs: 600, maxMs: 1750 },
];
const PROMPTER_DOUBLE_TAP_MS = 450;

const PROMPTER_FONTS = [
  { id: 'sm', label: 'S', cols: 44, rows: 10 },
  { id: 'md', label: 'M', cols: 36, rows: 8 },
  { id: 'lg', label: 'L', cols: 28, rows: 6 },
];

const RESCUE_INTENTS = {
  panic: {
    badge: 'LIFELINE',
    slot1: 'BUY TIME',
    slot2: 'RECOVER',
    directive: 'Wearer froze or missed part of what was said. Give a 1-line recap in their output language, then a natural stalling phrase for line 1 and a concrete recovery reply for line 2.',
    fallback: 'No recent speech captured yet. Give a polite universal bridge phrase to pause cleanly and ask them to continue.',
  },
  buy_time: {
    badge: 'BUY TIME',
    slot1: 'BUY TIME',
    slot2: 'RECOVER',
    directive: 'Wearer needs 3 seconds to think without awkward silence. Give a crisp recap, then a natural thoughtful stalling opener for line 1 and a safe bridging answer for line 2.',
    fallback: 'Wearer was asked a tough question and needs a few seconds to structure an answer.',
  },
  clarify: {
    badge: 'CLARIFY',
    slot1: 'ASK BACK',
    slot2: 'CONFIRM',
    directive: 'Wearer missed a detail or condition. Summarize what is known, then give a polite request to repeat/clarify for line 1 and a confirmation check for line 2.',
    fallback: 'Wearer missed a key number or detail and needs a polite, confident clarification question.',
  },
  push_back: {
    badge: 'PUSH BACK',
    slot1: 'SOFTEN',
    slot2: 'COUNTER',
    directive: 'Wearer wants to push back politely or hedge a commitment. Summarize the point, then give a warm face-saving acknowledgment for line 1 and a firm, tactful boundary or alternative for line 2.',
    fallback: 'Partner is pushing for an immediate commitment or deadline that needs a diplomatic deferral.',
  },
  decode: {
    badge: 'IDIOM',
    slot1: 'BRIDGE',
    slot2: 'REPLY',
    directive: 'Decode the idiom, slang, or indirect refusal plainly in line NOTE, then give a smooth acknowledgment for line 1 and a fitting reply for line 2.',
    fallback: 'Partner used an indirect or figurative business expression that needs plain decoding and a smooth reply.',
  },
};

const state = {
  screen: 'conversation',
  hubCursor: 0,
  scenarioIdx: 1,
  levelIdx: 1,
  inputLang: 'es',
  outputLang: 'en',
  cueIdx: 0,
  prompterPlaying: false,
  prompterSpeedIdx: 2,
  prompterFontIdx: 1,
  rescueIntent: 'panic',
  convCursor: 0,
  confOffset: 0,
  confView: 'live',
  customContext: '',
  heard: '',
  interim: '',
  gloss: '',
  sugs: ['', ''],
  conf: [],
  term: '',
  bridge: null,
  takeaways: null,
  toast: '',
  busy: false,
  briefingBusy: false,
  lastBriefing: null,
  micOn: false,
  micRole: 'other',
  lastLatency: '',
  lastUtterance: '',
  lastSugsAt: 0,
  history: [],
  cues: [...DEFAULT_CUES],
};

const tour = {
  mode: false,
  turn: false,
  telegram: false,
  back: false,
};

let abortCtl = null;
let confGen = 0;
let confNextSeq = 0;
let confNextCommitSeq = 0;
const confPending = new Map();
let confInFlight = 0;
let confListeningNote = '';
const CONF_HUD_ROWS = 10;
const CONF_WRAP_CHARS = 43;
let recognition = null;
let fileTimers = [];
let toastTimer = null;
let echoTimer = null;
let prompterTimer = null;
let renderedPromptLang = '';

const cfg = () => ({
  mode: MODES.some((m) => m.id === state.screen) ? state.screen : 'conversation',
  scenario: state.customContext ? 'custom' : SCENARIOS[state.scenarioIdx][0],
  customContext: state.customContext,
  level: 'C1',
  nativeLang: state.outputLang,
  targetLang: state.inputLang,
  presenterCues: state.cues,
  activeCueIndex: state.cueIdx,
});
const pairTag = () => `${state.inputLang.toUpperCase()}→${state.outputLang.toUpperCase()}`;
const scenarioShort = () => (state.customContext ? 'CUSTOM' : SCENARIOS[state.scenarioIdx][1]);
const micBadge = () => (state.micOn ? 'MIC ON' : 'READY');

function setStatus(text) {
  $('status').textContent = text;
}
function logLine(kind, text) {
  const li = document.createElement('li');
  li.className = kind;
  li.textContent = text;
  const log = $('log');
  log.append(li);
  while (log.children.length > 80) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
}
function toast(text) {
  state.toast = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    state.toast = '';
    render();
  }, 2200);
}

function pulseGesture(kind) {
  const echo = $('bezel-input');
  if (echo && GESTURE_LABELS[kind]) {
    echo.textContent = GESTURE_LABELS[kind];
    clearTimeout(echoTimer);
    echoTimer = setTimeout(() => {
      echo.textContent = micBadge();
    }, 900);
  }
  const btn = document.querySelector(`[data-gesture="${kind}"]`);
  if (btn) {
    btn.classList.add('is-active');
    setTimeout(() => btn.classList.remove('is-active'), 220);
  }
}

function renderPromptChips() {
  const targetLang = state.inputLang;
  if (renderedPromptLang === targetLang) return;
  renderedPromptLang = targetLang;
  const wrap = $('quick-prompts');
  if (!wrap) return;
  const items = LIVE_PROMPTS[targetLang] || LIVE_PROMPTS.en;
  const nodes = items.map((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'prompt-chip';
    const tag = document.createElement('span');
    tag.className = 'prompt-tag';
    tag.textContent = item.tag;
    const txt = document.createElement('span');
    txt.className = 'prompt-text';
    txt.textContent = item.text;
    btn.append(tag, txt);
    btn.addEventListener('click', () => {
      if (state.screen !== item.targetMode) {
        openMode(item.targetMode);
      }
      void runTurn(item.text);
    });
    return btn;
  });
  wrap.replaceChildren(...nodes);
}

function syncControls() {
  const bezelMode = $('bezel-mode');
  const bezelPair = $('bezel-pair');
  const activeMode = MODES.find((m) => m.id === state.screen);
  if (bezelMode) {
    if (state.screen === 'conference' && state.confView === 'live') {
      bezelMode.textContent = `CONFERENCE · LIVE${state.lastLatency ? ` · ${state.lastLatency}` : ''}${state.busy ? ' …' : ''}`;
    } else if (state.screen === 'presenter') {
      const sp = PROMPTER_SPEEDS[state.prompterSpeedIdx]?.label || '1.0×';
      const totalLines = Math.max(1, getPrompterLines().length);
      bezelMode.textContent = `TELEPROMPTER · ${Math.min(state.cueIdx + 1, totalLines)}/${totalLines} · ${sp} · ${state.prompterPlaying ? 'PLAY' : 'PAUSE'}`;
    } else {
      bezelMode.textContent = state.screen === 'hub' ? 'HOME' : activeMode?.short || state.screen.toUpperCase();
    }
  }
  if (bezelPair) bezelPair.textContent = `${pairTag()} · ${scenarioShort()}`;

  document.querySelectorAll('.mode-pills [data-mode]').forEach((btn) => {
    btn.setAttribute('aria-pressed', btn.dataset.mode === state.screen ? 'true' : 'false');
  });
  const qs = $('quick-selects');
  const li = $('lang-input');
  const lo = $('lang-output');
  const mr = $('mic-role');
  const rn = $('rescue-now');
  const tq = $('tg-quick');
  const tb = $('tg-briefing');
  const mb = $('micbar');
  if (qs) qs.hidden = state.screen === 'presenter';
  if (li) li.value = state.inputLang;
  if (lo) lo.value = state.outputLang;
  if (mr) mr.hidden = state.screen !== 'conversation';
  if (rn) rn.hidden = state.screen !== 'bridge';
  if (tq) {
    tq.hidden = !((state.screen === 'conversation' || state.screen === 'conference') && state.history.length > 0);
    tq.disabled = state.briefingBusy;
    tq.textContent = state.briefingBusy ? 'Sending…' : 'Summary → TG';
  }
  if (tb) {
    tb.disabled = state.briefingBusy;
    tb.textContent = state.briefingBusy
      ? 'Sending summary…'
      : state.screen === 'conference'
        ? 'Send Conference Summary'
        : state.screen === 'conversation'
          ? 'Send Live Chat Summary'
          : 'Send Summary to Telegram';
  }
  if (mb) mb.hidden = state.screen === 'presenter';

  const hud = $('hud');
  const pb = $('prompter-bar');
  const rb = $('rescue-bar');
  if (pb) pb.hidden = state.screen !== 'presenter';
  if (rb) rb.hidden = state.screen !== 'bridge';
  document.querySelectorAll('[data-rescue]').forEach((btn) => {
    const active = Boolean(state.bridge && state.bridge !== 'clear' && btn.dataset.rescue === state.rescueIntent);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.disabled = state.busy;
  });
  if (rn) rn.disabled = state.busy;
  if (hud) {
    if ((state.screen === 'conference' && state.confView === 'live') || state.screen === 'presenter') {
      hud.dataset.layout = 'prompter';
    } else {
      delete hud.dataset.layout;
    }
    if (state.screen === 'presenter') hud.dataset.font = PROMPTER_FONTS[state.prompterFontIdx]?.id || 'md';
    else delete hud.dataset.font;
  }
  const playBtn = $('prompter-play');
  if (playBtn) {
    playBtn.textContent = state.prompterPlaying ? '❚❚ Pause' : '▶ Play';
    playBtn.setAttribute('aria-pressed', state.prompterPlaying ? 'true' : 'false');
  }
  document.querySelectorAll('[data-speed]').forEach((btn) => {
    const bucket = Number(btn.dataset.speed);
    const active =
      bucket === 1
        ? state.prompterSpeedIdx <= 1
        : bucket === 2
          ? state.prompterSpeedIdx === 2
          : state.prompterSpeedIdx >= 3;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  document.querySelectorAll('[data-font]').forEach((btn) => {
    btn.setAttribute('aria-pressed', Number(btn.dataset.font) === state.prompterFontIdx ? 'true' : 'false');
  });

  for (const [step, done] of Object.entries(tour)) {
    const li = document.querySelector(`#tour-list li[data-step="${step}"]`);
    if (!li) continue;
    li.dataset.done = done ? 'true' : 'false';
    const mark = li.querySelector('.tour-mark');
    if (mark) mark.textContent = done ? '✓' : '○';
  }
  renderPromptChips();
}

const el = (cls, text) => {
  const d = document.createElement('div');
  d.className = cls;
  d.textContent = text;
  return d;
};
const line = (text, cls = '') => el(`row-l ${cls}`.trim(), text);
function box(lines, fixed = false) {
  const b = document.createElement('div');
  b.className = fixed ? 'box fixed' : 'box';
  b.append(...lines);
  return b;
}

function render() {
  const hud = $('hud');
  const nodes = [];
  const heard = state.interim || state.heard;
  const lat = state.lastLatency ? ` · ${state.lastLatency}` : '';
  const busy = state.busy ? ' …' : '';

  if (state.screen === 'hub') {
    nodes.push(el('hline', `PARLEY · HOME · ${scenarioShort()} · ${pairTag()}`));
    const items = [
      ...MODES.map((m) => m.label),
      `Scenario: ${scenarioShort()} (tap cycle)`,
      `Input Lang: ${state.inputLang.toUpperCase()} (tap cycle)`,
      `Output Lang: ${state.outputLang.toUpperCase()} (tap cycle)`,
      'Telegram: Send Session Summary',
    ];
    const start = Math.max(0, Math.min(state.hubCursor - 3, Math.max(0, items.length - 7)));
    nodes.push(
      box(
        items
          .slice(start, start + 7)
          .map((t, i) => line(`${start + i === state.hubCursor ? '> ' : '  '}${t}`, `one ${start + i === state.hubCursor ? 'hot' : ''}`)),
      ),
    );
    nodes.push(el('hfoot', state.toast || 'Up/Down move · Tap open/cycle/summary'));
  } else if (state.screen === 'conversation') {
    nodes.push(el('hline', `PARLEY · LIVE CHAT | ${micBadge()}${lat}${busy}`));
    let heardText = 'What they say appears here in full…';
    let heardCls = 'dim conv-heard';
    if (state.interim) {
      heardText = state.interim;
      heardCls = 'dim conv-heard';
    } else if (state.inputLang === state.outputLang && state.heard) {
      heardText = state.heard;
      heardCls = 'hot conv-heard';
    } else if (state.gloss) {
      heardText = state.gloss;
      heardCls = 'hot conv-heard';
    } else if (state.heard) {
      heardText = state.heard;
      heardCls = 'dim conv-heard';
    }
    const heardBox = box([line(heardText, heardCls)], false);
    heardBox.classList.add('conv-heard-box');
    nodes.push(heardBox);
    const replies = state.sugs.slice(0, 2);
    const hasReplies = replies.some(Boolean);
    const placeholders = [
      'Natural reply idea to keep chatting…',
      'Well-structured follow-up in their language',
    ];
    nodes.push(
      box(
        replies.map((s, i) => line(`${i + 1}. ${s || placeholders[i]}`, hasReplies && s ? 'hot' : 'dim')),
        true,
      ),
    );
    nodes.push(el('hfoot', state.toast || 'Tap refresh · Up Summary · Down clear · 2x Home'));
  } else if (state.screen === 'conference') {
    const view = state.confView === 'live' ? 'LIVE' : 'SUMMARY';
    if (state.confView === 'takeaways') {
      nodes.push(el('hline', `CONF · ${view} | ${micBadge()} · ${pairTag()}${lat}${busy}`));
      const t = state.takeaways;
      const rows = t
        ? [...t.bullets.slice(0, 2).map((b) => line(`- ${b}`, 'hot')), ...t.questions.slice(0, 2).map((q) => line(`Q: ${q}`))]
        : [line('Generating summary & Q&A…', 'dim')];
      nodes.push(box(rows));
      nodes.push(el('hfoot', state.toast || 'Up/Down send TG · Tap live · 2x-tap Home'));
    } else {
      const showLiveTicker = state.micOn && state.confOffset === 0;
      const maxRows = CONF_HUD_ROWS - (showLiveTicker ? 1 : 0) - (state.toast ? 1 : 0);
      const end = state.conf.length - state.confOffset;
      const lines = state.conf.slice(Math.max(0, end - maxRows), end);
      const rows = lines.map((t, i) => line(t, `${i === lines.length - 1 ? 'hot ' : ''}conf-line`.trim()));
      if (rows.length === 0) {
        rows.push(
          line(
            heard || (state.micOn ? confListeningNote || 'Listening · Deepgram live…' : 'Waiting for speaker audio in hall…'),
            'dim conf-line',
          ),
          line('Full-screen prompter · Up/Down scroll · Tap summary', 'dim conf-line'),
        );
      } else if (showLiveTicker) {
        rows.push(
          line(
            state.interim ? `… ${state.interim.slice(-46)}` : confListeningNote || 'Listening · Deepgram live…',
            'dim one',
          ),
        );
      }
      nodes.push(el('prompter-canvas'));
      nodes.at(-1).append(...rows);
      if (state.toast) nodes.push(el('hfoot', state.toast));
    }
  } else if (state.screen === 'presenter') {
    const canvas = el('prompter-canvas');
    const font = PROMPTER_FONTS[state.prompterFontIdx] || PROMPTER_FONTS[1];
    const allLines = getPrompterLines();
    if (allLines.length === 0) {
      state.cueIdx = 0;
      canvas.append(line('(end of script)', 'dim prompter-cue'));
    } else {
      if (state.cueIdx >= allLines.length) state.cueIdx = allLines.length - 1;
      const maxVisible = Math.max(2, font.rows - (state.toast ? 1 : 0));
      const midRow = Math.floor((maxVisible - 1) / 2);
      const maxScroll = Math.max(0, allLines.length - maxVisible);
      const scrollTop = Math.max(0, Math.min(state.cueIdx - midRow, maxScroll));
      const slice = allLines.slice(scrollTop, scrollTop + maxVisible);
      const rows = slice.map((text, idx) => {
        const absIdx = scrollTop + idx;
        const cls =
          absIdx === state.cueIdx
            ? 'hot prompter-cue'
            : absIdx < state.cueIdx
              ? 'dim prompter-past prompter-cue'
              : 'dim prompter-cue';
        return line(text, cls);
      });
      canvas.append(...rows);
    }
    nodes.push(canvas);
    if (state.toast) nodes.push(el('hfoot', state.toast));
  } else if (state.screen === 'bridge') {
    const intentCfg = RESCUE_INTENTS[state.rescueIntent] || RESCUE_INTENTS.panic;
    const isAssist = Boolean(state.bridge && state.bridge !== 'clear');
    const hdrTag = isAssist ? intentCfg.badge : micBadge();
    nodes.push(el('hline', `PARLEY · RESCUE | ${hdrTag}${lat}${busy}`));
    if (state.bridge === null || state.bridge === 'clear') {
      const bufCount = state.history.length;
      const lines = [
        line(
          state.bridge === 'clear'
            ? '· clear · speech literal, staying out of your way'
            : bufCount > 0
              ? `Standby · ${bufCount} line${bufCount === 1 ? '' : 's'} buffered · zero clutter`
              : 'Quiet standby — buffering recent speech…',
          'dim',
        ),
        ...(state.heard ? [line(`Last: ${state.heard}`, 'dim one')] : []),
        line('Tap click or choose an instant lifeline below.', 'dim'),
      ];
      nodes.push(box(lines));
    } else {
      const noteBox = box(
        [
          el('rescue-tag', 'WHAT THEY MEANT'),
          line(state.bridge.note || 'Idiom or nuance detected', 'hot conv-heard'),
        ],
        false,
      );
      noteBox.classList.add('conv-heard-box');
      nodes.push(noteBox);
      const sugs = (state.bridge.suggestions || []).slice(0, 2);
      if (sugs.length) {
        const labels = [intentCfg.slot1, intentCfg.slot2];
        nodes.push(
          box(
            sugs.map((s, i) => line(`${labels[i] || `OPT ${i + 1}`}: ${s}`, 'hot')),
            true,
          ),
        );
      }
    }
    nodes.push(el('hfoot', state.toast || 'Tap Rescue · Up Summary · Down clear · 2x Home'));
  }
  hud.replaceChildren(...nodes);
  syncControls();
}

async function streamCoach(utterance, signal) {
  const res = await fetch('/api/coach', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    signal,
    body: JSON.stringify({ utterance, config: cfg(), history: state.history.slice(-6) }),
  });
  if (res.status === 401) {
    showGate('Session expired. Enter the access code again.');
    throw new Error('unauthorized');
  }
  if (res.status === 429) throw new Error('Too many requests, wait a moment.');
  if (!res.ok || !res.body) throw new Error('Coach did not respond.');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const t0 = performance.now();
  let firstSeen = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const l of lines) {
      if (!l.trim()) continue;
      let ev;
      try {
        ev = JSON.parse(l);
      } catch {
        continue;
      }
      if (!firstSeen && ev.type !== 'start') {
        firstSeen = true;
        $('m-first').textContent = `${Math.round(performance.now() - t0)} ms`;
      }
      handleEvent(ev, t0);
    }
  }
}

function handleEvent(ev, t0) {
  switch (ev.type) {
    case 'start':
      state.gloss = '';
      state.sugs = ['', ''];
      state.bridge = null;
      if (state.screen === 'conference') state.term = '';
      break;
    case 'gloss':
      state.gloss = ev.gloss;
      break;
    case 'suggestion':
      if (ev.index >= 1 && ev.index <= 2) {
        state.sugs[ev.index - 1] = ev.text;
        state.lastSugsAt = Date.now();
      }
      break;
    case 'conference':
      if (ev.translated) {
        for (const part of wrapHudLines(ev.translated, CONF_WRAP_CHARS)) {
          state.conf.push(part);
          if (state.conf.length > 120) state.conf.shift();
        }
        logLine('other', `→ ${ev.translated}`);
      }
      if (ev.keyTerms) state.term = ev.keyTerms;
      break;
    case 'bridge':
      state.bridge = { note: ev.note, suggestions: ev.suggestions };
      state.lastSugsAt = Date.now();
      break;
    case 'done': {
      const total = `${Math.round(performance.now() - t0)} ms`;
      $('m-total').textContent = total;
      state.lastLatency = total;
      if (state.screen === 'bridge' && state.bridge === null) state.bridge = 'clear';
      if (state.screen === 'conversation' && !state.gloss && !state.sugs.some(Boolean)) {
        toast('No coach reply — tap refresh to retry');
      }
      break;
    }
    case 'error':
      logLine('err', ev.message || 'Coach error');
      break;
  }
  render();
}

const SELF_ECHO_TTL_MS = 12_000;
const SELF_ECHO_THRESHOLD = 0.62;
const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;

function normalizeSpeech(input) {
  return String(input || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSetOverlap(aSet, bSet) {
  if (!aSet.size || !bSet.size) return 0;
  let hit = 0;
  for (const item of aSet) {
    if (bSet.has(item)) hit += 1;
  }
  if (!hit) return 0;
  const union = aSet.size + bSet.size - hit;
  const jaccard = union ? hit / union : 0;
  const minSize = Math.min(aSet.size, bSet.size);
  return minSize >= 3 ? Math.max(jaccard, hit / minSize) : jaccard;
}

function computeOverlap(a, b) {
  const na = normalizeSpeech(a);
  const nb = normalizeSpeech(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const hasCjkA = CJK_RE.test(na);
  const hasCjkB = CJK_RE.test(nb);
  if (hasCjkA || hasCjkB) {
    const cjkOnly = hasCjkA && hasCjkB;
    const bigrams = (s) => {
      const src = s.replace(/\s+/g, '');
      const chars = cjkOnly ? Array.from(src).filter((ch) => CJK_RE.test(ch)) : Array.from(src);
      if (chars.length <= 1) return new Set(chars);
      const out = new Set();
      for (let i = 0; i < chars.length - 1; i++) out.add(chars[i] + chars[i + 1]);
      return out;
    };
    return tokenSetOverlap(bigrams(na), bigrams(nb));
  }
  const words = (s) => new Set(s.split(' ').filter(Boolean));
  return tokenSetOverlap(words(na), words(nb));
}

function isSelfEcho(utterance) {
  if (!utterance || Date.now() - state.lastSugsAt > SELF_ECHO_TTL_MS) return false;
  const candidates = [
    ...state.sugs,
    ...(state.bridge && state.bridge !== 'clear' ? state.bridge.suggestions || [] : []),
  ].filter(Boolean);
  return candidates.some((cand) => computeOverlap(utterance, cand) >= SELF_ECHO_THRESHOLD);
}

function speechUnits(text) {
  const clean = String(text || '').trim();
  if (CJK_RE.test(clean)) return { units: Array.from(clean.replace(/\s+/g, '')), joiner: '' };
  return { units: clean.split(/\s+/).filter(Boolean), joiner: ' ' };
}

/** Splits long speech into sentence-sized clauses (merging tiny ones) so nothing is truncated. */
function splitClauses(text, maxChars = 180) {
  const sentences = (String(text).match(/[^.!?。！？]+[.!?。！？]*/g) || [String(text)])
    .map((s) => s.trim())
    .filter(Boolean);
  const pieces = [];
  for (const s of sentences) {
    if (s.length <= maxChars) {
      pieces.push(s);
      continue;
    }
    const { units, joiner } = speechUnits(s);
    let cur = [];
    for (const u of units) {
      cur.push(u);
      if (cur.join(joiner).length >= maxChars) {
        pieces.push(cur.join(joiner));
        cur = [];
      }
    }
    if (cur.length) pieces.push(cur.join(joiner));
  }
  const merged = [];
  for (const p of pieces) {
    const last = merged.at(-1);
    if (last && last.length + p.length + 1 <= maxChars) merged[merged.length - 1] = `${last} ${p}`;
    else merged.push(p);
  }
  return merged;
}

/** Wraps text cleanly at word boundaries (or CJK chars) to fit one HUD row without ellipsis. */
function wrapHudLines(text, maxChars = 44) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const limit = CJK_RE.test(clean) ? Math.min(maxChars, 22) : maxChars;
  if (CJK_RE.test(clean)) {
    const chars = Array.from(clean);
    const out = [];
    for (let i = 0; i < chars.length; i += limit) out.push(chars.slice(i, i + limit).join(''));
    return out;
  }
  const out = [];
  let cur = '';
  for (const word of clean.split(' ')) {
    if (!cur) {
      if (word.length <= limit) cur = word;
      else {
        for (let i = 0; i < word.length; i += limit) out.push(word.slice(i, i + limit));
      }
      continue;
    }
    if (cur.length + 1 + word.length <= limit) {
      cur = `${cur} ${word}`;
    } else {
      out.push(cur);
      if (word.length <= limit) cur = word;
      else {
        for (let i = 0; i < word.length; i += limit) out.push(word.slice(i, i + limit));
        cur = '';
      }
    }
  }
  if (cur) out.push(cur);
  return out;
}

function commitConferenceSlot(gen, seq, translatedLines, term) {
  if (gen !== confGen) return;
  confPending.set(seq, { lines: translatedLines, term });
  let updated = false;
  while (confPending.has(confNextCommitSeq)) {
    const slot = confPending.get(confNextCommitSeq);
    confPending.delete(confNextCommitSeq);
    confNextCommitSeq += 1;
    for (const tr of slot.lines) {
      const trimmed = String(tr || '').trim();
      if (!trimmed) continue;
      logLine('other', `→ ${trimmed}`);
      for (const wrapped of wrapHudLines(trimmed, CONF_WRAP_CHARS)) {
        state.conf.push(wrapped);
        if (state.conf.length > 120) state.conf.shift();
      }
    }
    if (slot.term) state.term = slot.term;
    updated = true;
  }
  if (updated) render();
}

async function fetchConferenceTranslation(utterance) {
  const res = await fetch('/api/coach', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({
      utterance,
      config: { ...cfg(), mode: 'conference' },
      history: [],
    }),
  });
  if (res.status === 401) {
    showGate('Session expired. Enter the access code again.');
    throw new Error('unauthorized');
  }
  if (res.status === 429) throw new Error('Too many requests, wait a moment.');
  if (!res.ok || !res.body) throw new Error('Coach did not respond.');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const t0 = performance.now();
  let firstSeen = false;
  const translated = [];
  let term = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const l of lines) {
      if (!l.trim()) continue;
      let ev;
      try {
        ev = JSON.parse(l);
      } catch {
        continue;
      }
      if (!firstSeen && ev.type !== 'start') {
        firstSeen = true;
        $('m-first').textContent = `${Math.round(performance.now() - t0)} ms`;
      }
      if (ev.type === 'conference') {
        if (ev.translated) translated.push(ev.translated);
        if (ev.keyTerms) term = ev.keyTerms;
      } else if (ev.type === 'done') {
        const total = `${Math.round(performance.now() - t0)} ms`;
        $('m-total').textContent = total;
        state.lastLatency = total;
      } else if (ev.type === 'error') {
        logLine('err', ev.message || 'Coach error');
      }
    }
  }
  return { translated, term };
}

function enqueueConferenceChunk(utterance, { speaker = 'other', record = true, speakerTag = '' } = {}, reservedSlot) {
  const clean = utterance.trim();
  if (!clean) {
    if (reservedSlot) commitConferenceSlot(reservedSlot.gen, reservedSlot.seq, [], '');
    return Promise.resolve();
  }
  tour.turn = true;
  state.heard = clean;
  state.lastUtterance = clean;
  if (record) {
    state.history.push({ speaker, text: clean });
    state.history = state.history.slice(-24);
    logLine(
      speaker === 'other' ? 'other' : 'you',
      `${speaker === 'other' ? 'Partner' : 'You'}${speakerTag ? ` ${speakerTag}` : ''}: ${clean}`,
    );
  }
  const clauses = clean.length > 200 ? splitClauses(clean, 180) : [clean];

  if (reservedSlot) {
    const { gen, seq } = reservedSlot;
    confInFlight += 1;
    state.busy = true;
    render();
    return (async () => {
      try {
        const allLines = [];
        let lastTerm = '';
        for (const clause of clauses) {
          const out = await fetchConferenceTranslation(clause);
          allLines.push(...out.translated);
          if (out.term) lastTerm = out.term;
        }
        commitConferenceSlot(gen, seq, allLines, lastTerm);
      } catch (e) {
        if (e?.message !== 'unauthorized') logLine('err', e?.message || 'Error');
        commitConferenceSlot(gen, seq, [], '');
      } finally {
        confInFlight = Math.max(0, confInFlight - 1);
        state.busy = confInFlight > 0;
        render();
      }
    })();
  }

  return Promise.all(
    clauses.map((clause) => {
      const gen = confGen;
      const seq = confNextSeq;
      confNextSeq += 1;
      confInFlight += 1;
      state.busy = true;
      render();
      return fetchConferenceTranslation(clause)
        .then((out) => commitConferenceSlot(gen, seq, out.translated, out.term))
        .catch((e) => {
          if (e?.message !== 'unauthorized') logLine('err', e?.message || 'Error');
          commitConferenceSlot(gen, seq, [], '');
        })
        .finally(() => {
          confInFlight = Math.max(0, confInFlight - 1);
          state.busy = confInFlight > 0;
          render();
        });
    }),
  );
}

async function runTurn(text, { speaker = 'other', record = true, speakerTag = '', preserveHeard = false } = {}) {
  const utterance = text.trim();
  if (!utterance) return;
  if (state.screen === 'conference') {
    return enqueueConferenceChunk(utterance, { speaker, record, speakerTag });
  }
  if (state.screen === 'hub') {
    openMode('conversation');
  }
  tour.turn = true;
  if (!preserveHeard) {
    state.heard = utterance;
    state.lastUtterance = utterance;
  }
  state.interim = '';
  if (record) {
    if (state.screen === 'bridge') state.rescueIntent = 'decode';
    state.history.push({ speaker, text: utterance });
    state.history = state.history.slice(-12);
    logLine(
      speaker === 'other' ? 'other' : 'you',
      `${speaker === 'other' ? 'Partner' : 'You'}${speakerTag ? ` ${speakerTag}` : ''}: ${utterance}`,
    );
  }
  const exec = async (signal) => {
    state.busy = true;
    render();
    try {
      await streamCoach(utterance, signal);
    } catch (e) {
      if (e?.name !== 'AbortError' && e?.message !== 'unauthorized') logLine('err', e?.message || 'Error');
    } finally {
      state.busy = false;
      render();
    }
  };
  abortCtl?.abort();
  abortCtl = new AbortController();
  return exec(abortCtl.signal);
}

async function loadTakeaways() {
  tour.telegram = true;
  const items = state.history.filter((h) => h.speaker === 'other');
  if (items.length === 0) {
    state.takeaways = { bullets: ['Nothing heard yet.'], questions: [] };
    render();
    return;
  }
  state.busy = true;
  render();
  try {
    const res = await fetch('/api/takeaways', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ history: items, config: cfg() }),
    });
    if (!res.ok) throw new Error('Could not generate takeaways.');
    state.takeaways = await res.json();
  } catch (e) {
    logLine('err', e.message);
    state.takeaways = { bullets: [e.message], questions: [] };
  } finally {
    state.busy = false;
    render();
  }
}

async function refreshTelegramStatus() {
  const dot = $('tg-dot');
  try {
    const res = await fetch('/api/telegram', { credentials: 'same-origin' });
    if (!res.ok) {
      $('tg-state').textContent = 'Telegram status unavailable';
      if (dot) dot.dataset.tone = 'muted';
      return;
    }
    const data = await res.json();
    $('tg-state').textContent = data.configured
      ? `Connected${data.botUsername ? ` (@${data.botUsername})` : ''}`
      : 'Not configured (set TELEGRAM_BOT_TOKEN & CHAT_ID)';
    if (dot) dot.dataset.tone = data.configured ? 'ok' : 'warn';
  } catch {
    $('tg-state').textContent = 'Telegram status unavailable';
    if (dot) dot.dataset.tone = 'muted';
  }
}

function appendPreviewSection(root, title, rows) {
  if (!rows.length) return;
  const sec = document.createElement('div');
  sec.className = 'tg-preview-section';
  const lbl = document.createElement('p');
  lbl.className = 'tg-preview-label';
  lbl.textContent = title;
  const ul = document.createElement('ul');
  ul.className = 'tg-preview-list';
  for (const row of rows) {
    const li = document.createElement('li');
    if (typeof row === 'string') {
      li.textContent = row;
    } else {
      const strong = document.createElement('strong');
      strong.textContent = row.name;
      li.append(strong);
      if (row.meta) {
        const span = document.createElement('span');
        span.className = 'tg-contact-meta';
        span.textContent = row.meta;
        li.append(span);
      }
    }
    ul.append(li);
  }
  sec.append(lbl, ul);
  root.append(sec);
}

function renderBriefingPreview() {
  const boxEl = $('tg-preview');
  if (!boxEl) return;
  const item = state.lastBriefing;
  if (!item || !item.briefing) {
    boxEl.hidden = true;
    boxEl.replaceChildren();
    return;
  }
  const b = item.briefing;
  const head = document.createElement('div');
  head.className = 'tg-preview-head';
  const title = document.createElement('p');
  title.className = 'tg-preview-title';
  title.textContent = b.title || 'Session Summary';
  const badge = document.createElement('span');
  badge.className = 'tg-preview-badge';
  badge.textContent = item.telegramSent && item.messageId ? `Sent #${item.messageId}` : 'Extracted';
  head.append(title, badge);

  const tempRoot = document.createDocumentFragment();
  tempRoot.append(head);

  appendPreviewSection(tempRoot, 'Summary', (b.summary || []).slice(0, 5));
  const contacts = (b.contacts || []).slice(0, 8).map((c) => {
    const affil = [c.role, c.company].filter(Boolean).join(' @ ') || c.roleOrCompany || '';
    const meta = [affil ? ` — ${affil}` : '', c.contact ? ` · ${c.contact}` : ''].join('');
    return { name: c.name, meta };
  });
  appendPreviewSection(tempRoot, 'People, Companies & Roles', contacts);
  appendPreviewSection(tempRoot, 'Key Details', (b.highlights || []).slice(0, 6));
  appendPreviewSection(tempRoot, 'Action Items', (b.actionItems || []).slice(0, 6));
  if (Array.isArray(b.keyTerms) && b.keyTerms.length > 0) {
    appendPreviewSection(tempRoot, 'Key Terms', [b.keyTerms.slice(0, 8).join(' · ')]);
  }
  boxEl.replaceChildren(tempRoot);
  boxEl.hidden = false;
}

async function sendBriefing({ openTab = false } = {}) {
  tour.telegram = true;
  if (state.briefingBusy) return;
  if (!state.history.length) {
    toast('Speak or enter turns first');
    render();
    return;
  }
  state.briefingBusy = true;
  toast('Extracting summary…');
  render();
  try {
    const res = await fetch('/api/telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ action: 'briefing', history: state.history, config: cfg() }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Summary failed');
    const b = data.briefing;
    state.lastBriefing = {
      briefing: b,
      messageId: data.messageId,
      telegramSent: Boolean(data.telegramSent),
      mode: state.screen,
    };
    renderBriefingPreview();
    logLine('you', `Summary: ${b.title}`);
    (b.summary || []).forEach((s) => logLine('other', `• ${s}`));
    (b.contacts || []).forEach((c) => {
      const affil = [c.role, c.company].filter(Boolean).join(' @ ') || c.roleOrCompany || '';
      logLine('other', `Person: ${c.name}${affil ? ` (${affil})` : ''}${c.contact ? ` — ${c.contact}` : ''}`);
    });
    (b.highlights || []).forEach((h) => logLine('other', `Detail: ${h}`));
    (b.actionItems || []).forEach((a) => logLine('other', `Action: ${a}`));
    toast(data.telegramSent ? `Summary sent to Telegram (#${data.messageId})` : 'Summary extracted');
    if (openTab) {
      mobileTab = 'tg-panel';
      syncMobileTabs();
      const panel = $('tg-panel');
      if (panel) panel.open = true;
    }
  } catch (e) {
    toast(e.message || 'Summary failed');
    logLine('err', e.message || 'Summary failed');
  } finally {
    state.briefingBusy = false;
    render();
  }
}

function getPrompterLines() {
  const font = PROMPTER_FONTS[state.prompterFontIdx] || PROMPTER_FONTS[1];
  const lines = [];
  for (const cue of state.cues) {
    const wrapped = wrapHudLines(cue, font.cols);
    lines.push(...wrapped);
  }
  return lines;
}

let lastPrompterTap = null;

function getPrompterLineMs(lineText) {
  const sp = PROMPTER_SPEEDS[state.prompterSpeedIdx] || PROMPTER_SPEEDS[2];
  const len = Math.max(12, String(lineText || '').trim().length);
  return Math.round(Math.max(sp.minMs, Math.min(sp.maxMs, (len / sp.cps) * 1000)));
}

function stopPrompter() {
  if (prompterTimer) {
    clearTimeout(prompterTimer);
    prompterTimer = null;
  }
  lastPrompterTap = null;
  state.prompterPlaying = false;
}

function schedulePrompterStep() {
  if (prompterTimer) {
    clearTimeout(prompterTimer);
    prompterTimer = null;
  }
  const allLines = getPrompterLines();
  if (state.screen !== 'presenter' || !state.prompterPlaying || allLines.length === 0) {
    return;
  }
  const delayMs = getPrompterLineMs(allLines[state.cueIdx]);
  prompterTimer = setTimeout(() => {
    const latestLines = getPrompterLines();
    if (state.screen !== 'presenter' || !state.prompterPlaying) {
      stopPrompter();
      render();
      return;
    }
    if (state.cueIdx + 1 >= latestLines.length) {
      stopPrompter();
      toast('End of script');
      render();
      return;
    }
    state.cueIdx += 1;
    render();
    schedulePrompterStep();
  }, delayMs);
}

function startPrompterInterval() {
  schedulePrompterStep();
}

function togglePrompter() {
  if (state.screen !== 'presenter') return;
  const total = getPrompterLines().length;
  lastPrompterTap = null;
  if (state.prompterPlaying) {
    stopPrompter();
  } else {
    if (state.cueIdx >= total - 1) state.cueIdx = 0;
    state.prompterPlaying = true;
    schedulePrompterStep();
  }
  render();
}

function triggerRescueNow(intent = 'panic') {
  const key = Object.hasOwn(RESCUE_INTENTS, intent) ? intent : 'panic';
  const cfgIntent = RESCUE_INTENTS[key];
  state.rescueIntent = key;
  const recentBuffer = state.history
    .slice(-3)
    .map((h) => `${h.speaker === 'self' ? 'You' : 'Partner'}: ${h.text}`)
    .join(' | ');
  const contextText = recentBuffer || state.lastUtterance || cfgIntent.fallback;
  const prompt = `Rescue intent [${key}]: ${cfgIntent.directive} Recent speech: ${contextText}`;
  void runTurn(prompt, { record: false, preserveHeard: true });
}

function resetScreenState() {
  stopPrompter();
  confGen += 1;
  confNextSeq = 0;
  confNextCommitSeq = 0;
  confPending.clear();
  confInFlight = 0;
  confListeningNote = '';
  Object.assign(state, {
    heard: '',
    interim: '',
    gloss: '',
    sugs: ['', ''],
    conf: [],
    term: '',
    bridge: null,
    takeaways: null,
    convCursor: 0,
    confOffset: 0,
    confView: 'live',
    cueIdx: 0,
    history: [],
    lastLatency: '',
    busy: false,
  });
  abortCtl?.abort();
  $('m-first').textContent = '—';
  $('m-total').textContent = '—';
}

function openMode(modeId) {
  if (modeId === 'hub') {
    const wasInMode = state.screen !== 'hub';
    stopPrompter();
    state.screen = 'hub';
    abortCtl?.abort();
    if (wasInMode) tour.back = true;
    render();
    return;
  }
  const mode = MODES.find((m) => m.id === modeId);
  if (!mode) return;
  const prevScreen = state.screen;
  const wasMicOn = state.micOn;
  state.screen = mode.id;
  state.hubCursor = MODES.findIndex((m) => m.id === mode.id);
  resetScreenState();
  tour.mode = true;
  logLine('you', `Opened ${mode.label}`);
  if (wasMicOn && mode.id === 'presenter') {
    stopMic();
    return;
  }
  if (wasMicOn && (prevScreen === 'conference') !== (mode.id === 'conference')) {
    stopMic();
    void startMic();
    return;
  }
  render();
}

function gesture(kind) {
  pulseGesture(kind);
  const s = state.screen;
  if (s === 'hub') {
    const count = MODES.length + 4;
    if (kind === 'up') state.hubCursor = (state.hubCursor - 1 + count) % count;
    else if (kind === 'down') state.hubCursor = (state.hubCursor + 1) % count;
    else if (kind === 'click') {
      if (state.hubCursor < MODES.length) {
        openMode(MODES[state.hubCursor].id);
        return;
      } else if (state.hubCursor === MODES.length) state.scenarioIdx = (state.scenarioIdx + 1) % SCENARIOS.length;
      else if (state.hubCursor === MODES.length + 1) {
        const nextIdx = (LANG_CODES.indexOf(state.inputLang) + 1) % LANG_CODES.length;
        state.inputLang = LANG_CODES[nextIdx];
        if (micOn()) {
          stopMic();
          startMic();
        }
      } else if (state.hubCursor === MODES.length + 2) {
        const nextIdx = (LANG_CODES.indexOf(state.outputLang) + 1) % LANG_CODES.length;
        state.outputLang = LANG_CODES[nextIdx];
      } else {
        void sendBriefing();
        return;
      }
    }
    render();
    return;
  }
  if (kind === 'double_click') {
    stopPrompter();
    state.screen = 'hub';
    abortCtl?.abort();
    tour.back = true;
    render();
    return;
  }

  if (s === 'conversation') {
    if (kind === 'click') {
      if (state.lastUtterance) void runTurn(state.lastUtterance, { record: false });
      else toast('Speak or pick an utterance first');
    } else if (kind === 'up') {
      void sendBriefing();
      return;
    } else if (kind === 'down') {
      state.heard = '';
      state.interim = '';
      state.gloss = '';
      state.sugs = ['', ''];
      toast('Cleared');
    }
  } else if (s === 'conference') {
    if (kind === 'click') {
      state.confView = state.confView === 'live' ? 'takeaways' : 'live';
      if (state.confView === 'takeaways') {
        state.takeaways = null;
        void loadTakeaways();
      }
    } else if (state.confView === 'takeaways') {
      void sendBriefing();
      return;
    } else if (state.confView === 'live') {
      const visible = CONF_HUD_ROWS - (state.micOn && state.confOffset === 0 ? 1 : 0);
      const maxOffset = Math.max(0, state.conf.length - visible);
      const dir = kind === 'up' ? 1 : -1;
      state.confOffset = Math.max(0, Math.min(maxOffset, state.confOffset + dir));
    }
  } else if (s === 'presenter') {
    const total = Math.max(1, getPrompterLines().length);
    if (kind === 'click') {
      togglePrompter();
      return;
    }
    if (kind === 'up' || kind === 'down') {
      if (state.prompterPlaying) {
        const now = Date.now();
        if (lastPrompterTap && lastPrompterTap.kind === kind && now - lastPrompterTap.at <= PROMPTER_DOUBLE_TAP_MS) {
          lastPrompterTap = null;
          if (kind === 'down') {
            if (state.prompterSpeedIdx < PROMPTER_SPEEDS.length - 1) {
              state.prompterSpeedIdx += 1;
              toast(`Faster · ${PROMPTER_SPEEDS[state.prompterSpeedIdx].label}`);
            } else {
              toast(`Max speed · ${PROMPTER_SPEEDS[state.prompterSpeedIdx].label}`);
            }
          } else if (state.prompterSpeedIdx > 0) {
            state.prompterSpeedIdx -= 1;
            toast(`Slower · ${PROMPTER_SPEEDS[state.prompterSpeedIdx].label}`);
          } else {
            toast(`Min speed · ${PROMPTER_SPEEDS[state.prompterSpeedIdx].label}`);
          }
          schedulePrompterStep();
        } else {
          lastPrompterTap = { kind, at: now };
          state.cueIdx =
            kind === 'up'
              ? Math.max(0, state.cueIdx - 1)
              : Math.min(total - 1, state.cueIdx + 1);
          schedulePrompterStep();
        }
      } else {
        lastPrompterTap = null;
        state.cueIdx =
          kind === 'up'
            ? Math.max(0, state.cueIdx - 1)
            : Math.min(total - 1, state.cueIdx + 1);
      }
    }
  } else if (s === 'bridge') {
    if (kind === 'click') {
      triggerRescueNow();
      return;
    } else if (kind === 'up') {
      void sendBriefing();
      return;
    } else state.bridge = null;
  }
  render();
}

const micOn = () => state.micOn;
const committedByResult = new Map();
let dgStream = null;
let dgAudioCtx = null;
let dgProcessor = null;
let dgSource = null;
let dgGain = null;
let dgPcmChunks = [];
let dgPreRollChunk = null;
let dgTotalSamples = 0;
let dgHasSpeech = false;
let dgSilenceMs = 0;
let dgActive = false;
let dgLastNoteAt = 0;

/** Returns only the uncommitted suffix for SpeechRecognition slot `idx`. */
function takeUncommitted(idx, transcript) {
  const { units, joiner } = speechUnits(transcript);
  const done = Math.min(committedByResult.get(idx) ?? 0, units.length);
  return units.slice(done).join(joiner).trim();
}

/** In conference fallback (SpeechRecognition), flush running interim speech per result slot. */
function flushConferenceInterim(idx, transcript) {
  const { units, joiner } = speechUnits(transcript);
  const prevDone = committedByResult.get(idx) ?? 0;
  const minUnits = joiner ? 16 : 40;
  const holdBack = joiner ? 3 : 6;
  if (units.length - prevDone < minUnits) return;
  const end = units.length - holdBack;
  const chunk = units.slice(prevDone, end).join(joiner).trim();
  committedByResult.set(idx, end);
  if (chunk) void runTurn(chunk);
}

function handleFinalSpeech(spoken) {
  if (state.micRole === 'self') {
    state.history.push({ speaker: 'self', text: spoken });
    state.history = state.history.slice(-12);
    logLine('you', `You: ${spoken}`);
    toast('Heard you — waiting for partner');
  } else if (state.screen !== 'conference' && isSelfEcho(spoken)) {
    state.history.push({ speaker: 'self', text: spoken });
    state.history = state.history.slice(-12);
    logLine('you', `You (ignored echo): ${spoken}`);
    toast('Heard you — waiting for partner');
  } else {
    void runTurn(spoken);
  }
}

function downsampleTo16k(inputFloat32, inputRate) {
  if (inputRate === 16000) return new Float32Array(inputFloat32);
  const ratio = inputRate / 16000;
  const outLen = Math.max(1, Math.floor(inputFloat32.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(inputFloat32.length - 1, i0 + 1);
    const frac = pos - i0;
    out[i] = inputFloat32[i0] * (1 - frac) + inputFloat32[i1] * frac;
  }
  return out;
}

function flushDeepgramChunk(force = false) {
  const hadSpeech = dgHasSpeech;
  const sampleCount = dgTotalSamples;
  const chunks = dgPcmChunks;
  dgPcmChunks = [];
  dgTotalSamples = 0;
  dgHasSpeech = false;
  dgSilenceMs = 0;
  confListeningNote = dgActive ? 'Listening · Deepgram live…' : '';

  if (!hadSpeech || sampleCount < (force ? 3200 : 8000)) return;

  const merged = new Float32Array(sampleCount);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  const gen = confGen;
  const seq = confNextSeq;
  confNextSeq += 1;
  const wav = encodeWav(merged);
  const lang = state.inputLang;

  confInFlight += 1;
  state.busy = true;
  render();

  void (async () => {
    let sttTimedOutOrDone = false;
    try {
      const res = await fetch(`/api/stt?lang=${encodeURIComponent(lang)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        credentials: 'same-origin',
        body: wav,
      });
      if (res.status === 401) {
        showGate('Session expired. Enter the access code again.');
        commitConferenceSlot(gen, seq, [], '');
        sttTimedOutOrDone = true;
        return;
      }
      if (res.status === 503) {
        logLine('err', 'Deepgram unavailable — switched to browser speech recognition');
        commitConferenceSlot(gen, seq, [], '');
        sttTimedOutOrDone = true;
        if (dgActive) {
          stopConferenceDeepgramMic(false);
          startSpeechRecognitionMic();
        }
        return;
      }
      if (!res.ok) {
        logLine('err', 'Deepgram chunk transcription failed.');
        commitConferenceSlot(gen, seq, [], '');
        sttTimedOutOrDone = true;
        return;
      }
      const { utterances } = await res.json();
      const transcript = Array.isArray(utterances) ? utterances.map((u) => u.text).join(' ').trim() : '';
      if (!transcript) {
        commitConferenceSlot(gen, seq, [], '');
        sttTimedOutOrDone = true;
        return;
      }
      sttTimedOutOrDone = true;
      await enqueueConferenceChunk(transcript, { record: true }, { gen, seq });
    } catch (e) {
      if (!sttTimedOutOrDone) {
        logLine('err', e?.message || 'Deepgram chunk failed');
        commitConferenceSlot(gen, seq, [], '');
      }
    } finally {
      confInFlight = Math.max(0, confInFlight - 1);
      state.busy = confInFlight > 0;
      render();
    }
  })();
}

function stopConferenceDeepgramMic(flushRemaining = true) {
  if (flushRemaining && dgActive) flushDeepgramChunk(true);
  dgActive = false;
  dgPcmChunks = [];
  dgPreRollChunk = null;
  dgTotalSamples = 0;
  dgHasSpeech = false;
  dgSilenceMs = 0;
  confListeningNote = '';
  try { dgProcessor?.disconnect(); } catch { /* ignore */ }
  try { dgSource?.disconnect(); } catch { /* ignore */ }
  try { dgGain?.disconnect(); } catch { /* ignore */ }
  dgProcessor = null;
  dgSource = null;
  dgGain = null;
  if (dgAudioCtx) {
    void dgAudioCtx.close().catch(() => undefined);
    dgAudioCtx = null;
  }
  if (dgStream) {
    dgStream.getTracks().forEach((t) => t.stop());
    dgStream = null;
  }
}

async function startConferenceDeepgramMic() {
  try {
    dgStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (e) {
    logLine('err', e?.message || 'Microphone permission denied.');
    stopMic();
    return;
  }
  if (state.screen !== 'conference') {
    dgStream.getTracks().forEach((t) => t.stop());
    dgStream = null;
    startSpeechRecognitionMic();
    return;
  }

  const Ctx = window.AudioContext || window.webkitAudioContext;
  dgAudioCtx = new Ctx();
  if (dgAudioCtx.state === 'suspended') {
    await dgAudioCtx.resume().catch(() => undefined);
  }
  dgSource = dgAudioCtx.createMediaStreamSource(dgStream);
  dgProcessor = dgAudioCtx.createScriptProcessor(4096, 1, 1);
  dgGain = dgAudioCtx.createGain();
  dgGain.gain.value = 0;

  dgPcmChunks = [];
  dgPreRollChunk = null;
  dgTotalSamples = 0;
  dgHasSpeech = false;
  dgSilenceMs = 0;
  dgActive = true;
  confListeningNote = 'Listening · Deepgram live…';

  dgProcessor.onaudioprocess = (ev) => {
    if (!dgActive || !state.micOn) return;
    const mono = downsampleTo16k(ev.inputBuffer.getChannelData(0), dgAudioCtx.sampleRate);
    let sumSq = 0;
    for (let i = 0; i < mono.length; i++) sumSq += mono[i] * mono[i];
    const rms = Math.sqrt(sumSq / mono.length);
    const frameMs = (mono.length / 16000) * 1000;

    if (rms > 0.012) {
      if (!dgHasSpeech && dgPreRollChunk) {
        dgPcmChunks.push(dgPreRollChunk);
        dgTotalSamples += dgPreRollChunk.length;
        dgPreRollChunk = null;
      }
      dgHasSpeech = true;
      dgSilenceMs = 0;
    } else if (dgHasSpeech) {
      dgSilenceMs += frameMs;
    } else {
      dgPreRollChunk = mono;
      return;
    }

    dgPcmChunks.push(mono);
    dgTotalSamples += mono.length;
    const bufferedMs = (dgTotalSamples / 16000) * 1000;
    const now = performance.now();
    if (now - dgLastNoteAt > 300) {
      dgLastNoteAt = now;
      confListeningNote = `Listening · Deepgram live (${(bufferedMs / 1000).toFixed(1)}s)`;
      if (state.screen === 'conference' && state.confOffset === 0) render();
    }

    if (
      (bufferedMs >= 2200 && dgSilenceMs >= 420) ||
      (bufferedMs >= 4500 && dgSilenceMs >= 120) ||
      bufferedMs >= 6000
    ) {
      flushDeepgramChunk(false);
    }
  };

  dgSource.connect(dgProcessor);
  dgProcessor.connect(dgGain);
  dgGain.connect(dgAudioCtx.destination);

  state.micOn = true;
  $('mic').setAttribute('aria-pressed', 'true');
  $('mic').textContent = '■ Glasses mic: on';
  $('input-note').textContent = `Listening live with Deepgram Nova-3 (${state.inputLang.toUpperCase()}). Speak continuously — translating in real time.`;
  const echo = $('bezel-input');
  if (echo) echo.textContent = 'MIC ON';
  render();
}

function stopMic() {
  state.micOn = false;
  if (dgActive || dgStream) stopConferenceDeepgramMic(true);
  recognition?.stop();
  $('mic').setAttribute('aria-pressed', 'false');
  $('mic').textContent = '🎙 Glasses mic: off';
  const echo = $('bezel-input');
  if (echo) echo.textContent = 'READY';
  render();
}

function startSpeechRecognitionMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    $('input-note').textContent = 'This browser has no speech recognition. Use Chrome/Edge or partner inputs.';
    return;
  }
  committedByResult.clear();
  recognition = new SR();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = SPEECH_LANG[state.inputLang] || 'en-US';
  recognition.onstart = () => committedByResult.clear();
  recognition.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) {
        const spoken = takeUncommitted(i, r[0].transcript);
        committedByResult.delete(i);
        if (spoken) handleFinalSpeech(spoken);
      } else {
        const txt = r[0].transcript;
        if (state.screen === 'conference' && state.micRole !== 'self') {
          flushConferenceInterim(i, txt);
        }
        interim += txt;
      }
    }
    state.interim = interim;
    render();
  };
  recognition.onerror = (e) => {
    if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(e.error)) {
      logLine('err', `Microphone: ${e.error}`);
      stopMic();
    } else if (e.error !== 'no-speech' && e.error !== 'aborted') {
      logLine('err', `Microphone: ${e.error} — reconnecting`);
    }
  };
  recognition.onend = () => {
    if (state.interim.trim()) {
      const { units, joiner } = speechUnits(state.interim);
      const committedTotal = Array.from(committedByResult.values()).reduce((a, b) => a + b, 0);
      const rest = units.slice(Math.min(committedTotal, units.length)).join(joiner).trim();
      state.interim = '';
      if (rest) handleFinalSpeech(rest);
    }
    committedByResult.clear();
    if (state.micOn) try { recognition.start(); } catch { /* already running */ }
  };
  if (state.screen === 'hub') {
    openMode('conversation');
  }
  state.micOn = true;
  recognition.start();
  $('mic').setAttribute('aria-pressed', 'true');
  $('mic').textContent = '■ Glasses mic: on';
  $('input-note').textContent = `Listening in ${SPEECH_LANG[state.inputLang]}. Speak now — replies appear on the glasses HUD.`;
  const echo = $('bezel-input');
  if (echo) echo.textContent = 'MIC ON';
  render();
}

function startMic() {
  if (state.screen === 'conference' && navigator.mediaDevices?.getUserMedia) {
    void startConferenceDeepgramMic();
    return;
  }
  startSpeechRecognitionMic();
}

function encodeWav(samples) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (o, s) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  w(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  w(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true);
  v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return buf;
}
async function toWav16k(file) {
  const ctx = new AudioContext();
  const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
  await ctx.close();
  const seconds = Math.min(decoded.duration, MAX_FILE_SECONDS);
  const off = new OfflineAudioContext(1, Math.ceil(seconds * 16000), 16000);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start(0);
  return encodeWav((await off.startRendering()).getChannelData(0));
}
async function handleFile(file) {
  fileTimers.forEach(clearTimeout);
  fileTimers = [];
  const note = $('input-note');
  try {
    note.textContent = 'Preparing audio…';
    const wav = await toWav16k(file);
    note.textContent = 'Transcribing with Deepgram Nova-3…';
    const res = await fetch(`/api/stt?lang=${encodeURIComponent(state.inputLang)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      credentials: 'same-origin',
      body: wav,
    });
    if (res.status === 401) {
      showGate('Session expired. Enter the access code again.');
      return;
    }
    if (!res.ok) throw new Error(res.status === 413 ? 'Audio too large.' : 'Could not transcribe audio.');
    const { utterances } = await res.json();
    if (!utterances.length) {
      note.textContent = 'No speech detected in the clip.';
      return;
    }
    note.textContent = `Playing ${utterances.length} phrases into active mode…`;
    utterances.forEach((u) =>
      fileTimers.push(
        setTimeout(
          () => void runTurn(u.text, { speakerTag: u.speaker !== undefined ? `[S${u.speaker}]` : '' }),
          u.end * 1000,
        ),
      ),
    );
  } catch (e) {
    note.textContent = e.message || 'Error processing audio.';
  }
}

function showGate(msg) {
  stopMic();
  $('gate').hidden = false;
  $('app').hidden = true;
  setStatus('No session');
  if (msg) {
    const e = $('gate-error');
    e.textContent = msg;
    e.hidden = false;
  }
}
function showApp() {
  $('gate').hidden = true;
  $('app').hidden = false;
  setStatus('Emulator ready');
  void refreshTelegramStatus();
  render();
}
async function checkSession() {
  try {
    const res = await fetch('/api/auth', { credentials: 'same-origin' });
    const data = await res.json();
    if (data.authenticated) showApp();
    else showGate();
  } catch {
    showGate('Could not reach the server.');
  }
}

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
      showApp();
      return;
    }
    err.textContent = res.status === 429 ? 'Too many attempts. Wait a few minutes.' : 'Invalid code.';
  } catch {
    err.textContent = 'Could not reach the server.';
  }
  err.hidden = false;
});

$('cues').value = DEFAULT_CUES.join('\n');
$('cues').addEventListener('change', () => {
  const cues = $('cues').value.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 60);
  state.cues = cues.length ? cues : [...DEFAULT_CUES];
  state.cueIdx = 0;
  render();
});
function syncMicRoleButton() {
  const btn = $('mic-role');
  if (!btn) return;
  const isSelf = state.micRole === 'self';
  btn.setAttribute('aria-pressed', isSelf ? 'true' : 'false');
  btn.textContent = isSelf ? 'Mic: My reply' : 'Mic: Partner';
}
$('mic').addEventListener('click', () => (state.micOn ? stopMic() : startMic()));
$('mic-role')?.addEventListener('click', () => {
  state.micRole = state.micRole === 'self' ? 'other' : 'self';
  syncMicRoleButton();
  toast(state.micRole === 'self' ? 'Mic: My reply (won’t overwrite suggestions)' : 'Mic: Partner');
  render();
});
$('file').addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  if (f) void handleFile(f);
  e.target.value = '';
});
$('say-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = $('say').value;
  $('say').value = '';
  void runTurn(t);
});
$('tg-briefing').addEventListener('click', () => void sendBriefing());
$('tg-quick')?.addEventListener('click', () => void sendBriefing({ openTab: true }));
document.querySelectorAll('[data-gesture]').forEach((b) => b.addEventListener('click', () => gesture(b.dataset.gesture)));
document.querySelectorAll('.mode-pills [data-mode]').forEach((b) => b.addEventListener('click', () => openMode(b.dataset.mode)));
$('lang-input')?.addEventListener('change', (e) => {
  const val = e.target.value;
  if (LANG_CODES.includes(val)) {
    state.inputLang = val;
    if (micOn()) {
      stopMic();
      startMic();
    }
    render();
  }
});
$('lang-output')?.addEventListener('change', (e) => {
  const val = e.target.value;
  if (LANG_CODES.includes(val)) {
    state.outputLang = val;
    render();
  }
});
$('lang-swap')?.addEventListener('click', () => {
  const prevIn = state.inputLang;
  state.inputLang = state.outputLang;
  state.outputLang = prevIn;
  if (micOn()) {
    stopMic();
    startMic();
  }
  toast(`Swapped: ${pairTag()}`);
  render();
});

const MOBILE_TAB_IDS = ['test-inputs', 'tg-panel', 'script-panel', 'log-panel'];
let mobileTab = null;

function syncMobileTabs() {
  document.querySelectorAll('.mobile-tabs [data-tab]').forEach((btn) => {
    const active = btn.dataset.tab === mobileTab;
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  for (const id of MOBILE_TAB_IDS) {
    const panel = $(id);
    if (!panel) continue;
    if (id === mobileTab) {
      panel.dataset.mobileOpen = 'true';
      panel.open = true;
    } else {
      delete panel.dataset.mobileOpen;
    }
  }
}

document.querySelectorAll('.mobile-tabs [data-tab]').forEach((btn) =>
  btn.addEventListener('click', () => {
    const id = btn.dataset.tab;
    mobileTab = mobileTab === id ? null : id;
    syncMobileTabs();
  }),
);
$('rescue-now')?.addEventListener('click', () => triggerRescueNow('panic'));
document.querySelectorAll('[data-rescue]').forEach((b) =>
  b.addEventListener('click', () => triggerRescueNow(b.dataset.rescue)),
);
$('prompter-play')?.addEventListener('click', () => togglePrompter());
$('prompter-reset')?.addEventListener('click', () => {
  stopPrompter();
  state.cueIdx = 0;
  toast('Restarted script');
  render();
});
$('prompter-edit')?.addEventListener('click', () => {
  if (window.matchMedia('(max-width: 760px)').matches) {
    mobileTab = mobileTab === 'script-panel' ? null : 'script-panel';
    syncMobileTabs();
    if (mobileTab === 'script-panel') $('cues')?.focus();
  } else {
    const panel = $('script-panel');
    if (panel) panel.open = true;
    $('cues')?.focus();
  }
});
document.querySelectorAll('[data-speed]').forEach((b) =>
  b.addEventListener('click', () => {
    const idx = Number(b.dataset.speed);
    if (Number.isInteger(idx) && idx >= 0 && idx < PROMPTER_SPEEDS.length) {
      state.prompterSpeedIdx = idx;
      if (state.prompterPlaying) schedulePrompterStep();
      render();
    }
  }),
);
document.querySelectorAll('[data-font]').forEach((b) =>
  b.addEventListener('click', () => {
    const idx = Number(b.dataset.font);
    if (Number.isInteger(idx) && idx >= 0 && idx < PROMPTER_FONTS.length) {
      state.prompterFontIdx = idx;
      render();
    }
  }),
);
document.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    gesture('up');
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    gesture('down');
  } else if (e.key === 'Enter') {
    e.preventDefault();
    gesture(e.shiftKey ? 'double_click' : 'click');
  }
});

syncMicRoleButton();
syncMobileTabs();
render();
void checkSession();
