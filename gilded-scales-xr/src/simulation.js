// Gilded Scales V2 Flagship — Pure Alchemical Balatro Simulation, Clockwork Arbiter & Physical Ritual Table
// Features:
// - Floating Clockwork Astrologer Mask with real-time 6DoF eye tracking (eye_left, eye_right) & counter-rotating halos
// - Articulated Brass Scales: Boss Obsidian Counterweight crushed by parabolic 24K gold ingots
// - 4-Slot Back Shelf mounting distinct 3D Relic Statuettes (3D Jokers) that leap & flash in domino Balatro combos
// - 7-Card 6DoF Parallax Foil Hand supporting true drag-to-slot, drag-to-brazier burn, double-tap & 1-7 hotkeys
// - Occult Brazier Urn (discard/burn), Crimson Blood-Amber Wager (+25% target -> draw 2 & final x2), Brass Bell settle
// - Ante 1-3 Occult Boss Blinds (incl. physical curse_chain.glb locking Slot #4) + Workshop + Endless Ante 4+
// - 100% idempotent hydrateFromState() across app.worlds.reload()

import {
  ALCHEMY_PALETTE,
  ALL_RELIC_IDS,
  BASE_DISCARDS_PER_ANTE,
  BASE_HANDS_PER_ANTE,
  BELL_POS,
  BLOOD_PACT_POS,
  BRAZIER_POS,
  COATINGS,
  LANE_XS,
  MASK_POS,
  MAX_HAND_SIZE,
  MAX_RELIC_SLOTS,
  PLAY_ROW_Z,
  RELIC_DEFS,
  RELIC_XS,
  RELIC_Y,
  RELIC_Z,
  SCALES_POS,
  SUITS,
  getAnteConfig,
} from "./config.js";
import { buildComboPlan, evaluateFormula } from "./alchemical_poker.js";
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
  // 1. FLOATING CLOCKWORK ASTROLOGER MASK (The Arbiter) — Live 6DoF Eye Tracking!
  // ============================================================================
  const maskGroup = new THREE.Group();
  maskGroup.name = "arbiter-mask-group";
  maskGroup.position.set(MASK_POS[0], MASK_POS[1], MASK_POS[2]);
  stageLogical.add(maskGroup);

  const maskModel = templates.arbiter_mask.clone(true);
  maskModel.name = "arbiter-mask-model";
  maskModel.scale.setScalar(1.02);
  maskModel.traverse((o) => {
    o.userData.noCollider = true;
    o.userData.noHighlight = true;
    if (o.isMesh && o.material) {
      o.castShadow = true;
      enhanceMaterialForOST(THREE, o.material, {
        rimColor: 0xc084fc,
        rimStrength: 0.42,
        rimPower: 2.3,
        ostMode,
        envMap,
      });
    }
  });
  maskGroup.add(maskModel);

  const eyeLeft = maskModel.getObjectByName("eye_left");
  const eyeRight = maskModel.getObjectByName("eye_right");
  const haloOuter = maskModel.getObjectByName("halo_outer");
  const haloInner = maskModel.getObjectByName("halo_inner");
  let maskAgitation = 0; // Spikes dramatically during high-mult combos & obsidian shatter!
  const eyeTargetLocal = new THREE.Vector3(0, -0.4, 3.2);

  // ============================================================================
  // 2. ARTICULATED BRASS SCALES + OBSIDIAN TARGET MONOLITH + INSTANCED GOLD INGOTS
  // ============================================================================
  const scalesRoot = templates.brass_scales.clone(true);
  scalesRoot.name = "brass-scales-instance";
  scalesRoot.position.set(SCALES_POS[0], SCALES_POS[1], SCALES_POS[2]);
  scalesRoot.rotation.y = 0.24;
  scalesRoot.traverse((o) => {
    o.userData.noCollider = true;
    o.userData.noHighlight = true;
    if (o.isMesh && o.material) {
      o.castShadow = true;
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

  // Boss Obsidian Counterweight sitting on panRight (enemy side!)
  const obsidianMonolith = templates.obsidian_target.clone(true);
  obsidianMonolith.name = "obsidian-target-monolith";
  obsidianMonolith.position.set(0, -0.86, 0);
  obsidianMonolith.scale.setScalar(0.86);
  obsidianMonolith.traverse((o) => {
    o.userData.noCollider = true;
    o.userData.noHighlight = true;
    if (o.isMesh && o.material) {
      enhanceMaterialForOST(THREE, o.material, {
        rimColor: 0xff3b5c,
        rimStrength: 0.45,
        rimPower: 2.2,
        ostMode,
        envMap,
      });
    }
  });
  if (panRight) panRight.add(obsidianMonolith);

  // Instanced 24K Gold Ingots on panLeft (player side — 1 Draw Call!)
  let weightGeo = null;
  let weightMat = null;
  templates.gold_weight.updateMatrixWorld(true);
  templates.gold_weight.traverse((o) => {
    if (o.isMesh && !weightGeo) {
      weightGeo = o.geometry;
      weightMat = o.material.clone();
      enhanceMaterialForOST(THREE, weightMat, {
        rimColor: 0xffe885,
        rimStrength: 0.50,
        rimPower: 2.2,
        ostMode,
        envMap,
      });
    }
  });

  const MAX_PAN_INGOTS = 12;
  const _wm = new THREE.Matrix4();
  const _wq = new THREE.Quaternion();
  const _ws = new THREE.Vector3();
  const _wUp = new THREE.Vector3(0, 1, 0);

  let panLeftPool = null;
  if (panLeft && weightGeo) {
    panLeftPool = new THREE.InstancedMesh(weightGeo, weightMat, MAX_PAN_INGOTS);
    panLeftPool.name = "pan-left-gold-ingots";
    panLeftPool.frustumCulled = false;
    panLeftPool.userData.noCollider = true;
    panLeftPool.userData.noHighlight = true;
    panLeftPool.count = 0;
    panLeft.add(panLeftPool);
  }

  function updatePanIngots(count) {
    if (!panLeftPool) return;
    const clamped = Math.max(0, Math.min(MAX_PAN_INGOTS, count));
    panLeftPool.count = clamped;
    const ring = [
      [0.0, 0.0], [-0.15, 0.08], [0.15, 0.08],
      [-0.14, -0.11], [0.14, -0.11], [0.0, 0.17], [0.0, -0.17],
    ];
    for (let i = 0; i < clamped; i++) {
      const layer = Math.floor(i / ring.length);
      const [ox, oz] = ring[i % ring.length];
      const sc = i === clamped - 1 && state.roundScore >= state.targetScore ? 1.55 : 1.15;
      _wq.setFromAxisAngle(_wUp, i * 0.85);
      _ws.set(sc, sc, sc);
      _wm.compose(new THREE.Vector3(ox, -0.86 + layer * 0.25, oz), _wq, _ws);
      panLeftPool.setMatrixAt(i, _wm);
    }
    panLeftPool.instanceMatrix.needsUpdate = true;
  }

  // Scales spring-damper physics:
  //   angle < 0 -> panRight (Obsidian Monolith) sinks (player needs more score!)
  //   angle > 0 -> panLeft (Player 24K Gold Ingots) slams down & crushes the target!
  const scalesPhys = { angle: -0.40, vel: 0, targetAngle: -0.40 };

  const scaleBadge = createFloatingBadge(THREE, 1.36, 0.34);
  scaleBadge.mesh.name = "scales-target-badge";
  scaleBadge.mesh.position.set(SCALES_POS[0], 3.30, SCALES_POS[2]);
  stageLogical.add(scaleBadge.mesh);

  function updateScalesTarget(snap = false) {
    const ratio = state.targetScore > 0 ? state.roundScore / state.targetScore : 0;
    if (state.obsidianShattered || ratio >= 1.0) {
      scalesPhys.targetAngle = 0.44;
    } else {
      scalesPhys.targetAngle = -0.40 + Math.min(0.95, ratio) * 0.46;
    }
    if (snap) {
      scalesPhys.angle = scalesPhys.targetAngle;
      scalesPhys.vel = 0;
      applyScalesPose();
    }
    obsidianMonolith.visible = !state.obsidianShattered;
    const obsScale = 0.86 * (1.0 + Math.min(0.45, Math.max(0, (state.targetScore / getAnteConfig(state.ante).targetScore) - 1.0) * 0.7));
    obsidianMonolith.scale.setScalar(obsScale);

    const col = state.roundScore >= state.targetScore ? "#ffd166" : "#ff5c78";
    scaleBadge.update(`⚖ ${state.roundScore} / ${state.targetScore}`, col, "#ffffff");
  }

  function applyScalesPose() {
    if (beamArm) beamArm.rotation.z = scalesPhys.angle;
    if (panLeft) panLeft.rotation.z = -scalesPhys.angle;
    if (panRight) panRight.rotation.z = -scalesPhys.angle;
  }

  // ============================================================================
  // 3. RIGHT-SIDE RITUAL OBJECTS: OCCULT BRAZIER, CRIMSON BLOOD AMBER, BRASS BELL
  // ============================================================================
  // A) Occult Discard Brazier Urn (Back-Right)
  const brazierGroup = new THREE.Group();
  brazierGroup.name = "brazier-urn-group";
  brazierGroup.position.set(BRAZIER_POS[0], BRAZIER_POS[1], BRAZIER_POS[2]);
  stageLogical.add(brazierGroup);

  const brazierModel = templates.brazier_urn.clone(true);
  brazierModel.scale.setScalar(0.92);
  brazierModel.traverse((o) => {
    o.userData.noCollider = true;
    o.userData.noHighlight = true;
    if (o.isMesh && o.material) {
      o.castShadow = true;
      enhanceMaterialForOST(THREE, o.material, { rimColor: 0x9b5cff, rimStrength: 0.44, ostMode, envMap });
    }
  });
  brazierGroup.add(brazierModel);

  const brazierHit = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.42, 0.85, 12), new THREE.MeshBasicMaterial({ visible: false }));
  brazierHit.name = "brazier-urn-hit";
  brazierHit.position.y = 0.58;
  brazierGroup.add(brazierHit);

  const brazierBadge = createFloatingBadge(THREE, 0.96, 0.28);
  brazierBadge.mesh.position.set(BRAZIER_POS[0], 1.44, BRAZIER_POS[2]);
  stageLogical.add(brazierBadge.mesh);

  ctx.add(brazierHit, { near: true, far: true, precise: true, highlight: false }).on("tap", () => {
    audio.ensure();
    burnSelectedCard();
  });

  // B) Crimson Blood-Amber Wager Gem (Mid-Right)
  const pactGroup = new THREE.Group();
  pactGroup.name = "blood-amber-group";
  pactGroup.position.set(BLOOD_PACT_POS[0], BLOOD_PACT_POS[1], BLOOD_PACT_POS[2]);
  stageLogical.add(pactGroup);

  const pactModel = templates.blood_amber.clone(true);
  pactModel.scale.setScalar(1.06);
  pactModel.traverse((o) => {
    o.userData.noCollider = true;
    o.userData.noHighlight = true;
    if (o.isMesh && o.material) {
      o.castShadow = true;
      enhanceMaterialForOST(THREE, o.material, { rimColor: 0xff3b5c, rimStrength: 0.52, ostMode, envMap });
    }
  });
  pactGroup.add(pactModel);

  const pactHit = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.30, 0.72, 10), new THREE.MeshBasicMaterial({ visible: false }));
  pactHit.name = "blood-amber-hit";
  pactHit.position.y = 0.38;
  pactGroup.add(pactHit);

  const pactBadge = createFloatingBadge(THREE, 0.92, 0.26);
  pactBadge.mesh.position.set(BLOOD_PACT_POS[0] - 0.34, 0.96, BLOOD_PACT_POS[2]);
  stageLogical.add(pactBadge.mesh);

  ctx.add(pactHit, { near: true, far: true, precise: true, highlight: false }).on("tap", () => {
    audio.ensure();
    triggerBloodPact();
  });

  // C) Settlement Brass Hand Bell (Front-Right)
  const bellGroup = new THREE.Group();
  bellGroup.name = "alchemy-bell-group";
  bellGroup.position.set(BELL_POS[0], BELL_POS[1], BELL_POS[2]);
  stageLogical.add(bellGroup);

  const bellModel = templates.alchemy_bell.clone(true);
  bellModel.scale.setScalar(0.95);
  bellModel.traverse((o) => {
    o.userData.noCollider = true;
    o.userData.noHighlight = true;
    if (o.isMesh && o.material) {
      o.castShadow = true;
      enhanceMaterialForOST(THREE, o.material, { rimColor: 0xffd166, rimStrength: 0.44, ostMode, envMap });
    }
  });
  bellGroup.add(bellModel);

  const bellHit = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.40, 1.02, 12), new THREE.MeshBasicMaterial({ visible: false }));
  bellHit.name = "alchemy-bell-hit";
  bellHit.position.y = 0.52;
  bellGroup.add(bellHit);

  const bellBadge = createFloatingBadge(THREE, 0.92, 0.28);
  bellBadge.mesh.position.set(BELL_POS[0] + 0.16, 1.54, BELL_POS[2]);
  bellBadge.update("🔔 敲铃结算", "#ffd166", "#fff2b2");
  stageLogical.add(bellBadge.mesh);

  let bellShake = 0;
  ctx.add(bellHit, { near: true, far: true, precise: true, highlight: false }).on("tap", () => {
    audio.ensure();
    ringBell();
  });

  // Floating Balatro Formula & Multiplier Callout Banner
  const comboBanner = createComboBanner(THREE);
  comboBanner.mesh.position.set(0, 1.56, -0.35);
  stageLogical.add(comboBanner.mesh);
  let bannerFadeTimer = 0;

  // ============================================================================
  // 4. CENTRAL 4 PLAY SLOTS + ANTE 2 PHYSICAL CURSE CHAIN LOCK
  // ============================================================================
  const playSlotFrames = [];
  for (let i = 0; i < 4; i++) {
    const lx = LANE_XS[i];
    const frame = createSlotRuneFrame(THREE, 0.78, 1.04, ALCHEMY_PALETTE.emerald, ostMode);
    frame.mesh.position.set(lx, 0.032, PLAY_ROW_Z);
    frame.mesh.visible = false;
    stageLogical.add(frame.mesh);
    playSlotFrames.push(frame);

    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.26, 1.02), new THREE.MeshBasicMaterial({ visible: false }));
    hit.name = `play-slot-${i}`;
    hit.position.set(lx, 0.14, PLAY_ROW_Z);
    stageLogical.add(hit);
    ctx.add(hit, { near: true, far: true, highlight: false }).on("tap", () => {
      audio.ensure();
      onPlaySlotTapped(i);
    });
  }

  const curseChainMesh = templates.curse_chain.clone(true);
  curseChainMesh.name = "boss-curse-chain";
  curseChainMesh.position.set(LANE_XS[3], 0.04, PLAY_ROW_Z);
  curseChainMesh.scale.setScalar(0.96);
  curseChainMesh.visible = false;
  curseChainMesh.traverse((o) => {
    o.userData.noCollider = true;
    o.userData.noHighlight = true;
    if (o.isMesh && o.material) {
      enhanceMaterialForOST(THREE, o.material, { rimColor: 0xff3b5c, rimStrength: 0.50, ostMode, envMap });
    }
  });
  stageLogical.add(curseChainMesh);

  // ============================================================================
  // 5. DYNAMIC GROUPS (4 Back-Shelf 3D Relics, Hand Cards, Board Cards, Workshop, Flying Projectiles)
  // ============================================================================
  const relicShelfGroup = new THREE.Group();
  relicShelfGroup.name = "relic-shelf-group";
  stageLogical.add(relicShelfGroup);

  const handGroup = new THREE.Group();
  handGroup.name = "hand-card-rack";
  stageLogical.add(handGroup);

  const boardGroup = new THREE.Group();
  boardGroup.name = "board-cards-group";
  stageLogical.add(boardGroup);

  const workshopGroup = new THREE.Group();
  workshopGroup.name = "workshop-offers-group";
  stageLogical.add(workshopGroup);

  let relicVisuals = []; // { slot, relicId, group, jump, spin, flash }
  let handVisuals = []; // { index, uid, card, cardMesh, it, hovered, dragging, basePos, baseRot, curPos, curScale }
  const slotVisuals = [null, null, null, null];
  let workshopVisuals = [];
  const flyingProjectiles = []; // Gold ingots & blood amber arcs
  let resolveState = null;

  // ============================================================================
  // 6. DECK, HAND & ANTE LIFECYCLE
  // ============================================================================
  function refillDrawPile() {
    if (state.drawPile.length === 0 && state.discardPile.length > 0) {
      state.drawPile = shuffleInPlace([...state.discardPile]);
      state.discardPile = [];
    }
  }

  function drawCards(count) {
    for (let i = 0; i < count; i++) {
      if (state.hand.length >= MAX_HAND_SIZE) break;
      refillDrawPile();
      if (state.drawPile.length === 0) break;
      state.hand.push(state.drawPile.pop());
    }
    // Keep hand gently sorted by suit then rank for effortless Balatro flush/straight sight-reading!
    const suitOrder = { sulfur: 0, mercury: 1, salt: 2, aurum: 3 };
    state.hand.sort((a, b) => suitOrder[a.suit] - suitOrder[b.suit] || b.rank - a.rank);
  }

  function startAnte(anteNum) {
    const cfg = getAnteConfig(anteNum);
    state.ante = anteNum;
    state.phase = "play";
    state.targetScore = cfg.targetScore;
    state.roundScore = 0;
    state.handsLeft = BASE_HANDS_PER_ANTE;
    state.discardsLeft = BASE_DISCARDS_PER_ANTE;
    state.bloodPactAvailable = true;
    state.bloodPactActiveThisHand = false;
    state.lockedSlot = cfg.lockedSlot;
    state.obsidianShattered = false;
    state.goldIngotsOnPan = 0;
    state.playSlots = [null, null, null, null];
    state.hand = [];
    state.discardPile = [];
    state.selectedHandIndex = -1;
    state.workshopOffers = [];
    state.workshopClaimed = false;
    resolveState = null;

    // Fresh shuffled draw pile from masterDeck (preserving forged coatings & burned removals!)
    state.drawPile = shuffleInPlace(state.masterDeck.map((c) => ({ ...c })));
    drawCards(MAX_HAND_SIZE);

    state.bannerText = `${cfg.nameZh} · ${cfg.curseDesc}`;
    state.bannerTone = cfg.lockedSlot >= 0 ? "warn" : "gold";

    curseChainMesh.visible = state.lockedSlot >= 0;
    rebuildRelicShelf();
    rebuildBoardVisuals();
    rebuildHandVisuals();
    rebuildWorkshopVisuals();
    updatePanIngots(0);
    updateScalesTarget(true);
    updateRightBadges();
    updateLiveFormulaPreview();

    // Dramatic obsidian monolith drop impact
    vfx.spawnRing(SCALES_POS[0] + 0.8, 0.9, SCALES_POS[2], 0xff3b5c, 1.5, 0.55);
    audio.playWeightClang(true);
    onStateChange?.();
  }

  function updateRightBadges() {
    brazierBadge.update(`🔥 焚牌 ×${state.discardsLeft}`, state.discardsLeft > 0 ? "#b87cff" : "#6c7280", "#ffffff");
    pactBadge.update(
      state.bloodPactActiveThisHand ? "🩸 ×2 已燃!" : state.bloodPactAvailable ? "🩸 血珀豪赌" : "🩸 已典当",
      state.bloodPactActiveThisHand || state.bloodPactAvailable ? "#ff4d6d" : "#6c7280",
      "#ffffff"
    );
  }

  function updateLiveFormulaPreview() {
    if (state.phase !== "play") return;
    const played = [];
    for (let i = 0; i < 4; i++) {
      if (state.playSlots[i]) played.push({ lane: i, card: state.playSlots[i] });
    }
    if (played.length === 0) {
      comboBanner.mat.opacity = 0;
      return;
    }
    const preview = buildComboPlan(played, state, false);
    comboBanner.set(
      `${preview.formula.nameZh} · ≈ ${preview.totalScore}`,
      `${preview.finalChips} 分 × ${preview.finalMult} 倍${state.bloodPactActiveThisHand ? " (含血珀×2)" : ""}`,
      preview.formula.accent
    );
    comboBanner.mat.opacity = 0.95;
    bannerFadeTimer = 0;
  }

  // ============================================================================
  // 7. REBUILD 3D RELIC SHELF, BOARD SLOTS, 7-CARD DRAGGABLE HAND & WORKSHOP
  // ============================================================================
  function clearGroup(g) {
    while (g.children.length > 0) g.remove(g.children[0]);
  }

  function rebuildRelicShelf() {
    clearGroup(relicShelfGroup);
    relicVisuals = [];
    for (let i = 0; i < Math.min(MAX_RELIC_SLOTS, state.relics.length); i++) {
      const rid = state.relics[i];
      const def = RELIC_DEFS[rid];
      if (!def || !templates[def.glbKey]) continue;

      const wrap = new THREE.Group();
      wrap.name = `relic-statue-${i}-${rid}`;
      wrap.position.set(RELIC_XS[i], RELIC_Y, RELIC_Z);

      const m = templates[def.glbKey].clone(true);
      m.scale.setScalar(0.92);
      m.traverse((o) => {
        o.userData.noCollider = true;
        o.userData.noHighlight = true;
        if (o.isMesh && o.material) {
          o.castShadow = true;
          enhanceMaterialForOST(THREE, o.material, {
            rimColor: def.hex,
            rimStrength: 0.45,
            rimPower: 2.3,
            ostMode,
            envMap,
          });
        }
      });
      wrap.add(m);
      relicShelfGroup.add(wrap);
      relicVisuals.push({ slot: i, relicId: rid, group: wrap, model: m, jump: 0, spin: 0 });
    }
  }

  function rebuildBoardVisuals() {
    clearGroup(boardGroup);
    for (let i = 0; i < 4; i++) {
      slotVisuals[i] = null;
      const card = state.playSlots[i];
      if (!card) continue;
      const cm = cardFactory.createAlchemicalCardMesh(card, {
        name: `played-card-${i}`,
        scale: 0.94,
        flat: true,
      });
      cm.group.position.set(LANE_XS[i], 0.042, PLAY_ROW_Z);
      cm.group.rotation.set(-Math.PI * 0.5, 0, 0);
      cm.group.traverse((o) => {
        o.userData.noCollider = true;
        o.userData.noHighlight = true;
      });
      boardGroup.add(cm.group);
      slotVisuals[i] = { lane: i, card, cardMesh: cm, pop: 0 };
    }
    curseChainMesh.visible = state.lockedSlot >= 0;
  }

  function disposeInteractableList(list) {
    for (const item of list) {
      if (item.it && ctx.app?.im?.remove) {
        try { ctx.app.im.remove(item.it); } catch (_) {}
      }
    }
  }

  function findDropZoneForLogicalPos(lx, lz) {
    // Check if dropped over Occult Brazier Urn (Back-Right)
    if (Math.hypot(lx - BRAZIER_POS[0], lz - BRAZIER_POS[2]) < 0.85) {
      return { type: "brazier" };
    }
    // Check nearest unlocked empty Play Slot
    let bestLane = -1;
    let bestD = 0.82;
    for (let i = 0; i < 4; i++) {
      if (i === state.lockedSlot || state.playSlots[i]) continue;
      const d = Math.hypot(lx - LANE_XS[i], lz - PLAY_ROW_Z);
      if (d < bestD) {
        bestD = d;
        bestLane = i;
      }
    }
    if (bestLane >= 0) return { type: "slot", lane: bestLane };
    return null;
  }

  const _tmpVec = new THREE.Vector3();

  function rebuildHandVisuals() {
    disposeInteractableList(handVisuals);
    clearGroup(handGroup);
    handVisuals = [];

    if (state.phase === "workshop" || state.phase === "victory" || state.phase === "defeat") return;

    const n = state.hand.length;
    for (let i = 0; i < n; i++) {
      const card = state.hand[i];
      const frac = n <= 1 ? 0 : (i / (n - 1)) * 2 - 1;
      const spacing = n <= 5 ? 0.72 : 0.62;
      const basePos = new THREE.Vector3(
        frac * ((n - 1) * spacing * 0.5),
        0.54 - Math.abs(frac) * 0.04,
        1.82 + Math.abs(frac) * 0.10
      );
      const baseRot = new THREE.Euler(-0.34, -frac * 0.14, -frac * 0.04);

      const cm = cardFactory.createAlchemicalCardMesh(card, {
        name: `hand-card-${i}`,
        scale: 0.90,
        flat: false,
      });
      cm.group.position.copy(basePos);
      cm.group.rotation.copy(baseRot);
      handGroup.add(cm.group);

      // True 6DoF draggable card supporting direct hand pinch-drag to slot/brazier AND crisp tap/double-tap!
      const it = ctx.add(cm.group, {
        near: true,
        far: true,
        draggable: true,
        precise: true,
        highlight: true,
      });

      const rec = {
        index: i,
        uid: card.uid,
        card,
        cardMesh: cm,
        it,
        hovered: false,
        dragging: false,
        basePos,
        baseRot,
        curPos: basePos.clone(),
        curScale: 0.90,
      };

      it.on("hoverenter", () => {
        rec.hovered = true;
        eyeTargetLocal.copy(rec.curPos);
      });
      it.on("hoverexit", () => {
        rec.hovered = false;
      });
      it.on("dragstart", () => {
        audio.ensure();
        rec.dragging = true;
        state.selectedHandIndex = i;
        audio.playCardFlick(i);
      });
      it.on("drag", () => {
        // Keep Arbiter's eyes locked onto dragged card!
        eyeTargetLocal.copy(cm.group.position);
      });
      it.on("dragend", () => {
        rec.dragging = false;
        const p = cm.group.position;
        const zone = findDropZoneForLogicalPos(p.x, p.z);
        if (zone?.type === "brazier") {
          burnHandIndex(i);
        } else if (zone?.type === "slot") {
          playHandCardToSlot(i, zone.lane);
        } else if (p.z < 1.15) {
          // Dropped forward onto table -> auto-slot into first unlocked empty slot!
          const open = findFirstOpenSlot();
          if (open >= 0) playHandCardToSlot(i, open);
        }
      });
      it.on("tap", () => {
        audio.ensure();
        triggerHandCard(i);
      });

      handVisuals.push(rec);
    }
  }

  function rebuildWorkshopVisuals() {
    disposeInteractableList(workshopVisuals);
    clearGroup(workshopGroup);
    workshopVisuals = [];

    if (state.phase !== "workshop" || !state.workshopOffers.length) return;

    const xs = [-1.25, 0.0, 1.25];
    state.workshopOffers.forEach((offer, idx) => {
      const basePos = new THREE.Vector3(xs[idx], 0.92, 0.15);
      const cm = cardFactory.createWorkshopCardMesh(offer, {
        name: `workshop-offer-${idx}`,
        scale: 1.06,
      });
      cm.group.position.copy(basePos);
      cm.group.rotation.set(-0.22, (1 - idx) * 0.14, 0);
      workshopGroup.add(cm.group);

      const it = ctx.add(cm.group, { near: true, far: true, precise: true, highlight: true });
      const rec = { index: idx, offer, cardMesh: cm, it, hovered: false, basePos };
      it.on("hoverenter", () => {
        rec.hovered = true;
        eyeTargetLocal.copy(basePos);
      });
      it.on("hoverexit", () => { rec.hovered = false; });
      it.on("tap", () => {
        audio.ensure();
        claimWorkshopOffer(idx);
      });
      workshopVisuals.push(rec);
    });
  }

  // ============================================================================
  // 8. PLAYER ACTIONS (Play, Recall, Burn in Brazier, Blood Pact, Smart Auto)
  // ============================================================================
  function findFirstOpenSlot() {
    for (let i = 0; i < 4; i++) {
      if (i !== state.lockedSlot && !state.playSlots[i]) return i;
    }
    return -1;
  }

  function playHandCardToSlot(handIndex, laneIdx) {
    if (state.phase !== "play") return false;
    if (handIndex < 0 || handIndex >= state.hand.length) return false;
    if (laneIdx < 0 || laneIdx > 3) return false;
    if (laneIdx === state.lockedSlot) {
      state.bannerText = "玄铁锁链封死了第 4 槽！仅可布置前 3 槽阵式！";
      state.bannerTone = "warn";
      audio.playWarn();
      onStateChange?.();
      return false;
    }
    if (state.playSlots[laneIdx]) return false;

    const [card] = state.hand.splice(handIndex, 1);
    state.playSlots[laneIdx] = card;
    state.selectedHandIndex = -1;

    const suit = SUITS[card.suit];
    audio.playCardSlam();
    vfx.spawnBurst(LANE_XS[laneIdx], 0.22, PLAY_ROW_Z, suit.hex, 18, 2.0, 0.95);
    vfx.spawnRing(LANE_XS[laneIdx], 0.06, PLAY_ROW_Z, suit.hex, 1.05, 0.36);

    rebuildBoardVisuals();
    rebuildHandVisuals();
    updateLiveFormulaPreview();

    const played = state.playSlots.filter(Boolean);
    const f = evaluateFormula(played);
    state.bannerText = `已布阵「${f.nameZh}」(${played.length}张) · 点黄铜手铃[Space]破标！`;
    state.bannerTone = "emerald";
    onStateChange?.();
    return true;
  }

  function triggerHandCard(handIndex) {
    if (state.phase === "workshop") {
      claimWorkshopOffer(handIndex);
      return;
    }
    if (state.phase !== "play") return;
    if (handIndex < 0 || handIndex >= state.hand.length) return;

    if (state.selectedHandIndex === handIndex) {
      const open = findFirstOpenSlot();
      if (open >= 0) {
        playHandCardToSlot(handIndex, open);
      } else {
        state.bannerText = "阵位已满！拍响右侧黄铜手铃 [Space] 引爆连击！";
        state.bannerTone = "gold";
        audio.playWarn();
        onStateChange?.();
      }
      return;
    }

    state.selectedHandIndex = handIndex;
    const c = state.hand[handIndex];
    const suit = SUITS[c.suit];
    state.bannerText = `已选 ${suit.symbol}${suit.nameZh} ${c.rank} · 再点入阵 / 点火盆焚烧换牌`;
    state.bannerTone = "gold";
    audio.playCardFlick(handIndex);
    onStateChange?.();
  }

  function onPlaySlotTapped(laneIdx) {
    if (state.phase !== "play") return;
    if (laneIdx === state.lockedSlot) {
      state.bannerText = "玄铁诅咒锁链封死了第 4 槽！";
      state.bannerTone = "warn";
      audio.playWarn();
      onStateChange?.();
      return;
    }
    if (state.selectedHandIndex >= 0 && !state.playSlots[laneIdx]) {
      playHandCardToSlot(state.selectedHandIndex, laneIdx);
      return;
    }
    if (state.playSlots[laneIdx] && state.hand.length < MAX_HAND_SIZE) {
      const card = state.playSlots[laneIdx];
      state.playSlots[laneIdx] = null;
      state.hand.push(card);
      audio.playCardFlick(1);
      rebuildBoardVisuals();
      rebuildHandVisuals();
      updateLiveFormulaPreview();
      state.bannerText = "已撤回桌面卡牌至手牌";
      state.bannerTone = "gold";
      onStateChange?.();
      return;
    }
    if (!state.playSlots[laneIdx] && state.hand.length > 0) {
      playHandCardToSlot(0, laneIdx);
    }
  }

  function recallAllSlots() {
    if (state.phase !== "play") return false;
    let moved = false;
    for (let i = 0; i < 4; i++) {
      if (state.playSlots[i]) {
        state.hand.push(state.playSlots[i]);
        state.playSlots[i] = null;
        moved = true;
      }
    }
    if (moved) {
      audio.playCardFlick(0);
      rebuildBoardVisuals();
      rebuildHandVisuals();
      updateLiveFormulaPreview();
      state.bannerText = "已收回全部入阵牌";
      state.bannerTone = "gold";
      onStateChange?.();
    }
    return moved;
  }

  function burnHandIndex(handIndex) {
    if (state.phase !== "play") return false;
    if (state.discardsLeft <= 0) {
      state.bannerText = "本关幽火弃牌次数已耗尽！";
      state.bannerTone = "warn";
      audio.playWarn();
      onStateChange?.();
      return false;
    }
    if (handIndex < 0 || handIndex >= state.hand.length) return false;

    const [burned] = state.hand.splice(handIndex, 1);
    state.discardPile.push(burned);
    state.discardsLeft--;
    state.totalBurned++;
    state.selectedHandIndex = -1;
    drawCards(1);

    audio.playBrazierBurn();
    vfx.spawnBurst(BRAZIER_POS[0], 0.78, BRAZIER_POS[2], 0x9b5cff, 28, 2.4, 1.15, 1.2);
    vfx.spawnBurst(BRAZIER_POS[0], 0.85, BRAZIER_POS[2], 0x22e8ff, 14, 2.0, 0.9, 0.8);
    vfx.spawnRing(BRAZIER_POS[0], 0.68, BRAZIER_POS[2], 0x9b5cff, 1.25, 0.45);
    maskAgitation = Math.max(maskAgitation, 0.45);

    rebuildHandVisuals();
    updateRightBadges();
    state.bannerText = `幽火焚牌换新成功！（累计焚烧 ${state.totalBurned} 张）`;
    state.bannerTone = "violet";
    onStateChange?.();
    return true;
  }

  function burnSelectedCard() {
    if (state.phase !== "play") return false;
    const idx = state.selectedHandIndex >= 0 ? state.selectedHandIndex : state.hand.length - 1;
    return burnHandIndex(idx);
  }

  function triggerBloodPact() {
    if (state.phase !== "play") return false;
    if (!state.bloodPactAvailable || state.bloodPactActiveThisHand) {
      state.bannerText = state.bloodPactActiveThisHand ? "猩红血珀 ×2 豪赌已点燃！" : "本关血珀典当已使用！";
      state.bannerTone = "warn";
      audio.playWarn();
      onStateChange?.();
      return false;
    }

    state.bloodPactAvailable = false;
    state.bloodPactActiveThisHand = true;
    state.bloodPactsUsed++;
    // Raise obsidian target by +25% in exchange for +2 draw & final x2 multiplier!
    state.targetScore = Math.round((state.targetScore * 1.25) / 10) * 10;
    drawCards(2);

    audio.playBloodPact();
    vfx.spawnBurst(BLOOD_PACT_POS[0], 0.55, BLOOD_PACT_POS[2], 0xff2848, 30, 2.5, 1.1);
    vfx.spawnRing(BLOOD_PACT_POS[0], 0.14, BLOOD_PACT_POS[2], 0xff2848, 1.5, 0.52);

    // Launch crimson blood-amber orb arcing into the Obsidian Target Pan!
    const gemOrb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.16, 0),
      new THREE.MeshBasicMaterial({ color: 0xff2442 })
    );
    gemOrb.userData.noCollider = true;
    gemOrb.userData.noHighlight = true;
    stageLogical.add(gemOrb);
    flyingProjectiles.push({
      mesh: gemOrb,
      sx: BLOOD_PACT_POS[0], sy: 0.62, sz: BLOOD_PACT_POS[2],
      tx: SCALES_POS[0] + 0.80, ty: 1.22, tz: SCALES_POS[2] + 0.18,
      t: 0, dur: 0.48, kind: "blood",
    });

    maskAgitation = 0.85;
    rebuildHandVisuals();
    updateScalesTarget(false);
    updateRightBadges();
    updateLiveFormulaPreview();

    state.bannerText = `🩸 血珀豪赌！目标升至 ${state.targetScore}，补抽2牌且本手最终 ×2！`;
    state.bannerTone = "warn";
    onStateChange?.();
    return true;
  }

  /**
   * Smart Balatro Best-Hand Assistant: finds the highest-scoring legal 1–4 card combo in hand and slots it!
   */
  function smartPlayBestHand() {
    if (state.phase !== "play") return false;
    recallAllSlots();
    const maxSlots = state.lockedSlot >= 0 ? 3 : 4;
    const avail = state.hand;
    if (avail.length === 0) return false;

    let bestSubset = [0];
    let bestScore = -1;

    const n = avail.length;
    const pickLimit = Math.min(maxSlots, n);

    function search(start, picked) {
      if (picked.length > 0) {
        const fakePlayed = picked.map((idx, k) => ({ lane: k, card: avail[idx] }));
        const plan = buildComboPlan(fakePlayed, state, false);
        if (plan.totalScore > bestScore) {
          bestScore = plan.totalScore;
          bestSubset = [...picked];
        }
      }
      if (picked.length >= pickLimit) return;
      for (let i = start; i < n; i++) {
        picked.push(i);
        search(i + 1, picked);
        picked.pop();
      }
    }
    search(0, []);

    // Place chosen cards by UID so index shifts never mis-pick
    const uids = bestSubset.map((idx) => avail[idx].uid);
    for (const uid of uids) {
      const hIdx = state.hand.findIndex((c) => c.uid === uid);
      const open = findFirstOpenSlot();
      if (hIdx >= 0 && open >= 0) {
        playHandCardToSlot(hIdx, open);
      }
    }
    return true;
  }

  // ============================================================================
  // 9. RING BRASS BELL — DOMINO BALATRO COMBO RESOLUTION & OBSIDIAN SHATTER!
  // ============================================================================
  function launchGoldIngot(startX, startZ, heavy = false) {
    if (!weightGeo) return;
    const m = new THREE.Mesh(weightGeo, weightMat);
    m.scale.setScalar(heavy ? 1.55 : 1.15);
    m.userData.noCollider = true;
    m.userData.noHighlight = true;
    stageLogical.add(m);
    flyingProjectiles.push({
      mesh: m,
      sx: startX, sy: 0.42, sz: startZ,
      tx: SCALES_POS[0] - 0.78, ty: 1.28, tz: SCALES_POS[2] - 0.18,
      t: 0, dur: 0.24, kind: heavy ? "heavy_gold" : "gold",
    });
  }

  function ringBell() {
    if (state.phase !== "play") return false;
    const played = [];
    for (let i = 0; i < 4; i++) {
      if (state.playSlots[i]) played.push({ lane: i, card: state.playSlots[i] });
    }
    if (played.length === 0) {
      // Friendly assist: auto-pick best hand if bell rung with empty altar? Better: warn clearly!
      state.bannerText = "请先放至少 1 张炼金牌入阵，再敲响黄铜手铃！";
      state.bannerTone = "warn";
      audio.playWarn();
      onStateChange?.();
      return false;
    }

    bellShake = 1.0;
    audio.playBellRing();
    vfx.spawnRing(BELL_POS[0], 0.14, BELL_POS[2], 0xffd166, 2.1, 0.55);
    vfx.spawnBurst(BELL_POS[0], 0.85, BELL_POS[2], 0xffdf70, 26, 2.3, 1.05);

    const plan = buildComboPlan(played, state, true);
    state.phase = "resolving";
    state.selectedHandIndex = -1;
    state.handsLeft = Math.max(0, state.handsLeft - 1);

    resolveState = {
      plan,
      beatIdx: 0,
      timer: 0.12,
      doneDelay: 0.72,
      finished: false,
      pitchStep: 0,
    };

    onStateChange?.();
    return true;
  }

  function finishResolution(plan) {
    state.lastComboScore = plan.totalScore;
    state.lastFormulaName = plan.formula.nameZh;
    state.lastFinalChips = plan.finalChips;
    state.lastFinalMult = plan.finalMult;
    state.roundScore += plan.totalScore;
    state.totalRunScore += plan.totalScore;
    if (plan.totalScore > state.bestHandScore) state.bestHandScore = plan.totalScore;
    state.bloodPactActiveThisHand = false;

    // Remove shattered glass cards permanently from masterDeck & discard intact cards
    for (let i = 0; i < 4; i++) {
      const c = state.playSlots[i];
      if (!c) continue;
      if (plan.shatteredUids.includes(c.uid)) {
        state.shatteredCount++;
        state.masterDeck = state.masterDeck.filter((m) => m.uid !== c.uid);
      } else {
        state.discardPile.push(c);
      }
      state.playSlots[i] = null;
    }

    // Launch tiered 24K gold ingots proportional to score into Player Pan!
    const ingotsToLaunch = plan.totalScore >= 1000 ? 4 : plan.totalScore >= 300 ? 3 : 2;
    for (let k = 0; k < ingotsToLaunch; k++) {
      launchGoldIngot(LANE_XS[k % 4], PLAY_ROW_Z, plan.totalScore >= 1000 && k === ingotsToLaunch - 1);
    }

    const wonAnte = state.roundScore >= state.targetScore;
    if (wonAnte) {
      state.obsidianShattered = true;
      state.goldCoins += 4 + state.handsLeft * 2;
      maskAgitation = 1.4;
      audio.playObsidianBreak();
      vfx.spawnBurst(SCALES_POS[0] + 0.80, 1.35, SCALES_POS[2] + 0.18, 0xff3b5c, 28, 3.0, 1.25);
      vfx.spawnBurst(SCALES_POS[0] + 0.80, 1.45, SCALES_POS[2] + 0.18, 0xffdf70, 36, 3.2, 1.35);
      vfx.spawnRing(SCALES_POS[0], 1.25, SCALES_POS[2], 0xffd166, 2.8, 0.75);

      comboBanner.set(
        `⚖ 镇秤破标! +${plan.totalScore}`,
        `${plan.formula.nameZh} · 黑曜大秤砣当场爆裂!`,
        "#ffe066"
      );
      comboBanner.mat.opacity = 1;
      bannerFadeTimer = 0;

      if (state.ante === 3 && !state.endlessUnlocked) {
        state.endlessUnlocked = true;
        state.phase = "victory";
        state.bannerText = `🏆 黄金大宗师俯首！总分 ${state.totalRunScore.toLocaleString()} · 可启无尽升天！`;
        state.bannerTone = "emerald";
      } else {
        openWorkshop();
      }
    } else if (state.handsLeft <= 0) {
      state.phase = "defeat";
      maskAgitation = 0.7;
      audio.playWarn();
      comboBanner.set("DEFEAT · 天平倾覆", `得分 ${state.roundScore} / 目标 ${state.targetScore}`, "#ff4d6d");
      comboBanner.mat.opacity = 1;
      state.bannerText = `手牌耗尽未破标（差 ${state.targetScore - state.roundScore} 分）· 点 Reset 再战！`;
      state.bannerTone = "warn";
    } else {
      // Boss Ante 3 Greed & Glass Curse between non-lethal hands!
      const cfg = getAnteConfig(state.ante);
      let bossMsg = "";
      if (cfg.greedRate > 0) {
        state.targetScore = Math.round((state.targetScore * (1 + cfg.greedRate)) / 10) * 10;
        bossMsg = ` · 贪婪秤砣增重至 ${state.targetScore}!`;
        vfx.spawnRing(SCALES_POS[0] + 0.80, 1.2, SCALES_POS[2] + 0.18, 0xff2848, 1.6, 0.5);
      }
      state.phase = "play";
      drawCards(MAX_HAND_SIZE - state.hand.length);
      if (cfg.glassCurse && state.hand.length > 0) {
        const targetCard = state.hand.find((c) => c.coating === "none") || state.hand[0];
        targetCard.coating = "glass";
        const mRef = state.masterDeck.find((m) => m.uid === targetCard.uid);
        if (mRef) mRef.coating = "glass";
        bossMsg += " · 手牌被诅咒化作脆璃(×2.2)!";
      }
      state.bannerText = `+${plan.totalScore} 分！累计 ${state.roundScore}/${state.targetScore}${bossMsg}`;
      state.bannerTone = "gold";
      bannerFadeTimer = 2.2;
    }

    rebuildBoardVisuals();
    rebuildHandVisuals();
    rebuildWorkshopVisuals();
    updateScalesTarget(false);
    updateRightBadges();
    onStateChange?.();
  }

  // ============================================================================
  // 10. INTER-ANTE OCCULT ALCHEMY WORKSHOP (3 Ritual Choices!)
  // ============================================================================
  function openWorkshop() {
    state.phase = "workshop";
    state.workshopClaimed = false;

    const unownedRelics = ALL_RELIC_IDS.filter((id) => !state.relics.includes(id));
    const pickRelicId = unownedRelics.length > 0
      ? unownedRelics[state.ante % unownedRelics.length]
      : ALL_RELIC_IDS[(state.ante + 2) % ALL_RELIC_IDS.length];
    const rdef = RELIC_DEFS[pickRelicId];

    // Pick a crisp coating forge offer & a deck-thinning sacrifice offer
    const coatChoice = state.ante % 2 === 1 ? "crimson" : "glass";
    const coatInfo = COATINGS[coatChoice];

    state.workshopOffers = [
      {
        id: `ws_relic_${pickRelicId}`,
        kind: "relic",
        relicId: pickRelicId,
        categoryZh: "3D 圣物雕像 · JOKER",
        titleZh: rdef.nameZh,
        badge: rdef.shortDesc,
        subZh: state.relics.length < MAX_RELIC_SLOTS ? "摆上桌沿永久生效" : "替换最右侧圣物",
        accent: rdef.accent,
        sigil: "star",
      },
      {
        id: `ws_coat_${coatChoice}`,
        kind: "coat",
        coatingId: coatChoice,
        categoryZh: "火盆炼金镀膜",
        titleZh: `${coatInfo.nameZh}升阶 ×2`,
        badge: `${coatInfo.badge} 永久附魔`,
        subZh: "为牌库2张高阶牌镀膜",
        accent: coatInfo.rimColor,
        sigil: coatChoice === "crimson" ? "sulfur" : "mercury",
      },
      {
        id: "ws_thin_gild",
        kind: "thin_gild",
        categoryZh: "密室提纯仪式",
        titleZh: "焚废镀金",
        badge: "删2低阶 · +1鎏金",
        subZh: "精简牌库更易神抽同辉",
        accent: "#ffd24c",
        sigil: "aurum",
      },
    ];

    state.bannerText = `✨ 破标大捷！点选 1 项炼金密室仪式晋级 Ante ${state.ante + 1}`;
    state.bannerTone = "emerald";
  }

  function claimWorkshopOffer(idx) {
    if (state.phase !== "workshop") return false;
    const offer = state.workshopOffers[idx];
    if (!offer) return false;

    if (offer.kind === "relic") {
      if (!state.relics.includes(offer.relicId)) {
        if (state.relics.length < MAX_RELIC_SLOTS) {
          state.relics.push(offer.relicId);
        } else {
          state.relics[MAX_RELIC_SLOTS - 1] = offer.relicId;
        }
      }
    } else if (offer.kind === "coat") {
      const candidates = [...state.masterDeck]
        .filter((c) => c.coating === "none")
        .sort((a, b) => b.rank - a.rank);
      for (let k = 0; k < Math.min(2, candidates.length); k++) {
        candidates[k].coating = offer.coatingId;
      }
    } else if (offer.kind === "thin_gild") {
      // Remove 2 lowest-rank plain cards & gild the highest plain card!
      state.masterDeck.sort((a, b) => a.rank - b.rank);
      let removed = 0;
      state.masterDeck = state.masterDeck.filter((c) => {
        if (removed < 2 && c.coating === "none" && state.masterDeck.length - removed > 12) {
          removed++;
          return false;
        }
        return true;
      });
      const high = [...state.masterDeck].sort((a, b) => b.rank - a.rank).find((c) => c.coating === "none");
      if (high) high.coating = "gilded";
    }

    state.workshopClaimed = true;
    audio.playComboStep(8, true);
    vfx.spawnBurst(0, 1.0, 0.0, 0xffdf70, 34, 2.8, 1.2);
    startAnte(state.ante + 1);
    return true;
  }

  function startEndlessAnte() {
    state.endlessUnlocked = true;
    openWorkshop();
    rebuildHandVisuals();
    rebuildWorkshopVisuals();
    onStateChange?.();
  }

  // ============================================================================
  // 11. HYDRATION (Idempotent across app.worlds.reload()!) & PER-FRAME UPDATE
  // ============================================================================
  function hydrateFromState() {
    if (!state.initialized) {
      state.initialized = true;
      startAnte(1);
    } else {
      curseChainMesh.visible = state.lockedSlot >= 0;
      rebuildRelicShelf();
      rebuildBoardVisuals();
      rebuildHandVisuals();
      rebuildWorkshopVisuals();
      updatePanIngots(state.goldIngotsOnPan);
      updateScalesTarget(true);
      updateRightBadges();
      if (state.phase === "play") updateLiveFormulaPreview();
      onStateChange?.();
    }
  }

  const _camWorld = new THREE.Vector3();
  const _eyeLocalTarget = new THREE.Vector3();

  function update(dt, t) {
    // 1. Floating Clockwork Arbiter Mask — bobbing, counter-rotating halos & LIVE EYE TRACKING!
    maskAgitation = Math.max(0, maskAgitation - dt * 1.1);
    const haloSpeed = 1.0 + maskAgitation * 5.2;
    if (haloOuter) haloOuter.rotation.z += dt * 0.28 * haloSpeed;
    if (haloInner) haloInner.rotation.z -= dt * 0.46 * haloSpeed;

    const shake = maskAgitation > 0.4 ? Math.sin(t * 48) * 0.045 * maskAgitation : 0;
    maskGroup.position.set(
      MASK_POS[0] + shake,
      MASK_POS[1] + Math.sin(t * 1.35) * 0.075,
      MASK_POS[2]
    );
    maskGroup.rotation.y = Math.sin(t * 0.55) * 0.08;

    // Track either active dragged/hovered card or viewer's live head position!
    const isAnyInteractiveFocus = handVisuals.some((h) => h.hovered || h.dragging);
    if (!isAnyInteractiveFocus && ctx.app?.camera) {
      ctx.app.camera.getWorldPosition(_camWorld);
      stageLogical.worldToLocal(_camWorld);
      eyeTargetLocal.lerp(_camWorld, Math.min(1, dt * 4.5));
    }
    if (eyeLeft && eyeRight) {
      _eyeLocalTarget.copy(eyeTargetLocal).sub(maskGroup.position);
      const yaw = Math.max(-0.42, Math.min(0.42, Math.atan2(_eyeLocalTarget.x, Math.max(0.8, _eyeLocalTarget.z))));
      const pitch = Math.max(-0.32, Math.min(0.32, -Math.atan2(_eyeLocalTarget.y, Math.max(0.8, _eyeLocalTarget.z))));
      eyeLeft.rotation.y += (yaw - eyeLeft.rotation.y) * Math.min(1, dt * 9);
      eyeLeft.rotation.x += (pitch - eyeLeft.rotation.x) * Math.min(1, dt * 9);
      eyeRight.rotation.y += (yaw - eyeRight.rotation.y) * Math.min(1, dt * 9);
      eyeRight.rotation.x += (pitch - eyeRight.rotation.x) * Math.min(1, dt * 9);
    }

    // 2. Articulated Brass Scales 2nd-order Spring-Damper Physics
    const springK = 36.0;
    const damp = 5.4;
    const accel = (scalesPhys.targetAngle - scalesPhys.angle) * springK - scalesPhys.vel * damp;
    scalesPhys.vel += accel * dt;
    scalesPhys.angle = Math.max(-0.56, Math.min(0.56, scalesPhys.angle + scalesPhys.vel * dt));
    applyScalesPose();

    // 3. Bell Ring Wobble & Right-Side Blood Amber Float
    if (bellShake > 0) {
      bellShake = Math.max(0, bellShake - dt * 2.4);
      bellModel.rotation.z = Math.sin(t * 42) * 0.24 * bellShake;
    } else {
      bellModel.rotation.z *= 0.85;
    }
    pactModel.visible = state.bloodPactAvailable;
    if (state.bloodPactAvailable) {
      pactModel.rotation.y = t * 0.85;
      pactModel.position.y = Math.sin(t * 2.6) * 0.04;
    }

    // 4. Relic Statuettes subtle breath + Balatro combo leap & spin!
    for (const rv of relicVisuals) {
      if (rv.jump > 0) {
        rv.jump = Math.max(0, rv.jump - dt * 2.8);
        rv.spin += dt * 11.0;
        rv.group.position.y = RELIC_Y + Math.sin(rv.jump * Math.PI) * 0.56;
        rv.group.rotation.y = rv.spin;
        rv.group.scale.setScalar(1.0 + Math.sin(rv.jump * Math.PI) * 0.28);
      } else {
        rv.group.position.y = RELIC_Y + Math.sin(t * 1.8 + rv.slot) * 0.025;
        rv.group.rotation.y = Math.sin(t * 0.7 + rv.slot) * 0.14;
        rv.group.scale.setScalar(1.0);
      }
    }

    // 5. Hand Cards: 1.32x hover elevation + smooth spring return when not dragging!
    for (const h of handVisuals) {
      h.cardMesh.uniforms.uTime.value = t;
      const selected = state.selectedHandIndex === h.index;
      const targetHover = h.hovered || selected || h.dragging ? 1.0 : 0.0;
      h.cardMesh.uniforms.uHover.value += (targetHover - h.cardMesh.uniforms.uHover.value) * Math.min(1, dt * 12);

      if (!h.dragging) {
        const tx = h.basePos.x;
        const ty = h.basePos.y + (selected ? 0.34 : h.hovered ? 0.22 : 0);
        const tz = h.basePos.z + (selected || h.hovered ? 0.20 : 0);
        const ts = selected ? 1.18 : h.hovered ? 1.15 : 0.90;
        const lerpK = Math.min(1, dt * 12);
        h.curPos.x += (tx - h.curPos.x) * lerpK;
        h.curPos.y += (ty - h.curPos.y) * lerpK;
        h.curPos.z += (tz - h.curPos.z) * lerpK;
        h.curScale += (ts - h.curScale) * lerpK;
        h.cardMesh.group.position.copy(h.curPos);
        h.cardMesh.group.rotation.copy(h.baseRot);
        h.cardMesh.group.scale.setScalar(h.curScale);
      }
    }

    // 6. Board Cards & Slot Halos
    const hasDragging = handVisuals.some((h) => h.dragging) || state.selectedHandIndex >= 0;
    for (let i = 0; i < 4; i++) {
      const f = playSlotFrames[i];
      f.uniforms.uTime.value = t;
      const sv = slotVisuals[i];
      if (sv) {
        sv.cardMesh.uniforms.uTime.value = t;
        if (sv.pop > 0) {
          sv.pop = Math.max(0, sv.pop - dt * 3.2);
          sv.cardMesh.group.position.y = 0.042 + Math.sin(sv.pop * Math.PI) * 0.32;
          sv.cardMesh.uniforms.uFlash.value = sv.pop;
        } else {
          sv.cardMesh.group.position.y = 0.042;
          sv.cardMesh.uniforms.uFlash.value = 0;
        }
        f.mesh.visible = true;
        f.uniforms.uColor.value.setHex(0xffd166);
        f.uniforms.uBoost.value = 0.55;
      } else if (hasDragging && i !== state.lockedSlot && state.phase === "play") {
        f.mesh.visible = true;
        f.uniforms.uColor.value.setHex(0x24e59c);
        f.uniforms.uBoost.value = 0.85;
      } else {
        f.mesh.visible = false;
      }
    }

    // 7. Workshop Floating Cards
    for (const w of workshopVisuals) {
      w.cardMesh.uniforms.uTime.value = t;
      const th = w.hovered ? 1.0 : 0.0;
      w.cardMesh.uniforms.uHover.value += (th - w.cardMesh.uniforms.uHover.value) * Math.min(1, dt * 10);
      w.cardMesh.group.position.y = w.basePos.y + Math.sin(t * 2.2 + w.index) * 0.06 + (w.hovered ? 0.14 : 0);
      w.cardMesh.group.scale.setScalar(w.hovered ? 1.18 : 1.06);
    }

    // 8. Parabolic Flying Gold Ingots & Blood Amber
    for (let i = flyingProjectiles.length - 1; i >= 0; i--) {
      const fp = flyingProjectiles[i];
      fp.t += dt / fp.dur;
      if (fp.t >= 1.0) {
        stageLogical.remove(fp.mesh);
        if (fp.kind === "gold" || fp.kind === "heavy_gold") {
          state.goldIngotsOnPan = Math.min(MAX_PAN_INGOTS, state.goldIngotsOnPan + 1);
          updatePanIngots(state.goldIngotsOnPan);
          scalesPhys.vel += fp.kind === "heavy_gold" ? 3.2 : 1.8; // Heavy slam impulse toward Player victory!
          audio.playWeightClang(fp.kind === "heavy_gold");
          vfx.spawnBurst(fp.tx, fp.ty, fp.tz, 0xffdf70, 14, 1.8, 0.9);
        } else {
          scalesPhys.vel -= 2.4; // Blood amber slams Obsidian side deeper!
          audio.playWeightClang(true);
          vfx.spawnBurst(fp.tx, fp.ty, fp.tz, 0xff2848, 22, 2.2, 1.0);
        }
        flyingProjectiles.splice(i, 1);
        continue;
      }
      const u = fp.t;
      const arc = Math.sin(u * Math.PI) * 1.45;
      fp.mesh.position.set(
        fp.sx + (fp.tx - fp.sx) * u,
        fp.sy + (fp.ty - fp.sy) * u + arc,
        fp.sz + (fp.tz - fp.sz) * u
      );
      fp.mesh.rotation.x += dt * 9;
      fp.mesh.rotation.y += dt * 7;
    }

    // 9. Balatro Step-by-Step Domino Combo Resolution Machine
    if (resolveState) {
      resolveState.timer -= dt;
      if (resolveState.timer <= 0) {
        if (resolveState.beatIdx < resolveState.plan.beats.length) {
          const beat = resolveState.plan.beats[resolveState.beatIdx++];
          resolveState.pitchStep++;
          audio.playComboStep(resolveState.pitchStep, Boolean(beat.multPop));
          maskAgitation = Math.max(maskAgitation, beat.intensity * 0.85);

          comboBanner.set(
            `${beat.chips} × ${beat.mult} = ${Math.round(beat.chips * beat.mult)}`,
            beat.label,
            beat.accent || "#ffd166"
          );
          comboBanner.mat.opacity = 1.0;

          if (beat.kind === "card" && slotVisuals[beat.lane]) {
            slotVisuals[beat.lane].pop = 1.0;
            const colHex = SUITS[beat.card.suit]?.hex || 0xffd166;
            vfx.spawnBurst(LANE_XS[beat.lane], 0.35, PLAY_ROW_Z, colHex, 20, 2.2, 1.0);
            vfx.spawnRing(LANE_XS[beat.lane], 0.08, PLAY_ROW_Z, colHex, 1.25, 0.40);
            if (beat.willShatter) {
              audio.playGlassShatter();
              vfx.spawnBurst(LANE_XS[beat.lane], 0.42, PLAY_ROW_Z, 0x8ef4ff, 34, 3.0, 1.2);
            }
          } else if (beat.kind === "relic") {
            const rv = relicVisuals[beat.relicSlot];
            if (rv) {
              rv.jump = 1.0;
              rv.spin = 0;
              const hex = RELIC_DEFS[beat.relicId]?.hex || 0xffd166;
              vfx.spawnBurst(RELIC_XS[rv.slot], RELIC_Y + 0.55, RELIC_Z, hex, 24, 2.5, 1.15);
              vfx.spawnRing(RELIC_XS[rv.slot], RELIC_Y + 0.08, RELIC_Z, hex, 1.15, 0.44);
            }
          } else if (beat.kind === "blood_pact") {
            vfx.spawnBurst(0, 0.9, 0, 0xff2848, 36, 3.1, 1.3);
            vfx.spawnRing(0, 0.15, 0, 0xff2848, 2.4, 0.6);
          }

          resolveState.timer = 0.24; // Crisp punchy Balatro domino cadence!
        } else if (!resolveState.finished) {
          resolveState.finished = true;
          const plan = resolveState.plan;
          resolveState = null;
          finishResolution(plan);
        }
      }
    }

    // 10. Optional ambient banner fade during idle play
    if (bannerFadeTimer > 0) {
      bannerFadeTimer -= dt;
      if (bannerFadeTimer <= 0 && state.phase === "play" && state.playSlots.every((s) => !s)) {
        comboBanner.mat.opacity = 0;
      }
    }
  }

  function getDebugSnapshot() {
    return {
      phase: state.phase,
      ante: state.ante,
      targetScore: state.targetScore,
      roundScore: state.roundScore,
      totalRunScore: state.totalRunScore,
      handsLeft: state.handsLeft,
      discardsLeft: state.discardsLeft,
      bloodPactAvailable: state.bloodPactAvailable,
      bloodPactActiveThisHand: state.bloodPactActiveThisHand,
      bloodPactsUsed: state.bloodPactsUsed,
      totalBurned: state.totalBurned,
      lockedSlot: state.lockedSlot,
      curseChainVisible: curseChainMesh.visible,
      handCount: state.hand.length,
      playedCount: state.playSlots.filter(Boolean).length,
      relics: [...state.relics],
      relicStatuesCount: relicVisuals.length,
      lastComboScore: state.lastComboScore,
      lastFormulaName: state.lastFormulaName,
      goldIngotsOnPan: state.goldIngotsOnPan,
      obsidianShattered: state.obsidianShattered,
      beamRotZ: beamArm ? Number(beamArm.rotation.z.toFixed(4)) : 0,
      eyeLeftRotY: eyeLeft ? Number(eyeLeft.rotation.y.toFixed(4)) : 0,
      qualityMode: state.qualityMode,
      workshopOffers: state.workshopOffers.map((o) => o.id),
    };
  }

  function dispose() {
    disposeInteractableList(handVisuals);
    disposeInteractableList(workshopVisuals);
  }

  return {
    hydrateFromState,
    startAnte,
    triggerHandCard,
    playHandCardToSlot,
    recallAllSlots,
    burnSelectedCard,
    burnHandIndex,
    triggerBloodPact,
    smartPlayBestHand,
    ringBell,
    claimWorkshopOffer,
    startEndlessAnte,
    update,
    getDebugSnapshot,
    dispose,
  };
}
