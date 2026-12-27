import * as THREE from 'three';
import { roundedBoxGeometry, flatShapeGeometry, clamp } from './utils.js';
import {
  makeCarbonTexture,
  makeRoundelTexture,
  makeTextDecal,
  makePlateTexture,
  makeRadialTexture,
} from './textures.js';

/* ------------------------------------------------------------------ */
/*  Shared caches (geometry + static materials are reused by AI cars)  */
/* ------------------------------------------------------------------ */
const GEO = new Map();
const TEX = new Map();
const STATIC_MAT = new Map();
const geo = (key, factory) => {
  if (!GEO.has(key)) GEO.set(key, factory());
  return GEO.get(key);
};
const tex = (key, factory) => {
  if (!TEX.has(key)) TEX.set(key, factory());
  return TEX.get(key);
};
const staticMat = (key, factory) => {
  if (!STATIC_MAT.has(key)) STATIC_MAT.set(key, factory());
  return STATIC_MAT.get(key);
};

function carbonMaterial() {
  return staticMat('carbon', () => {
    const map = tex('carbonTex', () => makeCarbonTexture());
    return new THREE.MeshPhysicalMaterial({
      map,
      color: 0x9aa0ad,
      metalness: 0.55,
      roughness: 0.34,
      clearcoat: 0.85,
      clearcoatRoughness: 0.16,
      envMapIntensity: 1.15,
    });
  });
}
function matteCarbon() {
  return staticMat('matteCarbon', () =>
    new THREE.MeshStandardMaterial({ color: 0x07080a, metalness: 0.25, roughness: 0.62, envMapIntensity: 0.6 })
  );
}
function glassMaterial() {
  return staticMat('glass', () =>
    new THREE.MeshPhysicalMaterial({
      color: 0x060d19,
      metalness: 0.82,
      roughness: 0.035,
      clearcoat: 1.0,
      clearcoatRoughness: 0.015,
      envMapIntensity: 2.15,
    })
  );
}
function tireMaterial() {
  return staticMat('tire', () =>
    new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.35 })
  );
}
function rimMaterial() {
  return staticMat('rim', () =>
    new THREE.MeshStandardMaterial({ color: 0x9ba0a8, metalness: 1.0, roughness: 0.24, envMapIntensity: 1.35 })
  );
}
function rimDarkMaterial() {
  return staticMat('rimDark', () =>
    new THREE.MeshStandardMaterial({ color: 0x15171c, metalness: 0.9, roughness: 0.36, envMapIntensity: 0.9 })
  );
}
function chromeMaterial() {
  return staticMat('chrome', () =>
    new THREE.MeshStandardMaterial({ color: 0xe8ebf0, metalness: 1.0, roughness: 0.1, envMapIntensity: 1.8 })
  );
}
function caliperMaterial() {
  return staticMat('caliper', () =>
    new THREE.MeshStandardMaterial({
      color: 0xf5c518,
      metalness: 0.65,
      roughness: 0.32,
      emissive: 0x3a2a00,
      emissiveIntensity: 0.4,
    })
  );
}
function plateGlowMaterial() {
  return staticMat('plateGlow', () => new THREE.MeshStandardMaterial({ color: 0x07080b, metalness: 0.4, roughness: 0.5 }));
}

function decalMaterial(texture, opts = {}) {
  return new THREE.MeshStandardMaterial({
    map: texture,
    transparent: true,
    alphaTest: 0.06,
    roughness: 0.5,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    depthWrite: false,
    ...opts,
  });
}

