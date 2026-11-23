import type { G2BridgeClient, G2PageLayout } from './bridge';

export interface TextPatch {
  containerID: number;
  containerName: string;
  content: string;
  textColor?: number;
}

/** Coalesces rapid streaming text upgrades (~140ms) onto G2 text containers without rebuild flicker. */
export class G2RenderScheduler {
  private activeScreenKey: string | null = null;
  private lastSentContent = new Map<number, string>();
  private pendingPatches = new Map<number, TextPatch>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private renderingLayout = false;

  constructor(
    private readonly client: G2BridgeClient,
    private readonly coalesceMs = 140,
  ) {}

  get currentScreenKey(): string | null {
    return this.activeScreenKey;
  }

  async setScreen(screenKey: string, layout: G2PageLayout): Promise<boolean> {
    if (this.activeScreenKey === screenKey && this.client.hasStartupPage) {
      for (const box of layout.textObject ?? []) {
        if (box.containerID !== undefined && box.containerName) {
          this.queueTextUpdate({
            containerID: box.containerID,
            containerName: box.containerName,
            content: box.content ?? ' ',
            textColor: box.textColor,
          });
        }
      }
      return true;
    }

    this.clearPending();
    this.renderingLayout = true;
    try {
      const res = await this.client.renderPage(layout);
      if (!res.ok) return false;

      this.activeScreenKey = screenKey;
      this.lastSentContent.clear();
      for (const box of layout.textObject ?? []) {
        if (box.containerID !== undefined) {
          this.lastSentContent.set(box.containerID, box.content ?? ' ');
        }
      }
      return true;
    } finally {
      this.renderingLayout = false;
    }
  }

  queueTextUpdate(patch: TextPatch, urgent = false): void {
    const normalized = patch.content || ' ';
    if (this.lastSentContent.get(patch.containerID) === normalized && !this.pendingPatches.has(patch.containerID)) {
      return;
    }

    this.pendingPatches.set(patch.containerID, { ...patch, content: normalized });

    if (urgent) {
      if (this.flushTimer !== null) {
        clearTimeout(this.flushTimer);
        this.flushTimer = null;
      }
      void this.flush();
      return;
    }

    if (this.flushTimer === null) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        void this.flush();
      }, this.coalesceMs);
    }
  }

  async flush(): Promise<void> {
    if (this.renderingLayout || this.pendingPatches.size === 0 || !this.client.hasStartupPage) {
      return;
    }

    const batch = Array.from(this.pendingPatches.values());
    this.pendingPatches.clear();

    for (const item of batch) {
      if (this.lastSentContent.get(item.containerID) === item.content) continue;
      try {
        const ok = await this.client.upgradeText({
          containerID: item.containerID,
          containerName: item.containerName,
          content: item.content,
          textColor: item.textColor,
        });
        if (ok) {
          this.lastSentContent.set(item.containerID, item.content);
        }
      } catch {
        // Skip failed upgrade so subsequent turns keep flowing.
      }
    }
  }

  clearPending(): void {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.pendingPatches.clear();
  }
}
