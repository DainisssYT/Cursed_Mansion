import type { RoomDefinition } from "../data/rooms.js";

export function roomIndexAtPosition(
  x: number,
  y: number,
  roomWidth: number,
  roomHeight: number,
  columns: number,
  rows: number
): number | null;

export function isValidRoomGrid(
  rooms: readonly RoomDefinition[],
  columns: number,
  rows: number
): boolean;
