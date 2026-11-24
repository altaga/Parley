// Parley Web Emulator: browser EMULATOR of the Even Realities G2 glasses.
// Mirrors the official evenhub-simulator: 576x288 monochrome display driven only by up / down / click / double_click.
// Zero secrets in browser JS; every upstream call routes through same-origin /api/* BFF functions.
const $ = (id) => document.getElementById(id);
const SPEECH_LANG = { en: 'en-US', es: 'es-MX', ja: 'ja-JP', de: 'de-DE', fr: 'fr-FR' };
const MAX_FILE_SECONDS = 90;

const MODES = [
  { id: 'conversation', label: 'Conversation Copilot', short: 'CONV' },
  { id: 'conference', label: 'Conference Prompter', short: 'CONF' },
  { id: 'presenter', label: 'Presenter Cue & Q&A', short: 'PRESENTER' },
  { id: 'bridge', label: 'Minimal Bridge Rescue', short: 'BRIDGE' },
];

const SCENARIOS = [
  ['casual', 'CASUAL'],
  ['networking', 'NETWK'],
  ['technical', 'TECH'],
  ['formal', 'FORMAL'],
  ['academic', 'ACAD'],
  ['everyday', 'DAILY'],
  ['debate', 'DEBATE'],
  ['empathic', 'EMPATH'],
];

const LEVELS = ['A2', 'B1', 'B2', 'C1'];
const PAIRS = [
  ['en', 'ja'],
  ['en', 'es'],
  ['en', 'de'],
  ['en', 'fr'],
  ['es', 'en'],
  ['es', 'ja'],
];

const DEFAULT_CUES = [
  'Problem: phones break eye contact',
  'Parley shows quiet cues on the G2 HUD',
  'Telegram syncs script cues & captures takeaways',
  'Open Q&A',
];

const state = {
  screen: 'hub',
  hubCursor: 0,
  scenarioIdx: 1,
  levelIdx: 1,
  pairIdx: 0,
  cueIdx: 0,
  convCursor: 0,
  confOffset: 0,
  confView: 'live',
  customContext: '',
  heard: '',
  interim: '',
  gloss: '',
  sugs: ['', '', ''],
  conf: [],
  term: '',
  bridge: null,
  takeaways: null,
  toast: '',
  busy: false,
  micOn: false,
  lastLatency: '',
  lastUtterance: '',
  history: [],
  cues: [...DEFAULT_CUES],
};

let abortCtl = null;
let confQueue = Promise.resolve();
let recognition = null;
let fileTimers = [];
let toastTimer = null;

