// ASTROLABE ZERO — Core Mechanical Geometry, Optical Puzzle Math & VITURE OST Palette

export const WORLD_ID = "astrolabe-zero-xr";
export const WORLD_TITLE = "星仪密匣 · ASTROLABE ZERO";

// Physical scale: base outer diameter 3.92 logical units * 0.098 = ~0.384 m (0.38 m desktop/XR hero artifact!)
export const WORLD_SCALE = 0.098;
export const ARTIFACT_DIAMETER_M = 0.384;
export const ARTIFACT_HEIGHT_M = 0.24;

export const ASSET_MANIFEST = {
  astrolabe_base: "./assets/glb/astrolabe_base.glb",
  ring_outer: "./assets/glb/ring_outer.glb",
  ring_mid: "./assets/glb/ring_mid.glb",
  ring_inner: "./assets/glb/ring_inner.glb",
  star_core: "./assets/glb/star_core.glb",
  prism_crystal: "./assets/glb/prism_crystal.glb",
};

// Discrete horological ratchet steps (8 detents = 45° each)
export const STEP_COUNT = 8;
export const STEP_ANGLE = (Math.PI * 2) / STEP_COUNT;

// Exact Three.js Y-up logical coordinates matching Blender bake_assets.py
export const LASER_Y = 0.90;
export const PRISM_SOCKET_Y = 0.66;
export const CORE_BASE_Y = 0.90;
export const CORE_LIFT_Y = 1.34;
export const DRAWER_SLIDE_Z = 0.64;

export const EMITTER_POS = [0.0, LASER_Y, -1.46];
export const CORE_POS = [0.0, LASER_Y, 0.0];

// Act I: Three concentric brass gear rings (beacon sits at local -Z = 12 o'clock when step === 0)
export const RING_DEFS = [
  {
    id: 0,
    key: "outer",
    assetKey: "ring_outer",
    name: "Outer Ring",
    cnName: "外星环",
    initialStep: 5, // 3 steps (+45° each) to align to 0
    rIn: 1.10,
    rOut: 1.40,
    y: 0.475,
    beaconRadius: 1.21,
    beaconY: 0.59,
    colorHex: 0x26b7ff,
  },
  {
    id: 1,
    key: "mid",
    assetKey: "ring_mid",
    name: "Mid Ring",
    cnName: "中星环",
    initialStep: 6, // 2 steps to align to 0
    rIn: 0.80,
    rOut: 1.07,
    y: 0.505,
    beaconRadius: 0.905,
    beaconY: 0.625,
    colorHex: 0xffb338,
  },
  {
    id: 2,
    key: "inner",
    assetKey: "ring_inner",
    name: "Inner Ring",
    cnName: "内星环",
    initialStep: 7, // 1 step to align to 0
    rIn: 0.52,
    rOut: 0.77,
    y: 0.538,
    beaconRadius: 0.615,
    beaconY: 0.66,
    colorHex: 0x3ef0ff,
  },
];

// Act II: Three sapphire optical prisms (P1 deployed from secret drawer; P2 & P3 seated on base)
// Each prism's targetYaw points its local -Z (arrow & exit beam) directly to its next target.
function computeTargetYaw(fromXZ, toXZ) {
  const dx = toXZ[0] - fromXZ[0];
  const dz = toXZ[1] - fromXZ[1];
  return Math.atan2(-dx, -dz);
}

const P1_XZ = [1.55, 0.0];
const P2_XZ = [1.06, 1.14];
const P3_XZ = [-1.55, 0.0];
const CORE_XZ = [0.0, 0.0];

export const PRISM_DEFS = [
  {
    id: 0,
    label: "P1",
    name: "East Prism (Main)",
    socketPos: [P1_XZ[0], PRISM_SOCKET_Y, P1_XZ[1]],
    opticalPos: [P1_XZ[0], LASER_Y, P1_XZ[1]],
    targetPos: [P2_XZ[0], LASER_Y, P2_XZ[1]],
    targetYaw: computeTargetYaw(P1_XZ, P2_XZ),
    initialStep: 6, // 2 clicks (+45° each) to reach step 0 (aligned!)
    startsInDrawer: true,
  },
  {
    id: 1,
    label: "P2",
    name: "South-East Prism",
    socketPos: [P2_XZ[0], PRISM_SOCKET_Y, P2_XZ[1]],
    opticalPos: [P2_XZ[0], LASER_Y, P2_XZ[1]],
    targetPos: [P3_XZ[0], LASER_Y, P3_XZ[1]],
    targetYaw: computeTargetYaw(P2_XZ, P3_XZ),
    initialStep: 7, // 1 click to align!
    startsInDrawer: false,
  },
  {
    id: 2,
    label: "P3",
    name: "West Prism",
    socketPos: [P3_XZ[0], PRISM_SOCKET_Y, P3_XZ[1]],
    opticalPos: [P3_XZ[0], LASER_Y, P3_XZ[1]],
    targetPos: [CORE_XZ[0], LASER_Y, CORE_XZ[1]],
    targetYaw: computeTargetYaw(P3_XZ, CORE_XZ),
    initialStep: 6, // 2 clicks to align!
    startsInDrawer: false,
  },
];

// VITURE Luma Ultra Micro-OLED Optical Palette (high saturation, zero muddy black)
export const OST_PALETTE = {
  vstSky: ["#070e18", "#0d1b2c", "#050911"],
  goldBeam: 0xffd268,
  cyanBeam: 0x3cecff,
  sapphireRim: 0x38b6ff,
  brassRim: 0xffd778,
  holoGold: 0xffe08a,
  holoCyan: 0x4aeaff,
};
