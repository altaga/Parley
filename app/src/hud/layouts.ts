import { TextContainerProperty } from '@evenrealities/even_hub_sdk';
import {
  LEVELS,
  MODES,
  SCENARIOS,
  type AppMode,
  type CefrLevel,
  type LangCode,
  type MicSource,
  type PlacementQuestion,
  type PlacementResult,
  type ScenarioId,
} from '../domain/catalog';
import type { G2PageLayout } from '../g2/bridge';
import { G2_DISPLAY_WIDTH } from '../g2/constants';
import { fitMultiline, fitSingleLine } from '../g2/textFit';

export type HudScreen =
  | 'hub'
  | 'scenarios'
  | 'placement'
  | 'conversation'
  | 'conference'
  | 'presenter'
  | 'bridge';

export interface HubMenuItem {
  id: string;
  label: string;
}

export interface HudRenderState {
  screen: HudScreen;
  mode: AppMode;
  scenario: ScenarioId;
  level: CefrLevel;
  nativeLang: LangCode;
  targetLang: LangCode;
  micSource: MicSource;
  micActive: boolean;
  phoneticAid: boolean;
  replyStyle: 'words' | 'phrases';
  hubCursor: number;
  scenarioCursor: number;
  convCursor: number;
  incomingText: string;
  incomingGloss: string;
  suggestions: [string, string, string];
  savedToast: string;
  conferenceView: 'live' | 'takeaways';
  conferenceLines: string[];
  conferenceTerms: string;
  takeawayBullets: string[];
  takeawayQuestions: string[];
  conferenceScrollOffset: number;
  presenterCues: string[];
  activeCueIndex: number;
  presenterQuestionGloss: string;
  presenterBridgeReplies: string[];
  bridgeNote: string;
  bridgeReplies: string[];
  placementQuestions: ReadonlyArray<PlacementQuestion>;
  placementIndex: number;
  placementCursor: number;
  placementResult: PlacementResult | null;
  lastLatencyMs: number | null;
}

const HEADER_W = G2_DISPLAY_WIDTH;
const HEADER_H = 32;
const BODY_Y = 34;
const BODY_FULL_H = 220;
const FOOTER_Y = 256;
const FOOTER_H = 32;

function headerContainer(content: string, brightness = 2): TextContainerProperty {
  return new TextContainerProperty({
    xPosition: 0,
    yPosition: 0,
    width: HEADER_W,
    height: HEADER_H,
    borderWidth: 0,
    borderColor: 0,
    paddingLength: 2,
    containerID: 1,
    containerName: 'hdr',
    content: fitSingleLine(content, HEADER_W, 2) || ' ',
    isEventCapture: 0,
    textColor: brightness,
  });
}

function footerContainer(content: string): TextContainerProperty {
  return new TextContainerProperty({
    xPosition: 0,
    yPosition: FOOTER_Y,
    width: HEADER_W,
    height: FOOTER_H,
    borderWidth: 0,
    borderColor: 0,
    paddingLength: 2,
    containerID: 4,
    containerName: 'ftr',
    content: fitSingleLine(content, HEADER_W, 2) || ' ',
    isEventCapture: 0,
    textColor: 1,
  });
}

function renderWindowedMenu(
  items: ReadonlyArray<string>,
  cursor: number,
  windowSize: number,
  maxWidth: number,
  inset: number,
): string {
  if (items.length === 0) return ' ';
  const safeCursor = Math.max(0, Math.min(items.length - 1, cursor));
  let start = 0;
  if (items.length > windowSize && safeCursor >= windowSize) {
    start = Math.min(items.length - windowSize, safeCursor - windowSize + 1);
  }
  const end = Math.min(items.length, start + windowSize);
  const lines: string[] = [];
  for (let i = start; i < end; i += 1) {
    const prefix = i === safeCursor ? '> ' : '  ';
    lines.push(fitSingleLine(`${prefix}${items[i]}`, maxWidth, inset));
  }
  return lines.join('\n') || ' ';
}

export function getHubMenuItems(state: HudRenderState): HubMenuItem[] {
  const scenarioMeta = SCENARIOS.find((s) => s.id === state.scenario);
  return [
    { id: 'mode:conversation', label: `Mode 1: ${MODES[0].label}` },
    { id: 'mode:conference', label: `Mode 2: ${MODES[1].label}` },
    { id: 'mode:presenter', label: `Mode 3: ${MODES[2].label}` },
    { id: 'mode:bridge', label: `Mode 4: ${MODES[3].label}` },
    { id: 'action:scenarios', label: `Scenario: ${scenarioMeta?.label ?? state.scenario}` },
    { id: 'action:level', label: `Level: ${state.level} (tap to cycle)` },
    { id: 'action:placement', label: 'Level Test: 10-Question Calibration' },
    { id: 'action:mic', label: `Mic: ${state.micSource.toUpperCase()} (tap to toggle)` },
    { id: 'action:lang', label: `Lang: ${state.nativeLang.toUpperCase()} -> ${state.targetLang.toUpperCase()}` },
    { id: 'action:telegram_sync', label: 'Telegram: Sync Cues & Context' },
    { id: 'action:telegram_briefing', label: 'Telegram: Send Session Briefing' },
  ];
}

