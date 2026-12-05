// 《重屏灯匣 · LUMINA SCREEN》 Core Configuration & Metric Contract
// Designed for VITURE Luma Ultra (52° 6DoF + Hand Tracking, Sony Micro-OLED OST Optics)

export const WORLD_ID = "lumina-screen-xr";
export const WORLD_TITLE = "重屏灯匣 · LUMINA SCREEN";

// Logical -> Physical metric scale: 1 logical unit = 0.10 m
// Lantern box logical dims: 4.24 x 3.65 x 3.04 -> Physical: 0.424m x 0.365m x 0.304m
// Placed at 0.58m viewing distance: spans ~39.5° H x 34.8° V -> native frame-in-frame fit inside 52° diagonal FOV!
export const WORLD_SCALE = 0.10;
export const BOX_PHYSICAL_W = 0.424;
export const BOX_PHYSICAL_H = 0.365;
export const BOX_PHYSICAL_D = 0.304;
export const VIEW_DISTANCE_M = 0.58;

export const ASSET_MANIFEST = {
  lantern_box: "./assets/glb/lantern_box.glb",
  screen_front: "./assets/glb/screen_front.glb",
  screen_mid: "./assets/glb/screen_mid.glb",
  screen_back: "./assets/glb/screen_back.glb",
  popup_bridge: "./assets/glb/popup_bridge.glb",
  popup_pavilion: "./assets/glb/popup_pavilion.glb",
  popup_peaks: "./assets/glb/popup_peaks.glb",
};

// Stage top deck Y in logical coordinates (matches Blender Z = 0.48)
export const STAGE_DECK_Y = 0.48;

// Exact optical axis from Front Hanging Gold Emitter to Rear Xuanhe Cinnabar Seal (glTF Y-up)
export const BEAM_ORIGIN = [0.0, 2.30, 1.24];
export const BEAM_TARGET = [0.0, 1.72, -1.24];

export function beamYAtZ(z) {
  const t = (z - BEAM_TARGET[2]) / (BEAM_ORIGIN[2] - BEAM_TARGET[2]);
  return BEAM_TARGET[1] + (BEAM_ORIGIN[1] - BEAM_TARGET[1]) * t;
}

// Three Interactive Carved Screens & Matching Pop-up Book Acts
export const SCREEN_DEFS = [
  {
    index: 0,
    key: "screen_front",
    popupKey: "popup_bridge",
    actTitle: "壹 · 折屏通桥",
    screenName: "烟波屏",
    popupName: "虹桥流水",
    z: 0.82,            // glTF Z (matches Blender Y = -0.82)
    apertureRelY: 1.72, // Relative to STAGE_DECK_Y -> world Y = 2.20
    popupZ: 0.44,       // Between front & mid screens
    initSlideX: -0.45,
    initYawDeg: -18,
    targetX: 0.0,
    targetYawDeg: 0.0,
    paperTint: 0xffc668,
    rimColor: 0xffcf70,
    foldedScaleY: 0.14,
  },
  {
    index: 1,
    key: "screen_mid",
    popupKey: "popup_pavilion",
    actTitle: "貳 · 借光登阁",
    screenName: "云廊屏",
    popupName: "飞檐古阁",
    z: 0.06,            // glTF Z (matches Blender Y = -0.06)
    apertureRelY: 1.54, // Relative to STAGE_DECK_Y -> world Y = 2.02
    popupZ: -0.31,      // Between mid & back screens
    initSlideX: 0.45,
    initYawDeg: 18,
    targetX: 0.0,
    targetYawDeg: 0.0,
    paperTint: 0xd9d87c,
    rimColor: 0xffe08a,
    foldedScaleY: 0.14,
  },
  {
    index: 2,
    key: "screen_back",
    popupKey: "popup_peaks",
    actTitle: "叁 · 重屏见山",
    screenName: "千里青绿屏",
    popupName: "青绿叠嶂",
    z: -0.68,           // glTF Z (matches Blender Y = +0.68)
    apertureRelY: 1.37, // Relative to STAGE_DECK_Y -> world Y = 1.85
    popupZ: -1.00,      // Behind back screen, in front of Cinnabar Seal (-1.24)
    initSlideX: -0.30,
    initYawDeg: 12,
    targetX: 0.0,
    targetYawDeg: 0.0,
    paperTint: 0x3be0bf,
    rimColor: 0x4ef0cc,
    foldedScaleY: 0.11,
  },
];

// Alignment & Interaction Tunings
export const SLIDE_MIN = -0.62;
export const SLIDE_MAX = 0.62;
export const SLIDE_STEP = 0.15;
export const YAW_MIN = -30;
export const YAW_MAX = 30;
export const YAW_STEP = 6;
export const ALIGN_TOL_X = 0.085;
export const ALIGN_TOL_YAW = 4.5;

// Calibrated Tanizaki 'In Praise of Shadows' & Song Mineral Palette for OST Micro-OLED
export const OST_PALETTE = {
  // Desktop / VST deep ink-jade night studio backdrop (hidden automatically on OST)
  vstSky: [0x09131a, 0x13222b, 0x070d12],
  amberGold: 0xffb848,
  warmCandle: 0xffd27a,
  jadeGlow: 0x2edcb8,
  cinnabar: 0xf4432a,
  goldLeaf: 0xffda75,
};
