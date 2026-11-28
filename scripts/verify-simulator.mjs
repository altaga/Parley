// Run against a freshly started simulator (`npm run sim:auto`): the steps assume the Home cursor
// starts on the first item.
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const SIM_BASE = process.env.SIM_AUTOMATION_URL ?? 'http://127.0.0.1:9898';
const OUT_DIR = process.env.SIM_SCREENSHOT_DIR ?? path.resolve('artifacts-sim');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pingSimulator(timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${SIM_BASE}/api/ping`);
      if (res.ok && (await res.text()).trim() === 'pong') return;
    } catch {
      // Simulator still starting up.
    }
    await sleep(400);
  }
  throw new Error(`Simulator automation API did not respond at ${SIM_BASE}/api/ping`);
}

async function fetchConsole(sinceId = null) {
  const url = sinceId === null ? `${SIM_BASE}/api/console` : `${SIM_BASE}/api/console?since_id=${sinceId}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET /api/console failed: ${res.status}`);
  return res.json();
}

async function waitForLog(needle, sinceId = null, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  let cursor = sinceId;

  while (Date.now() < deadline) {
    const data = await fetchConsole(cursor);
    for (const entry of data.entries ?? []) {
      if (entry.id >= (cursor ?? 0)) cursor = entry.id + 1;
      if (typeof entry.message === 'string' && entry.message.includes(needle)) {
        return { matched: entry, lastId: cursor };
      }
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for console log containing "${needle}"`);
}

async function sendInput(action, delayMs = 350) {
  const res = await fetch(`${SIM_BASE}/api/input`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  });
  if (!res.ok) throw new Error(`POST /api/input(${action}) failed: ${res.status}`);
  await sleep(delayMs);
}

/** Decodes a 576x288 RGBA PNG buffer and counts lit green pixels (alpha > 0). */
function inspectRgbaPng(pngBuffer) {
  const expectedSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!pngBuffer.subarray(0, 8).equals(expectedSig)) {
    throw new Error('Invalid PNG signature');
  }

  let width = 0;
  let height = 0;
  let colorType = 0;
  const idatParts = [];
  let offset = 8;

  while (offset < pngBuffer.length) {
    const len = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.subarray(offset + 4, offset + 8).toString('ascii');
    const data = pngBuffer.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data.readUInt8(9);
    } else if (type === 'IDAT') {
      idatParts.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }

  if (colorType !== 6) return { width, height, colorType, litPixels: -1 };

  const raw = zlib.inflateSync(Buffer.concat(idatParts));
  const bpp = 4;
  const stride = width * bpp;
  const prevRow = Buffer.alloc(stride);
  const currRow = Buffer.alloc(stride);
  let litPixels = 0;
  let pos = 0;

  for (let y = 0; y < height; y += 1) {
    const filter = raw[pos++];
    for (let x = 0; x < stride; x += 1) {
      const byte = raw[pos++];
      const a = x >= bpp ? currRow[x - bpp] : 0;
      const b = prevRow[x];
      const c = x >= bpp ? prevRow[x - bpp] : 0;
      let val = byte;
      if (filter === 1) val = (byte + a) & 0xff;
      else if (filter === 2) val = (byte + b) & 0xff;
      else if (filter === 3) val = (byte + Math.floor((a + b) / 2)) & 0xff;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        val = (byte + pr) & 0xff;
      }
      currRow[x] = val;
      if (x % 4 === 3 && val > 0) litPixels += 1;
    }
    currRow.copy(prevRow);
  }

  return { width, height, colorType, litPixels };
}

