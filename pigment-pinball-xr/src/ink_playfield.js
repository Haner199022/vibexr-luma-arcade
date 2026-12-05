// Dynamic Luminous Watercolor Glaze Playfield (Procedural CanvasTexture + Live Ripple Overlay)
// - Deep slate-ink glazed Xuan-paper aesthetic (never dead-black in OST additive optics, never overexposed!)
// - Real-time multi-lobe luminous watercolor ink blossoms on every bumper/chime/wall impact
// - Supports deterministic replay across vibeXR reloads via persistentState.inkSplats

import {
  ARC_R,
  ARC_Z,
  CENTER_X,
  CHIME_DEFS,
  DIVIDER_X,
  DRAIN_L,
  DRAIN_R,
  LEFT_X,
  OUTER_RIGHT_X,
  PIVOT_LX,
  PIVOT_RX,
  PIVOT_Z,
  RIGHT_X,
  SHOOTER_X,
  TOP_ARC_CX,
  TOP_ARC_CZ,
  TOP_ARC_R,
} from "./config.js";

// Playfield UV bounds matching cabinet interior footprint
const PF_MIN_X = -2.04;
const PF_MAX_X = 2.04;
const PF_MIN_Z = -2.76;
const PF_MAX_Z = 2.72;
const PF_W = PF_MAX_X - PF_MIN_X; // 4.08
const PF_H = PF_MAX_Z - PF_MIN_Z; // 5.48

const TEX_W = 768;
const TEX_H = 1024;

