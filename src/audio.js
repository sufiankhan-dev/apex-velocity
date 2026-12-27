/**
 * Procedural Web-Audio soundscape — no external audio assets.
 * Electric hypercar whine, wind, tyre roar, Xtreme boost, UI + countdown tones.
 */
export function createAudio() {
  let ctx = null;
  let master = null;
  let ready = false;
  let muted = false;
  let nodes = null;

  function makeNoiseBuffer(seconds = 2) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // lightly pink-filtered
      b0 = 0.99765 * b0 + white * 0.099;
      b1 = 0.963 * b1 + white * 0.2965;
      b2 = 0.57 * b2 + white * 1.0526;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.22;
    }
    return buf;
  }

  function init() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.7;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 22;
    comp.ratio.value = 5;
    comp.attack.value = 0.01;
    comp.release.value = 0.25;
    master.connect(comp);
    comp.connect(ctx.destination);

    const noiseBuf = makeNoiseBuffer(2.2);

    // ---- Electric motor whine (two detuned oscillators) ----
    const motorGain = ctx.createGain();
    motorGain.gain.value = 0.0;
    const motorFilter = ctx.createBiquadFilter();
    motorFilter.type = 'lowpass';
    motorFilter.frequency.value = 900;
    motorFilter.Q.value = 3.5;
    motorGain.connect(motorFilter);
    motorFilter.connect(master);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 60;
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 90;
    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.value = 120;
    const g1 = ctx.createGain(); g1.gain.value = 0.34;
    const g2 = ctx.createGain(); g2.gain.value = 0.5;
    const g3 = ctx.createGain(); g3.gain.value = 0.36;
    osc1.connect(g1); g1.connect(motorGain);
    osc2.connect(g2); g2.connect(motorGain);
    osc3.connect(g3); g3.connect(motorGain);
    osc1.start(); osc2.start(); osc3.start();

    // ---- Wind / air rush ----
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 700;
    windFilter.Q.value = 0.6;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    windSrc.start();

    // ---- Tyre / road roar ----
    const roadSrc = ctx.createBufferSource();
    roadSrc.buffer = noiseBuf;
    roadSrc.loop = true;
    roadSrc.playbackRate.value = 0.8;
    const roadFilter = ctx.createBiquadFilter();
    roadFilter.type = 'lowpass';
    roadFilter.frequency.value = 420;
    roadFilter.Q.value = 1.2;
    const roadGain = ctx.createGain();
    roadGain.gain.value = 0;
    roadSrc.connect(roadFilter);
    roadFilter.connect(roadGain);
    roadGain.connect(master);
    roadSrc.start();

    // ---- Xtreme boost layer ----
    const boostSrc = ctx.createBufferSource();
    boostSrc.buffer = noiseBuf;
    boostSrc.loop = true;
    boostSrc.playbackRate.value = 1.6;
    const boostFilter = ctx.createBiquadFilter();
    boostFilter.type = 'highpass';
    boostFilter.frequency.value = 1400;
    const boostGain = ctx.createGain();
    boostGain.gain.value = 0;
    boostSrc.connect(boostFilter);
    boostFilter.connect(boostGain);
    boostGain.connect(master);
    boostSrc.start();

    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.value = 42;
    const subGain = ctx.createGain();
    subGain.gain.value = 0;
    subOsc.connect(subGain);
    subGain.connect(master);
    subOsc.start();

    nodes = {
      motorGain, motorFilter, osc1, osc2, osc3,
      windGain, windFilter, roadGain, roadFilter,
      boostGain, boostFilter, subOsc, subGain, noiseBuf,
    };
    ready = true;
  }

  function smooth(param, value, tc = 0.08) {
    if (!ctx) return;
    param.setTargetAtTime(value, ctx.currentTime, tc);
  }

  function update(state) {
    if (!ready) return;
    const { speedFrac = 0, throttle = 0, boost = 0, active = true, braking = 0 } = state;
    const sf = Math.max(0, Math.min(1.15, speedFrac));
    // motor pitch rises with speed & throttle
    const f = 46 + sf * 520 + throttle * 34;
    smooth(nodes.osc1.frequency, f, 0.05);
    smooth(nodes.osc2.frequency, f * 1.503, 0.05);
    smooth(nodes.osc3.frequency, f * 2.01, 0.05);
    smooth(nodes.motorFilter.frequency, 520 + sf * 1900 + throttle * 500 + boost * 900, 0.08);
    smooth(nodes.motorGain.gain, active ? (0.055 + throttle * 0.07 + sf * 0.06 + boost * 0.05) : 0, 0.1);

    smooth(nodes.windGain.gain, active ? Math.pow(sf, 2.2) * 0.34 + boost * 0.05 : 0, 0.15);
    smooth(nodes.windFilter.frequency, 480 + sf * 1250, 0.15);
    smooth(nodes.roadGain.gain, active ? (0.05 + sf * 0.16 + throttle * 0.04) * (0.4 + 0.6 * sf) + braking * 0.06 : 0, 0.1);
    smooth(nodes.roadFilter.frequency, 320 + sf * 520, 0.12);
    smooth(nodes.boostGain.gain, active ? boost * 0.13 : 0, 0.08);
    smooth(nodes.boostFilter.frequency, 900 + boost * 2000 + sf * 800, 0.12);
    smooth(nodes.subGain.gain, active ? boost * 0.11 : 0, 0.09);
    smooth(nodes.subOsc.frequency, 38 + sf * 22 + boost * 10, 0.1);
  }

  function tone(freq, dur = 0.14, type = 'sine', vol = 0.22, glideTo = null, delay = 0) {
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(master);
    o.start(t0);
    o.stop(t0 + dur + 0.03);
  }

  function click() {
    init();
    if (!ctx) return;
    tone(880, 0.05, 'triangle', 0.1, 1320);
  }

  function beep(kind) {
    init();
    if (!ctx) return;
    if (kind === 'count') tone(620, 0.18, 'square', 0.14);
    else if (kind === 'go') {
      tone(1240, 0.55, 'square', 0.17);
      tone(1860, 0.55, 'sine', 0.12);
    }
  }

  function shift() {
    if (!ctx) return;
    tone(220, 0.08, 'sawtooth', 0.07, 120);
  }

  function crash(strength = 1) {
    if (!ctx || !ready) return;
    const s = Math.min(1, Math.max(0.2, strength));
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = nodes.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1600 * s + 300, t0);
    f.frequency.exponentialRampToValueAtTime(140, t0 + 0.28);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.26 * s, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t0); src.stop(t0 + 0.4);
    tone(70, 0.24, 'sine', 0.22 * s, 38);
  }

  function whoosh() {
    if (!ctx || !ready) return;
    // boost activation sweep
    tone(380, 0.42, 'sawtooth', 0.065, 1500);
  }

  function finish(win = true) {
    init();
    if (!ctx) return;
    const notes = win ? [523, 659, 784, 1047] : [392, 330, 262];
    notes.forEach((n, i) => tone(n, 0.32, 'triangle', 0.14, null, i * 0.13));
  }

  function setMuted(m) {
    muted = m;
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.7, ctx.currentTime, 0.04);
  }

  return {
    init, update, click, beep, shift, crash, whoosh, finish, setMuted,
    get muted() { return muted; },
    get ready() { return ready; },
  };
}
