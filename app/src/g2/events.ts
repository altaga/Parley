import {
  AudioInputSource,
  AudioSpeakerRole,
  EventSourceType,
  OsEventTypeList,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk';

export type G2InputSource = 'glasses_r' | 'glasses_l' | 'ring' | 'unknown';

export type G2NormalizedEvent =
  | { kind: 'double_click'; source: G2InputSource; containerID?: number; containerName?: string }
  | { kind: 'click'; source: G2InputSource; containerID?: number; containerName?: string }
  | { kind: 'long_press'; source: G2InputSource; containerID?: number; containerName?: string }
  | { kind: 'long_press_release'; source: G2InputSource; containerID?: number; containerName?: string }
  | { kind: 'scroll_up'; source: G2InputSource; containerID?: number; containerName?: string }
  | { kind: 'scroll_down'; source: G2InputSource; containerID?: number; containerName?: string }
  | {
      kind: 'list_select';
      index: number;
      itemName: string;
      containerID?: number;
      containerName?: string;
    }
  | { kind: 'menu_click'; itemID: number }
  | { kind: 'foreground_enter' }
  | { kind: 'foreground_exit' }
  | { kind: 'system_exit'; reasonCode?: number }
  | { kind: 'abnormal_exit'; reasonCode?: number }
  | { kind: 'imu'; x: number; y: number; z: number }
  | {
      kind: 'audio';
      pcm: Uint8Array;
      source: AudioInputSource;
      direction: number | null;
      speakerRole: AudioSpeakerRole;
    }
  | { kind: 'unknown'; raw: EvenHubEvent };

/** Resolves protobuf zero-value omission (`CLICK_EVENT` = 0 arrives as `undefined`) inside an envelope. */
function resolveEnvelopeEventType(envelope?: { eventType?: OsEventTypeList }): OsEventTypeList | null {
  if (!envelope) return null;
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT;
}

export function mapEventSource(source?: EventSourceType): G2InputSource {
  switch (source) {
    case EventSourceType.TOUCH_EVENT_FROM_GLASSES_R:
      return 'glasses_r';
    case EventSourceType.TOUCH_EVENT_FROM_GLASSES_L:
      return 'glasses_l';
    case EventSourceType.TOUCH_EVENT_FROM_RING:
      return 'ring';
    default:
      return 'unknown';
  }
}

/** Normalizes any raw `EvenHubEvent` from SDK 0.0.16 into a typed discriminated union. */
export function normalizeEvenHubEvent(event: EvenHubEvent): G2NormalizedEvent {
  if (event.audioEvent) {
    return {
      kind: 'audio',
      pcm: event.audioEvent.audioPcm,
      source: event.audioEvent.source ?? AudioInputSource.Glasses,
      direction: event.audioEvent.direction ?? null,
      speakerRole: event.audioEvent.speakerRole ?? AudioSpeakerRole.Unknown,
    };
  }

  if (event.menuItemClickEvent && event.menuItemClickEvent.itemID !== undefined) {
    return {
      kind: 'menu_click',
      itemID: event.menuItemClickEvent.itemID,
    };
  }

  const sys = event.sysEvent;
  const text = event.textEvent;
  const list = event.listEvent;

  const sysType = resolveEnvelopeEventType(sys);
  const textType = resolveEnvelopeEventType(text);
  const listType = resolveEnvelopeEventType(list);
  const source = mapEventSource(sys?.eventSource);

  if (
    sysType === OsEventTypeList.DOUBLE_CLICK_EVENT ||
    textType === OsEventTypeList.DOUBLE_CLICK_EVENT ||
    listType === OsEventTypeList.DOUBLE_CLICK_EVENT
  ) {
    return {
      kind: 'double_click',
      source,
      containerID: text?.containerID ?? list?.containerID,
      containerName: text?.containerName ?? list?.containerName,
    };
  }

  if (sysType === OsEventTypeList.SYSTEM_EXIT_EVENT) {
    return { kind: 'system_exit', reasonCode: sys?.systemExitReasonCode };
  }
  if (sysType === OsEventTypeList.ABNORMAL_EXIT_EVENT) {
    return { kind: 'abnormal_exit', reasonCode: sys?.systemExitReasonCode };
  }
  if (sysType === OsEventTypeList.FOREGROUND_ENTER_EVENT) {
    return { kind: 'foreground_enter' };
  }
  if (sysType === OsEventTypeList.FOREGROUND_EXIT_EVENT) {
    return { kind: 'foreground_exit' };
  }

  if (sysType === OsEventTypeList.IMU_DATA_REPORT && sys?.imuData) {
    return {
      kind: 'imu',
      x: sys.imuData.x ?? 0,
      y: sys.imuData.y ?? 0,
      z: sys.imuData.z ?? 0,
    };
  }

  if (
    sysType === OsEventTypeList.LONG_PRESS_EVENT ||
    textType === OsEventTypeList.LONG_PRESS_EVENT ||
    listType === OsEventTypeList.LONG_PRESS_EVENT
  ) {
    return {
      kind: 'long_press',
      source,
      containerID: text?.containerID ?? list?.containerID,
      containerName: text?.containerName ?? list?.containerName,
    };
  }

  if (
    sysType === OsEventTypeList.LONG_PRESS_RELEASE_EVENT ||
    textType === OsEventTypeList.LONG_PRESS_RELEASE_EVENT ||
    listType === OsEventTypeList.LONG_PRESS_RELEASE_EVENT
  ) {
    return {
      kind: 'long_press_release',
      source,
      containerID: text?.containerID ?? list?.containerID,
      containerName: text?.containerName ?? list?.containerName,
    };
  }

  if (list && listType === OsEventTypeList.CLICK_EVENT) {
    return {
      kind: 'list_select',
      index: list.currentSelectItemIndex ?? 0,
      itemName: list.currentSelectItemName ?? '',
      containerID: list.containerID,
      containerName: list.containerName,
    };
  }

  if (textType === OsEventTypeList.SCROLL_TOP_EVENT || listType === OsEventTypeList.SCROLL_TOP_EVENT) {
    return {
      kind: 'scroll_up',
      source,
      containerID: text?.containerID ?? list?.containerID,
      containerName: text?.containerName ?? list?.containerName,
    };
  }

  if (textType === OsEventTypeList.SCROLL_BOTTOM_EVENT || listType === OsEventTypeList.SCROLL_BOTTOM_EVENT) {
    return {
      kind: 'scroll_down',
      source,
      containerID: text?.containerID ?? list?.containerID,
      containerName: text?.containerName ?? list?.containerName,
    };
  }

  if (sysType === OsEventTypeList.CLICK_EVENT || textType === OsEventTypeList.CLICK_EVENT) {
    return {
      kind: 'click',
      source,
      containerID: text?.containerID,
      containerName: text?.containerName,
    };
  }

  return { kind: 'unknown', raw: event };
}
