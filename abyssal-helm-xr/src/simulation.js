// ABYSSAL HELM XR — Core 3,000m Deep-Sea Dive Simulation
// - Seamless dual-tile basalt hydrothermal canyon cruise (3 zero-motion-sickness speed notches)
// - 3D spherical cyan-teal sonar pulse illuminating 2–14 m canyon contours & pinging hidden leviathans
// - 3 vertex-shader-animated bioluminescent creatures gliding cleanly through central 35° view cone
// - Cyan-gold spiral ecological scanner beam with 100% sample capture celebration + Abyssal Archive unlock
// - Gentle hydrothermal plume proximity warning with smooth lateral helm steering (A/D)

import {
  BASE_DEPTH_METERS,
  CANYON_TILE_LEN,
  CREATURE_SPECS,
  MAX_SONAR_RANGE,
  OST_PALETTE,
  SCAN_DURATION,
  SONAR_SPEED,
  THERMAL_VENTS,
  THROTTLE_NOTCHES,
} from "./config.js";
import {
  createPlanktonAndVFX,
  createScanBeam,
  createSonarPulseShell,
  enhanceCreatureBioShader,
  enhanceTerrainSonarMaterial,
} from "./abyssal_shaders.js";

export function createAbyssalSimulation({
  ctx,
  oceanGroup,
  state,
  templates,
  envMap,
  ostMode,
  audio,
  getMuzzleWorldPos,
  getSonarOrbWorldPos,
  onStateChange,
}) {
  const T = ctx.THREE;

  // Shared GPU Uniforms for 3D Spherical Sonar Wave across canyon walls & creatures
  const sharedSonar = {
    uSonarOrigin: { value: new T.Vector3(0, 1.5, 0) },
    uSonarRadius: { value: 0.0 },
    uSonarIntensity: { value: 0.0 },
    uTime: { value: 0.0 },
  };

  // 1. Two Seamless Looping Basalt Hydrothermal Canyon Tiles (open-top, zero pop!)
  const canyonRoot = new T.Group();
  canyonRoot.name = "abyssal-canyon-root";
  oceanGroup.add(canyonRoot);

  const canyonTiles = [];
  for (let i = 0; i < 2; i++) {
    const tile = templates.abyssal_vent_terrain.clone(true);
    tile.name = `abyssal-canyon-tile-${i}`;
    tile.position.set(0, -3.1, -10.0 - i * CANYON_TILE_LEN);
    tile.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        enhanceTerrainSonarMaterial(T, o.material, sharedSonar, { ostMode, envMap });
      }
    });
    canyonRoot.add(tile);
    canyonTiles.push(tile);
  }

  // 2. Visible Expanding 3D Spherical Sonar Pulse Shell
  const sonarShell = createSonarPulseShell(T, ostMode);
  oceanGroup.add(sonarShell.mesh);

  // 3. Cyan-Gold Spiral Bio-Scanner Beam & Target Lock Ring
  const scanBeam = createScanBeam(T, ostMode);
  oceanGroup.add(scanBeam.group);
  oceanGroup.add(scanBeam.lockRing);

  // 4. Instanced Plankton Marine Snow + Bio-Curtain & Thermal Plume VFX (ZERO PointsMaterial!)
  const vfx = createPlanktonAndVFX(T, oceanGroup, ostMode);

  // 5. Spawn 3 Bioluminescent Abyssal Leviathans with 0-Bone Organic Swim Vertex Shaders
  const creatures = [];
  const beaconGeo = new T.RingGeometry(0.38, 0.46, 24);
  for (const spec of CREATURE_SPECS) {
    const holder = new T.Group();
    holder.name = `creature-${spec.id}`;
    holder.position.set(spec.orbitCenter.x, spec.orbitCenter.y, spec.orbitCenter.z);
    oceanGroup.add(holder);

    const model = templates[spec.assetKey].clone(true);
    model.name = `creature-mesh-${spec.id}`;
    model.scale.setScalar(spec.scale);
    const bioUniforms = [];
    model.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        const u = enhanceCreatureBioShader(T, o.material, sharedSonar, {
          bioMode: spec.bioMode,
          rimColor: spec.rimHex,
          ostMode,
          envMap,
        });
        if (u) bioUniforms.push(u);
      }
    });
    holder.add(model);

    // Subtle sonar-pinged holographic beacon ring around creature
    const beaconMat = new T.MeshBasicMaterial({
      color: spec.accentHex,
      transparent: true,
      opacity: 0.0,
      blending: T.AdditiveBlending,
      depthWrite: false,
      side: T.DoubleSide,
    });
    const beacon = new T.Mesh(beaconGeo, beaconMat);
    beacon.name = `creature-beacon-${spec.id}`;
    beacon.userData.noCollider = true;
    beacon.userData.noHighlight = true;
    holder.add(beacon);

    // Generous invisible collider sphere on each leviathan for effortless ray/mouse/hand targeting!
    const hitRadius = spec.id === "whale" ? 1.15 : spec.id === "manta" ? 0.92 : 0.78;
    const hitMesh = new T.Mesh(
      new T.SphereGeometry(hitRadius, 12, 10),
      new T.MeshBasicMaterial({ visible: false })
    );
    hitMesh.name = `creature-hit-${spec.id}`;
    holder.add(hitMesh);

    const it = ctx.add(hitMesh, {
      near: false,
      far: true,
      precise: true,
      highlight: false,
    });
    it.on("tap", () => {
      audio?.ensure();
      startScanningCreature(spec.id);
    });
    it.on("press", () => {
      audio?.ensure();
      startScanningCreature(spec.id);
    });

    creatures.push({
      spec,
      group: holder,
      model,
      beacon,
      beaconMat,
      bioUniforms,
      prevPos: holder.position.clone(),
      lookQuat: new T.Quaternion(),
    });
  }

  // Runtime transient helpers (ZERO per-frame heap allocations)
  let manualScanHeld = false;
  let scanSoundTimer = 0;
  let thermalSoundTimer = 0;
  let thermalEmberTimer = 0;
  let lastNotifiedThrottle = state.throttleLevel;
  let lastNotifiedThermal = state.thermalWarning;
  const _wOrigin = new T.Vector3();
  const _lOrigin = new T.Vector3();
  const _lTarget = new T.Vector3();
  const _vel = new T.Vector3();
  const _fwd = new T.Vector3(0, 0, -1);

  function setStatus(text, tone = "cyan") {
    if (state.statusLine !== text || state.statusTone !== tone) {
      state.statusLine = text;
      state.statusTone = tone;
      onStateChange?.();
    }
  }

  function setThrottle(level) {
    const next = Math.max(0, Math.min(2, level | 0));
    if (next !== state.throttleLevel) {
      state.throttleLevel = next;
      audio?.setThrottleLevel(next);
      audio?.playLeverRatchet(next);
      const notch = THROTTLE_NOTCHES[next];
      setStatus(`THRUST ${notch.label} · Depth ${Math.round(state.depthMeters)}m`, next === 2 ? "gold" : "cyan");
      onStateChange?.();
    } else {
      audio?.playLeverRatchet(next);
    }
  }

  function stepThrottle(delta) {
    setThrottle(state.throttleLevel + delta);
  }

  function cycleThrottle() {
    setThrottle((state.throttleLevel + 1) % 3);
  }

  function steerHelm(dir) {
    state.helmYawOffset = T.MathUtils.clamp(state.helmYawOffset + dir * 0.55, -1.75, 1.75);
    audio?.playLeverRatchet(1);
    onStateChange?.();
  }

  function triggerSonar() {
    audio?.ensure();
    audio?.playSonarPing();
    state.sonarCount += 1;
    state.sonarWaveActive = true;
    state.sonarRadius = 0.35;
    state.sonarAge = 0;
    sonarShell.mesh.visible = true;

    const wPos = getSonarOrbWorldPos ? getSonarOrbWorldPos(_wOrigin) : _wOrigin.set(0, 1.5, 0);
    sharedSonar.uSonarOrigin.value.copy(wPos);
    oceanGroup.worldToLocal(_lOrigin.copy(wPos));
    sonarShell.mesh.position.copy(_lOrigin);
    sonarShell.mesh.scale.setScalar(0.35);

    // Highlight sonar beacons on all unscanned creatures!
    for (const spec of CREATURE_SPECS) {
      const sp = state.specimens[spec.id];
      sp.pinged = true;
      sp.pingGlow = 1.0;
    }

    setStatus(`SONAR PING #${state.sonarCount} · 3 Bio-Signatures Illuminated`, "cyan");
    onStateChange?.();
  }

  function pickNextScanTarget() {
    // Prefer unscanned species in natural discovery order: Jelly -> Manta -> Whale
    for (const c of creatures) {
      if (!state.specimens[c.spec.id].scanned) return c.spec.id;
    }
    return creatures[0]?.spec.id || null;
  }

  function startScanningCreature(creatureId = null) {
    const id = creatureId || pickNextScanTarget();
    if (!id) return;
    const sp = state.specimens[id];
    const spec = CREATURE_SPECS.find((s) => s.id === id);
    if (!sp || !spec) return;

    state.lockedCreatureId = id;
    state.scanningActive = true;
    state.autoScanLatch = true;
    if (sp.scanned) {
      setStatus(`${spec.nameZh} (${spec.code}) Already Archived · Lock Next`, "gold");
      // Auto-advance to any remaining unscanned creature so players never get stuck!
      const nextUnscanned = CREATURE_SPECS.find((s) => !state.specimens[s.id].scanned);
      if (nextUnscanned) {
        state.lockedCreatureId = nextUnscanned.id;
        setStatus(`SCANNING ${nextUnscanned.nameZh} (${nextUnscanned.code})...`, "cyan");
      }
    } else {
      setStatus(`SCANNING ${spec.nameZh} (${spec.code})...`, "cyan");
    }
    audio?.playScanPulse(sp.progress);
    onStateChange?.();
  }

  function triggerScan() {
    audio?.ensure();
    startScanningCreature(null);
  }

  function setManualScanHeld(held) {
    manualScanHeld = Boolean(held);
    if (held) {
      startScanningCreature(state.lockedCreatureId && !state.specimens[state.lockedCreatureId]?.scanned ? state.lockedCreatureId : null);
    }
  }

  function completeSpecimen(entry) {
    const sp = state.specimens[entry.spec.id];
    if (sp.scanned) return;
    sp.progress = 1.0;
    sp.scanned = true;
    state.scannedCount = CREATURE_SPECS.filter((s) => state.specimens[s.id].scanned).length;
    state.scanningActive = false;
    state.autoScanLatch = false;

    // Celebration bioluminescent curtain particle burst at the creature's position!
    const p = entry.group.position;
    vfx.spawnBioCurtain(p.x, p.y, p.z, entry.spec.accentHex, 52, 2.8);
    vfx.spawnBioCurtain(p.x, p.y, p.z, 0xffd166, 24, 2.2);

    if (state.scannedCount >= CREATURE_SPECS.length) {
      state.expeditionComplete = true;
      audio?.playWhaleChord(true);
      setStatus("ABYSSAL ARCHIVE COMPLETE · 3/3 Deep-Sea Specimens Unlocked!", "gold");
      // Grand celebratory shimmer around front viewport
      vfx.spawnBioCurtain(0.2, 0.3, -3.4, 0x35f6ff, 44, 2.1);
      vfx.spawnBioCurtain(0.8, 0.5, -3.6, 0xd458ff, 34, 2.0);
    } else {
      audio?.playWhaleChord(false);
      setStatus(`SAMPLED ${entry.spec.nameZh} (${state.scannedCount}/3) · Lock Next!`, "gold");
    }
    onStateChange?.();
  }

  function update(dt, t, heldKeys) {
    sharedSonar.uTime.value = t;

    // 1. Smooth helm lateral steering from A/D keys
    const prevLat = state.helmYawOffset;
    if (heldKeys) {
      if (heldKeys.has("a")) state.helmYawOffset = T.MathUtils.clamp(state.helmYawOffset - dt * 1.45, -1.75, 1.75);
      if (heldKeys.has("d")) state.helmYawOffset = T.MathUtils.clamp(state.helmYawOffset + dt * 1.45, -1.75, 1.75);
    }
    const latDelta = state.helmYawOffset - prevLat;

    // 2. Advance submarine forward through seamless dual-tile basalt canyon
    const notch = THROTTLE_NOTCHES[state.throttleLevel] || THROTTLE_NOTCHES[0];
    const dz = notch.speedZ * dt;
    state.distanceTraveled += dz;
    state.depthMeters = BASE_DEPTH_METERS + Math.sin(state.distanceTraveled * 0.04) * 48 + state.distanceTraveled * 1.35;

    canyonRoot.position.x = -state.helmYawOffset;
    const scrollZ = state.distanceTraveled % CANYON_TILE_LEN;
    canyonTiles[0].position.z = -10.0 + scrollZ;
    canyonTiles[1].position.z = -10.0 - CANYON_TILE_LEN + scrollZ;

    // 3. Gentle Hydrothermal Plume Warning Detection + Rising Thermal Embers
    let nearestThermal = 0;
    thermalEmberTimer -= dt;
    for (const tile of canyonTiles) {
      for (const vent of THERMAL_VENTS) {
        const vx = vent.x - state.helmYawOffset;
        const vz = tile.position.z + vent.z;
        if (vz > -11.5 && vz < -1.5 && thermalEmberTimer <= 0) {
          vfx.spawnThermalEmber(vx, -1.4, vz);
        }
        // Check if a vent lies right ahead along our path
        if (vz > -7.2 && vz < -2.2 && Math.abs(vx) < vent.warnRadius) {
          const prox = 1.0 - Math.abs(vx) / vent.warnRadius;
          nearestThermal = Math.max(nearestThermal, prox);
        }
      }
    }
    if (thermalEmberTimer <= 0) thermalEmberTimer = 0.24;

    state.thermalWarning = nearestThermal > 0.22 && state.throttleLevel > 0;
    state.thermalIntensity = state.thermalWarning ? nearestThermal : 0;
    if (state.thermalWarning) {
      thermalSoundTimer -= dt;
      if (thermalSoundTimer <= 0) {
        audio?.playThermalAlert();
        thermalSoundTimer = 1.85;
      }
      if (!lastNotifiedThermal) {
        setStatus("THERMAL PLUME AHEAD · Ease Throttle or Steer (A/D)", "warn");
      }
    } else if (lastNotifiedThermal && !state.scanningActive) {
      setStatus(`CLEAR CHANNEL · Depth ${Math.round(state.depthMeters)}m`, "cyan");
    }
    lastNotifiedThermal = state.thermalWarning;

    // 4. Update Expanding 3D Spherical Sonar Wave
    if (state.sonarWaveActive) {
      state.sonarAge += dt;
      state.sonarRadius += SONAR_SPEED * dt;
      const u = Math.min(1, state.sonarRadius / MAX_SONAR_RANGE);
      const fade = Math.pow(1.0 - u, 1.15);
      sharedSonar.uSonarRadius.value = state.sonarRadius;
      sharedSonar.uSonarIntensity.value = fade;

      sonarShell.mesh.visible = fade > 0.01;
      sonarShell.mesh.scale.setScalar(state.sonarRadius);
      sonarShell.uniforms.uProgress.value = u;
      sonarShell.uniforms.uIntensity.value = fade;
      sonarShell.uniforms.uTime.value = t;

      if (state.sonarRadius >= MAX_SONAR_RANGE) {
        state.sonarWaveActive = false;
        sharedSonar.uSonarIntensity.value = 0.0;
        sonarShell.mesh.visible = false;
        onStateChange?.();
      }
    }

    // 5. Update 3 Bioluminescent Creatures (graceful forward 35° view-cone glides + 0-bone swim shader)
    for (const c of creatures) {
      const s = c.spec;
      const sp = state.specimens[s.id];
      const pt = t + s.phase;
      // Keep creatures gracefully weaving across the open central/right viewport!
      const nx = s.orbitCenter.x + Math.sin(pt * s.orbitFreq.x) * s.orbitAmp.x - state.helmYawOffset * 0.25;
      const ny = s.orbitCenter.y + Math.sin(pt * s.orbitFreq.y) * s.orbitAmp.y;
      const nz = s.orbitCenter.z + Math.cos(pt * s.orbitFreq.z) * s.orbitAmp.z;

      c.prevPos.copy(c.group.position);
      c.group.position.set(nx, ny, nz);

      if (s.bioMode !== "jelly") {
        _vel.subVectors(c.group.position, c.prevPos);
        if (_vel.lengthSq() > 1e-8) {
          _vel.normalize();
          c.lookQuat.setFromUnitVectors(_fwd, _vel);
          c.model.quaternion.slerp(c.lookQuat, Math.min(1, dt * 3.2));
        }
      } else {
        c.model.rotation.y = t * 0.35;
        c.model.rotation.z = Math.sin(t * 0.8 + s.phase) * 0.14;
      }

      // Decay sonar ping flash smoothly
      if (sp.pingGlow > 0) sp.pingGlow = Math.max(0, sp.pingGlow - dt * 0.18);

      // Update creature GPU uniforms (0-bone swim time, sonar glow, scan progress!)
      for (const u of c.bioUniforms) {
        u.uBioTime.value = t + s.phase;
        u.uPingFlash.value = sp.pingGlow;
        u.uScanProgress.value = sp.scanned ? 0.0 : sp.progress;
        u.uScanComplete.value = sp.scanned ? 1.0 : 0.0;
      }

      // Holographic beacon ring rotates gently around pinged or currently-locked creatures
      const showBeacon = sp.pinged || state.lockedCreatureId === s.id;
      c.beacon.visible = showBeacon;
      if (showBeacon) {
        c.beacon.rotation.z = t * (sp.scanned ? 0.6 : 1.8);
        c.beaconMat.opacity = sp.scanned
          ? 0.28
          : (0.42 + 0.32 * Math.sin(t * 5.0 + s.phase)) * (ostMode ? 1.15 : 0.9);
        c.beaconMat.color.setHex(sp.scanned ? 0x52ffbe : s.accentHex);
      }
    }

    // 6. Active Bio-Scanner Beam & Ecological Sampling Progress
    const activeScan = state.scanningActive || manualScanHeld || (heldKeys && heldKeys.has(" "));
    if (activeScan && state.lockedCreatureId) {
      const target = creatures.find((c) => c.spec.id === state.lockedCreatureId);
      const sp = target ? state.specimens[target.spec.id] : null;
      if (target && sp && !sp.scanned) {
        state.scanningActive = true;
        sp.progress = Math.min(1.0, sp.progress + dt / SCAN_DURATION);

        // Compute exact local-space beam endpoints (origin at scanner muzzle -> creature center)
        const wMuzzle = getMuzzleWorldPos ? getMuzzleWorldPos(_wOrigin) : _wOrigin.set(0.2, 1.4, -0.4);
        oceanGroup.worldToLocal(_lOrigin.copy(wMuzzle));
        _lTarget.copy(target.group.position);
        scanBeam.updateBeam(_lOrigin, _lTarget, sp.progress, t);

        scanSoundTimer -= dt;
        if (scanSoundTimer <= 0) {
          audio?.playScanPulse(sp.progress);
          scanSoundTimer = 0.26;
        }

        if (sp.progress >= 1.0) {
          completeSpecimen(target);
          scanBeam.hide();
        }
      } else {
        state.scanningActive = false;
        state.autoScanLatch = false;
        scanBeam.hide();
      }
    } else {
      state.scanningActive = false;
      scanBeam.hide();
    }

    // 7. Update Instanced Plankton Marine Snow & Burst Particles
    vfx.update(dt, t, notch.speedZ, latDelta);

    // Sync HUD gently when depth changes noticeably
    if (lastNotifiedThrottle !== state.throttleLevel || (notch.speedZ > 0 && Math.floor(t * 2) !== Math.floor((t - dt) * 2))) {
      lastNotifiedThrottle = state.throttleLevel;
      onStateChange?.();
    }
  }

  return {
    creatures,
    sharedSonar,
    setThrottle,
    stepThrottle,
    cycleThrottle,
    steerHelm,
    triggerSonar,
    triggerScan,
    startScanningCreature,
    setManualScanHeld,
    update,
  };
}
