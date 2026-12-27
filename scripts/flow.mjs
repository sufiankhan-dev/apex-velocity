import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
const OUT = path.resolve('scripts/out');
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--allow-file-access-from-files', '--mute-audio', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { const t = m.text(); if (!t.includes('GL Driver Message')) logs.push(`[${m.type()}] ${t}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${(e.stack || '').split('\n').slice(0, 4).join('\n')}`));
const ok = (name, cond, extra = '') => console.log(`${cond ? 'PASS' : 'FAIL'}  ${name} ${extra}`);
const st = () => page.evaluate(() => window.__APEX__.state);

await page.goto('file:///D:/ApexVelocity/dist/index.html');
await page.waitForFunction(() => window.__APEX__ && window.__APEX__.state === 'menu', { timeout: 60000 });
ok('menu reached', true);

// --- track selection via real click
await page.click('.track-card[data-track="coast"]');
let sel = await page.evaluate(() => ({ id: window.__APEX__.selectedTrackId, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(), name: document.getElementById('trackName').textContent }));
ok('track card click selects coast', sel.id === 'coast' && sel.name.includes('Costa'), JSON.stringify(sel));

// --- paint selection via real click
await page.click('#paintSwatches .swatch:nth-child(3)');
let paint = await page.evaluate(() => window.__APEX__.paint.name);
ok('paint swatch click changes paint', paint !== 'Rosso Record', paint);
await page.click('#paintSwatches .swatch:nth-child(1)');

// --- start via real button click
await page.click('#startBtn');
await page.waitForFunction(() => window.__APEX__.state === 'race', { timeout: 60000 });
await page.waitForTimeout(800);
let s1 = await page.evaluate(() => ({ st: window.__APEX__.state, rs: window.__APEX__.race.state, hud: !document.getElementById('hud').classList.contains('hidden'), menuHidden: document.getElementById('menu').classList.contains('hidden'), bars: document.getElementById('cinema-bars').classList.contains('on') }));
ok('race started from button', s1.st === 'race' && s1.hud && s1.menuHidden && s1.bars, JSON.stringify(s1));
await page.screenshot({ path: path.join(OUT, 'flow_countdown.png') });

// --- pause via Escape
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
let p1 = await page.evaluate(() => ({ st: window.__APEX__.state, visible: !document.getElementById('pause').classList.contains('hidden'), t: window.__APEX__.race.time }));
ok('Escape pauses', p1.st === 'paused' && p1.visible, JSON.stringify(p1));
await page.waitForTimeout(600);
let p2 = await page.evaluate(() => ({ t: window.__APEX__.race.time, rs: window.__APEX__.race.state }));
ok('paused freezes countdown/clock', p2.rs === 'countdown' && p2.t === 0, JSON.stringify(p2));
await page.screenshot({ path: path.join(OUT, 'flow_pause.png') });
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
ok('Escape resumes', (await st()) === 'race');

// --- skip countdown, drive with real keyboard
await page.evaluate(() => window.__APEX__.skipCountdown());
await page.waitForFunction(() => window.__APEX__.race.state === 'racing', { timeout: 10000 });
await page.keyboard.down('KeyW');
await page.waitForTimeout(2600);
let d1 = await page.evaluate(() => { const r = window.__APEX__.race, p = r.player; return { rs: r.state, kmh: +(p.vLong * 3.6).toFixed(1), s: +p.s.toFixed(1), t: +r.time.toFixed(2), pos: r.position }; });
ok('W accelerates car', d1.kmh > 60 && d1.s > 20, JSON.stringify(d1));
await page.keyboard.down('ShiftLeft');
await page.waitForTimeout(1800);
let d2 = await page.evaluate(() => { const r = window.__APEX__.race, p = r.player; return { kmh: +(p.vLong * 3.6).toFixed(1), boost: +p.boost.toFixed(3), top: +p.topSpeed.toFixed(1) }; });
ok('Shift boosts (drains)', d2.boost < 0.99 && d2.kmh > d1.kmh, JSON.stringify(d2));
await page.screenshot({ path: path.join(OUT, 'flow_driving.png') });
await page.keyboard.up('ShiftLeft');
await page.keyboard.up('KeyW');
// camera cycle
const camBefore = await page.textContent('#hudCam');
await page.keyboard.press('KeyC');
await page.waitForTimeout(250);
const camAfter = await page.textContent('#hudCam');
ok('C cycles camera', camBefore !== camAfter, `${camBefore} -> ${camAfter}`);
await page.screenshot({ path: path.join(OUT, 'flow_closecam.png') });
await page.keyboard.press('KeyC');
await page.waitForTimeout(200);
await page.keyboard.press('KeyC');

