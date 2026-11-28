import { AudioInputSource } from '@evenrealities/even_hub_sdk';
import {
  DEFAULT_PRESENTER_CUES,
  LANGUAGE_PAIRS,
  LEVELS,
  MODES,
  SAMPLE_TURN_PROMPTS,
  SCENARIOS,
  getPlacementQuestions,
  scorePlacementTest,
  type AppMode,
  type CefrLevel,
  type LangCode,
  type MicSource,
  type ScenarioId,
} from './domain/catalog';
import {
  G2BridgeClient,
  G2RenderScheduler,
  bindBackgroundState,
  loadPersistedState,
  normalizeEvenHubEvent,
  savePersistedState,
} from './g2';
import { buildHudLayout, getHubMenuItems, type HudRenderState, type HudScreen } from './hud/layouts';
import {
  checkHealth,
  getTelegramStatus,
  listPhrasebook,
  loginAnonymously,
  loginWithAccessCode,
  OPEN_ACCESS,
  SESSION_TRANSPORT,
  savePhrasebookItem,
  ApiError,
  syncTelegramCommands,
  type PhrasebookItem,
} from './lib/api';
import {
  SessionSocketClient,
  type ServerStreamEvent,
  type SessionBriefing,
} from './lib/sessionSocket';
import { getAuthToken } from './lib/authSession';
import { RestSessionClient, type SessionTransport } from './lib/restSession';
import { getTelegramLink, newLinkNonce, waitForTelegramLink } from './lib/telegramLink';

export interface AccessState {
  /** Backend enforces the access-code login. */
  required: boolean;
  /** A token is held in memory. */
  signedIn: boolean;
  busy: boolean;
  error: string | null;
}

export interface ControllerSnapshot {
  hud: HudRenderState;
  customContext: string;
  wsConnected: boolean;
  bridgeStatus: string;
  bridgeTone: 'muted' | 'ok' | 'warn' | 'err';
  launchSource: string;
  deviceSummary: string;
  providers: { stt: string; llm: string; telegram: string };
  telegramBotUsername?: string;
  latestBriefing: SessionBriefing | null;
  pcmPackets: number;
  pcmBytes: number;
  phrasebook: PhrasebookItem[];
  recentLogs: Array<{ label: string; time: string }>;
  access: AccessState;
}

const PREFS_STORAGE_KEY = 'parley_prefs_v1';

export class ParleyController {
  private readonly client = new G2BridgeClient({ callTimeoutMs: 5000 });
  private readonly scheduler = new G2RenderScheduler(this.client, 140);
  private readonly socket: SessionTransport;
  private listeners = new Set<(snap: ControllerSnapshot) => void>();
  private unsubFns: Array<() => void> = [];
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private activeTurnId = 0;

  private state: HudRenderState = {
    screen: 'hub',
    mode: 'conversation',
    scenario: 'networking',
    level: 'B1',
    nativeLang: 'en',
    targetLang: 'ja',
    micSource: 'glasses',
    micActive: false,
    phoneticAid: false,
    replyStyle: 'phrases',
    hubCursor: 0,
    scenarioCursor: 1,
    convCursor: 0,
    incomingText: '',
    incomingGloss: '',
    suggestions: ['', '', ''],
    savedToast: '',
    conferenceView: 'live',
    conferenceLines: [],
    conferenceTerms: '',
    takeawayBullets: [],
    takeawayQuestions: [],
    conferenceScrollOffset: 0,
    presenterCues: [...DEFAULT_PRESENTER_CUES],
    activeCueIndex: 0,
    presenterQuestionGloss: '',
    presenterBridgeReplies: [],
    bridgeNote: '',
    bridgeReplies: [],
    placementQuestions: getPlacementQuestions('ja'),
    placementIndex: 0,
    placementCursor: 0,
    placementResult: null,
    lastLatencyMs: null,
  };

  private placementAnswers: number[] = [];
  private customContext = '';
  private wsConnected = false;
  private bridgeStatus = 'Connecting';
  private bridgeTone: 'muted' | 'ok' | 'warn' | 'err' = 'muted';
  private launchSource = 'pending';
  private deviceSummary = 'checking…';
  private providers = { stt: 'checking', llm: 'checking', telegram: 'unconfigured' };
  private telegramBotUsername: string | undefined;
  private latestBriefing: SessionBriefing | null = null;
  private pcmPackets = 0;
  private pcmBytes = 0;
  private phrasebook: PhrasebookItem[] = [];
  private recentLogs: Array<{ label: string; time: string }> = [];
  private access: AccessState = { required: false, signedIn: false, busy: false, error: null };
  private lastAnonRetryAt = 0;

