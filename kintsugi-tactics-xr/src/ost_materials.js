// VITURE Luma Ultra OST Optical Shaders, Procedural Studio PMREM & Local-Space Tactical Arrows
// Never uses world-space lookAt() for local board vectors: strictly uses quaternion.setFromUnitVectors!

const _yUp = { x: 0, y: 1, z: 0 };

/**
 * Generates a warm-museum porcelain + obsidian Studio PMREM environment map with zero external HDR downloads.
 * Owned by init(ctx) and disposed cleanly in exit(ctx).
 */
export function createStudioEnvMap(THREE, renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x141822);

  // Warm champagne-gold overhead museum softbox (brings Dehua porcelain glaze & 24K gold speculars alive!)
  const warmMat = new THREE.MeshBasicMaterial({ color: 0xffe4b2, side: THREE.DoubleSide });
  const warmTop = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), warmMat);
  warmTop.position.set(5.0, 8.0, 4.5);
  warmTop.lookAt(0, 0, 0);
  envScene.add(warmTop);

  // Cool pale-celadon rim softbox (carves razor-sharp obsidian bevel reflections)
  const coolMat = new THREE.MeshBasicMaterial({ color: 0x76e8ff, side: THREE.DoubleSide });
  const coolSide = new THREE.Mesh(new THREE.PlaneGeometry(13, 9), coolMat);
  coolSide.position.set(-8.0, 3.6, -5.5);
  coolSide.lookAt(0, 0, 0);
  envScene.add(coolSide);

  // Warm molten under-bounce reflector from the lava seams below
  const moltenMat = new THREE.MeshBasicMaterial({ color: 0x7a3414, side: THREE.DoubleSide });
  const bounceFloor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), moltenMat);
  bounceFloor.position.set(0, -6.5, 0);
  bounceFloor.rotation.x = -Math.PI * 0.5;
  envScene.add(bounceFloor);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  warmMat.dispose();
  coolMat.dispose();
  moltenMat.dispose();
  warmTop.geometry.dispose();
  coolSide.geometry.dispose();
  bounceFloor.geometry.dispose();

  return rt;
}

/**
 * Injects single-pass OST-calibrated Fresnel rim + hitFlash + acted-dimming into MeshStandardMaterial.
 * Zero extra draw calls, zero post-processing!
 */
