// PIGMENT. 琉璃弹珠 XR — vibeXR World Entrypoint (VITURE Luma Ultra 52° 6DoF + OST Optics)
// Strictly respects vibeXR framework red lines: zero framework edits, clean exit, idempotent init.

import {
  OST_PALETTE,
  SHOOTER_X,
  TABLE_PHYSICAL_H,
  TABLE_PHYSICAL_W,
  TABLE_SCALE,
  TABLE_TILT_RAD,
  VIEW_DISTANCE_M,
  WORLD_ID,
  WORLD_TITLE,
} from "./config.js";
import {
  parseFreshTemplates,
  persistentState,
  preloadAllBuffers,
  resetPersistentState,
} from "./state.js";
import {
  createStudioEnvMap,
  enhanceMaterialForOST,
} from "./ost_materials.js";
import { createInkPlayfield } from "./ink_playfield.js";
import { createPinballVFX } from "./vfx.js";
import { createPinballAudio } from "./audio_xr.js";
import { createPinballSimulation } from "./simulation.js";
import { createPinballConsole } from "./ui_hud.js";

const { app } = window.VXR;

function getDisplay(ctx) {
  const base = ctx.app.display || window.VIBEXR_DISPLAY || { kind: "desktop", ost: false, fitDistance: () => VIEW_DISTANCE_M };
  const qs = new URLSearchParams(location.search);
  const urlOst = qs.get("display") === "ost" || qs.has("ost");
  if (urlOst && !base.ost) {
    return {
      ...base,
      kind: "ost",
      ost: true,
      fitDistance: typeof base.fitDistance === "function" ? base.fitDistance.bind(base) : () => VIEW_DISTANCE_M,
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

function createTouchPadMesh(T, labelText, colorHex, ostMode) {
  const group = new T.Group();
  const bodyGeo = new T.BoxGeometry(0.74, 0.13, 0.36);
  const bodyMat = new T.MeshStandardMaterial({
    color: new T.Color(colorHex).multiplyScalar(0.45),
    emissive: new T.Color(colorHex),
    emissiveIntensity: ostMode ? 1.15 : 0.85,
    roughness: 0.28,
    metalness: 0.55,
  });
  const body = new T.Mesh(bodyGeo, bodyMat);
  group.add(body);

  // Crisp top icon canvas
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 128;
  const g = cv.getContext("2d");
  g.fillStyle = "rgba(8, 16, 24, 0.72)";
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = "#ffffff";
  g.lineWidth = 8;
  g.strokeRect(8, 8, 240, 112);
  g.fillStyle = "#ffffff";
  g.font = "700 48px system-ui, -apple-system, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(labelText, 128, 66);

  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  const cap = new T.Mesh(
    new T.PlaneGeometry(0.68, 0.30),
    new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
  );
  cap.rotation.x = -Math.PI * 0.5;
  cap.position.y = 0.068;
  cap.userData.noCollider = true;
  cap.userData.noHighlight = true;
  group.add(cap);

  return { group, body, bodyMat };
}

const PigmentPinballXR = {
  id: WORLD_ID,
  title: WORLD_TITLE,
  claimKeys: "adwz mr ", // A/D/Z/Arrow flippers, W nudge, Space plunger, M music, R reset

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
        loadStep = window.VIBEXR_LOADING.step("Loading Glazed Bronze Pinball 3D assets");
      }
    } catch (_) {}

    const rt = {
      ostMode,
      envRT: null,
      prevToneMapping: null,
      prevExposure: null,
      audio: null,
      keyDownListener: null,
      keyUpListener: null,
      sim: null,
      ui: null,
      stageGroup: null,
      tableTiltGroup: null,
      tableLogical: null,
      inkPlayfield: null,
      leftPad: null,
      rightPad: null,
      finishLoad: () => {
        if (loadStep && !loadDone) {
          loadDone = true;
          try { loadStep.done(); } catch (_) {}
        }
      },
    };
    this._rt = rt;

    // 1. Preload raw GLB ArrayBuffers once & parse fresh GPU instances for this init(ctx)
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

    // 2. Backdrop, ACESFilmic Tone Mapping & 3-Point Shadowless Studio Lighting (0 ShadowMaps)
    if (ostMode) {
      ctx.app.setBackdrop?.(null);
      if (ctx.app.backdrop) ctx.app.backdrop.visible = false;
    } else {
      ctx.app.setBackdrop?.(OST_PALETTE.vstSky);
    }

    rt.prevToneMapping = ctx.app.renderer.toneMapping;
    rt.prevExposure = ctx.app.renderer.toneMappingExposure;
    ctx.app.renderer.toneMapping = T.ACESFilmicToneMapping;
    ctx.app.renderer.toneMappingExposure = ostMode ? 1.16 : 1.08;

    const envRT = createStudioEnvMap(T, ctx.app.renderer);
    rt.envRT = envRT;

    const hemi = new T.HemisphereLight(0xbbe8f5, 0x2e4046, ostMode ? 0.96 : 0.78);
    ctx.root.add(hemi);
    const keyLight = new T.DirectionalLight(0xffe4b8, ostMode ? 2.25 : 2.0);
    keyLight.position.set(1.8, 3.2, 2.2);
    ctx.root.add(keyLight);
    const rimLight = new T.DirectionalLight(0x4cf0df, ostMode ? 1.45 : 1.15);
    rimLight.position.set(-2.2, 2.2, -1.8);
    ctx.root.add(rimLight);

    // 3. Stage Hierarchy: stageGroup (carryable level table) -> tableTiltGroup (+20° pitch) -> tableLogical (0.1 scale)
    const stageGroup = new T.Group();
    stageGroup.name = "pinball-stage";
    ctx.root.add(stageGroup);
    rt.stageGroup = stageGroup;

    const tableTiltGroup = new T.Group();
    tableTiltGroup.name = "pinball-tilt-20deg";
    tableTiltGroup.rotation.x = TABLE_TILT_RAD; // 20° golden pitch toward viewer!
    stageGroup.add(tableTiltGroup);
    rt.tableTiltGroup = tableTiltGroup;

    const tableLogical = new T.Group();
    tableLogical.name = "pinball-logical";
    tableLogical.scale.setScalar(TABLE_SCALE);
    tableTiltGroup.add(tableLogical);
    rt.tableLogical = tableLogical;

    // Head-relative placement: 0.64m sweet spot for VITURE Luma Ultra 52° FOV!
    const head = ctx.app.input.head;
    const fwd = getHorizontalForward(T, ctx.app, isXR);
    const right = new T.Vector3().crossVectors(fwd, new T.Vector3(0, 1, 0)).normalize();
    const yawToViewer = Math.atan2(-fwd.x, -fwd.z);

    if (isXR) {
      const fitD = typeof disp.fitDistance === "function"
        ? disp.fitDistance(TABLE_PHYSICAL_W, TABLE_PHYSICAL_H, 0.82)
        : VIEW_DISTANCE_M;
      const dist = ostMode ? Math.max(0.58, Math.min(0.70, fitD)) : VIEW_DISTANCE_M;
      stageGroup.position
        .copy(head)
        .addScaledVector(fwd, dist)
        .addScaledVector(right, ostMode ? -0.05 : -0.07);
      stageGroup.position.y = Math.max(0.75, head.y - 0.14);
      stageGroup.rotation.set(0, yawToViewer, 0);
    } else {
      // Desktop showcase framing: centered cleanly between left Entry Card and right House UI panel,
      // keeping both front 3D flipper pads, brass plunger knob, and crown arch 100% inside viewport!
      stageGroup.position.set(-0.05, 1.66, -0.20);
      stageGroup.rotation.set(0, 0.04, 0);
    }

    // 4. Mount Cycles-Baked Carved Bronze & Walnut-Obsidian Cabinet
    const cabinet = templates.pinball_cabinet.clone(true);
    cabinet.name = "pinball-cabinet-mesh";
    cabinet.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        const isWood = o.name.includes("Walnut") || o.material.name.includes("wood");
        const isGlow = o.name.includes("Glow") || o.name.includes("Gem");
        enhanceMaterialForOST(T, o.material, {
          rimColor: isGlow ? 0x1ee3c2 : isWood ? 0x568ea0 : OST_PALETTE.bronzeRim,
          rimStrength: isWood ? 0.22 : isGlow ? 0.62 : 0.44,
          rimPower: isWood ? 3.2 : 2.5,
          ostMode,
          envMap: envRT.texture,
        });
      }
    });
    tableLogical.add(cabinet);

    // 5. Mount Dynamic Luminous Watercolor Glaze Playfield Surface
    const inkPlayfield = createInkPlayfield(T, { ostMode, envMap: envRT.texture });
    tableLogical.add(inkPlayfield.mesh);
    rt.inkPlayfield = inkPlayfield;

    // 6. Spatial Pentatonic Audio, Instanced VFX & Core 8-Substep Simulation
    const audio = createPinballAudio({
      getTablePosition: () => stageGroup.position,
      isMusicEnabled: () => persistentState.musicEnabled,
    });
    rt.audio = audio;

    const vfx = createPinballVFX(T, tableLogical, ostMode);
    let uiRef = null;
    const sim = createPinballSimulation({
      THREE: T,
      state: persistentState,
      tableLogical,
      templates,
      envMap: envRT.texture,
      ostMode,
      inkPlayfield,
      vfx,
      audio,
      onStateChange: () => uiRef?.sync(),
    });
    rt.sim = sim;

    // 7. Carryable Stage Base (1-hand translate, 2-hand Y-rotate & bounded scale, handle restricted to underside!)
    const baseCarryBox = new T.Box3(
      new T.Vector3(-0.22, -0.14, -0.28),
      new T.Vector3(0.22, -0.04, 0.28)
    );
    ctx.add(stageGroup, {
      draggable: true,
      twoHand: true,
      level: { minScale: 0.65, maxScale: 1.50 },
      box: baseCarryBox,
      highlight: true,
      constrain: ({ position }) => {
        position.y = T.MathUtils.clamp(position.y, 0.65, 1.85);
      },
    });

    // Hands-on near-field anti-ray-flicker zone above interior playfield
    const workZone = new T.Mesh(
      new T.BoxGeometry(0.42, 0.12, 0.50),
      new T.MeshBasicMaterial({ visible: false })
    );
    workZone.name = "pinball-hands-work-zone";
    workZone.position.set(0, 0.06, -0.02);
    tableTiltGroup.add(workZone);
    ctx.add(workZone, { near: true, far: false, highlight: false });

    // 8. Front-Edge 3D Luminous Flipper Touch Pads (Hands poke/press + Ray/Mouse click!)
    const leftPad = createTouchPadMesh(T, "◀ L FLIP", 0x1ee3c2, ostMode);
    leftPad.group.name = "pad-flipper-left";
    leftPad.group.position.set(-1.32, 0.24, 2.95);
    tableLogical.add(leftPad.group);
    rt.leftPad = leftPad;

    const leftIt = ctx.add(leftPad.body, { near: true, far: true, precise: true, highlight: true });
    leftIt.on("press", () => sim.setFlipperInput(-1, true));
    leftIt.on("release", () => sim.setFlipperInput(-1, false));
    leftIt.on("tap", () => sim.pulseFlipper(-1));

    const rightPad = createTouchPadMesh(T, "R FLIP ▶", 0x3da2ff, ostMode);
    rightPad.group.name = "pad-flipper-right";
    rightPad.group.position.set(0.92, 0.24, 2.95);
    tableLogical.add(rightPad.group);
    rt.rightPad = rightPad;

    const rightIt = ctx.add(rightPad.body, { near: true, far: true, precise: true, highlight: true });
    rightIt.on("press", () => sim.setFlipperInput(1, true));
    rightIt.on("release", () => sim.setFlipperInput(1, false));
    rightIt.on("tap", () => sim.pulseFlipper(1));

    // Interactive Plunger Handle Collider (press to charge, release/tap to launch!)
    const plungerHit = new T.Mesh(
      new T.BoxGeometry(0.36, 0.34, 0.78),
      new T.MeshBasicMaterial({ visible: false })
    );
    plungerHit.name = "plunger-hit";
    plungerHit.position.set(SHOOTER_X, 0.16, 2.88);
    tableLogical.add(plungerHit);
    const plungerIt = ctx.add(plungerHit, { near: true, far: true, precise: true, highlight: true });
    plungerIt.on("press", () => sim.startPlungerCharge());
    plungerIt.on("release", () => sim.releasePlunger());
    plungerIt.on("tap", () => sim.launchReadyBall(0.90));

    // 9. World Title Floating Clear Above Crown Arch (rules 47a)
    const titleLabel = ctx.label("PIGMENT. 琉璃弹珠 XR", { height: 0.032, color: "#fff4d6" });
    titleLabel.name = "world-title-banner";
    titleLabel.position.set(0, 0.24, -0.28);
    titleLabel.userData.noCollider = true;
    titleLabel.userData.noHighlight = true;
    stageGroup.add(titleLabel);

    // 10. Framework-Native House UI Gallery Console (to the right of table, inside 52° FOV!)
    const onReset = () => {
      resetPersistentState();
      ctx.app.worlds.reload();
    };
    const ui = createPinballConsole({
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
      const panelDist = ostMode ? 0.64 : 0.68;
      const sideOffset = ostMode ? 0.36 : 0.42;
      ui.panel.root.position
        .copy(head)
        .addScaledVector(fwd, panelDist)
        .addScaledVector(right, sideOffset);
      ui.panel.root.position.y = Math.max(0.82, head.y - 0.06);
      ui.panel.root.lookAt(head.x, ui.panel.root.position.y, head.z);
    } else {
      ui.panel.root.position.set(0.37, 1.72, -0.20);
      ui.panel.root.lookAt(ctx.app.camera.position.x, 1.72, ctx.app.camera.position.z);
    }
    ctx.root.add(ui.panel.root);

    // Hydrate balls, lit chimes & saved watercolor ink artwork across XR reloads!
    sim.hydrateFromState();
    ui.sync();

    // 11. Keyboard Controls (A/D/Arrows/Z/Slash flippers, Space plunger, W/ArrowUp nudge, M music, R reset)
    const onKeyDown = (e) => {
      if (ctx.app.keyIgnored?.(e)) return;
      const k = e.key.toLowerCase();
      if (k === "a" || k === "arrowleft" || k === "z") {
        e.preventDefault();
        sim.setFlipperInput(-1, true);
      } else if (k === "d" || k === "arrowright" || k === "/") {
        e.preventDefault();
        sim.setFlipperInput(1, true);
      } else if (e.code === "Space" || k === " ") {
        e.preventDefault();
        if (persistentState.phase === "gameover") {
          onReset();
        } else if (!e.repeat) {
          sim.startPlungerCharge();
        }
      } else if (k === "w" || k === "arrowup") {
        e.preventDefault();
        if (!e.repeat) sim.nudgeTable();
      } else if (k === "m" && !e.repeat) {
        persistentState.musicEnabled = !persistentState.musicEnabled;
        audio.setMusicEnabled(persistentState.musicEnabled);
        ui.sync();
      }
    };

    const onKeyUp = (e) => {
      const k = e.key.toLowerCase();
      if (k === "a" || k === "arrowleft" || k === "z") {
        sim.setFlipperInput(-1, false);
      } else if (k === "d" || k === "arrowright" || k === "/") {
        sim.setFlipperInput(1, false);
      } else if (e.code === "Space" || k === " ") {
        sim.releasePlunger();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    rt.keyDownListener = onKeyDown;
    rt.keyUpListener = onKeyUp;

    // Read-only test & telemetry bridge
    window.__PINBALL_XR__ = {
      state: persistentState,
      sim,
      ui,
      stageGroup,
      tableLogical,
      inkPlayfield,
      ostMode,
      display: disp,
    };

    rt.finishLoad();
  },

  update(dt, t, ctx) {
    const rt = this._rt;
    if (!rt || !rt.sim) return;

    rt.sim.update(dt, t);

    // Subtle table nudge recoil animation
    if (rt.tableTiltGroup) {
      const sh = persistentState.tableShake;
      rt.tableTiltGroup.position.x = sh > 0 ? Math.sin(t * 58) * sh * 0.008 : 0;
      rt.tableTiltGroup.position.z = sh > 0 ? Math.cos(t * 46) * sh * 0.006 : 0;
    }

    // Tactile depression feedback on front luminous flipper pads
    if (rt.leftPad) {
      const onL = rt.sim.input.leftHeld || rt.sim.input.leftPulseTimer > 0;
      rt.leftPad.group.position.y = onL ? 0.19 : 0.24;
      rt.leftPad.bodyMat.emissiveIntensity = onL ? 2.1 : (rt.ostMode ? 1.15 : 0.85);
    }
    if (rt.rightPad) {
      const onR = rt.sim.input.rightHeld || rt.sim.input.rightPulseTimer > 0;
      rt.rightPad.group.position.y = onR ? 0.19 : 0.24;
      rt.rightPad.bodyMat.emissiveIntensity = onR ? 2.1 : (rt.ostMode ? 1.15 : 0.85);
    }

    // Sync spatial audio listener to viewer head
    if (rt.audio) {
      const q = ctx.session ? ctx.app.input.headQuat : ctx.app.camera.quaternion;
      rt.audio.updateListener(ctx.app.input.head, q, ctx.THREE);
    }
  },

  exit(ctx) {
    const rt = this._rt;
    if (!rt) return;
    rt.finishLoad();
    if (rt.keyDownListener) {
      window.removeEventListener("keydown", rt.keyDownListener);
      rt.keyDownListener = null;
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

// Synchronous registration & startup load (v0.9.12: prevents Playground flash!)
app.worlds.register(PigmentPinballXR);
app.worlds.load(WORLD_ID);
