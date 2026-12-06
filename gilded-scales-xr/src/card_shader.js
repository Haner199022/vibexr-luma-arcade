// Gilded Scales V2 Flagship — 6DoF True Parallax Holographic Foil Card Factory
// Single-Pass Custom Shader tailored for VITURE Luma Ultra 6DoF OST:
// - Real-time tangent-space viewDir shifts recessed occult filigree vs elevated alchemy sigil
// - Iridescent 24K diffraction foil sweep + distinct visual treatments for Coatings:
//     * none    : Deep baroque velvet + gold foil trim
//     * gilded  : Radiant molten 24K gold sheen (+35 Chips)
//     * crimson : Pulsing blood-ruby crystalline veins (x1.5 Mult)
//     * glass   : Translucent prismatic cyan-silver refraction glass (x2.2 Mult, 25% shatter)

import { COATINGS, RANK_ROMAN, SUITS } from "./config.js";

export function createCardFactory(THREE, envMap, ostMode = false) {
  const CARD_W = 0.72;
  const CARD_H = 1.02;
  const CARD_D = 0.036;

  const frameGeo = new THREE.BoxGeometry(CARD_W, CARD_H, CARD_D);
  const faceGeo = new THREE.PlaneGeometry(CARD_W - 0.042, CARD_H - 0.042);

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0xdca94a,
    metalness: 0.88,
    roughness: 0.22,
    envMap,
    envMapIntensity: ostMode ? 1.38 : 1.12,
    emissive: new THREE.Color(0x3a2408),
    emissiveIntensity: ostMode ? 0.44 : 0.20,
  });

  const texCache = new Map();

  function drawSuitEmblem(g, suitId, cx, cy, r, accent) {
    g.save();
    g.translate(cx, cy);
    g.lineCap = "round";
    g.lineJoin = "round";

    // Outer double occult compass halo
    g.strokeStyle = "#ffe596";
    g.lineWidth = 7;
    g.beginPath();
    g.arc(0, 0, r * 1.06, 0, Math.PI * 2);
    g.stroke();

    g.strokeStyle = accent;
    g.lineWidth = 4;
    g.beginPath();
    g.arc(0, 0, r * 0.91, 0, Math.PI * 2);
    g.stroke();

    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      g.beginPath();
      g.moveTo(Math.cos(a) * r * 0.91, Math.sin(a) * r * 0.91);
      g.lineTo(Math.cos(a) * r * 1.14, Math.sin(a) * r * 1.14);
      g.stroke();
    }

    g.fillStyle = accent;
    g.strokeStyle = "#fff7dd";
    g.lineWidth = 8;

    if (suitId === "sulfur") {
      // Alchemical Sulfur Triangle + Crossed Flame Crest
      g.beginPath();
      g.moveTo(0, -r * 0.78);
      g.lineTo(r * 0.68, r * 0.24);
      g.lineTo(-r * 0.68, r * 0.24);
      g.closePath();
      g.fill();
      g.stroke();
      g.strokeStyle = "#ffe688";
      g.lineWidth = 12;
      g.beginPath();
      g.moveTo(0, r * 0.24);
      g.lineTo(0, r * 0.78);
      g.moveTo(-r * 0.34, r * 0.52);
      g.lineTo(r * 0.34, r * 0.52);
      g.stroke();
    } else if (suitId === "mercury") {
      // Alchemical Mercury Horned Orb + Cross
      g.beginPath();
      g.arc(0, 0, r * 0.38, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.lineWidth = 12;
      g.strokeStyle = "#b8f6ff";
      g.beginPath();
      g.arc(0, -r * 0.44, r * 0.36, 0.15 * Math.PI, 0.85 * Math.PI);
      g.stroke();
      g.beginPath();
      g.moveTo(0, r * 0.38);
      g.lineTo(0, r * 0.78);
      g.moveTo(-r * 0.28, r * 0.58);
      g.lineTo(r * 0.28, r * 0.58);
      g.stroke();
    } else if (suitId === "salt") {
      // Alchemical Salt Emerald Octahedron + Equator Bar
      g.beginPath();
      g.moveTo(0, -r * 0.76);
      g.lineTo(r * 0.64, 0);
      g.lineTo(0, r * 0.76);
      g.lineTo(-r * 0.64, 0);
      g.closePath();
      g.fill();
      g.stroke();
      g.strokeStyle = "#fff7dd";
      g.lineWidth = 12;
      g.beginPath();
      g.moveTo(-r * 0.60, 0);
      g.lineTo(r * 0.60, 0);
      g.stroke();
    } else if (suitId === "aurum") {
      // Alchemical Aurum Solar Disc + 8 Sun Rays
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        g.strokeStyle = "#ffdf70";
        g.lineWidth = 10;
        g.beginPath();
        g.moveTo(Math.cos(a) * r * 0.46, Math.sin(a) * r * 0.46);
        g.lineTo(Math.cos(a) * r * 0.78, Math.sin(a) * r * 0.78);
        g.stroke();
      }
      g.beginPath();
      g.arc(0, 0, r * 0.44, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = "#1d1204";
      g.beginPath();
      g.arc(0, 0, r * 0.13, 0, Math.PI * 2);
      g.fill();
    } else {
      // Workshop Ritual Star Sigil
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 - Math.PI / 2;
        const rad = i % 2 === 0 ? r * 0.74 : r * 0.30;
        if (i === 0) g.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      g.closePath();
      g.fill();
      g.stroke();
    }
    g.restore();
  }

  function getAlchemicalCardTextures(suitId, rank, coatingId = "none") {
    const key = `card_${suitId}_${rank}_${coatingId}`;
    if (texCache.has(key)) return texCache.get(key);

    const suit = SUITS[suitId] || SUITS.aurum;
    const coat = COATINGS[coatingId] || COATINGS.none;
    const W = 512;
    const H = 704;

    // 1. Base Layer: Deep velvet/coating background + double baroque frame + oversized crisp rank/badge
    const cBase = document.createElement("canvas");
    cBase.width = W;
    cBase.height = H;
    const g = cBase.getContext("2d");

    const grad = g.createRadialGradient(W * 0.5, H * 0.44, 30, W * 0.5, H * 0.5, H * 0.62);
    if (coatingId === "glass") {
      grad.addColorStop(0, "#1c4a5e");
      grad.addColorStop(0.62, "#0d2534");
      grad.addColorStop(1, "#06131c");
    } else if (coatingId === "gilded") {
      grad.addColorStop(0, "#593d0b");
      grad.addColorStop(0.62, "#291a04");
      grad.addColorStop(1, "#120b02");
    } else if (coatingId === "crimson") {
      grad.addColorStop(0, "#580e24");
      grad.addColorStop(0.62, "#280510");
      grad.addColorStop(1, "#120207");
    } else {
      grad.addColorStop(0, suit.bgTop);
      grad.addColorStop(0.66, "#160810");
      grad.addColorStop(1, "#0a0308");
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);

    // Subtle coating surface pattern
    if (coatingId === "glass") {
      g.strokeStyle = "rgba(170, 245, 255, 0.24)";
      g.lineWidth = 4;
      for (let i = -2; i < 8; i++) {
        g.beginPath();
        g.moveTo(i * 110, 0);
        g.lineTo(i * 110 + 260, H);
        g.stroke();
      }
    } else if (coatingId === "crimson") {
      g.strokeStyle = "rgba(255, 70, 110, 0.26)";
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(40, 140); g.lineTo(180, 290); g.lineTo(120, 480);
      g.moveTo(470, 180); g.lineTo(340, 340); g.lineTo(420, 520);
      g.stroke();
    }

    // Ornate double baroque frame
    g.strokeStyle = coat.rimColor;
    g.lineWidth = 14;
    g.strokeRect(18, 18, W - 36, H - 36);
    g.strokeStyle = suit.accent;
    g.lineWidth = 5;
    g.strokeRect(36, 36, W - 72, H - 72);

    // Top-left HUGE crisp numeral (zero eye fatigue!)
    g.fillStyle = "#120810";
    g.strokeStyle = coat.rimColor;
    g.lineWidth = 8;
    g.beginPath();
    g.arc(82, 84, 50, 0, Math.PI * 2);
    g.fill();
    g.stroke();

    g.fillStyle = "#ffffff";
    g.font = "900 66px system-ui, -apple-system, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(`${rank}`, 82, 87);

    // Top-right Roman / Coating Pill Badge
    g.fillStyle = "#140910";
    g.strokeStyle = suit.accent;
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(W - 196, 46, 152, 66, 18);
    g.fill();
    g.stroke();
    g.fillStyle = suit.accent;
    g.font = "900 34px system-ui, -apple-system, sans-serif";
    g.fillText(`${suit.nameZh} ${RANK_ROMAN[rank] || rank}`, W - 120, 81);

    // Bottom plaque: Base Rank Chips + Coating Multiplier
    g.fillStyle = "rgba(10, 5, 11, 0.90)";
    g.strokeStyle = coat.rimColor;
    g.lineWidth = 5;
    g.beginPath();
    g.roundRect(46, H - 154, W - 92, 108, 18);
    g.fill();
    g.stroke();

    if (coatingId !== "none") {
      g.fillStyle = coat.rimColor;
      g.font = "900 44px system-ui, -apple-system, sans-serif";
      g.fillText(`${coat.nameZh} ${coat.badge}`, W / 2, H - 114);
      g.fillStyle = "#e6ebf4";
      g.font = "700 30px system-ui, -apple-system, sans-serif";
      g.fillText(`+${rank * 12} 分 · ${suit.nameEn}`, W / 2, H - 68);
    } else {
      g.fillStyle = "#ffe596";
      g.font = "900 48px system-ui, -apple-system, sans-serif";
      g.fillText(`+${rank * 12} 分`, W / 2, H - 112);
      g.fillStyle = suit.accent;
      g.font = "700 28px system-ui, -apple-system, sans-serif";
      g.fillText(`${suit.nameZh} · ${suit.nameEn}`, W / 2, H - 68);
    }

    const baseTex = new THREE.CanvasTexture(cBase);
    baseTex.colorSpace = THREE.SRGBColorSpace;
    baseTex.anisotropy = 4;

    // 2. Parallax Floating Emblem Layer (transparent overlay shifted dynamically by tangent viewDir!)
    const cSig = document.createElement("canvas");
    cSig.width = W;
    cSig.height = H;
    const gs = cSig.getContext("2d");
    gs.clearRect(0, 0, W, H);
    drawSuitEmblem(gs, suitId, W * 0.5, H * 0.45, 134, suit.accent);

    const sigTex = new THREE.CanvasTexture(cSig);
    sigTex.colorSpace = THREE.SRGBColorSpace;
    sigTex.anisotropy = 4;

    const pack = { baseTex, sigTex, foilHue: suit.foilHue, coatingId };
    texCache.set(key, pack);
    return pack;
  }

  function getWorkshopCardTextures(offer) {
    const key = `workshop_${offer.id}_${offer.badge}`;
    if (texCache.has(key)) return texCache.get(key);

    const W = 512;
    const H = 704;
    const cBase = document.createElement("canvas");
    cBase.width = W;
    cBase.height = H;
    const g = cBase.getContext("2d");

    const grad = g.createRadialGradient(W * 0.5, H * 0.42, 30, W * 0.5, H * 0.5, H * 0.64);
    grad.addColorStop(0, "#3b153b");
    grad.addColorStop(0.65, "#19081c");
    grad.addColorStop(1, "#0b030e");
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);

    g.strokeStyle = "#ffe066";
    g.lineWidth = 14;
    g.strokeRect(18, 18, W - 36, H - 36);
    g.strokeStyle = offer.accent;
    g.lineWidth = 5;
    g.strokeRect(36, 36, W - 72, H - 72);

    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = offer.accent;
    g.font = "900 32px system-ui, -apple-system, sans-serif";
    g.fillText(offer.categoryZh, W / 2, 74);

    g.fillStyle = "rgba(10, 5, 14, 0.90)";
    g.strokeStyle = offer.accent;
    g.lineWidth = 5;
    g.beginPath();
    g.roundRect(42, H - 186, W - 84, 140, 18);
    g.fill();
    g.stroke();

    g.fillStyle = "#ffffff";
    g.font = "900 42px system-ui, -apple-system, sans-serif";
    g.fillText(offer.titleZh, W / 2, H - 140);

    g.fillStyle = "#ffe066";
    g.font = "900 32px system-ui, -apple-system, sans-serif";
    g.fillText(offer.badge, W / 2, H - 96);

    g.fillStyle = "#d0dae8";
    g.font = "600 24px system-ui, -apple-system, sans-serif";
    g.fillText(offer.subZh, W / 2, H - 62);

    const baseTex = new THREE.CanvasTexture(cBase);
    baseTex.colorSpace = THREE.SRGBColorSpace;
    baseTex.anisotropy = 4;

    const cSig = document.createElement("canvas");
    cSig.width = W;
    cSig.height = H;
    const gs = cSig.getContext("2d");
    gs.clearRect(0, 0, W, H);
    drawSuitEmblem(gs, offer.sigil || "star", W * 0.5, H * 0.41, 118, offer.accent);

    const sigTex = new THREE.CanvasTexture(cSig);
    sigTex.colorSpace = THREE.SRGBColorSpace;
    sigTex.anisotropy = 4;

    const pack = { baseTex, sigTex, foilHue: 0.14, coatingId: "gilded" };
    texCache.set(key, pack);
    return pack;
  }

  function makeParallaxMaterial(texPack) {
    const isGlass = texPack.coatingId === "glass";
    const isGilded = texPack.coatingId === "gilded";
    const isCrimson = texPack.coatingId === "crimson";

    const uniforms = {
      uBaseTex: { value: texPack.baseTex },
      uSigTex: { value: texPack.sigTex },
      uTime: { value: 0 },
      uFoilHue: { value: texPack.foilHue },
      uHover: { value: 0 },
      uFlash: { value: 0 },
      uOstBoost: { value: ostMode ? 1.24 : 1.0 },
      uCoatingMode: { value: isGlass ? 3.0 : isCrimson ? 2.0 : isGilded ? 1.0 : 0.0 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms,
      transparent: isGlass,
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vViewPos;
        varying vec3 vWorldNormal;
        varying vec3 vTangentX;
        varying vec3 vTangentY;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          vWorldNormal = normalize(normalMatrix * normal);
          vTangentX = normalize(normalMatrix * vec3(1.0, 0.0, 0.0));
          vTangentY = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D uBaseTex;
        uniform sampler2D uSigTex;
        uniform float uTime;
        uniform float uFoilHue;
        uniform float uHover;
        uniform float uFlash;
        uniform float uOstBoost;
        uniform float uCoatingMode;
        varying vec2 vUv;
        varying vec3 vViewPos;
        varying vec3 vWorldNormal;
        varying vec3 vTangentX;
        varying vec3 vTangentY;

        vec3 hsv2rgb(vec3 c) {
          vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);
          vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
          return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
        }

        void main() {
          vec3 V = normalize(vViewPos);
          vec3 N = normalize(vWorldNormal);

          // Real 6DoF tangent-space view angle for true parallax diorama shift!
          float vx = dot(V, normalize(vTangentX));
          float vy = dot(V, normalize(vTangentY));
          vec2 viewShift = clamp(vec2(vx, vy), -0.75, 0.75);

          // Recessed background filigree layer + elevated floating alchemy emblem
          vec2 deepUv = vUv - viewShift * 0.022;
          vec2 sigUv = vUv + viewShift * (0.044 + 0.016 * uHover);

          vec4 baseCol = texture2D(uBaseTex, vUv);
          vec4 sigCol = texture2D(uSigTex, clamp(sigUv, 0.002, 0.998));

          // Subtle recessed constellation diamond grid reacting to head movement
          vec2 grid = abs(fract(deepUv * vec2(12.0, 16.0)) - 0.5);
          float gridLine = smoothstep(0.45, 0.495, max(grid.x, grid.y)) * 0.16;

          // Iridescent 24K holographic diffraction foil band sweeping across viewing angle
          float diag = vUv.x * 1.45 + vUv.y * 0.95 + vx * 1.9 + vy * 1.3 + sin(uTime * 1.1) * 0.12;
          float foilBand = pow(0.5 + 0.5 * sin(diag * 7.5), 4.0);
          float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.1);

          vec3 holoHue = hsv2rgb(vec3(fract(uFoilHue + diag * 0.24), 0.72, 1.0));
          vec3 goldTint = vec3(1.0, 0.85, 0.42);
          vec3 foilCol = mix(goldTint, holoHue, 0.56);

          // Composite base + recessed lattice + parallax emblem
          vec3 col = baseCol.rgb + goldTint * gridLine;
          col = mix(col, sigCol.rgb * (1.10 + 0.28 * uHover), sigCol.a);

          // Coating-specific 3A material enhancement
          float foilPower = (0.14 + 0.22 * uHover + 0.16 * sigCol.a);
          if (uCoatingMode > 2.5) {
            // Glass: crisp prismatic refraction shimmer
            col += vec3(0.50, 0.94, 1.0) * (fresnel * 0.55 + foilBand * 0.34);
          } else if (uCoatingMode > 1.5) {
            // Crimson: pulsing ruby veins
            float pulse = 0.65 + 0.35 * sin(uTime * 3.8);
            col += vec3(1.0, 0.18, 0.36) * (fresnel * 0.48 * pulse + foilBand * 0.22);
          } else if (uCoatingMode > 0.5) {
            // Gilded: radiant molten 24K sheen
            col += vec3(1.0, 0.84, 0.32) * (foilBand * 0.42 + fresnel * 0.36);
          }

          col += foilCol * (foilBand * foilPower + fresnel * (0.20 + 0.16 * uHover));
          col += vec3(1.0, 0.92, 0.68) * (uFlash * 0.92);
          col *= uOstBoost;

          float alpha = uCoatingMode > 2.5 ? 0.90 : 1.0;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    return { mat, uniforms };
  }

  function createAlchemicalCardMesh(cardData, { name = "card", scale = 1.0, flat = false } = {}) {
    const texPack = getAlchemicalCardTextures(cardData.suit, cardData.rank, cardData.coating || "none");
    const { mat, uniforms } = makeParallaxMaterial(texPack);

    const group = new THREE.Group();
    group.name = name;
    group.scale.setScalar(scale);

    if (!flat) {
      const slab = new THREE.Mesh(frameGeo, frameMat);
      slab.name = `${name}-slab`;
      slab.castShadow = true;
      group.add(slab);
    }

    const front = new THREE.Mesh(faceGeo, mat);
    front.name = `${name}-face`;
    front.position.z = flat ? 0.004 : CARD_D * 0.5 + 0.003;
    group.add(front);

    return { group, uniforms, mat };
  }

  function createWorkshopCardMesh(offer, { name = "workshop-card", scale = 1.05 } = {}) {
    const texPack = getWorkshopCardTextures(offer);
    const { mat, uniforms } = makeParallaxMaterial(texPack);

    const group = new THREE.Group();
    group.name = name;
    group.scale.setScalar(scale);

    const slab = new THREE.Mesh(frameGeo, frameMat);
    slab.name = `${name}-slab`;
    group.add(slab);

    const front = new THREE.Mesh(faceGeo, mat);
    front.name = `${name}-face`;
    front.position.z = CARD_D * 0.5 + 0.003;
    group.add(front);

    return { group, uniforms, mat };
  }

  return { createAlchemicalCardMesh, createWorkshopCardMesh };
}
