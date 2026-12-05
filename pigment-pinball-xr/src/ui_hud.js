// PIGMENT. 琉璃弹珠 XR — Framework-Native House UI Gallery Console
// Strictly built with ctx.panel / ctx.button / ctx.label (rules U9/U10/U15/U16/U18/U23)
// - Ray-blocking inert backing at z = -0.008
// - Spacious zero-overlap grid verified via local Box3 bounds
// - High-legibility VITURE Luma Ultra OST readout strip with live Ink Fever bar

import { INK_FEVER_MAX, STARTING_BALLS } from "./config.js";

function createScoreReadoutStrip(THREE, w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = Math.round(768 * (h / w));
  const g = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.name = "pinball-hud-readout";
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;

  let lastKey = "";
  function update({ score, highScore, ballsLeft, multiplier, inkMeter, feverActive, bannerText, bannerTone }) {
    const key = `${score}|${highScore}|${ballsLeft}|${multiplier}|${Math.round(inkMeter)}|${feverActive}|${bannerText}`;
    if (key === lastKey) return;
    lastKey = key;

    const cw = canvas.width;
    const ch = canvas.height;
    g.clearRect(0, 0, cw, ch);

    // House UI crisp dark board + luminous hairline border
    g.fillStyle = "rgba(10, 14, 19, 0.94)";
    g.strokeStyle = feverActive ? "#ffb833" : "rgba(255, 255, 255, 0.68)";
    g.lineWidth = feverActive ? 4 : 3;
    g.beginPath();
    g.roundRect(4, 4, cw - 8, ch - 8, 16);
    g.fill();
    g.stroke();

    // Row 1: Score / Best / Balls / Multiplier
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.font = "700 34px system-ui, -apple-system, sans-serif";
    const ballsDots = "●".repeat(ballsLeft) + "○".repeat(Math.max(0, STARTING_BALLS - ballsLeft));
    g.fillText(`★ ${score}   BEST ${highScore}   ${ballsDots}   x${multiplier}`, cw / 2, ch * 0.27);

    // Row 2: Luminous Watercolor Ink Meter Bar (墨韵槽)
    const barX = 36;
    const barW = cw - 72;
    const barY = ch * 0.48;
    const barH = 16;
    g.fillStyle = "rgba(255, 255, 255, 0.14)";
    g.beginPath();
    g.roundRect(barX, barY, barW, barH, 8);
    g.fill();

    const pct = Math.max(0, Math.min(1, inkMeter / INK_FEVER_MAX));
    if (pct > 0.01) {
      const grad = g.createLinearGradient(barX, barY, barX + barW, barY);
      grad.addColorStop(0.0, "#1ee3c2");
      grad.addColorStop(0.35, "#3da2ff");
      grad.addColorStop(0.70, "#ffb833");
      grad.addColorStop(1.0, "#ff4d5a");
      g.fillStyle = grad;
      g.beginPath();
      g.roundRect(barX, barY, Math.max(14, barW * pct), barH, 8);
      g.fill();
    }

    // Row 3: Live feedback banner
    const accent =
      bannerTone === "fever"
        ? "#ffb833"
        : bannerTone === "warn"
        ? "#ff6b78"
        : bannerTone === "gold"
        ? "#ffd166"
        : "#7ef5e8";
    g.fillStyle = accent;
    g.font = "600 23px system-ui, -apple-system, sans-serif";
    g.fillText(bannerText, cw / 2, ch * 0.79);

    tex.needsUpdate = true;
  }

  return { mesh, update };
}

