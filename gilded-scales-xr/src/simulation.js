// Gilded Scales XR — Core Alchemy Card Roguelike Simulation, Physics Brass Scales & 3D Board Director
// Implements:
// - Articulated physics spring-damped bronze scales (beam_arm rotation + counter-rotated level hanging pan_left/pan_right)
// - Parabolic 24K gold weights slamming into scale pans with metal clangs & impulse sway
// - 5-card fan hand with 1.32x hover elevation, click/key select + double-tap smart-slot placement
// - 4x4 alchemy board with 3D construct figurines (token_golem.glb) & enemy clockwork automatons (token_enemy.glb)
// - Step-by-step Balatro-style multiplier combo explosion + 3-Master Roguelike progression + 3D Reward Draft cards
// - 100% idempotent hydrateFromState() across app.worlds.reload()

import {
  ALCHEMY_PALETTE,
  BASE_MAX_AETHER,
  BELL_POS,
  CARD_DEFS,
  ENEMY_ROW_Z,
  LANE_XS,
  MASTERS,
  MAX_HAND_SIZE,
  PLAYER_ROW_Z,
  REWARD_POOL,
  SCALES_POS,
  SCALE_WIN_THRESHOLD,
} from "./config.js";
import {
  createComboBanner,
  createFloatingBadge,
  createSlotRuneFrame,
  enhanceMaterialForOST,
} from "./ost_materials.js";

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function createSimulation({
  ctx,
  THREE,
  state,
  stageLogical,
  templates,
  cardFactory,
  envMap,
  ostMode,
  vfx,
  audio,
  onStateChange,
}) {
  // ============================================================================
  // 1. MOUNT ARTICULATED BRASS SCALES & ALCHEMY BELL ON TABLE DAISES
  // ============================================================================
  const scalesRoot = templates.brass_scales.clone(true);
  scalesRoot.name = "brass-scales-instance";
  scalesRoot.position.set(SCALES_POS[0], SCALES_POS[1], SCALES_POS[2]);
  scalesRoot.rotation.y = 0.28; // Angled slightly toward viewer so both pans read cleanly in 6DoF!
  scalesRoot.traverse((o) => {
    o.userData.noCollider = true;
    o.userData.noHighlight = true;
    if (o.isMesh && o.material) {
      enhanceMaterialForOST(THREE, o.material, {
        rimColor: 0xffdf7a,
        rimStrength: 0.36,
        rimPower: 2.5,
        ostMode,
        envMap,
      });
    }
  });
  stageLogical.add(scalesRoot);

  const beamArm = scalesRoot.getObjectByName("beam_arm");
  const panLeft = scalesRoot.getObjectByName("pan_left");
  const panRight = scalesRoot.getObjectByName("pan_right");

  // Physics spring-damper state for articulated scales beam
  const scalesPhys = {
    angle: 0,
    vel: 0,
    targetAngle: 0,
    leftCount: 0,
    rightCount: 0,
  };

  // Floating Diegetic Balance Score Badge above the Scales Crown
  const scaleBadge = createFloatingBadge(THREE, 0.92, 0.30);
  scaleBadge.mesh.name = "scales-balance-badge";
  scaleBadge.mesh.position.set(SCALES_POS[0], 2.74, SCALES_POS[2]);
  stageLogical.add(scaleBadge.mesh);

  // Brass Settlement Bell on right dais (clickable + Spacebar!)
  const bellGroup = new THREE.Group();
  bellGroup.name = "alchemy-bell-group";
  bellGroup.position.set(BELL_POS[0], BELL_POS[1], BELL_POS[2]);
  stageLogical.add(bellGroup);

  const bellModel = templates.alchemy_bell.clone(true);
  bellModel.name = "alchemy-bell-model";
  bellModel.traverse((o) => {
    o.userData.noCollider = true;
    o.userData.noHighlight = true;
    if (o.isMesh && o.material) {
      enhanceMaterialForOST(THREE, o.material, {
        rimColor: 0xffd166,
        rimStrength: 0.42,
        rimPower: 2.3,
        ostMode,
        envMap,
      });
    }
  });
  bellGroup.add(bellModel);

  // Fitted bell-shaped collider matching alchemy_bell.glb silhouette (invisible material per rule 9)
  const bellHit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.36, 0.98, 12),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  bellHit.name = "alchemy-bell-hit";
  bellHit.position.y = 0.52;
  bellGroup.add(bellHit);

  const bellBadge = createFloatingBadge(THREE, 0.86, 0.28);
  bellBadge.mesh.name = "bell-action-badge";
  bellBadge.mesh.position.set(BELL_POS[0], 1.56, BELL_POS[2]);
  bellBadge.update("🔔 结算", "#ffd166", "#ffe999");
  stageLogical.add(bellBadge.mesh);

  let bellShake = 0;

  const bellIt = ctx.add(bellHit, { near: true, far: true, precise: true, highlight: true });
  bellIt.on("tap", () => {
    audio.ensure();
    ringBell();
  });

  // Floating Combo Multiplier Callout Banner above center of table
  const comboBanner = createComboBanner(THREE);
  comboBanner.mesh.position.set(0, 2.24, -0.10);
  stageLogical.add(comboBanner.mesh);
  let bannerFadeTimer = 0;

  // ============================================================================
  // 2. INTERACTIVE 4 PLAYER CARD SLOTS (Enemy slots already sculpted with amber runes on table!)
  // ============================================================================
  const playerSlotFrames = [];
  const playerSlotHits = [];

  for (let i = 0; i < 4; i++) {
    const lx = LANE_XS[i];

    // Player slot rune highlight frame (only shown when actively highlighting/occupied to save draw calls!)
    const pFrame = createSlotRuneFrame(THREE, 0.78, 1.02, ALCHEMY_PALETTE.slotIdle, ostMode);
    pFrame.mesh.position.set(lx, 0.025, PLAYER_ROW_Z);
    pFrame.mesh.visible = false;
    stageLogical.add(pFrame.mesh);
    playerSlotFrames.push(pFrame);

    // Clickable hit volume on player slot
    const hit = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.24, 1.00),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hit.name = `player-slot-${i}`;
    hit.position.set(lx, 0.12, PLAYER_ROW_Z);
    stageLogical.add(hit);
    playerSlotHits.push(hit);

    const slotIt = ctx.add(hit, { near: true, far: true, highlight: true });
    slotIt.on("tap", () => {
      audio.ensure();
      onSlotTapped(i);
    });
  }

  // ============================================================================
  // 3. DYNAMIC SCENE CONTAINERS (Cards, Tokens, Flying Weights, Reward Draft)
  // ============================================================================
  const handGroup = new THREE.Group();
  handGroup.name = "hand-card-rack";
  stageLogical.add(handGroup);

  const boardGroup = new THREE.Group();
  boardGroup.name = "board-entities";
  stageLogical.add(boardGroup);

  const rewardGroup = new THREE.Group();
  rewardGroup.name = "reward-draft-rack";
  stageLogical.add(rewardGroup);

  // Active live visual lists (disposed/cleaned up whenever rebuilt)
  let handVisuals = []; // { index, uid, cardId, card, interactable, hovered, basePos, baseRot, curPos, curScale }
  const slotVisuals = [null, null, null, null]; // { uid, cardId, card, token, lunge }
  const enemyVisuals = [null, null, null, null]; // { spec, token, badge, hitFlash, lunge }
  let rewardVisuals = []; // { index, reward, card, interactable, hovered, basePos }
  const flyingWeights = []; // { mesh, sx,sy,sz, tx,ty,tz, t, dur, toEnemy, idx, targetPan }

  // Resolution state machine
  let resolveState = null;

  // ============================================================================
  // 4. INSTANCED 24K GOLD WEIGHTS & SCALES PHYSICS HELPERS (1 Draw Call per pan!)
  // ============================================================================
  // Extract primary sculpted Cycles-baked mesh from gold_weight.glb for zero-overhead InstancedMesh rendering!
  let weightProtoGeo = null;
  let weightProtoMat = null;
  templates.gold_weight.updateMatrixWorld(true);
  templates.gold_weight.traverse((o) => {
    if (o.isMesh && !weightProtoGeo) {
      weightProtoGeo = o.geometry;
      weightProtoMat = o.material.clone();
      enhanceMaterialForOST(THREE, weightProtoMat, {
        rimColor: 0xffe885,
        rimStrength: 0.48,
        rimPower: 2.2,
        ostMode,
        envMap,
      });
    }
  });

  const MAX_PAN_WEIGHTS = 10;
  const _wm = new THREE.Matrix4();
  const _wp = new THREE.Vector3();
  const _wq = new THREE.Quaternion();
  const _ws = new THREE.Vector3(1.18, 1.18, 1.18);
  const _wZero = new THREE.Vector3(0, 0, 0);
  const _wUp = new THREE.Vector3(0, 1, 0);

  function makePanWeightPool(panNode, poolName) {
    if (!panNode || !weightProtoGeo) return null;
    const im = new THREE.InstancedMesh(weightProtoGeo, weightProtoMat, MAX_PAN_WEIGHTS);
    im.name = poolName;
    im.frustumCulled = false;
    im.userData.noCollider = true;
    im.userData.noHighlight = true;
    im.count = 0;
    panNode.add(im);
    return im;
  }

  const panLeftPool = makePanWeightPool(panLeft, "pan-left-weights");
  const panRightPool = makePanWeightPool(panRight, "pan-right-weights");

  function createFlyingWeightMesh() {
    const m = new THREE.Mesh(weightProtoGeo, weightProtoMat);
    m.scale.setScalar(1.18);
    m.userData.noCollider = true;
    m.userData.noHighlight = true;
    return m;
  }

  function getPanWeightOffset(countIdx) {
    // Neat tiered pile layout inside the 0.36-radius pan dish (glTF local Y = -0.87 is pan floor!)
    const ringOffsets = [
      [0.0, 0.0],
      [-0.14, 0.08],
      [0.14, 0.08],
      [-0.14, -0.10],
      [0.14, -0.10],
      [0.0, 0.16],
      [0.0, -0.16],
    ];
    const layer = Math.floor(countIdx / ringOffsets.length);
    const [ox, oz] = ringOffsets[countIdx % ringOffsets.length];
    return new THREE.Vector3(ox, -0.86 + layer * 0.24, oz);
  }

  function setPoolCount(pool, count) {
    if (!pool) return;
    const clamped = Math.max(0, Math.min(MAX_PAN_WEIGHTS, count));
    pool.count = clamped;
    for (let i = 0; i < clamped; i++) {
      const off = getPanWeightOffset(i);
      _wq.setFromAxisAngle(_wUp, i * 0.85);
      _wm.compose(off, _wq, _ws);
      pool.setMatrixAt(i, _wm);
    }
    pool.instanceMatrix.needsUpdate = true;
  }

  function syncScalesWeightsImmediate() {
    scalesPhys.leftCount = state.scaleBalance < 0 ? -state.scaleBalance : 0;
    scalesPhys.rightCount = state.scaleBalance > 0 ? state.scaleBalance : 0;
    setPoolCount(panLeftPool, scalesPhys.leftCount);
    setPoolCount(panRightPool, scalesPhys.rightCount);
    updateScalesTargetAngle(true);
  }

  function updateScalesTargetAngle(snap = false) {
    // Negative Z rotation drops +X (pan_right = enemy crushed = player winning!)
    // Positive Z rotation drops -X (pan_left = player crushed = enemy winning!)
    const clamped = Math.max(-SCALE_WIN_THRESHOLD, Math.min(SCALE_WIN_THRESHOLD, state.scaleBalance));
    scalesPhys.targetAngle = -(clamped / SCALE_WIN_THRESHOLD) * 0.44;
    if (snap) {
      scalesPhys.angle = scalesPhys.targetAngle;
      scalesPhys.vel = 0;
      applyScalesPose();
    }
    const sign = state.scaleBalance > 0 ? `+${state.scaleBalance}` : `${state.scaleBalance}`;
    const col = state.scaleBalance > 0 ? "#ffd166" : state.scaleBalance < 0 ? "#ff5c78" : "#3de8c4";
    scaleBadge.update(`⚖ ${sign} / ${SCALE_WIN_THRESHOLD}`, col, "#ffffff");
  }

  function applyScalesPose() {
    if (beamArm) {
      beamArm.rotation.z = scalesPhys.angle;
    }
    // Keep hanging pans perfectly plumb under gravity as the beam rocks!
    if (panLeft) panLeft.rotation.z = -scalesPhys.angle;
    if (panRight) panRight.rotation.z = -scalesPhys.angle;
  }

  function launchWeightToScale(toEnemy, idx, startPosLogical) {
    const targetPan = toEnemy ? panRight : panLeft;
    if (!targetPan) return;

    const wMesh = createFlyingWeightMesh();
    wMesh.position.copy(startPosLogical);
    boardGroup.add(wMesh);

    const existingCount = toEnemy ? (scalesPhys.rightCount || 0) : (scalesPhys.leftCount || 0);
    const localSlot = getPanWeightOffset(existingCount + idx);

    scalesRoot.updateMatrixWorld(true);
    const targetWorld = localSlot.clone().applyMatrix4(targetPan.matrixWorld);
    const targetLogical = stageLogical.worldToLocal(targetWorld.clone());

    flyingWeights.push({
      mesh: wMesh,
      sx: startPosLogical.x,
      sy: startPosLogical.y,
      sz: startPosLogical.z,
      tx: targetLogical.x,
      ty: targetLogical.y,
      tz: targetLogical.z,
      t: 0,
      dur: 0.26,
      toEnemy,
      idx,
      targetPan,
    });
  }

  // ============================================================================
  // 5. DECK & TURN ENGINE (Guaranteed juicy opening synergy!)
  // ============================================================================
  function refillDrawPile() {
    if (state.discardPile.length === 0) {
      state.drawPile = shuffleInPlace([...state.deck]);
    } else {
      state.drawPile = shuffleInPlace([...state.discardPile]);
      state.discardPile = [];
    }
  }

  function drawCards(count, guaranteeSynergy = false) {
    if (guaranteeSynergy) {
      // Guarantee first turn opening hand has an immediate exhilarating combo: Strike + Multiplier + Direct/Surge!
      const priority = ["iron_golem", "quicksilver", "astral_prism", "molten_sigil", "alchemical_surge"];
      const pool = [...state.deck];
      const drawn = [];
      for (const want of priority) {
        if (drawn.length >= count) break;
        const idx = pool.indexOf(want);
        if (idx >= 0) {
          drawn.push(pool.splice(idx, 1)[0]);
        }
      }
      shuffleInPlace(pool);
      while (drawn.length < count && pool.length > 0) drawn.push(pool.pop());
      state.drawPile = pool;
      for (const cid of drawn) {
        if (state.hand.length < MAX_HAND_SIZE) {
          state.hand.push({ uid: state.nextUid++, cardId: cid });
        }
      }
      return;
    }

    for (let i = 0; i < count; i++) {
      if (state.hand.length >= MAX_HAND_SIZE) break;
      if (state.drawPile.length === 0) refillDrawPile();
      if (state.drawPile.length === 0) break;
      const cid = state.drawPile.pop();
      state.hand.push({ uid: state.nextUid++, cardId: cid });
    }
  }

  function spawnEnemyPatternForTurn() {
    const master = MASTERS[Math.min(state.stageIndex, MASTERS.length - 1)];
    const pat = master.patterns[(state.turnNumber - 1) % master.patterns.length];
    state.enemySlots = pat.map((e) => (e ? { ...e } : null));
  }

  function startStage(stageIdx, keepDeck = true) {
    state.stageIndex = stageIdx;
    state.turnNumber = 1;
    state.scaleBalance = 0;
    state.phase = "play";
    state.selectedHandIndex = -1;
    state.playerSlots = [null, null, null, null];
    state.hand = [];
    state.discardPile = [];
    state.drawPile = shuffleInPlace([...state.deck]);
    state.rewardChoices = [];

    const bonusAether = state.relics.includes("aether_chalice") ? 1 : 0;
    state.maxAether = BASE_MAX_AETHER + bonusAether;
    state.aether = state.maxAether;

    const master = MASTERS[Math.min(stageIdx, MASTERS.length - 1)];
    audio.setStageIntensity(stageIdx);
    spawnEnemyPatternForTurn();
    drawCards(MAX_HAND_SIZE, stageIdx === 0);

    state.bannerText = `${master.subtitle} · 选牌布阵后拍响黄铜手铃！`;
    state.bannerTone = "gold";
    state.initialized = true;

    clearRewardVisuals();
    syncScalesWeightsImmediate();
    rebuildBoardVisuals();
    rebuildHandVisuals();
    onStateChange?.();
  }

  function beginNextTurn() {
    state.turnNumber += 1;
    state.phase = "play";
    state.selectedHandIndex = -1;

    // Move played cards to discard
    for (let i = 0; i < 4; i++) {
      if (state.playerSlots[i]) {
        state.discardPile.push(state.playerSlots[i].cardId);
        state.playerSlots[i] = null;
      }
    }

    const bonusAether = state.relics.includes("aether_chalice") ? 1 : 0;
    state.maxAether = BASE_MAX_AETHER + bonusAether;
    state.aether = state.maxAether;

    spawnEnemyPatternForTurn();
    drawCards(Math.max(2, MAX_HAND_SIZE - state.hand.length), false);

    const master = MASTERS[Math.min(state.stageIndex, MASTERS.length - 1)];
    state.bannerText = `Turn ${state.turnNumber} · ${master.nameZh} 再布新阵，继续倾覆天平！`;
    state.bannerTone = "info";

    rebuildBoardVisuals();
    rebuildHandVisuals();
    onStateChange?.();
  }

  // ============================================================================
  // 6. 3D VISUAL BUILDERS (Hand Fan, Board Figurines, Reward Draft Cards)
  // ============================================================================
  function clearInteractables(list) {
    for (const item of list) {
      if (item.interactable) {
        try { ctx.app.im.remove(item.interactable); } catch (_) {}
      }
      if (item.card?.group?.parent) {
        item.card.group.parent.remove(item.card.group);
      }
    }
  }

  function rebuildHandVisuals() {
    clearInteractables(handVisuals);
    handVisuals = [];

    const n = state.hand.length;
    if (n === 0 || state.phase === "reward" || state.phase === "victory" || state.phase === "defeat") return;

    const spacing = Math.min(0.84, 3.65 / Math.max(n, 1));
    const startX = -((n - 1) * spacing) * 0.5;

    for (let i = 0; i < n; i++) {
      const entry = state.hand[i];
      const u = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
      const cardObj = cardFactory.createCardMesh(entry.cardId, {
        name: `hand-card-${i}`,
        scale: 1.0,
      });

      // Raised ergonomic fan rack positioned forward & slightly lower so placed board constructs stay 100% unobstructed!
      const basePos = new THREE.Vector3(
        startX + i * spacing,
        0.38 - Math.abs(u) * 0.04,
        2.12 + Math.abs(u) * 0.12
      );
      const baseRot = new THREE.Euler(-0.66, -u * 0.13, -u * 0.05);

      cardObj.group.position.copy(basePos);
      cardObj.group.rotation.copy(baseRot);
      handGroup.add(cardObj.group);

      const it = ctx.add(cardObj.group, {
        near: true,
        far: true,
        highlight: true,
      });

      const rec = {
        index: i,
        uid: entry.uid,
        cardId: entry.cardId,
        card: cardObj,
        interactable: it,
        hovered: false,
        basePos,
        baseRot,
        curPos: basePos.clone(),
        curScale: 1.0,
      };

      it.on("hoverenter", () => {
        rec.hovered = true;
        audio.playCardFlick(i);
      });
      it.on("hoverexit", () => {
        rec.hovered = false;
      });
      it.on("tap", () => {
        audio.ensure();
        triggerHandSlot(i);
      });

      handVisuals.push(rec);
    }
  }

  function spawnConstructToken(cardId, laneIdx) {
    const def = CARD_DEFS[cardId];
    const tok = templates.token_golem.clone(true);
    tok.name = `player-token-${laneIdx}`;
    tok.position.set(LANE_XS[laneIdx], 0.06, PLAYER_ROW_Z - 0.06);
    tok.rotation.y = Math.PI; // Face enemy (-Z)
    tok.scale.setScalar((def?.tokenScale || 0.9) * 0.05);
    tok.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        enhanceMaterialForOST(THREE, o.material, {
          rimColor: def?.tokenTint || 0x3de8c4,
          rimStrength: 0.55,
          rimPower: 2.3,
          ostMode,
          envMap,
        });
      }
    });
    boardGroup.add(tok);
    return { mesh: tok, targetScale: def?.tokenScale || 0.9, pop: 0.0 };
  }

  function rebuildBoardVisuals() {
    while (boardGroup.children.length > 0) {
      boardGroup.remove(boardGroup.children[0]);
    }
    for (let i = 0; i < 4; i++) {
      slotVisuals[i] = null;
      enemyVisuals[i] = null;

      // Player placed cards & 3D construct figurines (flat:true uses 1 crisp foil draw call!)
      const pEntry = state.playerSlots[i];
      if (pEntry) {
        const cardObj = cardFactory.createCardMesh(pEntry.cardId, {
          name: `board-card-${i}`,
          scale: 0.94,
          flat: true,
        });
        cardObj.group.position.set(LANE_XS[i], 0.032, PLAYER_ROW_Z);
        cardObj.group.rotation.set(-Math.PI * 0.5, 0, 0);
        cardObj.group.traverse((o) => {
          o.userData.noCollider = true;
          o.userData.noHighlight = true;
        });
        boardGroup.add(cardObj.group);

        const tok = spawnConstructToken(pEntry.cardId, i);
        tok.pop = 1.0;
        tok.mesh.scale.setScalar(tok.targetScale);
        slotVisuals[i] = { uid: pEntry.uid, cardId: pEntry.cardId, card: cardObj, tok, lunge: 0, highlightBoost: 0 };
      }

      // Enemy clockwork automatons & floating Attack badges
      const eSpec = state.enemySlots[i];
      if (eSpec) {
        const em = templates.token_enemy.clone(true);
        em.name = `enemy-token-${i}`;
        em.position.set(LANE_XS[i], 0.05, ENEMY_ROW_Z);
        em.scale.setScalar(eSpec.scale || 0.95);
        em.traverse((o) => {
          o.userData.noCollider = true;
          o.userData.noHighlight = true;
          if (o.isMesh && o.material) {
            enhanceMaterialForOST(THREE, o.material, {
              rimColor: 0xff4d6d,
              rimStrength: 0.52,
              rimPower: 2.3,
              ostMode,
              envMap,
            });
          }
        });
        boardGroup.add(em);

        const badge = createFloatingBadge(THREE, 0.72, 0.28);
        badge.mesh.name = `enemy-badge-${i}`;
        badge.mesh.position.set(LANE_XS[i], 1.24, ENEMY_ROW_Z);
        badge.update(`⚔ ${eSpec.atk}`, "#ff4d6d", "#ffe3e8");
        boardGroup.add(badge.mesh);

        enemyVisuals[i] = { spec: eSpec, mesh: em, badge, lunge: 0, flash: 0 };
      }
    }
  }

  function clearRewardVisuals() {
    clearInteractables(rewardVisuals);
    rewardVisuals = [];
  }

  function rebuildRewardVisuals() {
    clearRewardVisuals();
    if (state.phase !== "reward" || !state.rewardChoices || state.rewardChoices.length === 0) return;

    const xs = [-0.94, 0.08, 1.10];
    for (let i = 0; i < state.rewardChoices.length; i++) {
      const rew = state.rewardChoices[i];
      const spec = {
        cacheKey: rew.id,
        nameZh: rew.titleZh,
        badge: rew.badge,
        accent: rew.accent,
        sigil: rew.sigil,
        cost: rew.type === "card" ? CARD_DEFS[rew.cardId]?.cost : undefined,
        atk: rew.type === "card" ? CARD_DEFS[rew.cardId]?.atk : undefined,
        foilHue: 0.12 + i * 0.28,
        rare: true,
      };
      const cardObj = cardFactory.createCardMesh(spec, {
        name: `reward-card-${i}`,
        scale: 1.18,
      });
      const basePos = new THREE.Vector3(xs[i], 1.18, 0.18);
      cardObj.group.position.copy(basePos);
      cardObj.group.rotation.set(-0.24, -(i - 1) * 0.12, 0);
      rewardGroup.add(cardObj.group);

      const it = ctx.add(cardObj.group, { near: true, far: true, highlight: true });
      const rec = { index: i, reward: rew, card: cardObj, interactable: it, hovered: false, basePos };
      it.on("hoverenter", () => {
        rec.hovered = true;
        audio.playCardFlick(i + 3);
      });
      it.on("hoverexit", () => {
        rec.hovered = false;
      });
      it.on("tap", () => {
        audio.ensure();
        claimReward(i);
      });
      rewardVisuals.push(rec);
    }
  }

  // ============================================================================
  // 7. CARD SELECTION, SMART PLACEMENT & SYNERGY TRIGGERS
  // ============================================================================
  function pickBestEmptySlot(cardId) {
    const empty = [];
    for (let i = 0; i < 4; i++) {
      if (!state.playerSlots[i]) empty.push(i);
    }
    if (empty.length === 0) return -1;

    const def = CARD_DEFS[cardId];
    // Quicksilver loves sitting right next to an already-placed attacker!
    if (def?.kind === "adjacent_x2") {
      let best = empty[0];
      let bestScore = -1;
      for (const s of empty) {
        let sc = 0;
        if (s > 0 && state.playerSlots[s - 1]) sc += (CARD_DEFS[state.playerSlots[s - 1].cardId]?.atk || 0) + 2;
        if (s < 3 && state.playerSlots[s + 1]) sc += (CARD_DEFS[state.playerSlots[s + 1].cardId]?.atk || 0) + 2;
        if (sc > bestScore) {
          bestScore = sc;
          best = s;
        }
      }
      return best;
    }
    // Jade Aegis loves blocking the strongest enemy lane!
    if (def?.kind === "shield") {
      let best = empty[0];
      let bestAtk = -1;
      for (const s of empty) {
        const ea = state.enemySlots[s]?.atk || 0;
        if (ea > bestAtk) {
          bestAtk = ea;
          best = s;
        }
      }
      return best;
    }
    // Attackers prefer center lanes (1, 2) so Quicksilver can buff them from either side!
    for (const pref of [1, 2, 0, 3]) {
      if (empty.includes(pref)) return pref;
    }
    return empty[0];
  }

  function playHandCardToSlot(handIndex, laneIdx) {
    if (state.phase !== "play") return false;
    if (handIndex < 0 || handIndex >= state.hand.length) return false;
    if (laneIdx < 0 || laneIdx > 3 || state.playerSlots[laneIdx]) return false;

    const entry = state.hand[handIndex];
    const def = CARD_DEFS[entry.cardId];
    if (!def) return false;

    if (state.aether < def.cost) {
      state.bannerText = `以太不足！需要 ${def.cost} 点以太（当前 ${state.aether}）`;
      state.bannerTone = "warn";
      audio.playWarn();
      onStateChange?.();
      return false;
    }

    // Commit placement
    state.aether -= def.cost;
    state.hand.splice(handIndex, 1);
    state.playerSlots[laneIdx] = entry;
    state.selectedHandIndex = -1;

    // Immediate "on-play" Surge effects (draw + gain aether!)
    if (def.drawCount) drawCards(def.drawCount, false);
    if (def.gainAether) state.aether = Math.min(state.maxAether + 2, state.aether + def.gainAether);

    // Spawn placed card (flat:true -> 1 draw call) & popping 3D Golem construct
    const cardObj = cardFactory.createCardMesh(entry.cardId, {
      name: `board-card-${laneIdx}`,
      scale: 0.94,
      flat: true,
    });
    cardObj.group.position.set(LANE_XS[laneIdx], 0.032, PLAYER_ROW_Z);
    cardObj.group.rotation.set(-Math.PI * 0.5, 0, 0);
    cardObj.group.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
    });
    boardGroup.add(cardObj.group);

    const tok = spawnConstructToken(entry.cardId, laneIdx);
    slotVisuals[laneIdx] = { uid: entry.uid, cardId: entry.cardId, card: cardObj, tok, lunge: 0, highlightBoost: 1.0 };

    audio.playCardSlam(LANE_XS[laneIdx], PLAYER_ROW_Z);
    vfx.spawnBurst(LANE_XS[laneIdx], 0.25, PLAYER_ROW_Z, def.tokenTint || 0xffd166, 20, 2.1, 1.0);
    vfx.spawnRing(LANE_XS[laneIdx], 0.07, PLAYER_ROW_Z, def.tokenTint || 0xffd166, 1.15, 0.42);

    state.bannerText = `已打出「${def.nameZh}」(${def.tagZh}) · 剩余以太 ${state.aether}`;
    state.bannerTone = "emerald";

    rebuildHandVisuals();
    onStateChange?.();
    return true;
  }

  function triggerHandSlot(handIndex) {
    if (state.phase === "reward") {
      claimReward(handIndex);
      return;
    }
    if (state.phase !== "play") return;
    if (handIndex < 0 || handIndex >= state.hand.length) return;

    // Clicking or pressing an already-selected card smartly auto-places it into the optimal slot!
    if (state.selectedHandIndex === handIndex) {
      const slot = pickBestEmptySlot(state.hand[handIndex].cardId);
      if (slot >= 0) {
        playHandCardToSlot(handIndex, slot);
      } else {
        state.bannerText = "4 格铭文槽已满！点击右侧黄铜手铃结算连击！";
        state.bannerTone = "gold";
        audio.playWarn();
        onStateChange?.();
      }
      return;
    }

    state.selectedHandIndex = handIndex;
    const def = CARD_DEFS[state.hand[handIndex].cardId];
    state.bannerText = `已选「${def.nameZh}」(${def.tagZh}) · 点空槽放置或再点一次智能落位`;
    state.bannerTone = "gold";
    audio.playCardFlick(handIndex);
    onStateChange?.();
  }

  function onSlotTapped(laneIdx) {
    if (state.phase !== "play") return;

    // If a hand card is selected and slot is empty, place it there!
    if (state.selectedHandIndex >= 0 && !state.playerSlots[laneIdx]) {
      playHandCardToSlot(state.selectedHandIndex, laneIdx);
      return;
    }

    // If slot is empty and no card selected, try placing the first affordable card
    if (!state.playerSlots[laneIdx] && state.selectedHandIndex < 0) {
      const affordIdx = state.hand.findIndex((h) => (CARD_DEFS[h.cardId]?.cost || 0) <= state.aether);
      if (affordIdx >= 0) {
        playHandCardToSlot(affordIdx, laneIdx);
      }
      return;
    }

    // Clicking an occupied slot during play recalls it back to hand & refunds Aether
    if (state.playerSlots[laneIdx] && state.hand.length < MAX_HAND_SIZE) {
      const removed = state.playerSlots[laneIdx];
      const def = CARD_DEFS[removed.cardId];
      // Only recall non-draw cards cleanly to avoid infinite draw exploit
      if (!def?.drawCount) {
        state.playerSlots[laneIdx] = null;
        state.aether = Math.min(state.maxAether + 2, state.aether + (def?.cost || 0));
        state.hand.push(removed);
        state.bannerText = `已收回「${def.nameZh}」，以太已返还`;
        state.bannerTone = "info";
        audio.playCardFlick(2);
        rebuildBoardVisuals();
        rebuildHandVisuals();
        onStateChange?.();
      }
    }
  }

  function smartPlayNextCard() {
    if (state.phase !== "play") return false;
    const affordIdx = state.hand.findIndex((h) => (CARD_DEFS[h.cardId]?.cost || 0) <= state.aether);
    if (affordIdx < 0) {
      state.bannerText = "以太已耗尽，点击黄铜手铃引爆结算！";
      state.bannerTone = "gold";
      audio.playWarn();
      onStateChange?.();
      return false;
    }
    const slot = pickBestEmptySlot(state.hand[affordIdx].cardId);
    if (slot < 0) return false;
    return playHandCardToSlot(affordIdx, slot);
  }

  function recallLastCard() {
    if (state.phase !== "play") return false;
    for (let i = 3; i >= 0; i--) {
      const entry = state.playerSlots[i];
      if (entry && !CARD_DEFS[entry.cardId]?.drawCount) {
        onSlotTapped(i);
        return true;
      }
    }
    return false;
  }

  // ============================================================================
  // 8. BELL STRIKE & STEP-BY-STEP BALATRO COMBO + SCALES SETTLEMENT
  // ============================================================================
  function ringBell() {
    if (state.phase !== "play") return false;

    bellShake = 1.0;
    audio.playBellRing(BELL_POS[0], BELL_POS[2]);
    vfx.spawnRing(BELL_POS[0], 0.14, BELL_POS[2], 0xffd166, 2.2, 0.55);
    vfx.spawnBurst(BELL_POS[0], 0.85, BELL_POS[2], 0xffdf70, 26, 2.4, 1.1);

    state.phase = "resolving";
    state.selectedHandIndex = -1;

    // Precompute lane-by-lane combo resolution plan for dramatic sequential explosions!
    const laneAtks = [0, 0, 0, 0];
    const shieldedLanes = [false, false, false, false];
    let directBonusWeights = 0;
    let totalCardsPlayed = 0;

    for (let i = 0; i < 4; i++) {
      const s = state.playerSlots[i];
      if (!s) continue;
      totalCardsPlayed++;
      const d = CARD_DEFS[s.cardId];
      laneAtks[i] = d.atk || 0;
      if (d.kind === "shield") shieldedLanes[i] = true;
      if (d.directWeights) directBonusWeights += d.directWeights;
    }

    // Build ordered animation beats (each played slot triggers its own punchy combo reveal!)
    const beats = [];
    let runningBase = 0;
    let runningMult = state.relics.includes("mercury_hourglass") ? 2 : 1;

    // First apply Quicksilver adjacent ×2 buffs to neighbor lane attacks
    const buffedLanes = [...laneAtks];
    for (let i = 0; i < 4; i++) {
      const s = state.playerSlots[i];
      if (s && CARD_DEFS[s.cardId]?.kind === "adjacent_x2") {
        if (i > 0 && state.playerSlots[i - 1]) buffedLanes[i - 1] *= 2;
        if (i < 3 && state.playerSlots[i + 1]) buffedLanes[i + 1] *= 2;
      }
    }

    for (let i = 0; i < 4; i++) {
      const s = state.playerSlots[i];
      if (!s) continue;
      const d = CARD_DEFS[s.cardId];
      const effAtk = buffedLanes[i] + (d.kind === "shard" ? totalCardsPlayed : 0);
      runningBase += effAtk;

      let multTriggered = false;
      if (d.kind === "adjacent_x2") {
        multTriggered = true;
      } else if (d.kind === "global_x2") {
        runningMult *= 2;
        multTriggered = true;
      } else if (d.kind === "shard") {
        runningMult += 1;
        multTriggered = true;
      }

      beats.push({
        lane: i,
        cardDef: d,
        effAtk,
        runningBase,
        runningMult,
        multTriggered,
      });
    }

    // Calculate enemy counter-attack (blocked lanes take 0 enemy damage!)
    let enemyTotalAtk = 0;
    for (let i = 0; i < 4; i++) {
      const e = state.enemySlots[i];
      if (!e) continue;
      if (shieldedLanes[i]) {
        runningBase += 1; // Jade Aegis counter-parry +1!
      } else {
        enemyTotalAtk += e.atk;
      }
    }

    const totalPlayerScore = runningBase * runningMult;
    const rawDiff = totalPlayerScore - enemyTotalAtk;

    // Convert net damage + direct molten sigils into tangible 24K gold weights tipping the scales!
    let netWeights = directBonusWeights;
    if (rawDiff > 0) {
      netWeights += Math.max(1, Math.round(rawDiff / 2.6));
    } else if (rawDiff < 0) {
      netWeights -= Math.max(1, Math.round(Math.abs(rawDiff) / 3.0));
    }
    netWeights = Math.max(-5, Math.min(5, netWeights));

    state.lastBaseDamage = runningBase;
    state.lastMultiplier = runningMult;
    state.lastComboScore = totalPlayerScore;
    state.lastNetWeights = netWeights;

    resolveState = {
      stage: "beats", // "beats" -> "weights" -> "finish"
      beats,
      beatIdx: 0,
      timer: 0.14,
      enemyTotalAtk,
      totalPlayerScore,
      netWeights,
      weightsSpawned: 0,
      weightsTotal: Math.abs(netWeights),
      toEnemy: netWeights > 0,
    };

    state.bannerText = `黄铜手铃已响！引爆连击倍率 ×${runningMult}...`;
    state.bannerTone = "gold";
    onStateChange?.();
    return true;
  }

  function openRewardDraft() {
    state.phase = "reward";
    // Clear defeated board constructs & old round cards so the 3 floating gilded reward cards take center stage (and draw calls stay low!)
    state.playerSlots = [null, null, null, null];
    state.enemySlots = [null, null, null, null];

    // Pick 3 distinct rewards (preferring unowned relics + radiant foil cards)
    const avail = REWARD_POOL.filter((r) => !(r.type === "relic" && state.relics.includes(r.relicId)));
    shuffleInPlace(avail);
    state.rewardChoices = avail.slice(0, 3);

    audio.playOutcome(true);
    vfx.spawnBurst(0, 1.1, 0, 0xffd166, 48, 3.2, 1.3);
    vfx.spawnRing(0, 0.12, 0, 0xffd166, 2.8, 0.7);

    const master = MASTERS[Math.min(state.stageIndex, MASTERS.length - 1)];
    state.bannerText = `压垮「${master.nameZh}」！三选一炼金赏赐（点卡或按1-3）`;
    state.bannerTone = "gold";

    comboBanner.set("STAGE CLEARED!", "选择一份炼金赏赐晋级下一关", "#3de8c4");
    bannerFadeTimer = 2.4;

    rebuildBoardVisuals();
    rebuildHandVisuals();
    rebuildRewardVisuals();
    onStateChange?.();
  }

  function claimReward(choiceIdx) {
    if (state.phase !== "reward") return false;
    const rew = state.rewardChoices[choiceIdx];
    if (!rew) return false;

    if (rew.type === "card") {
      const copies = rew.copies || 1;
      for (let i = 0; i < copies; i++) state.deck.push(rew.cardId);
    } else if (rew.type === "relic" && !state.relics.includes(rew.relicId)) {
      state.relics.push(rew.relicId);
    }
    state.rewardsClaimed += 1;

    audio.playComboStep(6, true, 0, 0.2);
    vfx.spawnBurst(0, 1.25, 0.25, 0xffd166, 36, 2.8, 1.2);
    clearRewardVisuals();

    // Advance to next Alchemy Master!
    startStage(state.stageIndex + 1, true);
    return true;
  }

  function finishResolution() {
    state.turnsCompleted += 1;
    resolveState = null;

    if (state.scaleBalance >= SCALE_WIN_THRESHOLD) {
      if (state.stageIndex + 1 >= MASTERS.length) {
        // GRAND ALCHEMIST VICTORY!
        state.phase = "victory";
        state.bannerText = "GRAND ALCHEMIST · 天平主宰！击败全部 3 位炼金大师！";
        state.bannerTone = "gold";
        comboBanner.set("GRAND ALCHEMIST!", "天平主宰 · 黄金盛典达成", "#ffd166");
        bannerFadeTimer = 8.0;
        audio.playOutcome(true);
        vfx.spawnBurst(0, 1.4, 0, 0xffd166, 72, 3.6, 1.35);
        vfx.spawnBurst(SCALES_POS[0], 1.6, SCALES_POS[2], 0x3de8c4, 42, 2.8, 1.2);
        rebuildHandVisuals();
        onStateChange?.();
      } else {
        openRewardDraft();
      }
      return;
    }

    if (state.scaleBalance <= -SCALE_WIN_THRESHOLD) {
      state.phase = "defeat";
      state.bannerText = "青铜天平向己方倾覆 · 点击 Reset 重燃炼金炉！";
      state.bannerTone = "warn";
      comboBanner.set("SCALES TIPPED", "天平倾覆 · 再战炼金大师", "#ff5c78");
      bannerFadeTimer = 6.0;
      audio.playOutcome(false);
      rebuildHandVisuals();
      onStateChange?.();
      return;
    }

    beginNextTurn();
  }

  // ============================================================================
  // 9. FRAME UPDATE LOOP (6DoF Card Hover, Spring Scales, Parabolic Weights, VFX)
  // ============================================================================
  function update(dt, t) {
    // 1. Update slot rune animations (show only when selecting target or occupied -> keeps draw calls minimal!)
    for (let i = 0; i < 4; i++) {
      const pf = playerSlotFrames[i];
      const occupied = Boolean(state.playerSlots[i]);
      const showHint = state.selectedHandIndex >= 0 && !occupied && state.phase === "play";
      pf.mesh.visible = showHint;
      if (showHint) {
        pf.uniforms.uTime.value = t;
        pf.uniforms.uColor.value.setHex(ALCHEMY_PALETTE.slotSelected);
        pf.uniforms.uBoost.value = 1.05 + 0.25 * Math.sin(t * 7.0);
      }
    }

    // 2. Smoothly animate hand fan cards (1.32x hover zoom + tilt toward viewer + foil time)
    for (const h of handVisuals) {
      const selected = h.index === state.selectedHandIndex;
      const active = h.hovered || selected;
      const targetScale = selected ? 1.34 : h.hovered ? 1.32 : 1.0;
      const targetY = h.basePos.y + (selected ? 0.36 : h.hovered ? 0.28 : 0);
      const targetZ = h.basePos.z - (selected ? 0.22 : h.hovered ? 0.16 : 0);
      const targetRx = h.baseRot.x + (active ? 0.22 : 0);

      const lerpK = Math.min(1, dt * 13.0);
      h.curScale += (targetScale - h.curScale) * lerpK;
      h.curPos.x += (h.basePos.x - h.curPos.x) * lerpK;
      h.curPos.y += (targetY - h.curPos.y) * lerpK;
      h.curPos.z += (targetZ - h.curPos.z) * lerpK;

      h.card.group.position.copy(h.curPos);
      h.card.group.position.y += Math.sin(t * 2.2 + h.index * 0.9) * 0.014;
      h.card.group.scale.setScalar(h.curScale);
      h.card.group.rotation.x += (targetRx - h.card.group.rotation.x) * lerpK;

      h.card.uniforms.uTime.value = t;
      h.card.uniforms.uHover.value += ((h.hovered ? 1 : 0) - h.card.uniforms.uHover.value) * lerpK;
      h.card.uniforms.uSelected.value += ((selected ? 1 : 0) - h.card.uniforms.uSelected.value) * lerpK;
    }

    // 3. Animate placed board cards, rising constructs & lunges
    for (let i = 0; i < 4; i++) {
      const sv = slotVisuals[i];
      if (sv) {
        sv.card.uniforms.uTime.value = t;
        sv.highlightBoost = Math.max(0, sv.highlightBoost - dt * 1.8);
        sv.card.uniforms.uSelected.value = sv.highlightBoost;
        if (sv.tok.pop < 1.0) {
          sv.tok.pop = Math.min(1.0, sv.tok.pop + dt * 5.2);
          // Overshoot spring pop-in
          const s = sv.tok.pop < 0.7 ? (sv.tok.pop / 0.7) * 1.15 : 1.15 - ((sv.tok.pop - 0.7) / 0.3) * 0.15;
          sv.tok.mesh.scale.setScalar(sv.tok.targetScale * s);
        }
        if (sv.lunge > 0) {
          sv.lunge = Math.max(0, sv.lunge - dt * 3.8);
          sv.tok.mesh.position.z = PLAYER_ROW_Z - 0.06 - Math.sin(sv.lunge * Math.PI) * 0.52;
          sv.tok.mesh.position.y = 0.06 + Math.sin(sv.lunge * Math.PI) * 0.24;
        }
      }
      const ev = enemyVisuals[i];
      if (ev) {
        ev.mesh.rotation.y = Math.sin(t * 1.6 + i) * 0.08;
        if (ev.lunge > 0) {
          ev.lunge = Math.max(0, ev.lunge - dt * 3.5);
          ev.mesh.position.z = ENEMY_ROW_Z + Math.sin(ev.lunge * Math.PI) * 0.42;
        }
        if (ev.flash > 0) {
          ev.flash = Math.max(0, ev.flash - dt * 4.5);
          ev.mesh.traverse((o) => {
            if (o.isMesh && o.material?.userData?.ostUniforms) {
              o.material.userData.ostUniforms.uFlash.value = ev.flash;
            }
          });
        }
      }
    }

    // 4. Animate floating 3D Reward Draft cards
    for (const r of rewardVisuals) {
      const targetS = r.hovered ? 1.42 : 1.24;
      const k = Math.min(1, dt * 11.0);
      const ns = r.card.group.scale.x + (targetS - r.card.group.scale.x) * k;
      r.card.group.scale.setScalar(ns);
      r.card.group.position.y = r.basePos.y + Math.sin(t * 2.4 + r.index * 1.4) * 0.06 + (r.hovered ? 0.14 : 0);
      r.card.uniforms.uTime.value = t;
      r.card.uniforms.uHover.value += ((r.hovered ? 1 : 0) - r.card.uniforms.uHover.value) * k;
      r.card.uniforms.uSelected.value = 0.35 + 0.25 * Math.sin(t * 3.5 + r.index);
    }

    // 5. Bell strike bounce & acoustic sway
    if (bellShake > 0) {
      bellShake = Math.max(0, bellShake - dt * 2.6);
      bellModel.rotation.z = Math.sin(bellShake * Math.PI * 6.0) * 0.18 * bellShake;
      bellModel.position.y = Math.sin(bellShake * Math.PI * 2.0) * 0.10 * bellShake;
    } else {
      bellModel.rotation.z = 0;
      bellModel.position.y = 0;
    }

    // 6. Real second-order damped harmonic spring physics for articulated Brass Scales beam_arm!
    const stiffness = 36.0;
    const damping = 5.4;
    const acc = (scalesPhys.targetAngle - scalesPhys.angle) * stiffness - scalesPhys.vel * damping;
    scalesPhys.vel += acc * dt;
    scalesPhys.angle += scalesPhys.vel * dt;
    scalesPhys.angle = Math.max(-0.56, Math.min(0.56, scalesPhys.angle));
    applyScalesPose();

    // 7. Parabolic flying 24K gold weights slamming into scale pans!
    for (let i = flyingWeights.length - 1; i >= 0; i--) {
      const fw = flyingWeights[i];
      fw.t += dt / fw.dur;
      if (fw.t >= 1.0) {
        // Landed in pan! Add instance to the articulated pan's InstancedMesh (1 draw call for all pan weights!)
        boardGroup.remove(fw.mesh);
        if (fw.toEnemy) {
          scalesPhys.rightCount = Math.min(MAX_PAN_WEIGHTS, (scalesPhys.rightCount || 0) + 1);
          setPoolCount(panRightPool, scalesPhys.rightCount);
        } else {
          scalesPhys.leftCount = Math.min(MAX_PAN_WEIGHTS, (scalesPhys.leftCount || 0) + 1);
          setPoolCount(panLeftPool, scalesPhys.leftCount);
        }

        // Apply tangible weight impulse to balance beam!
        state.scaleBalance = Math.max(
          -SCALE_WIN_THRESHOLD,
          Math.min(SCALE_WIN_THRESHOLD, state.scaleBalance + (fw.toEnemy ? 1 : -1))
        );
        state.totalWeightsTipped += 1;
        scalesPhys.vel += fw.toEnemy ? -1.45 : 1.45;
        updateScalesTargetAngle(false);

        audio.playWeightClang(fw.idx, fw.toEnemy, SCALES_POS[0], SCALES_POS[2]);
        vfx.spawnBurst(fw.tx, fw.ty + 0.15, fw.tz, fw.toEnemy ? 0xffdf70 : 0xff4d6d, 18, 1.9, 0.95);
        vfx.spawnRing(fw.tx, fw.ty + 0.05, fw.tz, fw.toEnemy ? 0xffd166 : 0xff4d6d, 0.78, 0.36);
        onStateChange?.();
        flyingWeights.splice(i, 1);
      } else {
        const u = fw.t;
        fw.mesh.position.set(
          fw.sx + (fw.tx - fw.sx) * u,
          fw.sy + (fw.ty - fw.sy) * u + Math.sin(u * Math.PI) * 1.65,
          fw.sz + (fw.tz - fw.sz) * u
        );
        fw.mesh.rotation.x = u * Math.PI * 2.5;
        fw.mesh.rotation.z = u * Math.PI * 1.5;
      }
    }

    // 8. Step-by-step Combo Resolution Choreographer
    if (resolveState) {
      resolveState.timer -= dt;
      if (resolveState.timer <= 0) {
        if (resolveState.stage === "beats") {
          if (resolveState.beatIdx < resolveState.beats.length) {
            const b = resolveState.beats[resolveState.beatIdx];
            const sv = slotVisuals[b.lane];
            if (sv) {
              sv.lunge = 1.0;
              sv.highlightBoost = 1.0;
            }
            if (enemyVisuals[b.lane]) {
              enemyVisuals[b.lane].flash = 1.0;
            }
            audio.playComboStep(resolveState.beatIdx, b.multTriggered, LANE_XS[b.lane], PLAYER_ROW_Z);
            vfx.spawnBurst(
              LANE_XS[b.lane], 0.45, PLAYER_ROW_Z,
              b.multTriggered ? 0x3de8c4 : 0xffd166,
              b.multTriggered ? 28 : 18, 2.3, 1.05
            );
            vfx.spawnRing(LANE_XS[b.lane], 0.08, PLAYER_ROW_Z, b.multTriggered ? 0xc084fc : 0xffd166, 1.35, 0.42);

            comboBanner.set(
              `${b.runningBase} × ${b.runningMult} = ${b.runningBase * b.runningMult}`,
              `${b.cardDef.nameZh} · ${b.cardDef.tagZh}`,
              b.multTriggered ? "#3de8c4" : "#ffd166"
            );
            bannerFadeTimer = 1.8;

            resolveState.beatIdx += 1;
            resolveState.timer = 0.18;
          } else {
            // All player cards exploded -> launch gold weights onto scales!
            for (let i = 0; i < 4; i++) {
              if (enemyVisuals[i]) enemyVisuals[i].lunge = 1.0;
            }
            const nw = resolveState.netWeights;
            comboBanner.set(
              nw > 0 ? `⚖ +${nw} 黄金砝码!` : nw < 0 ? `⚖ ${nw} 承压!` : "⚖ 势均力敌!",
              `我方 ${resolveState.totalPlayerScore}  vs  敌方 ${resolveState.enemyTotalAtk}`,
              nw > 0 ? "#ffd166" : nw < 0 ? "#ff5c78" : "#3de8c4"
            );
            bannerFadeTimer = 2.0;

            resolveState.stage = "weights";
            resolveState.timer = 0.10;
          }
        } else if (resolveState.stage === "weights") {
          if (resolveState.weightsSpawned < resolveState.weightsTotal) {
            const origin = new THREE.Vector3(0, 0.85, resolveState.toEnemy ? 0.35 : -0.45);
            launchWeightToScale(resolveState.toEnemy, resolveState.weightsSpawned, origin);
            resolveState.weightsSpawned += 1;
            resolveState.timer = 0.11;
          } else if (flyingWeights.length === 0) {
            resolveState.stage = "finish";
            resolveState.timer = 0.26;
          }
        } else if (resolveState.stage === "finish") {
          finishResolution();
        }
      }
    }

    // 9. Combo callout banner opacity fade
    if (bannerFadeTimer > 0) {
      bannerFadeTimer = Math.max(0, bannerFadeTimer - dt);
      comboBanner.mat.opacity = Math.min(1, bannerFadeTimer * 2.5);
    } else {
      comboBanner.mat.opacity = 0;
    }

    vfx.update(dt, t);
  }

  // ============================================================================
  // 10. IDEMPOTENT HYDRATION ACROSS app.worlds.reload()
  // ============================================================================
  function hydrateFromState() {
    if (!state.initialized) {
      startStage(0, false);
      return;
    }
    // If reload happened mid-resolution, snap resolution cleanly to play/reward
    if (state.phase === "resolving") {
      state.phase = state.scaleBalance >= SCALE_WIN_THRESHOLD ? "reward" : "play";
    }
    audio.setStageIntensity(state.stageIndex);
    syncScalesWeightsImmediate();
    rebuildBoardVisuals();
    rebuildHandVisuals();
    if (state.phase === "reward") rebuildRewardVisuals();
    onStateChange?.();
  }

  return {
    hydrateFromState,
    triggerHandSlot,
    onSlotTapped,
    smartPlayNextCard,
    recallLastCard,
    ringBell,
    claimReward,
    update,
    scalesRoot,
    beamArm,
    panLeft,
    panRight,
    bellGroup,
    getHandVisuals: () => handVisuals,
    getRewardVisuals: () => rewardVisuals,
  };
}
