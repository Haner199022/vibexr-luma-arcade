// PIGMENT. 琉璃弹珠 XR — Shared Physical Geometry & Aesthetic Constants
// Strictly 1:1 synchronized with scripts/bake_assets.py (1 logical unit = 0.1 m; TABLE_SCALE = 0.1)

export const WORLD_ID = "pigment-pinball-xr";
export const WORLD_TITLE = "PIGMENT. 琉璃弹珠 XR";

// Physical dimensions tuned for VITURE Luma Ultra 52° FOV at 0.64m viewing distance
export const TABLE_SCALE = 0.1;         // 4.4 x 5.8 logical -> 0.44 m x 0.58 m physical
export const TABLE_PHYSICAL_W = 0.44;
export const TABLE_PHYSICAL_H = 0.58;
export const TABLE_TILT_RAD = (20 * Math.PI) / 180; // 20° golden ergonomic pitch toward player
export const VIEW_DISTANCE_M = 0.64;

export const STARTING_BALLS = 3;
export const INK_FEVER_MAX = 100;
export const INK_FEVER_DURATION = 16.0;
export const SUBSTEPS = 8;

export const ASSET_MANIFEST = {
  pinball_cabinet: "./assets/glb/pinball_cabinet.glb",
  flipper_blade: "./assets/glb/flipper_blade.glb",
  crystal_bumper: "./assets/glb/crystal_bumper.glb",
  chime_target: "./assets/glb/chime_target.glb",
  plunger_rod: "./assets/glb/plunger_rod.glb",
  jade_marble: "./assets/glb/jade_marble.glb",
};

// =============================================================================
// 1:1 Playfield Geometry Constants (XZ Plane, +X right, -Z top dome, +Z drain)
// =============================================================================
export const BALL_R = 0.115;
export const LEFT_X = -1.92;
export const RIGHT_X = 1.50;
export const DIVIDER_X = 1.54;
export const OUTER_RIGHT_X = 1.92;
export const SHOOTER_X = 1.75;
export const SHOOTER_REST_Z = 2.16;
export const PLUNGER_BASE_Z = 2.30;

export const TOP_ARC_CX = 0.0;
export const TOP_ARC_CZ = -0.78;
export const TOP_ARC_R = 1.92;

export const CENTER_X = (LEFT_X + RIGHT_X) * 0.5; // -0.21
export const SLOPE_ANGLE = 0.46;                  // 26.36° golden anti-stuck funnel slope
export const ARC_R = 0.84;
export const PIVOT_DX = 0.85;
export const PIVOT_LX = CENTER_X - PIVOT_DX;      // -1.06
export const PIVOT_RX = CENTER_X + PIVOT_DX;      // +0.64
export const PIVOT_Z = 1.98;
export const FLIPPER_LEN = 0.67;
export const R_START = 0.082;
export const R_END = 0.052;
export const DRAIN_HALF_W = 0.27;

// Exact 0.00-step tangent arc derivation matching scripts/bake_assets.py
export const TOP_LX = PIVOT_LX + Math.sin(SLOPE_ANGLE) * R_START;
export const TOP_LZ = PIVOT_Z - Math.cos(SLOPE_ANGLE) * R_START;
export const TOP_RX = CENTER_X * 2.0 - TOP_LX;
export const CX_L = LEFT_X + ARC_R;               // -1.08
export const CX_R = RIGHT_X - ARC_R;              // +0.66
export const ACUT_L = Math.PI * 0.5 + SLOPE_ANGLE;
export const ACUT_R = Math.PI * 0.5 - SLOPE_ANGLE;
export const LTAN_X = CX_L + Math.cos(ACUT_L) * ARC_R;
export const LTAN_Z = TOP_LZ - (TOP_LX - LTAN_X) * Math.tan(SLOPE_ANGLE);
export const ARC_Z = LTAN_Z - Math.sin(ACUT_L) * ARC_R;

export const DRAIN_L = CENTER_X - DRAIN_HALF_W;
export const DRAIN_R = CENTER_X + DRAIN_HALF_W;
export const UNDER_DROP = (R_START * 2.05) / Math.cos(SLOPE_ANGLE);
export const DRAIN_Z = TOP_LZ + (TOP_RX - DRAIN_R) * Math.tan(SLOPE_ANGLE) + UNDER_DROP * 0.72;
export const DRAIN_TRIGGER_Z = 2.58;

// =============================================================================
// Oriental Luminous Pigment Palette (OST Additive-Safe High Saturation)
// =============================================================================
export const PIGMENT_PALETTE = {
  jade:      { hex: 0x1ee3c2, css: "#1ee3c2", name: "青绿" },
  vermilion: { hex: 0xff4d5a, css: "#ff4d5a", name: "朱砂" },
  gamboge:   { hex: 0xffb833, css: "#ffb833", name: "藤黄" },
  indigo:    { hex: 0x3da2ff, css: "#3da2ff", name: "靛青" },
  amethyst:  { hex: 0xc06cff, css: "#c06cff", name: "紫琉璃" },
};

export const OST_PALETTE = {
  // Subtle deep indigo-ink gradient for desktop/VST backdrop (hidden automatically in OST mode!)
  vstSky: ["#0a1219", "#13222d", "#070c11"],
  bronzeRim: 0xffd27a,
  jadeRim: 0x34f0d0,
  feverGold: 0xffc845,
};

// 3 Sculpted Octahedral Crystal Bumpers (triangular resonance array)
export const BUMPER_DEFS = [
  { id: 0, x: -0.74, z: -0.78, r: 0.28, bounce: 1.24, pigment: PIGMENT_PALETTE.jade,      noteIdx: 0, label: "青绿柱" },
  { id: 1, x:  0.32, z: -0.78, r: 0.28, bounce: 1.24, pigment: PIGMENT_PALETTE.vermilion, noteIdx: 3, label: "朱砂柱" },
  { id: 2, x: -0.21, z: -0.04, r: 0.28, bounce: 1.22, pigment: PIGMENT_PALETTE.gamboge,   noteIdx: 2, label: "藤黄柱" },
];

// 5 Pentatonic Glazed Chime Targets (宫 商 角 徵 羽) arranged along upper gallery arch
const CHIME_SPEC = [
  { deg: -152, tone: "宫", pigment: PIGMENT_PALETTE.jade,      noteIdx: 0 },
  { deg: -124, tone: "商", pigment: PIGMENT_PALETTE.indigo,    noteIdx: 1 },
  { deg:  -94, tone: "角", pigment: PIGMENT_PALETTE.gamboge,   noteIdx: 2 },
  { deg:  -64, tone: "徵", pigment: PIGMENT_PALETTE.vermilion, noteIdx: 3 },
  { deg:  -36, tone: "羽", pigment: PIGMENT_PALETTE.amethyst,  noteIdx: 4 },
];

export const CHIME_DEFS = CHIME_SPEC.map((c, idx) => {
  const rad = (c.deg * Math.PI) / 180;
  const x = CENTER_X + Math.cos(rad) * 1.44;
  const z = TOP_ARC_CZ + Math.sin(rad) * 1.44;
  // Local +Z faces inward toward (CENTER_X, TOP_ARC_CZ)
  const yaw = Math.atan2(CENTER_X - x, TOP_ARC_CZ - z);
  return {
    id: idx,
    x,
    z,
    r: 0.165,
    yaw,
    tone: c.tone,
    pigment: c.pigment,
    noteIdx: c.noteIdx,
  };
});
