export function getBarricadeDoorways(world, gateUnlocked = false) {
  if (
    !world ||
    !Number.isFinite(world.columns) ||
    !Number.isFinite(world.rows) ||
    !Number.isFinite(world.roomWidth) ||
    !Number.isFinite(world.roomHeight) ||
    !Number.isFinite(world.wallThickness) ||
    !Number.isFinite(world.doorWidth)
  ) return [];

  const doors = [];
  for (let row = 0; row < world.rows; row += 1) {
    for (let boundaryColumn = 1; boundaryColumn < world.columns; boundaryColumn += 1) {
      const isGate = boundaryColumn === world.columns - 1;
      if (isGate && !gateUnlocked) continue;
      doors.push({
        id: "v-" + boundaryColumn + "-" + row,
        orientation: "vertical",
        x: boundaryColumn * world.roomWidth,
        y: row * world.roomHeight + world.roomHeight / 2,
        width: world.wallThickness + 8,
        height: world.doorWidth - 4,
        isGate
      });
    }
  }

  for (let boundaryRow = 1; boundaryRow < world.rows; boundaryRow += 1) {
    for (let column = 0; column < world.columns; column += 1) {
      doors.push({
        id: "h-" + column + "-" + boundaryRow,
        orientation: "horizontal",
        x: column * world.roomWidth + world.roomWidth / 2,
        y: boundaryRow * world.roomHeight,
        width: world.doorWidth - 4,
        height: world.wallThickness + 8,
        isGate: false
      });
    }
  }

  return doors;
}

export function findNearestBarricadeDoorway(world, targetX, targetY, gateUnlocked = false, maxDistance = 70) {
  if (![targetX, targetY, maxDistance].every(Number.isFinite) || maxDistance < 0) return null;
  let nearest = null;
  let nearestDistance = maxDistance;
  for (const doorway of getBarricadeDoorways(world, gateUnlocked)) {
    const distance = Math.hypot(targetX - doorway.x, targetY - doorway.y);
    if (distance > nearestDistance) continue;
    nearest = { ...doorway, distance };
    nearestDistance = distance;
  }
  return nearest;
}

export function createBarricadeState(doorway, now, durationMs) {
  if (
    !doorway ||
    typeof doorway.id !== "string" ||
    ![doorway.x, doorway.y, doorway.width, doorway.height, now, durationMs].every(Number.isFinite) ||
    doorway.width <= 0 ||
    doorway.height <= 0 ||
    durationMs <= 0
  ) return null;

  return {
    id: "barricade-" + doorway.id,
    doorId: doorway.id,
    orientation: doorway.orientation,
    x: doorway.x,
    y: doorway.y,
    width: doorway.width,
    height: doorway.height,
    expiresAt: now + durationMs
  };
}
