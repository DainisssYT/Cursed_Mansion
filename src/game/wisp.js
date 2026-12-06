export function createWispState(id, x, y, now, durationMs) {
  if (typeof id !== "string" || !id || !Number.isFinite(x) || !Number.isFinite(y) ||
      !Number.isFinite(now) || !Number.isFinite(durationMs) || durationMs <= 0) {
    return null;
  }
  return {
    id,
    x,
    y,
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
