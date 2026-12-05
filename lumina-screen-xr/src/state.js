// Persistent Puzzle & Pop-up State + Raw GLB ArrayBuffer Cache
// Survives vibeXR session start, ~10-frame head-height calibration reload, and app.worlds.reload() cleanly!
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ASSET_MANIFEST, SCREEN_DEFS } from "./config.js";

// Raw GLB bytes stay cached across reloads; GPU geometries/materials/textures are parsed fresh
// on every init(ctx) so WorldManager.unload()'s disposal never corrupts cached GPU buffers.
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
            reject(new Error(`Missing cached GLB buffer for ${key}`));
            return;
          }
          // Pass a sliced ArrayBuffer copy so GLTFLoader never detaches our cache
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

export function createInitialState() {
  return {
    selectedScreen: 0, // 0: Front, 1: Mid, 2: Back
    screens: SCREEN_DEFS.map((d) => ({
      index: d.index,
      name: d.screenName,
      actTitle: d.actTitle,
      slideX: d.initSlideX,
      yawDeg: d.initYawDeg,
      visualX: d.initSlideX,
      visualYawDeg: d.initYawDeg,
      locked: false,
      alignFlash: 0,
    })),
    // Pop-up unfold progress [0..1] for each landscape (0 = flat folded at -PI/2, 1 = fully unfolded at 0)
    popups: [0, 0, 0],
    popupTargets: [0, 0, 0],
    popupVelocities: [0, 0, 0],
    // Cumulative beam reach progress [0..4] (0=emitter only, 1=front, 2=mid, 3=back, 4=cinnabar seal)
    beamReach: 0.42,
    actIndex: 0, // 0, 1, 2, or 3 when completed
    completed: false,
    finaleTimer: 0,
    musicEnabled: true,
    movesCount: 0,
    statusLine: "拨动「烟波屏」令暖金烛光穿过月洞",
    statusTone: "amber", // "amber" | "jade" | "gold"
  };
}

// Module-level singleton preserved across app.worlds.reload()
export const persistentState = createInitialState();

export function resetPersistentState() {
  const keepMusic = persistentState.musicEnabled;
  const fresh = createInitialState();
  fresh.musicEnabled = keepMusic;
  Object.assign(persistentState, fresh);
}
