// Kintsugi Tactics XR — Deterministic Tactical Engine (Zero RNG, Knockback Chains, Lava Instant-Kill & Telegraphed Intents)
import {
  ENEMY_UNIT_DEFS,
  GRID_SIZE,
  MAX_TURNS,
  OST_PALETTE,
  PLAYER_UNIT_DEFS,
  TURN_REINFORCEMENTS,
  gridToLocal,
  inBounds,
  isLava,
  isMountain,
  tileKey,
} from "./config.js";
import {
  bakeGroupToSingleMesh,
  buildLocalArrowGroup,
  buildLocalParabolicArc,
  createTileFrameTexture,
  enhanceMaterialForOST,
} from "./ost_materials.js";

const ORTHO_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function clearGroup(group) {
  while (group.children.length > 0) {
    const ch = group.children[0];
    group.remove(ch);
    ch.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
  }
}

export function createTacticsEngine({
  THREE,
  ctx,
  state,
  stageLogical,
  templates,
  envMap,
  ostMode,
  vfx,
  audio,
  onStateChange,
}) {
  const unitVisuals = new Map(); // unitId -> { unit, group, uniformsList, posX, posY, posZ, targetX, targetY, targetZ, sinkTimer, lungeX, lungeZ, lungeT, hitFlash }
  const spireVisuals = new Map(); // spireId -> { spire, group, uniformsList }
  const tileHits = []; // [row][col] -> { hitMesh }
  let tileInstMesh = null;
  const tileSlotMeta = Array.from({ length: GRID_SIZE * GRID_SIZE }, () => ({
    visible: false,
    x: 0,
    y: 0.06,
    z: 0,
    hex: OST_PALETTE.moveTile,
    pulse: 1.0,
  }));
  const _tm = new THREE.Matrix4();
  const _tp = new THREE.Vector3();
  const _tq = new THREE.Quaternion();
  const _ts = new THREE.Vector3();
  const _tc = new THREE.Color();
  const _tZero = new THREE.Vector3(0, 0, 0);
  let lastIntentCount = 0;
  let lastPreviewCount = 0;

  const tileLayer = new THREE.Group();
  tileLayer.name = "tactics-tile-layer";
  stageLogical.add(tileLayer);

  const unitLayer = new THREE.Group();
  unitLayer.name = "tactics-unit-layer";
  stageLogical.add(unitLayer);

  const intentGroup = new THREE.Group();
  intentGroup.name = "enemy-intent-telegraphs";
  intentGroup.userData.noCollider = true;
  intentGroup.userData.noHighlight = true;
  stageLogical.add(intentGroup);

  const previewGroup = new THREE.Group();
  previewGroup.name = "knockback-chain-preview";
  previewGroup.userData.noCollider = true;
  previewGroup.userData.noHighlight = true;
  stageLogical.add(previewGroup);

  // Runtime transient animation state (hitstop, screen micro-shake, enemy turn sequencer)
  let hitstopTimer = 0;
  let shakeTimer = 0;
  let shakeAmp = 0;
  let animQueue = []; // [{ delay, fn }]
  let activeMoveSet = new Set(); // "col,row"
  let activeAttackSet = new Set(); // "col,row"
  let victoryFireworkTimer = 0;

  // ---- Spatial Queries ----
  function getUnitAt(col, row, ignoreId = null) {
    return state.units.find((u) => u.alive && u.id !== ignoreId && u.col === col && u.row === row) || null;
  }

  function getSpireAt(col, row) {
    return state.spires.find((s) => s.alive && s.col === col && s.row === row) || null;
  }

  function getUnitById(id) {
    return state.units.find((u) => u.id === id) || null;
  }

  function isTileBlockedForMove(col, row) {
    if (!inBounds(col, row)) return true;
    if (isLava(col, row) || isMountain(col, row)) return true;
    if (getSpireAt(col, row)) return true;
    if (getUnitAt(col, row)) return true;
    return false;
  }

  /** BFS reachable tiles within unit.moveRange (allies can pass through friendly tiles, never land on occupied/lava/mountain) */
  function computeReachableMoves(unit) {
    const out = new Set();
    if (!unit || !unit.alive || unit.moved || unit.acted) return out;
    const def = PLAYER_UNIT_DEFS[unit.type];
    const maxDist = def.moveRange;
    const visited = new Map();
    const queue = [{ col: unit.col, row: unit.row, dist: 0 }];
    visited.set(tileKey(unit.col, unit.row), 0);

    while (queue.length > 0) {
      const cur = queue.shift();
      if (cur.dist >= maxDist) continue;
      for (const [dx, dz] of ORTHO_DIRS) {
        const nc = cur.col + dx;
        const nr = cur.row + dz;
        if (!inBounds(nc, nr)) continue;
        if (isLava(nc, nr) || isMountain(nc, nr) || getSpireAt(nc, nr)) continue;
        const occ = getUnitAt(nc, nr, unit.id);
        if (occ && occ.team === "enemy") continue; // Enemies block passage
        const k = tileKey(nc, nr);
        const nd = cur.dist + 1;
        if (!visited.has(k) || visited.get(k) > nd) {
          visited.set(k, nd);
          queue.push({ col: nc, row: nr, dist: nd });
          if (!occ) out.add(k); // Can only stop on empty tile
        }
      }
    }
    return out;
  }

  /** Valid attack target tiles for the selected unit from its current position */
  function computeValidAttackTiles(unit) {
    const out = new Set();
    if (!unit || !unit.alive || unit.acted) return out;
    const def = PLAYER_UNIT_DEFS[unit.type];

    if (def.rangeType === "melee") {
      for (const [dx, dz] of ORTHO_DIRS) {
        const nc = unit.col + dx;
        const nr = unit.row + dz;
        if (inBounds(nc, nr) && !isMountain(nc, nr)) {
          out.add(tileKey(nc, nr));
        }
      }
    } else if (def.rangeType === "line") {
      for (const [dx, dz] of ORTHO_DIRS) {
        for (let step = 1; step < GRID_SIZE; step++) {
          const nc = unit.col + dx * step;
          const nr = unit.row + dz * step;
          if (!inBounds(nc, nr)) break;
          out.add(tileKey(nc, nr));
          if (isMountain(nc, nr) || getSpireAt(nc, nr) || getUnitAt(nc, nr)) break;
        }
      }
    } else if (def.rangeType === "pulse") {
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          const d = Math.abs(c - unit.col) + Math.abs(r - unit.row);
          if (d >= 1 && d <= 2) {
            out.add(tileKey(c, r));
          }
        }
      }
    }
    return out;
  }

  /**
   * Computes deterministic physics push preview for pushing `victim` by (dx, dz).
   */
  function analyzePush(victim, dx, dz) {
    const nc = victim.col + dx;
    const nr = victim.row + dz;
    if (!inBounds(nc, nr)) {
      return {
        victim,
        fromCol: victim.col, fromRow: victim.row,
        toCol: victim.col, toRow: victim.row,
        pushDx: dx, pushDz: dz,
        moved: false,
        lavaKill: false,
        bump: true,
        bumpBlocker: null,
        bumpTargetCol: nc,
        bumpTargetRow: nr,
        reason: "EDGE BUMP +1",
      };
    }
    if (isMountain(nc, nr)) {
      return {
        victim,
        fromCol: victim.col, fromRow: victim.row,
        toCol: victim.col, toRow: victim.row,
        pushDx: dx, pushDz: dz,
        moved: false,
        lavaKill: false,
        bump: true,
        bumpBlocker: null,
        bumpTargetCol: nc,
        bumpTargetRow: nr,
        reason: "PILLAR CRUSH +1",
      };
    }
    if (getSpireAt(nc, nr)) {
      return {
        victim,
        fromCol: victim.col, fromRow: victim.row,
        toCol: victim.col, toRow: victim.row,
        pushDx: dx, pushDz: dz,
        moved: false,
        lavaKill: false,
        bump: true,
        bumpBlocker: null,
        bumpTargetCol: nc,
        bumpTargetRow: nr,
        reason: "SPIRE BUMP +1",
      };
    }
    const blocker = getUnitAt(nc, nr, victim.id);
    if (blocker) {
      return {
        victim,
        fromCol: victim.col, fromRow: victim.row,
        toCol: victim.col, toRow: victim.row,
        pushDx: dx, pushDz: dz,
        moved: false,
        lavaKill: false,
        bump: true,
        bumpBlocker: blocker,
        bumpTargetCol: nc,
        bumpTargetRow: nr,
        reason: "UNIT CRASH +1/+1",
      };
    }
    if (isLava(nc, nr)) {
      return {
        victim,
        fromCol: victim.col, fromRow: victim.row,
        toCol: nc, toRow: nr,
        pushDx: dx, pushDz: dz,
        moved: true,
        lavaKill: true,
        bump: false,
        bumpBlocker: null,
        bumpTargetCol: nc,
        bumpTargetRow: nr,
        reason: "LAVA INSTANT KILL!",
      };
    }
    return {
      victim,
      fromCol: victim.col, fromRow: victim.row,
      toCol: nc, toRow: nr,
      pushDx: dx, pushDz: dz,
      moved: true,
      lavaKill: false,
      bump: false,
      bumpBlocker: null,
      bumpTargetCol: nc,
      bumpTargetRow: nr,
      reason: "DISPLACED",
    };
  }

  /**
   * Deterministic skill simulation plan for both 3D preview & real combat execution.
   */
  function planSkill(unit, targetCol, targetRow) {
    const def = PLAYER_UNIT_DEFS[unit.type];
    const plan = {
      unit,
      type: unit.type,
      targetCol,
      targetRow,
      impactCol: targetCol,
      impactRow: targetRow,
      directHits: [], // [{ victim, dmg }]
      pushes: [],     // analyzePush results
      summary: "",
    };

    if (def.rangeType === "melee") {
      const dx = Math.sign(targetCol - unit.col);
      const dz = Math.sign(targetRow - unit.row);
      const victim = getUnitAt(targetCol, targetRow);
      if (victim) {
        plan.directHits.push({ victim, dmg: def.damage });
        plan.pushes.push(analyzePush(victim, dx, dz));
      }
    } else if (def.rangeType === "line") {
      const dx = Math.sign(targetCol - unit.col);
      const dz = Math.sign(targetRow - unit.row);
      // Trace ray to find first blocking entity
      let hitCol = targetCol;
      let hitRow = targetRow;
      let victim = null;
      for (let step = 1; step < GRID_SIZE; step++) {
        const nc = unit.col + dx * step;
        const nr = unit.row + dz * step;
        if (!inBounds(nc, nr)) break;
        hitCol = nc;
        hitRow = nr;
        const u = getUnitAt(nc, nr);
        if (u) {
          victim = u;
          break;
        }
        if (isMountain(nc, nr) || getSpireAt(nc, nr)) break;
      }
      plan.impactCol = hitCol;
      plan.impactRow = hitRow;
      if (victim) {
        plan.directHits.push({ victim, dmg: def.damage });
        plan.pushes.push(analyzePush(victim, dx, dz));
      }
    } else if (def.rangeType === "pulse") {
      const centerVictim = getUnitAt(targetCol, targetRow);
      if (centerVictim) {
        plan.directHits.push({ victim: centerVictim, dmg: def.damage });
      }
      for (const [dx, dz] of ORTHO_DIRS) {
        const nc = targetCol + dx;
        const nr = targetRow + dz;
        if (!inBounds(nc, nr)) continue;
        const neigh = getUnitAt(nc, nr);
        if (neigh) {
          plan.pushes.push(analyzePush(neigh, dx, dz));
        }
      }
    }

    // Build crisp tactical readout summary
    const lavaP = plan.pushes.find((p) => p.lavaKill);
    const bumpP = plan.pushes.find((p) => p.bump);
    if (lavaP) {
      plan.summary = `LAVA KILL! Push ${ENEMY_UNIT_DEFS[lavaP.victim.type]?.name || lavaP.victim.id} into magma!`;
    } else if (bumpP) {
      plan.summary = `${bumpP.reason}! Click to unleash ${def.skillName}`;
    } else if (plan.pushes.length > 0) {
      plan.summary = `Push ${plan.pushes.length} unit(s) — redirects red enemy lock!`;
    } else if (plan.directHits.length > 0) {
      plan.summary = `Direct ${def.damage} DMG — click to strike!`;
    } else {
      plan.summary = `${def.skillName} -> (${targetCol},${targetRow})`;
    }
    return plan;
  }

  // ---- 3D Visual Hydrators ----
  function createUnitVisual(unit) {
    const isPlayer = unit.team === "player";
    const def = isPlayer ? PLAYER_UNIT_DEFS[unit.type] : ENEMY_UNIT_DEFS[unit.type];
    const g = new THREE.Group();
    g.name = `unit-${unit.id}`;

    const model = templates[def.modelKey].clone(true);
    model.scale.setScalar(0.94);
    const uniformsList = [];
    model.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        // Clone material per unit so hitFlash / actedDim stay isolated per piece!
        o.material = o.material.clone();
        const u = enhanceMaterialForOST(THREE, o.material, {
          rimColor: isPlayer ? OST_PALETTE.porcelainRim : OST_PALETTE.obsidianRim,
          rimStrength: isPlayer ? 0.38 : 0.62,
          rimPower: isPlayer ? 2.8 : 2.3,
          ostMode,
          envMap,
        });
        if (u) uniformsList.push(u);
      }
    });
    g.add(model);

    // Tall generous invisible collider cylinder (highlight:false avoids clunky cylinder silhouette; tile frames & 3D arrows show crisp hover!)
    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.76, 0.80, 2.25, 10),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hitMesh.name = `unit-hit-${unit.id}`;
    hitMesh.position.y = 1.12;
    g.add(hitMesh);

    const it = ctx.add(hitMesh, { near: true, far: true, precise: true, highlight: false });
    it.on("hoverenter", () => handleTileHover(unit.col, unit.row));
    it.on("hoverexit", () => {
      if (state.hoverTile && state.hoverTile.col === unit.col && state.hoverTile.row === unit.row) {
        handleTileHover(-1, -1);
      }
    });
    it.on("tap", () => {
      audio.ensure();
      handleTileTap(unit.col, unit.row);
    });

    const loc = gridToLocal(unit.col, unit.row);
    g.position.set(loc.x, 0, loc.z);
    g.rotation.y = unit.yaw;
    g.visible = unit.alive;
    unitLayer.add(g);

    const rec = {
      unit,
      group: g,
      hitMesh,
      uniformsList,
      posX: loc.x,
      posY: 0,
      posZ: loc.z,
      targetX: loc.x,
      targetY: 0,
      targetZ: loc.z,
      sinkTimer: 0,
      lungeX: 0,
      lungeZ: 0,
      lungeT: 0,
      hitFlash: 0,
    };
    unitVisuals.set(unit.id, rec);
    return rec;
  }

  function createSpireVisual(spire) {
    const g = new THREE.Group();
    g.name = `spire-${spire.id}`;
    const model = templates.energy_spire.clone(true);
    model.scale.setScalar(0.95);
    const uniformsList = [];
    model.traverse((o) => {
      o.userData.noCollider = true;
      o.userData.noHighlight = true;
      if (o.isMesh && o.material) {
        o.material = o.material.clone();
        const u = enhanceMaterialForOST(THREE, o.material, {
          rimColor: OST_PALETTE.spireRim,
          rimStrength: 0.45,
          rimPower: 2.5,
          ostMode,
          envMap,
        });
        if (u) uniformsList.push(u);
      }
    });
    g.add(model);
    const loc = gridToLocal(spire.col, spire.row);
    g.position.set(loc.x, 0, loc.z);
    g.visible = spire.alive;
    unitLayer.add(g);
    spireVisuals.set(spire.id, { spire, group: g, uniformsList, hitFlash: 0 });
  }

  function buildInteractiveTileGrid() {
    // 1 single InstancedMesh for ALL 36 glowing tile frames (1 Draw Call instead of 14+!)
    const tileGeo = new THREE.PlaneGeometry(1.86, 1.86);
    tileGeo.rotateX(-Math.PI * 0.5);
    const frameTex = createTileFrameTexture(THREE);
    const tileMat = new THREE.MeshBasicMaterial({
      map: frameTex,
      color: 0xffffff,
      transparent: true,
      opacity: ostMode ? 0.96 : 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    tileInstMesh = new THREE.InstancedMesh(tileGeo, tileMat, GRID_SIZE * GRID_SIZE);
    tileInstMesh.name = "tile-highlights-instanced";
    tileInstMesh.frustumCulled = false;
    tileInstMesh.userData.noCollider = true;
    tileInstMesh.userData.noHighlight = true;
    tileLayer.add(tileInstMesh);

    const hitGeo = new THREE.BoxGeometry(1.90, 0.24, 1.90);

    for (let row = 0; row < GRID_SIZE; row++) {
      tileHits[row] = [];
      for (let col = 0; col < GRID_SIZE; col++) {
        const loc = gridToLocal(col, row);
        const idx = row * GRID_SIZE + col;
        tileSlotMeta[idx].x = loc.x;
        tileSlotMeta[idx].y = isLava(col, row) ? -0.18 : 0.06;
        tileSlotMeta[idx].z = loc.z;
        _tm.compose(_tp.set(0, -999, 0), _tq.identity(), _tZero);
        tileInstMesh.setMatrixAt(idx, _tm);
        tileInstMesh.setColorAt(idx, _tc.setHex(OST_PALETTE.moveTile));

        // Invisible clickable tile collider (Rule 9: hide material, never hide object)
        const hitMesh = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false }));
        hitMesh.name = `tile-hit-${col}-${row}`;
        hitMesh.position.set(loc.x, 0.02, loc.z);
        tileLayer.add(hitMesh);

        const it = ctx.add(hitMesh, { near: true, far: true, precise: true, highlight: false });
        it.on("hoverenter", () => handleTileHover(col, row));
        it.on("hoverexit", () => {
          if (state.hoverTile && state.hoverTile.col === col && state.hoverTile.row === row) {
            handleTileHover(-1, -1);
          }
        });
        it.on("tap", () => {
          audio.ensure();
          handleTileTap(col, row);
        });

        tileHits[row][col] = { hitMesh };
      }
    }
    tileInstMesh.instanceMatrix.needsUpdate = true;
    if (tileInstMesh.instanceColor) tileInstMesh.instanceColor.needsUpdate = true;
  }

  // ---- Transparent 100% Enemy Intent Telegraph Renderer (Merged into 1 single Draw Call!) ----
  function rebuildIntentVisuals() {
    clearGroup(intentGroup);
    lastIntentCount = 0;
    if (state.phase === "victory" || state.phase === "defeat") return;

    const tempGroup = new THREE.Group();
    for (const u of state.units) {
      if (!u.alive || u.team !== "enemy" || !u.intent) continue;
      lastIntentCount += 1;
      const tc = u.col + u.intent.dx;
      const tr = u.row + u.intent.dz;
      const pFrom = gridToLocal(u.col, u.row);
      const pTo = gridToLocal(tc, tr);
      const hittingSpire = inBounds(tc, tr) && Boolean(getSpireAt(tc, tr));
      const hittingAlly = inBounds(tc, tr) && getUnitAt(tc, tr)?.team === "player";
      const hittingEnemy = inBounds(tc, tr) && getUnitAt(tc, tr)?.team === "enemy";
      const colHex = hittingEnemy ? 0xffaa28 : OST_PALETTE.enemyThreat;
      const op = hittingSpire || hittingAlly ? 0.96 : 0.65;

      if (u.intent.kind === "artillery") {
        const start = new THREE.Vector3(pFrom.x, 1.85, pFrom.z);
        const end = new THREE.Vector3(pTo.x, 0.20, pTo.z);
        const arc = buildLocalParabolicArc(THREE, start, end, 3.6, colHex, {
          radius: 0.072,
          opacity: op,
          withTargetRing: inBounds(tc, tr),
        });
        tempGroup.add(arc);
      } else {
        const start = new THREE.Vector3(pFrom.x, 1.05, pFrom.z);
        const end = new THREE.Vector3(pTo.x, 0.72, pTo.z);
        const arrow = buildLocalArrowGroup(THREE, start, end, colHex, {
          shaftRadius: 0.072,
          headRadius: 0.22,
          headLength: 0.44,
          opacity: op,
        });
        tempGroup.add(arrow);

        if (inBounds(tc, tr)) {
          const ringGeo = new THREE.RingGeometry(0.62, 0.84, 20);
          ringGeo.rotateX(-Math.PI * 0.5);
          const ring = new THREE.Mesh(
            ringGeo,
            new THREE.MeshBasicMaterial({ color: colHex, opacity: op * 0.92 })
          );
          ring.position.set(pTo.x, 0.09, pTo.z);
          tempGroup.add(ring);
        }
      }
    }

    const merged = bakeGroupToSingleMesh(THREE, tempGroup, "intent-telegraphs-merged", ostMode ? 0.98 : 0.92);
    clearGroup(tempGroup);
    if (merged) intentGroup.add(merged);
  }

  // ---- Real-Time 3D Golden Knockback Chain Preview Renderer (Merged into 1 single Draw Call!) ----
  function rebuildPreviewVisuals() {
    clearGroup(previewGroup);
    lastPreviewCount = 0;
    const sel = getUnitById(state.selectedUnitId);
    if (!sel || !sel.alive || sel.acted || !state.hoverTile) return;
    const { col, row } = state.hoverTile;
    if (!activeAttackSet.has(tileKey(col, row))) return;

    const plan = planSkill(sel, col, row);
    const pSrc = gridToLocal(sel.col, sel.row);
    const pImp = gridToLocal(plan.impactCol, plan.impactRow);
    const tempGroup = new THREE.Group();

    // 1. Primary golden attack line / parabolic wave indicator
    if (sel.type === "pulse") {
      const arc = buildLocalParabolicArc(
        THREE,
        new THREE.Vector3(pSrc.x, 1.55, pSrc.z),
        new THREE.Vector3(pImp.x, 0.16, pImp.z),
        2.3,
        OST_PALETTE.knockbackGold,
        { radius: 0.08, opacity: 0.96, withTargetRing: true }
      );
      tempGroup.add(arc);
      lastPreviewCount += 1;
    } else {
      const beam = buildLocalArrowGroup(
        THREE,
        new THREE.Vector3(pSrc.x, 1.32, pSrc.z),
        new THREE.Vector3(pImp.x, 1.15, pImp.z),
        OST_PALETTE.knockbackGold,
        { shaftRadius: 0.082, headRadius: 0.23, headLength: 0.44, opacity: 0.96 }
      );
      tempGroup.add(beam);
      lastPreviewCount += 1;
    }

    // 2. For every displaced unit, draw unmistakable 3D 24K Golden Knockback Arrow + Lava Kill / Bump Ring!
    for (const push of plan.pushes) {
      lastPreviewCount += 1;
      const pf = gridToLocal(push.fromCol, push.fromRow);
      const pt = gridToLocal(push.bumpTargetCol, push.bumpTargetRow);
      const arrowCol = push.lavaKill ? OST_PALETTE.lavaKillWarn : OST_PALETTE.knockbackGold;
      const pArrow = buildLocalArrowGroup(
        THREE,
        new THREE.Vector3(pf.x, 1.56, pf.z),
        new THREE.Vector3(pt.x, push.lavaKill ? 0.35 : 1.40, pt.z),
        arrowCol,
        { shaftRadius: 0.10, headRadius: 0.30, headLength: 0.54, opacity: 0.98 }
      );
      tempGroup.add(pArrow);

      const ringCol = push.lavaKill ? OST_PALETTE.lavaKillWarn : push.bump ? OST_PALETTE.bumpWarn : OST_PALETTE.knockbackGold;
      const rGeo = new THREE.RingGeometry(0.58, 0.94, 24);
      rGeo.rotateX(-Math.PI * 0.5);
      const rMesh = new THREE.Mesh(rGeo, new THREE.MeshBasicMaterial({ color: ringCol, opacity: 0.95 }));
      rMesh.position.set(pt.x, push.lavaKill ? 0.14 : 0.18, pt.z);
      tempGroup.add(rMesh);

      if (push.lavaKill) {
        lastPreviewCount += 1;
        const colGeo = new THREE.CylinderGeometry(0.18, 0.54, 1.95, 10, 1, true);
        const colMesh = new THREE.Mesh(colGeo, new THREE.MeshBasicMaterial({ color: OST_PALETTE.lavaKillWarn, opacity: 0.54 }));
        colMesh.position.set(pt.x, 0.94, pt.z);
        tempGroup.add(colMesh);
      }
    }

    const merged = bakeGroupToSingleMesh(THREE, tempGroup, "knockback-preview-merged", 0.98);
    clearGroup(tempGroup);
    if (merged) previewGroup.add(merged);

    state.bannerText = plan.summary;
    state.bannerTone = plan.pushes.some((p) => p.lavaKill) ? "gold" : "info";
    onStateChange?.();
  }

  function refreshTileHighlights() {
    const sel = getUnitById(state.selectedUnitId);
    activeMoveSet = sel && state.phase === "player" ? computeReachableMoves(sel) : new Set();
    activeAttackSet = sel && state.phase === "player" ? computeValidAttackTiles(sel) : new Set();

    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const idx = r * GRID_SIZE + c;
        const meta = tileSlotMeta[idx];
        const k = tileKey(c, r);
        const isSelTile = sel && sel.alive && sel.col === c && sel.row === r;
        const canAttack = activeAttackSet.has(k);
        const canMove = activeMoveSet.has(k);

        if (isSelTile) {
          meta.visible = true;
          meta.hex = OST_PALETTE.selectedTile;
          meta.pulse = 1.6;
        } else if (canAttack && (sel.moved || getUnitAt(c, r) || sel.type === "pulse")) {
          meta.visible = true;
          meta.hex = OST_PALETTE.attackTile;
          meta.pulse = 1.35;
        } else if (canMove) {
          meta.visible = true;
          meta.hex = OST_PALETTE.moveTile;
          meta.pulse = 0.95;
        } else if (canAttack) {
          meta.visible = true;
          meta.hex = OST_PALETTE.attackTile;
          meta.pulse = 1.1;
        } else {
          meta.visible = false;
        }
      }
    }
    syncTileInstances(0);
  }

  function syncTileInstances(t) {
    if (!tileInstMesh) return;
    for (let i = 0; i < tileSlotMeta.length; i++) {
      const m = tileSlotMeta[i];
      if (!m.visible) {
        _tm.compose(_tp.set(0, -999, 0), _tq.identity(), _tZero);
        tileInstMesh.setMatrixAt(i, _tm);
      } else {
        const pulse = 0.84 + 0.16 * Math.sin(t * 4.0 * m.pulse + i * 0.4);
        const sc = 0.97 + 0.03 * pulse;
        _tm.compose(_tp.set(m.x, m.y, m.z), _tq.identity(), _ts.set(sc, 1, sc));
        tileInstMesh.setMatrixAt(i, _tm);
        _tc.setHex(m.hex).multiplyScalar(pulse);
        tileInstMesh.setColorAt(i, _tc);
      }
    }
    tileInstMesh.instanceMatrix.needsUpdate = true;
    if (tileInstMesh.instanceColor) tileInstMesh.instanceColor.needsUpdate = true;
  }

  // ---- Combat Damage, Knockback & Victory Resolution ----
  function damageUnit(victim, dmg, sourceLabel = "") {
    if (!victim || !victim.alive) return false;
    victim.hp = Math.max(0, victim.hp - dmg);
    const rec = unitVisuals.get(victim.id);
    const loc = gridToLocal(victim.col, victim.row);
    if (rec) rec.hitFlash = 1.0;

    // White porcelain vs obsidian shards!
    const shardCol = victim.team === "player" ? 0xf5ecd8 : 0xff6230;
    vfx.spawnBurst(loc.x, 1.1, loc.z, shardCol, 16, 4.8, 1.05, 10.5);
    vfx.spawnBurst(loc.x, 1.1, loc.z, 0xffd552, 8, 5.4, 0.85, 8.0);

    if (victim.hp <= 0) {
      victim.alive = false;
      if (rec) rec.group.visible = false;
      vfx.spawnShockwave(loc.x, 0.2, loc.z, victim.team === "enemy" ? 0xff7030 : 0xffe6a8, 2.4, 0.42);
      if (victim.team === "enemy") {
        state.kills += 1;
        state.score += ENEMY_UNIT_DEFS[victim.type].scoreKill;
      }
      return true;
    }
    return false;
  }

  function applyPushStep(push) {
    const { victim } = push;
    if (!victim || !victim.alive) return;
    const rec = unitVisuals.get(victim.id);

    if (push.lavaKill) {
      victim.col = push.toCol;
      victim.row = push.toRow;
      const loc = gridToLocal(push.toCol, push.toRow);
      if (rec) {
        rec.targetX = loc.x;
        rec.targetZ = loc.z;
        rec.sinkTimer = 0.45;
        rec.hitFlash = 1.0;
      }
      victim.hp = 0;
      victim.alive = false;
      state.kills += 1;
      state.lavaKills += 1;
      state.score += 300;
      audio.playLavaKill(loc.x, loc.z);
      vfx.spawnBurst(loc.x, 0.35, loc.z, 0xff5a18, 34, 6.2, 1.25, 9.5);
      vfx.spawnBurst(loc.x, 0.55, loc.z, 0xffdc55, 18, 5.2, 0.95, 7.5);
      vfx.spawnShockwave(loc.x, 0.14, loc.z, 0xff5518, 3.2, 0.52);
      hitstopTimer = 0.055; // Crisp 55ms lethal hitstop!
      shakeTimer = 0.24;
      shakeAmp = 0.22;
      return;
    }

    if (push.bump) {
      const loc = gridToLocal(victim.col, victim.row);
      state.bumpDamageCount += 1;
      state.score += 75;
      audio.playCollisionBump(loc.x, loc.z);
      if (rec) {
        rec.lungeX = push.pushDx * 0.55;
        rec.lungeZ = push.pushDz * 0.55;
        rec.lungeT = 0.20;
      }
      damageUnit(victim, 1, "bump");
      if (push.bumpBlocker && push.bumpBlocker.alive) {
        damageUnit(push.bumpBlocker, 1, "bump");
      }
      vfx.spawnShockwave(loc.x, 0.24, loc.z, 0xffdf60, 2.2, 0.34);
      hitstopTimer = 0.05;
      shakeTimer = 0.18;
      shakeAmp = 0.16;
      return;
    }

    if (push.moved) {
      victim.col = push.toCol;
      victim.row = push.toRow;
      const loc = gridToLocal(push.toCol, push.toRow);
      if (rec) {
        rec.targetX = loc.x;
        rec.targetZ = loc.z;
      }
      vfx.spawnShockwave(loc.x, 0.14, loc.z, 0xffd84d, 1.85, 0.30);
      // Award displacement tactical bonus when an enemy's threat shifts away from a Spire!
      if (victim.team === "enemy") {
        state.score += 60;
      }
    }
  }

  function executePlayerSkill(unit, targetCol, targetRow) {
    const plan = planSkill(unit, targetCol, targetRow);
    const pSrc = gridToLocal(unit.col, unit.row);
    const pImp = gridToLocal(plan.impactCol, plan.impactRow);
    const rec = unitVisuals.get(unit.id);

    // Orient unit cleanly toward target in local board space
    unit.yaw = Math.atan2(pImp.x - pSrc.x, pImp.z - pSrc.z);
    if (rec) rec.group.rotation.y = unit.yaw;

    unit.acted = true;
    unit.moved = true;
    unit.moveOrigin = null; // Lock movement once attack is committed
    state.selectedUnitId = null;
    state.hoverTile = null;
    clearGroup(previewGroup);
    refreshTileHighlights();

    if (unit.type === "warden") {
      audio.playShieldBash(pImp.x, pImp.z);
      if (rec) {
        rec.lungeX = (targetCol - unit.col) * 0.72;
        rec.lungeZ = (targetRow - unit.row) * 0.72;
        rec.lungeT = 0.22;
      }
      vfx.spawnShockwave(pImp.x, 0.45, pImp.z, 0xffd552, 2.2, 0.35);
      for (const h of plan.directHits) damageUnit(h.victim, h.dmg);
      for (const p of plan.pushes) applyPushStep(p);
      hitstopTimer = Math.max(hitstopTimer, 0.05);
      shakeTimer = Math.max(shakeTimer, 0.18);
      shakeAmp = Math.max(shakeAmp, 0.16);
      finishPlayerAction(plan);
    } else if (unit.type === "archer") {
      audio.playLaserArrow(pSrc.x, pSrc.z);
      state.phase = "animating";
      vfx.spawnProjectile({
        sx: pSrc.x, sy: 1.45, sz: pSrc.z,
        tx: pImp.x, ty: 1.15, tz: pImp.z,
        dur: 0.16,
        arc: 0.0,
        colorHex: 0xffe05a,
        size: 1.35,
        onImpact: () => {
          vfx.spawnShockwave(pImp.x, 0.65, pImp.z, 0xffe05a, 2.3, 0.36);
          for (const h of plan.directHits) damageUnit(h.victim, h.dmg);
          for (const p of plan.pushes) applyPushStep(p);
          hitstopTimer = Math.max(hitstopTimer, 0.05);
          state.phase = "player";
          finishPlayerAction(plan);
        },
      });
    } else if (unit.type === "pulse") {
      audio.playPulseWave(pImp.x, pImp.z);
      state.phase = "animating";
      vfx.spawnProjectile({
        sx: pSrc.x, sy: 1.55, sz: pSrc.z,
        tx: pImp.x, ty: 0.35, tz: pImp.z,
        dur: 0.22,
        arc: 2.2,
        colorHex: 0xffd552,
        size: 1.45,
        onImpact: () => {
          vfx.spawnShockwave(pImp.x, 0.22, pImp.z, 0xffe472, 3.6, 0.48);
          vfx.spawnBurst(pImp.x, 0.4, pImp.z, 0xffe472, 22, 5.2, 1.0, 6.5);
          for (const h of plan.directHits) damageUnit(h.victim, h.dmg);
          for (const p of plan.pushes) applyPushStep(p);
          hitstopTimer = Math.max(hitstopTimer, 0.05);
          state.phase = "player";
          finishPlayerAction(plan);
        },
      });
    }
  }

  function finishPlayerAction(plan) {
    rebuildIntentVisuals();
    checkImmediateVictory();
    if (state.phase === "player") {
      state.lastActionSummary = plan.summary;
      state.bannerText = plan.pushes.some((p) => p.lavaKill)
        ? `★ LAVA INSTANT KILL! +300 · Select next unit or End Turn`
        : `${plan.summary} · Ready for next unit or End Turn`;
      state.bannerTone = "gold";
    }
    refreshTileHighlights();
    onStateChange?.();
  }

  function checkImmediateVictory() {
    if (state.gridHp <= 0 || !state.units.some((u) => u.team === "player" && u.alive)) {
      state.phase = "defeat";
      state.bannerText = "GRID LOST · Press Reset to defend again";
      state.bannerTone = "warn";
      clearGroup(intentGroup);
      audio.playOutcome(false);
      onStateChange?.();
      return true;
    }
    const enemiesAlive = state.units.some((u) => u.team === "enemy" && u.alive);
    if (!enemiesAlive && state.turn >= MAX_TURNS) {
      triggerVictory();
      return true;
    }
    return false;
  }

  function triggerVictory() {
    state.phase = "victory";
    state.score += state.gridHp * 250;
    state.bannerText = `GRID SAVED · 棋局大胜! Final Score ★${state.score}`;
    state.bannerTone = "gold";
    clearGroup(intentGroup);
    clearGroup(previewGroup);
    refreshTileHighlights();
    audio.playOutcome(true);
    // Immediate 24K golden celebration burst over all surviving spires
    for (const sp of state.spires) {
      if (!sp.alive) continue;
      const loc = gridToLocal(sp.col, sp.row);
      vfx.spawnBurst(loc.x, 2.2, loc.z, 0xffdd58, 28, 5.5, 1.15, 6.0);
      vfx.spawnShockwave(loc.x, 0.25, loc.z, 0xffe478, 3.8, 0.65);
    }
    onStateChange?.();
  }

  // ---- Interactive Unit Selection, Movement, Undo & Hover ----
  function selectPlayerUnit(unitId) {
    if (state.phase !== "player") return false;
    const u = getUnitById(unitId);
    if (!u || !u.alive || u.team !== "player") return false;
    if (u.acted) {
      state.bannerText = `${PLAYER_UNIT_DEFS[u.type].shortName} already acted this turn`;
      state.bannerTone = "info";
      onStateChange?.();
      return false;
    }
    state.selectedUnitId = u.id;
    state.hoverTile = null;
    clearGroup(previewGroup);
    const loc = gridToLocal(u.col, u.row);
    audio.playSelect(loc.x, loc.z);
    const def = PLAYER_UNIT_DEFS[u.type];
    state.bannerText = `${def.name}: ${def.skillDesc}`;
    state.bannerTone = "info";
    refreshTileHighlights();
    onStateChange?.();
    return true;
  }

  function cancelSelection() {
    state.selectedUnitId = null;
    state.hoverTile = null;
    clearGroup(previewGroup);
    refreshTileHighlights();
    state.bannerText = "Select a porcelain unit (1/2/3) or press End Turn (Space)";
    state.bannerTone = "info";
    onStateChange?.();
  }

  function undoMove() {
    if (state.phase !== "player") return false;
    // Undo currently selected unit's move, or find the latest unit that moved without acting
    let u = getUnitById(state.selectedUnitId);
    if (!u || !u.moveOrigin || u.acted) {
      u = state.units.find((x) => x.team === "player" && x.alive && x.moveOrigin && !x.acted);
    }
    if (!u || !u.moveOrigin) {
      state.bannerText = "No reversible move available (attack locks movement)";
      state.bannerTone = "info";
      onStateChange?.();
      return false;
    }
    const { col, row } = u.moveOrigin;
    u.col = col;
    u.row = row;
    u.moved = false;
    u.moveOrigin = null;
    const loc = gridToLocal(col, row);
    const rec = unitVisuals.get(u.id);
    if (rec) {
      rec.targetX = loc.x;
      rec.targetZ = loc.z;
    }
    state.selectedUnitId = u.id;
    state.hoverTile = null;
    clearGroup(previewGroup);
    audio.playSelect(loc.x, loc.z);
    state.bannerText = `Undid move for ${PLAYER_UNIT_DEFS[u.type].shortName}`;
    state.bannerTone = "info";
    refreshTileHighlights();
    onStateChange?.();
    return true;
  }

  function handleTileHover(col, row) {
    if (state.phase !== "player") return;
    if (col < 0 || row < 0) {
      state.hoverTile = null;
      clearGroup(previewGroup);
      return;
    }
    state.hoverTile = { col, row };
    rebuildPreviewVisuals();
  }

  function handleTileTap(col, row) {
    if (state.phase !== "player") return;
    const tappedUnit = getUnitAt(col, row);
    const sel = getUnitById(state.selectedUnitId);
    const key = tileKey(col, row);

    // 1. Clicking an active friendly unit (when not targeting it with Pulse) selects it!
    if (tappedUnit && tappedUnit.team === "player" && tappedUnit.id !== state.selectedUnitId) {
      if (!sel || !activeAttackSet.has(key)) {
        selectPlayerUnit(tappedUnit.id);
        return;
      }
    }

    // 2. If nothing selected yet, tapping an enemy inspects its threat
    if (!sel) {
      if (tappedUnit && tappedUnit.team === "enemy") {
        const def = ENEMY_UNIT_DEFS[tappedUnit.type];
        state.bannerText = `${def.name} (${tappedUnit.hp} HP) — Select a Kintsugi unit (1/2/3) to knock it back!`;
        state.bannerTone = "warn";
        onStateChange?.();
      }
      return;
    }

    // 3. Tapping own tile cancels selection
    if (sel.col === col && sel.row === row) {
      cancelSelection();
      return;
    }

    // 4. Prioritize attacking if tile is a valid attack target AND (unit already moved OR tile contains an enemy OR unit is Pulse hitting adjacent enemy!)
    const hasEnemyAtTarget = Boolean(tappedUnit && tappedUnit.team === "enemy");
    const isPulseEffectTile =
      sel.type === "pulse" &&
      activeAttackSet.has(key) &&
      (sel.moved ||
        hasEnemyAtTarget ||
        ORTHO_DIRS.some(([dx, dz]) => {
          const nu = getUnitAt(col + dx, row + dz);
          return nu && nu.team === "enemy";
        }));

    if (activeAttackSet.has(key) && (sel.moved || hasEnemyAtTarget || isPulseEffectTile)) {
      executePlayerSkill(sel, col, row);
      return;
    }

    // 5. Move to a reachable cyan-gold tile!
    if (activeMoveSet.has(key) && !sel.moved) {
      const fromCol = sel.col;
      const fromRow = sel.row;
      const pFrom = gridToLocal(fromCol, fromRow);
      const pTo = gridToLocal(col, row);

      sel.moveOrigin = { col: fromCol, row: fromRow };
      sel.col = col;
      sel.row = row;
      sel.moved = true;
      sel.yaw = Math.atan2(pTo.x - pFrom.x, pTo.z - pFrom.z);

      const rec = unitVisuals.get(sel.id);
      if (rec) {
        rec.targetX = pTo.x;
        rec.targetZ = pTo.z;
        rec.group.rotation.y = sel.yaw;
      }
      audio.playMoveDrop(pTo.x, pTo.z);
      vfx.spawnShockwave(pTo.x, 0.10, pTo.z, OST_PALETTE.moveTile, 1.55, 0.28);
      state.hoverTile = null;
      clearGroup(previewGroup);
      state.bannerText = `${PLAYER_UNIT_DEFS[sel.type].shortName} placed! Aim amber tile to knockback (or U to Undo)`;
      state.bannerTone = "info";
      refreshTileHighlights();
      onStateChange?.();
      return;
    }

    // 6. Fallback: allow firing at any valid empty attack tile (e.g., Archer firing down an open lane)
    if (activeAttackSet.has(key)) {
      executePlayerSkill(sel, col, row);
    }
  }

  // ---- Deterministic Enemy Turn Resolution + Next Wave Setup ----
  function assignFreshEnemyIntent(enemy) {
    const aliveSpires = state.spires.filter((s) => s.alive);
    const alivePlayers = state.units.filter((u) => u.team === "player" && u.alive);
    const targets = [...aliveSpires, ...alivePlayers];
    if (targets.length === 0) {
      enemy.intent = null;
      return;
    }

    if (enemy.type === "beetle") {
      // Try stepping up to 2 tiles toward nearest Spire or Player so it threatens an orthogonal neighbor!
      let bestMove = { col: enemy.col, row: enemy.row, target: null, score: -1e9 };
      const candidates = [{ col: enemy.col, row: enemy.row }];
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          const dist = Math.abs(c - enemy.col) + Math.abs(r - enemy.row);
          if (dist >= 1 && dist <= 2 && !isTileBlockedForMove(c, r)) {
            candidates.push({ col: c, row: r });
          }
        }
      }
      for (const pos of candidates) {
        for (const t of targets) {
          const d = Math.abs(pos.col - t.col) + Math.abs(pos.row - t.row);
          const isSpire = Boolean(t.label);
          let sc = -d * 10 + (isSpire ? 8 : 2);
          if (d === 1) sc += 50; // Adjacent attack lock!
          if (sc > bestMove.score) {
            bestMove = { col: pos.col, row: pos.row, target: t, score: sc };
          }
        }
      }
      if (bestMove.col !== enemy.col || bestMove.row !== enemy.row) {
        enemy.col = bestMove.col;
        enemy.row = bestMove.row;
        const loc = gridToLocal(enemy.col, enemy.row);
        const rec = unitVisuals.get(enemy.id);
        if (rec) {
          rec.targetX = loc.x;
          rec.targetZ = loc.z;
        }
      }
      // Lock orthogonal direction toward closest target
      const t = bestMove.target;
      let dx = 0;
      let dz = 1;
      if (Math.abs(t.col - enemy.col) >= Math.abs(t.row - enemy.row)) {
        dx = Math.sign(t.col - enemy.col) || 1;
        dz = 0;
      } else {
        dx = 0;
        dz = Math.sign(t.row - enemy.row) || 1;
      }
      enemy.intent = { kind: "melee", dx, dz, dmg: 1 };
      enemy.yaw = Math.atan2(dx, dz);
      const rec = unitVisuals.get(enemy.id);
      if (rec) rec.group.rotation.y = enemy.yaw;
    } else {
      // Artillery prefers locking onto an alive Spire (deterministic priority: West -> East -> Vanguard)
      const target = aliveSpires[0] || alivePlayers[0];
      const dx = target.col - enemy.col;
      const dz = target.row - enemy.row;
      enemy.intent = { kind: "artillery", dx, dz, dmg: 1 };
      enemy.yaw = Math.atan2(dx, dz);
      const rec = unitVisuals.get(enemy.id);
      if (rec) rec.group.rotation.y = enemy.yaw;
    }
  }

  function resolveSingleEnemyAttack(enemy) {
    if (!enemy.alive || !enemy.intent) return;
    const tc = enemy.col + enemy.intent.dx;
    const tr = enemy.row + enemy.intent.dz;
    const pFrom = gridToLocal(enemy.col, enemy.row);
    const pTo = gridToLocal(tc, tr);
    const rec = unitVisuals.get(enemy.id);

    const resolveImpact = () => {
      if (!inBounds(tc, tr)) {
        state.score += 50; // Completely pushed off-board!
        return;
      }
      const spire = getSpireAt(tc, tr);
      if (spire) {
        state.gridHp = Math.max(0, state.gridHp - 1);
        const spVis = spireVisuals.get(spire.id);
        if (spVis) spVis.hitFlash = 1.0;
        if (state.gridHp <= 0) {
          spire.alive = false;
          if (spVis) spVis.group.visible = false;
        }
        audio.playSpireHit(pTo.x, pTo.z);
        vfx.spawnBurst(pTo.x, 1.4, pTo.z, 0xff4048, 22, 5.2, 1.15, 8.5);
        vfx.spawnShockwave(pTo.x, 0.25, pTo.z, 0xff3648, 2.8, 0.45);
        shakeTimer = 0.24;
        shakeAmp = 0.22;
        return;
      }
      const victim = getUnitAt(tc, tr);
      if (victim) {
        if (victim.team === "enemy") {
          // FRIENDLY FIRE! Displaced enemy struck its own ally!
          state.friendlyFires += 1;
          state.score += 150;
          state.bannerText = "★ FRIENDLY FIRE! Enemy struck its own ally (+150)";
          state.bannerTone = "gold";
        }
        audio.playCollisionBump(pTo.x, pTo.z);
        damageUnit(victim, enemy.intent.dmg, "enemy_attack");
        vfx.spawnShockwave(pTo.x, 0.22, pTo.z, 0xff5038, 2.2, 0.36);
        return;
      }
      // Missed harmlessly into empty tile / lava / mountain!
      state.score += 50;
      vfx.spawnBurst(pTo.x, 0.3, pTo.z, 0xff8844, 8, 3.0, 0.75, 9.0);
    };

    if (enemy.intent.kind === "artillery") {
      audio.playShieldBash(pFrom.x, pFrom.z);
      vfx.spawnProjectile({
        sx: pFrom.x, sy: 1.85, sz: pFrom.z,
        tx: pTo.x, ty: 0.25, tz: pTo.z,
        dur: 0.24,
        arc: 3.4,
        colorHex: 0xff3b30,
        size: 1.3,
        onImpact: resolveImpact,
      });
    } else {
      audio.playCollisionBump(pFrom.x, pFrom.z);
      if (rec) {
        rec.lungeX = Math.sign(enemy.intent.dx) * 0.75;
        rec.lungeZ = Math.sign(enemy.intent.dz) * 0.75;
        rec.lungeT = 0.20;
      }
      resolveImpact();
    }
  }

  function startNextTurn() {
    if (checkImmediateVictory()) return;

    if (state.turn >= MAX_TURNS) {
      triggerVictory();
      return;
    }

    state.turn += 1;
    // Reset all living player units for the new turn
    for (const u of state.units) {
      if (u.team === "player" && u.alive) {
        u.moved = false;
        u.acted = false;
        u.moveOrigin = null;
      }
    }

    // Spawn deterministic turn reinforcements on open border tiles
    const wave = TURN_REINFORCEMENTS[state.turn] || [];
    for (const sp of wave) {
      const spot = sp.preferredSpawns.find(([c, r]) => !isTileBlockedForMove(c, r));
      if (!spot) continue;
      const newEnemy = {
        id: sp.id,
        team: "enemy",
        type: sp.type,
        col: spot[0],
        row: spot[1],
        hp: sp.hp,
        maxHp: sp.hp,
        alive: true,
        moved: false,
        acted: false,
        moveOrigin: null,
        yaw: 0,
        intent: null,
      };
      state.units.push(newEnemy);
      const vis = createUnitVisual(newEnemy);
      const loc = gridToLocal(newEnemy.col, newEnemy.row);
      vis.posY = 2.6; // Dramatic drop-in arrival from above
      vfx.spawnShockwave(loc.x, 0.14, loc.z, 0xff3848, 2.2, 0.45);
    }

    // Reposition surviving enemies & lock fresh 100% transparent intents!
    for (const u of state.units) {
      if (u.team === "enemy" && u.alive) {
        assignFreshEnemyIntent(u);
      }
    }

    state.phase = "player";
    state.selectedUnitId = null;
    state.hoverTile = null;
    rebuildIntentVisuals();
    refreshTileHighlights();
    audio.playTurnChime();
    state.bannerText = `TURN ${state.turn}/${MAX_TURNS} — Red locks updated! Outmaneuver & protect the Spires`;
    state.bannerTone = "info";
    onStateChange?.();
  }

  function endPlayerTurn() {
    if (state.phase !== "player") return false;
    state.selectedUnitId = null;
    state.hoverTile = null;
    clearGroup(previewGroup);
    refreshTileHighlights();
    state.phase = "animating";
    state.bannerText = "Enemy Phase — Resolving red optical locks...";
    state.bannerTone = "warn";
    onStateChange?.();

    const aliveEnemies = state.units.filter((u) => u.team === "enemy" && u.alive);
    animQueue = [];
    for (const e of aliveEnemies) {
      animQueue.push({ delay: 0.26, fn: () => resolveSingleEnemyAttack(e) });
    }
    animQueue.push({
      delay: 0.34,
      fn: () => startNextTurn(),
    });
    return true;
  }

  /** Helper: automatically preview the highest-impact target for the selected unit (useful for tactile button / accessibility) */
  function previewBestTarget() {
    const sel = getUnitById(state.selectedUnitId) || state.units.find((u) => u.team === "player" && u.alive && !u.acted);
    if (!sel) return false;
    if (state.selectedUnitId !== sel.id) selectPlayerUnit(sel.id);
    let best = null;
    let bestScore = -1;
    for (const k of activeAttackSet) {
      const [c, r] = k.split(",").map(Number);
      const plan = planSkill(sel, c, r);
      const sc =
        plan.pushes.filter((p) => p.lavaKill).length * 100 +
        plan.pushes.filter((p) => p.bump).length * 40 +
        plan.pushes.length * 20 +
        plan.directHits.length * 10;
      if (sc > bestScore) {
        bestScore = sc;
        best = { col: c, row: r };
      }
    }
    if (best) {
      handleTileHover(best.col, best.row);
      return true;
    }
    return false;
  }

  // ---- Initial Hydration (Idempotent across app.worlds.reload()!) ----
  function hydrateFromState() {
    buildInteractiveTileGrid();
    for (const sp of state.spires) createSpireVisual(sp);
    for (const u of state.units) createUnitVisual(u);
    rebuildIntentVisuals();
    refreshTileHighlights();
    if (state.hoverTile) rebuildPreviewVisuals();
    onStateChange?.();
  }

  // ---- Per-Frame Update Loop ----
  function update(dt, t) {
    // 50ms crisp combat hitstop freeze
    if (hitstopTimer > 0) {
      hitstopTimer = Math.max(0, hitstopTimer - dt);
      vfx.updateUnitHealthArcs(unitVisuals.values(), t);
      return;
    }

    // Subtle board micro-shake on heavy shield bash / lava kill
    if (shakeTimer > 0) {
      shakeTimer = Math.max(0, shakeTimer - dt);
      const k = shakeTimer / 0.24;
      stageLogical.position.set(
        (Math.random() - 0.5) * shakeAmp * k,
        (Math.random() - 0.5) * shakeAmp * 0.5 * k,
        (Math.random() - 0.5) * shakeAmp * k
      );
    } else if (stageLogical.position.lengthSq() > 1e-6) {
      stageLogical.position.set(0, 0, 0);
    }

    // Advance scheduled enemy turn animation steps
    if (animQueue.length > 0) {
      animQueue[0].delay -= dt;
      if (animQueue[0].delay <= 0) {
        const job = animQueue.shift();
        job.fn();
      }
    }

    // Animate instanced tile highlight frames (1 draw call total!)
    syncTileInstances(t);

    // Smooth unit movement, selected graceful levitation, knockback lunge & lava sink!
    const lerpK = Math.min(1, dt * 14.0);
    for (const rec of unitVisuals.values()) {
      const u = rec.unit;

      if (rec.sinkTimer > 0) {
        rec.sinkTimer = Math.max(0, rec.sinkTimer - dt);
        rec.posX += (rec.targetX - rec.posX) * lerpK;
        rec.posZ += (rec.targetZ - rec.posZ) * lerpK;
        rec.posY -= dt * 3.8; // Sink dramatically into molten basalt chasm!
        rec.group.position.set(rec.posX, rec.posY, rec.posZ);
        rec.group.rotation.x += dt * 4.2;
        if (rec.sinkTimer <= 0) rec.group.visible = false;
      } else if (u.alive) {
        rec.posX += (rec.targetX - rec.posX) * lerpK;
        rec.posZ += (rec.targetZ - rec.posZ) * lerpK;

        // Selected porcelain unit gracefully levitates above its basalt tile!
        const isSelected = state.selectedUnitId === u.id && state.phase === "player";
        const desiredY = isSelected ? 0.44 + Math.sin(t * 4.4) * 0.075 : 0.0;
        rec.posY += (desiredY - rec.posY) * lerpK;

        let lx = 0;
        let lz = 0;
        if (rec.lungeT > 0) {
          rec.lungeT = Math.max(0, rec.lungeT - dt);
          const wave = Math.sin((rec.lungeT / 0.22) * Math.PI);
          lx = rec.lungeX * wave;
          lz = rec.lungeZ * wave;
        }
        rec.group.position.set(rec.posX + lx, rec.posY, rec.posZ + lz);
      }

      // HitFlash & Acted Dim shader uniforms
      if (rec.hitFlash > 0) rec.hitFlash = Math.max(0, rec.hitFlash - dt * 4.8);
      const dimVal = u.team === "player" && u.acted ? 0.65 : 0.0;
      for (const un of rec.uniformsList) {
        un.uHitFlash.value = rec.hitFlash;
        un.uDimFactor.value = dimVal;
      }
    }

    // Gentle spire crystal glow pulse & hit flash recovery
    for (const spv of spireVisuals.values()) {
      if (spv.hitFlash > 0) spv.hitFlash = Math.max(0, spv.hitFlash - dt * 3.8);
      for (const un of spv.uniformsList) un.uHitFlash.value = spv.hitFlash;
      spv.group.rotation.y = Math.sin(t * 0.65 + spv.spire.col) * 0.08;
    }

    // Periodic golden celebration sparks on Victory
    if (state.phase === "victory") {
      victoryFireworkTimer -= dt;
      if (victoryFireworkTimer <= 0) {
        victoryFireworkTimer = 0.85;
        const rx = (Math.random() - 0.5) * 9.0;
        const rz = (Math.random() - 0.5) * 9.0;
        vfx.spawnBurst(rx, 2.4, rz, 0xffdd55, 16, 4.4, 0.95, 5.5);
      }
    }

    vfx.updateUnitHealthArcs(unitVisuals.values(), t);
    vfx.update(dt, t);
  }

  return {
    hydrateFromState,
    selectPlayerUnit,
    cancelSelection,
    undoMove,
    endPlayerTurn,
    handleTileHover,
    handleTileTap,
    previewBestTarget,
    update,
    // Read-only diagnostics for Gate 2 verification
    getActiveMoveSet: () => Array.from(activeMoveSet),
    getActiveAttackSet: () => Array.from(activeAttackSet),
    getPreviewChildCount: () => lastPreviewCount,
    getIntentChildCount: () => lastIntentCount,
  };
}
