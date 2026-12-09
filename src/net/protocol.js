export const NETWORK_PROTOCOL_VERSION = 1;
export const ROOM_CODE_LENGTH = 4;
export const MAX_EXPLORERS = 3;
export const ROLES = Object.freeze({
  EXPLORER: "explorer",
  ENTITY: "entity",
  PENDING: "pending"
});

const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const INPUT_KEYS = Object.freeze([
  "up", "down", "left", "right", "sneak", "sprint", "interact", "drop",
  "flashlight", "map", "buy", "entityPulse",
  "revive", "bandage", "medkit", "buyBandage", "buyMedkit", "summonWisp", "hauntFurniture", "buyLingeringEcho", "buyWispHaste", "buyHauntReach",
  "buyInfluenceFlow", "buyDeeperReserves", "barricade", "rearrangeRooms"
]);

export function normalizeRoomCode(value) {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  if (code.length !== ROOM_CODE_LENGTH) return null;
  if ([...code].some((letter) => !ROOM_ALPHABET.includes(letter))) return null;
  return code;
}

export function generateRoomCode(random = Math.random) {
  return Array.from({ length: ROOM_CODE_LENGTH }, () => {
    const sample = Number(random());
    const safeSample = Number.isFinite(sample) ? Math.min(0.999999999, Math.max(0, sample)) : 0;
    return ROOM_ALPHABET[Math.floor(safeSample * ROOM_ALPHABET.length)];
  }).join("");
}

export function roomPeerId(roomCode) {
  const code = normalizeRoomCode(roomCode);
  return code ? "mansion-" + code.toLowerCase() : null;
}

function isRole(role) {
  return role === ROLES.EXPLORER || role === ROLES.ENTITY;
}

function safeDisplayName(value) {
  if (typeof value !== "string") return "Explorer";
  const name = value.replace(/[<>\u0000-\u001f]/g, "").trim().slice(0, 20);
  return name || "Explorer";
}

export function createJoinMessage(roleOrDisplayName, legacyDisplayName) {
  // Accept the old call shape for compatibility, but never transmit a
  // requested role. The host assigns every joining player's role.
  if (legacyDisplayName !== undefined && !isRole(roleOrDisplayName)) return null;
  const displayName = legacyDisplayName ?? roleOrDisplayName;
  return {
    version: NETWORK_PROTOCOL_VERSION,
    type: "join",
    displayName: safeDisplayName(displayName)
  };
}

export function createInputMessage(sequence, keys = {}) {
  if (!Number.isSafeInteger(sequence) || sequence < 0) return null;
  const safeKeys = {};
  for (const key of INPUT_KEYS) safeKeys[key] = keys[key] === true;
  return {
    version: NETWORK_PROTOCOL_VERSION,
    type: "input",
    sequence,
    keys: safeKeys
  };
}

export function isValidInputMessage(message) {
  if (!message || typeof message !== "object" || Array.isArray(message)) return false;
  if (message.version !== NETWORK_PROTOCOL_VERSION || message.type !== "input") return false;
  if (Object.keys(message).some((key) => !["version", "type", "sequence", "keys"].includes(key))) return false;
  if (!Number.isSafeInteger(message.sequence) || message.sequence < 0) return false;
  if (!message.keys || typeof message.keys !== "object" || Array.isArray(message.keys)) return false;

  const messageKeys = Object.keys(message.keys);
  if (messageKeys.some((key) => !INPUT_KEYS.includes(key))) return false;
  return INPUT_KEYS.every((key) => typeof message.keys[key] === "boolean");
}

export function createReadyMessage(ready = true) {
  return { version: NETWORK_PROTOCOL_VERSION, type: "ready", ready: ready === true };
}
export function isValidReadyMessage(message) {
  return Boolean(message && typeof message === "object" && !Array.isArray(message) &&
    message.version === NETWORK_PROTOCOL_VERSION && message.type === "ready" &&
    Object.keys(message).every((key) => ["version", "type", "ready"].includes(key)) &&
    typeof message.ready === "boolean");
}
export function createStartMessage() {
  return { version: NETWORK_PROTOCOL_VERSION, type: "start" };
}
export function isValidStartMessage(message) {
  return Boolean(message && typeof message === "object" && !Array.isArray(message) &&
    message.version === NETWORK_PROTOCOL_VERSION && message.type === "start" &&
    Object.keys(message).every((key) => ["version", "type"].includes(key)));
}

export function createRoleAssignmentMessage(role) {
  if (!isRole(role)) return null;
  return { version: NETWORK_PROTOCOL_VERSION, type: "role-assignment", role };
}

export function isValidRoleAssignmentMessage(message) {
  return Boolean(message && typeof message === "object" && !Array.isArray(message) &&
    message.version === NETWORK_PROTOCOL_VERSION && message.type === "role-assignment" &&
    Object.keys(message).every((key) => ["version", "type", "role"].includes(key)) &&
    isRole(message.role));
}

