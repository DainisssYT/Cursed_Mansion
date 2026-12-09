/**
 * Tracks uninterrupted movement noise and chooses the red-trace cadence.
 * Sprinting is loud immediately; ordinary movement becomes just as frequent
 * after the sustained-noise threshold. Pausing, sneaking, or being interrupted
 * resets the streak.
 */
export function getNoiseCadence(startedAt, now, isNoisy, sprinting, tuning) {
  const nextStartedAt = isNoisy
    ? (Number.isFinite(startedAt) ? startedAt : now)
    : null;
  const sustained = nextStartedAt !== null &&
    now - nextStartedAt >= tuning.sustainedNoiseDurationMs;

  return {
    startedAt: nextStartedAt,
    sustained,
    intervalMs: sprinting || sustained
      ? tuning.loudNoiseIntervalMs
      : tuning.normalNoiseIntervalMs
  };
}
