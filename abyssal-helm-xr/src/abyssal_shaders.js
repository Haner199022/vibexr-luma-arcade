// ABYSSAL HELM XR — Custom Single-Pass OST Shaders, 3D Spherical Sonar Pulse,
// 0-Bone Bioluminescent Creature Vertex Shaders, Spiral Scan Beam & Instanced Plankton/VFX
// Zero post-processing, zero PointsMaterial, zero per-frame allocations.

import { OST_PALETTE } from "./config.js";

/**
 * Generates a lightweight procedural Deep-Sea Studio PMREM environment map
 * (cool oceanic cyan zenith + warm aerospace brass side reflector + teal abyssal bounce)
 * with zero external HDR downloads. Owned by init(ctx) and disposed in exit(ctx).
 */
export function createStudioEnvMap(THREE, renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x091c2b);

  const panels = [
    { col: 0x9cf0ff, pos: [4.2, 7.5, 4.0], size: [14, 14] },
    { col: 0xffd184, pos: [-6.5, 3.2, 4.8], size: [11, 8] },
    { col: 0x1ee8d8, pos: [6.8, 1.6, -5.5], size: [12, 8] },
    { col: 0x14384c, pos: [0, -6.5, 0], size: [18, 18] },
  ];
  const disposables = [];
  for (const p of panels) {
    const geo = new THREE.PlaneGeometry(p.size[0], p.size[1]);
    const mat = new THREE.MeshBasicMaterial({ color: p.col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
    disposables.push(geo, mat);
  }

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  for (const d of disposables) d.dispose();
  return rt;
}

/**
 * Single-pass OST Fresnel rim enhancement for Titanium & Aerospace Brass cockpit hardware.
 */
export function enhanceCockpitMaterial(THREE, mat, {
  rimColor = OST_PALETTE.tiRim,
  rimStrength = 0.38,
  rimPower = 2.8,
  ostMode = false,
  envMap = null,
} = {}) {
  if (!mat || !mat.isMeshStandardMaterial) return null;
  if (envMap) {
    mat.envMap = envMap;
    mat.envMapIntensity = ostMode ? 1.38 : 1.12;
  }
  if (mat.emissive && (mat.emissiveMap || mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.02)) {
    mat.emissiveIntensity = (mat.emissiveIntensity || 1.0) * (ostMode ? 1.30 : 1.05);
  }

  const uniforms = {
    uRimColor: { value: new THREE.Color(rimColor) },
    uRimStrength: { value: rimStrength * (ostMode ? 1.45 : 0.90) },
    uRimPower: { value: rimPower },
    uAlertPulse: { value: 0.0 },
  };
  mat.userData.abyssUniforms = uniforms;
  mat.customProgramCacheKey = () => `abyss_cockpit_ost_${ostMode ? "1" : "0"}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uRimPower = uniforms.uRimPower;
    shader.uniforms.uAlertPulse = uniforms.uAlertPulse;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform float uRimPower;
        uniform float uAlertPulse;`
      )
      .replace(
        "#include <dithering_fragment>",
        `
        vec3 _cn = normalize(vNormal);
        vec3 _cv = normalize(vViewPosition);
        float _cf = pow(1.0 - clamp(abs(dot(_cn, _cv)), 0.0, 1.0), uRimPower);
        vec3 _crim = uRimColor * (_cf * uRimStrength);
        vec3 _calert = vec3(1.0, 0.32, 0.06) * (uAlertPulse * (0.20 + 0.65 * _cf));
        gl_FragColor.rgb += _crim + _calert;
        #include <dithering_fragment>
        `
      );
  };
  mat.needsUpdate = true;
  return uniforms;
}

/**
 * Single-pass 3D Spherical Sonar Pulse Contour Shader for the Hydrothermal Basalt Canyon!
 * When the sonar pulse sweeps from 2 m to 14+ m, it illuminates cliff ridges, topo lines & hydrothermal
 * vents with crisp cyan-teal holographic grid echo rings in real time (ZERO extra draw calls!).
 */
