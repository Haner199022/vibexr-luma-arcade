// Single-DrawCall Instanced Gold-Leaf & Candle-Ember Particle System (OST Optimized)
// Bursts shimmering Song gold-leaf flakes when each pop-up landscape unfolds,
// and fills the lantern box with drifting gilded snow during the Xuanhe Grand Finale!

const MAX_FLAKES = 140;

export function createGoldLeafVFX(THREE, stageLogical, ostMode = false) {
  // Tiny diamond gold-leaf flake geometry (2 tris per flake -> 280 tris total, 1 draw call!)
  const geo = new THREE.PlaneGeometry(0.055, 0.055);
  geo.rotateZ(Math.PI * 0.25);

  const mat = new THREE.MeshBasicMaterial({
    color: 0xffd76e,
    transparent: true,
    opacity: ostMode ? 0.92 : 0.86,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, MAX_FLAKES);
  mesh.name = "gold-leaf-particles";
  mesh.frustumCulled = false;
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;
  stageLogical.add(mesh);

  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();

  // Pool of particles
  const pool = [];
  for (let i = 0; i < MAX_FLAKES; i++) {
    pool.push({
      active: false,
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      vrx: 0,
      vry: 0,
      life: 0,
      maxLife: 1,
      scale: 0,
      ambient: false,
    });
    dummy.position.set(0, -100, 0);
    dummy.scale.setScalar(0.0001);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, colorTmp.setHex(0xffd76e));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  // Seed 26 subtle ambient candle motes inside the lantern box from frame 1
  for (let i = 0; i < 26; i++) {
    const p = pool[i];
    p.active = true;
    p.ambient = true;
    p.x = (Math.random() - 0.5) * 3.2;
    p.y = 0.65 + Math.random() * 2.05;
    p.z = (Math.random() - 0.5) * 2.2;
    p.vx = (Math.random() - 0.5) * 0.08;
    p.vy = 0.08 + Math.random() * 0.14;
    p.vz = (Math.random() - 0.5) * 0.06;
    p.rx = Math.random() * Math.PI;
    p.ry = Math.random() * Math.PI;
    p.vrx = (Math.random() - 0.5) * 2.5;
    p.vry = (Math.random() - 0.5) * 2.5;
    p.life = Math.random() * 4.0;
    p.maxLife = 4.0 + Math.random() * 2.0;
    p.scale = 0.55 + Math.random() * 0.55;
  }

  let cursor = 26;

  function spawnBurst(cx, cy, cz, count = 34, hexColor = 0xffd76e) {
    for (let k = 0; k < count; k++) {
      const idx = 26 + ((cursor - 26 + k) % (MAX_FLAKES - 26));
      const p = pool[idx];
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.35 + Math.random() * 0.95;
      p.active = true;
      p.ambient = false;
      p.x = cx + (Math.random() - 0.5) * 1.45;
      p.y = cy + Math.random() * 0.45;
      p.z = cz + (Math.random() - 0.5) * 0.35;
      p.vx = Math.cos(ang) * spd * 0.72;
      p.vy = 0.65 + Math.random() * 1.15;
      p.vz = Math.sin(ang) * spd * 0.38;
      p.rx = Math.random() * Math.PI;
      p.ry = Math.random() * Math.PI;
      p.rz = Math.random() * Math.PI;
      p.vrx = (Math.random() - 0.5) * 7.0;
      p.vry = (Math.random() - 0.5) * 7.0;
      p.life = 0;
      p.maxLife = 1.6 + Math.random() * 1.5;
      p.scale = 0.85 + Math.random() * 0.95;
      mesh.setColorAt(idx, colorTmp.setHex(Math.random() > 0.25 ? hexColor : 0x56f0d0));
    }
    cursor = 26 + ((cursor - 26 + count) % (MAX_FLAKES - 26));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  let finaleAccum = 0;

  function update(dt, t, isFinale = false) {
    if (isFinale) {
      finaleAccum += dt;
      if (finaleAccum > 0.28) {
        finaleAccum = 0;
        spawnBurst((Math.random() - 0.5) * 2.4, 0.72, (Math.random() - 0.5) * 1.7, 7, 0xffd76e);
      }
    }

    for (let i = 0; i < MAX_FLAKES; i++) {
      const p = pool[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.ambient) {
        p.x += (p.vx + Math.sin(t * 0.9 + i) * 0.04) * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rx += p.vrx * dt;
        p.ry += p.vry * dt;
        if (p.y > 2.75) {
          p.y = 0.56;
          p.x = (Math.random() - 0.5) * 3.1;
          p.z = (Math.random() - 0.5) * 2.1;
        }
        const twinkle = 0.55 + 0.45 * Math.sin(t * 2.6 + i * 1.7);
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.rx, p.ry, p.rz);
        dummy.scale.setScalar(p.scale * twinkle * (isFinale ? 1.35 : 0.88));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      } else {
        if (p.life >= p.maxLife) {
          p.active = false;
          dummy.position.set(0, -100, 0);
          dummy.scale.setScalar(0.0001);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          continue;
        }
        const u = p.life / p.maxLife;
        p.vy -= 0.34 * dt; // Gentle buoyant paper-gold float
        p.vx *= 1 - Math.min(0.9, dt * 0.8);
        p.x += (p.vx + Math.sin(t * 3.0 + i) * 0.12) * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rx += p.vrx * dt;
        p.ry += p.vry * dt;
        const env = Math.sin(Math.min(1, u) * Math.PI);
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.rx, p.ry, p.rz);
        dummy.scale.setScalar(Math.max(0.001, p.scale * env));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  return { mesh, spawnBurst, update };
}
