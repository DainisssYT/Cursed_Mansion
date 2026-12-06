export interface WispNoiseTrace {
  x: number;
  y: number;
  intensity?: number;
  createdAt?: number;
  expiresAt: number;
}

export function findNearestWispNoise(
  noiseEvents: WispNoiseTrace[] | null | undefined,
  x: number,
  y: number,
  now: number
): WispNoiseTrace | null;

export function moveWispTowardsTarget(
  position: { x: number; y: number },
  target: { x: number; y: number },
  speed: number,
  deltaMs: number
): { x: number; y: number; arrived: boolean };
