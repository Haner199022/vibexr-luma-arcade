// 《重屏灯匣 · LUMINA SCREEN》 — vibeXR World Entrypoint
// Engineered for VITURE Luma Ultra (52° 6DoF + Hand Tracking, Sony Micro-OLED Additive OST Optics)
// Strictly honors every vibeXR framework red line: zero edits to framework code, clean exit, idempotent init.

import {
  ALIGN_TOL_X,
  ALIGN_TOL_YAW,
  BEAM_ORIGIN,
  BEAM_TARGET,
  BOX_PHYSICAL_H,
  BOX_PHYSICAL_W,
  OST_PALETTE,
  SCREEN_DEFS,
  SLIDE_MAX,
  SLIDE_MIN,
  SLIDE_STEP,
  STAGE_DECK_Y,
  VIEW_DISTANCE_M,
  WORLD_ID,
  WORLD_SCALE,
  WORLD_TITLE,
  YAW_MAX,
  YAW_MIN,
  YAW_STEP,
} from "./config.js";
import {
  parseFreshTemplates,
  persistentState,
  preloadAllBuffers,
  resetPersistentState,
} from "./state.js";
import {
  createOpticalHaloRing,
  createStudioEnvMap,
  createTyndallBeam,
  enhanceMaterialForOST,
} from "./ost_materials.js";
import { createGoldLeafVFX } from "./vfx.js";
import { createInscriptionConsole } from "./ui_hud.js";
import { createSongAudio } from "./audio_xr.js";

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

// Smooth pop-up book spring easing helper with gentle tactile mechanical settle
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

