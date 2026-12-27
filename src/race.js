import * as THREE from 'three';
import { createCar } from './car.js';
import { ROAD_HALF, WHEEL_LIMIT } from './tracks.js';
import { clamp, lerp, damp, dampAngle, wrapAngle, formatTime, mod } from './utils.js';

/* ---------------- tuning ---------------- */
const BASE_TOP = 134.0; // m/s ≈ 482 km/h without boost
const BOOST_TOP = 503.17 / 3.6; // 139.769 m/s — the record
const ACCEL = 19.5;
const BOOST_ACCEL_MULT = 1.32;
const BRAKE = 34;
const REVERSE_ACCEL = 11;
const MAX_REVERSE = 15;
const GRIP = 6.6;
const DRIFT_GRIP = 1.85;
const OFFROAD_GRIP = 3.0;
const BOOST_DRAIN = 0.145;
const BOOST_REGEN = 0.028;
const COUNTDOWN_TOTAL = 3.9;
const STEP = 0.04;

const AI_DRIVERS = [
  { number: '07', name: 'K. VOSS', paint: '#15171d', top: 0.985, corner: 18.3, react: 0.12, lane: -2.6 },
  { number: '24', name: 'A. MORETTI', paint: '#0f3fc4', top: 0.972, corner: 17.8, react: 0.2, lane: 2.4 },
  { number: '44', name: 'R. SATO', paint: '#d18b16', top: 0.962, corner: 17.3, react: 0.28, lane: -2.2 },
  { number: '11', name: 'L. BRUNO', paint: '#dfe3e8', top: 0.952, corner: 16.9, react: 0.34, lane: 2.6 },
  { number: '88', name: 'M. KELLER', paint: '#83c81b', top: 0.94, corner: 16.4, react: 0.4, lane: -2.8 },
];

const $ = (id) => document.getElementById(id);

