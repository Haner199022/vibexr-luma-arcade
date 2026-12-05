// VITURE Luma Ultra OST Optical Shaders, Procedural Studio PMREM, Single-Pass Fresnel & Hex Parry Shield Shader
import { OST_PALETTE } from "./config.js";

/**
 * Generates a crisp zero-network procedural Studio PMREM environment map
 * (warm imperial-gold zenith + electric-cyan rim bounce) disposed cleanly in exit(ctx).
 */
export function createStudioEnvMap(THREE, renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0c1b2c);

  const addPanel = (col, pos, w, h) => {
    const m = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const g = new THREE.PlaneGeometry(w, h);
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
    return { g, m };
  };

  const parts = [
    addPanel(0xffd78c, [4.5, 7.2, 4.0], 14, 14), // Warm imperial gold key reflector
    addPanel(0x36eeff, [-7.2, 2.6, -4.5], 13, 9), // Cool electric cyan rim strip
    addPanel(0x88b8ff, [0.0, 2.0, 8.5], 14, 8), // Frontal specular sheen for obsidian armor
    addPanel(0x284e68, [0.0, -6.8, 0.0], 16, 16), // Subtle aerospace floor bounce
  ];

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  for (const p of parts) {
    p.g.dispose();
    p.m.dispose();
  }
  return rt;
}

/**
 * Single-pass OST Fresnel Rim + white-hot HitFlash + Bullet-Time blue-cyan edge shift.
 * Zero extra draw calls, zero post-processing passes (ideal for 90Hz WebXR OST!).
 */
export function enhanceMaterialForOST(THREE, mat, {
  rimColor = OST_PALETTE.cyan,
  rimStrength = 0.48,
  rimPower = 2.6,
  ostMode = false,
  envMap = null,
} = {}) {
  if (!mat || !mat.isMeshStandardMaterial) return null;

  if (envMap) {
    mat.envMap = envMap;
    mat.envMapIntensity = ostMode ? 1.38 : 1.12;
  }
  if (mat.emissive && (mat.emissiveMap || mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.02)) {
    mat.emissiveIntensity = (mat.emissiveIntensity || 1.0) * (ostMode ? 1.30 : 1.08);
  }

  const uniforms = {
    uRimColor: { value: new THREE.Color(rimColor) },
    uRimStrength: { value: rimStrength * (ostMode ? 1.45 : 0.92) },
    uRimPower: { value: rimPower },
    uHitFlash: { value: 0.0 },
    uTimeTint: { value: 0.0 }, // 1.0 during deep bullet-time (0.22x), 0.0 at full speed
  };

  mat.userData.ostUniforms = uniforms;
  mat.customProgramCacheKey = () => `aegis_ost_fresnel_v1_${ostMode ? "ost" : "std"}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uRimPower = uniforms.uRimPower;
    shader.uniforms.uHitFlash = uniforms.uHitFlash;
    shader.uniforms.uTimeTint = uniforms.uTimeTint;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform float uRimPower;
        uniform float uHitFlash;
        uniform float uTimeTint;`
      )
      .replace(
        "#include <dithering_fragment>",
        `
        vec3 _nV = normalize(vNormal);
        vec3 _vD = normalize(vViewPosition);
        float _fres = pow(1.0 - clamp(abs(dot(_nV, _vD)), 0.0, 1.0), uRimPower);
        vec3 _rim = uRimColor * (_fres * uRimStrength);
        vec3 _bt = vec3(0.08, 0.72, 1.0) * (uTimeTint * 0.24 * (0.25 + 0.75 * _fres));
        vec3 _flash = vec3(1.0, 0.92, 0.72) * (uHitFlash * 0.90);
        gl_FragColor.rgb += _rim + _bt + _flash;
        #include <dithering_fragment>
        `
      );
  };
  mat.needsUpdate = true;
  return uniforms;
}

/**
 * Hexagonal Honeycomb Crystal Shield Shader for `shield_energy_face`:
 * - Translucent & razor-sharp for VITURE OST optics (never blocks frontal enemy sightlines)
 * - Shifts smoothly between deep bullet-time electric cyan and swift-parry solar gold
 * - Triggers expanding hexagonal impact ripple waves from exact UV impact point on every parry!
 */
