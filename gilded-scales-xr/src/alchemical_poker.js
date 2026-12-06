// Pure Alchemical Balatro Formula Evaluator & Deterministic Step-by-Step Combo Planner
// Zero randomness during evaluation (except explicit Glass shatter flag rolled once per settle).

import { COATINGS, RELIC_DEFS, SUITS } from "./config.js";

/**
 * Evaluates 1–4 played alchemical cards into a Balatro-style Alchemical Formula.
 * Supports both 4-card full formulas and 3-card Shackle-Boss formulas smoothly!
 */
export function evaluateFormula(cards) {
  if (!cards || cards.length === 0) {
    return {
      id: "empty",
      nameZh: "虚空待阵",
      nameEn: "EMPTY ALTAR",
      baseChips: 0,
      baseMult: 1,
      tier: 0,
      accent: "#9aa6ba",
    };
  }

  const n = cards.length;
  const rankCounts = new Map();
  const suitCounts = new Map();
  for (const c of cards) {
    rankCounts.set(c.rank, (rankCounts.get(c.rank) || 0) + 1);
    suitCounts.set(c.suit, (suitCounts.get(c.suit) || 0) + 1);
  }

  const countsDesc = [...rankCounts.values()].sort((a, b) => b - a);
  const maxSameRank = countsDesc[0] || 0;
  const pairCount = countsDesc.filter((v) => v >= 2).length;
  const uniqueRanks = [...rankCounts.keys()].sort((a, b) => a - b);

  const isFourFlush = n === 4 && suitCounts.size === 1;
  const isThreeFlush = n === 3 && suitCounts.size === 1;
  const isFourStraight =
    n === 4 &&
    uniqueRanks.length === 4 &&
    uniqueRanks[3] - uniqueRanks[0] === 3;
  const isThreeStraight =
    n === 3 &&
    uniqueRanks.length === 3 &&
    uniqueRanks[2] - uniqueRanks[0] === 2;

  // 1. Philosopher's Stone: 4-of-a-kind OR 4-card Straight Flush
  if (maxSameRank >= 4 || (isFourFlush && isFourStraight)) {
    return {
      id: "philosopher_stone",
      nameZh: "贤者之石",
      nameEn: "PHILOSOPHER STONE",
      baseChips: 220,
      baseMult: 10,
      tier: 7,
      isFlushOrStraight: true,
      accent: "#ffe066",
    };
  }

  // 2. Elemental Confluence (4-card Flush)
  if (isFourFlush) {
    return {
      id: "elemental_flush",
      nameZh: "元素同辉",
      nameEn: "ELEMENTAL FLUSH",
      baseChips: 130,
      baseMult: 6,
      tier: 6,
      isFlushOrStraight: true,
      accent: "#3de0ff",
    };
  }

  // 3. Philosopher Sequence (4-card Straight)
  if (isFourStraight) {
    return {
      id: "philosopher_straight",
      nameZh: "哲人序列",
      nameEn: "ALCHEMIC STRAIGHT",
      baseChips: 110,
      baseMult: 5,
      tier: 5,
      isFlushOrStraight: true,
      accent: "#c084fc",
    };
  }

  // 4. Triune Conduit (3-card Straight Flush — awesome synergy during Ante 2 Iron Shackle!)
  if (isThreeFlush && isThreeStraight) {
    return {
      id: "triune_radiance",
      nameZh: "三元秘辉",
      nameEn: "TRIUNE RADIANCE",
      baseChips: 115,
      baseMult: 6,
      tier: 5,
      isFlushOrStraight: true,
      accent: "#ffd24c",
    };
  }

  // 5. Three of a Kind
  if (maxSameRank === 3) {
    return {
      id: "triad",
      nameZh: "三相秘仪",
      nameEn: "TRIAD",
      baseChips: 80,
      baseMult: 4,
      tier: 4,
      isFlushOrStraight: false,
      accent: "#ff9f1c",
    };
  }

  // 6. Three-card Flush or Sequence (keeps 3-slot Shackle Boss richly strategic)
  if (isThreeFlush) {
    return {
      id: "minor_flush",
      nameZh: "微光同辉",
      nameEn: "TRIO FLUSH",
      baseChips: 85,
      baseMult: 4,
      tier: 4,
      isFlushOrStraight: true,
      accent: "#24e89b",
    };
  }
  if (isThreeStraight) {
    return {
      id: "minor_straight",
      nameZh: "小哲人序",
      nameEn: "TRIO SEQUENCE",
      baseChips: 75,
      baseMult: 4,
      tier: 4,
      isFlushOrStraight: true,
      accent: "#c084fc",
    };
  }

  // 7. Two Pair
  if (pairCount >= 2) {
    return {
      id: "two_pair",
      nameZh: "炼金双对",
      nameEn: "TWIN RESONANCE",
      baseChips: 55,
      baseMult: 3,
      tier: 3,
      isFlushOrStraight: false,
      accent: "#3de8c4",
    };
  }

  // 8. One Pair
  if (maxSameRank === 2) {
    return {
      id: "pair",
      nameZh: "双生共鸣",
      nameEn: "RESONANT PAIR",
      baseChips: 32,
      baseMult: 2,
      tier: 2,
      isFlushOrStraight: false,
      accent: "#ffd166",
    };
  }

  // 9. High Card
  return {
    id: "high_card",
    nameZh: "单质析出",
    nameEn: "PRIMA MATERIA",
    baseChips: 16,
    baseMult: 1,
    tier: 1,
    isFlushOrStraight: false,
    accent: "#d6deea",
  };
}

