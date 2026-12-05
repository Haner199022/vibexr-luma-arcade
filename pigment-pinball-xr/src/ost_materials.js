// VITURE Luma Ultra OST Optical Shaders, Procedural Studio PMREM & Single-Pass Fresnel Rim
// Zero shadow maps, zero post-processing, zero extra draw calls!

/**
 * Generates a lightweight procedural Studio PMREM environment map (warm Oriental gold zenith +
 * cool cyan-jade side accent + slate-teal floor bounce) for crisp bronze & mercury reflections.
 */
export function createStudioEnvMap(THREE, renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x13222b);

  const warmMat = new THREE.MeshBasicMaterial({ color: 0xffd79a, side: THREE.DoubleSide });
  const warmTop = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), warmMat);
  warmTop.position.set(4.5, 7.2, 4.2);
  warmTop.lookAt(0, 0, 0);
  envScene.add(warmTop);

  const jadeMat = new THREE.MeshBasicMaterial({ color: 0x3ef0d8, side: THREE.DoubleSide });
  const jadeSide = new THREE.Mesh(new THREE.PlaneGeometry(12, 9), jadeMat);
  jadeSide.position.set(-7.5, 3.2, -4.5);
  jadeSide.lookAt(0, 0, 0);
  envScene.add(jadeSide);

  const vermMat = new THREE.MeshBasicMaterial({ color: 0xff7082, side: THREE.DoubleSide });
  const vermSide = new THREE.Mesh(new THREE.PlaneGeometry(10, 7), vermMat);
  vermSide.position.set(7.2, 2.2, -5.0);
  vermSide.lookAt(0, 0, 0);
  envScene.add(vermSide);

  const bounceMat = new THREE.MeshBasicMaterial({ color: 0x335d64, side: THREE.DoubleSide });
  const bounceFloor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), bounceMat);
  bounceFloor.position.set(0, -6.5, 0);
  bounceFloor.rotation.x = -Math.PI * 0.5;
  envScene.add(bounceFloor);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  warmMat.dispose();
  jadeMat.dispose();
  vermMat.dispose();
  bounceMat.dispose();
  warmTop.geometry.dispose();
  jadeSide.geometry.dispose();
  vermSide.geometry.dispose();
  bounceFloor.geometry.dispose();

  return rt;
}

/**
 * Single-pass OST-calibrated Fresnel rim glow + instant hitFlash + dynamic energy pulse
 * injected cleanly via Material.onBeforeCompile.
 */
export function enhanceMaterialForOST(
  THREE,
  mat,
  {
    rimColor = 0xffd27a,
    rimStrength = 0.42,
    rimPower = 2.6,
    ostMode = false,
    envMap = null,
    envIntensity = null,
  } = {}
) {
  if (!mat || !mat.isMeshStandardMaterial) return null;

  if (envMap) {
    mat.envMap = envMap;
    mat.envMapIntensity = envIntensity ?? (ostMode ? 1.30 : 1.05);
  }
  if (mat.emissive && (mat.emissiveMap || mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.02)) {
    mat.emissiveIntensity = (mat.emissiveIntensity || 1.0) * (ostMode ? 1.24 : 1.04);
  }

  const uniforms = {
    uRimColor: { value: new THREE.Color(rimColor) },
    uRimStrength: { value: rimStrength * (ostMode ? 1.45 : 0.90) },
    uRimPower: { value: rimPower },
    uHitFlash: { value: 0.0 },
  };

  mat.userData.ostUniforms = uniforms;
  mat.customProgramCacheKey = () => `pinball_ost_fresnel_v1_${ostMode ? "ost" : "std"}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uRimPower = uniforms.uRimPower;
    shader.uniforms.uHitFlash = uniforms.uHitFlash;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform float uRimPower;
        uniform float uHitFlash;`
      )
      .replace(
        "#include <dithering_fragment>",
        `
        vec3 _nV = normalize(vNormal);
        vec3 _vD = normalize(vViewPosition);
        float _fres = pow(1.0 - clamp(abs(dot(_nV, _vD)), 0.0, 1.0), uRimPower);
        vec3 _rim = uRimColor * (_fres * uRimStrength);
        vec3 _flash = (uRimColor * 0.65 + vec3(0.35)) * (uHitFlash * 0.95);
        gl_FragColor.rgb += _rim + _flash;
        #include <dithering_fragment>
        `
      );
  };
  mat.needsUpdate = true;
  return uniforms;
}

/**
 * Luminous additive shock-ring shader for under-bumper resonance halos and tactile flipper touch pads.
 */
export function createLuminousRingMaterial(THREE, colorHex, ostMode = false) {
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(colorHex) },
    uPulse: { value: 0.0 },
    uOpacity: { value: ostMode ? 0.88 : 0.68 },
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
      uniform float uPulse;
      uniform float uOpacity;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        if (d > 1.0) discard;
        float ang = atan(p.y, p.x);
        float dashes = 0.68 + 0.32 * sin(ang * 8.0 + uTime * 1.4);
        float outerRing = smoothstep(0.76, 0.85, d) * (1.0 - smoothstep(0.85, 0.95, d)) * dashes;
        float innerRing = smoothstep(0.48, 0.54, d) * (1.0 - smoothstep(0.54, 0.60, d)) * (0.45 + 0.55 * uPulse);
        float burst = exp(-d * d * 3.8) * (0.14 + 0.48 * uPulse);
        float a = (outerRing * 0.92 + innerRing * 0.60 + burst) * uOpacity;
        if (a < 0.015) discard;
        gl_FragColor = vec4(uColor * a * (1.0 + uPulse * 0.65), clamp(a, 0.0, 0.92));
      }
    `,
  });
  return { mat, uniforms };
}
