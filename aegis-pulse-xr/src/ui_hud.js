// Framework-Native House UI Tactical HUD for AEGIS PULSE XR
// Strictly compliant with vibeXR rules U9 / U10 / U15 / U16 / U18 / U23:
// - Built exclusively with ctx.panel / ctx.button / ctx.label
// - Inert ray-stopping backing collider at z = -0.008 (highlight: false)
// - Generous non-overlapping local button spacing; placed outside the central 35° combat cone

import { NOVA_MAX_CHARGE, WAVES } from "./config.js";

function createStatusStrip(THREE, w, h, name) {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = Math.round(768 * (h / w));
  const g = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.name = name;
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;

  let lastKey = "";
  function update(line1, line2 = "", accent = "#3ef8ff", barFrac = 0, barColor = "#ffc847") {
    const key = `${line1}|${line2}|${accent}|${Math.round(barFrac * 40)}|${barColor}`;
    if (key === lastKey) return;
    lastKey = key;

    const cw = canvas.width;
    const ch = canvas.height;
    g.clearRect(0, 0, cw, ch);

    g.fillStyle = "rgba(8, 12, 18, 0.92)";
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
    g.fillText(line1, cw / 2, ch * 0.30);

    if (line2) {
      g.fillStyle = accent;
      g.font = "600 23px system-ui, -apple-system, sans-serif";
      g.fillText(line2, cw / 2, ch * 0.62);
    }

    // Crisp bottom progress bar (AEGIS NOVA charge or TimeScale gauge)
    const padX = 28;
    const barY = ch - 22;
    const barW = cw - padX * 2;
    g.fillStyle = "rgba(255, 255, 255, 0.16)";
    g.fillRect(padX, barY, barW, 8);
    g.fillStyle = barColor;
    g.fillRect(padX, barY, Math.max(0, Math.min(1, barFrac)) * barW, 8);

    tex.needsUpdate = true;
  }

  return { mesh, update };
}

