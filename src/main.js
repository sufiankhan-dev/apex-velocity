import '@fontsource/orbitron/latin-400.css';
import '@fontsource/orbitron/latin-700.css';
import '@fontsource/orbitron/latin-800.css';
import '@fontsource/orbitron/latin-900.css';
import '@fontsource/rajdhani/latin-500.css';
import '@fontsource/rajdhani/latin-600.css';
import '@fontsource/rajdhani/latin-700.css';
import './style.css';

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { SpeedFXShader } from './shaders.js';
import { HERO_PAINTS } from './car.js';
import { TRACKS, getTrackMeta, buildTrack } from './tracks.js';
import { createShowroom } from './showroom.js';
import { createRaceSession } from './race.js';
import { createAudio } from './audio.js';
import { makeCanvas, makeThumbFallback } from './textures.js';
import { clamp, formatTime } from './utils.js';

const $ = (id) => document.getElementById(id);
const html = document.documentElement;

/* ================================================================== */
/*  THUMBNAILS                                                         */
/* ================================================================== */
const thumbModules = import.meta.glob('./assets/thumbs/*.{jpg,jpeg,png,webp}', { eager: true, query: '?url', import: 'default' });
function realThumbFor(id) {
  for (const [k, v] of Object.entries(thumbModules)) {
    const name = k.split('/').pop().replace(/\.(jpg|jpeg|png|webp)$/i, '');
    if (name === id) return v;
  }
  return null;
}

function makeTrackCardArt(t) {
  const W = 640, H = 360;
  const c = makeCanvas(W, H);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, t.preview[0]);
  g.addColorStop(0.55, t.preview[1]);
  g.addColorStop(1, t.preview[3] || '#0b0d14');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  // sun / light source
  const sg = x.createRadialGradient(W * 0.7, H * 0.36, 4, W * 0.7, H * 0.36, 250);
  sg.addColorStop(0, t.preview[2]);
  sg.addColorStop(0.25, t.preview[2] + 'aa');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = sg;
  x.fillRect(0, 0, W, H);

  // stylised scenery silhouettes
  x.save();
  if (t.id === 'neon') {
    const rng = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
    for (let i = 0; i < 26; i++) {
      const bw = 18 + rng() * 34;
      const bh = 40 + rng() * 170;
      const bx = i * 26 - 8;
      x.fillStyle = 'rgba(5,4,18,0.82)';
      x.fillRect(bx, H - bh, bw, bh);
      x.fillStyle = i % 3 === 0 ? '#ff2bd1' : i % 3 === 1 ? '#22e6ff' : '#ffd23f';
      x.globalAlpha = 0.7;
      for (let k = 0; k < 5; k++) if (rng() > 0.45) x.fillRect(bx + 4, H - bh + 10 + k * 13, bw - 8, 4);
      x.globalAlpha = 1;
    }
  } else {
    // layered hills
    for (let layer = 0; layer < 3; layer++) {
      x.beginPath();
      x.moveTo(0, H);
      const base = H * (0.62 + layer * 0.07);
      for (let px = 0; px <= W; px += 20) {
        const yy = base - Math.sin(px * 0.008 + layer * 2.1 + t.points[0][0] * 0.01) * (42 - layer * 9) - Math.sin(px * 0.021 + layer) * 12;
        x.lineTo(px, yy);
      }
      x.lineTo(W, H);
      x.closePath();
      x.fillStyle = layer === 0 ? 'rgba(6,10,20,0.42)' : layer === 1 ? 'rgba(6,10,18,0.62)' : 'rgba(4,7,14,0.86)';
      x.fill();
    }
  }
  x.restore();
  // bottom shade for text
  const bg = x.createLinearGradient(0, H * 0.5, 0, H);
  bg.addColorStop(0, 'rgba(4,6,12,0)');
  bg.addColorStop(1, 'rgba(4,6,12,0.9)');
  x.fillStyle = bg;
  x.fillRect(0, 0, W, H);

  // track outline
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [px, pz] of t.points) { minX = Math.min(minX, px); maxX = Math.max(maxX, px); minZ = Math.min(minZ, pz); maxZ = Math.max(maxZ, pz); }
  const sx = 360 / Math.max(1, maxX - minX), sz = 190 / Math.max(1, maxZ - minZ);
  const sc = Math.min(sx, sz);
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const pts = t.points.map(([px, pz]) => [W * 0.66 + (px - cx) * sc, H * 0.46 + (pz - cz) * sc]);
  const path = () => {
    x.beginPath();
    pts.forEach(([a, b], i) => {
      if (i === 0) x.moveTo(a, b);
      else {
        const [pa, pb] = pts[i - 1];
        x.quadraticCurveTo(pa, pb, (pa + a) / 2, (pb + b) / 2);
      }
    });
    const [la, lb] = pts[pts.length - 1];
    x.quadraticCurveTo(la, lb, pts[0][0], pts[0][1]);
    x.closePath();
  };
  x.lineJoin = 'round'; x.lineCap = 'round';
  path(); x.strokeStyle = 'rgba(0,0,0,0.55)'; x.lineWidth = 13; x.stroke();
  path(); x.strokeStyle = t.accent; x.lineWidth = 7; x.globalAlpha = 0.55; x.shadowColor = t.accent; x.shadowBlur = 18; x.stroke(); x.shadowBlur = 0; x.globalAlpha = 1;
  path(); x.strokeStyle = '#ffffff'; x.lineWidth = 3.2; x.stroke();
  // start dot
  const s0 = pts[0];
  x.beginPath(); x.arc(s0[0], s0[1], 6, 0, Math.PI * 2); x.fillStyle = t.accent; x.fill();
  x.lineWidth = 2.5; x.strokeStyle = '#fff'; x.stroke();
  // vignette
  const vg = x.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.7);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
  x.fillStyle = vg; x.fillRect(0, 0, W, H);
  return c.toDataURL('image/jpeg', 0.86);
}

