export interface NoiseCadenceTuning {
  normalNoiseIntervalMs: number;
  loudNoiseIntervalMs: number;
  sustainedNoiseDurationMs: number;
}

export interface NoiseCadenceState {
  startedAt: number | null;
  sustained: boolean;
  intervalMs: number;
}

export function getNoiseCadence(
  startedAt: number | null,
  now: number,
  isNoisy: boolean,
  sprinting: boolean,
  tuning: NoiseCadenceTuning
): NoiseCadenceState;
