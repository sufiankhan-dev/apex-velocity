import * as THREE from 'three';
import {
  makeCanvas,
  toTexture,
  makeAsphaltTextures,
  makeGroundTexture,
  makeBarrierTexture,
  makeCheckerTexture,
  makeSignTexture,
  makeRadialTexture,
} from './textures.js';
import { SkyShader } from './shaders.js';
import { clamp, smoothstep, lerp, mulberry32, mod, mergeBufferGeometries } from './utils.js';
import { createScenery, createAtmosphere } from './scenery.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const col = (hex, mult = 1) => new THREE.Color(hex).multiplyScalar(mult);

export const ROAD_HALF = 8.5;
export const WALL_OFFSET = 11.7;
export const WHEEL_LIMIT = 10.56; // car-centre lateral limit before touching wall
export const CURB_OUTER = 9.14;
export const WALL_HEIGHT = 1.08;
export const CAR_HALF_WIDTH = 1.03;

/* ================================================================== */
/*  TRACK DEFINITIONS                                                  */
/* ================================================================== */
export const TRACKS = [
  {
    id: 'desert',
    name: 'Liwa Desert Highway',
    short: 'Liwa Highway',
    location: 'Al Dhafra · Abu Dhabi',
    tagline: 'The record road.',
    description:
      'A flat-out sunset blast across the Arabian dunes. Long sweeping bends and a monster straight — the closest thing to the E11 record run.',
    laps: 2,
    difficulty: 'High Speed',
    accent: '#ff8a3c',
    accent2: '#ff2e55',
    preview: ['#2a1747', '#c63b45', '#ff9a4a', '#1a1024'],
    lengthLabel: '',
    points: [
      [-220, -434], [60, -440], [340, -432], [560, -410], [720, -310], [790, -120], [760, 80],
      [640, 200], [470, 250], [430, 420], [280, 560], [40, 565], [-140, 450], [-310, 500],
      [-520, 470], [-680, 330], [-740, 110], [-690, -90], [-560, -270], [-440, -360], [-330, -405],
    ],
    sky: {
      top: '#0c1a52', horizon: '#ff6a3c', bottom: '#3a1a12', sunColor: '#ffd08f',
      sunDir: [0.86, 0.07, -0.38], sunSize: 0.05, sunHalo: 1.05, sunGlow: 0.82,
      cloudColor: '#ffab7e', cloudShadow: '#4d2142', cloudAmount: 0.55, cloudScale: 1.15, cloudSpeed: 0.01,
      stars: 0.1, starSeed: 1.0, horizonSharpness: 0.6, skyIntensity: 0.92,
    },
    fog: { color: '#c9714d', density: 0.000125 },
    light: { sunColor: '#ffc58a', sunIntensity: 2.9, lightDir: [0.62, 0.42, -0.34], hemiSky: '#ffb98a', hemiGround: '#3c2a30', hemiIntensity: 0.62 },
    exposure: 0.9,
    bloom: { strength: 0.24, radius: 0.3, threshold: 1.0 },
    envIntensity: 1.0,
    night: true,
    beam: 0.45,
    envGround: '#6e4a30',
    envSun: 4.5,
    envCards: [
      { color: '#ff7a3c', mult: 1.5, pos: [-40, 14, -35], scale: [50, 18] },
      { color: '#ffb347', mult: 1.2, pos: [55, 8, -15], scale: [30, 10] },
      { color: '#5f4bc4', mult: 1.0, pos: [0, 45, 40], scale: [70, 30] },
      { color: '#ff4760', mult: 0.9, pos: [20, 10, 55], scale: [35, 10] },
    ],
    asphalt: { seed: 11, base: '#34343c', dark: '#212228', light: '#4d4d57', cracks: 9, speck: 2600 },
    roadStyle: 'dry',
    surface: '#8d6f4f',
    barrier: { base: '#e6dfd2', stripe: '#d21f2b', dark: '#17191f', accent: '#efb43c', text: 'APEX VELOCITY', hazard: true },
    rail: { color: '#c9ced6', metalness: 0.95, roughness: 0.28 },
    curbA: '#e9e5da', curbB: '#cf202c',
    laneColor: '#f4efe0',
    ground: { base: '#b07a45', colors: ['#b98249', '#a77140', '#c08a51', '#9c693b'], seed: 21, repeat: 105 },
    posts: true,
  },
  {
    id: 'alpine',
    name: 'Stelvio Alpine Pass',
    short: 'Alpine Pass',
    location: 'Stelvio · Italian Alps',
    tagline: 'Dawn above the clouds.',
    description:
      'Switchbacks, a frozen mirror lake and snow-capped giants. Technical, flowing and fast — reward precision on the throttle.',
    laps: 3,
    difficulty: 'Technical',
    accent: '#7ec8ff',
    accent2: '#ffd2a6',
    preview: ['#102a53', '#436b9c', '#f4b58d', '#e9eef5'],
    lengthLabel: '',
    points: [
      [-200, -430], [-40, -445], [150, -425], [330, -360], [420, -230], [360, -80], [210, -20],
      [160, 130], [280, 250], [450, 330], [440, 500], [260, 570], [90, 490], [-20, 360], [-170, 400],
      [-330, 540], [-520, 500], [-640, 340], [-560, 160], [-420, 80], [-460, -80], [-600, -200],
      [-540, -370], [-370, -420],
    ],
    sky: {
      top: '#0f337d', horizon: '#ffd0ad', bottom: '#243a56', sunColor: '#fff1dc',
      sunDir: [0.8, 0.19, 0.42], sunSize: 0.04, sunHalo: 0.95, sunGlow: 0.85,
      cloudColor: '#ffe9d6', cloudShadow: '#7386b3', cloudAmount: 0.46, cloudScale: 1.8, cloudSpeed: 0.007,
      stars: 0.05, starSeed: 2.4, horizonSharpness: 0.62, skyIntensity: 0.92,
    },
    fog: { color: '#a8c2de', density: 0.00011 },
    light: { sunColor: '#ffe4c8', sunIntensity: 2.7, lightDir: [0.5, 0.55, 0.34], hemiSky: '#b8d4ff', hemiGround: '#46564d', hemiIntensity: 0.55 },
    exposure: 0.86,
    bloom: { strength: 0.23, radius: 0.3, threshold: 1.0 },
    envIntensity: 1.0,
    night: false,
    beam: 0,
    envGround: '#c9d6e6',
    envSun: 4.5,
    envCards: [
      { color: '#ffd8b5', mult: 1.8, pos: [-30, 12, -40], scale: [45, 14] },
      { color: '#cfe4ff', mult: 1.4, pos: [45, 25, 10], scale: [45, 22] },
      { color: '#ffffff', mult: 1.6, pos: [0, 55, 0], scale: [70, 30] },
      { color: '#6c88aa', mult: 0.9, pos: [10, 8, 55], scale: [45, 14] },
    ],
    asphalt: { seed: 23, base: '#262a33', dark: '#14161b', light: '#454b57', cracks: 15, speck: 2300 },
    roadStyle: 'dry',
    surface: '#a6b4c4',
    barrier: { base: '#dfe4ea', stripe: '#cc2b35', dark: '#1a1e26', accent: '#2a5d9e', text: 'ALPINE PASS', hazard: false },
    rail: { color: '#d4dae2', metalness: 0.9, roughness: 0.3 },
    curbA: '#eef2f6', curbB: '#2b62a8',
    laneColor: '#eef2f7',
    ground: { base: '#35522f', colors: ['#45683b', '#2b4827', '#557347', '#223d1f'], seed: 31, repeat: 100 },
    posts: true,
    lake: { x: -90, z: 105, rx: 148, rz: 98 },
  },
  {
    id: 'neon',
    name: 'Neon Tokyo Circuit',
    short: 'Neon Tokyo',
    location: 'Shinjuku · Tokyo 2099',
    tagline: 'Midnight. Wet tarmac. No limits.',
    description:
      'Rain-slick streets slice between glowing megatowers. Neon arches, wet reflections and 90-degree city walls under a violet sky.',
    laps: 3,
    difficulty: 'City Sprint',
    accent: '#ff2bd1',
    accent2: '#27e6ff',
    preview: ['#050313', '#3b0f68', '#ff2bd1', '#18d6ff'],
    lengthLabel: '',
    points: [
      [-360, -220], [-120, -220], [180, -220], [420, -220], [560, -150], [610, 0], [560, 150],
      [400, 220], [200, 210], [120, 330], [160, 470], [40, 600], [-140, 600], [-260, 520],
      [-320, 380], [-480, 300], [-620, 220], [-680, 60], [-620, -100], [-480, -180],
    ],
    sky: {
      top: '#03030e', horizon: '#28104f', bottom: '#05030c', sunColor: '#a78bff',
      sunDir: [0.35, 0.42, -0.45], sunSize: 0.022, sunHalo: 0.7, sunGlow: 0.35,
      cloudColor: '#3f2c70', cloudShadow: '#08040f', cloudAmount: 0.26, cloudScale: 1.4, cloudSpeed: 0.02,
      stars: 0.75, starSeed: 3.1, horizonSharpness: 0.48, skyIntensity: 0.72,
    },
    fog: { color: '#0b0720', density: 0.00062 },
    light: { sunColor: '#8ea4ff', sunIntensity: 0.85, lightDir: [0.3, 0.78, 0.4], hemiSky: '#3a4eff', hemiGround: '#19051f', hemiIntensity: 0.42 },
    exposure: 1.02,
    bloom: { strength: 0.58, radius: 0.34, threshold: 0.84 },
    envIntensity: 1.1,
    night: true,
    beam: 1.0,
    topSpeedBonus: 0.02,
    envGround: '#060714',
    envSun: 2.2,
    envCards: [
      { color: '#ff2bd1', mult: 4.5, pos: [-42, 16, -36], scale: [26, 34] },
      { color: '#22e6ff', mult: 4.5, pos: [46, 20, -20], scale: [28, 38] },
      { color: '#6c5cff', mult: 3.0, pos: [0, 42, 34], scale: [50, 24] },
      { color: '#ffb347', mult: 2.4, pos: [38, 12, 42], scale: [24, 16] },
      { color: '#ff3d7f', mult: 3.5, pos: [-48, 8, 28], scale: [22, 18] },
      { color: '#3b82ff', mult: 2.2, pos: [0, 62, -12], scale: [44, 22] },
    ],
    asphalt: { seed: 37, base: '#16171f', dark: '#0a0b10', light: '#2e3142', cracks: 6, speck: 2100 },
    roadStyle: 'wet',
    surface: '#10111b',
    barrier: { base: '#0c0d1c', stripe: '#ff2bd1', dark: '#05060c', accent: '#27e6ff', text: 'APEX NEON', hazard: true, glow: '#2ef0ff' },
    rail: { color: '#1df2ff', emissive: '#22e6ff', emissiveIntensity: 3.6, hdr: true },
    curbA: '#ff2bd1', curbB: '#12203c',
    laneColor: '#c9fbff',
    neonCurb: true,
    ground: { base: '#080912', colors: ['#0c0e1a', '#05060b', '#111527', '#090a12'], seed: 41, repeat: 80 },
    posts: false,
    neonArches: true,
    puddles: true,
  },
  {
    id: 'coast',
    name: 'Costa Azure',
    short: 'Costa Azure',
    location: 'Amalfi Coast · Italy',
    tagline: 'Sun, sea and speed.',
    description:
      'A sun-drenched cliff road above a turquoise sea. Sweeping curves, pastel villages, palm trees and salt air in every apex.',
    laps: 3,
    difficulty: 'Flow',
    accent: '#27d3ff',
    accent2: '#ffd36b',
    preview: ['#1c7fd1', '#6fd8ef', '#f7e6bf', '#f08a5e'],
    lengthLabel: '',
    points: [
      [-520, -340], [-300, -345], [-80, -335], [140, -330], [340, -310], [480, -220], [570, -80],
      [590, 70], [520, 210], [400, 340], [220, 420], [20, 410], [-160, 430], [-340, 390],
      [-500, 310], [-630, 200], [-690, 50], [-650, -120], [-600, -250],
    ],
    sky: {
      top: '#0a45b8', horizon: '#8ad7fb', bottom: '#0a5c8f', sunColor: '#fff6dd',
      sunDir: [0.32, 0.62, 0.55], sunSize: 0.03, sunHalo: 0.7, sunGlow: 1.0,
      cloudColor: '#ffffff', cloudShadow: '#7aa6d2', cloudAmount: 0.36, cloudScale: 2.1, cloudSpeed: 0.006,
      stars: 0.0, starSeed: 4.2, horizonSharpness: 0.68, skyIntensity: 1.02,
    },
    fog: { color: '#8fd3f0', density: 0.000085 },
    light: { sunColor: '#fff3da', sunIntensity: 2.9, lightDir: [0.38, 0.64, 0.4], hemiSky: '#cfeaff', hemiGround: '#7d8460', hemiIntensity: 0.62 },
    exposure: 0.86,
    bloom: { strength: 0.22, radius: 0.3, threshold: 1.0 },
    envIntensity: 1.0,
    night: false,
    beam: 0,
    envGround: '#1b84a5',
    envSun: 4.5,
    envCards: [
      { color: '#ffffff', mult: 1.8, pos: [-20, 55, -10], scale: [80, 35] },
      { color: '#c9edff', mult: 1.6, pos: [45, 22, -25], scale: [50, 24] },
      { color: '#1da3c7', mult: 1.2, pos: [0, 6, 45], scale: [60, 16] },
      { color: '#ffe0a8', mult: 1.6, pos: [40, 14, 30], scale: [36, 12] },
    ],
    asphalt: { seed: 53, base: '#282c35', dark: '#15171d', light: '#474c59', cracks: 11, speck: 2500 },
    roadStyle: 'dry',
    surface: '#a3b1c0',
    barrier: { base: '#eef0ee', stripe: '#1f7fb8', dark: '#1a1d23', accent: '#ef9b3e', text: 'COSTA AZURE', hazard: false },
    rail: { color: '#e8ebee', metalness: 0.85, roughness: 0.3 },
    curbA: '#f2ede2', curbB: '#d8602a',
    laneColor: '#f5f1e4',
    posts: true,
    coastline: true,
  },
];

