import * as THREE from 'three';
import { mulberry32 } from './utils.js';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function toTexture(canvas, opts = {}) {
  const {
    srgb = true,
    repeat = [1, 1],
    wrap = true,
    anisotropy = 8,
    minFilter = THREE.LinearMipmapLinearFilter,
    magFilter = THREE.LinearFilter,
    flipY = true,
  } = opts;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = anisotropy;
  tex.minFilter = minFilter;
  tex.magFilter = magFilter;
  tex.flipY = flipY;
  tex.needsUpdate = true;
  return tex;
}

function noiseFill(ctx, w, h, rng, count, colors, minR = 0.5, maxR = 1.8) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[(rng() * colors.length) | 0];
    const r = minR + rng() * (maxR - minR);
    ctx.beginPath();
    ctx.arc(rng() * w, rng() * h, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Tarmac albedo + bump. Seamless-ish noise. */
export function makeAsphaltTextures(opts = {}) {
  const { seed = 7, base = '#2b2d33', dark = '#1a1c21', light = '#444852', cracks = 8, speck = 2400 } = opts;
  const rng = mulberry32(seed);
  const S = 512;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  x.fillStyle = base;
  x.fillRect(0, 0, S, S);
  // soft large patches
  for (let i = 0; i < 26; i++) {
    const g = x.createRadialGradient(rng() * S, rng() * S, 0, rng() * S, rng() * S, 60 + rng() * 120);
    g.addColorStop(0, rng() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.08)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, S, S);
  }
  noiseFill(x, S, S, rng, speck, [dark, light, base, '#565a63'], 0.4, 1.5);
  // long subtle wear streaks
  x.globalAlpha = 0.16;
  for (let i = 0; i < 12; i++) {
    x.strokeStyle = rng() > 0.5 ? '#0c0d10' : '#5a5d66';
    x.lineWidth = 6 + rng() * 18;
    x.beginPath();
    const yy = rng() * S;
    x.moveTo(0, yy);
    x.bezierCurveTo(S * 0.3, yy + (rng() - 0.5) * 20, S * 0.7, yy + (rng() - 0.5) * 20, S, yy);
    x.stroke();
  }
  x.globalAlpha = 1;
  // cracks
  x.strokeStyle = 'rgba(8,9,12,0.55)';
  for (let i = 0; i < cracks; i++) {
    x.lineWidth = 0.8 + rng() * 1.4;
    x.beginPath();
    let px = rng() * S;
    let py = rng() * S;
    x.moveTo(px, py);
    for (let k = 0; k < 7; k++) {
      px += (rng() - 0.5) * 46;
      py += (rng() - 0.35) * 36;
      x.lineTo(px, py);
    }
    x.stroke();
  }
  // bump map
  const b = makeCanvas(S, S);
  const bx = b.getContext('2d');
  bx.fillStyle = '#808080';
  bx.fillRect(0, 0, S, S);
  noiseFill(bx, S, S, rng, 5200, ['#6a6a6a', '#969696', '#585858', '#adadad'], 0.6, 2.0);
  return {
    map: toTexture(c, { repeat: [1, 1] }),
    bumpMap: toTexture(b, { srgb: false, repeat: [1, 1] }),
  };
}

/** Soft organic ground texture (grass / sand / rock). */
export function makeGroundTexture(opts = {}) {
  const { seed = 1, base = '#3e5a31', colors = ['#4c6b3a', '#334b28', '#5a7046', '#2c4124'], count = 3600 } = opts;
  const rng = mulberry32(seed);
  const S = 512;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  x.fillStyle = base;
  x.fillRect(0, 0, S, S);
  for (let i = 0; i < 22; i++) {
    const g = x.createRadialGradient(rng() * S, rng() * S, 0, rng() * S, rng() * S, 70 + rng() * 110);
    g.addColorStop(0, rng() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.09)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, S, S);
  }
  noiseFill(x, S, S, rng, count, colors, 1.4, 5.5);
  return toTexture(c, { repeat: [1, 1] });
}

