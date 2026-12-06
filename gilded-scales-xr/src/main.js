// Gilded Scales XR (金秤密牌) — vibeXR World Entrypoint
// Engineered for VITURE Luma Ultra (52° 6DoF + Hand Tracking, Sony Micro-OLED Additive OST)
// Zero edits to vibeXR framework, idempotent init(), clean exit(), zero ShadowMap, ACES + Procedural Studio PMREM.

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
      fitDistance: () => 0.56,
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
          : () => 0.56,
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

const GildedScalesXR = {
  id: WORLD_ID,
  title: WORLD_TITLE,
  claimKeys: "12345 rm", // 1-5 cards/rewards, Space ring bell, R recall, M music

  _rt: null,

  async init(ctx) {
    const T = ctx.THREE;
    const disp = getDisplay(ctx);
    const ostMode = Boolean(disp.ost || disp.kind === "ost" || disp.simulated);
    const isXR = Boolean(ctx.session);

    let loadStep = null;
    let loadDone = false;
    try {
      if (window.VIBEXR_LOADING && typeof window.VIBEXR_LOADING.step === "function") {
        loadStep = window.VIBEXR_LOADING.step("Loading Gilded Scales 3D assets");
      }
    } catch (_) {}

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
      finishLoad: () => {
        if (loadStep && !loadDone) {
          loadDone = true;
          try {
            loadStep.done();
          } catch (_) {}
        }
      },
    };
    this._rt = rt;

    // 1. Preload GLB ArrayBuffers once (cached across reloads) and parse fresh GPU templates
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

    // 2. Backdrop, ACES Filmic Tone Mapping (cleanly restored in exit) & Baroque Studio PMREM
    if (ostMode) {
      ctx.app.setBackdrop?.(null);
      if (ctx.app.backdrop) ctx.app.backdrop.visible = false;
    } else {
      ctx.app.setBackdrop?.(ALCHEMY_PALETTE.vstSky);
    }

    rt.prevToneMapping = ctx.app.renderer.toneMapping;
    rt.prevExposure = ctx.app.renderer.toneMappingExposure;
    ctx.app.renderer.toneMapping = T.ACESFilmicToneMapping;
    ctx.app.renderer.toneMappingExposure = ostMode ? 1.22 : 1.08;

    const envRT = createStudioEnvMap(T, ctx.app.renderer);
    rt.envRT = envRT;

    // Shadowless 3-point Baroque candlelight & alchemy emerald studio rig (0 ShadowMap!)
    const hemi = new T.HemisphereLight(0xffe7b8, 0x3b1826, ostMode ? 0.96 : 0.78);
    ctx.root.add(hemi);

    const keyLight = new T.DirectionalLight(0xffdca0, ostMode ? 2.25 : 1.95);
    keyLight.position.set(1.8, 3.2, 2.2);
    ctx.root.add(keyLight);

    const rimLight = new T.DirectionalLight(0x4cf0b5, ostMode ? 1.32 : 1.02);
    rimLight.position.set(-2.6, 2.2, -1.8);
    ctx.root.add(rimLight);

    // 3. Stage Root (Physical Alchemy Table at 0.56 m reachable sweet spot in XR)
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
      // VITURE Luma Ultra 52° sweet spot: 0.56 m directly in front of viewer at comfortable hand reach
      const fitD =
        typeof disp.fitDistance === "function"
          ? disp.fitDistance(BOARD_PHYSICAL_W, BOARD_PHYSICAL_H, 0.78)
          : 0.56;
      const dist = ostMode ? Math.max(0.54, Math.min(0.66, fitD)) : 0.58;
      stageGroup.position
        .copy(head)
        .addScaledVector(fwd, dist)
        .addScaledVector(right, ostMode ? -0.04 : -0.06);
      stageGroup.position.y = Math.max(0.75, head.y - (ostMode ? 0.14 : 0.18));
      stageGroup.rotation.set(0, yawToViewer, 0);
    } else {
      // Desktop framing: centered hero view of table, bronze scales, bell & 5 parallax cards cleanly between Entry Card & right Console
      stageGroup.position.set(-0.07, 1.48, -0.22);
      stageGroup.rotation.set(0, 0.08, 0);
    }

    // 4. Mount Cycles-Baked Baroque Walnut & Forged Brass Alchemy Table
    const tableModel = templates.alchemy_table.clone(true);
    tableModel.name = "alchemy-table-model";
    tableModel.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        enhanceMaterialForOST(T, o.material, {
          rimColor: 0xffd166,
          rimStrength: 0.24,
          rimPower: 3.0,
          ostMode,
          envMap: envRT.texture,
        });
      }
    });
    stageLogical.add(tableModel);

    // Carryable table under-hull handle (level: true -> 1-hand carry, 2-hand Y-rotate; top slots never mis-dragged!)
    const baseCarryBox = new T.Box3(
      new T.Vector3(-0.29, -0.075, -0.17),
      new T.Vector3(0.29, -0.008, 0.17)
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

    // Near-field hands-on anti-ray-flicker volume above tabletop (vibeXR hands-on rule)
    const workZone = new T.Mesh(
      new T.BoxGeometry(0.56, 0.22, 0.34),
      new T.MeshBasicMaterial({ visible: false })
    );
    workZone.name = "hands-on-work-zone";
    workZone.position.set(0, 0.11, 0.02);
    stageGroup.add(workZone);
    ctx.add(workZone, { near: true, far: false, highlight: false });

    // 5. Audio, VFX, Parallax Foil Card Factory & Core Alchemy Simulation
    const audio = createAlchemyAudio({
      getStageWorldPos: () => stageGroup.position,
      isMusicEnabled: () => persistentState.musicEnabled,
    });
    rt.audio = audio;

    const vfx = createVFXSystem(T, stageLogical, ostMode);
    const cardFactory = createCardFactory(T, envRT.texture, ostMode);

    let uiRef = null;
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
      onStateChange: () => uiRef?.sync(),
    });
    rt.sim = sim;

    // Floating World Title above tallest asset (scales crown at y=2.34 -> place title at y=0.295 m)
    const titleLabel = ctx.label("金秤密牌 · GILDED SCALES", {
      height: 0.030,
      color: "#ffeec2",
    });
    titleLabel.name = "world-title-banner";
    titleLabel.position.set(0.02, 0.285, -0.15);
    titleLabel.userData.noCollider = true;
    titleLabel.userData.noHighlight = true;
    stageGroup.add(titleLabel);

    // 6. Native House UI Console cleanly placed outside right table edge (zero interpenetration!)
    const onReset = () => {
      resetPersistentState();
      ctx.app.worlds.reload();
    };
    const ui = createAlchemyConsole({
      ctx,
      state: persistentState,
      sim,
      audio,
      ostMode,
      onReset,
    });
    uiRef = ui;
    rt.ui = ui;

    if (isXR) {
      const panelDist = ostMode ? 0.56 : 0.60;
      const sideOffset = ostMode ? 0.36 : 0.42;
      ui.panel.root.position
        .copy(head)
        .addScaledVector(fwd, panelDist)
        .addScaledVector(right, sideOffset);
      ui.panel.root.position.y = Math.max(0.85, head.y - 0.06);
      ui.panel.root.lookAt(head.x, ui.panel.root.position.y, head.z);
    } else {
      // Positioned cleanly to right of table (table right edge ~0.23m; panel left edge ~0.30m -> >7cm clearance!)
      // All 4 corners of every button sit well inside 1280x720 desktop viewport!
      ui.panel.root.position.set(0.43, 1.63, -0.20);
      ui.panel.root.lookAt(ctx.app.camera.position.x, 1.63, ctx.app.camera.position.z);
    }
    ctx.root.add(ui.panel.root);

    // Hydrate board/hand/scales idempotently (survives app.worlds.reload()!)
    sim.hydrateFromState();
    ui.sync();

    // 7. Keyboard shortcuts (1-5 cards/rewards, Space ring bell, R recall, M music)
    const onKeyDown = (e) => {
      if (ctx.app.keyIgnored?.(e)) return;
      const k = e.key.toLowerCase();
      if (k >= "1" && k <= "5") {
        audio.ensure();
        sim.triggerHandSlot(parseInt(k, 10) - 1);
      } else if (k === " ") {
        e.preventDefault();
        audio.ensure();
        if (persistentState.phase === "play") sim.ringBell();
        else if (persistentState.phase === "reward") sim.claimReward(0);
      } else if (k === "r") {
        audio.ensure();
        sim.recallLastCard();
      } else if (k === "m") {
        persistentState.musicEnabled = !persistentState.musicEnabled;
        audio.setMusicEnabled(persistentState.musicEnabled);
        ui.sync();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    rt.keyListener = onKeyDown;

    // Read-only diagnostics handle for automated Gate 2 verification
    window.__GILDED_XR__ = {
      state: persistentState,
      sim,
      ui,
      stageGroup,
      stageLogical,
      tableModel,
      ostMode,
      display: disp,
    };

    rt.finishLoad();
  },

  update(dt, t, ctx) {
    const rt = this._rt;
    if (!rt || !rt.sim) return;
    rt.sim.update(dt, t);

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
      try {
        rt.envRT.dispose();
      } catch (_) {}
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

// Synchronous registration & immediate load (prevents Playground flash per vibeXR 0.9.12)
app.worlds.register(GildedScalesXR);
app.worlds.load(WORLD_ID);
