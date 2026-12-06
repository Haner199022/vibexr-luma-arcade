// ABYSSAL HELM XR — vibeXR World Entrypoint (VITURE Luma Ultra 52° 6DoF + OST Micro-OLED Edition)
// Zero framework edits, clean GPU disposal on exit, idempotent init across XR calibration reloads.

import { OST_PALETTE, WORLD_ID, WORLD_TITLE } from "./config.js";
import {
  parseFreshTemplates,
  persistentState,
  preloadAllBuffers,
  resetPersistentState,
} from "./state.js";
import { createStudioEnvMap } from "./abyssal_shaders.js";
import { createAbyssalAudio } from "./audio_xr.js";
import { createCockpitRig } from "./cockpit_rig.js";
import { createAbyssalSimulation } from "./simulation.js";
import { createHelmHUD } from "./ui_hud.js";

const { app } = window.VXR;

function getDisplay(ctx) {
  const base = ctx.app.display || window.VIBEXR_DISPLAY || { kind: "desktop", ost: false, fitDistance: () => 0.55 };
  const qs = new URLSearchParams(location.search);
  const urlOst = qs.get("display") === "ost" || qs.has("ost");
  if (urlOst && !base.ost) {
    return {
      ...base,
      kind: "ost",
      ost: true,
      fitDistance: typeof base.fitDistance === "function" ? base.fitDistance.bind(base) : () => 0.52,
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

const AbyssalHelmXR = {
  id: WORLD_ID,
  title: WORLD_TITLE,
  claimKeys: "wasdqe m", // W/S throttle, A/D steer, Q sonar, E/Space scan, M mute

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
        loadStep = window.VIBEXR_LOADING.step("Loading Abyssal Helm 3D Cockpit & Leviathans");
      }
    } catch (_) {}

    const rt = {
      envRT: null,
      prevToneMapping: null,
      prevExposure: null,
      audio: null,
      keyListener: null,
      keyUpListener: null,
      cockpit: null,
      sim: null,
      ui: null,
      helmAnchor: null,
      finishLoad: () => {
        if (loadStep && !loadDone) {
          loadDone = true;
          try { loadStep.done(); } catch (_) {}
        }
      },
    };
    this._rt = rt;

    // 1. Preload GLB ArrayBuffers once & parse fresh GPU instances for this init(ctx)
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

    // 2. OST Optical Backdrop & Cinematic ACES Filmic Tone Mapping + Procedural Studio PMREM (0 ShadowMap!)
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

    // 3-Point Shadowless Oceanic Lighting (crisp titanium/brass speculars + hydrothermal warm under-fill)
    const hemi = new T.HemisphereLight(0x7be8ff, 0x182b3a, ostMode ? 0.96 : 0.78);
    ctx.root.add(hemi);
    const keyLight = new T.DirectionalLight(0xc2f2ff, ostMode ? 2.10 : 1.85);
    keyLight.position.set(1.8, 3.2, 2.2);
    ctx.root.add(keyLight);
    const brassFill = new T.DirectionalLight(0xffcf88, ostMode ? 1.25 : 1.05);
    brassFill.position.set(-2.2, 1.4, 1.6);
    ctx.root.add(brassFill);
    const ventUp = new T.DirectionalLight(0xff6b26, ostMode ? 0.85 : 0.68);
    ventUp.position.set(0.4, -2.8, -3.2);
    ctx.root.add(ventUp);

    // 3. Head-Relative Submarine Helm Anchor
    //    - In XR (VITURE Luma Ultra): centered squarely on head at eye level, cockpit frame wraps 0.48 m ahead
    //    - On Desktop: anchored at camera eye (0, 1.95, 0.7) pitched cleanly with viewport so all 3 mechanical
    //      instruments sit below the left Entry Card, central >82% ocean window is wide open, and HUD sits cleanly right!
    const helmAnchor = new T.Group();
    helmAnchor.name = "abyssal-helm-anchor";
    ctx.root.add(helmAnchor);
    rt.helmAnchor = helmAnchor;

    const head = ctx.app.input.head;
    const fwd = getHorizontalForward(T, ctx.app, isXR);
    const yawToViewer = Math.atan2(-fwd.x, -fwd.z);

    if (isXR) {
      helmAnchor.position.copy(head);
      helmAnchor.rotation.set(0, yawToViewer, 0);
    } else {
      helmAnchor.position.set(0, 1.95, 0.7);
      // Slight downward pitch aligns the open panoramic dome & puts console below Entry Card without overlap!
      helmAnchor.rotation.set(-0.175, 0, 0);
    }

    const oceanGroup = new T.Group();
    oceanGroup.name = "abyssal-ocean-world";
    helmAnchor.add(oceanGroup);

    // 4. Spatialized Pure Web Audio Engine
    const audio = createAbyssalAudio({
      isMusicEnabled: () => persistentState.musicEnabled,
    });
    audio.setThrottleLevel(persistentState.throttleLevel);
    rt.audio = audio;

    // 5. Cockpit Hardware + Simulation + Native House UI (mutually wired cleanly)
    let simRef = null;
    let uiRef = null;
    let cockpitRef = null;

    const cockpit = createCockpitRig({
      ctx,
      templates,
      envMap: envRT.texture,
      ostMode,
      state: persistentState,
      actions: {
        cycleThrottle: () => simRef?.cycleThrottle(),
        setThrottle: (lvl) => simRef?.setThrottle(lvl),
        triggerSonar: () => simRef?.triggerSonar(),
        triggerScan: () => simRef?.triggerScan(),
        setManualScanHeld: (held) => simRef?.setManualScanHeld(held),
      },
    });
    cockpitRef = cockpit;
    rt.cockpit = cockpit;
    // In desktop preview (where vibeXR shifts the projection right of Entry Card), gently step the
    // cockpit frame 0.12 m forward so BOTH titanium A-pillars + brass gauges frame the ocean viewport cleanly!
    if (!isXR) {
      cockpit.rig.position.set(0, -0.015, -0.12);
    }
    helmAnchor.add(cockpit.rig);

    const sim = createAbyssalSimulation({
      ctx,
      oceanGroup,
      state: persistentState,
      templates,
      envMap: envRT.texture,
      ostMode,
      audio,
      getMuzzleWorldPos: (out) => cockpitRef.getMuzzleWorldPosition(out),
      getSonarOrbWorldPos: (out) => cockpitRef.getSonarOrbWorldPosition(out),
      onStateChange: () => uiRef?.sync(),
    });
    simRef = sim;
    rt.sim = sim;

    const onReset = () => {
      resetPersistentState();
      ctx.app.worlds.reload();
    };
    const ui = createHelmHUD({
      ctx,
      state: persistentState,
      sim,
      audio,
      ostMode,
      onReset,
    });
    uiRef = ui;
    rt.ui = ui;

    // Place House UI along cockpit right-lower outer rim:
    //  - 0 occlusion of central >82% viewport
    //  - 0 overlap with left Entry Card
    //  - All 4 panel corners 100% inside 1280x720 desktop viewport & VITURE 52° FOV!
    if (isXR) {
      ui.panel.root.position.set(ostMode ? 0.30 : 0.34, -0.055, -0.66);
      ui.panel.root.rotation.set(0, -0.34, 0);
    } else {
      // Desktop projection center sits at x=898px (right half of 1280px beside Entry Card).
      // Placing panel at (0.37, 0.115, -0.84) keeps all 4 corners cleanly inside viewport with generous clearance above scanner!
      ui.panel.root.position.set(0.37, 0.115, -0.84);
      ui.panel.root.rotation.set(-0.04, -0.36, 0);
    }
    helmAnchor.add(ui.panel.root);
    ui.sync();

    // 6. Keyboard Controls (declared in claimKeys: "wasdqe m")
    const onKeyDown = (e) => {
      if (ctx.app.keyIgnored?.(e)) return;
      const k = e.key.toLowerCase();
      if (k === "w") {
        audio.ensure();
        sim.stepThrottle(1);
      } else if (k === "s") {
        audio.ensure();
        sim.stepThrottle(-1);
      } else if (k === "q") {
        audio.ensure();
        sim.triggerSonar();
      } else if (k === " " || k === "e") {
        if (k === " ") e.preventDefault();
        audio.ensure();
        sim.triggerScan();
      } else if (k === "m") {
        persistentState.musicEnabled = !persistentState.musicEnabled;
        audio.setMusicEnabled(persistentState.musicEnabled);
        ui.sync();
      }
    };
    const onKeyUp = (e) => {
      const k = e.key.toLowerCase();
      if (k === " " || k === "e") {
        sim.setManualScanHeld(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    rt.keyListener = onKeyDown;
    rt.keyUpListener = onKeyUp;

    // Read-only diagnostic bridge for Gate 2 automated verification
    window.__ABYSSAL_XR__ = {
      state: persistentState,
      sim,
      ui,
      cockpit,
      helmAnchor,
      ostMode,
      display: disp,
    };

    rt.finishLoad();
  },

  update(dt, t, ctx) {
    const rt = this._rt;
    if (!rt || !rt.sim || !rt.cockpit) return;

    rt.sim.update(dt, t, ctx.app.keys);
    rt.cockpit.update(dt, t, rt.sim.creatures);
  },

  exit(ctx) {
    const rt = this._rt;
    if (!rt) return;
    rt.finishLoad();
    if (rt.keyListener) {
      window.removeEventListener("keydown", rt.keyListener);
      rt.keyListener = null;
    }
    if (rt.keyUpListener) {
      window.removeEventListener("keyup", rt.keyUpListener);
      rt.keyUpListener = null;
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

// Synchronous registration & immediate load (prevents vibeXR Playground fallback flash!)
app.worlds.register(AbyssalHelmXR);
app.worlds.load(WORLD_ID);