  constructor() {
    const Transport = SESSION_TRANSPORT === 'rest' ? RestSessionClient : SessionSocketClient;
    this.socket = new Transport(
      (evt) => this.handleServerEvent(evt),
      (connected) => {
        this.wsConnected = connected;
        if (connected) {
          this.syncSessionConfig();
        }
        this.emitSnapshot();
      },
      () => {
        // Open builds silently fetch a fresh token, at most once a minute (no retry storm).
        if (OPEN_ACCESS && Date.now() - this.lastAnonRetryAt > 60_000) {
          this.lastAnonRetryAt = Date.now();
          this.logEvent('Session renewed');
          void this.connectBackend();
          return;
        }
        this.access = { ...this.access, required: true, signedIn: false, busy: false, error: 'Session expired. Enter the access code again.' };
        this.logEvent('Access session expired');
        this.syncAccessHint();
      },
    );

    bindBackgroundState(
      'parleyState',
      () => ({
        screen: this.state.screen,
        mode: this.state.mode,
        scenario: this.state.scenario,
        level: this.state.level,
        nativeLang: this.state.nativeLang,
        targetLang: this.state.targetLang,
        micSource: this.state.micSource,
        phoneticAid: this.state.phoneticAid,
        replyStyle: this.state.replyStyle,
        activeCueIndex: this.state.activeCueIndex,
        customContext: this.customContext,
      }),
      (saved) => {
        if (typeof saved.screen === 'string') this.state.screen = saved.screen as HudScreen;
        if (typeof saved.mode === 'string') this.state.mode = saved.mode as AppMode;
        if (typeof saved.scenario === 'string') this.state.scenario = saved.scenario as ScenarioId;
        if (typeof saved.level === 'string') this.state.level = saved.level as CefrLevel;
        if (typeof saved.nativeLang === 'string') this.state.nativeLang = saved.nativeLang as LangCode;
        if (typeof saved.targetLang === 'string') this.state.targetLang = saved.targetLang as LangCode;
        if (typeof saved.micSource === 'string') this.state.micSource = saved.micSource as MicSource;
        if (typeof saved.phoneticAid === 'boolean') this.state.phoneticAid = saved.phoneticAid;
        if (saved.replyStyle === 'words' || saved.replyStyle === 'phrases') {
          this.state.replyStyle = saved.replyStyle;
        }
        if (typeof saved.activeCueIndex === 'number') this.state.activeCueIndex = saved.activeCueIndex;
        if (typeof saved.customContext === 'string') this.customContext = saved.customContext;
      },
    );
  }

  subscribe(listener: (snap: ControllerSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): ControllerSnapshot {
    return {
      hud: { ...this.state, suggestions: [...this.state.suggestions] },
      customContext: this.customContext,
      wsConnected: this.wsConnected,
      bridgeStatus: this.bridgeStatus,
      bridgeTone: this.bridgeTone,
      launchSource: this.launchSource,
      deviceSummary: this.deviceSummary,
      providers: { ...this.providers },
      telegramBotUsername: this.telegramBotUsername,
      latestBriefing: this.latestBriefing,
      pcmPackets: this.pcmPackets,
      pcmBytes: this.pcmBytes,
      phrasebook: [...this.phrasebook],
      recentLogs: [...this.recentLogs],
      access: { ...this.access },
    };
  }

  private emitSnapshot(): void {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) fn(snap);
  }

  private logEvent(label: string): void {
    const time = new Date().toTimeString().slice(0, 8);
    this.recentLogs.unshift({ label, time });
    if (this.recentLogs.length > 8) this.recentLogs.length = 8;
    this.emitSnapshot();
  }