/* ================================================================== */
/*  BOOT                                                               */
/* ================================================================== */
const loaderFill = $('loaderFill');
const loaderStatus = $('loaderStatus');
function bootProgress(pct, text) {
  if (loaderFill) loaderFill.style.width = `${pct}%`;
  if (loaderStatus && text) loaderStatus.textContent = text;
}

const canvas = $('gl');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
} catch (err) {
  $('loader').classList.add('done');
  $('webglError').classList.remove('hidden');
  throw err;
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const pmrem = new THREE.PMREMGenerator(renderer);
const audio = createAudio();

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 9000);
const showroom = createShowroom(renderer, pmrem, HERO_PAINTS[0].color);

let W = window.innerWidth, H = window.innerHeight;
let dpr = Math.min(window.devicePixelRatio || 1, 1.6);
const QUALITY_CAP = 1.6;

/* ---------- composer ---------- */
const rt = new THREE.WebGLRenderTarget(Math.max(2, Math.floor(W * dpr)), Math.max(2, Math.floor(H * dpr)), {
  type: THREE.HalfFloatType,
  samples: 4,
});
const composer = new EffectComposer(renderer, rt);
const renderPass = new RenderPass(showroom.scene, showroom.camera);
composer.addPass(renderPass);
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.66, 0.72, 0.8);
composer.addPass(bloom);
const speedPass = new ShaderPass(SpeedFXShader);
speedPass.uniforms.uFlash.value = new THREE.Color(1, 0.3, 0.2);
composer.addPass(speedPass);
composer.addPass(new OutputPass());

const fxU = speedPass.uniforms;

function applyMenuLook() {
  renderer.toneMappingExposure = 1.08;
  bloom.strength = 0.12; bloom.radius = 0.12; bloom.threshold = 1.02;
}
function applyRaceLook(config) {
  renderer.toneMappingExposure = config.exposure;
  bloom.strength = config.bloom.strength;
  bloom.radius = config.bloom.radius;
  bloom.threshold = config.bloom.threshold;
}

function resize() {
  W = window.innerWidth; H = window.innerHeight;
  dpr = Math.min(dpr, QUALITY_CAP);
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H, false);
  composer.setPixelRatio(dpr);
  composer.setSize(W, H);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
  showroom.setLayout(W, H);
}
window.addEventListener('resize', resize);
resize();