const cfg = () => ({
  mode: MODES.some((m) => m.id === state.screen) ? state.screen : 'conversation',
  scenario: state.customContext ? 'custom' : SCENARIOS[state.scenarioIdx][0],
  customContext: state.customContext,
  level: LEVELS[state.levelIdx],
  nativeLang: PAIRS[state.pairIdx][0],
  targetLang: PAIRS[state.pairIdx][1],
  presenterCues: state.cues,
  activeCueIndex: state.cueIdx,
});
const pairTag = () => `${PAIRS[state.pairIdx][0].toUpperCase()}->${PAIRS[state.pairIdx][1].toUpperCase()}`;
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
    nodes.push(el('hline', `PARLEY · ${LEVELS[state.levelIdx]} · ${scenarioShort()} · ${pairTag()}`));
    const items = [
      ...MODES.map((m) => m.label),
      `Scenario: ${scenarioShort()} (tap cycle)`,
      `Level: ${LEVELS[state.levelIdx]} (tap cycle)`,
      `Language: ${pairTag()} (tap cycle)`,
      'Telegram: Sync Cues & Context',
    ];
    const start = Math.max(0, Math.min(state.hubCursor - 3, Math.max(0, items.length - 7)));
    nodes.push(
      box(
        items
          .slice(start, start + 7)
          .map((t, i) => line(`${start + i === state.hubCursor ? '> ' : '  '}${t}`, `one ${start + i === state.hubCursor ? 'hot' : ''}`)),
      ),
    );
    nodes.push(el('hfoot', state.toast || 'Up/Down move · Tap open/cycle/sync'));
  } else if (state.screen === 'conversation') {
    nodes.push(el('hline', `PARLEY CONV · ${scenarioShort()} · ${LEVELS[state.levelIdx]} | ${micBadge()}${lat}${busy}`));
    nodes.push(
      box(
        [
          line(heard ? `Other: ${heard}` : 'Listening for conversation…', 'one'),
          line(state.gloss ? `Gloss: ${state.gloss}` : 'Tap below to refresh or send to Telegram.', 'one dim'),
        ],
        true,
      ),
    );
    const allRows = [
      ...state.sugs.map((s, i) => `${i + 1}. ${s || (i === 0 ? 'Listening for natural reply…' : i === 1 ? 'Waiting for next clause…' : 'Speak or enter a turn')}`),
      'Refresh phrasing',
      'Send Session Briefing to Telegram',
    ];
    const winStart = Math.max(0, Math.min(state.convCursor - 2, allRows.length - 4));
    const visible = allRows.slice(winStart, winStart + 4);
    nodes.push(
      box(
        visible.map((t, i) => {
          const idx = winStart + i;
          return line(`${idx === state.convCursor ? '> ' : '  '}${t}`, `one ${idx === state.convCursor ? 'hot' : ''}`);
        }),
      ),
    );
    nodes.push(el('hfoot', state.toast || 'Up/Down pick · Tap action · 2x-tap hub'));
  } else if (state.screen === 'conference') {
    const view = state.confView === 'live' ? 'LIVE' : 'TAKEAWAYS';
    nodes.push(el('hline', `PARLEY CONF · ${scenarioShort()} · ${view} | ${micBadge()} · ${pairTag()}${lat}${busy}`));
    if (state.confView === 'takeaways') {
      const t = state.takeaways;
      const rows = t
        ? [...t.bullets.slice(0, 2).map((b) => line(`- ${b}`, 'hot')), ...t.questions.slice(0, 2).map((q) => line(`Q: ${q}`))]
        : [line('Generating takeaways…', 'dim')];
      nodes.push(box(rows));
      nodes.push(el('hfoot', state.toast || 'Up/Down Send TG · Tap Live · 2x-tap hub'));
    } else {
      const end = state.conf.length - state.confOffset;
      const lines = state.conf.slice(Math.max(0, end - 4), end);
      const rows = lines.map((t, i) => line(t, i === lines.length - 1 ? 'hot' : ''));
      if (state.term) rows.push(line(`[Terms: ${state.term}]`, 'dim one'));
      if (rows.length === 0) rows.push(line(heard || 'Waiting for speaker audio in hall…', 'dim'), line('Keep eyes on the slides.', 'dim'));
      nodes.push(box(rows));
      nodes.push(el('hfoot', 'Tap Takeaways & Q&A · Up/Down scroll · 2x-tap hub'));
    }
  } else if (state.screen === 'presenter') {
    nodes.push(el('hline', `PARLEY PRES · CUE ${state.cueIdx + 1}/${state.cues.length} | ${micBadge()} · ${PAIRS[state.pairIdx][1].toUpperCase()}${busy}`));
    nodes.push(
      box(
        [
          line(`NOW: ${state.cues[state.cueIdx] ?? ''}`, 'hot'),
          line(`NEXT: ${state.cues[state.cueIdx + 1] ?? '(end of script)'}`, 'dim'),
        ],
        true,
      ),
    );
    const rows = [line(`Q: ${heard || 'Waiting for audience question…'}`, 'dim')];
    state.sugs.forEach((s, i) => {
      if (s) rows.push(line(`${i + 1}. ${s}`, 'one'));
    });
    if (state.gloss) rows.splice(1, 0, line(state.gloss, 'dim one'));
    nodes.push(box(rows));
    nodes.push(el('hfoot', state.toast || 'Up/Down cue · Tap Q&A bridge · 2x-tap hub'));
  } else if (state.screen === 'bridge') {
    nodes.push(el('hline', `PARLEY BRIDGE · ${scenarioShort()} · ${LEVELS[state.levelIdx]} | ${micBadge()}${busy}`));
    const rows = [];
    if (state.bridge === null) rows.push(line('Quiet standby — zero screen clutter.', 'dim'), line('HUD wakes on idioms or Tap for rescue.', 'dim'));
    else if (state.bridge === 'clear') rows.push(line('· clear ·', 'dim'));
    else {
      if (state.bridge.note) rows.push(line(state.bridge.note, 'dim'));
      state.bridge.suggestions.forEach((s, i) => rows.push(line(`${i + 1}. ${s}`, 'hot')));
    }
    nodes.push(box(rows));
    nodes.push(el('hfoot', state.toast || 'Tap rescue · Up Send TG · Down clear · 2x-tap hub'));
  }
  hud.replaceChildren(...nodes);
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
      state.sugs = ['', '', ''];
      state.bridge = null;
      if (state.screen === 'conference') state.term = '';
      break;
    case 'gloss':
      state.gloss = ev.gloss;
      break;
    case 'suggestion':
      state.sugs[ev.index - 1] = ev.text;
      break;
    case 'conference':
      if (ev.translated) {
        state.conf.push(ev.translated);
        if (state.conf.length > 30) state.conf.shift();
        logLine('other', `→ ${ev.translated}`);
      }
      if (ev.keyTerms) state.term = ev.keyTerms;
      break;
    case 'bridge':
      state.bridge = { note: ev.note, suggestions: ev.suggestions };
      break;
    case 'done': {
      const total = `${Math.round(performance.now() - t0)} ms`;
      $('m-total').textContent = total;
      state.lastLatency = total;
      if (state.screen === 'bridge' && state.bridge === null) state.bridge = 'clear';
      break;
    }
    case 'error':
      logLine('err', ev.message || 'Coach error');
      break;
  }
  render();
}

