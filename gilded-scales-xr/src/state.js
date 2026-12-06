// Persistent Roguelike Game State & GLB ArrayBuffer Cache
// Survives XR session entry, 10-frame calibration reload & exit cleanly!

import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ASSET_MANIFEST, BASE_MAX_AETHER, STARTER_DECK } from "./config.js";

// Only raw ArrayBuffers survive across reloads; fresh GPU scenes/materials/textures
// are parsed inside each init(ctx) so WorldManager.unload().dispose() never corrupts caches.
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
            reject(new Error(`Missing buffer for ${key}`));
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
    phase: "play", // "play" | "resolving" | "reward" | "victory" | "defeat"
    stageIndex: 0, // 0..2 (3 Alchemy Masters)
    turnNumber: 1,
    scaleBalance: 0, // -5 (player crushed) .. +5 (enemy crushed -> win stage!)
    aether: BASE_MAX_AETHER,
    maxAether: BASE_MAX_AETHER,
    musicEnabled: true,

    // Card collections (stored as plain serializable records so reloads hydrate 1:1!)
    deck: [...STARTER_DECK],
    drawPile: [],
    discardPile: [],
    hand: [], // [{ uid, cardId }]
    playerSlots: [null, null, null, null], // null | { uid, cardId }
    enemySlots: [null, null, null, null], // null | { name, atk, scale }

    selectedHandIndex: -1,
    relics: [], // ["mercury_hourglass", "aether_chalice", ...]
    rewardChoices: [], // 3 reward objects from REWARD_POOL during "reward" phase

    // Combo & telemetry metrics (also inspected by Gate 2)
    lastBaseDamage: 0,
    lastMultiplier: 1,
    lastComboScore: 0,
    lastNetWeights: 0,
    totalWeightsTipped: 0,
    turnsCompleted: 0,
    rewardsClaimed: 0,
    nextUid: 1,

    // Visual status banner for House UI panel
    bannerText: "选牌打入铭文槽，敲响右侧黄铜手铃结算连击！",
    bannerTone: "gold", // "info" | "gold" | "emerald" | "warn"
    initialized: false,
  };
}

// Module-level singleton preserved across app.worlds.reload()
export const persistentState = createInitialGameState();

export function resetPersistentState() {
  const keepMusic = persistentState.musicEnabled;
  const fresh = createInitialGameState();
  fresh.musicEnabled = keepMusic;
  Object.assign(persistentState, fresh);
}
