// ASTROLABE ZERO — Watchmaker Studio PMREM, Single-Pass OST Fresnel, Volumetric Optical Beams & Holographic Star Dome
import { OST_PALETTE } from "./config.js";

/**
 * Procedural Jewelry/Watchmaker Studio PMREM Environment Map (zero external HDR).
 * Warm imperial gold overhead softbox + crisp sapphire side key + soft bronze bounce
 * so gunmetal steel & aged brass gleam like museum horology under ACESFilmicToneMapping.
 */
export function createStudioEnvMap(THREE, renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x182536);

  const panels = [
    // Overhead warm gold watchmaker softbox
    { col: 0xffe4ad, w: 16, h: 16, pos: [3.2, 8.2, 3.6] },
    // Cool cobalt-cyan specular rim strip (makes gunmetal chamfers pop!)
    { col: 0x52dcff, w: 14, h: 9, pos: [-8.0, 3.4, -4.5] },
    // Front soft ivory jewel fill (prevents dark brass shadows facing the viewer)
    { col: 0xdceaff, w: 14, h: 8, pos: [0.5, 2.8, 8.8] },
    // Warm amber side reflector
    { col: 0xffb85c, w: 10, h: 8, pos: [8.2, 2.2, -3.5] },
    // Subtle deep slate-bronze under-bounce
    { col: 0x3b4e63, w: 18, h: 18, pos: [0, -7.2, 0] },
  ];

  const disposables = [];
  for (const p of panels) {
    const geo = new THREE.PlaneGeometry(p.w, p.h);
    const mat = new THREE.MeshBasicMaterial({ color: p.col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
    disposables.push(geo, mat);
  }

  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  for (const d of disposables) d.dispose();
  return rt;
}

/**
 * Single-pass OST Fresnel rim accent injected via onBeforeCompile (0 extra draw calls).
 */
export function enhanceMaterialForOST(THREE, mat, {
  rimColor = OST_PALETTE.brassRim,
  rimStrength = 0.34,
  rimPower = 2.8,
  ostMode = false,
  envMap = null,
} = {}) {
  if (!mat || !mat.isMeshStandardMaterial) return null;

  if (envMap) {
    mat.envMap = envMap;
    mat.envMapIntensity = ostMode ? 1.42 : 1.18;
  }
  if (mat.emissive && (mat.emissiveMap || mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.02)) {
    mat.emissiveIntensity = (mat.emissiveIntensity || 1.0) * (ostMode ? 1.28 : 1.05);
  }

  const uniforms = {
    uRimColor: { value: new THREE.Color(rimColor) },
    uRimStrength: { value: rimStrength * (ostMode ? 1.55 : 0.92) },
    uRimPower: { value: rimPower },
    uPulseBoost: { value: 0.0 },
  };
  mat.userData.ostUniforms = uniforms;
  mat.customProgramCacheKey = () => `astrolabe_ost_v1_${ostMode ? "ost" : "std"}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uRimPower = uniforms.uRimPower;
    shader.uniforms.uPulseBoost = uniforms.uPulseBoost;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform float uRimPower;
        uniform float uPulseBoost;`
      )
      .replace(
        "#include <dithering_fragment>",
        `
        vec3 _nV = normalize(vNormal);
        vec3 _vD = normalize(vViewPosition);
        float _fr = pow(1.0 - clamp(abs(dot(_nV, _vD)), 0.0, 1.0), uRimPower);
        gl_FragColor.rgb += uRimColor * (_fr * (uRimStrength + uPulseBoost * 0.65));
        #include <dithering_fragment>
        `
      );
  };
  mat.needsUpdate = true;
  return uniforms;
}

/**
 * Single-Pass Additive Volumetric Optical Laser Beam (hot inner core + soft radiant sheath + flowing photon pulses).
 * Oriented along +Z from z=0 to z=1 (length 1 unit) so scale.z = distance and lookAt(target) places it cleanly!
 */