async function runTurn(text, { speaker = 'other', record = true } = {}) {
  const utterance = text.trim();
  if (!utterance) return;
  if (state.screen === 'hub') {
    toast('Open a mode first');
    render();
    return;
  }
  state.heard = utterance;
  state.interim = '';
  state.lastUtterance = utterance;
  if (record) {
    state.history.push({ speaker, text: utterance });
    state.history = state.history.slice(-12);
    logLine(speaker === 'other' ? 'other' : 'you', `${speaker === 'other' ? 'Partner' : 'You'}: ${utterance}`);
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
  if (state.screen === 'conference') {
    confQueue = confQueue.then(() => exec(undefined));
    return confQueue;
  }
  abortCtl?.abort();
  abortCtl = new AbortController();
  return exec(abortCtl.signal);
}

async function loadTakeaways() {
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
  try {
    const res = await fetch('/api/telegram', { credentials: 'same-origin' });
    if (!res.ok) {
      $('tg-state').textContent = 'Telegram status unavailable';
      return;
    }
    const data = await res.json();
    $('tg-state').textContent = data.configured
      ? `Connected${data.botUsername ? ` (@${data.botUsername})` : ''}`
      : 'Not configured (set TELEGRAM_BOT_TOKEN & CHAT_ID)';
  } catch {
    $('tg-state').textContent = 'Telegram status unavailable';
  }
}

async function syncTelegram() {
  toast('Syncing Telegram…');
  render();
  try {
    const res = await fetch('/api/telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ action: 'sync' }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Telegram sync failed');
    const r = data.result || {};
    if (r.clearCues) {
      state.cues = [...DEFAULT_CUES];
      state.cueIdx = 0;
    }
    if (Array.isArray(r.cues) && r.cues.length > 0) {
      state.cues = r.cues;
      state.cueIdx = 0;
      $('cues').value = state.cues.join('\n');
    }
    if (typeof r.customContext === 'string') state.customContext = r.customContext;
    if (r.scenario) {
      const idx = SCENARIOS.findIndex((s) => s[0] === r.scenario);
      if (idx >= 0) state.scenarioIdx = idx;
    }
    if (r.level) {
      const idx = LEVELS.indexOf(r.level);
      if (idx >= 0) state.levelIdx = idx;
    }
    toast(`Synced ${r.processedCount ?? 0} cmd(s)`);
    logLine('you', `Telegram synced (${r.processedCount ?? 0} command(s))`);
  } catch (e) {
    toast(e.message || 'Telegram sync failed');
    logLine('err', e.message || 'Telegram sync failed');
  }
  render();
}

async function sendTelegram() {
  const meta = { scenario: scenarioShort(), level: LEVELS[state.levelIdx], langPair: pairTag() };
  let card = null;
  if (state.screen === 'conference' && state.takeaways) {
    card = { kind: 'takeaways', bullets: state.takeaways.bullets, questions: state.takeaways.questions, ...meta };
  } else if (state.screen === 'bridge' && state.bridge && state.bridge !== 'clear') {
    card = { kind: 'bridge', note: state.bridge.note, suggestions: state.bridge.suggestions, ...meta };
  } else {
    const picked = state.sugs[Math.min(2, Math.max(0, state.convCursor))] || state.sugs[0];
    if (picked) card = { kind: 'phrase', phrase: picked, gloss: state.gloss || state.heard, ...meta };
  }
  if (!card) {
    toast('Nothing ready to send yet');
    render();
    return;
  }
  try {
    const res = await fetch('/api/telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ action: 'send', card }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Telegram send failed');
    toast(`Sent to Telegram (#${data.messageId})`);
    logLine('you', `Telegram card sent (#${data.messageId})`);
  } catch (e) {
    toast(e.message || 'Telegram send failed');
    logLine('err', e.message || 'Telegram send failed');
  }
  render();
}

async function sendBriefing() {
  if (!state.history.length) {
    toast('Speak or enter turns first');
    render();
    return;
  }
  toast('Extracting session briefing…');
  render();
  try {
    const res = await fetch('/api/telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ action: 'briefing', history: state.history, config: cfg() }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Briefing failed');
    const b = data.briefing;
    logLine('you', `Briefing: ${b.title}`);
    (b.summary || []).forEach((s) => logLine('other', `• ${s}`));
    (b.contacts || []).forEach((c) => {
      logLine('other', `Contact: ${c.name}${c.roleOrCompany ? ` (${c.roleOrCompany})` : ''}${c.contact ? ` — ${c.contact}` : ''}`);
    });
    (b.actionItems || []).forEach((a) => logLine('other', `Action: ${a}`));
    if (b.followUpDraft) logLine('you', `Draft: ${b.followUpDraft}`);
    toast(data.telegramSent ? `Briefing sent (#${data.messageId})` : 'Briefing extracted');
  } catch (e) {
    toast(e.message || 'Briefing failed');
    logLine('err', e.message || 'Briefing failed');
  }
  render();
}

function resetScreenState() {
  Object.assign(state, {
    heard: '',
    interim: '',
    gloss: '',
    sugs: ['', '', ''],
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
  });
  abortCtl?.abort();
  $('m-first').textContent = '—';
  $('m-total').textContent = '—';
}

function gesture(kind) {
  const s = state.screen;
  if (s === 'hub') {
    const count = MODES.length + 4;
    if (kind === 'up') state.hubCursor = (state.hubCursor - 1 + count) % count;
    else if (kind === 'down') state.hubCursor = (state.hubCursor + 1) % count;
    else if (kind === 'click') {
      if (state.hubCursor < MODES.length) {
        state.screen = MODES[state.hubCursor].id;
        resetScreenState();
        logLine('you', `Opened ${MODES[state.hubCursor].label}`);
      } else if (state.hubCursor === MODES.length) state.scenarioIdx = (state.scenarioIdx + 1) % SCENARIOS.length;
      else if (state.hubCursor === MODES.length + 1) state.levelIdx = (state.levelIdx + 1) % LEVELS.length;
      else if (state.hubCursor === MODES.length + 2) {
        state.pairIdx = (state.pairIdx + 1) % PAIRS.length;
        if (micOn()) {
          stopMic();
          startMic();
        }
      } else {
        void syncTelegram();
        return;
      }
    }
    render();
    return;
  }
  if (kind === 'double_click') {
    state.screen = 'hub';
    abortCtl?.abort();
    render();
    return;
  }

  if (s === 'conversation') {
    if (kind === 'up') state.convCursor = (state.convCursor + 4) % 5;
    else if (kind === 'down') state.convCursor = (state.convCursor + 1) % 5;
    else if (kind === 'click') {
      if (state.convCursor === 3) {
        if (state.lastUtterance) void runTurn(state.lastUtterance, { record: false });
        else toast('Nothing to refresh yet');
      } else if (state.convCursor === 4) {
        void sendBriefing();
        return;
      } else if (state.sugs[state.convCursor]) {
        toast('Saved to phrasebook');
        logLine('you', `Saved: ${state.sugs[state.convCursor]}`);
        state.history.push({ speaker: 'self', text: state.sugs[state.convCursor] });
      }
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
      const dir = kind === 'up' ? 1 : -1;
      state.confOffset = Math.max(0, Math.min(Math.max(0, state.conf.length - 1), state.confOffset + dir));
    }
  } else if (s === 'presenter') {
    if (kind === 'up') state.cueIdx = (state.cueIdx - 1 + state.cues.length) % state.cues.length;
    else if (kind === 'down') state.cueIdx = (state.cueIdx + 1) % state.cues.length;
    else if (kind === 'click') void runTurn(state.lastUtterance || 'Can you explain that point in more detail?', { record: false });
  } else if (s === 'bridge') {
    if (kind === 'click') void runTurn(state.lastUtterance || 'I need a natural phrase to keep the conversation going.', { record: false });
    else if (kind === 'up') {
      void sendTelegram();
      return;
    } else state.bridge = null;
  }
  render();
}

const micOn = () => state.micOn;
function stopMic() {
  state.micOn = false;
  recognition?.stop();
  $('mic').setAttribute('aria-pressed', 'false');
  $('mic').textContent = '🎙 Glasses mic: off';
  render();
}
function startMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    $('input-note').textContent = 'This browser has no speech recognition. Use Chrome/Edge or partner inputs.';
    return;
  }
  recognition = new SR();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = SPEECH_LANG[PAIRS[state.pairIdx][1]] || 'en-US';
  recognition.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) void runTurn(r[0].transcript);
      else interim += r[0].transcript;
    }
    state.interim = interim;
    render();
  };
  recognition.onerror = (e) => {
    if (e.error !== 'no-speech' && e.error !== 'aborted') {
      logLine('err', `Microphone: ${e.error}`);
      stopMic();
    }
  };
  recognition.onend = () => {
    if (state.micOn) try { recognition.start(); } catch { /* already running */ }
  };
  state.micOn = true;
  recognition.start();
  $('mic').setAttribute('aria-pressed', 'true');
  $('mic').textContent = '■ Glasses mic: on';
  $('input-note').textContent = `Listening in ${SPEECH_LANG[PAIRS[state.pairIdx][1]]}. Open a mode on the HUD, then speak.`;
  render();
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
    const res = await fetch(`/api/stt?lang=${encodeURIComponent(PAIRS[state.pairIdx][1])}`, {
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
    utterances.forEach((u) => fileTimers.push(setTimeout(() => void runTurn(u.text), u.end * 1000)));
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
  const cues = $('cues').value.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 12);
  state.cues = cues.length ? cues : [...DEFAULT_CUES];
  state.cueIdx = 0;
  render();
});
$('mic').addEventListener('click', () => (state.micOn ? stopMic() : startMic()));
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
$('tg-sync').addEventListener('click', () => void syncTelegram());
$('tg-send').addEventListener('click', () => void sendTelegram());
$('tg-briefing').addEventListener('click', () => void sendBriefing());
document.querySelectorAll('[data-gesture]').forEach((b) => b.addEventListener('click', () => gesture(b.dataset.gesture)));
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

render();
void checkSession();