/* ================================================================== */
/*  INPUT                                                              */
/* ================================================================== */
const keys = Object.create(null);
const touchState = { left: false, right: false, gas: false, brake: false, drift: false, boost: false };
const controls = { steer: 0, throttle: 0, brake: 0, drift: false, boost: false };
let isTouch = false;
try { isTouch = window.matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && window.matchMedia('(hover: none)').matches); } catch (e) { /* noop */ }

const gpState = { prevStart: false, prevCam: false, connected: false };

function pollGamepad() {
  const out = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false, left: false, right: false };
  let pads = [];
  try { pads = navigator.getGamepads ? navigator.getGamepads() : []; } catch (e) { pads = []; }
  let pad = null;
  for (const p of pads) if (p && p.connected) { pad = p; break; }
  gpState.connected = !!pad;
  if (!pad) return out;
  const ax = pad.axes[0] || 0;
  if (Math.abs(ax) > 0.14) {
    out.steer = clamp(-ax, -1, 1);
    if (ax < -0.5) out.left = true;
    if (ax > 0.5) out.right = true;
  }
  const btn = (i) => pad.buttons[i] || { pressed: false, value: 0 };
  out.throttle = Math.max(btn(7).value || 0, btn(7).pressed ? 1 : 0);
  out.brake = Math.max(btn(6).value || 0, btn(6).pressed ? 1 : 0);
  out.boost = !!(btn(5).pressed || btn(4).pressed);
  out.drift = !!(btn(0).pressed || btn(1).pressed);
  if (btn(14).pressed) out.left = true;
  if (btn(15).pressed) out.right = true;
  if (out.left || out.right) out.steer = (out.left ? 1 : 0) - (out.right ? 1 : 0);
  // menu / pause buttons
  const start = !!btn(9).pressed;
  if (start && !gpState.prevStart) {
    if (state === 'menu') startRace(selectedTrackId);
    else if (state === 'race' || state === 'paused') togglePause();
    else if (state === 'results') raceAgain();
  }
  gpState.prevStart = start;
  const cam = !!btn(3).pressed;
  if (cam && !gpState.prevCam && state === 'race' && race) race.cycleCamera();
  gpState.prevCam = cam;
  return out;
}

function computeControls() {
  const gp = pollGamepad();
  const left = !!(keys.KeyA || keys.ArrowLeft || touchState.left || gp.left);
  const right = !!(keys.KeyD || keys.ArrowRight || touchState.right || gp.right);
  let steer = (left ? 1 : 0) - (right ? 1 : 0);
  if (gp.steer !== 0) steer = gp.steer;
  controls.steer = clamp(steer, -1, 1);
  controls.throttle = Math.max(keys.KeyW || keys.ArrowUp || touchState.gas ? 1 : 0, gp.throttle);
  controls.brake = Math.max(keys.KeyS || keys.ArrowDown || touchState.brake ? 1 : 0, gp.brake);
  controls.drift = !!(keys.Space || touchState.drift || gp.drift);
  controls.boost = !!(keys.ShiftLeft || keys.ShiftRight || touchState.boost || gp.boost);
}

window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) e.preventDefault();
  keys[code] = true;
  if (e.repeat) return;
  if (code === 'KeyM') { toggleSound(); return; }
  if (code === 'Enter') {
    if (state === 'menu') startRace(selectedTrackId);
    else if (state === 'results') raceAgain();
    else if (state === 'paused') togglePause();
    return;
  }
  if (code === 'Space' && state === 'menu') { startRace(selectedTrackId); return; }
  if (code === 'KeyP' || code === 'Escape') {
    if (state === 'race' || state === 'paused') { e.preventDefault(); togglePause(); }
    return;
  }
  if (state === 'race' && race) {
    if (code === 'KeyC') race.cycleCamera();
    if (code === 'KeyR') race.resetPlayer();
  }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; for (const k in touchState) touchState[k] = false; });

