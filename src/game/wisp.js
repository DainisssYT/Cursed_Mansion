export function createWispState(id, x, y, now, durationMs) {
  if (typeof id !== "string" || !id || !Number.isFinite(x) || !Number.isFinite(y) ||
      !Number.isFinite(now) || !Number.isFinite(durationMs) || durationMs <= 0) {
    return null;
  }
  return {
    id,
    x,
    y,
    targetX: x,
    targetY: y,
    expiresAt: now + durationMs,
    lastHitAtByPlayer: {}
  };
}

export function getWispNextPosition(x, y, targetX, targetY, deltaMs, speed, isBlocked = () => false) {
  if (![x, y, targetX, targetY, deltaMs, speed].every(Number.isFinite) || deltaMs <= 0 || speed <= 0) {
    return { x, y };
  }

  const dx = targetX - x;
  const dy = targetY - y;
  const distance = Math.hypot(dx, dy);
  if (distance <= 1) return { x, y };

  const step = Math.min(distance, speed * deltaMs / 1000);
  const nextX = x + (dx / distance) * step;
  const nextY = y + (dy / distance) * step;
  if (!isBlocked(x, y, nextX, nextY)) return { x: nextX, y: nextY };

  // Slide along a wall instead of passing through it or getting permanently
  // stuck when one axis remains open.
  const xFirst = Math.abs(dx) >= Math.abs(dy);
  const candidates = xFirst
    ? [{ x: nextX, y }, { x, y: nextY }]
    : [{ x, y: nextY }, { x: nextX, y }];
  for (const candidate of candidates) {
    if (!isBlocked(x, y, candidate.x, candidate.y)) return candidate;
  }
  return { x, y };
}

export function canWispHit(wisp, playerId, now, cooldownMs) {
  if (!wisp || typeof playerId !== "string" || !playerId ||
      !Number.isFinite(now) || !Number.isFinite(cooldownMs) || cooldownMs < 0) {
    return false;
  }
  const lastHit = Number.isFinite(wisp.lastHitAtByPlayer?.[playerId])
    ? wisp.lastHitAtByPlayer[playerId]
    : Number.NEGATIVE_INFINITY;
  return now - lastHit >= cooldownMs;
}

export function recordWispHit(wisp, playerId, now) {
  if (!wisp || typeof playerId !== "string" || !playerId || !Number.isFinite(now)) return wisp;
  return {
    ...wisp,
    lastHitAtByPlayer: {
      ...(wisp.lastHitAtByPlayer ?? {}),
      [playerId]: now
    }
  };
}

// Select the nearest currently active noise source. The Wisp only follows a
// sound position; it never learns who or what produced that sound.
export function findNearestWispNoise(noiseEvents, x, y, now) {
  if (!Array.isArray(noiseEvents) || ![x, y, now].every(Number.isFinite)) return null;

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