export function buildHudLayout(state: HudRenderState): { screenKey: string; layout: G2PageLayout } {
  const micBadge = state.micActive ? 'MIC ON' : 'READY';
  const langTag = `${state.nativeLang.toUpperCase()}->${state.targetLang.toUpperCase()}`;
  const scenarioShort = SCENARIOS.find((s) => s.id === state.scenario)?.shortLabel ?? 'CUSTOM';

  switch (state.screen) {
    case 'hub': {
      const items = getHubMenuItems(state).map((m) => m.label);
      const bodyText = renderWindowedMenu(items, state.hubCursor, 7, HEADER_W, 5);
      const footer = state.savedToast || 'Up/Down move · Tap open/cycle · 2x-tap exit';
      return {
        screenKey: 'hub',
        layout: {
          textObject: [
            headerContainer(`PARLEY · ${state.level} · ${scenarioShort} · ${langTag}`, 3),
            new TextContainerProperty({
              xPosition: 0,
              yPosition: BODY_Y,
              width: HEADER_W,
              height: BODY_FULL_H,
              borderWidth: 1,
              borderColor: 5,
              borderRadius: 4,
              paddingLength: 4,
              containerID: 2,
              containerName: 'hub_menu',
              content: bodyText,
              isEventCapture: 1,
              textColor: 4,
            }),
            footerContainer(footer),
          ],
        },
      };
    }

    case 'scenarios': {
      const labels = SCENARIOS.map((s) => `${s.shortLabel} - ${s.label}`);
      const bodyText = renderWindowedMenu(labels, state.scenarioCursor, 7, HEADER_W, 5);
      return {
        screenKey: 'scenarios',
        layout: {
          textObject: [
            headerContainer(`PARLEY SCENARIO PICKER (Current: ${scenarioShort})`, 3),
            new TextContainerProperty({
              xPosition: 0,
              yPosition: BODY_Y,
              width: HEADER_W,
              height: BODY_FULL_H,
              borderWidth: 1,
              borderColor: 5,
              borderRadius: 4,
              paddingLength: 4,
              containerID: 2,
              containerName: 'scen_list',
              content: bodyText,
              isEventCapture: 1,
              textColor: 4,
            }),
            footerContainer('Up/Down browse · Tap apply scenario · 2x-tap back'),
          ],
        },
      };
    }

    case 'placement': {
      if (state.placementResult) {
        const res = state.placementResult;
        const levelDesc = LEVELS.find((l) => l.id === res.level)?.summary ?? '';
        const body = fitMultiline(
          `Calibrated Level: ${res.level} (${res.score}/${res.total})\n${levelDesc}\n\n> Tap to apply ${res.level} and return to Hub`,
          HEADER_W,
          BODY_FULL_H,
          7,
          false,
        );
        return {
          screenKey: 'placement',
          layout: {
            textObject: [
              headerContainer(`PARLEY LEVEL TEST · ${res.level}`, 3),
              new TextContainerProperty({
                xPosition: 0,
                yPosition: BODY_Y,
                width: HEADER_W,
                height: 80,
                borderWidth: 0,
                borderColor: 0,
                paddingLength: 4,
                containerID: 2,
                containerName: 'quiz_q',
                content: 'Calibration finished. You can adjust level anytime.',
                isEventCapture: 0,
                textColor: 3,
              }),
              new TextContainerProperty({
                xPosition: 0,
                yPosition: 116,
                width: HEADER_W,
                height: 138,
                borderWidth: 1,
                borderColor: 5,
                borderRadius: 4,
                paddingLength: 4,
                containerID: 3,
                containerName: 'quiz_opts',
                content: body,
                isEventCapture: 1,
                textColor: 4,
              }),
              footerContainer('Tap apply & return · 2x-tap back'),
            ],
          },
        };
      }

      const q = state.placementQuestions[state.placementIndex];
      const qNum = state.placementIndex + 1;
      const total = state.placementQuestions.length || 10;
      const filled = Math.round((qNum / total) * 10);
      const bar = '━'.repeat(filled) + '─'.repeat(Math.max(0, 10 - filled));
      const promptText = q
        ? fitMultiline(`Q${qNum}/${total} [${q.tier}]: ${q.prompt}`, HEADER_W, 80, 5, false)
        : 'Loading test…';
      const optText = q ? renderWindowedMenu(q.options, state.placementCursor, 4, HEADER_W, 5) : ' ';

      return {
        screenKey: 'placement',
        layout: {
          textObject: [
            headerContainer(`LEVEL TEST ${qNum}/${total} ${bar} (${state.targetLang.toUpperCase()})`, 2),
            new TextContainerProperty({
              xPosition: 0,
              yPosition: BODY_Y,
              width: HEADER_W,
              height: 80,
              borderWidth: 1,
              borderColor: 4,
              borderRadius: 4,
              paddingLength: 4,
              containerID: 2,
              containerName: 'quiz_q',
              content: promptText,
              isEventCapture: 0,
              textColor: 3,
            }),
            new TextContainerProperty({
              xPosition: 0,
              yPosition: 116,
              width: HEADER_W,
              height: 138,
              borderWidth: 1,
              borderColor: 6,
              borderRadius: 4,
              paddingLength: 4,
              containerID: 3,
              containerName: 'quiz_opts',
              content: optText,
              isEventCapture: 1,
              textColor: 4,
            }),
            footerContainer('Up/Down choose · Tap confirm · 2x-tap cancel'),
          ],
        },
      };
    }

    case 'conversation': {
      const latText = state.lastLatencyMs !== null ? ` · ${state.lastLatencyMs}ms` : '';
      const styleTag = state.replyStyle === 'words' ? 'WORDS' : 'PHRASES';
      const header = `PARLEY CONV · ${scenarioShort} · ${styleTag} | ${state.micSource.toUpperCase()} ${micBadge}${latText}`;
      const partnerLine = fitSingleLine(
        state.incomingText ? `Other: ${state.incomingText}` : 'Listening for live conversation…',
        HEADER_W,
        5,
      );
      const glossLine = fitSingleLine(
        state.incomingGloss ? `Gloss: ${state.incomingGloss}` : 'Tap a reply to save to Phrasebook.',
        HEADER_W,
        5,
      );
      const contextBody = `${partnerLine}\n${glossLine}`;
      const empty1 =
        state.replyStyle === 'words' ? 'cue, cue, cue — expand aloud…' : 'Listening for natural reply…';
      const empty2 =
        state.replyStyle === 'words' ? 'other angle: cue, cue, cue…' : 'Waiting for next clause…';

      const choiceItems = [
        `1. ${state.suggestions[0] || empty1}`,
        `2. ${state.suggestions[1] || empty2}`,
        `3. ${state.suggestions[2] || 'Speak or enter a phrase in Companion.'}`,
        'Refresh / New phrasing angle',
        'Send Session Briefing to Telegram',
      ];
      const suggestionsBody = renderWindowedMenu(choiceItems, state.convCursor, 4, HEADER_W, 5);
      const footer = state.savedToast || 'Up/Down pick · Tap save/refresh/TG · 2x-tap hub';

      return {
        screenKey: 'conversation',
        layout: {
          textObject: [
            headerContainer(header, 2),
            new TextContainerProperty({
              xPosition: 0,
              yPosition: 33,
              width: HEADER_W,
              height: 76,
              borderWidth: 1,
              borderColor: 4,
              borderRadius: 4,
              paddingLength: 4,
              containerID: 2,
              containerName: 'conv_ctx',
              content: contextBody,
              isEventCapture: 0,
              textColor: 3,
            }),
            new TextContainerProperty({
              xPosition: 0,
              yPosition: 111,
              width: HEADER_W,
              height: 144,
              borderWidth: 1,
              borderColor: 6,
              borderRadius: 4,
              paddingLength: 4,
              containerID: 3,
              containerName: 'conv_rep',
              content: suggestionsBody,
              isEventCapture: 1,
              textColor: 4,
            }),
            footerContainer(footer),
          ],
        },
      };
    }

    case 'conference': {
      const latText = state.lastLatencyMs !== null ? ` · ${state.lastLatencyMs}ms` : '';
      const viewLabel = state.conferenceView === 'live' ? 'LIVE' : 'TAKEAWAYS';
      const header = `PARLEY CONF · ${scenarioShort} · ${viewLabel} | ${state.micSource.toUpperCase()} ${micBadge} · ${langTag}${latText}`;

      let body = '';
      if (state.conferenceView === 'live') {
        const end = state.conferenceLines.length - state.conferenceScrollOffset;
        const visible = state.conferenceLines.slice(Math.max(0, end - 5), Math.max(0, end));
        const joined = visible.length
          ? visible.join('\n')
          : 'Waiting for speaker audio in hall…\nKeep eyes on the slides.';
        const termsLine = state.conferenceTerms ? `\n[Terms: ${state.conferenceTerms}]` : '';
        body = fitMultiline(`${joined}${termsLine}`, HEADER_W, BODY_FULL_H, 7, true);
      } else {
        const bullets = state.takeawayBullets.map((b) => `- ${b}`).join('\n');
        const questions = state.takeawayQuestions.map((q) => `Q: ${q}`).join('\n');
        const combined = [bullets, questions].filter(Boolean).join('\n') || 'Gathering key takeaways…';
        body = fitMultiline(combined, HEADER_W, BODY_FULL_H, 7, false);
      }

      const footer =
        state.savedToast ||
        (state.conferenceView === 'live'
          ? 'Tap Takeaways & Q&A · Up/Down scroll · 2x-tap hub'
          : 'Up/Down Send to Telegram · Tap Live · 2x-tap hub');

      return {
        screenKey: 'conference',
        layout: {
          textObject: [
            headerContainer(header, 2),
            new TextContainerProperty({
              xPosition: 0,
              yPosition: BODY_Y,
              width: HEADER_W,
              height: BODY_FULL_H,
              borderWidth: 1,
              borderColor: 5,
              borderRadius: 4,
              paddingLength: 6,
              containerID: 2,
              containerName: 'conf_feed',
              content: body,
              isEventCapture: 1,
              textColor: 4,
            }),
            footerContainer(footer),
          ],
        },
      };
    }

    case 'presenter': {
      const totalCues = Math.max(1, state.presenterCues.length);
      const cueIdx = Math.max(0, Math.min(totalCues - 1, state.activeCueIndex));
      const currentCue = state.presenterCues[cueIdx] ?? 'Open Q&A';
      const nextCue = state.presenterCues[cueIdx + 1];
      const header = `PARLEY PRESENTER · CUE ${cueIdx + 1}/${totalCues} | ${state.micSource.toUpperCase()} ${micBadge} · ${state.targetLang.toUpperCase()}`;

      const cueText = fitMultiline(
        nextCue ? `NOW: ${currentCue}\nNEXT: ${nextCue}` : `NOW: ${currentCue}\n(Final cue)`,
        HEADER_W,
        106,
        7,
        false,
      );

      const qaLines = [
        state.presenterQuestionGloss ? `Q: ${state.presenterQuestionGloss}` : 'Q&A Bridge ready (tap for rescue)',
        ...state.presenterBridgeReplies.map((r, i) => `${i + 1}. ${r}`),
      ].join('\n');
      const qaText = fitMultiline(qaLines, HEADER_W, 112, 6, false);

      return {
        screenKey: 'presenter',
        layout: {
          textObject: [
            headerContainer(header, 2),
            new TextContainerProperty({
              xPosition: 0,
              yPosition: BODY_Y,
              width: HEADER_W,
              height: 106,
              borderWidth: 1,
              borderColor: 6,
              borderRadius: 4,
              paddingLength: 6,
              containerID: 2,
              containerName: 'pres_cue',
              content: cueText,
              isEventCapture: 1,
              textColor: 4,
            }),
            new TextContainerProperty({
              xPosition: 0,
              yPosition: 142,
              width: HEADER_W,
              height: 112,
              borderWidth: 1,
              borderColor: 4,
              borderRadius: 4,
              paddingLength: 5,
              containerID: 3,
              containerName: 'pres_qa',
              content: qaText,
              isEventCapture: 0,
              textColor: 3,
            }),
            footerContainer(state.savedToast || 'Up/Down cue · Tap Q&A bridge · 2x-tap hub'),
          ],
        },
      };
    }

    case 'bridge': {
      const header = `PARLEY COACH · ${scenarioShort} · ${state.level} | ${micBadge}`;
      const content = state.bridgeNote
        ? fitMultiline(
            [
              `TR: ${state.bridgeNote}`,
              ...state.bridgeReplies.map((r, i) => `Tip ${i + 1}: ${r}`),
            ].join('\n'),
            HEADER_W,
            BODY_FULL_H,
            8,
            false,
          )
        : 'Classroom listen — translates speech\nand explains rare terms in your language.';

      return {
        screenKey: 'bridge',
        layout: {
          textObject: [
            headerContainer(header, 1),
            new TextContainerProperty({
              xPosition: 0,
              yPosition: BODY_Y,
              width: HEADER_W,
              height: BODY_FULL_H,
              borderWidth: state.bridgeNote ? 1 : 0,
              borderColor: 4,
              borderRadius: 4,
              paddingLength: 8,
              containerID: 2,
              containerName: 'bridge_body',
              content,
              isEventCapture: 1,
              textColor: state.bridgeNote ? 4 : 2,
            }),
            footerContainer(state.savedToast || 'Tap refresh · Up Send TG · Down clear · 2x-tap hub'),
          ],
        },
      };
    }
  }
}