/* ---------- touch controls ---------- */
document.querySelectorAll('#touch [data-touch]').forEach((btn) => {
  const key = btn.dataset.touch;
  const on = (e) => { e.preventDefault(); touchState[key] = true; btn.classList.add('on'); try { btn.setPointerCapture(e.pointerId); } catch (err) { /* noop */ } audio.init(); };
  const off = (e) => { touchState[key] = false; btn.classList.remove('on'); };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('lostpointercapture', off);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
});
window.addEventListener('touchstart', () => {
  if (!isTouch) {
    isTouch = true;
    if (state === 'race') $('touch').classList.remove('hidden');
  }
}, { passive: true });

/* ---------- showroom drag ---------- */
let dragActive = false;
canvas.addEventListener('pointerdown', (e) => {
  if (state !== 'menu') return;
  dragActive = true;
  showroom.pointerDownAt(e.clientX);
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
});
canvas.addEventListener('pointermove', (e) => { if (dragActive) showroom.pointerMoveTo(e.clientX); });
const endDrag = () => { if (dragActive) { dragActive = false; showroom.pointerUp(); } };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('pointerleave', endDrag);

/* ================================================================== */
/*  UI: paints, tracks, menu                                           */
/* ================================================================== */
const el = {
  loader: $('loader'), menu: $('menu'), hud: $('hud'), touch: $('touch'), cinema: $('cinema-bars'),
  pause: $('pause'), results: $('results'), trackLoading: $('trackLoading'), webglError: $('webglError'),
  paintSwatches: $('paintSwatches'), paintName: $('paintName'), trackGrid: $('trackGrid'),
  trackName: $('trackName'), trackLength: $('trackLength'), trackDesc: $('trackDesc'),
  trackLocation: $('trackLocation'), trackDifficulty: $('trackDifficulty'), trackLapsLabel: $('trackLapsLabel'),
  startBtn: $('startBtn'), soundToggle: $('soundToggle'), soundLabel: $('soundLabel'),
  loadingTrackName: $('loadingTrackName'), loadingTip: $('loadingTip'),
};

let state = 'boot';
let race = null;
let currentTrack = null;
const trackCache = new Map();
let selectedTrackId = 'desert';
let selectedPaint = HERO_PAINTS[0];
let selectedPaintIndex = 0;
let pausedAt = 0;

/* ---------- paints ---------- */
function selectPaint(i) {
  selectedPaintIndex = ((i % HERO_PAINTS.length) + HERO_PAINTS.length) % HERO_PAINTS.length;
  selectedPaint = HERO_PAINTS[selectedPaintIndex];
  showroom.setPaint(selectedPaint.color);
  el.paintName.textContent = selectedPaint.name;
  [...el.paintSwatches.children].forEach((sw, k) => sw.classList.toggle('active', k === selectedPaintIndex));
  audio.click();
}
HERO_PAINTS.forEach((p, i) => {
  const b = document.createElement('button');
  b.className = 'swatch' + (i === 0 ? ' active' : '');
  b.style.background = `radial-gradient(circle at 35% 28%, color-mix(in srgb, ${p.color} 55%, #fff), ${p.color} 55%, color-mix(in srgb, ${p.color} 65%, #000))`;
  b.title = p.name;
  b.setAttribute('aria-label', `Paint: ${p.name}`);
  b.addEventListener('click', () => selectPaint(i));
  el.paintSwatches.appendChild(b);
});

/* ---------- track cards ---------- */
function makeFallbackDataUrl(t) {
  const base = makeThumbFallback(t.preview);
  return base;
}
const trackCards = new Map();
for (const t of TRACKS) {
  const card = document.createElement('button');
  card.className = 'track-card';
  card.style.setProperty('--tc-accent', t.accent);
  card.dataset.track = t.id;
  const real = realThumbFor(t.id);
  const img = document.createElement('img');
  img.alt = `${t.name} circuit preview`;
  img.src = real || makeTrackCardArt(t);
  img.draggable = false;
  card.appendChild(img);
  card.insertAdjacentHTML('beforeend', `<span class="tc-tag"></span><span class="tc-len">${t.lengthLabel}</span><span class="tc-name">${t.short}</span>`);
  card.addEventListener('click', () => selectTrack(t.id));
  el.trackGrid.appendChild(card);
  trackCards.set(t.id, card);
}

