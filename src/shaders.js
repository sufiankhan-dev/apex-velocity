export const SkyShader = {
  uniforms: {
    topColor: { value: null },
    horizonColor: { value: null },
    bottomColor: { value: null },
    sunColor: { value: null },
    sunDir: { value: null },
    sunSize: { value: 0.035 },
    sunHalo: { value: 1.0 },
    cloudColor: { value: null },
    cloudShadow: { value: null },
    cloudAmount: { value: 0.5 },
    cloudScale: { value: 1.6 },
    cloudSpeed: { value: 0.008 },
    time: { value: 0 },
    stars: { value: 0 },
    starSeed: { value: 0 },
    skyIntensity: { value: 1 },
    horizonSharpness: { value: 0.55 },
    sunGlow: { value: 1.0 },
  },
  vertexShader: /* glsl */ `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform vec3 topColor;
    uniform vec3 horizonColor;
    uniform vec3 bottomColor;
    uniform vec3 sunColor;
    uniform vec3 sunDir;
    uniform float sunSize;
    uniform float sunHalo;
    uniform vec3 cloudColor;
    uniform vec3 cloudShadow;
    uniform float cloudAmount;
    uniform float cloudScale;
    uniform float cloudSpeed;
    uniform float time;
    uniform float stars;
    uniform float starSeed;
    uniform float skyIntensity;
    uniform float horizonSharpness;
    uniform float sunGlow;
    varying vec3 vDir;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float hash31(vec3 p) {
      p = fract(p * 0.1031);
      p += dot(p, p.yzx + 33.33);
      return fract((p.x + p.y) * p.z);
    }
    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
                 mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
    }
    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
      for (int i = 0; i < 5; i++) {
        v += a * noise(p);
        p = rot * p * 2.03 + 11.7;
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec3 dir = normalize(vDir);
      float y = dir.y;
      vec3 sd = normalize(sunDir);
      float sunDot = max(dot(dir, sd), 0.0);

      float upT = pow(clamp(y, 0.0, 1.0), horizonSharpness);
      vec3 col = mix(horizonColor, topColor, upT);
      col = mix(col, bottomColor, smoothstep(0.0, -0.16, y));

      // Warm scattering around the sun near the horizon
      float horizonBand = exp(-abs(y) * 8.0);
      col += sunColor * pow(sunDot, 3.0) * 0.16 * sunGlow;
      col += sunColor * pow(sunDot, 18.0) * 0.45 * sunHalo * horizonBand;
      col += sunColor * pow(sunDot, 64.0) * 0.9 * sunHalo;

      // Sun disc
      float disc = smoothstep(cos(sunSize * 1.35), cos(sunSize * 0.72), sunDot);
      col += sunColor * disc * 6.5 * sunGlow * smoothstep(-0.03, 0.03, y);

      // Stars
      if (stars > 0.001 && y > -0.02) {
        vec3 sp = dir * 290.0;
        vec3 cell = floor(sp);
        vec3 fp = fract(sp) - 0.5;
        float rnd = hash31(cell + starSeed);
        float bright = smoothstep(0.9962, 0.9995, rnd);
        float twinkle = 0.65 + 0.35 * sin(time * 2.4 + rnd * 90.0 + cell.x * 3.0);
        float star = smoothstep(0.42, 0.02, length(fp)) * bright * twinkle;
        // a second, finer layer
        vec3 sp2 = dir * 470.0;
        vec3 cell2 = floor(sp2);
        float rnd2 = hash31(cell2 + starSeed + 17.0);
        float star2 = smoothstep(0.38, 0.0, length(fract(sp2) - 0.5)) * smoothstep(0.9975, 0.9998, rnd2);
        col += vec3(0.75, 0.85, 1.0) * (star * 1.9 + star2 * 1.1) * stars * smoothstep(0.0, 0.12, y);
      }

      // Clouds
      if (cloudAmount > 0.001 && y > -0.02) {
        vec2 uv = dir.xz / (y + 0.18) * cloudScale;
        uv += vec2(time * cloudSpeed, time * cloudSpeed * 0.37);
        float base = fbm(uv);
        float detail = fbm(uv * 2.7 + 4.0);
        float cover = smoothstep(0.62 - cloudAmount * 0.34, 0.86 - cloudAmount * 0.2, base + detail * 0.22);
        cover *= smoothstep(-0.01, 0.16, y);
        float lit = smoothstep(0.2, 0.9, detail * 0.7 + base * 0.3 + sunDot * 0.35);
        vec3 cc = mix(cloudShadow, cloudColor, lit);
        cc += sunColor * pow(sunDot, 8.0) * 0.55 * sunHalo;
        col = mix(col, cc, cover * 0.92);
      }

      // Subtle gradient dithering to kill banding
      float dither = (hash21(gl_FragCoord.xy + time) - 0.5) * 0.006;
      col += dither;
      gl_FragColor = vec4(max(col, 0.0) * skyIntensity, 1.0);
    }
  `,
};

