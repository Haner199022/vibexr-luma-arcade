// Framework-Native House UI Inscribed Control Plaque (strictly compliant with vibeXR rules U9/U10/U15/U16/U18/U23)
// - Built exclusively with ctx.panel / ctx.button / ctx.label (black board, white lines, handle bar intact)
// - Placed neatly at lower-right beside the lantern box (never blocks the 52° view frame or Entry Card)
// - Inert ray-stopping backing collider at z = -0.008 (rules U15)
// - Generous button spacing with guaranteed zero local Box3 overlap (rules U18)

import { SCREEN_DEFS } from "./config.js";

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
  function update(line1, line2 = "", accent = "#ffd27a") {
    const key = `${line1}|${line2}|${accent}`;
    if (key === lastKey) return;
    lastKey = key;
    const cw = canvas.width;
    const ch = canvas.height;
    g.clearRect(0, 0, cw, ch);

    g.fillStyle = "rgba(10, 12, 16, 0.92)";
    g.strokeStyle = "rgba(255, 255, 255, 0.68)";
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(4, 4, cw - 8, ch - 8, 14);
    g.fill();
    g.stroke();

    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.font = "700 32px system-ui, -apple-system, 'PingFang SC', sans-serif";
    g.fillText(line1, cw / 2, line2 ? ch * 0.34 : ch * 0.52);

    if (line2) {
      g.fillStyle = accent;
      g.font = "600 23px system-ui, -apple-system, 'PingFang SC', sans-serif";
      g.fillText(line2, cw / 2, ch * 0.72);
    }
    tex.needsUpdate = true;
  }

  return { mesh, update };
}

