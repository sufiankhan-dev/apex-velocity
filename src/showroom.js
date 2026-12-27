import * as THREE from 'three';
import { createCar } from './car.js';
import { makeCanvas, toTexture } from './textures.js';
import { clamp } from './utils.js';

function makeFloorTexture() {
  const S = 1024;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, 30, S / 2, S / 2, S / 2);
  g.addColorStop(0, '#23242b');
  g.addColorStop(0.38, '#15161c');
  g.addColorStop(0.72, '#0b0c10');
  g.addColorStop(1, '#050507');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  // subtle concrete speckle
  for (let i = 0; i < 6500; i++) {
    x.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.12)';
    const r = 0.6 + Math.random() * 2.6;
    x.beginPath();
    x.arc(Math.random() * S, Math.random() * S, r, 0, Math.PI * 2);
    x.fill();
  }
  // turntable rings
  const cx = S / 2, cy = S / 2;
  x.strokeStyle = 'rgba(255,255,255,0.13)';
  x.lineWidth = 2;
  [210, 300, 372].forEach((r) => {
    x.beginPath();
    x.arc(cx, cy, r, 0, Math.PI * 2);
    x.stroke();
  });
  // tick marks around the 300 ring
  x.strokeStyle = 'rgba(255,255,255,0.22)';
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const r0 = i % 6 === 0 ? 286 : 293;
    x.beginPath();
    x.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    x.lineTo(cx + Math.cos(a) * 300, cy + Math.sin(a) * 300);
    x.stroke();
  }
  // radial grid lines (faint)
  x.strokeStyle = 'rgba(120,150,255,0.05)';
  x.lineWidth = 1;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    x.beginPath();
    x.moveTo(cx + Math.cos(a) * 120, cy + Math.sin(a) * 120);
    x.lineTo(cx + Math.cos(a) * 500, cy + Math.sin(a) * 500);
    x.stroke();
  }
  return toTexture(c, { anisotropy: 16, wrap: false });
}

function makeStudioEnv(pmrem, accent, accent2) {
  const env = new THREE.Scene();
  // dark room
  env.background = new THREE.Color(0x030305);
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const addPanel = (color, intensity, pos, scale, lookAt = [0, 1, 0]) => {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide });
    const p = new THREE.Mesh(geo, m);
    p.position.set(...pos);
    p.scale.set(...scale);
    p.lookAt(...lookAt);
    env.add(p);
  };
  // overhead long softboxes
  addPanel('#ffffff', 3.2, [0, 7, 0], [9, 0.1, 1.7]);
  addPanel('#e8f0ff', 2.3, [0, 7, 3.0], [6, 0.1, 0.8]);
  addPanel('#ffffff', 1.9, [4, 6, -3], [0.2, 0.1, 5]);
  addPanel('#d8e4ff', 1.5, [-5, 5, -2], [0.2, 0.1, 4]);
  // side strips — sculpted highlights
  addPanel('#ffffff', 2.3, [-7, 3.5, 1], [0.2, 4.2, 1.2]);
  addPanel('#ffffff', 1.7, [7, 3, -1], [0.2, 3.4, 1.0]);
  // accent colour bars (subtle paint reflections)
  addPanel(accent, 1.0, [-6, 2.2, -4], [4.5, 2.6, 0.1]);
  addPanel(accent2, 0.8, [6, 2.0, 3.5], [0.1, 2.2, 4.0]);
  addPanel(accent, 0.6, [3, 4.2, -6], [5, 1.4, 0.1]);
  // soft horizon fill
  addPanel('#8fa6ff', 0.3, [0, 2, 9], [16, 3, 0.1]);
  // floor bounce
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: 0x0a0b10 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.6;
  env.add(floor);
  const rt = pmrem.fromScene(env, 0.028, 0.5, 80);
  env.traverse((o) => {
    if (o.isMesh) {
      if (o.geometry !== geo && o.geometry !== floor.geometry) o.geometry.dispose();
      o.material.dispose();
    }
  });
  geo.dispose();
  return rt;
}

