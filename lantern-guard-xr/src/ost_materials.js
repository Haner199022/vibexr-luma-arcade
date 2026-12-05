// VITURE Luma Ultra OST Optical Shaders, Procedural Studio PMREM & Single-Pass Fresnel Rim (V2 3A Art Pass)
import { OST_PALETTE } from "./config.js";

/**
 * Generates a lightweight procedural Studio PMREM environment map (warm Song-gold top + jade cyan rim)
 * with zero external HDR downloads. Owned by the current init(ctx) and disposed in exit(ctx).
 */
export function createStudioEnvMap(THREE, renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x162b36);

  // Warm Song-amber zenith dome panel
  const warmMat = new THREE.MeshBasicMaterial({ color: 0xffd592, side: THREE.DoubleSide });
  const warmTop = new THREE.Mesh(new THREE.PlaneGeometry(15, 15), warmMat);
  warmTop.position.set(4.5, 7.5, 3.2);
  warmTop.lookAt(0, 0, 0);
  envScene.add(warmTop);

  // Cool cyan-jade side accent reflector (sharpens bronze/stone bevel speculars)
  const coolMat = new THREE.MeshBasicMaterial({ color: 0x56ecff, side: THREE.DoubleSide });
  const coolSide = new THREE.Mesh(new THREE.PlaneGeometry(12, 8), coolMat);
  coolSide.position.set(-7.5, 2.8, -5.2);
  coolSide.lookAt(0, 0, 0);
  envScene.add(coolSide);

  // Subtle jade-gold bounce from below
  const bounceMat = new THREE.MeshBasicMaterial({ color: 0x3f7572, side: THREE.DoubleSide });
  const bounceFloor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), bounceMat);
  bounceFloor.position.set(0, -6.5, 0);
  bounceFloor.rotation.x = -Math.PI * 0.5;
  envScene.add(bounceFloor);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  warmMat.dispose();
  coolMat.dispose();
  bounceMat.dispose();
  warmTop.geometry.dispose();
  coolSide.geometry.dispose();
  bounceFloor.geometry.dispose();

  return rt;
}

/**
 * Injects single-pass OST-calibrated Fresnel rim glow + instant white-hot hitFlash
 * into MeshStandardMaterial via onBeforeCompile (ZERO extra draw calls, ZERO post-processing).
 */
export function enhanceMaterialForOST(THREE, mat, {
  rimColor = 0x7ef5ff,
  rimStrength = 0.45,
  rimPower = 2.8,
  ostMode = false,
  envMap = null,
} = {}) {
  if (!mat || !mat.isMeshStandardMaterial) return null;

  if (envMap) {
    mat.envMap = envMap;
    mat.envMapIntensity = ostMode ? 1.24 : 0.96;
  }
  if (mat.emissive && (mat.emissiveMap || mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.02)) {
    mat.emissiveIntensity = (mat.emissiveIntensity || 1.0) * (ostMode ? 1.32 : 1.06);
  }

  const uniforms = {
    uRimColor: { value: new THREE.Color(rimColor) },
    uRimStrength: { value: rimStrength * (ostMode ? 1.48 : 0.88) },
    uRimPower: { value: rimPower },
    uHitFlash: { value: 0.0 },
    uSlowTint: { value: 0.0 },
  };

  mat.userData.ostUniforms = uniforms;
  mat.customProgramCacheKey = () => `ost_fresnel_v2_${ostMode ? "ost" : "std"}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uRimPower = uniforms.uRimPower;
    shader.uniforms.uHitFlash = uniforms.uHitFlash;
    shader.uniforms.uSlowTint = uniforms.uSlowTint;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform float uRimPower;
        uniform float uHitFlash;
        uniform float uSlowTint;`
      )
      .replace(
        "#include <dithering_fragment>",
        `
        vec3 _nView = normalize(vNormal);
        vec3 _vDir = normalize(vViewPosition);
        float _fres = pow(1.0 - clamp(abs(dot(_nView, _vDir)), 0.0, 1.0), uRimPower);
        vec3 _rim = uRimColor * (_fres * uRimStrength);
        vec3 _frost = vec3(0.28, 0.90, 1.0) * (uSlowTint * (0.28 + 0.55 * _fres));
        vec3 _flash = vec3(1.0, 0.92, 0.75) * (uHitFlash * 0.85);
        gl_FragColor.rgb += _rim + _frost + _flash;
        #include <dithering_fragment>
        `
      );
  };
  mat.needsUpdate = true;
  return uniforms;
}

/**
 * Refined twin gilded star-filament border + subtle directional chevron wisps along the S-curve road,
 * keeping Cycles-baked flagstone joints completely visible underneath.
 */
