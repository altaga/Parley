import type { ServerConfig } from '../config.js';
import {
  buildFewShot,
  buildSystemPrompt,
  LANG_NAMES,
  type ConversationTurn,
  type SessionConfig,
} from '../domain/protocol.js';
import { safeFetch } from '../lib/safeFetch.js';

export interface CoachStreamCallbacks {
  onGloss: (gloss: string) => void;
  onSuggestion: (index: 1 | 2 | 3, text: string) => void;
  onConferenceDelta: (translated: string, keyTerms?: string) => void;
  onBridgeAlert: (note: string, suggestions: string[]) => void;
  onFirstToken?: () => void;
}

export interface TakeawaysResult {
  bullets: string[];
  questions: string[];
}

export interface CoachProvider {
  readonly providerName: string;
  streamTurn(
    utterance: string,
    history: ReadonlyArray<ConversationTurn>,
    config: SessionConfig,
    callbacks: CoachStreamCallbacks,
    signal: AbortSignal,
  ): Promise<void>;
  generateTakeaways(
    history: ReadonlyArray<ConversationTurn>,
    config: SessionConfig,
    signal: AbortSignal,
  ): Promise<TakeawaysResult>;
}

export class CoachNotConfiguredError extends Error {
  readonly code = 'LLM_NOT_CONFIGURED';
  constructor(message = 'MINIMAX_API_KEY is not configured on the server.') {
    super(message);
    this.name = 'CoachNotConfiguredError';
  }
}

