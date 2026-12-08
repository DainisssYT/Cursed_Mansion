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


const ROOM_DIRECTIONS = Object.freeze([
  { column: 0, row: -1, direction: "north" },
  { column: 1, row: 0, direction: "east" },
  { column: 0, row: 1, direction: "south" },
  { column: -1, row: 0, direction: "west" }
]);

function createSeededRandom(seed) {
  let state = Number(seed) >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(items, random) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [result[index], result[target]] = [result[target], result[index]];
  }
  return result;
}

function edgeKey(first, second) {
  return first < second ? first + "-" + second : second + "-" + first;
}

/**
 * Create a deterministic, connected room graph for a fixed-size floor.
 * Every room is part of a randomized spanning tree, with optional loops added
 * afterwards. Doors begin closed; gate and locked-room doors need a gate key.
 */
export function generateWorldLayout(seed, roomDefinitions, config = {}) {
  const columns = Number.isInteger(config.columns) && config.columns > 0 ? config.columns : 4;
  const rows = Number.isInteger(config.rows) && config.rows > 0 ? config.rows : 3;
  const roomWidth = Number.isFinite(config.roomWidth) && config.roomWidth > 0 ? config.roomWidth : 420;
  const roomHeight = Number.isFinite(config.roomHeight) && config.roomHeight > 0 ? config.roomHeight : 300;
  const doorWidth = Number.isFinite(config.doorWidth) && config.doorWidth > 0 ? config.doorWidth : 80;
  const gateColumn = Number.isInteger(config.gateColumn)
    ? Math.max(1, Math.min(columns - 1, config.gateColumn))
    : columns - 1;
  const safeSeed = Number(seed) >>> 0;

  if (!isValidRoomGrid(roomDefinitions, columns, rows)) {
    throw new Error("Cannot generate a mansion layout from an invalid room grid.");
  }

  const random = createSeededRandom(safeSeed);
  const byCoordinate = new Map(roomDefinitions.map((room, index) => [
    room.row * columns + room.column,
    { ...room, index }
  ]));
  const neighbors = (index) => {
    const room = roomDefinitions[index];
    return ROOM_DIRECTIONS.flatMap((step) => {
      const column = room.column + step.column;
      const row = room.row + step.row;
      if (column < 0 || column >= columns || row < 0 || row >= rows) return [];
      const next = byCoordinate.get(row * columns + column);
      return next ? [{ index: next.index, direction: step.direction }] : [];
    });
  };

  const possibleEdges = [];
  for (let index = 0; index < roomDefinitions.length; index += 1) {
    for (const neighbor of neighbors(index)) {
      if (neighbor.index > index) {
        possibleEdges.push({ from: index, to: neighbor.index, direction: neighbor.direction });
      }
    }
  }

  // Randomized depth-first spanning tree: every room remains reachable from
  // the entrance, regardless of which optional doors this seed adds.
  const visited = new Set([0]);
  const stack = [0];
  const chosen = new Map();
  while (stack.length > 0) {
    const current = stack[stack.length - 1];
    const candidates = shuffled(
      neighbors(current).filter((neighbor) => !visited.has(neighbor.index)),
      random
    );
    if (candidates.length === 0) {
      stack.pop();
      continue;
    }
    const next = candidates[0];
    const from = Math.min(current, next.index);
    const to = Math.max(current, next.index);
    const direction = roomDefinitions[from].column !== roomDefinitions[to].column ? "east" : "south";
    chosen.set(edgeKey(from, to), { from, to, direction });
    visited.add(next.index);
    stack.push(next.index);
  }

  // Add a few loops so exploration has meaningful route choices rather than a
  // single long maze. The probability is fixed and is part of the generator.
  for (const edge of shuffled(possibleEdges, random)) {
    if (!chosen.has(edgeKey(edge.from, edge.to)) && random() < 0.28) {
      chosen.set(edgeKey(edge.from, edge.to), edge);
    }
  }

  const degree = new Array(roomDefinitions.length).fill(0);
  for (const edge of chosen.values()) {
    degree[edge.from] += 1;
    degree[edge.to] += 1;
  }

  // Guarantee a three-way junction even for seeds whose spanning tree is a
  // simple chain. This is a property of the map, not a room-name special case.
  if (!degree.some((value, index) => value >= 3 && roomDefinitions[index].column !== gateColumn)) {
    const junctionEdge = shuffled(possibleEdges, random).find((edge) =>
      !chosen.has(edgeKey(edge.from, edge.to)) &&
      (degree[edge.from] >= 2 || degree[edge.to] >= 2) &&
      roomDefinitions[edge.from].column !== gateColumn &&
      roomDefinitions[edge.to].column !== gateColumn
    );
    if (junctionEdge) {
      chosen.set(edgeKey(junctionEdge.from, junctionEdge.to), junctionEdge);
      degree[junctionEdge.from] += 1;
      degree[junctionEdge.to] += 1;
    }
  }

  // A locked room is placed before the sealed wing. This keeps it distinct
  // from the wing gate and guarantees both special locks can be represented.
  const lockedCandidates = roomDefinitions
    .map((room, index) => ({ room, index }))
    .filter(({ room }) =>
      room.column === Math.max(1, gateColumn - 2) && room.row !== rows - 1
    );
  const lockedRoomIndex = lockedCandidates.length
    ? lockedCandidates[Math.floor(random() * lockedCandidates.length)].index
    : -1;
  const junctionCandidates = roomDefinitions
    .map((room, index) => ({ room, index }))
    .filter(({ index, room }) => degree[index] >= 3 && index !== lockedRoomIndex && room.column !== gateColumn);
  const junctionRoomIndex = junctionCandidates.length
    ? junctionCandidates[Math.floor(random() * junctionCandidates.length)].index
    : -1;
  const corridorCandidates = shuffled(
    roomDefinitions
      .map((room, index) => ({ room, index }))
      .filter(({ index, room }) =>
        degree[index] >= 2 && index !== 0 &&
        index !== lockedRoomIndex && index !== junctionRoomIndex &&
        room.column !== gateColumn
      ),
    random
  );
  const corridorRoomIndices = new Set(corridorCandidates.slice(0, Math.min(2, corridorCandidates.length)).map(({ index }) => index));

  const generatedRooms = roomDefinitions.map((room, index) => {
    const type = index === lockedRoomIndex
      ? "locked"
      : index === junctionRoomIndex
        ? "t-junction"
        : corridorRoomIndices.has(index)
          ? "corridor"
          : "normal";
    return {
      ...room,
      index,
      type,
      shape: type === "t-junction" ? "T" : type === "corridor" ? "corridor" : "rectangular",
      locked: type === "locked",
      unfamiliar: false,
      exitCount: degree[index]
    };
  });

  const doors = [...chosen.values()].map((edge) => {
    const first = roomDefinitions[edge.from];
    const second = roomDefinitions[edge.to];
    const isGate = first.column === gateColumn - 1 && second.column === gateColumn;
    const isLockedRoom = edge.from === lockedRoomIndex || edge.to === lockedRoomIndex;
    const kind = isGate ? "gate" : isLockedRoom ? "locked-room" : "normal";
    const orientation = first.column !== second.column ? "vertical" : "horizontal";
    return {
      id: "door-" + edgeKey(edge.from, edge.to),
      from: edge.from,
      to: edge.to,
      direction: edge.direction,
      orientation,
      kind,
      open: false,
      locked: kind !== "normal",
      barricadedUntil: 0,
      x: orientation === "vertical"
        ? Math.max(first.column, second.column) * roomWidth
        : (first.column + 0.5) * roomWidth,
      y: orientation === "vertical"
        ? (first.row + 0.5) * roomHeight
        : Math.max(first.row, second.row) * roomHeight,
      width: doorWidth
    };
  }).sort((a, b) => a.from - b.from || a.to - b.to);

  const reachable = getReachableRoomIndices({ rooms: generatedRooms, doors }, () => true);
  if (reachable.length !== roomDefinitions.length) {
    throw new Error("Generated mansion layout is disconnected.");
  }

  return {
    seed: safeSeed,
    columns,
    rows,
    roomWidth,
    roomHeight,
    doorWidth,
    gateColumn,
    entranceRoomIndex: roomDefinitions.findIndex((room) =>
      room.column === Math.max(0, Math.floor(columns / 2) - 1) && room.row === rows - 1
    ),
    rooms: generatedRooms,
    doors,
    lockedRoomIndex
  };
}

