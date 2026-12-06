export const LIFE_STATES: Readonly<{
  ALIVE: "alive";
  DOWNED: "downed";
  RESPAWNING: "respawning";
}>;

export interface HealthState {
  health: number;
  lifeState: "alive" | "downed" | "respawning";
  downedMsRemaining: number;
  respawnMsRemaining: number;
  protectionMsRemaining: number;
  stunMsRemaining: number;
}

export interface HealthRules {
  downedDurationMs: number;
  bleedoutRespawnDelayMs: number;
  bleedoutRespawnHealth: number;
  reviveHealth: number;
  reviveProtectionMs: number;
}

export function createHealthState(maxHealth?: number): HealthState;
export function damageHealth(
  state: HealthState,
  amount: number,
  rules: HealthRules
): { state: HealthState; appliedDamage: number; becameDowned: boolean };
export function tickHealthState(
  state: HealthState,
  deltaMs: number,
  rules: HealthRules
): { state: HealthState; bledOut: boolean; respawned: boolean };
export function reviveHealthState(state: HealthState, rules: HealthRules): HealthState | null;
export function healHealthState(
  state: HealthState,
  amount: number,
  maxHealth?: number
): { state: HealthState; healed: number };
export function addStun(state: HealthState, durationMs: number): HealthState;
