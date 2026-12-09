export const ENTITY_UPGRADE_KEYS = Object.freeze([
  "lingeringEcho",
  "wispHaste",
  "hauntReach"
]);

export const ENTITY_PASSIVE_KEYS = Object.freeze([
  "influenceFlow",
  "deeperReserves"
]);

export function createEntityProgressionState() {
  return {
    dread: 0,
    dreadEarned: 0,
    upgrades: {
      lingeringEcho: false,
      wispHaste: false,
      hauntReach: false
    },
    passives: {
      influenceFlow: 0,
      deeperReserves: 0
    }
  };
}

export function gainEntityDread(state, amount) {
  if (!state || !Number.isFinite(amount) || amount <= 0) return state;
  return {
    dread: state.dread + amount,
    dreadEarned: state.dreadEarned + amount,
    upgrades: { ...state.upgrades },
    passives: { ...state.passives }
  };
}

// A purchase spends the current Dread balance but never reduces lifetime Dread
// earned, so already-unlocked abilities remain unlocked for the whole match.
export function purchaseEntityUpgrade(state, key, cost) {
  if (!state || !ENTITY_UPGRADE_KEYS.includes(key) || !Number.isFinite(cost) || cost <= 0) {
    return { state, purchased: false, reason: "invalid" };
  }
  if (state.upgrades?.[key] === true) {
    return { state, purchased: false, reason: "owned" };
  }
  if (!Number.isFinite(state.dread) || state.dread < cost) {
    return { state, purchased: false, reason: "insufficient-dread" };
  }

  return {
    state: {
      dread: state.dread - cost,
      dreadEarned: state.dreadEarned,
      upgrades: { ...state.upgrades, [key]: true },
      passives: { ...state.passives }
    },
    purchased: true,
    reason: null
  };
}

export function getEntityUpgradeEffects(state, tuning = {}) {
  const upgrades = state?.upgrades ?? {};
  return {
    noiseLifetimeMultiplier: upgrades.lingeringEcho === true
      ? (Number.isFinite(tuning.lingeringEchoNoiseMultiplier) ? tuning.lingeringEchoNoiseMultiplier : 1.5)
      : 1,
    wispSpeedBonus: upgrades.wispHaste === true
      ? (Number.isFinite(tuning.wispHasteSpeedBonus) ? tuning.wispHasteSpeedBonus : 30)
      : 0,
    hauntedFurnitureLengthBonus: upgrades.hauntReach === true
      ? (Number.isFinite(tuning.hauntReachLengthBonus) ? tuning.hauntReachLengthBonus : 80)
      : 0
  };
}


// Passive levels are match-scoped and purchased by the authoritative host.
// maxLevel is supplied from data-driven cost arrays so progression logic has
// no embedded balance values.
export function purchaseEntityPassive(state, key, cost, maxLevel) {
  if (!state || !ENTITY_PASSIVE_KEYS.includes(key) ||
    !Number.isFinite(cost) || cost <= 0 || !Number.isInteger(maxLevel) || maxLevel <= 0) {
    return { state, purchased: false, reason: "invalid" };
  }
  const currentLevel = state.passives?.[key];
  if (!Number.isInteger(currentLevel) || currentLevel < 0) {
    return { state, purchased: false, reason: "invalid" };
  }
  if (currentLevel >= maxLevel) {
    return { state, purchased: false, reason: "max-level" };
  }
  if (!Number.isFinite(state.dread) || state.dread < cost) {
    return { state, purchased: false, reason: "insufficient-dread" };
  }

  return {
    state: {
      dread: state.dread - cost,
      dreadEarned: state.dreadEarned,
      upgrades: { ...state.upgrades },
      passives: { ...state.passives, [key]: currentLevel + 1 }
    },
    purchased: true,
    reason: null
  };
}

export function getEntityPassiveEffects(state, tuning = {}) {
  const passives = state?.passives ?? {};
  const influenceFlowLevel = Number.isInteger(passives.influenceFlow) ? Math.max(0, passives.influenceFlow) : 0;
  const deeperReservesLevel = Number.isInteger(passives.deeperReserves) ? Math.max(0, passives.deeperReserves) : 0;
  const regenPerLevel = Number.isFinite(tuning.influenceRegenBonusPerLevel)
    ? tuning.influenceRegenBonusPerLevel
    : 1;
  const capPerLevel = Number.isFinite(tuning.influenceCapBonusPerLevel)
    ? tuning.influenceCapBonusPerLevel
    : 25;

  return {
    influenceRegenBonusPerSecond: influenceFlowLevel * regenPerLevel,
    influenceCapBonus: deeperReservesLevel * capPerLevel
  };
}