  async init(): Promise<void> {
    void this.connectBackend();

    const bridge = await this.client.connect(3000);
    if (!bridge || !G2BridgeClient.hasHostHandler()) {
      this.bridgeStatus = 'Companion Only';
      this.bridgeTone = 'warn';
      this.deviceSummary = 'Desktop browser (no G2 simulator host)';
      this.logEvent('Browser companion active; WebSocket streaming ready.');
      console.log('[APP_READY] preview=browser');
      return;
    }

    this.unsubFns.push(
      this.client.onLaunchSource((src) => {
        this.launchSource = src;
        this.logEvent(`launch:${src}`);
      }),
    );

    try {
      const savedPrefs = await loadPersistedState<{
        scenario?: ScenarioId;
        level?: CefrLevel;
        nativeLang?: LangCode;
        targetLang?: LangCode;
        phoneticAid?: boolean;
        replyStyle?: 'words' | 'phrases';
      }>(this.client, PREFS_STORAGE_KEY);
      if (savedPrefs?.scenario) this.state.scenario = savedPrefs.scenario;
      if (savedPrefs?.level) this.state.level = savedPrefs.level;
      if (savedPrefs?.nativeLang) this.state.nativeLang = savedPrefs.nativeLang;
      if (savedPrefs?.targetLang) this.state.targetLang = savedPrefs.targetLang;
      if (typeof savedPrefs?.phoneticAid === 'boolean') this.state.phoneticAid = savedPrefs.phoneticAid;
      if (savedPrefs?.replyStyle === 'words' || savedPrefs?.replyStyle === 'phrases') {
        this.state.replyStyle = savedPrefs.replyStyle;
      }
    } catch {
      // Ignore storage read error cleanly.
    }

    try {
      const device = await this.client.getDeviceInfo();
      this.deviceSummary = device
        ? `${device.model.toUpperCase()} (${device.sn || 'sim'})`
        : 'Simulator Host';
    } catch {
      this.deviceSummary = 'Simulator Host';
    }

    this.unsubFns.push(this.client.onEvenHubEvent((raw) => this.handleG2Event(raw)));

    const ok = await this.renderHud(true);
    if (!ok) {
      this.bridgeStatus = 'Startup Failed';
      this.bridgeTone = 'err';
      this.logEvent('createStartUpPageContainer failed');
      return;
    }

    this.bridgeStatus = 'Connected';
    this.bridgeTone = 'ok';
    this.logEvent('G2 HUD startup container active');
    console.log(`[APP_READY] screen=${this.state.screen} mode=${this.state.mode}`);
  }

  /** Open the stream only when the backend is open (dev) or a token is held (public). */
  private async connectBackend(): Promise<void> {
    try {
      const health = await checkHealth();
      if (health.providers) this.providers = health.providers;
      this.access = { ...this.access, required: health.auth === 'required' };
    } catch {
      // Unreachable backend: try the stream anyway; it reconnects with backoff.
    }
    if (this.access.required && !getAuthToken() && OPEN_ACCESS) {
      try {
        await loginAnonymously();
        this.logEvent('Connected');
      } catch {
        // Open access switched off on the backend: fall back to the access-code panel.
      }
    }
    if (this.access.required && !getAuthToken()) {
      this.access = { ...this.access, signedIn: false };
      this.logEvent('Enter the access code to connect');
      this.syncAccessHint();
      return;
    }
    this.access = { ...this.access, signedIn: Boolean(getAuthToken()) };
    this.socket.connect();
    void this.refreshBackendStatus();
  }

  async submitAccessCode(code: string): Promise<void> {
    const trimmed = code.trim();
    if (!trimmed || this.access.busy) return;
    this.access = { ...this.access, busy: true, error: null };
    this.emitSnapshot();
    try {
      await loginWithAccessCode(trimmed);
      this.access = { required: true, signedIn: true, busy: false, error: null };
      this.logEvent('Access granted');
      this.syncAccessHint();
      this.socket.connect();
      void this.refreshBackendStatus();
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      const error =
        status === 401
          ? 'Wrong access code.'
          : status === 429
            ? 'Too many attempts. Wait a few minutes.'
            : status === 0
              ? 'Backend unreachable. Check the connection.'
              : 'Sign-in unavailable right now.';
      this.access = { ...this.access, busy: false, signedIn: false, error };
      this.emitSnapshot();
    }
  }

  private async refreshBackendStatus(): Promise<void> {
    try {
      const health = await checkHealth();
      if (health.providers) {
        this.providers = health.providers;
      }
      this.phrasebook = await listPhrasebook();
      if (health.providers?.telegram === 'telegram') {
        const tgStatus = await getTelegramStatus();
        this.telegramBotUsername = tgStatus.botUsername;
      }
      this.emitSnapshot();
    } catch {
      this.emitSnapshot();
    }
  }

  private async renderHud(urgent = true): Promise<boolean> {
    this.emitSnapshot();
    if (!this.client.rawBridge || !G2BridgeClient.hasHostHandler()) return true;
    const { screenKey, layout } = buildHudLayout(this.state);
    const ok = await this.scheduler.setScreen(screenKey, layout);
    if (urgent) {
      await this.scheduler.flush();
    }
    return ok;
  }

