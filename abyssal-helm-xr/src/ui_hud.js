// ABYSSAL HELM XR — Native vibeXR House UI Telemetry & Control Console
// Strictly built with ctx.panel / ctx.button / ctx.label (black board, white lines, handle bar intact).
// Lean 6-button structure (minimizes draw calls < 60 while keeping full helm, sonar, scan & audio control):
//  - Zero occlusion of central >82% transparent abyssal viewport
//  - Zero overlap with left desktop Entry Card (#overlay .card)
//  - Inert ray-blocking backing collider at z = -0.008 (rules U15)
//  - All 4 panel corners strictly inside 1280x720 desktop viewport & VITURE 52° FOV!

import { CREATURE_SPECS, THROTTLE_NOTCHES } from "./config.js";

function createTelemetryStrip(THREE, w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = Math.round(768 * (h / w));
  const g = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.name = "hud-abyssal-telemetry";
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;

  let lastKey = "";
  function update(line1, line2, accent = "#46f6ff") {
    const key = `${line1}|${line2}|${accent}`;
    if (key === lastKey) return;
    lastKey = key;
    const cw = canvas.width;
    const ch = canvas.height;
    g.clearRect(0, 0, cw, ch);

    g.fillStyle = "rgba(6, 12, 18, 0.94)";
    g.strokeStyle = "rgba(255, 255, 255, 0.68)";
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(4, 4, cw - 8, ch - 8, 14);
    g.fill();
    g.stroke();

    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.font = "700 32px system-ui, -apple-system, sans-serif";
    g.fillText(line1, cw / 2, ch * 0.34);

    g.fillStyle = accent;
    g.font = "600 22px system-ui, -apple-system, sans-serif";
    g.fillText(line2, cw / 2, ch * 0.72);
    tex.needsUpdate = true;
  }

  return { mesh, update };
}

export function createHelmHUD({ ctx, state, sim, audio, ostMode, onReset }) {
  const T = ctx.THREE;
  // Compact, ultra-legible House UI panel fitted inside right viewport rim (rules U10/U18/U23)
  const W = 0.264;
  const H = 0.288;

  const panel = ctx.panel("ABYSSAL HELM · XR", { w: W, h: H, handle: true });
  panel.root.name = "abyssal-hud-panel";

  // Rules U15: Inert ray-blocking backing behind all buttons at z = -0.008
  const blocker = new T.Mesh(
    new T.PlaneGeometry(W, H),
    new T.MeshBasicMaterial({ visible: false })
  );
  blocker.name = "hud-ray-blocker";
  blocker.position.z = -0.008;
  panel.root.add(blocker);
  ctx.add(blocker, { near: false, far: true, highlight: false });

  // Top Telemetry Readout Strip
  const readout = createTelemetryStrip(T, W - 0.022, 0.044);
  readout.mesh.position.set(0, 0.092, 0.002);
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
    const lbl = ctx.label(text, { height: 0.013, color: "#cbd5e1" });
    lbl.name = `heading:${text}`;
    lbl.userData.noCollider = true;
    lbl.userData.noHighlight = true;
    lbl.position.set(0, y, 0.002);
    panel.root.add(lbl);
    return lbl;
  }

  // Primary Action Row (rules U23: prominent primary action leads at top)
  const btnSonar = placeButton(
    ctx.button("Sonar Ping [Q]", {
      w: W - 0.024,
      h: 0.038,
      fontSize: 36,
      onClick: () => sim.triggerSonar(),
    }),
    0,
    0.042,
    "btn-hud-sonar"
  );

  // Two clean 2-column rows (width 0.114, step 0.124 -> generous 10 mm horizontal gap, 0 overlap!)
  const twoW = 0.114;
  const rowH = 0.036;

  // Group 1: HELM & BIO-SCAN
  addHeading("HELM & BIO-SCAN", 0.009);
  const btnThrust = placeButton(
    ctx.button("Thrust 0 kn", {
      w: twoW, h: rowH, fontSize: 32, toggle: true, value: state.throttleLevel > 0,
      onClick: () => sim.cycleThrottle(),
    }),
    -0.062, -0.022, "btn-hud-thrust"
  );
  const btnScan = placeButton(
    ctx.button("Scan Bio", {
      w: twoW, h: rowH, fontSize: 32, toggle: true, value: false,
      onClick: () => sim.triggerScan(),
    }),
    0.062, -0.022, "btn-hud-scan"
  );

  // Group 2: SYSTEM & REDIVE
  addHeading("SYSTEM", -0.058);
  const btnMusic = placeButton(
    ctx.button("Music ●", {
      w: twoW, h: rowH, fontSize: 32, toggle: true, value: state.musicEnabled,
      onClick: (v) => {
        state.musicEnabled = v;
        audio?.setMusicEnabled(v);
        sync();
      },
    }),
    -0.062, -0.090, "btn-hud-music"
  );
  const btnReset = placeButton(
    ctx.button("Redive", {
      w: twoW, h: rowH, fontSize: 32,
      onClick: () => onReset?.(),
    }),
    0.062, -0.090, "btn-hud-reset"
  );

  if (ostMode) {
    panel.root.scale.setScalar(1.03);
  }

  function sync() {
    const notch = THROTTLE_NOTCHES[state.throttleLevel] || THROTTLE_NOTCHES[0];
    const l1 = `${Math.round(state.depthMeters)}m  ·  ${notch.knots} kn  ·  BIO ${state.scannedCount}/${CREATURE_SPECS.length}`;
    const accent =
      state.statusTone === "warn" ? "#ff7240" : state.statusTone === "gold" ? "#ffd86b" : "#4cf8ff";
    readout.update(l1, state.statusLine, accent);

    btnSonar.setLabel(state.sonarWaveActive ? "SONAR SWEEPING..." : `Sonar Ping #${state.sonarCount + 1} [Q]`);

    btnThrust.setValue(state.throttleLevel > 0);
    btnThrust.setLabel(`Thrust ${notch.knots}kn`);

    btnScan.setValue(state.scanningActive || state.expeditionComplete);
    if (state.expeditionComplete) {
      btnScan.setLabel("Archive 3/3");
    } else if (state.scanningActive && state.lockedCreatureId) {
      const pct = Math.round((state.specimens[state.lockedCreatureId]?.progress || 0) * 100);
      btnScan.setLabel(`Scan ${pct}%`);
    } else {
      btnScan.setLabel("Scan Bio");
    }

    btnMusic.setValue(state.musicEnabled);
    btnMusic.setLabel(state.musicEnabled ? "Music ●" : "Music ○");
    btnReset.setLabel(state.expeditionComplete ? "Redive ★" : "Redive");
  }

  sync();

  return {
    panel,
    width: W,
    height: H,
    buttons: { btnSonar, btnThrust, btnScan, btnMusic, btnReset },
    allButtons,
    sync,
  };
}
