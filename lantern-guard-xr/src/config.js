// Lantern Guard XR — Single Source of Truth (SSOT) Configuration
// Tuned for VITURE Luma Ultra (52° diagonal FOV, 1200p/120Hz, 1500 nits, 6DoF + hand tracking)

export const WORLD_ID = "lantern-guard-xr";
export const WORLD_TITLE = "云崖灯守 · XR";

// Logical board (~22 x 16) -> Physical miniature (0.54 m x 0.39 m), reachable by hand at ~0.78 m
export const WORLD_SCALE = 0.0245;
export const BOARD_PHYSICAL_W = 0.62;
export const BOARD_PHYSICAL_H = 0.36;

export const STARTING_GOLD = 240;
export const STARTING_LIVES = 15;
export const SKY_LANTERN_MAX_ENERGY = 100;
export const SKY_LANTERN_RADIUS = 4.6;
export const SKY_LANTERN_DAMAGE = 145;

// 8-point S-curve ancient stone road (exact match to Blender cloud_cliff_island.glb)
export const PATH_POINTS = [
  [-11.4, 0.02, 6.2],
  [-6.8, 0.02, 4.0],
  [-7.6, 0.02, -0.8],
  [-2.0, 0.02, -3.6],
  [1.6, 0.02, 1.8],
  [6.4, 0.02, 1.0],
  [4.8, 0.02, -3.2],
  [7.4, 0.02, -5.6],
];

// 10 verified non-overlapping octagonal stone plinths
export const PAD_COORDS = [
  { id: 0, x: -9.4, z: 2.2, label: "West Ridge" },
  { id: 1, x: -4.8, z: 5.5, label: "SW Bend" },
  { id: 2, x: -5.2, z: -4.5, label: "NW Ridge" },
  { id: 3, x: -1.7, z: 2.6, label: "Center Choke" },
  { id: 4, x: 1.4, z: 4.6, label: "South Terrace" },
  { id: 5, x: 0.6, z: -5.6, label: "North Pass" },
  { id: 6, x: 3.3, z: -0.8, label: "East Cross" },
  { id: 7, x: 5.6, z: 3.6, label: "SE Bluff" },
  { id: 8, x: 8.5, z: -1.1, label: "East Cliff" },
  { id: 9, x: 3.9, z: -5.8, label: "Sanctum Gate" },
];

export const CORE_POS = [7.4, 0.04, -5.6];
export const ENTRY_POS = [-11.4, 0.04, 6.2];

export const TOWER_DEFS = {
  arrow: {
    id: "arrow",
    name: "Lantern",
    cnName: "石灯箭塔",
    cost: 70,
    upgradeBase: 85,
    range: 6.4,
    fireRate: 1.65,
    damage: 26,
    slow: 0,
    splash: 0,
    muzzleY: 3.05,
    colorHex: 0xffb84d,
    rimHex: 0xffd27a,
    assetKey: "arrow_tower",
  },
  frost: {
    id: "frost",
    name: "Frost",
    cnName: "青玉寒霜",
    cost: 100,
    upgradeBase: 110,
    range: 6.0,
    fireRate: 1.05,
    damage: 19,
    slow: 0.48,
    slowDur: 2.6,
    splash: 0,
    muzzleY: 3.15,
    colorHex: 0x4df3ff,
    rimHex: 0x8ef8ff,
    assetKey: "frost_tower",
  },
  cannon: {
    id: "cannon",
    name: "Cannon",
    cnName: "鎏金重炮",
    cost: 140,
    upgradeBase: 145,
    range: 7.4,
    fireRate: 0.78,
    damage: 62,
    slow: 0,
    splash: 2.7,
    muzzleY: 2.55,
    colorHex: 0xff6b35,
    rimHex: 0xffbe66,
    assetKey: "cannon_tower",
  },
};

export const WAVES = [
  {
    tier: 1,
    name: "Wave 1 · Vanguard",
    cnName: "第一重 · 初阵侦察",
    count: 7,
    interval: 1.25,
    hp: 66,
    speed: 2.55,
    reward: 20,
    score: 35,
    scale: 0.96,
    boss: false,
  },
  {
    tier: 2,
    name: "Wave 2 · Swift Raid",
    cnName: "第二重 · 疾行突袭",
    count: 9,
    interval: 0.95,
    hp: 95,
    speed: 3.25,
    reward: 24,
    score: 45,
    scale: 0.92,
    boss: false,
  },
  {
    tier: 3,
    name: "Wave 3 · Iron Siege",
    cnName: "第三重 · 重甲攻城",
    count: 10,
    interval: 1.05,
    hp: 162,
    speed: 2.35,
    reward: 30,
    score: 60,
    scale: 1.22,
    boss: false,
  },
  {
    tier: 4,
    name: "Wave 4 · Dread Lord",
    cnName: "第四重 · 统领决战",
    count: 9,
    interval: 0.95,
    hp: 190,
    speed: 2.85,
    reward: 38,
    score: 85,
    scale: 1.12,
    boss: true,
    bossHp: 960,
    bossSpeed: 1.75,
    bossScale: 1.95,
    bossReward: 150,
    bossScore: 300,
  },
];

export const ASSET_MANIFEST = {
  cloud_cliff_island: "./assets/glb/cloud_cliff_island.glb",
  crystal_core: "./assets/glb/crystal_core.glb",
  arrow_tower: "./assets/glb/arrow_tower.glb",
  frost_tower: "./assets/glb/frost_tower.glb",
  cannon_tower: "./assets/glb/cannon_tower.glb",
  enemy_raider: "./assets/glb/enemy_raider.glb",
  sky_lantern: "./assets/glb/sky_lantern.glb",
};

export const OST_PALETTE = {
  vstSky: ["#07121b", "#183745", "#0b1922"],
  pathPrimary: 0x3be8d4,
  pathGold: 0xf4c25e,
  padIdle: 0xe6b44c,
  padSelected: 0x56f5ff,
  padError: 0xff3b54,
  lanternGold: 0xffcf56,
  enemyCrimson: 0xff2e4d,
};
