// PIGMENT. 琉璃弹珠 XR — Core 3D Pinball Simulation, Multiball Ink Fever & Visual Synchronization
import {
  BALL_R,
  BUMPER_DEFS,
  CENTER_X,
  CHIME_DEFS,
  INK_FEVER_DURATION,
  INK_FEVER_MAX,
  PIGMENT_PALETTE,
  PIVOT_LX,
  PIVOT_RX,
  PIVOT_Z,
  PLUNGER_BASE_Z,
  SHOOTER_REST_Z,
  SHOOTER_X,
  SLOPE_ANGLE,
} from "./config.js";
import { createBallRecord } from "./state.js";
import { createPinballPhysics } from "./physics.js";
import { createLuminousRingMaterial, enhanceMaterialForOST } from "./ost_materials.js";

const FEVER_COLORS = [
  PIGMENT_PALETTE.jade,
  PIGMENT_PALETTE.vermilion,
  PIGMENT_PALETTE.gamboge,
  PIGMENT_PALETTE.indigo,
  PIGMENT_PALETTE.amethyst,
];

export function createPinballSimulation({
  THREE: T,
  state,
  tableLogical,
  templates,
  envMap,
  ostMode,
  inkPlayfield,
  vfx,
  audio,
  onStateChange,
}) {
  const physics = createPinballPhysics();

  // Dynamic input & pulse state
  const input = {
    leftHeld: false,
    rightHeld: false,
    leftPulseTimer: 0,
    rightPulseTimer: 0,
    charging: false,
    chimeResetTimer: 0,
  };

  // Visual node registries
  const bumperNodes = []; // { def, root, crystalMat, ostUniforms, ringUniforms, pulse }
  const chimeNodes = [];  // { def, root, faceMat, ostUniforms, pulse }
  const flipperMeshes = []; // [leftRoot, rightRoot]
  const ballMeshes = new Map(); // ballId -> THREE.Object3D
  let plungerRoot = null;

  // =========================================================================
  // 1. Mount Sculpted Crystal Bumpers (3)
  // =========================================================================
  for (const def of BUMPER_DEFS) {
    const holder = new T.Group();
    holder.name = `crystal-bumper-${def.id}`;
    holder.position.set(def.x, 0, def.z);

    const model = templates.crystal_bumper.clone(true);
    let crystalMat = null;
    let crystalUniforms = null;

    model.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        o.material = o.material.clone();
        const isCrystal = o.name.includes("Crystal") || o.material.name.includes("Crystal_Core");
        if (isCrystal) {
          const c = new T.Color(def.pigment.hex);
          o.material.color.copy(c).multiplyScalar(0.72);
          o.material.emissive.copy(c);
          o.material.emissiveIntensity = ostMode ? 1.85 : 1.55;
          crystalMat = o.material;
          crystalUniforms = enhanceMaterialForOST(T, o.material, {
            rimColor: def.pigment.hex,
            rimStrength: 0.72,
            rimPower: 2.0,
            ostMode,
            envMap,
          });
        } else {
          enhanceMaterialForOST(T, o.material, {
            rimColor: 0xffd27a,
            rimStrength: 0.36,
            rimPower: 2.8,
            ostMode,
            envMap,
          });
        }
      }
    });
    holder.add(model);

    // Luminous ground resonance ring under each bumper
    const ring = createLuminousRingMaterial(T, def.pigment.hex, ostMode);
    const ringMesh = new T.Mesh(new T.PlaneGeometry(def.r * 2.75, def.r * 2.75), ring.mat);
    ringMesh.rotation.x = -Math.PI * 0.5;
    ringMesh.position.y = 0.012;
    ringMesh.userData.noCollider = true;
    ringMesh.userData.noHighlight = true;
    holder.add(ringMesh);

    tableLogical.add(holder);
    bumperNodes.push({
      def,
      root: holder,
      model,
      crystalMat,
      ostUniforms: crystalUniforms,
      ringUniforms: ring.uniforms,
      pulse: 0,
    });
  }

  // =========================================================================
  // 2. Mount Five Pentatonic Chime Standing Targets (宫商角徵羽)
  // =========================================================================
  for (const def of CHIME_DEFS) {
    const holder = new T.Group();
    holder.name = `chime-target-${def.id}`;
    holder.position.set(def.x, 0, def.z);
    holder.rotation.y = def.yaw;

    const model = templates.chime_target.clone(true);
    let faceMat = null;
    let faceUniforms = null;

    model.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        o.material = o.material.clone();
        const isFace = o.name.includes("Chime_Face") || o.material.name.includes("Chime_Face");
        if (isFace) {
          const c = new T.Color(def.pigment.hex);
          o.material.color.copy(c).multiplyScalar(0.65);
          o.material.emissive.copy(c);
          o.material.emissiveIntensity = 0.55;
          faceMat = o.material;
          faceUniforms = enhanceMaterialForOST(T, o.material, {
            rimColor: def.pigment.hex,
            rimStrength: 0.65,
            rimPower: 2.2,
            ostMode,
            envMap,
          });
        } else {
          enhanceMaterialForOST(T, o.material, {
            rimColor: 0xffd27a,
            rimStrength: 0.34,
            rimPower: 2.8,
            ostMode,
            envMap,
          });
        }
      }
    });
    holder.add(model);
    tableLogical.add(holder);
    chimeNodes.push({
      def,
      root: holder,
      model,
      faceMat,
      ostUniforms: faceUniforms,
      pulse: 0,
    });
  }

  // =========================================================================
  // 3. Mount Left & Right Sculpted Bronze-Lapis Flippers
  // =========================================================================
  for (const spec of [
    { side: -1, x: PIVOT_LX, z: PIVOT_Z, rest: SLOPE_ANGLE, name: "flipper-left" },
    { side: 1, x: PIVOT_RX, z: PIVOT_Z, rest: Math.PI - SLOPE_ANGLE, name: "flipper-right" },
  ]) {
    const root = new T.Group();
    root.name = spec.name;
    root.position.set(spec.x, 0, spec.z);
    root.rotation.y = -spec.rest;

    const model = templates.flipper_blade.clone(true);
    model.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        o.material = o.material.clone();
        const isGlow = o.name.includes("Lapis") || o.material.name.includes("Lapis");
        enhanceMaterialForOST(T, o.material, {
          rimColor: isGlow ? 0x3da2ff : 0xffd880,
          rimStrength: isGlow ? 0.68 : 0.42,
          rimPower: 2.4,
          ostMode,
          envMap,
        });
      }
    });
    root.add(model);
    tableLogical.add(root);
    flipperMeshes.push(root);
  }

  // =========================================================================
  // 4. Mount Helical Brass Spring Plunger Rod
  // =========================================================================
  plungerRoot = new T.Group();
  plungerRoot.name = "plunger-rod";
  plungerRoot.position.set(SHOOTER_X, BALL_R, PLUNGER_BASE_Z);
  const plungerModel = templates.plunger_rod.clone(true);
  plungerModel.traverse((o) => {
    o.userData.noCollider = true;
    o.userData.noHighlight = true;
    if (o.isMesh && o.material) {
      o.material = o.material.clone();
      const isGem = o.name.includes("Gem") || o.material.name.includes("Ruby");
      enhanceMaterialForOST(T, o.material, {
        rimColor: isGem ? 0xff4d5a : 0xffd27a,
        rimStrength: isGem ? 0.70 : 0.40,
        rimPower: 2.4,
        ostMode,
        envMap,
      });
    }
  });
  plungerRoot.add(plungerModel);
  tableLogical.add(plungerRoot);

  // =========================================================================
  // 5. Ball Mesh Pool Sync Helper
  // =========================================================================
  function ensureBallMesh(ball) {
    if (ballMeshes.has(ball.id)) return ballMeshes.get(ball.id);
    const holder = new T.Group();
    holder.name = `jade-marble-${ball.id}`;
    const model = templates.jade_marble.clone(true);
    model.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        o.material = o.material.clone();
        const isBand = o.name.includes("Band") || o.material.name.includes("JadeCore");
        enhanceMaterialForOST(T, o.material, {
          rimColor: isBand ? 0x1ee3c2 : 0xc8fbff,
          rimStrength: isBand ? 0.85 : 0.60,
          rimPower: 2.0,
          ostMode,
          envMap,
          envIntensity: ostMode ? 1.55 : 1.25,
        });
      }
    });
    holder.add(model);
    holder.position.set(ball.x, BALL_R + 0.005, ball.z);
    tableLogical.add(holder);
    ballMeshes.set(ball.id, holder);
    return holder;
  }

  function removeBallMesh(ballId) {
    const m = ballMeshes.get(ballId);
    if (!m) return;
    tableLogical.remove(m);
    ballMeshes.delete(ballId);
  }

  function syncAllBallMeshes() {
    const activeIds = new Set(state.balls.map((b) => b.id));
    for (const id of Array.from(ballMeshes.keys())) {
      if (!activeIds.has(id)) removeBallMesh(id);
    }
    for (const b of state.balls) {
      const m = ensureBallMesh(b);
      m.position.set(b.x, BALL_R + 0.005, b.z);
      m.rotation.set(b.rotX, 0, b.rotZ);
    }
  }

  // =========================================================================
  // 6. Scoring, Ink Splatting & Multiball INK FEVER Logic
  // =========================================================================
  function recordInkSplat(x, z, css, r = 0.44, strength = 0.90) {
    const seed = (state.inkSplats.length + 1) * 1.37 + Math.abs(x * 7.1 + z * 3.9);
    state.inkSplats.push({ x, z, css, r, strength, seed });
    if (state.inkSplats.length > 72) state.inkSplats.shift();
    inkPlayfield.paintWatercolorSplat(x, z, css, r, strength, seed, true);
  }

  function recomputeMultiplier() {
    const base = state.combo >= 10 ? 4 : state.combo >= 4 ? 2 : 1;
    state.multiplier = state.feverTimer > 0 ? base * 2 : base;
  }

  function addScore(points, meterGain, banner = null, tone = "info") {
    recomputeMultiplier();
    state.score += Math.round(points * state.multiplier);
    if (state.score > state.highScore) state.highScore = state.score;
    state.combo += 1;
    state.comboTimer = 4.2;
    recomputeMultiplier();

    if (state.feverTimer <= 0 && meterGain > 0) {
      state.inkMeter = Math.min(INK_FEVER_MAX, state.inkMeter + meterGain);
      if (state.inkMeter >= INK_FEVER_MAX) {
        triggerInkFever();
        return;
      }
    }
    if (banner) {
      state.bannerText = banner;
      state.bannerTone = tone;
    }
    onStateChange?.();
  }

  function triggerInkFever() {
    state.inkMeter = INK_FEVER_MAX;
    state.feverTimer = INK_FEVER_DURATION;
    state.feverCount += 1;
    state.phase = "fever";
    recomputeMultiplier();
    state.bannerText = `INK FEVER! Multiball x${state.multiplier} · 泼彩狂潮`;
    state.bannerTone = "fever";
    audio.playInkFeverChord();

    // Release a second luminous marble from the upper arch star portal!
    if (state.balls.length < 2) {
      const b2 = createBallRecord(state.nextBallId++, CENTER_X, -1.58, "live");
      b2.inPlayfield = true;
      b2.vx = (Math.random() < 0.5 ? -1 : 1) * 2.8;
      b2.vz = 1.9;
      b2.inkCss = PIGMENT_PALETTE.jade.css;
      b2.inkCharge = 1.0;
      state.balls.push(b2);
      ensureBallMesh(b2);
    }

    // Celebrate with multi-color ink blossoms & dazzling cascade particles
    for (let i = 0; i < 3; i++) {
      const p = FEVER_COLORS[i];
      const bx = -0.85 + i * 0.65;
      const bz = -1.1 + (i % 2) * 0.6;
      recordInkSplat(bx, bz, p.css, 0.58, 0.95);
      vfx.spawnBurst(bx, bz, p.hex, 22, 3.0, 1.3);
      vfx.spawnShockwave(bx, bz, p.hex, 1.15, 0.55);
    }
    onStateChange?.();
  }

  function spawnReadyBallInShooter() {
    const b = createBallRecord(state.nextBallId++, SHOOTER_X, SHOOTER_REST_Z, "ready");
    state.balls.push(b);
    ensureBallMesh(b);
    state.phase = "ready";
    state.bannerText = `Ball ${4 - state.ballsLeft}/3 ready — pull plunger or Space`;
    state.bannerTone = "info";
    onStateChange?.();
  }

  function handleBallDrained(ballId) {
    const idx = state.balls.findIndex((b) => b.id === ballId);
    if (idx < 0) return;
    state.balls.splice(idx, 1);
    removeBallMesh(ballId);
    vfx.spawnShockwave(CENTER_X, 2.52, 0xffb833, 0.72, 0.45);
    audio.playDrain();

    // If another live ball remains (Multiball), keep playing without losing a ball!
    if (state.balls.length > 0) {
      if (state.balls.length === 1 && state.feverTimer <= 0) {
        state.phase = "playing";
      }
      state.bannerText = "Multiball saved! Keep the last marble alive";
      state.bannerTone = "gold";
      onStateChange?.();
      return;
    }

    // All balls drained -> consume 1 life
    state.ballsLeft = Math.max(0, state.ballsLeft - 1);
    state.combo = 0;
    state.comboTimer = 0;
    state.feverTimer = 0;
    recomputeMultiplier();

    if (state.ballsLeft > 0) {
      spawnReadyBallInShooter();
    } else {
      state.phase = "gameover";
      if (state.score > state.highScore) state.highScore = state.score;
      state.bannerText = `Game Over · Score ${state.score} · Tap Play Again`;
      state.bannerTone = "warn";
      onStateChange?.();
    }
  }

  // =========================================================================
  // 7. Public Player Actions (3-Track: Hands / Ray / Keyboard)
  // =========================================================================
  function setFlipperInput(side, active) {
    if (side < 0) {
      if (active && !input.leftHeld) audio.playFlipper(-1);
      input.leftHeld = active;
    } else {
      if (active && !input.rightHeld) audio.playFlipper(1);
      input.rightHeld = active;
    }
  }

  function pulseFlipper(side) {
    audio.ensure();
    audio.playFlipper(side);
    if (side < 0) input.leftPulseTimer = 0.16;
    else input.rightPulseTimer = 0.16;
  }

  function startPlungerCharge() {
    audio.ensure();
    const readyBall = state.balls.find((b) => b.state === "ready");
    if (readyBall) {
      input.charging = true;
    }
  }

  function launchReadyBall(power = 0.88) {
    audio.ensure();
    const readyBall = state.balls.find((b) => b.state === "ready");
    if (!readyBall) return false;

    const p = Math.max(0.55, Math.min(1.0, power));
    // Strong clean launch up shooter lane (-Z) so marble sweeps top dome straight across chimes & bumpers!
    const speed = 7.4 + p * 2.55;
    readyBall.vx = (Math.random() - 0.5) * 0.12;
    readyBall.vz = -speed;
    readyBall.state = "live";
    readyBall.inPlayfield = false;
    readyBall.inkCss = PIGMENT_PALETTE.jade.css;
    readyBall.inkCharge = 0.65;
    state.launches += 1;
    state.plungerPull = 0;
    input.charging = false;
    if (state.phase === "ready") state.phase = "playing";
    state.bannerText = "Marble launched! Hit chimes & crystal bumpers";
    state.bannerTone = "info";

    audio.playPlungerRelease(p);
    vfx.spawnBurst(SHOOTER_X, SHOOTER_REST_Z, 0xffb833, 12, 1.8, 0.85);
    vfx.spawnShockwave(SHOOTER_X, SHOOTER_REST_Z, 0xffb833, 0.48, 0.32);
    onStateChange?.();
    return true;
  }

  function releasePlunger() {
    const p = Math.max(0.78, 0.55 + state.plungerPull * 0.45);
    input.charging = false;
    return launchReadyBall(p);
  }

  function nudgeTable() {
    audio.ensure();
    if (state.nudgeCooldown > 0) return false;
    const liveBalls = state.balls.filter((b) => b.state === "live");
    if (liveBalls.length === 0) return false;

    state.nudgeCooldown = 1.05;
    state.tableShake = 1.0;
    audio.playNudge();
    for (const b of liveBalls) {
      b.vx += (Math.random() < 0.5 ? -1 : 1) * 1.45;
      b.vz -= 1.85;
    }
    state.bannerText = "Gentle table nudge!";
    state.bannerTone = "gold";
    onStateChange?.();
    return true;
  }

  function clearInkCanvas() {
    state.inkSplats.length = 0;
    inkPlayfield.clear();
    state.bannerText = "Glazed Xuan paper refreshed — paint anew!";
    state.bannerTone = "info";
    onStateChange?.();
  }

  function hydrateFromState() {
    inkPlayfield.replaySplats(state.inkSplats);
    syncAllBallMeshes();
    // Sync chime lit glow immediately after reload
    for (let i = 0; i < chimeNodes.length; i++) {
      const lit = Boolean(state.chimeLit[i]);
      if (chimeNodes[i].faceMat) {
        chimeNodes[i].faceMat.emissiveIntensity = lit ? (ostMode ? 2.25 : 1.95) : 0.48;
      }
    }
    onStateChange?.();
  }

  // =========================================================================
  // 8. Per-Frame Deterministic Step & Visual Feedback
  // =========================================================================
  function update(dt, t) {
    const safeDt = Math.min(dt, 1 / 30);

    // Decay timers
    if (input.leftPulseTimer > 0) input.leftPulseTimer = Math.max(0, input.leftPulseTimer - safeDt);
    if (input.rightPulseTimer > 0) input.rightPulseTimer = Math.max(0, input.rightPulseTimer - safeDt);
    if (state.nudgeCooldown > 0) state.nudgeCooldown = Math.max(0, state.nudgeCooldown - safeDt);
    if (state.tableShake > 0) state.tableShake = Math.max(0, state.tableShake - safeDt * 5.2);

    if (state.comboTimer > 0) {
      state.comboTimer = Math.max(0, state.comboTimer - safeDt);
      if (state.comboTimer === 0 && state.combo > 0) {
        state.combo = 0;
        recomputeMultiplier();
        onStateChange?.();
      }
    }

    if (state.feverTimer > 0) {
      state.feverTimer = Math.max(0, state.feverTimer - safeDt);
      state.inkMeter = Math.max(0, (state.feverTimer / INK_FEVER_DURATION) * INK_FEVER_MAX);
      if (state.feverTimer === 0) {
        state.phase = state.balls.some((b) => b.state === "live") ? "playing" : "ready";
        recomputeMultiplier();
        state.bannerText = "Ink Fever finished — build combo to ignite again!";
        state.bannerTone = "info";
        onStateChange?.();
      }
    }

    if (input.chimeResetTimer > 0) {
      input.chimeResetTimer -= safeDt;
      if (input.chimeResetTimer <= 0) {
        state.chimeLit.fill(false);
        onStateChange?.();
      }
    }

    // Plunger pull animation
    const readyBall = state.balls.find((b) => b.state === "ready");
    if (input.charging && readyBall) {
      state.plungerPull = Math.min(1, state.plungerPull + safeDt * 1.55);
      readyBall.z = SHOOTER_REST_Z + state.plungerPull * 0.24;
    } else if (state.plungerPull > 0) {
      state.plungerPull = Math.max(0, state.plungerPull - safeDt * 6.5);
      if (readyBall) readyBall.z = SHOOTER_REST_Z + state.plungerPull * 0.24;
    }
    if (plungerRoot) {
      plungerRoot.position.z = PLUNGER_BASE_Z + state.plungerPull * 0.28;
    }

    // Physics step
    const leftActive = input.leftHeld || input.leftPulseTimer > 0;
    const rightActive = input.rightHeld || input.rightPulseTimer > 0;

    const drainedIds = physics.step(
      safeDt,
      state.balls,
      { leftActive, rightActive },
      {
        onBumperHit: (ball, bmp, hit) => {
          state.bumperHits += 1;
          ball.inkCss = bmp.pigment.css;
          ball.inkCharge = 1.0;

          const node = bumperNodes[bmp.id];
          if (node) node.pulse = 1.0;

          recordInkSplat(hit.cx, hit.cz, bmp.pigment.css, 0.48, 0.92);
          vfx.spawnBurst(hit.cx, hit.cz, bmp.pigment.hex, 18, 2.5, 1.15);
          vfx.spawnShockwave(bmp.x, bmp.z, bmp.pigment.hex, 0.92, 0.42);
          audio.playBumper(bmp.noteIdx, state.combo, bmp.x, bmp.z);
          addScore(100, 12, `${bmp.label} +${100 * state.multiplier} · x${state.multiplier}`, "gold");
        },

        onChimeHit: (ball, ch, hit) => {
          ball.inkCss = ch.pigment.css;
          ball.inkCharge = 1.0;
          const node = chimeNodes[ch.id];
          if (node) node.pulse = 1.0;

          const wasLit = state.chimeLit[ch.id];
          state.chimeLit[ch.id] = true;

          recordInkSplat(hit.cx, hit.cz, ch.pigment.css, 0.42, 0.90);
          vfx.spawnBurst(hit.cx, hit.cz, ch.pigment.hex, 14, 2.1, 1.0);
          vfx.spawnShockwave(ch.x, ch.z, ch.pigment.hex, 0.68, 0.36);
          audio.playChime(ch.noteIdx, state.combo, ch.x, ch.z);

          if (!wasLit && state.chimeLit.every(Boolean)) {
            state.chimeSweeps += 1;
            input.chimeResetTimer = 1.1;
            audio.playChimeSweepFanfare();
            addScore(1000, 40, "五音齐鸣! Pentatonic Sweep +1000!", "fever");
          } else {
            addScore(180, 16, `${ch.tone}音编钟 +${180 * state.multiplier}`, "info");
          }
        },

        onFlipperHit: (ball, f, hit) => {
          if (hit.powerStrike) {
            state.flipperHits += 1;
            vfx.spawnBurst(hit.cx, hit.cz, 0x3da2ff, 10, 2.0, 0.85);
            if (ball.inkCss) {
              recordInkSplat(hit.cx, hit.cz, ball.inkCss, 0.24, 0.52);
            }
            onStateChange?.();
          }
        },

        onWallHit: (ball, hit) => {
          if (hit.imp > 2.2) {
            audio.playWall(hit.imp, hit.cx, hit.cz);
            if (ball.inkCss && ball.inkCharge > 0.25) {
              recordInkSplat(hit.cx, hit.cz, ball.inkCss, 0.18, 0.42 * ball.inkCharge);
            }
          }
        },

        onUnstuck: (ball) => {
          vfx.spawnShockwave(ball.x, ball.z, 0x1ee3c2, 0.45, 0.3);
        },
      }
    );

    // Paint subtle rolling luminous ink brush trail behind charged marbles
    for (const ball of state.balls) {
      if (ball.state === "live" && ball.inkCss && ball.inkCharge > 0.06) {
        const dist = Math.hypot(ball.x - ball.prevX, ball.z - ball.prevZ);
        if (dist > 0.015 && dist < 0.8) {
          inkPlayfield.paintTrail(ball.prevX, ball.prevZ, ball.x, ball.z, ball.inkCss, ball.inkCharge);
          ball.inkCharge = Math.max(0, ball.inkCharge - dist * 0.14);
        }
      }
    }

    // Handle drained balls after physics substep loop
    for (const id of drainedIds) {
      handleBallDrained(id);
    }

    // Sync 3D Flippers, Marbles, Bumpers & Chimes
    for (let i = 0; i < 2; i++) {
      flipperMeshes[i].rotation.y = -physics.flippers[i].angle;
    }
    syncAllBallMeshes();

    for (const bn of bumperNodes) {
      bn.pulse = Math.max(0, bn.pulse - safeDt * 4.2);
      const bounceScale = 1.0 + bn.pulse * 0.20;
      bn.model.scale.set(bounceScale, 1.0 + bn.pulse * 0.15, bounceScale);
      if (bn.crystalMat) {
        const baseE = ostMode ? 1.85 : 1.55;
        bn.crystalMat.emissiveIntensity = baseE + bn.pulse * 1.45 + (state.feverTimer > 0 ? 0.35 * Math.sin(t * 9 + bn.def.id) : 0);
      }
      if (bn.ostUniforms) bn.ostUniforms.uHitFlash.value = bn.pulse;
      bn.ringUniforms.uTime.value = t;
      bn.ringUniforms.uPulse.value = bn.pulse;
    }

    for (let i = 0; i < chimeNodes.length; i++) {
      const cn = chimeNodes[i];
      cn.pulse = Math.max(0, cn.pulse - safeDt * 4.5);
      const lit = Boolean(state.chimeLit[i]);
      cn.model.rotation.x = -cn.pulse * 0.24;
      if (cn.faceMat) {
        const targetE = lit ? (ostMode ? 2.25 : 1.95) : 0.45;
        cn.faceMat.emissiveIntensity = targetE + cn.pulse * 1.1;
      }
      if (cn.ostUniforms) cn.ostUniforms.uHitFlash.value = cn.pulse;
    }

    // Update live watercolor ripple canvas & VFX particles
    inkPlayfield.update(safeDt);
    vfx.update(safeDt, t, state.feverTimer > 0);
  }

  return {
    physics,
    input,
    bumperNodes,
    chimeNodes,
    flipperMeshes,
    plungerRoot,
    setFlipperInput,
    pulseFlipper,
    startPlungerCharge,
    releasePlunger,
    launchReadyBall,
    nudgeTable,
    clearInkCanvas,
    triggerInkFever,
    hydrateFromState,
    update,
  };
}