/** Carbon-fibre twill texture. */
export function makeCarbonTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  x.fillStyle = '#0b0c0f';
  x.fillRect(0, 0, S, S);
  const cell = 16;
  for (let gy = 0; gy < S / cell; gy++) {
    for (let gx = 0; gx < S / cell; gx++) {
      const even = (gx + gy) % 2 === 0;
      const grad = x.createLinearGradient(gx * cell, gy * cell, (gx + 1) * cell, (gy + 1) * cell);
      if (even) {
        grad.addColorStop(0, '#181b21');
        grad.addColorStop(0.5, '#2b3038');
        grad.addColorStop(1, '#0f1115');
      } else {
        grad.addColorStop(0, '#07080a');
        grad.addColorStop(0.5, '#16191e');
        grad.addColorStop(1, '#050608');
      }
      x.fillStyle = grad;
      x.fillRect(gx * cell + 1, gy * cell + 1, cell - 2, cell - 2);
    }
  }
  return toTexture(c, { repeat: [6, 6] });
}

export function makeCheckerTexture(cols = 16, rows = 2, colorA = '#f4f4f2', colorB = '#0a0a0c') {
  const c = makeCanvas(cols * 32, rows * 32);
  const x = c.getContext('2d');
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      x.fillStyle = (r + col) % 2 === 0 ? colorA : colorB;
      x.fillRect(col * 32, r * 32, 32, 32);
    }
  }
  return toTexture(c, {});
}

export function makeRadialTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 128, midStop = 0.35) {
  const c = makeCanvas(size, size);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(midStop, inner.replace(/[\d.]+\)$/, '0.45)'));
  g.addColorStop(1, outer);
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  return toTexture(c, { wrap: false });
}

/** Soft elongated light streak, used for rain. */
export function makeStreakTexture() {
  const c = makeCanvas(32, 128);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.25)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.95)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(14, 0, 4, 128);
  return toTexture(c, { wrap: false, srgb: true });
}

/** Painted barrier wall texture (repeats horizontally). */
export function makeBarrierTexture(opts = {}) {
  const {
    base = '#d9dcdf',
    stripe = '#d21f2b',
    dark = '#15171b',
    accent = '#f5c542',
    text = 'APEX VELOCITY',
    hazard = false,
    glow = null,
  } = opts;
  const W = 1024;
  const H = 96;
  const c = makeCanvas(W, H);
  const x = c.getContext('2d');
  x.fillStyle = base;
  x.fillRect(0, 0, W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(255,255,255,0.20)');
  g.addColorStop(0.25, 'rgba(255,255,255,0)');
  g.addColorStop(0.8, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.34)');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  if (hazard) {
    x.save();
    x.beginPath();
    x.rect(0, 0, W, 26);
    x.clip();
    x.fillStyle = stripe;
    for (let i = -2; i < 42; i++) {
      x.beginPath();
      x.moveTo(i * 40, 26);
      x.lineTo(i * 40 + 20, 26);
      x.lineTo(i * 40 + 56, 0);
      x.lineTo(i * 40 + 36, 0);
      x.closePath();
      x.fill();
    }
    x.restore();
  } else {
    x.fillStyle = stripe;
    x.fillRect(0, 0, W, 16);
    x.fillStyle = dark;
    x.fillRect(0, H - 18, W, 18);
  }
  // repeating brand blocks
  x.textBaseline = 'middle';
  for (let i = 0; i < 2; i++) {
    const bx = i * 512;
    x.fillStyle = glow || accent;
    x.font = '900 46px Orbitron, Arial, sans-serif';
    x.fillText(text, bx + 46, 54);
    x.fillStyle = glow || stripe;
    x.font = '700 24px Rajdhani, Arial, sans-serif';
    x.fillText('///', bx + 390, 56);
  }
  x.fillStyle = dark;
  x.fillRect(0, 0, 8, H);
  x.fillRect(504, 0, 10, H);
  return toTexture(c, {});
}