export function enhanceMaterialForOST(THREE, mat, {
  rimColor = 0xffe6a8,
  rimStrength = 0.42,
  rimPower = 2.6,
  ostMode = false,
  envMap = null,
} = {}) {
  if (!mat || !mat.isMeshStandardMaterial) return null;

  if (envMap) {
    mat.envMap = envMap;
    mat.envMapIntensity = ostMode ? 1.30 : 1.05;
  }
  if (mat.emissive && (mat.emissiveMap || mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.02)) {
    mat.emissiveIntensity = (mat.emissiveIntensity || 1.0) * (ostMode ? 1.32 : 1.08);
  }

  const uniforms = {
    uRimColor: { value: new THREE.Color(rimColor) },
    uRimStrength: { value: rimStrength * (ostMode ? 1.48 : 0.90) },
    uRimPower: { value: rimPower },
    uHitFlash: { value: 0.0 },
    uDimFactor: { value: 0.0 }, // dims spent units gently so active units read immediately
  };

  mat.userData.ostUniforms = uniforms;
  mat.customProgramCacheKey = () => `kintsugi_ost_v1_${ostMode ? "ost" : "std"}`;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uRimPower = uniforms.uRimPower;
    shader.uniforms.uHitFlash = uniforms.uHitFlash;
    shader.uniforms.uDimFactor = uniforms.uDimFactor;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uRimColor;
        uniform float uRimStrength;
        uniform float uRimPower;
        uniform float uHitFlash;
        uniform float uDimFactor;`
      )
      .replace(
        "#include <dithering_fragment>",
        `
        vec3 _nV = normalize(vNormal);
        vec3 _vD = normalize(vViewPosition);
        float _fr = pow(1.0 - clamp(abs(dot(_nV, _vD)), 0.0, 1.0), uRimPower);
        vec3 _rim = uRimColor * (_fr * uRimStrength);
        vec3 _flash = vec3(1.0, 0.90, 0.65) * (uHitFlash * 0.92);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.56, uDimFactor);
        gl_FragColor.rgb += _rim + _flash;
        #include <dithering_fragment>
        `
      );
  };
  mat.needsUpdate = true;
  return uniforms;
}

/**
 * Crisp luminous holographic tile frame (hollow center so sculpted basalt & lava remain 100% visible!).
 */
export function createTileHighlightMaterial(THREE, colorHex, ostMode = false) {
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(colorHex) },
    uOpacity: { value: ostMode ? 0.94 : 0.84 },
    uPulse: { value: 1.0 },
    uFillAlpha: { value: 0.14 },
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
      uniform float uFillAlpha;

      void main() {
        vec2 p = abs(vUv - 0.5) * 2.0;
        float box = max(p.x, p.y);
        // Outer razor border + inner subtle pinstripe + corner L-brackets
        float outer = smoothstep(0.84, 0.91, box) * (1.0 - smoothstep(0.96, 1.0, box));
        float cornerMask = step(0.56, min(p.x, p.y));
        float bracket = smoothstep(0.76, 0.84, box) * (1.0 - smoothstep(0.96, 1.0, box)) * cornerMask;
        float pulse = 0.78 + 0.22 * sin(uTime * 4.2 * uPulse);
        float fill = (1.0 - smoothstep(0.0, 0.86, box)) * uFillAlpha;
        float a = clamp((outer * 0.88 + bracket * 0.52 + fill) * uOpacity * pulse, 0.0, 0.96);
        if (a < 0.02) discard;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
  });
  return { mat, uniforms };
}

/**
 * Local-space 3D tapered laser / arrow segment between two board-local points using setFromUnitVectors (ZERO lookAt bug!).
 */
export function buildLocalArrowGroup(THREE, p0, p1, colorHex, {
  shaftRadius = 0.065,
  headRadius = 0.19,
  headLength = 0.42,
  opacity = 0.92,
} = {}) {
  const g = new THREE.Group();
  g.userData.noCollider = true;
  g.userData.noHighlight = true;

  const dir = new THREE.Vector3().subVectors(p1, p0);
  const totalLen = dir.length();
  if (totalLen < 0.05) return g;
  dir.normalize();

  const up = new THREE.Vector3(_yUp.x, _yUp.y, _yUp.z);
  const quat = new THREE.Quaternion().setFromUnitVectors(up, dir);

  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const shaftLen = Math.max(0.05, totalLen - headLength);
  const shaftGeo = new THREE.CylinderGeometry(shaftRadius * 0.85, shaftRadius, shaftLen, 8);
  const shaft = new THREE.Mesh(shaftGeo, mat);
  shaft.position.copy(p0).addScaledVector(dir, shaftLen * 0.5);
  shaft.quaternion.copy(quat);
  shaft.userData.noCollider = true;
  shaft.userData.noHighlight = true;
  g.add(shaft);

  const headGeo = new THREE.ConeGeometry(headRadius, headLength, 8);
  const head = new THREE.Mesh(headGeo, mat);
  head.position.copy(p0).addScaledVector(dir, shaftLen + headLength * 0.48);
  head.quaternion.copy(quat);
  head.userData.noCollider = true;
  head.userData.noHighlight = true;
  g.add(head);

  return g;
}

/**
 * Local-space 3D parabolic optical arc (for Artillery crimson telegraph & Pulse Monk gravity lob)
 * Built purely in board-local coordinates via TubeGeometry + CatmullRomCurve3 + setFromUnitVectors arrowhead.
 */
export function buildLocalParabolicArc(THREE, p0, p1, apexHeight, colorHex, {
  radius = 0.06,
  opacity = 0.90,
  withTargetRing = true,
} = {}) {
  const g = new THREE.Group();
  g.userData.noCollider = true;
  g.userData.noHighlight = true;

  const pts = [];
  const segs = 16;
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const x = p0.x + (p1.x - p0.x) * u;
    const z = p0.z + (p1.z - p0.z) * u;
    const y = p0.y + (p1.y - p0.y) * u + Math.sin(u * Math.PI) * apexHeight;
    pts.push(new THREE.Vector3(x, y, z));
  }

  const curve = new THREE.CatmullRomCurve3(pts);
  const tubeGeo = new THREE.TubeGeometry(curve, 22, radius, 6, false);
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tube = new THREE.Mesh(tubeGeo, mat);
  tube.userData.noCollider = true;
  tube.userData.noHighlight = true;
  g.add(tube);

  // Downward impact pointer cone at end of arc using setFromUnitVectors
  const tangent = new THREE.Vector3().subVectors(pts[segs], pts[segs - 1]).normalize();
  const qTip = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(radius * 3.0, 0.36, 8), mat);
  tip.position.copy(p1).addScaledVector(tangent, -0.10);
  tip.quaternion.copy(qTip);
  tip.userData.noCollider = true;
  tip.userData.noHighlight = true;
  g.add(tip);

  if (withTargetRing) {
    const ringGeo = new THREE.RingGeometry(0.55, 0.80, 24);
    ringGeo.rotateX(-Math.PI * 0.5);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: opacity * 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    ring.position.set(p1.x, 0.08, p1.z);
    ring.userData.noCollider = true;
    ring.userData.noHighlight = true;
    g.add(ring);
  }

  return g;
}

/**
 * High-contrast hollow glowing tile frame CanvasTexture for single-draw-call InstancedMesh grid highlights.
 * Crisp razor border + corner L-brackets + subtle tinted interior so basalt & lava textures shine through.
 */
export function createTileFrameTexture(THREE) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 256, 256);

  // Soft center glow wash
  g.fillStyle = "rgba(255, 255, 255, 0.22)";
  g.fillRect(16, 16, 224, 224);

  // Outer crisp glowing border
  g.strokeStyle = "rgba(255, 255, 255, 0.98)";
  g.lineWidth = 10;
  g.strokeRect(10, 10, 236, 236);

  // Inner fine pinstripe
  g.strokeStyle = "rgba(255, 255, 255, 0.55)";
  g.lineWidth = 3;
  g.strokeRect(24, 24, 208, 208);

  // Bold corner L-brackets
  g.strokeStyle = "#ffffff";
  g.lineWidth = 14;
  const L = 44;
  const corners = [
    [10, 10, 1, 1],
    [246, 10, -1, 1],
    [246, 246, -1, -1],
    [10, 246, 1, -1],
  ];
  for (const [x, y, dx, dy] of corners) {
    g.beginPath();
    g.moveTo(x, y + dy * L);
    g.lineTo(x, y);
    g.lineTo(x + dx * L, y);
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Merges all child Mesh geometries inside a local-space indicator group (intent telegraphs / knockback arrows)
 * into ONE single vertex-colored Mesh (collapsing 8-16 draw calls down to 1 single draw call!).
 */
export function bakeGroupToSingleMesh(THREE, sourceGroup, name, opacity = 0.94) {
  sourceGroup.updateMatrixWorld(true);
  const invRoot = sourceGroup.matrixWorld.clone().invert();
  const positions = [];
  const colors = [];
  const _v = new THREE.Vector3();
  const _m = new THREE.Matrix4();
  const _col = new THREE.Color();

  sourceGroup.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const posAttr = g.getAttribute("position");
    if (!posAttr) return;
    _m.multiplyMatrices(invRoot, o.matrixWorld);
    if (o.material && o.material.color) _col.copy(o.material.color);
    else _col.setRGB(1, 1, 1);
    const opScale = o.material && typeof o.material.opacity === "number" ? o.material.opacity : 1.0;
    const r = _col.r * opScale;
    const gr = _col.g * opScale;
    const b = _col.b * opScale;

    for (let i = 0; i < posAttr.count; i++) {
      _v.fromBufferAttribute(posAttr, i).applyMatrix4(_m);
      positions.push(_v.x, _v.y, _v.z);
      colors.push(r, gr, b);
    }
    if (g !== o.geometry) g.dispose();
  });

  if (positions.length === 0) return null;
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(merged, mat);
  mesh.name = name;
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;
  return mesh;
}

/**
 * Animated molten magma ambient under-glow halo beneath the floating basalt island.
 */
export function createLavaUnderGlow(THREE, ostMode = false) {
  const geo = new THREE.RingGeometry(3.2, 7.6, 40);
  geo.rotateX(-Math.PI * 0.5);
  const uniforms = {
    uTime: { value: 0 },
    uGain: { value: ostMode ? 0.45 : 0.34 },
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
        float band = smoothstep(3.2, 4.8, r) * (1.0 - smoothstep(5.6, 7.6, r));
        float wave = 0.60 + 0.40 * sin(a * 4.0 + uTime * 0.8 + r * 0.5);
        vec3 col = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.76, 0.22), 0.35 + 0.35 * sin(a * 3.0 - uTime * 0.5));
        float alpha = band * wave * uGain;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -2.35;
  mesh.name = "board-molten-halo";
  mesh.userData.noCollider = true;
  mesh.userData.noHighlight = true;
  return { mesh, uniforms };
}
