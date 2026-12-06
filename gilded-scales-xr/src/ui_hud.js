// Gilded Scales V2 Flagship — Framework-Native House UI Console (Rules U9/U10/U15/U16/U18/U23 + Rule 66a Quality Toggle)
// Built strictly with ctx.panel / ctx.button / ctx.label — zero overlap, all 4 corners strictly inside 1280x720.

import { getAnteConfig } from "./config.js";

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
    g.fillText(line1, cw / 2, ch * 0.34);

    g.fillStyle = accent;
    g.font = "600 23px system-ui, -apple-system, sans-serif";
    g.fillText(line2, cw / 2, ch * 0.72);
    tex.needsUpdate = true;
  }
  return { mesh, update };
}

export function createAlchemyConsole({ ctx, state, sim, audio, ostMode, onToggleQuality, onReset }) {
  const T = ctx.THREE;
  const W = 0.278;
  const H = 0.356;

  const panel = ctx.panel("Gilded Scales V2", { w: W, h: H, handle: true });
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

  // Top Readout Strip
  const readout = createStatusReadout(T, W - 0.020, 0.052);
  readout.mesh.position.set(0, 0.128, 0.002);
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
    const lbl = ctx.label(text, { height: 0.013, color: "#cbd2dc" });
    lbl.name = `heading:${text}`;
    lbl.userData.noCollider = true;
    lbl.userData.noHighlight = true;
    lbl.position.set(0, y, 0.002);
    panel.root.add(lbl);
    return lbl;
  }

  // Primary Prominent Action (rules U23)
  const btnPrimary = placeBtn(
    ctx.button("Ring Bell · Settle", {
      w: W - 0.022,
      h: 0.042,
      fontSize: 34,
      onClick: () => {
        audio.ensure();
        if (state.phase === "victory") {
          sim.startEndlessAnte();
        } else if (state.phase === "defeat") {
          onReset?.();
        } else if (state.phase === "workshop") {
          sim.claimWorkshopOffer(0);
        } else if (state.phase === "play") {
          sim.ringBell();
        }
      },
    }),
    0,
    0.072,
    "btn-primary-bell"
  );

  const halfW = 0.120;
  const rowH = 0.036;

  // Group 1: RITUAL ACTIONS
  addHeading("ALCHEMICAL RITUAL", 0.035);
  const btnActA = placeBtn(
    ctx.button("Burn Card [X]", {
      w: halfW,
      h: rowH,
      fontSize: 30,
      onClick: () => {
        audio.ensure();
        if (state.phase === "workshop") sim.claimWorkshopOffer(1);
        else sim.burnSelectedCard();
      },
    }),
    -0.066,
    0.003,
    "btn-burn-card"
  );

  const btnActB = placeBtn(
    ctx.button("Blood Pact [B]", {
      w: halfW,
      h: rowH,
      fontSize: 30,
      onClick: () => {
        audio.ensure();
        if (state.phase === "workshop") sim.claimWorkshopOffer(2);
        else sim.triggerBloodPact();
      },
    }),
    0.066,
    0.003,
    "btn-blood-pact"
  );

  const btnAuto = placeBtn(
    ctx.button("Auto Best", {
      w: halfW,
      h: rowH,
      fontSize: 30,
      onClick: () => {
        audio.ensure();
        sim.smartPlayBestHand();
      },
    }),
    -0.066,
    -0.041,
    "btn-auto-best"
  );

  const btnRecall = placeBtn(
    ctx.button("Recall [R]", {
      w: halfW,
      h: rowH,
      fontSize: 30,
      onClick: () => {
        audio.ensure();
        sim.recallAllSlots();
      },
    }),
    0.066,
    -0.041,
    "btn-recall"
  );

  // Group 2: SETTINGS (Rule 66a High/Low Quality Toggle + Rule U14 Music + Reset)
  addHeading("QUALITY & AUDIO", -0.076);
  const btnQuality = placeBtn(
    ctx.button("Quality: HIGH", {
      w: halfW,
      h: rowH,
      fontSize: 28,
      toggle: true,
      value: state.qualityMode === "high",
      onClick: (v) => {
        state.qualityMode = v ? "high" : "low";
        onToggleQuality?.(state.qualityMode);
        sync();
      },
    }),
    -0.066,
    -0.108,
    "btn-quality"
  );

  const btnMusic = placeBtn(
    ctx.button("Music", {
      w: halfW,
      h: rowH,
      fontSize: 30,
      toggle: true,
      value: state.musicEnabled,
      onClick: (v) => {
        state.musicEnabled = v;
        audio?.setMusicEnabled(v);
        sync();
      },
    }),
    0.066,
    -0.108,
    "btn-music"
  );

  const btnReset = placeBtn(
    ctx.button("Reset Run", {
      w: W - 0.022,
      h: 0.032,
      fontSize: 28,
      onClick: () => onReset?.(),
    }),
    0,
    -0.149,
    "btn-reset"
  );

  if (ostMode) {
    panel.root.scale.setScalar(1.04);
  }

  function sync() {
    const cfg = getAnteConfig(state.ante);
    const l1 = `A${cfg.ante}  ⚖ ${state.roundScore}/${state.targetScore}  ✋${state.handsLeft} 🔥${state.discardsLeft}`;
    const accent =
      state.bannerTone === "warn"
        ? "#ff5c78"
        : state.bannerTone === "emerald"
        ? "#3de8c4"
        : state.bannerTone === "violet"
        ? "#d69bff"
        : "#ffd166";
    const shortLine = (state.bannerText || "").slice(0, 26);
    readout.update(l1, shortLine, accent);

    const playedCount = state.playSlots.filter(Boolean).length;
    if (state.phase === "victory") {
      btnPrimary.setLabel(`Endless Ante ${state.ante + 1} ▶`);
      btnActA.setLabel("Burn Card [X]");
      btnActB.setLabel("Blood Pact [B]");
    } else if (state.phase === "defeat") {
      btnPrimary.setLabel("Retry Alchemy Run");
      btnActA.setLabel("Burn Card [X]");
      btnActB.setLabel("Blood Pact [B]");
    } else if (state.phase === "workshop") {
      const o0 = state.workshopOffers[0];
      const o1 = state.workshopOffers[1];
      const o2 = state.workshopOffers[2];
      btnPrimary.setLabel(o0 ? `#1 ${o0.titleZh}` : "Continue");
      btnActA.setLabel(o1 ? `#2 ${o1.titleZh}` : "Option 2");
      btnActB.setLabel(o2 ? `#3 ${o2.titleZh}` : "Option 3");
    } else if (state.phase === "resolving") {
      btnPrimary.setLabel("Resolving Combo...");
      btnActA.setLabel("Burn Card [X]");
      btnActB.setLabel("Blood Pact [B]");
    } else {
      btnPrimary.setLabel(playedCount > 0 ? `Ring Bell (${playedCount} cards)` : "Ring Bell [Space]");
      btnActA.setLabel(`Burn 🔥${state.discardsLeft} [X]`);
      btnActB.setLabel(state.bloodPactActiveThisHand ? "Pact ×2 ON" : state.bloodPactAvailable ? "Blood Pact [B]" : "Pact Used");
    }

    btnQuality.setLabel(state.qualityMode === "high" ? "Quality: HIGH" : "Quality: LOW");
    btnQuality.setValue(state.qualityMode === "high");
    btnMusic.setValue(state.musicEnabled);
  }

  sync();
  return {
    panel,
    allButtons,
    sync,
    btnPrimary,
    btnActA,
    btnActB,
    btnAuto,
    btnRecall,
    btnQuality,
    btnMusic,
    btnReset,
  };
}
