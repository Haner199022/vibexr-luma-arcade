// ASTROLABE ZERO — vibeXR World Entrypoint
// Crafted for VITURE Luma Ultra (52° 6DoF + Hand Tracking, Sony Micro-OLED Additive OST Optics)
// Strictly honors vibeXR red lines: zero framework edits, ACES + PMREM restored in exit(), idempotent reload.

import {
  ARTIFACT_DIAMETER_M,
  ARTIFACT_HEIGHT_M,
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
import { createStudioEnvMap } from "./ost_materials.js";
import { createAstrolabeAudio } from "./audio_xr.js";
import { createPuzzleEngine } from "./puzzle_engine.js";
import { createAstrolabeConsole } from "./ui_hud.js";

const { app } = window.VXR;

function getDisplay(ctx) {
  const base =
    ctx.app.display || window.VIBEXR_DISPLAY || { kind: "desktop", ost: false, fitDistance: () => 0.58 };
  const qs = new URLSearchParams(location.search);
  const urlOst = qs.get("display") === "ost" || qs.has("ost");
  if (urlOst && !base.ost) {
    return {
      ...base,
      kind: "ost",
      ost: true,
      fitDistance: typeof base.fitDistance === "function" ? base.fitDistance.bind(base) : () => 0.58,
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

const AstrolabeZeroXR = {
  id: WORLD_ID,
  title: WORLD_TITLE,
  claimKeys: "123qe m", // 1/2/3 rings, Q/E prisms, Space resonate core, M music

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
        loadStep = window.VIBEXR_LOADING.step("Loading Astrolabe Zero horology assets");
      }
    } catch (_) {}

    const rt = {
      envRT: null,
      prevToneMapping: null,
      prevExposure: null,
      audio: null,
      keyListener: null,
      puzzle: null,
      ui: null,
      stageGroup: null,
      stageLogical: null,
      titleLabel: null,
      unlockedTitleLabel: null,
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

    // 1. Preload GLB ArrayBuffers once & parse fresh GPU instances for this init()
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

    // 2. Backdrop, ACES Filmic Tone Mapping & Procedural Watchmaker PMREM (restored in exit!)
    if (ostMode) {
      ctx.app.setBackdrop?.(null);
      if (ctx.app.backdrop) ctx.app.backdrop.visible = false;
    } else {
      ctx.app.setBackdrop?.(OST_PALETTE.vstSky);
    }

    rt.prevToneMapping = ctx.app.renderer.toneMapping;
    rt.prevExposure = ctx.app.renderer.toneMappingExposure;
    ctx.app.renderer.toneMapping = T.ACESFilmicToneMapping;
    ctx.app.renderer.toneMappingExposure = ostMode ? 1.24 : 1.12;

    const envRT = createStudioEnvMap(T, ctx.app.renderer);
    rt.envRT = envRT;

    // 3-point shadowless watchmaker gallery lighting (NO ShadowMap per hardware rule!)
    const hemi = new T.HemisphereLight(0xc2e6ff, 0x2c3648, ostMode ? 0.95 : 0.78);
    ctx.root.add(hemi);
    const keyLight = new T.DirectionalLight(0xffe2ad, ostMode ? 2.45 : 2.15);
    keyLight.position.set(1.8, 3.2, 2.0);
    ctx.root.add(keyLight);
    const rimLight = new T.DirectionalLight(0x52dcff, ostMode ? 1.55 : 1.20);
    rimLight.position.set(-2.4, 2.0, -2.0);
    ctx.root.add(rimLight);
    const frontFill = new T.DirectionalLight(0xdceaff, ostMode ? 0.85 : 0.65);
    frontFill.position.set(0.2, 1.4, 2.8);
    ctx.root.add(frontFill);

    // 3. Hero Stage Root (0.38 m diameter floating astrolabe puzzle box)
    const stageGroup = new T.Group();
    stageGroup.name = "astrolabe-stage";
    ctx.root.add(stageGroup);
    rt.stageGroup = stageGroup;

    const stageLogical = new T.Group();
    stageLogical.name = "astrolabe-logical";
    stageLogical.scale.setScalar(WORLD_SCALE);
    stageGroup.add(stageLogical);
    rt.stageLogical = stageLogical;

    // Head-relative placement: exact 0.58 m comfortable floating reach in VITURE Luma Ultra 52° FOV!
    const head = ctx.app.input.head;
    const fwd = getHorizontalForward(T, ctx.app, isXR);
    const right = new T.Vector3().crossVectors(fwd, new T.Vector3(0, 1, 0)).normalize();
    const yawToViewer = Math.atan2(-fwd.x, -fwd.z);

    if (isXR) {
      const fitD =
        typeof disp.fitDistance === "function"
          ? disp.fitDistance(ARTIFACT_DIAMETER_M, ARTIFACT_HEIGHT_M, 0.78)
          : 0.58;
      const dist = ostMode ? Math.max(0.54, Math.min(0.64, fitD)) : 0.58;
      stageGroup.position
        .copy(head)
        .addScaledVector(fwd, dist)
        .addScaledVector(right, ostMode ? -0.04 : -0.06);
      stageGroup.position.y = Math.max(0.82, head.y - (ostMode ? 0.10 : 0.14));
      stageGroup.rotation.set(0, yawToViewer, 0);
    } else {
      // Desktop hero framing: centered cleanly in right-of-card showcase zone with generous headroom for celestial dome
      stageGroup.position.set(-0.22, 1.62, -0.10);
      stageGroup.rotation.set(0, 0.14, 0);
    }

    // 4. Audio & 3-Act Puzzle Engine
    const audio = createAstrolabeAudio({
      isMusicEnabled: () => persistentState.musicEnabled,
    });
    rt.audio = audio;

    let uiRef = null;
    const syncTitleAndUI = () => {
      uiRef?.sync();
      if (rt.titleLabel && rt.unlockedTitleLabel) {
        rt.titleLabel.visible = !persistentState.unlocked;
        rt.unlockedTitleLabel.visible = persistentState.unlocked;
      }
    };

    const puzzle = createPuzzleEngine({
      ctx,
      state: persistentState,
      stageLogical,
      templates,
      envMap: envRT.texture,
      ostMode,
      audio,
      onStateChange: syncTitleAndUI,
    });
    rt.puzzle = puzzle;

    // 5. Carryable Base Handle (level: true -> 1-hand move, 2-hand Y-rotate/scale; box restricted strictly below rings!)
    const baseCarryBox = new T.Box3(
      new T.Vector3(-0.20, -0.02, -0.20),
      new T.Vector3(0.20, 0.028, 0.20)
    );
    ctx.add(stageGroup, {
      draggable: true,
      twoHand: true,
      level: { minScale: 0.65, maxScale: 1.55 },
      box: baseCarryBox,
      highlight: true,
      constrain: ({ position }) => {
        position.y = T.MathUtils.clamp(position.y, 0.68, 1.85);
      },
    });

    // Near-field anti-ray-flicker zone for 6DoF hand manipulation directly over the clockwork
    const workZone = new T.Mesh(
      new T.CylinderGeometry(0.22, 0.22, 0.16, 12),
      new T.MeshBasicMaterial({ visible: false })
    );
    workZone.name = "hands-on-work-zone";
    workZone.position.set(0, 0.10, 0);
    stageGroup.add(workZone);
    ctx.add(workZone, { near: true, far: false, highlight: false });

    // 6. Floating World Title Banner cleanly above tallest element (rules 47a)
    const titleLabel = ctx.label("星仪密匣 · ASTROLABE ZERO", { height: 0.028, color: "#ffe7ab" });
    titleLabel.name = "world-title-banner";
    titleLabel.position.set(0, 0.23, -0.10);
    titleLabel.userData.noCollider = true;
    titleLabel.userData.noHighlight = true;
    stageGroup.add(titleLabel);
    rt.titleLabel = titleLabel;

    const unlockedTitleLabel = ctx.label("✦ ASTROLABE UNLOCKED ✦", { height: 0.032, color: "#72f5ff" });
    unlockedTitleLabel.name = "world-unlocked-banner";
    unlockedTitleLabel.position.set(0, 0.27, -0.06);
    unlockedTitleLabel.visible = false;
    unlockedTitleLabel.userData.noCollider = true;
    unlockedTitleLabel.userData.noHighlight = true;
    stageGroup.add(unlockedTitleLabel);
    rt.unlockedTitleLabel = unlockedTitleLabel;

    // 7. Native House UI Control Deck (lower-right ergonomic zone, zero occlusion of astrolabe or entry card!)
    const onReset = () => {
      resetPersistentState();
      ctx.app.worlds.reload();
    };
    const ui = createAstrolabeConsole({
      ctx,
      state: persistentState,
      puzzle,
      audio,
      ostMode,
      onReset,
    });
    uiRef = ui;
    rt.ui = ui;

    if (isXR) {
      const panelDist = ostMode ? 0.60 : 0.64;
      const sideOffset = ostMode ? 0.29 : 0.34;
      ui.panel.root.position
        .copy(head)
        .addScaledVector(fwd, panelDist)
        .addScaledVector(right, sideOffset);
      ui.panel.root.position.y = Math.max(0.76, head.y - 0.14);
      ui.panel.root.lookAt(head.x, ui.panel.root.position.y, head.z);
    } else {
      // Lower-right ergonomic console cleanly beside astrolabe with full 4-corner margin inside 1280x720 viewport!
      ui.panel.root.position.set(0.18, 1.56, -0.06);
      ui.panel.root.scale.setScalar(0.88);
      ui.panel.root.lookAt(ctx.app.camera.position.x, 1.60, ctx.app.camera.position.z);
    }
    ctx.root.add(ui.panel.root);

    // Hydrate exact progress seamlessly across XR calibration reloads
    puzzle.hydrateFromState();
    syncTitleAndUI();

    // 8. Unified Keyboard Shortcuts (1/2/3 rings, Q/E prisms, Space resonate, M music)
    const onKeyDown = (e) => {
      if (ctx.app.keyIgnored?.(e)) return;
      const k = e.key.toLowerCase();
      if (k === "1") {
        audio.ensure();
        puzzle.rotateRing(0, 1);
      } else if (k === "2") {
        audio.ensure();
        puzzle.rotateRing(1, 1);
      } else if (k === "3") {
        audio.ensure();
        puzzle.rotateRing(2, 1);
      } else if (k === "q") {
        audio.ensure();
        puzzle.cycleSelectedPrism();
      } else if (k === "e") {
        audio.ensure();
        if (persistentState.drawerOpen && !persistentState.prismDeployed) {
          puzzle.deployDrawerPrism();
        } else {
          puzzle.rotatePrism(persistentState.selectedPrism, 1);
        }
      } else if (k === " ") {
        e.preventDefault();
        audio.ensure();
        puzzle.triggerCoreResonance();
      } else if (k === "m") {
        persistentState.musicEnabled = !persistentState.musicEnabled;
        audio.setMusicEnabled(persistentState.musicEnabled);
        ui.sync();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    rt.keyListener = onKeyDown;

    // Read-only diagnostic bridge for Gate 2 real-input E2E verification
    window.__ASTROLABE_XR__ = {
      state: persistentState,
      puzzle,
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
    if (!rt || !rt.puzzle) return;
    rt.puzzle.update(dt, t, ctx.app.camera);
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

// Top-level synchronous registration & immediate load (prevents Playground fallback flash!)
app.worlds.register(AstrolabeZeroXR);
app.worlds.load(WORLD_ID);
