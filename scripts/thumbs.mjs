import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('scripts/out');
fs.mkdirSync(OUT, { recursive: true });
const ids = (process.argv[2] || 'desert,alpine,neon,coast').split(',');
const waits = (process.argv[3] || '9000,14000').split(',').map(Number);
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--allow-file-access-from-files', '--mute-audio'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('file:///D:/ApexVelocity/dist/index.html');
await page.waitForFunction(() => window.__APEX__ && window.__APEX__.state === 'menu', { timeout: 60000 });

for (const id of ids) {
  await page.evaluate((id) => window.__APEX__.startRace(id), id);
  await page.waitForFunction(() => window.__APEX__.state === 'race', { timeout: 90000 }).catch(() => console.log('TIMEOUT', id));
  await page.addStyleTag({ content: '#hud,#touch,#cinema-bars,#countdown,#centerMsg,#warnMsg{display:none !important}' });
  await page.evaluate(() => { window.__APEX__.skipCountdown(); window.__APEX__.setAutopilot(true); });
  let prev = 0;
  for (const w of waits) {
    await page.waitForTimeout(w - prev);
    prev = w;
    const st = await page.evaluate(() => { const p = window.__APEX__.race.player; return { s: Math.round(p.s), kmh: Math.round(p.vLong * 3.6), laps: p.laps }; });
    const file = path.join(OUT, `thumb_${id}_${w}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 88 });
    console.log(id, w, JSON.stringify(st));
  }
  await page.evaluate(() => { const s = document.getElementById('hud'); });
  await page.evaluate(() => window.__APEX__.quitToMenu());
  await page.waitForFunction(() => window.__APEX__.state === 'menu', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(600);
  // remove the injected style tag (added to head) so the menu HUD is unaffected next round
  await page.evaluate(() => { document.querySelectorAll('style').forEach((s) => { if (s.textContent.includes('#hud,#touch,#cinema-bars')) s.remove(); }); });
}
await browser.close();