TRACKS.forEach((t) => {
  // Approximate length for menu cards before a scene is built.
  const c = new THREE.CatmullRomCurve3(t.points.map(([x, z]) => V3(x, 0, z)), true, 'centripetal', 0.5);
  const len = c.getLength();
  t.lengthMeters = len;
  t.lengthLabel = `${(len / 1000).toFixed(2)} km`;
});

export function getTrackMeta(id) {
  return TRACKS.find((t) => t.id === id) || TRACKS[0];
}

/* ================================================================== */
/*  COASTLINE HELPERS                                                  */
/* ================================================================== */
export function coastLineX(z) {
  return 700 + 65 * Math.sin(z * 0.005 + 0.6) + 32 * Math.cos(z * 0.0115);
}
export const SEA_LEVEL = -2.0;

function makeWaveBump() {
  const S = 256;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  const img = x.createImageData(S, S);
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const u = (px / S) * Math.PI * 2;
      const v = (py / S) * Math.PI * 2;
      let h =
        Math.sin(u * 4 + v * 3) * 0.5 +
        Math.sin(u * 7 - v * 5 + 1.3) * 0.3 +
        Math.sin(u * 11 + v * 9 + 2.1) * 0.15 +
        Math.sin(u * 2 - v * 8) * 0.35;
      const val = Math.round((h * 0.25 + 0.5) * 255);
      const idx = (py * S + px) * 4;
      img.data[idx] = val;
      img.data[idx + 1] = val;
      img.data[idx + 2] = val;
      img.data[idx + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return toTexture(c, { srgb: false, repeat: [18, 18] });
}

function buildCoastTerrain(scene, distToTrack) {
  const size = 8400;
  const seg = 210;
  const cx = 900;
  const cz = 0;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cGrassA = new THREE.Color('#3f8a3e');
  const cGrassB = new THREE.Color('#78a246');
  const cDry = new THREE.Color('#c4a95a');
  const cRock = new THREE.Color('#a08a68');
  const cRockDark = new THREE.Color('#6e5c48');
  const cSand = new THREE.Color('#f2e0ac');
  const cDeep = new THREE.Color('#0c4258');
  const tmp = new THREE.Color();
  const heights = new Float32Array(pos.count);

  function terrainHeight(x, z, dTrackOverride = null) {
    const d = x - coastLineX(z);
    if (d > -6) {
      return lerp(-0.3, -8.5, smoothstep(-6, 26, d));
    }
    const dTrack = dTrackOverride === null ? distToTrack(x, z) : dTrackOverride;
    const n = Math.sin(x * 0.012 + 1.3) * Math.cos(z * 0.011 - 0.4) + 0.6 * Math.sin(x * 0.025 + z * 0.02) + 0.35 * Math.cos(x * 0.06 - z * 0.05);
    const inlandGuard = 1 - smoothstep(-150, -28, d) * 0.92;
    const hills = (n * 0.5 + 0.5) * 6.5 * smoothstep(21, 190, dTrack) * inlandGuard;
    let h = -0.24 + hills;
    h = lerp(h, -8.5, smoothstep(-30, -6, d));
    return h;
  }

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx;
    const z = pos.getZ(i) + cz;
    const dTrack = distToTrack(x, z);
    const d = x - coastLineX(z);
    const h = terrainHeight(x, z, dTrack);
    heights[i] = h;
    pos.setX(i, x);
    pos.setZ(i, z);
    pos.setY(i, h);

    const n = Math.sin(x * 0.012 + 1.3) * Math.cos(z * 0.011 - 0.4) + 0.5 * Math.sin(x * 0.03 - z * 0.024);
    if (d > -8) {
      if (h < SEA_LEVEL - 0.3) tmp.copy(cSand).lerp(cDeep, smoothstep(-2.4, -7.5, h));
      else tmp.copy(cSand).lerp(cRockDark, smoothstep(-1.9, -0.5, h));
    } else if (d > -34) {
      tmp.copy(cRock).lerp(cRockDark, 0.5 + 0.5 * Math.sin(x * 0.04 + z * 0.03));
      tmp.lerp(cDry, smoothstep(-34, -16, d) * 0.55);
    } else {
      tmp.copy(cGrassA).lerp(cGrassB, clamp(n * 0.5 + 0.5, 0, 1));
      const dryMix = smoothstep(0.1, 0.75, Math.sin(x * 0.008 + z * 0.006 + 2.2) * 0.5 + 0.5) * smoothstep(25, 160, dTrack);
      tmp.lerp(cDry, dryMix * 0.62);
      tmp.lerp(cRock, smoothstep(-70, -32, d) * 0.4);
      if (dTrack < 22) tmp.lerp(cGrassA, 0.5);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.4 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = false;
  scene.add(mesh);

  // Turquoise sea
  const wave = makeWaveBump();
  const seaMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b86ad,
    roughness: 0.12,
    metalness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    bumpMap: wave,
    bumpScale: 1.6,
    envMapIntensity: 1.55,
  });
  const seaGeo = new THREE.PlaneGeometry(16000, 14000, 1, 1);
  seaGeo.rotateX(-Math.PI / 2);
  const sea = new THREE.Mesh(seaGeo, seaMat);
  sea.position.set(4800, SEA_LEVEL, 0);
  scene.add(sea);

  return {
    terrainHeight: (x, z) => terrainHeight(x, z),
    update(dt) {
      wave.offset.x = (wave.offset.x + dt * 0.01) % 1;
      wave.offset.y = (wave.offset.y + dt * 0.006) % 1;
    },
    sea,
    seaMat,
  };
}

