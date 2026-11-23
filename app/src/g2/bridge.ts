import {
  AudioInputSource,
  CreateStartUpPageContainer,
  ImuReportPace,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerUpgrade,
  formatEvenHubPageContainerValidationError,
  validateEvenHubPageContainer,
  waitForEvenAppBridge,
  type DeviceInfo,
  type DeviceStatus,
  type EvenAppBridge,
  type EvenHubEvent,
  type ImageContainerProperty,
  type ImageRawDataUpdate,
  type ImageRawDataUpdateResult,
  type LaunchSource,
  type ListContainerProperty,
  type MenuContainerProperty,
  type TextContainerProperty,
  type UserInfo,
} from '@evenrealities/even_hub_sdk';
import {
  G2_MAX_CONTAINERS,
  G2_MAX_IMAGE_CONTAINERS,
  G2_MAX_TEXT_CONTAINERS,
} from './constants';

export interface G2PageLayout {
  listObject?: ListContainerProperty[];
  textObject?: TextContainerProperty[];
  imageObject?: ImageContainerProperty[];
  menuObject?: MenuContainerProperty;
}

export interface G2TextUpgradeInput {
  containerID: number;
  containerName: string;
  content: string;
  contentOffset?: number;
  contentLength?: number;
  textColor?: number;
}

export interface G2BridgeClientOptions {
  callTimeoutMs?: number;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`G2 bridge timeout (${timeoutMs}ms) during ${label}`));
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

/** Validates container counts and single-event-capture invariant locally before crossing the BLE bridge. */
export function validatePageLayout(layout: G2PageLayout): void {
  const lists = layout.listObject ?? [];
  const texts = layout.textObject ?? [];
  const images = layout.imageObject ?? [];
  const total = lists.length + texts.length + images.length;

  if (total < 1 || total > G2_MAX_CONTAINERS) {
    throw new Error(`Invalid G2 layout: total containers (${total}) must be between 1 and ${G2_MAX_CONTAINERS}.`);
  }
  if (texts.length > G2_MAX_TEXT_CONTAINERS) {
    throw new Error(`Invalid G2 layout: textObject (${texts.length}) exceeds max ${G2_MAX_TEXT_CONTAINERS}.`);
  }
  if (images.length > G2_MAX_IMAGE_CONTAINERS) {
    throw new Error(`Invalid G2 layout: imageObject (${images.length}) exceeds max ${G2_MAX_IMAGE_CONTAINERS}.`);
  }

  let captureCount = 0;
  for (const c of lists) {
    if (c.isEventCapture === 1) captureCount += 1;
  }
  for (const c of texts) {
    if (c.isEventCapture === 1) captureCount += 1;
  }
  if (captureCount !== 1) {
    throw new Error(`Invalid G2 layout: expected exactly 1 container with isEventCapture=1, got ${captureCount}.`);
  }

  const sdkValidation = validateEvenHubPageContainer(layout);
  if (!sdkValidation.valid) {
    throw new Error(formatEvenHubPageContainerValidationError(sdkValidation));
  }
}

/** Serialized, timeout-bounded wrapper around `EvenAppBridge`. */
export class G2BridgeClient {
  private readonly callTimeoutMs: number;
  private bridge: EvenAppBridge | null = null;
  private startupCreated = false;
  private queue: Promise<void> = Promise.resolve();

  constructor(options: G2BridgeClientOptions = {}) {
    this.callTimeoutMs = options.callTimeoutMs ?? 6000;
  }

  get rawBridge(): EvenAppBridge | null {
    return this.bridge;
  }

  get hasStartupPage(): boolean {
    return this.startupCreated;
  }

  static hasHostHandler(): boolean {
    if (typeof window === 'undefined') return false;
    const hostWindow = window as unknown as {
      flutter_inappwebview?: { callHandler?: unknown };
    };
    return typeof hostWindow.flutter_inappwebview?.callHandler === 'function';
  }

  async connect(timeoutMs = 3500): Promise<EvenAppBridge | null> {
    if (this.bridge) return this.bridge;
    try {
      const resolved = await withTimeout(waitForEvenAppBridge(), timeoutMs, 'waitForEvenAppBridge');
      this.bridge = resolved;
      return resolved;
    } catch {
      return null;
    }
  }

