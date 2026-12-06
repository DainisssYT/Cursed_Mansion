export const LIFE_STATES = Object.freeze({
  ALIVE: "alive",
  DOWNED: "downed",
  RESPAWNING: "respawning"
});

export function createHealthState(maxHealth = 100) {
  const max = Number.isFinite(maxHealth) && maxHealth > 0 ? maxHealth : 100;
  return {
    health: max,
    lifeState: LIFE_STATES.ALIVE,
    downedMsRemaining: 0,
    respawnMsRemaining: 0,
    protectionMsRemaining: 0,
    stunMsRemaining: 0
  };
}

function copyState(state) {
  return {
    health: Number.isFinite(state?.health) ? Math.max(0, state.health) : 0,
    lifeState: Object.values(LIFE_STATES).includes(state?.lifeState)
      ? state.lifeState
      : LIFE_STATES.ALIVE,
    downedMsRemaining: Number.isFinite(state?.downedMsRemaining) ? Math.max(0, state.downedMsRemaining) : 0,
    respawnMsRemaining: Number.isFinite(state?.respawnMsRemaining) ? Math.max(0, state.respawnMsRemaining) : 0,
    protectionMsRemaining: Number.isFinite(state?.protectionMsRemaining) ? Math.max(0, state.protectionMsRemaining) : 0,
    stunMsRemaining: Number.isFinite(state?.stunMsRemaining) ? Math.max(0, state.stunMsRemaining) : 0
  };
}

export function damageHealth(state, amount, rules) {
  const current = copyState(state);
  if (!Number.isFinite(amount) || amount <= 0 ||
      current.lifeState !== LIFE_STATES.ALIVE ||
      current.protectionMsRemaining > 0) {
    return { state: current, appliedDamage: 0, becameDowned: false };
  }

  const nextHealth = Math.max(0, current.health - amount);
  const appliedDamage = current.health - nextHealth;
  const becameDowned = nextHealth <= 0;
  current.health = nextHealth;

  if (becameDowned) {
    current.lifeState = LIFE_STATES.DOWNED;
    current.downedMsRemaining = Math.max(0, Number(rules?.downedDurationMs) || 0);
    current.respawnMsRemaining = 0;
    current.protectionMsRemaining = 0;
    current.stunMsRemaining = 0;
  }

  return { state: current, appliedDamage, becameDowned };
}

export function tickHealthState(state, deltaMs, rules) {
  const next = copyState(state);
  const delta = Number.isFinite(deltaMs) ? Math.max(0, deltaMs) : 0;
  next.protectionMsRemaining = Math.max(0, next.protectionMsRemaining - delta);
  next.stunMsRemaining = Math.max(0, next.stunMsRemaining - delta);

  let bledOut = false;
  let respawned = false;

  if (next.lifeState === LIFE_STATES.DOWNED) {
    next.downedMsRemaining = Math.max(0, next.downedMsRemaining - delta);
    if (next.downedMsRemaining <= 0) {
      next.lifeState = LIFE_STATES.RESPAWNING;
      next.respawnMsRemaining = Math.max(0, Number(rules?.bleedoutRespawnDelayMs) || 0);
      bledOut = true;
    }
  } else if (next.lifeState === LIFE_STATES.RESPAWNING) {
    next.respawnMsRemaining = Math.max(0, next.respawnMsRemaining - delta);
    if (next.respawnMsRemaining <= 0) {
      next.lifeState = LIFE_STATES.ALIVE;
      next.health = Math.max(0, Number(rules?.bleedoutRespawnHealth) || 0);
      next.downedMsRemaining = 0;
      next.protectionMsRemaining = 0;
      next.stunMsRemaining = 0;
      respawned = true;
    }
  }

  return { state: next, bledOut, respawned };
}

export function reviveHealthState(state, rules) {
  const next = copyState(state);
  if (next.lifeState !== LIFE_STATES.DOWNED) return null;
  next.lifeState = LIFE_STATES.ALIVE;
  next.health = Math.max(1, Number(rules?.reviveHealth) || 1);
  next.downedMsRemaining = 0;
  next.respawnMsRemaining = 0;
  next.protectionMsRemaining = Math.max(0, Number(rules?.reviveProtectionMs) || 0);
  next.stunMsRemaining = 0;
  return next;
}

export function healHealthState(state, amount, maxHealth = 100) {
  const next = copyState(state);
  if (next.lifeState !== LIFE_STATES.ALIVE || !Number.isFinite(amount) || amount <= 0) {
    return { state: next, healed: 0 };
  }
  const cap = Number.isFinite(maxHealth) && maxHealth > 0 ? maxHealth : 100;
  const health = Math.min(cap, next.health + amount);
  const healed = health - next.health;
  next.health = health;
  return { state: next, healed };
}

export function addStun(state, durationMs) {
  const next = copyState(state);
  if (next.lifeState !== LIFE_STATES.ALIVE) return next;
  if (Number.isFinite(durationMs) && durationMs > next.stunMsRemaining) {
    next.stunMsRemaining = durationMs;
  }
  return next;
}
