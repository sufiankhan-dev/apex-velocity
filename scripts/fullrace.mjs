import { chromium } from 'playwright-core';
import path from 'node:path';
const OUT = path.resolve('scripts/out');
const id = process.argv[2] || 'coast';
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--allow-file-access-from-files', '--mute-audio'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto('file:///D:/ApexVelocity/dist/index.html');
await page.waitForFunction(() => window.__APEX__ && window.__APEX__.state === 'menu', { timeout: 60000 });
await page.waitForTimeout(1800);
await page.screenshot({ path: path.join(OUT, 'final_menu.png') });
const t0 = Date.now();
await page.evaluate((id) => window.__APEX__.startRace(id), id);
await page.waitForFunction(() => window.__APEX__.state === 'race', { timeout: 90000 });
await page.evaluate(() => { window.__APEX__.skipCountdown(); window.__APEX__.setAutopilot(true); });
let shot = 0;
const timer = setInterval(async () => {
  try {
    const s = await page.evaluate(() => window.__APEX__.state);
    if (s === 'race' && shot < 4) {
      shot++;
      const p = await page.evaluate(() => { const r = window.__APEX__.race, p = r?.player; return p ? { lap: p.laps, s: Math.round(p.s), kmh: Math.round(p.vLong * 3.6), pos: r.position, t: +r.time.toFixed(1), top: +p.topSpeed.toFixed(1) } : null; });
      console.log('progress', ((Date.now() - t0) / 1000).toFixed(0) + 's', JSON.stringify(p));
      if (shot === 2 || shot === 4) await page.screenshot({ path: path.join(OUT, `final_${id}_race${shot}.png`) });
    }
  } catch (e) { /* noop */ }
}, 12000);
await page.waitForFunction(() => window.__APEX__.state === 'results', null, { timeout: 200000 }).catch(() => console.log('TIMEOUT waiting for results'));
clearInterval(timer);
const info = await page.evaluate(() => ({
  state: window.__APEX__.state, fps: +window.__APEX__.fps.toFixed(1),
  title: document.getElementById('resTitle')?.textContent,
  time: document.getElementById('resTime')?.textContent, best: document.getElementById('resBest')?.textContent,
  top: document.getElementById('resTop')?.textContent, boost: document.getElementById('resBoost')?.textContent,
  record: !document.getElementById('resRecord')?.classList.contains('hidden'),
  rows: [...document.querySelectorAll('#resStandings .stand')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
}));
console.log('elapsed', ((Date.now() - t0) / 1000).toFixed(1) + 's');
console.log(JSON.stringify(info, null, 1));
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(OUT, 'final_results.png') });
if (errs.length) console.log('ERRORS', errs.slice(0, 5));
await browser.close();
