import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AudioEvent,
  AudioInputSource,
  AudioSpeakerRole,
  EventSourceType,
  List_ItemEvent,
  OsEventTypeList,
  Sys_ItemEvent,
  Text_ItemEvent,
} from '@evenrealities/even_hub_sdk';
import { normalizeEvenHubEvent } from './events.js';

describe('normalizeEvenHubEvent', () => {
  it('resolves omitted protobuf zero eventType as click inside sysEvent', () => {
    const evt = normalizeEvenHubEvent({
      sysEvent: new Sys_ItemEvent({
        eventSource: EventSourceType.TOUCH_EVENT_FROM_GLASSES_R,
      }),
    });
    assert.deepEqual(evt, {
      kind: 'click',
      source: 'glasses_r',
      containerID: undefined,
      containerName: undefined,
    });
  });

  it('gives DOUBLE_CLICK_EVENT precedence over omitted click on another envelope', () => {
    const evt = normalizeEvenHubEvent({
      sysEvent: new Sys_ItemEvent({
        eventSource: EventSourceType.TOUCH_EVENT_FROM_RING,
      }),
      textEvent: new Text_ItemEvent({
        eventType: OsEventTypeList.DOUBLE_CLICK_EVENT,
        containerID: 2,
        containerName: 'hub_menu',
      }),
    });
    assert.deepEqual(evt, {
      kind: 'double_click',
      source: 'ring',
      containerID: 2,
      containerName: 'hub_menu',
    });
  });

  it('resolves omitted list index zero to 0 in list_select', () => {
    const evt = normalizeEvenHubEvent({
      listEvent: new List_ItemEvent({
        containerID: 3,
        containerName: 'list',
        currentSelectItemName: 'Mode 1',
      }),
    });
    assert.deepEqual(evt, {
      kind: 'list_select',
      index: 0,
      itemName: 'Mode 1',
      containerID: 3,
      containerName: 'list',
    });
  });

  it('handles scroll_up, scroll_down, and audioEvent cleanly', () => {
    assert.equal(
      normalizeEvenHubEvent({
        textEvent: new Text_ItemEvent({ eventType: OsEventTypeList.SCROLL_TOP_EVENT }),
      }).kind,
      'scroll_up',
    );
    assert.equal(
      normalizeEvenHubEvent({
        textEvent: new Text_ItemEvent({ eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT }),
      }).kind,
      'scroll_down',
    );

    const audio = normalizeEvenHubEvent({
      audioEvent: new AudioEvent({
        audioPcm: new Uint8Array([1, 2, 3, 4]),
        source: AudioInputSource.Phone,
        speakerRole: AudioSpeakerRole.Other,
      }),
    });
    assert.equal(audio.kind, 'audio');
    if (audio.kind === 'audio') {
      assert.equal(audio.pcm.byteLength, 4);
      assert.equal(audio.source, AudioInputSource.Phone);
    }
  });
});
