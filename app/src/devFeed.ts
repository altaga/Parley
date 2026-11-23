import type { ParleyController } from './appController';
import type { LangCode } from './domain/catalog';

/**
 * Dev-only speech feeder for the official evenhub-simulator (`?feed=<lang>&native=<lang>`).
 * Sends a partner utterance every few seconds when desktop simulator has no speech loop.
 */
const PHRASES: Readonly<Record<string, readonly string[]>> = {
  ja: [
    'これ、かわいいお守りですね。',
    '縁結びのお守りです。800円になります。',
    '最近どうですか？仕事は忙しいですか？',
    'このスライドでは、レイテンシを900ミリ秒から180ミリ秒に短縮した結果を示しています。',
  ],
  de: [
    'Ich glaub, das hängt auch am Eingang.',
    'Aber was passiert denn, wenn man das nächste WC sucht?',
    'Wir haben die Latenz mit Edge-Inferenz von 900 auf unter 180 Millisekunden gesenkt.',
  ],
  es: [
    'Con la inferencia en el borde redujimos la latencia de 900 a menos de 180 milisegundos.',
    '¿Qué tal el fin de semana? Fui a una conferencia muy buena.',
  ],
  en: [
    'So what brings you to Tokyo? Are you here for the conference?',
    'On this slide, moving inference to the edge cut latency from 900 ms to under 180 ms.',
    'It is raining cats and dogs, so we might as well call it a day.',
  ],
};

const LANGS = new Set<LangCode>(['en', 'es', 'ja', 'fr', 'de']);

export function startDevFeed(controller: ParleyController, search: string, intervalMs = 5000): void {
  const q = new URLSearchParams(search);
  const target = q.get('feed') as LangCode | null;
  if (!target || !LANGS.has(target) || !PHRASES[target]) return;
  const nativeParam = q.get('native') as LangCode | null;
  const native = nativeParam && LANGS.has(nativeParam) ? nativeParam : 'en';
  controller.setLanguagePair(native, target);

  const phrases = PHRASES[target];
  let i = 0;
  console.log(`[FEED] target=${target} native=${native} every=${intervalMs}ms`);
  window.setInterval(() => {
    const text = phrases[i % phrases.length];
    i += 1;
    console.log(`[FEED] utterance#${i} ${text}`);
    controller.submitUtterance(text);
  }, intervalMs);
}
