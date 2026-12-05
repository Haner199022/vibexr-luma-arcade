// Lantern Guard XR — vibeXR World Entrypoint (Tuned for VITURE Luma Ultra 52° 6DoF + Hand Tracking)
// Strictly adheres to vibeXR framework red lines: zero edits to framework code, clean exit, idempotent init.

import {
  BOARD_PHYSICAL_H,
  BOARD_PHYSICAL_W,
  CORE_POS,
  OST_PALETTE,
  PAD_COORDS,
  SKY_LANTERN_MAX_ENERGY,
  WORLD_ID,
  WORLD_SCALE,
  WORLD_TITLE,
} from "./config.js";
import {
  parseFreshTemplates,
  persistentState,
  preloadAllBuffers,
  resetPersistentState,
} from "./state.js";
import {
  createCloudRing,
  createLightPoolMaterial,
  createStarPathRibbon,
  createStudioEnvMap,
  enhanceMaterialForOST,
} from "./ost_materials.js";
import { createVFXSystem } from "./vfx.js";
import { createSimulation } from "./simulation.js";
import { createTacticalConsole } from "./ui_hud.js";
import { createSpatialAudio } from "./audio_xr.js";

const { app } = window.VXR;

function getDisplay(ctx) {
  const base = ctx.app.display || window.VIBEXR_DISPLAY || { kind: "desktop", ost: false, fitDistance: () => 0.8 };
  // Also honor ?display=ost and ?ost=WxH during desktop preview (vibexr-display classifies on XR sessionstart)
  const qs = new URLSearchParams(location.search);
  const urlOst = qs.get("display") === "ost" || qs.has("ost");
  if (urlOst && !base.ost) {
    return {
      ...base,
      kind: "ost",
      ost: true,
      fitDistance: typeof base.fitDistance === "function" ? base.fitDistance.bind(base) : () => 0.78,
    };
  }
  return base;
}

function getHorizontalForward(T, appRef, isXR) {
  const q = isXR ? appRef.input.headQuat : appRef.camera.quaternion;
  const f = new T.Vector3(0, 0, -1).applyQuaternion(q);
  f.y = 0;
  if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
  return f.normalize();
}

function buildSkyLanternMesh(T, templates, envMap, ostMode) {
  const g = new T.Group();
  g.name = "sky-lantern-orb";

  // Use our newly sculpted hexagonal Song palace lantern GLB!
  const model = templates.sky_lantern.clone(true);
  model.scale.setScalar(0.92);
  model.traverse((o) => {
    if (o.isMesh && o.material) {
      enhanceMaterialForOST(T, o.material, {
        rimColor: 0xffd770,
        rimStrength: 0.48,
        rimPower: 2.2,
        ostMode,
        envMap,
      });
    }
  });
  g.add(model);

  // Delicate double concentric golden star-ring aura when 100% charged
  const halo = new T.Group();
  halo.userData.noCollider = true;
  halo.userData.noHighlight = true;
  const r1 = new T.Mesh(
    new T.TorusGeometry(1.18, 0.04, 8, 32),
    new T.MeshBasicMaterial({
      color: 0xffdf7a,
      transparent: true,
      opacity: 0.88,
      blending: T.AdditiveBlending,
      depthWrite: false,
    })
  );
  r1.rotation.x = Math.PI * 0.5;
  r1.userData.noCollider = true;
  r1.userData.noHighlight = true;
  halo.add(r1);
  g.add(halo);

  return { group: g, halo };
}

