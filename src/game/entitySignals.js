// Pick the loudest currently active sound trace. Equal-intensity traces are
// resolved by recency, never by looking up a live player or inventory record.
export function getEchoPulseTarget(noiseEvents, now) {
  if (!Array.isArray(noiseEvents) || !Number.isFinite(now)) return null;
  const candidates = noiseEvents.filter((event) =>
    event &&
    Number.isFinite(event.x) &&
    Number.isFinite(event.y) &&
    Number.isFinite(event.intensity) &&
    Number.isFinite(event.createdAt) &&
    Number.isFinite(event.expiresAt) &&
    event.expiresAt > now
  );
  if (!candidates.length) return null;
  const target = candidates.sort((a, b) =>
    b.intensity - a.intensity || b.createdAt - a.createdAt
  )[0];
  return {
    x: target.x,
    y: target.y,
    intensity: target.intensity,
    createdAt: target.createdAt,
    expiresAt: target.expiresAt
  };
}