/**
 * Exchange the room identities and templates at two unoccupied grid cells.
 * Door openings stay attached to the grid so the connected passage graph is
 * preserved. The locked-room designation moves with its room; special doors
 * are recalculated and remain locked until the host has purchased the gate key.
 */
export function swapGeneratedRooms(layout, firstIndex, secondIndex, gateUnlocked = false) {
  if (!layout || !Array.isArray(layout.rooms) || !Array.isArray(layout.doors) ||
    !Number.isInteger(firstIndex) || !Number.isInteger(secondIndex) ||
    firstIndex < 0 || secondIndex < 0 ||
    firstIndex >= layout.rooms.length || secondIndex >= layout.rooms.length ||
    firstIndex === secondIndex) {
    return null;
  }

  const first = layout.rooms[firstIndex];
  const second = layout.rooms[secondIndex];
  const identityFields = ["id", "name", "wing", "type", "shape", "locked"];
  for (const field of identityFields) {
    const value = first[field];
    first[field] = second[field];
    second[field] = value;
  }

  if (layout.lockedRoomIndex === firstIndex) layout.lockedRoomIndex = secondIndex;
  else if (layout.lockedRoomIndex === secondIndex) layout.lockedRoomIndex = firstIndex;

  first.unfamiliar = true;
  second.unfamiliar = true;

  for (const door of layout.doors) {
    const from = layout.rooms[door.from];
    const to = layout.rooms[door.to];
    const isGate = from.column === layout.gateColumn - 1 && to.column === layout.gateColumn;
    const isLockedRoom = door.from === layout.lockedRoomIndex || door.to === layout.lockedRoomIndex;
    door.kind = isGate ? "gate" : isLockedRoom ? "locked-room" : "normal";
    door.locked = !gateUnlocked && door.kind !== "normal";

    if (door.kind === "gate" && gateUnlocked) {
      door.open = true;
      door.barricadedUntil = 0;
    } else if (door.locked) {
      door.open = false;
      door.barricadedUntil = 0;
    }
  }

  return { firstIndex, secondIndex, firstRoom: first, secondRoom: second };
}

export function getReachableRoomIndices(layout, canPassDoor = (door) => door.open === true) {
  if (!layout || !Array.isArray(layout.rooms) || !Array.isArray(layout.doors) || layout.rooms.length === 0) {
    return [];
  }
  const visited = new Set([layout.entranceRoomIndex ?? 0]);
  const queue = [...visited];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    for (const door of layout.doors) {
      if (!canPassDoor(door)) continue;
      const next = door.from === current ? door.to : door.to === current ? door.from : null;
      if (next !== null && !visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return [...visited].sort((a, b) => a - b);
}