async function captureGlasses(filename) {
  const res = await fetch(`${SIM_BASE}/api/screenshot/glasses`);
  if (!res.ok) throw new Error(`GET /api/screenshot/glasses failed: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const stats = inspectRgbaPng(buf);
  const fullPath = path.join(OUT_DIR, filename);
  await fs.writeFile(fullPath, buf);
  console.log(`[screenshot] ${filename}: ${stats.width}x${stats.height}, litPixels=${stats.litPixels}, bytes=${buf.byteLength}`);
  if (stats.width !== 576 || stats.height !== 288 || stats.litPixels <= 50) {
    throw new Error(`Screenshot ${filename} failed visibility check: ${JSON.stringify(stats)}`);
  }
  return fullPath;
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  await pingSimulator();
  console.log('[sim] Automation API online.');

  const ready = await waitForLog('[APP_READY]');
  let lastId = ready.lastId;
  console.log(`[sim] App ready: ${ready.matched.message}`);
  await sleep(450);

  await captureGlasses('01-hub.png');

  // 1. Live Chat (hub cursor 0). Tap asks for new replies; with no partner line yet it shows a toast.
  //    Up would send a real Telegram briefing, so this check does not press it.
  await sendInput('click', 450);
  lastId = (await waitForLog('[STATE] screen=conversation', lastId)).lastId;
  await sendInput('click', 600);
  await captureGlasses('02-conversation.png');
  await sendInput('double_click', 500);
  lastId = (await waitForLog('[STATE] screen=hub', lastId)).lastId;

  // 2. Conference (cursor 0 -> 1)
  await sendInput('down', 300);
  await sendInput('click', 450);
  lastId = (await waitForLog('[STATE] screen=conference', lastId)).lastId;
  await captureGlasses('03-conference-live.png');
  await sendInput('click', 700);
  await captureGlasses('04-conference-takeaways.png');
  await sendInput('double_click', 500);
  lastId = (await waitForLog('[STATE] screen=hub', lastId)).lastId;

  // 3. Presenter (cursor 1 -> 2)
  await sendInput('down', 300);
  await sendInput('click', 450);
  lastId = (await waitForLog('[STATE] screen=presenter', lastId)).lastId;
  await sendInput('down', 300);
  await sendInput('click', 2000);
  await captureGlasses('05-presenter.png');
  await sendInput('double_click', 500);
  lastId = (await waitForLog('[STATE] screen=hub', lastId)).lastId;

  // 4. Bridge (cursor 2 -> 3)
  await sendInput('down', 300);
  await sendInput('click', 450);
  lastId = (await waitForLog('[STATE] screen=bridge', lastId)).lastId;
  await sendInput('click', 2000);
  await captureGlasses('06-bridge.png');
  await sendInput('double_click', 500);
  lastId = (await waitForLog('[STATE] screen=hub', lastId)).lastId;

  // 5. 10-Question Placement Test (cursor 3 -> 4 scenarios -> 5 level -> 6 placement)
  await sendInput('down', 250);
  await sendInput('down', 250);
  await sendInput('down', 250);
  await sendInput('click', 450);
  lastId = (await waitForLog('[STATE] screen=placement', lastId)).lastId;
  await captureGlasses('07-placement-q1.png');
  // Move the cursor on Q1 to check the answer list stays fully visible after scrolling.
  await sendInput('down', 250);
  await sendInput('down', 250);
  await captureGlasses('07b-placement-q1-cursor.png');
  for (let q = 0; q < 10; q += 1) {
    await sendInput('click', 220);
  }
  await sleep(300);
  await captureGlasses('08-placement-result.png');
  await sendInput('click', 450);
  lastId = (await waitForLog('[STATE] screen=hub', lastId)).lastId;

  const logs = await fetchConsole();
  const failures = (logs.entries ?? []).filter((e) => {
    const msg = String(e.message ?? '');
    return e.level === 'error' || msg.includes('[uncaught]') || msg.includes('[unhandledrejection]') || msg.includes('[fetch]');
  });

  if (failures.length > 0) {
    console.error('[sim] Console errors detected:', failures);
    process.exitCode = 1;
    return;
  }

  console.log(`[sim] PASS: Verified all 8 Parley G2 screens (576x288), lastConsoleId=${lastId}, errors=0.`);
}

main().catch((err) => {
  console.error('[sim] FAIL:', err);
  process.exit(1);
});
