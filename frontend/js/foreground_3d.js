/**
 * 60/120 FPS Three.js transparent 3D arcane conduit cockpit + Plan-A AAA visual upgrade:
 * - Procedural PBR metallic/rune bump textures + additive radial glow sprites + arcane sigil decals
 * - Distinct 3-stage armored enemy constructs (Molten Sentinels, Tempest Drones, Ophanim Solar Boss)
 * - Luminous plasma spears, fiery enemy orbs with ribbon trails, telegraph charge-up, and layered 1/2/3 VFX
 */
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const SPELL_PALETTE = {
  bolt:  { color: 0xfff0a8, emissive: 0xff9430, glow: '#ffaa44', damage: 1, speed: 17.0, radius: 0.14 },
  frost: { color: 0x72ebff, emissive: 0x1992ff, glow: '#4ce8ff', damage: 2, speed: 18.5, radius: 0.22 },
  storm: { color: 0xd1a8ff, emissive: 0x8b4dff, glow: '#b478ff', damage: 2, speed: 19.5, radius: 0.24 },
  solar: { color: 0xffbe55, emissive: 0xff4418, glow: '#ff8a2b', damage: 3, speed: 16.0, radius: 0.30 },
};

const STAGE_CONFIGS = {
  1: {
    title: 'STAGE 1 · SHATTER 3 MOLTEN SENTINELS',
    hint: 'Aim reticle & Left-Click or [1] FROST (2x + freezes world!)',
    weakness: 'frost',
    targets: [
      { x: -1.75, y: 0.25, z: -5.6, hp: 14, radius: 0.48, speed: 0.72, amp: 0.50, color: 0xff5a1f, wire: 0xffd27d, ring: 0x72ebff, glow: '#ff6e2b', shape: 'sentinel', fires: false },
      { x:  0.00, y: 0.55, z: -6.4, hp: 16, radius: 0.52, speed: 0.85, amp: 0.58, color: 0xff3f18, wire: 0xffcb66, ring: 0x72ebff, glow: '#ff521f', shape: 'sentinel', fires: false },
      { x:  1.75, y: 0.20, z: -5.7, hp: 14, radius: 0.48, speed: 0.78, amp: 0.50, color: 0xff6228, wire: 0xffd27d, ring: 0x72ebff, glow: '#ff7733', shape: 'sentinel', fires: false },
    ],
  },
  2: {
    title: 'STAGE 2 · DESTROY 3 TEMPEST DRONES',
    hint: 'Cast [2] STORM (2x + summons lightning!) · Strafe A/D or intercept orbs',
    weakness: 'storm',
    targets: [
      { x: -1.85, y: 0.35, z: -5.9, hp: 20, radius: 0.50, speed: 1.18, amp: 0.88, color: 0x7e4dff, wire: 0x62efff, ring: 0xd1a8ff, glow: '#8e62ff', shape: 'drone', fires: true },
      { x:  0.00, y: 0.65, z: -6.7, hp: 24, radius: 0.54, speed: 1.05, amp: 0.96, color: 0x6438ff, wire: 0x7bf4ff, ring: 0xd1a8ff, glow: '#66d9ff', shape: 'drone', fires: true },
      { x:  1.85, y: 0.28, z: -6.0, hp: 20, radius: 0.50, speed: 1.22, amp: 0.88, color: 0x9262ff, wire: 0x62efff, ring: 0xd1a8ff, glow: '#a470ff', shape: 'drone', fires: true },
    ],
  },
  3: {
    title: 'STAGE 3 · BREAK THE SOLAR OPHANIM BOSS',
    hint: 'Unleash [3] SOLAR (2x + solar flare!) · Watch core charge & dodge barrage',
    weakness: 'solar',
    targets: [
      { x: 0.0, y: 0.42, z: -6.2, hp: 54, radius: 0.88, speed: 0.95, amp: 1.38, color: 0xffa620, wire: 0xfff0a0, ring: 0xff4838, glow: '#ffb338', shape: 'boss', fires: true, boss: true },
    ],
  },
};

function buildFallback(root, error) {
  const canvas = document.createElement('canvas');
  canvas.id = 'foreground-canvas';
  root.append(canvas);
  const ctx = canvas.getContext('2d');
  function resize() {
    const b = root.getBoundingClientRect();
    const r = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(b.width * r));
    canvas.height = Math.max(1, Math.floor(b.height * r));
    canvas.style.width = `${b.width}px`;
    canvas.style.height = `${b.height}px`;
  }
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#9beeff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(canvas.width / 2, canvas.height / 2, 16, 0, Math.PI * 2);
    ctx.stroke();
    requestAnimationFrame(draw);
  }
  window.addEventListener('resize', resize);
  resize();
  requestAnimationFrame(draw);
  return {
    enabled: false, fallback: true, error,
    cast: () => {}, setLookDelta: () => {}, setStrafe: () => {},
    setStage: () => {}, setPaused: () => {}, reset: () => {},
  };
}