export function isValidJoinMessage(message) {
  return Boolean(
    message &&
    typeof message === "object" &&
    !Array.isArray(message) &&
    message.version === NETWORK_PROTOCOL_VERSION &&
    message.type === "join" &&
    Object.keys(message).every((key) => ["version", "type", "displayName"].includes(key)) &&
    typeof message.displayName === "string" &&
    message.displayName.length > 0 &&
    message.displayName.length <= 20
  );
}

// Host-side seat assignment. The host must call this before accepting a
// connection and store the returned role; clients never assign their own ID.
export function assignAvailableRole(players, requestedRole) {
  const list = Array.isArray(players) ? players : [];
  if (requestedRole === ROLES.PENDING) {
    // One host plus at most three guest candidates fits the existing four-seat
    // architecture: one Entity and up to three Explorers including the host.
    return list.length < MAX_EXPLORERS + 1 ? ROLES.PENDING : null;
  }
  if (!isRole(requestedRole)) return null;
  const entityCount = list.filter((player) => player?.role === ROLES.ENTITY).length;
  const explorerCount = list.filter((player) => player?.role === ROLES.EXPLORER).length;
  if (requestedRole === ROLES.ENTITY) return entityCount === 0 ? ROLES.ENTITY : null;
  return explorerCount < MAX_EXPLORERS ? ROLES.EXPLORER : null;
}

function pick(record, fields) {
  if (!record || typeof record !== "object") return null;
  const output = {};
  for (const field of fields) {
    const value = record[field];
    if (value !== undefined && value !== null &&
      (typeof value === "string" || typeof value === "boolean" || Number.isFinite(value))) {
      output[field] = value;
    }
  }
  return output;
}

function pickList(records, fields) {
  if (!Array.isArray(records)) return [];
  return records.map((record) => pick(record, fields)).filter(Boolean);
}

// Build snapshots from allowlisted fields only. In particular, the Entity
// snapshot has no players array, player coordinates, inventory, or health.
export function createRoleFilteredSnapshot(state, viewerRole) {
  if (!state || typeof state !== "object" || !isRole(viewerRole)) return null;

  const snapshot = {
    version: NETWORK_PROTOCOL_VERSION,
    type: "snapshot",
    sequence: Number.isSafeInteger(state.sequence) && state.sequence >= 0 ? state.sequence : 0,
    serverTime: Number.isFinite(state.serverTime) ? state.serverTime : 0,
    remainingMs: Number.isFinite(state.remainingMs) ? Math.max(0, state.remainingMs) : 0,
    rooms: pickList(state.rooms, ["id", "name", "row", "column", "wing", "index", "type", "shape", "locked", "unfamiliar", "exitCount"]),
    doors: pickList(state.doors, ["id", "from", "to", "direction", "orientation", "kind", "open", "locked", "barricadedUntil", "x", "y", "width"]),
    worldSeed: Number.isSafeInteger(state.worldSeed) ? state.worldSeed >>> 0 : 0,
    noiseDots: pickList(state.noiseDots, ["id", "x", "y", "intensity", "expiresAt"])
  };

  if (viewerRole === ROLES.EXPLORER) {
    snapshot.players = pickList(state.players, [
      "id", "name", "x", "y", "health", "lifeState",
      "downedMsRemaining", "respawnMsRemaining", "protectionMsRemaining",
      "stunMsRemaining", "bandages", "medkits", "stamina", "status", "carryingId"
    ]);
    snapshot.loot = pickList(state.loot, ["id", "x", "y", "kind", "state", "carrierId", "lightRevealed"]);
    snapshot.teamMoney = Number.isFinite(state.teamMoney) ? Math.max(0, state.teamMoney) : 0;
    snapshot.gateUnlocked = state.gateUnlocked === true;
    snapshot.securedRelics = Number.isInteger(state.securedRelics) ? Math.max(0, state.securedRelics) : 0;
    snapshot.gameEnded = state.gameEnded === true;
    snapshot.explorersWon = state.explorersWon === true;
    snapshot.discoveredRooms = Array.isArray(state.discoveredRooms)
      ? state.discoveredRooms.filter((id) => typeof id === "string" || Number.isInteger(id))
      : [];
    snapshot.visibleThreats = pickList(state.visibleThreats, ["id", "kind", "x", "y", "state", "expiresAt", "dx", "dy", "length", "width", "warningEndsAt", "chargeEndsAt"]);
  } else {
    snapshot.temporarySpots = pickList(state.temporarySpots, ["id", "x", "y", "expiresAt"]);
    snapshot.entityThreats = pickList(state.entityThreats, [
      "id", "kind", "x", "y", "dx", "dy", "length", "width", "state",
      "warningEndsAt", "chargeEndsAt", "expiresAt"
    ]);
    snapshot.entityResources = pick(state.entityResources, [
      "influence", "influenceCap", "dread", "dreadEarned",
      "lingeringEcho", "wispHaste", "hauntReach",
      "influenceFlowLevel", "deeperReservesLevel",
      "wispCooldownMsRemaining", "hauntedFurnitureCooldownMsRemaining",
      "barricadeCooldownMsRemaining", "rearrangeRoomsCooldownMsRemaining"
    ]);
    snapshot.gameEnded = state.gameEnded === true;
  }

  return snapshot;
}
