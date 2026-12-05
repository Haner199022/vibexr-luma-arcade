// Persistent Puzzle State & GLB ArrayBuffer Cache (survives XR entry, calibration reload & exit)
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ASSET_MANIFEST, PRISM_DEFS, RING_DEFS } from "./config.js";

// Cache only raw ArrayBuffers across reloads; parse fresh GPU scenes per init(ctx)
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

export function createInitialPuzzleState() {
  return {
    // Puzzle Act Progression: 1 (Rings) -> 2 (Prisms) -> 3 (Core Resonance) -> 4 (Unlocked Celebration)
    act: 1,
    // Act I: ring discrete steps (0..7; 0 = aligned with 12 o'clock gilded pointer)
    ringSteps: RING_DEFS.map((r) => r.initialStep),
    ringsLocked: false,
    drawerOpen: false,
    drawerAnim: 0, // 0 = closed, 1 = open

    // Act II: Prism deployment from drawer + discrete mirror steps (0..7; 0 = aligned to next target)
    prismDeployed: false,
    prismDeployAnim: 0, // 0 = inside drawer, 1 = seated on P1
    prismSteps: PRISM_DEFS.map((p) => p.initialStep),
    selectedPrism: 0, // 0 | 1 | 2
    litSegments: 0, // 0..4 (E->P1, P1->P2, P2->P3, P3->Core)
    lasersComplete: false,

    // Act III: Core elevation & Celestial Dome resonance
    coreLiftAnim: 0, // 0 = seated, 1 = elevated
    coreResonated: false,
    domeAnim: 0, // 0 = hidden, 1 = full celestial star dome
    unlocked: false,

    // Player stats & UX
    moves: 0,
    musicEnabled: true,
    bannerText: "Act I: Align all 3 brass rings to 12 o'clock (1/2/3 or click)",
    bannerTone: "cyan", // "cyan" | "gold" | "success"
  };
}

// Singleton state outside ctx.root so app.worlds.reload() preserves exact progress
export const persistentState = createInitialPuzzleState();

export function resetPersistentState() {
  const keepMusic = persistentState.musicEnabled;
  const fresh = createInitialPuzzleState();
  fresh.musicEnabled = keepMusic;
  Object.assign(persistentState, fresh);
}