  private syncSessionConfig(): void {
    this.socket.sendControl({
      type: 'configure',
      config: {
        mode: this.state.mode,
        scenario: this.state.scenario,
        level: this.state.level,
        nativeLang: this.state.nativeLang,
        targetLang: this.state.targetLang,
        customContext: this.customContext,
        phoneticAid: this.state.phoneticAid,
        replyStyle: this.state.replyStyle,
        presenterCues: this.state.presenterCues,
        activeCueIndex: this.state.activeCueIndex,
        micSource: this.state.micSource,
      },
    });
  }

  private persistPreferences(): void {
    if (!this.client.hasStartupPage) return;
    void savePersistedState(this.client, PREFS_STORAGE_KEY, {
      scenario: this.state.scenario,
      level: this.state.level,
      nativeLang: this.state.nativeLang,
      targetLang: this.state.targetLang,
      phoneticAid: this.state.phoneticAid,
      replyStyle: this.state.replyStyle,
    });
  }

  async openMode(mode: AppMode): Promise<void> {
    const modeMeta = MODES.find((m) => m.id === mode);
    this.state.mode = mode;
    this.state.screen = mode;
    this.state.micSource = modeMeta?.defaultMic ?? 'glasses';
    this.state.convCursor = 0;
    this.state.savedToast = '';
    this.syncSessionConfig();
    await this.setMicEnabled(true);
    await this.renderHud(true);
    this.logEvent(`Entered ${mode.toUpperCase()} (${this.state.micSource} mic)`);
    console.log(`[STATE] screen=${this.state.screen} mode=${this.state.mode}`);
  }

  async returnToHub(): Promise<void> {
    await this.setMicEnabled(false);
    this.state.screen = 'hub';
    this.state.savedToast = '';
    await this.renderHud(true);
    this.logEvent('Returned to HUB');
    console.log('[STATE] screen=hub');
  }

  async setMicEnabled(enabled: boolean): Promise<void> {
    if (!this.client.hasStartupPage) {
      this.state.micActive = enabled;
      this.emitSnapshot();
      return;
    }
    try {
      const source = this.state.micSource === 'phone' ? AudioInputSource.Phone : AudioInputSource.Glasses;
      const ok = await this.client.setAudioEnabled(enabled, source);
      this.state.micActive = enabled ? ok : false;
      this.emitSnapshot();
    } catch {
      this.state.micActive = false;
      this.emitSnapshot();
    }
  }

  setScenario(scenario: ScenarioId): void {
    this.state.scenario = scenario;
    this.state.scenarioCursor = Math.max(
      0,
      SCENARIOS.findIndex((s) => s.id === scenario),
    );
    this.syncSessionConfig();
    this.persistPreferences();
    void this.renderHud(true);
  }

  setLevel(level: CefrLevel): void {
    this.state.level = level;
    this.syncSessionConfig();
    this.persistPreferences();
    void this.renderHud(true);
  }

  setLanguagePair(nativeLang: LangCode, targetLang: LangCode): void {
    this.state.nativeLang = nativeLang;
    this.state.targetLang = targetLang;
    this.state.placementQuestions = getPlacementQuestions(targetLang);
    this.syncSessionConfig();
    this.persistPreferences();
    void this.renderHud(true);
  }

  setPhoneticAid(enabled: boolean): void {
    this.state.phoneticAid = enabled;
    this.syncSessionConfig();
    this.persistPreferences();
    void this.renderHud(true);
  }

  setReplyStyle(style: 'words' | 'phrases'): void {
    this.state.replyStyle = style;
    this.syncSessionConfig();
    this.persistPreferences();
    void this.renderHud(true);
  }

  setCustomContext(text: string): void {
    this.customContext = text.trim().slice(0, 240);
    if (this.customContext && this.state.scenario !== 'custom') {
      this.state.scenario = 'custom';
    }
    this.syncSessionConfig();
    this.emitSnapshot();
  }

  setPresenterCues(lines: string[]): void {
    const clean = lines.map((l) => l.trim()).filter(Boolean).slice(0, 12);
    if (clean.length === 0) return;
    this.state.presenterCues = clean;
    this.state.activeCueIndex = Math.min(this.state.activeCueIndex, clean.length - 1);
    this.syncSessionConfig();
    void this.renderHud(true);
  }

  async toggleMicSource(): Promise<void> {
    const wasActive = this.state.micActive;
    if (wasActive) await this.setMicEnabled(false);
    this.state.micSource = this.state.micSource === 'glasses' ? 'phone' : 'glasses';
    this.syncSessionConfig();
    if (wasActive) await this.setMicEnabled(true);
    await this.renderHud(true);
  }

