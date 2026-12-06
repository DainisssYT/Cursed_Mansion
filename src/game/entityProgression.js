export const ENTITY_UPGRADE_KEYS = Object.freeze([
  "lingeringEcho",
  "wispHaste",
  "hauntReach"
]);

export function createEntityProgressionState() {
  return {
    dread: 0,
    dreadEarned: 0,
    upgrades: {
      lingeringEcho: false,
      wispHaste: false,
      hauntReach: false
    }
  };
}

export function gainEntityDread(state, amount) {
  if (!state || !Number.isFinite(amount) || amount <= 0) return state;
  return {
    dread: state.dread + amount,
    dreadEarned: state.dreadEarned + amount,
    upgrades: { ...state.upgrades }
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
      upgrades: { ...state.upgrades, [key]: true }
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
