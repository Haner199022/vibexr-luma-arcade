// Zero-GC Instanced Particle Pool, Luminous Projectiles, Shockwave Rings & Diegetic Health Arcs
// Keeps Draw Calls minimal (<10 total for all VFX) while delivering rich 3A combat impact!

export function createVFXSystem(THREE, parentGroup, ostMode = false) {
  const vfxGroup = new THREE.Group();
  vfxGroup.name = "vfx-system";
  vfxGroup.userData.noCollider = true;
  vfxGroup.userData.noHighlight = true;
  parentGroup.add(vfxGroup);

  // Scratch objects (ZERO per-frame heap allocation)
  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _c = new THREE.Color();
  const _zeroScale = new THREE.Vector3(0, 0, 0);
  const _dir = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);

  // 1. Instanced Spark / Ember / Frost Crystal Particle Pool (1 Draw Call for 320 particles!)
  const MAX_PARTICLES = 320;
  const pGeo = new THREE.OctahedronGeometry(0.18, 0);
  const pMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: ostMode ? 0.96 : 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
  pMesh.name = "vfx-particles";
  pMesh.frustumCulled = false;
  pMesh.userData.noCollider = true;
  pMesh.userData.noHighlight = true;
  vfxGroup.add(pMesh);

  const particles = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    age: 0, life: 1,
    size: 1,
    gravity: 6.0,
    r: 1, g: 1, b: 1,
  }));
  let pCursor = 0;

  // Hide all slots initially
  _m.compose(_p.set(0, -999, 0), _q.identity(), _zeroScale);
  for (let i = 0; i < MAX_PARTICLES; i++) {
    pMesh.setMatrixAt(i, _m);
    pMesh.setColorAt(i, _c.setRGB(1, 1, 1));
  }
  pMesh.instanceMatrix.needsUpdate = true;
  if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;

  // 2. Instanced Luminous Bolts / Shells Pool (1 Draw Call for 48 projectiles!)
  const MAX_PROJ = 48;
  const projGeo = new THREE.CylinderGeometry(0.06, 0.14, 1.05, 6, 1);
  projGeo.rotateX(Math.PI * 0.5); // Align length along +Z so lookAt works cleanly
  const projMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const projMesh = new THREE.InstancedMesh(projGeo, projMat, MAX_PROJ);
  projMesh.name = "vfx-projectiles";
  projMesh.frustumCulled = false;
  projMesh.userData.noCollider = true;
  projMesh.userData.noHighlight = true;
  vfxGroup.add(projMesh);

  const projectiles = Array.from({ length: MAX_PROJ }, () => ({
    active: false,
    x: 0, y: 0, z: 0,
    sx: 0, sy: 0, sz: 0,
    tx: 0, ty: 0, tz: 0,
    t: 0, dur: 0.25, arc: 0,
    size: 1,
    r: 1, g: 0.8, b: 0.3,
    onImpact: null,
  }));
  for (let i = 0; i < MAX_PROJ; i++) {
    projMesh.setMatrixAt(i, _m);
    projMesh.setColorAt(i, _c.setRGB(1, 1, 1));
  }
  projMesh.instanceMatrix.needsUpdate = true;
  if (projMesh.instanceColor) projMesh.instanceColor.needsUpdate = true;

  // 3. Instanced Shockwave / Impact Ring Pool (1 Draw Call for 24 rings!)
  const MAX_RINGS = 24;
  const ringGeo = new THREE.RingGeometry(0.68, 1.0, 28);
  ringGeo.rotateX(-Math.PI * 0.5);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, MAX_RINGS);
  ringMesh.name = "vfx-shockwaves";
  ringMesh.frustumCulled = false;
  ringMesh.userData.noCollider = true;
  ringMesh.userData.noHighlight = true;
  vfxGroup.add(ringMesh);

  const rings = Array.from({ length: MAX_RINGS }, () => ({
    active: false,
    x: 0, y: 0.14, z: 0,
    age: 0, life: 0.45,
    maxR: 2.5,
    r: 1, g: 0.7, b: 0.2,
  }));
  for (let i = 0; i < MAX_RINGS; i++) {
    ringMesh.setMatrixAt(i, _m);
    ringMesh.setColorAt(i, _c.setRGB(1, 1, 1));
  }
  ringMesh.instanceMatrix.needsUpdate = true;
  if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;

  // 4. Instanced Ambient Floating Gold Fireflies around the Cliff (1 Draw Call, 28 specks)
  const MAX_AMBIENT = 28;
  const ambGeo = new THREE.OctahedronGeometry(0.11, 0);
  const ambMat = new THREE.MeshBasicMaterial({
    color: 0xffd770,
    transparent: true,
    opacity: ostMode ? 0.85 : 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ambMesh = new THREE.InstancedMesh(ambGeo, ambMat, MAX_AMBIENT);
  ambMesh.name = "vfx-ambient-fireflies";
  ambMesh.frustumCulled = false;
  ambMesh.userData.noCollider = true;
  ambMesh.userData.noHighlight = true;
  vfxGroup.add(ambMesh);

  const ambSeeds = Array.from({ length: MAX_AMBIENT }, (_, i) => ({
    ang: (i / MAX_AMBIENT) * Math.PI * 2,
    rad: 6.5 + (i % 7) * 1.15,
    baseY: 0.6 + (i % 5) * 0.9,
    speed: 0.14 + (i % 4) * 0.05,
    phase: i * 1.37,
  }));

  // 5. Instanced Enemy Diegetic Health & Ground Halo Rings (2 Draw Calls total for all enemies!)
  const MAX_ENEMY_HUD = 32;
  const hpRingGeo = new THREE.RingGeometry(0.68, 0.92, 20);
  hpRingGeo.rotateX(-Math.PI * 0.5);
  const hpRingMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: ostMode ? 0.92 : 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const enemyHaloMesh = new THREE.InstancedMesh(hpRingGeo, hpRingMat, MAX_ENEMY_HUD);
  enemyHaloMesh.name = "vfx-enemy-halos";
  enemyHaloMesh.frustumCulled = false;
  enemyHaloMesh.userData.noCollider = true;
  enemyHaloMesh.userData.noHighlight = true;
  vfxGroup.add(enemyHaloMesh);
  for (let i = 0; i < MAX_ENEMY_HUD; i++) {
    enemyHaloMesh.setMatrixAt(i, _m);
    enemyHaloMesh.setColorAt(i, _c.setRGB(1, 0.2, 0.3));
  }
  enemyHaloMesh.instanceMatrix.needsUpdate = true;

  function spawnBurst(x, y, z, colorHex, count = 12, speed = 4.5, size = 1.0, gravity = 7.5) {
    _c.setHex(colorHex);
    for (let k = 0; k < count; k++) {
      const p = particles[pCursor];
      pCursor = (pCursor + 1) % MAX_PARTICLES;
      const theta = Math.random() * Math.PI * 2;
      const elev = 0.25 + Math.random() * 0.95;
      const spd = speed * (0.45 + Math.random() * 0.75);
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(theta) * spd;
      p.vy = elev * spd;
      p.vz = Math.sin(theta) * spd;
      p.age = 0;
      p.life = 0.32 + Math.random() * 0.38;
      p.size = size * (0.65 + Math.random() * 0.75);
      p.gravity = gravity;
      p.r = _c.r;
      p.g = _c.g;
      p.b = _c.b;
    }
  }

  function spawnShockwave(x, y, z, colorHex, maxR = 2.6, life = 0.42) {
    const slot = rings.find((r) => !r.active) || rings[0];
    _c.setHex(colorHex);
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.age = 0;
    slot.life = life;
    slot.maxR = maxR;
    slot.r = _c.r;
    slot.g = _c.g;
    slot.b = _c.b;
  }

  function spawnProjectile({ sx, sy, sz, tx, ty, tz, dur = 0.22, arc = 0.4, colorHex = 0xffc857, size = 1.0, onImpact = null }) {
    const slot = projectiles.find((p) => !p.active) || projectiles[0];
    _c.setHex(colorHex);
    slot.active = true;
    slot.sx = sx; slot.sy = sy; slot.sz = sz;
    slot.tx = tx; slot.ty = ty; slot.tz = tz;
    slot.x = sx; slot.y = sy; slot.z = sz;
    slot.t = 0;
    slot.dur = Math.max(0.06, dur);
    slot.arc = arc;
    slot.size = size;
    slot.r = _c.r; slot.g = _c.g; slot.b = _c.b;
    slot.onImpact = onImpact;
  }

  function updateEnemyHalos(enemies, t) {
    const count = Math.min(MAX_ENEMY_HUD, enemies.length);
    for (let i = 0; i < MAX_ENEMY_HUD; i++) {
      if (i < count && enemies[i].alive && enemies[i].mesh) {
        const e = enemies[i];
        const hpRatio = Math.max(0.05, e.hp / e.maxHp);
        const pulse = 1.0 + 0.08 * Math.sin(t * 5.0 + e.id);
        const rad = (e.boss ? 1.75 : 1.05) * e.scale * pulse;
        _p.set(e.x, 0.12, e.z);
        _q.identity();
        _s.set(rad, 1, rad);
        _m.compose(_p, _q, _s);
        enemyHaloMesh.setMatrixAt(i, _m);
        // Color transitions from healthy crimson-orange -> slowed ice-cyan -> near-death bright gold
        if (e.slowTimer > 0) {
          _c.setRGB(0.28, 0.92, 1.0);
        } else {
          _c.setRGB(1.0, 0.18 + (1.0 - hpRatio) * 0.68, 0.28 * hpRatio + 0.12);
        }
        enemyHaloMesh.setColorAt(i, _c);
      } else {
        _m.compose(_p.set(0, -999, 0), _q.identity(), _zeroScale);
        enemyHaloMesh.setMatrixAt(i, _m);
      }
    }
    enemyHaloMesh.instanceMatrix.needsUpdate = true;
    if (enemyHaloMesh.instanceColor) enemyHaloMesh.instanceColor.needsUpdate = true;
  }

  function update(dt, t) {
    // 1. Update particles
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _m.compose(_p.set(0, -999, 0), _q.identity(), _zeroScale);
        pMesh.setMatrixAt(i, _m);
        continue;
      }
      const k = 1.0 - p.age / p.life;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.05, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const sc = p.size * k;
      _p.set(p.x, p.y, p.z);
      _q.setFromAxisAngle(_up, p.age * 8.0 + i);
      _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      pMesh.setMatrixAt(i, _m);
      _c.setRGB(p.r * k, p.g * k, p.b * k);
      pMesh.setColorAt(i, _c);
    }
    pMesh.instanceMatrix.needsUpdate = true;
    if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;

    // 2. Update projectiles
    for (let i = 0; i < MAX_PROJ; i++) {
      const pr = projectiles[i];
      if (!pr.active) continue;
      pr.t += dt / pr.dur;
      if (pr.t >= 1.0) {
        pr.active = false;
        _m.compose(_p.set(0, -999, 0), _q.identity(), _zeroScale);
        projMesh.setMatrixAt(i, _m);
        const cb = pr.onImpact;
        pr.onImpact = null;
        if (cb) cb();
        continue;
      }
      const u = pr.t;
      const nx = pr.sx + (pr.tx - pr.sx) * u;
      const nz = pr.sz + (pr.tz - pr.sz) * u;
      const ny = pr.sy + (pr.ty - pr.sy) * u + Math.sin(u * Math.PI) * pr.arc;
      _dir.set(nx - pr.x, ny - pr.y, nz - pr.z);
      if (_dir.lengthSq() > 1e-6) {
        _dir.normalize();
        _q.setFromUnitVectors(_up.set(0, 0, 1), _dir);
        _up.set(0, 1, 0);
      } else {
        _q.identity();
      }
      pr.x = nx; pr.y = ny; pr.z = nz;
      _p.set(nx, ny, nz);
      _s.set(pr.size, pr.size, pr.size * 1.45);
      _m.compose(_p, _q, _s);
      projMesh.setMatrixAt(i, _m);
      _c.setRGB(pr.r, pr.g, pr.b);
      projMesh.setColorAt(i, _c);
    }
    projMesh.instanceMatrix.needsUpdate = true;
    if (projMesh.instanceColor) projMesh.instanceColor.needsUpdate = true;

    // 3. Update shockwave rings
    for (let i = 0; i < MAX_RINGS; i++) {
      const rg = rings[i];
      if (!rg.active) continue;
      rg.age += dt;
      if (rg.age >= rg.life) {
        rg.active = false;
        _m.compose(_p.set(0, -999, 0), _q.identity(), _zeroScale);
        ringMesh.setMatrixAt(i, _m);
        continue;
      }
      const u = rg.age / rg.life;
      const rad = 0.25 + (rg.maxR - 0.25) * (1.0 - Math.pow(1.0 - u, 2.2));
      const fade = 1.0 - u;
      _p.set(rg.x, rg.y, rg.z);
      _q.identity();
      _s.set(rad, 1, rad);
      _m.compose(_p, _q, _s);
      ringMesh.setMatrixAt(i, _m);
      _c.setRGB(rg.r * fade, rg.g * fade, rg.b * fade);
      ringMesh.setColorAt(i, _c);
    }
    ringMesh.instanceMatrix.needsUpdate = true;
    if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;

    // 4. Update drifting Song golden fireflies
    for (let i = 0; i < MAX_AMBIENT; i++) {
      const a = ambSeeds[i];
      const ang = a.ang + t * a.speed;
      const y = a.baseY + Math.sin(t * 1.4 + a.phase) * 0.45;
      const sc = 0.65 + 0.45 * Math.sin(t * 2.6 + a.phase);
      _p.set(Math.cos(ang) * a.rad, y, Math.sin(ang) * a.rad * 0.72);
      _q.setFromAxisAngle(_up, t * 1.8 + a.phase);
      _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      ambMesh.setMatrixAt(i, _m);
    }
    ambMesh.instanceMatrix.needsUpdate = true;
  }

  return {
    group: vfxGroup,
    spawnBurst,
    spawnShockwave,
    spawnProjectile,
    updateEnemyHalos,
    update,
  };
}
