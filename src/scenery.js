import * as THREE from 'three';
import {
  makeCanvas,
  toTexture,
  makeSignTexture,
  makeRadialTexture,
  makeGroundTexture,
  makeBuildingTextures,
} from './textures.js';
import { mulberry32, lerp, clamp, smoothstep, mergeBufferGeometries, roundedBoxGeometry } from './utils.js';

const TAU = Math.PI * 2;

/* ================================================================== */
/*  GENERIC HELPERS                                                    */
/* ================================================================== */
function scatter(ctx, rng, count, opts = {}) {
  const {
    minAbs = ctx.wallOffset + 4,
    maxAbs = ctx.wallOffset + 100,
    margin = 90,
    stride = 3,
    attempts = count * 40,
    accept = null,
  } = opts;
  const b = ctx.bounds;
  const out = [];
  for (let a = 0; a < attempts && out.length < count; a++) {
    const x = b.minX - margin + rng() * (b.maxX - b.minX + margin * 2);
    const z = b.minZ - margin + rng() * (b.maxZ - b.minZ + margin * 2);
    const d = ctx.distToTrack(x, z, stride);
    if (d < minAbs || d > maxAbs) continue;
    if (accept && !accept(x, z, d)) continue;
    out.push({ x, z, d });
  }
  return out;
}

function addInstanced(parent, geometry, material, items, opts = {}) {
  const { castShadow = false, receiveShadow = false, colorFn = null } = opts;
  if (!items.length) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  const dummy = new THREE.Object3D();
  items.forEach((it, i) => {
    dummy.position.set(it.x, it.y ?? 0, it.z);
    dummy.rotation.set(it.rx ?? 0, it.ry ?? 0, it.rz ?? 0);
    const s = it.scale ?? 1;
    if (Array.isArray(s)) dummy.scale.set(s[0], s[1], s[2]);
    else dummy.scale.setScalar(s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (colorFn) mesh.setColorAt(i, colorFn(it, i));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  mesh.frustumCulled = false;
  parent.add(mesh);
  return mesh;
}

function makeMountainGeometry(radius, height, seed, snowLine = 0.5, radial = 22, rings = 12) {
  const geo = new THREE.ConeGeometry(radius, height, radial, rings, false);
  geo.translate(0, height / 2, 0);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const rockDark = new THREE.Color('#2e3a52');
  const rockMid = new THREE.Color('#5b6c88');
  const rockWarm = new THREE.Color('#8a8f9e');
  const snow = new THREE.Color('#f6faff');
  const snowShade = new THREE.Color('#9db8de');
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const yn = clamp(y / height, 0, 1);
    const ang = Math.atan2(z, x);
    const rr = Math.sqrt(x * x + z * z);
    let crag = 0;
    if (rr > 0.02) {
      // multi-frequency ridgelines give each peak its own jagged silhouette
      const r1 = Math.sin(ang * 3 + seed * 1.3);
      const r2 = Math.sin(ang * 5 - seed * 0.7 + yn * 2.6);
      const r3 = Math.sin(ang * 9 + seed * 2.1 - yn * 2.2);
      const r4 = Math.sin(ang * 17 + seed * 0.9 + yn * 9.0);
      const ridge = 1.0 + 0.2 * r1 + 0.13 * r2 + 0.075 * r3 + 0.035 * r4;
      // gullies: ridges radiate down from the summit, stronger mid-slope
      const gully = Math.sin(ang * 7 + seed) * Math.sin(yn * Math.PI) * 0.35;
      x *= ridge + gully * 0.35;
      z *= ridge + gully * 0.35;
      // shear the profile so the peak is asymmetric, not a perfect cone
      const lean = 0.16 * radius * yn * yn;
      x += Math.cos(seed * 1.7) * lean;
      z += Math.sin(seed * 1.7) * lean;
      y += (r1 * 0.055 + r3 * 0.035) * height * yn;
      crag = clamp(Math.abs(r2) * 0.6 + Math.abs(r3) * 0.4, 0, 1);
    }
    pos.setXYZ(i, x, Math.max(0, y), z);
    // snow line with noisy boundary
    const jitter = 0.1 * Math.sin(ang * 5 + seed * 2.1) + 0.06 * Math.sin(ang * 11 + yn * 7) + 0.05 * Math.sin(yn * 23 + seed);
    const sRaw = smoothstep(snowLine - 0.1 + jitter, snowLine + 0.09 + jitter, yn);
    const sMix = smoothstep(0.25, 0.75, sRaw);
    tmp.copy(rockDark).lerp(rockMid, 0.25 + 0.55 * crag + 0.25 * yn);
    tmp.lerp(rockWarm, clamp(0.28 - crag * 0.3, 0, 1) * (1 - yn * 0.6));
    // exposed black rock streaks breaking through the snowfields
    const streak = smoothstep(0.72, 0.95, Math.abs(Math.sin(ang * 6.5 + yn * 16 + seed * 3)) + 0.25 * (1 - yn));
    const snowMix = sMix * (1 - streak * 0.55);
    tmp.lerp(snow, snowMix);
    if (snowMix > 0.02) {
      const shade = snowShade.clone().lerp(snow, clamp(0.3 + 0.7 * Math.sin(ang * 3 + seed + yn * 5) * 0.5 + 0.5, 0, 1) * 0.75 + 0.25 * (1 - streak));
      tmp.lerp(shade, 0.42 * snowMix);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function coloredMesh(geo, mat, x, y, z, rotY = 0, scale = 1) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  if (Array.isArray(scale)) m.scale.set(...scale);
  else m.scale.setScalar(scale);
  return m;
}

/* ================================================================== */
/*  BILLBOARDS                                                         */
/* ================================================================== */
function addBillboard(ctx, opts) {
  const {
    sampleIdx, side, text, color = '#ff2bd1', color2 = '#22e6ff', width = 9.6, height = 3.1,
    elev = 2.4, style = 'neon', vertical = false, bg = '#070812', border = true, font = 'Orbitron',
    yBase = 0, offset = 3.6, intensity = 1.25,
  } = opts;
  const f = ctx.frames[((sampleIdx % ctx.N) + ctx.N) % ctx.N];
  const g = new THREE.Group();
  const baseX = f.p.x + f.r.x * side * (ctx.wallOffset + offset);
  const baseZ = f.p.z + f.r.z * side * (ctx.wallOffset + offset);
  g.position.set(baseX, yBase, baseZ);
  g.rotation.y = Math.atan2(f.t.x, f.t.z);

  const texW = vertical ? 320 : 1024;
  const texH = vertical ? 768 : vertical ? 768 : 340;
  const tex = makeSignTexture(text, { width: texW, height: texH, color, color2, bg, vertical, border, font });
  let signMat;
  if (style === 'neon') {
    signMat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: new THREE.Color(intensity, intensity, intensity) });
  } else {
    signMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.55,
      metalness: 0.12,
      emissive: 0xffffff,
      emissiveMap: tex,
      emissiveIntensity: intensity,
      envMapIntensity: 0.8,
    });
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(width, height), signMat);
  sign.position.set(0, elev + height / 2, -0.14);
  sign.rotation.y = Math.PI;
  g.add(sign);

  // frame / backing
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x0b0c12, roughness: 0.42, metalness: 0.7, envMapIntensity: 1.1 });
  const backing = new THREE.Mesh(new THREE.BoxGeometry(width + 0.24, height + 0.24, 0.16), frameMat);
  backing.position.set(0, elev + height / 2, -0.02);
  g.add(backing);

  if (style === 'neon') {
    const rimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.8), toneMapped: false });
    const rim = new THREE.Mesh(new THREE.BoxGeometry(width + 0.34, height + 0.34, 0.06), rimMat);
    rim.position.set(0, elev + height / 2, 0.075);
    g.add(rim);
    const inner = new THREE.Mesh(new THREE.BoxGeometry(width + 0.06, height + 0.06, 0.08), frameMat);
    inner.position.set(0, elev + height / 2, 0.09);
    g.add(inner);
  }

  // poles
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x1a1c22, metalness: 0.8, roughness: 0.36, envMapIntensity: 1.0 });
  const poleGeo = new THREE.BoxGeometry(vertical ? 0.26 : 0.22, 1, 0.22);
  const px = width * 0.3;
  for (const sx of [-1, 1]) {
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.scale.y = Math.max(0.5, elev + 0.2);
    pole.position.set(vertical ? sx * (width * 0.22) : sx * px, Math.max(0.5, elev + 0.2) / 2, 0.0);
    g.add(pole);
  }
  ctx.scene.add(g);
  return g;
}