export function enhanceTerrainSonarMaterial(THREE, mat, sharedSonar, { ostMode = false, envMap = null } = {}) {
  if (!mat || !mat.isMeshStandardMaterial) return;
  if (envMap) {
    mat.envMap = envMap;
    mat.envMapIntensity = ostMode ? 0.92 : 0.72;
  }
  if (mat.emissive && (mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.02)) {
    mat.emissiveIntensity = (mat.emissiveIntensity || 1.0) * (ostMode ? 1.35 : 1.12);
  }

  const ostGain = ostMode ? 1.35 : 1.0;
  mat.customProgramCacheKey = () => `abyss_terrain_sonar_${ostMode ? "ost" : "std"}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSonarOrigin = sharedSonar.uSonarOrigin;
    shader.uniforms.uSonarRadius = sharedSonar.uSonarRadius;
    shader.uniforms.uSonarIntensity = sharedSonar.uSonarIntensity;
    shader.uniforms.uTime = sharedSonar.uTime;
    shader.uniforms.uOstGain = { value: ostGain };

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vAbyssWorldPos;`
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vAbyssWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vAbyssWorldPos;
        uniform vec3 uSonarOrigin;
        uniform float uSonarRadius;
        uniform float uSonarIntensity;
        uniform float uTime;
        uniform float uOstGain;`
      )
      .replace(
        "#include <dithering_fragment>",
        `
        vec3 _tn = normalize(vNormal);
        vec3 _tv = normalize(vViewPosition);
        float _tfres = pow(1.0 - clamp(abs(dot(_tn, _tv)), 0.0, 1.0), 2.5);
        // Subtle ambient abyssal turquoise depth rim so dark basalt silhouette reads cleanly on Micro-OLED
        vec3 _ambientRim = vec3(0.05, 0.36, 0.48) * (_tfres * 0.46 * uOstGain);

        // 3D Spherical Sonar Wavefront sweeping across 2-14 m canyon walls
        float _sDist = distance(vAbyssWorldPos, uSonarOrigin);
        float _diff = uSonarRadius - _sDist;
        float _leadingEdge = exp(-pow((_sDist - uSonarRadius) / 0.55, 2.0));
        float _wakeTrail = smoothstep(0.0, 0.4, _diff) * (1.0 - smoothstep(0.4, 3.6, _diff));

        // Topographic holographic elevation contours + distance rings illuminated by sonar wave
        float _topoY = smoothstep(0.86, 0.98, abs(sin(vAbyssWorldPos.y * 5.2)));
        float _gridZ = smoothstep(0.90, 0.99, abs(sin(vAbyssWorldPos.z * 3.1)));
        float _echoPattern = _leadingEdge * (0.95 + 0.65 * _tfres) + _wakeTrail * (0.28 + 0.82 * max(_topoY, _gridZ));
        vec3 _sonarCol = mix(vec3(0.04, 0.94, 0.86), vec3(0.45, 1.0, 0.96), _leadingEdge);
        vec3 _sonarGlow = _sonarCol * (_echoPattern * uSonarIntensity * 1.15 * uOstGain);

        gl_FragColor.rgb += _ambientRim + _sonarGlow;
        #include <dithering_fragment>
        `
      );
  };
  mat.needsUpdate = true;
}

/**
 * 0-Bone Organic Bioluminescent Creature Vertex + Fragment Shader (via onBeforeCompile):
 *  - "whale": Graceful sinusoidal spine swim & tail fluke undulation along local Z axis
 *  - "jelly": Periodic umbrella bell pulsation + phase-lagged trailing tentacle sway
 *  - "manta": Wide hydrodynamic wing flapping wave propagating outward along abs(local X)
 * Also renders real-time sonar outline ping + golden-cyan ecological scan sweep!
 */
export function enhanceCreatureBioShader(THREE, mat, sharedSonar, {
  bioMode = "whale",
  rimColor = 0x18e0ff,
  ostMode = false,
  envMap = null,
} = {}) {
  if (!mat || !mat.isMeshStandardMaterial) return null;
  if (envMap) {
    mat.envMap = envMap;
    mat.envMapIntensity = ostMode ? 1.25 : 0.98;
  }
  if (mat.emissive && (mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.02)) {
    mat.emissiveIntensity = (mat.emissiveIntensity || 1.0) * (ostMode ? 1.32 : 1.08);
  }

  const modeInt = bioMode === "whale" ? 0 : bioMode === "jelly" ? 1 : 2;
  const uniforms = {
    uBioTime: { value: 0.0 },
    uScanProgress: { value: 0.0 }, // 0..1 while being scanned
    uScanComplete: { value: 0.0 }, // 1.0 once archived
    uPingFlash: { value: 0.0 },    // 0..1 when sonar wave sweeps across creature
    uRimColor: { value: new THREE.Color(rimColor) },
    uRimGain: { value: ostMode ? 1.38 : 0.95 },
  };

  mat.userData.bioUniforms = uniforms;
  mat.customProgramCacheKey = () => `abyss_bio_${bioMode}_${ostMode ? "ost" : "std"}`;

  let deformChunk = "";
  if (modeInt === 0) {
    // WHALE: Local forward is -Z (head at z=-2.2, tail at z=+2.2 in glTF after Blender +Y->-Z export)
    deformChunk = `
      float _wPhase = uBioTime * 2.1 - transformed.z * 1.15;
      float _tailW = smoothstep(-1.4, 2.2, transformed.z);
      transformed.y += sin(_wPhase) * (0.04 + 0.34 * _tailW * _tailW);
      transformed.x += cos(_wPhase * 0.5) * (0.03 * _tailW);
    `;
  } else if (modeInt === 1) {
    // JELLYFISH: Umbrella bell at y > 0.15 expands/contracts smoothly; tentacles at y < 0.15 wave gracefully
    deformChunk = `
      float _bellMask = smoothstep(0.05, 0.45, transformed.y);
      float _tentMask = 1.0 - _bellMask;
      float _pulse = sin(uBioTime * 2.4 - transformed.y * 2.2);
      float _radial = 1.0 + _pulse * 0.12 * _bellMask;
      transformed.xz *= _radial;
      transformed.y += cos(uBioTime * 2.4) * 0.06 * _bellMask;
      float _swayAmp = _tentMask * clamp(0.2 - transformed.y, 0.0, 1.4) * 0.18;
      transformed.x += sin(uBioTime * 2.4 + transformed.y * 3.1) * _swayAmp;
      transformed.z += cos(uBioTime * 2.1 + transformed.y * 2.7) * _swayAmp;
    `;
  } else {
    // CRYSTAL MANTA: Broad wingspan along local X (-1.65..+1.65), fluid vertical wave propagation
    deformChunk = `
      float _ax = abs(transformed.x);
      float _wingFlex = smoothstep(0.18, 1.65, _ax);
      float _flap = sin(uBioTime * 2.35 - _ax * 1.95 - transformed.z * 0.65);
      transformed.y += _flap * (0.36 * _wingFlex * _wingFlex);
      transformed.y += sin(uBioTime * 2.35 - transformed.z * 2.1) * 0.08 * smoothstep(0.4, 1.9, transformed.z);
    `;
  }

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBioTime = uniforms.uBioTime;
    shader.uniforms.uScanProgress = uniforms.uScanProgress;
    shader.uniforms.uScanComplete = uniforms.uScanComplete;
    shader.uniforms.uPingFlash = uniforms.uPingFlash;
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimGain = uniforms.uRimGain;
    shader.uniforms.uSonarOrigin = sharedSonar.uSonarOrigin;
    shader.uniforms.uSonarRadius = sharedSonar.uSonarRadius;
    shader.uniforms.uSonarIntensity = sharedSonar.uSonarIntensity;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uBioTime;
        varying vec3 vBioWorldPos;
        varying vec3 vBioLocalPos;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vBioLocalPos = position;
        ${deformChunk}`
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vBioWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vBioWorldPos;
        varying vec3 vBioLocalPos;
        uniform float uBioTime;
        uniform float uScanProgress;
        uniform float uScanComplete;
        uniform float uPingFlash;
        uniform vec3 uRimColor;
        uniform float uRimGain;
        uniform vec3 uSonarOrigin;
        uniform float uSonarRadius;
        uniform float uSonarIntensity;`
      )
      .replace(
        "#include <dithering_fragment>",
        `
        vec3 _bn = normalize(vNormal);
        vec3 _bv = normalize(vViewPosition);
        float _bfres = pow(1.0 - clamp(abs(dot(_bn, _bv)), 0.0, 1.0), 2.2);

        // Breathing bioluminescent silhouette rim
        float _breath = 0.78 + 0.22 * sin(uBioTime * 2.2 + vBioLocalPos.z * 1.4);
        vec3 _bioRim = uRimColor * (_bfres * 0.72 * _breath * uRimGain);

        // Real-time sonar wave crossing creature
        float _bd = distance(vBioWorldPos, uSonarOrigin);
        float _bWave = exp(-pow((_bd - uSonarRadius) / 0.75, 2.0)) * uSonarIntensity;
        vec3 _sonarHit = vec3(0.15, 1.0, 0.92) * ((_bWave * 1.35 + uPingFlash * 0.65) * (0.45 + 0.85 * _bfres));

        // Ecological scan holographic grid rising across body as uScanProgress -> 1.0
        float _scanBand = sin(vBioLocalPos.y * 16.0 - uBioTime * 10.0) * 0.5 + 0.5;
        vec3 _scanGlow = mix(vec3(0.12, 0.95, 1.0), vec3(1.0, 0.82, 0.32), uScanProgress)
          * (uScanProgress * (0.35 + 0.65 * _scanBand + 0.55 * _bfres));
        vec3 _doneShimmer = vec3(0.35, 1.0, 0.88) * (uScanComplete * _bfres * 0.45);

        gl_FragColor.rgb += _bioRim + _sonarHit + _scanGlow + _doneShimmer;
        #include <dithering_fragment>
        `
      );
  };
  mat.needsUpdate = true;
  return uniforms;
}

/**
 * Visible Expanding 3D Spherical Cyan-Teal Sonar Pulse Energy Shell.
 */
export function createSonarPulseShell(THREE, ostMode = false) {
  const geo = new THREE.SphereGeometry(1.0, 32, 20);
  const uniforms = {
    uProgress: { value: 0.0 }, // 0..1
    uIntensity: { value: 0.0 },
    uTime: { value: 0.0 },
    uGain: { value: ostMode ? 1.25 : 0.95 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalV = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vLocal;
      uniform float uProgress;
      uniform float uIntensity;
      uniform float uTime;
      uniform float uGain;
      void main() {
        if (uIntensity < 0.005) discard;
        vec3 n = normalize(vNormalV);
        vec3 v = normalize(vViewPos);
        float fres = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 2.1);
        float lat = smoothstep(0.92, 0.99, abs(sin(vLocal.y * 18.0 + uTime * 3.0)));
        float lon = smoothstep(0.94, 0.995, abs(sin(atan(vLocal.z, vLocal.x) * 12.0)));
        float alpha = (fres * 0.78 + max(lat, lon) * 0.24) * uIntensity * uGain;
        if (alpha < 0.015) discard;
        vec3 col = mix(vec3(0.05, 0.88, 0.96), vec3(0.32, 1.0, 0.82), fres);
        gl_FragColor = vec4(col * alpha, clamp(alpha, 0.0, 0.82));
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "sonar-pulse-shell";
  mesh.visible = false;
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;
  return { mesh, uniforms };
}

/**
 * High-Precision Cyan-Gold Helical Bio-Scanner Beam!
 * Local-space alignment uses quaternion.setFromUnitVectors (never fragile lookAt!).
 */
export function createScanBeam(THREE, ostMode = false) {
  const group = new THREE.Group();
  group.name = "bio-scan-beam";
  group.visible = false;
  group.userData.noCollider = true;
  group.userData.noHighlight = true;

  // Unit-height open cone/cylinder along +Y (y in [0, 1]) so scaling Y sets exact distance!
  const beamGeo = new THREE.CylinderGeometry(0.24, 0.018, 1.0, 18, 1, true);
  beamGeo.translate(0, 0.5, 0);

  const uniforms = {
    uTime: { value: 0 },
    uProgress: { value: 0 },
    uGain: { value: ostMode ? 1.48 : 1.18 },
  };
  const beamMat = new THREE.ShaderMaterial({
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
      uniform float uProgress;
      uniform float uGain;
      void main() {
        float angle = vUv.x * 6.2831853;
        float helixA = smoothstep(0.50, 0.94, sin(angle * 2.0 - vUv.y * 28.0 + uTime * 11.0));
        float helixB = smoothstep(0.55, 0.95, sin(angle * 3.0 + vUv.y * 22.0 - uTime * 9.0));
        float coreFade = smoothstep(0.0, 0.04, vUv.y) * (1.0 - smoothstep(0.95, 1.0, vUv.y));
        float pulse = 0.78 + 0.22 * sin(vUv.y * 18.0 - uTime * 14.0);
        vec3 col = mix(vec3(0.06, 0.95, 1.0), vec3(1.0, 0.76, 0.20), helixB * 0.72 + uProgress * 0.45);
        float alpha = (0.28 + helixA * 0.62 + helixB * 0.52) * coreFade * pulse * uGain;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col * alpha, clamp(alpha, 0.0, 0.94));
      }
    `,
  });
  const coneMesh = new THREE.Mesh(beamGeo, beamMat);
  coneMesh.userData.noCollider = true;
  coneMesh.userData.noHighlight = true;
  group.add(coneMesh);

  // Inner bright cyan-gold laser filament
  const coreGeo = new THREE.CylinderGeometry(0.022, 0.008, 1.0, 8, 1, true);
  coreGeo.translate(0, 0.5, 0);
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xffe484,
    transparent: true,
    opacity: ostMode ? 0.96 : 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.userData.noCollider = true;
  coreMesh.userData.noHighlight = true;
  group.add(coreMesh);

  // Target Lock Reticle Ring placed at target position in same parent space
  const lockGeo = new THREE.RingGeometry(0.55, 0.66, 28);
  const lockMat = new THREE.MeshBasicMaterial({
    color: 0x45f5ff,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const lockRing = new THREE.Mesh(lockGeo, lockMat);
  lockRing.name = "bio-scan-lock-ring";
  lockRing.visible = false;
  lockRing.userData.noCollider = true;
  lockRing.userData.noHighlight = true;

  const _up = new THREE.Vector3(0, 1, 0);
  const _dir = new THREE.Vector3();

  function updateBeam(localOrigin, localTarget, progress, t) {
    _dir.subVectors(localTarget, localOrigin);
    const dist = _dir.length();
    if (dist < 0.05) {
      group.visible = false;
      lockRing.visible = false;
      return;
    }
    _dir.divideScalar(dist);
    group.visible = true;
    group.position.copy(localOrigin);
    // Strict local-space orientation via setFromUnitVectors (never fragile lookAt!)
    group.quaternion.setFromUnitVectors(_up, _dir);
    group.scale.set(1, dist, 1);

    uniforms.uTime.value = t;
    uniforms.uProgress.value = progress;

    lockRing.visible = true;
    lockRing.position.copy(localTarget);
    lockRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), _dir.clone().negate());
    lockRing.rotateZ(t * 2.4);
    const sc = 1.25 - progress * 0.42 + 0.06 * Math.sin(t * 8.0);
    lockRing.scale.setScalar(sc);
    lockMat.color.setHex(progress > 0.72 ? 0xffd166 : 0x3bf6ff);
  }

  function hide() {
    group.visible = false;
    lockRing.visible = false;
  }

  return { group, lockRing, updateBeam, hide };
}

