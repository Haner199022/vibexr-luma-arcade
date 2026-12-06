// Gilded Scales XR (金秤密牌) — Core Configuration, Alchemy Card Catalog & 3-Master Roguelike Progression

export const WORLD_ID = "gilded-scales-xr";
export const WORLD_TITLE = "金秤密牌 · GILDED SCALES";

// 1 Blender logical unit = 0.10 m (table 5.8 x 3.4 -> 0.58 m x 0.34 m at 0.56 m reach!)
export const WORLD_SCALE = 0.10;
export const BOARD_PHYSICAL_W = 0.58;
export const BOARD_PHYSICAL_H = 0.34;

export const SCALE_WIN_THRESHOLD = 5; // +5 gold weights on enemy pan wins; -5 on player pan loses
export const BASE_MAX_AETHER = 3;
export const MAX_HAND_SIZE = 5;

export const ASSET_MANIFEST = {
  alchemy_table: "./assets/glb/alchemy_table.glb",
  brass_scales: "./assets/glb/brass_scales.glb",
  alchemy_bell: "./assets/glb/alchemy_bell.glb",
  gold_weight: "./assets/glb/gold_weight.glb",
  token_golem: "./assets/glb/token_golem.glb",
  token_enemy: "./assets/glb/token_enemy.glb",
};

// Exact logical coordinates matching alchemy_table.glb (glTF Y-up: Blender Y -> -Z)
export const LANE_XS = [-1.35, -0.45, 0.45, 1.35];
export const PLAYER_ROW_Z = 0.62;
export const ENEMY_ROW_Z = -0.68;
export const SCALES_POS = [-2.22, 0.04, -0.12];
export const BELL_POS = [2.22, 0.04, 0.26];

// OST-calibrated Baroque dark-gold & emerald/burgundy palette
export const ALCHEMY_PALETTE = {
  vstSky: [0x09060b, 0x160b14, 0x050307],
  gold: 0xffd166,
  amber: 0xff9f1c,
  emerald: 0x24e59c,
  crimson: 0xff3b5c,
  violet: 0xc084fc,
  ivory: 0xfff3d6,
  slotIdle: 0x24e59c,
  slotSelected: 0xffd166,
  slotOccupied: 0xffa62b,
};

