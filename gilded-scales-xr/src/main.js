// Gilded Scales V2 Flagship (金秤密牌 V2) — vibeXR World Entrypoint
// Engineered for VITURE Luma Ultra (52° 6DoF + Hand Tracking, Sony Micro-OLED Additive OST)
// Strictly adheres to vibeXR framework red lines + Rule 66a Flagship Quality Toggle & VIBEXR_LOADING integration.

import {
  ALCHEMY_PALETTE,
  BOARD_PHYSICAL_H,
  BOARD_PHYSICAL_W,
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
import { createStudioEnvMap, enhanceMaterialForOST } from "./ost_materials.js";
import { createCardFactory } from "./card_shader.js";
import { createVFXSystem } from "./vfx.js";
import { createAlchemyAudio } from "./audio_xr.js";
import { createSimulation } from "./simulation.js";
import { createAlchemyConsole } from "./ui_hud.js";

const { app } = window.VXR;

function getDisplay(ctx) {
  const base =
    ctx.app.display ||
    window.VIBEXR_DISPLAY || {
      kind: "desktop",
      ost: false,
      fitDistance: () => 0.58,
    };
  const qs = new URLSearchParams(location.search);
  const urlOst = qs.get("display") === "ost" || qs.has("ost");
  if (urlOst && !base.ost) {
    return {
      ...base,
      kind: "ost",
      ost: true,
      fitDistance:
        typeof base.fitDistance === "function"
          ? base.fitDistance.bind(base)
          : () => 0.58,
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

const GildedScalesV2XR = {
  id: WORLD_ID,
  title: WORLD_TITLE,
  claimKeys: "1234567 xrbm", // 1-7 cards, Space ring bell, X burn, B blood pact, R recall, M music

  _rt: null,

  async init(ctx) {
    const T = ctx.THREE;
    const disp = getDisplay(ctx);
    const ostMode = Boolean(disp.ost || disp.kind === "ost" || disp.simulated);
    const isXR = Boolean(ctx.session);

    // Rule U13 / 65a: Report loading progress safely to shared loading bar and always close in exit()
    let loadStep = null;
    let loadDone = false;
    try {
      if (window.VIBEXR_LOADING && typeof window.VIBEXR_LOADING.step === "function") {
        loadStep = window.VIBEXR_LOADING.step("Loading Gilded Scales V2 Flagship 3D assets");
      }
    } catch (_) {}

    const rt = {
      envRT: null,
      prevToneMapping: null,
      prevExposure: null,
      prevShadowEnabled: null,
      prevShadowType: null,
      keyLight: null,
      audio: null,
      keyListener: null,
      sim: null,
      ui: null,
      stageGroup: null,
      stageLogical: null,
      finishLoad: () => {
        if (loadStep && !loadDone) {
          loadDone = true;
          try { loadStep.done(); } catch (_) {}
        }
      },
    };
    this._rt = rt;

    // 1. Preload GLB ArrayBuffers once (reload-safe) and parse fresh GPU templates
    await preloadAllBuffers();
    if (ctx.app.worlds.ctx !== ctx) {
      rt.finishLoad();
      return;
    }
    const templates = await parseFreshTemplates();
    if (ctx.app.worlds.ctx !== ctx) {
      rt.finishLoad();
      return;
    }

    // 2. Backdrop, ACES Filmic Tone Mapping, Rule 66a Quality Shadow Rig & Baroque PMREM
    if (ostMode) {
      ctx.app.setBackdrop?.(null);
      if (ctx.app.backdrop) ctx.app.backdrop.visible = false;
    } else {
      ctx.app.setBackdrop?.(ALCHEMY_PALETTE.vstSky);
    }

    rt.prevToneMapping = ctx.app.renderer.toneMapping;
    rt.prevExposure = ctx.app.renderer.toneMappingExposure;
    rt.prevShadowEnabled = ctx.app.renderer.shadowMap.enabled;
    rt.prevShadowType = ctx.app.renderer.shadowMap.type;

    ctx.app.renderer.toneMapping = T.ACESFilmicToneMapping;
    ctx.app.renderer.toneMappingExposure = ostMode ? 1.12 : 0.96;

    const envRT = createStudioEnvMap(T, ctx.app.renderer);
    rt.envRT = envRT;

    // 4-Point Royal 24K Gold Jewelry + Occult Rim Rig (rich dark crimson velvet contrast + gleaming 24K gold reliefs!)
    const hemi = new T.HemisphereLight(0xffe6b0, 0x2b160e, ostMode ? 0.74 : 0.58);
    ctx.root.add(hemi);

    const keyLight = new T.DirectionalLight(0xffe2a8, ostMode ? 2.05 : 1.85);
    keyLight.position.set(1.8, 3.4, 2.6);
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.4;
    keyLight.shadow.camera.far = 8.0;
    keyLight.shadow.camera.left = -0.7;
    keyLight.shadow.camera.right = 0.7;
    keyLight.shadow.camera.top = 0.7;
    keyLight.shadow.camera.bottom = -0.7;
    keyLight.shadow.bias = -0.0008;
    ctx.root.add(keyLight);
    rt.keyLight = keyLight;

    // Gentle front low-angle warm gold grazing fill so embossed scrolls shimmer without washing out crimson velvet
    const frontGoldFill = new T.DirectionalLight(0xffd278, ostMode ? 0.68 : 0.52);
    frontGoldFill.position.set(-1.4, 1.5, 3.4);
    ctx.root.add(frontGoldFill);

    const rimLight = new T.DirectionalLight(0x4cf0b5, ostMode ? 1.18 : 0.92);
    rimLight.position.set(-2.6, 2.4, -1.8);
    ctx.root.add(rimLight);

    const occultFill = new T.DirectionalLight(0x9f5cff, ostMode ? 0.64 : 0.48);
    occultFill.position.set(2.4, 1.8, -2.4);
    ctx.root.add(occultFill);

    function applyQualityMode(mode) {
      const highShadow = mode === "high" && !ostMode;
      ctx.app.renderer.shadowMap.enabled = highShadow;
      ctx.app.renderer.shadowMap.type = T.PCFSoftShadowMap;
      keyLight.castShadow = highShadow;
    }
    applyQualityMode(persistentState.qualityMode);

    // 3. Stage Root (Physical Alchemy Table at 0.58 m reachable sweet spot in XR)
    const stageGroup = new T.Group();
    stageGroup.name = "alchemy-table-stage";
    ctx.root.add(stageGroup);
    rt.stageGroup = stageGroup;

    const stageLogical = new T.Group();
    stageLogical.name = "alchemy-table-logical";
    stageLogical.scale.setScalar(WORLD_SCALE);
    stageGroup.add(stageLogical);
    rt.stageLogical = stageLogical;

    const head = ctx.app.input.head;
    const fwd = getHorizontalForward(T, ctx.app, isXR);
    const right = new T.Vector3().crossVectors(fwd, new T.Vector3(0, 1, 0)).normalize();
    const yawToViewer = Math.atan2(-fwd.x, -fwd.z);

    if (isXR) {
      const fitD =
        typeof disp.fitDistance === "function"
          ? disp.fitDistance(BOARD_PHYSICAL_W, BOARD_PHYSICAL_H, 0.78)
          : 0.58;
      const dist = ostMode ? Math.max(0.56, Math.min(0.68, fitD)) : 0.60;
      stageGroup.position
        .copy(head)
        .addScaledVector(fwd, dist)
        .addScaledVector(right, ostMode ? -0.04 : -0.06);
      stageGroup.position.y = Math.max(0.75, head.y - (ostMode ? 0.14 : 0.18));
      stageGroup.rotation.set(0, yawToViewer, 0);
    } else {
      // Desktop hero framing: closer cinematic framing of Arbiter Mask, 4-Relic shelf, Scales, 7 parallax cards & right House UI!
      stageGroup.position.set(-0.10, 1.46, -0.14);
      stageGroup.rotation.set(0, 0.05, 0);
    }

    // 4. Mount Cycles-Baked Baroque Alchemy Table
    const tableModel = templates.alchemy_table.clone(true);
    tableModel.name = "alchemy-table-model";
    tableModel.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        o.receiveShadow = true;
        enhanceMaterialForOST(T, o.material, {
          rimColor: 0xffd166,
          rimStrength: 0.22,
          rimPower: 3.0,
          ostMode,
          envMap: envRT.texture,
        });
      }
    });
    stageLogical.add(tableModel);

    // Carryable table under-hull handle (level: true -> 1-hand carry, 2-hand Y-rotate; tabletop work stays unobstructed)
    const baseCarryBox = new T.Box3(
      new T.Vector3(-0.30, -0.075, -0.18),
      new T.Vector3(0.30, -0.008, 0.18)
    );
    ctx.add(stageGroup, {
      draggable: true,
      twoHand: true,
      level: { minScale: 0.65, maxScale: 1.55 },
      box: baseCarryBox,
      highlight: true,
      constrain: ({ position }) => {
        position.y = T.MathUtils.clamp(position.y, 0.55, 1.85);
      },
    });

    // Near-field hands-on anti-ray-flicker volume above tabletop
    const workZone = new T.Mesh(
      new T.BoxGeometry(0.60, 0.24, 0.36),
      new T.MeshBasicMaterial({ visible: false })
    );
    workZone.name = "hands-on-work-zone";
    workZone.position.set(0, 0.12, 0.02);
    stageGroup.add(workZone);
    ctx.add(workZone, { near: true, far: false, highlight: false });

    // Subtle floating title crest above the Arbiter Mask
    const titleLabel = ctx.label(WORLD_TITLE, { height: 0.020, color: "#ffe596" });
    titleLabel.name = "world-title-crest";
    titleLabel.position.set(0, 0.33, -0.22);
    titleLabel.userData.noCollider = true;
    titleLabel.userData.noHighlight = true;
    stageGroup.add(titleLabel);

    // 5. Card Factory, Zero-GC VFX Pool, Occult Web Audio & Core V2 Balatro Simulation
    const cardFactory = createCardFactory(T, envRT.texture, ostMode);
    const vfx = createVFXSystem(T, stageLogical, ostMode);
    const audio = createAlchemyAudio();
    audio.setMusicEnabled(persistentState.musicEnabled);
    rt.audio = audio;

    let ui = null;
    const sim = createSimulation({
      ctx,
      THREE: T,
      state: persistentState,
      stageLogical,
      templates,
      cardFactory,
      envMap: envRT.texture,
      ostMode,
      vfx,
      audio,
      onStateChange: () => ui?.sync(),
    });
    rt.sim = sim;

    // 6. Framework-Native House UI Console cleanly to the right of the Alchemy Table (0 interpenetration, 4 corners onscreen)
    ui = createAlchemyConsole({
      ctx,
      state: persistentState,
      sim,
      audio,
      ostMode,
      onToggleQuality: (mode) => applyQualityMode(mode),
      onReset: () => {
        audio.ensure();
        resetPersistentState();
        sim.hydrateFromState();
        ui?.sync();
      },
    });
    rt.ui = ui;

    if (isXR) {
      const pDist = ostMode ? 0.58 : 0.60;
      ui.panel.root.position
        .copy(head)
        .addScaledVector(fwd, pDist)
        .addScaledVector(right, ostMode ? 0.36 : 0.38);
      ui.panel.root.position.y = Math.max(0.88, head.y - 0.06);
      ui.panel.root.lookAt(head.x, ui.panel.root.position.y, head.z);
    } else {
      ui.panel.root.position.set(0.42, 1.62, -0.16);
      ui.panel.root.rotation.set(-0.04, -0.30, 0);
    }
    ctx.root.add(ui.panel.root);

    // 7. Hydrate persistent run state (idempotent across reload!)
    sim.hydrateFromState();
    ui.sync();

    // 8. Keyboard Shortcuts (1-7 cards/workshop, Space ring bell, X burn, B blood pact, R recall, M music)
    const onKeyDown = (e) => {
      if (e.repeat) return;
      const k = (e.key || "").toLowerCase();
      if (k >= "1" && k <= "7") {
        audio.ensure();
        sim.triggerHandCard(Number(k) - 1);
      } else if (e.code === "Space" || k === " ") {
        e.preventDefault();
        audio.ensure();
        if (persistentState.phase === "play") sim.ringBell();
        else if (persistentState.phase === "victory") sim.startEndlessAnte();
        else if (persistentState.phase === "defeat") {
          resetPersistentState();
          sim.hydrateFromState();
          ui.sync();
        }
      } else if (k === "x") {
        audio.ensure();
        sim.burnSelectedCard();
      } else if (k === "b") {
        audio.ensure();
        sim.triggerBloodPact();
      } else if (k === "r") {
        audio.ensure();
        sim.recallAllSlots();
      } else if (k === "m") {
        persistentState.musicEnabled = !persistentState.musicEnabled;
        audio.setMusicEnabled(persistentState.musicEnabled);
        ui.sync();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    rt.keyListener = onKeyDown;

    // 9. Test & Debug Handle (non-mutating inspection + clean real-input QA hooks)
    window.__GILDED_SCALES__ = {
      getState: () => sim.getDebugSnapshot(),
      getDisplay: () => ({ ostMode, kind: disp.kind, backdropVisible: Boolean(ctx.app.backdrop?.visible) }),
      getUIButtons: () => ui.allButtons,
      getPanel: () => ui.panel,
      getStage: () => stageGroup,
      getSim: () => sim,
    };

    rt.finishLoad();
  },

  update(dt, t) {
    const rt = this._rt;
    if (!rt || !rt.sim) return;
    rt.sim.update(dt, t);
  },

  exit(ctx) {
    const rt = this._rt;
    if (!rt) return;
    rt.finishLoad?.();
    if (rt.keyListener) {
      window.removeEventListener("keydown", rt.keyListener);
      rt.keyListener = null;
    }
    if (rt.sim) {
      rt.sim.dispose();
      rt.sim = null;
    }
    if (rt.audio) {
      rt.audio.dispose();
      rt.audio = null;
    }
    if (rt.envRT) {
      rt.envRT.dispose();
      rt.envRT = null;
    }
    if (ctx?.app?.renderer) {
      if (rt.prevToneMapping !== null) ctx.app.renderer.toneMapping = rt.prevToneMapping;
      if (rt.prevExposure !== null) ctx.app.renderer.toneMappingExposure = rt.prevExposure;
      if (rt.prevShadowEnabled !== null) ctx.app.renderer.shadowMap.enabled = rt.prevShadowEnabled;
      if (rt.prevShadowType !== null) ctx.app.renderer.shadowMap.type = rt.prevShadowType;
    }
    this._rt = null;
  },
};

app.worlds.register(GildedScalesV2XR);
await app.worlds.load(WORLD_ID);
