// ASTROLABE ZERO — Framework-Native House UI Control Deck (vibeXR rules U9/U10/U15/U16/U18/U23)
// - Built exclusively with ctx.panel / ctx.button / ctx.label
// - Inert ray-stopping backplate at z = -0.008 (highlight: false)
// - Generous non-overlapping buttons (w >= 0.088, h >= 0.036, fontSize >= 32)
// - Positioned cleanly in lower-right ergonomic zone without occluding the astrolabe hero!

import { PRISM_DEFS } from "./config.js";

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
  function update(line1, line2 = "", accent = "#7ef5ff") {
    const key = `${line1}|${line2}|${accent}`;
    if (key === lastKey) return;
    lastKey = key;
    const cw = canvas.width;
    const ch = canvas.height;
    g.clearRect(0, 0, cw, ch);

    g.fillStyle = "rgba(8, 11, 16, 0.94)";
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
    g.fillText(line1, cw / 2, line2 ? ch * 0.34 : ch * 0.52);

    if (line2) {
      g.fillStyle = accent;
      g.font = "600 22px system-ui, -apple-system, sans-serif";
      g.fillText(line2, cw / 2, ch * 0.73);
    }
    tex.needsUpdate = true;
  }

  return { mesh, update };
}

export function createAstrolabeConsole({ ctx, state, puzzle, audio, ostMode, onReset }) {
  const T = ctx.THREE;
  const W = 0.312;
  const H = 0.368;

  const panel = ctx.panel("ASTROLABE ZERO", { w: W, h: H, handle: true });
  panel.root.name = "astrolabe-console-panel";

  // Rules U15: Inert ray-stopping backing collider behind all buttons (z = -0.008)
  const blocker = new T.Mesh(
    new T.PlaneGeometry(W, H),
    new T.MeshBasicMaterial({ visible: false })
  );
  blocker.name = "console-ray-blocker";
  blocker.position.z = -0.008;
  panel.root.add(blocker);
  ctx.add(blocker, { near: false, far: true, highlight: false });

  // Top telemetry readout strip
  const readout = createStatusReadout(T, W - 0.022, 0.050);
  readout.mesh.position.set(0, 0.126, 0.002);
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
    const lbl = ctx.label(text, { height: 0.0145, color: "#cbd5e1" });
    lbl.name = `heading:${text}`;
    lbl.userData.noCollider = true;
    lbl.userData.noHighlight = true;
    lbl.position.set(0, y, 0.002);
    panel.root.add(lbl);
    return lbl;
  }

  // Primary Action Row (rules U23: larger primary action on its own top row)
  const btnPrimary = placeButton(
    ctx.button("Align Next Ring", {
      w: W - 0.024,
      h: 0.042,
      fontSize: 36,
      onClick: () => {
        audio.ensure();
        if (state.unlocked) {
          onReset?.();
        } else if (state.act === 3) {
          puzzle.triggerCoreResonance();
        } else if (state.act === 2) {
          if (!state.prismDeployed) {
            puzzle.deployDrawerPrism();
          } else {
            const idx = state.prismSteps.findIndex((s) => s !== 0);
            puzzle.rotatePrism(idx >= 0 ? idx : state.selectedPrism, 1);
          }
        } else {
          const rIdx = state.ringSteps.findIndex((s) => s !== 0);
          puzzle.rotateRing(rIdx >= 0 ? rIdx : 0, 1);
        }
      },
    }),
    0,
    0.072,
    "btn-primary-action"
  );

  // Strict 3-column grid: width 0.088, center step 0.098 -> 10 mm horizontal clearance, zero overlap!
  const colW = 0.088;
  const colH = 0.036;
  const colXs = [-0.098, 0, 0.098];

  // Group 1: ACT I — CONCENTRIC BRASS RINGS
  addHeading("ACT I · BRASS RINGS (1/2/3)", 0.036);
  const btnRingOuter = placeButton(
    ctx.button("Outer +45°", {
      w: colW, h: colH, fontSize: 32, toggle: true, value: false,
      onClick: () => { audio.ensure(); puzzle.rotateRing(0, 1); },
    }),
    colXs[0], 0.006, "btn-ring-outer"
  );
  const btnRingMid = placeButton(
    ctx.button("Mid +45°", {
      w: colW, h: colH, fontSize: 32, toggle: true, value: false,
      onClick: () => { audio.ensure(); puzzle.rotateRing(1, 1); },
    }),
    colXs[1], 0.006, "btn-ring-mid"
  );
  const btnRingInner = placeButton(
    ctx.button("Inner +45°", {
      w: colW, h: colH, fontSize: 32, toggle: true, value: false,
      onClick: () => { audio.ensure(); puzzle.rotateRing(2, 1); },
    }),
    colXs[2], 0.006, "btn-ring-inner"
  );

  // Group 2: ACT II — OPTICAL PRISMS
  addHeading("ACT II · OPTIC PRISMS (Q/E)", -0.029);
  const btnPrismDeploy = placeButton(
    ctx.button("Deploy P1", {
      w: colW, h: colH, fontSize: 32, toggle: true, value: false,
      onClick: () => { audio.ensure(); puzzle.deployDrawerPrism(); },
    }),
    colXs[0], -0.060, "btn-prism-deploy"
  );
  const btnPrismSelect = placeButton(
    ctx.button("Focus P1", {
      w: colW, h: colH, fontSize: 32,
      onClick: () => { audio.ensure(); puzzle.cycleSelectedPrism(); },
    }),
    colXs[1], -0.060, "btn-prism-select"
  );
  const btnPrismRotate = placeButton(
    ctx.button("Turn +45°", {
      w: colW, h: colH, fontSize: 32,
      onClick: () => { audio.ensure(); puzzle.rotatePrism(state.selectedPrism, 1); },
    }),
    colXs[2], -0.060, "btn-prism-rotate"
  );

  // Group 3: ACT III & SYSTEM
  addHeading("ACT III · CORE & SYSTEM", -0.095);
  const btnResonate = placeButton(
    ctx.button("Resonate", {
      w: colW, h: colH, fontSize: 32, toggle: true, value: false,
      onClick: () => { audio.ensure(); puzzle.triggerCoreResonance(); },
    }),
    colXs[0], -0.126, "btn-resonate"
  );
  const btnMusic = placeButton(
    ctx.button("Music", {
      w: colW, h: colH, fontSize: 33, toggle: true, value: state.musicEnabled,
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
      w: colW, h: colH, fontSize: 33,
      onClick: () => onReset?.(),
    }),
    colXs[2], -0.126, "btn-reset"
  );

  if (ostMode) {
    panel.root.scale.setScalar(1.06);
  }

  function sync() {
    const alignedRings = state.ringSteps.filter((s) => s === 0).length;
    const actRoman = ["I", "II", "III", "IV"][Math.min(3, state.act - 1)];
    const l1 = state.unlocked
      ? `✦ ASTROLABE UNLOCKED · ${state.moves} Moves ✦`
      : `ACT ${actRoman}  ·  RINGS ${alignedRings}/3  ·  BEAMS ${state.litSegments}/4`;
    const accent =
      state.bannerTone === "success"
        ? "#6effb8"
        : state.bannerTone === "gold"
        ? "#ffd76b"
        : "#7ef5ff";
    readout.update(l1, state.bannerText, accent);

    // Primary CTA dynamic label
    if (state.unlocked) {
      btnPrimary.setLabel("✦ UNLOCKED · Play Again");
    } else if (state.act === 3) {
      btnPrimary.setLabel("✦ RESONATE STAR CORE! (Space)");
    } else if (state.act === 2) {
      btnPrimary.setLabel(
        state.prismDeployed
          ? `Aim ${PRISM_DEFS[state.selectedPrism].label} (+45° · Beam ${state.litSegments}/4)`
          : "Deploy Sapphire Prism (P1)"
      );
    } else {
      btnPrimary.setLabel(`Align Brass Rings (${alignedRings}/3)`);
    }

    // Ring toggles show active ON when aligned to 12 o'clock!
    btnRingOuter.setValue(state.ringSteps[0] === 0);
    btnRingMid.setValue(state.ringSteps[1] === 0);
    btnRingInner.setValue(state.ringSteps[2] === 0);
    btnRingOuter.setLabel(state.ringSteps[0] === 0 ? "Outer ✓" : "Outer +45°");
    btnRingMid.setLabel(state.ringSteps[1] === 0 ? "Mid ✓" : "Mid +45°");
    btnRingInner.setLabel(state.ringSteps[2] === 0 ? "Inner ✓" : "Inner +45°");

    // Prism controls
    btnPrismDeploy.setValue(state.prismDeployed);
    btnPrismDeploy.setLabel(state.prismDeployed ? "P1 Seated" : state.drawerOpen ? "Deploy P1!" : "Locked");
    btnPrismSelect.setLabel(`Focus ${PRISM_DEFS[state.selectedPrism].label}`);
    btnPrismRotate.setLabel(
      state.prismSteps[state.selectedPrism] === 0 && state.prismDeployed
        ? `${PRISM_DEFS[state.selectedPrism].label} ✓`
        : "Turn +45°"
    );

    // Core resonance & audio
    btnResonate.setValue(state.act >= 3);
    btnResonate.setLabel(state.unlocked ? "Awakened" : state.act === 3 ? "Resonate!" : "Core");
    btnMusic.setValue(state.musicEnabled);
  }

  sync();

  return {
    panel,
    buttons: {
      btnPrimary,
      btnRingOuter,
      btnRingMid,
      btnRingInner,
      btnPrismDeploy,
      btnPrismSelect,
      btnPrismRotate,
      btnResonate,
      btnMusic,
      btnReset,
    },
    allButtons,
    sync,
  };
}