  async startPlacementTest(): Promise<void> {
    await this.setMicEnabled(false);
    this.state.placementQuestions = getPlacementQuestions(this.state.targetLang);
    this.state.placementIndex = 0;
    this.state.placementCursor = 0;
    this.state.placementResult = null;
    this.placementAnswers = [];
    this.state.screen = 'placement';
    await this.renderHud(true);
    this.logEvent(`Started 10Q test (${this.state.targetLang.toUpperCase()})`);
    console.log('[STATE] screen=placement');
  }

  submitUtterance(customText?: string): void {
    const fallback =
      this.state.targetLang === 'ja'
        ? SAMPLE_TURN_PROMPTS[this.state.mode].ja
        : SAMPLE_TURN_PROMPTS[this.state.mode].en;
    const text = (customText ?? '').trim() || fallback;
    this.socket.sendControl({ type: 'submit_utterance', text });
    this.logEvent(`Turn submitted (${this.state.mode})`);
  }

  requestTakeaways(): void {
    this.state.conferenceView = 'takeaways';
    this.socket.sendControl({ type: 'request_takeaways' });
    void this.renderHud(true);
  }

  async syncFromTelegram(): Promise<void> {
    if (this.providers.telegram !== 'telegram') {
      this.showToast('Set TELEGRAM_BOT_TOKEN & CHAT_ID');
      this.logEvent('Telegram sync skipped: bot credentials not configured');
      return;
    }

    if (this.wsConnected) {
      this.socket.sendControl({ type: 'telegram_sync' });
      this.showToast('Syncing Telegram…');
      return;
    }

    try {
      const result = await syncTelegramCommands();
      this.applyTelegramSync(result);
    } catch {
      this.showToast('Telegram sync failed');
      this.logEvent('Telegram sync failed');
    }
  }

  /**
   * Phone button: on the public (REST) build, link the viewer's own Telegram first so the
   * briefing lands in their chat. Must run inside the click (window.open). Glasses gestures
   * skip linking and use the linked chat if any, else the owner chat.
   */
  async sendBriefingFromPhone(): Promise<void> {
    if (SESSION_TRANSPORT === 'rest' && !getTelegramLink().link) {
      if (!this.telegramBotUsername) {
        this.showToast('Telegram unavailable');
        return;
      }
      const nonce = newLinkNonce();
      window.open(`https://t.me/${this.telegramBotUsername}?start=${nonce}`, '_blank', 'noopener');
      this.showToast('Tap START in Telegram');
      this.logEvent('Waiting for Telegram Start…');
      if (!(await waitForTelegramLink(nonce))) {
        this.showToast('Telegram not connected');
        this.logEvent('Telegram link timed out — tap again');
        return;
      }
      const { name } = getTelegramLink();
      this.logEvent(`Telegram connected${name ? ` · ${name}` : ''}`);
    }
    this.sendSessionBriefingToTelegram();
  }

  sendSessionBriefingToTelegram(): void {
    this.socket.sendControl({ type: 'telegram_send_briefing' });
    this.showToast('Extracting briefing…');
    this.logEvent('Extracting session briefing for Telegram');
  }

  sendActiveToTelegram(): void {
    if (this.providers.telegram !== 'telegram') {
      this.showToast('Telegram not configured');
      this.logEvent('Telegram send skipped: bot credentials not configured');
      return;
    }

    const meta = {
      scenario: this.state.scenario,
      level: this.state.level,
      langPair: `${this.state.nativeLang.toUpperCase()}->${this.state.targetLang.toUpperCase()}`,
    };

    if (this.state.screen === 'conference' || this.state.takeawayBullets.length > 0) {
      const bullets =
        this.state.takeawayBullets.length > 0
          ? this.state.takeawayBullets
          : this.state.conferenceLines.slice(-3);
      if (bullets.length > 0 || this.state.takeawayQuestions.length > 0) {
        this.socket.sendControl({
          type: 'telegram_send',
          card: {
            kind: 'takeaways',
            bullets,
            questions: this.state.takeawayQuestions,
            ...meta,
          },
        });
        this.showToast('Sending takeaways to Telegram…');
        return;
      }
    }

    if (this.state.screen === 'bridge' && (this.state.bridgeNote || this.state.bridgeReplies.length > 0)) {
      this.socket.sendControl({
        type: 'telegram_send',
        card: {
          kind: 'bridge',
          note: this.state.bridgeNote,
          suggestions: this.state.bridgeReplies,
          ...meta,
        },
      });
      this.showToast('Sending bridge note to Telegram…');
      return;
    }

    const phrase =
      this.state.suggestions[Math.min(2, Math.max(0, this.state.convCursor))] ||
      this.state.suggestions[0] ||
      this.phrasebook[0]?.phrase ||
      '';
    if (!phrase.trim()) {
      this.showToast('Nothing ready to send yet');
      return;
    }

    this.socket.sendControl({
      type: 'telegram_send',
      card: {
        kind: 'phrase',
        phrase: phrase.trim(),
        gloss: this.state.incomingGloss || this.state.incomingText,
        ...meta,
      },
    });
    this.showToast('Sending phrase to Telegram…');
  }

