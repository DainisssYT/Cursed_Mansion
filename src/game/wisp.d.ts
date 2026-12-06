export interface WispState {
  id: string;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  expiresAt: number;
  lastHitAtByPlayer: Record<string, number>;
}

export function createWispState(
  id: string,
  x: number,
  y: number,
  now: number,
  durationMs: number
): WispState | null;

export function getWispNextPosition(
  x: number,
  y: number,
  targetX: number,
  targetY: number,
  deltaMs: number,
  speed: number,
  isBlocked?: (fromX: number, fromY: number, toX: number, toY: number) => boolean
): { x: number; y: number };

export function canWispHit(wisp: WispState, playerId: string, now: number, cooldownMs: number): boolean;
export function recordWispHit(wisp: WispState, playerId: string, now: number): WispState;

export function findNearestWispNoise(
  noiseEvents: Array<{ x: number; y: number; intensity?: number; createdAt?: number; expiresAt: number }> | null | undefined,
  x: number,
  y: number,
  now: number
): { x: number; y: number; intensity: number; createdAt: number; expiresAt: number } | null;
