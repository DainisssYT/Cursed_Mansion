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


export type MansionRoomType = "normal" | "corridor" | "t-junction" | "locked";

export interface GeneratedRoom {
  id: string;
  name: string;
  wing: string;
  readonly column: number;
  readonly row: number;
  readonly index: number;
  type: MansionRoomType;
  shape: "rectangular" | "corridor" | "T";
  locked: boolean;
  unfamiliar: boolean;
  readonly exitCount: number;
}

export interface LayoutDoorDefinition {
  readonly id: string;
  readonly from: number;
  readonly to: number;
  readonly direction: "east" | "south";
  readonly orientation: "vertical" | "horizontal";
  kind: "normal" | "gate" | "locked-room";
  open: boolean;
  locked: boolean;
  barricadedUntil: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

export interface GeneratedWorldLayout {
  readonly seed: number;
  readonly columns: number;
  readonly rows: number;
  readonly roomWidth: number;
  readonly roomHeight: number;
  readonly doorWidth: number;
  readonly gateColumn: number;
  readonly entranceRoomIndex: number;
  rooms: GeneratedRoom[];
  doors: LayoutDoorDefinition[];
  lockedRoomIndex: number;
}

export function generateWorldLayout(
  seed: number,
  roomDefinitions: readonly RoomDefinition[],
  config?: {
    columns?: number;
    rows?: number;
    roomWidth?: number;
    roomHeight?: number;
    doorWidth?: number;
    gateColumn?: number;
  }
): GeneratedWorldLayout;

export interface RoomPassageRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RoomPassageGeometry {
  connectedSides: Array<"north" | "south" | "east" | "west">;
  floorRects: RoomPassageRect[];
  wallRects: RoomPassageRect[];
}

export function getRoomPassageGeometry(
  layout: GeneratedWorldLayout,
  roomIndex: number,
  options?: { wallThickness?: number; laneWidth?: number }
): RoomPassageGeometry | null;

export function swapGeneratedRooms(
  layout: GeneratedWorldLayout,
  firstIndex: number,
  secondIndex: number,
  gateUnlocked?: boolean
): { firstIndex: number; secondIndex: number; firstRoom: GeneratedRoom; secondRoom: GeneratedRoom } | null;

export function getReachableRoomIndices(
  layout: GeneratedWorldLayout,
  canPassDoor?: (door: LayoutDoorDefinition) => boolean
): number[];
