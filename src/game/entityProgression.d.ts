export type EntityUpgradeKey = "lingeringEcho" | "wispHaste" | "hauntReach";
export type EntityPassiveKey = "influenceFlow" | "deeperReserves";

export interface EntityProgressionState {
  dread: number;
  dreadEarned: number;
  upgrades: Record<EntityUpgradeKey, boolean>;
  passives: Record<EntityPassiveKey, number>;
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


export function purchaseEntityPassive(
  state: EntityProgressionState,
  key: EntityPassiveKey,
  cost: number,
  maxLevel: number
): {
  state: EntityProgressionState;
  purchased: boolean;
  reason: "invalid" | "max-level" | "insufficient-dread" | null;
};

export function getEntityPassiveEffects(
  state: EntityProgressionState,
  tuning?: {
    influenceRegenBonusPerLevel?: number;
    influenceCapBonusPerLevel?: number;
  }
): {
  influenceRegenBonusPerSecond: number;
  influenceCapBonus: number;
};
