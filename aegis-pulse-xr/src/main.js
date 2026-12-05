// 光矢回响 · AEGIS PULSE XR — vibeXR World Entrypoint
// Tailored for VITURE Luma Ultra (52° 6DoF + Hand Tracking, Sony Micro-OLED Additive OST)
// Zero edits to vibeXR framework; idempotent init(); clean resource teardown in exit().

import {
  GATE_FAR_Z,
  GATE_NEAR_Z,
  OST_PALETTE,
  SHIELD_LIMIT_X,
  SHIELD_LIMIT_Y,
  SHIELD_MODEL_SCALE,
  SHIELD_Z,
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
  createHexShieldMaterial,
  createStudioEnvMap,
  createTimeFieldVeil,
  enhanceMaterialForOST,
} from "./ost_materials.js";
import { createAegisAudio } from "./audio_xr.js";
import { createVFXSystem } from "./vfx.js";
import { createSimulation } from "./simulation.js";
import { createAegisHUD } from "./ui_hud.js";

const { app } = window.VXR;

function getDisplay(ctx) {
  const base = ctx.app.display || window.VIBEXR_DISPLAY || { kind: "desktop", ost: false, fitDistance: () => 0.8 };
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

const AegisPulseXR = {
  id: WORLD_ID,
  title: WORLD_TITLE,
  claimKeys: " mr123", // Space = AEGIS NOVA / Start, M = Music, R = Reset, 1/2/3 = Wave quick jump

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
        loadStep = window.VIBEXR_LOADING.step("Loading AEGIS PULSE 3D Armory");
      }
    } catch (_) {}

    const rt = {
      envRT: null,
      prevToneMapping: null,
      prevExposure: null,
      audio: null,
      keyListener: null,
      pointerListener: null,
      sim: null,
      ui: null,
      arenaRoot: null,
      shieldGroup: null,
      shieldUniforms: null,
      timeVeil: null,
      gates: [],
      raycaster: new T.Raycaster(),
      ndc: new T.Vector2(),
      shieldPlane: new T.Plane(),
      planeNormal: new T.Vector3(),
      planePoint: new T.Vector3(),
      hitWorld: new T.Vector3(),
      hitLocal: new T.Vector3(),
      handLocal: new T.Vector3(),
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

    // 2. Backdrop (hidden in OST mode!) + ACESFilmic Tone Mapping + Procedural Studio PMREM
    if (ostMode) {
      ctx.app.setBackdrop?.(null);
      if (ctx.app.backdrop) ctx.app.backdrop.visible = false;
    } else {
      ctx.app.setBackdrop?.(OST_PALETTE.vstSky);
    }

    rt.prevToneMapping = ctx.app.renderer.toneMapping;
    rt.prevExposure = ctx.app.renderer.toneMappingExposure;
    ctx.app.renderer.toneMapping = T.ACESFilmicToneMapping;
    ctx.app.renderer.toneMappingExposure = ostMode ? 1.24 : 1.10;

    const envRT = createStudioEnvMap(T, ctx.app.renderer);
    rt.envRT = envRT;

    // Shadowless 3-point aerospace metallic lighting (0 ShadowMaps!)
    const hemi = new T.HemisphereLight(0x8be4ff, 0x162436, ostMode ? 1.05 : 0.85);
    ctx.root.add(hemi);
    const keyLight = new T.DirectionalLight(0xffdfb0, ostMode ? 2.25 : 2.05);
    keyLight.position.set(2.4, 3.6, 2.5);
    ctx.root.add(keyLight);
    const rimLight = new T.DirectionalLight(0x2ce8ff, ostMode ? 1.65 : 1.35);
    rimLight.position.set(-2.6, 2.2, -2.8);
    ctx.root.add(rimLight);

    // 3. Viewer-Aligned Pure Frontal Arena Root (strictly 35° frontal cone, zero head-turning!)
    const arenaRoot = new T.Group();
    arenaRoot.name = "aegis-frontal-arena";
    ctx.root.add(arenaRoot);
    rt.arenaRoot = arenaRoot;

    const head = ctx.app.input.head;
    if (isXR) {
      const fwd = getHorizontalForward(T, ctx.app, true);
      const yaw = Math.atan2(-fwd.x, -fwd.z);
      arenaRoot.position.copy(head);
      arenaRoot.rotation.set(0, yaw, 0);
    } else {
      // Desktop: align frontal corridor cleanly with default camera eye & sightline,
      // gently offset (-0.032 rad) so the left Entry Card & right HUD flank the central star-gate symmetrically!
      arenaRoot.position.copy(ctx.app.camera.position);
      arenaRoot.quaternion.copy(ctx.app.camera.quaternion);
      arenaRoot.rotateY(-0.032);
    }
    arenaRoot.updateWorldMatrix(true, true);

    // 4. Two Hollow Floating Star-Gates (2.25m & 4.65m ahead — 86% open center for OST passthrough!)
    const gateSpecs = [
      { name: "arena-gate-near", z: GATE_NEAR_Z, scale: 0.72 },
      { name: "arena-gate-far", z: GATE_FAR_Z, scale: 1.08 },
    ];
    for (const gs of gateSpecs) {
      const g = templates.arena_gate.clone(true);
      g.name = gs.name;
      g.position.set(0, 0.0, gs.z);
      g.scale.setScalar(gs.scale);
      g.traverse((o) => {
        o.userData.noCollider = true;
        o.userData.noHighlight = true;
        if (o.isMesh && o.material) {
          o.material = o.material.clone();
          enhanceMaterialForOST(T, o.material, {
            rimColor: OST_PALETTE.cyan,
            rimStrength: 0.42,
            rimPower: 2.8,
            ostMode,
            envMap: envRT.texture,
          });
        }
      });
      arenaRoot.add(g);
      rt.gates.push(g);
    }

    // Peripheral Bullet-Time Field Reticle Ring floating gently at z = -1.35 m (zero center occlusion)
    const timeVeil = createTimeFieldVeil(T, ostMode);
    timeVeil.mesh.position.set(0, 0, -1.35);
    arenaRoot.add(timeVeil.mesh);
    rt.timeVeil = timeVeil;

    // 5. Player Kinetic Hex Shield (`aegis_shield.glb`) floating at z = -0.48 m
    const shieldGroup = new T.Group();
    shieldGroup.name = "aegis-shield-rig";
    shieldGroup.position.set(persistentState.shieldPos.x, persistentState.shieldPos.y, SHIELD_Z);
    arenaRoot.add(shieldGroup);
    rt.shieldGroup = shieldGroup;

    const shieldModel = templates.aegis_shield.clone(true);
    shieldModel.name = "aegis-shield-mesh";
    shieldModel.scale.setScalar(SHIELD_MODEL_SCALE);
    const hexShader = createHexShieldMaterial(T, ostMode);
    rt.shieldUniforms = hexShader.uniforms;

    shieldModel.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh) {
        if (o.name.includes("shield_energy_face") || o.material?.name?.includes("CrystalHex")) {
          o.material = hexShader.mat;
        } else if (o.material) {
          o.material = o.material.clone();
          enhanceMaterialForOST(T, o.material, {
            rimColor: OST_PALETTE.cyan,
            rimStrength: 0.56,
            rimPower: 2.3,
            ostMode,
            envMap: envRT.texture,
          });
        }
      }
    });
    shieldGroup.add(shieldModel);

    // 6. Audio, VFX & Combat Simulation
    const audio = createAegisAudio({
      isMusicEnabled: () => persistentState.musicEnabled,
    });
    rt.audio = audio;

    const vfx = createVFXSystem(T, arenaRoot, ostMode);
    let uiRef = null;
    const sim = createSimulation({
      THREE: T,
      state: persistentState,
      arenaRoot,
      shieldGroup,
      shieldUniforms: hexShader.uniforms,
      templates,
      envMap: envRT.texture,
      ostMode,
      vfx,
      audio,
      onStateChange: () => uiRef?.sync(),
    });
    rt.sim = sim;

    // 7. Framework-Native House UI HUD (bottom-right control panel + top visor strip; zero overlap!)
    const onReset = () => {
      resetPersistentState();
      ctx.app.worlds.reload();
    };
    const ui = createAegisHUD({
      ctx,
      state: persistentState,
      sim,
      audio,
      ostMode,
      onReset,
    });
    uiRef = ui;
    rt.ui = ui;

    if (ostMode && isXR) {
      ui.panel.root.scale.setScalar(0.74);
      ui.panel.root.position.set(0.24, -0.095, -0.82);
    } else if (ostMode) {
      // Desktop OST preview (?display=ost): clean bottom-right inside viewport with generous right margin
      ui.panel.root.scale.setScalar(0.84);
      ui.panel.root.position.set(0.39, -0.155, -0.82);
    } else {
      ui.panel.root.scale.setScalar(0.86);
      ui.panel.root.position.set(0.41, -0.155, -0.82);
    }
    ui.panel.root.lookAt(0, ui.panel.root.position.y * 0.65, 0);
    arenaRoot.add(ui.panel.root);

    // Top Visor Readout Strip high above combat cone (never blocks enemies or left desktop Entry Card!)
    ui.visorStrip.mesh.position.set(0.0, ostMode && isXR ? 0.145 : 0.30, -0.82);
    ui.visorStrip.mesh.scale.setScalar(ostMode && isXR ? 0.72 : 1.0);
    arenaRoot.add(ui.visorStrip.mesh);

    // Hydrate surviving enemies & bolts across XR session / calibration reloads!
    sim.hydrateFromState();
    ui.sync();

    // 8. Real-Time Mouse Pointer -> Shield Plane Tracking (natural effortless parry aiming on Desktop!)
    const onPointerMove = (e) => {
      if (ctx.session) return;
      const dom = ctx.app.renderer.domElement;
      const rect = dom.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      rt.ndc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      rt.raycaster.setFromCamera(rt.ndc, ctx.app.camera);

      // Build live world plane for z_local = SHIELD_Z inside arenaRoot
      arenaRoot.updateWorldMatrix(true, false);
      rt.planePoint.set(0, 0, SHIELD_Z).applyMatrix4(arenaRoot.matrixWorld);
      rt.planeNormal.set(0, 0, 1).transformDirection(arenaRoot.matrixWorld).normalize();
      rt.shieldPlane.setFromNormalAndCoplanarPoint(rt.planeNormal, rt.planePoint);

      if (rt.raycaster.ray.intersectPlane(rt.shieldPlane, rt.hitWorld)) {
        rt.hitLocal.copy(rt.hitWorld);
        arenaRoot.worldToLocal(rt.hitLocal);
        sim.setShieldTarget(rt.hitLocal.x, rt.hitLocal.y);
      }
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    rt.pointerListener = onPointerMove;

    // 9. Keyboard Shortcuts (Space = Start / AEGIS NOVA, M = Music, R = Reset, 1/2/3 = Wave)
    const onKeyDown = (e) => {
      if (ctx.app.keyIgnored?.(e)) return;
      const k = e.key.toLowerCase();
      if (k === " ") {
        e.preventDefault();
        audio.ensure();
        if (persistentState.phase === "ready") {
          sim.startWave(0);
        } else if (persistentState.phase === "wave") {
          sim.triggerAegisNova();
        } else if (persistentState.phase === "victory" || persistentState.phase === "defeat") {
          onReset();
        }
      } else if (k === "m") {
        persistentState.musicEnabled = !persistentState.musicEnabled;
        audio.setMusicEnabled(persistentState.musicEnabled);
        ui.sync();
      } else if (k === "r") {
        onReset();
      } else if (k === "1" || k === "2" || k === "3") {
        sim.startWave(Number(k) - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    rt.keyListener = onKeyDown;

    // Expose read-only diagnostics handle for automated verification
    window.__AEGIS_XR__ = {
      state: persistentState,
      sim,
      ui,
      arenaRoot,
      shieldGroup,
      ostMode,
      display: disp,
    };

    rt.finishLoad();
  },

  update(dt, t, ctx) {
    const rt = this._rt;
    if (!rt || !rt.sim) return;

    // In XR mode, track bare hand palm / controller directly onto the frontal shield plane!
    if (ctx.session && ctx.app.input?.list) {
      const sources = ctx.app.input.list();
      const hand =
        sources.find((s) => s.active && s.handedness === "right" && (s.palmCenter || s.rayOrigin)) ||
        sources.find((s) => s.active && (s.palmCenter || s.rayOrigin));
      if (hand) {
        const srcPos = hand.palmCenter || hand.pokePoint || hand.rayOrigin;
        if (srcPos) {
          rt.handLocal.copy(srcPos);
          rt.arenaRoot.worldToLocal(rt.handLocal);
          // Amplify subtle wrist/hand excursions comfortably inside 52° FOV shield plane
          rt.sim.setShieldTarget(
            ctx.THREE.MathUtils.clamp(rt.handLocal.x * 1.15, -SHIELD_LIMIT_X, SHIELD_LIMIT_X),
            ctx.THREE.MathUtils.clamp((rt.handLocal.y + 0.12) * 1.15, -SHIELD_LIMIT_Y, SHIELD_LIMIT_Y)
          );
        }
      }
    }

    rt.sim.update(dt, t);

    // Subtle floating star-gate counter-breathing & Bullet-Time peripheral reticle update
    if (rt.gates.length >= 2) {
      rt.gates[0].rotation.z = Math.sin(t * 0.25) * 0.025;
      rt.gates[1].rotation.z = -Math.sin(t * 0.20) * 0.032;
    }
    if (rt.timeVeil) {
      rt.timeVeil.uniforms.uTime.value = t;
      const slowAmt = ctx.THREE.MathUtils.clamp(1.0 - (persistentState.timeScale - 0.22) / 0.78, 0.0, 1.0);
      rt.timeVeil.uniforms.uSlowAmount.value = 0.22 + slowAmt * 0.78;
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
    if (rt.pointerListener) {
      window.removeEventListener("pointermove", rt.pointerListener);
      rt.pointerListener = null;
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

// Top-level synchronous registration & immediate load (prevents vibeXR Playground flash)
app.worlds.register(AegisPulseXR);
app.worlds.load(WORLD_ID);
