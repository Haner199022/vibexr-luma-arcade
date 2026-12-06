// ABYSSAL HELM XR — Cockpit Pressure Frame, 3 Articulated Physical Controls,
// Mini 3D Holographic Sonar Radar & Specimen Archive Hologram Pedestal

import { CREATURE_SPECS, INSTRUMENT_MOUNTS, OST_PALETTE, THROTTLE_NOTCHES } from "./config.js";
import { enhanceCockpitMaterial } from "./abyssal_shaders.js";

function styleModelMaterials(THREE, model, envMap, ostMode, alertTargets) {
  model.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const isBrass = o.name.toLowerCase().includes("brass") || o.name.toLowerCase().includes("outer");
    const u = enhanceCockpitMaterial(THREE, o.material, {
      rimColor: isBrass ? OST_PALETTE.brassRim : OST_PALETTE.tiRim,
      rimStrength: isBrass ? 0.34 : 0.40,
      rimPower: 2.6,
      ostMode,
      envMap,
    });
    if (u && alertTargets) alertTargets.push(u);
  });
}

/**
 * Builds the Miniature 3D Holographic Sonar Radar floating cleanly right above the Sonar Orb!
 * Single-Pass Shader Disc (concentric depth rings + azimuth crosshairs + rotating sweep = 1 Draw Call!)
 * plus 1 InstancedMesh for all 3 live 3D creature radar blips (total = 2 Draw Calls instead of 7!).
 */