  private enqueue<T>(label: string, task: (bridge: EvenAppBridge) => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      if (!this.bridge) {
        throw new Error(`Cannot run "${label}": EvenAppBridge is not connected.`);
      }
      return withTimeout(task(this.bridge), this.callTimeoutMs, label);
    };

    const next = this.queue.then(run, run);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async renderPage(
    layout: G2PageLayout,
  ): Promise<{ mode: 'startup' | 'rebuild'; ok: boolean; code?: StartUpPageCreateResult }> {
    validatePageLayout(layout);

    if (!this.startupCreated) {
      const result = await this.enqueue('createStartUpPageContainer', (bridge) =>
        bridge.createStartUpPageContainer(
          new CreateStartUpPageContainer({
            containerTotalNum:
              (layout.listObject?.length ?? 0) +
              (layout.textObject?.length ?? 0) +
              (layout.imageObject?.length ?? 0),
            listObject: layout.listObject,
            textObject: layout.textObject,
            imageObject: layout.imageObject,
            menuObject: layout.menuObject,
          }),
        ),
      );

      if (result === StartUpPageCreateResult.success) {
        this.startupCreated = true;
        return { mode: 'startup', ok: true, code: result };
      }
      return { mode: 'startup', ok: false, code: result };
    }

    const ok = await this.enqueue('rebuildPageContainer', (bridge) =>
      bridge.rebuildPageContainer(
        new RebuildPageContainer({
          containerTotalNum:
            (layout.listObject?.length ?? 0) +
            (layout.textObject?.length ?? 0) +
            (layout.imageObject?.length ?? 0),
          listObject: layout.listObject,
          textObject: layout.textObject,
          imageObject: layout.imageObject,
          menuObject: layout.menuObject,
        }),
      ),
    );

    return { mode: 'rebuild', ok };
  }

  async upgradeText(input: G2TextUpgradeInput): Promise<boolean> {
    return this.enqueue('textContainerUpgrade', (bridge) =>
      bridge.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: input.containerID,
          containerName: input.containerName,
          content: input.content,
          contentOffset: input.contentOffset ?? 0,
          contentLength: input.contentLength ?? 0,
          textColor: input.textColor,
        }),
      ),
    );
  }

  async updateImage(data: ImageRawDataUpdate | Record<string, unknown>): Promise<ImageRawDataUpdateResult> {
    return this.enqueue('updateImageRawData', (bridge) =>
      bridge.updateImageRawData(data as ImageRawDataUpdate),
    );
  }

  async setAudioEnabled(isOpen: boolean, source: AudioInputSource = AudioInputSource.Glasses): Promise<boolean> {
    return this.enqueue('audioControl', (bridge) => bridge.audioControl(isOpen, source));
  }

  async setImuEnabled(isOpen: boolean, pace: ImuReportPace = ImuReportPace.P500): Promise<boolean> {
    return this.enqueue('imuControl', (bridge) => bridge.imuControl(isOpen, pace));
  }

  async getUserInfo(): Promise<UserInfo> {
    return this.enqueue('getUserInfo', (bridge) => bridge.getUserInfo());
  }

  async getDeviceInfo(): Promise<DeviceInfo | null> {
    return this.enqueue('getGlassesInfo', (bridge) => bridge.getDeviceInfo());
  }

  async setLocalStorage(key: string, value: string): Promise<boolean> {
    return this.enqueue('setLocalStorage', (bridge) => bridge.setLocalStorage(key, value));
  }

  async getLocalStorage(key: string): Promise<string> {
    return this.enqueue('getLocalStorage', (bridge) => bridge.getLocalStorage(key));
  }

  async shutdown(exitMode = 1): Promise<boolean> {
    return this.enqueue('shutDownPageContainer', (bridge) => bridge.shutDownPageContainer(exitMode));
  }

  onLaunchSource(callback: (source: LaunchSource) => void): () => void {
    if (!this.bridge) return () => undefined;
    return this.bridge.onLaunchSource(callback);
  }

  onDeviceStatusChanged(callback: (status: DeviceStatus) => void): () => void {
    if (!this.bridge) return () => undefined;
    return this.bridge.onDeviceStatusChanged(callback);
  }

  onEvenHubEvent(callback: (event: EvenHubEvent) => void): () => void {
    if (!this.bridge) return () => undefined;
    return this.bridge.onEvenHubEvent(callback);
  }
}