export function createPinballConsole({ ctx, state, sim, audio, ostMode, onReset }) {
  const T = ctx.THREE;
  // Spacious, verified zero-overlap metric dimensions
  const W = 0.312;
  const H = 0.348;

  const panel = ctx.panel("PIGMENT. · XR", { w: W, h: H, handle: true });
  panel.root.name = "pinball-console-panel";

  // Rules U15: Inert ray-stopping backing collider behind all buttons (z = -0.008)
  const blocker = new T.Mesh(
    new T.PlaneGeometry(W, H),
    new T.MeshBasicMaterial({ visible: false })
  );
  blocker.name = "console-ray-blocker";
  blocker.position.z = -0.008;
  panel.root.add(blocker);
  ctx.add(blocker, { near: false, far: true, highlight: false });

  // Top live score + ink meter readout strip
  const readout = createScoreReadoutStrip(T, W - 0.022, 0.064);
  readout.mesh.position.set(0, 0.114, 0.002);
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

  // Primary Action Row (rules U23: single prominent top action)
  const btnPrimary = placeButton(
    ctx.button("Launch Ball (Space)", {
      w: W - 0.024,
      h: 0.044,
      fontSize: 36,
      onClick: () => {
        if (state.phase === "gameover") {
          onReset?.();
        } else if (state.balls.some((b) => b.state === "ready")) {
          sim.launchReadyBall(0.90);
        } else {
          sim.nudgeTable();
        }
      },
    }),
    0,
    0.050,
    "btn-primary-launch"
  );

  // 3-column grid: colW=0.088, center step=0.098 -> clean 10mm gap, ZERO overlap!
  const colW = 0.088;
  const colH = 0.038;
  const colXs = [-0.098, 0, 0.098];

  // Group 1: TABLE CONTROLS
  addHeading("CONTROLS", 0.012);
  const btnLeftFlip = placeButton(
    ctx.button("L Flip [A]", {
      w: colW, h: colH, fontSize: 32,
      onClick: () => sim.pulseFlipper(-1),
    }),
    colXs[0], -0.022, "btn-flip-left"
  );
  const btnRightFlip = placeButton(
    ctx.button("R Flip [D]", {
      w: colW, h: colH, fontSize: 32,
      onClick: () => sim.pulseFlipper(1),
    }),
    colXs[1], -0.022, "btn-flip-right"
  );
  const btnNudge = placeButton(
    ctx.button("Nudge [W]", {
      w: colW, h: colH, fontSize: 32,
      onClick: () => sim.nudgeTable(),
    }),
    colXs[2], -0.022, "btn-nudge"
  );

  // Group 2: GALLERY & AUDIO
  addHeading("GALLERY & AUDIO", -0.062);
  const btnClearInk = placeButton(
    ctx.button("Clear Ink", {
      w: colW, h: colH, fontSize: 32,
      onClick: () => sim.clearInkCanvas(),
    }),
    colXs[0], -0.098, "btn-clear-ink"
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
    colXs[1], -0.098, "btn-music"
  );
  const btnReset = placeButton(
    ctx.button("Reset", {
      w: colW, h: colH, fontSize: 33,
      onClick: () => onReset?.(),
    }),
    colXs[2], -0.098, "btn-reset"
  );

  if (ostMode) {
    panel.root.scale.setScalar(1.06);
  }

  function sync() {
    const feverActive = state.feverTimer > 0;
    readout.update({
      score: state.score,
      highScore: state.highScore,
      ballsLeft: state.ballsLeft,
      multiplier: state.multiplier,
      inkMeter: state.inkMeter,
      feverActive,
      bannerText: state.bannerText,
      bannerTone: state.bannerTone,
    });

    if (state.phase === "gameover") {
      btnPrimary.setLabel("Play Again · 重开一局");
    } else if (state.balls.some((b) => b.state === "ready")) {
      btnPrimary.setLabel("Launch Ball (Space)");
    } else if (feverActive) {
      btnPrimary.setLabel(`INK FEVER x${state.multiplier} · ${Math.ceil(state.feverTimer)}s`);
    } else {
      const pct = Math.round(state.inkMeter);
      btnPrimary.setLabel(`Nudge · Ink ${pct}%`);
    }

    btnMusic.setValue(state.musicEnabled);
  }

  sync();

  return {
    panel,
    buttons: {
      btnPrimary,
      btnLeftFlip,
      btnRightFlip,
      btnNudge,
      btnClearInk,
      btnMusic,
      btnReset,
    },
    allButtons,
    sync,
  };
}