/** Neon vertical / horizontal sign texture with transparent background. */
export function makeSignTexture(text, opts = {}) {
  const {
    width = 512,
    height = 256,
    color = '#ff2fb3',
    color2 = '#29e7ff',
    bg = 'rgba(4,4,12,0.9)',
    vertical = false,
    style = 'neon',
    border = true,
    font = 'Orbitron',
    weight = 900,
  } = opts;
  const c = makeCanvas(width, height);
  const x = c.getContext('2d');
  if (bg && bg !== 'transparent') {
    x.fillStyle = bg;
    x.fillRect(0, 0, width, height);
  }
  const pad = 12;
  if (border) {
    x.save();
    x.strokeStyle = color;
    x.lineWidth = 5;
    x.shadowColor = color;
    x.shadowBlur = 16;
    x.strokeRect(pad, pad, width - pad * 2, height - pad * 2);
    x.strokeStyle = color2;
    x.lineWidth = 2;
    x.shadowColor = color2;
    x.strokeRect(pad + 9, pad + 9, width - (pad + 9) * 2, height - (pad + 9) * 2);
    x.restore();
  }
  const drawGlowText = (str, px, py, size, fill, glow) => {
    x.save();
    x.font = `${weight} ${size}px ${font}, "Yu Gothic UI", "Microsoft YaHei", Arial, sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.shadowColor = glow;
    x.shadowBlur = 26;
    x.fillStyle = fill;
    x.fillText(str, px, py);
    x.shadowBlur = 10;
    x.fillText(str, px, py);
    x.shadowBlur = 0;
    x.fillStyle = 'rgba(255,255,255,0.72)';
    x.fillText(str, px, py);
    x.restore();
  };
  if (style === 'plate') {
    x.save();
    x.font = `800 ${Math.floor(height * 0.34)}px ${font}, Arial, sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillStyle = color;
    x.fillText(text, width / 2, height / 2 + 2);
    x.restore();
  } else if (vertical) {
    const chars = [...text];
    const size = Math.min(width * 0.62, (height - 48) / chars.length * 0.9);
    chars.forEach((ch, i) => {
      const py = 24 + ((i + 0.5) * (height - 48)) / chars.length;
      drawGlowText(ch, width / 2, py, size, color, color);
    });
  } else {
    const lines = text.split('\n');
    const size = Math.min(height * 0.56, (width * 0.86) / Math.max(...lines.map((l) => l.length * 0.62)));
    lines.forEach((line, i) => {
      const py = height / 2 + (i - (lines.length - 1) / 2) * size * 1.08;
      drawGlowText(line, width / 2, py, size, i === 0 ? color : color2, i === 0 ? color : color2);
    });
  }
  // scanlines
  x.globalAlpha = 0.08;
  x.fillStyle = '#000';
  for (let y = 0; y < height; y += 4) x.fillRect(0, y, width, 1);
  x.globalAlpha = 1;
  return toTexture(c, { wrap: false });
}

/** Window-lit skyscraper textures: [map, emissiveMap]. */
export function makeBuildingTextures(seed = 1, palette = ['#ffd27a', '#8fe9ff', '#ff7ad9', '#ffffff'], style = 0) {
  const rng = mulberry32(seed);
  const W = 256;
  const H = 512;
  const facade = ['#070a12', '#0a0d18', '#0d0b16', '#080d12'][style % 4];
  const mapC = makeCanvas(W, H);
  const mapX = mapC.getContext('2d');
  const emC = makeCanvas(W, H);
  const emX = emC.getContext('2d');
  mapX.fillStyle = facade;
  mapX.fillRect(0, 0, W, H);
  emX.fillStyle = '#000';
  emX.fillRect(0, 0, W, H);
  // facade panel lines
  mapX.strokeStyle = 'rgba(70,90,130,0.16)';
  mapX.lineWidth = 2;
  for (let i = 0; i <= 6; i++) {
    mapX.beginPath();
    mapX.moveTo((i * W) / 6, 0);
    mapX.lineTo((i * W) / 6, H);
    mapX.stroke();
  }
  const cols = 6;
  const rows = 16;
  const cw = W / cols;
  const ch = H / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const padX = 5;
      const padY = 4;
      const lit = rng() < 0.52;
      const col = palette[(rng() * palette.length) | 0];
      if (lit) {
        const bright = 0.45 + rng() * 0.55;
        emX.globalAlpha = bright;
        emX.fillStyle = col;
        emX.fillRect(c * cw + padX, r * ch + padY, cw - padX * 2, ch - padY * 2);
        if (rng() > 0.72) {
          // half-drawn blind
          emX.globalAlpha = 0.7;
          emX.fillStyle = '#04060b';
          emX.fillRect(c * cw + padX, r * ch + padY, cw - padX * 2, (ch - padY * 2) * 0.5);
        }
        emX.globalAlpha = 1;
        mapX.fillStyle = col;
        mapX.globalAlpha = 0.36 + bright * 0.4;
        mapX.fillRect(c * cw + padX, r * ch + padY, cw - padX * 2, ch - padY * 2);
        mapX.globalAlpha = 1;
      } else {
        mapX.fillStyle = rng() > 0.5 ? '#111a2a' : '#0c1320';
        mapX.fillRect(c * cw + padX, r * ch + padY, cw - padX * 2, ch - padY * 2);
      }
    }
  }
  // horizontal floor slabs
  for (let r = 0; r < rows; r++) {
    mapX.fillStyle = 'rgba(0,0,0,0.45)';
    mapX.fillRect(0, r * ch, W, 2);
    emX.fillStyle = 'rgba(0,0,0,0.55)';
    emX.fillRect(0, r * ch, W, 2);
  }
  return {
    map: toTexture(mapC, { anisotropy: 4 }),
    emissiveMap: toTexture(emC, { anisotropy: 4 }),
  };
}

