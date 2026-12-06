// Framework-Native House UI Tactical Console (strictly compliant with vibeXR U9/U10/U15/U16/U18/U23)
// Built exclusively with ctx.panel / ctx.button / ctx.label; zero overlap, inert ray blocker z = -0.008.

import { PLAYER_UNIT_DEFS } from "./config.js";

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
  mesh.name = "hud-status-readout";
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;

  let lastKey = "";
  function update(line1, line2, accent = "#ffd866") {
    const key = `${line1}|${line2}|${accent}`;
    if (key === lastKey) return;
    lastKey = key;

    const cw = canvas.width;
    const ch = canvas.height;
    g.clearRect(0, 0, cw, ch);

    g.fillStyle = "rgba(8, 10, 14, 0.94)";
    g.strokeStyle = "rgba(255, 255, 255, 0.72)";
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(4, 4, cw - 8, ch - 8, 14);
    g.fill();
    g.stroke();

    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.font = "700 32px system-ui, -apple-system, sans-serif";
    g.fillText(line1, cw / 2, ch * 0.33);

    g.fillStyle = accent;
    g.font = "600 22px system-ui, -apple-system, sans-serif";
    const clipped = line2.length > 52 ? line2.slice(0, 51) + "…" : line2;
    g.fillText(clipped, cw / 2, ch * 0.72);

    tex.needsUpdate = true;
  }

  return { mesh, update };
}

export function createTacticalConsole({ ctx, state, engine, audio, ostMode, onReset }) {
  const T = ctx.THREE;
  const W = 0.308;
  const H = 0.365;

  const panel = ctx.panel("金缮棋阵 · Tactics", { w: W, h: H, handle: true });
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

  // Live tactical status readout strip
  const readout = createStatusReadout(T, W - 0.022, 0.052);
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

  // Primary Top Action (Rules U23: largest action leads on its own top row)
  const btnEndTurn = placeButton(
    ctx.button("End Turn (Space)", {
      w: W - 0.024,
      h: 0.042,
      fontSize: 36,
      onClick: () => {
        audio?.ensure();
        if (state.phase === "victory" || state.phase === "defeat") {
          onReset?.();
        } else {
          engine.endPlayerTurn();
        }
      },
    }),
    0,
    0.072,
    "btn-end-turn"
  );

  // Group 1: KINTSUGI SQUAD (3 spacious columns, 9 mm gap, 0 overlap)
  addHeading("KINTSUGI SQUAD (1 / 2 / 3)", 0.036);
  const col3W = 0.088;
  const rowH = 0.036;
  const col3Xs = [-0.097, 0, 0.097];

  const btnWarden = placeButton(
    ctx.button("1 Warden", {
      w: col3W, h: rowH, fontSize: 33, toggle: true, value: false,
      onClick: () => {
        audio?.ensure();
        engine.selectPlayerUnit("warden");
      },
    }),
    col3Xs[0], 0.006, "btn-unit-warden"
  );
  const btnArcher = placeButton(
    ctx.button("2 Archer", {
      w: col3W, h: rowH, fontSize: 33, toggle: true, value: false,
      onClick: () => {
        audio?.ensure();
        engine.selectPlayerUnit("archer");
      },
    }),
    col3Xs[1], 0.006, "btn-unit-archer"
  );
  const btnPulse = placeButton(
    ctx.button("3 Pulse", {
      w: col3W, h: rowH, fontSize: 33, toggle: true, value: false,
      onClick: () => {
        audio?.ensure();
        engine.selectPlayerUnit("pulse");
      },
    }),
    col3Xs[2], 0.006, "btn-unit-pulse"
  );

  // Group 2: TACTICAL COMMANDS (2 spacious columns, 12 mm gap)
  addHeading("TACTICAL COMMANDS", -0.029);
  const col2W = 0.134;
  const col2Xs = [-0.073, 0.073];

  const btnUndo = placeButton(
    ctx.button("Undo Move (U)", {
      w: col2W, h: rowH, fontSize: 33,
      onClick: () => {
        audio?.ensure();
        engine.undoMove();
      },
    }),
    col2Xs[0], -0.060, "btn-undo-move"
  );
  const btnPreview = placeButton(
    ctx.button("Aim Best", {
      w: col2W, h: rowH, fontSize: 33,
      onClick: () => {
        audio?.ensure();
        engine.previewBestTarget();
      },
    }),
    col2Xs[1], -0.060, "btn-aim-best"
  );

  // Group 3: SETTINGS (2 spacious columns)
  addHeading("SETTINGS", -0.095);
  const btnMusic = placeButton(
    ctx.button("Music", {
      w: col2W, h: rowH, fontSize: 34, toggle: true, value: state.musicEnabled,
      onClick: (v) => {
        state.musicEnabled = v;
        audio?.setMusicEnabled(v);
        sync();
      },
    }),
    col2Xs[0], -0.126, "btn-music"
  );
  const btnReset = placeButton(
    ctx.button("Reset (R)", {
      w: col2W, h: rowH, fontSize: 34,
      onClick: () => {
        audio?.ensure();
        onReset?.();
      },
    }),
    col2Xs[1], -0.126, "btn-reset"
  );

  if (ostMode) {
    panel.root.scale.setScalar(1.06);
  }

  function sync() {
    const gridBars = "◆".repeat(state.gridHp) + "◇".repeat(Math.max(0, state.maxGridHp - state.gridHp));
    const line1 = `TURN ${state.turn}/${state.maxTurns}   GRID ${gridBars}   ★${state.score}`;
    const accent =
      state.bannerTone === "warn" ? "#ff6870" : state.bannerTone === "gold" ? "#ffd866" : "#64f5dc";
    readout.update(line1, state.bannerText, accent);

    if (state.phase === "victory") {
      btnEndTurn.setLabel("GRID SAVED · Play Again");
    } else if (state.phase === "defeat") {
      btnEndTurn.setLabel("GRID LOST · Try Again");
    } else if (state.phase === "animating") {
      btnEndTurn.setLabel("Resolving Turn...");
    } else {
      const readyCount = state.units.filter((u) => u.team === "player" && u.alive && !u.acted).length;
      btnEndTurn.setLabel(readyCount === 0 ? "End Turn (All Acted)" : `End Turn (${readyCount} Ready)`);
    }

    const syncUnitBtn = (btn, id, hotkey) => {
      const u = state.units.find((x) => x.id === id);
      const short = PLAYER_UNIT_DEFS[id].shortName;
      btn.setValue(state.selectedUnitId === id);
      if (!u || !u.alive) btn.setLabel(`${hotkey} Down`);
      else if (u.acted) btn.setLabel(`${short} ✓`);
      else btn.setLabel(`${hotkey} ${short}`);
    };
    syncUnitBtn(btnWarden, "warden", "1");
    syncUnitBtn(btnArcher, "archer", "2");
    syncUnitBtn(btnPulse, "pulse", "3");

    const canUndo = state.units.some((u) => u.team === "player" && u.alive && u.moveOrigin && !u.acted);
    btnUndo.setLabel(canUndo ? "Undo Move ✓" : "Undo Move");
    btnMusic.setValue(state.musicEnabled);
  }

  sync();

  return {
    panel,
    buttons: {
      btnEndTurn,
      btnWarden,
      btnArcher,
      btnPulse,
      btnUndo,
      btnPreview,
      btnMusic,
      btnReset,
    },
    allButtons,
    sync,
  };
}
