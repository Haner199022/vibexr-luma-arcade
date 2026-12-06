// Kintsugi Tactics XR (金缮棋阵) — Core Configuration, 6x6 Board Topology & Deterministic 3-Turn Campaign

export const WORLD_ID = "kintsugi-tactics-xr";
export const WORLD_TITLE = "金缮棋阵 · KINTSUGI TACTICS";

export const GRID_SIZE = 6;
export const TILE_STEP = 2.0;

// Physical diorama scale: 13.2 logical units * 0.032 = 0.4224 m (perfect 0.42m x 0.42m for VITURE Luma Ultra 52 deg FOV)
export const WORLD_SCALE = 0.032;
export const BOARD_PHYSICAL_W = 0.43;
export const BOARD_PHYSICAL_H = 0.43;
export const BOARD_TILT_RAD = (22 * Math.PI) / 180; // 22-degree ergonomic presentation tilt

export const MAX_TURNS = 3;
export const STARTING_GRID_HP = 3;

export const ASSET_MANIFEST = {
  tactics_board: "./assets/glb/tactics_board.glb",
  kintsugi_warden: "./assets/glb/kintsugi_warden.glb",
  kintsugi_archer: "./assets/glb/kintsugi_archer.glb",
  kintsugi_pulse: "./assets/glb/kintsugi_pulse.glb",
  obsidian_beetle: "./assets/glb/obsidian_beetle.glb",
  obsidian_artillery: "./assets/glb/obsidian_artillery.glb",
  energy_spire: "./assets/glb/energy_spire.glb",
};

// Must match scripts/build_kintsugi_assets.py 100% identically!
export const LAVA_TILES = [
  [2, 1],
  [4, 2],
  [1, 3],
  [3, 4],
];

export const MOUNTAIN_TILES = [
  [0, 1],
  [5, 2],
  [2, 4],
];

// 3 Gold-Glazed Energy Spires (Grid Life = 3)
export const SPIRE_COORDS = [
  { id: "spire-a", col: 1, row: 5, label: "West Spire" },
  { id: "spire-b", col: 4, row: 5, label: "East Spire" },
  { id: "spire-c", col: 3, row: 2, label: "Vanguard Spire" },
];

export const LAVA_SET = new Set(LAVA_TILES.map(([c, r]) => `${c},${r}`));
export const MOUNTAIN_SET = new Set(MOUNTAIN_TILES.map(([c, r]) => `${c},${r}`));

export function tileKey(col, row) {
  return `${col},${row}`;
}

export function inBounds(col, row) {
  return col >= 0 && col < GRID_SIZE && row >= 0 && row < GRID_SIZE;
}

export function isLava(col, row) {
  return LAVA_SET.has(tileKey(col, row));
}

export function isMountain(col, row) {
  return MOUNTAIN_SET.has(tileKey(col, row));
}

/** Logical board coordinates (matches glTF export_yup=True from Blender) */
export function gridToLocal(col, row) {
  return {
    x: (col - 2.5) * TILE_STEP,
    z: (row - 2.5) * TILE_STEP,
  };
}

// 3 Collector Kintsugi Porcelain Player Units
export const PLAYER_UNIT_DEFS = {
  warden: {
    id: "warden",
    hotkey: "1",
    modelKey: "kintsugi_warden",
    name: "Warden · 重盾骑",
    shortName: "Warden",
    maxHp: 4,
    moveRange: 3,
    start: [4, 0],
    skillName: "Shield Ram",
    skillDesc: "Melee 2 DMG + Push 1 tile (Lava = Instant Kill)",
    damage: 2,
    rangeType: "melee", // 4 orthogonal neighbors
  },
  archer: {
    id: "archer",
    hotkey: "2",
    modelKey: "kintsugi_archer",
    name: "Archer · 光矢弩",
    shortName: "Archer",
    maxHp: 3,
    moveRange: 3,
    start: [0, 0],
    skillName: "Gold Piercer",
    skillDesc: "Line Laser 1 DMG + Push 1 tile along beam",
    damage: 1,
    rangeType: "line", // straight orthogonal ray until first unit/mountain
  },
  pulse: {
    id: "pulse",
    hotkey: "3",
    modelKey: "kintsugi_pulse",
    name: "Pulse · 震荡僧",
    shortName: "Pulse",
    maxHp: 3,
    moveRange: 3,
    start: [3, 3],
    skillName: "Gravity Bell",
    skillDesc: "Range 2 shockwave: 1 DMG center + Push all 4 neighbors outward",
    damage: 1,
    rangeType: "pulse", // Manhattan distance 1..2 (can lob over cover)
  },
};

