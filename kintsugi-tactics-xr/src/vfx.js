// Zero-GC InstancedMesh VFX System (Porcelain/Obsidian Shards, 24K Gold Sparks, Laser Bolts, Diegetic HP Arcs)
// Strictly ZERO PointsMaterial (avoids white square blobs); all local orientation uses quaternion.setFromUnitVectors!

export function createVFXSystem(THREE, parentGroup, ostMode = false) {
  const vfxGroup = new THREE.Group();
  vfxGroup.name = "kintsugi-vfx-system";
  vfxGroup.userData.noCollider = true;
  vfxGroup.userData.noHighlight = true;
  parentGroup.add(vfxGroup);

  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _c = new THREE.Color();
  const _zero = new THREE.Vector3(0, 0, 0);
  const _dir = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);
  const _zAxis = new THREE.Vector3(0, 0, 1);

  // 1. Instanced Shard & Spark Pool (360 particles in 1 draw call!)
  const MAX_PARTICLES = 360;
  const pGeo = new THREE.OctahedronGeometry(0.14, 0);
  const pMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: ostMode ? 0.96 : 0.90,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
  pMesh.name = "vfx-shards-particles";
  pMesh.frustumCulled = false;
  pMesh.userData.noCollider = true;
  pMesh.userData.noHighlight = true;
  vfxGroup.add(pMesh);

  const particles = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    age: 0, life: 1,
    size: 1, gravity: 8.0,
    r: 1, g: 1, b: 1,
  }));
  let pCursor = 0;

  _m.compose(_p.set(0, -999, 0), _q.identity(), _zero);
  for (let i = 0; i < MAX_PARTICLES; i++) {
    pMesh.setMatrixAt(i, _m);
    pMesh.setColorAt(i, _c.setRGB(1, 1, 1));
  }
  pMesh.instanceMatrix.needsUpdate = true;
  if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;

  // 2. Instanced Projectiles (24K Laser Arrows & Obsidian Mortar Shells, 1 draw call!)
  const MAX_PROJ = 24;
  const projGeo = new THREE.CylinderGeometry(0.055, 0.13, 1.15, 6);
  projGeo.rotateX(Math.PI * 0.5); // align length along local +Z
  const projMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.96,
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
    t: 0, dur: 0.25, arc: 0, size: 1,
    r: 1, g: 0.8, b: 0.3,
    onImpact: null,
  }));
  for (let i = 0; i < MAX_PROJ; i++) {
    projMesh.setMatrixAt(i, _m);
    projMesh.setColorAt(i, _c.setRGB(1, 1, 1));
  }
  projMesh.instanceMatrix.needsUpdate = true;
  if (projMesh.instanceColor) projMesh.instanceColor.needsUpdate = true;

  // 3. Instanced Shockwave Rings (1 draw call for 24 rings!)
  const MAX_RINGS = 24;
  const ringGeo = new THREE.RingGeometry(0.66, 1.0, 28);
  ringGeo.rotateX(-Math.PI * 0.5);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.92,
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
    age: 0, life: 0.42, maxR: 2.4,
    r: 1, g: 0.78, b: 0.25,
  }));
  for (let i = 0; i < MAX_RINGS; i++) {
    ringMesh.setMatrixAt(i, _m);
    ringMesh.setColorAt(i, _c.setRGB(1, 1, 1));
  }
  ringMesh.instanceMatrix.needsUpdate = true;
  if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;

  // 4. Diegetic Base HP Arc Segments (1 draw call for up to 48 glowing curved segments around unit bases!)
  // Replaces cluttered floating text HP bars with museum-grade glowing segmented rings around each pedestal!
  const MAX_HP_SEGS = 48;
  const segSpan = (Math.PI * 2) / 4 - 0.26; // crisp 68-degree arc segments with clear gaps
  const hpSegGeo = new THREE.RingGeometry(0.84, 0.98, 10, 1, -segSpan * 0.5, segSpan);
  hpSegGeo.rotateX(-Math.PI * 0.5);
  const hpSegMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: ostMode ? 0.96 : 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const hpSegMesh = new THREE.InstancedMesh(hpSegGeo, hpSegMat, MAX_HP_SEGS);
  hpSegMesh.name = "vfx-diegetic-hp-arcs";
  hpSegMesh.frustumCulled = false;
  hpSegMesh.userData.noCollider = true;
  hpSegMesh.userData.noHighlight = true;
  vfxGroup.add(hpSegMesh);

  for (let i = 0; i < MAX_HP_SEGS; i++) {
    hpSegMesh.setMatrixAt(i, _m);
    hpSegMesh.setColorAt(i, _c.setRGB(1, 1, 1));
  }
  hpSegMesh.instanceMatrix.needsUpdate = true;
  if (hpSegMesh.instanceColor) hpSegMesh.instanceColor.needsUpdate = true;

  // 5. Ambient 24K Gold Dust Motes drifting peacefully around the suspended basalt diorama (1 draw call)
  const MAX_DUST = 28;
  const dustGeo = new THREE.OctahedronGeometry(0.085, 0);
  const dustMat = new THREE.MeshBasicMaterial({
    color: 0xffd978,
    transparent: true,
    opacity: ostMode ? 0.82 : 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, MAX_DUST);
  dustMesh.name = "vfx-gold-dust";
  dustMesh.frustumCulled = false;
  dustMesh.userData.noCollider = true;
  dustMesh.userData.noHighlight = true;
  vfxGroup.add(dustMesh);

  const dustSeeds = Array.from({ length: MAX_DUST }, (_, i) => ({
    ang: (i / MAX_DUST) * Math.PI * 2,
    rad: 6.4 + (i % 6) * 0.85,
    baseY: -0.6 + (i % 5) * 0.72,
    speed: 0.12 + (i % 4) * 0.04,
    phase: i * 1.43,
  }));

  function spawnBurst(x, y, z, colorHex, count = 16, speed = 4.6, size = 1.0, gravity = 9.0) {
    _c.setHex(colorHex);
    for (let k = 0; k < count; k++) {
      const p = particles[pCursor];
      pCursor = (pCursor + 1) % MAX_PARTICLES;
      const th = Math.random() * Math.PI * 2;
      const el = 0.25 + Math.random() * 0.95;
      const spd = speed * (0.45 + Math.random() * 0.8);
      p.active = true;
      p.x = x; p.y = y; p.z = z;
      p.vx = Math.cos(th) * spd;
      p.vy = el * spd;
      p.vz = Math.sin(th) * spd;
      p.age = 0;
      p.life = 0.34 + Math.random() * 0.42;
      p.size = size * (0.65 + Math.random() * 0.7);
      p.gravity = gravity;
      p.r = _c.r; p.g = _c.g; p.b = _c.b;
    }
  }

  function spawnShockwave(x, y, z, colorHex, maxR = 2.6, life = 0.44) {
    const slot = rings.find((r) => !r.active) || rings[0];
    _c.setHex(colorHex);
    slot.active = true;
    slot.x = x; slot.y = y; slot.z = z;
    slot.age = 0; slot.life = life; slot.maxR = maxR;
    slot.r = _c.r; slot.g = _c.g; slot.b = _c.b;
  }

  function spawnProjectile({ sx, sy, sz, tx, ty, tz, dur = 0.22, arc = 0.0, colorHex = 0xffd84d, size = 1.0, onImpact = null }) {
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

  /**
   * Renders glowing diegetic pedestal HP arc segments around every living unit (1-4 segments per unit).
   */
  function updateUnitHealthArcs(unitVisuals, t) {
    let idx = 0;
    for (const uv of unitVisuals) {
      if (!uv.unit.alive || !uv.group.visible) continue;
      const u = uv.unit;
      const maxSegs = Math.min(4, Math.max(1, u.maxHp));
      const stepAng = (Math.PI * 2) / maxSegs;
      const basePos = uv.group.position;
      const isPlayer = u.team === "player";
      const pulse = 0.88 + 0.12 * Math.sin(t * 3.8 + idx);

      for (let k = 0; k < maxSegs && idx < MAX_HP_SEGS; k++) {
        const filled = k < u.hp;
        const ang = k * stepAng + (isPlayer ? Math.PI * 0.25 : 0.0);
        _p.set(basePos.x, Math.max(0.055, basePos.y + 0.055), basePos.z);
        _q.setFromAxisAngle(_up, ang);
        const sc = maxSegs === 2 ? 1.05 : maxSegs === 3 ? 1.0 : 0.96;
        _s.set(sc, 1, sc);
        _m.compose(_p, _q, _s);
        hpSegMesh.setMatrixAt(idx, _m);

        if (filled) {
          if (isPlayer) {
            if (u.acted) _c.setRGB(0.45 * pulse, 0.56 * pulse, 0.52 * pulse);
            else _c.setRGB(0.32 * pulse, 0.96 * pulse, 0.82 * pulse); // Crisp Kintsugi celadon-gold
          } else {
            _c.setRGB(1.0 * pulse, 0.26 * pulse, 0.24 * pulse); // Crisp obsidian crimson
          }
        } else {
          // Faint depleted slot so total max HP remains legible diegetically
          _c.setRGB(0.14, 0.14, 0.16);
        }
        hpSegMesh.setColorAt(idx, _c);
        idx++;
      }
    }

    for (let i = idx; i < MAX_HP_SEGS; i++) {
      _m.compose(_p.set(0, -999, 0), _q.identity(), _zero);
      hpSegMesh.setMatrixAt(i, _m);
    }
    hpSegMesh.instanceMatrix.needsUpdate = true;
    if (hpSegMesh.instanceColor) hpSegMesh.instanceColor.needsUpdate = true;
  }

  function update(dt, t) {
    // 1. Update shards & sparks
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _m.compose(_p.set(0, -999, 0), _q.identity(), _zero);
        pMesh.setMatrixAt(i, _m);
        continue;
      }
      const k = 1.0 - p.age / p.life;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y = Math.max(-0.25, p.y + p.vy * dt);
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

    // 2. Update laser bolts & artillery mortars (strictly local quaternion.setFromUnitVectors!)
    for (let i = 0; i < MAX_PROJ; i++) {
      const pr = projectiles[i];
      if (!pr.active) continue;
      pr.t += dt / pr.dur;
      if (pr.t >= 1.0) {
        pr.active = false;
        _m.compose(_p.set(0, -999, 0), _q.identity(), _zero);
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
        _q.setFromUnitVectors(_zAxis, _dir);
      } else {
        _q.identity();
      }
      pr.x = nx; pr.y = ny; pr.z = nz;
      _p.set(nx, ny, nz);
      _s.set(pr.size, pr.size, pr.size * 1.5);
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
        _m.compose(_p.set(0, -999, 0), _q.identity(), _zero);
        ringMesh.setMatrixAt(i, _m);
        continue;
      }
      const u = rg.age / rg.life;
      const rad = 0.28 + (rg.maxR - 0.28) * (1.0 - Math.pow(1.0 - u, 2.3));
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

    // 4. Update floating 24K gold dust motes
    for (let i = 0; i < MAX_DUST; i++) {
      const a = dustSeeds[i];
      const ang = a.ang + t * a.speed;
      const y = a.baseY + Math.sin(t * 1.2 + a.phase) * 0.42;
      const sc = 0.65 + 0.40 * Math.sin(t * 2.2 + a.phase);
      _p.set(Math.cos(ang) * a.rad, y, Math.sin(ang) * a.rad);
      _q.setFromAxisAngle(_up, t * 1.6 + a.phase);
      _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      dustMesh.setMatrixAt(i, _m);
    }
    dustMesh.instanceMatrix.needsUpdate = true;
  }

  return {
    group: vfxGroup,
    spawnBurst,
    spawnShockwave,
    spawnProjectile,
    updateUnitHealthArcs,
    update,
  };
}