/* ------------------------------------------------------------------ */
/*  Body shell: smooth lofted hull                                     */
/*  Keys: [z, halfWidth, floorY, shoulderY, centerTopY]                */
/* ------------------------------------------------------------------ */
const BODY_KEYS = [
  [-2.55, 0.06, 0.45, 0.52, 0.53],
  [-2.53, 0.48, 0.40, 0.60, 0.63],
  [-2.46, 0.80, 0.34, 0.72, 0.75],
  [-2.30, 0.92, 0.29, 0.79, 0.80],
  [-2.00, 0.995, 0.25, 0.86, 0.82],
  [-1.62, 1.02, 0.21, 0.93, 0.83],
  [-1.25, 1.02, 0.19, 0.92, 0.82],
  [-0.85, 1.005, 0.17, 0.82, 0.80],
  [-0.45, 0.985, 0.15, 0.72, 0.80],
  [0.0, 0.975, 0.15, 0.70, 0.80],
  [0.45, 0.975, 0.15, 0.70, 0.8],
  [0.85, 0.965, 0.15, 0.73, 0.78],
  [1.15, 0.975, 0.15, 0.85, 0.73],
  [1.52, 1.005, 0.15, 0.93, 0.72],
  [1.82, 0.995, 0.15, 0.86, 0.7],
  [2.10, 0.93, 0.17, 0.72, 0.65],
  [2.32, 0.78, 0.22, 0.61, 0.6],
  [2.47, 0.52, 0.30, 0.53, 0.54],
  [2.53, 0.08, 0.40, 0.46, 0.47],
];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function sampleBody(z) {
  const keys = BODY_KEYS;
  let i = 0;
  while (i < keys.length - 2 && z > keys[i + 1][0]) i++;
  const k0 = keys[Math.max(0, i - 1)];
  const k1 = keys[i];
  const k2 = keys[i + 1];
  const k3 = keys[Math.min(keys.length - 1, i + 2)];
  const t = clamp((z - k1[0]) / (k2[0] - k1[0]), 0, 1);
  return {
    W: Math.max(0.02, catmull(k0[1], k1[1], k2[1], k3[1], t)),
    y0: catmull(k0[2], k1[2], k2[2], k3[2], t),
    yS: catmull(k0[3], k1[3], k2[3], k3[3], t),
    yT: catmull(k0[4], k1[4], k2[4], k3[4], t),
  };
}

function makeBodyGeometry() {
  return geo('bodyHull', () => {
    const zMin = -2.55;
    const zMax = 2.53;
    const S = 110;
    const R = 48;
    const positions = [];
    const uvs = [];
    const indices = [];
    for (let k = 0; k < S; k++) {
      const z = zMin + ((zMax - zMin) * k) / (S - 1);
      const { W, y0, yS, yT } = sampleBody(z);
      for (let j = 0; j < R; j++) {
        const th = (j / R) * Math.PI * 2;
        const c = Math.cos(th);
        const s = Math.sin(th);
        let x, y;
        if (s >= 0) {
          x = Math.sign(c) * W * Math.pow(Math.abs(c), 0.72);
          y = yS + (yT - yS) * Math.pow(s, 0.86);
        } else {
          x = Math.sign(c) * W * Math.pow(Math.abs(c), 0.92);
          y = yS - (yS - y0) * Math.pow(-s, 0.8);
        }
        positions.push(x, y, z);
        uvs.push(j / R, (z - zMin) / (zMax - zMin));
      }
    }
    for (let k = 0; k < S - 1; k++) {
      for (let j = 0; j < R; j++) {
        const j2 = (j + 1) % R;
        const a = k * R + j;
        const b = k * R + j2;
        const c2 = (k + 1) * R + j;
        const d = (k + 1) * R + j2;
        indices.push(a, b, c2, b, d, c2);
      }
    }
    // end caps
    const frontCenter = positions.length / 3;
    const zF = sampleBody(zMax);
    positions.push(0, (zF.y0 + zF.yT) / 2, zMax + 0.004);
    uvs.push(0.5, 0.5);
    for (let j = 0; j < R; j++) {
      indices.push(frontCenter, (S - 1) * R + j, (S - 1) * R + ((j + 1) % R));
    }
    const rearCenter = positions.length / 3;
    const zR = sampleBody(zMin);
    positions.push(0, (zR.y0 + zR.yT) / 2, zMin - 0.004);
    uvs.push(0.5, 0.5);
    for (let j = 0; j < R; j++) {
      indices.push(rearCenter, (j + 1) % R, j);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  });
}

/* ------------------------------------------------------------------ */
/*  Small geometry helpers                                             */
/* ------------------------------------------------------------------ */
function tubeGeo(points, radius, tubular = 28, radial = 8) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  return new THREE.TubeGeometry(curve, tubular, radius, radial, false);
}

/** Extrude a 2D shape drawn in (z, y) coordinates along X, centered. */
function extrudeZY(points, thickness, bevel = 0) {
  const shape = new THREE.Shape();
  points.forEach(([z, y], i) => (i === 0 ? shape.moveTo(z, y) : shape.lineTo(z, y)));
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    steps: 1,
  });
  g.translate(0, 0, -thickness / 2);
  g.rotateY(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/** Extrude an airfoil along X (span). Airfoil drawn in (z, y). */
function extrudeSpan(points, span) {
  const shape = new THREE.Shape();
  points.forEach(([z, y], i) => (i === 0 ? shape.moveTo(z, y) : shape.lineTo(z, y)));
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: span, bevelEnabled: false, steps: 1 });
  // Rotate so shape x -> world z, extrusion z -> world x, shape y stays y
  g.rotateY(-Math.PI / 2);
  g.translate(-span, 0, 0);
  g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------------ */