/**
 * Builds the exact ordered domino-chain combo resolution beats:
 *  Step 0: Formula activation
 *  Step 1..K: Each played card left-to-right (rank chips + coating + Astrolabe suit trigger)
 *  Step K+1..M: Each mounted 3D Relic Statuette left-to-right on the back shelf
 *  Final: Blood Pact ×2 multiplier if active
 */
export function buildComboPlan(playedEntries, state, rollShatter = false) {
  const cards = playedEntries.map((e) => e.card);
  const formula = evaluateFormula(cards);

  let chips = formula.baseChips;
  let mult = formula.baseMult;
  const beats = [];

  beats.push({
    kind: "formula",
    label: `${formula.nameZh} · ${chips} × ${mult}`,
    chips,
    mult,
    accent: formula.accent,
    intensity: Math.min(1.0, 0.35 + formula.tier * 0.1),
  });

  const hasAstrolabe = state.relics.includes("astrolabe");
  const hasFlask = state.relics.includes("flask");
  const hasChalice = state.relics.includes("chalice");

  const shatteredUids = [];
  let triggeredCrimsonOrGlass = false;

  // Phase A: Cards left to right
  for (let i = 0; i < playedEntries.length; i++) {
    const { lane, card } = playedEntries[i];
    const suitInfo = SUITS[card.suit];
    const coat = COATINGS[card.coating || "none"] || COATINGS.none;
    const rankChips = card.rank * 12;
    chips += rankChips + coat.bonusChips;

    let beatTag = `+${rankChips + coat.bonusChips}`;
    let multPop = false;
    if (coat.multX > 1.0) {
      mult = Number((mult * coat.multX).toFixed(2));
      beatTag += ` · ×${coat.multX}`;
      multPop = true;
      triggeredCrimsonOrGlass = true;
    }

    let willShatter = false;
    if (rollShatter && coat.breakChance > 0 && Math.random() < coat.breakChance) {
      willShatter = true;
      shatteredUids.push(card.uid);
    }

    beats.push({
      kind: "card",
      lane,
      card,
      label: `${suitInfo.symbol}${card.rank} ${beatTag}`,
      chips,
      mult,
      multPop,
      willShatter,
      accent: suitInfo.accent,
      intensity: multPop ? 0.78 : 0.45,
    });

    // Solar Astrolabe triggers immediately per Gold/Sulfur card (true Balatro cadence!)
    if (hasAstrolabe && (card.suit === "aurum" || card.suit === "sulfur")) {
      const rIdx = state.relics.indexOf("astrolabe");
      mult = Number((mult * 1.35).toFixed(2));
      beats.push({
        kind: "relic",
        relicSlot: rIdx,
        relicId: "astrolabe",
        label: `太阳星盘 · ×1.35`,
        chips,
        mult,
        multPop: true,
        accent: RELIC_DEFS.astrolabe.accent,
        intensity: 0.75,
      });
    }
  }

  // Phase B: Back-shelf 3D Relic Statuettes left to right
  for (let rIdx = 0; rIdx < state.relics.length; rIdx++) {
    const rid = state.relics[rIdx];
    const rdef = RELIC_DEFS[rid];
    if (!rdef || rid === "astrolabe") continue;

    if (rid === "hourglass" && state.discardsLeft > 0) {
      const addM = state.discardsLeft * 3;
      mult = Number((mult + addM).toFixed(2));
      beats.push({
        kind: "relic",
        relicSlot: rIdx,
        relicId: rid,
        label: `${rdef.nameZh} · +${addM}倍`,
        chips,
        mult,
        multPop: true,
        accent: rdef.accent,
        intensity: 0.72,
      });
    } else if (rid === "flask" && formula.isFlushOrStraight && playedEntries.length > 0) {
      const last = playedEntries[playedEntries.length - 1];
      const coat = COATINGS[last.card.coating || "none"] || COATINGS.none;
      chips += 45 + last.card.rank * 12 + coat.bonusChips;
      if (coat.multX > 1.0) mult = Number((mult * coat.multX).toFixed(2));
      beats.push({
        kind: "relic",
        relicSlot: rIdx,
        relicId: rid,
        label: `${rdef.nameZh} · 末牌重触!`,
        chips,
        mult,
        multPop: true,
        accent: rdef.accent,
        intensity: 0.85,
      });
    } else if (rid === "raven" && state.totalBurned > 0) {
      const addC = state.totalBurned * 22;
      chips += addC;
      beats.push({
        kind: "relic",
        relicSlot: rIdx,
        relicId: rid,
        label: `${rdef.nameZh} · +${addC}分`,
        chips,
        mult,
        multPop: false,
        accent: rdef.accent,
        intensity: 0.70,
      });
    } else if (rid === "prism" && cards.length <= 3) {
      mult = Number((mult * 2.4).toFixed(2));
      beats.push({
        kind: "relic",
        relicSlot: rIdx,
        relicId: rid,
        label: `${rdef.nameZh} · ×2.4倍!`,
        chips,
        mult,
        multPop: true,
        accent: rdef.accent,
        intensity: 0.90,
      });
    } else if (rid === "chalice" && (state.bloodPactActiveThisHand || triggeredCrimsonOrGlass)) {
      mult = Number((mult * 2.0).toFixed(2));
      beats.push({
        kind: "relic",
        relicSlot: rIdx,
        relicId: rid,
        label: `${rdef.nameZh} · ×2.0倍!`,
        chips,
        mult,
        multPop: true,
        accent: rdef.accent,
        intensity: 0.92,
      });
    }
  }

  // Phase C: Blood Amber Wager ×2 Final Surge
  if (state.bloodPactActiveThisHand) {
    mult = Number((mult * 2.0).toFixed(2));
    beats.push({
      kind: "blood_pact",
      label: `猩红血珀豪赌 · 最终×2!`,
      chips,
      mult,
      multPop: true,
      accent: "#ff3b5c",
      intensity: 1.0,
    });
  }

  const totalScore = Math.round(chips * mult);
  return {
    formula,
    beats,
    finalChips: Math.round(chips),
    finalMult: mult,
    totalScore,
    shatteredUids,
  };
}
