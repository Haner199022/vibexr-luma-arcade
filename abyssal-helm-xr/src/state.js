// Persistent Dive State & GLB ArrayBuffer Cache
// Raw GLB bytes stay cached across XR session entry / 10-frame calibration reload;
// GPU geometries & textures are parsed fresh per init(ctx) so unload().dispose() never corrupts caches.

import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ASSET_MANIFEST, BASE_DEPTH_METERS, CREATURE_SPECS } from "./config.js";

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

export function createInitialDiveState() {
  const specimens = {};
  for (const spec of CREATURE_SPECS) {
    specimens[spec.id] = {
      id: spec.id,
      progress: 0, // 0..1
      scanned: false,
      pinged: false,
      pingGlow: 0,
    };
  }
  return {
    throttleLevel: 0, // 0 (Hover 0kn), 1 (Cruise 4kn), 2 (Surge 8kn)
    helmYawOffset: 0, // -1.8 .. +1.8 m lateral dodge inside canyon
    distanceTraveled: 0, // meters moved forward along canyon
    depthMeters: BASE_DEPTH_METERS,
    sonarCount: 0,
    sonarWaveActive: false,
    sonarRadius: 0,
    sonarAge: 0,
    scanningActive: false,
    lockedCreatureId: null, // "jelly" | "manta" | "whale" | null
    autoScanLatch: false, // Tap scanner or creature to smoothly scan until 100%
    scannedCount: 0,
    expeditionComplete: false,
    thermalWarning: false,
    thermalIntensity: 0,
    musicEnabled: true,
    statusLine: "Push Throttle (W) · Pulse Sonar (Q) · Scan 3 Leviathans",
    statusTone: "cyan", // "cyan" | "gold" | "warn"
    specimens,
  };
}

// Singleton state outside ctx.root so app.worlds.reload() preserves expedition progress idempotently!
export const persistentState = createInitialDiveState();

export function resetPersistentState() {
  const keepMusic = persistentState.musicEnabled;
  const fresh = createInitialDiveState();
  fresh.musicEnabled = keepMusic;
  Object.assign(persistentState, fresh);
}