function makeGlowTexture(THREE, innerHex = '#ffffff', midHex = '#62ecff') {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0.0, innerHex);
  g.addColorStop(0.22, innerHex);
  g.addColorStop(0.48, midHex);
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeArmorTexture(THREE) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#222b44';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#465c8a';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 256; i += 32) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
  }
  ctx.strokeStyle = '#70c8ff';
  ctx.lineWidth = 2;
  for (let y = 16; y < 256; y += 64) {
    for (let x = 16; x < 256; x += 64) {
      ctx.strokeRect(x, y, 32, 32);
      ctx.beginPath(); ctx.moveTo(x + 6, y + 16); ctx.lineTo(x + 26, y + 16); ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function makeSigilTexture(THREE, strokeColor = '#70e8ff') {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  ctx.translate(128, 128);
  ctx.strokeStyle = strokeColor;
  ctx.shadowColor = strokeColor;
  ctx.shadowBlur = 10;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, 108, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(0, 0, 86, 0, Math.PI * 2); ctx.stroke();
  for (let k = 0; k < 2; k += 1) {
    ctx.save();
    ctx.rotate((k * Math.PI) / 6);
    ctx.beginPath();
    for (let i = 0; i <= 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const x = Math.cos(a) * 102;
      const y = Math.sin(a) * 102;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 86, Math.sin(a) * 86);
    ctx.lineTo(Math.cos(a) * 108, Math.sin(a) * 108);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function createForeground(root = document.querySelector('#app'), callbacks = {}) {
  let THREE;
  try {
    THREE = await import(THREE_URL);
  } catch (error) {
    return buildFallback(root, error);
  }

  const canvas = document.createElement('canvas');
  canvas.id = 'foreground-canvas';
  root.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 100);
  camera.position.set(0, 0.08, 2.8);
  scene.add(camera);

  // Rich 3-point + hemisphere lighting for crisp metallic speculars
  scene.add(new THREE.HemisphereLight(0xd4ecff, 0x20123d, 2.2));
  const keyLight = new THREE.PointLight(0x7ad8ff, 4.2, 22);
  keyLight.position.set(1.8, 2.5, 3.0);
  const rimLight = new THREE.PointLight(0xff9a48, 3.0, 22);
  rimLight.position.set(-2.6, 1.0, 1.2);
  const fillLight = new THREE.DirectionalLight(0xfff1d6, 1.1);
  fillLight.position.set(0.4, 3.5, 2.0);
  scene.add(keyLight, rimLight, fillLight);

  // Shared procedural textures
  const armorTex = makeArmorTexture(THREE);
  const glowCache = new Map();
  function getGlowTexture(midHex) {
    if (!glowCache.has(midHex)) glowCache.set(midHex, makeGlowTexture(THREE, '#ffffff', midHex));
    return glowCache.get(midHex);
  }
  const sigilCyan = makeSigilTexture(THREE, '#6ef0ff');
  const sigilViolet = makeSigilTexture(THREE, '#c688ff');
  const sigilGold = makeSigilTexture(THREE, '#ffd066');

  function makeGlowSprite(midHex, scale = 1.0, opacity = 0.88) {
    const mat = new THREE.SpriteMaterial({
      map: getGlowTexture(midHex),
      color: 0xffffff,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(scale, scale, 1);
    return sp;
  }

  // --- Sculpted First-Person Arcane Gauntlet + Skiff Rails ---
  const cockpit = new THREE.Group();
  const rails = new THREE.Group();
  const gauntlet = new THREE.Group();
  const reticle = new THREE.Group();

  const darkAlloyMat = new THREE.MeshStandardMaterial({
    color: 0x1c2740, map: armorTex, bumpMap: armorTex, bumpScale: 0.015,
    metalness: 0.90, roughness: 0.24, emissive: 0x0a132a,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xe6bc62, metalness: 0.94, roughness: 0.16, emissive: 0x3b2406,
  });
  const glowCyanMat = new THREE.MeshBasicMaterial({
    color: 0x62ecff, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending,
  });
  const crystalCoreMat = new THREE.MeshStandardMaterial({
    color: 0xbef7ff, emissive: 0x2ec8ff, emissiveIntensity: 2.0, roughness: 0.08, metalness: 0.12,
  });

  function addMesh(parent, geo, mat, pos, rot = [0, 0, 0]) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.rotation.set(...rot);
    parent.add(m);
    return m;
  }

  [-0.95, 0.95].forEach((side) => {
    const sign = Math.sign(side);
    addMesh(rails, new THREE.CylinderGeometry(0.012, 0.019, 1.52, 8), darkAlloyMat,
      [side, -0.58, -1.35], [Math.PI / 2 - 0.16, 0, sign * 0.28]);
    addMesh(rails, new THREE.CylinderGeometry(0.005, 0.005, 1.48, 6), glowCyanMat,
      [side * 0.98, -0.56, -1.35], [Math.PI / 2 - 0.16, 0, sign * 0.28]);
    addMesh(rails, new THREE.ConeGeometry(0.028, 0.16, 6), goldTrimMat,
      [side * 0.72, -0.45, -2.02], [-Math.PI / 2, 0, sign * 0.28]);
  });

  const gRoot = new THREE.Group();
  gRoot.position.set(0.58, -0.42, -1.16);
  gRoot.rotation.set(0.10, -0.24, 0.06);
  gauntlet.add(gRoot);

  addMesh(gRoot, new THREE.CylinderGeometry(0.095, 0.132, 0.56, 6), darkAlloyMat, [0, -0.05, 0.10], [Math.PI / 2, 0, 0]);
  addMesh(gRoot, new THREE.TorusGeometry(0.114, 0.013, 8, 6), goldTrimMat, [0, -0.04, -0.14]);
  addMesh(gRoot, new THREE.TorusGeometry(0.130, 0.011, 8, 6), goldTrimMat, [0, -0.06, 0.08]);
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const px = Math.cos(a) * 0.112;
    const py = Math.sin(a) * 0.112;
    addMesh(gRoot, new THREE.ConeGeometry(0.023, 0.25, 5), darkAlloyMat,
      [px, py, -0.27], [-Math.PI / 2 + Math.sin(a) * 0.22, 0, -Math.cos(a) * 0.22]);
    addMesh(gRoot, new THREE.BoxGeometry(0.008, 0.008, 0.17), glowCyanMat, [px * 0.85, py * 0.85, -0.25]);
  }
  const crystalCore = addMesh(gRoot, new THREE.OctahedronGeometry(0.074, 0), crystalCoreMat, [0, 0.01, -0.34]);
  const crystalHalo = addMesh(gRoot, new THREE.TorusGeometry(0.118, 0.006, 8, 32), glowCyanMat, [0, 0.01, -0.34]);
  const crystalHalo2 = addMesh(gRoot, new THREE.TorusGeometry(0.094, 0.004, 6, 24), goldTrimMat, [0, 0.01, -0.34], [Math.PI / 2, 0, 0]);
  const gauntletGlow = makeGlowSprite('#56e8ff', 0.42, 0.72);
  gauntletGlow.position.set(0, 0.01, -0.34);
  gRoot.add(gauntletGlow);

  // Center aiming reticle
  const reticleMat = new THREE.MeshBasicMaterial({ color: 0xb9f2ff, transparent: true, opacity: 0.94 });
  const reticleOuter = addMesh(reticle, new THREE.TorusGeometry(0.048, 0.0032, 8, 36), reticleMat, [0, 0, -1.25]);
  addMesh(reticle, new THREE.TorusGeometry(0.018, 0.0025, 8, 24), reticleMat, [0, 0, -1.25]);
  addMesh(reticle, new THREE.BoxGeometry(0.0035, 0.026, 0.002), reticleMat, [0, 0.062, -1.25]);
  addMesh(reticle, new THREE.BoxGeometry(0.0035, 0.026, 0.002), reticleMat, [0, -0.062, -1.25]);
  addMesh(reticle, new THREE.BoxGeometry(0.026, 0.0035, 0.002), reticleMat, [0.062, 0, -1.25]);
  addMesh(reticle, new THREE.BoxGeometry(0.026, 0.0035, 0.002), reticleMat, [-0.062, 0, -1.25]);

  cockpit.add(rails, gauntlet, reticle);
  camera.add(cockpit);

  const muzzleLight = new THREE.PointLight(0x70e8ff, 0.0, 10.0);
  muzzleLight.position.set(0.55, -0.32, -1.42);
  camera.add(muzzleLight);

  const targetsGroup = new THREE.Group();
  scene.add(targetsGroup);

  const projectiles = [];
  const enemyOrbs = [];
  const particles = [];
  const transientVfx = [];
  let activeTargets = [];
  let currentStage = 1;
  let lockedTarget = null;
  let fireCooldown = 2.4;
  let paused = false;
  let simTime = 0;
  let lookYaw = 0;
  let lookPitch = 0;
  let strafeInput = 0;
  let cameraX = 0;
  let swayX = 0;
  let swayY = 0;
  let recoil = 0;
  let hitShake = 0;

  function spawnParticles(position, colorHex, glowHex = '#ffaa44', count = 20, speed = 3.0) {
    const tex = getGlowTexture(glowHex);
    for (let i = 0; i < count; i += 1) {
      const isShard = i % 3 === 0;
      let p;
      if (isShard) {
        p = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.036 + Math.random() * 0.042, 0),
          new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 1.0, blending: THREE.AdditiveBlending }),
        );
      } else {
        const smat = new THREE.SpriteMaterial({
          map: tex, color: colorHex, transparent: true, opacity: 0.95,
          blending: THREE.AdditiveBlending, depthWrite: false,
        });
        p = new THREE.Sprite(smat);
        const sz = 0.14 + Math.random() * 0.24;
        p.scale.set(sz, sz, 1);
      }
      p.position.copy(position);
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const life = 0.28 + Math.random() * 0.36;
      p.userData = { velocity: dir.multiplyScalar(speed * (0.45 + Math.random() * 0.95)), life, maxLife: life, isShard };
      scene.add(p);
      particles.push(p);
    }
  }

  function spawnTrailDot(position, glowHex, scale = 0.24, life = 0.18) {
    const smat = new THREE.SpriteMaterial({
      map: getGlowTexture(glowHex), color: 0xffffff, transparent: true, opacity: 0.72,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const sp = new THREE.Sprite(smat);
    sp.position.copy(position);
    sp.scale.set(scale, scale, 1);
    sp.userData = { velocity: new THREE.Vector3(0, 0, 0), life, maxLife: life, shrink: true, baseScale: scale };
    scene.add(sp);
    particles.push(sp);
  }

  function clearStageObjects() {
    for (const t of activeTargets) targetsGroup.remove(t.group);
    activeTargets = [];
    for (let i = enemyOrbs.length - 1; i >= 0; i -= 1) {
      scene.remove(enemyOrbs[i]);
      enemyOrbs.splice(i, 1);
    }
  }

  function buildConstructMesh(spec) {
    const group = new THREE.Group();
    const coreMat = new THREE.MeshStandardMaterial({
      color: spec.color, emissive: spec.color, emissiveIntensity: 1.85,
      roughness: 0.12, metalness: 0.20,
    });
    const armorMat = new THREE.MeshStandardMaterial({
      color: spec.shape === 'boss' ? 0x2b2438 : 0x1a243e,
      map: armorTex, bumpMap: armorTex, bumpScale: 0.025,
      metalness: 0.92, roughness: 0.22, emissive: 0x0a1026,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: spec.shape === 'boss' ? 0xffcb66 : (spec.shape === 'drone' ? 0x76cfff : 0xe89a4c),
      metalness: 0.94, roughness: 0.16, emissive: 0x261504,
    });
    const shieldMat = new THREE.MeshBasicMaterial({
      color: spec.wire, transparent: true, opacity: 0.14,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: spec.ring, transparent: true, opacity: 0.90, blending: THREE.AdditiveBlending,
    });

    const armorGroup = new THREE.Group();
    let core;
    let sigilTex = sigilCyan;

    if (spec.shape === 'sentinel') {
      // Stage 1: Molten Sentinel — obsidian prism + 4 articulated floating armor petals + arcane floor sigil
      core = new THREE.Mesh(new THREE.OctahedronGeometry(spec.radius * 0.50, 1), coreMat);
      for (let k = 0; k < 4; k += 1) {
        const a = (k / 4) * Math.PI * 2;
        const petal = new THREE.Group();
        const blade = new THREE.Mesh(new THREE.ConeGeometry(spec.radius * 0.22, spec.radius * 0.96, 4), armorMat);
        blade.position.set(Math.cos(a) * spec.radius * 0.72, 0, Math.sin(a) * spec.radius * 0.72);
        blade.rotation.z = (k % 2 === 0 ? 1 : -1) * 0.25;
        const rib = new THREE.Mesh(new THREE.BoxGeometry(spec.radius * 0.05, spec.radius * 0.72, spec.radius * 0.05), trimMat);
        rib.position.copy(blade.position);
        petal.add(blade, rib);
        armorGroup.add(petal);
      }
      sigilTex = sigilCyan;
    } else if (spec.shape === 'drone') {
      // Stage 2: Tempest Drone — twin-wing angular construct + dual electromagnetic coils
      core = new THREE.Mesh(new THREE.OctahedronGeometry(spec.radius * 0.48, 0), coreMat);
      core.scale.set(0.85, 1.38, 0.85);
      [-1, 1].forEach((side) => {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(spec.radius * 0.95, spec.radius * 0.22, spec.radius * 0.14), armorMat);
        wing.position.set(side * spec.radius * 0.76, 0.06, 0);
        wing.rotation.z = side * -0.34;
        const fin = new THREE.Mesh(new THREE.ConeGeometry(spec.radius * 0.16, spec.radius * 0.72, 4), trimMat);
        fin.position.set(side * spec.radius * 1.12, -0.05, 0);
        fin.rotation.z = side * -Math.PI / 2.2;
        const coil = new THREE.Mesh(new THREE.TorusGeometry(spec.radius * 0.26, 0.022, 8, 20), ringMat);
        coil.position.set(side * spec.radius * 0.78, 0.06, 0);
        coil.rotation.y = Math.PI / 2;
        armorGroup.add(wing, fin, coil);
      });
      const spireTop = new THREE.Mesh(new THREE.ConeGeometry(spec.radius * 0.26, spec.radius * 0.52, 6), armorMat);
      spireTop.position.y = spec.radius * 0.84;
      const spireBot = new THREE.Mesh(new THREE.ConeGeometry(spec.radius * 0.26, spec.radius * 0.52, 6), armorMat);
      spireBot.rotation.x = Math.PI;
      spireBot.position.y = -spec.radius * 0.84;
      armorGroup.add(spireTop, spireBot);
      sigilTex = sigilViolet;
    } else {
      // Stage 3: Solar Ophanim Boss — monumental sacred angel rings + 6 floating cannon pods
      core = new THREE.Mesh(new THREE.IcosahedronGeometry(spec.radius * 0.46, 1), coreMat);
      for (let k = 0; k < 6; k += 1) {
        const a = (k / 6) * Math.PI * 2;
        const pod = new THREE.Group();
        const hull = new THREE.Mesh(new THREE.BoxGeometry(spec.radius * 0.20, spec.radius * 0.68, spec.radius * 0.14), armorMat);
        const crest = new THREE.Mesh(new THREE.OctahedronGeometry(spec.radius * 0.14, 0), trimMat);
        crest.position.y = spec.radius * 0.42;
        const eye = makeGlowSprite('#ff5533', spec.radius * 0.48, 0.85);
        eye.position.z = spec.radius * 0.10;
        pod.add(hull, crest, eye);
        pod.position.set(Math.cos(a) * spec.radius * 1.05, Math.sin(a * 2) * spec.radius * 0.24, Math.sin(a) * spec.radius * 1.05);
        pod.lookAt(0, 0, 0);
        armorGroup.add(pod);
      }
      sigilTex = sigilGold;
    }
    group.add(core, armorGroup);

    // Additive radial bloom halo around core
    const coreGlow = makeGlowSprite(spec.glow || '#ffaa44', spec.radius * (spec.boss ? 2.8 : 2.15), 0.78);
    group.add(coreGlow);

    // Translucent Fresnel-style energy shield shell (flashes white/cyan on hit)
    const shield = new THREE.Mesh(new THREE.IcosahedronGeometry(spec.radius * 0.86, 1), shieldMat);
    group.add(shield);

    // Counter-rotating rune gyroscope rings + floating arcane sigil plane
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(spec.radius * 1.05, spec.boss ? 0.042 : 0.026, 8, 44), trimMat);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(spec.radius * 1.28, spec.boss ? 0.032 : 0.018, 8, 44), ringMat);
    ring2.rotation.x = Math.PI / 2.2;

    const sigilPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(spec.radius * 2.5, spec.radius * 2.5),
      new THREE.MeshBasicMaterial({
        map: sigilTex, transparent: true, opacity: 0.42,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false,
      }),
    );
    sigilPlane.position.z = -0.15;

    const satGroup = new THREE.Group();
    const satCount = spec.boss ? 6 : 3;
    for (let s = 0; s < satCount; s += 1) {
      const sa = (s / satCount) * Math.PI * 2;
      const sat = new THREE.Mesh(new THREE.OctahedronGeometry(spec.radius * 0.13, 0), trimMat);
      sat.position.set(Math.cos(sa) * spec.radius * 1.24, Math.sin(sa) * spec.radius * 0.34, Math.sin(sa) * spec.radius * 1.24);
      satGroup.add(sat);
    }
    group.add(ring1, ring2, sigilPlane, satGroup);

    // Crisp floating HP bar above target
    const barW = spec.radius * 1.75;
    const barBg = new THREE.Mesh(
      new THREE.PlaneGeometry(barW + 0.08, 0.105),
      new THREE.MeshBasicMaterial({ color: 0x050918, transparent: true, opacity: 0.90, side: THREE.DoubleSide }),
    );
    barBg.position.set(0, spec.radius * 1.56, 0);
    const barFill = new THREE.Mesh(
      new THREE.PlaneGeometry(barW, 0.070),
      new THREE.MeshBasicMaterial({ color: spec.wire, side: THREE.DoubleSide }),
    );
    barFill.position.set(0, spec.radius * 1.56, 0.014);
    group.add(barBg, barFill);

    return {
      group, core, coreMat, coreGlow, shield, shieldMat, armorGroup,
      ring1, ring2, sigilPlane, satGroup, barFill, barWidth: barW,
      baseGlowScale: spec.radius * (spec.boss ? 2.8 : 2.15),
    };
  }

  function spawnStage(stageNum) {
    clearStageObjects();
    currentStage = Math.max(1, Math.min(3, Number(stageNum) || 1));
    const cfg = STAGE_CONFIGS[currentStage];
    cfg.targets.forEach((spec, idx) => {
      const built = buildConstructMesh(spec);
      built.group.position.set(spec.x, spec.y, spec.z);
      targetsGroup.add(built.group);
      activeTargets.push({
        id: idx,
        ...built,
        baseX: spec.x, baseY: spec.y, baseZ: spec.z,
        hp: spec.hp, maxHp: spec.hp, radius: spec.radius,
        speed: spec.speed, amp: spec.amp, phase: idx * 2.1,
        fires: Boolean(spec.fires), boss: Boolean(spec.boss),
        color: spec.color, glow: spec.glow, flash: 0, charge: 0,
      });
    });
    fireCooldown = 2.6;
    callbacks.onStageSpawn?.({
      stage: currentStage, title: cfg.title, hint: cfg.hint,
      remaining: activeTargets.length, total: activeTargets.length,
    });
  }

  function spawnEnemyOrb(origin) {
    const orbGroup = new THREE.Group();
    const innerCore = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.14, 1),
      new THREE.MeshBasicMaterial({ color: 0xffe4e8 }),
    );
    const outerFlame = makeGlowSprite('#ff2244', 0.92, 0.95);
    const dangerRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.024, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xff5a2a, transparent: true, opacity: 0.90, blending: THREE.AdditiveBlending }),
    );
    orbGroup.add(innerCore, outerFlame, dangerRing);
    orbGroup.position.copy(origin);
    const targetPos = camera.position.clone().add(new THREE.Vector3(0, -0.04, 0));
    const dir = targetPos.sub(origin).normalize();
    orbGroup.userData = { velocity: dir.multiplyScalar(4.3), life: 3.6, radius: 0.34, dangerRing };
    scene.add(orbGroup);
    enemyOrbs.push(orbGroup);
  }

  function spawnFrostBeamVfx(startWorld, endWorld) {
    const dir = endWorld.clone().sub(startWorld);
    const len = Math.max(0.5, dir.length());
    const mid = startWorld.clone().add(endWorld).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());

    const group = new THREE.Group();
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.98, blending: THREE.AdditiveBlending });
    const outerMat = new THREE.MeshBasicMaterial({ color: 0x3ae4ff, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending });
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.056, len, 8), coreMat);
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, len, 12), outerMat);
    core.position.copy(mid); core.quaternion.copy(quat);
    outer.position.copy(mid); outer.quaternion.copy(quat);
    group.add(core, outer);

    const impactGlow = makeGlowSprite('#4ce8ff', 1.9, 0.95);
    impactGlow.position.copy(endWorld);
    group.add(impactGlow);

    const rings = [];
    for (let r = 0; r < 4; r += 1) {
      const t = 0.18 + r * 0.24;
      const rMat = new THREE.MeshBasicMaterial({ color: 0x9cf4ff, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22 + r * 0.08, 0.026, 8, 28), rMat);
      ring.position.copy(startWorld).lerp(endWorld, t);
      ring.quaternion.copy(quat);
      ring.rotateX(Math.PI / 2);
      group.add(ring);
      rings.push(ring);
    }
    scene.add(group);
    transientVfx.push({ group, life: 0.56, maxLife: 0.56, kind: 'frost', rings });
    spawnParticles(endWorld, 0x72ebff, '#4ce8ff', 32, 4.2);
  }

  function buildLightningSegments(a, b, colorHex, radius, jitter) {
    const segGroup = new THREE.Group();
    const steps = 10;
    const pts = [a.clone()];
    for (let i = 1; i < steps; i += 1) {
      const t = i / steps;
      const p = a.clone().lerp(b, t);
      const spread = jitter * Math.sin(t * Math.PI);
      p.x += (Math.random() - 0.5) * spread;
      p.y += (Math.random() - 0.5) * spread;
      p.z += (Math.random() - 0.5) * spread * 0.5;
      pts.push(p);
    }
    pts.push(b.clone());
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.98, blending: THREE.AdditiveBlending });
    for (let i = 0; i < pts.length - 1; i += 1) {
      const d = pts[i + 1].clone().sub(pts[i]);
      const l = Math.max(0.02, d.length());
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, l, 5), mat);
      seg.position.copy(pts[i]).add(pts[i + 1]).multiplyScalar(0.5);
      seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      segGroup.add(seg);
    }
    return segGroup;
  }

  function spawnStormLightningVfx(startWorld, endWorld) {
    const group = new THREE.Group();
    group.add(buildLightningSegments(startWorld, endWorld, 0xffffff, 0.036, 0.80));
    group.add(buildLightningSegments(startWorld, endWorld, 0xb77cff, 0.068, 1.15));
    const mid = startWorld.clone().lerp(endWorld, 0.52);
    const branch1 = endWorld.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.1, (Math.random() - 0.5) * 1.5, 0));
    const branch2 = endWorld.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.1, (Math.random() - 0.5) * 1.5, 0));
    group.add(buildLightningSegments(mid, branch1, 0x5ceeff, 0.026, 0.72));
    group.add(buildLightningSegments(mid, branch2, 0xd8a8ff, 0.022, 0.65));
    const flash = makeGlowSprite('#b478ff', 2.2, 0.95);
    flash.position.copy(endWorld);
    group.add(flash);
    scene.add(group);
    transientVfx.push({ group, life: 0.52, maxLife: 0.52, kind: 'storm' });
    spawnParticles(endWorld, 0xc89eff, '#b478ff', 30, 4.6);
  }

  function spawnSolarShockwaveVfx(centerWorld) {
    const group = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending });
    const ring2Mat = new THREE.MeshBasicMaterial({ color: 0xff6220, transparent: true, opacity: 0.84, blending: THREE.AdditiveBlending });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.072, 10, 36), ringMat);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.048, 8, 32), ring2Mat);
    ring2.rotation.x = Math.PI / 2.6;
    const flash = makeGlowSprite('#ff8a2b', 2.6, 0.98);
    group.position.copy(centerWorld);
    group.add(ring, ring2, flash);
    scene.add(group);
    transientVfx.push({ group, life: 0.64, maxLife: 0.64, kind: 'solar', ring, ring2, flash });
    spawnParticles(centerWorld, 0xffaa33, '#ff8a2b', 40, 5.2);
  }

  function cast(type = 0) {
    if (paused) return;
    const spell = ['bolt', 'frost', 'storm', 'solar'][type] || 'bolt';
    const spec = SPELL_PALETTE[spell] || SPELL_PALETTE.bolt;

    const startWorld = new THREE.Vector3(0.54, -0.34, -1.42).applyMatrix4(camera.matrixWorld);
    const aimDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    const aimPoint = lockedTarget
      ? lockedTarget.group.position.clone()
      : camera.position.clone().addScaledVector(aimDir, 10.5);

    const mesh = new THREE.Group();
    if (spell === 'frost') {
      const lance = new THREE.Mesh(
        new THREE.ConeGeometry(0.14, 1.15, 6),
        new THREE.MeshBasicMaterial({ color: 0xdaf9ff, blending: THREE.AdditiveBlending }),
      );
      lance.rotation.x = -Math.PI / 2;
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.25, 0.032, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0x38d9ff, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending }),
      );
      mesh.add(lance, halo, makeGlowSprite('#4ce8ff', 1.15, 0.95));
      spawnFrostBeamVfx(startWorld, aimPoint);
    } else if (spell === 'storm') {
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.22, 0),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
      );
      const aura = new THREE.Mesh(
        new THREE.TorusGeometry(0.34, 0.038, 6, 20),
        new THREE.MeshBasicMaterial({ color: 0xb478ff, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending }),
      );
      const aura2 = new THREE.Mesh(
        new THREE.TorusGeometry(0.34, 0.026, 6, 20),
        new THREE.MeshBasicMaterial({ color: 0x5aefff, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending }),
      );
      aura2.rotation.x = Math.PI / 2;
      mesh.add(core, aura, aura2, makeGlowSprite('#b478ff', 1.35, 0.95));
      spawnStormLightningVfx(startWorld, aimPoint);
    } else if (spell === 'solar') {
      const sunCore = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.28, 1),
        new THREE.MeshBasicMaterial({ color: 0xfff8d6 }),
      );
      const flareRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.50, 0.044, 8, 28),
        new THREE.MeshBasicMaterial({ color: 0xffb833, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending }),
      );
      mesh.add(sunCore, flareRing, makeGlowSprite('#ff8a2b', 1.75, 0.98));
      spawnSolarShockwaveVfx(startWorld);
    } else {
      // Upgraded Arcane Plasma Spear (glowing needle + additive halo + muzzle flash)
      const spear = new THREE.Mesh(
        new THREE.ConeGeometry(0.055, 0.72, 6),
        new THREE.MeshBasicMaterial({ color: 0xfff8dc, blending: THREE.AdditiveBlending }),
      );
      spear.rotation.x = -Math.PI / 2;
      const sheath = new THREE.Mesh(
        new THREE.CylinderGeometry(0.015, 0.068, 0.65, 6),
        new THREE.MeshBasicMaterial({ color: 0xff9d3b, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending }),
      );
      sheath.rotation.x = Math.PI / 2;
      sheath.position.z = 0.24;
      mesh.add(spear, sheath, makeGlowSprite('#ffaa44', 0.68, 0.92));
    }

    const velocity = aimPoint.clone().sub(startWorld).normalize().multiplyScalar(spec.speed);
    mesh.position.copy(startWorld);
    mesh.lookAt(aimPoint);
    mesh.userData = {
      velocity, life: 1.45, spell, damage: spec.damage,
      radius: spec.radius + 0.08, color: spec.color, glow: spec.glow,
    };
    scene.add(mesh);
    projectiles.push(mesh);
    spawnParticles(startWorld, spec.emissive, spec.glow, spell === 'bolt' ? 8 : 22, spell === 'bolt' ? 2.0 : 3.4);
    crystalCoreMat.emissive.setHex(spec.emissive);
    glowCyanMat.color.setHex(spec.color);
    gauntletGlow.material.map = getGlowTexture(spec.glow);
    muzzleLight.color.setHex(spec.color);
    muzzleLight.intensity = spell === 'bolt' ? 4.8 : 10.5;
    recoil = spell === 'bolt' ? 0.85 : 1.38;
  }

  function setLookDelta(dx, dy) {
    if (paused) return;
    const ndx = Number(dx || 0);
    const ndy = Number(dy || 0);
    lookYaw = Math.max(-0.46, Math.min(0.46, lookYaw - ndx * 0.0020));
    lookPitch = Math.max(-0.28, Math.min(0.28, lookPitch - ndy * 0.0018));
    swayX = Math.max(-0.11, Math.min(0.11, swayX + ndx * 0.0006));
    swayY = Math.max(-0.08, Math.min(0.08, swayY + ndy * 0.0006));
  }

  function setStrafe(dir) { strafeInput = paused ? 0 : Math.max(-1, Math.min(1, Number(dir || 0))); }
  function setPaused(value) { paused = Boolean(value); if (paused) strafeInput = 0; }
  function reset() { paused = false; lookYaw = 0; lookPitch = 0; cameraX = 0; spawnStage(1); }

  function resize() {
    const bounds = root.getBoundingClientRect();
    renderer.setSize(bounds.width, bounds.height, false);
    camera.aspect = bounds.width / Math.max(bounds.height, 1);
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();
  spawnStage(1);

  let last = performance.now();
  function frame(now = performance.now()) {
    const dt = paused ? 0 : Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    simTime += dt;
    const tSec = simTime;

    if (!paused) {
      cameraX = Math.max(-1.6, Math.min(1.6, cameraX + strafeInput * dt * 2.7));
      const shakeX = hitShake > 0.01 ? (Math.random() - 0.5) * hitShake * 0.16 : 0;
      const shakeY = hitShake > 0.01 ? (Math.random() - 0.5) * hitShake * 0.16 : 0;
      hitShake *= 0.86;
      camera.position.set(cameraX + shakeX, 0.08 + shakeY, 2.8);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(lookPitch, lookYaw, -strafeInput * 0.032);
      camera.updateMatrixWorld();

      const breathing = Math.sin(tSec * 2.1) * 0.008;
      swayX *= 0.90; swayY *= 0.90; recoil *= 0.82;
      gauntlet.position.set(swayX, swayY + breathing - recoil * 0.025, recoil * 0.085);
      crystalCore.rotation.y += dt * 2.4;
      crystalCore.rotation.x += dt * 1.1;
      crystalHalo.rotation.z -= dt * 2.2;
      crystalHalo2.rotation.y += dt * 2.8;
      rails.position.y = breathing * 0.4;

      const camPos = camera.position;
      const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      lockedTarget = null;
      let bestAngle = 0.17;

      for (const target of activeTargets) {
        target.group.position.x = target.baseX + Math.sin(tSec * target.speed + target.phase) * target.amp;
        target.group.position.y = target.baseY + Math.cos(tSec * (target.speed * 0.8) + target.phase) * 0.22;
        target.core.rotation.y += dt * 1.5;
        target.armorGroup.rotation.y -= dt * (target.boss ? 0.65 : 1.05);
        target.ring1.rotation.z += dt * 1.9;
        target.ring1.rotation.x += dt * 0.6;
        target.ring2.rotation.y -= dt * 1.6;
        target.sigilPlane.rotation.z -= dt * 0.85;
        target.satGroup.rotation.y += dt * 2.2;

        // Hit shield ripple & core flash
        if (target.flash > 0) {
          target.flash = Math.max(0, target.flash - dt * 4.5);
          target.coreMat.emissive.setHex(target.flash > 0.12 ? 0xffffff : target.color);
          target.shieldMat.opacity = 0.14 + target.flash * 0.55;
          target.shield.scale.setScalar(1.0 + target.flash * 0.14);
          target.core.scale.setScalar(1.0 + target.flash * 0.18);
        } else {
          const chargeBoost = target.charge > 0 ? target.charge * 0.45 : 0;
          target.shieldMat.opacity = 0.14 + Math.sin(tSec * 3.0 + target.phase) * 0.04;
          target.coreGlow.scale.setScalar(target.baseGlowScale * (1.0 + Math.sin(tSec * 4.2 + target.phase) * 0.08 + chargeBoost));
        }
        if (target.charge > 0) {
          target.charge = Math.max(0, target.charge - dt * 1.8);
          target.coreMat.emissive.setHex(target.charge > 0.2 ? 0xff2244 : target.color);
        }

        const toTarget = target.group.position.clone().sub(camPos);
        const dist = toTarget.length();
        const angle = Math.acos(Math.max(-1, Math.min(1, toTarget.normalize().dot(camDir))));
        const angularRadius = Math.atan2(target.radius * 1.25, dist);
        if (angle < Math.max(bestAngle, angularRadius)) {
          bestAngle = angle;
          lockedTarget = target;
        }
      }

      if (lockedTarget) {
        reticleMat.color.setHex(0xff5240);
        reticleOuter.rotation.z += dt * 3.8;
        reticle.scale.setScalar(0.84);
      } else {
        reticleMat.color.setHex(0xb9f2ff);
        reticleOuter.rotation.z += dt * 0.6;
        reticle.scale.setScalar(1.0 + Math.sin(tSec * 3.0) * 0.03);
      }

      const firingTargets = activeTargets.filter((t) => t.fires);
      if (firingTargets.length > 0) {
        fireCooldown -= dt;
        if (fireCooldown <= 0) {
          const shooter = firingTargets[Math.floor(Math.random() * firingTargets.length)];
          shooter.charge = 1.0;
          spawnEnemyOrb(shooter.group.position);
          fireCooldown = shooter.boss ? 2.0 : 3.0;
        }
      }

      const stageCfg = STAGE_CONFIGS[currentStage];
      for (let i = projectiles.length - 1; i >= 0; i -= 1) {
        const proj = projectiles[i];
        proj.position.addScaledVector(proj.userData.velocity, dt);
        proj.userData.life -= dt;
        if (proj.userData.spell === 'storm') proj.rotation.z += dt * 15;
        // Luminous energy ribbon trail behind every player shot
        if (Math.random() < (proj.userData.spell === 'bolt' ? 0.55 : 0.92)) {
          spawnTrailDot(proj.position, proj.userData.glow, proj.userData.spell === 'bolt' ? 0.24 : 0.44, 0.16);
        }
        let consumed = false;

        for (let j = enemyOrbs.length - 1; j >= 0; j -= 1) {
          const orb = enemyOrbs[j];
          if (proj.position.distanceTo(orb.position) <= proj.userData.radius + orb.userData.radius + 0.16) {
            spawnParticles(orb.position, 0xff8844, '#ff6622', 20, 3.0);
            scene.remove(orb); enemyOrbs.splice(j, 1); consumed = true;
            callbacks.onTargetHit?.({ spell: proj.userData.spell, destroyed: true, stageCleared: false, intercepted: true });
            break;
          }
        }

        if (!consumed) {
          for (let j = activeTargets.length - 1; j >= 0; j -= 1) {
            const t = activeTargets[j];
            if (proj.position.distanceTo(t.group.position) <= t.radius + proj.userData.radius + 0.18) {
              const weaknessMult = proj.userData.spell === stageCfg.weakness ? 2 : 1;
              const dmg = proj.userData.damage * weaknessMult;
              t.hp = Math.max(0, t.hp - dmg);
              t.flash = 1.0;
              const frac = t.hp / t.maxHp;
              t.barFill.scale.x = Math.max(0.001, frac);
              t.barFill.position.x = -(1 - frac) * t.barWidth * 0.5;
              spawnParticles(proj.position, proj.userData.color, proj.userData.glow, t.hp <= 0 ? 38 : 14, t.hp <= 0 ? 4.4 : 2.4);
              let destroyed = false; let stageCleared = false;
              if (t.hp <= 0) {
                destroyed = true;
                spawnSolarShockwaveVfx(t.group.position);
                targetsGroup.remove(t.group);
                activeTargets.splice(j, 1);
                if (activeTargets.length === 0) stageCleared = true;
              }
              callbacks.onTargetHit?.({
                spell: proj.userData.spell, destroyed, stageCleared,
                remaining: activeTargets.length, total: stageCfg.targets.length,
              });
              if (stageCleared && currentStage < 3) {
                window.setTimeout(() => spawnStage(currentStage + 1), 700);
              }
              consumed = true; break;
            }
          }
        }

        if (consumed && proj.userData.spell === 'solar') {
          spawnSolarShockwaveVfx(proj.position);
        }
        if (consumed || proj.userData.life <= 0) {
          scene.remove(proj);
          proj.traverse((child) => { child.material?.dispose?.(); });
          projectiles.splice(i, 1);
        }
      }

      for (let i = enemyOrbs.length - 1; i >= 0; i -= 1) {
        const orb = enemyOrbs[i];
        orb.position.addScaledVector(orb.userData.velocity, dt);
        orb.userData.dangerRing.rotation.z += dt * 7.5;
        orb.userData.dangerRing.rotation.x += dt * 4.2;
        orb.userData.life -= dt;
        if (Math.random() < 0.72) {
          spawnTrailDot(orb.position, '#ff2a48', 0.46, 0.22);
        }
        if (orb.position.distanceTo(camera.position) < 0.72) {
          hitShake = 1.0;
          spawnParticles(orb.position, 0xff2244, '#ff2244', 24, 3.0);
          scene.remove(orb); enemyOrbs.splice(i, 1);
          callbacks.onPlayerHit?.(12);
          continue;
        }
        if (orb.userData.life <= 0 || orb.position.z > camera.position.z + 1.2) {
          scene.remove(orb); enemyOrbs.splice(i, 1);
        }
      }

      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i];
        p.position.addScaledVector(p.userData.velocity, dt);
        p.userData.life -= dt;
        const frac = Math.max(0, p.userData.life / p.userData.maxLife);
        p.material.opacity = frac;
        if (p.userData.shrink) {
          const s = p.userData.baseScale * (0.25 + frac * 0.75);
          p.scale.set(s, s, 1);
        }
        if (p.userData.life <= 0) {
          scene.remove(p); p.material.dispose(); particles.splice(i, 1);
        }
      }

      muzzleLight.intensity *= 0.84;

      for (let i = transientVfx.length - 1; i >= 0; i -= 1) {
        const fx = transientVfx[i];
        fx.life -= dt;
        const frac = Math.max(0, fx.life / fx.maxLife);
        if (fx.kind === 'frost') {
          fx.rings.forEach((ring, idx) => {
            ring.scale.setScalar(1.0 + (1.0 - frac) * (2.8 + idx * 0.55));
            ring.rotation.z += dt * 5.2;
          });
        } else if (fx.kind === 'solar') {
          fx.ring.scale.setScalar(1.0 + (1.0 - frac) * 5.2);
          fx.ring2.scale.setScalar(1.0 + (1.0 - frac) * 4.0);
          fx.ring2.rotation.z += dt * 4.5;
          fx.flash.scale.setScalar(1.2 + frac * 2.2);
        } else if (fx.kind === 'storm') {
          fx.group.rotation.z += (Math.random() - 0.5) * 0.045;
        }
        fx.group.traverse((child) => {
          if (child.material && 'opacity' in child.material) {
            child.material.opacity = frac * 0.95;
          }
        });
        if (fx.life <= 0) {
          scene.remove(fx.group);
          fx.group.traverse((child) => { child.material?.dispose?.(); });
          transientVfx.splice(i, 1);
        }
      }
    }

    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return { enabled: true, cast, setLookDelta, setStrafe, setStage: spawnStage, setPaused, reset, renderer };
}
