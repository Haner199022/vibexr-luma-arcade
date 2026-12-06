// Persistent Tactical Game State & GLB ArrayBuffer Cache (Survives XR Entry & Calibration Reloads)
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  ASSET_MANIFEST,
  ENEMY_UNIT_DEFS,
  INITIAL_ENEMIES,
  MAX_TURNS,
  PLAYER_UNIT_DEFS,
  SPIRE_COORDS,
  STARTING_GRID_HP,
} from "./config.js";

// Cache only raw GLB ArrayBuffers across reloads; every init(ctx) parses fresh GPU resources
// so vibeXR WorldManager's unload/dispose never invalidates cached meshes or textures.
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
            reject(new Error(`Missing GLB buffer: ${key}`));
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
  const units = [];

  // 3 Friendly Kintsugi Porcelain Units
  for (const key of ["warden", "archer", "pulse"]) {
    const def = PLAYER_UNIT_DEFS[key];
    units.push({
      id: def.id,
      team: "player",
      type: def.id,
      col: def.start[0],
      row: def.start[1],
      hp: def.maxHp,
      maxHp: def.maxHp,
      alive: true,
      moved: false,
      acted: false,
      moveOrigin: null, // { col, row } for one-click Undo Move
      yaw: Math.PI, // Facing -Z (North toward obsidian invaders)
      intent: null,
    });
  }

  // Turn 1 Deterministic Obsidian Invaders with transparent telegraphed intents
  for (const e of INITIAL_ENEMIES) {
    const def = ENEMY_UNIT_DEFS[e.type];
    const yaw = Math.atan2(e.intent.dx, e.intent.dz);
    units.push({
      id: e.id,
      team: "enemy",
      type: e.type,
      col: e.col,
      row: e.row,
      hp: e.hp ?? def.maxHp,
      maxHp: e.hp ?? def.maxHp,
      alive: true,
      moved: false,
      acted: false,
      moveOrigin: null,
      yaw,
      intent: { ...e.intent },
    });
  }

  return {
    turn: 1,
    maxTurns: MAX_TURNS,
    phase: "player", // "player" | "animating" | "victory" | "defeat"
    gridHp: STARTING_GRID_HP,
    maxGridHp: STARTING_GRID_HP,
    score: 0,
    kills: 0,
    lavaKills: 0,
    bumpDamageCount: 0,
    friendlyFires: 0,
    selectedUnitId: null,
    hoverTile: null, // { col, row }
    units,
    spires: SPIRE_COORDS.map((s) => ({
      id: s.id,
      col: s.col,
      row: s.row,
      label: s.label,
      alive: true,
    })),
    musicEnabled: true,
    bannerText: "Select a porcelain unit (1/2/3) to outmaneuver red locks",
    bannerTone: "info", // "info" | "gold" | "warn"
    lastActionSummary: "",
  };
}

// Singleton game state persisted across app.worlds.reload()
export const persistentState = createInitialGameState();

export function resetPersistentState() {
  const keepMusic = persistentState.musicEnabled;
  const fresh = createInitialGameState();
  fresh.musicEnabled = keepMusic;
  Object.assign(persistentState, fresh);
}