export const SpeedFXShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSpeed: { value: 0 },
    uBoost: { value: 0 },
    uVignette: { value: 0.55 },
    uFlash: { value: null },
    uFlashAmt: { value: 0 },
    uTime: { value: 0 },
    uChroma: { value: 0.5 },
    uGrain: { value: 0.025 },
    uDesaturate: { value: 0 },
    uMenu: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform float uSpeed;
    uniform float uBoost;
    uniform float uVignette;
    uniform vec3 uFlash;
    uniform float uFlashAmt;
    uniform float uTime;
    uniform float uChroma;
    uniform float uGrain;
    uniform float uDesaturate;
    uniform float uMenu;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 center = vec2(0.5, 0.52);
      vec2 dir = vUv - center;
      float dist = length(dir);
      float edge = smoothstep(0.16, 0.72, dist);

      // Radial speed streaks — only visible towards the edges and under Xtreme boost
      float blurAmt = (uSpeed * 0.20 + uBoost * 0.42) * edge;
      vec3 col = vec3(0.0);
      float total = 0.0;
      const int TAPS = 7;
      for (int i = 0; i < TAPS; i++) {
        float t = float(i) / float(TAPS - 1);
        vec2 uv = vUv - dir * (t * blurAmt * 0.085);
        float w = 1.0 - t * 0.45;
        col += texture2D(tDiffuse, uv).rgb * w;
        total += w;
      }
      col /= total;

      // Chromatic aberration grows with speed & boost
      float ca = (0.0012 * uSpeed + 0.0045 * uBoost) * uChroma * dist;
      if (ca > 0.0001) {
        vec2 offset = normalize(dir + 1e-5) * ca;
        col.r = mix(col.r, texture2D(tDiffuse, vUv + offset).r, 0.72);
        col.b = mix(col.b, texture2D(tDiffuse, vUv - offset).b, 0.72);
      }

      // Vignette
      float vig = smoothstep(1.12, 0.28, dist);
      col *= mix(1.0, vig, uVignette * (0.55 + 0.25 * uSpeed));
      // Slight cool shadow tint / warm highlights for a cinematic grade
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, vec3(luma), uDesaturate * (1.0 - smoothstep(0.0, 0.55, luma)));
      col *= vec3(1.02, 1.0, 0.985);

      // Boost streaks (screen-space, subtle blue-white)
      if (uBoost > 0.01) {
        float ang = atan(dir.y, dir.x);
        float streak = pow(max(sin(ang * 46.0 + uTime * 3.0) * 0.5 + 0.5, 0.0), 18.0);
        streak += pow(max(sin(ang * 83.0 - uTime * 5.0) * 0.5 + 0.5, 0.0), 26.0) * 0.7;
        col += vec3(0.35, 0.72, 1.0) * streak * uBoost * smoothstep(0.42, 0.95, dist) * 0.12;
      }

      col = mix(col, uFlash, uFlashAmt);

      // Film grain
      float n = hash(gl_FragCoord.xy + fract(uTime) * 113.0) - 0.5;
      col += n * uGrain * (1.0 - uMenu * 0.7);

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};
