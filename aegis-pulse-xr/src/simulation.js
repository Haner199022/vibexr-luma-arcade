// AEGIS PULSE XR — Bullet-Time Kinetic Parry Combat Engine
// Implements Superhot-style dynamic time dilation, 60ms hit-stop, physical shield-normal angling,
// precision bolt deflection with target lock-on, AEGIS NOVA wave reversal, and 3-wave campaign.

import {
  ENEMY_DEFS,
  HIT_STOP_SEC,
  NOVA_MAX_CHARGE,
  OST_PALETTE,
  PARRY_RADIUS,
  PERFECT_PARRY_RADIUS,
  PERFECT_SPEED_THRESHOLD,
  PLAYER_MAX_HP,
  SHIELD_LIMIT_X,
  SHIELD_LIMIT_Y,
  SHIELD_Z,
  TIME_MAX,
  TIME_MIN,
  WAVES,
} from "./config.js";
import { enhanceMaterialForOST } from "./ost_materials.js";

export function createSimulation({
  THREE,
  state,
  arenaRoot,
  shieldGroup,
  shieldUniforms,
  templates,
  envMap,
  ostMode,
  vfx,
  audio,
  onStateChange,
}) {
  const enemyLayer = new THREE.Group();
  enemyLayer.name = "aegis-enemies-layer";
  arenaRoot.add(enemyLayer);

  // Runtime mesh maps (rebuilt cleanly on init/hydrateFromState; never stored in persistentState)
  const enemyMeshes = new Map(); // id -> { root, outerRing, innerRing, wings, armorPlates, uniformsList }

  let smoothedSpeed = 0;
  let shieldRecoilZ = 0;
  let hudSyncAccum = 0;

  function setBanner(text, tone = "cyan") {
    state.bannerText = text;
    state.bannerTone = tone;
    onStateChange?.();
  }

  function spawnEnemyMesh(enemy) {
    const def = ENEMY_DEFS[enemy.type];
    const model = templates[def.asset].clone(true);
    model.name = `enemy-${enemy.type}-${enemy.id}`;
    model.scale.setScalar(def.scale);

    const uniformsList = [];
    const rimHex =
      enemy.type === "boss"
        ? OST_PALETTE.gold
        : enemy.type === "sniper"
        ? OST_PALETTE.violet
        : OST_PALETTE.molten;

    model.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        o.material = o.material.clone();
        const u = enhanceMaterialForOST(THREE, o.material, {
          rimColor: rimHex,
          rimStrength: enemy.type === "boss" ? 0.56 : 0.48,
          rimPower: 2.5,
          ostMode,
          envMap,
        });
        if (u) uniformsList.push(u);
      }
    });

    model.position.set(enemy.x, enemy.y, enemy.z);
    enemyLayer.add(model);

    const armorPlates = [
      model.getObjectByName("armor_plate_0") || null,
      model.getObjectByName("armor_plate_1") || null,
      model.getObjectByName("armor_plate_2") || null,
    ];
    // Sync Boss destructible armor plates with remaining HP
    if (enemy.type === "boss") {
      for (let i = 0; i < 3; i++) {
        if (armorPlates[i]) armorPlates[i].visible = i < enemy.hp;
      }
    }

    enemyMeshes.set(enemy.id, {
      root: model,
      outerRing: model.getObjectByName("outer_ring") || null,
      innerRing: model.getObjectByName("inner_ring") || null,
      wings: model.getObjectByName("seraph_wings") || null,
      armorPlates,
      uniformsList,
    });
  }

  function removeEnemyMesh(id) {
    const entry = enemyMeshes.get(id);
    if (!entry) return;
    enemyLayer.remove(entry.root);
    entry.root.traverse((o) => {
      if (o.isMesh && o.material) {
        o.material.dispose?.();
      }
    });
    enemyMeshes.delete(id);
  }

  function clearAllEnemyMeshes() {
    for (const id of Array.from(enemyMeshes.keys())) {
      removeEnemyMesh(id);
    }
  }

  function hydrateFromState() {
    clearAllEnemyMeshes();
    for (const e of state.enemies) {
      if (e.alive) spawnEnemyMesh(e);
    }
    if (shieldGroup) {
      shieldGroup.position.set(state.shieldPos.x, state.shieldPos.y, SHIELD_Z);
    }
    audio?.setWaveTier(state.waveIndex + 1);
  }

  function startWave(waveIdx = state.waveIndex) {
    const clampedIdx = Math.max(0, Math.min(WAVES.length - 1, waveIdx));
    const waveDef = WAVES[clampedIdx];
    clearAllEnemyMeshes();
    state.enemies = [];
    state.bolts = [];
    state.waveIndex = clampedIdx;
    state.phase = "wave";
    state.hitStopTimer = 0;
    state.waveClearTimer = 0;

    waveDef.units.forEach((u, i) => {
      const def = ENEMY_DEFS[u.type];
      const e = {
        id: state.nextEntityId++,
        type: u.type,
        baseX: u.x,
        baseY: u.y,
        baseZ: u.z,
        x: u.x,
        y: u.y,
        z: u.z - 1.2, // Smooth fly-in from star-gate depth
        swayX: u.swayX,
        swayY: u.swayY,
        phase: i * 1.45,
        hp: def.hp,
        maxHp: def.hp,
        alive: true,
        fireTimer: u.initDelay,
        charging: false,
        chargeElapsed: 0,
        aimX: 0,
        aimY: 0,
        hitFlash: 0,
        entryProgress: 0,
      };
      state.enemies.push(e);
      spawnEnemyMesh(e);
    });

    audio?.ensure();
    audio?.setWaveTier(clampedIdx + 1);
    audio?.playWaveStart(clampedIdx + 1);
    vfx.spawnShockwave(0, 0, -2.25, clampedIdx === 2 ? OST_PALETTE.crimson : OST_PALETTE.cyan, 1.85, 0.55, 0.35);
    setBanner(`${waveDef.name} · 静止减速观察，挥盾精准弹反！`, clampedIdx === 2 ? "warn" : "cyan");
  }

  function setShieldTarget(x, y) {
    state.shieldTarget.x = THREE.MathUtils.clamp(x, -SHIELD_LIMIT_X, SHIELD_LIMIT_X);
    state.shieldTarget.y = THREE.MathUtils.clamp(y, -SHIELD_LIMIT_Y, SHIELD_LIMIT_Y);
  }

  function fireEnemyShot(enemy) {
    const def = ENEMY_DEFS[enemy.type];
    const isBoss = enemy.type === "boss";
    const isSniper = enemy.type === "sniper";

    const spawnOne = (ox, oy, tx, ty, speedMul = 1.0) => {
      const sx = enemy.x + ox;
      const sy = enemy.y + oy;
      const sz = enemy.z + 0.24;
      const dx = tx - sx;
      const dy = ty - sy;
      const dz = SHIELD_Z - sz;
      const len = Math.hypot(dx, dy, dz) || 1;
      const spd = def.boltSpeed * speedMul;

      state.bolts.push({
        id: state.nextEntityId++,
        ownerId: enemy.id,
        reflected: false,
        targetEnemyId: null,
        sniper: isSniper,
        color: def.boltColor,
        x: sx, y: sy, z: sz,
        vx: (dx / len) * spd,
        vy: (dy / len) * spd,
        vz: (dz / len) * spd,
        speed: spd,
        age: 0,
        alive: true,
      });
    };

    if (isBoss) {
      // Triple volley from Seraph's 3 shoulder/ventral cannons aimed inside reachable frontal shield zone!
      const spreads = [
        [-0.22, 0.08, THREE.MathUtils.clamp(enemy.aimX - 0.10, -0.18, 0.18), THREE.MathUtils.clamp(enemy.aimY + 0.04, -0.09, 0.09), 0.96],
        [0.00, -0.10, THREE.MathUtils.clamp(enemy.aimX, -0.16, 0.16), THREE.MathUtils.clamp(enemy.aimY - 0.02, -0.09, 0.09), 1.04],
        [0.22, 0.08, THREE.MathUtils.clamp(enemy.aimX + 0.10, -0.18, 0.18), THREE.MathUtils.clamp(enemy.aimY + 0.04, -0.09, 0.09), 0.96],
      ];
      for (const [ox, oy, tx, ty, sm] of spreads) {
        spawnOne(ox, oy, tx, ty, sm);
      }
      vfx.spawnBurst(enemy.x, enemy.y, enemy.z + 0.26, OST_PALETTE.crimson, 14, 1.8, 0.9, 1.4);
    } else {
      spawnOne(0, 0, enemy.aimX, enemy.aimY, 1.0);
      vfx.spawnBurst(enemy.x, enemy.y, enemy.z + 0.22, def.boltColor, 8, 1.4, 0.7, 1.2);
    }
    audio?.playEnemyFire(isSniper || isBoss);
  }

  function findBestReflectTarget(preferredId, bx, by, bz) {
    const alive = state.enemies.filter((e) => e.alive);
    if (alive.length === 0) return null;
    if (preferredId) {
      const orig = alive.find((e) => e.id === preferredId);
      if (orig) return orig;
    }
    // Nearest living mech to shield aim vector
    let best = alive[0];
    let bestScore = Infinity;
    for (const e of alive) {
      const d = Math.hypot(e.x - bx, e.y - by) + Math.abs(e.z - bz) * 0.15;
      if (d < bestScore) {
        bestScore = d;
        best = e;
      }
    }
    return best;
  }

  function deflectBolt(bolt, isPerfect, viaNova = false) {
    const target = findBestReflectTarget(bolt.ownerId, bolt.x, bolt.y, bolt.z);
    const tx = target ? target.x : -bolt.vx * 2.0;
    const ty = target ? target.y : -bolt.vy * 2.0;
    const tz = target ? target.z : -4.2;

    const dx = tx - bolt.x;
    const dy = ty - bolt.y;
    const dz = tz - bolt.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const newSpd = Math.max(5.4, bolt.speed * (viaNova ? 2.3 : 2.1));

    bolt.reflected = true;
    bolt.targetEnemyId = target ? target.id : null;
    bolt.color = OST_PALETTE.parryGold;
    bolt.speed = newSpd;
    bolt.vx = (dx / len) * newSpd;
    bolt.vy = (dy / len) * newSpd;
    bolt.vz = (dz / len) * newSpd;
    // Launch reflected laser blade cleanly from the front outer face of the hex shield
    if (bolt.z > SHIELD_Z - 0.14) {
      bolt.z = SHIELD_Z - 0.14;
    }

    if (!viaNova) {
      // Exact local UV hit position on hex shield face for ripple shader!
      const u = THREE.MathUtils.clamp(0.5 + (bolt.x - state.shieldPos.x) / 0.27, 0.12, 0.88);
      const v = THREE.MathUtils.clamp(0.5 + (bolt.y - state.shieldPos.y) / 0.27, 0.12, 0.88);
      if (shieldUniforms) {
        shieldUniforms.uImpactUV.value.set(u, v);
        shieldUniforms.uImpactAge.value = 0.0;
        shieldUniforms.uImpactStrength.value = isPerfect ? 1.65 : 1.20;
      }

      shieldRecoilZ = isPerfect ? 0.042 : 0.026;
      state.hitStopTimer = HIT_STOP_SEC; // 60ms crisp parry freeze!
      state.parryCount += 1;
      if (isPerfect) state.perfectParryCount += 1;
      state.combo += 1;
      if (state.combo > state.maxCombo) state.maxCombo = state.combo;
      state.novaCharge = Math.min(NOVA_MAX_CHARGE, state.novaCharge + 1);
      state.score += (isPerfect ? 160 : 90) + Math.min(state.combo * 20, 200);

      vfx.spawnBurst(bolt.x, bolt.y, SHIELD_Z - 0.02, isPerfect ? OST_PALETTE.parryGold : OST_PALETTE.parryCyan, isPerfect ? 24 : 16, 1.55, 0.72, 2.0);
      vfx.spawnShockwave(bolt.x, bolt.y, SHIELD_Z - 0.02, isPerfect ? OST_PALETTE.parryGold : OST_PALETTE.parryCyan, isPerfect ? 0.24 : 0.18, 0.30, 0.045);
      audio?.playParry(isPerfect, state.combo);

      const novaReady = state.novaCharge >= NOVA_MAX_CHARGE;
      setBanner(
        novaReady
          ? `⚡ ${isPerfect ? "PERFECT PARRY" : "PARRY"} x${state.combo} · 盾核满能！按 Space 释放 AEGIS NOVA！`
          : `${isPerfect ? "✦ PERFECT PARRY" : "PARRY"} x${state.combo} · 光矢反击锁定！`,
        isPerfect || novaReady ? "gold" : "cyan"
      );
    }
  }

  function damageEnemy(enemy, bolt) {
    const def = ENEMY_DEFS[enemy.type];
    enemy.hp -= 1;
    enemy.hitFlash = 1.0;

    const entry = enemyMeshes.get(enemy.id);
    if (enemy.type === "boss" && entry) {
      // Shatter corresponding floating armor plate visually!
      const plateIdx = Math.max(0, Math.min(2, enemy.hp));
      if (entry.armorPlates[plateIdx]) {
        entry.armorPlates[plateIdx].visible = false;
      }
    }

    if (enemy.hp <= 0) {
      enemy.alive = false;
      state.kills += 1;
      state.score += def.score + state.combo * 30;
      const isBoss = enemy.type === "boss";
      vfx.spawnBurst(enemy.x, enemy.y, enemy.z, isBoss ? OST_PALETTE.gold : OST_PALETTE.parryCyan, isBoss ? 68 : 36, isBoss ? 4.4 : 3.2, isBoss ? 2.4 : 1.9, 1.5);
      vfx.spawnBurst(enemy.x, enemy.y, enemy.z, def.boltColor, isBoss ? 44 : 22, 3.0, 2.1, 1.2);
      vfx.spawnShockwave(enemy.x, enemy.y, enemy.z, isBoss ? OST_PALETTE.gold : OST_PALETTE.parryCyan, isBoss ? 1.85 : 0.95, isBoss ? 0.68 : 0.44, 0.14);
      audio?.playEnemyShatter(isBoss);
      removeEnemyMesh(enemy.id);

      setBanner(
        isBoss ? `★ 终焉炽天使击坠！+${def.score}` : `✦ ${def.label} 晶爆击坠！+${def.score}`,
        "gold"
      );
    } else {
      // Boss armor break feedback
      state.score += 240;
      vfx.spawnBurst(bolt.x, bolt.y, bolt.z, OST_PALETTE.gold, 28, 3.1, 1.15, 1.6);
      vfx.spawnShockwave(enemy.x, enemy.y, enemy.z + 0.18, OST_PALETTE.gold, 1.1, 0.42, 0.12);
      audio?.playEnemyShatter(false);
      setBanner(`✦ 终焉炽天使护甲击碎！剩余护甲 ${enemy.hp}/3`, "gold");
    }
  }

  function triggerAegisNova() {
    if (state.phase !== "wave") return false;
    if (state.novaCharge < NOVA_MAX_CHARGE) {
      setBanner(`盾核充能 ${state.novaCharge}/${NOVA_MAX_CHARGE} · 连续弹反 3 次充满 AEGIS NOVA`, "cyan");
      return false;
    }

    state.novaCharge = 0;
    state.novaUsed += 1;
    state.hitStopTimer = HIT_STOP_SEC;
    shieldRecoilZ = 0.05;

    if (shieldUniforms) {
      shieldUniforms.uImpactUV.value.set(0.5, 0.5);
      shieldUniforms.uImpactAge.value = 0.0;
      shieldUniforms.uImpactStrength.value = 2.0;
    }

    // Reverse EVERY incoming hostile bolt on screen simultaneously!
    let reversed = 0;
    for (const b of state.bolts) {
      if (b.alive && !b.reflected) {
        deflectBolt(b, true, true);
        state.parryCount += 1;
        state.combo += 1;
        if (state.combo > state.maxCombo) state.maxCombo = state.combo;
        state.score += 180;
        reversed += 1;
      }
    }

    // Also unleash 3 radiant counter-bolts directly from the Aegis Shield toward surviving enemies
    // so NOVA always delivers immediate explosive gratification even between volleys!
    const targets = state.enemies.filter((e) => e.alive);
    const launchCount = reversed === 0 ? Math.min(3, Math.max(1, targets.length)) : Math.min(1, targets.length);
    for (let i = 0; i < launchCount; i++) {
      const target = targets[i % targets.length];
      const sx = state.shieldPos.x + (i - (launchCount - 1) * 0.5) * 0.09;
      const sy = state.shieldPos.y;
      const sz = SHIELD_Z - 0.08;
      const dx = target.x - sx;
      const dy = target.y - sy;
      const dz = target.z - sz;
      const len = Math.hypot(dx, dy, dz) || 1;
      const spd = 6.2;
      state.bolts.push({
        id: state.nextEntityId++,
        ownerId: target.id,
        reflected: true,
        targetEnemyId: target.id,
        sniper: false,
        color: OST_PALETTE.parryGold,
        x: sx, y: sy, z: sz,
        vx: (dx / len) * spd,
        vy: (dy / len) * spd,
        vz: (dz / len) * spd,
        speed: spd,
        age: 0,
        alive: true,
      });
    }

    vfx.spawnBurst(state.shieldPos.x, state.shieldPos.y, SHIELD_Z - 0.05, OST_PALETTE.parryGold, 42, 2.4, 0.85, 2.2);
    vfx.spawnShockwave(state.shieldPos.x, state.shieldPos.y, SHIELD_Z - 0.06, OST_PALETTE.parryGold, 0.65, 0.48, 0.06);
    vfx.spawnShockwave(state.shieldPos.x, state.shieldPos.y, SHIELD_Z - 0.14, OST_PALETTE.parryCyan, 0.48, 0.40, 0.05);
    audio?.playNovaBlast();
    setBanner(`⚡ AEGIS NOVA 脉冲反震释放！反转 ${reversed} 发光弹！`, "gold");
    return true;
  }

  function update(realDt, t) {
    const dt = Math.min(realDt, 1 / 30);

    // 1. Update Shield smooth physical tracking & speed measurement (always responsive in real-time!)
    const prevX = state.shieldPos.x;
    const prevY = state.shieldPos.y;
    const followK = 1.0 - Math.exp(-28.0 * dt);
    state.shieldPos.x += (state.shieldTarget.x - state.shieldPos.x) * followK;
    state.shieldPos.y += (state.shieldTarget.y - state.shieldPos.y) * followK;

    const moveDist = Math.hypot(state.shieldPos.x - prevX, state.shieldPos.y - prevY);
    const instSpeed = moveDist / Math.max(dt, 1 / 120);
    state.shieldSpeed = instSpeed;
    // Fast rise on swift movement, smooth decay into deep 0.22x bullet-time when still!
    const spdRate = instSpeed > smoothedSpeed ? 18.0 : 5.8;
    smoothedSpeed += (instSpeed - smoothedSpeed) * (1.0 - Math.exp(-spdRate * dt));

    // Spring-return recoil Z + intuitive physical edge normal tilt
    shieldRecoilZ *= Math.exp(-16.0 * dt);
    if (shieldGroup) {
      shieldGroup.position.set(state.shieldPos.x, state.shieldPos.y, SHIELD_Z + shieldRecoilZ);
      // Slight intuitive deflection tilt when reaching left/right/up/down corners
      shieldGroup.rotation.y = -state.shieldPos.x * 1.15;
      shieldGroup.rotation.x = state.shieldPos.y * 1.05;
      shieldGroup.rotation.z = -state.shieldPos.x * 0.28;
    }

    // 2. Superhot Dynamic Bullet-Time Engine
    let targetTimeScale = TIME_MIN;
    if (state.phase === "wave") {
      const speedNorm = THREE.MathUtils.clamp((smoothedSpeed - 0.03) / 0.72, 0.0, 1.0);
      targetTimeScale = TIME_MIN + speedNorm * (TIME_MAX - TIME_MIN);
    } else {
      targetTimeScale = 0.55;
    }
    const tsRate = targetTimeScale > state.timeScale ? 14.0 : 5.2;
    state.timeScale += (targetTimeScale - state.timeScale) * (1.0 - Math.exp(-tsRate * dt));
    audio?.setTimeScale(state.timeScale);

    // Update Hex Shield Shader uniforms in real time
    if (state.playerDamageFlash > 0) {
      state.playerDamageFlash = Math.max(0, state.playerDamageFlash - dt * 2.6);
    }
    if (shieldUniforms) {
      shieldUniforms.uTime.value = t;
      shieldUniforms.uTimeScale.value = state.timeScale;
      shieldUniforms.uImpactAge.value = Math.min(8.0, shieldUniforms.uImpactAge.value + dt);
      shieldUniforms.uCharge.value = state.novaCharge / NOVA_MAX_CHARGE;
      shieldUniforms.uDamageFlash.value = state.playerDamageFlash;
    }

    // 3. 60ms Hit-Stop Freeze Check
    let simDt = 0;
    if (state.hitStopTimer > 0) {
      state.hitStopTimer = Math.max(0, state.hitStopTimer - dt);
      simDt = 0;
    } else if (state.phase === "wave") {
      simDt = dt * state.timeScale;
    }

    // 4. Advance Wave Clear Intermission (real-time 1.4s auto-advance to next wave)
    if (state.phase === "wave_clear") {
      state.waveClearTimer -= dt;
      if (state.waveClearTimer <= 0) {
        startWave(state.waveIndex + 1);
      }
    }

    // 5. Update Living Enemies (hover choreography, gyro rotation, charge telegraph & firing)
    const timeTintVal = THREE.MathUtils.clamp(1.0 - (state.timeScale - TIME_MIN) / (TIME_MAX - TIME_MIN), 0.0, 1.0);
    let aliveCount = 0;
    for (const e of state.enemies) {
      if (!e.alive) continue;
      aliveCount++;
      const def = ENEMY_DEFS[e.type];
      const entry = enemyMeshes.get(e.id);

      if (simDt > 0) {
        e.entryProgress = Math.min(1.0, e.entryProgress + simDt * 1.8);
        e.phase += simDt * (e.type === "boss" ? 1.15 : 1.55);
        const targetZ = e.baseZ;
        e.z = THREE.MathUtils.lerp(e.baseZ - 1.2, targetZ, 1.0 - Math.pow(1.0 - e.entryProgress, 3));
        e.x = e.baseX + Math.sin(e.phase) * e.swayX;
        e.y = e.baseY + Math.cos(e.phase * 1.3) * e.swayY;

        if (e.entryProgress >= 0.85) {
          if (!e.charging) {
            e.fireTimer -= simDt;
            if (e.fireTimer <= 0) {
              e.charging = true;
              e.chargeElapsed = 0;
              // Aim inside player's comfortable frontal parry corridor
              e.aimX = THREE.MathUtils.clamp(state.shieldPos.x * 0.45 + (Math.random() - 0.5) * 0.24, -0.18, 0.18);
              e.aimY = THREE.MathUtils.clamp(state.shieldPos.y * 0.45 + (Math.random() - 0.5) * 0.14, -0.09, 0.09);
              audio?.playEnemyCharge(e.type === "sniper" || e.type === "boss");
            }
          } else {
            e.chargeElapsed += simDt;
            if (e.chargeElapsed >= def.chargeDur) {
              e.charging = false;
              e.fireTimer = def.fireInterval * (0.85 + Math.random() * 0.30);
              fireEnemyShot(e);
            }
          }
        }
      }

      if (e.hitFlash > 0) {
        e.hitFlash = Math.max(0, e.hitFlash - dt * 4.5);
      }

      if (entry) {
        entry.root.position.set(e.x, e.y, e.z);
        // Subtle banking toward player at (0,0,0)
        entry.root.rotation.y = Math.atan2(-e.x, -e.z) * 0.55;
        entry.root.rotation.z = Math.sin(e.phase) * 0.08;
        if (entry.outerRing) {
          entry.outerRing.rotation.z += simDt * (e.charging ? 5.2 : 1.8);
          entry.outerRing.rotation.x = Math.sin(e.phase * 0.8) * 0.22;
        }
        if (entry.innerRing) {
          entry.innerRing.rotation.z -= simDt * (e.charging ? 6.8 : 2.4);
          entry.innerRing.rotation.y = Math.cos(e.phase * 1.1) * 0.28;
        }
        if (entry.wings) {
          entry.wings.rotation.z = Math.sin(e.phase * 1.4) * 0.06;
          entry.wings.position.y = Math.sin(e.phase * 2.0) * 0.04;
        }
        for (const u of entry.uniformsList) {
          u.uHitFlash.value = e.hitFlash;
          u.uTimeTint.value = timeTintVal;
        }
      }
    }

    // 6. Update Projectiles (Incoming Parry Detection + Reflected Homing Strikes)
    for (const b of state.bolts) {
      if (!b.alive) continue;
      if (simDt > 0) {
        b.age += simDt;
        // Reflected bolts travel slightly faster even in slow-mo so parries feel explosively snappy!
        const stepDt = b.reflected ? (dt * 0.45 + simDt * 0.75) : simDt;

        // Gentle homing correction for reflected bolts onto locked target mech
        if (b.reflected && b.targetEnemyId) {
          const tgt = state.enemies.find((e) => e.id === b.targetEnemyId && e.alive);
          if (tgt) {
            const dx = tgt.x - b.x;
            const dy = tgt.y - b.y;
            const dz = tgt.z - b.z;
            const len = Math.hypot(dx, dy, dz) || 1;
            b.vx = (dx / len) * b.speed;
            b.vy = (dy / len) * b.speed;
            b.vz = (dz / len) * b.speed;
          }
        }

        const prevZ = b.z;
        const prevX = b.x;
        const prevY = b.y;
        b.x += b.vx * stepDt;
        b.y += b.vy * stepDt;
        b.z += b.vz * stepDt;

        if (!b.reflected) {
          // Zero-tunneling continuous swept check across shield plane z = SHIELD_Z
          const crossed = prevZ <= SHIELD_Z + 0.12 && b.z >= SHIELD_Z - 0.14;
          if (crossed) {
            const dzSeg = b.z - prevZ;
            const frac = dzSeg > 1e-5 ? THREE.MathUtils.clamp((SHIELD_Z - prevZ) / dzSeg, 0, 1) : 1;
            const hitX = prevX + (b.x - prevX) * frac;
            const hitY = prevY + (b.y - prevY) * frac;
            const dist2D = Math.hypot(hitX - state.shieldPos.x, hitY - state.shieldPos.y);
            const isPerfect = smoothedSpeed >= PERFECT_SPEED_THRESHOLD || state.shieldSpeed >= PERFECT_SPEED_THRESHOLD;
            const radius = isPerfect ? PERFECT_PARRY_RADIUS : PARRY_RADIUS;
            if (dist2D <= radius) {
              b.x = hitX;
              b.y = hitY;
              b.z = SHIELD_Z;
              deflectBolt(b, isPerfect, false);
              continue;
            }
          }
          // Bolt slipped past player shield -> damage shield energy!
          if (b.z > SHIELD_Z + 0.24) {
            b.alive = false;
            state.hp = Math.max(0, state.hp - 1);
            state.combo = 0;
            state.playerDamageFlash = 1.0;
            audio?.playPlayerHit();
            vfx.spawnBurst(b.x, b.y, SHIELD_Z + 0.06, OST_PALETTE.crimson, 16, 2.2, 0.85, 1.4);
            if (state.hp <= 0) {
              state.phase = "defeat";
              state.bolts = [];
              audio?.playOutcome(false);
              setBanner("护盾能量耗尽 · 点击 Play Again 再次挑战！", "warn");
              break;
            } else {
              setBanner(`⚠ 漏弹受损！剩余护盾 ${state.hp}/${PLAYER_MAX_HP}`, "warn");
            }
          }
        } else {
          // Reflected cyan-gold bolt hitting hostile mech!
          let hit = false;
          for (const e of state.enemies) {
            if (!e.alive) continue;
            const def = ENEMY_DEFS[e.type];
            const dist = Math.hypot(b.x - e.x, b.y - e.y, b.z - e.z);
            if (dist <= def.hitRadius) {
              b.alive = false;
              damageEnemy(e, b);
              hit = true;
              break;
            }
          }
          if (!hit && (b.z < -7.0 || b.age > 3.5)) {
            b.alive = false;
          }
        }
      }
    }

    // Prune dead bolts cleanly
    if (state.bolts.length > 0) {
      state.bolts = state.bolts.filter((b) => b.alive);
    }

    // 7. Wave Victory / Next Wave Progression
    if (state.phase === "wave" && aliveCount === 0) {
      state.bolts = [];
      if (state.waveIndex + 1 < WAVES.length) {
        state.phase = "wave_clear";
        state.waveClearTimer = 1.4;
        state.score += 300;
        audio?.playWaveStart(state.waveIndex + 2);
        setBanner(`✦ Wave ${state.waveIndex + 1} 全灭！准备迎击下一波...`, "gold");
      } else {
        state.phase = "victory";
        state.score += 800 + state.hp * 150;
        audio?.playOutcome(true);
        setBanner(`★ 全战役通关！得分 ${state.score} · 弹反 ${state.parryCount} 次`, "gold");
      }
    }

    // 8. Sync VFX pools
    vfx.syncBoltsAndLines(state.bolts, state.enemies, t);
    vfx.update(dt, simDt, t);

    // Periodic lightweight HUD sync (~10 Hz for live Bullet-Time & Charge gauge)
    hudSyncAccum += dt;
    if (hudSyncAccum >= 0.10) {
      hudSyncAccum = 0;
      onStateChange?.();
    }
  }

  return {
    startWave,
    setShieldTarget,
    triggerAegisNova,
    hydrateFromState,
    update,
  };
}
