export interface NoiseTrace {
  x: number;
  y: number;
  intensity: number;
  createdAt: number;
  expiresAt: number;
}

export function getEchoPulseTarget(
  noiseEvents: NoiseTrace[] | null | undefined,
  now: number
): NoiseTrace | null;