export const ENEMY_UNIT_DEFS = {
  beetle: {
    modelKey: "obsidian_beetle",
    name: "Obsidian Beetle",
    maxHp: 3,
    damage: 1,
    attackKind: "melee",
    scoreKill: 200,
  },
  artillery: {
    modelKey: "obsidian_artillery",
    name: "Obsidian Artillery",
    maxHp: 2,
    damage: 1,
    attackKind: "artillery",
    scoreKill: 220,
  },
};

// Deterministic 3-Wave Tactical Campaign (Zero RNG! Hand-tuned Turn 1 signature lava-kill puzzle!)
export const INITIAL_ENEMIES = [
  // Threatening Vanguard Spire (3,2) right next to Lava Chasm (2,1) -> Warden moves (4,0)->(4,1) & punches it straight into Lava!
  {
    id: "e1",
    type: "beetle",
    col: 3,
    row: 1,
    hp: 3,
    intent: { kind: "melee", dx: 0, dz: 1, dmg: 1 }, // aims at Vanguard Spire (3,2)
  },
  // Threatening West Spire (1,5) with red parabolic mortar arc -> Archer can push it sideways so mortar misses into empty tile!
  {
    id: "e2",
    type: "artillery",
    col: 1,
    row: 0,
    hp: 2,
    intent: { kind: "artillery", dx: 0, dz: 5, dmg: 1 }, // aims at West Spire (1,5)
  },
  // Flanking Vanguard Spire (3,2) from West -> Pulse Monk can push it away or north into (2,1) Lava!
  {
    id: "e3",
    type: "beetle",
    col: 2,
    row: 2,
    hp: 3,
    intent: { kind: "melee", dx: 1, dz: 0, dmg: 1 }, // aims at Vanguard Spire (3,2)
  },
];

export const TURN_REINFORCEMENTS = {
  2: [
    { id: "e4", type: "beetle", preferredSpawns: [[5, 0], [5, 1], [4, 0], [3, 0]], hp: 3 },
    { id: "e5", type: "artillery", preferredSpawns: [[0, 0], [2, 0], [0, 2], [1, 0]], hp: 2 },
  ],
  3: [
    { id: "e6", type: "beetle", preferredSpawns: [[3, 0], [4, 0], [5, 1], [2, 0]], hp: 4 },
    { id: "e7", type: "artillery", preferredSpawns: [[1, 0], [0, 0], [5, 0], [0, 2]], hp: 2 },
  ],
};

// Sony Micro-OLED Optical See-Through (OST) Calibrated Palette
export const OST_PALETTE = {
  vstSky: [0x090d16, 0x121926, 0x070a10], // Deep museum obsidian slate backdrop (hidden on OST)
  moveTile: 0x4df5d8,     // Soft cyan-gold reachable move highlight
  attackTile: 0xffb32c,   // Rich amber-gold valid attack target highlight
  selectedTile: 0xffe484, // Warm 24K gold active unit aura
  knockbackGold: 0xffd84d,// 3D push chain preview arrow
  lavaKillWarn: 0xff5a1f, // Molten instant-kill impact warning
  bumpWarn: 0xffdf68,     // Collision +1 damage highlight
  enemyThreat: 0xff3648,  // Crisp optical crimson telegraph beam/arc
  porcelainRim: 0xffe6a8, // Subtle warm gold-ivory Fresnel edge
  obsidianRim: 0xff6240,  // Molten crimson rim so black obsidian silhouettes pop on OST
  spireRim: 0xffdf7a,     // Radiant golden spire edge
};
