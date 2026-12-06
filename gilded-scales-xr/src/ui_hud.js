// Framework-Native House UI Alchemy Console (100% vibeXR rules U9/U10/U15/U16/U18/U23 compliant)
// - Built exclusively with ctx.panel / ctx.button / ctx.label (black board, white lines, handle bar intact)
// - Inert ray-stopping backing plane at z = -0.008 (rules U15)
// - Compact 5-button layout: generous spacing, minimal draw calls, ZERO overlapping buttons, all 4 corners inside 1280x720

import { MASTERS, SCALE_WIN_THRESHOLD } from "./config.js";

function createStatusReadout(THREE, w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = Math.round(768 * (h / w));
  const g = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.name = "hud-alchemy-readout";
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;

  let lastKey = "";
  function update(line1, line2, accent = "#ffd166") {
    const key = `${line1}|${line2}|${accent}`;
    if (key === lastKey) return;
    lastKey = key;
    const cw = canvas.width;
    const ch = canvas.height;
    g.clearRect(0, 0, cw, ch);

    g.fillStyle = "rgba(10, 12, 16, 0.94)";
    g.strokeStyle = "rgba(255, 255, 255, 0.72)";
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(4, 4, cw - 8, ch - 8, 14);
    g.fill();
    g.stroke();

    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.font = "700 35px system-ui, -apple-system, sans-serif";
    g.fillText(line1, cw / 2, ch * 0.34);

    g.fillStyle = accent;
    g.font = "600 24px system-ui, -apple-system, sans-serif";
    g.fillText(line2, cw / 2, ch * 0.72);

    tex.needsUpdate = true;
  }
  return { mesh, update };
}

