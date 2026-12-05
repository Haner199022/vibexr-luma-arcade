// Zero-GC Instanced VFX System for AEGIS PULSE XR
// - Instanced metallic sparks & polyhedral mech shatter debris (1 Draw Call)
// - Instanced kinetic light-blade bolts + bright inner cores (2 Draw Calls)
// - Instanced vertical shockwave & AEGIS NOVA pulse rings (1 Draw Call)
// - Dynamic laser prediction sightlines from incoming bolts to shield plane (1 Draw Call)
// - Bullet-time responsive ambient corridor motes (1 Draw Call)

import { OST_PALETTE, SHIELD_Z } from "./config.js";

export function createVFXSystem(THREE, arenaRoot, ostMode = false) {
  const vfxGroup = new THREE.Group();
  vfxGroup.name = "aegis-vfx-system";
  vfxGroup.userData.noCollider = true;
  vfxGroup.userData.noHighlight = true;
  arenaRoot.add(vfxGroup);

  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _c = new THREE.Color();
  const _dir = new THREE.Vector3();
  const _zAxis = new THREE.Vector3(0, 0, 1);
  const _rotAxis = new THREE.Vector3(0.4, 0.85, 0.3).normalize();
  const _zero = new THREE.Vector3(0, 0, 0);

  // 1. Instanced Sparks & Polyhedral Shatter Shards (MAX 340, 1 Draw Call)
  const MAX_PARTICLES = 340;
  const pGeo = new THREE.OctahedronGeometry(0.013, 0);
  const pMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: ostMode ? 0.96 : 0.90,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
  pMesh.name = "vfx-shards";
  pMesh.frustumCulled = false;
  pMesh.userData.noCollider = true;
  pMesh.userData.noHighlight = true;
  vfxGroup.add(pMesh);

  const particles = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    age: 0, life: 0.6,
    size: 1.0,
    stretch: 1.0,
    drag: 1.6,
    r: 1, g: 1, b: 1,
  }));
  let pCursor = 0;

  _m.compose(_p.set(0, -99, 0), _q.identity(), _zero);
  for (let i = 0; i < MAX_PARTICLES; i++) {
    pMesh.setMatrixAt(i, _m);
    pMesh.setColorAt(i, _c.setRGB(1, 1, 1));
  }
  pMesh.instanceMatrix.needsUpdate = true;
  if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;

  // 2. Instanced Light-Blade Bolts (sleek razor-sharp outer plasma + white-hot core, 2 Draw Calls)
  const MAX_BOLTS = 48;
  const boltOuterGeo = new THREE.CylinderGeometry(0.011, 0.021, 0.24, 6, 1);
  boltOuterGeo.rotateX(Math.PI * 0.5);
  const boltOuterMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const boltOuterMesh = new THREE.InstancedMesh(boltOuterGeo, boltOuterMat, MAX_BOLTS);
  boltOuterMesh.name = "vfx-bolts-outer";
  boltOuterMesh.frustumCulled = false;
  boltOuterMesh.userData.noCollider = true;
  boltOuterMesh.userData.noHighlight = true;
  vfxGroup.add(boltOuterMesh);

  const boltCoreGeo = new THREE.CylinderGeometry(0.005, 0.009, 0.20, 6, 1);
  boltCoreGeo.rotateX(Math.PI * 0.5);
  const boltCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfff8e6,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const boltCoreMesh = new THREE.InstancedMesh(boltCoreGeo, boltCoreMat, MAX_BOLTS);
  boltCoreMesh.name = "vfx-bolts-core";
  boltCoreMesh.frustumCulled = false;
  boltCoreMesh.userData.noCollider = true;
  boltCoreMesh.userData.noHighlight = true;
  vfxGroup.add(boltCoreMesh);

  for (let i = 0; i < MAX_BOLTS; i++) {
    boltOuterMesh.setMatrixAt(i, _m);
    boltOuterMesh.setColorAt(i, _c.setRGB(1, 0.3, 0.1));
    boltCoreMesh.setMatrixAt(i, _m);
  }
  boltOuterMesh.instanceMatrix.needsUpdate = true;
  boltCoreMesh.instanceMatrix.needsUpdate = true;
  if (boltOuterMesh.instanceColor) boltOuterMesh.instanceColor.needsUpdate = true;

  // 3. Instanced Shockwave Rings facing along Z axis (Parry / Shatter / AEGIS NOVA, 1 Draw Call)
  const MAX_RINGS = 28;
  const ringGeo = new THREE.RingGeometry(0.87, 1.0, 36);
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
    x: 0, y: 0, z: 0,
    age: 0, life: 0.45,
    startR: 0.08,
    maxR: 0.65,
    r: 1, g: 1, b: 1,
  }));
  for (let i = 0; i < MAX_RINGS; i++) {
    ringMesh.setMatrixAt(i, _m);
    ringMesh.setColorAt(i, _c.setRGB(1, 1, 1));
  }
  ringMesh.instanceMatrix.needsUpdate = true;
  if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;

  // 4. Incoming Trajectory Laser Prediction Lines + Sniper Charge Lock Beams (1 Draw Call!)
  const MAX_LINES = 64;
  const linePos = new Float32Array(MAX_LINES * 2 * 3);
  const lineCol = new Float32Array(MAX_LINES * 2 * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute("position", new THREE.BufferAttribute(linePos, 3));
  lineGeo.setAttribute("color", new THREE.BufferAttribute(lineCol, 3));
  lineGeo.setDrawRange(0, 0);
  const lineMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: ostMode ? 0.78 : 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const lineMesh = new THREE.LineSegments(lineGeo, lineMat);
  lineMesh.name = "vfx-prediction-lines";
  lineMesh.frustumCulled = false;
  lineMesh.userData.noCollider = true;
  lineMesh.userData.noHighlight = true;
  vfxGroup.add(lineMesh);

  // 5. Ambient Bullet-Time Corridor Dust Motes (visually freeze when timeScale drops to 0.22x!)
  const MAX_MOTES = 32;
  const moteGeo = new THREE.OctahedronGeometry(0.015, 0);
  const moteMat = new THREE.MeshBasicMaterial({
    color: OST_PALETTE.cyan,
    transparent: true,
    opacity: ostMode ? 0.72 : 0.52,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const moteMesh = new THREE.InstancedMesh(moteGeo, moteMat, MAX_MOTES);
  moteMesh.name = "vfx-corridor-motes";
  moteMesh.frustumCulled = false;
  moteMesh.userData.noCollider = true;
  moteMesh.userData.noHighlight = true;
  vfxGroup.add(moteMesh);

  const motes = Array.from({ length: MAX_MOTES }, (_, i) => {
    const a = (i / MAX_MOTES) * Math.PI * 2;
    const rad = 0.55 + (i % 6) * 0.22;
    return {
      x: Math.cos(a) * rad * 1.25,
      y: Math.sin(a) * rad * 0.78,
      z: -1.1 - ((i * 0.37) % 4.1),
      speed: 0.45 + (i % 5) * 0.18,
      phase: i * 1.13,
    };
  });

  function spawnBurst(x, y, z, colorHex, count = 18, speed = 2.4, size = 1.0, stretch = 1.8) {
    _c.setHex(colorHex);
    for (let k = 0; k < count; k++) {
      const p = particles[pCursor];
      pCursor = (pCursor + 1) % MAX_PARTICLES;
      const th = Math.random() * Math.PI * 2;
      const ph = (Math.random() - 0.5) * Math.PI;
      const spd = speed * (0.4 + Math.random() * 0.85);
      p.active = true;
      p.x = x; p.y = y; p.z = z;
      p.vx = Math.cos(th) * Math.cos(ph) * spd;
      p.vy = Math.sin(ph) * spd;
      p.vz = Math.sin(th) * Math.cos(ph) * spd;
      p.age = 0;
      p.life = 0.28 + Math.random() * 0.44;
      p.size = size * (0.55 + Math.random() * 0.85);
      p.stretch = stretch;
      p.drag = 1.8 + Math.random() * 1.4;
      p.r = _c.r; p.g = _c.g; p.b = _c.b;
    }
  }

  function spawnShockwave(x, y, z, colorHex, maxR = 0.7, life = 0.38, startR = 0.08) {
    const slot = rings.find((r) => !r.active) || rings[0];
    _c.setHex(colorHex);
    slot.active = true;
    slot.x = x; slot.y = y; slot.z = z;
    slot.age = 0;
    slot.life = life;
    slot.startR = startR;
    slot.maxR = maxR;
    slot.r = _c.r; slot.g = _c.g; slot.b = _c.b;
  }

  function syncBoltsAndLines(bolts, enemies, t) {
    let bIdx = 0;
    let lIdx = 0;

    for (const b of bolts) {
      if (!b.alive || bIdx >= MAX_BOLTS) continue;
      _p.set(b.x, b.y, b.z);
      _dir.set(b.vx, b.vy, b.vz);
      const spd = _dir.length();
      if (spd > 1e-4) {
        _dir.divideScalar(spd);
        _q.setFromUnitVectors(_zAxis, _dir);
      } else {
        _q.identity();
      }
      // Depth-aware length clamping so bolts near the shield never poke close to the viewer camera lens!
      const depthClamp = THREE.MathUtils.clamp((-b.z - 0.32) / 0.72, 0.42, 1.0);
      const lenScale = (b.reflected ? 1.45 : (b.sniper ? 1.55 : 1.05)) * depthClamp;
      const radScale = (b.reflected ? 1.25 : (b.sniper ? 0.92 : 1.0)) * (0.68 + 0.32 * depthClamp);
      _s.set(radScale, radScale, lenScale);
      _m.compose(_p, _q, _s);
      boltOuterMesh.setMatrixAt(bIdx, _m);
      boltCoreMesh.setMatrixAt(bIdx, _m);

      _c.setHex(b.reflected ? OST_PALETTE.parryGold : b.color);
      boltOuterMesh.setColorAt(bIdx, _c);
      bIdx++;

      // Draw crisp trajectory prediction line to shield plane for incoming enemy bolts!
      if (!b.reflected && b.vz > 0.05 && b.z < SHIELD_Z - 0.03 && lIdx < MAX_LINES) {
        const dtHit = (SHIELD_Z - b.z) / b.vz;
        const px = b.x + b.vx * dtHit;
        const py = b.y + b.vy * dtHit;
        const o = lIdx * 6;
        linePos[o] = b.x; linePos[o + 1] = b.y; linePos[o + 2] = b.z;
        linePos[o + 3] = px; linePos[o + 4] = py; linePos[o + 5] = SHIELD_Z;

        _c.setHex(b.sniper ? OST_PALETTE.violet : OST_PALETTE.crimson);
        lineCol[o] = _c.r; lineCol[o + 1] = _c.g; lineCol[o + 2] = _c.b;
        lineCol[o + 3] = _c.r * 0.45; lineCol[o + 4] = _c.g * 0.45; lineCol[o + 5] = _c.b * 0.45;
        lIdx++;
      }
    }

    // Hide unused bolt slots
    _m.compose(_p.set(0, -99, 0), _q.identity(), _zero);
    for (let i = bIdx; i < MAX_BOLTS; i++) {
      boltOuterMesh.setMatrixAt(i, _m);
      boltCoreMesh.setMatrixAt(i, _m);
    }
    boltOuterMesh.instanceMatrix.needsUpdate = true;
    boltCoreMesh.instanceMatrix.needsUpdate = true;
    if (boltOuterMesh.instanceColor) boltOuterMesh.instanceColor.needsUpdate = true;

    // Also render charging telegraph lock-on lasers for enemies currently charging a shot!
    for (const e of enemies) {
      if (!e.alive || !e.charging || lIdx >= MAX_LINES) continue;
      const o = lIdx * 6;
      const flicker = 0.55 + 0.45 * Math.sin(t * 28.0 + e.id);
      linePos[o] = e.x; linePos[o + 1] = e.y; linePos[o + 2] = e.z + 0.16;
      linePos[o + 3] = e.aimX; linePos[o + 4] = e.aimY; linePos[o + 5] = SHIELD_Z;
      _c.setHex(e.type === "sniper" ? OST_PALETTE.violet : OST_PALETTE.molten);
      lineCol[o] = _c.r * flicker; lineCol[o + 1] = _c.g * flicker; lineCol[o + 2] = _c.b * flicker;
      lineCol[o + 3] = _c.r * 0.30 * flicker; lineCol[o + 4] = _c.g * 0.30 * flicker; lineCol[o + 5] = _c.b * 0.30 * flicker;
      lIdx++;
    }

    lineGeo.setDrawRange(0, lIdx * 2);
    lineGeo.attributes.position.needsUpdate = true;
    lineGeo.attributes.color.needsUpdate = true;
  }

  function update(realDt, simDt, t) {
    // 1. Update particles (blend realDt + simDt so sparks stay juicy yet dilate in slow-mo!)
    const pDt = realDt * 0.35 + simDt * 0.65;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i];
      if (!p.active) continue;
      p.age += pDt;
      if (p.age >= p.life) {
        p.active = false;
        _m.compose(_p.set(0, -99, 0), _q.identity(), _zero);
        pMesh.setMatrixAt(i, _m);
        continue;
      }
      const k = 1.0 - p.age / p.life;
      const damp = Math.exp(-p.drag * pDt);
      p.vx *= damp;
      p.vy *= damp;
      p.vz *= damp;
      p.x += p.vx * pDt;
      p.y += p.vy * pDt;
      p.z += p.vz * pDt;

      const sc = p.size * k;
      _p.set(p.x, p.y, p.z);
      _q.setFromAxisAngle(_rotAxis, p.age * 11.0 + i);
      _s.set(sc, sc, sc * p.stretch);
      _m.compose(_p, _q, _s);
      pMesh.setMatrixAt(i, _m);
      _c.setRGB(p.r * k, p.g * k, p.b * k);
      pMesh.setColorAt(i, _c);
    }
    pMesh.instanceMatrix.needsUpdate = true;
    if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;

    // 2. Update shockwave rings
    const rDt = realDt * 0.55 + simDt * 0.45;
    for (let i = 0; i < MAX_RINGS; i++) {
      const rg = rings[i];
      if (!rg.active) continue;
      rg.age += rDt;
      if (rg.age >= rg.life) {
        rg.active = false;
        _m.compose(_p.set(0, -99, 0), _q.identity(), _zero);
        ringMesh.setMatrixAt(i, _m);
        continue;
      }
      const u = rg.age / rg.life;
      const rad = rg.startR + (rg.maxR - rg.startR) * (1.0 - Math.pow(1.0 - u, 2.4));
      const fade = Math.pow(1.0 - u, 1.3);
      _p.set(rg.x, rg.y, rg.z);
      _q.identity();
      _s.set(rad, rad, 1);
      _m.compose(_p, _q, _s);
      ringMesh.setMatrixAt(i, _m);
      _c.setRGB(rg.r * fade, rg.g * fade, rg.b * fade);
      ringMesh.setColorAt(i, _c);
    }
    ringMesh.instanceMatrix.needsUpdate = true;
    if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;

    // 3. Update corridor motes (strictly driven by simDt so Bullet-Time visually suspends space dust!)
    for (let i = 0; i < MAX_MOTES; i++) {
      const mt = motes[i];
      mt.z += mt.speed * simDt;
      if (mt.z > -0.65) mt.z = -5.1;
      const pulse = 0.65 + 0.35 * Math.sin(t * 2.2 + mt.phase);
      _p.set(mt.x, mt.y + Math.sin(t * 0.9 + mt.phase) * 0.04, mt.z);
      _q.setFromAxisAngle(_rotAxis, t * 1.2 + mt.phase);
      _s.setScalar(pulse);
      _m.compose(_p, _q, _s);
      moteMesh.setMatrixAt(i, _m);
    }
    moteMesh.instanceMatrix.needsUpdate = true;
  }

  return {
    group: vfxGroup,
    spawnBurst,
    spawnShockwave,
    syncBoltsAndLines,
    update,
  };
}