/**
 * Zero-GC InstancedMesh Deep-Sea Bioluminescent Plankton Dust + Thermal Plume Sparks + Sample Burst!
 * Strictly uses InstancedMesh (ZERO PointsMaterial).
 */
export function createPlanktonAndVFX(THREE, parentGroup, ostMode = false) {
  const vfxGroup = new THREE.Group();
  vfxGroup.name = "abyssal-vfx-system";
  vfxGroup.userData.noCollider = true;
  vfxGroup.userData.noHighlight = true;
  parentGroup.add(vfxGroup);

  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _c = new THREE.Color();
  const _up = new THREE.Vector3(0, 1, 0);
  const _zero = new THREE.Vector3(0, 0, 0);

  // 1. Drifting Deep-Sea Bioluminescent Marine Snow / Plankton Motes (1 Draw Call, 140 motes)
  const PLANKTON_COUNT = 140;
  const plankGeo = new THREE.OctahedronGeometry(0.022, 0);
  const plankMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: ostMode ? 0.84 : 0.70,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const plankMesh = new THREE.InstancedMesh(plankGeo, plankMat, PLANKTON_COUNT);
  plankMesh.name = "abyssal-plankton-instanced";
  plankMesh.frustumCulled = false;
  plankMesh.userData.noCollider = true;
  plankMesh.userData.noHighlight = true;
  vfxGroup.add(plankMesh);

  const motes = Array.from({ length: PLANKTON_COUNT }, (_, i) => {
    const s1 = Math.sin(i * 12.9898) * 43758.5453;
    const r1 = s1 - Math.floor(s1);
    const s2 = Math.sin(i * 78.233) * 43758.5453;
    const r2 = s2 - Math.floor(s2);
    const s3 = Math.sin(i * 39.425) * 43758.5453;
    const r3 = s3 - Math.floor(s3);
    const colHex = i % 5 === 0 ? 0xff9b42 : i % 3 === 0 ? 0xb462ff : 0x35efff;
    _c.setHex(colHex);
    plankMesh.setColorAt(i, _c);
    return {
      x: (r1 - 0.5) * 9.0,
      y: (r2 - 0.42) * 5.2,
      z: -1.2 - r3 * 14.5,
      phase: i * 1.17,
      scale: 0.6 + (i % 4) * 0.35,
      driftY: 0.08 + (i % 5) * 0.04,
    };
  });
  if (plankMesh.instanceColor) plankMesh.instanceColor.needsUpdate = true;

  // 2. Sample Completion Bioluminescent Curtain Burst & Hydrothermal Rising Embers (1 Draw Call, 180 particles)
  const MAX_BURST = 180;
  const burstGeo = new THREE.OctahedronGeometry(0.055, 0);
  const burstMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: ostMode ? 0.94 : 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const burstMesh = new THREE.InstancedMesh(burstGeo, burstMat, MAX_BURST);
  burstMesh.name = "abyssal-burst-instanced";
  burstMesh.frustumCulled = false;
  burstMesh.userData.noCollider = true;
  burstMesh.userData.noHighlight = true;
  vfxGroup.add(burstMesh);

  const bursts = Array.from({ length: MAX_BURST }, () => ({
    active: false,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    age: 0, life: 1,
    size: 1,
    buoyancy: 0.6,
    r: 0.2, g: 0.95, b: 1.0,
  }));
  let bCursor = 0;

  _m.compose(_p.set(0, -999, 0), _q.identity(), _zero);
  for (let i = 0; i < MAX_BURST; i++) {
    burstMesh.setMatrixAt(i, _m);
    burstMesh.setColorAt(i, _c.setRGB(1, 1, 1));
  }
  burstMesh.instanceMatrix.needsUpdate = true;
  if (burstMesh.instanceColor) burstMesh.instanceColor.needsUpdate = true;

  function spawnBioCurtain(x, y, z, colorHex = 0x35f5ff, count = 42, speed = 2.4) {
    _c.setHex(colorHex);
    for (let k = 0; k < count; k++) {
      const b = bursts[bCursor];
      bCursor = (bCursor + 1) % MAX_BURST;
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.35) * Math.PI * 0.8;
      const spd = speed * (0.4 + Math.random() * 0.85);
      b.active = true;
      b.x = x + (Math.random() - 0.5) * 0.6;
      b.y = y + (Math.random() - 0.5) * 0.4;
      b.z = z + (Math.random() - 0.5) * 0.6;
      b.vx = Math.cos(theta) * Math.cos(phi) * spd;
      b.vy = Math.sin(phi) * spd + 0.45;
      b.vz = Math.sin(theta) * Math.cos(phi) * spd;
      b.age = 0;
      b.life = 0.85 + Math.random() * 0.85;
      b.size = 0.75 + Math.random() * 1.1;
      b.buoyancy = 0.55;
      b.r = _c.r;
      b.g = _c.g;
      b.b = _c.b;
    }
  }

  function spawnThermalEmber(x, y, z) {
    const b = bursts[bCursor];
    bCursor = (bCursor + 1) % MAX_BURST;
    b.active = true;
    b.x = x + (Math.random() - 0.5) * 0.4;
    b.y = y;
    b.z = z + (Math.random() - 0.5) * 0.4;
    b.vx = (Math.random() - 0.5) * 0.35;
    b.vy = 1.2 + Math.random() * 0.9;
    b.vz = (Math.random() - 0.5) * 0.35;
    b.age = 0;
    b.life = 1.1 + Math.random() * 0.7;
    b.size = 0.7 + Math.random() * 0.8;
    b.buoyancy = 0.3;
    b.r = 1.0;
    b.g = 0.48;
    b.b = 0.12;
  }

  function update(dt, t, forwardSpeedZ, lateralShiftDelta = 0) {
    // Smoothly stream marine snow past the cockpit window at gentle zero-motion-sickness speed
    const flowZ = 0.32 + forwardSpeedZ * 0.72;
    for (let i = 0; i < PLANKTON_COUNT; i++) {
      const m = motes[i];
      m.z += flowZ * dt;
      m.x -= lateralShiftDelta;
      m.y += Math.sin(t * 0.9 + m.phase) * m.driftY * dt;
      if (m.z > -0.95) {
        m.z = -15.2 - (i % 7) * 0.18;
        m.x = (((i * 73) % 100) / 100 - 0.5) * 9.2;
      }
      if (m.x > 4.8) m.x -= 9.6;
      if (m.x < -4.8) m.x += 9.6;

      const twinkle = m.scale * (0.65 + 0.35 * Math.sin(t * 2.6 + m.phase));
      _p.set(m.x, m.y, m.z);
      _q.setFromAxisAngle(_up, t * 0.8 + m.phase);
      _s.set(twinkle, twinkle, twinkle);
      _m.compose(_p, _q, _s);
      plankMesh.setMatrixAt(i, _m);
    }
    plankMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_BURST; i++) {
      const b = bursts[i];
      if (!b.active) continue;
      b.age += dt;
      if (b.age >= b.life) {
        b.active = false;
        _m.compose(_p.set(0, -999, 0), _q.identity(), _zero);
        burstMesh.setMatrixAt(i, _m);
        continue;
      }
      const k = 1.0 - b.age / b.life;
      b.vx *= Math.max(0.2, 1.0 - dt * 1.4);
      b.vz *= Math.max(0.2, 1.0 - dt * 1.4);
      b.vy += b.buoyancy * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      const sc = b.size * Math.sin(Math.min(1, b.age / b.life) * Math.PI);
      _p.set(b.x, b.y, b.z);
      _q.setFromAxisAngle(_up, b.age * 4.5 + i);
      _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      burstMesh.setMatrixAt(i, _m);
      _c.setRGB(b.r * k, b.g * k, b.b * k);
      burstMesh.setColorAt(i, _c);
    }
    burstMesh.instanceMatrix.needsUpdate = true;
    if (burstMesh.instanceColor) burstMesh.instanceColor.needsUpdate = true;
  }

  return { group: vfxGroup, spawnBioCurtain, spawnThermalEmber, update };
}