/* ================================================================== */
/*  SKY + ENVIRONMENT                                                  */
/* ================================================================== */
function skyMaterialFromConfig(sky) {
  const u = THREE.UniformsUtils.clone(SkyShader.uniforms);
  u.topColor.value = col(sky.top);
  u.horizonColor.value = col(sky.horizon);
  u.bottomColor.value = col(sky.bottom);
  u.sunColor.value = col(sky.sunColor);
  u.sunDir.value = V3(...sky.sunDir).normalize();
  u.sunSize.value = sky.sunSize;
  u.sunHalo.value = sky.sunHalo;
  u.sunGlow.value = sky.sunGlow;
  u.cloudColor.value = col(sky.cloudColor);
  u.cloudShadow.value = col(sky.cloudShadow);
  u.cloudAmount.value = sky.cloudAmount;
  u.cloudScale.value = sky.cloudScale;
  u.cloudSpeed.value = sky.cloudSpeed;
  u.stars.value = sky.stars;
  u.starSeed.value = sky.starSeed;
  u.skyIntensity.value = sky.skyIntensity;
  u.horizonSharpness.value = sky.horizonSharpness;
  u.time.value = 0;
  return new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: SkyShader.vertexShader,
    fragmentShader: SkyShader.fragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
}

function makeEnvMap(renderer, pmrem, config) {
  const envScene = new THREE.Scene();
  const skyMat = skyMaterialFromConfig(config.sky);
  const skyGeo = new THREE.SphereGeometry(120, 32, 20);
  const sky = new THREE.Mesh(skyGeo, skyMat);
  envScene.add(sky);

  // ground disc
  const groundMat = new THREE.MeshBasicMaterial({ color: col(config.envGround, 0.85), side: THREE.DoubleSide });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(115, 40), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -2.5;
  envScene.add(ground);

  const disposables = [];
  // sun card
  const sunPos = V3(...config.sky.sunDir).normalize().multiplyScalar(85);
  const sunCardMat = new THREE.MeshBasicMaterial({ color: col(config.sky.sunColor, config.envSun), side: THREE.DoubleSide });
  const sunCard = new THREE.Mesh(new THREE.PlaneGeometry(22, 14), sunCardMat);
  sunCard.position.copy(sunPos);
  sunCard.lookAt(0, 0, 0);
  envScene.add(sunCard);
  disposables.push(sunCardMat, sunCard.geometry);

  // coloured softbox cards for paint reflections
  for (const card of config.envCards || []) {
    const m = new THREE.MeshBasicMaterial({ color: col(card.color, card.mult), side: THREE.DoubleSide });
    const g = new THREE.PlaneGeometry(1, 1);
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(...card.pos);
    mesh.scale.set(card.scale[0], card.scale[1], 1);
    mesh.lookAt(0, 2, 0);
    envScene.add(mesh);
    disposables.push(m, g);
  }

  const rt = pmrem.fromScene(envScene, 0.035, 0.5, 400);
  // cleanup
  envScene.remove(sky, ground, sunCard);
  skyGeo.dispose();
  skyMat.dispose();
  ground.geometry.dispose();
  groundMat.dispose();
  disposables.forEach((d) => d.dispose && d.dispose());
  return rt;
}