export function createStarPathRibbon(THREE, curve, ostMode = false) {
  const samples = 150;
  const halfW = 0.88;
  const pts = curve.getSpacedPoints(samples);
  const positions = [];
  const uvs = [];
  const indices = [];
  const up = new THREE.Vector3(0, 1, 0);
  const tan = new THREE.Vector3();
  const side = new THREE.Vector3();

  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    curve.getTangentAt(u, tan).normalize();
    side.crossVectors(up, tan).normalize();
    const p = pts[i];
    positions.push(
      p.x - side.x * halfW, p.y + 0.045, p.z - side.z * halfW,
      p.x + side.x * halfW, p.y + 0.045, p.z + side.z * halfW
    );
    uvs.push(u * 18.0, 0.0, u * 18.0, 1.0);
    if (i < samples) {
      const b = i * 2;
      indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const uniforms = {
    uTime: { value: 0 },
    uSpeed: { value: 1.0 },
    uColorA: { value: new THREE.Color(OST_PALETTE.pathPrimary) },
    uColorB: { value: new THREE.Color(OST_PALETTE.pathGold) },
    uGain: { value: ostMode ? 1.12 : 0.76 },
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
      uniform float uSpeed;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uGain;

      void main() {
        float edge = abs(vUv.y - 0.5) * 2.0;
        float rail = smoothstep(0.84, 0.94, edge) * (1.0 - smoothstep(0.94, 1.0, edge));
        float railPulse = 0.65 + 0.35 * sin(vUv.x * 2.2 - uTime * 2.2 * uSpeed);
        float flow = fract(vUv.x - uTime * 0.85 * uSpeed - abs(vUv.y - 0.5) * 0.9);
        float chev = smoothstep(0.08, 0.14, flow) * (1.0 - smoothstep(0.14, 0.24, flow)) * (1.0 - smoothstep(0.32, 0.62, edge));
        vec3 col = mix(uColorA, uColorB, rail * 0.9 + chev * 0.45);
        float alpha = (rail * 0.72 * railPulse + chev * 0.46) * uGain;
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col * alpha, clamp(alpha, 0.0, 0.86));
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "star-path-ribbon";
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;
  return { mesh, uniforms };
}

/**
 * Delicate segmented rune ring & additive ground light pool (zero center white-out, crisp on OST optics!).
 */
export function createLightPoolMaterial(THREE, colorHex, ostMode = false, { ringOnly = false } = {}) {
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(colorHex) },
    uOpacity: { value: ringOnly ? (ostMode ? 0.56 : 0.42) : (ostMode ? 0.74 : 0.54) },
    uPulse: { value: 1.0 },
    uCoreWeight: { value: ringOnly ? 0.0 : 0.20 },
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
      uniform float uPulse;
      uniform float uCoreWeight;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        if (d > 1.0) discard;
        float ang = atan(p.y, p.x);
        float core = exp(-d * d * 4.5) * uCoreWeight;
        float dashes = 0.65 + 0.35 * sin(ang * 8.0 + uTime * 0.8 * uPulse);
        float ring = smoothstep(0.80, 0.87, d) * (1.0 - smoothstep(0.87, 0.94, d)) * 0.92 * dashes;
        float inner = smoothstep(0.58, 0.62, d) * (1.0 - smoothstep(0.62, 0.66, d)) * 0.28;
        float a = (core + ring + inner) * uOpacity;
        if (a < 0.015) discard;
        gl_FragColor = vec4(uColor * a, clamp(a, 0.0, 0.85));
      }
    `,
  });
  return { mat, uniforms };
}

/**
 * Multi-layered silky drifting jade-gold cloud veil encircling the floating Song cliff.
 */
export function createCloudRing(THREE, ostMode = false) {
  const geo = new THREE.RingGeometry(11.4, 19.2, 56, 3);
  geo.rotateX(-Math.PI * 0.5);
  const uniforms = {
    uTime: { value: 0 },
    uGain: { value: ostMode ? 0.44 : 0.34 },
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
        vPos = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vPos;
      uniform float uTime;
      uniform float uGain;
      void main() {
        float r = length(vPos);
        float a = atan(vPos.y, vPos.x);
        float band = smoothstep(11.4, 13.8, r) * (1.0 - smoothstep(15.8, 19.2, r));
        float w1 = 0.55 + 0.45 * sin(a * 4.0 + uTime * 0.28 + sin(r * 0.65));
        float w2 = 0.55 + 0.45 * cos(a * 7.0 - uTime * 0.18 + cos(r * 0.9));
        float wisp = w1 * w2;
        vec3 col = mix(vec3(0.20, 0.78, 0.76), vec3(0.96, 0.80, 0.46), 0.22 + 0.28 * sin(a * 2.0 + uTime * 0.16));
        float alpha = band * wisp * uGain;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -2.25;
  mesh.name = "floating-cloud-ring";
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;
  return { mesh, uniforms };
}