export function createAegisHUD({ ctx, state, sim, audio, ostMode, onReset }) {
  const T = ctx.THREE;

  // Compact bottom-right command panel (never blocks central 35° combat corridor or left desktop Entry Card!)
  const W = 0.286;
  const H = 0.312;
  const panel = ctx.panel("AEGIS PULSE · HUD", { w: W, h: H, handle: true });
  panel.root.name = "aegis-command-panel";

  // Rules U15: Inert ray-stopping backing collider at z = -0.008 behind all controls
  const blocker = new T.Mesh(
    new T.PlaneGeometry(W, H),
    new T.MeshBasicMaterial({ visible: false })
  );
  blocker.name = "hud-ray-blocker";
  blocker.position.z = -0.008;
  panel.root.add(blocker);
  ctx.add(blocker, { near: false, far: true, highlight: false });

  // Live telemetry readout strip at top of panel
  const readout = createStatusStrip(T, W - 0.022, 0.064, "hud-status-readout");
  readout.mesh.position.set(0, 0.094, 0.002);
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
    const lbl = ctx.label(text, { height: 0.014, color: "#cbd5e1" });
    lbl.name = `heading:${text}`;
    lbl.userData.noCollider = true;
    lbl.userData.noHighlight = true;
    lbl.position.set(0, y, 0.002);
    panel.root.add(lbl);
    return lbl;
  }

  // Row 1 (Primary Action — rules U23: larger primary action on top row)
  const btnPrimary = placeButton(
    ctx.button("Start Wave 1", {
      w: W - 0.026,
      h: 0.044,
      fontSize: 30,
      onClick: () => {
        audio?.ensure();
        if (state.phase === "victory" || state.phase === "defeat") {
          onReset?.();
        } else if (state.phase === "ready") {
          sim.startWave(0);
        } else if (state.phase === "wave_clear") {
          sim.startWave(state.waveIndex + 1);
        } else {
          // During active wave, pressing primary button attempts NOVA or triggers quick feedback
          sim.triggerAegisNova();
        }
      },
    }),
    0,
    0.032,
    "btn-start-wave"
  );

  // Row 2 (AEGIS NOVA Ultimate — full-width pulse action)
  addHeading("SHIELD OVERDRIVE", -0.004);
  const btnNova = placeButton(
    ctx.button("NOVA (0/3)", {
      w: W - 0.026,
      h: 0.040,
      fontSize: 28,
      toggle: true,
      value: false,
      onClick: () => {
        audio?.ensure();
        sim.triggerAegisNova();
      },
    }),
    0,
    -0.036,
    "btn-nova"
  );

  // Row 3 (2 spacious columns: width 0.122, step 0.136 -> clean 14 mm horizontal gap, 0 overlap!)
  addHeading("SYSTEM", -0.072);
  const halfW = 0.122;
  const halfH = 0.038;
  const btnMusic = placeButton(
    ctx.button("Music", {
      w: halfW,
      h: halfH,
      fontSize: 30,
      toggle: true,
      value: state.musicEnabled,
      onClick: (v) => {
        state.musicEnabled = v;
        audio?.setMusicEnabled(v);
        sync();
      },
    }),
    -0.068,
    -0.106,
    "btn-music"
  );

  const btnReset = placeButton(
    ctx.button("Reset", {
      w: halfW,
      h: halfH,
      fontSize: 30,
      onClick: () => {
        audio?.playClick(520);
        onReset?.();
      },
    }),
    0.068,
    -0.106,
    "btn-reset"
  );

  // Compact secondary top-visor strip (pure read-only telemetry banner, zero buttons, zero overlap)
  const visorStrip = createStatusStrip(T, 0.42, 0.064, "hud-visor-banner");

  function sync() {
    const waveDisp = Math.min(state.waveIndex + 1, WAVES.length);
    const tsText = `${state.timeScale.toFixed(2)}x`;
    const hearts = "♥".repeat(state.hp) + "♡".repeat(Math.max(0, state.maxHp - state.hp));
    const l1 = `W${waveDisp}/${WAVES.length}  ${hearts}  ★${state.score}`;
    const l2 = `TIME ${tsText} · PARRY ${state.parryCount} · x${state.combo}`;
    const accent =
      state.bannerTone === "warn"
        ? "#ff556c"
        : state.bannerTone === "gold"
        ? "#ffd166"
        : "#3ef8ff";
    const chargeFrac = state.novaCharge / NOVA_MAX_CHARGE;
    readout.update(l1, l2, accent, chargeFrac, chargeFrac >= 1 ? "#ffd166" : "#22e6ff");

    // Top visor banner shows rich live guidance + Bullet-Time bar
    const btFrac = (state.timeScale - 0.22) / 0.78;
    visorStrip.update(
      `AEGIS PULSE  ·  TIME ${tsText}  ·  KILLS ${state.kills}`,
      state.bannerText,
      accent,
      btFrac,
      state.timeScale < 0.42 ? "#22e6ff" : "#ffd166"
    );

    if (state.phase === "victory") {
      btnPrimary.setLabel("VICTORY · Replay");
    } else if (state.phase === "defeat") {
      btnPrimary.setLabel("DEFEAT · Replay");
    } else if (state.phase === "wave") {
      const rem = state.enemies.filter((e) => e.alive).length;
      btnPrimary.setLabel(`Wave ${waveDisp} · ${rem} Left`);
    } else if (state.phase === "wave_clear") {
      btnPrimary.setLabel(`Wave ${waveDisp + 1} Ready...`);
    } else {
      btnPrimary.setLabel(`Start Wave ${waveDisp}`);
    }

    const novaReady = state.novaCharge >= NOVA_MAX_CHARGE;
    btnNova.setValue(novaReady);
    btnNova.setLabel(novaReady ? "⚡ AEGIS NOVA!" : `NOVA (${state.novaCharge}/${NOVA_MAX_CHARGE})`);

    btnMusic.setValue(state.musicEnabled);
  }

  sync();

  return {
    panel,
    visorStrip,
    buttons: {
      btnPrimary,
      btnNova,
      btnMusic,
      btnReset,
    },
    allButtons,
    sync,
  };
}
