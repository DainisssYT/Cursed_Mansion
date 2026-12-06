export interface BarricadeDoorway {
  id: string;
  orientation: "vertical" | "horizontal";
  x: number;
  y: number;
  width: number;
  height: number;
  isGate: boolean;
  distance?: number;
}

export interface BarricadeState {
  id: string;
  doorId: string;
  orientation: "vertical" | "horizontal";
  x: number;
  y: number;
  width: number;
  height: number;
  expiresAt: number;
}

export interface BarricadeWorld {
  columns: number;
  rows: number;
  roomWidth: number;
  roomHeight: number;
  wallThickness: number;
  doorWidth: number;
}

export function getBarricadeDoorways(
  world: BarricadeWorld,
  gateUnlocked?: boolean
): BarricadeDoorway[];

export function findNearestBarricadeDoorway(
  world: BarricadeWorld,
  targetX: number,
  targetY: number,
  gateUnlocked?: boolean,
  maxDistance?: number
): BarricadeDoorway | null;

export function createBarricadeState(
  doorway: BarricadeDoorway,
  now: number,
  durationMs: number
): BarricadeState | null;
