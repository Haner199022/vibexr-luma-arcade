// Zero-GC Instanced Particle & Luminous Shockwave Pool (Only 3 Draw Calls total!)
// Handles colorful pigment droplets, shockwave rings, and INK FEVER light-cascade waterfall particles.

export function createPinballVFX(THREE, parentGroup, ostMode = false) {
  const vfxGroup = new THREE.Group();
  vfxGroup.name = "pinball-vfx";
  vfxGroup.userData.noCollider = true;
  vfxGroup.userData.noHighlight = true;
  parentGroup.add(vfxGroup);

  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _c = new THREE.Color();
  const _zero = new THREE.Vector3(0, 0, 0);
  const _up = new THREE.Vector3(0, 1, 0);

  // 1. Instanced Luminous Pigment Droplet / Light-Cascade Pool (1 Draw Call for 260 particles)
  const MAX_P = 260;
  const pGeo = new THREE.OctahedronGeometry(0.045, 0);
  const pMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: ostMode ? 0.96 : 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_P);
  pMesh.name = "vfx-ink-sparks";
  pMesh.frustumCulled = false;
  pMesh.userData.noCollider = true;
  pMesh.userData.noHighlight = true;
  vfxGroup.add(pMesh);

  const particles = Array.from({ length: MAX_P }, () => ({
    active: false,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    age: 0, life: 0.6,
    size: 1,
    gravY: 2.2,
    r: 1, g: 1, b: 1,
  }));
  let pCursor = 0;

  // 2. Instanced Shockwave Ring Pool (1 Draw Call for 20 rings)
  const MAX_R = 20;
  const rGeo = new THREE.RingGeometry(0.70, 1.0, 28);
  rGeo.rotateX(-Math.PI * 0.5);
  const rMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: ostMode ? 0.94 : 0.84,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const rMesh = new THREE.InstancedMesh(rGeo, rMat, MAX_R);
  rMesh.name = "vfx-shockwaves";
  rMesh.frustumCulled = false;
  rMesh.userData.noCollider = true;
  rMesh.userData.noHighlight = true;
  vfxGroup.add(rMesh);

  const rings = Array.from({ length: MAX_R }, () => ({
    active: false,
    x: 0, y: 0.08, z: 0,
    age: 0, life: 0.42,
    maxR: 0.85,
    r: 1, g: 1, b: 1,
  }));

  // 3. Ambient Floating Gallery Dust / Luminous Glaze Motes (1 Draw Call for 24 motes)
  const MAX_A = 24;
  const aGeo = new THREE.OctahedronGeometry(0.024, 0);
  const aMat = new THREE.MeshBasicMaterial({
    color: 0xffdf88,
    transparent: true,
    opacity: ostMode ? 0.85 : 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const aMesh = new THREE.InstancedMesh(aGeo, aMat, MAX_A);
  aMesh.name = "vfx-ambient-motes";
  aMesh.frustumCulled = false;
  aMesh.userData.noCollider = true;
  aMesh.userData.noHighlight = true;
  vfxGroup.add(aMesh);

  const ambSeeds = Array.from({ length: MAX_A }, (_, i) => ({
    x: -2.1 + (i % 6) * 0.84,
    z: -2.4 + Math.floor(i / 6) * 1.55,
    baseY: 0.42 + (i % 4) * 0.22,
    phase: i * 1.17,
    speed: 0.85 + (i % 3) * 0.35,
  }));

  _m.compose(_p.set(0, -999, 0), _q.identity(), _zero);
  for (let i = 0; i < MAX_P; i++) {
    pMesh.setMatrixAt(i, _m);
    pMesh.setColorAt(i, _c.setRGB(1, 1, 1));
  }
  for (let i = 0; i < MAX_R; i++) {
    rMesh.setMatrixAt(i, _m);
    rMesh.setColorAt(i, _c.setRGB(1, 1, 1));
  }
  pMesh.instanceMatrix.needsUpdate = true;
  if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;
  rMesh.instanceMatrix.needsUpdate = true;
  if (rMesh.instanceColor) rMesh.instanceColor.needsUpdate = true;

  function spawnBurst(x, z, colorHex, count = 14, speed = 2.2, size = 1.0) {
    _c.setHex(colorHex);
    for (let k = 0; k < count; k++) {
      const p = particles[pCursor];
      pCursor = (pCursor + 1) % MAX_P;
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.45 + Math.random() * 0.8);
      p.active = true;
      p.x = x;
      p.y = 0.16;
      p.z = z;
      p.vx = Math.cos(ang) * spd;
      p.vy = 1.1 + Math.random() * 1.9;
      p.vz = Math.sin(ang) * spd;
      p.age = 0;
      p.life = 0.34 + Math.random() * 0.36;
      p.size = size * (0.65 + Math.random() * 0.75);
      p.gravY = 3.8;
      p.r = _c.r;
      p.g = _c.g;
      p.b = _c.b;
    }
  }

  function spawnFeverCascade(colorsHex) {
    for (let i = 0; i < 6; i++) {
      const hex = colorsHex[i % colorsHex.length];
      _c.setHex(hex);
      const p = particles[pCursor];
      pCursor = (pCursor + 1) % MAX_P;
      p.active = true;
      p.x = -1.75 + Math.random() * 3.15;
      p.y = 0.38 + Math.random() * 0.45;
      p.z = -2.45 + Math.random() * 0.7;
      p.vx = (Math.random() - 0.5) * 0.65;
      p.vy = 0.45 + Math.random() * 0.6;
      p.vz = 2.4 + Math.random() * 2.2;
      p.age = 0;
      p.life = 0.72 + Math.random() * 0.45;
      p.size = 1.1 + Math.random() * 0.7;
      p.gravY = 1.4;
      p.r = _c.r;
      p.g = _c.g;
      p.b = _c.b;
    }
  }

  function spawnShockwave(x, z, colorHex, maxR = 0.78, life = 0.38) {
    const slot = rings.find((r) => !r.active) || rings[0];
    _c.setHex(colorHex);
    slot.active = true;
    slot.x = x;
    slot.y = 0.08;
    slot.z = z;
    slot.age = 0;
    slot.life = life;
    slot.maxR = maxR;
    slot.r = _c.r;
    slot.g = _c.g;
    slot.b = _c.b;
  }

  function update(dt, t, feverActive = false) {
    if (feverActive && Math.random() < 0.75) {
      spawnFeverCascade([0x1ee3c2, 0xff4d5a, 0xffb833, 0x3da2ff, 0xc06cff]);
    }

    for (let i = 0; i < MAX_P; i++) {
      const p = particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _m.compose(_p.set(0, -999, 0), _q.identity(), _zero);
        pMesh.setMatrixAt(i, _m);
        continue;
      }
      const k = 1 - p.age / p.life;
      p.vy -= p.gravY * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.04, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const sc = p.size * k;
      _p.set(p.x, p.y, p.z);
      _q.setFromAxisAngle(_up, p.age * 9.0 + i);
      _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      pMesh.setMatrixAt(i, _m);
      _c.setRGB(p.r * k, p.g * k, p.b * k);
      pMesh.setColorAt(i, _c);
    }
    pMesh.instanceMatrix.needsUpdate = true;
    if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;

    for (let i = 0; i < MAX_R; i++) {
      const rg = rings[i];
      if (!rg.active) continue;
      rg.age += dt;
      if (rg.age >= rg.life) {
        rg.active = false;
        _m.compose(_p.set(0, -999, 0), _q.identity(), _zero);
        rMesh.setMatrixAt(i, _m);
        continue;
      }
      const u = rg.age / rg.life;
      const rad = 0.16 + (rg.maxR - 0.16) * (1 - Math.pow(1 - u, 2.2));
      const fade = 1 - u;
      _p.set(rg.x, rg.y, rg.z);
      _q.identity();
      _s.set(rad, 1, rad);
      _m.compose(_p, _q, _s);
      rMesh.setMatrixAt(i, _m);
      _c.setRGB(rg.r * fade, rg.g * fade, rg.b * fade);
      rMesh.setColorAt(i, _c);
    }
    rMesh.instanceMatrix.needsUpdate = true;
    if (rMesh.instanceColor) rMesh.instanceColor.needsUpdate = true;

    for (let i = 0; i < MAX_A; i++) {
      const a = ambSeeds[i];
      const y = a.baseY + Math.sin(t * a.speed + a.phase) * 0.14;
      const x = a.x + Math.cos(t * 0.45 + a.phase) * 0.12;
      const sc = (feverActive ? 1.35 : 0.85) * (0.65 + 0.35 * Math.sin(t * 2.4 + a.phase));
      _p.set(x, y, a.z);
      _q.setFromAxisAngle(_up, t * 1.6 + a.phase);
      _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      aMesh.setMatrixAt(i, _m);
    }
    aMesh.instanceMatrix.needsUpdate = true;
  }

  return {
    group: vfxGroup,
    spawnBurst,
    spawnShockwave,
    spawnFeverCascade,
    update,
  };
}