function selectTrack(id, withSound = true) {
  const t = getTrackMeta(id);
  selectedTrackId = t.id;
  for (const [tid, card] of trackCards) card.classList.toggle('active', tid === id);
  el.trackName.textContent = t.name;
  el.trackLength.textContent = t.lengthLabel;
  el.trackDesc.textContent = t.description;
  el.trackLocation.textContent = t.location.toUpperCase();
  el.trackDifficulty.textContent = t.difficulty.toUpperCase();
  el.trackLapsLabel.textContent = `${t.laps} LAPS`;
  html.style.setProperty('--accent', t.accent);
  html.style.setProperty('--accent-2', t.accent2);
  showroom.setAccent(t.accent, t.accent2);
  if (withSound) audio.click();
}

function toggleSound() {
  audio.init();
  audio.setMuted(!audio.muted);
  el.soundToggle.classList.toggle('off', audio.muted);
  el.soundLabel.textContent = audio.muted ? 'SOUND OFF' : 'SOUND ON';
}
el.soundToggle.addEventListener('click', toggleSound);
el.startBtn.addEventListener('click', () => startRace(selectedTrackId));

/* ================================================================== */
/*  TRACK LOADING + RACE FLOW                                          */
/* ================================================================== */
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

async function getTrack(id) {
  if (trackCache.has(id)) return trackCache.get(id);
  const meta = getTrackMeta(id);
  const track = buildTrack(meta, renderer, pmrem);
  trackCache.set(id, track);
  return track;
}

function clearInputs() {
  for (const k in keys) keys[k] = false;
  for (const k in touchState) touchState[k] = false;
  document.querySelectorAll('#touch button.on').forEach((b) => b.classList.remove('on'));
  controls.steer = 0; controls.throttle = 0; controls.brake = 0; controls.drift = false; controls.boost = false;
}

function hideOverlays() {
  el.pause.classList.add('hidden');
  el.results.classList.add('hidden');
}

async function startRace(id = selectedTrackId) {
  if (state === 'loading' || state === 'boot') return;
  if (race) { race.dispose(); race = null; }
  hideOverlays();
  state = 'loading';
  clearInputs();
  const meta = getTrackMeta(id);
  el.loadingTrackName.textContent = meta.name.toUpperCase();
  el.loadingTip.textContent = 'Generating terrain, lighting and environment reflections…';
  el.trackLoading.classList.remove('hidden');
  el.menu.classList.add('hidden');
  el.hud.classList.add('hidden');
  el.touch.classList.add('hidden');
  el.cinema.classList.remove('on');
  audio.init();
  await nextFrame();
  await nextFrame();
  let track;
  try {
    track = await getTrack(id);
  } catch (err) {
    console.error('Track build failed', err);
    el.loadingTip.textContent = 'Failed to build this circuit. Please try another.';
    state = 'menu';
    el.menu.classList.remove('hidden');
    el.trackLoading.classList.add('hidden');
    return;
  }
  currentTrack = track;
  applyRaceLook(track.config);
  // select the accent for the HUD
  html.style.setProperty('--accent', track.config.accent);
  html.style.setProperty('--accent-2', track.config.accent2);
  race = createRaceSession({
    scene: track.scene, track, camera, audio,
    paint: selectedPaint, controls,
    onFinish: handleFinish,
  });
  race.setAutopilot(debugAutopilot);
  el.trackLoading.classList.add('hidden');
  el.hud.classList.remove('hidden');
  el.cinema.classList.add('on');
  if (isTouch) el.touch.classList.remove('hidden');
  state = 'race';
  el.camera = camera;
  audio.click();
}

function handleFinish(data) {
  if (state !== 'race') return;
  state = 'results';
  showResults(data);
}

