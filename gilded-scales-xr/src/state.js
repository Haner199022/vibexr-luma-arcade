// Gilded Scales V2 Flagship — Persistent Run State & Reload-Safe GLB ArrayBuffer Cache
// CRITICAL vibeXR invariant: WorldManager.unload() disposes all GPU objects under ctx.root.
// Therefore ONLY raw ArrayBuffer bytes live across reloads; every init(ctx) parses fresh GPU templates!

import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  ASSET_MANIFEST,
  BASE_DISCARDS_PER_ANTE,
  BASE_HANDS_PER_ANTE,
  RANKS,
  SUIT_ORDER,
  getAnteConfig,
} from "./config.js";

const rawBufferCache = new Map();

export async function preloadAllBuffers() {
  const entries = Object.entries(ASSET_MANIFEST);
  await Promise.all(
    entries.map(async ([key, url]) => {
      if (rawBufferCache.has(key)) return;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to fetch ${url} (${res.status})`);
      const buf = await res.arrayBuffer();
      rawBufferCache.set(key, buf);
    })
  );
}

export async function parseFreshTemplates() {
  const loader = new GLTFLoader();
  const out = {};
  const entries = Object.entries(ASSET_MANIFEST);
  await Promise.all(
    entries.map(
      ([key]) =>
        new Promise((resolve, reject) => {
          const buf = rawBufferCache.get(key);
          if (!buf) {
            reject(new Error(`Missing raw buffer for ${key}`));
            return;
          }
          loader.parse(
            buf.slice(0),
            "",
            (gltf) => {
              out[key] = gltf.scene;
              resolve();
            },
            (err) => reject(err)
          );
        })
    )
  );
  return out;
}

let uidCounter = 1;
export function nextCardUid() {
  return uidCounter++;
}

export function createStarterDeck() {
  // 28 crisp Alchemical cards (4 suits x ranks 1..7), with 2 starter gilded/crimson hero cards for immediate foil delight!
  const deck = [];
  for (const suit of SUIT_ORDER) {
    for (const rank of RANKS) {
      let coating = "none";
      if (suit === "aurum" && rank === 7) coating = "gilded";
      if (suit === "sulfur" && rank === 6) coating = "crimson";
      deck.push({ uid: nextCardUid(), suit, rank, coating });
    }
  }
  return deck;
}

function makeInitialState() {
  const cfg = getAnteConfig(1);
  return {
    initialized: false,
    phase: "play", // "play" | "resolving" | "workshop" | "victory" | "defeat"
    ante: 1,
    endlessUnlocked: false,
    targetScore: cfg.targetScore,
    roundScore: 0,
    totalRunScore: 0,
    bestHandScore: 0,
    handsLeft: BASE_HANDS_PER_ANTE,
    discardsLeft: BASE_DISCARDS_PER_ANTE,
    bloodPactAvailable: true,
    bloodPactActiveThisHand: false,
    bloodPactsUsed: 0,
    totalBurned: 0,
    shatteredCount: 0,
    lockedSlot: cfg.lockedSlot,
    masterDeck: createStarterDeck(),
    drawPile: [],
    discardPile: [],
    hand: [], // Array of card objects (up to 7)
    playSlots: [null, null, null, null], // 4 central alchemy slots
    selectedHandIndex: -1,
    // Start with 1 iconic 3D Relic Statuette (Solar Astrolabe) so player immediately experiences Balatro 3D Joker chain!
    relics: ["astrolabe"],
    workshopOffers: [],
    workshopClaimed: false,
    lastComboScore: 0,
    lastFormulaName: "",
    lastFinalChips: 0,
    lastFinalMult: 1,
    goldCoins: 0,
    goldIngotsOnPan: 0,
    obsidianShattered: false,
    qualityMode: "high", // Rule 66a High / Low toggle ("high" | "low")
    musicEnabled: true,
    bannerText: "拖牌或点选入阵凑炼金牌型 · 敲响右前黄铜铃破标镇秤！",
    bannerTone: "gold",
  };
}

export const persistentState = makeInitialState();

export function resetPersistentState() {
  const prevMusic = persistentState.musicEnabled;
  const prevQuality = persistentState.qualityMode;
  Object.assign(persistentState, makeInitialState());
  persistentState.musicEnabled = prevMusic;
  persistentState.qualityMode = prevQuality;
}