/** Strips `<think>...</think>` blocks from complete LLM text responses. */
export function stripThinking(content: string | null | undefined): string {
  if (!content) return '';
  return content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

/**
 * Stateful streaming filter that removes `<think>...</think>` blocks even when
 * opening or closing tags are split across SSE chunks.
 */
export function createThinkStreamFilter(): {
  push: (chunk: string) => string;
  flush: () => string;
} {
  let inThink = false;
  let buffer = '';
  const OPEN_TAG = '<think>';
  const CLOSE_TAG = '</think>';

  function push(chunk: string): string {
    buffer += chunk;
    let out = '';

    while (buffer.length > 0) {
      if (inThink) {
        const closeIdx = buffer.toLowerCase().indexOf(CLOSE_TAG);
        if (closeIdx !== -1) {
          buffer = buffer.slice(closeIdx + CLOSE_TAG.length);
          inThink = false;
          continue;
        }
        if (buffer.length > CLOSE_TAG.length) {
          buffer = buffer.slice(buffer.length - CLOSE_TAG.length);
        }
        break;
      }

      const openIdx = buffer.toLowerCase().indexOf(OPEN_TAG);
      if (openIdx !== -1) {
        out += buffer.slice(0, openIdx);
        buffer = buffer.slice(openIdx + OPEN_TAG.length);
        inThink = true;
        continue;
      }

      let holdLen = 0;
      const lower = buffer.toLowerCase();
      for (let k = Math.min(OPEN_TAG.length - 1, buffer.length); k >= 1; k -= 1) {
        if (OPEN_TAG.startsWith(lower.slice(buffer.length - k))) {
          holdLen = k;
          break;
        }
      }
      out += buffer.slice(0, buffer.length - holdLen);
      buffer = buffer.slice(buffer.length - holdLen);
      break;
    }

    return out;
  }

  function flush(): string {
    if (inThink) {
      buffer = '';
      return '';
    }
    const rest = buffer;
    buffer = '';
    return rest;
  }

  return { push, flush };
}

/**
 * Selects MiniMax request parameters per model so `MiniMax-M3` disables
 * hidden reasoning tokens while adaptive models stay capped at low effort.
 */
export function buildMiniMaxRequestOptions(model: string): {
  reasoning: Record<string, unknown>;
  anthropicReasoning: Record<string, unknown>;
  streamMaxTokens: number;
  takeawaysMaxTokens: number;
} {
  if (/^minimax-m3$/i.test(model.trim())) {
    return {
      reasoning: { thinking: { type: 'disabled' } },
      anthropicReasoning: { thinking: { type: 'disabled' } },
      streamMaxTokens: 180,
      takeawaysMaxTokens: 240,
    };
  }
  return {
    reasoning: { reasoning_effort: 'low' },
    anthropicReasoning: { output_config: { effort: 'low' } },
    streamMaxTokens: 700,
    takeawaysMaxTokens: 600,
  };
}

const FOREIGN_SCRIPTS = /[\u0400-\u04ff\u0900-\u097f\u0e00-\u0e7f\uac00-\ud7af\u0600-\u06ff]/;
const SIMPLIFIED_ONLY =
  /[买吗还颜确销为这个们说对时长发东过现经开关么问请观业动电门见头书车马鸟鱼龙爱觉实态认识啊吧呢哦呀嘛很样让谁]/;
const CHINESE_WORDS = /(就是|那就|自己的|的工作|怎么|什么|没有|可以的|的话)/;
const DECORATIVE_SYMBOLS = /[*ωΩ∀▽ε＾°ᴗ◕✧♡♪~]/;

/** All kanji in JIS X 0208 (Japanese kanji whitelist derived from EUC-JP). */
const JIS_KANJI: ReadonlySet<string> = (() => {
  const set = new Set<string>();
  try {
    const decoder = new TextDecoder('euc-jp');
    for (let lead = 0xb0; lead <= 0xf4; lead += 1) {
      for (let trail = 0xa1; trail <= 0xfe; trail += 1) {
        const ch = decoder.decode(Uint8Array.of(lead, trail));
        if (ch.length === 1 && /[\u4e00-\u9fff]/.test(ch)) set.add(ch);
      }
    }
  } catch {
    set.clear();
  }
  return set;
})();

/**
 * Guards against model language leakage (Chinese, Cyrillic, Devanagari, decorative kaomoji,
 * or stray CJK in non-Japanese target text).
 */
export function isCleanTargetText(text: string, targetLang: SessionConfig['targetLang']): boolean {
  if (FOREIGN_SCRIPTS.test(text)) return false;
  if (targetLang === 'ja') {
    if (/[(（][^)）]*[A-Za-z][^)）]*[)）]/.test(text)) return false;
    const core = text.replace(/[(（][^)）]*[)）]/g, ' ');
    if (SIMPLIFIED_ONLY.test(core) || DECORATIVE_SYMBOLS.test(core) || CHINESE_WORDS.test(core)) return false;
    if (/[^\u3040-\u30ff\u4e00-\u9fff\u3000-\u303f！？～…\s0-9A-Za-z.!?'%\-]/.test(core)) return false;
    if (/[A-Za-z]/.test(core.replace(/\b(AI|OK|PC|HUD|ms|G2)\b/g, ''))) return false;
    if (/[:：]/.test(core) || /^\s*(なし|無し)[。.]?\s*$/.test(core)) return false;
    const han = core.match(/[\u4e00-\u9fff]/g) ?? [];
    if (JIS_KANJI.size > 1000 && han.some((c) => !JIS_KANJI.has(c))) return false;
    const kana = (core.match(/[\u3040-\u30ff]/g) ?? []).length;
    if (han.length >= 4 && kana / (kana + han.length) < 0.3) return false;
    return kana + han.length > 0;
  }
  return !/[\u3040-\u30ff\u4e00-\u9fff]/.test(text);
}

const HEDGE_COPIES = 3;

function mergeSameRole(
  messages: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const out: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const m of messages) {
    const last = out.at(-1);
    if (last && last.role === m.role) last.content = `${last.content}\n${m.content}`;
    else out.push({ ...m });
  }
  if (out[0]?.role === 'assistant') out.unshift({ role: 'user', content: '(conversation start)' });
  return out;
}