function addBillboardSet(ctx, list) {
  for (const b of list) addBillboard(ctx, b);
}

/* ================================================================== */
/*  VEGETATION GEOMETRIES                                              */
/* ================================================================== */
function paintGeo(geo, colorHex, colorFn2 = null) {
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color(colorHex);
  const c2 = colorFn2 ? new THREE.Color(colorFn2) : c;
  for (let i = 0; i < pos.count; i++) {
    const t = clamp(pos.getY(i) * 0.4 + 0.5, 0, 1);
    colors[i * 3] = lerp(c.r, c2.r, t);
    colors[i * 3 + 1] = lerp(c.g, c2.g, t);
    colors[i * 3 + 2] = lerp(c.b, c2.b, t);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function makePalmGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.13, 0.24, 5.4, 7, 4);
  trunk.translate(0, 2.7, 0);
  // slight bend
  const tp = trunk.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i);
    tp.setX(i, tp.getX(i) + Math.pow(y / 5.4, 2) * 0.45);
  }
  paintGeo(trunk, '#5b3f28', '#8a6844');
  parts.push(trunk);
  // crown bulb
  const bulb = new THREE.SphereGeometry(0.34, 8, 6);
  bulb.translate(0.45, 5.35, 0);
  paintGeo(bulb, '#4a3a24', '#6b5838');
  parts.push(bulb);

  const leafCount = 11;
  for (let k = 0; k < leafCount; k++) {
    const upper = k < 6;
    const len = upper ? 2.5 + (k % 2) * 0.35 : 2.9 + (k % 3) * 0.25;
    const leaf = new THREE.ConeGeometry(upper ? 0.34 : 0.4, len, 4, 2);
    leaf.translate(0, len / 2, 0);
    leaf.scale(1, 1, 0.16);
    const zRot = upper ? -(1.15 + (k % 2) * 0.18) : -(1.85 + (k % 3) * 0.14);
    leaf.rotateZ(zRot);
    leaf.rotateY((k / leafCount) * TAU * 1.0 + (upper ? 0.25 : 0.62));
    // droop the tip downward
    const lp = leaf.attributes.position;
    for (let i = 0; i < lp.count; i++) {
      const x = lp.getX(i);
      const dist = Math.max(0, Math.abs(x) - 0.6);
      lp.setY(i, lp.getY(i) - dist * 0.34 + (upper ? 0.2 : -0.15));
    }
    leaf.translate(0.45, 5.38, 0);
    const gShade = upper ? '#2d6a34' : '#3e7f3b';
    const gTip = upper ? '#79b356' : '#5b9a48';
    paintGeo(leaf, gShade, gTip);
    parts.push(leaf);
  }
  const merged = mergeBufferGeometries(parts.map((g) => g.toNonIndexed ? g.toNonIndexed() : g));
  merged.computeVertexNormals();
  return merged;
}

function makePineGeometry(snow = false) {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.16, 0.27, 1.8, 7);
  trunk.translate(0, 0.9, 0);
  paintGeo(trunk, '#3b2b20', '#574234');
  parts.push(trunk);
  const tiers = [
    { r: 1.55, h: 2.6, y: 2.2 },
    { r: 1.2, h: 2.3, y: 3.5 },
    { r: 0.82, h: 2.0, y: 4.7 },
  ];
  const baseCol = snow ? '#587083' : '#1f4a2e';
  const tipCol = snow ? '#f2f8ff' : '#3a7a4b';
  for (const t of tiers) {
    const c = new THREE.ConeGeometry(t.r, t.h, 8, 2);
    c.translate(0, t.y + t.h / 2 - 0.4, 0);
    paintGeo(c, baseCol, tipCol);
    parts.push(c);
  }
  const merged = mergeBufferGeometries(parts);
  merged.computeVertexNormals();
  return merged;
}

function makeCypressGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.1, 0.15, 1.3, 6);
  trunk.translate(0, 0.65, 0);
  paintGeo(trunk, '#4b3a2a', '#5e4a35');
  parts.push(trunk);
  const c1 = new THREE.ConeGeometry(0.72, 4.3, 8, 3);
  c1.translate(0, 3.25, 0);
  paintGeo(c1, '#1f4227', '#3d6b3d');
  parts.push(c1);
  const c2 = new THREE.ConeGeometry(0.45, 2.5, 8, 2);
  c2.translate(0, 5.35, 0);
  paintGeo(c2, '#274d2c', '#4c7a45');
  parts.push(c2);
  const merged = mergeBufferGeometries(parts);
  merged.computeVertexNormals();
  return merged;
}

const VEG_MAT = () =>
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, envMapIntensity: 0.85 });