export function createInscriptionConsole({ ctx, state, actions, audio, ostMode }) {
  const T = ctx.THREE;
  // Compact yet generous dimensions: guaranteed >= 8mm gap between every adjacent button
  const W = 0.312;
  const H = 0.398;

  const panel = ctx.panel("重屏题签 · LUMINA", { w: W, h: H, handle: true });
  panel.root.name = "lumina-inscription-panel";

  // Rules U15: Inert ray-stopping collider behind panel controls at z = -0.008
  const blocker = new T.Mesh(
    new T.PlaneGeometry(W, H),
    new T.MeshBasicMaterial({ visible: false })
  );
  blocker.name = "console-ray-blocker";
  blocker.position.z = -0.008;
  panel.root.add(blocker);
  ctx.add(blocker, { near: false, far: true, highlight: false });

  // Dynamic Readout Strip at top
  const readout = createStatusReadout(T, W - 0.024, 0.050);
  readout.mesh.position.set(0, 0.142, 0.002);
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
    const lbl = ctx.label(text, { height: 0.014, color: "#cbd2dc" });
    lbl.name = `heading:${text}`;
    lbl.userData.noCollider = true;
    lbl.userData.noHighlight = true;
    lbl.position.set(0, y, 0.002);
    panel.root.add(lbl);
    return lbl;
  }

  // Primary Action Row (rules U23: single larger primary action at top)
  const btnPrimary = placeButton(
    ctx.button("拨屏对光 · 进一步", {
      w: W - 0.024,
      h: 0.040,
      fontSize: 34,
      onClick: () => {
        if (state.completed) {
          actions.reset();
        } else {
          actions.nudgeTowardTarget(state.selectedScreen);
        }
      },
    }),
    0,
    0.090,
    "btn-primary-align"
  );

  // Group 1: Screen Selection (3 columns: w=0.088, step=0.098 -> 10mm horizontal clearance)
  addHeading("重屏择层 · SCREEN LAYER", 0.056);
  const col3W = 0.088;
  const col3H = 0.034;
  const col3Xs = [-0.098, 0, 0.098];

  const btnScreen0 = placeButton(
    ctx.button("1 烟波屏", {
      w: col3W, h: col3H, fontSize: 30, toggle: true, value: true,
      onClick: () => actions.selectScreen(0),
    }),
    col3Xs[0], 0.026, "btn-screen-0"
  );
  const btnScreen1 = placeButton(
    ctx.button("2 云廊屏", {
      w: col3W, h: col3H, fontSize: 30, toggle: true, value: false,
      onClick: () => actions.selectScreen(1),
    }),
    col3Xs[1], 0.026, "btn-screen-1"
  );
  const btnScreen2 = placeButton(
    ctx.button("3 青绿屏", {
      w: col3W, h: col3H, fontSize: 30, toggle: true, value: false,
      onClick: () => actions.selectScreen(2),
    }),
    col3Xs[2], 0.026, "btn-screen-2"
  );

  // Group 2: Slide & Turn Adjustments (2 rows x 2 wide columns: w=0.134, x=±0.075 -> 16mm gap)
  addHeading("拨屏移光 · SLIDE & TURN", -0.008);
  const col2W = 0.134;
  const col2H = 0.034;
  const col2Xs = [-0.075, 0.075];

  const btnSlideLeft = placeButton(
    ctx.button("◀ 左移 [A]", {
      w: col2W, h: col2H, fontSize: 30,
      onClick: () => actions.slideSelected(-1),
    }),
    col2Xs[0], -0.038, "btn-slide-left"
  );
  const btnSlideRight = placeButton(
    ctx.button("右移 [D] ▶", {
      w: col2W, h: col2H, fontSize: 30,
      onClick: () => actions.slideSelected(1),
    }),
    col2Xs[1], -0.038, "btn-slide-right"
  );

  const btnYawCCW = placeButton(
    ctx.button("↺ 左转 [Q]", {
      w: col2W, h: col2H, fontSize: 30,
      onClick: () => actions.turnSelected(-1),
    }),
    col2Xs[0], -0.082, "btn-yaw-ccw"
  );
  const btnYawCW = placeButton(
    ctx.button("右转 [E] ↻", {
      w: col2W, h: col2H, fontSize: 30,
      onClick: () => actions.turnSelected(1),
    }),
    col2Xs[1], -0.082, "btn-yaw-cw"
  );

  // Group 3: Settings (Music & Reset, clear of bottom handle bar!)
  addHeading("雅韵与匣 · SETTINGS", -0.114);
  const btnMusic = placeButton(
    ctx.button("古琴 Music", {
      w: col2W, h: col2H, fontSize: 30, toggle: true, value: state.musicEnabled,
      onClick: (v) => {
        state.musicEnabled = v;
        audio?.setMusicEnabled(v);
        sync();
      },
    }),
    col2Xs[0], -0.144, "btn-music"
  );
  const btnReset = placeButton(
    ctx.button("重展 Reset", {
      w: col2W, h: col2H, fontSize: 30,
      onClick: () => actions.reset(),
    }),
    col2Xs[1], -0.144, "btn-reset"
  );

  if (ostMode) {
    panel.root.scale.setScalar(1.06);
  }

  const screenBtns = [btnScreen0, btnScreen1, btnScreen2];

  function sync() {
    const sel = state.screens[state.selectedScreen];
    const def = SCREEN_DEFS[state.selectedScreen];
    const unlockedCount = state.screens.filter((s) => s.locked).length;

    let line1 = "";
    if (state.completed) {
      line1 = "宣和御览 · 山河尽展 (3/3)";
    } else {
      const cm = (sel.slideX * 10).toFixed(1);
      const deg = Math.round(sel.yawDeg);
      line1 = `${def.actTitle} · 移${cm}cm 转${deg}°`;
    }
    const accent =
      state.statusTone === "jade" ? "#4ff0cc" : state.statusTone === "gold" ? "#ffe17d" : "#ffd27a";
    readout.update(line1, state.statusLine, accent);

    if (state.completed) {
      btnPrimary.setLabel("宣和终章已成 · 重赏灯匣");
    } else if (sel.locked) {
      btnPrimary.setLabel(`已锁合 · 切至第 ${Math.min(3, unlockedCount + 1)} 屏`);
    } else {
      btnPrimary.setLabel(`拨正「${def.screenName}」光枢`);
    }

    screenBtns.forEach((b, idx) => {
      const sc = state.screens[idx];
      const sd = SCREEN_DEFS[idx];
      b.setValue(state.selectedScreen === idx);
      b.setLabel(sc.locked ? `✓ ${sd.screenName.slice(0, 2)}` : `${idx + 1} ${sd.screenName.slice(0, 2)}屏`);
    });

    btnMusic.setValue(state.musicEnabled);
  }

  sync();

  return {
    panel,
    buttons: {
      btnPrimary,
      btnScreen0,
      btnScreen1,
      btnScreen2,
      btnSlideLeft,
      btnSlideRight,
      btnYawCCW,
      btnYawCW,
      btnMusic,
      btnReset,
    },
    allButtons,
    sync,
  };
}
