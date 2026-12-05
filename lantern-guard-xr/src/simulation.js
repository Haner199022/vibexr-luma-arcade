// Core Tower Defense Simulation Engine (4 Waves, 3 Tower Types Lv.1-3, 6DoF Sky Lantern Barrage)
import {
  CORE_POS,
  OST_PALETTE,
  PAD_COORDS,
  PATH_POINTS,
  SKY_LANTERN_DAMAGE,
  SKY_LANTERN_MAX_ENERGY,
  SKY_LANTERN_RADIUS,
  TOWER_DEFS,
  WAVES,
} from "./config.js";
import { enhanceMaterialForOST } from "./ost_materials.js";

export function buildPathCurve(THREE) {
  const pts = PATH_POINTS.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  return new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.18);
}

export function createSimulation({ THREE, state, stageLogical, templates, envMap, ostMode, vfx, audio, onStateChange }) {
  const curve = buildPathCurve(THREE);
  const pathLength = curve.getLength();

  const towersGroup = new THREE.Group();
  towersGroup.name = "towers-layer";
  stageLogical.add(towersGroup);

  const enemiesGroup = new THREE.Group();
  enemiesGroup.name = "enemies-layer";
  stageLogical.add(enemiesGroup);

  // Runtime visual maps bound to persistent state entries (rebuilt cleanly on XR reload!)
  const towerVisuals = new Map(); // padId -> { root, turret, levelRing, baseY, poolMat }
  const enemyVisuals = new Map(); // enemy.id -> { root, uniformsList }

  // Scratch vectors (zero GC in hot loop)
  const _pos = new THREE.Vector3();
  const _tan = new THREE.Vector3();
  const _nextPos = new THREE.Vector3();

  // Range indicator ring shown when a pad/tower is selected
  const rangeGeo = new THREE.RingGeometry(0.94, 1.0, 48);
  rangeGeo.rotateX(-Math.PI * 0.5);
  const rangeMat = new THREE.MeshBasicMaterial({
    color: 0x56f5ff,
    transparent: true,
    opacity: ostMode ? 0.85 : 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const rangeRing = new THREE.Mesh(rangeGeo, rangeMat);
  rangeRing.name = "tower-range-ring";
  rangeRing.visible = false;
  rangeRing.userData.noCollider = true;
  rangeRing.userData.noHighlight = true;
  stageLogical.add(rangeRing);

  function setBanner(text, tone = "info", duration = 3.2) {
    state.bannerText = text;
    state.bannerTone = tone;
    state.bannerTimer = duration;
    onStateChange?.();
  }

  function cloneStyledAsset(key, rimHex) {
    const src = templates[key];
    const clone = src.clone(true);
    const uniformsList = [];
    clone.traverse((o) => {
      if (o.isMesh && o.material) {
        o.material = o.material.clone();
        const u = enhanceMaterialForOST(THREE, o.material, {
          rimColor: rimHex,
          rimStrength: key === "enemy_raider" ? 0.82 : 0.56,
          rimPower: 2.4,
          ostMode,
          envMap,
        });
        if (u) uniformsList.push(u);
      }
    });
    return { root: clone, uniformsList };
  }

  function createLevelCrown(level, colorHex) {
    const g = new THREE.Group();
    g.name = "tower-level-crown";
    g.userData.noCollider = true;
    g.userData.noHighlight = true;
    if (level <= 1) return g;

    const ringCount = level - 1;
    for (let i = 0; i < ringCount; i++) {
      const r = 0.88 + i * 0.24;
      const geo = new THREE.TorusGeometry(r, 0.055, 8, 28);
      geo.rotateX(Math.PI * 0.5);
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const torus = new THREE.Mesh(geo, mat);
      torus.position.y = 0.42 + i * 0.36;
      torus.userData.noCollider = true;
      torus.userData.noHighlight = true;
      g.add(torus);
    }
    return g;
  }

  function mountTowerVisual(tower) {
    // Clean old visual if upgrading
    unmountTowerVisual(tower.padId);

    const pad = PAD_COORDS[tower.padId];
    const def = TOWER_DEFS[tower.type];
    const { root } = cloneStyledAsset(def.assetKey, def.rimHex);
    root.name = `tower-${tower.type}-pad-${tower.padId}`;
    root.position.set(pad.x, 0.34, pad.z);

    // Visual scale grows per level (1.0 -> 1.1 -> 1.2)
    const lvScale = 1.0 + (tower.level - 1) * 0.1;
    root.scale.setScalar(lvScale);
    root.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
    });

    const turret = root.getObjectByName("turret_yaw") || null;
    if (turret) turret.rotation.y = tower.yaw || 0;

    const crown = createLevelCrown(tower.level, def.colorHex);
    crown.position.y = def.muzzleY * 0.82;
    root.add(crown);

    towersGroup.add(root);
    towerVisuals.set(tower.padId, { root, turret, crown, baseScale: lvScale });
  }

  function unmountTowerVisual(padId) {
    const vis = towerVisuals.get(padId);
    if (!vis) return;
    vis.root.removeFromParent();
    towerVisuals.delete(padId);
  }

  function mountEnemyVisual(enemy) {
    if (enemyVisuals.has(enemy.id)) return;
    const rimHex = enemy.boss ? 0xffaa2b : OST_PALETTE.enemyCrimson;
    const { root, uniformsList } = cloneStyledAsset("enemy_raider", rimHex);
    root.name = `enemy-${enemy.id}`;
    root.scale.setScalar(enemy.scale);
    root.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
    });

    // Boss gets a glowing rotating dread halo crown for instant visual hierarchy
    if (enemy.boss) {
      const bGeo = new THREE.TorusGeometry(0.95, 0.08, 8, 24);
      bGeo.rotateX(Math.PI * 0.5);
      const bMat = new THREE.MeshBasicMaterial({
        color: 0xffae33,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const crown = new THREE.Mesh(bGeo, bMat);
      crown.position.y = 1.65;
      crown.userData.noCollider = true;
      crown.userData.noHighlight = true;
      root.add(crown);
    }

    enemiesGroup.add(root);
    enemy.mesh = root;
    enemyVisuals.set(enemy.id, { root, uniformsList });
    positionEnemyOnPath(enemy);
  }

  function unmountEnemyVisual(enemyId) {
    const vis = enemyVisuals.get(enemyId);
    if (!vis) return;
    vis.root.removeFromParent();
    enemyVisuals.delete(enemyId);
  }

  function positionEnemyOnPath(enemy) {
    const u = Math.max(0, Math.min(0.999, enemy.pathDist / pathLength));
    curve.getPointAt(u, _pos);
    curve.getTangentAt(u, _tan);
    enemy.x = _pos.x;
    enemy.z = _pos.z;
    const hoverY = 0.22 + Math.sin(enemy.pathDist * 2.2 + enemy.id) * 0.1;
    if (enemy.mesh) {
      enemy.mesh.position.set(_pos.x, hoverY, _pos.z);
      enemy.mesh.rotation.y = Math.atan2(_tan.x, _tan.z);
    }
  }

  function updateRangeRing() {
    const pid = state.selectedPadId;
    if (pid < 0 || pid >= PAD_COORDS.length) {
      rangeRing.visible = false;
      return;
    }
    const pad = PAD_COORDS[pid];
    const t = state.towers[pid];
    const def = TOWER_DEFS[t ? t.type : state.selectedTowerType];
    const lvMul = t ? 1.0 + (t.level - 1) * 0.14 : 1.0;
    const rad = def.range * lvMul;
    rangeRing.visible = true;
    rangeRing.position.set(pad.x, 0.16, pad.z);
    rangeRing.scale.set(rad, 1, rad);
    rangeMat.color.setHex(def.colorHex);
  }

  // ---- Player Actions ----
  function selectTowerType(typeId) {
    if (!TOWER_DEFS[typeId]) return;
    state.selectedTowerType = typeId;
    audio?.playClick(540);
    updateRangeRing();
    onStateChange?.();
  }

  function selectPad(padId) {
    if (padId < 0 || padId >= PAD_COORDS.length) return { action: "invalid" };
    const existing = state.towers[padId];
    state.selectedPadId = padId;
    updateRangeRing();

    if (!existing) {
      return buildTower(padId, state.selectedTowerType);
    }
    audio?.playClick(620);
    setBanner(`${TOWER_DEFS[existing.type].name} Lv.${existing.level} selected`, "info", 2.4);
    onStateChange?.();
    return { action: "selected", tower: existing };
  }

  function buildTower(padId, typeId = state.selectedTowerType) {
    if (state.phase === "victory" || state.phase === "defeat") return { action: "ended" };
    const def = TOWER_DEFS[typeId];
    if (!def || state.towers[padId]) return { action: "occupied" };
    if (state.gold < def.cost) {
      audio?.playWarn();
      setBanner(`Need ${def.cost}G for ${def.name} (have ${state.gold}G)`, "warn", 2.4);
      return { action: "no_gold" };
    }

    state.gold -= def.cost;
    const tower = {
      id: state.nextEntityId++,
      padId,
      type: typeId,
      level: 1,
      invested: def.cost,
      cooldown: 0.15,
      recoil: 0,
      yaw: 0,
    };
    state.towers[padId] = tower;
    state.selectedPadId = padId;
    mountTowerVisual(tower);
    updateRangeRing();

    const pad = PAD_COORDS[padId];
    vfx.spawnShockwave(pad.x, 0.35, pad.z, def.colorHex, 2.2, 0.42);
    vfx.spawnBurst(pad.x, 1.2, pad.z, def.colorHex, 14, 4.2, 1.0, 6.5);
    audio?.playBuild(pad.x, pad.z);
    setBanner(`Built ${def.name} (-${def.cost}G)`, "gold", 2.2);
    onStateChange?.();
    return { action: "built", tower };
  }

  function getUpgradeCost(tower) {
    if (!tower || tower.level >= 3) return null;
    const def = TOWER_DEFS[tower.type];
    return Math.round(def.upgradeBase * (tower.level === 1 ? 1.0 : 1.55));
  }

  function upgradeSelectedTower() {
    const padId = state.selectedPadId;
    const tower = padId >= 0 ? state.towers[padId] : null;
    if (!tower) {
      setBanner("Tap a built tower first to upgrade", "warn", 2.0);
      return false;
    }
    const cost = getUpgradeCost(tower);
    if (cost === null) {
      setBanner("Tower already at Max Lv.3", "info", 2.0);
      return false;
    }
    if (state.gold < cost) {
      audio?.playWarn();
      setBanner(`Need ${cost}G to upgrade`, "warn", 2.2);
      return false;
    }

    state.gold -= cost;
    tower.level += 1;
    tower.invested += cost;
    mountTowerVisual(tower);
    updateRangeRing();

    const pad = PAD_COORDS[padId];
    const def = TOWER_DEFS[tower.type];
    vfx.spawnShockwave(pad.x, 0.4, pad.z, 0xffe07a, 2.8, 0.5);
    vfx.spawnBurst(pad.x, 1.8, pad.z, def.colorHex, 20, 5.2, 1.15, 5.5);
    audio?.playBuild(pad.x, pad.z, true);
    setBanner(`Upgraded ${def.name} -> Lv.${tower.level}!`, "gold", 2.4);
    onStateChange?.();
    return true;
  }

  function sellSelectedTower() {
    const padId = state.selectedPadId;
    const tower = padId >= 0 ? state.towers[padId] : null;
    if (!tower) {
      setBanner("Tap a built tower first to sell", "warn", 2.0);
      return false;
    }
    const refund = Math.round(tower.invested * 0.7);
    state.gold += refund;
    state.towers[padId] = null;
    unmountTowerVisual(padId);
    updateRangeRing();

    const pad = PAD_COORDS[padId];
    vfx.spawnBurst(pad.x, 1.0, pad.z, 0xffd166, 12, 3.8, 0.9, 6.0);
    audio?.playCoin(0, pad.x, pad.z);
    setBanner(`Sold tower (+${refund}G)`, "gold", 2.2);
    onStateChange?.();
    return true;
  }

  function startNextWave() {
    if (state.phase === "victory" || state.phase === "defeat") return false;
    if (state.phase === "wave") return false;
    if (state.waveIndex >= WAVES.length) return false;

    const w = WAVES[state.waveIndex];
    state.phase = "wave";
    state.wavePerfect = true;
    state.spawnQueue = [];

    for (let i = 0; i < w.count; i++) {
      state.spawnQueue.push({
        delay: i === 0 ? 0.35 : w.interval,
        spec: {
          hp: w.hp,
          speed: w.speed,
          reward: w.reward,
          score: w.score,
          scale: w.scale,
          boss: false,
        },
      });
    }
    if (w.boss) {
      state.spawnQueue.push({
        delay: 1.5,
        spec: {
          hp: w.bossHp,
          speed: w.bossSpeed,
          reward: w.bossReward,
          score: w.bossScore,
          scale: w.bossScale,
          boss: true,
        },
      });
    }
    state.spawnTimer = 0;

    audio?.setTier(w.tier);
    audio?.playWaveHorn(w.tier);
    setBanner(`${w.name} incoming!`, "gold", 3.0);
    onStateChange?.();
    return true;
  }

  function triggerSkyLanternStrike(targetX = null, targetZ = null) {
    if (state.phase === "victory" || state.phase === "defeat") return false;
    if (state.skyEnergy < SKY_LANTERN_MAX_ENERGY) {
      audio?.playWarn();
      setBanner(`Sky Lantern charging (${Math.floor(state.skyEnergy)}%)`, "warn", 2.0);
      return false;
    }

    // If no explicit drop coordinate (button tap), pick densest live enemy or road midpoint
    let tx = targetX;
    let tz = targetZ;
    if (tx === null || tz === null) {
      const live = state.enemies.filter((e) => e.alive);
      if (live.length > 0) {
        live.sort((a, b) => b.pathDist - a.pathDist);
        tx = live[0].x;
        tz = live[0].z;
      } else {
        tx = 0.0;
        tz = 0.0;
      }
    }

    state.skyEnergy = 0;
    state.lanternDrops += 1;
    audio?.playLanternBarrage(tx, tz);

    // 7 golden meteors raining from high above the cliff onto the target zone!
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * Math.PI * 2;
      const r = i === 0 ? 0 : 1.4 + Math.random() * 1.6;
      const bx = tx + Math.cos(ang) * r;
      const bz = tz + Math.sin(ang) * r;
      vfx.spawnProjectile({
        sx: bx + (Math.random() - 0.5) * 2.5,
        sy: 11.5 + i * 0.9,
        sz: bz + (Math.random() - 0.5) * 2.5,
        tx: bx,
        ty: 0.25,
        tz: bz,
        dur: 0.24 + i * 0.045,
        arc: 0.3,
        colorHex: 0xffcf56,
        size: 1.55,
        onImpact: () => {
          vfx.spawnShockwave(bx, 0.18, bz, 0xffb84d, i === 0 ? SKY_LANTERN_RADIUS : 2.3, 0.52);
          vfx.spawnBurst(bx, 0.5, bz, 0xffd166, i === 0 ? 28 : 12, 6.2, 1.35, 6.8);
          if (i === 0) applyAreaDamage(tx, tz, SKY_LANTERN_RADIUS, SKY_LANTERN_DAMAGE, 0.35, 2.0);
        },
      });
    }

    setBanner("Sky Lantern Barrage unleashed!", "gold", 2.6);
    onStateChange?.();
    return true;
  }

  function applyDamage(enemy, dmg, slow = 0, slowDur = 0) {
    if (!enemy.alive) return;
    enemy.hp -= dmg;
    enemy.hitFlash = 1.0;
    if (slow > 0) {
      enemy.slowFactor = Math.max(enemy.slowFactor, slow);
      enemy.slowTimer = Math.max(enemy.slowTimer, slowDur);
    }
    if (enemy.hp <= 0) {
      enemy.alive = false;
      state.gold += enemy.reward;
      state.score += enemy.score;
      state.combo += 1;
      state.killsTotal += 1;
      state.skyEnergy = Math.min(SKY_LANTERN_MAX_ENERGY, state.skyEnergy + (enemy.boss ? 40 : 14));
      vfx.spawnBurst(enemy.x, 0.85, enemy.z, enemy.boss ? 0xffcf56 : 0xff5a6e, enemy.boss ? 36 : 16, 5.5, enemy.boss ? 1.5 : 1.0, 7.0);
      vfx.spawnShockwave(enemy.x, 0.18, enemy.z, enemy.boss ? 0xffcf56 : 0xff5a6e, enemy.boss ? 3.8 : 1.8, 0.4);
      audio?.playCoin(state.combo, enemy.x, enemy.z);
      unmountEnemyVisual(enemy.id);
      onStateChange?.();
    }
  }

  function applyAreaDamage(cx, cz, radius, dmg, slow = 0, slowDur = 0) {
    const r2 = radius * radius;
    for (const e of state.enemies) {
      if (!e.alive) continue;
      const dx = e.x - cx;
      const dz = e.z - cz;
      if (dx * dx + dz * dz <= r2) {
        applyDamage(e, dmg, slow, slowDur);
      }
    }
  }

  function toggleSpeed() {
    state.speedMul = state.speedMul === 1 ? 2 : 1;
    audio?.playClick(state.speedMul === 2 ? 780 : 520);
    onStateChange?.();
  }

  // Hydrate visuals from persistentState on init(ctx) / XR reload
  function hydrateFromState() {
    for (const t of state.towers) {
      if (t) mountTowerVisual(t);
    }
    for (const e of state.enemies) {
      if (e.alive) mountEnemyVisual(e);
    }
    updateRangeRing();
  }

  // ---- Main Simulation Step ----
  function update(rawDt, t) {
    if (state.bannerTimer > 0) {
      state.bannerTimer -= rawDt;
    }

    const dt = rawDt * state.speedMul;

    // Gentle passive energy recharge during combat
    if (state.phase === "wave" && state.skyEnergy < SKY_LANTERN_MAX_ENERGY) {
      state.skyEnergy = Math.min(SKY_LANTERN_MAX_ENERGY, state.skyEnergy + dt * 2.8);
    }

    // 1. Spawn queued enemies
    if (state.phase === "wave" && state.spawnQueue.length > 0) {
      state.spawnTimer += dt;
      if (state.spawnTimer >= state.spawnQueue[0].delay) {
        const next = state.spawnQueue.shift();
        state.spawnTimer = 0;
        const e = {
          id: state.nextEntityId++,
          pathDist: 0,
          hp: next.spec.hp,
          maxHp: next.spec.hp,
          speed: next.spec.speed,
          reward: next.spec.reward,
          score: next.spec.score,
          scale: next.spec.scale,
          boss: next.spec.boss,
          slowTimer: 0,
          slowFactor: 0,
          hitFlash: 0,
          alive: true,
          x: PATH_POINTS[0][0],
          z: PATH_POINTS[0][2],
          mesh: null,
        };
        state.enemies.push(e);
        mountEnemyVisual(e);
        vfx.spawnShockwave(PATH_POINTS[0][0], 0.25, PATH_POINTS[0][2], 0xff3b54, 1.8, 0.35);
      }
    }

    // 2. Advance live enemies
    for (let i = state.enemies.length - 1; i >= 0; i--) {
      const e = state.enemies[i];
      if (!e.alive) {
        state.enemies.splice(i, 1);
        continue;
      }
      if (e.slowTimer > 0) {
        e.slowTimer = Math.max(0, e.slowTimer - dt);
        if (e.slowTimer === 0) e.slowFactor = 0;
      }
      if (e.hitFlash > 0) {
        e.hitFlash = Math.max(0, e.hitFlash - rawDt * 6.5);
      }

      const spd = e.speed * (1.0 - e.slowFactor);
      e.pathDist += spd * dt;

      if (e.pathDist >= pathLength) {
        // Reached Sanctum Core!
        e.alive = false;
        unmountEnemyVisual(e.id);
        state.enemies.splice(i, 1);
        const dmgLives = e.boss ? 5 : 1;
        state.lives = Math.max(0, state.lives - dmgLives);
        state.combo = 0;
        state.wavePerfect = false;
        vfx.spawnShockwave(CORE_POS[0], 0.5, CORE_POS[2], 0xff2e4d, 3.6, 0.55);
        vfx.spawnBurst(CORE_POS[0], 1.8, CORE_POS[2], 0xff2e4d, 22, 5.2, 1.25, 6.0);
        audio?.playCoreAlert();
        setBanner(`Sanctum hit! (${state.lives} lives left)`, "warn", 2.5);
        if (state.lives <= 0) {
          state.phase = "defeat";
          state.spawnQueue = [];
          audio?.playOutcome(false);
          setBanner("Sanctum fallen — press Reset to defend again", "warn", 10);
        }
        onStateChange?.();
        continue;
      }

      positionEnemyOnPath(e);
      const vis = enemyVisuals.get(e.id);
      if (vis) {
        for (const u of vis.uniformsList) {
          u.uHitFlash.value = e.hitFlash;
          u.uSlowTint.value = e.slowTimer > 0 ? 1.0 : 0.0;
        }
      }
    }

    // 3. Towers acquire targets & fire
    for (const tower of state.towers) {
      if (!tower) continue;
      const def = TOWER_DEFS[tower.type];
      const pad = PAD_COORDS[tower.padId];
      const vis = towerVisuals.get(tower.padId);

      // Rotate upgrade crown smoothly & relax firing recoil
      if (vis) {
        if (vis.crown) vis.crown.rotation.y = t * 1.15;
        if (tower.recoil > 0) {
          tower.recoil = Math.max(0, tower.recoil - rawDt * 5.2);
          const sc = vis.baseScale;
          vis.root.scale.set(sc * (1 + tower.recoil * 0.07), sc * (1 - tower.recoil * 0.09), sc * (1 + tower.recoil * 0.07));
        }
      }

      tower.cooldown = Math.max(0, tower.cooldown - dt);
      const range = def.range * (1.0 + (tower.level - 1) * 0.14);
      const range2 = range * range;

      // Pick leading enemy in range
      let best = null;
      let bestDist = -1;
      for (const e of state.enemies) {
        if (!e.alive) continue;
        const dx = e.x - pad.x;
        const dz = e.z - pad.z;
        if (dx * dx + dz * dz <= range2 && e.pathDist > bestDist) {
          bestDist = e.pathDist;
          best = e;
        }
      }

      if (best) {
        // Smooth yaw tracking on articulated cannon turret (turret barrels face -Z in glTF -> atan2(-dx, -dz))
        const targetYaw = Math.atan2(-(best.x - pad.x), -(best.z - pad.z));
        if (vis && vis.turret) {
          let diff = targetYaw - tower.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          tower.yaw += diff * Math.min(1, rawDt * 12);
          vis.turret.rotation.y = tower.yaw;
        }

        if (tower.cooldown <= 0) {
          const rateMul = 1.0 + (tower.level - 1) * 0.18;
          const dmgMul = 1.0 + (tower.level - 1) * 0.42;
          tower.cooldown = 1.0 / (def.fireRate * rateMul);
          tower.recoil = 1.0;

          const dmg = Math.round(def.damage * dmgMul);
          const targetRef = best;
          const tx = best.x;
          const tz = best.z;
          const ty = 0.72;

          audio?.playFire(tower.type, pad.x, pad.z);
          vfx.spawnProjectile({
            sx: pad.x,
            sy: def.muzzleY,
            sz: pad.z,
            tx,
            ty,
            tz,
            dur: tower.type === "cannon" ? 0.30 : 0.16,
            arc: tower.type === "cannon" ? 2.1 : 0.35,
            colorHex: def.colorHex,
            size: tower.type === "cannon" ? 1.45 : 0.95,
            onImpact: () => {
              if (def.splash > 0) {
                vfx.spawnShockwave(tx, 0.22, tz, def.colorHex, def.splash, 0.42);
                vfx.spawnBurst(tx, 0.55, tz, def.colorHex, 18, 5.2, 1.15, 7.2);
                audio?.playImpact("cannon", tx, tz);
                applyAreaDamage(tx, tz, def.splash, dmg);
              } else {
                vfx.spawnBurst(tx, 0.65, tz, def.colorHex, 8, 3.6, 0.8, 5.5);
                if (def.slow > 0) {
                  vfx.spawnShockwave(tx, 0.2, tz, def.colorHex, 1.7, 0.36);
                  audio?.playImpact("frost", tx, tz);
                }
                applyDamage(targetRef, dmg, def.slow, def.slowDur || 0);
              }
            },
          });
        }
      }
    }

    // 4. Check Wave Completion
    if (state.phase === "wave" && state.spawnQueue.length === 0 && state.enemies.length === 0) {
      const bonus = state.wavePerfect ? 65 : 25;
      state.gold += bonus;
      state.score += state.wavePerfect ? 120 : 50;
      state.waveIndex += 1;
      if (state.waveIndex >= WAVES.length) {
        state.phase = "victory";
        audio?.playOutcome(true);
        vfx.spawnBurst(CORE_POS[0], 3.2, CORE_POS[2], 0xffd770, 42, 6.5, 1.35, 4.5);
        setBanner(`VICTORY! Cloud Cliff Saved · Score ${state.score}`, "gold", 12);
      } else {
        state.phase = "intermission";
        audio?.playWaveClear();
        setBanner(`Wave cleared! +${bonus}G · Ready for Wave ${state.waveIndex + 1}`, "gold", 4.0);
      }
      onStateChange?.();
    }

    // 5. Update VFX & Diegetic enemy halos
    vfx.updateEnemyHalos(state.enemies, t);
    vfx.update(rawDt, t);
  }

  return {
    curve,
    pathLength,
    hydrateFromState,
    selectTowerType,
    selectPad,
    buildTower,
    upgradeSelectedTower,
    sellSelectedTower,
    getUpgradeCost,
    startNextWave,
    triggerSkyLanternStrike,
    toggleSpeed,
    updateRangeRing,
    update,
  };
}
