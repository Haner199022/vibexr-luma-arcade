// Framework-Native House UI Tactical Console (strictly compliant with vibeXR rules U9/U10/U15/U16/U18/U23)
// - Built exclusively with ctx.panel / ctx.button / ctx.label (black board, white lines, handle bar intact)
// - Zero overlapping controls, verified metric grid with clear group headings and primary top action
// - Scales cleanly for VITURE Luma Ultra OST readability without breaking handle distance-scaling contract

import { SKY_LANTERN_MAX_ENERGY, TOWER_DEFS, WAVES } from "./config.js";

function createDynamicReadoutStrip(THREE, w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = Math.round(768 * (h / w));
  const g = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.name = "hud-status-readout";
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;

  let lastText = "";
  function update(line1, line2 = "", accent = "#ffd166") {
    const key = `${line1}|${line2}|${accent}`;
    if (key === lastText) return;
    lastText = key;
    const cw = canvas.width;
    const ch = canvas.height;
    g.clearRect(0, 0, cw, ch);

    // Subtle crisp border pill matching House UI aesthetic
    g.fillStyle = "rgba(10, 12, 16, 0.92)";
    g.strokeStyle = "rgba(255, 255, 255, 0.65)";
    g.lineWidth = 3;
    const r = 14;
    g.beginPath();
    g.roundRect(4, 4, cw - 8, ch - 8, r);
    g.fill();
    g.stroke();

    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.font = "700 34px system-ui, -apple-system, sans-serif";
    g.fillText(line1, cw / 2, line2 ? ch * 0.34 : ch * 0.52);

    if (line2) {
      g.fillStyle = accent;
      g.font = "600 24px system-ui, -apple-system, sans-serif";
      g.fillText(line2, cw / 2, ch * 0.72);
    }
    tex.needsUpdate = true;
  }

  return { mesh, update };
}