// 8 Signature Alchemy Cards (+ Reward Upgraded Foil Editions)
// Designed for zero small-text eye fatigue: huge bold symbol + clear big stat badge!
export const CARD_DEFS = {
  iron_golem: {
    id: "iron_golem",
    nameZh: "赤铁傀儡",
    nameEn: "IRON GOLEM",
    cost: 1,
    atk: 3,
    kind: "strike",
    badge: "⚔ 3",
    tagZh: "锻铁猛击",
    sigil: "golem",
    accent: "#e88b3c",
    foilHue: 0.08,
    tokenScale: 0.92,
    tokenTint: 0xffbe6b,
  },
  quicksilver: {
    id: "quicksilver",
    nameZh: "液金倍增",
    nameEn: "QUICKSILVER",
    cost: 1,
    atk: 1,
    kind: "adjacent_x2",
    badge: "⇄ ×2",
    tagZh: "邻格攻×2",
    sigil: "mercury",
    accent: "#3de8c4",
    foilHue: 0.46,
    tokenScale: 0.78,
    tokenTint: 0x52ffe0,
  },
  astral_prism: {
    id: "astral_prism",
    nameZh: "星象棱镜",
    nameEn: "ASTRAL PRISM",
    cost: 1,
    atk: 0,
    kind: "global_x2",
    badge: "✦ ×2",
    tagZh: "全桌倍率×2",
    sigil: "prism",
    accent: "#c084fc",
    foilHue: 0.76,
    tokenScale: 0.82,
    tokenTint: 0xd8a8ff,
  },
  molten_sigil: {
    id: "molten_sigil",
    nameZh: "熔火印记",
    nameEn: "MOLTEN SIGIL",
    cost: 1,
    atk: 2,
    directWeights: 2,
    kind: "direct",
    badge: "⚖ +2",
    tagZh: "直击+2砝码",
    sigil: "flame",
    accent: "#ff5c47",
    foilHue: 0.02,
    tokenScale: 0.84,
    tokenTint: 0xff6b4a,
  },
  jade_aegis: {
    id: "jade_aegis",
    nameZh: "翡翠护盾",
    nameEn: "JADE AEGIS",
    cost: 1,
    atk: 2,
    kind: "shield",
    badge: "🛡 抵伤",
    tagZh: "抵消本列敌伤",
    sigil: "shield",
    accent: "#24e59c",
    foilHue: 0.40,
    tokenScale: 0.86,
    tokenTint: 0x39ffad,
  },
  alchemical_surge: {
    id: "alchemical_surge",
    nameZh: "炼金狂潮",
    nameEn: "AETHER SURGE",
    cost: 0,
    atk: 1,
    drawCount: 2,
    gainAether: 1,
    kind: "surge",
    badge: "⚡ 抽2",
    tagZh: "抽2牌+1以太",
    sigil: "surge",
    accent: "#5ce1ff",
    foilHue: 0.54,
    tokenScale: 0.72,
    tokenTint: 0x6be8ff,
  },
  gilded_colossus: {
    id: "gilded_colossus",
    nameZh: "黄金巨像",
    nameEn: "GOLD COLOSSUS",
    cost: 2,
    atk: 6,
    kind: "strike",
    badge: "⚔ 6",
    tagZh: "纯金重锤",
    sigil: "colossus",
    accent: "#ffd166",
    foilHue: 0.12,
    tokenScale: 1.06,
    tokenTint: 0xffdf70,
  },
  philosopher_shard: {
    id: "philosopher_shard",
    nameZh: "贤者残片",
    nameEn: "PHILO SHARD",
    cost: 1,
    atk: 2,
    kind: "shard",
    badge: "❖ +1×",
    tagZh: "全桌倍率+1",
    sigil: "shard",
    accent: "#ff74b8",
    foilHue: 0.88,
    tokenScale: 0.80,
    tokenTint: 0xff8ad0,
  },
  // Reward-exclusive Radiant Foil Cards
  solar_sovereign: {
    id: "solar_sovereign",
    nameZh: "太阳王巨像",
    nameEn: "SOLAR TITAN",
    cost: 2,
    atk: 9,
    kind: "strike",
    badge: "☀ 9",
    tagZh: "圣阳重击",
    sigil: "colossus",
    accent: "#ffe066",
    foilHue: 0.14,
    tokenScale: 1.12,
    tokenTint: 0xffe97a,
    rare: true,
  },
  eternal_prism: {
    id: "eternal_prism",
    nameZh: "永恒星棱",
    nameEn: "ETERNAL PRISM",
    cost: 0,
    atk: 1,
    kind: "global_x2",
    badge: "✦ 0费×2",
    tagZh: "零费全桌×2",
    sigil: "prism",
    accent: "#e2a4ff",
    foilHue: 0.78,
    tokenScale: 0.86,
    tokenTint: 0xe6b8ff,
    rare: true,
  },
  crimson_crucible: {
    id: "crimson_crucible",
    nameZh: "猩红熔炉",
    nameEn: "RED CRUCIBLE",
    cost: 1,
    atk: 4,
    directWeights: 3,
    kind: "direct",
    badge: "⚖ +3",
    tagZh: "直击+3砝码",
    sigil: "flame",
    accent: "#ff4d6d",
    foilHue: 0.96,
    tokenScale: 0.96,
    tokenTint: 0xff5e78,
    rare: true,
  },
};

export const STARTER_DECK = [
  "iron_golem",
  "iron_golem",
  "quicksilver",
  "quicksilver",
  "astral_prism",
  "molten_sigil",
  "jade_aegis",
  "alchemical_surge",
  "gilded_colossus",
  "philosopher_shard",
];

