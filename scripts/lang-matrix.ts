/**
 * Live language-flow matrix for Parley Live Chat.
 *
 * Generates short / medium / long partner speech via edge-tts, runs real Deepgram
 * Nova-3 STT, then real MiniMax coach (words + phrases). Fail-closed if keys missing.
 *
 * Usage (from repo root):
 *   npx --prefix server tsx ../scripts/lang-matrix.ts
 *   npm run test:lang-matrix
 *
 * Env: loads server/.env (DEEPGRAM_API_KEY, MINIMAX_API_KEY).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../server/src/config.js';
import {
  DEFAULT_SESSION_CONFIG,
  type LangCode,
  type ReplyStyle,
  type SessionConfig,
} from '../server/src/domain/protocol.js';
import { MiniMaxCoachProvider } from '../server/src/providers/coach.js';
import { transcribeAudioBuffer } from '../server/src/providers/stt.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'artifacts', 'lang-matrix');
const REPORT_PATH = path.join(OUT_DIR, 'report.json');

function loadEnvFile(filePath: string): void {
  if (!existsSync(filePath)) return;
  for (const raw of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadEnvFile(path.join(ROOT, 'server', '.env'));

type Size = 'short' | 'medium' | 'long';

interface ScriptSpec {
  lang: LangCode;
  size: Size;
  targetSeconds: number;
  voice: string;
  text: string;
}

interface CaseSpec {
  id: string;
  script: ScriptSpec;
  replyStyle: ReplyStyle;
  nativeLang: LangCode;
}

interface CaseResult {
  id: string;
  lang: LangCode;
  size: Size;
  replyStyle: ReplyStyle;
  ok: boolean;
  sttChars: number;
  sttPreview: string;
  gloss: string;
  suggestions: string[];
  firstTokenMs: number;
  totalMs: number;
  errors: string[];
}

const VOICES: Record<LangCode, string> = {
  en: 'en-US-JennyNeural',
  es: 'es-MX-DaliaNeural',
  ja: 'ja-JP-NanamiNeural',
  fr: 'fr-FR-DeniseNeural',
  de: 'de-DE-TanjaNeural',
};

/** Partner-speech scripts sized for ~10 / ~20 / ~45 seconds of natural TTS. */
const SCRIPTS: ScriptSpec[] = [
  // —— short (~10s) — all languages ——
  {
    lang: 'en',
    size: 'short',
    targetSeconds: 10,
    voice: VOICES.en,
    text: 'How did your product demo go this morning? I especially want the latency numbers and the biggest risk you saw.',
  },
  {
    lang: 'es',
    size: 'short',
    targetSeconds: 10,
    voice: VOICES.es,
    text: '¿Cómo te fue en la demo del producto esta mañana? Quiero los números de latencia y el mayor riesgo que viste.',
  },
  {
    lang: 'ja',
    size: 'short',
    targetSeconds: 10,
    voice: VOICES.ja,
    text: '今朝の製品デモはどうでしたか。特にレイテンシの数値と、一番大きなリスクを教えてください。',
  },
  {
    lang: 'fr',
    size: 'short',
    targetSeconds: 10,
    voice: VOICES.fr,
    text: "Comment s'est passée la démo produit ce matin ? Je veux surtout les chiffres de latence et le plus grand risque.",
  },
  {
    lang: 'de',
    size: 'short',
    targetSeconds: 10,
    voice: VOICES.de,
    text: 'Wie lief die Produktdemo heute Morgen? Ich brauche vor allem die Latenzzahlen und das größte Risiko.',
  },
  // —— medium (~20s) — en / es / ja ——
  {
    lang: 'en',
    size: 'medium',
    targetSeconds: 20,
    voice: VOICES.en,
    text:
      'After the morning demo, the client asked about Bluetooth stability under load, and whether we can ship a Friday build. ' +
      'They also want a clear backup date if the firmware review slips, plus a short walkthrough of the user flow versus the raw latency numbers.',
  },
  {
    lang: 'es',
    size: 'medium',
    targetSeconds: 20,
    voice: VOICES.es,
    text:
      'Después de la demo de la mañana, el cliente preguntó por la estabilidad de Bluetooth bajo carga y si podemos enviar un build el viernes. ' +
      'También quieren una fecha alternativa si se atrasa la revisión de firmware, y un recorrido corto del flujo de usuario frente a los números de latencia.',
  },
  {
    lang: 'ja',
    size: 'medium',
    targetSeconds: 20,
    voice: VOICES.ja,
    text:
      '今朝のデモのあと、クライアントは負荷時のBluetoothの安定性と、金曜日にビルドを出せるかを聞いてきました。' +
      'ファームウェア審査が遅れた場合の代替日程と、ユーザーフローとレイテンシ数値の短い説明も求めています。',
  },
  // —— long (~45s) — en / ja (representative heavy turns) ——
  {
    lang: 'en',
    size: 'long',
    targetSeconds: 45,
    voice: VOICES.en,
    text:
      'Thanks for joining. We measured latency across three scenarios on the glasses prototype this morning. ' +
      'In the quiet room we stayed around one hundred eighty milliseconds end to end, but in the crowded lobby Bluetooth dropped packets and the coach suggestions arrived late. ' +
      'The client liked the heads-up layout, yet they pressed hard for a Friday ship of the beta firmware. ' +
      'If the silicon vendor slips the review, what backup date can we commit to, and should we walk them through the user flow first or the raw latency numbers? ' +
      'Also, can you clarify whether the voice filter at zero point nine zero blocked any partner speech during the live chat test?',
  },
  {
    lang: 'ja',
    size: 'long',
    targetSeconds: 45,
    voice: VOICES.ja,
    text:
      'ご参加ありがとうございます。今朝、グラスの試作機で三つのシナリオのレイテンシを測りました。' +
      '静かな部屋ではエンドツーエンドで約百八十ミリ秒でしたが、混雑したロビーではBluetoothのパケットロスでコーチ提案が遅れました。' +
      'クライアントはヘッドアップのレイアウトを気に入っていましたが、金曜日のベータファーム出荷を強く求めています。' +
      'シリコンベンダーの審査が遅れた場合、どの代替日程を確約できますか。また、先にユーザーフローを説明するか、生のレイテンシ数値から入るか、どちらが良いでしょう。' +
      'ライブチャット試験で、しきい値ゼロ点九ゼロのボイスフィルターが相手の発話を落としていないかも確認したいです。',
  },
];

