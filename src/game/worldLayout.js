export function roomIndexAtPosition(x, y, roomWidth, roomHeight, columns, rows) {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    roomWidth <= 0 ||
    roomHeight <= 0 ||
    columns <= 0 ||
    rows <= 0 ||
    x < 0 ||
    y < 0 ||
    x >= roomWidth * columns ||
    y >= roomHeight * rows
  ) {
    return null;
  }

  return Math.floor(y / roomHeight) * columns + Math.floor(x / roomWidth);
}

export function isValidRoomGrid(rooms, columns, rows) {
  if (!Array.isArray(rooms) || columns <= 0 || rows <= 0 || rooms.length !== columns * rows) {
    return false;
  }

  const ids = new Set();
  const coordinates = new Set();
  for (const room of rooms) {
    if (
      !room ||
      typeof room.id !== "string" ||
      !room.id.trim() ||
      !Number.isInteger(room.column) ||
      !Number.isInteger(room.row) ||
      room.column < 0 ||
      room.column >= columns ||
      room.row < 0 ||
      room.row >= rows ||
      ids.has(room.id)
    ) {
      return false;
    }

    const coordinate = room.row * columns + room.column;
    if (coordinates.has(coordinate)) return false;
    ids.add(room.id);
    coordinates.add(coordinate);
  }

  return coordinates.size === columns * rows;
}
