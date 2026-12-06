// Pick the closest still-active sound. The Entity receives the noise position,
// never the identity or coordinates of the Explorer/device that created it.
export function findNearestWispNoise(noiseEvents, x, y, now) {
  if (!Array.isArray(noiseEvents) || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(now)) {
    return null;
  }

  let nearest = null;
  let nearestDistanceSquared = Infinity;
  for (const event of noiseEvents) {
    if (!event || !Number.isFinite(event.x) || !Number.isFinite(event.y) ||
        !Number.isFinite(event.expiresAt) || event.expiresAt <= now) continue;

    const dx = event.x - x;
    const dy = event.y - y;
    const distanceSquared = dx * dx + dy * dy;
    const intensity = Number.isFinite(event.intensity) ? event.intensity : 0;
    const createdAt = Number.isFinite(event.createdAt) ? event.createdAt : 0;

    if (
      distanceSquared < nearestDistanceSquared ||
      (distanceSquared === nearestDistanceSquared &&
        (intensity > (nearest?.intensity ?? -Infinity) ||
          (intensity === nearest?.intensity && createdAt > (nearest?.createdAt ?? -Infinity))))
    ) {
      nearestDistanceSquared = distanceSquared;
      nearest = { x: event.x, y: event.y, intensity, createdAt, expiresAt: event.expiresAt };
    }
  }

  return nearest;
}

export function moveWispTowardsTarget(position, target, speed, deltaMs) {
  if (!position || !target ||
      !Number.isFinite(position.x) || !Number.isFinite(position.y) ||
      !Number.isFinite(target.x) || !Number.isFinite(target.y) ||
      !Number.isFinite(speed) || !Number.isFinite(deltaMs)) {
    return { x: position?.x ?? 0, y: position?.y ?? 0, arrived: false };
  }

  const dx = target.x - position.x;
  const dy = target.y - position.y;
  const distance = Math.hypot(dx, dy);
  const travel = Math.max(0, speed) * Math.max(0, deltaMs) / 1000;
  if (distance <= travel || distance === 0) {
    return { x: target.x, y: target.y, arrived: true };
  }

  const ratio = travel / distance;
  return {
    x: position.x + dx * ratio,
    y: position.y + dy * ratio,
    arrived: false
  };
}
