// Aim a furniture charge down the dominant axis from the furniture piece
// toward a current noise trace. Only furniture anchors and noise locations are
// used; the Entity never supplies or receives live player coordinates.
export function getHauntedFurnitureLane(furniture, noise, length, width) {
  if (!furniture || !noise ||
      ![furniture.x, furniture.y, noise.x, noise.y, length, width].every(Number.isFinite) ||
      length <= 0 || width <= 0) return null;

  const dx = noise.x - furniture.x;
  const dy = noise.y - furniture.y;
  let directionX = 0;
  let directionY = 0;
  if (Math.abs(dx) >= Math.abs(dy)) directionX = Math.sign(dx) || 1;
  else directionY = Math.sign(dy) || 1;

  return {
    x: furniture.x,
    y: furniture.y,
    dx: directionX,
    dy: directionY,
    length,
    width
  };
}

export function isWithinHauntedFurnitureSweep(
  point,
  lane,
  previousDistance,
  currentDistance,
  tolerance = 12
) {
  if (!point || !lane ||
      ![point.x, point.y, lane.x, lane.y, lane.dx, lane.dy, lane.width,
        previousDistance, currentDistance, tolerance].every(Number.isFinite)) {
    return false;
  }

  const offsetX = point.x - lane.x;
  const offsetY = point.y - lane.y;
  const along = offsetX * lane.dx + offsetY * lane.dy;
  const across = Math.abs(offsetX * lane.dy - offsetY * lane.dx);
  return along >= previousDistance - tolerance &&
    along <= currentDistance + tolerance &&
    across <= lane.width / 2;
}