export function createTacticalConsole({ ctx, state, sim, audio, ostMode, onReset }) {
  const T = ctx.THREE;
  // Crisp, generous metric dimensions verified for zero overlap and high OST visual-angle legibility (rules U10/U18)
  const W = 0.308;
  const H = 0.365;

  const panel = ctx.panel("Lantern Guard · XR", { w: W, h: H, handle: true });
  panel.root.name = "tactical-console-panel";

  // Rules U15: Inert ray-stopping backing collider behind all buttons (z = -0.008)
  const blocker = new T.Mesh(
    new T.PlaneGeometry(W, H),
    new T.MeshBasicMaterial({ visible: false })
  );
  blocker.name = "console-ray-blocker";
  blocker.position.z = -0.008;
  panel.root.add(blocker);
  ctx.add(blocker, { near: false, far: true, highlight: false });

  // Status readout strip at top (below native title)
  const readout = createDynamicReadoutStrip(T, W - 0.022, 0.050);
  readout.mesh.position.set(0, 0.125, 0.002);
  panel.root.add(readout.mesh);

  const allButtons = [];
  function placeButton(btn, x, y, name) {
    btn.root.name = name;
    btn.root.position.set(x, y, 0.002);
    panel.root.add(btn.root);
    allButtons.push(btn);
    return btn;
  }

  function addHeading(text, y) {
    const lbl = ctx.label(text, { height: 0.015, color: "#cbd2dc" });
    lbl.name = `heading:${text}`;
    lbl.userData.noCollider = true;
    lbl.userData.noHighlight = true;
    lbl.position.set(0, y, 0.002);
    panel.root.add(lbl);
    return lbl;
  }

  // Primary Action Row (rules U23: larger primary action on its own top row)
  const btnPrimary = placeButton(
    ctx.button("Start Wave 1", {
      w: W - 0.024,
      h: 0.042,
      fontSize: 38,
      onClick: () => {
        if (state.phase === "victory" || state.phase === "defeat") {
          onReset?.();
        } else if (state.phase === "wave") {
          sim.toggleSpeed();
        } else {
          sim.startNextWave();
        }
      },
    }),
    0,
    0.072,
    "btn-primary-wave"
  );

  // 3-column grid: width 0.088, center step 0.097 -> clean 9 mm horizontal gap, 0 overlap!
  const colW = 0.088;
  const colH = 0.036;
  const colXs = [-0.097, 0, 0.097];

  // Group 1: BUILD TOWERS
  addHeading("BUILD TOWERS", 0.036);
  const btnArrow = placeButton(
    ctx.button(`Arrow ${TOWER_DEFS.arrow.cost}`, {
      w: colW, h: colH, fontSize: 34, toggle: true, value: state.selectedTowerType === "arrow",
      onClick: () => sim.selectTowerType("arrow"),
    }),
    colXs[0], 0.006, "btn-build-arrow"
  );
  const btnFrost = placeButton(
    ctx.button(`Frost ${TOWER_DEFS.frost.cost}`, {
      w: colW, h: colH, fontSize: 34, toggle: true, value: state.selectedTowerType === "frost",
      onClick: () => sim.selectTowerType("frost"),
    }),
    colXs[1], 0.006, "btn-build-frost"
  );
  const btnCannon = placeButton(
    ctx.button(`Cannon ${TOWER_DEFS.cannon.cost}`, {
      w: colW, h: colH, fontSize: 33, toggle: true, value: state.selectedTowerType === "cannon",
      onClick: () => sim.selectTowerType("cannon"),
    }),
    colXs[2], 0.006, "btn-build-cannon"
  );

  // Group 2: TACTICS & SKY LANTERN
  addHeading("TACTICS & SKILL", -0.029);
  const btnUpgrade = placeButton(
    ctx.button("Upgrade", {
      w: colW, h: colH, fontSize: 34,
      onClick: () => sim.upgradeSelectedTower(),
    }),
    colXs[0], -0.060, "btn-upgrade"
  );
  const btnSell = placeButton(
    ctx.button("Sell", {
      w: colW, h: colH, fontSize: 34,
      onClick: () => sim.sellSelectedTower(),
    }),
    colXs[1], -0.060, "btn-sell"
  );
  const btnSkyLantern = placeButton(
    ctx.button("Sky Fire", {
      w: colW, h: colH, fontSize: 34, toggle: true, value: true,
      onClick: () => sim.triggerSkyLanternStrike(),
    }),
    colXs[2], -0.060, "btn-sky-lantern"
  );

  // Group 3: SETTINGS
  addHeading("SETTINGS", -0.095);
  const btnSpeed = placeButton(
    ctx.button("1x", {
      w: colW, h: colH, fontSize: 35, toggle: true, value: false,
      onClick: () => sim.toggleSpeed(),
    }),
    colXs[0], -0.126, "btn-speed"
  );
  const btnMusic = placeButton(
    ctx.button("Music", {
      w: colW, h: colH, fontSize: 34, toggle: true, value: state.musicEnabled,
      onClick: (v) => {
        state.musicEnabled = v;
        audio?.setMusicEnabled(v);
        sync();
      },
    }),
    colXs[1], -0.126, "btn-music"
  );
  const btnReset = placeButton(
    ctx.button("Reset", {
      w: colW, h: colH, fontSize: 34,
      onClick: () => onReset?.(),
    }),
    colXs[2], -0.126, "btn-reset"
  );

  // Apply gentle OST scale boost on panel root while preserving handle contract
  if (ostMode) {
    panel.root.scale.setScalar(1.08);
  }

  function sync() {
    const waveDisp = Math.min(state.waveIndex + 1, WAVES.length);
    const l1 = `${state.gold}G   ♥ ${state.lives}   W${waveDisp}/${WAVES.length}   ★${state.score}`;
    const accent =
      state.bannerTone === "warn" ? "#ff6b78" : state.bannerTone === "gold" ? "#ffd166" : "#7ef5ff";
    readout.update(l1, state.bannerText, accent);

    // Primary button label
    if (state.phase === "victory") {
      btnPrimary.setLabel("VICTORY · Play Again");
    } else if (state.phase === "defeat") {
      btnPrimary.setLabel("DEFEAT · Try Again");
    } else if (state.phase === "wave") {
      const rem = state.enemies.length + state.spawnQueue.length;
      btnPrimary.setLabel(`Wave ${waveDisp} (${rem} left) · ${state.speedMul}x`);
    } else {
      btnPrimary.setLabel(`Start Wave ${waveDisp}`);
    }

    // Mutually exclusive tower selection toggles
    btnArrow.setValue(state.selectedTowerType === "arrow");
    btnFrost.setValue(state.selectedTowerType === "frost");
    btnCannon.setValue(state.selectedTowerType === "cannon");

    // Selected tower upgrade / sell labels
    const selTower = state.selectedPadId >= 0 ? state.towers[state.selectedPadId] : null;
    if (selTower) {
      const uCost = sim.getUpgradeCost(selTower);
      btnUpgrade.setLabel(uCost !== null ? `Up ${uCost}G` : "Max Lv.3");
      btnSell.setLabel(`Sell +${Math.round(selTower.invested * 0.7)}`);
    } else {
      btnUpgrade.setLabel("Upgrade");
      btnSell.setLabel("Sell");
    }

    // Sky Lantern ultimate readiness
    const pct = Math.floor((state.skyEnergy / SKY_LANTERN_MAX_ENERGY) * 100);
    btnSkyLantern.setValue(pct >= 100);
    btnSkyLantern.setLabel(pct >= 100 ? "Sky Fire!" : `Fire ${pct}%`);

    // Speed & Music toggles
    btnSpeed.setValue(state.speedMul === 2);
    btnSpeed.setLabel(state.speedMul === 2 ? "2x" : "1x");
    btnMusic.setValue(state.musicEnabled);
  }

  sync();

  return {
    panel,
    buttons: {
      btnPrimary,
      btnArrow,
      btnFrost,
      btnCannon,
      btnUpgrade,
      btnSell,
      btnSkyLantern,
      btnSpeed,
      btnMusic,
      btnReset,
    },
    allButtons,
    sync,
  };
}
