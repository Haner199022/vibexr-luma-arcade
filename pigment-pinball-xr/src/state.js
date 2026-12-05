// Persistent Pinball State & GLB ArrayBuffer Cache (survives XR session start & calibration reload!)
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  ASSET_MANIFEST,
  CHIME_DEFS,
  SHOOTER_REST_Z,
  SHOOTER_X,
  STARTING_BALLS,
} from "./config.js";

// Raw GLB ArrayBuffers stay cached across reloads; GPU geometries/textures are parsed fresh
// on every init(ctx) so vibeXR WorldManager.unload()'s disposal never corrupts cached assets.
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
            reject(new Error(`Missing cached buffer for ${key}`));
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

export function createBallRecord(id, x = SHOOTER_X, z = SHOOTER_REST_Z, state = "ready") {
  return {
    id,
    x,
    z,
    vx: 0,
    vz: 0,
    prevX: x,
    prevZ: z,
    state, // "ready" | "live"
    inPlayfield: state === "live" && x < 1.45,
    inkCss: null,
    inkCharge: 0,
    anchorX: x,
    anchorZ: z,
    stuckTime: 0,
    rotX: 0,
    rotZ: 0,
  };
}

export function createInitialGameState(keepHighScore = 0, keepMusic = true) {
  return {
    phase: "ready", // "ready" | "playing" | "fever" | "gameover"
    score: 0,
    highScore: keepHighScore,
    ballsLeft: STARTING_BALLS,
    combo: 0,
    comboTimer: 0,
    multiplier: 1,  // 1 -> 2 -> 4 (doubled during INK FEVER)
    inkMeter: 0,    // 0 .. 100
    feverTimer: 0,
    feverCount: 0,
    chimeLit: CHIME_DEFS.map(() => false),
    chimeSweeps: 0,
    bumperHits: 0,
    flipperHits: 0,
    launches: 0,
    nextBallId: 2,
    balls: [createBallRecord(1, SHOOTER_X, SHOOTER_REST_Z, "ready")],
    // Saved ink splats so app.worlds.reload() replays the exact watercolor artwork!
    inkSplats: [],
    plungerPull: 0, // 0..1 visual pull ratio
    nudgeCooldown: 0,
    tableShake: 0,
    musicEnabled: keepMusic,
    bannerText: "Pull plunger or press Space to launch",
    bannerTone: "info", // "info" | "gold" | "fever" | "warn"
  };
}

// Module-level singleton survives XR entry, 10-frame calibration reload & exit!
export const persistentState = createInitialGameState(0, true);

export function resetPersistentState() {
  const keepHigh = Math.max(persistentState.highScore, persistentState.score);
  const keepMusic = persistentState.musicEnabled;
  const fresh = createInitialGameState(keepHigh, keepMusic);
  Object.assign(persistentState, fresh);
}
