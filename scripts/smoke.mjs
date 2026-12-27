import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('scripts/out');
fs.mkdirSync(OUT, { recursive: true });
const EXE = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const url = 'file:///D:/ApexVelocity/dist/index.html';

const browser = await chromium.launch({
  executablePath: EXE,
  headless: true,
  args: [
    '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist',
    '--enable-webgl', '--disable-web-security', '--allow-file-access-from-files',
    '--autoplay-policy=no-user-gesture-required', '--mute-audio',
  ],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack || ''}`));

await page.goto(url, { waitUntil: 'load' });
try {
  await page.waitForFunction(() => window.__APEX__ && window.__APEX__.state === 'menu', { timeout: 60000 });
} catch (e) {
  console.log('TIMEOUT waiting for menu');
}
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(OUT, 'menu.png') });
const info = await page.evaluate(() => ({
  state: window.__APEX__?.state, fps: window.__APEX__?.fps, frames: window.__APEX__?.frames,
  dpr: window.__APEX__?.dpr, tracks: window.__APEX__?.tracks,
  renderer: (() => { try { const c = document.createElement('canvas'); const g = c.getContext('webgl2'); const ext = g.getExtension('WEBGL_debug_renderer_info'); return ext ? g.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'n/a'; } catch (e) { return 'err ' + e.message; } })(),
}));
console.log(JSON.stringify(info, null, 1));

if (process.argv[2] === 'race') {
  const id = process.argv[3] || 'desert';
  await page.evaluate((id) => window.__APEX__.selectTrack(id) || window.__APEX__.startRace(id), id);
  await page.waitForFunction(() => window.__APEX__.state === 'race', { timeout: 60000 }).catch(() => console.log('TIMEOUT loading race'));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(OUT, `race_${id}_countdown.png`) });
  await page.waitForTimeout(4500);
  await page.screenshot({ path: path.join(OUT, `race_${id}_start.png`) });
  // accelerate for 6 seconds
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(6000);
  await page.screenshot({ path: path.join(OUT, `race_${id}_drive.png`) });
  await page.keyboard.down('ShiftLeft');
  await page.waitForTimeout(3500);
  const st = await page.evaluate(() => {
    const r = window.__APEX__.race;
    const p = r?.player;
    return { state: window.__APEX__.state, fps: window.__APEX__.fps, raceState: r?.state, kmh: p ? p.vLong * 3.6 : null, top: p?.topSpeed, laps: p?.laps, s: p?.s, offset: p?.offset, boost: p?.boost, pos: r?.position, time: r?.time, spans: r?.standings?.map(e => [e.pos, e.name, e.timeLabel]) };
  });
  console.log(JSON.stringify(st, null, 1));
  await page.screenshot({ path: path.join(OUT, `race_${id}_boost.png`) });
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyW');
}
console.log('--- console logs ---');
console.log(logs.slice(0, 40).join('\n'));
await browser.close();
