export const NETWORK_PROTOCOL_VERSION: number;
export const ROOM_CODE_LENGTH: number;
export const MAX_EXPLORERS: number;
export const ROLES: Readonly<{
  EXPLORER: "explorer";
  ENTITY: "entity";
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
export function createJoinMessage(role: "explorer" | "entity", displayName: string): {
  version: number;
  type: "join";
  role: "explorer" | "entity";
  displayName: string;
} | null;
export function createInputMessage(sequence: number, keys?: InputKeys): NetworkInputMessage | null;
export function isValidInputMessage(message: unknown): message is NetworkInputMessage;
export function isValidJoinMessage(message: unknown): boolean;
export function assignAvailableRole(
  players: Array<{ role?: string }> | null | undefined,
  requestedRole: string
): "explorer" | "entity" | null;
export function createRoleFilteredSnapshot(state: Record<string, unknown>, viewerRole: string): Record<string, unknown> | null;

export interface NetworkAbilityMessage {
  version: number;
  type: "ability";
  sequence: number;
  ability: "barricade";
  targetX: number;
  targetY: number;
}

export function createAbilityMessage(
  sequence: number,
  ability: "barricade",
  target: { x: number; y: number }
): NetworkAbilityMessage | null;

export function isValidAbilityMessage(message: unknown): message is NetworkAbilityMessage;
