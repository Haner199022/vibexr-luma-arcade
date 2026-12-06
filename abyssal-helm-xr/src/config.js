// ABYSSAL HELM XR — Configuration, Asset Manifest, Creature Archive & VITURE OST Palette

export const WORLD_ID = "abyssal-helm-xr";
export const WORLD_TITLE = "深渊潜航 · ABYSSAL HELM";

export const ASSET_MANIFEST = {
  sub_cockpit_frame: "./assets/glb/sub_cockpit_frame.glb",
  throttle_lever: "./assets/glb/throttle_lever.glb",
  sonar_orb: "./assets/glb/sonar_orb.glb",
  scanner_handle: "./assets/glb/scanner_handle.glb",
  abyssal_vent_terrain: "./assets/glb/abyssal_vent_terrain.glb",
  abyssal_whale: "./assets/glb/abyssal_whale.glb",
  biolum_jelly: "./assets/glb/biolum_jelly.glb",
  crystal_manta: "./assets/glb/crystal_manta.glb",
};

// 3-Notch Zero-Motion-Sickness Thrust Profiles
export const THROTTLE_NOTCHES = [
  { level: 0, knots: 0, speedZ: 0.0, leverPitch: -0.44, label: "0 kn · HOVER", color: 0x3ec8e8 },
  { level: 1, knots: 4, speedZ: 1.65, leverPitch: 0.0, label: "4 kn · CRUISE", color: 0x2df2c8 },
  { level: 2, knots: 8, speedZ: 3.35, leverPitch: 0.44, label: "8 kn · SURGE", color: 0xff9436 },
];

export const CANYON_TILE_LEN = 24.0;
export const BASE_DEPTH_METERS = 3000;
export const MAX_SONAR_RANGE = 16.0;
export const SONAR_SPEED = 11.5; // m/s spherical expansion across 2–14 m canyon
export const SCAN_DURATION = 1.25; // crisp 1.25s lock-on to reach 100% ecological sample capture

// 3 Bioluminescent Abyssal Leviathans arranged in a non-overlapping golden-triangle corridor inside 35° cone!
export const CREATURE_SPECS = [
  {
    id: "jelly",
    assetKey: "biolum_jelly",
    nameZh: "星脉电光水母",
    nameEn: "Aurelia Astralis",
    code: "BIO-01",
    bioMode: "jelly",
    accentHex: 0xc83cff,
    accentCss: "#d778ff",
    rimHex: 0xc848ff,
    scale: 0.52,
    orbitCenter: { x: -1.18, y: 0.16, z: -4.6 },
    orbitAmp: { x: 0.34, y: 0.24, z: 0.38 },
    orbitFreq: { x: 0.26, y: 0.42, z: 0.22 },
    phase: 0.3,
    depthTag: "3,040m",
  },
  {
    id: "manta",
    assetKey: "crystal_manta",
    nameZh: "晶背深渊鳐",
    nameEn: "Mobula Crystallis",
    code: "BIO-02",
    bioMode: "manta",
    accentHex: 0x26e5ff,
    accentCss: "#55f0ff",
    rimHex: 0x7c4dff,
    scale: 0.58,
    orbitCenter: { x: 0.42, y: 1.12, z: -5.8 },
    orbitAmp: { x: 0.68, y: 0.22, z: 0.45 },
    orbitFreq: { x: 0.22, y: 0.35, z: 0.18 },
    phase: 1.85,
    depthTag: "3,120m",
  },
  {
    id: "whale",
    assetKey: "abyssal_whale",
    nameZh: "深海幽光巨鲲",
    nameEn: "Balaena Abyssalis",
    code: "BIO-03",
    bioMode: "whale",
    accentHex: 0x16dcff,
    accentCss: "#3ce9ff",
    rimHex: 0x18e0ff,
    scale: 0.78,
    orbitCenter: { x: -0.05, y: 0.42, z: -6.9 },
    orbitAmp: { x: 0.72, y: 0.24, z: 0.50 },
    orbitFreq: { x: 0.17, y: 0.26, z: 0.14 },
    phase: 3.1,
    depthTag: "3,260m",
  },
];

// Gentle Hydrothermal Plume Warning Zones inside canyon tile coordinates (local X, Z)
export const THERMAL_VENTS = [
  { id: "vent-L1", x: -3.2, z: 8.5, warnRadius: 2.6 },
  { id: "vent-R1", x: 3.1, z: 4.2, warnRadius: 2.6 },
  { id: "vent-L2", x: -2.9, z: -1.2, warnRadius: 2.6 },
  { id: "vent-R2", x: 3.3, z: -5.6, warnRadius: 2.6 },
];

// VITURE Luma Ultra Micro-OLED Additive OST Palette (high saturation, zero muddy dark fills)
export const OST_PALETTE = {
  vstSky: ["#020b16", "#05192b", "#020912"],
  sonarCyan: 0x14f2d8,
  scanGold: 0xffc857,
  ventAmber: 0xff6b1a,
  bioViolet: 0xc642ff,
  tiRim: 0x72e6ff,
  brassRim: 0xffca6b,
};

// Cockpit Physical Instrument Mount Coordinates (relative to cockpitRig origin at pilot eye!)
// Forward is -Z (~0.48 m), matching Blender export (+Y -> -Z).
export const INSTRUMENT_MOUNTS = {
  throttle: { pos: [-0.19, -0.156, -0.456], rot: [0.21, -0.28, 0], scale: 0.90 },
  sonar: { pos: [0.0, -0.154, -0.490], rot: [0.21, 0.0, 0], scale: 0.94 },
  scanner: { pos: [0.19, -0.156, -0.456], rot: [0.18, 0.14, 0], scale: 0.90 },
};