function buildMiniHoloRadar(THREE, ostMode) {
  const radar = new THREE.Group();
  radar.name = "mini-holo-radar";
  radar.position.set(0.0, 0.118, 0.0);
  radar.userData.noCollider = true;
  radar.userData.noHighlight = true;

  const discUniforms = {
    uSweepAng: { value: 0.0 },
    uGain: { value: ostMode ? 1.15 : 0.85 },
  };
  const discGeo = new THREE.PlaneGeometry(0.132, 0.132);
  discGeo.rotateX(-Math.PI * 0.5);
  const discMat = new THREE.ShaderMaterial({
    uniforms: discUniforms,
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
      uniform float uSweepAng;
      uniform float uGain;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        float r1 = smoothstep(0.95, 0.985, r) * (1.0 - smoothstep(0.985, 1.0, r));
        float r2 = smoothstep(0.64, 0.67, r) * (1.0 - smoothstep(0.67, 0.70, r));
        float r3 = smoothstep(0.32, 0.35, r) * (1.0 - smoothstep(0.35, 0.38, r));
        float crossH = (1.0 - smoothstep(0.012, 0.025, abs(p.x))) * 0.25 + (1.0 - smoothstep(0.012, 0.025, abs(p.y))) * 0.25;
        float ang = atan(p.y, p.x);
        float dAng = mod(ang - uSweepAng + 6.2831853, 6.2831853);
        float sweep = smoothstep(1.15, 0.0, dAng) * 0.45 * smoothstep(0.05, 0.25, r);
        float alpha = (r1 * 0.85 + r2 * 0.65 + r3 * 0.55 + crossH + sweep) * uGain;
        if (alpha < 0.02) discard;
        vec3 col = mix(vec3(0.08, 0.92, 0.86), vec3(0.45, 1.0, 0.92), sweep + r1 * 0.4);
        gl_FragColor = vec4(col * alpha, clamp(alpha, 0.0, 0.85));
      }
    `,
  });
  const discMesh = new THREE.Mesh(discGeo, discMat);
  discMesh.userData.noCollider = true;
  discMesh.userData.noHighlight = true;
  radar.add(discMesh);

  // Single InstancedMesh for all 3 live 3D Creature Radar Blips (1 Draw Call!)
  const blipGeo = new THREE.OctahedronGeometry(0.0068, 0);
  const blipMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const blipInst = new THREE.InstancedMesh(blipGeo, blipMat, CREATURE_SPECS.length);
  blipInst.name = "radar-blips-instanced";
  blipInst.frustumCulled = false;
  blipInst.userData.noCollider = true;
  blipInst.userData.noHighlight = true;
  radar.add(blipInst);

  return { group: radar, discUniforms, blipInst };
}

/**
 * Builds the 3 glowing throttle notch bar indicators as 1 InstancedMesh (1 Draw Call!).
 */
function buildThrottleGaugeBars(THREE, ostMode) {
  const geo = new THREE.BoxGeometry(0.012, 0.007, 0.022);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: ostMode ? 0.95 : 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const inst = new THREE.InstancedMesh(geo, mat, 3);
  inst.name = "throttle-gauge-bars";
  inst.position.set(0.052, 0.036, 0.0);
  inst.frustumCulled = false;
  inst.userData.noCollider = true;
  inst.userData.noHighlight = true;
  return { inst };
}

export function createCockpitRig({ ctx, templates, envMap, ostMode, state, actions }) {
  const T = ctx.THREE;
  const rig = new T.Group();
  rig.name = "abyssal-cockpit-rig";

  const alertUniforms = [];

  // 1. Openwork Titanium & Aerospace Brass Spherical Pressure Frame (>82% Open Viewport!)
  const frame = templates.sub_cockpit_frame.clone(true);
  frame.name = "sub-cockpit-frame";
  frame.traverse((o) => {
    o.userData.noCollider = true;
    o.userData.noHighlight = true;
  });
  styleModelMaterials(T, frame, envMap, ostMode, alertUniforms);
  rig.add(frame);

  // Subtle translucent holographic depth/warning rim indicator at top arch center
  const thermalLampMat = new T.MeshBasicMaterial({
    color: 0x16f0d8,
    transparent: true,
    opacity: 0.9,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });
  const thermalLamp = new T.Mesh(new T.BoxGeometry(0.072, 0.008, 0.008), thermalLampMat);
  thermalLamp.name = "overhead-thermal-lamp";
  thermalLamp.position.set(0, 0.278, -0.478);
  thermalLamp.userData.noCollider = true;
  thermalLamp.userData.noHighlight = true;
  rig.add(thermalLamp);

  // ============================================================================
  // 2. INSTRUMENT 1 — LEFT AEROSPACE THRUST LEVER (`throttle_lever.glb`)
  //    Supports click (cycles 0 -> 4 -> 8 -> 0 kn) AND drag forward/back!
  // ============================================================================
  const throttleMount = new T.Group();
  throttleMount.name = "ctrl-throttle-mount";
  throttleMount.position.set(...INSTRUMENT_MOUNTS.throttle.pos);
  throttleMount.rotation.set(...INSTRUMENT_MOUNTS.throttle.rot);
  throttleMount.scale.setScalar(INSTRUMENT_MOUNTS.throttle.scale);
  rig.add(throttleMount);

  const throttleModel = templates.throttle_lever.clone(true);
  throttleModel.name = "throttle-lever-model";
  styleModelMaterials(T, throttleModel, envMap, ostMode, null);
  throttleMount.add(throttleModel);
  const leverArm = throttleModel.getObjectByName("lever_arm");

  const gauge = buildThrottleGaugeBars(T, ostMode);
  throttleMount.add(gauge.inst);

  // Generous invisible collider box around grip & quadrant for effortless poke/pinch/mouse click+drag
  const throttleHit = new T.Mesh(
    new T.BoxGeometry(0.115, 0.135, 0.140),
    new T.MeshBasicMaterial({ visible: false })
  );
  throttleHit.name = "ctrl-throttle-lever";
  throttleHit.position.set(0, 0.055, 0);
  throttleMount.add(throttleHit);

  let dragStartY = 0;
  let dragStartLevel = 0;
  let draggedSteps = 0;

  const throttleIt = ctx.add(throttleHit, {
    near: true,
    far: true,
    draggable: true,
    precise: true,
    highlight: false,
    constrain: ({ position, quaternion }) => {
      // Keep physical collider anchored to console while translating drag delta into throttle notches!
      position.copy(throttleHit.getWorldPosition(new T.Vector3()));
      quaternion.copy(throttleHit.getWorldQuaternion(new T.Quaternion()));
    },
  });
  throttleIt.on("tap", () => {
    actions.cycleThrottle();
  });
  throttleIt.on("dragstart", (e) => {
    dragStartY = e.point ? e.point.y : 0;
    dragStartLevel = state.throttleLevel;
    draggedSteps = 0;
  });
  throttleIt.on("drag", (e) => {
    if (!e.point) return;
    const dy = e.point.y - dragStartY;
    const deltaNotch = Math.round(dy / 0.032);
    const next = Math.max(0, Math.min(2, dragStartLevel + deltaNotch));
    if (next !== state.throttleLevel) {
      draggedSteps++;
      actions.setThrottle(next);
    }
  });
  throttleIt.on("dragend", () => {
    if (draggedSteps === 0) {
      actions.cycleThrottle();
    }
  });

  // ============================================================================
  // 3. INSTRUMENT 2 — CENTER ROTATING HOLOGRAPHIC SONAR ORB (`sonar_orb.glb`)
  //    Click or press Q to launch 3D spherical cyan-teal sonar pulse!
  // ============================================================================
  const sonarMount = new T.Group();
  sonarMount.name = "ctrl-sonar-mount";
  sonarMount.position.set(...INSTRUMENT_MOUNTS.sonar.pos);
  sonarMount.rotation.set(...INSTRUMENT_MOUNTS.sonar.rot);
  sonarMount.scale.setScalar(INSTRUMENT_MOUNTS.sonar.scale);
  rig.add(sonarMount);

  const sonarModel = templates.sonar_orb.clone(true);
  sonarModel.name = "sonar-orb-model";
  styleModelMaterials(T, sonarModel, envMap, ostMode, null);
  sonarMount.add(sonarModel);
  const gyroOuter = sonarModel.getObjectByName("gyro_outer");
  const gyroInner = sonarModel.getObjectByName("gyro_inner");

  const miniRadar = buildMiniHoloRadar(T, ostMode);
  sonarMount.add(miniRadar.group);

  const sonarHit = new T.Mesh(
    new T.SphereGeometry(0.068, 16, 12),
    new T.MeshBasicMaterial({ visible: false })
  );
  sonarHit.name = "ctrl-sonar-orb";
  sonarHit.position.set(0, 0.062, 0);
  sonarMount.add(sonarHit);

  const sonarIt = ctx.add(sonarHit, {
    near: true,
    far: true,
    precise: true,
    highlight: false,
  });
  sonarIt.on("tap", () => {
    actions.triggerSonar();
  });

  // ============================================================================
  // 4. INSTRUMENT 3 — RIGHT BIO-SCANNER TRIGGER GRIP (`scanner_handle.glb`)
  //    Click or press Space to fire cyan-gold spiral ecological scanner beam!
  // ============================================================================
  const scannerMount = new T.Group();
  scannerMount.name = "ctrl-scanner-mount";
  scannerMount.position.set(...INSTRUMENT_MOUNTS.scanner.pos);
  scannerMount.rotation.set(...INSTRUMENT_MOUNTS.scanner.rot);
  scannerMount.scale.setScalar(INSTRUMENT_MOUNTS.scanner.scale);
  rig.add(scannerMount);

  const scannerModel = templates.scanner_handle.clone(true);
  scannerModel.name = "scanner-handle-model";
  styleModelMaterials(T, scannerModel, envMap, ostMode, null);
  scannerMount.add(scannerModel);
  const emitterHead = scannerModel.getObjectByName("emitter_head");

  // Exact muzzle tip anchor in local space for scan beam origin
  const muzzleTip = new T.Object3D();
  muzzleTip.name = "scanner-muzzle-tip";
  muzzleTip.position.set(0, 0.072, -0.090);
  if (emitterHead) {
    emitterHead.add(muzzleTip);
  } else {
    scannerMount.add(muzzleTip);
  }

  const scannerHit = new T.Mesh(
    new T.BoxGeometry(0.110, 0.135, 0.145),
    new T.MeshBasicMaterial({ visible: false })
  );
  scannerHit.name = "ctrl-scanner-handle";
  scannerHit.position.set(0, 0.068, -0.015);
  scannerMount.add(scannerHit);

  const scannerIt = ctx.add(scannerHit, {
    near: true,
    far: true,
    precise: true,
    highlight: false,
  });
  scannerIt.on("tap", () => {
    actions.triggerScan();
  });
  scannerIt.on("press", () => {
    actions.setManualScanHeld(true);
  });
  scannerIt.on("release", () => {
    actions.setManualScanHeld(false);
  });

  // ============================================================================
  // 5. ABYSSAL ARCHIVE COMPLETE — MINIATURE HOLOGRAPHIC SPECIMEN DISPLAY
  //    Single-InstancedMesh holographic trophy prisms + celebratory label (only 2 Draw Calls!)
  // ============================================================================
  const archiveDisplay = new T.Group();
  archiveDisplay.name = "abyssal-archive-holo-display";
  archiveDisplay.position.set(0, 0.045, -0.56);
  archiveDisplay.visible = false;
  archiveDisplay.userData.noCollider = true;
  archiveDisplay.userData.noHighlight = true;
  rig.add(archiveDisplay);

  const archiveTitle = ctx.label("ABYSSAL ARCHIVE COMPLETE · 3/3 SPECIMENS", { height: 0.024, color: "#68ffe8" });
  archiveTitle.position.set(0, 0.072, 0);
  archiveTitle.userData.noCollider = true;
  archiveTitle.userData.noHighlight = true;
  archiveDisplay.add(archiveTitle);

  const holoMat = new T.MeshBasicMaterial({
    color: 0x3ef8ff,
    transparent: true,
    opacity: 0.80,
    wireframe: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });
  const miniSpecimens = new T.InstancedMesh(new T.OctahedronGeometry(0.026, 1), holoMat, 3);
  miniSpecimens.frustumCulled = false;
  miniSpecimens.userData.noCollider = true;
  miniSpecimens.userData.noHighlight = true;
  archiveDisplay.add(miniSpecimens);

  // Unified single-draw-call holographic console legend bar below the 3 physical instruments
  const legendCanvas = document.createElement("canvas");
  legendCanvas.width = 768;
  legendCanvas.height = 64;
  const lg = legendCanvas.getContext("2d");
  lg.clearRect(0, 0, 768, 64);
  lg.textAlign = "center";
  lg.textBaseline = "middle";
  lg.font = "700 24px system-ui, -apple-system, sans-serif";
  lg.fillStyle = "#9cf2ff";
  lg.fillText("THRUST [W/S]", 130, 32);
  lg.fillStyle = "#48ffe4";
  lg.fillText("SONAR [Q]", 384, 32);
  lg.fillStyle = "#ffd972";
  lg.fillText("SCAN [SPACE]", 638, 32);
  const legendTex = new T.CanvasTexture(legendCanvas);
  legendTex.colorSpace = T.SRGBColorSpace;
  const legendMesh = new T.Mesh(
    new T.PlaneGeometry(0.46, 0.036),
    new T.MeshBasicMaterial({ map: legendTex, transparent: true, depthWrite: false })
  );
  legendMesh.name = "console-holo-legend";
  // Positioned cleanly in front of the curved console bevel lip (curved arc wings extend forward to z ~ -0.37)
  legendMesh.position.set(0, -0.205, -0.358);
  legendMesh.rotation.x = -0.12;
  legendMesh.userData.noCollider = true;
  legendMesh.userData.noHighlight = true;
  rig.add(legendMesh);

  let smoothedLeverPitch = THROTTLE_NOTCHES[state.throttleLevel].leverPitch;
  const _tmpW = new T.Vector3();
  const _tmpL = new T.Vector3();
  const _fwdZ = new T.Vector3(0, 0, -1);
  const _im = new T.Matrix4();
  const _ip = new T.Vector3();
  const _iq = new T.Quaternion();
  const _is = new T.Vector3();
  const _ic = new T.Color();
  const _upY = new T.Vector3(0, 1, 0);

  function update(dt, t, creatureEntries) {
    // Smooth mechanical lever arm rotation around X axis
    const notch = THROTTLE_NOTCHES[state.throttleLevel] || THROTTLE_NOTCHES[0];
    smoothedLeverPitch += (notch.leverPitch - smoothedLeverPitch) * Math.min(1, dt * 10);
    if (leverArm) {
      leverArm.rotation.x = -smoothedLeverPitch;
    }

    // Light up throttle notch gauge bars (single InstancedMesh)
    for (let i = 0; i < 3; i++) {
      const lit = i <= state.throttleLevel;
      _ip.set(0, i * 0.012, (1 - i) * 0.024);
      _iq.identity();
      _is.set(lit ? 1.25 : 0.78, 1.0, 1.0);
      _im.compose(_ip, _iq, _is);
      gauge.inst.setMatrixAt(i, _im);
      _ic.setHex(THROTTLE_NOTCHES[i].color).multiplyScalar(lit ? 1.0 : 0.22);
      gauge.inst.setColorAt(i, _ic);
    }
    gauge.inst.instanceMatrix.needsUpdate = true;
    if (gauge.inst.instanceColor) gauge.inst.instanceColor.needsUpdate = true;

    // Rotate sonar orb dual gimbal rings (speeds up dramatically during active sonar pulse!)
    const spinMul = state.sonarWaveActive ? 4.8 : 1.0;
    if (gyroOuter) {
      gyroOuter.rotation.y += dt * 0.9 * spinMul;
      gyroOuter.rotation.x = Math.sin(t * 0.7) * 0.25;
    }
    if (gyroInner) {
      gyroInner.rotation.x -= dt * 1.45 * spinMul;
      gyroInner.rotation.z += dt * 0.8 * spinMul;
    }

    // Update mini 3D holographic radar sweep & creature position blips (single InstancedMesh!)
    miniRadar.discUniforms.uSweepAng.value = (t * (state.sonarWaveActive ? 5.2 : 1.8)) % (Math.PI * 2);
    if (creatureEntries) {
      creatureEntries.forEach((c, idx) => {
        const rx = T.MathUtils.clamp((c.group.position.x / 5.5) * 0.052, -0.056, 0.056);
        const rz = T.MathUtils.clamp(((c.group.position.z + 6.5) / 8.0) * 0.052, -0.056, 0.056);
        const ry = T.MathUtils.clamp(c.group.position.y * 0.008 + 0.012, 0.004, 0.028);
        const sp = state.specimens[c.spec.id];
        const pulse = sp.scanned ? 1.15 : sp.pinged ? 1.35 + 0.25 * Math.sin(t * 8) : 0.80;
        _ip.set(rx, ry, rz);
        _iq.setFromAxisAngle(_upY, t * 2.0 + idx);
        _is.setScalar(pulse);
        _im.compose(_ip, _iq, _is);
        miniRadar.blipInst.setMatrixAt(idx, _im);
        _ic.setHex(sp.scanned ? 0x52ffbe : c.spec.accentHex);
        miniRadar.blipInst.setColorAt(idx, _ic);
      });
      miniRadar.blipInst.instanceMatrix.needsUpdate = true;
      if (miniRadar.blipInst.instanceColor) miniRadar.blipInst.instanceColor.needsUpdate = true;
    }

    // Gently track scanner emitter head toward locked creature!
    if (emitterHead) {
      const locked = creatureEntries?.find((c) => c.spec.id === state.lockedCreatureId);
      if (locked) {
        locked.group.getWorldPosition(_tmpW);
        scannerMount.worldToLocal(_tmpL.copy(_tmpW));
        const aimDir = _tmpL.sub(emitterHead.position).normalize();
        const targetQ = new T.Quaternion().setFromUnitVectors(_fwdZ, aimDir);
        emitterHead.quaternion.slerp(targetQ, Math.min(1, dt * 8));
      } else {
        emitterHead.quaternion.slerp(new T.Quaternion(), Math.min(1, dt * 4));
      }
    }

    // Thermal warning visual pulse on cockpit titanium bevels & overhead beacon
    const warnPulse = state.thermalWarning ? (0.55 + 0.45 * Math.sin(t * 10.0)) * state.thermalIntensity : 0.0;
    for (const u of alertUniforms) {
      u.uAlertPulse.value = warnPulse;
    }
    if (state.thermalWarning) {
      thermalLampMat.color.setHex(0xff5a18);
      thermalLampMat.opacity = 0.55 + 0.45 * Math.sin(t * 12.0);
    } else if (state.expeditionComplete) {
      thermalLampMat.color.setHex(0x52ffbe);
      thermalLampMat.opacity = 0.95;
    } else {
      thermalLampMat.color.setHex(0x16f0d8);
      thermalLampMat.opacity = 0.82;
    }

    // Show & rotate miniature holographic specimen trophies when 3/3 scanned!
    archiveDisplay.visible = state.expeditionComplete;
    if (state.expeditionComplete) {
      const xs = [-0.11, 0.0, 0.11];
      for (let i = 0; i < 3; i++) {
        _ip.set(xs[i], 0.016 + Math.sin(t * 2.4 + i) * 0.008, 0);
        _iq.setFromAxisAngle(_upY, t * 1.2 + i * 1.4);
        _is.setScalar(1.0);
        _im.compose(_ip, _iq, _is);
        miniSpecimens.setMatrixAt(i, _im);
        _ic.setHex(CREATURE_SPECS[i].accentHex);
        miniSpecimens.setColorAt(i, _ic);
      }
      miniSpecimens.instanceMatrix.needsUpdate = true;
      if (miniSpecimens.instanceColor) miniSpecimens.instanceColor.needsUpdate = true;
    }
  }

  function getMuzzleWorldPosition(outVec) {
    muzzleTip.updateWorldMatrix(true, false);
    return muzzleTip.getWorldPosition(outVec);
  }

  function getSonarOrbWorldPosition(outVec) {
    sonarHit.updateWorldMatrix(true, false);
    return sonarHit.getWorldPosition(outVec);
  }

  return {
    rig,
    getMuzzleWorldPosition,
    getSonarOrbWorldPosition,
    update,
  };
}
