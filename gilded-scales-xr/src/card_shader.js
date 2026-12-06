// 6DoF True Parallax Holographic Foil Card Factory & Single-Pass Custom Shader
// Engineered exclusively for 6DoF XR headsets (VITURE Luma Ultra 52° OST):
// - Real-time tangent-space viewDir parallax depth shift (recessed filigree background + elevated embossed alchemy sigil)
// - Iridescent 24K holographic diffraction foil sweeping dynamically with head/hand angle
// - Bold, ultra-legible big icons & oversized stat badges (ZERO small-text eye fatigue!)
// - Sculpted thick forged-brass 3D card body + baroque scales card back

import { CARD_DEFS } from "./config.js";

// Shared cached geometry & materials per init(ctx) session (disposed automatically on ctx.root unload)
export function createCardFactory(THREE, envMap, ostMode = false) {
  const CARD_W = 0.72;
  const CARD_H = 1.02;
  const CARD_D = 0.036;

  // Shared 3D bevel-styled card slab geometry + front face quad + back face quad
  const frameGeo = new THREE.BoxGeometry(CARD_W, CARD_H, CARD_D);
  const faceGeo = new THREE.PlaneGeometry(CARD_W - 0.045, CARD_H - 0.045);

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0xd9a84e,
    metalness: 0.88,
    roughness: 0.24,
    envMap,
    envMapIntensity: ostMode ? 1.35 : 1.08,
    emissive: new THREE.Color(0x3a2408),
    emissiveIntensity: ostMode ? 0.45 : 0.22,
  });

  const texCache = new Map();

  function drawSigil(g, sigil, cx, cy, r, accent) {
    g.save();
    g.translate(cx, cy);
    g.lineCap = "round";
    g.lineJoin = "round";

    // Outer double alchemical halo ring
    g.strokeStyle = "#ffe596";
    g.lineWidth = 7;
    g.beginPath();
    g.arc(0, 0, r * 1.06, 0, Math.PI * 2);
    g.stroke();

    g.strokeStyle = accent;
    g.lineWidth = 4;
    g.beginPath();
    g.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    g.stroke();

    // Subtle 8-point compass ticks
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      g.beginPath();
      g.moveTo(Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92);
      g.lineTo(Math.cos(a) * r * 1.12, Math.sin(a) * r * 1.12);
      g.stroke();
    }

    // Crisp iconic emblem in center
    g.fillStyle = accent;
    g.strokeStyle = "#fff5cf";
    g.lineWidth = 8;

    if (sigil === "golem" || sigil === "colossus") {
      // Armored Golem / Titan Helmet & Heavy Shield Silhouette
      g.beginPath();
      g.moveTo(0, -r * 0.72);
      g.lineTo(r * 0.58, -r * 0.36);
      g.lineTo(r * 0.46, r * 0.48);
      g.lineTo(0, r * 0.76);
      g.lineTo(-r * 0.46, r * 0.48);
      g.lineTo(-r * 0.58, -r * 0.36);
      g.closePath();
      g.fill();
      g.stroke();
      // Visor crown & core gem
      g.fillStyle = "#180c12";
      g.fillRect(-r * 0.34, -r * 0.16, r * 0.68, r * 0.16);
      g.fillStyle = sigil === "colossus" ? "#fff2a6" : "#ffdf70";
      g.beginPath();
      g.moveTo(0, r * 0.08);
      g.lineTo(r * 0.18, r * 0.28);
      g.lineTo(0, r * 0.48);
      g.lineTo(-r * 0.18, r * 0.28);
      g.closePath();
      g.fill();
    } else if (sigil === "mercury") {
      // Interlocking Quicksilver Twin Infinity Rings (×2 Adjacent)
      g.lineWidth = 14;
      g.strokeStyle = accent;
      g.beginPath();
      g.arc(-r * 0.30, 0, r * 0.36, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(r * 0.30, 0, r * 0.36, 0, Math.PI * 2);
      g.stroke();
      g.lineWidth = 6;
      g.strokeStyle = "#fff7d6";
      g.beginPath();
      g.arc(-r * 0.30, 0, r * 0.36, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(r * 0.30, 0, r * 0.36, 0, Math.PI * 2);
      g.stroke();
      // Central ×2 diamond flare
      g.fillStyle = "#fff7d6";
      g.beginPath();
      g.moveTo(0, -r * 0.24);
      g.lineTo(r * 0.18, 0);
      g.lineTo(0, r * 0.24);
      g.lineTo(-r * 0.18, 0);
      g.closePath();
      g.fill();
    } else if (sigil === "prism") {
      // Astral Prism Star Pyramid
      g.beginPath();
      g.moveTo(0, -r * 0.74);
      g.lineTo(r * 0.66, r * 0.50);
      g.lineTo(-r * 0.66, r * 0.50);
      g.closePath();
      g.fill();
      g.stroke();
      // Refracted inner star core
      g.fillStyle = "#fff8dc";
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 - Math.PI / 2;
        const rad = i % 2 === 0 ? r * 0.40 : r * 0.16;
        if (i === 0) g.moveTo(Math.cos(a) * rad, Math.sin(a) * rad + r * 0.08);
        else g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad + r * 0.08);
      }
      g.closePath();
      g.fill();
    } else if (sigil === "flame") {
      // Molten Direct-Strike Crucible Flame
      g.beginPath();
      g.moveTo(0, -r * 0.78);
      g.bezierCurveTo(r * 0.62, -r * 0.20, r * 0.68, r * 0.48, 0, r * 0.72);
      g.bezierCurveTo(-r * 0.68, r * 0.48, -r * 0.62, -r * 0.20, 0, -r * 0.78);
      g.fill();
      g.stroke();
      g.fillStyle = "#ffe985";
      g.beginPath();
      g.moveTo(0, -r * 0.26);
      g.bezierCurveTo(r * 0.28, r * 0.06, r * 0.26, r * 0.44, 0, r * 0.52);
      g.bezierCurveTo(-r * 0.26, r * 0.44, -r * 0.28, r * 0.06, 0, -r * 0.26);
      g.fill();
    } else if (sigil === "shield") {
      // Emerald Baroque Heater Shield
      g.beginPath();
      g.moveTo(0, -r * 0.72);
      g.lineTo(r * 0.60, -r * 0.46);
      g.quadraticCurveTo(r * 0.56, r * 0.34, 0, r * 0.76);
      g.quadraticCurveTo(-r * 0.56, r * 0.34, -r * 0.60, -r * 0.46);
      g.closePath();
      g.fill();
      g.stroke();
      g.strokeStyle = "#fff8dc";
      g.lineWidth = 10;
      g.beginPath();
      g.moveTo(0, -r * 0.46);
      g.lineTo(0, r * 0.46);
      g.moveTo(-r * 0.34, -r * 0.06);
      g.lineTo(r * 0.34, -r * 0.06);
      g.stroke();
    } else if (sigil === "surge") {
      // Aether Surge Double Lightning Bolt + Card Draw Spark
      g.beginPath();
      g.moveTo(r * 0.16, -r * 0.74);
      g.lineTo(-r * 0.42, r * 0.06);
      g.lineTo(r * 0.04, r * 0.06);
      g.lineTo(-r * 0.18, r * 0.74);
      g.lineTo(r * 0.44, -r * 0.08);
      g.lineTo(-r * 0.02, -r * 0.08);
      g.closePath();
      g.fill();
      g.stroke();
    } else {
      // Philosopher's Shard Octagram Crystal
      g.beginPath();
      g.moveTo(0, -r * 0.76);
      g.lineTo(r * 0.46, -r * 0.12);
      g.lineTo(0, r * 0.76);
      g.lineTo(-r * 0.46, -r * 0.12);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = "#fff4d9";
      g.beginPath();
      g.moveTo(0, -r * 0.44);
      g.lineTo(r * 0.22, -r * 0.06);
      g.lineTo(0, r * 0.40);
      g.lineTo(-r * 0.22, -r * 0.06);
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  function getCardTextures(spec) {
    const key = spec.cacheKey || spec.id;
    if (texCache.has(key)) return texCache.get(key);

    const W = 512;
    const H = 704;

    // 1. Base Layer Texture: Deep baroque velvet background + ornate gold border + ultra-bold title & stats
    const cBase = document.createElement("canvas");
    cBase.width = W;
    cBase.height = H;
    const g = cBase.getContext("2d");

    // Deep burgundy-obsidian radial vignette
    const grad = g.createRadialGradient(W * 0.5, H * 0.42, 40, W * 0.5, H * 0.5, H * 0.62);
    grad.addColorStop(0, spec.rare ? "#3b1736" : "#34101c");
    grad.addColorStop(0.65, "#190811");
    grad.addColorStop(1, "#0d0409");
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);

    // Ornate double gold frame with corner diamonds
    g.strokeStyle = "#f2c35c";
    g.lineWidth = 12;
    g.strokeRect(18, 18, W - 36, H - 36);
    g.strokeStyle = spec.accent;
    g.lineWidth = 4;
    g.strokeRect(34, 34, W - 68, H - 68);

    // Top-left Aether Cost Medallion (huge crisp numeral!)
    if (typeof spec.cost === "number") {
      g.fillStyle = "#160a14";
      g.strokeStyle = "#ffd875";
      g.lineWidth = 7;
      g.beginPath();
      g.arc(76, 78, 44, 0, Math.PI * 2);
      g.fill();
      g.stroke();

      g.fillStyle = "#7af5ff";
      g.font = "900 54px system-ui, -apple-system, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(`${spec.cost}`, 76, 81);
    }

    // Top-right Attack / Power Medallion (oversized!)
    if (typeof spec.atk === "number" && spec.atk > 0) {
      g.fillStyle = "#260912";
      g.strokeStyle = "#ffd875";
      g.lineWidth = 7;
      g.beginPath();
      g.arc(W - 76, 78, 44, 0, Math.PI * 2);
      g.fill();
      g.stroke();

      g.fillStyle = "#ffe074";
      g.font = "900 54px system-ui, -apple-system, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(`${spec.atk}`, W - 76, 81);
    }

    // Bottom Baroque Stat Banner (huge legible badge + big Chinese title — ZERO small text!)
    g.fillStyle = "rgba(14, 6, 12, 0.92)";
    g.strokeStyle = spec.accent;
    g.lineWidth = 5;
    g.beginPath();
    g.roundRect(44, 488, W - 88, 168, 22);
    g.fill();
    g.stroke();

    // Oversized mechanic badge (e.g. "⇄ ×2", "✦ ×2", "⚔ 6", "⚖ +2")
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = spec.accent;
    g.font = "900 58px system-ui, -apple-system, sans-serif";
    g.fillText(spec.badge || "", W * 0.5, 540);

    // Clear bold Chinese card title
    g.fillStyle = "#fff5dc";
    g.font = "800 44px system-ui, -apple-system, sans-serif";
    g.fillText(spec.nameZh || spec.titleZh || "", W * 0.5, 608);

    // 2. Parallax Floating Emblem & Foil Mask Layer (rendered with real-time 6DoF depth offset!)
    const cPar = document.createElement("canvas");
    cPar.width = W;
    cPar.height = H;
    const gp = cPar.getContext("2d");
    gp.clearRect(0, 0, W, H);

    // Draw floating centerpiece alchemy sigil at (W/2, 290)
    drawSigil(gp, spec.sigil || "golem", W * 0.5, 292, 134, spec.accent);

    // Subtle filigree corners on parallax layer so whole card shows tactile 3D foil gleam
    gp.strokeStyle = "rgba(255, 224, 130, 0.85)";
    gp.lineWidth = 6;
    for (const [cx, cy, sx, sy] of [
      [54, 150, 1, 1],
      [W - 54, 150, -1, 1],
      [54, 456, 1, -1],
      [W - 54, 456, -1, -1],
    ]) {
      gp.beginPath();
      gp.moveTo(cx, cy + sy * 34);
      gp.lineTo(cx, cy);
      gp.lineTo(cx + sx * 34, cy);
      gp.stroke();
    }

    const baseTex = new THREE.CanvasTexture(cBase);
    baseTex.colorSpace = THREE.SRGBColorSpace;
    baseTex.anisotropy = 4;

    const parTex = new THREE.CanvasTexture(cPar);
    parTex.colorSpace = THREE.SRGBColorSpace;
    parTex.anisotropy = 4;

    const pair = { baseTex, parTex };
    texCache.set(key, pair);
    return pair;
  }

  /**
   * Builds a 3D volumetric Parallax Foil Alchemy Card mesh group.
   * When flat=true (placed inside table's sculpted brass slot), emits a single crisp front face (1 draw call!).
   */
  function createCardMesh(cardIdOrSpec, { name = "alchemy-card", scale = 1.0, flat = false } = {}) {
    const spec = typeof cardIdOrSpec === "string" ? CARD_DEFS[cardIdOrSpec] : cardIdOrSpec;
    if (!spec) throw new Error(`Unknown card spec: ${cardIdOrSpec}`);
    const { baseTex, parTex } = getCardTextures(spec);

    const group = new THREE.Group();
    group.name = name;
    group.scale.setScalar(scale);

    // 1. Thick forged-brass 3D card body (only needed for floating hand & reward cards)
    let body = null;
    if (!flat) {
      body = new THREE.Mesh(frameGeo, frameMat);
      body.name = `${name}-body`;
      group.add(body);
    }

    // 2. Single-Pass 6DoF True Parallax Holographic Foil Front Face
    const uniforms = {
      uBaseMap: { value: baseTex },
      uParallaxMap: { value: parTex },
      uTime: { value: 0 },
      uHover: { value: 0 },
      uSelected: { value: 0 },
      uFoilHue: { value: spec.foilHue ?? 0.14 },
      uOstGain: { value: ostMode ? 1.24 : 1.0 },
    };

    const foilMat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vViewLocal;
        void main() {
          vUv = uv;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vec3 worldView = normalize(cameraPosition - worldPos.xyz);
          // Transform world view direction into card's local tangent space (X=right, Y=up, Z=front normal)
          mat3 invRot = transpose(mat3(modelMatrix));
          vViewLocal = normalize(invRot * worldView);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying vec3 vViewLocal;
        uniform sampler2D uBaseMap;
        uniform sampler2D uParallaxMap;
        uniform float uTime;
        uniform float uHover;
        uniform float uSelected;
        uniform float uFoilHue;
        uniform float uOstGain;

        vec3 baroqueRainbow(float t) {
          // Refined 24K Gold -> Emerald -> Rose-Gold -> Warm Gold iridescent diffraction spectrum
          vec3 a = vec3(0.72, 0.58, 0.42);
          vec3 b = vec3(0.32, 0.34, 0.28);
          vec3 c = vec3(1.0, 1.0, 1.0);
          vec3 d = vec3(0.05, 0.30, 0.62);
          return a + b * cos(6.28318 * (c * t + d));
        }

        void main() {
          // True 6DoF view-angle parallax offset vector
          vec2 pShift = vViewLocal.xy / max(abs(vViewLocal.z), 0.38);
          pShift = clamp(pShift, vec2(-0.85), vec2(0.85));

          // Layer 0: Deep recessed geometric starfield grid inside the card window (negative depth)
          vec2 deepUv = vUv - pShift * 0.048;
          vec2 grid = abs(fract(deepUv * vec2(8.0, 11.0)) - 0.5);
          float starWeb = smoothstep(0.46, 0.49, max(grid.x, grid.y)) * 0.18;
          float radialWin = 1.0 - smoothstep(0.18, 0.48, length((deepUv - vec2(0.5, 0.58)) * vec2(1.0, 1.35)));

          // Layer 1: Base velvet, gold frame & crisp typography
          vec4 baseCol = texture2D(uBaseMap, vUv);

          // Layer 2: Inner parallax drop shadow beneath floating alchemy sigil
          vec2 shUv = clamp(vUv - pShift * 0.012 + vec2(0.014, -0.014), 0.0, 1.0);
          float shAlpha = texture2D(uParallaxMap, shUv).a * 0.58;

          // Layer 3: Elevated floating embossed alchemy sigil (positive 6DoF parallax!)
          vec2 embUv = clamp(vUv + pShift * 0.028, 0.0, 1.0);
          vec4 embCol = texture2D(uParallaxMap, embUv);

          // Iridescent 24K holographic diffraction foil reacting smoothly to head/hand viewing angle
          float ndv = clamp(abs(vViewLocal.z), 0.0, 1.0);
          float anglePhase = vViewLocal.x * 2.8 + vViewLocal.y * 1.9 + vUv.x * 1.1 + vUv.y * 0.8 + uFoilHue;
          vec3 holo = baroqueRainbow(anglePhase + uTime * 0.09);

          // Diagonal sweeping specular 24K foil sheen band
          float sweepPos = dot(vUv - 0.5, vec2(0.75, 0.66)) + vViewLocal.x * 0.65 - vViewLocal.y * 0.35;
          float sheen = exp(-pow((sweepPos - sin(uTime * 0.75 + uFoilHue * 6.28) * 0.35) * 6.2, 2.0));
          float fresnel = pow(1.0 - ndv, 2.2);

          // Border gold mask (catches strong holographic trim shimmer)
          vec2 edgeD = abs(vUv - 0.5) * 2.0;
          float borderMask = smoothstep(0.82, 0.94, max(edgeD.x, edgeD.y));

          // Composite all 3 depth layers
          vec3 col = baseCol.rgb;
          col += holo * (starWeb * radialWin * (0.45 + 0.55 * uHover + 0.45 * uSelected));
          col *= (1.0 - shAlpha * (1.0 - embCol.a));
          col = mix(col, embCol.rgb, embCol.a);

          // Apply 24K holographic foil diffraction onto embossed sigil + gold frame + hover sweep
          float foilMask = clamp(embCol.a * 0.92 + borderMask * 0.85 + 0.16, 0.0, 1.0);
          float foilEnergy = (0.24 + 0.42 * sheen + 0.38 * fresnel + 0.32 * uHover + 0.36 * uSelected);
          col += holo * foilMask * foilEnergy * 0.56;

          // Selection radiant gold outline boost
          if (uSelected > 0.01) {
            col += vec3(1.0, 0.84, 0.34) * borderMask * uSelected * 0.65;
          }

          col *= uOstGain;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const frontFace = new THREE.Mesh(faceGeo, foilMat);
    frontFace.position.z = flat ? 0.002 : CARD_D * 0.5 + 0.002;
    frontFace.userData.noCollider = !flat;
    frontFace.userData.noHighlight = true;
    group.add(frontFace);

    return { group, body: body || frontFace, uniforms, spec };
  }

  return { createCardMesh, CARD_W, CARD_H, CARD_D };
}

function makeCardBackTexture(THREE) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 352;
  const g = c.getContext("2d");
  g.fillStyle = "#180812";
  g.fillRect(0, 0, 256, 352);
  g.strokeStyle = "#e6b84c";
  g.lineWidth = 8;
  g.strokeRect(14, 14, 228, 324);
  g.strokeStyle = "#9e7226";
  g.lineWidth = 3;
  g.strokeRect(26, 26, 204, 300);

  // Symmetric Baroque scales emblem on card back
  g.translate(128, 176);
  g.strokeStyle = "#f2c95d";
  g.lineWidth = 5;
  g.beginPath();
  g.arc(0, 0, 62, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.moveTo(0, -48);
  g.lineTo(0, 48);
  g.moveTo(-42, -16);
  g.lineTo(42, -16);
  g.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