function hexToRgb(css) {
  const m = /^#?([0-9a-f]{6})$/i.exec(css || "#1ee3c2");
  if (!m) return [30, 227, 194];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function createInkPlayfield(THREE, { ostMode = false, envMap = null } = {}) {
  // Base canvas holds permanent paper grain + gilded gallery filigree + accumulated watercolor splats
  const baseCanvas = document.createElement("canvas");
  baseCanvas.width = TEX_W;
  baseCanvas.height = TEX_H;
  const bctx = baseCanvas.getContext("2d");

  // Display canvas composites permanent ink + ephemeral expanding luminous water ripples
  const dispCanvas = document.createElement("canvas");
  dispCanvas.width = TEX_W;
  dispCanvas.height = TEX_H;
  const dctx = dispCanvas.getContext("2d");

  const texture = new THREE.CanvasTexture(dispCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const activeRipples = []; // { x, z, css, age, life, maxR }
  let dirty = true;

  function toPx(px, pz) {
    const u = (px - PF_MIN_X) / PF_W;
    const v = (pz - PF_MIN_Z) / PF_H;
    return [u * TEX_W, v * TEX_H];
  }

  function scaleR(rLogical) {
    return (rLogical / PF_W) * TEX_W;
  }

  function drawBaseGlazePaper() {
    // 1. Deep Oriental indigo-slate glazed Xuan paper (calibrated mid-dark for OST visibility!)
    const grad = bctx.createRadialGradient(
      TEX_W * 0.45,
      TEX_H * 0.42,
      TEX_W * 0.08,
      TEX_W * 0.45,
      TEX_H * 0.48,
      TEX_H * 0.68
    );
    grad.addColorStop(0.0, "#1d2c36");
    grad.addColorStop(0.55, "#15222c");
    grad.addColorStop(1.0, "#0f1921");
    bctx.fillStyle = grad;
    bctx.fillRect(0, 0, TEX_W, TEX_H);

    // 2. Cold-pressed Xuan-paper organic fiber grain (deterministic pseudo-random strokes)
    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    bctx.save();
    for (let i = 0; i < 680; i++) {
      const x = rand() * TEX_W;
      const y = rand() * TEX_H;
      const len = 10 + rand() * 34;
      const ang = (rand() - 0.5) * Math.PI;
      bctx.strokeStyle = i % 2 === 0 ? "rgba(185, 224, 232, 0.032)" : "rgba(248, 214, 146, 0.024)";
      bctx.lineWidth = 0.8 + rand() * 1.4;
      bctx.beginPath();
      bctx.moveTo(x, y);
      bctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      bctx.stroke();
    }
    bctx.restore();

    // 3. Gilded Oriental Geometric Sacred Star-Array Filigree (under bumpers & chimes)
    bctx.save();
    const [cx, cz] = toPx(CENTER_X, -0.52);

    // Concentric gilded compass rings
    for (const [rLog, alpha, dash] of [
      [1.46, 0.28, []],
      [1.12, 0.20, [8, 8]],
      [0.72, 0.26, []],
      [0.34, 0.22, [4, 6]],
    ]) {
      bctx.strokeStyle = `rgba(244, 198, 108, ${alpha})`;
      bctx.lineWidth = 1.8;
      bctx.setLineDash(dash);
      bctx.beginPath();
      bctx.arc(cx, cz, scaleR(rLog), 0, Math.PI * 2);
      bctx.stroke();
    }
    bctx.setLineDash([]);

    // Connecting harmonic triangle linking the 3 crystal bumpers
    const [b0x, b0y] = toPx(-0.74, -0.78);
    const [b1x, b1y] = toPx(0.32, -0.78);
    const [b2x, b2y] = toPx(-0.21, -0.04);
    bctx.strokeStyle = "rgba(248, 206, 118, 0.34)";
    bctx.lineWidth = 2.2;
    bctx.beginPath();
    bctx.moveTo(b0x, b0y);
    bctx.lineTo(b1x, b1y);
    bctx.lineTo(b2x, b2y);
    bctx.closePath();
    bctx.stroke();

    // Subtle chime arc guide & pentatonic characters (宫 商 角 徵 羽)
    bctx.font = "600 22px system-ui, 'PingFang SC', serif";
    bctx.textAlign = "center";
    bctx.textBaseline = "middle";
    for (const ch of CHIME_DEFS) {
      const [tx, ty] = toPx(ch.x, ch.z + 0.24);
      bctx.fillStyle = "rgba(255, 228, 165, 0.42)";
      bctx.fillText(ch.tone, tx, ty);
    }

    // Center gallery calligraphy emblem "PIGMENT · 琉璃"
    const [ex, ey] = toPx(CENTER_X, 0.86);
    bctx.fillStyle = "rgba(246, 210, 134, 0.34)";
    bctx.font = "300 26px system-ui, -apple-system, sans-serif";
    bctx.fillText("P I G M E N T .", ex, ey);
    bctx.font = "500 18px system-ui, 'PingFang SC', serif";
    bctx.fillStyle = "rgba(122, 232, 216, 0.36)";
    bctx.fillText("琉 璃 墨 韵 · X R", ex, ey + 28);

    // Flipper sweep guide arcs
    const [plx, ply] = toPx(PIVOT_LX, PIVOT_Z);
    const [prx, pry] = toPx(PIVOT_RX, PIVOT_Z);
    bctx.strokeStyle = "rgba(96, 198, 255, 0.24)";
    bctx.lineWidth = 1.6;
    bctx.setLineDash([6, 6]);
    bctx.beginPath();
    bctx.arc(plx, ply, scaleR(0.69), -0.58, 0.50);
    bctx.stroke();
    bctx.beginPath();
    bctx.arc(prx, pry, scaleR(0.69), Math.PI - 0.50, Math.PI + 0.58);
    bctx.stroke();
    bctx.setLineDash([]);

    // Shooter lane golden launch chevron markings
    const [sx, syTop] = toPx(SHOOTER_X, -0.85);
    const [, syBot] = toPx(SHOOTER_X, 2.05);
    bctx.strokeStyle = "rgba(255, 192, 74, 0.34)";
    bctx.lineWidth = 2.0;
    for (let y = syBot - 30; y > syTop + 20; y -= 44) {
      bctx.beginPath();
      bctx.moveTo(sx - 11, y + 8);
      bctx.lineTo(sx, y - 5);
      bctx.lineTo(sx + 11, y + 8);
      bctx.stroke();
    }

    // Drain trough warning chevron accent
    const [dlx, dly] = toPx(DRAIN_L, 2.48);
    const [drx] = toPx(DRAIN_R, 2.48);
    bctx.strokeStyle = "rgba(255, 122, 92, 0.42)";
    bctx.lineWidth = 2.2;
    bctx.beginPath();
    bctx.moveTo(dlx + 6, dly);
    bctx.lineTo(drx - 6, dly);
    bctx.stroke();

    bctx.restore();
    dirty = true;
  }

  /**
   * Paints an organic multi-lobe luminous watercolor blossom + coffee-ring pigment edge onto the glazed canvas.
   */
  function paintWatercolorSplat(px, pz, css, radiusLogical = 0.42, strength = 0.85, seed = 1.0, addRipple = true) {
    const [cx, cy] = toPx(px, pz);
    const baseR = scaleR(radiusLogical);
    const [r, g, b] = hexToRgb(css);

    let s = Math.floor(Math.abs(seed * 99991) + px * 313 + pz * 719) >>> 0;
    const rng = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };

    bctx.save();
    // Luminous additive-screen fusion on dark glazed paper so colors glow vibrantly in OST!
    bctx.globalCompositeOperation = "screen";

    // 1. Central feathered watercolor wash with luminous edge ring (coffee-ring effect)
    const grad = bctx.createRadialGradient(cx, cy, baseR * 0.08, cx, cy, baseR);
    grad.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, ${(0.42 * strength).toFixed(3)})`);
    grad.addColorStop(0.58, `rgba(${r}, ${g}, ${b}, ${(0.34 * strength).toFixed(3)})`);
    grad.addColorStop(0.84, `rgba(${Math.min(255, r + 32)}, ${Math.min(255, g + 32)}, ${Math.min(255, b + 32)}, ${(0.52 * strength).toFixed(3)})`);
    grad.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0)`);
    bctx.fillStyle = grad;
    bctx.beginPath();
    bctx.arc(cx, cy, baseR, 0, Math.PI * 2);
    bctx.fill();

    // 2. 6 organic feathered secondary ink petals radiating outward
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + (rng() - 0.5) * 0.7;
      const dist = baseR * (0.36 + rng() * 0.55);
      const lx = cx + Math.cos(ang) * dist;
      const ly = cy + Math.sin(ang) * dist;
      const lr = baseR * (0.30 + rng() * 0.34);
      const lg = bctx.createRadialGradient(lx, ly, lr * 0.1, lx, ly, lr);
      lg.addColorStop(0.0, `rgba(${r}, ${g}, ${b}, ${(0.32 * strength).toFixed(3)})`);
      lg.addColorStop(0.75, `rgba(${r}, ${g}, ${b}, ${(0.24 * strength).toFixed(3)})`);
      lg.addColorStop(1.0, `rgba(${r}, ${g}, ${b}, 0)`);
      bctx.fillStyle = lg;
      bctx.beginPath();
      bctx.arc(lx, ly, lr, 0, Math.PI * 2);
      bctx.fill();
    }

    // 3. 10 Pollock kinetic micro-droplets around splash
    bctx.fillStyle = `rgba(${Math.min(255, r + 40)}, ${Math.min(255, g + 40)}, ${Math.min(255, b + 40)}, ${(0.62 * strength).toFixed(3)})`;
    for (let j = 0; j < 10; j++) {
      const ang = rng() * Math.PI * 2;
      const dist = baseR * (0.85 + rng() * 0.95);
      const dr = 2.0 + rng() * 4.2;
      bctx.beginPath();
      bctx.arc(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist, dr, 0, Math.PI * 2);
      bctx.fill();
    }

    bctx.restore();

    if (addRipple) {
      activeRipples.push({
        x: px,
        z: pz,
        css,
        age: 0,
        life: 0.72,
        maxR: radiusLogical * 2.15,
      });
      if (activeRipples.length > 18) activeRipples.shift();
    }
    dirty = true;
  }

  /**
   * Fine luminous trail brushed by an ink-charged jade marble rolling across the glazed surface.
   */
  function paintTrail(ax, az, bx, bz, css, charge = 0.5) {
    const [x0, y0] = toPx(ax, az);
    const [x1, y1] = toPx(bx, bz);
    const [r, g, b] = hexToRgb(css);
    bctx.save();
    bctx.globalCompositeOperation = "screen";
    bctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(0.22 * charge).toFixed(3)})`;
    bctx.lineWidth = 2.6 + charge * 2.8;
    bctx.lineCap = "round";
    bctx.beginPath();
    bctx.moveTo(x0, y0);
    bctx.lineTo(x1, y1);
    bctx.stroke();
    bctx.restore();
    dirty = true;
  }

  function clear() {
    activeRipples.length = 0;
    drawBaseGlazePaper();
    compositeToDisplay();
  }

  function replaySplats(splats) {
    drawBaseGlazePaper();
    for (const sp of splats) {
      paintWatercolorSplat(sp.x, sp.z, sp.css, sp.r, sp.strength, sp.seed, false);
    }
    compositeToDisplay();
  }

  function compositeToDisplay() {
    dctx.clearRect(0, 0, TEX_W, TEX_H);
    dctx.drawImage(baseCanvas, 0, 0);

    if (activeRipples.length > 0) {
      dctx.save();
      dctx.globalCompositeOperation = "screen";
      for (const rp of activeRipples) {
        const u = rp.age / rp.life;
        const fade = (1 - u) * (1 - u);
        const [rx, ry] = toPx(rp.x, rp.z);
        const rad = scaleR(0.14 + (rp.maxR - 0.14) * (1 - Math.pow(1 - u, 2.2)));
        const [r, g, b] = hexToRgb(rp.css);
        dctx.strokeStyle = `rgba(${Math.min(255, r + 55)}, ${Math.min(255, g + 55)}, ${Math.min(255, b + 55)}, ${(0.85 * fade).toFixed(3)})`;
        dctx.lineWidth = Math.max(1.5, 6.5 * (1 - u));
        dctx.beginPath();
        dctx.arc(rx, ry, rad, 0, Math.PI * 2);
        dctx.stroke();

        // Inner harmonic secondary ripple
        if (rad > 16) {
          dctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(0.45 * fade).toFixed(3)})`;
          dctx.lineWidth = 2.2;
          dctx.beginPath();
          dctx.arc(rx, ry, rad * 0.68, 0, Math.PI * 2);
          dctx.stroke();
        }
      }
      dctx.restore();
    }

    texture.needsUpdate = true;
    dirty = false;
  }

  function update(dt) {
    if (activeRipples.length > 0) {
      for (let i = activeRipples.length - 1; i >= 0; i--) {
        activeRipples[i].age += dt;
        if (activeRipples[i].age >= activeRipples[i].life) {
          activeRipples.splice(i, 1);
        }
      }
      dirty = true;
    }
    if (dirty) {
      compositeToDisplay();
    }
  }

  // Initialize glazed paper texture
  drawBaseGlazePaper();
  compositeToDisplay();

  // Build Dome-Topped 3D Playfield Surface Mesh strictly trimmed to cabinet interior (ZERO protruding corners!)
  const shape = new THREE.Shape();
  // Shape lives in 2D (x, y) -> after rotateX(-PI/2), shape.y maps to -z!
  // So shape y = -pz -> top dome center is (0, -TOP_ARC_CZ) = (0, +0.78), bottom edge is y = -2.72
  const rDome = 1.98;
  const domeCy = -TOP_ARC_CZ;
  shape.moveTo(-rDome, -2.72);
  shape.lineTo(rDome, -2.72);
  shape.lineTo(rDome, domeCy);
  shape.absarc(TOP_ARC_CX, domeCy, rDome, 0, Math.PI, false);
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape, 40);
  // Normalize UVs onto exact [PF_MIN_X..PF_MAX_X] x [PF_MIN_Z..PF_MAX_Z] matching toPx()!
  const posAttr = geo.attributes.position;
  const uvArr = new Float32Array(posAttr.count * 2);
  for (let i = 0; i < posAttr.count; i++) {
    const sx = posAttr.getX(i);
    const sy = posAttr.getY(i); // maps to pz = -sy after rotateX(-PI/2)
    const pz = -sy;
    const u = (sx - PF_MIN_X) / PF_W;
    // CanvasTexture default flipY=true -> v=1 at top (PF_MIN_Z), v=0 at bottom (PF_MAX_Z)
    const v = 1.0 - (pz - PF_MIN_Z) / PF_H;
    uvArr[i * 2] = u;
    uvArr[i * 2 + 1] = v;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uvArr, 2));
  geo.rotateX(-Math.PI * 0.5);

  const mat = new THREE.MeshStandardMaterial({
    map: texture,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: texture,
    emissiveIntensity: ostMode ? 0.96 : 0.72,
    roughness: 0.42,
    metalness: 0.08,
    envMap: envMap || null,
    envMapIntensity: 0.55,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "watercolor-glaze-playfield";
  mesh.position.set(0, 0.004, 0);
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;

  return {
    mesh,
    texture,
    paintWatercolorSplat,
    paintTrail,
    clear,
    replaySplats,
    update,
  };
}
