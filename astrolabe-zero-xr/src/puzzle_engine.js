// ASTROLABE ZERO — 3-Act Mechanical & Optical Puzzle Engine
// Act I: Align 3 concentric brass gear rings -> Unlock & slide out hidden gilded secret_drawer
// Act II: Deploy sapphire prism from drawer to P1 + rotate 3 optical prisms -> Refract volumetric gold beam into Star Core
// Act III: Core elevates -> Trigger celestial resonance -> Unfurl golden holographic Star Dome & celebratory clockwork spin!

import {
  CORE_BASE_Y,
  CORE_LIFT_Y,
  CORE_POS,
  DRAWER_SLIDE_Z,
  EMITTER_POS,
  LASER_Y,
  OST_PALETTE,
  PRISM_DEFS,
  RING_DEFS,
  STEP_ANGLE,
  STEP_COUNT,
} from "./config.js";
import {
  createCelestialDome,
  createSocketHalo,
  createStarFlare,
  createVolumetricBeam,
  enhanceMaterialForOST,
} from "./ost_materials.js";

function shortestAngleDiff(current, target) {
  let d = (target - current) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function createPuzzleEngine({
  ctx,
  state,
  stageLogical,
  templates,
  envMap,
  ostMode,
  audio,
  onStateChange,
}) {
  const T = ctx.THREE;

  function applyOSTMaterials(rootObj, rimColor = OST_PALETTE.brassRim, rimStrength = 0.34) {
    rootObj.traverse((o) => {
      if (o.isMesh && o.material) {
        const isGem =
          o.material.emissive &&
          (o.material.emissive.r + o.material.emissive.g + o.material.emissive.b > 0.02);
        enhanceMaterialForOST(T, o.material, {
          rimColor: isGem ? OST_PALETTE.sapphireRim : rimColor,
          rimStrength: isGem ? 0.62 : rimStrength,
          rimPower: isGem ? 2.1 : 2.9,
          ostMode,
          envMap,
        });
      }
    });
  }

  // ===========================================================================
  // 1. MOUNT OCTAGONAL GUNMETAL & BRASS BASE + ARTICULATED SECRET DRAWER
  // ===========================================================================
  const baseModel = templates.astrolabe_base.clone(true);
  baseModel.name = "astrolabe-base-model";
  baseModel.traverse((o) => {
    o.userData.noCollider = true;
    o.userData.noHighlight = true;
  });
  applyOSTMaterials(baseModel, OST_PALETTE.brassRim, 0.30);
  stageLogical.add(baseModel);

  const secretDrawer = baseModel.getObjectByName("secret_drawer");
  const drawerRestZ = secretDrawer ? secretDrawer.position.z : 1.52;

  // ===========================================================================
  // 2. MOUNT 3 CONCENTRIC ENGRAVED BRASS GEAR RINGS (Interactive Click + Drag!)
  // ===========================================================================
  const ringNodes = [];
  const ringCurrentAngles = RING_DEFS.map((r, i) => state.ringSteps[i] * STEP_ANGLE);
  const ringAlignBeams = [];
  const ringBeaconFlares = [];
  const emitterTipPos = new T.Vector3(0, 0.73, -1.36);

  for (const def of RING_DEFS) {
    const pivot = new T.Group();
    pivot.name = `ring-pivot-${def.id}`;
    pivot.rotation.y = ringCurrentAngles[def.id];
    stageLogical.add(pivot);

    const meshGroup = templates[def.assetKey].clone(true);
    meshGroup.name = `ring-model-${def.key}`;
    meshGroup.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
    });
    applyOSTMaterials(meshGroup, OST_PALETTE.brassRim, 0.36);
    pivot.add(meshGroup);

    // Precise annular torus collider so clicking/pinching anywhere on this specific ring hits ONLY this ring!
    const rMid = (def.rIn + def.rOut) * 0.5;
    const hitGeo = new T.TorusGeometry(rMid, 0.115, 8, 36);
    hitGeo.rotateX(Math.PI * 0.5);
    const hitMesh = new T.Mesh(hitGeo, new T.MeshBasicMaterial({ visible: false }));
    hitMesh.name = `ring-hit-${def.id}`;
    hitMesh.position.y = def.y + 0.04;
    pivot.add(hitMesh);

    // Distinct visible non-center click anchor on the front-left arc for deterministic accessibility & tests
    const anchorAngle = Math.PI * (0.68 + def.id * 0.14);
    const anchor = new T.Object3D();
    anchor.name = `ring-anchor-${def.id}`;
    anchor.position.set(Math.cos(anchorAngle) * rMid, def.y + 0.04, Math.sin(anchorAngle) * rMid);
    stageLogical.add(anchor);

    // Register unified near-poke / pinch / drag / ray / mouse interactable
    const it = ctx.add(hitMesh, {
      near: true,
      far: true,
      precise: true,
      highlight: true,
    });
    let dragAccum = 0;
    let dragTriggered = false;
    let lastDragX = 0;
    it.on("dragstart", (e) => {
      audio.ensure();
      dragAccum = 0;
      dragTriggered = false;
      lastDragX = e.point ? e.point.x : 0;
    });
    it.on("drag", (e) => {
      if (!e.point) return;
      const dx = e.point.x - lastDragX;
      lastDragX = e.point.x;
      dragAccum += dx;
      if (Math.abs(dragAccum) > 0.045) {
        const dir = dragAccum > 0 ? 1 : -1;
        dragAccum = 0;
        dragTriggered = true;
        rotateRing(def.id, dir);
      }
    });
    it.on("tap", () => {
      audio.ensure();
      if (!dragTriggered) {
        rotateRing(def.id, 1);
      }
      dragTriggered = false;
    });

    // Cyan-gold calibration alignment beam connecting 12 o'clock beacon to pointer when step === 0
    const alignBeam = createVolumetricBeam(T, {
      colorCore: 0xd8fbff,
      colorOuter: def.colorHex,
      radius: 0.026,
      ostMode,
      name: `ring-align-beam-${def.id}`,
    });
    stageLogical.add(alignBeam.mesh);
    ringAlignBeams.push(alignBeam);

    const flare = createStarFlare(T, {
      color: def.colorHex,
      size: 0.42,
      ostMode,
      name: `ring-beacon-flare-${def.id}`,
    });
    flare.mesh.position.set(0, def.beaconY + 0.08, -def.beaconRadius);
    flare.mesh.visible = false;
    pivot.add(flare.mesh);
    ringBeaconFlares.push(flare);

    ringNodes.push({ def, pivot, hitMesh, anchor });
  }

  // ===========================================================================
  // 3. MOUNT CENTRAL SAPPHIRE STAR CORE & DUAL GYROSCOPIC RINGS
  // ===========================================================================
  const coreGroup = new T.Group();
  coreGroup.name = "star-core-root";
  coreGroup.position.set(0, CORE_BASE_Y, 0);
  stageLogical.add(coreGroup);

  const coreModel = templates.star_core.clone(true);
  coreModel.name = "star-core-model";
  coreModel.traverse((o) => {
    o.userData.noCollider = true;
    o.userData.noHighlight = true;
  });
  applyOSTMaterials(coreModel, OST_PALETTE.sapphireRim, 0.48);
  coreGroup.add(coreModel);

  const coreGemNode = coreModel.getObjectByName("core_gem");
  const gyroRingA = coreModel.getObjectByName("gyro_ring_a");
  const gyroRingB = coreModel.getObjectByName("gyro_ring_b");

  // Interactive collider on Star Core for Act III resonance tap/poke
  const coreHitMesh = new T.Mesh(
    new T.SphereGeometry(0.45, 14, 10),
    new T.MeshBasicMaterial({ visible: false })
  );
  coreHitMesh.name = "star-core-hit";
  coreGroup.add(coreHitMesh);

  const coreIt = ctx.add(coreHitMesh, {
    near: true,
    far: true,
    precise: true,
    highlight: true,
  });
  coreIt.on("tap", () => {
    audio.ensure();
    triggerCoreResonance();
  });

  // Central sapphire starburst aura
  const coreFlare = createStarFlare(T, {
    color: 0x5be8ff,
    size: 1.15,
    ostMode,
    name: "star-core-flare",
  });
  coreFlare.mesh.visible = false;
  coreGroup.add(coreFlare.mesh);

  // ===========================================================================
  // 4. MOUNT 3 SAPPHIRE OPTICAL PRISMS (P1 starts tucked in secret_drawer!)
  // ===========================================================================
  const prismNodes = [];
  const prismCurrentYaws = PRISM_DEFS.map((p, i) => p.targetYaw + state.prismSteps[i] * STEP_ANGLE);
  const drawerStartLocal = new T.Vector3(0, 0.22, drawerRestZ + DRAWER_SLIDE_Z + 0.04);

  // Active prism selection halo ring
  const socketHalo = createSocketHalo(T, {
    radius: 0.34,
    color: OST_PALETTE.cyanBeam,
    ostMode,
    name: "active-prism-halo",
  });
  socketHalo.mesh.position.set(PRISM_DEFS[0].socketPos[0], PRISM_DEFS[0].socketPos[1] + 0.02, PRISM_DEFS[0].socketPos[2]);
  socketHalo.mesh.visible = false;
  stageLogical.add(socketHalo.mesh);

  // Guide flare hovering above the hidden prism when drawer pops open
  const drawerGuideFlare = createStarFlare(T, {
    color: 0x3cecff,
    size: 0.54,
    ostMode,
    name: "drawer-prism-flare",
  });
  drawerGuideFlare.mesh.visible = false;
  stageLogical.add(drawerGuideFlare.mesh);

  for (const pdef of PRISM_DEFS) {
    const pGroup = new T.Group();
    pGroup.name = `prism-group-${pdef.id}`;
    pGroup.position.set(pdef.socketPos[0], pdef.socketPos[1], pdef.socketPos[2]);
    pGroup.rotation.y = prismCurrentYaws[pdef.id];
    stageLogical.add(pGroup);

    const pModel = templates.prism_crystal.clone(true);
    pModel.name = `prism-model-${pdef.id}`;
    pModel.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
    });
    applyOSTMaterials(pModel, OST_PALETTE.sapphireRim, 0.44);
    pGroup.add(pModel);

    // Interactive collider for clicking/pinching each prism (deploys P1 if still in drawer, otherwise rotates +45°)
    const pHit = new T.Mesh(
      new T.CylinderGeometry(0.26, 0.26, 0.50, 12),
      new T.MeshBasicMaterial({ visible: false })
    );
    pHit.name = `prism-hit-${pdef.id}`;
    pHit.position.y = 0.24;
    pGroup.add(pHit);

    const pIt = ctx.add(pHit, {
      near: true,
      far: true,
      precise: true,
      highlight: true,
    });
    pIt.on("tap", () => {
      audio.ensure();
      if (pdef.id === 0 && !state.prismDeployed) {
        deployDrawerPrism();
      } else {
        selectPrism(pdef.id);
        rotatePrism(pdef.id, 1);
      }
    });

    // Refraction flare at prism optical center (y = 0.24 local -> LASER_Y = 0.90)
    const pFlare = createStarFlare(T, {
      color: OST_PALETTE.goldBeam,
      size: 0.58,
      ostMode,
      name: `prism-flare-${pdef.id}`,
    });
    pFlare.mesh.position.set(0, 0.24, 0);
    pFlare.mesh.visible = false;
    pGroup.add(pFlare.mesh);

    prismNodes.push({ def: pdef, group: pGroup, hitMesh: pHit, flare: pFlare });
  }

  // Dedicated clickable hitbox for the hidden drawer prism when open
  const drawerPrismHit = new T.Mesh(
    new T.SphereGeometry(0.28, 12, 10),
    new T.MeshBasicMaterial({ visible: false })
  );
  drawerPrismHit.name = "drawer-prism-hit";
  drawerPrismHit.position.set(0, 0.34, drawerRestZ + DRAWER_SLIDE_Z);
  stageLogical.add(drawerPrismHit);
  const drawerIt = ctx.add(drawerPrismHit, {
    near: true,
    far: true,
    precise: true,
    highlight: true,
  });
  drawerIt.on("tap", () => {
    audio.ensure();
    deployDrawerPrism();
  });

  // ===========================================================================
  // 5. VOLUMETRIC OPTICAL LASER BEAMS (4 Segments: E->P1, P1->P2, P2->P3, P3->Core)
  // ===========================================================================
  const laserBeams = [];
  for (let i = 0; i < 4; i++) {
    const beam = createVolumetricBeam(T, {
      colorCore: 0xfff8dc,
      colorOuter: i === 3 ? OST_PALETTE.cyanBeam : OST_PALETTE.goldBeam,
      radius: 0.048,
      ostMode,
      name: `optical-laser-${i}`,
    });
    stageLogical.add(beam.mesh);
    laserBeams.push(beam);
  }

  // ===========================================================================
  // 6. ACT III CELESTIAL HOLOGRAM STAR DOME
  // ===========================================================================
  const celestialDome = createCelestialDome(T, ostMode);
  stageLogical.add(celestialDome.group);

  // ===========================================================================
  // PUZZLE LOGIC & ACTIONS
  // ===========================================================================
  function setBanner(text, tone = "cyan") {
    state.bannerText = text;
    state.bannerTone = tone;
  }

  function rotateRing(index, delta = 1) {
    if (index < 0 || index >= RING_DEFS.length) return false;
    // During Act II/III rings are mechanically interlocked; in Act IV (unlocked) player can spin freely for fun!
    if (state.ringsLocked && !state.unlocked) {
      setBanner("Rings interlocked — align the sapphire prisms in Act II!", "gold");
      onStateChange?.();
      return false;
    }
    state.ringSteps[index] = (state.ringSteps[index] + delta + STEP_COUNT) % STEP_COUNT;
    state.moves += 1;
    const isAligned = state.ringSteps[index] === 0;
    audio.playBrassRatchet(index, isAligned);

    if (!state.ringsLocked) {
      const alignedCount = state.ringSteps.filter((s) => s === 0).length;
      if (alignedCount === 3) {
        state.ringsLocked = true;
        state.drawerOpen = true;
        state.act = 2;
        audio.setAct(2);
        audio.playDrawerOpen();
        setBanner("Secret drawer unlocked! Tap the sapphire prism inside to deploy", "gold");
      } else {
        setBanner(
          `Act I: ${RING_DEFS[index].name} turned (${alignedCount}/3 aligned to 12 o'clock)`,
          isAligned ? "gold" : "cyan"
        );
      }
    }
    onStateChange?.();
    return true;
  }

  function deployDrawerPrism() {
    if (!state.drawerOpen) {
      setBanner("Act I first: Align all 3 brass rings to open the secret drawer", "cyan");
      onStateChange?.();
      return false;
    }
    if (state.prismDeployed) {
      // Convenience: focus next unaligned prism
      const nextBad = state.prismSteps.findIndex((s) => s !== 0);
      if (nextBad >= 0) {
        state.selectedPrism = nextBad;
        setBanner(`Focused ${PRISM_DEFS[nextBad].label} — tap or press E to rotate +45°`, "cyan");
        onStateChange?.();
      }
      return false;
    }
    state.prismDeployed = true;
    state.selectedPrism = 0;
    state.moves += 1;
    audio.playPrismChime(0, false);
    recomputeOpticalPath();
    setBanner("Act II: Prism P1 seated! Aim P1 -> P2 -> P3 into the Star Core", "gold");
    onStateChange?.();
    return true;
  }

  function selectPrism(index) {
    state.selectedPrism = ((index % PRISM_DEFS.length) + PRISM_DEFS.length) % PRISM_DEFS.length;
    onStateChange?.();
  }

  function cycleSelectedPrism() {
    if (!state.prismDeployed && state.drawerOpen) {
      deployDrawerPrism();
      return;
    }
    selectPrism(state.selectedPrism + 1);
    const p = PRISM_DEFS[state.selectedPrism];
    setBanner(`Act II: Focused ${p.label} (${p.name}) — press E or Rotate +45°`, "cyan");
    onStateChange?.();
  }

  function rotatePrism(index = state.selectedPrism, delta = 1) {
    if (!state.drawerOpen) {
      setBanner("Act I: Align all 3 rings first to unlock the optical chamber", "cyan");
      onStateChange?.();
      return false;
    }
    if (!state.prismDeployed) {
      return deployDrawerPrism();
    }
    if (state.lasersComplete && !state.unlocked) {
      setBanner("Optical circuit complete! Tap the elevated Star Core or press Space!", "gold");
      onStateChange?.();
      return false;
    }
    const idx = ((index % PRISM_DEFS.length) + PRISM_DEFS.length) % PRISM_DEFS.length;
    state.selectedPrism = idx;
    state.prismSteps[idx] = (state.prismSteps[idx] + delta + STEP_COUNT) % STEP_COUNT;
    state.moves += 1;

    const prevLit = state.litSegments;
    recomputeOpticalPath();
    const isNowAligned = state.prismSteps[idx] === 0;
    audio.playPrismChime(idx, isNowAligned || state.litSegments > prevLit);

    if (state.lasersComplete) {
      if (state.act < 3) {
        state.act = 3;
        audio.setAct(3);
        audio.playCoreUnlock();
      }
      setBanner("Act III: Star Core unlocked & rising! Tap Core or press Space to resonate", "gold");
    } else {
      // Automatically advance selection hint if player just aligned current prism!
      if (isNowAligned) {
        const nextBad = state.prismSteps.findIndex((s) => s !== 0);
        if (nextBad >= 0) state.selectedPrism = nextBad;
      }
      const nextLabel = PRISM_DEFS[state.selectedPrism].label;
      setBanner(
        `Act II: Beam lock ${state.litSegments}/4 — aim ${nextLabel} (${isNowAligned ? "locked!" : "adjusting..."})`,
        isNowAligned ? "gold" : "cyan"
      );
    }
    onStateChange?.();
    return true;
  }

  function triggerCoreResonance() {
    if (!state.lasersComplete) {
      if (state.act === 1) {
        setBanner("Align all 3 brass rings first (1/2/3 or tap rings)", "cyan");
      } else if (!state.prismDeployed) {
        setBanner("Deploy the sapphire prism from the front drawer first!", "gold");
      } else {
        setBanner(`Complete the optical beam (${state.litSegments}/4) to unlock the Star Core!`, "gold");
      }
      onStateChange?.();
      return false;
    }
    if (state.unlocked) {
      // Replay resonance pulse chime on subsequent taps in unlocked sandbox mode
      audio.playCelestialFinale();
      return true;
    }
    state.coreResonated = true;
    state.unlocked = true;
    state.act = 4;
    state.moves += 1;
    audio.setAct(4);
    audio.playCelestialFinale();
    setBanner("✦ ASTROLABE UNLOCKED · Celestial Star Dome Awakened! ✦", "success");
    onStateChange?.();
    return true;
  }

  function recomputeOpticalPath() {
    if (!state.prismDeployed) {
      state.litSegments = 0;
      state.lasersComplete = false;
      return;
    }
    let lit = 1; // Segment 0: Emitter -> P1 is active as soon as P1 is deployed
    if (state.prismSteps[0] === 0) {
      lit = 2; // P1 -> P2
      if (state.prismSteps[1] === 0) {
        lit = 3; // P2 -> P3
        if (state.prismSteps[2] === 0) {
          lit = 4; // P3 -> Star Core!
        }
      }
    }
    state.litSegments = lit;
    state.lasersComplete = lit === 4;
  }

  // Hydrate visual state immediately on init / reload
  function hydrateFromState() {
    recomputeOpticalPath();
    audio.setAct(state.act);

    // Snap animations cleanly when reloading mid-game so calibration reload looks seamless
    if (state.drawerOpen && state.drawerAnim < 0.01) state.drawerAnim = 1;
    if (state.prismDeployed && state.prismDeployAnim < 0.01) state.prismDeployAnim = 1;
    if (state.lasersComplete && state.coreLiftAnim < 0.01) state.coreLiftAnim = 1;
    if (state.unlocked && state.domeAnim < 0.01) state.domeAnim = 1;

    for (let i = 0; i < RING_DEFS.length; i++) {
      ringCurrentAngles[i] = state.ringSteps[i] * STEP_ANGLE;
      ringNodes[i].pivot.rotation.y = ringCurrentAngles[i];
    }
    for (let i = 0; i < PRISM_DEFS.length; i++) {
      prismCurrentYaws[i] = PRISM_DEFS[i].targetYaw + state.prismSteps[i] * STEP_ANGLE;
      prismNodes[i].group.rotation.y = prismCurrentYaws[i];
    }
    update(0.016, 0.1, null);
  }

  // Temp vectors to avoid per-frame allocations
  const _vA = new T.Vector3();
  const _vB = new T.Vector3();
  const _dir = new T.Vector3();
  const _camWorld = new T.Vector3();

  function update(dt, t, camera) {
    const smooth = Math.min(1, dt * 10.5);

    // 1. Animate Concentric Brass Gear Rings + Alignment Calibration Beams
    for (let i = 0; i < RING_DEFS.length; i++) {
      const def = RING_DEFS[i];
      if (state.unlocked) {
        // Celebratory Antikythera planetary golden-ratio gear counter-rotation!
        const speeds = [0.34, -0.56, 0.92];
        ringCurrentAngles[i] += speeds[i] * dt;
      } else {
        const targetA = state.ringSteps[i] * STEP_ANGLE;
        ringCurrentAngles[i] += shortestAngleDiff(ringCurrentAngles[i], targetA) * smooth;
      }
      ringNodes[i].pivot.rotation.y = ringCurrentAngles[i];

      const aligned = state.ringSteps[i] === 0 && !state.prismDeployed && !state.unlocked;
      const beam = ringAlignBeams[i];
      const flare = ringBeaconFlares[i];
      if (aligned) {
        _vA.set(0, def.beaconY + 0.05, -def.beaconRadius);
        beam.setEndpoints(_vA, emitterTipPos);
        beam.uniforms.uTime.value = t;
        flare.mesh.visible = true;
        flare.uniforms.uTime.value = t;
      } else {
        beam.mesh.visible = false;
        flare.mesh.visible = false;
      }
    }

    // 2. Animate Secret Gilded Drawer slide-out along Three.js +Z
    const targetDrawer = state.drawerOpen ? 1 : 0;
    state.drawerAnim += (targetDrawer - state.drawerAnim) * Math.min(1, dt * 4.2);
    const easedDrawer = 1 - Math.pow(1 - state.drawerAnim, 3);
    if (secretDrawer) {
      secretDrawer.position.z = drawerRestZ + DRAWER_SLIDE_Z * easedDrawer;
    }

    // 3. Animate Prism P1 position (inside secret drawer -> graceful arc -> P1 optical socket!)
    const targetDeploy = state.prismDeployed ? 1 : 0;
    state.prismDeployAnim += (targetDeploy - state.prismDeployAnim) * Math.min(1, dt * 4.5);
    const dep = state.prismDeployAnim;
    const p1Node = prismNodes[0];
    const p1Socket = PRISM_DEFS[0].socketPos;
    const curDrawerZ = drawerRestZ + DRAWER_SLIDE_Z * easedDrawer;

    if (!state.prismDeployed && dep < 0.01) {
      // Resting snugly inside the secret drawer cradle!
      p1Node.group.position.set(0, 0.16, curDrawerZ + 0.02);
      p1Node.group.scale.setScalar(0.86);
      p1Node.group.visible = state.drawerAnim > 0.08;
      drawerPrismHit.position.set(0, 0.34, curDrawerZ + 0.02);
      drawerPrismHit.visible = state.drawerOpen && state.drawerAnim > 0.25;
      drawerGuideFlare.mesh.position.set(0, 0.48 + Math.sin(t * 4.0) * 0.04, curDrawerZ + 0.02);
      drawerGuideFlare.mesh.visible = state.drawerOpen && state.drawerAnim > 0.35;
      drawerGuideFlare.uniforms.uTime.value = t;
    } else {
      // Smooth parabolic leap from drawer into P1 socket
      const u = 1 - Math.pow(1 - dep, 3);
      const arcLift = Math.sin(u * Math.PI) * 0.72;
      drawerStartLocal.set(0, 0.16, curDrawerZ + 0.02);
      p1Node.group.position.set(
        T.MathUtils.lerp(drawerStartLocal.x, p1Socket[0], u),
        T.MathUtils.lerp(drawerStartLocal.y, p1Socket[1], u) + arcLift,
        T.MathUtils.lerp(drawerStartLocal.z, p1Socket[2], u)
      );
      p1Node.group.scale.setScalar(T.MathUtils.lerp(0.86, 1.0, u));
      p1Node.group.visible = true;
      drawerPrismHit.visible = false;
      drawerGuideFlare.mesh.visible = false;
    }

    // 4. Animate Prism rotations & live 3D Volumetric Optical Laser Tracing
    for (let i = 0; i < PRISM_DEFS.length; i++) {
      const targetYaw = PRISM_DEFS[i].targetYaw + state.prismSteps[i] * STEP_ANGLE;
      prismCurrentYaws[i] += shortestAngleDiff(prismCurrentYaws[i], targetYaw) * smooth;
      prismNodes[i].group.rotation.y = prismCurrentYaws[i];
    }

    // Active prism reticle halo in Act II
    if (state.act === 2 && state.prismDeployed && !state.lasersComplete) {
      const sp = PRISM_DEFS[state.selectedPrism].socketPos;
      socketHalo.mesh.position.set(sp[0], sp[1] + 0.02, sp[2]);
      socketHalo.mesh.visible = true;
      socketHalo.uniforms.uTime.value = t;
    } else {
      socketHalo.mesh.visible = false;
    }

    // Trace the 4 optical laser beam segments in real time!
    const coreTargetY = T.MathUtils.lerp(CORE_BASE_Y, CORE_LIFT_Y, state.coreLiftAnim);
    const beamActive = state.prismDeployed && state.prismDeployAnim > 0.65;

    for (let i = 0; i < 4; i++) {
      laserBeams[i].mesh.visible = false;
      laserBeams[i].uniforms.uTime.value = t;
    }
    for (let i = 0; i < 3; i++) {
      prismNodes[i].flare.mesh.visible = false;
      prismNodes[i].flare.uniforms.uTime.value = t;
    }

    if (beamActive) {
      // Segment 0: Emitter -> P1 (always lit once P1 deployed!)
      _vA.set(EMITTER_POS[0], EMITTER_POS[1], EMITTER_POS[2]);
      _vB.set(PRISM_DEFS[0].opticalPos[0], PRISM_DEFS[0].opticalPos[1], PRISM_DEFS[0].opticalPos[2]);
      laserBeams[0].setEndpoints(_vA, _vB);
      prismNodes[0].flare.mesh.visible = true;

      // Segments 1, 2, 3: each lit prism emits along its real live yaw!
      let upstreamLit = true;
      for (let pi = 0; pi < 3; pi++) {
        if (!upstreamLit) break;
        const pdef = PRISM_DEFS[pi];
        const yaw = prismCurrentYaws[pi];
        _vA.set(pdef.opticalPos[0], pdef.opticalPos[1], pdef.opticalPos[2]);

        const isAligned = state.prismSteps[pi] === 0;
        const angleErr = Math.abs(shortestAngleDiff(yaw, pdef.targetYaw));

        if (isAligned && angleErr < 0.06) {
          // Locked straight onto next optical target!
          if (pi === 2) {
            _vB.set(CORE_POS[0], coreTargetY, CORE_POS[2]);
          } else {
            _vB.set(pdef.targetPos[0], pdef.targetPos[1], pdef.targetPos[2]);
            prismNodes[pi + 1].flare.mesh.visible = true;
          }
          laserBeams[pi + 1].uniforms.uOuterColor.value.setHex(
            state.lasersComplete ? OST_PALETTE.cyanBeam : OST_PALETTE.goldBeam
          );
          laserBeams[pi + 1].setEndpoints(_vA, _vB);
        } else {
          // Real-time sweeping deflected laser along prism's current facing (-Z rotated by yaw)!
          _dir.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
          _vB.copy(_vA).addScaledVector(_dir, 1.55);
          laserBeams[pi + 1].uniforms.uOuterColor.value.setHex(OST_PALETTE.goldBeam);
          laserBeams[pi + 1].setEndpoints(_vA, _vB);
          upstreamLit = false;
        }
      }
    }

    // 5. Animate Central Sapphire Star Core elevation & dual-axis gyro rings
    const targetLift = state.lasersComplete ? 1 : 0;
    state.coreLiftAnim += (targetLift - state.coreLiftAnim) * Math.min(1, dt * 3.0);
    const liftEase = 1 - Math.pow(1 - state.coreLiftAnim, 3);
    const hoverBob = state.lasersComplete ? Math.sin(t * 2.4) * 0.045 : 0;
    coreGroup.position.y = T.MathUtils.lerp(CORE_BASE_Y, CORE_LIFT_Y, liftEase) + hoverBob;

    const gyroSpeed = state.unlocked ? 2.1 : state.lasersComplete ? 1.15 : 0.28;
    if (coreGemNode) {
      coreGemNode.rotation.y = t * gyroSpeed * 0.7;
    }
    if (gyroRingA) {
      gyroRingA.rotation.x = 0.45 + t * gyroSpeed * 0.9;
      gyroRingA.rotation.y = t * gyroSpeed * 0.55;
    }
    if (gyroRingB) {
      gyroRingB.rotation.y = -t * gyroSpeed * 0.82;
      gyroRingB.rotation.z = Math.sin(t * 0.7) * 0.28;
    }

    coreFlare.mesh.visible = state.lasersComplete || state.unlocked;
    if (coreFlare.mesh.visible) {
      coreFlare.uniforms.uTime.value = t;
      const flareScale = state.unlocked ? 1.45 + 0.15 * Math.sin(t * 3.5) : 0.95 + 0.12 * Math.sin(t * 5.0);
      coreFlare.mesh.scale.setScalar(flareScale);
    }

    // 6. Animate Act III Holographic Celestial Star Dome
    const targetDome = state.unlocked ? 1 : 0;
    state.domeAnim += (targetDome - state.domeAnim) * Math.min(1, dt * 2.6);
    celestialDome.update(t, 1 - Math.pow(1 - state.domeAnim, 3));

    // Billboard starburst flares cleanly toward camera for crisp 3D depth
    if (camera) {
      camera.getWorldPosition(_camWorld);
      for (const fl of ringBeaconFlares) {
        if (fl.mesh.visible) fl.mesh.lookAt(_camWorld);
      }
      for (const pn of prismNodes) {
        if (pn.flare.mesh.visible) pn.flare.mesh.lookAt(_camWorld);
      }
      if (coreFlare.mesh.visible) coreFlare.mesh.lookAt(_camWorld);
      if (drawerGuideFlare.mesh.visible) drawerGuideFlare.mesh.lookAt(_camWorld);
    }
  }

  return {
    rotateRing,
    deployDrawerPrism,
    selectPrism,
    cycleSelectedPrism,
    rotatePrism,
    triggerCoreResonance,
    recomputeOpticalPath,
    hydrateFromState,
    update,
    nodes: {
      baseModel,
      secretDrawer,
      ringNodes,
      prismNodes,
      coreGroup,
      laserBeams,
      celestialDome,
    },
  };
}