export function parseCoachLine(
  rawLine: string,
  config: SessionConfig,
  callbacks: CoachStreamCallbacks,
  bridgeState: { status: 'unknown' | 'clear' | 'assist'; note: string; suggestions: string[] },
): void {
  const line = rawLine.trim();
  if (!line) return;

  if (config.mode === 'conference') {
    if (/^TR:/i.test(line)) {
      const translated = line.replace(/^TR:\s*/i, '').trim();
      if (translated && isCleanTargetText(translated, config.nativeLang)) callbacks.onConferenceDelta(translated);
      return;
    }
    if (/^TERM:/i.test(line)) {
      const term = line.replace(/^TERM:\s*/i, '').trim();
      if (term && !/^(none|ninguno|ninguna|keine|aucun|aucune|なし|無し|-|—)\.?$/i.test(term)) {
        callbacks.onConferenceDelta('', term);
      }
      return;
    }
  }

  if (config.mode === 'bridge') {
    if (/^STATUS:\s*clear/i.test(line)) {
      bridgeState.status = 'clear';
      return;
    }
    if (/^STATUS:\s*assist/i.test(line)) {
      bridgeState.status = 'assist';
      return;
    }
    if (/^NOTE:/i.test(line)) {
      bridgeState.status = 'assist';
      bridgeState.note = line.replace(/^NOTE:\s*/i, '').trim();
      return;
    }
  }

  if (/^GLOSS:/i.test(line)) {
    const gloss = line.replace(/^GLOSS:\s*/i, '').trim();
    if (gloss && gloss.toLowerCase() !== 'none' && isCleanTargetText(gloss, config.nativeLang)) {
      callbacks.onGloss(gloss);
    }
    return;
  }

  const numbered = /^([123])[:.)]\s*(.+)$/.exec(line);
  if (numbered) {
    const idx = Number(numbered[1]) as 1 | 2 | 3;
    const text = numbered[2].trim();
    if (!isCleanTargetText(text, config.targetLang)) return;
    if (config.mode === 'bridge') {
      bridgeState.status = 'assist';
      bridgeState.suggestions.push(text);
    } else if (text) {
      callbacks.onSuggestion(idx, text);
    }
  }
}

/** Fail-closed coach provider when `MINIMAX_API_KEY` is missing. */
export class UnconfiguredCoachProvider implements CoachProvider {
  readonly providerName = 'unconfigured';

  async streamTurn(): Promise<void> {
    throw new CoachNotConfiguredError();
  }

  async generateTakeaways(): Promise<TakeawaysResult> {
    throw new CoachNotConfiguredError();
  }
}

/**
 * Real MiniMax-M3 streaming coach via Anthropic-compatible SSE (`/anthropic/v1/messages`).
 * Disables thinking on `MiniMax-M3` for sub-second first-token delivery and runs
 * 3-stream hedging on Japanese suggestions to keep phrasing clean.
 */
export class MiniMaxCoachProvider implements CoachProvider {
  readonly providerName = 'minimax';
  private readonly anthropicUrl: string;
  private readonly model: string;
  private readonly apiKey: string;

  constructor(private readonly config: ServerConfig) {
    this.apiKey = config.getProviderSecret('minimax');
    this.model = config.minimaxModel;
    this.anthropicUrl = `${new URL(config.minimaxBaseUrl).origin}/anthropic/v1/messages`;
  }

