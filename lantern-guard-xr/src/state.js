// Persistent Game State & GLB ArrayBuffer Cache (survives XR entry, calibration reload & exit)
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  ASSET_MANIFEST,
  PAD_COORDS,
  STARTING_GOLD,
  STARTING_LIVES,
  SKY_LANTERN_MAX_ENERGY,
} from "./config.js";

// Raw GLB bytes stay cached across world reloads; GPU geometries/textures are parsed fresh
// per init(ctx) so WorldManager.unload()'s dispose() never corrupts cached GPU objects.
const rawBuffers = new Map();

export async function preloadAllBuffers(onProgress = null) {
  const entries = Object.entries(ASSET_MANIFEST);
  let done = 0;
  await Promise.all(
    entries.map(async ([key, url]) => {
      if (!rawBuffers.has(key)) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
        const buf = await res.arrayBuffer();
        rawBuffers.set(key, buf);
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
            reject(new Error(`Missing cached buffer for ${key}`));
            return;
          }
          // Slice buffer copy so parser never detaches our cached bytes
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
    phase: "ready", // "ready" | "wave" | "intermission" | "victory" | "defeat"
    gold: STARTING_GOLD,
    lives: STARTING_LIVES,
    maxLives: STARTING_LIVES,
    score: 0,
    combo: 0,
    waveIndex: 0, // 0..3
    wavePerfect: true,
    speedMul: 1,
    musicEnabled: true,
    selectedTowerType: "arrow", // "arrow" | "frost" | "cannon"
    selectedPadId: -1,
    skyEnergy: SKY_LANTERN_MAX_ENERGY, // Start charged so players can experience the signature 6DoF lantern drop right away!
    skyCooldown: 0,
    nextEntityId: 1,
    // Persistent tower placements: Map-like plain array indexed by padId
    towers: PAD_COORDS.map(() => null), // null | { id, padId, type, level, invested, cooldown, recoil, yaw }
    // Active enemies persist across XR calibration reload!
    enemies: [], // { id, pathDist, hp, maxHp, speed, reward, score, scale, boss, slowTimer, slowFactor, hitFlash, alive }
    // Active spawner state
    spawnQueue: [], // { delay, spec }
    spawnTimer: 0,
    // Diagnostics & feedback message
    bannerText: "Pinch or click a glowing plinth to build a tower",
    bannerTone: "info", // "info" | "gold" | "warn"
    bannerTimer: 0,
    killsTotal: 0,
    lanternDrops: 0,
  };
}

// Singleton state outside ctx.root so XR session entry / 10-frame calibration reload never wipes progress
export const persistentState = createInitialGameState();

export function resetPersistentState() {
  const keepMusic = persistentState.musicEnabled;
  const fresh = createInitialGameState();
  fresh.musicEnabled = keepMusic;
  Object.assign(persistentState, fresh);
}