const LuminaScreenXR = {
  id: WORLD_ID,
  title: WORLD_TITLE,
  claimKeys: "123adqerm", // 1/2/3 screen layer, A/D slide, Q/E yaw, R reset, M music toggle

  _rt: null,

  async init(ctx) {
    const T = ctx.THREE;
    const disp = getDisplay(ctx);
    const ostMode = Boolean(disp.ost || disp.kind === "ost" || disp.simulated);
    const isXR = Boolean(ctx.session);

    // Loading progress bridge (rules U11 & 65a)
    let loadStep = null;
    let loadDone = false;
    try {
      if (window.VIBEXR_LOADING && typeof window.VIBEXR_LOADING.step === "function") {
        loadStep = window.VIBEXR_LOADING.step("Loading Lumina Screen 3D assets");
      }
    } catch (_) {}

    const rt = {
      envRT: null,
      prevToneMapping: null,
      prevExposure: null,
      audio: null,
      keyListener: null,
      vfx: null,
      ui: null,
      stageGroup: null,
      stageLogical: null,
      screenNodes: [],
      popupNodes: [],
      paperUniforms: [],
      allOstUniforms: [],
      gateHalos: [],
      sealHalo: null,
      beamInner: null,
      beamOuter: null,
      beamHitSpot: null,
      candleLight: null,
      actions: null,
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

    // 2. OST / VST Backdrop, ACES Filmic Tone Mapping (restored in exit) & Shadowless Studio Lighting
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

    // 3-point shadowless Song museum lighting (0 ShadowMaps!)
    const hemi = new T.HemisphereLight(0xffe7c2, 0x263a42, ostMode ? 0.92 : 0.78);
    ctx.root.add(hemi);
    const keyLight = new T.DirectionalLight(0xffdfb0, ostMode ? 2.10 : 1.95);
    keyLight.position.set(1.8, 3.0, 2.2);
    ctx.root.add(keyLight);
    const rimLight = new T.DirectionalLight(0x5ae8d4, ostMode ? 1.45 : 1.15);
    rimLight.position.set(-2.2, 2.0, -2.0);
    ctx.root.add(rimLight);

    // 3. Stage Root — Physical Lantern Box at 0.58 m (52° VITURE Luma Ultra native sweet spot)
    const stageGroup = new T.Group();
    stageGroup.name = "lumina-box-stage";
    ctx.root.add(stageGroup);
    rt.stageGroup = stageGroup;

    const stageLogical = new T.Group();
    stageLogical.name = "lumina-box-logical";
    stageLogical.scale.setScalar(WORLD_SCALE);
    stageGroup.add(stageLogical);
    rt.stageLogical = stageLogical;

    // Warm local candle point light inside the lantern box (no shadow map)
    const candleLight = new T.PointLight(0xffba5c, ostMode ? 1.6 : 1.4, 0.95, 1.5);
    candleLight.position.set(0, 2.15, 0.45);
    stageLogical.add(candleLight);
    rt.candleLight = candleLight;

    const head = ctx.app.input.head;
    const fwd = getHorizontalForward(T, ctx.app, isXR);
    const right = new T.Vector3().crossVectors(fwd, new T.Vector3(0, 1, 0)).normalize();
    const yawToViewer = Math.atan2(-fwd.x, -fwd.z);

    if (isXR) {
      const fitD = typeof disp.fitDistance === "function"
        ? disp.fitDistance(BOX_PHYSICAL_W, BOX_PHYSICAL_H, 0.80)
        : VIEW_DISTANCE_M;
      const dist = ostMode ? clamp(fitD || VIEW_DISTANCE_M, 0.56, 0.68) : 0.62;
      stageGroup.position
        .copy(head)
        .addScaledVector(fwd, dist)
        .addScaledVector(right, ostMode ? -0.07 : -0.09);
      // Place lantern center right at natural eye-level so box frames the view!
      stageGroup.position.y = Math.max(0.75, head.y - BOX_PHYSICAL_H * 0.48);
      stageGroup.rotation.set(0, yawToViewer, 0);
    } else {
      // Desktop framing: camera at (0, 1.95, 0.7) looking toward (0, 1.6, -0.5).
      // Eye-level museum 3/4 angle reveals Bridge, Pavilion, Blue-Green Peaks & Tyndall beam cleanly!
      stageGroup.position.set(-0.09, 1.56, -0.01);
      stageGroup.rotation.set(0, 0.24, 0);
    }

    // 4. Mount Cycles-Baked Rosewood & Gilded Multi-Treasure Lantern Box
    const boxModel = templates.lantern_box.clone(true);
    boxModel.name = "lantern-box-frame";
    boxModel.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        const isGold = o.name.includes("Gilded") || o.material.metalness > 0.4;
        const u = enhanceMaterialForOST(T, o.material, {
          rimColor: isGold ? 0xffe28a : 0xffbd66,
          rimStrength: isGold ? 0.42 : 0.24,
          rimPower: isGold ? 2.4 : 3.2,
          ostMode,
          envMap: envRT.texture,
        });
        if (u) rt.allOstUniforms.push(u);
      }
    });
    stageLogical.add(boxModel);

    // Carryable Lantern Box Base (explicit box limited to bottom Sumeru plinth so inner screens never mis-drag!)
    const baseCarryBox = new T.Box3(
      new T.Vector3(-0.22, 0.0, -0.16),
      new T.Vector3(0.22, 0.048, 0.16)
    );
    ctx.add(stageGroup, {
      draggable: true,
      twoHand: true,
      level: { minScale: 0.65, maxScale: 1.55 },
      box: baseCarryBox,
      highlight: true,
      constrain: ({ position }) => {
        position.y = clamp(position.y, 0.65, 1.85);
      },
    });

    // Near-field hands-on work zone inside the lantern box (hides hand ray while fingers slide screens directly)
    const workZone = new T.Mesh(
      new T.BoxGeometry(0.38, 0.24, 0.26),
      new T.MeshBasicMaterial({ visible: false })
    );
    workZone.name = "lantern-hands-work-zone";
    workZone.position.set(0, 0.17, 0);
    stageGroup.add(workZone);
    ctx.add(workZone, { near: true, far: false, highlight: false });

    // 5. Audio & Gold-Leaf VFX Systems
    const audio = createSongAudio({
      getStageWorldTransform: () => stageGroup.position,
      isMusicEnabled: () => persistentState.musicEnabled,
    });
    rt.audio = audio;

    const vfx = createGoldLeafVFX(T, stageLogical, ostMode);
    rt.vfx = vfx;

    // 6. Volumetric Tyndall Golden Light Beam (Origin: Front Lotus Emitter -> Target: Xuanhe Cinnabar Seal)
    const pOrigin = new T.Vector3(...BEAM_ORIGIN);
    const pTarget = new T.Vector3(...BEAM_TARGET);
    const beamVec = pTarget.clone().sub(pOrigin);
    const beamLen = beamVec.length();
    const beamQuat = new T.Quaternion().setFromUnitVectors(
      new T.Vector3(0, 1, 0),
      beamVec.clone().normalize()
    );

    const beamGroup = new T.Group();
    beamGroup.name = "tyndall-light-beam";
    beamGroup.position.copy(pOrigin);
    beamGroup.quaternion.copy(beamQuat);
    beamGroup.userData.noCollider = true;
    beamGroup.userData.noHighlight = true;
    stageLogical.add(beamGroup);

    // Core narrow golden shaft + wider soft Tyndall atmospheric cone
    const beamInner = createTyndallBeam(T, 0.10, 0.042, beamLen, ostMode);
    beamInner.mesh.name = "tyndall-beam-inner";
    beamGroup.add(beamInner.mesh);
    rt.beamInner = beamInner;

    const beamOuter = createTyndallBeam(T, 0.28, 0.085, beamLen, ostMode);
    beamOuter.mesh.name = "tyndall-beam-outer";
    beamOuter.uniforms.uIntensity.value = ostMode ? 0.44 : 0.36;
    beamGroup.add(beamOuter.mesh);
    rt.beamOuter = beamOuter;

    // Glowing impact candle-spot where the beam terminates (either blocked on misaligned screen or lighting the Cinnabar Seal!)
    const hitHalo = createOpticalHaloRing(T, 0.26, 0xffcc62, ostMode);
    hitHalo.mesh.name = "beam-impact-halo";
    hitHalo.uniforms.uActive.value = 0.85;
    stageLogical.add(hitHalo.mesh);
    rt.beamHitSpot = hitHalo;

    // Rear Xuanhe Cinnabar Seal Mirror Halo Ring (ignites in Act 3 Finale!)
    const sealHalo = createOpticalHaloRing(T, 0.36, 0xff5a36, ostMode);
    sealHalo.mesh.name = "xuanhe-seal-halo";
    sealHalo.mesh.position.set(BEAM_TARGET[0], BEAM_TARGET[1], BEAM_TARGET[2] + 0.05);
    stageLogical.add(sealHalo.mesh);
    rt.sealHalo = sealHalo;

    // 7. Puzzle Actions & Alignment Check Logic
    let uiRef = null;

    function computeDesiredBeamFraction() {
      // Emitter Z = +1.24, Target Z = -1.24, span = 2.48
      // Returns normalized reach [0..1] along the full shaft!
      const s0 = persistentState.screens[0];
      const s1 = persistentState.screens[1];
      const s2 = persistentState.screens[2];
      if (!s0.locked) {
        // Stops at front screen (z = +0.82 -> distance 0.42 / 2.48 = 0.17)
        return (BEAM_ORIGIN[2] - SCREEN_DEFS[0].z) / (BEAM_ORIGIN[2] - BEAM_TARGET[2]);
      }
      if (!s1.locked) {
        // Passes front screen, hits mid screen (z = +0.06 -> distance 1.18 / 2.48 = 0.476)
        return (BEAM_ORIGIN[2] - SCREEN_DEFS[1].z) / (BEAM_ORIGIN[2] - BEAM_TARGET[2]);
      }
      if (!s2.locked) {
        // Passes front & mid screens, hits back screen (z = -0.68 -> distance 1.92 / 2.48 = 0.774)
        return (BEAM_ORIGIN[2] - SCREEN_DEFS[2].z) / (BEAM_ORIGIN[2] - BEAM_TARGET[2]);
      }
      // All 3 aligned -> straight into the Xuanhe Cinnabar Seal!
      return 1.0;
    }

    function evaluateAlignment(triggerAudio = true) {
      // Sequential chain unlock: Screen i locks when aligned AND screens 0..i-1 are locked!
      for (let i = 0; i < SCREEN_DEFS.length; i++) {
        const sc = persistentState.screens[i];
        const def = SCREEN_DEFS[i];
        if (sc.locked) continue;
        const prevUnlocked = i === 0 || persistentState.screens[i - 1].locked;
        const aligned =
          Math.abs(sc.slideX - def.targetX) <= ALIGN_TOL_X &&
          Math.abs(sc.yawDeg - def.targetYawDeg) <= ALIGN_TOL_YAW;

        if (aligned && prevUnlocked) {
          sc.slideX = def.targetX;
          sc.yawDeg = def.targetYawDeg;
          sc.locked = true;
          sc.alignFlash = 1.0;
          persistentState.popupTargets[i] = 1.0;
          persistentState.actIndex = Math.max(persistentState.actIndex, i + 1);

          // Spawn celebratory gold-leaf burst right at the unfolding pop-up landscape!
          vfx.spawnBurst(0, STAGE_DECK_Y + 0.35, def.popupZ, 44, i === 2 ? 0xffe27a : 0xffd268);

          if (i === 0) {
            persistentState.statusLine = "光通月洞！虹桥流水展开，请调「云廊屏」";
            persistentState.statusTone = "amber";
            persistentState.selectedScreen = 1;
            if (triggerAudio) audio.playPopupUnfold(0, def.popupZ);
          } else if (i === 1) {
            persistentState.statusLine = "借光登阁！飞檐古阁升起，请调「千里青绿屏」";
            persistentState.statusTone = "jade";
            persistentState.selectedScreen = 2;
            if (triggerAudio) audio.playPopupUnfold(1, def.popupZ);
          } else if (i === 2) {
            persistentState.completed = true;
            persistentState.statusLine = "三屏同辉 · 千里青绿叠嶂尽展！";
            persistentState.statusTone = "gold";
            vfx.spawnBurst(0, 1.72, -1.10, 56, 0xffd76e);
            if (triggerAudio) {
              audio.playPopupUnfold(2, def.popupZ);
              setTimeout(() => audio.playGrandFinale(), 480);
            }
          }
        }
      }
      uiRef?.sync();
    }

    const actions = {
      selectScreen(idx) {
        audio.ensure();
        const next = clamp(idx | 0, 0, 2);
        persistentState.selectedScreen = next;
        const sc = persistentState.screens[next];
        const def = SCREEN_DEFS[next];
        if (sc.locked) {
          persistentState.statusLine = `「${def.screenName}」光枢已贯通锁合`;
          persistentState.statusTone = "jade";
        } else {
          persistentState.statusLine = `已选中「${def.screenName}」：拖移或按 A/D、Q/E 对光`;
          persistentState.statusTone = "amber";
        }
        audio.playTurnAxis(sc.slideX, def.z);
        uiRef?.sync();
      },

      slideSelected(dir) {
        audio.ensure();
        const idx = persistentState.selectedScreen;
        const sc = persistentState.screens[idx];
        const def = SCREEN_DEFS[idx];
        if (sc.locked) {
          // If locked, gracefully focus next unlocked screen
          const nextOpen = persistentState.screens.findIndex((s) => !s.locked);
          if (nextOpen >= 0) this.selectScreen(nextOpen);
          return;
        }
        sc.slideX = Number(clamp(sc.slideX + dir * SLIDE_STEP, SLIDE_MIN, SLIDE_MAX).toFixed(3));
        persistentState.movesCount += 1;
        audio.playSlideWood(sc.slideX, def.z);
        evaluateAlignment(true);
      },

      turnSelected(dir) {
        audio.ensure();
        const idx = persistentState.selectedScreen;
        const sc = persistentState.screens[idx];
        const def = SCREEN_DEFS[idx];
        if (sc.locked) {
          const nextOpen = persistentState.screens.findIndex((s) => !s.locked);
          if (nextOpen >= 0) this.selectScreen(nextOpen);
          return;
        }
        sc.yawDeg = Math.round(clamp(sc.yawDeg + dir * YAW_STEP, YAW_MIN, YAW_MAX));
        persistentState.movesCount += 1;
        audio.playTurnAxis(sc.slideX, def.z);
        evaluateAlignment(true);
      },

      // Gentle single-step nudge toward the optical target (used by screen tap & Primary HUD button!)
      nudgeTowardTarget(idx) {
        audio.ensure();
        let targetIdx = idx;
        if (persistentState.screens[targetIdx].locked) {
          const nextOpen = persistentState.screens.findIndex((s) => !s.locked);
          if (nextOpen < 0) return;
          targetIdx = nextOpen;
          persistentState.selectedScreen = targetIdx;
        }
        const sc = persistentState.screens[targetIdx];
        const def = SCREEN_DEFS[targetIdx];
        const dx = def.targetX - sc.slideX;
        const dyaw = def.targetYawDeg - sc.yawDeg;

        // Advance both slide & yaw smoothly one calibrated notch toward center
        if (Math.abs(dx) > ALIGN_TOL_X * 0.5) {
          const stepX = Math.sign(dx) * Math.min(Math.abs(dx), SLIDE_STEP);
          sc.slideX = Number((sc.slideX + stepX).toFixed(3));
        } else {
          sc.slideX = def.targetX;
        }
        if (Math.abs(dyaw) > ALIGN_TOL_YAW * 0.5) {
          const stepY = Math.sign(dyaw) * Math.min(Math.abs(dyaw), YAW_STEP);
          sc.yawDeg = Math.round(sc.yawDeg + stepY);
        } else {
          sc.yawDeg = def.targetYawDeg;
        }

        persistentState.movesCount += 1;
        audio.playSlideWood(sc.slideX, def.z);
        evaluateAlignment(true);
      },

      reset() {
        audio.ensure();
        resetPersistentState();
        ctx.app.worlds.reload();
      },
    };
    rt.actions = actions;

    // 8. Mount Three Interactive Luminous Screens (with Fake SSS Xuan Paper Shader + Direct Drag/Tap!)
    for (const def of SCREEN_DEFS) {
      const scState = persistentState.screens[def.index];

      const screenPivot = new T.Group();
      screenPivot.name = `screen-pivot-${def.index}`;
      screenPivot.position.set(scState.visualX, STAGE_DECK_Y, def.z);
      screenPivot.rotation.y = T.MathUtils.degToRad(scState.visualYawDeg);
      stageLogical.add(screenPivot);

      const screenModel = templates[def.key].clone(true);
      screenModel.name = `screen-mesh-${def.index}`;
      screenModel.traverse((o) => {
        if (o.isMesh && o.material) {
          const isPaper = o.name.includes("Paper") || (o.material.name || "").includes("ScreenPaper");
          const isGold = o.name.includes("Gold") || o.material.metalness > 0.4;
          const u = enhanceMaterialForOST(T, o.material, {
            rimColor: def.rimColor,
            rimStrength: isPaper ? 0.52 : isGold ? 0.44 : 0.28,
            rimPower: isPaper ? 2.2 : 2.8,
            ostMode,
            envMap: envRT.texture,
            isPaperSSS: isPaper,
            paperTint: def.paperTint,
          });
          if (u) {
            rt.allOstUniforms.push(u);
            if (isPaper) rt.paperUniforms.push({ index: def.index, uniforms: u });
          }
        }
      });
      screenPivot.add(screenModel);

      // Luminous gate target halo mounted inside the screen aperture
      const halo = createOpticalHaloRing(T, 0.34, def.rimColor, ostMode);
      halo.mesh.name = `screen-halo-${def.index}`;
      halo.mesh.position.set(0, def.apertureRelY, 0.045);
      screenPivot.add(halo.mesh);
      rt.gateHalos.push({ index: def.index, halo });

      // Dedicated tactile grab/click hitbox along the upper screen frame & side lugs (leaves lower pop-up view clean!)
      const hitGeo = new T.BoxGeometry(2.38, 0.98, 0.24);
      const hitMat = new T.MeshBasicMaterial({ visible: false });
      const hitMesh = new T.Mesh(hitGeo, hitMat);
      hitMesh.name = `screen-hit-${def.index}`;
      hitMesh.position.set(0, def.apertureRelY, 0);
      screenPivot.add(hitMesh);

      const it = ctx.add(screenPivot, {
        near: true,
        far: true,
        draggable: true,
        translateOnly: true,
        precise: true,
        highlight: true,
        constrain: ({ position, quaternion }) => {
          // Lock drag strictly along the lantern box's local X slide rail!
          stageLogical.updateWorldMatrix(true, false);
          const localPos = stageLogical.worldToLocal(position.clone());
          if (!scState.locked) {
            const clampedX = clamp(localPos.x, SLIDE_MIN, SLIDE_MAX);
            scState.slideX = Number(clampedX.toFixed(3));
            scState.visualX = clampedX;
          }
          localPos.set(scState.slideX, STAGE_DECK_Y, def.z);
          position.copy(stageLogical.localToWorld(localPos));

          // Preserve parent orientation + screen's current yaw rotation (rules 11)
          const parentQ = stageLogical.getWorldQuaternion(new T.Quaternion());
          const yawQ = new T.Quaternion().setFromAxisAngle(
            new T.Vector3(0, 1, 0),
            T.MathUtils.degToRad(scState.visualYawDeg)
          );
          quaternion.copy(parentQ).multiply(yawQ);
        },
      });

      it.on("dragstart", () => {
        audio.ensure();
        persistentState.selectedScreen = def.index;
        uiRef?.sync();
      });
      it.on("dragend", () => {
        if (!scState.locked) {
          audio.playSlideWood(scState.slideX, def.z);
          evaluateAlignment(true);
        }
      });
      it.on("tap", () => {
        audio.ensure();
        if (persistentState.selectedScreen !== def.index) {
          actions.selectScreen(def.index);
        } else {
          actions.nudgeTowardTarget(def.index);
        }
      });

      rt.screenNodes.push({ def, pivot: screenPivot, model: screenModel, hitMesh });
    }

    // 9. Mount Three Pop-up Book Song Landscapes (fold flat at rotation.x = -PI/2 -> unfold smoothly to 0!)
    for (const def of SCREEN_DEFS) {
      const hinge = new T.Group();
      hinge.name = `popup-hinge-${def.index}`;
      hinge.position.set(0, STAGE_DECK_Y + 0.015, def.popupZ);
      stageLogical.add(hinge);

      const popModel = templates[def.popupKey].clone(true);
      popModel.name = `popup-model-${def.index}`;
      popModel.traverse((o) => {
        o.userData.noCollider = true;
        o.userData.noHighlight = true;
        if (o.isMesh && o.material) {
          const isGold = o.name.includes("Gold") || o.name.includes("Gilded") || o.material.metalness > 0.4;
          const u = enhanceMaterialForOST(T, o.material, {
            rimColor: def.index === 2 ? 0x52f2d2 : 0xffd778,
            rimStrength: isGold ? 0.45 : 0.28,
            rimPower: 2.6,
            ostMode,
            envMap: envRT.texture,
          });
          if (u) rt.allOstUniforms.push(u);
        }
      });
      hinge.add(popModel);

      // Apply persisted fold pose immediately (survives app.worlds.reload() identically!)
      const p = persistentState.popups[def.index];
      applyPopupPose(hinge, p, def.foldedScaleY);

      rt.popupNodes.push({ def, hinge, model: popModel });
    }

    // 10. Floating Imperial Title Banner High Above Lotus Lantern Crown (rules 47a)
    const titleLabel = ctx.label("重屏灯匣 · LUMINA SCREEN", { height: 0.026, color: "#ffecc2" });
    titleLabel.name = "world-title-banner";
    titleLabel.position.set(0, 0.405, 0);
    titleLabel.userData.noCollider = true;
    titleLabel.userData.noHighlight = true;
    stageGroup.add(titleLabel);

    // 11. Native House UI Inscribed Control Console (placed cleanly to lower-right, never blocking the box!)
    const ui = createInscriptionConsole({
      ctx,
      state: persistentState,
      actions,
      audio,
      ostMode,
    });
    uiRef = ui;
    rt.ui = ui;

    if (isXR) {
      const panelDist = ostMode ? 0.58 : 0.62;
      const sideOffset = ostMode ? 0.35 : 0.39;
      ui.panel.root.position
        .copy(head)
        .addScaledVector(fwd, panelDist)
        .addScaledVector(right, sideOffset);
      ui.panel.root.position.y = Math.max(0.82, head.y - 0.06);
      ui.panel.root.lookAt(head.x, ui.panel.root.position.y, head.z);
    } else {
      // Cleanly separated lower-right beside the lantern box (zero eave-corner interpenetration!)
      ui.panel.root.scale.setScalar(ostMode ? 0.96 : 0.92);
      ui.panel.root.position.set(0.41, 1.57, -0.01);
      ui.panel.root.lookAt(ctx.app.camera.position.x, 1.57, ctx.app.camera.position.z);
    }
    ctx.root.add(ui.panel.root);

    // Sync initial beam reach for hydrated state after reload
    persistentState.beamReach = computeDesiredBeamFraction();
    ui.sync();

    // 12. Keyboard Controls (declared in claimKeys: "123adqerm")
    const onKeyDown = (e) => {
      if (ctx.app.keyIgnored?.(e)) return;
      const k = e.key.toLowerCase();
      if (k === "1") actions.selectScreen(0);
      else if (k === "2") actions.selectScreen(1);
      else if (k === "3") actions.selectScreen(2);
      else if (k === "a") actions.slideSelected(-1);
      else if (k === "d") actions.slideSelected(1);
      else if (k === "q") actions.turnSelected(-1);
      else if (k === "e") actions.turnSelected(1);
      else if (k === "r") actions.reset();
      else if (k === "m") {
        persistentState.musicEnabled = !persistentState.musicEnabled;
        audio.setMusicEnabled(persistentState.musicEnabled);
        ui.sync();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    rt.keyListener = onKeyDown;

    // Expose structured read-only inspection bridge for automated Gate 2 tests
    window.__LUMINA_XR__ = {
      state: persistentState,
      actions,
      ui,
      stageGroup,
      stageLogical,
      screenNodes: rt.screenNodes,
      popupNodes: rt.popupNodes,
      ostMode,
      display: disp,
    };

    rt.finishLoad();
  },

  update(dt, t, ctx) {
    const rt = this._rt;
    if (!rt || !rt.stageLogical) return;

    // 1. Update shared shader time uniforms (Xuan paper SSS flicker & gold-fleck shimmer)
    for (const u of rt.allOstUniforms) {
      u.uTime.value = t;
    }

    // 2. Smoothly animate screen slide & yaw + selection/alignment glow halos
    for (let i = 0; i < rt.screenNodes.length; i++) {
      const sc = persistentState.screens[i];
      const node = rt.screenNodes[i];
      sc.visualX += (sc.slideX - sc.visualX) * Math.min(1, dt * 14);
      sc.visualYawDeg += (sc.yawDeg - sc.visualYawDeg) * Math.min(1, dt * 14);
      if (sc.alignFlash > 0) sc.alignFlash = Math.max(0, sc.alignFlash - dt * 1.4);

      node.pivot.position.x = sc.visualX;
      node.pivot.rotation.y = ctx.THREE.MathUtils.degToRad(sc.visualYawDeg);

      // Update paper align boost & gate halo
      const haloObj = rt.gateHalos[i];
      if (haloObj) {
        haloObj.halo.uniforms.uTime.value = t;
        const activeVal = sc.locked ? 1.0 : persistentState.selectedScreen === i ? 0.55 : 0.12;
        haloObj.halo.uniforms.uActive.value = activeVal;
      }
    }

    for (const pObj of rt.paperUniforms) {
      const sc = persistentState.screens[pObj.index];
      const targetBoost = sc.locked ? 0.52 + sc.alignFlash * 0.55 : persistentState.selectedScreen === pObj.index ? 0.18 : 0.0;
      pObj.uniforms.uAlignBoost.value += (targetBoost - pObj.uniforms.uAlignBoost.value) * Math.min(1, dt * 8);
    }

    // 3. Smooth damped-spring physical pop-up book unfolding (rotation.x = -PI/2 -> 0!)
    for (let i = 0; i < rt.popupNodes.length; i++) {
      const target = persistentState.popupTargets[i];
      let p = persistentState.popups[i];
      let v = persistentState.popupVelocities[i];
      // Critically/underdamped spring for crisp mechanical pop-up overshoot & settle!
      const k = 34.0;
      const damp = 8.4;
      const acc = (target - p) * k - v * damp;
      v += acc * dt;
      p += v * dt;
      if (Math.abs(target - p) < 0.002 && Math.abs(v) < 0.005) {
        p = target;
        v = 0;
      }
      persistentState.popups[i] = clamp(p, 0, 1.06);
      persistentState.popupVelocities[i] = v;

      applyPopupPose(rt.popupNodes[i].hinge, persistentState.popups[i], rt.popupNodes[i].def.foldedScaleY);
    }

    // 4. Volumetric Tyndall Golden Light Beam penetration & Xuanhe Seal ignition
    const s0 = persistentState.screens[0];
    const s1 = persistentState.screens[1];
    const s2 = persistentState.screens[2];
    const targetReach = !s0.locked
      ? (BEAM_ORIGIN[2] - SCREEN_DEFS[0].z) / (BEAM_ORIGIN[2] - BEAM_TARGET[2])
      : !s1.locked
      ? (BEAM_ORIGIN[2] - SCREEN_DEFS[1].z) / (BEAM_ORIGIN[2] - BEAM_TARGET[2])
      : !s2.locked
      ? (BEAM_ORIGIN[2] - SCREEN_DEFS[2].z) / (BEAM_ORIGIN[2] - BEAM_TARGET[2])
      : 1.0;

    persistentState.beamReach += (targetReach - persistentState.beamReach) * Math.min(1, dt * 7.5);
    const reach = clamp(persistentState.beamReach, 0.12, 1.0);

    if (rt.beamInner && rt.beamOuter) {
      const pulse = 0.92 + 0.08 * Math.sin(t * 2.8);
      rt.beamInner.uniforms.uTime.value = t;
      rt.beamInner.uniforms.uProgress.value = reach;
      rt.beamInner.uniforms.uIntensity.value = (persistentState.completed ? 0.88 : 0.68) * pulse;

      rt.beamOuter.uniforms.uTime.value = t;
      rt.beamOuter.uniforms.uProgress.value = reach;
      rt.beamOuter.uniforms.uIntensity.value = (persistentState.completed ? 0.56 : 0.36) * pulse;
    }

    // Place glowing beam impact ring exactly where the light ray currently lands
    if (rt.beamHitSpot) {
      const ix = BEAM_ORIGIN[0] + (BEAM_TARGET[0] - BEAM_ORIGIN[0]) * reach;
      const iy = BEAM_ORIGIN[1] + (BEAM_TARGET[1] - BEAM_ORIGIN[1]) * reach;
      const iz = BEAM_ORIGIN[2] + (BEAM_TARGET[2] - BEAM_ORIGIN[2]) * reach;
      rt.beamHitSpot.mesh.position.set(ix, iy, iz + 0.06);
      rt.beamHitSpot.uniforms.uTime.value = t;
      rt.beamHitSpot.uniforms.uActive.value = persistentState.completed ? 1.2 : 0.72;
    }

    if (rt.sealHalo) {
      rt.sealHalo.uniforms.uTime.value = t;
      rt.sealHalo.uniforms.uActive.value = persistentState.completed ? 1.15 : 0.18;
    }

    // Candle warmth flicker inside lantern box (brightens richly as all 3 screens align!)
    if (rt.candleLight) {
      const baseInt = persistentState.completed ? 2.15 : 1.45 + persistentState.actIndex * 0.20;
      rt.candleLight.intensity = baseInt * (0.95 + 0.05 * Math.sin(t * 4.3));
    }

    // 5. Update Instanced Gold-Leaf Particle System
    if (rt.vfx) {
      rt.vfx.update(dt, t, persistentState.completed);
    }

    // 6. Keep spatial audio listener synced with head pose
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

/**
 * Applies physical pop-up book fold kinematics:
 *   p = 0 -> flat folded at rotation.x = -Math.PI/2, accordion-folded compactly inside box
 *   p = 1 -> upright at rotation.x = 0, full stereoscopic 3D volume unfolded!
 */
function applyPopupPose(hinge, progress, foldedScaleY) {
  const p = clamp(progress, 0, 1.06);
  const clamped = Math.min(1, p);
  // Strict rotation.x from -Math.PI/2 to 0 (with gentle elastic overshoot when p > 1)
  hinge.rotation.x = -Math.PI * 0.5 * (1.0 - p);
  // Smooth paper accordion expansion so folded pages never poke out of the back wall!
  const sy = foldedScaleY + (1.0 - foldedScaleY) * Math.pow(clamped, 0.72);
  const sz = 0.24 + 0.76 * Math.pow(clamped, 0.85);
  hinge.scale.set(1.0, Math.min(1.03, sy), Math.min(1.03, sz));
}

// Top-level synchronous registration & immediate load (v0.9.12: zero Playground flash!)
app.worlds.register(LuminaScreenXR);
app.worlds.load(WORLD_ID);