function buildCases(): CaseSpec[] {
  const cases: CaseSpec[] = [];
  for (const script of SCRIPTS) {
    const styles: ReplyStyle[] =
      script.size === 'short' ? ['phrases', 'words'] : script.size === 'medium' ? ['phrases', 'words'] : ['phrases'];
    for (const replyStyle of styles) {
      const nativeLang: LangCode = script.lang === 'ja' ? 'en' : script.lang === 'en' ? 'es' : 'en';
      cases.push({
        id: `${script.lang}-${script.size}-${replyStyle}`,
        script,
        replyStyle,
        nativeLang,
      });
    }
  }
  return cases;
}

function audioPath(script: ScriptSpec): string {
  const hash = createHash('sha1').update(`${script.voice}|${script.text}`).digest('hex').slice(0, 10);
  return path.join(OUT_DIR, 'audio', `${script.lang}-${script.size}-${hash}.mp3`);
}

function run(cmd: string, args: string[], timeoutMs = 120_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`timeout: ${cmd} ${args.join(' ')}`));
    }, timeoutMs);
    child.stderr.on('data', (d) => {
      err += String(d);
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited ${code}: ${err.slice(0, 400)}`));
    });
  });
}

async function ensureAudio(script: ScriptSpec): Promise<string> {
  mkdirSync(path.join(OUT_DIR, 'audio'), { recursive: true });
  const file = audioPath(script);
  if (existsSync(file) && readFileSync(file).byteLength > 1000) return file;
  await run('python', ['-m', 'edge_tts', '--voice', script.voice, '--text', script.text, '--write-media', file]);
  if (!existsSync(file) || readFileSync(file).byteLength < 1000) {
    throw new Error(`TTS produced empty audio for ${script.lang}/${script.size}`);
  }
  return file;
}

function looksLikeJaRomajiPairList(text: string): boolean {
  return /[A-Za-z].+[（(].+[)）]/.test(text);
}

function validateCoach(
  cfg: SessionConfig,
  gloss: string,
  suggestions: string[],
): string[] {
  const errors: string[] = [];
  if (!gloss.trim()) errors.push('missing gloss');
  const filled = suggestions.filter((s) => s.trim());
  if (filled.length < 1) errors.push('no suggestions after purity filter');
  if (cfg.replyStyle === 'words' && cfg.targetLang === 'ja' && cfg.nativeLang !== 'ja') {
    if (!filled.some(looksLikeJaRomajiPairList)) {
      errors.push('JA words mode missing Romaji (日本語) cue shape');
    }
  }
  if (cfg.replyStyle === 'words' && cfg.targetLang !== 'ja') {
    if (filled.length > 0 && !filled.some((s) => /[,、]/.test(s))) {
      errors.push('words mode expected comma-separated cues');
    }
  }
  if ((cfg.targetLang === 'fr' || cfg.nativeLang === 'fr') && /cafe\b/i.test(filled.join(' ')) && !/café/i.test(filled.join(' '))) {
    // Soft signal only when ASCII-folded cafe appears without accented form nearby.
    errors.push('French may be ASCII-folding café');
  }
  return errors;
}

async function runCoach(
  provider: MiniMaxCoachProvider,
  utterance: string,
  cfg: SessionConfig,
): Promise<{ gloss: string; suggestions: string[]; firstTokenMs: number; totalMs: number; error?: string }> {
  const suggestions = ['', ''];
  let gloss = '';
  let firstTokenMs = 0;
  const started = Date.now();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 45_000);
  try {
    await provider.streamTurn(
      utterance,
      [{ speaker: 'other', text: utterance, ts: Date.now() }],
      cfg,
      {
        onFirstToken: () => {
          if (!firstTokenMs) firstTokenMs = Date.now() - started;
        },
        onGloss: (g) => {
          gloss = g;
        },
        onSuggestion: (index, text) => {
          if (index === 1 || index === 2) suggestions[index - 1] = text;
        },
        onConferenceDelta: () => undefined,
        onBridgeAlert: () => undefined,
      },
      ac.signal,
    );
    return { gloss, suggestions, firstTokenMs, totalMs: Date.now() - started };
  } catch (e) {
    return {
      gloss,
      suggestions,
      firstTokenMs,
      totalMs: Date.now() - started,
      error: e instanceof Error ? e.message : String(e),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  const config = loadConfig(process.env);
  if (!config.getProviderSecret('deepgram')) {
    console.error('FAIL: DEEPGRAM_API_KEY missing — refuse to run mocked STT.');
    process.exit(2);
  }
  if (!config.getProviderSecret('minimax')) {
    console.error('FAIL: MINIMAX_API_KEY missing — refuse to run mocked coach.');
    process.exit(2);
  }

  const provider = new MiniMaxCoachProvider(config);
  const cases = buildCases();
  const results: CaseResult[] = [];

  console.log(`Lang matrix: ${cases.length} cases → ${OUT_DIR}`);
  console.log('size legend: short≈10s  medium≈20s  long≈45s\n');

  for (const c of cases) {
    const errors: string[] = [];
    process.stdout.write(`→ ${c.id} … `);
    let sttChars = 0;
    let sttPreview = '';
    let gloss = '';
    let suggestions: string[] = [];
    let firstTokenMs = 0;
    let totalMs = 0;

    try {
      const file = await ensureAudio(c.script);
      const audio = readFileSync(file);
      const utterances = await transcribeAudioBuffer(audio, 'audio/mpeg', c.script.lang, config);
      const transcript = utterances.map((u) => u.text).join(' ').trim();
      sttChars = transcript.length;
      sttPreview = transcript.slice(0, 120);
      if (!transcript) errors.push('STT returned empty transcript');

      const sessionCfg: SessionConfig = {
        ...DEFAULT_SESSION_CONFIG,
        mode: 'conversation',
        replyStyle: c.replyStyle,
        targetLang: c.script.lang,
        nativeLang: c.nativeLang,
        level: 'B1',
        scenario: 'networking',
      };

      if (transcript) {
        const coach = await runCoach(provider, transcript.slice(0, 600), sessionCfg);
        gloss = coach.gloss;
        suggestions = coach.suggestions;
        firstTokenMs = coach.firstTokenMs;
        totalMs = coach.totalMs;
        if (coach.error) errors.push(`coach: ${coach.error}`);
        errors.push(...validateCoach(sessionCfg, gloss, suggestions));
      }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }

    const ok = errors.length === 0;
    results.push({
      id: c.id,
      lang: c.script.lang,
      size: c.script.size,
      replyStyle: c.replyStyle,
      ok,
      sttChars,
      sttPreview,
      gloss: gloss.slice(0, 160),
      suggestions: suggestions.filter(Boolean).map((s) => s.slice(0, 120)),
      firstTokenMs,
      totalMs,
      errors,
    });
    console.log(ok ? `OK  (${totalMs}ms, stt=${sttChars}c)` : `FAIL [${errors.join('; ')}]`);
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  const byLang: Record<string, { pass: number; fail: number }> = {};
  for (const r of results) {
    byLang[r.lang] ??= { pass: 0, fail: 0 };
    if (r.ok) byLang[r.lang].pass += 1;
    else byLang[r.lang].fail += 1;
  }

  const report = {
    generatedAt: new Date().toISOString(),
    summary: { total: results.length, passed, failed, byLang },
    results,
  };
  writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));

  console.log('\n======= MATRIX SUMMARY =======');
  console.log(`passed ${passed}/${results.length}`);
  for (const [lang, s] of Object.entries(byLang)) {
    console.log(`  ${lang}: ${s.pass} pass / ${s.fail} fail`);
  }
  console.log(`report: ${REPORT_PATH}`);

  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
