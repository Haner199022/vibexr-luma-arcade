// AEGIS PULSE XR — Core Configuration & Balance (Tuned for VITURE Luma Ultra 52° FOV + OST Optics)

export const WORLD_ID = "aegis-pulse-xr";
export const WORLD_TITLE = "光矢回响 · AEGIS PULSE";

export const ASSET_MANIFEST = {
  aegis_shield: "./assets/glb/aegis_shield.glb",
  arena_gate: "./assets/glb/arena_gate.glb",
  drone_striker: "./assets/glb/drone_striker.glb",
  drone_sniper: "./assets/glb/drone_sniper.glb",
  boss_seraph: "./assets/glb/boss_seraph.glb",
};

// Frontal 35-degree combat corridor geometry (all relative to arenaRoot centered on viewer eye)
export const SHIELD_Z = -0.48; // 0.48 m in front of player eyes
export const SHIELD_LIMIT_X = 0.24;
export const SHIELD_LIMIT_Y = 0.14;
export const SHIELD_MODEL_SCALE = 0.165; // Sleek tactical hex arm-shield (~0.086 m radius, razor-clear enemy visibility!)

export const PARRY_RADIUS = 0.175; // Generous kinetic parry capture radius
export const PERFECT_PARRY_RADIUS = 0.205; // Active swing expands capture slightly
export const PERFECT_SPEED_THRESHOLD = 0.52; // m/s shield sweep velocity for Perfect Parry

export const GATE_NEAR_Z = -2.25;
export const GATE_FAR_Z = -4.65;

// Superhot-inspired dynamic Bullet-Time engine
export const TIME_MIN = 0.22; // Still / micro-movement slow-mo
export const TIME_MAX = 1.00; // Full speed on swift shield movement
export const HIT_STOP_SEC = 0.06; // 60 ms crisp parry hit-stop

export const PLAYER_MAX_HP = 5;
export const NOVA_MAX_CHARGE = 3; // 3 parries fill AEGIS NOVA pulse ultimate

export const OST_PALETTE = {
  // Deep aerospace cyber-obsidian sky on VST/Desktop (disabled on OST additive optics!)
  vstSky: [0x040914, 0x0a1728, 0x04070e],
  cyan: 0x1eeaff,
  gold: 0xffc847,
  molten: 0xff5a1f,
  crimson: 0xff2848,
  violet: 0xc23bff,
  parryGold: 0xffe47a,
  parryCyan: 0x3ef8ff,
};

export const ENEMY_DEFS = {
  striker: {
    key: "striker",
    label: "突击菱核机",
    asset: "drone_striker",
    scale: 0.34,
    hp: 1,
    hitRadius: 0.36,
    fireInterval: 1.85,
    chargeDur: 0.42,
    boltSpeed: 2.55,
    boltColor: OST_PALETTE.molten,
    score: 180,
  },
  sniper: {
    key: "sniper",
    label: "狙击环翼机",
    asset: "drone_sniper",
    scale: 0.35,
    hp: 1,
    hitRadius: 0.38,
    fireInterval: 3.10,
    chargeDur: 0.95,
    boltSpeed: 3.15,
    boltColor: OST_PALETTE.violet,
    score: 280,
  },
  boss: {
    key: "boss",
    label: "终焉炽天使",
    asset: "boss_seraph",
    scale: 0.44,
    hp: 3, // 3 destructible armor plates -> core shatter!
    hitRadius: 0.62,
    fireInterval: 2.75,
    chargeDur: 0.85,
    boltSpeed: 2.55,
    boltColor: OST_PALETTE.crimson,
    score: 1200,
    volleyCount: 3,
  },
};

// All enemy hover anchors sit strictly inside the frontal ±16° cone (<35° full cone — zero head-turning!)
export const WAVES = [
  {
    name: "Wave 1 · 突击侦察阵",
    units: [
      { type: "striker", x: 0.00, y: 0.04, z: -2.85, swayX: 0.14, swayY: 0.05, initDelay: 0.28 },
      { type: "striker", x: -0.58, y: 0.14, z: -3.35, swayX: 0.12, swayY: 0.06, initDelay: 0.85 },
      { type: "striker", x: 0.58, y: -0.06, z: -3.25, swayX: 0.12, swayY: 0.06, initDelay: 1.45 },
    ],
  },
  {
    name: "Wave 2 · 环翼狙击阵",
    units: [
      { type: "striker", x: -0.52, y: -0.08, z: -2.95, swayX: 0.16, swayY: 0.05, initDelay: 0.65 },
      { type: "striker", x: 0.52, y: -0.08, z: -2.95, swayX: 0.16, swayY: 0.05, initDelay: 1.55 },
      { type: "sniper", x: -0.68, y: 0.24, z: -4.05, swayX: 0.10, swayY: 0.04, initDelay: 1.15 },
      { type: "sniper", x: 0.68, y: 0.24, z: -4.05, swayX: 0.10, swayY: 0.04, initDelay: 2.30 },
    ],
  },
  {
    name: "Wave 3 · 终焉炽天使",
    units: [
      { type: "boss", x: 0.00, y: 0.14, z: -3.80, swayX: 0.24, swayY: 0.07, initDelay: 0.70 },
      { type: "striker", x: -0.72, y: -0.10, z: -3.15, swayX: 0.12, swayY: 0.05, initDelay: 1.65 },
      { type: "striker", x: 0.72, y: -0.10, z: -3.15, swayX: 0.12, swayY: 0.05, initDelay: 2.45 },
    ],
  },
];
