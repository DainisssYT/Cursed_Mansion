export type EntityUpgradeKey = "lingeringEcho" | "wispHaste" | "hauntReach";

export interface EntityProgressionState {
  dread: number;
  dreadEarned: number;
  upgrades: Record<EntityUpgradeKey, boolean>;
}

export function createEntityProgressionState(): EntityProgressionState;
export function gainEntityDread(
  state: EntityProgressionState,
  amount: number
): EntityProgressionState;

export function purchaseEntityUpgrade(
  state: EntityProgressionState,
  key: EntityUpgradeKey,
  cost: number
): {
  state: EntityProgressionState;
  purchased: boolean;
  reason: "invalid" | "owned" | "insufficient-dread" | null;
};

export function getEntityUpgradeEffects(
  state: EntityProgressionState,
  tuning?: {
    lingeringEchoNoiseMultiplier?: number;
    wispHasteSpeedBonus?: number;
    hauntReachLengthBonus?: number;
  }
): {
  noiseLifetimeMultiplier: number;
  wispSpeedBonus: number;
  hauntedFurnitureLengthBonus: number;
};