/** Car decals. */
export function makeRoundelTexture(number = '01') {
  const S = 512;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  x.clearRect(0, 0, S, S);
  // white roundel with red ring
  x.beginPath();
  x.arc(S / 2, S / 2, S * 0.43, 0, Math.PI * 2);
  x.fillStyle = '#f4f1ea';
  x.fill();
  x.lineWidth = S * 0.045;
  x.strokeStyle = '#c8102e';
  x.stroke();
  x.beginPath();
  x.arc(S / 2, S / 2, S * 0.365, 0, Math.PI * 2);
  x.lineWidth = S * 0.014;
  x.strokeStyle = '#15171b';
  x.stroke();
  x.fillStyle = '#101114';
  x.font = `900 ${S * 0.42}px Orbitron, Arial Black, sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(number, S / 2, S / 2 + S * 0.025);
  // top micro text
  x.fillStyle = '#c8102e';
  x.font = `800 ${S * 0.065}px Rajdhani, Arial, sans-serif`;
  x.fillText('U9 XTREME', S / 2, S * 0.2);
  return toTexture(c, { wrap: false });
}

export function makeTextDecal(text, opts = {}) {
  const {
    width = 512,
    height = 128,
    color = '#f4f1ea',
    font = '800 76px Rajdhani, Arial, sans-serif',
    bg = 'transparent',
    letterSpacing = null,
    align = 'center',
    stroke = null,
  } = opts;
  const c = makeCanvas(width, height);
  const x = c.getContext('2d');
  if (bg !== 'transparent') {
    x.fillStyle = bg;
    x.fillRect(0, 0, width, height);
  }
  x.font = font;
  x.textAlign = align;
  x.textBaseline = 'middle';
  if (letterSpacing !== null && 'letterSpacing' in x) x.letterSpacing = letterSpacing;
  if (stroke) {
    x.strokeStyle = stroke;
    x.lineWidth = 8;
    x.strokeText(text, align === 'center' ? width / 2 : 8, height / 2 + 4);
  }
  x.fillStyle = color;
  x.fillText(text, align === 'center' ? width / 2 : 8, height / 2 + 4);
  return toTexture(c, { wrap: false });
}

export function makePlateTexture(text = 'U9 XTREME') {
  const c = makeCanvas(512, 128);
  const x = c.getContext('2d');
  x.fillStyle = '#0d0e12';
  x.fillRect(0, 0, 512, 128);
  x.strokeStyle = '#d7dbe2';
  x.lineWidth = 6;
  x.strokeRect(8, 8, 496, 112);
  x.fillStyle = '#f8f9fb';
  x.font = '900 58px Orbitron, Arial, sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(text, 256, 58);
  x.fillStyle = '#e02435';
  x.fillRect(24, 84, 464, 8);
  x.fillStyle = '#f8f9fb';
  x.font = '700 20px Rajdhani, Arial, sans-serif';
  x.fillText('503.17 KM/H  ·  3019 PS  ·  1200V', 256, 106);
  return toTexture(c, { wrap: false });
}

/** Stylized map preview gradient as data URL (used if a captured thumbnail is unavailable). */
export function makeThumbFallback(colors) {
  const c = makeCanvas(640, 360);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 360);
  colors.forEach((col, i) => g.addColorStop(i / (colors.length - 1), col));
  x.fillStyle = g;
  x.fillRect(0, 0, 640, 360);
  return c.toDataURL('image/jpeg', 0.8);
}
