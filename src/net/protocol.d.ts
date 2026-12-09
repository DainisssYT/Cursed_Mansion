export const NETWORK_PROTOCOL_VERSION: number;
export const ROOM_CODE_LENGTH: number;
export const MAX_EXPLORERS: number;
export const ROLES: Readonly<{
  EXPLORER: "explorer";
  ENTITY: "entity";
  PENDING: "pending";
}>;

export interface InputKeys {
  up?: boolean;
  down?: boolean;
  left?: boolean;
  right?: boolean;
  sneak?: boolean;
  sprint?: boolean;
  interact?: boolean;
  drop?: boolean;
  flashlight?: boolean;
  map?: boolean;
  buy?: boolean;
  entityPulse?: boolean;
  revive?: boolean;
  bandage?: boolean;
  medkit?: boolean;
  buyBandage?: boolean;
  buyMedkit?: boolean;
  summonWisp?: boolean;
  hauntFurniture?: boolean;
  buyLingeringEcho?: boolean;
  buyWispHaste?: boolean;
  buyHauntReach?: boolean;
  buyInfluenceFlow?: boolean;
  buyDeeperReserves?: boolean;
  barricade?: boolean;
  rearrangeRooms?: boolean;
}

export interface NetworkInputMessage {
  version: number;
  type: "input";
  sequence: number;
  keys: Required<InputKeys>;
}

export function normalizeRoomCode(value: unknown): string | null;
export function generateRoomCode(random?: () => number): string;
export function roomPeerId(roomCode: unknown): string | null;
export function createJoinMessage(displayName: string): {
  version: number;
  type: "join";
  displayName: string;
};
export function createJoinMessage(legacyRole: "explorer" | "entity", displayName: string): {
  version: number;
  type: "join";
  displayName: string;
} | null;
export function createReadyMessage(ready?: boolean): { version: number; type: "ready"; ready: boolean };
export function isValidReadyMessage(message: unknown): boolean;
export function createStartMessage(): { version: number; type: "start" };
export function isValidStartMessage(message: unknown): boolean;
export function createRoleAssignmentMessage(role: "explorer" | "entity"): { version: number; type: "role-assignment"; role: "explorer" | "entity" } | null;
export function isValidRoleAssignmentMessage(message: unknown): boolean;
export function createInputMessage(sequence: number, keys?: InputKeys): NetworkInputMessage | null;
export function isValidInputMessage(message: unknown): message is NetworkInputMessage;
export function isValidJoinMessage(message: unknown): boolean;
export function assignAvailableRole(
  players: Array<{ role?: string }> | null | undefined,
  requestedRole: string
): "pending" | "explorer" | "entity" | null;
export function createRoleFilteredSnapshot(state: Record<string, unknown>, viewerRole: string): Record<string, unknown> | null;