/* ================================================================== */
/*  DESERT                                                             */
/* ================================================================== */
function createDesert(ctx) {
  const { scene, config, rng } = ctx;

  // Dunes — displaced spheres half-buried in the sand
  const duneMatA = new THREE.MeshStandardMaterial({ color: 0xd39a5d, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.45 });
  const duneMatB = new THREE.MeshStandardMaterial({ color: 0xc48a50, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.4 });
  const duneGeo = (() => {
    const g = new THREE.SphereGeometry(1, 28, 16);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = 1 + 0.08 * Math.sin(Math.atan2(z, x) * 3 + y * 4) + 0.05 * Math.sin(x * 5 + z * 4);
      p.setXYZ(i, x * n, y, z * n);
    }
    g.computeVertexNormals();
    return g;
  })();
  const duneItems = [];
  let attempts = 0;
  while (duneItems.length < 96 && attempts < 900) {
    attempts++;
    const margin = 1000;
    const x = ctx.bounds.minX - margin + rng() * (ctx.bounds.maxX - ctx.bounds.minX + margin * 2);
    const z = ctx.bounds.minZ - margin + rng() * (ctx.bounds.maxZ - ctx.bounds.minZ + margin * 2);
    const big = rng() < 0.3;
    const radius = big ? 90 + rng() * 130 : 22 + rng() * 55;
    const height = radius * (0.2 + rng() * 0.14);
    const d = ctx.distToTrack(x, z, 6);
    if (d < ctx.wallOffset + radius * 1.08 + 18) continue;
    duneItems.push({ x, z, radius, height, ry: rng() * TAU, mat: rng() < 0.5 ? 0 : 1 });
  }
  for (const matIdx of [0, 1]) {
    const items = duneItems.filter((d) => d.mat === matIdx).map((d) => ({
      x: d.x, y: -d.height * 0.38, z: d.z, ry: d.ry,
      scale: [d.radius, d.height, d.radius * (0.72 + rng() * 0.2)],
    }));
    const mesh = addInstanced(scene, duneGeo, matIdx === 0 ? duneMatA : duneMatB, items, {});
    if (mesh) mesh.frustumCulled = false;
  }

  // Palms close to the road
  const palmGeo = makePalmGeometry();
  const palmMat = VEG_MAT();
  const palmSpots = scatter(ctx, rng, 110, {
    minAbs: ctx.wallOffset + 3.5, maxAbs: ctx.wallOffset + 48, margin: 10, stride: 3, attempts: 3000,
  });
  const palms = palmSpots.map((p) => ({
    x: p.x, y: -0.05, z: p.z, ry: rng() * TAU, rz: (rng() - 0.5) * 0.1, scale: 0.85 + rng() * 0.65,
  }));
  addInstanced(scene, palmGeo, palmMat, palms, { castShadow: true });

  // Rocks
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x9a7c5d, roughness: 0.95, flatShading: true, envMapIntensity: 0.35 });
  const rockSpots = scatter(ctx, rng, 120, { minAbs: ctx.wallOffset + 3, maxAbs: ctx.wallOffset + 140, stride: 4, margin: 40, attempts: 2500 });
  addInstanced(scene, rockGeo, rockMat, rockSpots.map((r) => ({
    x: r.x, y: -0.1, z: r.z, ry: rng() * TAU, rx: rng() * 0.5,
    scale: [0.7 + rng() * 2.4, 0.5 + rng() * 1.4, 0.7 + rng() * 2.4],
  })), { castShadow: false });

  // Billboards
  const list = [
    { frac: 0.075, side: -1, text: '503.17 KM/H', color: '#ffd45a', color2: '#ff7a2f' },
    { frac: 0.205, side: 1, text: 'U9 XTREME', color: '#ffffff', color2: '#ff4d6d' },
    { frac: 0.345, side: -1, text: 'E11 · LIWA ROAD', color: '#ffd45a', color2: '#ffffff' },
    { frac: 0.5, side: 1, text: '3019 PS', color: '#ff9d3c', color2: '#ff2d55' },
    { frac: 0.66, side: -1, text: 'APEX VELOCITY', color: '#ffffff', color2: '#ff8a3c' },
    { frac: 0.82, side: 1, text: '1200V · QUAD MOTOR', color: '#ffd45a', color2: '#ffffff' },
  ];
  addBillboardSet(ctx, list.map((b, i) => ({
    ...b, sampleIdx: Math.round(b.frac * ctx.N), style: 'print', width: 10.5, height: 3.3, elev: 2.5,
    bg: i % 2 === 0 ? '#161018' : '#f0e6d5', intensity: 0.55,
    color: i % 2 === 0 ? b.color : '#1b1420', color2: i % 2 === 0 ? b.color2 : '#c8242f',
    border: true, font: 'Orbitron',
  })));

  // A lonely desert outpost / finish arch silhouette for depth
  return null;
}

/* ================================================================== */
/*  ALPINE                                                             */
/* ================================================================== */
function makeHouseTextures(seed, opts = {}) {
  const {
    wall = '#f0e2c8', timber = null, warm = true, shutters = '#3f7d8a', roofWindowTint = '#1c3350',
    flower = null,
  } = opts;
  const rng = mulberry32(seed);
  const S = 256;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  const e = makeCanvas(S, S);
  const ex = e.getContext('2d');
  ex.fillStyle = '#000';
  ex.fillRect(0, 0, S, S);
  x.fillStyle = wall;
  x.fillRect(0, 0, S, S);
  // plaster / wood noise
  for (let i = 0; i < 500; i++) {
    x.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    x.fillRect(rng() * S, rng() * S, 2 + rng() * 8, 1 + rng() * 3);
  }
  if (timber) {
    x.fillStyle = timber;
    x.fillRect(0, 0, S, 12);
    x.fillRect(0, 124, S, 10);
    x.fillRect(0, S - 12, S, 12);
    x.fillRect(0, 0, 12, S);
    x.fillRect(S - 12, 0, 12, S);
    x.fillRect(122, 0, 10, 130);
    // diagonal braces
    x.save();
    x.globalAlpha = 0.85;
    for (const sx of [0, 128]) {
      x.beginPath();
      x.moveTo(sx + 12, 12);
      x.lineTo(sx + 112, 124);
      x.lineTo(sx + 112, 110);
      x.lineTo(sx + 26, 12);
      x.closePath();
      x.fill();
      x.beginPath();
      x.moveTo(sx + 112, 12);
      x.lineTo(sx + 12, 124);
      x.lineTo(sx + 12, 110);
      x.lineTo(sx + 98, 12);
      x.closePath();
      x.fill();
    }
    x.restore();
  }
  // windows (2 upper, 1 lower + door)
  const drawWindow = (wx, wy, ww, wh, lit) => {
    // frame
    x.fillStyle = warm ? '#f3e7d0' : '#f6f3ec';
    x.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);
    if (shutters) {
      x.fillStyle = shutters;
      x.fillRect(wx - 22, wy - 4, 16, wh + 8);
      x.fillRect(wx + ww + 6, wy - 4, 16, wh + 8);
    }
    const glass = x.createLinearGradient(wx, wy, wx + ww, wy + wh);
    if (warm) {
      glass.addColorStop(0, lit ? '#ffe3a1' : '#73614a');
      glass.addColorStop(1, lit ? '#ff9d3e' : '#4d4034');
    } else {
      glass.addColorStop(0, '#4f7ea5');
      glass.addColorStop(0.5, '#223f5e');
      glass.addColorStop(1, '#638bb0');
    }
    x.fillStyle = glass;
    x.fillRect(wx, wy, ww, wh);
    // mullions
    x.fillStyle = warm ? '#e8d9bf' : '#f8f5ee';
    x.fillRect(wx + ww / 2 - 2, wy, 4, wh);
    x.fillRect(wx, wy + wh / 2 - 2, ww, 4);
    if (warm && lit) {
      ex.fillStyle = `rgba(255,${150 + (rng() * 45) | 0},${60 + (rng() * 30) | 0},${0.75 + rng() * 0.25})`;
      ex.fillRect(wx, wy, ww, wh);
      ex.fillStyle = 'rgba(0,0,0,0.6)';
      ex.fillRect(wx + ww / 2 - 2, wy, 4, wh);
      ex.fillRect(wx, wy + wh / 2 - 2, ww, 4);
    }
    if (flower) {
      x.fillStyle = '#6a4e35';
      x.fillRect(wx - 7, wy + wh + 6, ww + 14, 9);
      for (let i = 0; i < 7; i++) {
        x.fillStyle = ['#e8486a', '#f4b83f', '#f06a8a', '#ffffff'][i % 4];
        x.beginPath();
        x.arc(wx - 2 + i * (ww + 4) / 6, wy + wh + 4, 4.5, 0, TAU);
        x.fill();
      }
    }
  };
  drawWindow(28, 34, 48, 56, rng() > 0.15);
  drawWindow(160, 34, 48, 56, rng() > 0.2);
  drawWindow(152, 150, 50, 56, rng() > 0.1);
  // door
  x.fillStyle = warm ? '#4a2f1c' : shutters;
  x.fillRect(42, 154, 46, 86);
  x.fillStyle = warm ? '#6e4a2d' : '#f6f3ec';
  x.fillRect(48, 160, 34, 34);
  x.fillStyle = '#d9b25f';
  x.beginPath();
  x.arc(80, 198, 3.5, 0, TAU);
  x.fill();
  // small awning / lamp
  if (warm) {
    ex.fillStyle = 'rgba(255,190,90,0.95)';
    ex.beginPath();
    ex.arc(65, 148, 5, 0, TAU);
    ex.fill();
  }
  return {
    map: toTexture(c, { anisotropy: 8 }),
    emissiveMap: warm ? toTexture(e, { anisotropy: 8 }) : null,
  };
}