const LanternGuardXR = {
  id: WORLD_ID,
  title: WORLD_TITLE,
  claimKeys: "123 fm", // 1/2/3 tower select, Space start wave, F speed toggle, M mute

  // Per-session runtime handles cleaned up in exit(ctx)
  _rt: null,

  async init(ctx) {
    const T = ctx.THREE;
    const disp = getDisplay(ctx);
    const ostMode = Boolean(disp.ost || disp.kind === "ost" || disp.simulated);
    const isXR = Boolean(ctx.session);

    // Report loading step safely if hosted on vibexr.io hub (rules U11 & 65a)
    let loadStep = null;
    let loadDone = false;
    try {
      if (window.VIBEXR_LOADING && typeof window.VIBEXR_LOADING.step === "function") {
        loadStep = window.VIBEXR_LOADING.step("Loading Cloud Cliff 3D assets");
      }
    } catch (_) {}

    // Create minimal runtime bag early so exit() can always clean up even if init() is aborted mid-await
    const rt = {
      envRT: null,
      prevToneMapping: null,
      prevExposure: null,
      audio: null,
      keyListener: null,
      sim: null,
      ui: null,
      stageGroup: null,
      stageLogical: null,
      padPools: [],
      corePool: null,
      pathUniforms: null,
      cloudUniforms: null,
      skyLantern: null,
      lanternTargetRing: null,
      lanternDragging: false,
      coreMesh: null,
      titleLabel: null,
      finishLoad: () => {
        if (loadStep && !loadDone) {
          loadDone = true;
          try { loadStep.done(); } catch (_) {}
        }
      },
    };
    this._rt = rt;

    // 1. Preload raw GLB buffers once (cached across reloads) and parse fresh GPU templates for this init()
    await preloadAllBuffers();
    if (ctx.app.worlds.ctx !== ctx) {
      rt.finishLoad();
      return; // World reloaded mid-fetch; abort cleanly
    }
    const templates = await parseFreshTemplates();
    if (ctx.app.worlds.ctx !== ctx) {
      rt.finishLoad();
      return;
    }

    // 2. Backdrop, Cinematic ACES Tone Mapping (restored cleanly in exit) & 3-Point Studio Lighting
    if (ostMode) {
      ctx.app.setBackdrop?.(null);
      if (ctx.app.backdrop) ctx.app.backdrop.visible = false;
    } else {
      ctx.app.setBackdrop?.(OST_PALETTE.vstSky);
    }
    rt.prevToneMapping = ctx.app.renderer.toneMapping;
    rt.prevExposure = ctx.app.renderer.toneMappingExposure;
    ctx.app.renderer.toneMapping = T.ACESFilmicToneMapping;
    ctx.app.renderer.toneMappingExposure = ostMode ? 1.18 : 1.06;

    const envRT = createStudioEnvMap(T, ctx.app.renderer);
    rt.envRT = envRT;

    // 3-point shadowless cinematic Song lighting: warm amber key + cool jade rim + soft sky fill
    const hemi = new T.HemisphereLight(0xaadfee, 0x3b4d4a, ostMode ? 0.92 : 0.72);
    ctx.root.add(hemi);
    const keyLight = new T.DirectionalLight(0xffe0ad, ostMode ? 2.15 : 1.90);
    keyLight.position.set(2.2, 3.4, 1.5);
    ctx.root.add(keyLight);
    const rimLight = new T.DirectionalLight(0x63e8ff, ostMode ? 1.35 : 1.05);
    rimLight.position.set(-2.4, 2.0, -2.2);
    ctx.root.add(rimLight);

    // 3. Stage Root (world-space physical diorama with level: true carry/rotate/scale)
    const stageGroup = new T.Group();
    stageGroup.name = "cloud-cliff-stage";
    ctx.root.add(stageGroup);
    rt.stageGroup = stageGroup;

    const stageLogical = new T.Group();
    stageLogical.name = "cloud-cliff-logical";
    stageLogical.scale.setScalar(WORLD_SCALE);
    stageGroup.add(stageLogical);
    rt.stageLogical = stageLogical;

    // Compute head-relative placement (VITURE Luma Ultra 52° sweet spot at reachable 0.78m)
    const head = ctx.app.input.head;
    const fwd = getHorizontalForward(T, ctx.app, isXR);
    const right = new T.Vector3().crossVectors(fwd, new T.Vector3(0, 1, 0)).normalize();
    const yawToViewer = Math.atan2(-fwd.x, -fwd.z);

    if (isXR) {
      const fitD = typeof disp.fitDistance === "function"
        ? disp.fitDistance(BOARD_PHYSICAL_W, BOARD_PHYSICAL_H, 0.80)
        : 0.82;
      const dist = ostMode ? Math.max(0.68, Math.min(0.86, fitD)) : 0.84;
      stageGroup.position
        .copy(head)
        .addScaledVector(fwd, dist)
        .addScaledVector(right, ostMode ? -0.05 : -0.08);
      stageGroup.position.y = Math.max(0.72, head.y - (ostMode ? 0.14 : 0.22));
      stageGroup.rotation.set(0, yawToViewer, 0);
    } else {
      // Desktop framing: larger, closer diorama centered cleanly beside the left entry card
      stageGroup.position.set(-0.04, 1.50, -0.20);
      stageGroup.rotation.set(0, 0.14, 0);
    }

    // 4. Mount Cycles-Baked Floating Cliff Island (subdued Fresnel so baked Normal+AO rock relief shines!)
    const island = templates.cloud_cliff_island.clone(true);
    island.name = "cloud-cliff-island";
    island.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        const isTerrain = o.name.includes("Cliff_Island");
        enhanceMaterialForOST(T, o.material, {
          rimColor: isTerrain ? 0x62d9cf : 0xf4c974,
          rimStrength: isTerrain ? 0.16 : 0.34,
          rimPower: isTerrain ? 3.6 : 2.6,
          ostMode,
          envMap: envRT.texture,
        });
      }
    });
    stageLogical.add(island);

    // Sanctum Crystal Core at end of road
    const core = templates.crystal_core.clone(true);
    core.name = "sanctum-crystal-core";
    core.position.set(CORE_POS[0], CORE_POS[1], CORE_POS[2]);
    core.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        enhanceMaterialForOST(T, o.material, {
          rimColor: 0x7ff6ff,
          rimStrength: 0.72,
          rimPower: 2.2,
          ostMode,
          envMap: envRT.texture,
        });
      }
    });
    stageLogical.add(core);
    rt.coreMesh = core;

    // Sanctum additive ground light pool
    const corePoolObj = createLightPoolMaterial(T, 0x5ef2ff, ostMode);
    const corePoolMesh = new T.Mesh(new T.PlaneGeometry(5.6, 5.6), corePoolObj.mat);
    corePoolMesh.rotation.x = -Math.PI * 0.5;
    corePoolMesh.position.set(CORE_POS[0], 0.11, CORE_POS[2]);
    corePoolMesh.userData.noCollider = true;
    corePoolMesh.userData.noHighlight = true;
    stageLogical.add(corePoolMesh);
    rt.corePool = corePoolObj.uniforms;

    // Floating Cloud Ring beneath island
    const cloudRing = createCloudRing(T, ostMode);
    stageLogical.add(cloudRing.mesh);
    rt.cloudUniforms = cloudRing.uniforms;

    // 5. Spatial Audio & VFX & Core Simulation
    const audio = createSpatialAudio({
      getStageWorldTransform: () => stageGroup.position,
      isMusicEnabled: () => persistentState.musicEnabled,
    });
    rt.audio = audio;

    const vfx = createVFXSystem(T, stageLogical, ostMode);
    let uiRef = null;
    const sim = createSimulation({
      THREE: T,
      state: persistentState,
      stageLogical,
      templates,
      envMap: envRT.texture,
      ostMode,
      vfx,
      audio,
      onStateChange: () => uiRef?.sync(),
    });
    rt.sim = sim;

    // Glowing directional star-path ribbon along the curve
    const starPath = createStarPathRibbon(T, sim.curve, ostMode);
    stageLogical.add(starPath.mesh);
    rt.pathUniforms = starPath.uniforms;

    // 6. Carryable Stage Base (level: true -> 1-hand translate, 2-hand Y-rotate & 0.55-1.65x scale; box limited to underside cliff so pads never mis-drag!)
    const baseCarryBox = new T.Box3(
      new T.Vector3(-0.34, -0.18, -0.24),
      new T.Vector3(0.34, -0.015, 0.24)
    );
    ctx.add(stageGroup, {
      draggable: true,
      twoHand: true,
      level: { minScale: 0.55, maxScale: 1.65 },
      box: baseCarryBox,
      highlight: true,
      constrain: ({ position }) => {
        position.y = T.MathUtils.clamp(position.y, 0.55, 1.85);
      },
    });

    // Hands-on near-field anti-ray-flicker zone (SKILL.md rule: hides hand ray when hands hover directly over diorama)
    const workZone = new T.Mesh(
      new T.BoxGeometry(0.60, 0.16, 0.44),
      new T.MeshBasicMaterial({ visible: false })
    );
    workZone.name = "hands-on-work-zone";
    workZone.position.set(0, 0.08, 0);
    stageGroup.add(workZone);
    ctx.add(workZone, { near: true, far: false, highlight: false });

    // 7. 10 Interactive Build Plinths (near poke/pinch + far ray/mouse unified!)
    const padHitGeo = new T.CylinderGeometry(1.16, 1.24, 0.9, 8);
    for (const pad of PAD_COORDS) {
      const padGroup = new T.Group();
      padGroup.name = `pad-${pad.id}`;
      padGroup.position.set(pad.x, 0.34, pad.z);
      stageLogical.add(padGroup);

      // Additive glowing rim ring on plinth top (ringOnly prevents OST white-out hot spots)
      const pool = createLightPoolMaterial(T, OST_PALETTE.padIdle, ostMode, { ringOnly: true });
      const poolMesh = new T.Mesh(new T.PlaneGeometry(2.55, 2.55), pool.mat);
      poolMesh.rotation.x = -Math.PI * 0.5;
      poolMesh.position.y = 0.04;
      poolMesh.userData.noCollider = true;
      poolMesh.userData.noHighlight = true;
      padGroup.add(poolMesh);
      rt.padPools.push({ id: pad.id, uniforms: pool.uniforms });

      // Crisp octagonal hover target (invisible material per rule 9, visible outline ring when hovered)
      const hitMesh = new T.Mesh(padHitGeo, new T.MeshBasicMaterial({ visible: false }));
      hitMesh.name = `pad-hit-${pad.id}`;
      hitMesh.position.y = 0.38;
      padGroup.add(hitMesh);

      const it = ctx.add(hitMesh, {
        near: true,
        far: true,
        precise: true,
        highlight: true,
      });
      it.on("tap", () => {
        audio.ensure();
        sim.selectPad(pad.id);
      });
    }

    // 8. Signature VITURE Luma Ultra 6DoF Grabbable Sky Lantern Ultimate (pinch, drag over road & release to unleash!)
    const lanternHome = new T.Vector3(CORE_POS[0], 5.6, CORE_POS[2]);
    const skyLantern = buildSkyLanternMesh(T, templates, envRT.texture, ostMode);
    skyLantern.group.position.copy(lanternHome);
    stageLogical.add(skyLantern.group);
    rt.skyLantern = skyLantern;

    // Ground AOE drop preview ring while dragging the Sky Lantern
    const dropRingGeo = new T.RingGeometry(4.1, 4.6, 40);
    dropRingGeo.rotateX(-Math.PI * 0.5);
    const dropRingMat = new T.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.9,
      blending: T.AdditiveBlending,
      depthWrite: false,
      side: T.DoubleSide,
    });
    const dropRing = new T.Mesh(dropRingGeo, dropRingMat);
    dropRing.name = "sky-lantern-drop-ring";
    dropRing.visible = false;
    dropRing.userData.noCollider = true;
    dropRing.userData.noHighlight = true;
    stageLogical.add(dropRing);
    rt.lanternTargetRing = dropRing;

    const lanternIt = ctx.add(skyLantern.group, {
      near: true,
      far: true,
      draggable: true,
      translateOnly: true,
      precise: true,
      highlight: true,
    });
    lanternIt.on("dragstart", () => {
      audio.ensure();
      rt.lanternDragging = true;
      if (persistentState.skyEnergy >= SKY_LANTERN_MAX_ENERGY) {
        dropRing.visible = true;
      }
    });
    lanternIt.on("drag", () => {
      if (!dropRing.visible) return;
      dropRing.position.set(
        T.MathUtils.clamp(skyLantern.group.position.x, -12, 11),
        0.22,
        T.MathUtils.clamp(skyLantern.group.position.z, -7.5, 7.5)
      );
    });
    lanternIt.on("dragend", () => {
      rt.lanternDragging = false;
      dropRing.visible = false;
      const lx = T.MathUtils.clamp(skyLantern.group.position.x, -12, 11);
      const lz = T.MathUtils.clamp(skyLantern.group.position.z, -7.5, 7.5);
      const movedDist = Math.hypot(lx - lanternHome.x, lz - lanternHome.z);
      if (movedDist > 2.2 && persistentState.skyEnergy >= SKY_LANTERN_MAX_ENERGY) {
        sim.triggerSkyLanternStrike(lx, lz);
      }
      skyLantern.group.position.copy(lanternHome);
    });
    lanternIt.on("tap", () => {
      audio.ensure();
      sim.triggerSkyLanternStrike();
    });

    // 9. World Title Floating High Above Tallest Content (rules 47a: clear of sanctum & sky lantern from eye height)
    const titleLabel = ctx.label("云崖灯守 · LANTERN GUARD XR", { height: 0.034, color: "#fff3d1" });
    titleLabel.name = "world-title-banner";
    titleLabel.position.set(0, 0.21, -0.15);
    titleLabel.userData.noCollider = true;
    titleLabel.userData.noHighlight = true;
    stageGroup.add(titleLabel);
    rt.titleLabel = titleLabel;

    // 10. Native House UI Tactical Console (placed cleanly beside cliff, inside Luma Ultra 52° FOV)
    const onReset = () => {
      resetPersistentState();
      ctx.app.worlds.reload();
    };
    const ui = createTacticalConsole({
      ctx,
      state: persistentState,
      sim,
      audio,
      ostMode,
      onReset,
    });
    uiRef = ui;
    rt.ui = ui;

    // Position panel right beside diorama without intersecting it
    if (isXR) {
      const panelDist = ostMode ? 0.74 : 0.78;
      const sideOffset = ostMode ? 0.34 : 0.42;
      ui.panel.root.position
        .copy(head)
        .addScaledVector(fwd, panelDist)
        .addScaledVector(right, sideOffset);
      ui.panel.root.position.y = Math.max(0.85, head.y - 0.07);
      ui.panel.root.lookAt(head.x, ui.panel.root.position.y, head.z);
    } else {
      ui.panel.root.position.set(0.45, 1.58, -0.14);
      ui.panel.root.lookAt(ctx.app.camera.position.x, 1.58, ctx.app.camera.position.z);
    }
    ctx.root.add(ui.panel.root);

    // Hydrate existing towers & enemies across XR reloads!
    sim.hydrateFromState();
    ui.sync();

    // 11. Keyboard shortcuts (declared in claimKeys: "123 fm")
    const onKeyDown = (e) => {
      if (ctx.app.keyIgnored?.(e)) return;
      const k = e.key.toLowerCase();
      if (k === "1") sim.selectTowerType("arrow");
      else if (k === "2") sim.selectTowerType("frost");
      else if (k === "3") sim.selectTowerType("cannon");
      else if (k === " ") {
        e.preventDefault();
        audio.ensure();
        sim.startNextWave();
      } else if (k === "f") {
        sim.toggleSpeed();
      } else if (k === "m") {
        persistentState.musicEnabled = !persistentState.musicEnabled;
        audio.setMusicEnabled(persistentState.musicEnabled);
        ui.sync();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    rt.keyListener = onKeyDown;

    // Expose read-only inspection & diagnostics bridge for automated tests
    window.__LANTERN_XR__ = {
      state: persistentState,
      sim,
      ui,
      stageGroup,
      stageLogical,
      ostMode,
      display: disp,
    };

    rt.finishLoad();
  },

  update(dt, t, ctx) {
    const rt = this._rt;
    if (!rt || !rt.sim) return;

    // Advance core TD simulation & VFX
    rt.sim.update(dt, t);

    // Animate OST shaders (path flow, cloud ring, sanctum pool, pad pools)
    if (rt.pathUniforms) {
      rt.pathUniforms.uTime.value = t;
      rt.pathUniforms.uSpeed.value = persistentState.phase === "wave" ? 1.45 * persistentState.speedMul : 0.75;
    }
    if (rt.cloudUniforms) {
      rt.cloudUniforms.uTime.value = t;
    }
    if (rt.corePool) {
      rt.corePool.uTime.value = t;
    }
    if (rt.coreMesh) {
      rt.coreMesh.rotation.y = Math.sin(t * 0.45) * 0.08;
    }

    // Animate plinth pools to reflect built vs selected vs affordable state
    for (const p of rt.padPools) {
      p.uniforms.uTime.value = t;
      const built = persistentState.towers[p.id];
      if (p.id === persistentState.selectedPadId) {
        p.uniforms.uColor.value.setHex(OST_PALETTE.padSelected);
        p.uniforms.uPulse.value = 1.8;
      } else if (built) {
        p.uniforms.uColor.value.setHex(0x42e8c8);
        p.uniforms.uPulse.value = 0.6;
      } else {
        p.uniforms.uColor.value.setHex(OST_PALETTE.padIdle);
        p.uniforms.uPulse.value = 1.0;
      }
    }

    // Animate floating Sky Lantern when not actively dragged
    if (rt.skyLantern && !rt.lanternDragging) {
      const ready = persistentState.skyEnergy >= SKY_LANTERN_MAX_ENERGY;
      const chargeRatio = persistentState.skyEnergy / SKY_LANTERN_MAX_ENERGY;
      rt.skyLantern.group.position.set(
        CORE_POS[0],
        5.15 + Math.sin(t * (ready ? 2.6 : 1.3)) * (ready ? 0.35 : 0.14),
        CORE_POS[2]
      );
      rt.skyLantern.group.rotation.y = t * (ready ? 1.4 : 0.45);
      rt.skyLantern.group.scale.setScalar(0.55 + 0.45 * chargeRatio);
      rt.skyLantern.halo.visible = ready;
      if (ready) {
        rt.skyLantern.halo.rotation.z = t * 2.2;
      }
    }

    // Keep spatial audio listener synced with head pose
    if (rt.audio) {
      const q = ctx.session ? ctx.app.input.headQuat : ctx.app.camera.quaternion;
      rt.audio.updateListener(ctx.app.input.head, q, ctx.THREE);
    }
  },

  exit(ctx) {
    const rt = this._rt;
    if (!rt) return;
    rt.finishLoad();
    if (rt.keyListener) {
      window.removeEventListener("keydown", rt.keyListener);
      rt.keyListener = null;
    }
    if (rt.audio) {
      rt.audio.dispose();
      rt.audio = null;
    }
    if (rt.envRT) {
      try { rt.envRT.dispose(); } catch (_) {}
      rt.envRT = null;
    }
    if (rt.prevToneMapping !== null) {
      ctx.app.renderer.toneMapping = rt.prevToneMapping;
      ctx.app.renderer.toneMappingExposure = rt.prevExposure;
      rt.prevToneMapping = null;
    }
    this._rt = null;
  },
};

// Top-level synchronous registration & immediate load (v0.9.12: prevents Playground flash!)
app.worlds.register(LanternGuardXR);
app.worlds.load(WORLD_ID);