  async streamTurn(
    utterance: string,
    history: ReadonlyArray<ConversationTurn>,
    sessionConfig: SessionConfig,
    callbacks: CoachStreamCallbacks,
    signal: AbortSignal,
  ): Promise<void> {
    if (!this.apiKey) throw new CoachNotConfiguredError();

    const hedge =
      sessionConfig.targetLang === 'ja' &&
      (sessionConfig.mode === 'conversation' || sessionConfig.mode === 'presenter');
    if (!hedge) {
      return this.streamOnce(utterance, history, sessionConfig, callbacks, signal);
    }

    const seen = { first: false, gloss: false, slots: new Set<number>() };
    const merged: CoachStreamCallbacks = {
      onFirstToken: () => {
        if (!seen.first) {
          seen.first = true;
          callbacks.onFirstToken?.();
        }
      },
      onGloss: (gloss) => {
        if (!seen.gloss) {
          seen.gloss = true;
          callbacks.onGloss(gloss);
        }
      },
      onSuggestion: (index, text) => {
        if (!seen.slots.has(index)) {
          seen.slots.add(index);
          callbacks.onSuggestion(index, text);
        }
      },
      onConferenceDelta: callbacks.onConferenceDelta,
      onBridgeAlert: callbacks.onBridgeAlert,
    };

    const results = await Promise.allSettled(
      Array.from({ length: HEDGE_COPIES }, () => this.streamOnce(utterance, history, sessionConfig, merged, signal)),
    );
    if (results.every((r) => r.status === 'rejected')) {
      throw (results[0] as PromiseRejectedResult).reason;
    }
  }