export function createVolumetricBeam(THREE, {
  colorCore = 0xfff5d4,
  colorOuter = 0xffbd38,
  radius = 0.052,
  ostMode = false,
  name = "optical-beam",
} = {}) {
  const geo = new THREE.CylinderGeometry(radius, radius, 1.0, 12, 1, true);
  // Orient cylinder from z=0 to z=1 along +Z
  geo.rotateX(Math.PI * 0.5);
  geo.translate(0, 0, 0.5);

  const uniforms = {
    uTime: { value: 0 },
    uCoreColor: { value: new THREE.Color(colorCore) },
    uOuterColor: { value: new THREE.Color(colorOuter) },
    uIntensity: { value: ostMode ? 1.38 : 1.08 },
    uLength: { value: 1.0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNorm;
      varying vec3 vView;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNorm = normalize(normalMatrix * normal);
        vView = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vNorm;
      varying vec3 vView;
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uOuterColor;
      uniform float uIntensity;
      uniform float uLength;

      void main() {
        float facing = abs(dot(normalize(vNorm), normalize(vView)));
        float core = pow(facing, 2.8);
        float halo = pow(facing, 1.15) * 0.72;
        float flow = 0.78 + 0.22 * sin(vUv.y * uLength * 11.0 - uTime * 9.5);
        float tipFade = smoothstep(0.0, 0.05, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
        vec3 col = mix(uOuterColor, uCoreColor, smoothstep(0.32, 0.92, core));
        float alpha = (core * 1.15 + halo) * flow * tipFade * uIntensity;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col * alpha, clamp(alpha, 0.0, 0.96));
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.visible = false;
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;

  const _zAxis = new THREE.Vector3(0, 0, 1);
  const _dir = new THREE.Vector3();

  function setEndpoints(a, b) {
    _dir.subVectors(b, a);
    const dist = _dir.length();
    if (dist < 1e-4) {
      mesh.visible = false;
      return;
    }
    _dir.multiplyScalar(1 / dist);
    mesh.position.copy(a);
    // Pure local-space quaternion alignment (avoids Three.js Object3D.lookAt world-space trap!)
    if (_dir.z < -0.9999) {
      mesh.quaternion.set(0, 1, 0, 0);
    } else {
      mesh.quaternion.setFromUnitVectors(_zAxis, _dir);
    }
    mesh.scale.set(1, 1, dist);
    uniforms.uLength.value = dist;
    mesh.visible = true;
  }

  return { mesh, uniforms, setEndpoints };
}

/**
 * Glowing 4-point refractive sapphire/gold starburst billboard (zero shadowmap, pure additive shader).
 */
export function createStarFlare(THREE, { color = 0x5be8ff, size = 0.56, ostMode = false, name = "star-flare" } = {}) {
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(color) },
    uAlpha: { value: ostMode ? 1.15 : 0.92 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uAlpha;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        if (d > 1.0) discard;
        float pulse = 0.85 + 0.15 * sin(uTime * 5.2);
        float core = exp(-d * d * 9.0) * 1.1;
        float raysX = exp(-abs(p.y) * 14.0) * exp(-abs(p.x) * 2.8) * 0.78;
        float raysY = exp(-abs(p.x) * 14.0) * exp(-abs(p.y) * 2.8) * 0.78;
        float diag = exp(-abs(p.x - p.y) * 14.0) * exp(-d * 3.8) * 0.42
                   + exp(-abs(p.x + p.y) * 14.0) * exp(-d * 3.8) * 0.42;
        float v = (core + raysX + raysY + diag) * pulse * (1.0 - smoothstep(0.65, 1.0, d)) * uAlpha;
        if (v < 0.015) discard;
        vec3 col = mix(uColor, vec3(1.0, 0.97, 0.88), clamp(core * 0.7, 0.0, 1.0));
        gl_FragColor = vec4(col * v, clamp(v, 0.0, 0.95));
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.name = name;
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;
  return { mesh, uniforms };
}

/**
 * Selection/highlight reticle ring around active prism socket (additive rune ring, crisp on OST).
 */
export function createSocketHalo(THREE, { radius = 0.34, color = 0x5be8ff, ostMode = false, name = "socket-halo" } = {}) {
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(color) },
    uOpacity: { value: ostMode ? 0.95 : 0.75 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        if (d > 1.0) discard;
        float a = atan(p.y, p.x);
        float ring = smoothstep(0.74, 0.84, d) * (1.0 - smoothstep(0.86, 0.96, d));
        float ticks = 0.60 + 0.40 * sin(a * 8.0 + uTime * 3.0);
        float v = ring * ticks * uOpacity;
        if (v < 0.02) discard;
        gl_FragColor = vec4(uColor * v, clamp(v, 0.0, 0.9));
      }
    `,
  });
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  geo.rotateX(-Math.PI * 0.5);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;
  return { mesh, uniforms };
}

/**
 * Act III Finale: Golden Holographic Celestial Star Dome + Zodiac Meridian Rings + Floating Stardust Particles.
 * Single draw-call starfield + clean additive meridian geometry (super lightweight!).
 */
export function createCelestialDome(THREE, ostMode = false) {
  const group = new THREE.Group();
  group.name = "celestial-hologram-dome";
  group.visible = false;
  group.userData.noCollider = true;
  group.userData.noHighlight = true;

  // 1. Translucent Additive Zodiac Armillary Grid Hemisphere
  const domeUniforms = {
    uTime: { value: 0 },
    uReveal: { value: 0 },
    uGain: { value: ostMode ? 1.15 : 0.88 },
  };
  const domeMat = new THREE.ShaderMaterial({
    uniforms: domeUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec3 vLocal;
      void main() {
        vLocal = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vLocal;
      uniform float uTime;
      uniform float uReveal;
      uniform float uGain;
      void main() {
        float lat = asin(clamp(vLocal.y, -1.0, 1.0)); // 0 .. pi/2
        float lon = atan(vLocal.z, vLocal.x);
        float latGrid = smoothstep(0.955, 0.992, abs(cos(lat * 6.0)));
        float lonGrid = smoothstep(0.968, 0.995, abs(cos((lon + uTime * 0.14) * 6.0)));
        float ecliptic = exp(-abs(vLocal.y - 0.34 - 0.18 * sin(lon * 2.0 + uTime * 0.35)) * 28.0);
        float rimFade = smoothstep(0.0, 0.18, vLocal.y) * smoothstep(0.98, 0.72, vLocal.y);
        float wave = 0.72 + 0.28 * sin(lon * 4.0 - uTime * 2.2);
        vec3 col = mix(vec3(0.24, 0.86, 1.0), vec3(1.0, 0.82, 0.36), clamp(ecliptic * 1.4 + latGrid * 0.65, 0.0, 1.0));
        float alpha = (latGrid * 0.34 + lonGrid * 0.28 + ecliptic * 0.68) * rimFade * wave * uReveal * uGain;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col * alpha, clamp(alpha, 0.0, 0.88));
      }
    `,
  });
  const domeMesh = new THREE.Mesh(
    new THREE.SphereGeometry(2.35, 36, 18, 0, Math.PI * 2, 0, Math.PI * 0.54),
    domeMat
  );
  domeMesh.position.y = 0.62;
  domeMesh.userData.noCollider = true;
  domeMesh.userData.noHighlight = true;
  group.add(domeMesh);

  // 2. Two Tilted Golden Ecliptic Orbit Rings around the elevated Star Core
  const ringMatGold = new THREE.MeshBasicMaterial({
    color: OST_PALETTE.holoGold,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ringMatCyan = new THREE.MeshBasicMaterial({
    color: OST_PALETTE.holoCyan,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const eclipticA = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.014, 8, 64), ringMatGold);
  eclipticA.position.y = 1.34;
  eclipticA.rotation.set(Math.PI * 0.38, 0.2, 0.32);
  eclipticA.userData.noCollider = true;
  eclipticA.userData.noHighlight = true;
  group.add(eclipticA);

  const eclipticB = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.012, 8, 64), ringMatCyan);
  eclipticB.position.y = 1.34;
  eclipticB.rotation.set(-Math.PI * 0.42, -0.35, 0.18);
  eclipticB.userData.noCollider = true;
  eclipticB.userData.noHighlight = true;
  group.add(eclipticB);

  // 3. Constellation Lines & Crisp Soft-Glow Circular Stardust Points (ShaderMaterial avoids square white blobs!)
  const starCount = 150;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  const starSize = new Float32Array(starCount);
  for (let i = 0; i < starCount; i++) {
    const phi = Math.acos(1 - ((i + 0.5) / starCount) * 0.84);
    const theta = i * 2.3999632;
    const r = 1.48 + (i % 6) * 0.16;
    starPos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
    starPos[i * 3 + 1] = 0.85 + Math.cos(phi) * r * 0.88;
    starPos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
    const isGold = i % 3 !== 0;
    starCol[i * 3] = isGold ? 1.0 : 0.28;
    starCol[i * 3 + 1] = isGold ? 0.84 : 0.90;
    starCol[i * 3 + 2] = isGold ? 0.36 : 1.0;
    starSize[i] = 0.65 + (i % 4) * 0.32;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute("color", new THREE.BufferAttribute(starCol, 3));
  starGeo.setAttribute("aSize", new THREE.BufferAttribute(starSize, 1));
  const starUniforms = {
    uTime: { value: 0 },
    uReveal: { value: 0 },
    uPixelScale: { value: ostMode ? 7.2 : 6.0 },
  };
  const starMat = new THREE.ShaderMaterial({
    uniforms: starUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 color;
      attribute float aSize;
      varying vec3 vColor;
      varying float vPhase;
      uniform float uPixelScale;
      void main() {
        vColor = color;
        vPhase = position.x * 3.1 + position.z * 2.7;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp((uPixelScale * aSize) / max(0.35, -mvPos.z), 2.5, 12.0);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vPhase;
      uniform float uTime;
      uniform float uReveal;
      void main() {
        vec2 p = (gl_PointCoord - 0.5) * 2.0;
        float d = length(p);
        if (d > 1.0) discard;
        float twinkle = 0.70 + 0.30 * sin(uTime * 3.4 + vPhase);
        float core = exp(-d * d * 7.5);
        float crossRays = exp(-abs(p.x) * 8.0) * exp(-abs(p.y) * 2.2) * 0.45
                        + exp(-abs(p.y) * 8.0) * exp(-abs(p.x) * 2.2) * 0.45;
        float a = (core + crossRays) * (1.0 - smoothstep(0.65, 1.0, d)) * twinkle * uReveal * 0.92;
        if (a < 0.02) discard;
        gl_FragColor = vec4(mix(vColor, vec3(1.0, 0.98, 0.90), core * 0.55) * a, clamp(a, 0.0, 0.95));
      }
    `,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.name = "celestial-stardust";
  stars.userData.noCollider = true;
  stars.userData.noHighlight = true;
  group.add(stars);

  // Constellation zodiac polygon lines linking select bright stars
  const linePts = [];
  for (let c = 0; c < 6; c++) {
    const base = c * 18 + 8;
    for (let k = 0; k < 5; k++) {
      const i0 = (base + k * 2) % starCount;
      const i1 = (base + (k + 1) * 2) % starCount;
      linePts.push(
        starPos[i0 * 3], starPos[i0 * 3 + 1], starPos[i0 * 3 + 2],
        starPos[i1 * 3], starPos[i1 * 3 + 1], starPos[i1 * 3 + 2]
      );
    }
  }
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(linePts, 3));
  const lineMat = new THREE.LineBasicMaterial({
    color: 0xffdf85,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const constellations = new THREE.LineSegments(lineGeo, lineMat);
  constellations.userData.noCollider = true;
  constellations.userData.noHighlight = true;
  group.add(constellations);

  function update(t, reveal) {
    group.visible = reveal > 0.01;
    if (!group.visible) return;
    domeUniforms.uTime.value = t;
    domeUniforms.uReveal.value = reveal;
    const s = 0.28 + 0.72 * reveal;
    group.scale.setScalar(s);
    eclipticA.rotation.z = t * 0.42;
    eclipticB.rotation.z = -t * 0.56;
    stars.rotation.y = t * 0.16;
    constellations.rotation.y = t * 0.16;
    ringMatGold.opacity = 0.74 * reveal;
    ringMatCyan.opacity = 0.68 * reveal;
    starUniforms.uTime.value = t;
    starUniforms.uReveal.value = reveal;
    lineMat.opacity = 0.48 * reveal;
  }

  return { group, update };
}