// --- reset
await page.keyboard.press('KeyR');
await page.waitForTimeout(200);

// --- pause & restart
await page.keyboard.press('KeyP');
await page.waitForTimeout(200);
await page.click('#restartBtn');
await page.waitForFunction(() => window.__APEX__.state === 'race' && window.__APEX__.race && window.__APEX__.race.state === 'countdown', { timeout: 60000 });
ok('pause restart reloads countdown', true);
await page.evaluate(() => window.__APEX__.skipCountdown());
await page.waitForFunction(() => window.__APEX__.race.state === 'racing', { timeout: 10000 });

// --- lap crossing via teleport near end of lap 1 + autopilot
await page.evaluate(() => { window.__APEX__.teleport(0.965); window.__APEX__.setAutopilot(true); });
await page.waitForFunction(() => window.__APEX__.race.player.laps >= 1, { timeout: 30000 }).catch(() => console.log('lap wait timed out'));
let lap = await page.evaluate(() => { const p = window.__APEX__.race.player; return { laps: p.laps, best: p.bestLap, last: p.lastLap, s: +p.s.toFixed(0), rs: window.__APEX__.race.state }; });
ok('crossing line counts lap & sets lap time', lap.laps >= 1 && isFinite(lap.best), JSON.stringify(lap));

// --- force finish -> results
await page.evaluate(() => window.__APEX__.forceFinish());
await page.waitForFunction(() => window.__APEX__.state === 'results', { timeout: 15000 });
await page.waitForTimeout(500);
let r1 = await page.evaluate(() => ({
  visible: !document.getElementById('results').classList.contains('hidden'),
  title: document.getElementById('resTitle').textContent, place: document.getElementById('resPlace').textContent,
  time: document.getElementById('resTime').textContent, best: document.getElementById('resBest').textContent,
  top: document.getElementById('resTop').textContent, rows: document.querySelectorAll('#resStandings .stand').length,
  me: document.querySelectorAll('#resStandings .stand.me').length, track: document.getElementById('resTrackName').textContent,
}));
ok('results overlay filled', r1.visible && r1.rows === 6 && r1.me === 1 && r1.time !== '00:00.000', JSON.stringify(r1));
await page.screenshot({ path: path.join(OUT, 'flow_results.png') });

// --- race again
await page.click('#againBtn');
await page.waitForFunction(() => window.__APEX__.state === 'race' && window.__APEX__.race && window.__APEX__.race.state === 'countdown', { timeout: 60000 });
ok('RACE AGAIN restarts', true);
await page.evaluate(() => window.__APEX__.skipCountdown());
await page.waitForFunction(() => window.__APEX__.race.state === 'racing', { timeout: 10000 });
await page.evaluate(() => window.__APEX__.forceFinish());
await page.waitForFunction(() => window.__APEX__.state === 'results', { timeout: 15000 });
await page.click('#changeBtn');
await page.waitForFunction(() => window.__APEX__.state === 'menu', { timeout: 15000 });
let m1 = await page.evaluate(() => ({ menu: !document.getElementById('menu').classList.contains('hidden'), hud: document.getElementById('hud').classList.contains('hidden'), race: window.__APEX__.race }));
ok('CHANGE CIRCUIT returns to menu', m1.menu && m1.hud && m1.race === null, JSON.stringify(m1));
await page.waitForTimeout(1200);
await page.screenshot({ path: path.join(OUT, 'flow_menu_after.png') });

// --- sound toggle
await page.click('#soundToggle');
let snd = await page.evaluate(() => ({ muted: window.__APEX__.audio.muted, label: document.getElementById('soundLabel').textContent }));
ok('sound toggle works', snd.muted === true, JSON.stringify(snd));
await page.click('#soundToggle');

// --- second track after cache (desert) via Enter key
await page.evaluate(() => window.__APEX__.selectTrack('desert'));
await page.keyboard.press('Enter');
await page.waitForFunction(() => window.__APEX__.state === 'race', { timeout: 60000 });
ok('Enter starts race from menu', true);
await page.waitForTimeout(400);

console.log('--- console logs ---');
console.log(logs.slice(0, 25).join('\n') || '(none)');
await browser.close();
