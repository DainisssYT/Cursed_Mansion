import { ROOMS } from "./rooms.js";

export { ROOMS };

export const BALANCE = {
  world: {
    columns: 4,
    rows: 3,
    roomWidth: 420,
    roomHeight: 300,
    outsideHeight: 160,
    wallThickness: 20,
    doorWidth: 80
  },
  explorer: {
    sneakSpeed: 60,
    walkSpeed: 120,
    sprintSpeed: 190,
    downedCrawlSpeed: 34,
    staminaSeconds: 4,
    staminaRecoverySeconds: 6,
    maxHealth: 100,
    downedDurationMs: 40_000,
    bleedoutRespawnDelayMs: 20_000,
    bleedoutRespawnHealth: 50,
    reviveHealth: 40,
    reviveChannelMs: 4_000,
    reviveProtectionMs: 3_000,
    reviveRange: 72,
    bandageHeal: 30,
    bandageChannelMs: 2_500,
    bandageRange: 72,
    medkitHeal: 60,
    vanHealPerSecond: 5,
    flashlightRange: 220,
    flashlightAngleDegrees: 70
  },
  vision: {
    darknessAlpha: 0.94,
    textureScale: 0.5,
    refreshIntervalMs: 1000 / 30,
    explorer: {
      ambientRadius: 88,
      itemProximityRadius: 58
    }
  },
  round: {
    durationSeconds: 20 * 60,
    gateKeyPrice: 250,
    relicsToSecure: 2
  },
  shop: {
    bandagePrice: 30,
    medkitPrice: 90
  },
  entity: {
    startingInfluence: 30,
    influenceCap: 100,
    influenceRegenPerSecond: 2,
    echoPulseCost: 30,
    echoPulseDurationMs: 3000,
    dreadGainIntervalMs: 5000,
    dreadOnExplorerHit: 8,
    dreadOnExplorerDowned: 25,
    wispUnlockDread: 80,
    wispInfluenceCost: 40,
    wispSummonCooldownMs: 45_000,
    wispDurationMs: 25_000,
    wispSpeed: 90,
    wispDamage: 25,
    wispStunMs: 3_000,
    wispTouchRadius: 28,
    wispHitCooldownMs: 3_000,
    hauntedFurnitureUnlockDread: 0,
    hauntedFurnitureInfluenceCost: 30,
    hauntedFurnitureCooldownMs: 25_000,
    hauntedFurnitureWarningMs: 1_200,
    hauntedFurnitureChargeSpeed: 420,
    hauntedFurnitureLength: 240,
    hauntedFurnitureLaneWidth: 48,
    hauntedFurnitureDamage: 30,
    hauntedFurnitureKnockback: 56,
    barricadeUnlockDread: 60,
    barricadeInfluenceCost: 20,
    barricadeCooldownMs: 25_000,
    barricadeDurationMs: 12_000,
    rearrangeRoomsUnlockDread: 200,
    rearrangeRoomsInfluenceCost: 60,
    rearrangeRoomsCooldownMs: 90_000,
    lingeringEchoCost: 30,
    lingeringEchoNoiseMultiplier: 1.5,
    wispHasteCost: 40,
    wispHasteSpeedBonus: 30,
    hauntReachCost: 35,
    hauntReachLengthBonus: 80,
    strongerInfluenceFlowCosts: [50, 90, 140],
    strongerInfluenceFlowRegenPerLevel: 1,
    deeperReservesCosts: [60, 110],
    deeperReservesCapPerLevel: 25
  },
  audio: {
    footstepVolume: 0.1,
    normalNoiseIntervalMs: 650,
    loudNoiseIntervalMs: 350,
    sustainedNoiseDurationMs: 15_000,
    walkStepMs: 300,
    sprintStepMs: 190,
    sneakStepMs: 460
  }
} as const;

export interface LootDefinition {
  id: string;
  name: string;
  kind: "valuable" | "relic";
  value: number;
  x: number;
  y: number;
  icon: string;
  room: number;
  description: string;
}

export const LOOT: LootDefinition[] = [
  { id: "candlestick", name: "Silver Candlestick", kind: "valuable", value: 100, x: 210, y: 145, icon: "genericItem_color_003.png", room: 0, description: "A tarnished silver candlestick. The van trader will pay for it." },
  { id: "vase", name: "Porcelain Vase", kind: "valuable", value: 110, x: 635, y: 125, icon: "genericItem_color_049.png", room: 1, description: "An expensive vase. Try not to drop it." },
  { id: "brass-compass", name: "Brass Navigator's Compass", kind: "valuable", value: 95, x: 1050, y: 145, icon: "genericItem_color_021.png", room: 2, description: "A heavy brass compass with a scratched glass face." },
  { id: "mirror", name: "Cursed Mirror", kind: "relic", value: 0, x: 1470, y: 140, icon: "genericItem_color_016.png", room: 3, description: "A relic. Do not sell it; bring it safely back to the van." },
  { id: "mantel-clock", name: "Antique Mantel Clock", kind: "valuable", value: 120, x: 210, y: 435, icon: "genericItem_color_035.png", room: 4, description: "An elaborate clock that has not ticked in decades." },
  { id: "silver-bowl", name: "Silver Serving Bowl", kind: "valuable", value: 100, x: 635, y: 435, icon: "genericItem_color_027.png", room: 5, description: "A tarnished silver bowl, still worth a good amount." },
  { id: "telescope", name: "Brass Telescope", kind: "valuable", value: 115, x: 1050, y: 435, icon: "genericItem_color_041.png", room: 6, description: "A brass telescope with a cracked eyepiece." },
  { id: "music-box", name: "Silent Music Box", kind: "valuable", value: 105, x: 1470, y: 440, icon: "genericItem_color_001.png", room: 7, description: "A delicate music box that plays without being wound." },
  { id: "portrait-miniature", name: "Portrait Miniature", kind: "valuable", value: 90, x: 210, y: 735, icon: "genericItem_color_012.png", room: 8, description: "A tiny painted portrait in a gold frame." },
  { id: "gramophone", name: "Pocket Gramophone", kind: "valuable", value: 125, x: 635, y: 735, icon: "genericItem_color_018.png", room: 9, description: "A portable gramophone with a surprisingly clear horn." },
  { id: "ceremonial-censer", name: "Ceremonial Censer", kind: "valuable", value: 110, x: 1050, y: 735, icon: "genericItem_color_028.png", room: 10, description: "An ornate censer, heavy with old incense." },
  { id: "chapel-relic", name: "Chapel Reliquary", kind: "relic", value: 0, x: 1470, y: 740, icon: "genericItem_color_016.png", room: 11, description: "A second relic. Carry it back to the van without selling it." }
];