function addHouse(ctx, opts) {
  const {
    x, z, y = 0, w = 10, h = 7, d = 9, rotY = 0, seed = 1, style = 'coast', palette = {},
  } = opts;
  const texs = makeHouseTextures(seed, {
    wall: palette.wall || '#f0e2c8',
    timber: style === 'chalet' ? palette.timber || '#5d3b24' : null,
    warm: style === 'chalet',
    shutters: palette.shutters || '#3f7d8a',
    flower: style === 'coast' ? palette.flower || '#e8486a' : null,
  });
  const mat = new THREE.MeshStandardMaterial({
    map: texs.map,
    roughness: 0.82,
    metalness: 0.0,
    envMapIntensity: 0.45,
    emissive: style === 'chalet' ? 0xffb361 : 0x000000,
    emissiveMap: texs.emissiveMap,
    emissiveIntensity: style === 'chalet' ? 1.9 : 0,
  });
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  g.scale.set(w, h, d);
  const body = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  body.position.y = 0.5;
  body.castShadow = true;
  g.add(body);

  // foundation (hides slope gaps)
  const found = new THREE.Mesh(
    new THREE.BoxGeometry(1.04, 0.5, 1.04),
    new THREE.MeshStandardMaterial({ color: style === 'chalet' ? 0x5f5a52 : 0xcbbda6, roughness: 0.95 })
  );
  found.position.y = -0.25;
  g.add(found);

  // gabled roof
  const shape = new THREE.Shape();
  shape.moveTo(-0.6, 0);
  shape.lineTo(0.6, 0);
  shape.lineTo(0, 0.42);
  shape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(shape, { depth: 1.16, bevelEnabled: false });
  roofGeo.translate(0, 0, -0.58);
  const roofMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.roof || '#b85c3c'),
    roughness: 0.85,
    metalness: 0.0,
  });
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.y = 1.0;
  roof.castShadow = true;
  g.add(roof);
  // chimney
  const chimney = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.34, 0.08),
    new THREE.MeshStandardMaterial({ color: style === 'chalet' ? 0x6b6259 : 0xd9c9ae, roughness: 0.9 })
  );
  chimney.position.set(w > 0 ? 0.22 : 0.2, 1.26, 0.16);
  g.add(chimney);

  ctx.scene.add(g);
  return g;
}

function createAlpine(ctx) {
  const { scene, config, rng } = ctx;

  // ---------- Mountains ----------
  const mountainMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.94, metalness: 0.0, flatShading: false, envMapIntensity: 0.5,
  });
  // far ring
  const farCount = 15;
  for (let i = 0; i < farCount; i++) {
    const ang = (i / farCount) * TAU + (rng() - 0.5) * 0.2;
    const dist = 2300 + rng() * 1100;
    const h = 560 + rng() * 720;
    const r = h * (0.9 + rng() * 0.3);
    const geo = makeMountainGeometry(r, h, 10 + i * 3.7, 0.42, 22, 12);
    const m = coloredMesh(geo, mountainMat, Math.cos(ang) * dist + ctx.bounds.cx, -12, Math.sin(ang) * dist + ctx.bounds.cz, rng() * TAU);
    scene.add(m);
  }
  // main ring around the circuit
  const mainCount = 19;
  for (let i = 0; i < mainCount; i++) {
    const ang = (i / mainCount) * TAU + (rng() - 0.5) * 0.15;
    const dist = 1280 + rng() * 520;
    const h = 250 + rng() * 330;
    const r = h * (0.95 + rng() * 0.34);
    const geo = makeMountainGeometry(r, h, 40 + i * 2.3, 0.46 + rng() * 0.1, 22, 12);
    const m = coloredMesh(geo, mountainMat, Math.cos(ang) * dist + ctx.bounds.cx, -8, Math.sin(ang) * dist + ctx.bounds.cz, rng() * TAU);
    scene.add(m);
  }
  // foothills just outside the track
  const footGeoCache = [];
  for (let i = 0; i < 12; i++) {
    const r = 95 + rng() * 95;
    const h = 55 + rng() * 95;
    const geo = makeMountainGeometry(r, h, 90 + i * 4.1, 0.6, 20, 10);
    footGeoCache.push({ r, h, geo });
  }
  let placedFoot = 0, tries = 0;
  while (placedFoot < 16 && tries < 500) {
    tries++;
    const x = ctx.bounds.minX - 330 + rng() * (ctx.bounds.maxX - ctx.bounds.minX + 660);
    const z = ctx.bounds.minZ - 330 + rng() * (ctx.bounds.maxZ - ctx.bounds.minZ + 660);
    const pick = footGeoCache[(rng() * footGeoCache.length) | 0];
    const d = ctx.distToTrack(x, z, 5);
    if (d < ctx.wallOffset + pick.r * 1.15 + 60 || d > ctx.wallOffset + 280 + pick.r) continue;
    const m = coloredMesh(pick.geo, mountainMat, x, -4, z, rng() * TAU);
    scene.add(m);
    placedFoot++;
  }

  // ---------- Lake ----------
  const lake = config.lake;
  const lakeTex = makeGroundTexture({
    seed: 77, base: '#3e7ba4', colors: ['#6fb0d1', '#2a5f88', '#8fd0e8', '#1f4c70'], count: 1800,
  });
  lakeTex.repeat.set(3, 3);
  const lakeMat = new THREE.MeshPhysicalMaterial({
    color: 0x9fd7f2, map: lakeTex, roughness: 0.07, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04,
    envMapIntensity: 1.9, transparent: true, opacity: 0.93,
  });
  const lakeMesh = new THREE.Mesh(new THREE.CircleGeometry(1, 64), lakeMat);
  lakeMesh.rotation.x = -Math.PI / 2;
  lakeMesh.scale.set(lake.rx, lake.rz, 1);
  lakeMesh.position.set(lake.x, 0.012, lake.z);
  scene.add(lakeMesh);

  // ---------- Pines ----------
  const inLake = (x, z, pad = 6) => {
    const dx = (x - lake.x) / (lake.rx + pad);
    const dz = (z - lake.z) / (lake.rz + pad);
    return dx * dx + dz * dz < 1;
  };
  const pineGeo = makePineGeometry(false);
  const snowPineGeo = makePineGeometry(true);
  const vegMat = VEG_MAT();
  const snowMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, envMapIntensity: 0.3 });
  const pineSpots = scatter(ctx, rng, 620, {
    minAbs: ctx.wallOffset + 3.2, maxAbs: ctx.wallOffset + 155, margin: 120, stride: 3, attempts: 9000,
    accept: (x, z) => !inLake(x, z, 4),
  });
  const pines = [], snowPines = [];
  for (const p of pineSpots) {
    const item = { x: p.x, y: -0.06, z: p.z, ry: rng() * TAU, rx: (rng() - 0.5) * 0.06, rz: (rng() - 0.5) * 0.06, scale: 0.8 + rng() * 0.95 };
    if (rng() < 0.2) snowPines.push(item);
    else pines.push(item);
  }
  addInstanced(scene, pineGeo, vegMat, pines, { castShadow: false });
  addInstanced(scene, snowPineGeo, snowMat, snowPines, { castShadow: false });

  // A few pines right on the lake shore
  const shore = [];
  for (let i = 0; i < 26; i++) {
    const a = rng() * TAU;
    const rr = 1.06 + rng() * 0.22;
    const x = lake.x + Math.cos(a) * lake.rx * rr;
    const z = lake.z + Math.sin(a) * lake.rz * rr;
    if (ctx.distToTrack(x, z, 2) < ctx.wallOffset + 3) continue;
    shore.push({ x, y: -0.06, z, ry: rng() * TAU, scale: 0.7 + rng() * 0.8 });
  }
  addInstanced(scene, pineGeo, vegMat, shore, { castShadow: false });

  // ---------- Chalets ----------
  const chaletSpots = scatter(ctx, rng, 13, {
    minAbs: ctx.wallOffset + 9, maxAbs: ctx.wallOffset + 48, margin: 0, stride: 2, attempts: 2000,
    accept: (x, z) => !inLake(x, z, 14),
  });
  const woodWalls = ['#7a4b2d', '#8b5a36', '#d9c8ae', '#6f452b', '#e3d4bd'];
  const roofs = ['#e9eef4', '#4a352a', '#5d4132', '#eef2f6'];
  chaletSpots.forEach((p, i) => {
    const w = 8.5 + rng() * 4.5;
    const d = 7.5 + rng() * 3.5;
    const h = 5.2 + rng() * 2.4;
    addHouse(ctx, {
      x: p.x, y: -0.1, z: p.z, w, h, d,
      rotY: Math.atan2(ctx.bounds.cx - p.x, ctx.bounds.cz - p.z) + (rng() - 0.5) * 0.35,
      seed: 300 + i * 7, style: 'chalet',
      palette: { wall: woodWalls[i % woodWalls.length], timber: '#4a2e1b', shutters: null, roof: roofs[i % roofs.length] },
    });
  });

  // ---------- Rocks ----------
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x8b95a3, roughness: 0.95, flatShading: true, envMapIntensity: 0.35 });
  const rockSpots = scatter(ctx, rng, 90, {
    minAbs: ctx.wallOffset + 3, maxAbs: ctx.wallOffset + 120, margin: 30, stride: 4, attempts: 2500,
    accept: (x, z) => !inLake(x, z, 2),
  });
  addInstanced(scene, rockGeo, rockMat, rockSpots.map((r) => ({
    x: r.x, y: 0.1, z: r.z, ry: rng() * TAU, rx: rng() * 0.5,
    scale: [0.9 + rng() * 2.6, 0.7 + rng() * 1.8, 0.9 + rng() * 2.6],
  })), {});

  // ---------- Billboards ----------
  addBillboardSet(ctx, [
    { frac: 0.09, side: -1, text: 'ALPINE PASS', color: '#ffffff', color2: '#7ec8ff', label: true },
    { frac: 0.3, side: 1, text: 'U9 XTREME', color: '#ffffff', color2: '#ffd2a6' },
    { frac: 0.53, side: -1, text: 'APEX VELOCITY', color: '#e8f4ff', color2: '#7ec8ff' },
    { frac: 0.78, side: 1, text: '1200V · AWD', color: '#ffffff', color2: '#ffcf9d' },
  ].map((b) => ({
    ...b, sampleIdx: Math.round(b.frac * ctx.N), style: 'print', width: 10.2, height: 3.25, elev: 2.5, bg: '#101722',
    border: true, intensity: 0.55, color2: b.color2,
  })));
  return null;
}