// 3-Choice Alchemy Reward Drafts (Cards + Permanent Relics)
export const REWARD_POOL = [
  {
    id: "rew_solar_sovereign",
    type: "card",
    cardId: "solar_sovereign",
    titleZh: "太阳王巨像",
    titleEn: "SOLAR TITAN",
    badge: "☀ 攻9 · 2费",
    descZh: "加入牌库 ×2",
    copies: 2,
    accent: "#ffe066",
    sigil: "colossus",
  },
  {
    id: "rew_mercury_hourglass",
    type: "relic",
    relicId: "mercury_hourglass",
    titleZh: "水银沙漏",
    titleEn: "MERCURY RELIC",
    badge: "⏳ 永久倍率+1",
    descZh: "每回合基础倍率+1",
    accent: "#3de8c4",
    sigil: "mercury",
  },
  {
    id: "rew_eternal_prism",
    type: "card",
    cardId: "eternal_prism",
    titleZh: "永恒星棱",
    titleEn: "ETERNAL PRISM",
    badge: "✦ 0费 · ×2",
    descZh: "加入牌库 ×2",
    copies: 2,
    accent: "#d69bff",
    sigil: "prism",
  },
  {
    id: "rew_golden_aether",
    type: "relic",
    relicId: "aether_chalice",
    titleZh: "圣杯以太",
    titleEn: "AETHER CHALICE",
    badge: "⚡ 永久+1以太",
    descZh: "每回合4点以太",
    accent: "#5ce1ff",
    sigil: "surge",
  },
  {
    id: "rew_crimson_crucible",
    type: "card",
    cardId: "crimson_crucible",
    titleZh: "猩红熔炉",
    titleEn: "RED CRUCIBLE",
    badge: "⚖ 攻4 · 直击+3",
    descZh: "加入牌库 ×2",
    copies: 2,
    accent: "#ff5c78",
    sigil: "flame",
  },
];

// 3 Roguelike Alchemy Masters
export const MASTERS = [
  {
    id: "apprentice",
    stage: 1,
    nameZh: "发条学徒",
    nameEn: "Clockwork Apprentice",
    subtitle: "Stage I · 发条学徒",
    // Patterns cycle each turn: array of 4 slots (null or { name, atk, scale })
    patterns: [
      [null, { name: "齿轮斥候", atk: 2, scale: 0.86 }, null, { name: "铜锡傀儡", atk: 2, scale: 0.88 }],
      [{ name: "铁皮侍从", atk: 2, scale: 0.86 }, null, { name: "齿轮斥候", atk: 3, scale: 0.92 }, null],
      [null, { name: "铜锡傀儡", atk: 3, scale: 0.92 }, { name: "发条哨兵", atk: 2, scale: 0.88 }, null],
    ],
  },
  {
    id: "mithril",
    stage: 2,
    nameZh: "秘银炼金师",
    nameEn: "Mithril Alchemist",
    subtitle: "Stage II · 秘银炼金师",
    patterns: [
      [{ name: "秘银卫兵", atk: 3, scale: 0.96 }, null, { name: "秘银重炮", atk: 4, scale: 1.02 }, null],
      [null, { name: "水银猎犬", atk: 3, scale: 0.94 }, { name: "秘银卫兵", atk: 3, scale: 0.96 }, { name: "银翼魔像", atk: 3, scale: 0.95 }],
      [{ name: "秘银重炮", atk: 4, scale: 1.02 }, { name: "水银猎犬", atk: 3, scale: 0.94 }, null, { name: "秘银卫兵", atk: 3, scale: 0.96 }],
    ],
  },
  {
    id: "grandmaster",
    stage: 3,
    nameZh: "黄金大宗师",
    nameEn: "Grand Alchemist",
    subtitle: "Stage III · 黄金大宗师",
    patterns: [
      [{ name: "炼金重骑", atk: 4, scale: 1.04 }, { name: "皇家魔像", atk: 5, scale: 1.12 }, null, { name: "金翼守卫", atk: 4, scale: 1.04 }],
      [{ name: "金翼守卫", atk: 4, scale: 1.04 }, null, { name: "皇家魔像", atk: 5, scale: 1.12 }, { name: "炼金重骑", atk: 4, scale: 1.04 }],
      [{ name: "皇家魔像", atk: 5, scale: 1.12 }, { name: "炼金重骑", atk: 4, scale: 1.04 }, { name: "金翼守卫", atk: 4, scale: 1.04 }, null],
    ],
  },
];
