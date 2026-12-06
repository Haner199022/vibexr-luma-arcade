// Gilded Scales V2 Flagship (金秤密牌 V2 · 炼金小丑牌旗舰版)
// Pure Alchemical Balatro × Occult Clockwork Arbiter × Physical Balance Scales (vibeXR Rule 66a Flagship Spec)

export const WORLD_ID = "gilded-scales-xr";
export const WORLD_TITLE = "金秤密牌 V2 · GILDED SCALES";

// 1 Blender logical unit = 0.095 m (6.4 x 3.8 table -> 0.608 m x 0.361 m at 0.58 m comfortable XR reach!)
export const WORLD_SCALE = 0.095;
export const BOARD_PHYSICAL_W = 0.608;
export const BOARD_PHYSICAL_H = 0.361;

export const MAX_HAND_SIZE = 7;
export const BASE_HANDS_PER_ANTE = 3;
export const BASE_DISCARDS_PER_ANTE = 2;
export const MAX_RELIC_SLOTS = 4;

export const ASSET_MANIFEST = {
  alchemy_table: "./assets/glb/alchemy_table.glb",
  brass_scales: "./assets/glb/brass_scales.glb",
  arbiter_mask: "./assets/glb/arbiter_mask.glb",
  brazier_urn: "./assets/glb/brazier_urn.glb",
  alchemy_bell: "./assets/glb/alchemy_bell.glb",
  obsidian_target: "./assets/glb/obsidian_target.glb",
  gold_weight: "./assets/glb/gold_weight.glb",
  blood_amber: "./assets/glb/blood_amber.glb",
  curse_chain: "./assets/glb/curse_chain.glb",
  relic_hourglass: "./assets/glb/relic_hourglass.glb",
  relic_astrolabe: "./assets/glb/relic_astrolabe.glb",
  relic_flask: "./assets/glb/relic_flask.glb",
  relic_raven: "./assets/glb/relic_raven.glb",
  relic_prism: "./assets/glb/relic_prism.glb",
  relic_chalice: "./assets/glb/relic_chalice.glb",
};

// Exact glTF Y-up coordinates matching bake_assets_v2.py (Blender (X,Y,Z) -> glTF (X,Z,-Y))
export const LANE_XS = [-1.38, -0.46, 0.46, 1.38];
export const PLAY_ROW_Z = 0.34;
export const RELIC_XS = [-1.44, -0.48, 0.48, 1.44];
export const RELIC_Y = 0.32;
export const RELIC_Z = -1.38;

export const SCALES_POS = [-2.42, 0.06, -0.18];
export const MASK_POS = [0.0, 1.80, -2.25];
export const BRAZIER_POS = [2.44, 0.14, -1.04];
export const BLOOD_PACT_POS = [2.04, 0.06, -0.06];
export const BELL_POS = [2.52, 0.06, 0.96];

export const ALCHEMY_PALETTE = {
  vstSky: [0x07050a, 0x150a14, 0x040206],
  gold: 0xffd166,
  amber: 0xff9f1c,
  emerald: 0x24e59c,
  crimson: 0xff3b5c,
  violet: 0xc084fc,
  cyan: 0x3ce8ff,
  ivory: 0xfff3d6,
};

// 4 High-Contrast Alchemical Suits (Instant peripheral recognition in 52° VITURE OST!)
export const SUITS = {
  sulfur: {
    id: "sulfur",
    nameZh: "硫火",
    nameEn: "SULFUR",
    symbol: "🜂",
    accent: "#ff4d5a",
    hex: 0xff4d5a,
    foilHue: 0.01,
    bgTop: "#420e18",
  },
  mercury: {
    id: "mercury",
    nameZh: "水银",
    nameEn: "MERCURY",
    symbol: "☿",
    accent: "#3de0ff",
    hex: 0x3de0ff,
    foilHue: 0.54,
    bgTop: "#0e2b42",
  },
  salt: {
    id: "salt",
    nameZh: "盐玉",
    nameEn: "SALT",
    symbol: "🜔",
    accent: "#24e89b",
    hex: 0x24e89b,
    foilHue: 0.42,
    bgTop: "#0c3829",
  },
  aurum: {
    id: "aurum",
    nameZh: "真金",
    nameEn: "AURUM",
    symbol: "☉",
    accent: "#ffd24c",
    hex: 0xffd24c,
    foilHue: 0.12,
    bgTop: "#3d2c0b",
  },
};

export const SUIT_ORDER = ["sulfur", "mercury", "salt", "aurum"];
export const RANKS = [1, 2, 3, 4, 5, 6, 7];
export const RANK_ROMAN = { 1: "I", 2: "II", 3: "III", 4: "IV", 5: "V", 6: "VI", 7: "VII" };

// Card Alchemical Coatings (Enhancements forged in the Brazier Workshop or Boss Curses)
export const COATINGS = {
  none: { id: "none", nameZh: "原质", badge: "", bonusChips: 0, multX: 1.0, breakChance: 0, rimColor: "#f2c35c" },
  gilded: { id: "gilded", nameZh: "鎏金", badge: "✦+35", bonusChips: 35, multX: 1.0, breakChance: 0, rimColor: "#ffe474" },
  crimson: { id: "crimson", nameZh: "血晶", badge: "♦×1.5", bonusChips: 0, multX: 1.5, breakChance: 0, rimColor: "#ff486b" },
  glass: { id: "glass", nameZh: "脆璃", badge: "◈×2.2", bonusChips: 0, multX: 2.2, breakChance: 0.25, rimColor: "#8ef4ff" },
};

