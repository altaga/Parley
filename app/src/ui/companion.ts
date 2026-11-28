import type { ControllerSnapshot, ParleyController } from '../appController';
import {
  LANGUAGE_PAIRS,
  LEVELS,
  SCENARIOS,
  type AppMode,
  type CefrLevel,
  type ScenarioId,
} from '../domain/catalog';

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** DOM-only Companion UI wiring (uses textContent/createElement exclusively, zero innerHTML). */
export function mountCompanionUi(controller: ParleyController): void {
  const badgeEl = byId<HTMLSpanElement>('bridge-badge');
  const wsEl = byId<HTMLSpanElement>('ws-status');
  const screenEl = byId<HTMLElement>('metric-screen');
  const providersEl = byId<HTMLElement>('metric-providers');
  const latencyEl = byId<HTMLElement>('metric-latency');
  const deviceEl = byId<HTMLElement>('metric-device');

  const scenarioSelect = byId<HTMLSelectElement>('select-scenario');
  const langSelect = byId<HTMLSelectElement>('select-lang');
  const levelSelect = byId<HTMLSelectElement>('select-level');
  const contextInput = byId<HTMLInputElement>('input-context');
  const phoneticChk = byId<HTMLInputElement>('chk-phonetic');
  const replyStyleSelect = byId<HTMLSelectElement>('select-reply-style');
  const micBtn = byId<HTMLButtonElement>('btn-mic-toggle');
  const hubBtn = byId<HTMLButtonElement>('btn-hub');
  const placementBtn = byId<HTMLButtonElement>('btn-placement');
  const simTurnBtn = byId<HTMLButtonElement>('btn-turn-sample');
  const simTakeawaysBtn = byId<HTMLButtonElement>('btn-takeaways');
  const turnInput = byId<HTMLInputElement>('input-turn-text');
  const turnSendBtn = byId<HTMLButtonElement>('btn-turn-send');
  const cuesArea = byId<HTMLTextAreaElement>('textarea-cues');
  const saveCuesBtn = byId<HTMLButtonElement>('btn-save-cues');
  const tgStatusEl = byId<HTMLSpanElement>('tg-status');
  const tgSyncBtn = byId<HTMLButtonElement>('btn-tg-sync');
  const tgSendBtn = byId<HTMLButtonElement>('btn-tg-send');
  const tgBriefingBtn = byId<HTMLButtonElement>('btn-tg-briefing');
  const tgPreviewEl = byId<HTMLUListElement>('tg-briefing-preview');
  const phraseCountEl = byId<HTMLSpanElement>('phrase-count');
  const phraseListEl = byId<HTMLUListElement>('phrase-list');
  const logEl = byId<HTMLUListElement>('event-log');
  const modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.mode-btn'));
  const accessPanel = byId<HTMLElement>('access-panel');
  const accessForm = byId<HTMLFormElement>('access-form');
  const accessInput = byId<HTMLInputElement>('input-access-code');
  const accessSubmit = byId<HTMLButtonElement>('btn-access-submit');
  const accessError = byId<HTMLParagraphElement>('access-error');

  accessForm?.addEventListener('submit', (evt) => {
    evt.preventDefault();
    const code = accessInput?.value ?? '';
    if (accessInput) accessInput.value = '';
    void controller.submitAccessCode(code);
  });

  if (scenarioSelect) {
    for (const s of SCENARIOS) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.label;
      scenarioSelect.appendChild(opt);
    }
    scenarioSelect.addEventListener('change', () => {
      controller.setScenario(scenarioSelect.value as ScenarioId);
    });
  }

  if (langSelect) {
    for (const pair of LANGUAGE_PAIRS) {
      const opt = document.createElement('option');
      opt.value = pair.id;
      opt.textContent = pair.label;
      langSelect.appendChild(opt);
    }
    langSelect.addEventListener('change', () => {
      const found = LANGUAGE_PAIRS.find((p) => p.id === langSelect.value);
      if (found) controller.setLanguagePair(found.nativeLang, found.targetLang);
    });
  }

  if (levelSelect) {
    for (const lvl of LEVELS) {
      const opt = document.createElement('option');
      opt.value = lvl.id;
      opt.textContent = lvl.label;
      levelSelect.appendChild(opt);
    }
    levelSelect.addEventListener('change', () => {
      controller.setLevel(levelSelect.value as CefrLevel);
    });
  }

  contextInput?.addEventListener('change', () => {
    controller.setCustomContext(contextInput.value);
  });

  phoneticChk?.addEventListener('change', () => {
    controller.setPhoneticAid(phoneticChk.checked);
  });

  replyStyleSelect?.addEventListener('change', () => {
    const next = replyStyleSelect.value === 'words' ? 'words' : 'phrases';
    controller.setReplyStyle(next);
  });

  micBtn?.addEventListener('click', () => {
    void controller.toggleMicSource();
  });

  hubBtn?.addEventListener('click', () => {
    void controller.returnToHub();
  });

  placementBtn?.addEventListener('click', () => {
    void controller.startPlacementTest();
  });

  for (const btn of modeButtons) {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode as AppMode | undefined;
      if (mode) void controller.openMode(mode);
    });
  }

  simTurnBtn?.addEventListener('click', () => {
    controller.submitUtterance();
  });

  simTakeawaysBtn?.addEventListener('click', () => {
    controller.requestTakeaways();
  });

  turnSendBtn?.addEventListener('click', () => {
    const val = turnInput?.value.trim();
    if (val) {
      controller.submitUtterance(val);
      if (turnInput) turnInput.value = '';
    }
  });

  saveCuesBtn?.addEventListener('click', () => {
    if (!cuesArea) return;
    controller.setPresenterCues(cuesArea.value.split(/\r?\n/));
  });

  tgSyncBtn?.addEventListener('click', () => {
    void controller.syncFromTelegram();
  });

  tgSendBtn?.addEventListener('click', () => {
    controller.sendActiveToTelegram();
  });

  tgBriefingBtn?.addEventListener('click', () => {
    void controller.sendBriefingFromPhone();
  });

  function render(snap: ControllerSnapshot): void {
    if (badgeEl) {
      badgeEl.textContent = snap.bridgeStatus;
      badgeEl.setAttribute('data-tone', snap.bridgeTone);
    }
    const needsCode = snap.access.required && !snap.access.signedIn;
    if (accessPanel) accessPanel.hidden = !needsCode;
    if (accessSubmit) {
      accessSubmit.disabled = snap.access.busy;
      accessSubmit.textContent = snap.access.busy ? 'Connecting…' : 'Connect';
    }
    if (accessError) {
      accessError.hidden = !snap.access.error;
      accessError.textContent = snap.access.error ?? '';
    }
    if (wsEl) {
      wsEl.textContent = snap.wsConnected ? 'ws: live' : needsCode ? 'ws: waiting for access code' : 'ws: reconnecting';
    }
    if (screenEl) screenEl.textContent = `${snap.hud.screen} (mode: ${snap.hud.mode})`;
    if (providersEl) {
      providersEl.textContent = `${snap.providers.stt} / ${snap.providers.llm} / ${snap.providers.telegram}`;
    }
    if (latencyEl) {
      const lat = snap.hud.lastLatencyMs !== null ? `${snap.hud.lastLatencyMs}ms` : '--';
      latencyEl.textContent = `${lat} · ${snap.pcmPackets} pkts (${snap.pcmBytes}B)`;
    }
    if (deviceEl) deviceEl.textContent = snap.deviceSummary;

    if (tgStatusEl) {
      tgStatusEl.textContent =
        snap.providers.telegram === 'telegram'
          ? snap.telegramBotUsername
            ? `@${snap.telegramBotUsername} connected`
            : 'Bot connected'
          : 'Not configured (server/.env)';
    }

    if (tgPreviewEl) {
      const b = snap.latestBriefing;
      if (!b) {
        tgPreviewEl.replaceChildren();
      } else {
        const rows: HTMLElement[] = [];
        const addRow = (tag: string, text: string) => {
          const li = document.createElement('li');
          li.className = 'event-item';
          const lbl = document.createElement('span');
          lbl.className = 'event-label';
          lbl.textContent = text;
          const badge = document.createElement('span');
          badge.className = 'event-time mono';
          badge.textContent = tag;
          li.append(lbl, badge);
          rows.push(li);
        };
        addRow('TITLE', b.title);
        for (const s of b.summary) addRow('SUMMARY', s);
        for (const c of b.contacts) {
          addRow(
            'CONTACT',
            `${c.name}${c.roleOrCompany ? ` (${c.roleOrCompany})` : ''}${c.contact ? ` — ${c.contact}` : ''}`,
          );
        }
        for (const a of b.actionItems) addRow('ACTION', a);
        if (b.followUpDraft) addRow('DRAFT', b.followUpDraft);
        tgPreviewEl.replaceChildren(...rows);
      }
    }

    for (const btn of modeButtons) {
      const active = snap.hud.screen === btn.dataset.mode;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    if (scenarioSelect && scenarioSelect.value !== snap.hud.scenario) {
      scenarioSelect.value = snap.hud.scenario;
    }
    if (levelSelect && levelSelect.value !== snap.hud.level) {
      levelSelect.value = snap.hud.level;
    }
    if (langSelect) {
      const pair = LANGUAGE_PAIRS.find(
        (p) => p.nativeLang === snap.hud.nativeLang && p.targetLang === snap.hud.targetLang,
      );
      if (pair && langSelect.value !== pair.id) langSelect.value = pair.id;
    }
    if (phoneticChk) phoneticChk.checked = snap.hud.phoneticAid;
    if (replyStyleSelect && replyStyleSelect.value !== snap.hud.replyStyle) {
      replyStyleSelect.value = snap.hud.replyStyle;
    }
    if (micBtn) {
      micBtn.textContent = `Mic: ${snap.hud.micSource.toUpperCase()}${snap.hud.micActive ? ' (ON)' : ''}`;
    }
    if (contextInput && document.activeElement !== contextInput && contextInput.value !== snap.customContext) {
      contextInput.value = snap.customContext;
    }
    if (cuesArea && document.activeElement !== cuesArea) {
      cuesArea.value = snap.hud.presenterCues.join('\n');
    }

    if (phraseCountEl) phraseCountEl.textContent = `${snap.phrasebook.length} saved`;
    if (phraseListEl) {
      const children: HTMLElement[] = [];
      if (snap.phrasebook.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'event-empty';
        empty.textContent = 'Tap a suggested reply in Conversation mode to save it here.';
        children.push(empty);
      } else {
        for (const item of snap.phrasebook.slice(0, 8)) {
          const li = document.createElement('li');
          li.className = 'event-item';
          const left = document.createElement('span');
          left.className = 'event-label';
          left.textContent = item.phrase;
          const right = document.createElement('span');
          right.className = 'event-time mono';
          right.textContent = `${item.level} · ${item.scenario}`;
          li.append(left, right);
          children.push(li);
        }
      }
      phraseListEl.replaceChildren(...children);
    }

    if (logEl) {
      const items: HTMLElement[] = [];
      if (snap.recentLogs.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'event-empty';
        empty.textContent = 'Waiting for events…';
        items.push(empty);
      } else {
        for (const entry of snap.recentLogs) {
          const li = document.createElement('li');
          li.className = 'event-item';
          const labelSpan = document.createElement('span');
          labelSpan.className = 'event-label mono';
          labelSpan.textContent = entry.label;
          const timeSpan = document.createElement('span');
          timeSpan.className = 'event-time mono';
          timeSpan.textContent = entry.time;
          li.append(labelSpan, timeSpan);
          items.push(li);
        }
      }
      logEl.replaceChildren(...items);
    }
  }

  controller.subscribe(render);
}
