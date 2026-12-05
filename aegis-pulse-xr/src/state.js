// Persistent Game State & GLB ArrayBuffer Cache (survives XR entry, calibration reload & exit)
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ASSET_MANIFEST, PLAYER_MAX_HP, TIME_MIN } from "./config.js";

// Cross-reload cache ONLY stores raw GLB ArrayBuffers.
// Each init(ctx) parses fresh Three.js meshes/textures so WorldManager.unload() disposal never breaks reloads.
const rawBuffers = new Map();

export async function preloadAllBuffers(onProgress = null) {
  const entries = Object.entries(ASSET_MANIFEST);
  let done = 0;
  await Promise.all(
    entries.map(async ([key, url]) => {
      if (!rawBuffers.has(key)) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
        rawBuffers.set(key, await res.arrayBuffer());
      }
      done += 1;
      onProgress?.(done, entries.length, key);
    })
  );
}

export async function parseFreshTemplates() {
  const loader = new GLTFLoader();
  const templates = {};
  const entries = Object.entries(ASSET_MANIFEST);
  await Promise.all(
    entries.map(
      ([key]) =>
        new Promise((resolve, reject) => {
          const buf = rawBuffers.get(key);
          if (!buf) {
            reject(new Error(`Missing cached GLB buffer: ${key}`));
            return;
          }
          loader.parse(
            buf.slice(0),
            "",
            (gltf) => {
              templates[key] = gltf.scene;
              resolve();
            },
            (err) => reject(err)
          );
        })
    )
  );
  return templates;
}

export function createInitialGameState() {
  return {
    phase: "ready", // "ready" | "wave" | "wave_clear" | "victory" | "defeat"
    waveIndex: 0, // 0..2
    hp: PLAYER_MAX_HP,
    maxHp: PLAYER_MAX_HP,
    score: 0,
    combo: 0,
    maxCombo: 0,
    parryCount: 0,
    perfectParryCount: 0,
    kills: 0,
    novaCharge: 0, // 0..3
    novaUsed: 0,
    timeScale: TIME_MIN,
    shieldSpeed: 0,
    hitStopTimer: 0,
    shieldPos: { x: 0, y: -0.02 },
    shieldTarget: { x: 0, y: -0.02 },
    musicEnabled: true,
    nextEntityId: 1,
    // Serializable combat entities preserved seamlessly across app.worlds.reload()
    enemies: [],
    bolts: [],
    waveClearTimer: 0,
    playerDamageFlash: 0,
    bannerText: "点击 Start Wave 1 · 悬停盾牌减速看弹，迎击弹反！",
    bannerTone: "cyan", // "cyan" | "gold" | "warn"
  };
}

// Module-level singleton state survives vibeXR calibration reloads & XR session toggles
export const persistentState = createInitialGameState();

export function resetPersistentState() {
  const keepMusic = persistentState.musicEnabled;
  const fresh = createInitialGameState();
  fresh.musicEnabled = keepMusic;
  Object.assign(persistentState, fresh);
}
