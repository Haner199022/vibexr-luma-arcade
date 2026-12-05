// VITURE Luma Ultra OST Optical Shaders — Tanizaki 'In Praise of Shadows' Craft
// - Procedural Song Studio PMREM environment map (zero HDR downloads, disposed in exit)
// - Single-pass onBeforeCompile Fresnel Rim + Fake SSS Translucent Xuan Paper Shader
// - Volumetric Tyndall Golden Light Beam Shader + Optical Pivot Halo Rings

/**
 * Generates a lightweight procedural warm-candle + jade-rim PMREM environment map.
 * Owned per init(ctx) and disposed cleanly in exit(ctx).
 */
export function createStudioEnvMap(THREE, renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x131d24);

  // Warm Song candle-amber zenith reflector (brings gilded bronze filigree to life!)
  const warmMat = new THREE.MeshBasicMaterial({ color: 0xffd07a, side: THREE.DoubleSide });
  const warmTop = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), warmMat);
  warmTop.position.set(3.5, 7.2, 4.2);
  warmTop.lookAt(0, 0, 0);
  envScene.add(warmTop);

  // Subtle jade-cyan side accent reflector (carves rosewood & blue-green mountain bevels)
  const jadeMat = new THREE.MeshBasicMaterial({ color: 0x4ae6c8, side: THREE.DoubleSide });
  const jadeSide = new THREE.Mesh(new THREE.PlaneGeometry(11, 8), jadeMat);
  jadeSide.position.set(-7.5, 2.6, -4.5);
  jadeSide.lookAt(0, 0, 0);
  envScene.add(jadeSide);

  // Soft warm gold bounce from below (Tanizaki lacquer glow in shadow)
  const floorMat = new THREE.MeshBasicMaterial({ color: 0x4d3318, side: THREE.DoubleSide });
  const bounceFloor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), floorMat);
  bounceFloor.position.set(0, -6.5, 0);
  bounceFloor.rotation.x = -Math.PI * 0.5;
  envScene.add(bounceFloor);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  warmMat.dispose();
  jadeMat.dispose();
  floorMat.dispose();
  warmTop.geometry.dispose();
  jadeSide.geometry.dispose();
  bounceFloor.geometry.dispose();

  return rt;
}

/**
 * Single-pass onBeforeCompile enhancement for rosewood, gilded bronze & Song mineral models:
 * Adds subtle OST-calibrated Fresnel rim & optional selection/alignment pulse with ZERO extra draw calls.
 */
export function enhanceMaterialForOST(
  THREE,
  mat,
  {
    rimColor = 0xffcf70,
    rimStrength = 0.34,
    rimPower = 2.8,
    ostMode = false,
    envMap = null,
    isPaperSSS = false,
    paperTint = 0xffc668,
  } = {}
) {
  if (!mat || !mat.isMeshStandardMaterial) return null;

  if (envMap) {
    mat.envMap = envMap;
    mat.envMapIntensity = ostMode ? 1.28 : 1.02;
  }

  // Keep emissives warm & controlled (never blown-out white on OST Sony Micro-OLED)
  if (mat.emissive && (mat.emissiveMap || mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.02)) {
    mat.emissiveIntensity = Math.min(2.35, (mat.emissiveIntensity || 1.0) * (ostMode ? 1.18 : 1.0));
  }

  if (isPaperSSS) {
    // Translucent mulberry Xuan paper / silk glaze — lets inner landscapes & Tyndall beam breathe through!
    mat.transparent = true;
    mat.opacity = ostMode ? 0.56 : 0.60;
    mat.side = THREE.DoubleSide;
    mat.depthWrite = false;
    mat.emissiveIntensity = Math.min(1.45, (mat.emissiveIntensity || 1.0) * 0.68);
  }

  const uniforms = {
    uRimColor: { value: new THREE.Color(rimColor) },
    uRimStrength: { value: rimStrength * (ostMode ? 1.42 : 0.90) },
    uRimPower: { value: rimPower },
    uTime: { value: 0.0 },
    uAlignBoost: { value: 0.0 },
    uPaperTint: { value: new THREE.Color(paperTint) },
  };

  mat.userData.ostUniforms = uniforms;
  mat.customProgramCacheKey = () =>
    `lumina_ost_${isPaperSSS ? "sss_paper" : "fresnel"}_${ostMode ? "ost" : "std"}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uRimPower = uniforms.uRimPower;
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uAlignBoost = uniforms.uAlignBoost;
    shader.uniforms.uPaperTint = uniforms.uPaperTint;

    if (isPaperSSS) {
      // Pass local position for Xuan paper mulberry fiber + gold-fleck shimmer & backlit candle SSS!
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
          varying vec3 vLuminaLocal;`
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          vLuminaLocal = position;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          varying vec3 vLuminaLocal;
          uniform vec3 uRimColor;
          uniform float uRimStrength;
          uniform float uRimPower;
          uniform float uTime;
          uniform float uAlignBoost;
          uniform vec3 uPaperTint;
          float _lHash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          float _lNoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(_lHash(i), _lHash(i + vec2(1.0, 0.0)), f.x),
              mix(_lHash(i + vec2(0.0, 1.0)), _lHash(i + vec2(1.0, 1.0)), f.x),
              f.y
            );
          }`
        )
        .replace(
          "#include <dithering_fragment>",
          `
          // Fake SSS Backlit Xuan Paper (Tanizaki warm candle falloff + fine paper fiber + mud-gold flecks)
          vec3 _nView = normalize(vNormal);
          vec3 _vDir = normalize(vViewPosition);
          float _ndv = clamp(abs(dot(_nView, _vDir)), 0.0, 1.0);
          float _fres = pow(1.0 - _ndv, uRimPower);

          // Fine Xuan paper fiber weave
          float _fib = _lNoise(vLuminaLocal.xy * vec2(18.0, 32.0)) * 0.55 + _lNoise(vLuminaLocal.xy * vec2(48.0, 14.0)) * 0.45;
          // Radial backlit candle halo centered near the optical aperture
          float _rad = length(vLuminaLocal.xy - vec2(0.0, 1.48));
          float _sss = exp(-_rad * _rad * 0.82) * (0.45 + 0.35 * _ndv);
          // Delicate Song mud-gold (泥金) mica sparkle in paper
          float _sparkCell = _lHash(floor(vLuminaLocal.xy * 26.0));
          float _spark = step(0.965, _sparkCell) * (0.5 + 0.5 * sin(uTime * 3.2 + _sparkCell * 40.0));
          float _flicker = 0.94 + 0.06 * sin(uTime * 2.4 + vLuminaLocal.x * 2.0);

          vec3 _sssCol = uPaperTint * ((_sss * 0.42 + _fib * 0.12) * _flicker + uAlignBoost * 0.22);
          vec3 _goldFleck = vec3(1.0, 0.80, 0.34) * (_spark * 0.55);
          vec3 _rim = uRimColor * (_fres * uRimStrength);
          gl_FragColor.rgb = gl_FragColor.rgb * (0.76 + 0.22 * _fib) + _sssCol + _goldFleck + _rim;
          // Warm amber Tanizaki ceiling so Xuan paper never washes into bright white
          gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(0.96, 0.74, 0.42));
          #include <dithering_fragment>
          `
        );
    } else {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          uniform vec3 uRimColor;
          uniform float uRimStrength;
          uniform float uRimPower;
          uniform float uTime;
          uniform float uAlignBoost;`
        )
        .replace(
          "#include <dithering_fragment>",
          `
          vec3 _nView = normalize(vNormal);
          vec3 _vDir = normalize(vViewPosition);
          float _fres = pow(1.0 - clamp(abs(dot(_nView, _vDir)), 0.0, 1.0), uRimPower);
          vec3 _rim = uRimColor * (_fres * (uRimStrength + uAlignBoost * 0.42));
          gl_FragColor.rgb += _rim;
          #include <dithering_fragment>
          `
        );
    }
  };
  mat.needsUpdate = true;
  return uniforms;
}