/* ================================================================== */
/*  NEON CITY                                                          */
/* ================================================================== */
function createNeon(ctx) {
  const { scene, config, frames, N, rng } = ctx;
  const towerPos = new THREE.Vector3(-105, 0, 105);

  // ---------- Building instancing ----------
  const palettes = [
    { seed: 101, style: 0, colors: ['#8fe9ff', '#5ac8ff', '#ffffff', '#b7a8ff'] },
    { seed: 202, style: 1, colors: ['#ff7ad9', '#ff4fb0', '#ffd1ec', '#a66cff'] },
    { seed: 303, style: 2, colors: ['#ffd27a', '#ffb35c', '#fff0c2', '#ff9d6b'] },
    { seed: 404, style: 3, colors: ['#9d8cff', '#6aa8ff', '#ff7ad9', '#e8f4ff'] },
  ];
  const styles = palettes.map((p) => ({ ...p, list: [] }));
  for (const s of styles) {
    const t = makeBuildingTextures(s.seed, s.colors, s.style);
    s.mat = new THREE.MeshStandardMaterial({
      map: t.map, emissiveMap: t.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.05,
      roughness: 0.42, metalness: 0.3, envMapIntensity: 1.0, color: 0xffffff,
    });
  }
  const placed = [];
  let attempts = 0;
  while (placed.length < 176 && attempts < 7000) {
    attempts++;
    const margin = 380;
    const x = ctx.bounds.minX - margin + rng() * (ctx.bounds.maxX - ctx.bounds.minX + margin * 2);
    const z = ctx.bounds.minZ - margin + rng() * (ctx.bounds.maxZ - ctx.bounds.minZ + margin * 2);
    const w = 17 + rng() * 19;
    const dp = 17 + rng() * 19;
    const hRoll = rng();
    const h = hRoll < 0.28 ? 18 + rng() * 24 : hRoll < 0.68 ? 42 + rng() * 55 : hRoll < 0.94 ? 95 + rng() * 85 : 185 + rng() * 95;
    const rad = 0.5 * Math.hypot(w, dp) + 2;
    if (Math.hypot(x - towerPos.x, z - towerPos.z) < rad + 38) continue;
    const d = ctx.distToTrack(x, z, 2);
    if (d < ctx.wallOffset + rad + 5.5 || d > ctx.wallOffset + 560) continue;
    let overlap = false;
    for (const b of placed) {
      const dx = x - b.x, dz = z - b.z;
      const rr = (rad + b.rad) * 0.72;
      if (dx * dx + dz * dz < rr * rr) { overlap = true; break; }
    }
    if (overlap) continue;
    const style = (rng() * 4) | 0;
    const item = { x, z, w, h, d: dp, rad, style, ry: (rng() - 0.5) * 0.22 };
    placed.push(item);
    styles[style].list.push(item);
  }
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  for (const s of styles) {
    const items = s.list.map((b) => ({ x: b.x, y: b.h / 2 - 0.1, z: b.z, ry: b.ry, scale: [b.w, b.h, b.d] }));
    const mesh = addInstanced(scene, boxGeo, s.mat, items, { castShadow: false });
    if (mesh) mesh.frustumCulled = false;
  }

  // ---------- Landmark tower (Tokyo-style lattice tower) ----------
  {
    const g = new THREE.Group();
    g.position.copy(towerPos);
    const orange = new THREE.MeshStandardMaterial({
      color: '#ff5f24', emissive: '#ff4a12', emissiveIntensity: 1.9, roughness: 0.45, metalness: 0.35, flatShading: true,
    });
    const white = new THREE.MeshStandardMaterial({
      color: '#fff2dd', emissive: '#ffe6c4', emissiveIntensity: 1.5, roughness: 0.5, metalness: 0.2, flatShading: true,
    });
    const profile = [
      [0, 0], [25, 0], [17, 28], [12.5, 60], [8.5, 98], [6.0, 136], [3.6, 172], [1.6, 195],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const lathe = new THREE.LatheGeometry(profile, 4);
    lathe.rotateY(Math.PI / 4);
    const shaft = new THREE.Mesh(lathe, orange);
    shaft.castShadow = false;
    g.add(shaft);
    // bands
    for (const [r, y, h] of [[17.5, 40, 5], [12.5, 76, 4.5], [8.8, 112, 4], [5.2, 150, 3.2]]) {
      const bandGeo = new THREE.CylinderGeometry(r * 1.42, r * 1.48, h, 4);
      bandGeo.rotateY(Math.PI / 4);
      const band = new THREE.Mesh(bandGeo, white);
      band.position.y = y;
      g.add(band);
    }
    // observation decks
    for (const [r, y, h] of [[18, 62, 9], [11.5, 120, 7]]) {
      const deck = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.08, h, 12), new THREE.MeshStandardMaterial({
        color: '#161d33', emissive: '#9fd8ff', emissiveIntensity: 1.1, roughness: 0.25, metalness: 0.6,
      }));
      deck.position.y = y;
      g.add(deck);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.1, r * 1.1, 0.8, 12), orange);
      cap.position.y = y + h / 2 + 0.4;
      g.add(cap);
    }
    // antenna
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.85, 46, 8), white);
    ant.position.y = 216;
    g.add(ant);
    const tipMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.0, 0.35, 0.3), toneMapped: false });
    const tip = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 8), tipMat);
    tip.position.y = 240;
    g.add(tip);
    const tipLight = new THREE.PointLight(0xff3a2a, 60, 70, 2);
    tipLight.position.y = 240;
    g.add(tipLight);
    scene.add(g);
    ctx.animObjects = ctx.animObjects || [];
    ctx.animObjects.push((t) => {
      tipMat.color.setRGB(1.6 + 1.0 * Math.sin(t * 2.2), 0.25, 0.2);
      tipLight.intensity = 45 + 25 * Math.sin(t * 2.2);
    });
  }

  // ---------- Neon arches over the track ----------
  const archFracs = [0.105, 0.29, 0.47, 0.655, 0.835];
  const archColors = ['#22e6ff', '#ff2bd1', '#ffd23f', '#22e6ff', '#ff2bd1'];
  const archGeo = new THREE.TorusGeometry(13.3, 0.23, 12, 56, Math.PI);
  const archGeo2 = new THREE.TorusGeometry(14.5, 0.075, 8, 56, Math.PI);
  archFracs.forEach((frac, i) => {
    const f = frames[Math.round(frac * N) % N];
    const grp = new THREE.Group();
    grp.position.set(f.p.x, 0.1, f.p.z);
    grp.rotation.y = Math.atan2(f.t.x, f.t.z);
    const c1 = archColors[i];
    const m1 = new THREE.MeshBasicMaterial({ color: new THREE.Color(c1).multiplyScalar(1.75), toneMapped: false });
    const a1 = new THREE.Mesh(archGeo, m1);
    grp.add(a1);
    const c2 = i % 2 === 0 ? '#ff2bd1' : '#22e6ff';
    const m2 = new THREE.MeshBasicMaterial({ color: new THREE.Color(c2).multiplyScalar(1.45), toneMapped: false });
    const a2 = new THREE.Mesh(archGeo2, m2);
    grp.add(a2);
    // supports
    const supMat = new THREE.MeshStandardMaterial({ color: 0x14151c, metalness: 0.8, roughness: 0.3 });
    for (const sx of [-1, 1]) {
      const sup = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3.2, 0.5), supMat);
      sup.position.set(sx * 13.3, -1.3, 0);
      grp.add(sup);
    }
    const light = new THREE.PointLight(new THREE.Color(c1), 150, 46, 1.8);
    light.position.set(0, 9, 0);
    grp.add(light);
    scene.add(grp);
  });

  // ---------- Streetlights ----------
  {
    const poleGeo = new THREE.CylinderGeometry(0.1, 0.16, 9.4, 6);
    poleGeo.translate(0, 4.7, 0);
    const armGeo = new THREE.BoxGeometry(2.7, 0.09, 0.12);
    const lampGeo = new THREE.BoxGeometry(0.85, 0.11, 0.3);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x15171e, metalness: 0.8, roughness: 0.35, envMapIntensity: 1.0 });
    const lamps = [];
    const arms = [], poles = [];
    for (let i = 0; i < N; i += 13) {
      for (const side of [-1, 1]) {
        const f = frames[i];
        const off = side * (ctx.wallOffset + 0.85);
        const bx = f.p.x + f.r.x * off, bz = f.p.z + f.r.z * off;
        const yaw = Math.atan2(f.t.x, f.t.z);
        poles.push({ x: bx, y: 0, z: bz, ry: yaw });
        // arm points toward the road
        const ax = f.p.x + f.r.x * (off - side * 1.3), az = f.p.z + f.r.z * (off - side * 1.3);
        arms.push({ x: ax, y: 9.35, z: az, ry: yaw });
        const lx = f.p.x + f.r.x * (off - side * 2.5), lz = f.p.z + f.r.z * (off - side * 2.5);
        lamps.push({ x: lx, y: 9.28, z: lz, ry: yaw, side });
      }
    }
    addInstanced(scene, poleGeo, poleMat, poles, {});
    addInstanced(scene, armGeo, poleMat, arms, {});
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff1d6, toneMapped: false });
    lampMat.color.multiplyScalar(4.2);
    const lampMesh = addInstanced(scene, lampGeo, lampMat, lamps, {});
    if (lampMesh) lampMesh.frustumCulled = false;
  }

  // ---------- Roadside neon billboards ----------
  const signs = [
    { frac: 0.055, side: -1, text: 'NEON DISTRICT', color: '#ff2bd1', color2: '#22e6ff', style: 'neon', width: 10.5, height: 3.4, elev: 5.2 },
    { frac: 0.155, side: 1, text: '夜行', color: '#22e6ff', color2: '#ff2bd1', vertical: true, width: 3.0, height: 6.4, elev: 3.6, style: 'neon' },
    { frac: 0.235, side: -1, text: 'HYPER NIGHT', color: '#22e6ff', color2: '#ff2bd1', style: 'neon', width: 10.5, height: 3.4, elev: 5.8 },
    { frac: 0.34, side: 1, text: '速度', color: '#ffd23f', color2: '#ff2bd1', vertical: true, width: 3.0, height: 6.4, elev: 4.2, style: 'neon' },
    { frac: 0.415, side: -1, text: 'APEX', color: '#ffffff', color2: '#ff2bd1', style: 'neon', width: 9.5, height: 3.2, elev: 6.0 },
    { frac: 0.515, side: 1, text: 'ネオン', color: '#ff2bd1', color2: '#22e6ff', vertical: true, width: 3.0, height: 6.6, elev: 4.0, style: 'neon' },
    { frac: 0.59, side: -1, text: 'VOLT 1200V', color: '#ffd23f', color2: '#22e6ff', style: 'neon', width: 10.5, height: 3.4, elev: 5.4 },
    { frac: 0.705, side: 1, text: '東京', color: '#22e6ff', color2: '#ffd23f', vertical: true, width: 3.0, height: 6.4, elev: 4.4, style: 'neon' },
    { frac: 0.78, side: -1, text: '503.17', color: '#ff2bd1', color2: '#22e6ff', style: 'neon', width: 9.2, height: 3.2, elev: 5.6 },
    { frac: 0.9, side: 1, text: '未来', color: '#ffffff', color2: '#22e6ff', vertical: true, width: 3.0, height: 6.4, elev: 4.2, style: 'neon' },
  ];
  addBillboardSet(ctx, signs.map((s) => ({ ...s, sampleIdx: Math.round(s.frac * N), bg: '#070818', border: true, intensity: 1.32 })));

  // ---------- Puddles ----------
  const puddleMat = new THREE.MeshPhysicalMaterial({
    color: 0x05060d, roughness: 0.035, metalness: 0.92, clearcoat: 1, clearcoatRoughness: 0.02,
    envMapIntensity: 3.2, transparent: true, opacity: 0.5, depthWrite: false,
  });
  const puddleGeo = new THREE.CircleGeometry(1, 28);
  puddleGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 18; i++) {
    const f = frames[(Math.round((i + 0.37) / 18 * N) + N) % N];
    const off = (rng() - 0.5) * 11;
    const m = new THREE.Mesh(puddleGeo, puddleMat);
    const w = 0.9 + rng() * 1.8, l = 3.2 + rng() * 5.5;
    m.scale.set(w, 1, l);
    m.position.set(f.p.x + f.r.x * off, 0.016, f.p.z + f.r.z * off);
    m.rotation.y = Math.atan2(f.t.x, f.t.z) + (rng() - 0.5) * 0.25;
    m.renderOrder = 1;
    scene.add(m);
  }

  // ---------- Low ambient fill lights near the start ----------
  const fill = new THREE.PointLight(0x7a5cff, 90, 120, 1.8);
  fill.position.set(frames[0].p.x, 26, frames[0].p.z);
  scene.add(fill);

  return (dt, elapsed) => {
    if (ctx.animObjects) for (const fn of ctx.animObjects) fn(elapsed);
  };
}

