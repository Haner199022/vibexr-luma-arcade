// VITURE Luma Ultra OST Optical Materials, Baroque Studio PMREM, Slot Rune Shaders & 3D Floating Readouts

/**
 * Procedural Baroque Studio PMREM environment map (warm candlelight gold zenith + emerald side accent + burgundy warm bounce).
 * Zero external HDR fetches; owned by init(ctx) and disposed cleanly in exit(ctx).
 */
export function createStudioEnvMap(THREE, renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x1a121c);

  const panels = [
    // Warm 24K golden overhead softbox (makes brass/gold bevels gleam crisply!)
    { pos: [4.0, 7.5, 4.2], size: [14, 14], col: 0xffe09e },
    // Secondary warm amber kicker on right
    { pos: [8.0, 3.2, -2.0], size: [10, 8], col: 0xffb85c },
    // Cool alchemy emerald rim reflector on left
    { pos: [-7.5, 3.2, -4.0], size: [11, 8], col: 0x3ef0b0 },
    // Soft deep burgundy velvet under-bounce
    { pos: [0, -6.5, 0], size: [16, 16], col: 0x521d2b, rotX: -Math.PI * 0.5 },
  ];

  const disposables = [];
  for (const p of panels) {
    const geo = new THREE.PlaneGeometry(p.size[0], p.size[1]);
    const mat = new THREE.MeshBasicMaterial({ color: p.col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
    if (p.rotX !== undefined) mesh.rotation.x = p.rotX;
    else mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
    disposables.push(geo, mat);
  }

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  for (const d of disposables) d.dispose();
  return rt;
}

/**
 * Single-pass OST Fresnel rim + hit-flash shader injection into MeshStandardMaterial.
 * Zero extra draw calls, zero post-processing!
 */
export function enhanceMaterialForOST(THREE, mat, {
  rimColor = 0xffd770,
  rimStrength = 0.34,
  rimPower = 2.6,
  ostMode = false,
  envMap = null,
} = {}) {
  if (!mat || !mat.isMeshStandardMaterial) return null;

  if (envMap) {
    mat.envMap = envMap;
    mat.envMapIntensity = ostMode ? 1.32 : 1.06;
  }
  if (mat.emissive && (mat.emissiveMap || mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.02)) {
    mat.emissiveIntensity = (mat.emissiveIntensity || 1.0) * (ostMode ? 1.28 : 1.05);
  }

  const uniforms = {
    uRimColor: { value: new THREE.Color(rimColor) },
    uRimStrength: { value: rimStrength * (ostMode ? 1.45 : 0.85) },
    uRimPower: { value: rimPower },
    uFlash: { value: 0.0 },
  };
  mat.userData.ostUniforms = uniforms;
  mat.customProgramCacheKey = () => `gilded_ost_v1_${ostMode ? "ost" : "std"}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uRimPower = uniforms.uRimPower;
    shader.uniforms.uFlash = uniforms.uFlash;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform float uRimPower;
        uniform float uFlash;`
      )
      .replace(
        "#include <dithering_fragment>",
        `
        vec3 _nV = normalize(vNormal);
        vec3 _vD = normalize(vViewPosition);
        float _fr = pow(1.0 - clamp(abs(dot(_nV, _vD)), 0.0, 1.0), uRimPower);
        gl_FragColor.rgb += uRimColor * (_fr * uRimStrength) + vec3(1.0, 0.90, 0.55) * (uFlash * 0.72);
        #include <dithering_fragment>
        `
      );
  };
  mat.needsUpdate = true;
  return uniforms;
}

/**
 * Glowing rectangular alchemical slot inscription halo (additive, zero center white-out).
 */
export function createSlotRuneFrame(THREE, w = 0.78, h = 1.02, colorHex = 0x24e59c, ostMode = false) {
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(colorHex) },
    uBoost: { value: 0.45 },
    uGain: { value: ostMode ? 1.25 : 0.92 },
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
      uniform float uBoost;
      uniform float uGain;
      void main() {
        vec2 d = abs(vUv - 0.5) * 2.0;
        float box = max(d.x, d.y);
        float border = smoothstep(0.84, 0.92, box) * (1.0 - smoothstep(0.96, 1.0, box));
        float corner = smoothstep(0.65, 0.95, min(d.x, d.y)) * smoothstep(0.70, 0.92, box);
        float scan = 0.70 + 0.30 * sin((vUv.x + vUv.y) * 9.0 - uTime * 3.2);
        float a = (border * 0.75 * scan + corner * 0.55) * uBoost * uGain;
        if (a < 0.015) discard;
        gl_FragColor = vec4(uColor * a, clamp(a, 0.0, 0.88));
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.rotation.x = -Math.PI * 0.5;
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;
  return { mesh, uniforms };
}

/**
 * Floating diegetic 3D Combo / Resolution Banner above table (high-contrast Balatro-style multiplier callout).
 */
export function createComboBanner(THREE) {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 192;
  const g = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.65, 0.66), mat);
  mesh.name = "combo-callout-banner";
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;

  let lastKey = "";
  function set(mainText, subText = "", color = "#ffd166") {
    const key = `${mainText}|${subText}|${color}`;
    if (key === lastKey) return;
    lastKey = key;
    g.clearRect(0, 0, canvas.width, canvas.height);

    // Rich dark baroque medallion backing pill
    g.fillStyle = "rgba(18, 9, 16, 0.90)";
    g.strokeStyle = color;
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(14, 14, canvas.width - 28, canvas.height - 28, 28);
    g.fill();
    g.stroke();

    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = color;
    g.font = "900 66px system-ui, -apple-system, sans-serif";
    g.fillText(mainText, canvas.width / 2, subText ? 76 : 98);

    if (subText) {
      g.fillStyle = "#fff4d9";
      g.font = "700 32px system-ui, -apple-system, sans-serif";
      g.fillText(subText, canvas.width / 2, 140);
    }
    tex.needsUpdate = true;
  }

  return { mesh, mat, set };
}

/**
 * Floating crisp numeric badge above Enemy Clockwork Automatons or Scales balance indicator.
 */
export function createFloatingBadge(THREE, width = 0.72, height = 0.30) {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = Math.round(320 * (height / width));
  const g = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;

  let prev = "";
  function update(text, borderCol = "#ff4d6d", textCol = "#ffffff") {
    const k = `${text}|${borderCol}|${textCol}`;
    if (k === prev) return;
    prev = k;
    const cw = canvas.width;
    const ch = canvas.height;
    g.clearRect(0, 0, cw, ch);
    g.fillStyle = "rgba(14, 8, 14, 0.92)";
    g.strokeStyle = borderCol;
    g.lineWidth = 8;
    g.beginPath();
    g.roundRect(8, 8, cw - 16, ch - 16, ch * 0.34);
    g.fill();
    g.stroke();

    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = textCol;
    g.font = `900 ${Math.round(ch * 0.56)}px system-ui, -apple-system, sans-serif`;
    g.fillText(text, cw / 2, ch * 0.52);
    tex.needsUpdate = true;
  }

  return { mesh, update };
}
