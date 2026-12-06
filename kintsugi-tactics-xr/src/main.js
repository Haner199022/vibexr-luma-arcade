// Kintsugi Tactics XR (金缮棋阵) — vibeXR World Entrypoint
// Crafted for VITURE Luma Ultra (52° 6DoF + Hand Tracking + Sony Micro-OLED OST Optics)
// Strictly adheres to vibeXR red lines: zero framework mutations, idempotent init, clean exit.

import {
  BOARD_PHYSICAL_H,
  BOARD_PHYSICAL_W,
  BOARD_TILT_RAD,
  OST_PALETTE,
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
  createLavaUnderGlow,
  createStudioEnvMap,
  enhanceMaterialForOST,
} from "./ost_materials.js";
import { createVFXSystem } from "./vfx.js";
import { createSpatialAudio } from "./audio_xr.js";
import { createTacticsEngine } from "./tactics_engine.js";
import { createTacticalConsole } from "./ui_hud.js";

const { app } = window.VXR;

function getDisplay(ctx) {
  const base = ctx.app.display || window.VIBEXR_DISPLAY || { kind: "desktop", ost: false, fitDistance: () => 0.64 };
  const qs = new URLSearchParams(location.search);
  const urlOst = qs.get("display") === "ost" || qs.has("ost");
  if (urlOst && !base.ost) {
    return {
      ...base,
      kind: "ost",
      ost: true,
      fitDistance: typeof base.fitDistance === "function" ? base.fitDistance.bind(base) : () => 0.64,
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

const KintsugiTacticsXR = {
  id: WORLD_ID,
  title: WORLD_TITLE,
  claimKeys: "123 urm", // 1/2/3 unit select, Space end turn, U undo move, R reset, M music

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
        loadStep = window.VIBEXR_LOADING.step("Loading Kintsugi Tactics 3D diorama");
      }
    } catch (_) {}

    const rt = {
      envRT: null,
      prevToneMapping: null,
      prevExposure: null,
      audio: null,
      keyListener: null,
      engine: null,
      ui: null,
      stageGroup: null,
      stageLogical: null,
      lavaGlowUniforms: null,
      finishLoad: () => {
        if (loadStep && !loadDone) {
          loadDone = true;
          try { loadStep.done(); } catch (_) {}
        }
      },
    };
    this._rt = rt;

    // 1. Preload raw GLB ArrayBuffers once (cached across reloads) and parse fresh GPU templates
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

    // 2. Backdrop, ACES Filmic Tone Mapping & Shadowless 3-Point Museum Lighting (restored cleanly in exit)
    if (ostMode) {
      ctx.app.setBackdrop?.(null);
      if (ctx.app.backdrop) ctx.app.backdrop.visible = false;
    } else {
      ctx.app.setBackdrop?.(OST_PALETTE.vstSky);
    }

    rt.prevToneMapping = ctx.app.renderer.toneMapping;
    rt.prevExposure = ctx.app.renderer.toneMappingExposure;
    ctx.app.renderer.toneMapping = T.ACESFilmicToneMapping;
    ctx.app.renderer.toneMappingExposure = ostMode ? 1.20 : 1.08;

    const envRT = createStudioEnvMap(T, ctx.app.renderer);
    rt.envRT = envRT;

    // Shadowless museum lighting: warm champagne key + cool celadon rim + subtle obsidian bounce
    const hemi = new T.HemisphereLight(0xffe9c2, 0x202a38, ostMode ? 0.95 : 0.78);
    ctx.root.add(hemi);
    const keyLight = new T.DirectionalLight(0xffe2b5, ostMode ? 2.25 : 2.05);
    keyLight.position.set(2.4, 3.6, 2.2);
    ctx.root.add(keyLight);
    const rimLight = new T.DirectionalLight(0x70e8ff, ostMode ? 1.45 : 1.15);
    rimLight.position.set(-2.6, 2.2, -2.0);
    ctx.root.add(rimLight);

    // 3. Floating Ergonomic 22°-Tilted Basalt Diorama Stage
    const stageGroup = new T.Group();
    stageGroup.name = "kintsugi-board-stage";
    ctx.root.add(stageGroup);
    rt.stageGroup = stageGroup;

    // Inner tilt holder gives the ergonomic 22° presentation pitch while keeping stageGroup level-grabbable!
    const boardTiltGroup = new T.Group();
    boardTiltGroup.name = "kintsugi-board-tilt";
    boardTiltGroup.rotation.x = BOARD_TILT_RAD;
    stageGroup.add(boardTiltGroup);

    const stageLogical = new T.Group();
    stageLogical.name = "kintsugi-board-logical";
    stageLogical.scale.setScalar(WORLD_SCALE);
    boardTiltGroup.add(stageLogical);
    rt.stageLogical = stageLogical;

    // Head-relative placement: 0.62 m ergonomic reach for VITURE Luma Ultra 52° FOV!
    const head = ctx.app.input.head;
    const fwd = getHorizontalForward(T, ctx.app, isXR);
    const right = new T.Vector3().crossVectors(fwd, new T.Vector3(0, 1, 0)).normalize();
    const yawToViewer = Math.atan2(-fwd.x, -fwd.z);

    if (isXR) {
      const fitD = typeof disp.fitDistance === "function"
        ? disp.fitDistance(BOARD_PHYSICAL_W, BOARD_PHYSICAL_H, 0.80)
        : 0.64;
      const dist = ostMode ? Math.max(0.58, Math.min(0.72, fitD)) : 0.62;
      stageGroup.position
        .copy(head)
        .addScaledVector(fwd, dist)
        .addScaledVector(right, ostMode ? -0.06 : -0.08);
      stageGroup.position.y = Math.max(0.85, head.y - (ostMode ? 0.12 : 0.16));
      stageGroup.rotation.set(0, yawToViewer, 0);
    } else {
      // Desktop framing: clear of left Entry Card (0..517px) & leaves spacious right lane for Console inside 1280x720!
      // Camera sits at (0, 1.95, 0.70) looking toward (0, 1.60, -0.50).
      stageGroup.position.set(0.02, 1.56, -0.22);
      stageGroup.rotation.set(0, -0.04, 0);
    }

    // 4. Mount Cycles-Baked Sculpted 6x6 Obsidian Basalt Board
    const board = templates.tactics_board.clone(true);
    board.name = "tactics-board-mesh";
    board.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        const isGold = o.name.includes("Gold");
        enhanceMaterialForOST(T, o.material, {
          rimColor: isGold ? 0xffe488 : 0x5ec8e8,
          rimStrength: isGold ? 0.34 : 0.22,
          rimPower: 3.1,
          ostMode,
          envMap: envRT.texture,
        });
      }
    });
    stageLogical.add(board);

    // Subtle molten ambient halo beneath the floating basalt island
    const underGlow = createLavaUnderGlow(T, ostMode);
    stageLogical.add(underGlow.mesh);
    rt.lavaGlowUniforms = underGlow.uniforms;

    // 5. Carryable Stage Base (level: true -> 1-hand move, 2-hand Y-rotate & 0.65-1.55x scale; grab box restricted to underside plinth!)
    const baseCarryBox = new T.Box3(
      new T.Vector3(-0.22, -0.10, -0.22),
      new T.Vector3(0.22, -0.025, 0.22)
    );
    ctx.add(stageGroup, {
      draggable: true,
      twoHand: true,
      level: { minScale: 0.65, maxScale: 1.55 },
      box: baseCarryBox,
      highlight: true,
      constrain: ({ position }) => {
        position.y = T.MathUtils.clamp(position.y, 0.65, 1.85);
      },
    });

    // Near-field hands-on anti-ray-flicker volume above the tactical grid (hides hand ray while pinching pieces directly!)
    const workZone = new T.Mesh(
      new T.BoxGeometry(0.42, 0.12, 0.42),
      new T.MeshBasicMaterial({ visible: false })
    );
    workZone.name = "hands-on-work-zone";
    workZone.position.set(0, 0.06, 0);
    boardTiltGroup.add(workZone);
    ctx.add(workZone, { near: true, far: false, highlight: false });

    // 6. Floating World Banner Well Above Tallest Spire (Rules 47a)
    const titleLabel = ctx.label("金缮棋阵 · KINTSUGI TACTICS", { height: 0.030, color: "#ffe9b8" });
    titleLabel.name = "world-title-banner";
    titleLabel.position.set(0, 0.215, -0.18);
    titleLabel.userData.noCollider = true;
    titleLabel.userData.noHighlight = true;
    stageGroup.add(titleLabel);

    // 7. Audio, Instanced VFX & Core Deterministic Tactics Engine
    const audio = createSpatialAudio({
      getStageWorldPos: () => stageGroup.position,
      isMusicEnabled: () => persistentState.musicEnabled,
    });
    rt.audio = audio;

    const vfx = createVFXSystem(T, stageLogical, ostMode);
    let uiRef = null;
    const engine = createTacticsEngine({
      THREE: T,
      ctx,
      state: persistentState,
      stageLogical,
      templates,
      envMap: envRT.texture,
      ostMode,
      vfx,
      audio,
      onStateChange: () => uiRef?.sync(),
    });
    rt.engine = engine;

    // 8. Native House UI Tactical Console on the Right Side (zero intersection with board or left Entry Card!)
    const onReset = () => {
      resetPersistentState();
      ctx.app.worlds.reload();
    };
    const ui = createTacticalConsole({
      ctx,
      state: persistentState,
      engine,
      audio,
      ostMode,
      onReset,
    });
    uiRef = ui;
    rt.ui = ui;

    if (isXR) {
      const pDist = ostMode ? 0.64 : 0.68;
      const sideOff = ostMode ? 0.34 : 0.40;
      ui.panel.root.position
        .copy(head)
        .addScaledVector(fwd, pDist)
        .addScaledVector(right, sideOff);
      ui.panel.root.position.y = Math.max(0.90, head.y - 0.07);
      ui.panel.root.lookAt(head.x, ui.panel.root.position.y, head.z);
    } else {
      // Positioned cleanly beside the tilted board with all 4 corners strictly inside 1280x720 & zero overlap!
      ui.panel.root.position.set(0.45, 1.63, -0.18);
      ui.panel.root.lookAt(ctx.app.camera.position.x, 1.63, ctx.app.camera.position.z);
    }
    ctx.root.add(ui.panel.root);

    // Hydrate board tiles, spires, units & telegraphs from persistent singleton state!
    engine.hydrateFromState();
    ui.sync();

    // 9. Keyboard Controls (1/2/3 select unit, Space End Turn, U Undo Move, R Reset, M Mute, Escape Cancel)
    const onKeyDown = (e) => {
      if (ctx.app.keyIgnored?.(e)) return;
      const k = e.key.toLowerCase();
      if (k === "1") {
        audio.ensure();
        engine.selectPlayerUnit("warden");
      } else if (k === "2") {
        audio.ensure();
        engine.selectPlayerUnit("archer");
      } else if (k === "3") {
        audio.ensure();
        engine.selectPlayerUnit("pulse");
      } else if (k === " ") {
        e.preventDefault();
        audio.ensure();
        if (persistentState.phase === "victory" || persistentState.phase === "defeat") onReset();
        else engine.endPlayerTurn();
      } else if (k === "u") {
        audio.ensure();
        engine.undoMove();
      } else if (k === "r") {
        audio.ensure();
        onReset();
      } else if (k === "escape") {
        engine.cancelSelection();
      } else if (k === "m") {
        persistentState.musicEnabled = !persistentState.musicEnabled;
        audio.setMusicEnabled(persistentState.musicEnabled);
        ui.sync();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    rt.keyListener = onKeyDown;

    // Diagnostics & Gate 2 Verification Handle
    window.__KINTSUGI_XR__ = {
      state: persistentState,
      engine,
      ui,
      stageGroup,
      boardTiltGroup,
      stageLogical,
      ostMode,
      display: disp,
    };

    rt.finishLoad();
  },

  update(dt, t, ctx) {
    const rt = this._rt;
    if (!rt || !rt.engine) return;

    rt.engine.update(dt, t);
    if (rt.lavaGlowUniforms) rt.lavaGlowUniforms.uTime.value = t;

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

// Top-level synchronous registration & immediate startup load (v0.9.12: zero Playground flash!)
app.worlds.register(KintsugiTacticsXR);
app.worlds.load(WORLD_ID);