/*  Wheels                                                             */
/* ------------------------------------------------------------------ */
function buildWheel(isFront, side, mats) {
  const pivot = new THREE.Group();
  const spin = new THREE.Group();
  pivot.add(spin);

  // Tyre
  const tireGeo = geo(
    'tire',
    () => {
      const g = new THREE.TorusGeometry(0.31, 0.145, 20, 56);
      g.rotateY(Math.PI / 2);
      return g;
    }
  );
  const tire = new THREE.Mesh(tireGeo, tireMaterial());
  tire.castShadow = true;
  spin.add(tire);

  // Rim barrel
  const barrelGeo = geo(
    'rimBarrel',
    () => {
      const g = new THREE.CylinderGeometry(0.297, 0.297, 0.25, 40, 1, true);
      g.rotateZ(Math.PI / 2);
      return g;
    }
  );
  const barrel = new THREE.Mesh(barrelGeo, rimDarkMaterial());
  spin.add(barrel);

  // outer lip
  const lipGeo = geo(
    'rimLip',
    () => {
      const g = new THREE.TorusGeometry(0.288, 0.019, 10, 48);
      g.rotateY(Math.PI / 2);
      return g;
    }
  );
  const lip = new THREE.Mesh(lipGeo, rimMaterial());
  lip.position.x = side * 0.122;
  spin.add(lip);

  // inner lip (less prominent)
  const lip2 = new THREE.Mesh(lipGeo, rimDarkMaterial());
  lip2.position.x = -side * 0.118;
  spin.add(lip2);

  // turbine-style double spokes
  const spokeGeo = geo('spoke', () => {
    const g = new THREE.BoxGeometry(0.028, 0.255, 0.036);
    g.translate(0, 0.152, 0);
    g.rotateX(0.16); // slight swept/turbine twist
    return g;
  });
  const spokes = 7;
  for (let i = 0; i < spokes; i++) {
    for (let k = 0; k < 2; k++) {
      const m = new THREE.Mesh(spokeGeo, rimMaterial());
      m.position.x = side * (0.1 - k * 0.055);
      m.rotation.x = (i / spokes) * Math.PI * 2 + k * (Math.PI / spokes) * 1.1;
      spin.add(m);
    }
  }

  // hub + centre cap
  const hubGeo = geo('hub', () => {
    const g = new THREE.CylinderGeometry(0.082, 0.088, 0.27, 24);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  const hub = new THREE.Mesh(hubGeo, rimDarkMaterial());
  spin.add(hub);
  const capGeo = geo('cap', () => {
    const g = new THREE.CylinderGeometry(0.05, 0.058, 0.035, 24);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  const cap = new THREE.Mesh(capGeo, rimMaterial());
  cap.position.x = side * 0.142;
  spin.add(cap);
  const badge = new THREE.Mesh(geo('capBadge', () => new THREE.CylinderGeometry(0.022, 0.022, 0.04, 16)), mats.caliperMat);
  badge.rotation.z = Math.PI / 2;
  badge.position.x = side * 0.147;
  spin.add(badge);

  // brake disc (glows when hot) — rotates with wheel
  const discGeo = geo('brakeDisc', () => {
    const g = new THREE.CylinderGeometry(0.235, 0.235, 0.026, 40);
    g.rotateZ(Math.PI / 2);
    return g;
  });
  const disc = new THREE.Mesh(discGeo, mats.brakeMat);
  disc.position.x = side * 0.03;
  spin.add(disc);

  // caliper — fixed, does not spin
  const caliperGeo = geo('caliper', () => roundedBoxGeometry(0.06, 0.17, 0.12, 0.025, 3));
  const caliper = new THREE.Mesh(caliperGeo, caliperMaterial());
  caliper.position.set(side * 0.052, 0.135, isFront ? -0.12 : 0.12);
  caliper.rotation.x = isFront ? 0.55 : -0.55;
  pivot.add(caliper);

  return { pivot, spin };
}

/* ------------------------------------------------------------------ */
/*  Full car factory                                                   */
/* ------------------------------------------------------------------ */
export function createCar(opts = {}) {
  const {
    color = 0xb3001b,
    number = '01',
    isPlayer = false,
    showDecals = true,
    paintName = 'Rosso Record',
  } = opts;

  const root = new THREE.Group();
  root.name = 'U9Xtreme';
  const shell = new THREE.Group();
  root.add(shell);

  /* ---------- Materials ---------- */
  const paintMat = new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.72,
    roughness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.035,
    envMapIntensity: 1.35,
  });
  const carbonMat = carbonMaterial();
  const glassMat = glassMaterial();
  const darkMat = matteCarbon();
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x2a0002,
    emissive: 0xff1224,
    emissiveIntensity: 3.2,
    roughness: 0.3,
    metalness: 0.1,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xeaf4ff,
    emissive: 0xbfd8ff,
    emissiveIntensity: 1.5,
    roughness: 0.2,
    metalness: 0.0,
  });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x35363b,
    emissive: 0xff5a12,
    emissiveIntensity: 0.0,
    metalness: 0.7,
    roughness: 0.42,
  });

  const mats = { paintMat, carbonMat, glassMat, tailMat, headMat, brakeMat, caliperMat: caliperMaterial() };

  /* ---------- Body shell ---------- */
  const hull = new THREE.Mesh(makeBodyGeometry(), paintMat);
  hull.castShadow = true;
  hull.receiveShadow = true;
  shell.add(hull);

  // Glass canopy
  const canopyGeo = geo('canopy', () => new THREE.SphereGeometry(1, 56, 36));
  const canopy = new THREE.Mesh(canopyGeo, glassMat);
  canopy.scale.set(0.745, 0.475, 1.38);
  canopy.position.set(0, 0.822, -0.2);
  canopy.castShadow = true;
  shell.add(canopy);

  // Roof panel — thin body-coloured spine floating just above the glass canopy
  const roofGeo = geo('roofPanel', () => new THREE.SphereGeometry(1, 48, 28));
  const roof = new THREE.Mesh(roofGeo, paintMat);
  roof.scale.set(0.46, 0.497, 0.98);
  roof.position.set(0, 0.82, -0.45);
  roof.castShadow = true;
  shell.add(roof);

  // Roof number roundel (seen from chase camera)
  if (showDecals) {
    const roofNumberTex = tex(`roofNumTex${number}`, () => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const x = c.getContext('2d');
      x.clearRect(0, 0, 256, 256);
      x.beginPath();
      x.arc(128, 128, 108, 0, Math.PI * 2);
      x.fillStyle = '#f5f2ec';
      x.fill();
      x.lineWidth = 14;
      x.strokeStyle = '#c8102e';
      x.stroke();
      x.fillStyle = '#101114';
      x.font = '900 112px Orbitron, Arial Black, sans-serif';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(number, 128, 137);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    });
    const roofDecal = new THREE.Mesh(
      geo('roofDecal', () => new THREE.PlaneGeometry(0.3, 0.36)),
      decalMaterial(roofNumberTex)
    );
    roofDecal.rotation.x = -Math.PI / 2;
    roofDecal.rotation.z = Math.PI;
    roofDecal.position.set(0, 1.312, -0.34);
    shell.add(roofDecal);
  }

  // Shark fin / engine cover spine
  const finGeo = geo('sharkFin', () =>
    extrudeZY(
      [
        [-0.55, 1.272],
        [-1.15, 1.13],
        [-1.9, 0.93],
        [-2.15, 0.87],
        [-1.15, 1.045],
        [-0.55, 1.225],
      ],
      0.036
    )
  );
  const fin = new THREE.Mesh(finGeo, carbonMat);
  fin.castShadow = true;
  shell.add(fin);

  // Engine cover vents (rear deck slats)
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const slat = new THREE.Mesh(geo('ventSlat', () => new THREE.BoxGeometry(0.035, 0.025, 0.22)), darkMat);
      slat.position.set(sx * (0.27 + i * 0.075), 0.905 - i * 0.012, -1.55 - i * 0.02);
      slat.rotation.y = sx * 0.3;
      shell.add(slat);
    }
  }

  /* ---------- Aero: front splitter & canards ---------- */
  const splitterGeo = geo('splitter', () =>
    flatShapeGeometry(
      [
        [-0.92, 2.08],
        [0.92, 2.08],
        [1.0, 2.3],
        [0.88, 2.55],
        [0.46, 2.63],
        [-0.46, 2.63],
        [-0.88, 2.55],
        [-1.0, 2.3],
      ],
      0.035,
      0.012
    )
  );
  const splitter = new THREE.Mesh(splitterGeo, carbonMat);
  splitter.position.y = 0.085;
  splitter.castShadow = true;
  shell.add(splitter);

  for (const sx of [-1, 1]) {
    // splitter end fences
    const fence = new THREE.Mesh(geo('splitterFence', () => new THREE.BoxGeometry(0.03, 0.14, 0.34)), carbonMat);
    fence.position.set(sx * 0.97, 0.17, 2.27);
    fence.rotation.y = sx * -0.22;
    shell.add(fence);
    // dive planes / canards
    for (let k = 0; k < 2; k++) {
      const canard = new THREE.Mesh(geo(k === 0 ? 'canardA' : 'canardB', () => new THREE.BoxGeometry(0.26, 0.022, 0.12)), carbonMat);
      canard.position.set(sx * (0.955 - k * 0.03), 0.4 - k * 0.085, 2.2 - k * 0.02);
      canard.rotation.z = sx * (0.2 + k * 0.04);
      canard.rotation.y = sx * -0.35;
      canard.castShadow = true;
      shell.add(canard);
    }
  }

  // Front corner intakes / grille
  const intakeGeo = geo('frontIntake', () => roundedBoxGeometry(0.5, 0.13, 0.12, 0.04, 3));
  for (const sx of [-1, 1]) {
    const intake = new THREE.Mesh(intakeGeo, darkMat);
    intake.position.set(sx * 0.62, 0.35, 2.26);
    intake.rotation.y = sx * 0.36;
    intake.rotation.x = 0.2;
    shell.add(intake);
  }
  const centreIntake = new THREE.Mesh(geo('centreIntake', () => roundedBoxGeometry(0.82, 0.1, 0.08, 0.035, 3)), darkMat);
  centreIntake.position.set(0, 0.33, 2.42);
  shell.add(centreIntake);

  // Headlight housings
  const housingGeo = geo('headHousing', () => roundedBoxGeometry(0.34, 0.055, 0.2, 0.025, 3));
  for (const sx of [-1, 1]) {
    const housing = new THREE.Mesh(housingGeo, darkMat);
    housing.position.set(sx * 0.68, 0.665, 2.18);
    housing.rotation.y = sx * 0.55;
    housing.rotation.x = 0.28;
    housing.rotation.z = sx * -0.12;
    shell.add(housing);
  }

  // LED daytime running light blades
  for (const sx of [-1, 1]) {
    const drl = new THREE.Mesh(
      tubeGeo(
        [
          [sx * 0.43, 0.585, 2.43],
          [sx * 0.6, 0.665, 2.34],
          [sx * 0.78, 0.672, 2.16],
          [sx * 0.87, 0.63, 1.96],
        ],
        0.017,
        24,
        8
      ),
      headMat
    );
    shell.add(drl);
    const drl2 = new THREE.Mesh(
      tubeGeo(
        [
          [sx * 0.56, 0.555, 2.38],
          [sx * 0.7, 0.59, 2.24],
        ],
        0.012,
        10,
        6
      ),
      headMat
    );
    shell.add(drl2);
  }

  // Front badge
  const badgeGeo = geo('badge', () => {
    const g = new THREE.OctahedronGeometry(0.052, 0);
    g.scale(1, 1, 0.35);
    g.rotateZ(Math.PI / 4);
    return g;
  });
  const badge = new THREE.Mesh(badgeGeo, chromeMaterial());
  badge.position.set(0, 0.575, 2.505);
  shell.add(badge);
  const badgeCore = new THREE.Mesh(geo('badgeCore', () => new THREE.CircleGeometry(0.018, 16)), tailMat);
  badgeCore.position.set(0, 0.575, 2.524);
  shell.add(badgeCore);

  /* ---------- Sides: skirts, intakes, mirrors, arches ---------- */
  const skirtGeo = geo('skirt', () => roundedBoxGeometry(0.1, 0.06, 1.72, 0.025, 3));
  for (const sx of [-1, 1]) {
    const skirt = new THREE.Mesh(skirtGeo, carbonMat);
    skirt.position.set(sx * 0.99, 0.13, 0.05);
    skirt.castShadow = true;
    shell.add(skirt);
    const skirtFin = new THREE.Mesh(geo('skirtFin', () => new THREE.BoxGeometry(0.035, 0.22, 0.34)), carbonMat);
    skirtFin.position.set(sx * 1.02, 0.22, -0.94);
    skirtFin.rotation.z = sx * 0.14;
    skirtFin.rotation.y = sx * -0.18;
    shell.add(skirtFin);

    // Side intake behind the door
    const intakePanel = new THREE.Mesh(geo('sideIntake', () => roundedBoxGeometry(0.035, 0.25, 0.64, 0.035, 3)), darkMat);
    intakePanel.position.set(sx * 0.995, 0.665, -0.82);
    intakePanel.rotation.y = sx * 0.0;
    intakePanel.rotation.z = sx * 0.06;
    shell.add(intakePanel);
    for (let k = 0; k < 3; k++) {
      const slat = new THREE.Mesh(geo('sideSlat', () => new THREE.BoxGeometry(0.026, 0.028, 0.54)), carbonMat);
      slat.position.set(sx * 1.012, 0.6 + k * 0.065, -0.82);
      slat.rotation.x = 0.22;
      shell.add(slat);
    }
    const accent = new THREE.Mesh(geo('intakeAccent', () => new THREE.BoxGeometry(0.02, 0.022, 0.58)), paintMat);
    accent.position.set(sx * 1.03, 0.735, -0.82);
    shell.add(accent);

    // Mirror stalk + camera wing
    const mirrorArm = new THREE.Mesh(
      tubeGeo(
        [
          [sx * 0.86, 0.77, 0.78],
          [sx * 1.02, 0.83, 0.72],
          [sx * 1.09, 0.86, 0.7],
        ],
        0.018,
        12,
        6
      ),
      carbonMat
    );
    shell.add(mirrorArm);
    const mirror = new THREE.Mesh(geo('mirror', () => roundedBoxGeometry(0.2, 0.065, 0.12, 0.03, 3)), paintMat);
    mirror.position.set(sx * 1.1, 0.865, 0.69);
    mirror.rotation.y = sx * 0.25;
    mirror.castShadow = true;
    shell.add(mirror);
    const mirrorGlass = new THREE.Mesh(geo('mirrorGlass', () => new THREE.BoxGeometry(0.015, 0.05, 0.1)), glassMat);
    mirrorGlass.position.set(sx * 1.105, 0.865, 0.63);
    mirrorGlass.rotation.y = sx * 0.25;
    shell.add(mirrorGlass);
  }

  // Carbon wheel arch flares
  const archGeo = geo('arch', () => {
    const g = new THREE.TorusGeometry(0.475, 0.052, 12, 44, Math.PI + 0.34);
    g.rotateZ(-0.17);
    g.rotateY(Math.PI / 2);
    return g;
  });
  for (const sx of [-1, 1]) {
    for (const z of [1.52, -1.45]) {
      const arch = new THREE.Mesh(archGeo, carbonMat);
      arch.position.set(sx * 1.002, 0.455, z);
      arch.castShadow = true;
      shell.add(arch);
    }
  }

  // Door seam accents (subtle dark lines)
  for (const sx of [-1, 1]) {
    const seam = new THREE.Mesh(
      tubeGeo(
        [
          [sx * 0.973, 0.7, 0.72],
          [sx * 0.982, 0.55, 0.76],
          [sx * 0.977, 0.32, 0.76],
          [sx * 0.955, 0.18, 0.72],
        ],
        0.006,
        14,
        4
      ),
      darkMat
    );
    shell.add(seam);
  }

  /* ---------- Rear: tail panel, light blade, diffuser, wing ---------- */
  const rearPanel = new THREE.Mesh(geo('rearPanel', () => roundedBoxGeometry(1.72, 0.34, 0.08, 0.06, 4)), darkMat);
  rearPanel.position.set(0, 0.63, -2.49);
  shell.add(rearPanel);

  // full-width tail blade
  const tailPts = [
    [-0.84, 0.62, -2.39],
    [-0.8, 0.71, -2.5],
    [-0.66, 0.765, -2.545],
    [0, 0.785, -2.555],
    [0.66, 0.765, -2.545],
    [0.8, 0.71, -2.5],
    [0.84, 0.62, -2.39],
  ];
  const tailBlade = new THREE.Mesh(tubeGeo(tailPts, 0.024, 48, 8), tailMat);
  shell.add(tailBlade);
  // centre thin secondary light
  const tailThin = new THREE.Mesh(geo('tailThin', () => new THREE.BoxGeometry(0.72, 0.018, 0.03)), tailMat);
  tailThin.position.set(0, 0.69, -2.548);
  shell.add(tailThin);
  // vertical corner elements
  for (const sx of [-1, 1]) {
    const corner = new THREE.Mesh(
      tubeGeo(
        [
          [sx * 0.84, 0.64, -2.4],
          [sx * 0.85, 0.56, -2.42],
          [sx * 0.82, 0.47, -2.43],
        ],
        0.019,
        10,
        6
      ),
      tailMat
    );
    shell.add(corner);
    const vent = new THREE.Mesh(geo('rearVent', () => roundedBoxGeometry(0.34, 0.14, 0.06, 0.03, 3)), darkMat);
    vent.position.set(sx * 0.55, 0.36, -2.45);
    vent.rotation.y = sx * -0.28;
    shell.add(vent);
  }

  // Rear plate
  const plateTex = tex('plateTex', () => makePlateTexture('U9 XTREME'));
  const plate = new THREE.Mesh(
    geo('rearPlate', () => new THREE.PlaneGeometry(0.62, 0.155)),
    decalMaterial(plateTex, { alphaTest: 0, transparent: false })
  );
  plate.position.set(0, 0.5, -2.536);
  plate.rotation.y = Math.PI;
  plate.rotation.z = Math.PI;
  shell.add(plate);

  // Rear badge
  const rearBadge = new THREE.Mesh(badgeGeo, chromeMaterial());
  rearBadge.position.set(0, 0.6, -2.532);
  rearBadge.rotation.y = Math.PI;
  shell.add(rearBadge);

  // Diffuser plate + fins
  const diffuserPlate = new THREE.Mesh(
    geo('diffuserPlate', () =>
      flatShapeGeometry(
        [
          [-0.86, -2.12],
          [0.86, -2.12],
          [0.95, -2.64],
          [0.72, -2.68],
          [-0.72, -2.68],
          [-0.95, -2.64],
        ],
        0.03,
        0.008
      )
    ),
    carbonMat
  );
  diffuserPlate.position.y = 0.09;
  diffuserPlate.rotation.x = -0.13;
  shell.add(diffuserPlate);

  const diffuserFinGeo = extrudeZY(
    [
      [-2.02, 0.09],
      [-2.35, 0.09],
      [-2.69, 0.34],
      [-2.69, 0.43],
      [-2.28, 0.2],
    ],
    0.022
  );
  const diffuserFins = [-0.68, -0.45, -0.22, 0.0, 0.22, 0.45, 0.68];
  diffuserFins.forEach((x) => {
    const f = new THREE.Mesh(diffuserFinGeo, carbonMat);
    f.position.x = x;
    shell.add(f);
  });

  // Rear wing — airfoil + endplates + swan-neck uprights
  const wingGeo = geo('wingAirfoil', () =>
    extrudeSpan(
      [
        [-0.25, -0.012],
        [-0.24, 0.0],
        [-0.16, 0.03],
        [-0.03, 0.048],
        [0.11, 0.043],
        [0.21, 0.022],
        [0.25, 0.002],
        [0.25, -0.01],
      ],
      2.16
    )
  );
  const wing = new THREE.Mesh(wingGeo, carbonMat);
  wing.position.set(0, 1.205, -2.37);
  wing.rotation.x = 0.2;
  wing.castShadow = true;
  shell.add(wing);

  // small gurney flap
  const gurney = new THREE.Mesh(geo('gurney', () => new THREE.BoxGeometry(2.14, 0.045, 0.014)), carbonMat);
  gurney.position.set(0, 1.3, -2.615);
  gurney.rotation.x = -0.25;
  shell.add(gurney);

  const endplateGeo = geo('endplate', () => roundedBoxGeometry(0.036, 0.23, 0.56, 0.075, 4));
  for (const sx of [-1, 1]) {
    const ep = new THREE.Mesh(endplateGeo, carbonMat);
    ep.position.set(sx * 1.078, 1.225, -2.39);
    ep.rotation.x = 0.08;
    ep.castShadow = true;
    shell.add(ep);

    const upright = new THREE.Mesh(
      tubeGeo(
        [
          [sx * 0.5, 0.845, -1.93],
          [sx * 0.5, 1.08, -2.0],
          [sx * 0.5, 1.24, -2.16],
          [sx * 0.5, 1.22, -2.36],
        ],
        0.036,
        24,
        8
      ),
      carbonMat
    );
    upright.castShadow = true;
    shell.add(upright);

    if (showDecals) {
      const epTex = tex('endplateTex', () =>
        makeTextDecal('U9 XTREME', {
          width: 512,
          height: 128,
          color: '#f5f2ec',
          font: '800 66px Orbitron, Arial, sans-serif',
        })
      );
      const decal = new THREE.Mesh(geo('endplateDecal', () => new THREE.PlaneGeometry(0.36, 0.09)), decalMaterial(epTex));
      decal.position.set(sx * 1.099, 1.25, -2.39);
      decal.rotation.y = (sx * Math.PI) / 2;
      shell.add(decal);
    }
  }

  /* ---------- Side roundels + brand decals ---------- */
  if (showDecals) {
    const roundelTex = tex(`roundelTex${number}`, () => makeRoundelTexture(number));
    const roundelMat = decalMaterial(roundelTex);
    for (const sx of [-1, 1]) {
      const roundel = new THREE.Mesh(geo('sideRoundel', () => new THREE.PlaneGeometry(0.46, 0.46)), roundelMat);
      roundel.position.set(sx * 0.986, 0.58, 0.12);
      roundel.rotation.y = (sx * Math.PI) / 2;
      shell.add(roundel);
    }
    const wordTex = tex('wordTex', () =>
      makeTextDecal('YANGWANG', {
        width: 512,
        height: 96,
        color: '#f5f2ec',
        font: '800 64px Orbitron, Arial, sans-serif',
      })
    );
    const wordMat = decalMaterial(wordTex);
    const rearWord = new THREE.Mesh(geo('rearWord', () => new THREE.PlaneGeometry(0.74, 0.14)), wordMat);
    rearWord.position.set(0, 0.86, -2.548);
    rearWord.rotation.y = Math.PI;
    rearWord.rotation.z = Math.PI;
    // sits on rear deck; tilt to follow surface
    rearWord.rotation.x = -0.55;
    shell.add(rearWord);
  }

  /* ---------- Wheels ---------- */
  const wheelSpecs = [
    { x: 0.88, z: 1.52, front: true, side: 1 },
    { x: -0.88, z: 1.52, front: true, side: -1 },
    { x: 0.88, z: -1.45, front: false, side: 1 },
    { x: -0.88, z: -1.45, front: false, side: -1 },
  ];
  const wheels = wheelSpecs.map((spec) => {
    const w = buildWheel(spec.front, spec.side, mats);
    w.pivot.position.set(spec.x, 0.455, spec.z);
    w.front = spec.front;
    w.side = spec.side;
    root.add(w.pivot);
    return w;
  });

  /* ---------- Lights attached to root ---------- */
  // Underbody glow decal (enabled on night tracks)
  const glowTex = tex('underglowTex', () => makeRadialTexture('rgba(255,255,255,0.9)', 'rgba(255,255,255,0)', 128, 0.3));
  const underglow = new THREE.Mesh(
    geo('underglowPlane', () => new THREE.PlaneGeometry(3.5, 6.2)),
    new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xff2d55,
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  underglow.rotation.x = -Math.PI / 2;
  underglow.position.y = 0.035;
  underglow.visible = false;
  underglow.renderOrder = 2;
  root.add(underglow);

  // Headlight beam for night / dusk maps
  const headlight = new THREE.SpotLight(0xd9e8ff, 0, 110, 0.52, 0.75, 1.35);
  headlight.position.set(0, 0.72, 2.2);
  headlight.target.position.set(0, 0.1, 34);
  root.add(headlight);
  root.add(headlight.target);

  // Soft headlight glow sprites (for bloom kick & depth)
  const glowSpriteMat = new THREE.SpriteMaterial({
    map: tex('headGlowSprite', () => makeRadialTexture('rgba(210,235,255,1)', 'rgba(120,180,255,0)', 128, 0.25)),
    color: 0xcfe4ff,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const headSprites = [];
  for (const sx of [-1, 1]) {
    const sp = new THREE.Sprite(glowSpriteMat);
    sp.scale.set(1.1, 0.36, 1);
    sp.position.set(sx * 0.66, 0.66, 2.38);
    sp.visible = false;
    root.add(sp);
    headSprites.push(sp);
  }

  const car = {
    root,
    shell,
    wheels,
    mats,
    underglow,
    headlight,
    headSprites,
    isPlayer,
    number,
    paintName,
    headlightBeam: 0,
    setPaint(hex) {
      paintMat.color.set(hex);
    },
    setBrake(amount) {
      brakeMat.emissiveIntensity = amount * 3.6;
      tailMat.emissiveIntensity = 3.0 + amount * 6.0;
    },
    setNight(on, beam = 1) {
      underglow.visible = on;
      headlight.intensity = on ? 190 * beam : 0;
      headSprites.forEach((s) => (s.visible = on));
      headMat.emissiveIntensity = on ? 5.5 : 1.5;
    },
    /** Visual-only update: wheel spin & steering, roll/pitch. */
    updateVisual(dt, speed, steer, roll = 0, pitch = 0) {
      const spinDelta = (speed * dt) / 0.455;
      for (const w of wheels) {
        w.spin.rotation.x += spinDelta;
        if (w.front) {
          w.pivot.rotation.y = steer * 0.34;
        }
      }
      shell.rotation.z = roll;
      shell.rotation.x = pitch;
    },
    resetVisual() {
      shell.rotation.z = 0;
      shell.rotation.x = 0;
      for (const w of wheels) {
        if (w.front) w.pivot.rotation.y = 0;
      }
    },
  };
  return car;
}

export const HERO_PAINTS = [
  { name: 'Rosso Record', color: '#b3001b', accent: '#f5f2ec' },
  { name: 'Obsidian', color: '#0d0f14', accent: '#ffcc33' },
  { name: 'Solar Flare', color: '#d18b16', accent: '#101114' },
  { name: 'Apex Cobalt', color: '#0f3fc4', accent: '#f5f2ec' },
  { name: 'Pearl White', color: '#dfe3e8', accent: '#c8102e' },
  { name: 'Acid Lime', color: '#83c81b', accent: '#101114' },
];
