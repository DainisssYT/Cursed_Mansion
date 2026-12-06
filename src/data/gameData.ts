export const BALANCE = {
  world: {
    columns: 3,
    rows: 2,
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
    staminaSeconds: 4,
    staminaRecoverySeconds: 6,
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
  audio: {
    footstepVolume: 0.1,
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

export const ROOMS = [
  { id: "foyer", name: "Entrance Hall", wing: "Front Wing", column: 0, row: 0 },
  { id: "study", name: "The Study", wing: "Front Wing", column: 1, row: 0 },
  { id: "gallery", name: "Portrait Gallery", wing: "Sealed Wing", column: 2, row: 0 },
  { id: "dining", name: "Dining Room", wing: "Front Wing", column: 0, row: 1 },
  { id: "library", name: "Old Library", wing: "Front Wing", column: 1, row: 1 },
  { id: "music", name: "Music Room", wing: "Sealed Wing", column: 2, row: 1 }
] as const;

export const LOOT: LootDefinition[] = [
  {
    id: "candlestick",
    name: "Silver Candlestick",
    kind: "valuable",
    value: 100,
    x: 210,
    y: 145,
    icon: "genericItem_color_003.png",
    room: 0,
    description: "A tarnished silver candlestick. The van trader will pay for it."
  },
  {
    id: "vase",
    name: "Porcelain Vase",
    kind: "valuable",
    value: 110,
    x: 635,
    y: 125,
    icon: "genericItem_color_049.png",
    room: 1,
    description: "An expensive vase. Try not to drop it."
  },
  {
    id: "painting",
    name: "Old Family Painting",
    kind: "valuable",
    value: 120,
    x: 625,
    y: 435,
    icon: "genericItem_color_021.png",
    room: 4,
    description: "A portrait with eyes that seem to follow you."
  },
  {
    id: "mirror",
    name: "Cursed Mirror",
    kind: "relic",
    value: 0,
    x: 1050,
    y: 140,
    icon: "genericItem_color_016.png",
    room: 2,
    description: "A relic. Do not sell it; bring it safely back to the van."
  },
  {
    id: "music-box",
    name: "Silent Music Box",
    kind: "relic",
    value: 0,
    x: 1050,
    y: 440,
    icon: "genericItem_color_001.png",
    room: 5,
    description: "The box has no keyhole, yet something inside keeps turning."
  }
];
