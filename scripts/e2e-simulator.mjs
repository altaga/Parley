#!/usr/bin/env node
// Live E2E on the OFFICIAL evenhub-simulator: real Deepgram/MiniMax backend + speech fed by app/src/devFeed.ts.
// Prereq: `npm run dev` and `npm --prefix app run simulate:feed` (automation API on :9898).
import fs from 'node:fs/promises';
import path from 'node:path';

const BASE = process.env.SIM_AUTOMATION_URL ?? 'http://127.0.0.1:9898';
const OUT = process.env.SIM_SCREENSHOT_DIR ?? path.resolve('artifacts-sim');
const WAIT_COACH_MS = Number(process.env.E2E_COACH_WAIT_MS ?? 9000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(p, init) {
  const res = await fetch(`${BASE}${p}`, init);
  if (!res.ok) throw new Error(`${p} -> ${res.status}`);
  return res;
}
async function input(action, delay = 400) {
  await api('/api/input', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  });
  await sleep(delay);
}
let cursor = 0;
async function logs() {
  const data = await (await api(`/api/console?since_id=${cursor}`)).json();
  const out = [];
  for (const e of data.entries ?? []) {
    cursor = Math.max(cursor, e.id + 1);
    const m = String(e.message);
    if (!m.includes('audioPcm') && !m.includes('Flutter Bridge intercepted')) out.push(m);
  }
  return out;
}
async function waitFor(needle, timeoutMs = 15_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    for (const m of await logs()) {
      console.log(`  console: ${m.slice(0, 140)}`);
      if (m.includes(needle)) return;
    }
    await sleep(250);
  }
  throw new Error(`timeout waiting for "${needle}"`);
}
async function shot(name) {
  const buf = Buffer.from(await (await api('/api/screenshot/glasses')).arrayBuffer());
  await fs.mkdir(OUT, { recursive: true });
  await fs.writeFile(path.join(OUT, name), buf);
  console.log(`[shot] ${name} (${buf.length} bytes)`);
}

const ping = await (await api('/api/ping')).text();
if (ping.trim() !== 'pong') throw new Error('simulator not ready');
await waitFor('[APP_READY]', 20_000);

const screens = [
  { name: 'conversation', downs: 0 },
  { name: 'conference', downs: 1 },
  { name: 'presenter', downs: 1 },
  { name: 'bridge', downs: 1 },
];
for (const s of screens) {
  for (let i = 0; i < s.downs; i += 1) await input('down', 300);
  await input('click', 450);
  await waitFor(`[STATE] screen=${s.name}`);
  console.log(`== ${s.name}: waiting ${WAIT_COACH_MS} ms for fed speech + real MiniMax output`);
  await sleep(WAIT_COACH_MS);
  for (const m of await logs()) console.log(`  console: ${m.slice(0, 140)}`);
  await shot(`e2e-${s.name}.png`);
  if (s.name === 'conference') {
    await input('click', 800);
    await sleep(3500);
    await shot('e2e-conference-takeaways.png');
  }
  await input('double_click', 500);
  await waitFor('[STATE] screen=hub');
}
console.log('[e2e] done');
