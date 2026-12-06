function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

export function castRayToWall(originX, originY, directionX, directionY, wall, maxDistance) {
  // Slab intersection for a ray against an axis-aligned wall rectangle.
  // Start at zero so an emitter inside a blocker cannot shine through it.
  let entryDistance = 0;
  let exitDistance = maxDistance;
  const parallelEpsilon = 0.000001;

  if (Math.abs(directionX) < parallelEpsilon) {
    if (originX < wall.left || originX > wall.right) return maxDistance;
  } else {
    const firstX = (wall.left - originX) / directionX;
    const secondX = (wall.right - originX) / directionX;
    entryDistance = Math.max(entryDistance, Math.min(firstX, secondX));
    exitDistance = Math.min(exitDistance, Math.max(firstX, secondX));
    if (entryDistance > exitDistance) return maxDistance;
  }

  if (Math.abs(directionY) < parallelEpsilon) {
    if (originY < wall.top || originY > wall.bottom) return maxDistance;
  } else {
    const firstY = (wall.top - originY) / directionY;
    const secondY = (wall.bottom - originY) / directionY;
    entryDistance = Math.max(entryDistance, Math.min(firstY, secondY));
    exitDistance = Math.min(exitDistance, Math.max(firstY, secondY));
    if (entryDistance > exitDistance) return maxDistance;
  }

  if (exitDistance < 0 || entryDistance > maxDistance) return maxDistance;
  return clamp(entryDistance, 0, maxDistance);
}

export function buildVisibilityPolygon(
  originX,
  originY,
  maxDistance,
  startAngle,
  angleRange,
  rayCount,
  walls
) {
  const fullCircle = Math.PI * 2;
  const sweep = Math.min(angleRange, fullCircle);
  const angles = [];

  for (let index = 0; index <= rayCount; index += 1) {
    angles.push((index / rayCount) * sweep);
  }

  // Add rays just either side of nearby wall corners so shadows wrap tightly.
  const epsilon = 0.00035;
  for (const wall of walls) {
    const nearestX = clamp(originX, wall.left, wall.right);
    const nearestY = clamp(originY, wall.top, wall.bottom);
    if (Math.hypot(originX - nearestX, originY - nearestY) > maxDistance) continue;

    const corners = [
      [wall.left, wall.top],
      [wall.right, wall.top],
      [wall.right, wall.bottom],
      [wall.left, wall.bottom]
    ];

    for (const [cornerX, cornerY] of corners) {
      // A corner outside the light's reach cannot affect its visibility
      // boundary. Skipping it avoids redundant rays along the range limit.
      const offsetX = cornerX - originX;
      const offsetY = cornerY - originY;
      if (offsetX * offsetX + offsetY * offsetY > maxDistance * maxDistance) continue;

      const worldAngle = Math.atan2(cornerY - originY, cornerX - originX);
      let relativeAngle = (worldAngle - startAngle) % fullCircle;
      if (relativeAngle < 0) relativeAngle += fullCircle;
      if (sweep < fullCircle - epsilon && relativeAngle > sweep) continue;

      const clampedAngle = clamp(relativeAngle, 0, sweep);
      angles.push(
        clamp(clampedAngle - epsilon, 0, sweep),
        clampedAngle,
        clamp(clampedAngle + epsilon, 0, sweep)
      );
    }
  }

  angles.sort((a, b) => a - b);
  const uniqueAngles = [];
  for (const angle of angles) {
    if (
      uniqueAngles.length === 0 ||
      angle - uniqueAngles[uniqueAngles.length - 1] > 0.000001
    ) {
      uniqueAngles.push(angle);
    }
  }

  const boundaryPoints = uniqueAngles.map((relativeAngle) => {
    const angle = startAngle + relativeAngle;
    const directionX = Math.cos(angle);
    const directionY = Math.sin(angle);
    let distance = maxDistance;

    for (const wall of walls) {
      distance = Math.min(
        distance,
        castRayToWall(originX, originY, directionX, directionY, wall, maxDistance)
      );
    }

    return {
      x: originX + directionX * distance,
      y: originY + directionY * distance
    };
  });

  // Partial sweeps are cones and must close through the light source.
  // Full-circle ambient vision is already a closed perimeter.
  if (sweep < fullCircle - 0.000001) {
    return [{ x: originX, y: originY }, ...boundaryPoints];
  }
  return boundaryPoints;
}

export function isPointBlockedByWalls(originX, originY, targetX, targetY, walls) {
  const dx = targetX - originX;
  const dy = targetY - originY;
  const distance = Math.hypot(dx, dy);
  if (distance <= 1) return false;

  const directionX = dx / distance;
  const directionY = dy / distance;
  for (const wall of walls) {
    const hitDistance = castRayToWall(originX, originY, directionX, directionY, wall, distance);
    if (hitDistance < distance - 1) return true;
  }
  return false;
}