export function createAlchemyConsole({ ctx, state, sim, audio, ostMode, onReset }) {
  const T = ctx.THREE;
  // Crisp compact metric panel: fits 100% inside 1280x720 desktop & 52° VITURE OST with generous margins
  const W = 0.278;
  const H = 0.296;

  const panel = ctx.panel("Gilded Scales · XR", { w: W, h: H, handle: true });
  panel.root.name = "alchemy-console-panel";

  // Inert ray-stopping backing collider (z = -0.008, rules U15)
  const blocker = new T.Mesh(
    new T.PlaneGeometry(W, H),
    new T.MeshBasicMaterial({ visible: false })
  );
  blocker.name = "console-ray-blocker";
  blocker.position.z = -0.008;
  panel.root.add(blocker);
  ctx.add(blocker, { near: false, far: true, highlight: false });

  // Live Status Readout Strip
  const readout = createStatusReadout(T, W - 0.020, 0.052);
  readout.mesh.position.set(0, 0.094, 0.002);
  panel.root.add(readout.mesh);

  const allButtons = [];
  function placeBtn(btn, x, y, name) {
    btn.root.name = name;
    btn.root.position.set(x, y, 0.002);
    panel.root.add(btn.root);
    allButtons.push(btn);
    return btn;
  }

  function addHeading(text, y) {
    const lbl = ctx.label(text, { height: 0.014, color: "#cbd2dc" });
    lbl.name = `heading:${text}`;
    lbl.userData.noCollider = true;
    lbl.userData.noHighlight = true;
    lbl.position.set(0, y, 0.002);
    panel.root.add(lbl);
    return lbl;
  }

  // Primary Action Row (rules U23: single prominent top action)
  const btnPrimary = placeBtn(
    ctx.button("Ring Bell · Settle", {
      w: W - 0.022,
      h: 0.044,
      fontSize: 36,
      onClick: () => {
        audio.ensure();
        if (state.phase === "victory" || state.phase === "defeat") {
          onReset?.();
        } else if (state.phase === "reward") {
          sim.claimReward(0);
        } else if (state.phase === "play") {
          sim.ringBell();
        }
      },
    }),
    0,
    0.036,
    "btn-primary-bell"
  );

  // 2-Column Tactile Grid (10mm horizontal clearance -> 0 overlap)
  const halfW = 0.120;
  const rowH = 0.038;

  // Group 1: ALCHEMY TACTICS
  addHeading("ALCHEMY TACTICS", -0.002);
  const btnSmartPlay = placeBtn(
    ctx.button("Auto Play", {
      w: halfW,
      h: rowH,
      fontSize: 33,
      onClick: () => {
        audio.ensure();
        if (state.phase === "reward") sim.claimReward(1);
        else sim.smartPlayNextCard();
      },
    }),
    -0.066,
    -0.036,
    "btn-smart-play"
  );

  const btnRecall = placeBtn(
    ctx.button("Recall Card", {
      w: halfW,
      h: rowH,
      fontSize: 33,
      onClick: () => {
        audio.ensure();
        if (state.phase === "reward") sim.claimReward(2);
        else sim.recallLastCard();
      },
    }),
    0.066,
    -0.036,
    "btn-recall-or-draft"
  );

  // Group 2: SETTINGS
  addHeading("SETTINGS", -0.074);
  const btnMusic = placeBtn(
    ctx.button("Music", {
      w: halfW,
      h: rowH,
      fontSize: 33,
      toggle: true,
      value: state.musicEnabled,
      onClick: (v) => {
        state.musicEnabled = v;
        audio?.setMusicEnabled(v);
        sync();
      },
    }),
    -0.066,
    -0.108,
    "btn-music"
  );

  const btnReset = placeBtn(
    ctx.button("Reset Run", {
      w: halfW,
      h: rowH,
      fontSize: 33,
      onClick: () => onReset?.(),
    }),
    0.066,
    -0.108,
    "btn-reset"
  );

  if (ostMode) {
    panel.root.scale.setScalar(1.06);
  }

  function sync() {
    const master = MASTERS[Math.min(state.stageIndex, MASTERS.length - 1)];
    const sign = state.scaleBalance > 0 ? `+${state.scaleBalance}` : `${state.scaleBalance}`;
    const relicStr = state.relics.length > 0 ? `  ✦${state.relics.length}` : "";
    const l1 = `S${master.stage}/3  ⚖ ${sign}/${SCALE_WIN_THRESHOLD}  ⚡ ${state.aether}/${state.maxAether}${relicStr}`;
    const accent =
      state.bannerTone === "warn"
        ? "#ff5c78"
        : state.bannerTone === "emerald"
        ? "#3de8c4"
        : "#ffd166";
    readout.update(l1, state.bannerText, accent);

    if (state.phase === "victory") {
      btnPrimary.setLabel("GRAND ALCHEMIST · Again");
      btnSmartPlay.setLabel("Best " + state.lastComboScore);
      btnRecall.setLabel("3/3 Cleared");
    } else if (state.phase === "defeat") {
      btnPrimary.setLabel("SCALES TIPPED · Retry");
      btnSmartPlay.setLabel("Stage " + master.stage);
      btnRecall.setLabel("Try Again");
    } else if (state.phase === "reward") {
      const rc = state.rewardChoices || [];
      btnPrimary.setLabel(rc[0] ? `Pick #1: ${rc[0].titleZh}` : "Pick Reward #1");
      btnSmartPlay.setLabel(rc[1] ? `#2 ${rc[1].titleZh.slice(0, 4)}` : "Pick #2");
      btnRecall.setLabel(rc[2] ? `#3 ${rc[2].titleZh.slice(0, 4)}` : "Pick #3");
    } else if (state.phase === "resolving") {
      btnPrimary.setLabel(`Combo ×${state.lastMultiplier} · Settling...`);
      btnSmartPlay.setLabel("Resolving");
      btnRecall.setLabel("Hold...");
    } else {
      const placed = state.playerSlots.filter(Boolean).length;
      btnPrimary.setLabel(placed > 0 ? `Ring Bell (${placed} cards)` : "Ring Bell · Settle");
      btnSmartPlay.setLabel("Auto Play");
      btnRecall.setLabel("Recall Card");
    }

    btnMusic.setValue(state.musicEnabled);
  }

  sync();

  return {
    panel,
    buttons: {
      btnPrimary,
      btnSmartPlay,
      btnRecall,
      btnMusic,
      btnReset,
    },
    allButtons,
    sync,
  };
}