  private applyTelegramSync(result: {
    cues?: string[];
    clearCues?: boolean;
    customContext?: string;
    scenario?: string;
    level?: string;
    phrasesAdded: string[];
    processedCount: number;
  }): void {
    if (result.clearCues) {
      this.state.presenterCues = [...DEFAULT_PRESENTER_CUES];
      this.state.activeCueIndex = 0;
    }
    if (result.cues && result.cues.length > 0) {
      this.state.presenterCues = result.cues;
      this.state.activeCueIndex = 0;
    }
    if (typeof result.customContext === 'string') {
      this.customContext = result.customContext;
    }
    if (result.scenario && SCENARIOS.some((s) => s.id === result.scenario)) {
      this.state.scenario = result.scenario as ScenarioId;
    }
    if (result.level && LEVELS.some((l) => l.id === result.level)) {
      this.state.level = result.level as CefrLevel;
    }
    void listPhrasebook()
      .then((items) => {
        this.phrasebook = items;
        this.emitSnapshot();
      })
      .catch(() => undefined);

    this.showToast(`TG synced (${result.processedCount} cmd)`);
    this.logEvent(`Telegram synced (${result.processedCount} command(s))`);
    void this.renderHud(true);
  }

  private showToast(msg: string): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.state.savedToast = msg;
    void this.renderHud(true);
    this.toastTimer = setTimeout(() => {
      this.toastTimer = null;
      this.state.savedToast = this.accessHint();
      void this.renderHud(true);
    }, 2200);
  }

  /** Persistent on-glasses setup hint while the phone still needs the access code. */
  private accessHint(): string {
    return this.access.required && !this.access.signedIn ? 'Enter access code on phone' : '';
  }

  private syncAccessHint(): void {
    if (this.toastTimer) return;
    this.state.savedToast = this.accessHint();
    void this.renderHud(true);
  }

  private async saveSelectedSuggestion(): Promise<void> {
    const idx = Math.min(2, Math.max(0, this.state.convCursor));
    const phrase = this.state.suggestions[idx]?.trim();
    if (!phrase) {
      this.socket.sendControl({ type: 'request_rescue' });
      return;
    }

    try {
      const saved = await savePhrasebookItem({
        phrase,
        gloss: this.state.incomingGloss || this.state.incomingText,
        mode: this.state.mode,
        scenario: this.state.scenario,
        level: this.state.level,
        lang: this.state.targetLang,
      });
      this.phrasebook = [saved, ...this.phrasebook.filter((p) => p.id !== saved.id)];
      this.showToast(`Saved #${idx + 1} to Phrasebook`);
      this.logEvent(`Saved phrase #${idx + 1}`);
    } catch {
      this.showToast('Could not save phrase');
    }
  }

  private handleG2Event(raw: Parameters<typeof normalizeEvenHubEvent>[0]): void {
    const evt = normalizeEvenHubEvent(raw);

    if (evt.kind === 'audio') {
      this.pcmPackets += 1;
      this.pcmBytes += evt.pcm.byteLength;
      this.socket.sendPcm(evt.pcm);
      if (this.pcmPackets % 10 === 1) this.emitSnapshot();
      return;
    }

    if (evt.kind === 'system_exit' || evt.kind === 'abnormal_exit') {
      void this.setMicEnabled(false);
      this.bridgeStatus = 'Exited';
      this.bridgeTone = 'muted';
      this.logEvent(evt.kind);
      for (const unsub of this.unsubFns) unsub();
      this.unsubFns = [];
      return;
    }

    if (evt.kind === 'double_click') {
      if (this.state.screen === 'hub') {
        this.logEvent('2x tap on HUB -> shutdown prompt');
        void this.client.shutdown(1);
      } else {
        void this.returnToHub();
      }
      return;
    }

    if (evt.kind === 'long_press') {
      const idx = SCENARIOS.findIndex((s) => s.id === this.state.scenario);
      const next = SCENARIOS[(idx + 1) % SCENARIOS.length];
      this.setScenario(next.id);
      this.showToast(`Scenario: ${next.shortLabel}`);
      return;
    }

    if (evt.kind === 'scroll_up' || evt.kind === 'scroll_down') {
      this.handleScroll(evt.kind === 'scroll_up' ? -1 : 1);
      return;
    }

    if (evt.kind === 'click') {
      void this.handleClick();
    }
  }

  private handleScroll(delta: -1 | 1): void {
    switch (this.state.screen) {
      case 'hub': {
        const len = getHubMenuItems(this.state).length;
        this.state.hubCursor = (this.state.hubCursor + delta + len) % len;
        void this.renderHud(true);
        return;
      }
      case 'scenarios': {
        const len = SCENARIOS.length;
        this.state.scenarioCursor = (this.state.scenarioCursor + delta + len) % len;
        void this.renderHud(true);
        return;
      }
      case 'placement': {
        if (this.state.placementResult) return;
        this.state.placementCursor = (this.state.placementCursor + delta + 3) % 3;
        void this.renderHud(true);
        return;
      }
      case 'conversation': {
        this.state.convCursor = (this.state.convCursor + delta + 5) % 5;
        void this.renderHud(true);
        return;
      }
      case 'presenter': {
        const len = Math.max(1, this.state.presenterCues.length);
        this.state.activeCueIndex = (this.state.activeCueIndex + delta + len) % len;
        this.syncSessionConfig();
        void this.renderHud(true);
        return;
      }
      case 'bridge': {
        if (delta < 0) {
          this.sendActiveToTelegram();
        } else {
          this.state.bridgeNote = '';
          this.state.bridgeReplies = [];
          void this.renderHud(true);
        }
        return;
      }
      case 'conference': {
        if (this.state.conferenceView === 'takeaways') {
          this.sendSessionBriefingToTelegram();
          return;
        }
        if (delta < 0 && this.state.conferenceLines.length > 4) {
          this.state.conferenceScrollOffset = Math.min(
            this.state.conferenceLines.length - 4,
            this.state.conferenceScrollOffset + 1,
          );
        } else if (delta > 0) {
          this.state.conferenceScrollOffset = Math.max(0, this.state.conferenceScrollOffset - 1);
        }
        void this.renderHud(true);
      }
    }
  }

  private async handleClick(): Promise<void> {
    switch (this.state.screen) {
      case 'hub': {
        const items = getHubMenuItems(this.state);
        const selected = items[this.state.hubCursor];
        if (!selected) return;

        if (selected.id.startsWith('mode:')) {
          await this.openMode(selected.id.slice(5) as AppMode);
          return;
        }
        if (selected.id === 'action:scenarios') {
          this.state.screen = 'scenarios';
          this.state.scenarioCursor = Math.max(
            0,
            SCENARIOS.findIndex((s) => s.id === this.state.scenario),
          );
          await this.renderHud(true);
          return;
        }
        if (selected.id === 'action:level') {
          const idx = LEVELS.findIndex((l) => l.id === this.state.level);
          const next = LEVELS[(idx + 1) % LEVELS.length];
          this.setLevel(next.id);
          return;
        }
        if (selected.id === 'action:placement') {
          await this.startPlacementTest();
          return;
        }
        if (selected.id === 'action:mic') {
          await this.toggleMicSource();
          return;
        }
        if (selected.id === 'action:lang') {
          const idx = LANGUAGE_PAIRS.findIndex(
            (p) => p.nativeLang === this.state.nativeLang && p.targetLang === this.state.targetLang,
          );
          const next = LANGUAGE_PAIRS[(idx + 1) % LANGUAGE_PAIRS.length];
          this.setLanguagePair(next.nativeLang, next.targetLang);
          return;
        }
        if (selected.id === 'action:telegram_sync') {
          await this.syncFromTelegram();
          return;
        }
        if (selected.id === 'action:telegram_briefing') {
          this.sendSessionBriefingToTelegram();
        }
        return;
      }

      case 'scenarios': {
        const picked = SCENARIOS[this.state.scenarioCursor];
        if (picked) {
          this.setScenario(picked.id);
        }
        await this.returnToHub();
        return;
      }

      case 'placement': {
        if (this.state.placementResult) {
          this.setLevel(this.state.placementResult.level);
          await this.returnToHub();
          return;
        }
        this.placementAnswers[this.state.placementIndex] = this.state.placementCursor;
        if (this.state.placementIndex + 1 < this.state.placementQuestions.length) {
          this.state.placementIndex += 1;
          this.state.placementCursor = 0;
        } else {
          this.state.placementResult = scorePlacementTest(
            this.placementAnswers,
            this.state.placementQuestions,
          );
          this.logEvent(
            `Placement result: ${this.state.placementResult.level} (${this.state.placementResult.score}/10)`,
          );
        }
        await this.renderHud(true);
        return;
      }

      case 'conversation': {
        if (this.state.convCursor === 3) {
          this.socket.sendControl({ type: 'request_rescue' });
          this.showToast('Refreshing suggestions…');
          return;
        }
        if (this.state.convCursor === 4) {
          this.sendSessionBriefingToTelegram();
          return;
        }
        await this.saveSelectedSuggestion();
        return;
      }

      case 'conference': {
        if (this.state.conferenceView === 'live') {
          this.state.conferenceView = 'takeaways';
          this.socket.sendControl({ type: 'request_takeaways' });
        } else {
          this.state.conferenceView = 'live';
        }
        await this.renderHud(true);
        return;
      }

      case 'presenter': {
        this.socket.sendControl({ type: 'request_rescue' });
        this.showToast('Generating Q&A bridge…');
        return;
      }

      case 'bridge': {
        this.socket.sendControl({ type: 'request_rescue' });
        this.showToast('Refreshing Coach…');
      }
    }
  }

  private handleServerEvent(evt: ServerStreamEvent): void {
    switch (evt.type) {
      case 'session_ready':
        this.providers = evt.providers;
        this.emitSnapshot();
        return;

      case 'mic_telemetry':
        this.pcmPackets += 1;
        this.pcmBytes += evt.bytes;
        this.emitSnapshot();
        return;

      case 'transcript_interim':
        this.state.incomingText = evt.text;
        void this.renderHud(false);
        return;

      case 'transcript_final':
        this.state.incomingText = evt.text;
        this.logEvent(`Speech (${evt.speaker}): ${evt.text.slice(0, 48)}`);
        void this.renderHud(false);
        return;

      case 'coach_start':
        this.activeTurnId = evt.turnId;
        if (this.state.mode === 'conversation') {
          this.state.incomingGloss = '';
          this.state.suggestions = ['', '', ''];
        }
        return;

      case 'coach_gloss':
        if (evt.turnId !== this.activeTurnId) return;
        if (this.state.mode === 'presenter') {
          this.state.presenterQuestionGloss = evt.gloss;
          this.state.presenterBridgeReplies = [];
        } else {
          this.state.incomingGloss = evt.gloss;
        }
        void this.renderHud(false);
        return;

      case 'coach_suggestion':
        if (evt.turnId !== this.activeTurnId) return;
        if (this.state.mode === 'presenter') {
          const copy = [...this.state.presenterBridgeReplies];
          copy[evt.index - 1] = evt.text;
          this.state.presenterBridgeReplies = copy.filter(Boolean).slice(0, 2);
        } else {
          const next: [string, string, string] = [...this.state.suggestions] as [string, string, string];
          next[evt.index - 1] = evt.text;
          this.state.suggestions = next;
        }
        void this.renderHud(evt.index === 1);
        return;

      case 'conference_delta':
        if (evt.turnId !== this.activeTurnId) return;
        if (evt.translated) {
          this.state.conferenceLines = [...this.state.conferenceLines.slice(-14), evt.translated];
        }
        if (evt.keyTerms) {
          this.state.conferenceTerms = evt.keyTerms;
        }
        void this.renderHud(true);
        return;

      case 'conference_takeaways':
        this.state.takeawayBullets = evt.bullets;
        this.state.takeawayQuestions = evt.questions;
        void this.renderHud(true);
        return;

      case 'bridge_alert':
        if (evt.turnId !== this.activeTurnId) return;
        this.state.bridgeNote = evt.note;
        this.state.bridgeReplies = evt.suggestions;
        void this.renderHud(true);
        return;

      case 'telegram_sent':
        this.showToast(`Sent to Telegram (#${evt.messageId})`);
        this.logEvent(`Telegram sent (${evt.kind})`);
        return;

      case 'briefing_ready':
        this.latestBriefing = evt.briefing;
        if (evt.telegramSent) {
          this.showToast(`Briefing sent to TG (#${evt.messageId ?? ''})`);
          this.logEvent(`Briefing pushed (${evt.briefing.contacts.length} contacts)`);
        } else {
          this.showToast('Briefing extracted (TG unconfigured)');
          this.logEvent(`Briefing ready: ${evt.briefing.title}`);
        }
        this.emitSnapshot();
        return;

      case 'telegram_synced':
        this.applyTelegramSync(evt.result);
        return;

      case 'latency_metrics':
        this.state.lastLatencyMs = evt.totalMs;
        this.logEvent(`Turn latency: ${evt.totalMs}ms (stt=${evt.sttMs}ms)`);
        void this.renderHud(true);
        return;

      case 'error':
        this.logEvent(`Server error: ${evt.message}`);
    }
  }
}