export function createShowroom(renderer, pmrem, paintColor) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x040406);
  scene.fog = new THREE.FogExp2(0x040406, 0.026);

  const camera = new THREE.PerspectiveCamera(31, 16 / 9, 0.1, 120);
  camera.position.set(5.0, 1.62, 8.2);

  /* ---------- car ---------- */
  const car = createCar({ color: paintColor, number: '01', isPlayer: true, showDecals: true });
  car.root.position.set(0, 0.001, 0);
  car.root.scale.setScalar(1.0);
  car.setNight(false);
  // tame the studio softbox reflections on the paint so the silhouette reads clearly
  car.mats.paintMat.envMapIntensity = 0.8;
  car.mats.paintMat.clearcoatRoughness = 0.06;
  scene.add(car.root);

  /* ---------- floor ---------- */
  const floorTex = makeFloorTexture();
  const floorMat = new THREE.MeshPhysicalMaterial({
    map: floorTex,
    color: 0xffffff,
    roughness: 0.2,
    metalness: 0.72,
    clearcoat: 1.0,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.15,
  });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(15, 96), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  scene.add(floor);

  // under-car soft contact shadow
  const shadowC = makeCanvas(256, 256);
  const sx = shadowC.getContext('2d');
  const sg = sx.createRadialGradient(128, 128, 10, 128, 128, 124);
  sg.addColorStop(0, 'rgba(0,0,0,0.82)');
  sg.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  sx.fillStyle = sg;
  sx.fillRect(0, 0, 256, 256);
  const shadowTex = toTexture(shadowC, { wrap: false });
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 7.2),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.85 })
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.012;
  scene.add(blob);

  /* ---------- turntable rings ---------- */
  const accentMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2e55).multiplyScalar(2.4), toneMapped: false });
  const accentMat2 = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff8a3c).multiplyScalar(2.0), toneMapped: false });
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(3.72, 0.018, 10, 160), accentMat);
  ring1.rotation.x = Math.PI / 2;
  ring1.position.y = 0.02;
  scene.add(ring1);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(4.72, 0.008, 8, 160), accentMat2);
  ring2.rotation.x = Math.PI / 2;
  ring2.position.y = 0.018;
  scene.add(ring2);

  // glowing ticks around the turntable
  const tickGeo = new THREE.BoxGeometry(0.035, 0.012, 0.3);
  const tickMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xdfe7ff).multiplyScalar(0.8), toneMapped: false });
  const ticks = new THREE.InstancedMesh(tickGeo, tickMat, 48);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * 4.1, 0.014, Math.sin(a) * 4.1);
    dummy.rotation.y = -a;
    dummy.scale.set(i % 4 === 0 ? 1.8 : 1, 1, i % 4 === 0 ? 1.4 : 0.8);
    dummy.updateMatrix();
    ticks.setMatrixAt(i, dummy.matrix);
  }
  scene.add(ticks);

  /* ---------- hero backdrop ring + light slats ---------- */
  const archGroup = new THREE.Group();
  archGroup.position.set(1.2, 3.1, -5.2);
  const archMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2e55).multiplyScalar(2.2), toneMapped: false });
  const arch = new THREE.Mesh(new THREE.TorusGeometry(3.45, 0.035, 12, 140, Math.PI * 1.45), archMat);
  arch.rotation.z = -Math.PI * 0.22;
  archGroup.add(arch);
  const archInner = new THREE.Mesh(new THREE.TorusGeometry(3.05, 0.012, 8, 140, Math.PI * 1.45), accentMat2);
  archInner.rotation.z = -Math.PI * 0.22;
  archInner.position.z = 0.03;
  archGroup.add(archInner);
  scene.add(archGroup);

  // vertical background light slats
  const slatMats = [];
  for (let i = 0; i < 14; i++) {
    const h = 4.4 + Math.abs(i - 6.5) * -0.16 + Math.sin(i * 1.7) * 0.4;
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x9fb4ff).multiplyScalar(0.12 + (i % 3 === 0 ? 0.3 : 0.08)),
      toneMapped: false,
      transparent: true,
      opacity: 0.7,
    });
    const slat = new THREE.Mesh(new THREE.PlaneGeometry(0.08, h), mat);
    slat.position.set(-7.4 + i * 1.15, 2.2 + h / 2 - 0.2, -8.5);
    scene.add(slat);
    slatMats.push(mat);
  }

  // haze glow plane behind car (additive gradient)
  const glowC = makeCanvas(512, 256);
  const gx = glowC.getContext('2d');
  const gg = gx.createRadialGradient(256, 200, 10, 256, 200, 280);
  gg.addColorStop(0, 'rgba(255,255,255,0.85)');
  gg.addColorStop(0.4, 'rgba(255,255,255,0.25)');
  gg.addColorStop(1, 'rgba(255,255,255,0)');
  gx.fillStyle = gg;
  gx.fillRect(0, 0, 512, 256);
  // glowing haze behind the car (very subtle)
  const hazeMat = new THREE.MeshBasicMaterial({
    map: toTexture(glowC, { wrap: false }),
    color: new THREE.Color(0x4a5cff),
    transparent: true,
    opacity: 0.07,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(22, 11), hazeMat);
  haze.position.set(0.6, 3.0, -9.5);
  haze.visible = false;
  scene.add(haze);

  // dust motes floating in the studio light
  const MOTE_COUNT = 140;
  const motePos = new Float32Array(MOTE_COUNT * 3);
  const motes = [];
  for (let i = 0; i < MOTE_COUNT; i++) {
    motes.push({
      x: (Math.random() - 0.5) * 14, y: Math.random() * 6, z: -4 + Math.random() * 10,
      ph: Math.random() * 6.28, sp: 0.15 + Math.random() * 0.35,
    });
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const moteMat = new THREE.PointsMaterial({
    color: 0xbcd0ff, size: 0.045, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const motesPts = new THREE.Points(moteGeo, moteMat);
  scene.add(motesPts);

  /* ---------- lights ---------- */
  const hemi = new THREE.HemisphereLight(0x94a6ff, 0x0c0b12, 0.24);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xffffff, 1.45);
  key.position.set(4.5, 7.5, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -5.5;
  key.shadow.camera.right = 5.5;
  key.shadow.camera.top = 5.5;
  key.shadow.camera.bottom = -5.5;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 30;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  scene.add(key);

  const rim1 = new THREE.PointLight(0xff2e55, 55, 22, 2);
  rim1.position.set(-5.2, 2.2, -3.6);
  scene.add(rim1);
  const rim2 = new THREE.PointLight(0x3bb8ff, 45, 22, 2);
  rim2.position.set(5.6, 2.4, -2.6);
  scene.add(rim2);
  const kicker = new THREE.PointLight(0xffe6c8, 30, 20, 2);
  kicker.position.set(1.5, 0.8, 6.2);
  scene.add(kicker);

  /* ---------- env ---------- */
  let envRT = makeStudioEnv(pmrem, '#ff2e55', '#3bb8ff');
  scene.environment = envRT.texture;
  scene.environmentIntensity = 1.0;

  let userRot = 0;
  let dragVel = 0;
  let targetRot = -0.28;
  let pointerDown = false;
  let lastPointerX = 0;

  const showroom = {
    scene,
    camera,
    car,
    pointerDown: false,
    setPaint(hex) { car.setPaint(hex); },
    setAccent(accent, accent2) {
      accentMat.color.set(accent).multiplyScalar(1.5);
      accentMat2.color.set(accent2).multiplyScalar(1.3);
      archMat.color.set(accent).multiplyScalar(1.35);
      rim1.color.set(accent);
      rim2.color.set(accent2);
      const old = envRT;
      envRT = makeStudioEnv(pmrem, accent, accent2);
      scene.environment = envRT.texture;
      old.dispose();
    },
    setLayout(width, height) {
      const aspect = width / height;
      camera.aspect = aspect;
      if (aspect < 1.05) {
        camera.position.set(4.6, 2.9, 11.8);
        targetRot = -0.35;
        showroom.lookTarget = new THREE.Vector3(0, 0.55, 0);
      } else if (aspect < 1.5) {
        camera.position.set(5.2, 1.9, 9.6);
        targetRot = -0.32;
        showroom.lookTarget = new THREE.Vector3(-0.9, 0.55, 0);
      } else {
        camera.position.set(5.0, 1.58, 8.1);
        targetRot = -0.28;
        showroom.lookTarget = new THREE.Vector3(-1.75, 0.58, 0);
      }
      camera.updateProjectionMatrix();
    },
    pointerDownAt(x) { pointerDown = true; lastPointerX = x; showroom.pointerDown = true; dragVel = 0; },
    pointerMoveTo(x) {
      if (!pointerDown) return;
      const dx = x - lastPointerX;
      lastPointerX = x;
      userRot += dx * 0.007;
      dragVel = dx * 0.007;
      userRot = clamp(userRot, -Math.PI * 1.1, Math.PI * 1.1);
    },
    pointerUp() { pointerDown = false; showroom.pointerDown = false; },
    update(dt, elapsed) {
      // auto settle + inertia
      if (!pointerDown) {
        userRot += dragVel;
        dragVel *= Math.exp(-dt * 3.2);
        userRot += (targetRot + Math.sin(elapsed * 0.3) * 0.16 - userRot) * (1 - Math.exp(-dt * 0.9));
      }
      car.root.rotation.y = userRot;
      // gentle reflections animation
      accentMat.color.multiplyScalar(1);
      const pulse = 0.82 + 0.18 * Math.sin(elapsed * 1.4);
      rim1.intensity = 55 * pulse;
      rim2.intensity = 45 * (2 - pulse);
      archGroup.rotation.z = Math.sin(elapsed * 0.25) * 0.04;
      ring1.rotation.z = elapsed * 0.05;
      // camera breathing
      const base = camera.position.clone();
      if (showroom._basePos === undefined || camera.userData.resetBase) { /* noop */ }
      // motes
      motes.forEach((m, i) => {
        motePos[i * 3] = m.x + Math.sin(elapsed * m.sp + m.ph) * 0.5;
        motePos[i * 3 + 1] = ((m.y + elapsed * m.sp * 0.5) % 6.2);
        motePos[i * 3 + 2] = m.z + Math.cos(elapsed * m.sp * 0.7 + m.ph) * 0.4;
      });
      moteGeo.attributes.position.needsUpdate = true;
      const lt = showroom.lookTarget || new THREE.Vector3(-1.75, 0.58, 0);
      camera.lookAt(lt.x, lt.y + Math.sin(elapsed * 0.4) * 0.03, lt.z);
    },
  };
  showroom.lookTarget = new THREE.Vector3(-1.75, 0.58, 0);
  camera.lookAt(showroom.lookTarget);
  return showroom;
}