// 6 Distinct 3D Relic Statuettes (3D Jokers mounted on the raised back shelf!)
export const RELIC_DEFS = {
  hourglass: {
    id: "hourglass",
    glbKey: "relic_hourglass",
    nameZh: "炼金沙漏",
    nameEn: "MERCURY HOURGLASS",
    shortDesc: "每剩1弃牌 +3倍",
    detailZh: "每保留 1 次火盆弃牌机会，结算时基础倍率 +3",
    accent: "#3de8c4",
    hex: 0x3de8c4,
  },
  astrolabe: {
    id: "astrolabe",
    glbKey: "relic_astrolabe",
    nameZh: "太阳星盘",
    nameEn: "SOLAR ASTROLABE",
    shortDesc: "真金/硫火 ×1.35",
    detailZh: "打出的每张真金(☉)或硫火(🜂)牌触发 ×1.35 倍率",
    accent: "#ffd24c",
    hex: 0xffd24c,
  },
  flask: {
    id: "flask",
    glbKey: "relic_flask",
    nameZh: "水银烧瓶",
    nameEn: "MERCURY FLASK",
    shortDesc: "同辉/顺子 重触末牌",
    detailZh: "打出同辉/顺子/贤者之石时，额外重触发最右侧高阶牌 +45 分与镀膜",
    accent: "#3de0ff",
    hex: 0x3de0ff,
  },
  raven: {
    id: "raven",
    glbKey: "relic_raven",
    nameZh: "镀金鸦骨",
    nameEn: "GILDED RAVEN",
    shortDesc: "焚牌永久 +22分",
    detailZh: "本局每在幽火铜盆焚烧 1 张牌，永久叠加 +22 基础分",
    accent: "#d58aff",
    hex: 0xd58aff,
  },
  prism: {
    id: "prism",
    glbKey: "relic_prism",
    nameZh: "黑曜棱镜",
    nameEn: "OBSIDIAN PRISM",
    shortDesc: "≤3张入阵 ×2.4倍",
    detailZh: "单手仅打出 1–3 张牌时，直接触发 ×2.4 倍率（专克锁链 Boss！）",
    accent: "#c084fc",
    hex: 0xc084fc,
  },
  chalice: {
    id: "chalice",
    glbKey: "relic_chalice",
    nameZh: "猩红圣杯",
    nameEn: "CRIMSON CHALICE",
    shortDesc: "血珀/脆璃 ×2.0倍",
    detailZh: "触发血珀豪赌或打出脆璃/血晶镀膜牌时，额外叠加 ×2.0 倍率",
    accent: "#ff486b",
    hex: 0xff486b,
  },
};

export const ALL_RELIC_IDS = Object.keys(RELIC_DEFS);

// 3 Occult Boss Blinds + Seamless Endless Ante 4+ Scaling
export const ANTE_CONFIGS = [
  {
    ante: 1,
    id: "mute_scales",
    nameZh: "盲注 I · 缄默之秤",
    nameEn: "ANTE I · THE MUTE SCALES",
    targetScore: 350,
    lockedSlot: -1,
    greedRate: 0,
    glassCurse: false,
    curseDesc: "镇秤试炼：打倒黑曜大秤砣（目标 350 分）",
  },
  {
    ante: 2,
    id: "iron_shackle",
    nameZh: "盲注 II · 炼金枷锁",
    nameEn: "ANTE II · IRON SHACKLE",
    targetScore: 1200,
    lockedSlot: 3, // Physical curse_chain.glb locks Slot #4!
    greedRate: 0,
    glassCurse: false,
    curseDesc: "玄铁锁链物理锁死第4槽（限3张阵式 · 目标 1,200 分）",
  },
  {
    ante: 3,
    id: "greedy_sovereign",
    nameZh: "盲注 III · 贪婪大宗师",
    nameEn: "ANTE III · THE SOVEREIGN",
    targetScore: 3500,
    lockedSlot: -1,
    greedRate: 0.15, // Unbroken obsidian target grows +15% heavier after each non-lethal hand!
    glassCurse: true, // Curses 1 hand card into volatile Glass (x2.2) each turn!
    curseDesc: "未破标时黑曜秤砣增重+15%，并诅咒手牌化作脆璃(×2.2)！",
  },
];

export function getAnteConfig(anteNum) {
  if (anteNum <= ANTE_CONFIGS.length) {
    return ANTE_CONFIGS[anteNum - 1];
  }
  const extra = anteNum - ANTE_CONFIGS.length;
  const target = Math.round(3500 * Math.pow(2.25, extra) / 100) * 100;
  return {
    ante: anteNum,
    id: `endless_${anteNum}`,
    nameZh: `无尽升天 · ANTE ${anteNum}`,
    nameEn: `ENDLESS · ANTE ${anteNum}`,
    targetScore: target,
    lockedSlot: extra % 2 === 1 ? 3 : -1,
    greedRate: 0.12,
    glassCurse: true,
    curseDesc: `无尽深渊升天 · 目标 ${target.toLocaleString()} 分`,
  };
}
