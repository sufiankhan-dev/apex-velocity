import { chromium } from 'playwright-core';
import path from 'node:path';
const OUT = path.resolve('scripts/out');
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--allow-file-access-from-files', '--mute-audio'],
});
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto('file:///D:/ApexVelocity/dist/index.html');
await page.waitForFunction(() => window.__APEX__ && window.__APEX__.state === 'menu', null, { timeout: 60000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(OUT, 'mobile_menu.png') });
const coarse = await page.evaluate(() => ({ coarse: matchMedia('(pointer: coarse)').matches, hover: matchMedia('(hover: none)').matches, mtp: navigator.maxTouchPoints }));
await page.evaluate(() => window.__APEX__.startRace('neon'));
await page.waitForFunction(() => window.__APEX__.state === 'race', null, { timeout: 90000 });
await page.waitForTimeout(700);
await page.evaluate(() => window.__APEX__.skipCountdown());
await page.waitForFunction(() => window.__APEX__.race.state === 'racing', null, { timeout: 10000 });
// simulate pressing touch gas button via pointer events
await page.dispatchEvent('[data-touch="gas"]', 'pointerdown', { pointerId: 5, pointerType: 'touch' }).catch((e) => console.log('pd err', e.message));
await page.waitForTimeout(1500);
const st = await page.evaluate(() => { const r = window.__APEX__.race, p = r.player; return { touchVisible: !document.getElementById('touch').classList.contains('hidden'), kmh: +(p.vLong * 3.6).toFixed(1), coarse: matchMedia('(pointer: coarse)').matches }; });
await page.dispatchEvent('[data-touch="gas"]', 'pointerup', { pointerId: 5, pointerType: 'touch' }).catch(() => {});
await page.screenshot({ path: path.join(OUT, 'mobile_race.png') });
console.log(JSON.stringify({ coarse, st, errs }));
await browser.close();