export function createHexShieldMaterial(THREE, ostMode = false) {
  const uniforms = {
    uTime: { value: 0 },
    uTimeScale: { value: 0.22 },
    uImpactUV: { value: new THREE.Vector2(0.5, 0.5) },
    uImpactAge: { value: 5.0 }, // seconds since last parry impact
    uImpactStrength: { value: 0.0 },
    uCharge: { value: 0.0 }, // 0..1 AEGIS NOVA readiness
    uDamageFlash: { value: 0.0 },
    uOstGain: { value: ostMode ? 1.25 : 1.0 },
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
      uniform float uTimeScale;
      uniform vec2 uImpactUV;
      uniform float uImpactAge;
      uniform float uImpactStrength;
      uniform float uCharge;
      uniform float uDamageFlash;
      uniform float uOstGain;

      // Exact hexagonal honeycomb distance field
      float hexDist(vec2 p) {
        p = abs(p);
        float c = dot(p, normalize(vec2(1.0, 1.7320508)));
        return max(c, p.x);
      }

      vec4 hexCoords(vec2 uv) {
        vec2 r = vec2(1.0, 1.7320508);
        vec2 h = r * 0.5;
        vec2 a = mod(uv, r) - h;
        vec2 b = mod(uv - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        float ed = 0.5 - hexDist(gv);
        vec2 id = uv - gv;
        return vec4(gv.x, gv.y, ed, length(id));
      }

      void main() {
        vec2 centered = (vUv - 0.5) * 2.0;
        float rad = length(centered);
        if (rad > 1.04) discard;

        vec4 hc = hexCoords(centered * 4.8);
        float hexEdge = 1.0 - smoothstep(0.025, 0.085, hc.z);
        float hexFill = smoothstep(0.06, 0.24, hc.z);

        // Velocity / TimeScale palette: slow-mo = deep cyan; active swing = radiant gold-cyan
        float speedFactor = clamp((uTimeScale - 0.22) / 0.78, 0.0, 1.0);
        vec3 slowCol = vec3(0.08, 0.86, 1.0);
        vec3 fastCol = vec3(1.0, 0.80, 0.26);
        vec3 baseCol = mix(slowCol, fastCol, speedFactor * 0.65);

        // Outer framing rim energy & subtle inner breathing scan
        float outerRim = smoothstep(0.76, 0.96, rad);
        float scan = 0.5 + 0.5 * sin(rad * 12.0 - uTime * (1.8 + 4.0 * speedFactor));

        // Expanding hexagonal parry shockwave from exact local impact UV
        float dImp = length(vUv - uImpactUV);
        float waveR = uImpactAge * 2.4;
        float waveMask = exp(-pow((dImp - waveR) * 9.5, 2.0)) * exp(-uImpactAge * 2.6) * uImpactStrength;
        float coreBurst = exp(-dImp * 8.0) * exp(-uImpactAge * 5.2) * uImpactStrength;
        float hexRipple = waveMask * (0.45 + 1.35 * hexEdge + 0.65 * (1.0 - hexFill));

        // NOVA full charge golden shimmer along outer rim
        float novaPulse = smoothstep(0.95, 1.0, uCharge) * (0.55 + 0.45 * sin(uTime * 7.5 + atan(centered.y, centered.x) * 6.0));
        vec3 novaCol = vec3(1.0, 0.84, 0.30) * novaPulse * (outerRim * 0.95 + hexEdge * 0.45);

        // Transparent crystal center so enemy silhouettes remain razor clear
        float idleAlpha = (0.065 + hexEdge * 0.24 + outerRim * 0.42 + scan * 0.04 * hexEdge) * uOstGain;
        float impAlpha = (hexRipple * 1.15 + coreBurst * 0.95) * uOstGain;
        float alpha = clamp(idleAlpha + impAlpha + novaPulse * 0.24, 0.0, 0.94);

        vec3 col = baseCol * (0.55 + hexEdge * 0.85 + outerRim * 0.65);
        col += vec3(0.45, 0.98, 1.0) * hexRipple * 1.1 + vec3(1.0, 0.92, 0.58) * coreBurst * 1.25;
        col += novaCol;
        col = mix(col, vec3(1.0, 0.22, 0.30), clamp(uDamageFlash, 0.0, 0.85));

        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });

  return { mat, uniforms };
}

/**
 * Peripheral Bullet-Time Field Reticle Ring (88% hollow center, zero occlusion on OST optics).
 * Softly illuminates cool electric-cyan radial speed ticks when time slows below 0.45x.
 */
export function createTimeFieldVeil(THREE, ostMode = false) {
  const geo = new THREE.RingGeometry(0.44, 0.56, 48);
  const uniforms = {
    uTime: { value: 0 },
    uSlowAmount: { value: 1.0 },
    uGain: { value: ostMode ? 0.58 : 0.42 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vPos;
      void main() {
        vPos = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vPos;
      uniform float uTime;
      uniform float uSlowAmount;
      uniform float uGain;
      void main() {
        float r = length(vPos);
        float a = atan(vPos.y, vPos.x);
        float ticks = smoothstep(0.72, 0.94, cos(a * 24.0 + uTime * 0.35));
        float band = smoothstep(0.44, 0.48, r) * (1.0 - smoothstep(0.52, 0.56, r));
        float arc = smoothstep(0.455, 0.468, r) * (1.0 - smoothstep(0.472, 0.485, r)) * (0.4 + 0.6 * sin(a * 4.0 - uTime * 0.6));
        float alpha = (ticks * band * 0.65 + arc * 0.45) * uSlowAmount * uGain;
        if (alpha < 0.01) discard;
        vec3 col = mix(vec3(0.12, 0.86, 1.0), vec3(0.85, 0.96, 1.0), ticks * 0.45);
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "bullet-time-field-ring";
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;
  return { mesh, uniforms };
}