function showResults(data) {
  $('resKicker').textContent = data.position === 1 ? 'RACE COMPLETE · VICTORY' : 'RACE COMPLETE';
  $('resTitle').textContent = data.position === 1 ? 'P1 FINISH' : `P${data.position} FINISH`;
  $('resTrackName').textContent = `${data.trackName} · ${data.laps} LAPS`;
  $('resPlace').textContent = `P${data.position}`;
  $('resTime').textContent = formatTime(data.totalTime);
  $('resBest').textContent = formatTime(data.bestLap);
  $('resTop').textContent = data.topSpeed.toFixed(1);
  $('resBoost').textContent = data.boostUsed.toFixed(1);
  $('resRecord').classList.toggle('hidden', !(data.topSpeed >= 500));
  $('resRecord').innerHTML = `<span class="chip-dot"></span> 500+ CLUB · ${data.topSpeed.toFixed(1)} KM/H TOP SPEED`;
  const wrap = $('resStandings');
  wrap.replaceChildren();
  for (const s of data.standings || []) {
    const row = document.createElement('div');
    row.className = 'stand' + (s.isPlayer ? ' me' : '');
    row.innerHTML = `<span class="st-pos">P${s.pos}</span><span class="st-num">#${s.number}</span><span class="st-name">${s.name}${s.isPlayer ? ' (YOU)' : ''}</span><span class="st-time">${s.label}</span>`;
    wrap.appendChild(row);
  }
  el.results.classList.remove('hidden');
}

function raceAgain() {
  if (state !== 'results') return;
  el.results.classList.add('hidden');
  clearInputs();
  startRace(currentTrack ? currentTrack.id : selectedTrackId);
}

function enterMenu() {
  if (race) { race.dispose(); race = null; }
  currentTrack = null;
  state = 'menu';
  clearInputs();
  hideOverlays();
  el.trackLoading.classList.add('hidden');
  el.hud.classList.add('hidden');
  el.touch.classList.add('hidden');
  el.results.classList.add('hidden');
  el.menu.classList.remove('hidden');
  el.cinema.classList.add('on');
  applyMenuLook();
  selectTrack(selectedTrackId, false);
  camera.fov = 58;
  camera.updateProjectionMatrix();
}

function togglePause() {
  if (state === 'race') {
    state = 'paused';
    clearInputs();
    pausedAt = performance.now();
    el.pause.classList.remove('hidden');
    if (el.touch) el.touch.classList.add('hidden');
  } else if (state === 'paused') {
    state = 'race';
    el.pause.classList.add('hidden');
    if (isTouch) el.touch.classList.remove('hidden');
  }
}

$('resumeBtn').addEventListener('click', togglePause);
$('restartBtn').addEventListener('click', () => { el.pause.classList.add('hidden'); clearInputs(); startRace(currentTrack ? currentTrack.id : selectedTrackId); });
$('quitBtn').addEventListener('click', enterMenu);
$('againBtn').addEventListener('click', raceAgain);
$('changeBtn').addEventListener('click', () => { el.results.classList.add('hidden'); enterMenu(); });

/* ================================================================== */
/*  FX + LOOP                                                          */
/* ================================================================== */
const hint = new THREE.Vector3();
let elapsed = 0;
let lastNow = performance.now();
let fpsAvg = 60;
let slowAccum = 0;
let totalFrames = 0;

function setFx({ speed = 0, boost = 0, flash = 0, damage = 0, menu = 0, time = 0 }) {
  fxU.uSpeed.value = speed;
  fxU.uBoost.value = boost;
  fxU.uFlashAmt.value = flash;
  fxU.uFlash.value.setRGB(1.0, 0.3, 0.2);
  fxU.uMenu.value = menu;
  fxU.uTime.value = time;
  fxU.uVignette.value = menu ? 0.5 : 0.62;
  fxU.uChroma.value = menu ? 0.35 : 0.6;
  fxU.uGrain.value = menu ? 0.016 : 0.02;
  fxU.uDesaturate.value = 0.0;
}