/* ================================================================== */
/*  COAST                                                              */
/* ================================================================== */
function createCoast(ctx) {
  const { scene, config, rng } = ctx;

  // ---------- Palms ----------
  const palmGeo = makePalmGeometry();
  const palmMat = VEG_MAT();
  const palmSpots = scatter(ctx, rng, 150, {
    minAbs: ctx.wallOffset + 3.5, maxAbs: ctx.wallOffset + 75, margin: 30, stride: 3, attempts: 4500,
    accept: (x, z) => x < ctx.coastX(z) - 18,
  });
  const palms = palmSpots.map((p) => ({
    x: p.x, y: ctx.terrainHeight(p.x, p.z) - 0.15, z: p.z, ry: rng() * TAU, rz: (rng() - 0.5) * 0.1, scale: 0.8 + rng() * 0.6,
  }));
  addInstanced(scene, palmGeo, palmMat, palms, { castShadow: true });

  // ---------- Cypress trees ----------
  const cypressGeo = makeCypressGeometry();
  const cypSpots = scatter(ctx, rng, 130, {
    minAbs: ctx.wallOffset + 5, maxAbs: ctx.wallOffset + 130, margin: 30, stride: 3, attempts: 3500,
    accept: (x, z) => x < ctx.coastX(z) - 26,
  });
  addInstanced(scene, cypressGeo, palmMat, cypSpots.map((p) => ({
    x: p.x, y: ctx.terrainHeight(p.x, p.z) - 0.12, z: p.z, ry: rng() * TAU, scale: 1.1 + rng() * 0.95,
  })), { castShadow: true });

  // ---------- Pastel village ----------
  const walls = ['#f4e3c8', '#f7c9b6', '#f7d88f', '#c9dff0', '#f2b6a4', '#f8f1e4', '#e9d6b8', '#f3c1a0'];
  const shutters = ['#2e7d8f', '#3e7a5a', '#2f6e9c', '#b5543c', '#3f8f8c'];
  const roofs = ['#c46a45', '#b75a3b', '#d07b51', '#a95338', '#cf714c'];
  const houseSpots = scatter(ctx, rng, 34, {
    minAbs: ctx.wallOffset + 9, maxAbs: ctx.wallOffset + 120, margin: 40, stride: 2, attempts: 4500,
    accept: (x, z) => x < ctx.coastX(z) - 32 && x < 540,
  });
  houseSpots.forEach((p, i) => {
    const w = 7.5 + rng() * 6;
    const d = 7 + rng() * 5;
    const h = 4.6 + rng() * 3.8 + (rng() < 0.25 ? 2.2 : 0);
    addHouse(ctx, {
      x: p.x, y: ctx.terrainHeight(p.x, p.z) - 0.28, z: p.z, w, h, d,
      rotY: (rng() - 0.5) * 0.9 + (rng() < 0.5 ? Math.PI / 2 : 0),
      seed: 500 + i * 9, style: 'coast',
      palette: {
        wall: walls[i % walls.length],
        shutters: shutters[(i * 3) % shutters.length],
        roof: roofs[(i * 2) % roofs.length],
        flower: ['#e8486a', '#f4b83f', '#f06a8a', '#ffffff'][i % 4],
      },
    });
  });

  // ---------- Rocks along the cliff & land ----------
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0xa69580, roughness: 0.95, flatShading: true, envMapIntensity: 0.4 });
  const rockSpots = scatter(ctx, rng, 80, {
    minAbs: ctx.wallOffset + 3, maxAbs: ctx.wallOffset + 150, margin: 60, stride: 4, attempts: 2000,
  });
  addInstanced(scene, rockGeo, rockMat, rockSpots.map((r) => {
    const y = ctx.terrainHeight(r.x, r.z);
    return { x: r.x, y: y + 0.1, z: r.z, ry: rng() * TAU, rx: rng() * 0.4, scale: [0.8 + rng() * 2.6, 0.7 + rng() * 2.0, 0.8 + rng() * 2.6] };
  }), {});

  // ---------- Distant islands across the sea ----------
  {
    const islandMat = new THREE.MeshStandardMaterial({ color: 0x5d7f72, roughness: 0.95, flatShading: true, envMapIntensity: 0.4 });
    const isles = [
      [1250, -620, 270, 95], [1550, 210, 360, 130], [1280, 880, 220, 70], [2000, -200, 520, 180], [2300, 1200, 430, 150],
    ];
    for (const [x, z, r, h] of isles) {
      const geo = new THREE.ConeGeometry(r, h, 9, 3);
      geo.translate(0, h / 2, 0);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getZ(i), p.getX(i));
        const k = 1 + 0.2 * Math.sin(a * 3 + x) + 0.1 * Math.sin(a * 5 + z);
        p.setX(i, p.getX(i) * k);
        p.setZ(i, p.getZ(i) * k * 0.8);
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, islandMat);
      m.position.set(x, ctx.seaLevel - 2, z);
      m.rotation.y = rng() * TAU;
      scene.add(m);
    }
  }

  // ---------- Sailboats ----------
  const boats = [];
  {
    const hullMat = new THREE.MeshStandardMaterial({ color: 0xf7f4ec, roughness: 0.45, metalness: 0.08, envMapIntensity: 0.9 });
    const sailMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, side: THREE.DoubleSide, emissive: 0x334455, emissiveIntensity: 0.08 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1c5f88, roughness: 0.5 });
    for (let i = 0; i < 6; i++) {
      const z = -650 + i * 280 + rng() * 120;
      const x = ctx.coastX(z) + 110 + rng() * 260;
      const g = new THREE.Group();
      const hullGeo = new THREE.CylinderGeometry(0.9, 0.55, 6.2, 8, 1, false);
      hullGeo.rotateX(Math.PI / 2);
      hullGeo.scale(1, 0.55, 1);
      const hull = new THREE.Mesh(hullGeo, i % 2 === 0 ? hullMat : trimMat);
      hull.position.y = 0.35;
      g.add(hull);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 9, 6), hullMat);
      mast.position.set(0, 4.8, 0.3);
      g.add(mast);
      const sailShape = new THREE.Shape();
      sailShape.moveTo(0, 0);
      sailShape.lineTo(0, 8.2);
      sailShape.lineTo(3.6, 0.15);
      sailShape.closePath();
      const sail = new THREE.Mesh(new THREE.ShapeGeometry(sailShape), sailMat);
      sail.position.set(0.1, 1.1, 0.35);
      sail.rotation.y = Math.PI / 2 + 0.15;
      g.add(sail);
      const jib = new THREE.Mesh(new THREE.ShapeGeometry(sailShape), sailMat);
      jib.scale.set(0.55, 0.62, 1);
      jib.position.set(0.1, 1.1, 0.15);
      jib.rotation.y = -Math.PI / 2 - 0.15;
      g.add(jib);
      const scale = 1.1 + rng() * 0.9;
      g.scale.setScalar(scale);
      g.position.set(x, ctx.seaLevel + 0.05, z);
      g.rotation.y = rng() * TAU;
      g.userData.phase = rng() * TAU;
      g.userData.baseY = ctx.seaLevel + 0.05;
      scene.add(g);
      boats.push(g);
    }
  }

  // ---------- Parasols / beach club dots (cheap, colourful) ----------
  {
    const count = 24;
    const canopyGeo = new THREE.ConeGeometry(1.7, 0.8, 10);
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.0, 5);
    const colors = [0xffffff, 0xffc857, 0xff6b6b, 0x33c3c1, 0xff9f43];
    for (let i = 0; i < count; i++) {
      let x, z, tries = 0;
      do {
        z = ctx.bounds.minZ + rng() * (ctx.bounds.maxZ - ctx.bounds.minZ);
        x = ctx.coastX(z) - (30 + rng() * 28);
        tries++;
      } while (ctx.distToTrack(x, z, 2) < ctx.wallOffset + 8 && tries < 20);
      if (tries >= 20) continue;
      const y = ctx.terrainHeight(x, z);
      if (y < -1) continue;
      const pole = new THREE.Mesh(poleGeo, hullMatForUmbrella());
      pole.position.set(x, y + 1.0, z);
      scene.add(pole);
      const top = new THREE.Mesh(canopyGeo, new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.7 }));
      top.position.set(x, y + 2.25, z);
      top.rotation.y = rng() * TAU;
      scene.add(top);
    }
  }

  // ---------- Billboards ----------
  addBillboardSet(ctx, [
    { frac: 0.08, side: -1, text: 'COSTA AZURE', color: '#ffffff', color2: '#27a9e0' },
    { frac: 0.29, side: 1, text: 'U9 XTREME', color: '#ffffff', color2: '#ffb347' },
    { frac: 0.5, side: -1, text: 'APEX VELOCITY', color: '#ffffff', color2: '#1e8fd5' },
    { frac: 0.72, side: 1, text: '503.17 KM/H', color: '#fff2cc', color2: '#ef7a3b' },
    { frac: 0.9, side: -1, text: '1200V · QUAD MOTOR', color: '#ffffff', color2: '#1e8fd5' },
  ].map((b, i) => ({
    ...b, sampleIdx: Math.round(b.frac * ctx.N), style: 'print', width: 10.2, height: 3.25, elev: 2.5,
    bg: i % 2 === 0 ? '#0f5d8c' : '#f7efe0', intensity: 0.45, border: true,
    color: i % 2 === 0 ? '#ffffff' : '#123c5c', color2: i % 2 === 0 ? b.color2 : '#e07a3b',
  })));

  return (dt, elapsed) => {
    for (const b of boats) {
      const ph = b.userData.phase;
      b.position.y = b.userData.baseY + Math.sin(elapsed * 0.9 + ph) * 0.22;
      b.rotation.z = Math.sin(elapsed * 0.7 + ph) * 0.05;
      b.rotation.x = Math.cos(elapsed * 0.6 + ph * 1.3) * 0.04;
    }
  };
}