/* ================================================================== */
/*  RIBBON HELPERS                                                     */
/* ================================================================== */
function ribbonGeometry(frames, offA, offB, y, opts = {}) {
  const { vScale = 0.125, uA = 0, uB = 1, ds = 3, colorFn = null } = opts;
  const N = frames.length;
  const positions = new Float32Array((N + 1) * 2 * 3);
  const uvs = new Float32Array((N + 1) * 2 * 2);
  const colors = colorFn ? new Float32Array((N + 1) * 2 * 3) : null;
  const indices = [];
  for (let k = 0; k <= N; k++) {
    const f = frames[k % N];
    const ax = f.p.x + f.r.x * offA;
    const az = f.p.z + f.r.z * offA;
    const bx = f.p.x + f.r.x * offB;
    const bz = f.p.z + f.r.z * offB;
    const vi = k * 2;
    positions.set([ax, y, az, bx, y, bz], vi * 3);
    const v = k * ds * vScale;
    uvs.set([uA, v, uB, v], vi * 2);
    if (colorFn) {
      const c = colorFn(k % N);
      colors.set([c.r, c.g, c.b, c.r, c.g, c.b], vi * 3);
    }
    if (k < N) {
      const a = vi;
      const b = vi + 1;
      const c2 = vi + 2;
      const d = vi + 3;
      indices.push(a, b, c2, b, d, c2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colors) geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function wallGeometry(frames, offset, height, ds, vScale = 1 / 26) {
  const N = frames.length;
  const positions = new Float32Array((N + 1) * 2 * 3);
  const uvs = new Float32Array((N + 1) * 2 * 2);
  const indices = [];
  for (let k = 0; k <= N; k++) {
    const f = frames[k % N];
    const x = f.p.x + f.r.x * offset;
    const z = f.p.z + f.r.z * offset;
    const vi = k * 2;
    positions.set([x, 0, z, x, height, z], vi * 3);
    const u = k * ds * vScale;
    uvs.set([u, 0, u, 1], vi * 2);
    if (k < N) {
      const a = vi, b = vi + 1, c = vi + 2, d = vi + 3;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function dashesGeometry(frames, offA, offB, y, ds, on = 2, off = 3, vScale = 0.3) {
  const N = frames.length;
  const positions = [];
  const uvs = [];
  const indices = [];
  let vCount = 0;
  for (let i = 0; i < N; i += on + off) {
    for (let k = 0; k < on; k++) {
      const i0 = (i + k) % N;
      const i1 = (i + k + 1) % N;
      const f0 = frames[i0];
      const f1 = frames[i1];
      const a = [f0.p.x + f0.r.x * offA, y, f0.p.z + f0.r.z * offA];
      const b = [f0.p.x + f0.r.x * offB, y, f0.p.z + f0.r.z * offB];
      const c = [f1.p.x + f1.r.x * offA, y, f1.p.z + f1.r.z * offA];
      const d = [f1.p.x + f1.r.x * offB, y, f1.p.z + f1.r.z * offB];
      positions.push(...a, ...b, ...c, ...d);
      const v0 = k * ds * vScale;
      const v1 = (k + 1) * ds * vScale;
      uvs.push(0, v0, 1, v0, 0, v1, 1, v1);
      indices.push(vCount, vCount + 1, vCount + 2, vCount + 1, vCount + 3, vCount + 2);
      vCount += 4;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/* ================================================================== */
/*  TRACK BUILDER                                                      */
/* ================================================================== */
export function buildTrack(config, renderer, pmrem) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(new THREE.Color(config.fog.color), config.fog.density);

  /* ---------- curve sampling ---------- */
  const curve = new THREE.CatmullRomCurve3(
    config.points.map(([x, z]) => V3(x, 0, z)),
    true,
    'centripetal',
    0.5
  );
  const length = curve.getLength();
  const N = Math.round(length / 3.0);
  const ds = length / N;
  const frames = [];
  for (let i = 0; i < N; i++) {
    const t = i / N;
    const p = curve.getPointAt(t);
    const tan = curve.getTangentAt(t);
    tan.y = 0;
    tan.normalize();
    const r = V3(-tan.z, 0, tan.x);
    frames.push({ p: V3(p.x, 0, p.z), t: tan, r, k: 0, dist: i * ds });
  }
  for (let i = 0; i < N; i++) {
    const a = frames[(i - 3 + N) % N].t;
    const b = frames[(i + 3) % N].t;
    const cross = a.x * b.z - a.z * b.x;
    const dot = a.x * b.x + a.z * b.z;
    frames[i].k = Math.atan2(cross, dot) / (6 * ds);
    frames[i].kAbs = Math.abs(frames[i].k);
  }
  // smoothed curvature for AI speed planning
  for (let i = 0; i < N; i++) {
    let s = 0;
    for (let j = -4; j <= 4; j++) s += frames[(i + j + N) % N].kAbs;
    frames[i].kSmooth = s / 9;
  }

  // bounds
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const f of frames) {
    minX = Math.min(minX, f.p.x); maxX = Math.max(maxX, f.p.x);
    minZ = Math.min(minZ, f.p.z); maxZ = Math.max(maxZ, f.p.z);
  }
  const bounds = { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };

  const distToTrack = (x, z, stride = 4) => {
    let best = Infinity;
    for (let i = 0; i < N; i += stride) {
      const f = frames[i];
      const dx = x - f.p.x;
      const dz = z - f.p.z;
      const d = dx * dx + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  };

  /* ---------- environment map + sky ---------- */
  const envRT = makeEnvMap(renderer, pmrem, config);
  scene.environment = envRT.texture;
  scene.environmentIntensity = config.envIntensity;

  const skyMat = skyMaterialFromConfig(config.sky);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  /* ---------- lights ---------- */
  const hemi = new THREE.HemisphereLight(new THREE.Color(config.light.hemiSky), new THREE.Color(config.light.hemiGround), config.light.hemiIntensity);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(new THREE.Color(config.light.sunColor), config.light.sunIntensity);
  const lightDir = V3(...config.light.lightDir).normalize();
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 320;
  sun.shadow.camera.left = -75;
  sun.shadow.camera.right = 75;
  sun.shadow.camera.top = 75;
  sun.shadow.camera.bottom = -75;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.045;
  scene.add(sun);
  scene.add(sun.target);

  /* ---------- road surfaces ---------- */
  const asphalt = makeAsphaltTextures(config.asphalt);
  asphalt.map.anisotropy = 16;
  asphalt.bumpMap.anisotropy = 8;
  let roadMat;
  if (config.roadStyle === 'wet') {
    roadMat = new THREE.MeshPhysicalMaterial({
      map: asphalt.map,
      bumpMap: asphalt.bumpMap,
      bumpScale: 0.018,
      color: 0xffffff,
      roughness: 0.17,
      metalness: 0.52,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.95,
    });
  } else {
    roadMat = new THREE.MeshStandardMaterial({
      map: asphalt.map,
      bumpMap: asphalt.bumpMap,
      bumpScale: 0.035,
      roughness: 0.57,
      metalness: 0.06,
      envMapIntensity: config.id === 'alpine' ? 0.85 : 0.55,
    });
  }
  roadMat.map.repeat.set(1, 1);
  const road = new THREE.Mesh(ribbonGeometry(frames, -ROAD_HALF, ROAD_HALF, 0.012, { vScale: 1 / 7.5, ds }), roadMat);
  road.receiveShadow = true;
  scene.add(road);

  // shoulders / run-off
  const surfaceTex = makeGroundTexture({
    seed: (config.asphalt.seed || 1) + 9,
    base: config.surface,
    colors: ['#ffffff22', '#00000022', config.surface, config.surface],
    count: 1400,
  });
  surfaceTex.repeat.set(2, 14);
  const surfaceMat = new THREE.MeshStandardMaterial({
    map: surfaceTex,
    color: 0xffffff,
    roughness: config.roadStyle === 'wet' ? 0.42 : 0.95,
    metalness: config.roadStyle === 'wet' ? 0.25 : 0.02,
    envMapIntensity: config.roadStyle === 'wet' ? 0.9 : 0.35,
  });
  const shoulderL = new THREE.Mesh(ribbonGeometry(frames, -WALL_OFFSET, -CURB_OUTER, 0.004, { vScale: 0.2, ds }), surfaceMat);
  const shoulderR = new THREE.Mesh(ribbonGeometry(frames, CURB_OUTER, WALL_OFFSET, 0.004, { vScale: 0.2, ds }), surfaceMat);
  shoulderL.receiveShadow = shoulderR.receiveShadow = true;
  scene.add(shoulderL, shoulderR);

  // curbs with alternating vertex colours
  const curbA = new THREE.Color(config.curbA);
  const curbB = new THREE.Color(config.curbB);
  if (config.neonCurb) {
    curbA.multiplyScalar(2.2);
    curbB.multiplyScalar(0.8);
  }
  const curbColorFn = (i) => (Math.floor(i / 3) % 2 === 0 ? curbA : curbB);
  const curbMat = config.neonCurb
    ? new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
    : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05, envMapIntensity: 0.5 });
  const curbL = new THREE.Mesh(ribbonGeometry(frames, -CURB_OUTER, -ROAD_HALF, 0.02, { vScale: 0.2, ds, colorFn: curbColorFn }), curbMat);
  const curbR = new THREE.Mesh(ribbonGeometry(frames, ROAD_HALF, CURB_OUTER, 0.02, { vScale: 0.2, ds, colorFn: curbColorFn }), curbMat);
  scene.add(curbL, curbR);

  // lane markings
  let laneMat;
  if (config.roadStyle === 'wet') {
    laneMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(config.laneColor).multiplyScalar(1.45), toneMapped: false });
  } else {
    laneMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(config.laneColor), roughness: 0.6, metalness: 0.0, envMapIntensity: 0.4 });
  }
  const laneGeos = [
    ribbonGeometry(frames, -ROAD_HALF + 0.28, -ROAD_HALF + 0.42, 0.023, { vScale: 0.1, ds }),
    ribbonGeometry(frames, ROAD_HALF - 0.42, ROAD_HALF - 0.28, 0.023, { vScale: 0.1, ds }),
    dashesGeometry(frames, -0.075, 0.075, 0.023, ds, 2, 3, 0.2),
  ];
  const laneMesh = new THREE.Mesh(mergeBufferGeometries(laneGeos), laneMat);
  scene.add(laneMesh);

  // start / finish line
  const checkerTex = makeCheckerTexture(16, 2, '#f5f4ef', '#0b0b0e');
  checkerTex.anisotropy = 16;
  const startLine = new THREE.Mesh(
    new THREE.PlaneGeometry(ROAD_HALF * 2, 2.8),
    new THREE.MeshBasicMaterial({ map: checkerTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  );
  {
    const f = frames[0];
    const m = new THREE.Matrix4().makeBasis(f.r, f.t, V3(0, 1, 0));
    startLine.quaternion.setFromRotationMatrix(m);
    startLine.position.copy(f.p).add(V3(0, 0.028, 0));
    scene.add(startLine);
  }

  /* ---------- barrier walls ---------- */
  const barrierTex = makeBarrierTexture(config.barrier);
  const barrierMat = new THREE.MeshStandardMaterial({
    map: barrierTex,
    side: THREE.DoubleSide,
    roughness: config.roadStyle === 'wet' ? 0.34 : 0.55,
    metalness: config.roadStyle === 'wet' ? 0.45 : 0.18,
    envMapIntensity: config.roadStyle === 'wet' ? 1.3 : 0.5,
    emissive: config.roadStyle === 'wet' ? 0xffffff : 0x000000,
    emissiveMap: config.roadStyle === 'wet' ? barrierTex : null,
    emissiveIntensity: config.roadStyle === 'wet' ? 0.85 : 0,
  });
  // the far (right-hand) wall shows its inner face, so mirror its texture to keep the lettering readable
  const barrierTexR = barrierTex.clone();
  barrierTexR.wrapS = THREE.RepeatWrapping;
  barrierTexR.repeat.x = -1;
  barrierTexR.needsUpdate = true;
  const barrierMatR = barrierMat.clone();
  barrierMatR.map = barrierTexR;
  if (config.roadStyle === 'wet') barrierMatR.emissiveMap = barrierTexR;
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(wallGeometry(frames, side * WALL_OFFSET, WALL_HEIGHT, ds), side === 1 ? barrierMatR : barrierMat);
    wall.receiveShadow = true;
    scene.add(wall);
    // top rail
    const railMat = config.rail.hdr
      ? new THREE.MeshBasicMaterial({ color: col(config.rail.color, config.rail.emissiveIntensity), toneMapped: false })
      : new THREE.MeshStandardMaterial({
          color: new THREE.Color(config.rail.color),
          metalness: config.rail.metalness,
          roughness: config.rail.roughness,
          envMapIntensity: 1.0,
        });
    const rail = new THREE.Mesh(ribbonGeometry(frames, side * WALL_OFFSET - 0.16, side * WALL_OFFSET + 0.16, WALL_HEIGHT + 0.035, { vScale: 0.1, ds }), railMat);
    scene.add(rail);
    // inner low glow strip on walls (neon)
    if (config.roadStyle === 'wet') {
      const stripMat = new THREE.MeshBasicMaterial({
        color: col(side > 0 ? '#ff2bd1' : '#22e6ff', 2.6),
        toneMapped: false,
      });
      const strip = new THREE.Mesh(ribbonGeometry(frames, side * (WALL_OFFSET - 0.025) - 0.035, side * (WALL_OFFSET - 0.025) + 0.035, 0.22, { vScale: 0.1, ds }), stripMat);
      scene.add(strip);
    }
  }
  // support posts behind barrier
  if (config.posts) {
    const postGeo = new THREE.BoxGeometry(0.16, 0.98, 0.22);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x6d727c, metalness: 0.8, roughness: 0.4, envMapIntensity: 0.7 });
    const stride = 3;
    const perSide = Math.floor(N / stride);
    const posts = new THREE.InstancedMesh(postGeo, postMat, perSide * 2);
    const dummy = new THREE.Object3D();
    let pi = 0;
    for (const side of [-1, 1]) {
      for (let i = 0; i < perSide; i++) {
        const f = frames[(i * stride) % N];
        const off = side * (WALL_OFFSET + 0.16);
        dummy.position.set(f.p.x + f.r.x * off, 0.48, f.p.z + f.r.z * off);
        dummy.rotation.set(0, Math.atan2(f.t.x, f.t.z), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        posts.setMatrixAt(pi++, dummy.matrix);
      }
    }
    posts.count = pi;
    posts.instanceMatrix.needsUpdate = true;
    scene.add(posts);
  }

  /* ---------- ground / terrain ---------- */
  let coast = null;
  if (config.coastline) {
    coast = buildCoastTerrain(scene, distToTrack);
    scene.userData.terrainHeight = coast.terrainHeight;
  } else {
    const groundTex = makeGroundTexture(config.ground);
    groundTex.repeat.set(config.ground.repeat, config.ground.repeat);
    const groundMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: config.groundEnvIntensity ?? 0.32,
      color: 0xffffff,
    });
    const groundGeo = new THREE.PlaneGeometry(12000, 12000, 1, 1);
    groundGeo.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.position.set(bounds.cx, -0.09, bounds.cz);
    scene.add(ground);
  }

  /* ---------- start / finish gantry ---------- */
  const gantry = new THREE.Group();
  {
    const f = frames[0];
    gantry.position.copy(f.p);
    gantry.rotation.y = Math.atan2(f.t.x, f.t.z);
    const px = ROAD_HALF + 2.15;
    const pillarGeo = new THREE.BoxGeometry(0.58, 7.4, 0.65);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1a1c22, metalness: 0.75, roughness: 0.3, envMapIntensity: 1.0 });
    for (const sx of [-1, 1]) {
      const p = new THREE.Mesh(pillarGeo, pillarMat);
      p.position.set(sx * px, 3.7, 0);
      p.castShadow = true;
      gantry.add(p);
      const trimMat = new THREE.MeshBasicMaterial({ color: col(config.accent, 2.6), toneMapped: false });
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.11, 6.7, 0.7), trimMat);
      trim.position.set(sx * (px - 0.31), 3.5, -0.02);
      gantry.add(trim);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(px * 2 + 0.9, 0.85, 0.8), pillarMat);
    beam.position.set(0, 7.0, 0);
    beam.castShadow = true;
    gantry.add(beam);

    const bannerTex = makeSignTexture('APEX VELOCITY', {
      width: 1024, height: 160, color: '#ffffff', color2: config.accent, bg: '#0a0b10', font: 'Orbitron', border: true,
    });
    const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex, toneMapped: false, color: new THREE.Color(1.35, 1.35, 1.35) });
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(15.5, 2.3), bannerMat);
    banner.position.set(0, 7.0, -0.43);
    banner.rotation.y = Math.PI;
    gantry.add(banner);

    const backing = new THREE.Mesh(new THREE.BoxGeometry(16.1, 2.7, 0.22), pillarMat);
    backing.position.set(0, 7.0, -0.3);
    gantry.add(backing);

    // start lights
    const lightGeo = new THREE.SphereGeometry(0.27, 16, 12);
    lightGeo.scale(1, 1, 0.55);
    const lights = [];
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x240507, toneMapped: false });
      const m = new THREE.Mesh(lightGeo, mat);
      m.position.set((i - 2) * 1.0, 5.35, -0.46);
      m.rotation.y = Math.PI;
      gantry.add(m);
      lights.push(mat);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.72, 0.2), pillarMat);
      housing.position.set((i - 2) * 1.0, 5.35, -0.33);
      gantry.add(housing);
    }
    gantry.userData.lights = lights;
  }
  scene.add(gantry);

  function setStartLights(state) {
    const lights = gantry.userData.lights;
    lights.forEach((mat, i) => {
      if (state === 0) mat.color.setRGB(0.12, 0.015, 0.02);
      else if (state === 'go') mat.color.setRGB(0.25, 0.95, 0.42).multiplyScalar(3.2);
      else if (i < state) mat.color.setRGB(1.0, 0.06, 0.1).multiplyScalar(4.0);
      else mat.color.setRGB(0.12, 0.015, 0.02);
    });
  }

  /* ---------- scenery context ---------- */
  const rng = mulberry32(config.asphalt.seed * 131 + 7);
  const ctx = {
    scene, config, frames, N, ds, curve,
    roadHalf: ROAD_HALF, wallOffset: WALL_OFFSET, wallHeight: WALL_HEIGHT, bounds,
    rng, distToTrack,
    accent: config.accent, accent2: config.accent2,
    terrainHeight: coast ? coast.terrainHeight : () => 0,
    coastX: coastLineX,
    seaLevel: SEA_LEVEL,
  };
  const sceneryUpdate = createScenery(ctx);

  /* ---------- atmosphere (rain / snow / petals / dust) ---------- */
  const atmosphere = createAtmosphere(config, mulberry32(config.asphalt.seed * 977 + 3), scene);

  /* ---------- API ---------- */
  const tmpV = V3(0, 0, 0);

  function frameAtDist(dist) {
    const s = mod(dist / ds, N);
    const i0 = Math.floor(s) % N;
    const i1 = (i0 + 1) % N;
    const t = s - Math.floor(s);
    const a = frames[i0];
    const b = frames[i1];
    return {
      x: lerp(a.p.x, b.p.x, t),
      z: lerp(a.p.z, b.p.z, t),
      tx: lerp(a.t.x, b.t.x, t),
      tz: lerp(a.t.z, b.t.z, t),
      rx: lerp(a.r.x, b.r.x, t),
      rz: lerp(a.r.z, b.r.z, t),
      k: lerp(a.k, b.k, t),
      kSmooth: lerp(a.kSmooth, b.kSmooth, t),
      idx: s,
    };
  }

  function nearest(pos, hint = 0, window = 42) {
    let best = Infinity;
    let bi = hint;
    for (let k = -window; k <= window; k++) {
      const i = mod(hint + k, N);
      const f = frames[i];
      const dx = pos.x - f.p.x;
      const dz = pos.z - f.p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < best) { best = d2; bi = i; }
    }
    const f = frames[bi];
    const dx = pos.x - f.p.x;
    const dz = pos.z - f.p.z;
    const offset = dx * f.r.x + dz * f.r.z;
    const along = dx * f.t.x + dz * f.t.z;
    return { idx: bi, offset, along, frame: f };
  }

  function gridSlot(i, total) {
    // two-wide grid, staggered, ending ~22m before the line
    const row = Math.floor(i / 2);
    const col = i % 2 === 0 ? 1 : -1;
    const back = 9 + row * 7.8 + (col > 0 ? 0 : 3.2);
    const f = frameAtDist(length - back);
    return {
      x: f.x + f.rx * col * 2.5,
      z: f.z + f.rz * col * 2.5,
      yaw: Math.atan2(f.tx, f.tz),
      dist: length - back,
      idx: mod(Math.round((length - back) / ds), N),
    };
  }

  let time = 0;
  const track = {
    id: config.id,
    config,
    scene,
    frames,
    N,
    ds,
    length,
    bounds,
    curve,
    sky,
    sun,
    lightDir,
    hemi,
    envRT,
    framesNear: frames,
    frameAtDist,
    nearest,
    gridSlot,
    setStartLights,
    renderer,
    getStartLights: () => gantry.userData.lights,
    update(dt, elapsed, playerPos, camera) {
      time = elapsed;
      skyMat.uniforms.time.value = elapsed;
      sky.position.copy(camera.position);
      if (playerPos) {
        sun.position.copy(playerPos).addScaledVector(lightDir, 130);
        sun.target.position.copy(playerPos);
        sun.target.updateMatrixWorld();
      }
      if (coast) coast.update(dt);
      if (sceneryUpdate) sceneryUpdate(dt, elapsed, playerPos, camera);
      if (atmosphere) atmosphere.update(dt, elapsed, camera);
    },
    dispose() {
      // Kept simple: cached tracks live for the session. Geometry disposal is handled by page teardown.
      envRT.dispose();
    },
  };

  return track;
}