function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = Math.max(0.0005, (now - lastNow) / 1000);
  lastNow = now;
  const dt = Math.min(0.05, rawDt);
  elapsed += dt;
  totalFrames++;
  fpsAvg += (1 / rawDt - fpsAvg) * 0.045;

  computeControls();

  const inMenuStates = state === 'menu' || state === 'boot' || state === 'loading';
  if (inMenuStates) {
    showroom.update(dt, elapsed);
    renderPass.scene = showroom.scene;
    renderPass.camera = showroom.camera;
    setFx({ speed: 0.07, boost: 0, menu: 1, time: elapsed });
  } else if (race && currentTrack) {
    renderPass.scene = currentTrack.scene;
    renderPass.camera = camera;
    if (state === 'race' || state === 'results') {
      race.update(dt, elapsed);
      const f = race.fx;
      setFx({ speed: f.speed, boost: f.boost, flash: f.flash, damage: f.damage, menu: 0, time: elapsed });
    }
    hint.set(race.player.x, 0, race.player.z);
    currentTrack.update(dt, elapsed, hint, camera);
  }

  composer.render();

  // adaptive resolution: drop pixel ratio when the frame rate sags
  if (state === 'race' || state === 'menu') {
    if (fpsAvg < 37) slowAccum += rawDt; else slowAccum = Math.max(0, slowAccum - rawDt * 0.5);
    if (slowAccum > 3.2 && dpr > 0.8) {
      dpr = Math.max(0.75, dpr - 0.25);
      slowAccum = 0;
      resize();
      window.__APEX__ && (window.__APEX__.dpr = dpr);
    }
  }
}

/* ================================================================== */
/*  DEBUG HOOKS                                                        */
/* ================================================================== */
let debugAutopilot = false;
window.__APEX__ = {
  get state() { return state; },
  get race() { return race; },
  get track() { return currentTrack; },
  get selectedTrackId() { return selectedTrackId; },
  get paint() { return selectedPaint; },
  get fps() { return fpsAvg; },
  get frames() { return totalFrames; },
  dpr,
  tracks: TRACKS.map((t) => ({ id: t.id, name: t.name, length: t.lengthMeters, laps: t.laps })),
  startRace: (id) => { if (id) selectTrack(id, false); return startRace(id || selectedTrackId); },
  quitToMenu: () => enterMenu(),
  selectTrack: (id) => selectTrack(id, false),
  selectPaint: (i) => selectPaint(i),
  setAutopilot: (v) => { debugAutopilot = !!v; if (race) race.setAutopilot(!!v); },
  skipCountdown: () => race && race.skipCountdown(),
  teleport: (f) => race && race.teleport(f),
  forceFinish: () => race && race.forceFinish(),
  togglePause: () => togglePause(),
  setDpr: (v) => { dpr = v; resize(); window.__APEX__.dpr = dpr; },
  setCameraMode: (i) => { if (race) { for (let k = 0; k < 3; k++) { const m = race.cycleCamera(); if (m === ['CHASE', 'CLOSE', 'HOOD'][i % 3]) break; } } },
  audio, bloom, showroom, composer, speedPass, fxU,
};

/* ================================================================== */
/*  INIT                                                               */
/* ================================================================== */
async function init() {
  bootProgress(14, 'ENGAGING AERODYNAMICS…');
  await nextFrame();
  try { await document.fonts.ready; } catch (e) { /* noop */ }
  bootProgress(42, 'POLISHING 1,200-V CARBON…');
  await nextFrame();
  showroom.setLayout(W, H);
  showroom.setAccent(getTrackMeta(selectedTrackId).accent, getTrackMeta(selectedTrackId).accent2);
  selectTrack('desert', false);
  applyMenuLook();
  bootProgress(68, 'COMPILING LIGHTING & REFLECTIONS…');
  await nextFrame();
  // warm up shaders and composite one frame behind the loader
  renderPass.scene = showroom.scene;
  renderPass.camera = showroom.camera;
  showroom.update(0.016, 0.5);
  setFx({ speed: 0.07, menu: 1, time: 0.5 });
  composer.render();
  bootProgress(88, 'CALIBRATING TELEMETRY…');
  await nextFrame();
  renderer.compile(sceneForCompile(), showroom.camera);
  bootProgress(100, 'READY');
  await nextFrame();
  state = 'menu';
  el.cinema.classList.add('on');
  el.menu.classList.remove('hidden');
  el.loader.classList.add('done');
  lastNow = performance.now();
  requestAnimationFrame(frame);
  setTimeout(() => { if (state === 'menu') el.menu.classList.add('ready'); }, 60);
}
function sceneForCompile() { return showroom.scene; }

init().catch((err) => {
  console.error(err);
  bootProgress(100, 'INITIALISATION ERROR');
  el.loader.classList.add('done');
  el.webglError.classList.remove('hidden');
});