let _umbrellaPoleMat = null;
function hullMatForUmbrella() {
  if (!_umbrellaPoleMat) _umbrellaPoleMat = new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.6 });
  return _umbrellaPoleMat;
}

/* ================================================================== */
/*  SCENERY ENTRY                                                      */
/* ================================================================== */
export function createScenery(ctx) {
  let update = null;
  switch (ctx.config.id) {
    case 'desert': createDesert(ctx); break;
    case 'alpine': createAlpine(ctx); break;
    case 'neon': update = createNeon(ctx); break;
    case 'coast': update = createCoast(ctx); break;
    default: break;
  }
  return update;
}

/* ================================================================== */
/*  ATMOSPHERE PARTICLES                                               */
/* ================================================================== */
export function createAtmosphere(config, rng, scene) {
  const id = config.id;
  if (id === 'neon') {
    const COUNT = 950;
    const positions = new Float32Array(COUNT * 6);
    const drops = [];
    for (let i = 0; i < COUNT; i++) {
      drops.push({
        x: (rng() - 0.5) * 78,
        y: rng() * 42 - 6,
        z: (rng() - 0.5) * 78,
        len: 0.8 + rng() * 1.4,
        speed: 26 + rng() * 16,
        drift: 2.4 + rng() * 2.2,
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x9fdcff, transparent: true, opacity: 0.36, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const rain = new THREE.LineSegments(geo, mat);
    rain.frustumCulled = false;
    scene.add(rain);
    return {
      update(dt, elapsed, camera) {
        rain.position.set(camera.position.x, 0, camera.position.z);
        for (let i = 0; i < COUNT; i++) {
          const d = drops[i];
          d.y -= d.speed * dt;
          d.x -= d.drift * dt;
          if (d.y < -8) { d.y += 44; d.x = (rng() - 0.5) * 78; }
          if (d.x < -42) d.x += 84;
          const j = i * 6;
          positions[j] = d.x; positions[j + 1] = d.y; positions[j + 2] = d.z;
          positions[j + 3] = d.x + 0.12; positions[j + 4] = d.y + d.len; positions[j + 5] = d.z + 0.05;
        }
        geo.attributes.position.needsUpdate = true;
        mat.opacity = 0.32 + 0.06 * Math.sin(elapsed * 0.7);
      },
    };
  }

  if (id === 'alpine') {
    const COUNT = 900;
    const positions = new Float32Array(COUNT * 3);
    const flakes = [];
    for (let i = 0; i < COUNT; i++) {
      flakes.push({
        x: (rng() - 0.5) * 76, y: rng() * 34 - 3, z: (rng() - 0.5) * 76,
        speed: 1.6 + rng() * 2.6, sway: 0.5 + rng() * 1.3, phase: rng() * TAU, size: 1,
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const snowTex = makeRadialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)', 64, 0.25);
    const mat = new THREE.PointsMaterial({
      map: snowTex, size: 0.34, transparent: true, opacity: 0.82, depthWrite: false, color: 0xffffff, sizeAttenuation: true,
    });
    const snow = new THREE.Points(geo, mat);
    snow.frustumCulled = false;
    scene.add(snow);
    return {
      update(dt, elapsed, camera) {
        snow.position.set(camera.position.x, 0, camera.position.z);
        for (let i = 0; i < COUNT; i++) {
          const f = flakes[i];
          f.y -= f.speed * dt;
          if (f.y < -3) f.y += 36;
          f.x += Math.sin(elapsed * 0.8 + f.phase) * f.sway * dt;
          positions[i * 3] = f.x; positions[i * 3 + 1] = f.y; positions[i * 3 + 2] = f.z;
        }
        geo.attributes.position.needsUpdate = true;
      },
    };
  }

  if (id === 'coast' || id === 'desert') {
    const isDesert = id === 'desert';
    const COUNT = isDesert ? 220 : 180;
    const positions = new Float32Array(COUNT * 3);
    const motes = [];
    for (let i = 0; i < COUNT; i++) {
      motes.push({
        x: (rng() - 0.5) * 46, y: 0.6 + rng() * 11, z: (rng() - 0.5) * 46,
        phase: rng() * TAU, speed: 0.25 + rng() * 0.45, radius: 0.6 + rng() * 1.6,
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const dotTex = makeRadialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)', 64, 0.2);
    const mat = new THREE.PointsMaterial({
      map: dotTex, size: isDesert ? 0.2 : 0.18, transparent: true, opacity: isDesert ? 0.5 : 0.62,
      depthWrite: false, blending: THREE.AdditiveBlending, color: isDesert ? 0xffd8a8 : 0xfff2d0, sizeAttenuation: true,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    scene.add(points);
    return {
      update(dt, elapsed, camera) {
        points.position.set(camera.position.x, 0, camera.position.z);
        for (let i = 0; i < COUNT; i++) {
          const m = motes[i];
          const a = elapsed * m.speed + m.phase;
          positions[i * 3] = Math.cos(a) * m.radius + Math.sin(a * 0.7 + m.phase) * 2.2 + m.x;
          positions[i * 3 + 1] = m.y + Math.sin(a * 1.3) * 0.8;
          positions[i * 3 + 2] = Math.sin(a * 0.8) * m.radius + Math.cos(a * 1.1 + m.phase) * 2.2 + m.z;
        }
        geo.attributes.position.needsUpdate = true;
      },
    };
  }

  return { update() {} };
}
