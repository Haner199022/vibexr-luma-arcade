// Zero-GC InstancedMesh VFX Pool (strictly ZERO PointsMaterial!)
// Renders gold foil sparks, multiplier shockwave rings, energy combo arcs & ambient alchemy motes in <= 4 draw calls.

export function createVFXSystem(THREE, parentGroup, ostMode = false) {
  const vfxGroup = new THREE.Group();
  vfxGroup.name = "alchemy-vfx-system";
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

  // 1. Instanced Gold Foil / Emerald Spark Pool (1 Draw Call, 240 particles)
  const MAX_SPARKS = 240;
  const sparkGeo = new THREE.OctahedronGeometry(0.055, 0);
  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: ostMode ? 0.96 : 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
  sparkMesh.name = "vfx-sparks";
  sparkMesh.frustumCulled = false;
  sparkMesh.userData.noCollider = true;
  sparkMesh.userData.noHighlight = true;
  vfxGroup.add(sparkMesh);

  const sparks = Array.from({ length: MAX_SPARKS }, () => ({
    active: false,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    age: 0, life: 0.6,
    size: 1, gravity: 3.2,
    r: 1, g: 0.85, b: 0.3,
  }));
  let cursor = 0;

  _m.compose(_p.set(0, -99, 0), _q.identity(), _zero);
  for (let i = 0; i < MAX_SPARKS; i++) {
    sparkMesh.setMatrixAt(i, _m);
    sparkMesh.setColorAt(i, _c.setRGB(1, 1, 1));
  }
  sparkMesh.instanceMatrix.needsUpdate = true;
  if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

  // 2. Instanced Shockwave / Bell Acoustic Ripple Rings (1 Draw Call, 18 rings)
  const MAX_RINGS = 18;
  const ringGeo = new THREE.RingGeometry(0.76, 1.0, 28);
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
  ringMesh.name = "vfx-rings";
  ringMesh.frustumCulled = false;
  ringMesh.userData.noCollider = true;
  ringMesh.userData.noHighlight = true;
  vfxGroup.add(ringMesh);

  const rings = Array.from({ length: MAX_RINGS }, () => ({
    active: false,
    x: 0, y: 0.08, z: 0,
    age: 0, life: 0.45, maxR: 1.4,
    r: 1, g: 0.8, b: 0.3,
  }));
  for (let i = 0; i < MAX_RINGS; i++) {
    ringMesh.setMatrixAt(i, _m);
    ringMesh.setColorAt(i, _c.setRGB(1, 1, 1));
  }
  ringMesh.instanceMatrix.needsUpdate = true;
  if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;

  // 3. Instanced Ambient Drifting Alchemy Gold Motes around table (1 Draw Call, 24 motes)
  const MAX_MOTES = 24;
  const moteGeo = new THREE.OctahedronGeometry(0.028, 0);
  const moteMat = new THREE.MeshBasicMaterial({
    color: 0xffd770,
    transparent: true,
    opacity: ostMode ? 0.84 : 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const moteMesh = new THREE.InstancedMesh(moteGeo, moteMat, MAX_MOTES);
  moteMesh.name = "vfx-alchemy-motes";
  moteMesh.frustumCulled = false;
  moteMesh.userData.noCollider = true;
  moteMesh.userData.noHighlight = true;
  vfxGroup.add(moteMesh);

  const motes = Array.from({ length: MAX_MOTES }, (_, i) => ({
    ang: (i / MAX_MOTES) * Math.PI * 2,
    rx: 2.3 + (i % 5) * 0.25,
    rz: 1.4 + (i % 4) * 0.22,
    baseY: 0.35 + (i % 5) * 0.32,
    spd: 0.16 + (i % 4) * 0.05,
    phase: i * 1.13,
  }));

  function spawnBurst(x, y, z, colorHex = 0xffd166, count = 16, speed = 1.9, size = 1.0, gravity = 3.2) {
    _c.setHex(colorHex);
    for (let k = 0; k < count; k++) {
      const s = sparks[cursor];
      cursor = (cursor + 1) % MAX_SPARKS;
      const th = Math.random() * Math.PI * 2;
      const el = 0.25 + Math.random() * 0.95;
      const sp = speed * (0.45 + Math.random() * 0.75);
      s.active = true;
      s.x = x; s.y = y; s.z = z;
      s.vx = Math.cos(th) * sp;
      s.vy = el * sp;
      s.vz = Math.sin(th) * sp;
      s.age = 0;
      s.life = 0.38 + Math.random() * 0.42;
      s.size = size * (0.65 + Math.random() * 0.75);
      s.gravity = gravity;
      s.r = _c.r; s.g = _c.g; s.b = _c.b;
    }
  }

  function spawnRing(x, y, z, colorHex = 0xffd166, maxR = 1.35, life = 0.45) {
    const r = rings.find((item) => !item.active) || rings[0];
    _c.setHex(colorHex);
    r.active = true;
    r.x = x; r.y = y; r.z = z;
    r.age = 0; r.life = life; r.maxR = maxR;
    r.r = _c.r; r.g = _c.g; r.b = _c.b;
  }

  function update(dt, t) {
    // Update sparks
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = sparks[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        _m.compose(_p.set(0, -99, 0), _q.identity(), _zero);
        sparkMesh.setMatrixAt(i, _m);
        continue;
      }
      const k = 1.0 - s.age / s.life;
      s.vy -= s.gravity * dt;
      s.x += s.vx * dt;
      s.y = Math.max(0.02, s.y + s.vy * dt);
      s.z += s.vz * dt;
      const sc = s.size * k;
      _p.set(s.x, s.y, s.z);
      _q.setFromAxisAngle(_up, s.age * 9.0 + i);
      _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      sparkMesh.setMatrixAt(i, _m);
      _c.setRGB(s.r * k, s.g * k, s.b * k);
      sparkMesh.setColorAt(i, _c);
    }
    sparkMesh.instanceMatrix.needsUpdate = true;
    if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;

    // Update shockwave rings
    for (let i = 0; i < MAX_RINGS; i++) {
      const r = rings[i];
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.life) {
        r.active = false;
        _m.compose(_p.set(0, -99, 0), _q.identity(), _zero);
        ringMesh.setMatrixAt(i, _m);
        continue;
      }
      const u = r.age / r.life;
      const rad = 0.14 + (r.maxR - 0.14) * (1.0 - Math.pow(1.0 - u, 2.3));
      const fade = 1.0 - u;
      _p.set(r.x, r.y, r.z);
      _q.identity();
      _s.set(rad, 1, rad);
      _m.compose(_p, _q, _s);
      ringMesh.setMatrixAt(i, _m);
      _c.setRGB(r.r * fade, r.g * fade, r.b * fade);
      ringMesh.setColorAt(i, _c);
    }
    ringMesh.instanceMatrix.needsUpdate = true;
    if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;

    // Update drifting alchemy motes
    for (let i = 0; i < MAX_MOTES; i++) {
      const a = motes[i];
      const ang = a.ang + t * a.spd;
      const y = a.baseY + Math.sin(t * 1.5 + a.phase) * 0.22;
      const sc = 0.65 + 0.45 * Math.sin(t * 2.8 + a.phase);
      _p.set(Math.cos(ang) * a.rx, y, Math.sin(ang) * a.rz);
      _q.setFromAxisAngle(_up, t * 2.0 + a.phase);
      _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      moteMesh.setMatrixAt(i, _m);
    }
    moteMesh.instanceMatrix.needsUpdate = true;
  }

  return { group: vfxGroup, spawnBurst, spawnRing, update };
}
