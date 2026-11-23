import * as EvenHubSdk from '@evenrealities/even_hub_sdk';
import type { G2BridgeClient } from './bridge';

type SnapshotExporter<T extends Record<string, unknown>> = () => T;
type SnapshotRestorer = (saved: Record<string, unknown>) => void;

interface HostStateRegistry {
  exporters: Map<string, () => Record<string, unknown>>;
  restorers: Map<string, SnapshotRestorer>;
}

interface HostSnapshotWindow extends Window {
  __getStateSnapshot?: () => string;
  __restoreState?: (raw: string | Record<string, unknown>) => void;
  __evenG2StateRegistry?: HostStateRegistry;
}

type SdkBackgroundApi = {
  setBackgroundState?: (key: string, exporter: () => Record<string, unknown>) => void;
  onBackgroundRestore?: (key: string, restorer: (saved: Record<string, unknown>) => void) => void;
};

function getOrInitHostRegistry(): HostStateRegistry | null {
  if (typeof window === 'undefined') return null;
  const hostWin = window as HostSnapshotWindow;

  if (!hostWin.__evenG2StateRegistry) {
    const registry: HostStateRegistry = {
      exporters: new Map(),
      restorers: new Map(),
    };
    hostWin.__evenG2StateRegistry = registry;

    hostWin.__getStateSnapshot = () => {
      const payload: Record<string, unknown> = {};
      for (const [k, exporter] of registry.exporters) {
        try {
          payload[k] = exporter();
        } catch {
          // Skip failing exporter cleanly.
        }
      }
      return JSON.stringify(payload);
    };

    hostWin.__restoreState = (raw: string | Record<string, unknown>) => {
      let parsed: unknown = raw;
      if (typeof raw === 'string') {
        try {
          parsed = JSON.parse(raw);
        } catch {
          return;
        }
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;

      const record = parsed as Record<string, unknown>;
      for (const [k, restorer] of registry.restorers) {
        const slice = record[k];
        if (slice && typeof slice === 'object' && !Array.isArray(slice)) {
          restorer(slice as Record<string, unknown>);
        }
      }
    };
  }

  return hostWin.__evenG2StateRegistry;
}

/** Registers background snapshot hooks for WebView background/foreground preservation (non-secret UI state only). */
export function bindBackgroundState<T extends Record<string, unknown>>(
  key: string,
  getSnapshot: SnapshotExporter<T>,
  onRestore: (saved: Partial<T>) => void,
): void {
  const safeExporter = (): Record<string, unknown> => ({ ...getSnapshot() });
  const safeRestorer = (saved: Record<string, unknown>): void => {
    onRestore(saved as Partial<T>);
  };

  const sdkApi = EvenHubSdk as unknown as SdkBackgroundApi;
  if (typeof sdkApi.setBackgroundState === 'function' && typeof sdkApi.onBackgroundRestore === 'function') {
    sdkApi.setBackgroundState(key, safeExporter);
    sdkApi.onBackgroundRestore(key, safeRestorer);
    return;
  }

  const registry = getOrInitHostRegistry();
  if (registry) {
    registry.exporters.set(key, safeExporter);
    registry.restorers.set(key, safeRestorer);
  }
}

export async function savePersistedState<T extends Record<string, unknown>>(
  client: G2BridgeClient,
  key: string,
  value: T,
): Promise<boolean> {
  try {
    return await client.setLocalStorage(key, JSON.stringify(value));
  } catch {
    return false;
  }
}

export async function loadPersistedState<T extends Record<string, unknown>>(
  client: G2BridgeClient,
  key: string,
): Promise<Partial<T> | null> {
  try {
    const raw = await client.getLocalStorage(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Partial<T>;
  } catch {
    return null;
  }
}