  private async streamOnce(
    utterance: string,
    history: ReadonlyArray<ConversationTurn>,
    sessionConfig: SessionConfig,
    callbacks: CoachStreamCallbacks,
    signal: AbortSignal,
  ): Promise<void> {
    const recentHistory = history.slice(-6).map((t) => ({
      role: (t.speaker === 'self' ? 'assistant' : 'user') as 'assistant' | 'user',
      content: t.text,
    }));
    const opts = buildMiniMaxRequestOptions(this.model);
    const chat = [...buildFewShot(sessionConfig), ...recentHistory, { role: 'user' as const, content: utterance }];

    const response = await safeFetch(this.anthropicUrl, {
      method: 'POST',
      allowedHosts: this.config.upstreamAllowedHosts,
      timeoutMs: 15_000,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        stream: true,
        temperature: 0.2,
        max_tokens: opts.streamMaxTokens,
        system: buildSystemPrompt(sessionConfig),
        messages: mergeSameRole(chat),
        ...opts.anthropicReasoning,
      }),
    });

    if (!response.ok || !response.body) {
      throw new Error(`MiniMax stream failed (${response.status})`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const thinkFilter = createThinkStreamFilter();
    let sseBuffer = '';
    let lineBuffer = '';
    let sawFirstToken = false;
    const bridgeState: { status: 'unknown' | 'clear' | 'assist'; note: string; suggestions: string[] } = {
      status: 'unknown',
      note: '',
      suggestions: [],
    };

    const abortHandler = () => {
      void reader.cancel().catch(() => undefined);
    };
    signal.addEventListener('abort', abortHandler, { once: true });

    try {
      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;

        sseBuffer += decoder.decode(value, { stream: true });
        const events = sseBuffer.split(/\r?\n/);
        sseBuffer = events.pop() ?? '';

        for (const rawEvent of events) {
          const trimmed = rawEvent.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;

          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string } }>;
              type?: string;
              delta?: { type?: string; text?: string };
            };
            const rawDelta =
              parsed.choices?.[0]?.delta?.content ??
              (parsed.type === 'content_block_delta' && parsed.delta?.type === 'text_delta' ? parsed.delta.text : '') ??
              '';
            if (!rawDelta) continue;

            const visibleDelta = thinkFilter.push(rawDelta);
            if (!visibleDelta) continue;

            if (!sawFirstToken) {
              sawFirstToken = true;
              callbacks.onFirstToken?.();
            }

            lineBuffer += visibleDelta;
            const lines = lineBuffer.split(/\r?\n/);
            lineBuffer = lines.pop() ?? '';
            for (const completeLine of lines) {
              parseCoachLine(completeLine, sessionConfig, callbacks, bridgeState);
            }
          } catch {
            // Skip malformed SSE JSON frame.
          }
        }
      }

      if (!signal.aborted) {
        const tail = thinkFilter.flush();
        if (tail) {
          if (!sawFirstToken) {
            sawFirstToken = true;
            callbacks.onFirstToken?.();
          }
          lineBuffer += tail;
        }

        for (const rem of lineBuffer.split(/\r?\n/)) {
          if (rem.trim()) {
            parseCoachLine(rem, sessionConfig, callbacks, bridgeState);
          }
        }

        if (sessionConfig.mode === 'bridge' && bridgeState.status === 'assist') {
          callbacks.onBridgeAlert(
            bridgeState.note || 'Nuance or idiom detected',
            bridgeState.suggestions.slice(0, 2),
          );
        }
      }
    } finally {
      signal.removeEventListener('abort', abortHandler);
    }
  }

  async generateTakeaways(
    history: ReadonlyArray<ConversationTurn>,
    sessionConfig: SessionConfig,
    _signal: AbortSignal,
  ): Promise<TakeawaysResult> {
    if (!this.apiKey) throw new CoachNotConfiguredError();

    const joined = history
      .slice(-12)
      .map((t) => t.text)
      .join(' ')
      .trim();
    if (!joined) {
      throw new Error('No conference transcript captured yet to summarize.');
    }

    const opts = buildMiniMaxRequestOptions(this.model);
    const systemPrompt =
      `The talk is in ${LANG_NAMES[sessionConfig.targetLang]}; the listener's native language is ${LANG_NAMES[sessionConfig.nativeLang]}. ` +
      `Summarize it in 2 crisp bullet lines written in ${LANG_NAMES[sessionConfig.nativeLang]} (prefix B:) and write 2 smart audience Q&A ` +
      `questions the listener can ask the speaker in ${LANG_NAMES[sessionConfig.targetLang]} (prefix Q:). ` +
      `Each line must be under 64 characters. No markdown, no other language.`;

    const response = await safeFetch(this.anthropicUrl, {
      method: 'POST',
      allowedHosts: this.config.upstreamAllowedHosts,
      timeoutMs: 15_000,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        stream: false,
        temperature: 0.25,
        max_tokens: opts.takeawaysMaxTokens,
        system: systemPrompt,
        messages: [
          {
            role: 'user',
            content: `Talk transcript:\n${joined}\n\nReminder: B: lines in ${LANG_NAMES[sessionConfig.nativeLang]}, Q: lines in ${LANG_NAMES[sessionConfig.targetLang]}.`,
          },
        ],
        ...opts.anthropicReasoning,
      }),
    });

    if (!response.ok) {
      throw new Error(`Takeaways generation failed (${response.status})`);
    }

    const data = (await response.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawText =
      data.content
        ?.filter((block) => block.type === 'text' && typeof block.text === 'string')
        .map((block) => block.text)
        .join('\n') ??
      data.choices?.[0]?.message?.content ??
      '';
    const content = stripThinking(rawText);

    const bullets: string[] = [];
    const questions: string[] = [];
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (/^B:/i.test(trimmed)) {
        const bullet = trimmed.replace(/^B:\s*/i, '').trim();
        if (bullet && isCleanTargetText(bullet, sessionConfig.nativeLang)) bullets.push(bullet);
      }
      if (/^Q:/i.test(trimmed)) {
        const question = trimmed.replace(/^Q:\s*/i, '').trim();
        if (question && isCleanTargetText(question, sessionConfig.targetLang)) questions.push(question);
      }
    }

    if (bullets.length === 0 && questions.length === 0) {
      throw new Error('Model returned no clean takeaway bullets or questions.');
    }

    return { bullets, questions };
  }
}

export function createCoachProvider(config: ServerConfig): CoachProvider {
  if (config.llmProvider === 'minimax' && config.getProviderSecret('minimax')) {
    return new MiniMaxCoachProvider(config);
  }
  return new UnconfiguredCoachProvider();
}