/* ================================================================== */
export function createRaceSession({ scene, track, camera, audio, paint, controls, onFinish }) {
  const cfg = track.config;
  const laps = cfg.laps;
  const length = track.length;
  const N = track.N, ds = track.ds;
  const bonus = cfg.topSpeedBonus || 0;
  const playerTop = BASE_TOP * (1 + bonus);
  const boostTop = BOOST_TOP;

  /* ---------- cars ---------- */
  const playerCar = createCar({ color: paint.color, number: '01', isPlayer: true, showDecals: true, paintName: paint.name });
  playerCar.setNight(!!cfg.night, cfg.beam || 1);
  scene.add(playerCar.root);

  const slotPos = (slot) => track.gridSlot(slot);

  const mkState = (slot, isPlayer, extra = {}) => {
    const g = slotPos(slot);
    return {
      slot, isPlayer,
      x: g.x, z: g.z, yaw: g.yaw, yaw0: g.yaw,
      vLong: 0, vLat: 0, s: mod(g.dist, length), prevS: mod(g.dist, length),
      idx: g.idx, offset: 0, along: 0,
      laps: 0, finished: false, finishTime: 0, progress: 0,
      car: null,
      ...extra,
    };
  };

  /* ---------- player ---------- */
  const P = mkState(5, true, {
    car: playerCar,
    steer: 0, boost: 1, boosting: false, boostUse: 0, topSpeed: 0, offroad: false,
    lapStart: 0, lastLap: NaN, bestLap: NaN, lapTimes: [],
    accelLong: 0, drift: 0, braking: 0, throttle: 0, scrapeT: 0, hitCooldown: 0,
  });

  /* ---------- AI ---------- */
  const ais = AI_DRIVERS.map((d, i) => {
    const st = mkState(i, false, {
      number: d.number, name: d.name, paint: d.paint,
      v: 0, lat: 0, targetLat: d.lane, latVel: 0, launch: d.react, seedPhase: i * 1.7,
      top: d.top * BASE_TOP * (1 + bonus), corner: d.corner, steerVis: 0,
      finished: false, finishTime: 0, laps: 0,
      react: d.react, baseLane: d.lane,
    });
    const car = createCar({ color: d.paint, number: d.number, isPlayer: false, showDecals: true, paintName: '' });
    car.setNight(!!cfg.night, cfg.beam || 1);
    scene.add(car.root);
    st.car = car;
    placeAI(st, 0);
    return st;
  });
  // reset player initial visual
  P.car.root.position.set(P.x, 0.015, P.z);
  P.car.root.rotation.y = P.yaw;

  /* ---------- precompute per-frame speed hints ---------- */
  const cornerLimit = (frac) => {
    // used by AI + autopilot: curvature-limited speed
    const k = Math.max(track.frames[idxOf(frac)].kSmooth, 0.0006);
    return Math.sqrt(frac / k);
  };
  function idxOf(i) { return ((i % N) + N) % N; }

  function aiCornerSpeed(i, corner) {
    const k = Math.max(track.frames[idxOf(i)].kSmooth, 0.0005);
    return Math.sqrt(corner / k);
  }

  // starting-grid freeze
  let state = 'countdown';
  let cdTime = COUNTDOWN_TOTAL;
  let cdShown = 0;
  let raceTime = 0;
  let finishTimer = 0;
  let goFlash = 0;
  let elapsedLocal = 0;
  let finishData = null;
  let position = 6;
  let wrongWayT = 0;
  let lastStandings = [];

  /* ---------- sparks ---------- */
  const SPARK_COUNT = 56;
  const sparkPos = new Float32Array(SPARK_COUNT * 3).fill(-999);
  const sparks = Array.from({ length: SPARK_COUNT }, () => ({ life: 0, vx: 0, vy: 0, vz: 0 }));
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkMat = new THREE.PointsMaterial({
    color: new THREE.Color(1.0, 0.62, 0.22).multiplyScalar(3.2), size: 0.24, transparent: true, opacity: 0.95,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, sizeAttenuation: true,
  });
  const sparkPts = new THREE.Points(sparkGeo, sparkMat);
  sparkPts.frustumCulled = false;
  scene.add(sparkPts);
  let sparkHead = 0;
  function emitSparks(x, y, z, vx, vz, count = 6) {
    for (let n = 0; n < count; n++) {
      const i = sparkHead;
      sparkHead = (sparkHead + 1) % SPARK_COUNT;
      const s = sparks[i];
      s.life = 0.28 + Math.random() * 0.35;
      s.vx = vx * 0.35 + (Math.random() - 0.5) * 9;
      s.vy = 1.5 + Math.random() * 5.5;
      s.vz = vz * 0.35 + (Math.random() - 0.5) * 9;
      sparkPos[i * 3] = x; sparkPos[i * 3 + 1] = y; sparkPos[i * 3 + 2] = z;
    }
  }
  function updateSparks(dt) {
    let any = false;
    for (let i = 0; i < SPARK_COUNT; i++) {
      const s = sparks[i];
      if (s.life <= 0) continue;
      any = true;
      s.life -= dt;
      if (s.life <= 0) { sparkPos[i * 3 + 1] = -999; continue; }
      s.vy -= 16 * dt;
      sparkPos[i * 3] += s.vx * dt;
      sparkPos[i * 3 + 1] += s.vy * dt;
      sparkPos[i * 3 + 2] += s.vz * dt;
      if (sparkPos[i * 3 + 1] < 0.02) { sparkPos[i * 3 + 1] = 0.02; s.vy *= -0.35; }
    }
    if (any) sparkGeo.attributes.position.needsUpdate = true;
  }

  /* ---------- camera state ---------- */
  const CAM_MODES = ['CHASE', 'CLOSE', 'HOOD'];
  let camMode = 0;
  const camPos = new THREE.Vector3(P.x - Math.sin(P.yaw) * 8, 2.6, P.z - Math.cos(P.yaw) * 8);
  const camLook = new THREE.Vector3(P.x, 1.0, P.z);
  let camFov = 58;
  let camShake = 0, camRoll = 0, boostSm = 0, speedSm = 0;
  let camAnchorX = P.x, camAnchorZ = P.z;
  let baseFov = 58;
  camera.fov = camFov;
  camera.updateProjectionMatrix();
  camera.position.copy(camPos);
  camera.lookAt(camLook);

  /* ---------- fx / stats ---------- */
  const fx = { speed: 0, boost: 0, flash: 0, flashColor: new THREE.Color(1, 0.25, 0.2), damage: 0 };
  let flashAmt = 0;

  /* ---------- DOM refs ---------- */
  const el = {
    pos: $('hudPos'), lap: $('hudLap'), laps: $('hudLaps'), trackName: $('hudTrackName'), mapName: $('hudMapName'),
    time: $('hudTime'), last: $('hudLast'), best: $('hudBest'),
    boostPct: $('hudBoostPct'), boostFill: $('hudBoostFill'), boostPanel: document.querySelector('.hud-boost'), power: $('hudPower'),
    speed: $('hudSpeed'), arc: $('hudSpeedArc'), kw: $('hudKw'), cam: $('hudCam'), mode: $('hudMode'),
    countdown: $('countdown'), center: $('centerMsg'), warn: $('warnMsg'), ticks: $('speedTicks'), minimap: $('minimap'),
  };
  el.laps.textContent = String(laps);
  el.trackName.textContent = cfg.short.toUpperCase();
  el.mapName.textContent = cfg.short.toUpperCase();

  /* ---------- speed gauge ticks ---------- */
  if (el.ticks) {
    const ns = 'http://www.w3.org/2000/svg';
    const GAUGE_MAX = 520;
    for (let v = 0; v <= 500; v += 100) {
      const a = ((135 + 270 * (v / GAUGE_MAX)) * Math.PI) / 180;
      const major = v % 100 === 0;
      const r0 = 114, r1 = major ? 122 : 118;
      const ln = document.createElementNS(ns, 'line');
      ln.setAttribute('x1', 130 + Math.cos(a) * r0);
      ln.setAttribute('y1', 130 + Math.sin(a) * r0);
      ln.setAttribute('x2', 130 + Math.cos(a) * r1);
      ln.setAttribute('y2', 130 + Math.sin(a) * r1);
      el.ticks.appendChild(ln);
      const tx = document.createElementNS(ns, 'text');
      tx.setAttribute('x', 130 + Math.cos(a) * 96);
      tx.setAttribute('y', 130 + Math.sin(a) * 96 + 3.5);
      tx.textContent = v === 0 ? '0' : `${v}`;
      el.ticks.appendChild(tx);
    }
  }
  const ARC_LEN = 508.94;

  /* ---------- minimap ---------- */
  const mm = el.minimap ? el.minimap.getContext('2d') : null;
  const MM_W = 440, MM_PAD = 34;
  const b = track.bounds;
  const spanX = Math.max(1, b.maxX - b.minX), spanZ = Math.max(1, b.maxZ - b.minZ);
  const mmScale = Math.min((MM_W - MM_PAD * 2) / spanX, (MM_W - MM_PAD * 2) / spanZ);
  const mmCX = (b.minX + b.maxX) / 2, mmCZ = (b.minZ + b.maxZ) / 2;
  const toMap = (x, z) => [MM_W / 2 + (x - mmCX) * mmScale, MM_W / 2 + (z - mmCZ) * mmScale];
  const mmPath = [];
  for (let i = 0; i < N; i += 3) mmPath.push(toMap(track.frames[i].p.x, track.frames[i].p.z));
  const mmStartA = toMap(track.frames[0].p.x + track.frames[0].r.x * ROAD_HALF, track.frames[0].p.z + track.frames[0].r.z * ROAD_HALF);
  const mmStartB = toMap(track.frames[0].p.x - track.frames[0].r.x * ROAD_HALF, track.frames[0].p.z - track.frames[0].r.z * ROAD_HALF);

  function drawMinimap() {
    if (!mm) return;
    mm.clearRect(0, 0, MM_W, MM_W);
    mm.lineJoin = 'round'; mm.lineCap = 'round';
    mm.beginPath();
    mmPath.forEach(([x, y], i) => (i === 0 ? mm.moveTo(x, y) : mm.lineTo(x, y)));
    mm.closePath();
    mm.strokeStyle = 'rgba(255,255,255,0.14)'; mm.lineWidth = 16; mm.stroke();
    mm.strokeStyle = 'rgba(10,12,20,0.9)'; mm.lineWidth = 9; mm.stroke();
    mm.strokeStyle = cfg.accent; mm.lineWidth = 2.6; mm.globalAlpha = 0.95; mm.stroke(); mm.globalAlpha = 1;
    // start line
    mm.beginPath(); mm.moveTo(mmStartA[0], mmStartA[1]); mm.lineTo(mmStartB[0], mmStartB[1]);
    mm.strokeStyle = '#ffffff'; mm.lineWidth = 4; mm.stroke();
    // AI
    for (const a of ais) {
      const [x, y] = toMap(a.x, a.z);
      mm.beginPath(); mm.arc(x, y, 7, 0, Math.PI * 2);
      mm.fillStyle = a.paint; mm.fill();
      mm.lineWidth = 2; mm.strokeStyle = 'rgba(0,0,0,0.6)'; mm.stroke();
    }
    // player arrow
    const [px, py] = toMap(P.x, P.z);
    mm.save();
    mm.translate(px, py);
    mm.rotate(Math.PI / 2 - P.yaw);
    mm.beginPath(); mm.moveTo(15, 0); mm.lineTo(-10, 9); mm.lineTo(-5, 0); mm.lineTo(-10, -9); mm.closePath();
    mm.fillStyle = '#ffffff'; mm.shadowColor = cfg.accent; mm.shadowBlur = 14; mm.fill();
    mm.lineWidth = 2; mm.strokeStyle = cfg.accent; mm.stroke();
    mm.restore();
  }

  /* ---------- helpers ---------- */
  let centerTimer = null;
  function showCenter(title, sub, cls = '') {
    if (!el.center) return;
    const bEl = el.center.querySelector('b');
    const sEl = el.center.querySelector('span');
    bEl.textContent = title;
    sEl.textContent = sub || '';
    sEl.style.display = sub ? '' : 'none';
    el.center.className = `show ${cls}`;
    clearTimeout(centerTimer);
    centerTimer = setTimeout(() => { el.center.className = cls; }, 2300);
  }

  function spawnCountdownNumber(txt, isGo = false) {
    if (!el.countdown) return;
    const d = document.createElement('div');
    d.className = 'cd-num' + (isGo ? ' go' : '');
    d.textContent = txt;
    el.countdown.replaceChildren(d);
  }

  function playerHeading() {
    return { x: Math.sin(P.yaw), z: Math.cos(P.yaw) };
  }

  /* ================================================================ */
  /*  PLAYER PHYSICS                                                  */
  /* ================================================================ */
  function stepPlayer(dt) {
    const ctl = controls;
    let steerIn = clamp(ctl.steer || 0, -1, 1);
    let throttle = clamp(ctl.throttle || 0, 0, 1);
    let brake = clamp(ctl.brake || 0, 0, 1);
    const wantDrift = !!ctl.drift && P.vLong > 6;
    const wantBoost = !!ctl.boost && P.boost > 0.02 && throttle > 0.1 && P.vLong > 2;

    // Autopilot (debug/demo): overrides inputs with its own driving
    if (autopilot) {
      const ap = autopilotControl();
      steerIn = ap.steer; throttle = ap.throttle; brake = ap.brake; ctl.boost = ap.boost; ctl.drift = false;
    }

    // Reset
    if (ctl.resetRequested) {
      ctl.resetRequested = false;
      resetPlayer();
      return;
    }

    // Boost meter
    if (wantBoost) {
      if (!P.boosting) audio.whoosh();
      P.boosting = true;
      P.boost = Math.max(0, P.boost - BOOST_DRAIN * dt);
      P.boostUse += dt;
      if (P.boost <= 0.001) P.boost = 0;
    } else {
      P.boosting = false;
      P.boost = Math.min(1, P.boost + BOOST_REGEN * dt);
    }

    // Steering angle smoothing
    P.steer = damp(P.steer, steerIn, 8.5, dt);
    const vAbs = Math.abs(P.vLong);
    const speedN = clamp(vAbs / boostTop, 0, 1);
    const offroadNow = Math.abs(P.offset) > ROAD_HALF + 0.15;
    P.offroad = offroadNow;

    // Yaw rate: positive = left
    let yawRate = P.steer * clamp(18 / Math.max(vAbs, 12), 0.55, 2.25);
    if (wantDrift) yawRate *= 1.14;
    if (P.vLong < 0) yawRate = -yawRate;
    yawRate *= clamp(vAbs / 3.5, 0, 1) * (offroadNow ? 0.86 : 1);
    P.yaw = wrapAngle(P.yaw + yawRate * dt);

    // Longitudinal forces
    const vLim = P.boosting ? boostTop : playerTop;
    let aLong = 0;
    P.throttle = throttle; P.braking = brake; P.drift = wantDrift ? 1 : 0;

    if (P.vLong >= -0.2) {
      if (throttle > 0) {
        const accel = ACCEL * (P.boosting ? BOOST_ACCEL_MULT : 1) * (offroadNow ? 0.62 : 1);
        const ratio = clamp(P.vLong / vLim, 0, 1);
        aLong += throttle * accel * (1 - ratio * ratio);
      }
      if (brake > 0) {
        if (P.vLong > 0.8) aLong -= brake * BRAKE;
        else {
          // rolling into reverse
          aLong -= brake * REVERSE_ACCEL;
          if (P.vLong > 0) P.vLong = 0;
        }
      }
      if (P.vLong > vLim) {
        // over the limiter: bleed off smoothly
        aLong -= (P.vLong - vLim) * 0.6;
      }
    } else {
      // reversing
      if (brake > 0) aLong -= brake * REVERSE_ACCEL;
      if (throttle > 0) aLong += throttle * BRAKE * 0.8;
      if (P.vLong < -MAX_REVERSE) aLong += (-MAX_REVERSE - P.vLong) * 2.0;
      P.vLong = Math.min(P.vLong, -0.2);
    }
    // coasting drag
    if (throttle < 0.02 && P.vLong > 0.2) aLong -= 0.75 + P.vLong * 0.008;
    if (offroadNow) aLong -= P.vLong * 0.085;
    if (wantDrift) aLong -= P.vLong * 0.035;
    // grip scrub
    aLong -= Math.abs(P.vLat) * 0.035;

    P.accelLong = aLong;
    P.vLong = Math.max(-MAX_REVERSE, P.vLong + aLong * dt);

    // Lateral slip
    const grip = wantDrift ? DRIFT_GRIP : offroadNow ? OFFROAD_GRIP : GRIP;
    P.vLat += yawRate * P.vLong * dt;
    P.vLat *= Math.exp(-grip * dt);
    P.vLat = clamp(P.vLat, -34, 34);

    // Integrate position
    const fwd = playerHeading();
    const rightX = -Math.cos(P.yaw), rightZ = Math.sin(P.yaw);
    let nx = P.x + (fwd.x * P.vLong + rightX * P.vLat) * dt;
    let nz = P.z + (fwd.z * P.vLong + rightZ * P.vLat) * dt;

    // Track-relative coordinates
    let near = track.nearest({ x: nx, z: nz }, P.idx, 28);
    let offset = near.offset;
    let along = near.along;
    const f = near.frame;
    P.offroad = Math.abs(offset) > ROAD_HALF + 0.15;

    // Wall collision
    P.hitCooldown = Math.max(0, P.hitCooldown - dt);
    if (Math.abs(offset) > WHEEL_LIMIT) {
      const side = Math.sign(offset);
      offset = side * WHEEL_LIMIT;
      const outward = P.vLat * side;
      nx = f.p.x + f.t.x * along + f.r.x * offset;
      nz = f.p.z + f.t.z * along + f.r.z * offset;
      if (outward > 1.0) {
        const force = clamp(outward / 22, 0.12, 1);
        P.vLat = -P.vLat * 0.16;
        P.vLong *= 1 - 0.16 * force;
        const tangentYaw = Math.atan2(f.t.x, f.t.z);
        const backwards = Math.cos(P.yaw - tangentYaw) < 0;
        const targetYaw = backwards ? wrapAngle(tangentYaw + Math.PI) : tangentYaw;
        P.yaw = wrapAngle(P.yaw + wrapAngle(targetYaw - P.yaw) * clamp(0.12 + force * 0.42, 0, 0.55));
        // sparks + feedback
        const px = f.p.x + f.r.x * offset, pz = f.p.z + f.r.z * offset;
        const tx = fwd.x * P.vLong + rightX * P.vLat, tz = fwd.z * P.vLong + rightZ * P.vLat;
        emitSparks(px - f.r.x * side * 0.2, 0.45, pz - f.r.z * side * 0.2, tx, tz, Math.round(6 + force * 16));
        camShake = Math.min(1.4, camShake + 0.35 + force * 0.8);
        flashAmt = Math.max(flashAmt, 0.18 + force * 0.22);
        if (P.hitCooldown <= 0 && outward > 2.5) {
          audio.crash(clamp(outward / 20, 0.25, 1));
          P.hitCooldown = 0.35;
        }
      } else {
        P.vLat *= 0.25;
      }
    } else if (Math.abs(offset) > WHEEL_LIMIT - 0.06 && vAbs > 8) {
      // wall scrape before hard contact
      P.scrapeT -= dt;
      if (P.scrapeT <= 0) {
        P.scrapeT = 0.045;
        const side = Math.sign(offset);
        emitSparks(P.x + f.r.x * side * 0.8, 0.3, P.z + f.r.z * side * 0.8, fwd.x * P.vLong * 0.3, fwd.z * P.vLong * 0.3, 2);
      }
      P.vLong *= 1 - 0.25 * dt;
    }

    P.x = nx; P.z = nz; P.idx = near.idx; P.offset = offset; P.along = along;
    P.car.root.position.set(P.x, 0.015, P.z);
    P.car.root.rotation.y = P.yaw;

    // visual roll / pitch / wheels
    const roll = clamp(-P.steer * yawRate * 0.014 - P.vLat * 0.006, -0.09, 0.09);
    const pitch = clamp(aLong * 0.0022, -0.035, 0.045);
    P.car.updateVisual(dt, P.vLong, P.steer, roll, pitch);
    P.car.setBrake(brake > 0.05 ? 1 : 0);

    // progress and laps
    P.prevS = P.s;
    P.s = mod(near.idx * ds + along, length);
    if (state === 'racing') {
      if (P.prevS > length * 0.72 && P.s < length * 0.28 && P.vLong > 0) completePlayerLap();
      else if (P.prevS < length * 0.28 && P.s > length * 0.72 && P.vLong < -1) {
        // reversing over the line
        P.laps = Math.max(0, P.laps - 1);
      }
    }
    P.progress = P.laps * length + P.s;

    // top speed
    const kmh = P.vLong * 3.6;
    if (kmh > P.topSpeed) P.topSpeed = kmh;

    // wrong way
    const fwdDot = fwd.x * f.t.x + fwd.z * f.t.z;
    if (state === 'racing' && fwdDot < -0.35 && P.vLong > 4) wrongWayT += dt; else wrongWayT = 0;
    if (el.warn) el.warn.classList.toggle('on', wrongWayT > 1.0);
  }

  function completePlayerLap() {
    const lapTime = raceTime - P.lapStart;
    P.lapStart = raceTime;
    P.laps += 1;
    P.lapTimes.push(lapTime);
    P.lastLap = lapTime;
    if (!isFinite(P.bestLap) || lapTime < P.bestLap) P.bestLap = lapTime;
    audio.click();
    if (P.laps >= laps) {
      P.finished = true;
      P.finishTime = raceTime;
      finishRace();
    } else if (P.laps === laps - 1) {
      showCenter('FINAL LAP', `${formatTime(lapTime)} · PUSH FOR THE RECORD`);
    } else {
      showCenter(`LAP ${P.laps + 1} / ${laps}`, `LAP TIME ${formatTime(lapTime)}`);
    }
  }

  function resetPlayer() {
    const f = track.frames[P.idx];
    const ty = Math.atan2(f.t.x, f.t.z);
    P.x = f.p.x; P.z = f.p.z; P.yaw = ty;
    P.vLong = 0; P.vLat = 0; P.steer = 0; P.offset = 0; P.along = 0;
    P.s = P.idx * ds; P.prevS = P.s;
    P.car.root.position.set(P.x, 0.015, P.z);
    P.car.root.rotation.y = P.yaw;
    P.car.resetVisual();
    camPos.set(P.x - f.t.x * 8, 2.6, P.z - f.t.z * 8);
    camLook.set(P.x, 1.0, P.z);
    camAnchorX = P.x; camAnchorZ = P.z;
    camShake = 0;
    wrongWayT = 0;
    P.vLat = 0;
  }

  /* ================================================================ */
  /*  AUTOPILOT (used for testing + optional attract demo)             */
  /* ================================================================ */
  let autopilot = false;
  function targetSpeedAt(s, corner, top, brakeAhead = 17.5) {
    // minimum allowed speed now considering upcoming corners
    let best = top;
    const steps = 26;
    for (let k = 0; k <= steps; k++) {
      const idx = mod(Math.round((s + k * ds) / ds), N);
      const vc = Math.min(top, aiCornerSpeed(idx, corner));
      const allowed = Math.sqrt(vc * vc + 2 * brakeAhead * k * ds);
      if (allowed < best) best = allowed;
    }
    return best;
  }
  function autopilotControl() {
    const sAhead = P.s + 16 + Math.abs(P.vLong) * 0.42;
    const f = track.frameAtDist(sAhead);
    const off = clamp(P.offset * -0.35, -2.2, 2.2) + Math.sin(P.s * 0.004) * 1.2;
    const lx = f.x + f.rx * off, lz = f.z + f.rz * off;
    const wantYaw = Math.atan2(lx - P.x, lz - P.z);
    const steer = clamp(wrapAngle(wantYaw - P.yaw) * 2.6, -1, 1);
    const vt = targetSpeedAt(P.s, 19.2, boostTop, 18.5);
    const v = P.vLong;
    let throttle = 0, brake = 0, boost = false;
    if (v < vt - 0.6) throttle = 1;
    if (v > vt + 1.2) brake = clamp((v - vt) / 9, 0.15, 1);
    if (v > vt + 8) { throttle = 0; brake = 1; }
    // only boost on straights when near top speed
    const straightAhead = track.frames[mod(P.idx + 22, N)].kAbs < 0.006 && track.frames[mod(P.idx + 40, N)].kAbs < 0.007;
    if (straightAhead && P.boost > 0.35 && v > 78 && Math.abs(steer) < 0.25 && !P.offroad) { boost = true; throttle = 1; brake = 0; }
    return { steer, throttle, brake, boost };
  }

  /* ================================================================ */
  /*  AI                                                              */
  /* ================================================================ */
  let playerProgressCache = 0;
  function placeAI(a, dt) {
    const f = track.frameAtDist(a.s);
    a.x = f.x + f.rx * a.lat;
    a.z = f.z + f.rz * a.lat;
    a.idx = Math.floor(mod(a.s / ds, N));
    a.along = mod(a.s, ds);
    a.offset = a.lat;
    const baseYaw = Math.atan2(f.tx, f.tz);
    const yawFromLat = Math.atan2(a.latVel, Math.max(a.v, 12));
    a.yaw = baseYaw - yawFromLat;
    a.car.root.position.set(a.x, 0.015, a.z);
    a.car.root.rotation.y = a.yaw;
  }

  function stepAI(a, dt) {
    if (state === 'countdown') {
      a.v = 0;
      placeAI(a, dt);
      return;
    }
    // launch delay after GO
    let launchBoost = 1;
    if (a.launch > 0) {
      a.launch -= dt;
      launchBoost = 0;
    }
    const gapPlayer = (a.laps * length + a.s) - playerProgressCache;
    // gentle rubber band keeps the pack close without being obvious
    let rb = 1;
    if (gapPlayer > 140) rb = 0.955; else if (gapPlayer < -160) rb = 1.035;
    else if (gapPlayer > 60) rb = 0.98;
    let top = a.top * rb;
    let corner = a.corner * (gapPlayer < -100 ? 1.03 : 1);

    // corner-speed planning
    const vt = targetSpeedAt(a.s, corner, top, 16.5) * launchBoost;
    const aAcc = 16.5 * (1 - clamp(a.v / Math.max(top, 1), 0, 1) ** 2) * launchBoost;
    if (state === 'finished') {
      // cool-down lap
      if (a.v > 46) a.v -= 12 * dt; else if (a.v < 44) a.v += 6 * dt;
    } else if (a.v < vt) {
      a.v = Math.min(vt, a.v + aAcc * dt);
    } else {
      a.v = Math.max(vt, a.v - 27 * dt);
    }
    if (!a.finished && state === 'finished') a.v = Math.min(a.v, 60);

    const prevS = a.s;
    a.s = mod(a.s + a.v * dt, length);

    // lane selection: base lane + gentle weave + avoid player
    let target = a.baseLane + Math.sin(elapsedLocal * 0.22 + a.seedPhase) * 1.3;
    if (state !== 'finished') {
      const dS = mod(P.s - a.s + length / 2, length) - length / 2; // + means player ahead
      if (Math.abs(dS) < 10 && Math.abs(P.offset - a.lat) < 3.2) {
        // steer around the player
        target = clamp(a.lat + (P.offset > a.lat ? -1 : 1) * 3.6, -5.6, 5.6);
      } else {
        target = clamp(target, -5.4, 5.4);
      }
    }
    const newLat = damp(a.lat, target, 1.1, dt);
    a.latVel = (newLat - a.lat) / Math.max(dt, 0.001);
    a.lat = newLat;

    a.steerVis = damp(a.steerVis, clamp(-a.latVel * 0.12 - f_k(a.s) * 8, -0.6, 0.6), 5, dt);
    placeAI(a, dt);
    a.car.updateVisual(dt, a.v, a.steerVis, clamp(f_k(a.s) * a.v * a.v * 0.0012, -0.06, 0.06), 0);
    a.car.setBrake(a.v > vt + 0.5 ? 1 : 0);

    // lap counting
    if (!a.finished && prevS > length * 0.72 && a.s < length * 0.28 && state !== 'countdown') {
      a.laps += 1;
      if (a.laps >= laps) {
        a.finished = true;
        a.finishTime = raceTime;
      }
    }
  }
  function f_k(s) {
    return track.frames[mod(Math.round(s / ds), N)].kSmooth;
  }

  /* ================================================================ */
  /*  STANDINGS + FINISH                                              */
  /* ================================================================ */
  function computeStandings() {
    const entries = [];
    for (const a of ais) {
      entries.push({
        name: a.name, number: a.number, paint: a.paint, isPlayer: false, car: a,
        finished: a.finished, finishTime: a.finishTime, progress: Math.min(a.laps, laps) * length + a.s, speed: a.v,
      });
    }
    entries.push({
      name: 'YOU', number: '01', paint: paint.color, isPlayer: true, car: P,
      finished: P.finished, finishTime: P.finishTime, progress: Math.min(P.laps, laps) * length + P.s, speed: Math.max(P.vLong, 12),
    });
    entries.sort((a, b2) => {
      if (a.finished && b2.finished) return a.finishTime - b2.finishTime;
      if (a.finished) return -1;
      if (b2.finished) return 1;
      return b2.progress - a.progress;
    });
    // gaps
    const leader = entries[0];
    const leaderTime = leader.finished ? leader.finishTime : raceTime + (laps * length - leader.progress) / Math.max(leader.speed, 30);
    entries.forEach((e, i) => {
      e.pos = i + 1;
      if (e.finished) {
        e.time = e.finishTime;
        e.gapSec = e.finishTime - leaderTime;
        e.timeLabel = i === 0 ? formatTime(e.finishTime) : (e.finishTime - entries[0].finishTime <= 0.0001 ? formatTime(e.finishTime) : formatGap(e.finishTime - entries[0].finishTime));
      } else {
        const remaining = laps * length - e.progress;
        e.time = raceTime + remaining / Math.max(e.speed, 30);
        e.gapSec = e.time - leaderTime;
        e.timeLabel = `+${Math.max(0, e.gapSec).toFixed(2)}s`;
      }
    });
    return entries;
  }

  function finishRace() {
    if (state === 'finished') return;
    state = 'finished';
    finishTimer = 1.7;
    // freeze final standings using current progress (AI who already finished keep their time)
    lastStandings = computeStandings();
    position = lastStandings.find((e) => e.isPlayer)?.pos || position;
    // For unfinished cars in results, estimate their final time from current gap
    const winnerTime = lastStandings[0].finished ? lastStandings[0].finishTime : raceTime;
    finishData = {
      position,
      total: lastStandings.length,
      totalTime: raceTime,
      bestLap: P.bestLap,
      topSpeed: P.topSpeed,
      boostUsed: P.boostUse,
      laps,
      trackName: cfg.name,
      trackId: cfg.id,
      standings: lastStandings.map((e) => ({
        pos: e.pos, name: e.name, number: e.number, isPlayer: e.isPlayer, paint: e.paint,
        label: e.isPlayer
          ? (e.finished ? formatTime(P.finishTime) : (e.pos === 1 ? formatTime(raceTime) : `+${Math.max(0, e.time - winnerTime).toFixed(2)}s`))
          : (e.finished ? (e.pos === 1 ? formatTime(e.finishTime) : formatGap(e.finishTime - lastStandings[0].finishTime)) : (e.pos === 1 ? formatTime(raceTime) : `+${Math.max(0, e.time - winnerTime).toFixed(2)}s`)),
      })),
    };
    showCenter('FINISH', position === 1 ? 'P1 · RECORD TERRITORY' : `P${position} · RACE COMPLETE`, 'finish');
    audio.finish(position === 1);
    setStartLights(0);
  }

  function setStartLights(s) {
    track.setStartLights(s);
  }

  /* ================================================================ */
  /*  CAMERA                                                          */
  /* ================================================================ */
  function updateCamera(dt) {
    const mode = CAM_MODES[camMode];
    const fwd = playerHeading();
    const speedF = clamp(P.vLong / boostTop, 0, 1);
    const bp = boostSm;
    const cx = P.x, cy = 0.015, cz = P.z;

    // feed the car's frame-to-frame movement straight into the rig so the spring
    // never stretches with speed (otherwise the car drifts away from the camera)
    const adx = P.x - camAnchorX, adz = P.z - camAnchorZ;
    if (Math.abs(adx) < 6 && Math.abs(adz) < 6) {
      camPos.x += adx; camPos.z += adz;
      camLook.x += adx; camLook.z += adz;
    }
    camAnchorX = P.x; camAnchorZ = P.z;

    let tx, ty, tz, lx, ly, lz, targetFov, lambda;
    if (mode === 'HOOD') {
      tx = cx + fwd.x * 0.42; ty = cy + 1.12; tz = cz + fwd.z * 0.42;
      lx = cx + fwd.x * 34; ly = cy + 1.02; lz = cz + fwd.z * 34;
      targetFov = 66 + speedF * 12 + bp * 5;
      lambda = 26;
    } else if (mode === 'CLOSE') {
      const back = 5.1 + speedF * 0.9 + bp * 0.5;
      tx = cx - fwd.x * back; ty = cy + 1.7 + speedF * 0.22; tz = cz - fwd.z * back;
      lx = cx + fwd.x * (7 + speedF * 8); ly = cy + 0.85; lz = cz + fwd.z * (7 + speedF * 8);
      targetFov = 60 + speedF * 15 + bp * 6;
      lambda = 7.5;
    } else {
      const back = 7.4 + speedF * 1.7 + bp * 0.9;
      tx = cx - fwd.x * back; ty = cy + 2.4 + speedF * 0.45; tz = cz - fwd.z * back;
      lx = cx + fwd.x * (7 + speedF * 10); ly = cy + 1.05; lz = cz + fwd.z * (7 + speedF * 10);
      targetFov = 56 + speedF * 16 + bp * 6;
      lambda = 5.4 + speedF * 2.2;
    }
    const k = 1 - Math.exp(-lambda * dt);
    camPos.x += (tx - camPos.x) * k; camPos.y += (ty - camPos.y) * k; camPos.z += (tz - camPos.z) * k;
    const kl = 1 - Math.exp(-(lambda + 2.5) * dt);
    camLook.x += (lx - camLook.x) * kl; camLook.y += (ly - camLook.y) * kl; camLook.z += (lz - camLook.z) * kl;

    camShake = Math.max(0, camShake - dt * 2.6);
    const shake = camShake * 0.22 + (mode === 'HOOD' ? speedF * 0.012 + bp * 0.03 : speedF * 0.02 * speedF + bp * 0.03) + (P.offroad ? 0.035 * clamp(speedF * 2, 0, 1) : 0);
    const time = elapsedLocal;
    const shx = (Math.sin(time * 47.3) + Math.sin(time * 23.1 + 1.2)) * 0.5 * shake;
    const shy = (Math.sin(time * 53.7 + 0.4) + Math.sin(time * 31.9)) * 0.5 * shake;

    camera.position.set(camPos.x + shx, Math.max(0.35, camPos.y + shy), camPos.z - shx * 0.5);
    camera.lookAt(camLook.x + shx * 0.6, camLook.y + shy * 0.6, camLook.z);
    // roll into the turn + camera shake roll
    camRoll = damp(camRoll, clamp(-P.steer * 0.03 * clamp(Math.abs(P.vLong) / 60, 0, 1) - P.vLat * 0.0016, -0.05, 0.05) + shx * 0.03, 6, dt);
    camera.rotateZ(camRoll);

    camFov = damp(camFov, targetFov, 3.2, dt);
    if (Math.abs(camera.fov - camFov) > 0.01) {
      camera.fov = camFov;
      camera.updateProjectionMatrix();
    }
    if (el.cam) el.cam.textContent = mode;
  }

  /* ================================================================ */
  /*  MAIN UPDATE                                                     */
  /* ================================================================ */
  let hudSpeedShown = -1;
  let lastPos = 0;

  function update(dt, elapsed) {
    elapsedLocal = elapsed;
    const canDrive = state === 'racing';

    // Countdown
    if (state === 'countdown') {
      cdTime -= dt;
      const n = Math.max(0, Math.ceil(cdTime / 1.3));
      if (cdTime <= 0) {
        state = 'racing';
        raceTime = 0;
        P.lapStart = 0;
        spawnCountdownNumber('GO!', true);
        setStartLights('go');
        audio.beep('go');
        goFlash = 1;
        showCenter('GREEN FLAG', '503.17 KM/H IS WAITING', 'final');
        setTimeout(() => { if (state !== 'countdown') { el.countdown && el.countdown.replaceChildren(); } }, 900);
        setTimeout(() => { if (state === 'racing' || state === 'finished') setStartLights(0); }, 2200);
      } else if (n !== cdShown) {
        cdShown = n;
        spawnCountdownNumber(String(n));
        setStartLights(5 - (n - 1) * 2);
        audio.beep('count');
        if (n === 1) showCenter('FINAL CALL', 'HOLD SHIFT FOR XTREME BOOST', 'final');
        else if (n === 3) showCenter(cfg.short.toUpperCase(), `${laps} LAPS · ${(length / 1000).toFixed(2)} KM`, '');
      }
    }

    if (goFlash > 0) goFlash = Math.max(0, goFlash - dt * 1.2);

    if (state === 'racing') {
      raceTime += dt;
    }

    // Player input only when racing
    if (canDrive) {
      stepPlayer(dt);
    } else if (state === 'countdown') {
      // hold on grid; smooth engine revs with throttle
      P.throttle = clamp(controls.throttle || 0, 0, 1);
      P.car.setBrake(0.15 + 0.2 * P.throttle);
      P.car.updateVisual(dt, 0, 0, 0, 0.006 * P.throttle);
      if (el.warn) el.warn.classList.remove('on');
    } else if (state === 'finished') {
      // coast to a stop
      if (autopilot) { const ap = autopilotControl(); controls.steer = ap.steer; controls.throttle = 0; controls.brake = 0.3; }
      P.boost = Math.min(1, P.boost + BOOST_REGEN * dt);
      P.boosting = false;
      stepPlayer(dt);
      finishTimer -= dt;
      if (finishTimer <= 0 && finishData) {
        const d = finishData; finishData = null;
        onFinish && onFinish(d);
      }
    }

    // Standings + AI
    playerProgressCache = Math.min(P.laps, laps) * length + P.s;
    for (const a of ais) stepAI(a, dt);
    const standings = computeStandings();
    const myPos = standings.find((s) => s.isPlayer)?.pos || 6;
    if (state !== 'countdown' && myPos !== lastPos) {
      lastPos = myPos;
      position = myPos;
    }
    position = myPos;

    // camera + fx
    boostSm = damp(boostSm, P.boosting ? 1 : 0, 5, dt);
    speedSm = damp(speedSm, clamp(P.vLong / boostTop, 0, 1), 4, dt);
    updateCamera(dt);
    updateSparks(dt);

    flashAmt = Math.max(0, flashAmt - dt * 2.2);
    fx.speed = clamp((P.vLong * 3.6 - 90) / 420, 0, 1);
    fx.boost = boostSm;
    fx.flash = flashAmt;
    fx.flashColor.setRGB(1.0, 0.32, 0.22);
    fx.damage = camShake;

    // Audio
    audio.update({
      speedFrac: clamp(P.vLong / boostTop, 0, 1.1),
      throttle: P.throttle, boost: boostSm, active: state !== 'countdown' || P.throttle > 0.2,
      braking: P.braking,
    });

    // HUD text
    const kmh = Math.max(0, Math.round(P.vLong * 3.6));
    if (kmh !== hudSpeedShown) {
      hudSpeedShown = kmh;
      el.speed.textContent = String(kmh);
      const frac = clamp((P.vLong * 3.6) / 520, 0, 1);
      el.arc.style.strokeDashoffset = String(ARC_LEN * (1 - frac));
    }
    el.pos.textContent = String(position);
    el.lap.textContent = String(Math.min(laps, P.laps + 1));
    el.time.textContent = formatTime(Math.max(0, raceTime));
    el.last.textContent = isFinite(P.lastLap) ? formatTime(P.lastLap) : '--:--.---';
    el.best.textContent = isFinite(P.bestLap) ? formatTime(P.bestLap) : '--:--.---';
    const pct = Math.round(P.boost * 100);
    el.boostPct.textContent = `${pct}%`;
    el.boostFill.style.width = `${P.boost * 100}%`;
    el.boostPanel.classList.toggle('active', P.boosting);
    el.boostPanel.classList.toggle('empty', P.boost < 0.03);
    const kw = P.throttle > 0.02 ? Math.round((P.boosting ? 2220 : 1700) * P.throttle * clamp(1.08 - kmh / 1300, 0.4, 1)) : 0;
    el.power.textContent = `${kw} kW`;
    el.kw.textContent = `${kw} kW`;
    el.mode.textContent = P.boosting ? 'XTREME MODE' : P.offroad ? 'OFF TRACK' : 'AWD · 1200V';

    drawMinimap();
    return state;
  }

  function dispose() {
    clearTimeout(centerTimer);
    scene.remove(playerCar.root, sparkPts);
    for (const a of ais) scene.remove(a.car.root);
    sparkGeo.dispose(); sparkMat.dispose();
    if (el.countdown) el.countdown.replaceChildren();
    if (el.center) el.center.className = '';
    if (el.warn) el.warn.classList.remove('on');
  }

  const session = {
    update, dispose, fx,
    camera,
    get state() { return state; },
    get time() { return raceTime; },
    get position() { return position; },
    get player() { return P; },
    get ais() { return ais; },
    get standings() { return computeStandings(); },
    get finishData() { return finishData; },
    cycleCamera() {
      camMode = (camMode + 1) % CAM_MODES.length;
      // snap for hood, otherwise let it spring
      if (CAM_MODES[camMode] === 'HOOD') { camPos.set(camPos.x, 1.15, camPos.z); }
      return CAM_MODES[camMode];
    },
    resetPlayer() { resetPlayer(); },
    skipCountdown() { cdTime = 0.01; },
    setAutopilot(v) { autopilot = !!v; },
    teleport(frac = 0.2) {
      const f = track.frameAtDist(frac * length);
      P.idx = mod(Math.round(frac * N), N);
      P.x = f.x; P.z = f.z; P.yaw = Math.atan2(f.tx, f.tz);
      P.vLong = Math.max(P.vLong, 70); P.vLat = 0; P.offset = 0; P.along = 0;
      P.s = mod(frac * length, length); P.prevS = P.s;
      P.car.root.position.set(P.x, 0.015, P.z);
      camPos.set(P.x - Math.sin(P.yaw) * 9, 2.6, P.z - Math.cos(P.yaw) * 9);
      camLook.set(P.x + Math.sin(P.yaw) * 8, 1, P.z + Math.cos(P.yaw) * 8);
      camAnchorX = P.x; camAnchorZ = P.z;
    },
    forceFinish() {
      if (state === 'racing') {
        raceTime += 0.01;
        P.laps = laps; P.finished = true; P.finishTime = raceTime;
        finishRace();
      }
    },
    setState(s) { state = s; },
  };
  return session;
}