/**
 * Volumetric Tyndall Golden Light Shaft Shader (soft inner core + outer atmospheric cone + drifting motes).
 * Single ShaderMaterial per beam segment, additive blending, zero over-exposure on OST optics.
 */
export function createTyndallBeam(THREE, radiusTop, radiusBot, length, ostMode = false) {
  // Cylinder along +Y centered at origin, length = 1 so we can scale Y dynamically to any reach!
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBot, 1.0, 20, 1, true);
  // Shift geometry so local Y goes from 0 (emitter end) to +1 (target end)
  geo.translate(0, 0.5, 0);

  const uniforms = {
    uTime: { value: 0 },
    uColorCore: { value: new THREE.Color(0xffd478) },
    uColorOuter: { value: new THREE.Color(0xf69b36) },
    uIntensity: { value: ostMode ? 0.74 : 0.64 },
    uProgress: { value: 1.0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      uniform float uTime;
      uniform vec3 uColorCore;
      uniform vec3 uColorOuter;
      uniform float uIntensity;
      uniform float uProgress;

      void main() {
        if (vUv.y > uProgress) discard;
        // Soft cylindrical edge falloff so beam never shows hard geometric polygon borders
        float ndv = abs(dot(normalize(vNormalV), normalize(vViewPos)));
        float radial = pow(clamp(ndv, 0.0, 1.0), 1.65);

        // Smooth fade at both ends of shaft
        float fadeStart = smoothstep(0.0, 0.08, vUv.y);
        float fadeEnd = 1.0 - smoothstep(max(0.05, uProgress - 0.10), uProgress, vUv.y);

        // Drifting golden Tyndall dust bands flowing along the beam
        float dust1 = 0.72 + 0.28 * sin(vUv.y * 18.0 - uTime * 2.4 + vUv.x * 6.2831);
        float dust2 = 0.78 + 0.22 * cos(vUv.y * 28.0 - uTime * 3.8 - vUv.x * 12.566);
        float shimmer = dust1 * dust2;

        vec3 col = mix(uColorOuter, uColorCore, pow(ndv, 1.2) * 0.75 + 0.20);
        float alpha = radial * fadeStart * fadeEnd * shimmer * uIntensity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * alpha, clamp(alpha, 0.0, 0.85));
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.set(1, length, 1);
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;
  return { mesh, uniforms };
}

/**
 * Luminous optical alignment ring placed at each screen's target gate & the Cinnabar Seal mirror.
 */
export function createOpticalHaloRing(THREE, radius, colorHex, ostMode = false) {
  const geo = new THREE.PlaneGeometry(radius * 2.4, radius * 2.4);
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(colorHex) },
    uAlpha: { value: ostMode ? 0.66 : 0.52 },
    uActive: { value: 0.0 },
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
      uniform float uActive;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        if (d > 1.0) discard;
        float ang = atan(p.y, p.x);
        float ring = smoothstep(0.68, 0.76, d) * (1.0 - smoothstep(0.76, 0.84, d));
        float ticks = 0.60 + 0.40 * sin(ang * 12.0 - uTime * (1.2 + uActive * 2.4));
        float glow = exp(-d * d * 5.2) * (0.18 + 0.42 * uActive);
        float a = (ring * ticks * (0.55 + 0.45 * uActive) + glow) * uAlpha;
        if (a < 0.015) discard;
        gl_FragColor = vec4(uColor * a, clamp(a, 0.0, 0.86));
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;
  return { mesh, uniforms };
}
