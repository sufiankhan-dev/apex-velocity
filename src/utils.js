import * as THREE from 'three';

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (current, target, lambda, dt) => lerp(current, target, 1 - Math.exp(-lambda * dt));
export const wrapAngle = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};
export const dampAngle = (current, target, lambda, dt) => current + wrapAngle(target - current) * (1 - Math.exp(-lambda * dt));
export const mod = (n, m) => ((n % m) + m) % m;

/** Deterministic, fast seeded RNG (mulberry32). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function formatTime(seconds) {
  if (!isFinite(seconds) || seconds < 0) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function formatGap(seconds) {
  if (!isFinite(seconds)) return '--';
  return `+${seconds.toFixed(2)}`;
}

/** Rounded box built by extruding a rounded rectangle. Centered on origin. */
export function roundedBoxGeometry(width, height, depth, radius = 0.08, segments = 4) {
  const w = width;
  const h = height;
  const shape = new THREE.Shape();
  const r = Math.min(radius, w / 2, h / 2);
  shape.moveTo(-w / 2 + r, -h / 2);
  shape.lineTo(w / 2 - r, -h / 2);
  shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  shape.lineTo(w / 2, h / 2 - r);
  shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  shape.lineTo(-w / 2 + r, h / 2);
  shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  shape.lineTo(-w / 2, -h / 2 + r);
  shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSegments: Math.max(1, segments - 1),
    steps: 1,
    bevelSize: Math.min(r * 0.35, 0.02),
    bevelThickness: Math.min(r * 0.35, 0.02),
    curveSegments: segments,
  });
  geo.translate(0, 0, -depth / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Flat extruded shape lying in XZ. Shape coordinates: x = world x, y = world z. Extrudes upward. */
export function flatShapeGeometry(points, thickness = 0.04, bevel = 0.01) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => {
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    steps: 1,
  });
  // Extrusion is +Z; rotate so shape's Y becomes world Z and extrusion becomes world Y.
  geo.rotateX(Math.PI / 2);
  geo.translate(0, thickness + bevel, 0);
  geo.computeVertexNormals();
  return geo;
}

/** Merge simple BufferGeometries (same attribute set: position, normal, uv). Optionally vertex colors. */
export function mergeBufferGeometries(geometries) {
  const attrs = ['position', 'normal', 'uv'];
  const hasColor = geometries.every((g) => g.getAttribute('color'));
  if (hasColor) attrs.push('color');
  let totalVerts = 0;
  let totalIndices = 0;
  for (const g of geometries) {
    totalVerts += g.getAttribute('position').count;
    totalIndices += g.index ? g.index.count : g.getAttribute('position').count;
  }
  const merged = new THREE.BufferGeometry();
  for (const name of attrs) {
    const itemSize = geometries[0].getAttribute(name).itemSize;
    const arr = new Float32Array(totalVerts * itemSize);
    let offset = 0;
    for (const g of geometries) {
      const a = g.getAttribute(name);
      arr.set(a.array, offset);
      offset += a.array.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(arr, itemSize));
  }
  const IndexArray = totalVerts > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(totalIndices);
  let vOffset = 0;
  let iOffset = 0;
  for (const g of geometries) {
    const count = g.getAttribute('position').count;
    if (g.index) {
      const idx = g.index.array;
      for (let i = 0; i < idx.length; i++) indices[iOffset++] = idx[i] + vOffset;
    } else {
      for (let i = 0; i < count; i++) indices[iOffset++] = i + vOffset;
    }
    vOffset += count;
  }
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

export function disposeObject(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        for (const key of Object.keys(m)) {
          const v = m[key];
          if (v && v.isTexture) v.dispose();
        }
        m.dispose();
      }
    }
  });
}
