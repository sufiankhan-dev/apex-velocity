import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('scripts/out');
fs.mkdirSync(OUT, { recursive: true });
const ids = (process.argv[2] || 'desert,alpine,neon,coast').split(',');
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--allow-file-access-from-files', '--mute-audio'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { const t = m.text(); if (!t.includes('GL Driver Message')) logs.push(`[${m.type()}] ${t}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${(e.stack || '').split('\n').slice(0, 5).join('\n')}`));
await page.goto('file:///D:/ApexVelocity/dist/index.html');
await page.waitForFunction(() => window.__APEX__ && window.__APEX__.state === 'menu', { timeout: 60000 });
await page.waitForTimeout(2200);
await page.screenshot({ path: path.join(OUT, 'menu.png') });
console.log('menu', await page.evaluate(() => ({ fps: +window.__APEX__.fps.toFixed(1), frames: window.__APEX__.frames })));

for (const id of ids) {
  await page.evaluate((id) => { window.__APEX__.selectTrack(id); return window.__APEX__.startRace(id); }, id);
  await page.waitForFunction(() => window.__APEX__.state === 'race', { timeout: 90000 }).catch(() => console.log('TIMEOUT loading', id));
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(OUT, `${id}_0_grid.png`) });
  await page.evaluate(() => { window.__APEX__.skipCountdown(); window.__APEX__.setAutopilot(true); });
  await page.waitForTimeout(7000);
  await page.screenshot({ path: path.join(OUT, `${id}_1_drive.png`) });
  await page.waitForTimeout(7000);
  await page.screenshot({ path: path.join(OUT, `${id}_2_drive.png`) });
  const st = await page.evaluate(() => {
    const r = window.__APEX__.race, p = r.player;
    return { fps: +window.__APEX__.fps.toFixed(1), rs: r.state, kmh: +(p.vLong * 3.6).toFixed(1), top: +p.topSpeed.toFixed(1), laps: p.laps, s: +p.s.toFixed(0), offset: +p.offset.toFixed(2), pos: r.position, time: +r.time.toFixed(1), boost: +p.boost.toFixed(2) };
  });
  console.log(id, JSON.stringify(st));
  await page.evaluate(() => window.__APEX__.quitToMenu());
  await page.waitForFunction(() => window.__APEX__.state === 'menu', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(700);
}
if (logs.length) console.log('--- logs ---\n' + logs.slice(0, 30).join('\n'));
await browser.close();
