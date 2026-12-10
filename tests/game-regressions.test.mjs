import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { ROOMS } from "../src/data/rooms.js";
import { generateWorldLayout, getReachableRoomIndices, getRoomPassageGeometry, isValidRoomGrid, roomIndexAtPosition, swapGeneratedRooms } from "../src/game/worldLayout.js";
import {
  buildVisibilityPolygon,
  castRayToWall,
  isPointBlockedByWalls
} from "../src/game/visibility.js";
import { withReadableTextPadding } from "../src/client/ui/textStyle.js";
import { EventEmitter } from "node:events";
import { PeerRoom } from "../src/net/peerRoom.js";
import { canSprint, updateStamina } from "../src/game/stamina.js";
import { restartSceneIfEnded } from "../src/game/runLifecycle.js";
import { getPressedNetworkActions } from "../src/game/networkActions.js";
import { getEchoPulseTarget } from "../src/game/entitySignals.js";
import { getNoiseCadence } from "../src/game/noiseCadence.js";
import {
  createEntityProgressionState,
  gainEntityDread,
  getEntityPassiveEffects,
  getEntityUpgradeEffects,
  purchaseEntityPassive,
  purchaseEntityUpgrade
} from "../src/game/entityProgression.js";
import {
  canWispHit,
  createWispState,
  findNearestWispNoise,
  getWispNextPosition,
  recordWispHit
} from "../src/game/wisp.js";
import {
  getHauntedFurnitureLane,
  isWithinHauntedFurnitureSweep
} from "../src/game/hauntedFurniture.js";
import { claimLoot, dropLoot, secureLoot } from "../src/game/teamLoot.js";
import { getDropPosition } from "../src/game/lootDrop.js";
import {
  LIFE_STATES,
  addStun,
  createHealthState,
  damageHealth,
  healHealthState,
  reviveHealthState,
  tickHealthState
} from "../src/game/health.js";
import {
  assignAvailableRole,
  createInputMessage,
  createJoinMessage,
  createReadyMessage,
  createStartMessage,
  createRoleAssignmentMessage,
  isValidRoleAssignmentMessage,
  isValidReadyMessage,
  isValidStartMessage,
  createRoleFilteredSnapshot,
  generateRoomCode,
  isValidInputMessage,
  isValidJoinMessage,
  normalizeRoomCode,
  roomPeerId,
  ROLES
} from "../src/net/protocol.js";


class FakeDataConnection extends EventEmitter {
  constructor(peer) {
    super();
    this.peer = peer;
    this.open = false;
    this.other = null;
  }

  send(data) {
    if (!this.open || !this.other?.open) throw new Error("Connection is closed.");
    this.other.emit("data", data);
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.emit("close");
    if (this.other?.open) {
      this.other.open = false;
      this.other.emit("close");
    }
  }
}

class FakePeer extends EventEmitter {
  static peers = new Map();
  static nextId = 0;

  constructor(id) {
    super();
    this.id = id || "guest-" + (++FakePeer.nextId);
    this.open = false;
    queueMicrotask(() => {
      if (FakePeer.peers.has(this.id)) {
        const error = new Error("Peer ID is already in use.");
        error.type = "unavailable-id";
        this.emit("error", error);
        return;
      }
      FakePeer.peers.set(this.id, this);
      this.open = true;
      this.emit("open", this.id);
    });
  }

  connect(peerId) {
    const remotePeer = FakePeer.peers.get(peerId);
    const localConnection = new FakeDataConnection(peerId);
    const remoteConnection = new FakeDataConnection(this.id);
    localConnection.other = remoteConnection;
    remoteConnection.other = localConnection;

    queueMicrotask(() => {
      if (!remotePeer) {
        const error = new Error("Could not connect to peer.");
        error.type = "peer-unavailable";
        localConnection.emit("error", error);
        return;
      }
      localConnection.open = true;
      remoteConnection.open = true;
      remotePeer.emit("connection", remoteConnection);
      localConnection.emit("open");
    });
    return localConnection;
  }

  destroy() {
    FakePeer.peers.delete(this.id);
    this.open = false;
    this.emit("close");
  }
}

const columns = 4;
const rows = 3;
const roomWidth = 420;
const roomHeight = 300;

test("the mansion data fills a unique 4 by 3 room grid", () => {
  assert.equal(ROOMS.length, 12);
  assert.equal(isValidRoomGrid(ROOMS, columns, rows), true);
  assert.equal(new Set(ROOMS.map((room) => room.id)).size, 12);
  assert.equal(ROOMS.filter((room) => room.wing === "Sealed Wing").length, 3);
});

test("seeded mansion layouts are deterministic and include connected room types", () => {
  const config = {
    columns,
    rows,
    roomWidth,
    roomHeight,
    doorWidth: 80,
    gateColumn: columns - 1
  };
  const layout = generateWorldLayout(123456, ROOMS, config);
  assert.deepEqual(generateWorldLayout(123456, ROOMS, config), layout);
  assert.equal(layout.rooms.length, ROOMS.length);
  assert.ok(layout.rooms.some((room) => room.type === "corridor"));
  assert.ok(layout.rooms.some((room) => room.type === "t-junction" && room.exitCount === 3));
  assert.ok(layout.rooms.filter((room) => room.type === "corridor").every((room) => room.exitCount === 2));
  assert.ok(layout.rooms.some((room) => room.type === "locked" && room.locked));
  assert.ok(layout.doors.every((door) => door.open === false));
  assert.ok(layout.doors.some((door) => door.kind === "gate" && door.locked));
  assert.equal(layout.entranceRoomIndex, 9);
  assert.deepEqual(getReachableRoomIndices(layout, () => true), ROOMS.map((_, index) => index));
  assert.notDeepEqual(
    generateWorldLayout(7654321, ROOMS, config).doors.map((door) => door.id),
    layout.doors.map((door) => door.id)
  );
});

test("room rearrangement swaps templates, moves the locked-room rule, and preserves connected reachability", () => {
  const layout = generateWorldLayout(20261208, ROOMS, {
    columns, rows, roomWidth, roomHeight, doorWidth: 80, gateColumn: columns - 1
  });
  const firstIndex = layout.rooms.findIndex((room, index) =>
    layout.rooms.some((other, otherIndex) => otherIndex > index && other.exitCount === room.exitCount)
  );
  const secondIndex = layout.rooms.findIndex((room, index) =>
    index > firstIndex && room.exitCount === layout.rooms[firstIndex].exitCount
  );
  assert.ok(firstIndex >= 0 && secondIndex >= 0, "seed has two rooms with a compatible passage count");
  const first = { id: layout.rooms[firstIndex].id, name: layout.rooms[firstIndex].name, wing: layout.rooms[firstIndex].wing };
  const second = { id: layout.rooms[secondIndex].id, name: layout.rooms[secondIndex].name, wing: layout.rooms[secondIndex].wing };
  const firstPosition = { column: layout.rooms[firstIndex].column, row: layout.rooms[firstIndex].row };
  const secondPosition = { column: layout.rooms[secondIndex].column, row: layout.rooms[secondIndex].row };
  const result = swapGeneratedRooms(layout, firstIndex, secondIndex, false);
  assert.ok(result);
  assert.deepEqual(
    { id: layout.rooms[firstIndex].id, name: layout.rooms[firstIndex].name, wing: layout.rooms[firstIndex].wing },
    second
  );
  assert.deepEqual(
    { id: layout.rooms[secondIndex].id, name: layout.rooms[secondIndex].name, wing: layout.rooms[secondIndex].wing },
    first
  );
  assert.deepEqual(
    { column: layout.rooms[firstIndex].column, row: layout.rooms[firstIndex].row },
    firstPosition
  );
  assert.deepEqual(
    { column: layout.rooms[secondIndex].column, row: layout.rooms[secondIndex].row },
    secondPosition
  );
  assert.equal(layout.rooms[firstIndex].unfamiliar, true);
  assert.equal(layout.rooms[secondIndex].unfamiliar, true);
  assert.equal(layout.doors.filter((door) => door.kind === "gate").every((door) => door.locked), true);
  const reachable = getReachableRoomIndices(layout, () => true);
  assert.equal(reachable.length, ROOMS.length);
  assert.ok(reachable.includes(3), "gallery relic location remains reachable after a swap");
  assert.ok(reachable.includes(11), "chapel relic location remains reachable after a swap");
  assert.equal(swapGeneratedRooms(layout, firstIndex, firstIndex, false), null);
  assert.equal(swapGeneratedRooms(layout, -1, secondIndex, false), null);
  const incompatibleIndex = layout.rooms.findIndex((room) => room.exitCount !== layout.rooms[firstIndex].exitCount);
  if (incompatibleIndex >= 0) assert.equal(swapGeneratedRooms(layout, firstIndex, incompatibleIndex, false), null);
});

test("room rearrangement keeps the gate open after key purchase", () => {
  const layout = generateWorldLayout(303, ROOMS, {
    columns, rows, roomWidth, roomHeight, doorWidth: 80, gateColumn: columns - 1
  });
  for (const door of layout.doors) {
    if (door.kind === "gate") {
      door.open = true;
      door.locked = false;
    }
  }
  const firstIndex = layout.rooms.findIndex((room, index) =>
    layout.rooms.some((other, otherIndex) => otherIndex > index && other.exitCount === room.exitCount)
  );
  const secondIndex = layout.rooms.findIndex((room, index) =>
    index > firstIndex && room.exitCount === layout.rooms[firstIndex].exitCount
  );
  assert.ok(firstIndex >= 0 && secondIndex >= 0);
  assert.ok(swapGeneratedRooms(layout, firstIndex, secondIndex, true));
  assert.ok(layout.doors.filter((door) => door.kind === "gate").every((door) => door.open && !door.locked));
  assert.equal(getReachableRoomIndices(layout, () => true).length, ROOMS.length);
});

test("many seeds always leave both relic rooms reachable after required locks are unlocked", () => {
  const config = { columns, rows, roomWidth, roomHeight, gateColumn: columns - 1 };
  for (let seed = 0; seed < 100; seed += 1) {
    const layout = generateWorldLayout(seed, ROOMS, config);
    const junctionIndex = layout.rooms.findIndex((room) => room.type === "t-junction");
    assert.ok(junctionIndex >= 0 && layout.rooms[junctionIndex].exitCount === 3, "seed " + seed + " has a true T-junction");
    const junctionGeometry = getRoomPassageGeometry(layout, junctionIndex);
    assert.equal(junctionGeometry.floorRects.length, 2, "seed " + seed + " T-junction has three joined floor arms");
    assert.equal(junctionGeometry.wallRects.length, 7, "seed " + seed + " T-junction has correctly opened collision walls");
    for (const room of layout.rooms.filter((entry) => entry.type === "corridor")) {
      assert.equal(room.exitCount, 2, "seed " + seed + " corridors have exactly two exits");
      assert.ok(getRoomPassageGeometry(layout, room.index).floorRects.length >= 1);
    }
    const reachable = getReachableRoomIndices(layout, () => true);
    assert.ok(reachable.includes(3), "gallery relic room must be reachable for seed " + seed);
    assert.ok(reachable.includes(11), "chapel relic room must be reachable for seed " + seed);
    assert.equal(reachable.length, ROOMS.length);
    assert.ok(layout.doors.some((door) => door.kind === "gate"));
  }
});

test("corridor and T-junction geometry has connected floors and collision walls", () => {
  const corridorLayout = {
    roomWidth: 420,
    roomHeight: 300,
    rooms: [
      { index: 0, column: 0, row: 0, type: "normal" },
      { index: 1, column: 1, row: 0, type: "corridor" },
      { index: 2, column: 2, row: 0, type: "normal" }
    ],
    doors: [{ from: 0, to: 1 }, { from: 1, to: 2 }]
  };
  const corridor = getRoomPassageGeometry(corridorLayout, 1);
  assert.deepEqual(new Set(corridor.connectedSides), new Set(["west", "east"]));
  assert.equal(corridor.floorRects.length, 1);
  assert.equal(corridor.floorRects[0].width, 420 - 40);
  assert.equal(corridor.floorRects[0].height, 76);
  assert.equal(corridor.wallRects.length, 2);
  assert.ok(corridor.wallRects.every((wall) => wall.width > 300 && wall.height === 20));

  const junctionLayout = {
    roomWidth: 420,
    roomHeight: 300,
    rooms: [
      { index: 0, column: 0, row: 0, type: "normal" },
      { index: 1, column: 1, row: 0, type: "normal" },
      { index: 2, column: 2, row: 0, type: "normal" },
      { index: 3, column: 0, row: 1, type: "normal" },
      { index: 4, column: 1, row: 1, type: "t-junction" },
      { index: 5, column: 2, row: 1, type: "normal" },
      { index: 6, column: 0, row: 2, type: "normal" },
      { index: 7, column: 1, row: 2, type: "normal" },
      { index: 8, column: 2, row: 2, type: "normal" }
    ],
    doors: [{ from: 1, to: 4 }, { from: 4, to: 7 }, { from: 4, to: 5 }]
  };
  const junction = getRoomPassageGeometry(junctionLayout, 4);
  assert.deepEqual(new Set(junction.connectedSides), new Set(["north", "south", "east"]));
  assert.equal(junction.floorRects.length, 2);
  assert.equal(junction.wallRects.length, 7);
  assert.ok(junction.floorRects.some((rect) => rect.height === 76 && rect.width === 228));
  assert.ok(junction.floorRects.some((rect) => rect.width === 76 && rect.height === 260));
  assert.equal(getRoomPassageGeometry(junctionLayout, 0), null);
});

test("room indexing works across all rows and columns", () => {
  assert.equal(roomIndexAtPosition(210, 150, roomWidth, roomHeight, columns, rows), 0);
  assert.equal(roomIndexAtPosition(1_050, 450, roomWidth, roomHeight, columns, rows), 6);
  assert.equal(roomIndexAtPosition(1_470, 750, roomWidth, roomHeight, columns, rows), 11);
  assert.equal(roomIndexAtPosition(420, 300, roomWidth, roomHeight, columns, rows), 5);
});

test("room indexing rejects the van area and positions outside the mansion", () => {
  assert.equal(roomIndexAtPosition(-1, 50, roomWidth, roomHeight, columns, rows), null);
  assert.equal(roomIndexAtPosition(0, 900, roomWidth, roomHeight, columns, rows), null);
  assert.equal(roomIndexAtPosition(1_680, 899, roomWidth, roomHeight, columns, rows), null);
  assert.equal(roomIndexAtPosition(100, 100, 0, roomHeight, columns, rows), null);
});

test("room-grid validation rejects gaps, duplicate cells, and duplicate ids", () => {
  const duplicateCell = [...ROOMS.slice(0, 11), { ...ROOMS[11], column: 2, row: 2 }];
  const duplicateId = [...ROOMS.slice(0, 11), { ...ROOMS[11], id: ROOMS[0].id }];
  assert.equal(isValidRoomGrid(ROOMS.slice(0, 11), columns, rows), false);
  assert.equal(isValidRoomGrid(duplicateCell, columns, rows), false);
  assert.equal(isValidRoomGrid(duplicateId, columns, rows), false);
});

test("ray casting stops at the near face of an axis-aligned wall", () => {
  const wall = { left: 75, top: -20, right: 90, bottom: 20 };
  assert.equal(castRayToWall(0, 0, 1, 0, wall, 200), 75);
  assert.equal(castRayToWall(0, 30, 1, 0, wall, 200), 200);
  assert.equal(castRayToWall(0, 0, 0, 1, wall, 200), 200);
});

test("a flashlight visibility polygon starts at its emitter and is range limited", () => {
  const origin = { x: 20, y: 30 };
  const range = 220;
  const polygon = buildVisibilityPolygon(origin.x, origin.y, range, -Math.PI / 6, Math.PI / 3, 64, []);

  assert.deepEqual(polygon[0], origin);
  assert.ok(polygon.length > 60);
  for (const point of polygon.slice(1)) {
    assert.ok(Math.hypot(point.x - origin.x, point.y - origin.y) <= range + 1e-6);
  }
});

test("the center flashlight ray terminates on the first wall", () => {
  const wall = { left: 75, top: -20, right: 90, bottom: 20 };
  const polygon = buildVisibilityPolygon(0, 0, 220, -Math.PI / 6, Math.PI / 3, 64, [wall]);
  const centerRay = polygon.slice(1).find((point) => Math.abs(point.y) < 1e-6);

  assert.ok(centerRay, "expected a ray along the center of the flashlight cone");
  assert.ok(Math.abs(centerRay.x - 75) < 1e-6);
});

test("wall occlusion hides targets behind walls but not targets in open space", () => {
  const wall = { left: 75, top: -20, right: 90, bottom: 20 };
  assert.equal(isPointBlockedByWalls(0, 0, 120, 0, [wall]), true);
  assert.equal(isPointBlockedByWalls(0, 0, 50, 0, [wall]), false);
  assert.equal(isPointBlockedByWalls(0, 0, 120, 0, []), false);
});

test("all scene-created text has a shared readable padding wrapper", async () => {
  for (const path of [
    new URL("../src/client/scenes/ExploreScene.ts", import.meta.url),
    new URL("../src/client/scenes/MenuScene.ts", import.meta.url)
  ]) {
    const source = await readFile(path, "utf8");
    assert.match(source, /private addReadableText\(/);
    assert.equal((source.match(/this\.add\.text\(/g) ?? []).length, 1);
    assert.ok((source.match(/this\.addReadableText\(/g) ?? []).length > 4);
  }
});

test("text padding uses Phaser's edge fields and preserves larger existing padding", () => {
  assert.deepEqual(withReadableTextPadding({ fontSize: "12px" }).padding, { left: 0, right: 0, top: 14, bottom: 10 });
  assert.deepEqual(withReadableTextPadding({ padding: { x: 5, y: 3 } }).padding, { left: 5, right: 5, top: 14, bottom: 10 });
  assert.deepEqual(withReadableTextPadding({ padding: { left: 4, right: 6, top: 16, bottom: 12 } }).padding, { left: 4, right: 6, top: 16, bottom: 12 });
  assert.deepEqual(withReadableTextPadding({ padding: 12 }).padding, { left: 12, right: 12, top: 14, bottom: 12 });
});

test("keyboard and button restart share one guarded restart path and reset the run state", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  assert.ok(source.includes("private handleSceneKeydown(event: KeyboardEvent)"));
  assert.ok(source.includes('if (!this.ended || this.restarting || event.code !== "KeyR") return;'));
  assert.ok(source.includes("private restartRun(): void"));
  assert.ok(source.includes("restartSceneIfEnded(this.scene, this.ended)"));
  assert.ok(source.includes("RESTART  [R]"));
  assert.ok(source.includes('restartButton.on("pointerdown", () => this.restartRun())'));
  assert.ok(source.includes("this.resetRunState();"));
  assert.ok(source.includes("this.ended = false;"));
  assert.ok(source.includes("this.money = 0;"));
  assert.ok(source.includes("this.stamina = 100;"));
  assert.ok(source.includes("this.gateUnlocked = false;"));
});

test("restart requests call the scene restart only after the round has ended", () => {
  let restartCalls = 0;
  const scene = { restart: () => { restartCalls += 1; } };

  assert.equal(restartSceneIfEnded(scene, false), false);
  assert.equal(restartCalls, 0);
  assert.equal(restartSceneIfEnded(scene, true), true);
  assert.equal(restartCalls, 1);
});

test("exhausted sprint stays locked until stamina recovers to at least ten percent", () => {
  let state = updateStamina(1, false, true, 40, 4, 6);
  assert.equal(state.stamina, 0);
  assert.equal(state.sprintLocked, true);
  assert.equal(canSprint(true, state.stamina, state.sprintLocked), false);

  state = updateStamina(state.stamina, state.sprintLocked, false, 500, 4, 6);
  assert.ok(state.stamina < 10);
  assert.equal(state.sprintLocked, true);
  assert.equal(canSprint(true, state.stamina, state.sprintLocked), false);

  state = updateStamina(state.stamina, state.sprintLocked, false, 110, 4, 6);
  assert.ok(state.stamina >= 10);
  assert.equal(state.sprintLocked, false);
  assert.equal(canSprint(true, state.stamina, state.sprintLocked), true);
});

test("carried loot stays visible at the player's position and G drops it back into the world", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  assert.ok(source.includes("drop: Phaser.Input.Keyboard.KeyCodes.G"));
  assert.ok(source.includes("if (!networkClient && this.lifeState === LIFE_STATES.ALIVE)"));
  assert.ok(source.includes("private updateCarriedLootVisual(): void"));
  assert.ok(source.includes("this.player.x + Math.cos(this.flashlightAngle) * carryOffset + 2"));
  assert.ok(source.includes("private dropCarried(): void"));
  assert.ok(source.includes("dropLoot(item, this.networkRoom?.localPlayer.id, dropPoint.x, dropPoint.y)"));
  assert.ok(source.includes(".setDepth(62)"));
});

test("Explorer camera follows more closely and does not show the entire mansion by default", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  assert.ok(source.includes("this.cameras.main.setZoom(1.35)"));
  assert.ok(source.includes("startFollow(this.player, true, 0.13, 0.13)"));
});

test("the flashlight uses 144 angular samples in the live scene", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  assert.match(source, /halfAngle \* 2,\s*144,\s*walls/);
});

test("only partial visibility sweeps include the emitter as their apex", () => {
  const origin = { x: 10, y: 20 };
  const cone = buildVisibilityPolygon(origin.x, origin.y, 100, -Math.PI / 6, Math.PI / 3, 144, []);
  const ambient = buildVisibilityPolygon(origin.x, origin.y, 100, 0, Math.PI * 2, 96, []);

  assert.deepEqual(cone[0], origin);
  assert.notDeepEqual(ambient[0], origin);
  assert.equal(ambient.length, 97);
});

test("wall corners beyond flashlight range do not add redundant rays", () => {
  const wall = { left: 90, top: -50, right: 150, bottom: 50 };
  const polygon = buildVisibilityPolygon(0, 0, 100, -Math.PI / 6, Math.PI / 3, 144, [wall]);

  // 145 base ray directions plus the cone apex; the wall intersects the
  // range circle, but all four corners lie outside it and add no extra rays.
  assert.equal(polygon.length, 146);
});


test("dropping loot uses the Explorer's current position in every facing direction", () => {
  const playerPositions = [
    { x: 120, y: 240 },
    { x: 1_200, y: 640 },
    { x: 1_670, y: 880 }
  ];

  for (const position of playerPositions) {
    assert.deepEqual(getDropPosition(position.x, position.y), position);
  }
  assert.deepEqual(getDropPosition(Number.NaN, Number.POSITIVE_INFINITY), { x: 0, y: 0 });
});

test("drop action is not blocked by walls or flashlight direction", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  const start = source.indexOf("private dropCarried(): void");
  const end = source.indexOf("private depositCarried(): void", start);
  assert.ok(start >= 0 && end > start, "dropCarried method should exist");
  const dropMethod = source.slice(start, end);
  assert.ok(dropMethod.includes("getDropPosition(this.player.x, this.player.y)"));
  assert.ok(dropMethod.includes("item.sprite"));
  assert.ok(dropMethod.includes(".setVisible(true)"));
  assert.ok(!dropMethod.includes("isPointBlockedByWall"));
  assert.ok(!dropMethod.includes("flashlightAngle"));
});

test("room codes are four letters, normalized, and produce stable PeerJS IDs", () => {
  const code = generateRoomCode(() => 0);
  assert.equal(code.length, 4);
  assert.match(code, /^[A-HJ-NP-Z]{4}$/);
  assert.equal(normalizeRoomCode(" abcd "), "ABCD");
  assert.equal(normalizeRoomCode("A1CD"), null);
  assert.equal(normalizeRoomCode("ABC"), null);
  assert.equal(roomPeerId("abcd"), "mansion-abcd");
  assert.equal(roomPeerId("A1CD"), null);
});

test("network join and input messages are versioned and contain requests, not authority", () => {
  const join = createJoinMessage(ROLES.EXPLORER, "  Player One  ");
  assert.equal(join.version, 1);
  assert.equal("role" in join, false);
  assert.equal(join.displayName, "Player One");
  assert.equal(isValidJoinMessage(join), true);
  assert.equal(isValidJoinMessage({ ...join, role: ROLES.ENTITY }), false);
  assert.equal(isValidJoinMessage({ ...join, playerId: "forged" }), false);
  assert.equal(isValidJoinMessage(createJoinMessage("spectator", "Someone")), false);

  const input = createInputMessage(4, { up: true, sprint: true, drop: true });
  assert.equal(isValidInputMessage(input), true);
  assert.deepEqual(input.keys, {
    up: true, down: false, left: false, right: false,
    sneak: false, sprint: true, interact: false, drop: true,
    flashlight: false, map: false, buy: false, entityPulse: false, summonWisp: false,
    hauntFurniture: false, buyLingeringEcho: false, buyWispHaste: false, buyHauntReach: false,
    buyInfluenceFlow: false, buyDeeperReserves: false, barricade: false, rearrangeRooms: false,
    revive: false, bandage: false, medkit: false, buyBandage: false, buyMedkit: false
  });
  assert.equal(isValidInputMessage({ ...input, x: 500, y: 300 }), false);
  assert.equal(isValidInputMessage({
    ...input,
    keys: { ...input.keys, x: 500 }
  }), false);
  assert.equal(isValidInputMessage({ ...input, sequence: -1 }), false);
});

test("all joining seats start pending and the host assigns the Entity", () => {
  const players = [{ role: ROLES.EXPLORER }];
  assert.equal(assignAvailableRole(players, ROLES.PENDING), ROLES.PENDING);
  assert.equal(assignAvailableRole([...players, { role: ROLES.PENDING }, { role: ROLES.PENDING }], ROLES.PENDING), ROLES.PENDING);
  assert.equal(assignAvailableRole([...players, { role: ROLES.PENDING }, { role: ROLES.PENDING }, { role: ROLES.PENDING }], ROLES.PENDING), ROLES.PENDING);
  assert.equal(assignAvailableRole([...players, { role: ROLES.PENDING }, { role: ROLES.PENDING }, { role: ROLES.PENDING }, { role: ROLES.PENDING }], ROLES.PENDING), null);
  assert.equal(assignAvailableRole([
    { role: ROLES.EXPLORER }, { role: ROLES.EXPLORER }, { role: ROLES.EXPLORER }, { role: ROLES.EXPLORER }
  ], ROLES.EXPLORER), null);
  assert.equal(assignAvailableRole([
    { role: ROLES.EXPLORER }, { role: ROLES.EXPLORER }, { role: ROLES.EXPLORER }
  ], ROLES.EXPLORER), ROLES.EXPLORER);
  assert.equal(assignAvailableRole(players, "observer"), null);
  assert.equal(isValidRoleAssignmentMessage(createRoleAssignmentMessage(ROLES.ENTITY)), true);
  assert.equal(isValidRoleAssignmentMessage(createRoleAssignmentMessage(ROLES.PENDING)), false);
});

test("Entity snapshots expose owned spirits only to the Entity role", () => {
  const state = {
    sequence: 3,
    serverTime: 2_000,
    remainingMs: 100_000,
    rooms: [],
    doors: [],
    noiseDots: [],
    temporarySpots: [],
    entityThreats: [
      { id: "wisp-1", kind: "wisp", x: 420, y: 180, state: "active", expiresAt: 8_000 },
      { id: "haunt-1", kind: "haunted-furniture", x: 210, y: 150, dx: 1, dy: 0, length: 240, width: 48, state: "warning", warningEndsAt: 3_200, expiresAt: 4_000 }
    ],
    players: [{ id: "explorer-1", x: 900, y: 700, health: 100 }]
  };
  const entity = createRoleFilteredSnapshot(state, ROLES.ENTITY);
  assert.deepEqual(entity.entityThreats, state.entityThreats);
  assert.equal("players" in entity, false);
  const explorer = createRoleFilteredSnapshot(state, ROLES.EXPLORER);
  assert.equal("entityThreats" in explorer, false);
  assert.equal("players" in explorer, true);
});

test("Entity map renders room furniture and owned spirit locations without Explorer markers", async () => {
  const source = await readFile(new URL("../src/client/scenes/EntityScene.ts", import.meta.url), "utf8");
  assert.ok(source.includes("private drawRoomFurniture(): void"));
  assert.ok(source.includes("this.drawRoomFurniture();"));
  assert.ok(source.includes("this.ownedThreats = Array.isArray(snapshot.entityThreats)"));
  assert.ok(source.includes('threat.kind === "wisp"'));
  assert.ok(source.includes('threat.kind !== "wisp"'));
  assert.ok(source.includes("this.signalGraphic.lineBetween(x, y, x + dx, y + dy)"));
});

test("Entity snapshots contain noise and temporary spots but never live Explorer coordinates", () => {
  const state = {
    sequence: 12,
    serverTime: 1_234,
    remainingMs: 500_000,
    rooms: [{ id: "room-1", name: "Library", row: 0, column: 0, wing: "Front Wing", secret: "hidden" }],
    players: [{ id: "explorer-1", name: "Player", x: 150, y: 270, health: 100, status: "walking", inventory: ["relic"] }],
    loot: [{ id: "relic-1", x: 800, y: 500, kind: "relic", state: "carried", owner: "explorer-1" }],
    discoveredRooms: ["room-1"],
    noiseDots: [{ id: "noise-1", x: 155, y: 270, intensity: 3, expiresAt: 2_000 }],
    temporarySpots: [{ id: "spot-1", x: 150, y: 270, expiresAt: 3_000 }],
    entityResources: { influence: 30, influenceCap: 100, dread: 15, private: "not sent" }
  };

  const entitySnapshot = createRoleFilteredSnapshot(state, ROLES.ENTITY);
  assert.equal(entitySnapshot.type, "snapshot");
  assert.deepEqual(entitySnapshot.noiseDots, [{ id: "noise-1", x: 155, y: 270, intensity: 3, expiresAt: 2_000 }]);
  assert.deepEqual(entitySnapshot.temporarySpots, [{ id: "spot-1", x: 150, y: 270, expiresAt: 3_000 }]);
  assert.deepEqual(entitySnapshot.entityResources, { influence: 30, influenceCap: 100, dread: 15 });
  assert.equal("players" in entitySnapshot, false);
  assert.equal("loot" in entitySnapshot, false);
  assert.equal("discoveredRooms" in entitySnapshot, false);
  assert.equal(entitySnapshot.rooms[0].secret, undefined);

  const explorerSnapshot = createRoleFilteredSnapshot(state, ROLES.EXPLORER);
  assert.equal(explorerSnapshot.players[0].x, 150);
  assert.equal(explorerSnapshot.loot[0].state, "carried");
  assert.deepEqual(explorerSnapshot.discoveredRooms, ["room-1"]);
  assert.equal("entityResources" in explorerSnapshot, false);
});


test("PeerJS host and guest establish a room and exchange host-authoritative input", async () => {
  FakePeer.peers.clear();
  const inputs = [];
  const host = await PeerRoom.createHost({
    role: ROLES.EXPLORER,
    displayName: "Host",
    peerFactory: (id) => new FakePeer(id),
    codeFactory: () => "MANS".replace("M", "A"),
    worldSeed: 4022026,
    callbacks: { onInput: (input) => inputs.push(input) }
  });

  const snapshots = [];
  const guest = await PeerRoom.join({
    roomCode: host.roomCode,
    role: ROLES.EXPLORER,
    displayName: "Guest",
    peerFactory: (id) => new FakePeer(id),
    callbacks: { onSnapshot: (snapshot) => snapshots.push(snapshot) }
  });

  assert.equal(guest.localPlayer.role, ROLES.PENDING);
  assert.equal(host.worldSeed, 4022026);
  assert.equal(guest.worldSeed, 4022026);
  assert.equal(host.getPlayers().length, 2);
  assert.equal(host.assignEntity(guest.localPlayer.id), true);
  assert.equal(guest.localPlayer.role, ROLES.ENTITY);
  assert.equal(guest.sendReady(true), true);
  assert.equal(host.startGame(), true);
  assert.equal(guest.sendInput({ up: true, sprint: true }), true);
  assert.equal(inputs.length, 1);
  assert.deepEqual(inputs[0].keys.up, true);
  assert.deepEqual(inputs[0].keys.sprint, true);
  assert.equal("x" in inputs[0], false);

  // The host ignores duplicate sequence numbers and any client attempt to
  // smuggle an authoritative position into an input message.
  guest.connection.send(createInputMessage(0, { down: true }));
  guest.connection.send({ ...createInputMessage(1, { left: true }), x: 900, y: 700 });
  assert.equal(inputs.length, 1);

  const state = {
    sequence: 1,
    serverTime: 100,
    remainingMs: 200_000,
    rooms: [{ id: "foyer", name: "Entrance Hall", column: 0, row: 0, type: "t-junction" }],
    doors: [{ id: "door-0-1", from: 0, to: 1, orientation: "vertical", open: true, locked: false, x: 420, y: 150 }],
    worldSeed: 4022026,
    players: [
      { id: host.localPlayer.id, name: "Host", x: 100, y: 120, health: 100 },
      { id: guest.localPlayer.id, name: "Guest", x: 140, y: 120, health: 100 }
    ],
    noiseDots: []
  };
  assert.equal(host.broadcastSnapshot(state), 1);
  assert.equal(snapshots.length, 1);
  assert.equal("players" in snapshots[0], false);
  assert.equal(snapshots[0].worldSeed, 4022026);
  assert.equal(snapshots[0].rooms[0].type, "t-junction");
  assert.equal(snapshots[0].doors[0].open, true);

  guest.close();
  assert.equal(host.getPlayers().length, 1);
  host.close();
});

test("multiplayer lobby waits for guest Ready and host Start; Entity role is host-assigned", async () => {
  FakePeer.peers.clear();
  let starts = 0;
  const host = await PeerRoom.createHost({
    role: ROLES.EXPLORER, displayName: "Host",
    peerFactory: (id) => new FakePeer(id), codeFactory: () => "RDYY"
  });
  const guest = await PeerRoom.join({
    roomCode: host.roomCode, role: ROLES.EXPLORER, displayName: "Guest",
    peerFactory: (id) => new FakePeer(id), callbacks: { onStart: () => starts++ }
  });

  assert.equal(host.getPlayers().length, 2);
  assert.equal(host.getPlayers().find((player) => player.displayName === "Guest").role, ROLES.PENDING);
  assert.equal(host.getPlayers().find((player) => player.displayName === "Guest").ready, false);
  assert.equal(isValidReadyMessage(createReadyMessage(true)), true);
  assert.equal(isValidReadyMessage({ ...createReadyMessage(true), extra: 1 }), false);
  assert.equal(isValidStartMessage(createStartMessage()), true);
  assert.equal(guest.sendReady(true), true);
  assert.equal(host.getPlayers().find((player) => player.displayName === "Guest").ready, true);
  assert.equal(starts, 0);
  assert.equal(host.startGame(), false);
  assert.equal(host.assignEntity(guest.localPlayer.id), true);
  assert.equal(guest.localPlayer.role, ROLES.ENTITY);
  assert.equal(host.startGame(), true);
  assert.equal(starts, 1);
  assert.equal(host.startGame(), false);

  guest.close();
  host.close();
});

test("joiners cannot choose their own role and the host can move the Entity assignment", async () => {
  FakePeer.peers.clear();
  const host = await PeerRoom.createHost({
    role: ROLES.EXPLORER,
    displayName: "Host",
    peerFactory: (id) => new FakePeer(id),
    codeFactory: () => "WXYZ"
  });
  const first = await PeerRoom.join({
    roomCode: host.roomCode, role: ROLES.ENTITY, displayName: "First",
    peerFactory: (id) => new FakePeer(id)
  });
  const second = await PeerRoom.join({
    roomCode: host.roomCode, role: ROLES.EXPLORER, displayName: "Second",
    peerFactory: (id) => new FakePeer(id)
  });

  assert.equal(first.localPlayer.role, ROLES.PENDING);
  assert.equal(second.localPlayer.role, ROLES.PENDING);
  assert.equal(host.assignEntity(first.localPlayer.id), true);
  assert.equal(first.localPlayer.role, ROLES.ENTITY);
  assert.equal(second.localPlayer.role, ROLES.EXPLORER);
  assert.equal(host.assignEntity(second.localPlayer.id), true);
  assert.equal(first.localPlayer.role, ROLES.EXPLORER);
  assert.equal(second.localPlayer.role, ROLES.ENTITY);

  const lateJoiner = await PeerRoom.join({
    roomCode: host.roomCode, role: ROLES.ENTITY, displayName: "Late Joiner",
    peerFactory: (id) => new FakePeer(id)
  });
  assert.equal(lateJoiner.localPlayer.role, ROLES.EXPLORER);
  assert.equal(host.getPlayers().find((player) => player.id === lateJoiner.localPlayer.id).role, ROLES.EXPLORER);
  assert.equal(host.assignEntity(host.localPlayer.id), false);

  lateJoiner.close();
  first.close();
  second.close();
  host.close();
});


test("PeerJS broadcasts an Entity-specific snapshot without Explorer coordinates", async () => {
  FakePeer.peers.clear();
  const host = await PeerRoom.createHost({
    role: ROLES.EXPLORER,
    displayName: "Explorer",
    peerFactory: (id) => new FakePeer(id),
    codeFactory: () => "QRTV"
  });
  const snapshots = [];
  const entity = await PeerRoom.join({
    roomCode: host.roomCode,
    role: ROLES.ENTITY,
    displayName: "Entity",
    peerFactory: (id) => new FakePeer(id),
    callbacks: { onSnapshot: (snapshot) => snapshots.push(snapshot) }
  });
  assert.equal(host.assignEntity(entity.localPlayer.id), true);

  host.broadcastSnapshot({
    sequence: 2,
    serverTime: 500,
    remainingMs: 200_000,
    rooms: [{ id: "room-1", row: 0, column: 0 }],
    players: [{ id: "explorer-1", x: 320, y: 180, health: 100 }],
    noiseDots: [{ id: "noise-1", x: 325, y: 185, intensity: 3, expiresAt: 900 }],
    temporarySpots: [{ id: "spot-1", x: 320, y: 180, expiresAt: 1_500 }],
    entityResources: { influence: 30, influenceCap: 100, dread: 5 }
  });

  assert.equal(snapshots.length, 1);
  assert.equal("players" in snapshots[0], false);
  assert.equal("loot" in snapshots[0], false);
  assert.deepEqual(snapshots[0].noiseDots, [
    { id: "noise-1", x: 325, y: 185, intensity: 3, expiresAt: 900 }
  ]);
  assert.deepEqual(snapshots[0].temporarySpots, [
    { id: "spot-1", x: 320, y: 180, expiresAt: 1_500 }
  ]);

  entity.close();
  host.close();
});


test("a dropped item at the van can be picked up again before van fallback messaging", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  const start = source.indexOf("private interact(): void");
  const end = source.indexOf("private dropCarried(): void", start);
  assert.ok(start >= 0 && end > start);
  const method = source.slice(start, end);
  const carriedDeposit = method.indexOf("if (atVan && this.carried)");
  const nearestLoot = method.indexOf("const item = this.nearestLoot()");
  const vanFallback = method.indexOf("if (atVan)", nearestLoot);
  assert.ok(carriedDeposit >= 0);
  assert.ok(nearestLoot > carriedDeposit);
  assert.ok(vanFallback > nearestLoot);
  assert.ok(method.includes("if (!item)"));
});

test("the menu has one role-neutral Join Lobby action and the lobby is a Phaser scene", async () => {
  const [menu, main, lobby] = await Promise.all([
    readFile(new URL("../src/client/scenes/MenuScene.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/main.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/client/scenes/NetworkLobbyScene.ts", import.meta.url), "utf8")
  ]);

  assert.ok(menu.includes('"CREATE ONLINE ROOM"'));
  assert.ok(menu.includes('"JOIN LOBBY"'));
  assert.ok(!menu.includes('"JOIN AS EXPLORER"'));
  assert.ok(!menu.includes('"JOIN AS ENTITY"'));
  assert.ok(menu.includes('this.startNetworkLobby("host")'));
  assert.ok(menu.includes('this.startNetworkLobby("join")'));
  assert.ok(!menu.includes('this.startNetworkLobby("join-entity")'));
  assert.ok(main.includes("import { NetworkLobbyScene }"));
  assert.ok(main.includes("import { EntityScene }"));
  assert.ok(main.includes("scene: [MenuScene, NetworkLobbyScene, ExploreScene, EntityScene]"));
  assert.ok(lobby.includes('super("NetworkLobbyScene")'));
  assert.ok(lobby.includes("PeerRoom.createHost"));
  assert.ok(lobby.includes("PeerRoom.join"));
  assert.ok(lobby.includes("this.networkRoom.assignEntity(playerId)"));
  assert.ok(lobby.includes("window.confirm"));
  assert.ok(lobby.includes("this.networkRoom.startGame()"));
  assert.ok(lobby.includes("this.networkRoom.sendReady(nextReady)"));
  assert.ok(lobby.includes('onStart: () => this.startOnlineGame()'));
  assert.ok(lobby.includes("Choose which connected player will control the Entity."));
  assert.ok(!lobby.includes("this.pendingStart"));
  assert.ok(lobby.includes("this.worldSeed = Math.floor(Math.random() * 0x1_0000_0000) >>> 0"));
  assert.ok(lobby.includes("this.seedDigits = String(this.worldSeed)"));
  assert.ok(lobby.includes("this.seedEditing = false"));
  assert.ok(lobby.includes("this.worldSeed = parsed >>> 0"));
  assert.ok(lobby.includes("worldSeed: this.worldSeed"));
  assert.ok(lobby.includes("room.worldSeed = this.worldSeed"));
});

test("online Explorer movement sends inputs only and host publishes 15 Hz snapshots", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  assert.ok(source.includes("this.networkRoom!.sendInput({"));
  assert.ok(source.includes("this.player.setVelocity(direction.x * clientSpeed, direction.y * clientSpeed)"));
  assert.ok(source.includes("this.syncHostNetworkPlayers();"));
  assert.ok(source.includes('this.physics.add.sprite(x, y, "characters", 0)'));
  assert.ok(source.includes("private updateHostRemotePlayers(time: number, delta: number): void"));
  assert.ok(source.includes("private broadcastNetworkSnapshot(time: number): void"));
  assert.ok(source.includes("this.nextNetworkSnapshotAt = time + 1000 / 15"));
  assert.ok(source.includes("this.networkRoom.broadcastSnapshot({"));
  assert.ok(source.includes("if (this.networkMode !== \"client\")"));
});


test("host turns remote walking and sprinting into distinct noise strengths", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  const start = source.indexOf("private updateHostRemotePlayers(time: number, delta: number): void");
  const end = source.indexOf("private receiveNetworkSnapshot", start);
  assert.ok(start >= 0 && end > start);
  const method = source.slice(start, end);
  assert.ok(method.includes("const noisyMovement = moving && !respawning && !stunned && !sneaking"));
  assert.ok(method.includes("getNoiseCadence("));
  assert.ok(method.includes("remote.noiseStartedAt = noiseCadence.startedAt"));
  assert.ok(method.includes("intensity: sprinting ? 3 : 1"));
  assert.ok(method.includes("this.noiseEvents.push({"));
  assert.ok(method.includes("remote.nextNoiseAt = time + noiseCadence.intervalMs"));
  assert.ok(source.includes("const NETWORK_INPUT_STALE_MS = 1500;"));
  assert.ok(source.includes("time - input.updatedAt <= NETWORK_INPUT_STALE_MS ? input.keys : {}"));
  assert.ok(source.includes('this.networkPlayerCount + "/4 EXPLORERS"'));
});


test("sprinting and sustained movement increase red-noise trace frequency", () => {
  const tuning = {
    normalNoiseIntervalMs: 650,
    loudNoiseIntervalMs: 350,
    sustainedNoiseDurationMs: 15_000
  };
  let cadence = getNoiseCadence(null, 1_000, true, false, tuning);
  assert.equal(cadence.startedAt, 1_000);
  assert.equal(cadence.sustained, false);
  assert.equal(cadence.intervalMs, 650);
  cadence = getNoiseCadence(cadence.startedAt, 15_999, true, false, tuning);
  assert.equal(cadence.sustained, false);
  assert.equal(cadence.intervalMs, 650);
  cadence = getNoiseCadence(cadence.startedAt, 16_000, true, false, tuning);
  assert.equal(cadence.sustained, true);
  assert.equal(cadence.intervalMs, 350);
  cadence = getNoiseCadence(null, 20_000, true, true, tuning);
  assert.equal(cadence.sustained, false);
  assert.equal(cadence.intervalMs, 350);
  cadence = getNoiseCadence(cadence.startedAt, 20_500, false, false, tuning);
  assert.equal(cadence.startedAt, null);
  assert.equal(cadence.sustained, false);
  assert.equal(cadence.intervalMs, 650);
});

test("network action keys are transmitted and rising edges only trigger each action once", async () => {
  const [scene, protocol] = await Promise.all([
    readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/net/protocol.js", import.meta.url), "utf8")
  ]);
  assert.ok(scene.includes("interact: this.keys.interact.isDown"));
  assert.ok(scene.includes("drop: this.keys.drop.isDown"));
  assert.ok(scene.includes("buy: this.keys.buy.isDown"));
  assert.ok(scene.includes("getPressedNetworkActions(keys, remote.keys)"));
  assert.ok(protocol.includes('"interact", "drop"'));
  assert.ok(protocol.includes('"buy"'));

  const first = getPressedNetworkActions({ interact: true, drop: true, buy: false }, {});
  assert.deepEqual(first, {
    interact: true, drop: true, buy: false, entityPulse: false, summonWisp: false,
    hauntFurniture: false, buyLingeringEcho: false, buyWispHaste: false, buyHauntReach: false,
    buyInfluenceFlow: false, buyDeeperReserves: false, barricade: false, rearrangeRooms: false,
    medkit: false, buyBandage: false, buyMedkit: false
  });
  const held = getPressedNetworkActions({ interact: true, drop: true, buy: false }, {
    interact: true, drop: true, buy: false
  });
  assert.deepEqual(held, {
    interact: false, drop: false, buy: false, entityPulse: false, summonWisp: false,
    hauntFurniture: false, buyLingeringEcho: false, buyWispHaste: false, buyHauntReach: false,
    buyInfluenceFlow: false, buyDeeperReserves: false, barricade: false, rearrangeRooms: false,
    medkit: false, buyBandage: false, buyMedkit: false
  });
});

test("shared loot cannot be claimed, dropped, or secured by a different Explorer", () => {
  const item = { id: "vase", state: "world", x: 100, y: 120 };

  assert.equal(claimLoot(item, "explorer-a"), true);
  assert.equal(item.carrierId, "explorer-a");
  assert.equal(claimLoot(item, "explorer-b"), false);

  assert.equal(dropLoot(item, "explorer-b", 200, 220), false);
  assert.equal(secureLoot(item, "explorer-b"), false);
  assert.equal(item.state, "carried");
  assert.equal(item.carrierId, "explorer-a");

  assert.equal(dropLoot(item, "explorer-a", 240, 260), true);
  assert.equal(item.state, "world");
  assert.equal(item.carrierId, undefined);
  assert.deepEqual({ x: item.x, y: item.y }, { x: 240, y: 260 });

  assert.equal(claimLoot(item, "explorer-b"), true);
  assert.equal(secureLoot(item, "explorer-b"), true);
  assert.equal(item.state, "secured");
  assert.equal(item.carrierId, undefined);
});

test("solo loot claim, drop and secure continue to work without a player id", () => {
  const item = { id: "relic", state: "world", x: 10, y: 20 };
  assert.equal(claimLoot(item), true);
  assert.equal(dropLoot(item, undefined, 30, 40), true);
  assert.equal(claimLoot(item), true);
  assert.equal(secureLoot(item), true);
  assert.equal(item.state, "secured");
});

test("Explorer snapshots share item ownership and economy without exposing them to the Entity", () => {
  const state = {
    sequence: 3,
    serverTime: 500,
    remainingMs: 180_000,
    rooms: [],
    players: [{
      id: "explorer-a", name: "A", x: 100, y: 120,
      health: 100, stamina: 90, carryingId: "vase"
    }],
    loot: [{
      id: "vase", x: 100, y: 120, kind: "valuable",
      state: "carried", carrierId: "explorer-a", lightRevealed: true
    }],
    teamMoney: 135,
    gateUnlocked: true,
    securedRelics: 1,
    gameEnded: false,
    explorersWon: false,
    noiseDots: []
  };

  const explorer = createRoleFilteredSnapshot(state, ROLES.EXPLORER);
  assert.equal(explorer.players[0].carryingId, "vase");
  assert.equal(explorer.loot[0].carrierId, "explorer-a");
  assert.equal(explorer.loot[0].lightRevealed, true);
  assert.equal(explorer.teamMoney, 135);
  assert.equal(explorer.gateUnlocked, true);
  assert.equal(explorer.securedRelics, 1);
  assert.equal(explorer.gameEnded, false);

  const entity = createRoleFilteredSnapshot(state, ROLES.ENTITY);
  assert.equal("players" in entity, false);
  assert.equal("loot" in entity, false);
  assert.equal("teamMoney" in entity, false);
  assert.equal("gateUnlocked" in entity, false);
  assert.equal("securedRelics" in entity, false);
  assert.equal(entity.gameEnded, false);
});

test("host processes guest pickup, drop, deposit, and purchases from simulated positions", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  assert.ok(source.includes("if (pressedActions.interact) this.interactForRemotePlayer(remote)"));
  assert.ok(source.includes("if (pressedActions.drop) this.dropForRemotePlayer(remote)"));
  assert.ok(source.includes("if (pressedActions.buy) this.buyGateKeyAt(sprite.x, sprite.y)"));
  assert.ok(source.includes("this.nearestLootAt(x, y)"));
  assert.ok(source.includes("this.isAtVanPosition(x, y) && carried"));
  assert.ok(source.includes("if (!claimLoot(item, remote.id)) return"));
  assert.ok(source.includes("if (!dropLoot(item, remote.id, dropPoint.x, dropPoint.y)) return"));
  assert.ok(source.includes("if (!secureLoot(item, remote.id)) return"));
  assert.ok(source.includes("this.money += item.value"));
});

test("guest clients receive shared money, gate, carried item, and round result", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  assert.ok(source.includes("this.money = Math.max(0, Number(snapshot.teamMoney))"));
  assert.ok(source.includes("this.applyGateUnlocked()"));
  assert.ok(source.includes("item.carrierId = typeof rawItem.carrierId === \"string\""));
  assert.ok(source.includes("remote.carriedItemId = carryingId"));
  assert.ok(source.includes("snapshot.gameEnded === true"));
  assert.ok(source.includes("snapshot.explorersWon === true"));
});

test("Explorer HUD stays screen-anchored and shows HP and stamina bars", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  assert.ok(source.includes("this.hudPanel = this.add.graphics().setScrollFactor(0)"));
  assert.ok(source.includes("this.hudBars = this.add.graphics().setScrollFactor(0)"));
  assert.ok(source.includes("this.hudCamera = this.cameras.add(0, 0, this.scale.width, this.scale.height)"));
  assert.ok(source.includes("this.hudCamera.setScroll(0, 0).setZoom(1)"));
  assert.ok(source.includes("this.cameras.main.ignore(hudElements)"));
  assert.ok(source.includes("const healthLabel = this.lifeState === LIFE_STATES.ALIVE"));
  assert.ok(source.includes("this.hudStaminaText.setText("));
  assert.ok(source.includes("private layoutHud(width: number, height: number): void"));
  assert.ok(source.includes("this.layoutHud(size.width, size.height)"));
  assert.ok(source.includes("this.drawHudBars(panelWidth, 10, 10)"));
});


test("Entity Echo Pulse selects the strongest active noise trace, then the newest", () => {
  const traces = [
    { x: 10, y: 20, intensity: 1, createdAt: 90, expiresAt: 200 },
    { x: 30, y: 40, intensity: 3, createdAt: 80, expiresAt: 200 },
    { x: 50, y: 60, intensity: 3, createdAt: 95, expiresAt: 200 },
    { x: 70, y: 80, intensity: 5, createdAt: 70, expiresAt: 99 }
  ];

  assert.deepEqual(getEchoPulseTarget(traces, 100), {
    x: 50, y: 60, intensity: 3, createdAt: 95, expiresAt: 200
  });
  assert.equal(getEchoPulseTarget(traces, 250), null);
  assert.equal(getEchoPulseTarget(null, 100), null);
});

test("Entity Echo Pulse is a sequenced network input and not a client-supplied target", async () => {
  const protocol = await readFile(new URL("../src/net/protocol.js", import.meta.url), "utf8");
  assert.ok(protocol.includes('"entityPulse"'));
  const pulse = createInputMessage(9, { entityPulse: true });
  assert.equal(pulse.keys.entityPulse, true);
  assert.equal(isValidInputMessage(pulse), true);
  assert.equal(isValidInputMessage({ ...pulse, x: 500, y: 300 }), false);
  assert.deepEqual(getPressedNetworkActions(pulse.keys, {}).entityPulse, true);
  assert.deepEqual(getPressedNetworkActions(pulse.keys, pulse.keys).entityPulse, false);
});

test("Entity snapshots contain noise, temporary marks and resources but no Explorer state", () => {
  const snapshot = createRoleFilteredSnapshot({
    sequence: 14,
    serverTime: 5000,
    remainingMs: 200_000,
    rooms: ROOMS,
    players: [{ id: "explorer-1", x: 120, y: 200, health: 100 }],
    loot: [{ id: "relic", x: 800, y: 700, state: "carried" }],
    teamMoney: 500,
    gateUnlocked: true,
    gameEnded: false,
    noiseDots: [{ id: "noise", x: 180, y: 230, intensity: 3, expiresAt: 5800 }],
    temporarySpots: [{ id: "echo-1", x: 180, y: 230, expiresAt: 8000 }],
    entityResources: { influence: 72, influenceCap: 100, dread: 4 },
    gameEnded: true
  }, ROLES.ENTITY);

  assert.equal(snapshot.rooms.length, ROOMS.length);
  assert.deepEqual(snapshot.noiseDots, [
    { id: "noise", x: 180, y: 230, intensity: 3, expiresAt: 5800 }
  ]);
  assert.deepEqual(snapshot.temporarySpots, [
    { id: "echo-1", x: 180, y: 230, expiresAt: 8000 }
  ]);
  assert.deepEqual(snapshot.entityResources, { influence: 72, influenceCap: 100, dread: 4 });
  assert.equal(snapshot.gameEnded, true);
  for (const hidden of ["players", "loot", "teamMoney", "gateUnlocked", "discoveredRooms"]) {
    assert.equal(hidden in snapshot, false, hidden + " must never be sent to Entity");
  }
});

test("the host can assign a joining player as Entity and route them to the overhead scene", async () => {
  const [menu, lobby, main, entity] = await Promise.all([
    readFile(new URL("../src/client/scenes/MenuScene.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/client/scenes/NetworkLobbyScene.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/main.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/client/scenes/EntityScene.ts", import.meta.url), "utf8")
  ]);

  assert.ok(menu.includes('"JOIN LOBBY"'));
  assert.ok(!menu.includes('"JOIN AS ENTITY"'));
  assert.ok(!menu.includes('"JOIN AS EXPLORER"'));
  assert.ok(!menu.includes('this.startNetworkLobby("join-entity")'));
  assert.ok(lobby.includes('displayName: "Guest Explorer"'));
  assert.ok(lobby.includes("onRoleChanged: (role) =>"));
  assert.ok(lobby.includes('this.networkRoom.localPlayer.role === "entity" ? "EntityScene" : "ExploreScene"'));
  assert.ok(main.includes("import { EntityScene }"));
  assert.ok(main.includes("ExploreScene, EntityScene"));
  assert.ok(entity.includes('super("EntityScene")'));
});

test("Entity view renders the mansion map and noise traces without reading any player coordinates", async () => {
  const source = await readFile(new URL("../src/client/scenes/EntityScene.ts", import.meta.url), "utf8");
  assert.ok(source.includes("ROOMS.map"));
  assert.ok(source.includes("noiseDots"));
  assert.ok(source.includes("temporarySpots"));
  assert.ok(source.includes("private drawSignals(time: number): void"));
  assert.ok(source.includes("ROOMS + FURNITURE  ·  NOISE + OWN SPIRITS"));
  assert.ok(source.includes("private influence: number = BALANCE.entity.startingInfluence"));
  assert.ok(!source.includes("snapshot.players"));
  assert.ok(!source.includes("snapshot.loot"));
  assert.ok(!source.includes("player.x"));
});

test("host treats Entity as a separate role, not an Explorer movement sprite", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  assert.ok(source.includes('input.role === "entity"'));
  assert.ok(source.includes("if (pressed.entityPulse) this.activateEntityPulse()"));
  assert.ok(source.includes('const explorers = roster.filter((player) => player.role === "explorer")'));
  assert.ok(source.includes("entityResources:"));
  assert.ok(source.includes("temporarySpots: this.entityTemporarySpots.map"));
  assert.ok(source.includes("getEchoPulseTarget(this.noiseEvents, now)"));
});

test("Entity resource regeneration and Echo Pulse costs come from balance data", async () => {
  const [balance, scene] = await Promise.all([
    readFile(new URL("../src/data/gameData.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8")
  ]);
  assert.ok(balance.includes("influenceRegenPerSecond: 2"));
  assert.ok(balance.includes("echoPulseCost: 30"));
  assert.ok(balance.includes("echoPulseDurationMs: 3000"));
  assert.ok(balance.includes("startingInfluence: 30"));
  assert.ok(balance.includes("dreadGainIntervalMs: 5000"));
  assert.ok(scene.includes("const influenceRegen = BALANCE.entity.influenceRegenPerSecond + passiveEffects.influenceRegenBonusPerSecond"));
  assert.ok(scene.includes("this.entityInfluence + influenceRegen * delta / 1000"));
  assert.ok(scene.includes("this.entityInfluence -= BALANCE.entity.echoPulseCost"));
});


test("a multiplayer room supports four Explorers and one separate Entity seat", async () => {
  FakePeer.peers.clear();
  const host = await PeerRoom.createHost({
    role: ROLES.EXPLORER,
    displayName: "Host Explorer",
    peerFactory: (id) => new FakePeer(id),
    codeFactory: () => "MANS"
  });
  const explorerTwo = await PeerRoom.join({
    roomCode: host.roomCode,
    role: ROLES.EXPLORER,
    displayName: "Explorer Two",
    peerFactory: (id) => new FakePeer(id)
  });
  const explorerThree = await PeerRoom.join({
    roomCode: host.roomCode,
    role: ROLES.EXPLORER,
    displayName: "Explorer Three",
    peerFactory: (id) => new FakePeer(id)
  });
  const entity = await PeerRoom.join({
    roomCode: host.roomCode,
    role: ROLES.ENTITY,
    displayName: "The Entity",
    peerFactory: (id) => new FakePeer(id)
  });
  assert.equal(host.assignEntity(entity.localPlayer.id), true);
  const explorerFour = await PeerRoom.join({
    roomCode: host.roomCode,
    role: ROLES.EXPLORER,
    displayName: "Explorer Four",
    peerFactory: (id) => new FakePeer(id)
  });

  assert.equal(host.getPlayers().length, 5);
  assert.equal(host.getPlayers().filter((player) => player.role === ROLES.EXPLORER).length, 4);
  assert.equal(host.getPlayers().filter((player) => player.role === ROLES.ENTITY).length, 1);
  assert.equal(entity.localPlayer.role, ROLES.ENTITY);
  assert.equal(explorerFour.localPlayer.role, ROLES.EXPLORER);

  await assert.rejects(
    PeerRoom.join({
      roomCode: host.roomCode,
      role: ROLES.EXPLORER,
      displayName: "Extra Player",
      peerFactory: (id) => new FakePeer(id)
    }),
    /maximum number of players/
  );

  explorerFour.close();
  entity.close();
  explorerThree.close();
  explorerTwo.close();
  host.close();
});

test("Entity ability input reaches the host with Entity role and is not movement", async () => {
  FakePeer.peers.clear();
  const inputs = [];
  const host = await PeerRoom.createHost({
    role: ROLES.EXPLORER,
    displayName: "Host Explorer",
    peerFactory: (id) => new FakePeer(id),
    codeFactory: () => "PULS",
    callbacks: { onInput: (input) => inputs.push(input) }
  });
  const entity = await PeerRoom.join({
    roomCode: host.roomCode,
    role: ROLES.ENTITY,
    displayName: "The Entity",
    peerFactory: (id) => new FakePeer(id)
  });
  assert.equal(host.assignEntity(entity.localPlayer.id), true);
  assert.equal(entity.sendReady(true), true);
  assert.equal(host.startGame(), true);

  entity.sendInput({ entityPulse: true, up: true, right: true });
  assert.equal(inputs.length, 1);
  assert.equal(inputs[0].role, ROLES.ENTITY);
  assert.equal(inputs[0].keys.entityPulse, true);
  assert.equal(inputs[0].keys.up, true);

  entity.close();
  host.close();
});


test("Explorer damage reduces HP and downs the player at zero", () => {
  const rules = {
    downedDurationMs: 40_000,
    bleedoutRespawnDelayMs: 20_000,
    bleedoutRespawnHealth: 50,
    reviveHealth: 40,
    reviveProtectionMs: 3_000
  };
  let state = createHealthState(100);

  let hit = damageHealth(state, 30, rules);
  state = hit.state;
  assert.equal(hit.appliedDamage, 30);
  assert.equal(hit.becameDowned, false);
  assert.equal(state.health, 70);
  assert.equal(state.lifeState, LIFE_STATES.ALIVE);

  hit = damageHealth(state, 70, rules);
  state = hit.state;
  assert.equal(hit.appliedDamage, 70);
  assert.equal(hit.becameDowned, true);
  assert.equal(state.health, 0);
  assert.equal(state.lifeState, LIFE_STATES.DOWNED);
  assert.equal(state.downedMsRemaining, 40_000);
});

test("downed Explorer bleeds out after 40 seconds then respawns at 50 HP after 20 more seconds", () => {
  const rules = {
    downedDurationMs: 40_000,
    bleedoutRespawnDelayMs: 20_000,
    bleedoutRespawnHealth: 50,
    reviveHealth: 40,
    reviveProtectionMs: 3_000
  };
  const downed = damageHealth(createHealthState(100), 200, rules).state;

  let tick = tickHealthState(downed, 39_999, rules);
  assert.equal(tick.state.lifeState, LIFE_STATES.DOWNED);
  assert.equal(tick.state.downedMsRemaining, 1);
  assert.equal(tick.bledOut, false);

  tick = tickHealthState(tick.state, 1, rules);
  assert.equal(tick.bledOut, true);
  assert.equal(tick.state.lifeState, LIFE_STATES.RESPAWNING);
  assert.equal(tick.state.respawnMsRemaining, 20_000);

  tick = tickHealthState(tick.state, 19_999, rules);
  assert.equal(tick.respawned, false);
  assert.equal(tick.state.lifeState, LIFE_STATES.RESPAWNING);

  tick = tickHealthState(tick.state, 1, rules);
  assert.equal(tick.respawned, true);
  assert.equal(tick.state.lifeState, LIFE_STATES.ALIVE);
  assert.equal(tick.state.health, 50);
});

test("teammate revive restores 40 HP and three seconds of damage protection", () => {
  const rules = {
    downedDurationMs: 40_000,
    bleedoutRespawnDelayMs: 20_000,
    bleedoutRespawnHealth: 50,
    reviveHealth: 40,
    reviveProtectionMs: 3_000
  };
  const downed = damageHealth(createHealthState(100), 100, rules).state;
  const revived = reviveHealthState(downed, rules);

  assert.equal(revived.lifeState, LIFE_STATES.ALIVE);
  assert.equal(revived.health, 40);
  assert.equal(revived.protectionMsRemaining, 3_000);
  assert.equal(reviveHealthState(revived, rules), null);
});

test("revive protection blocks incoming damage until its timer expires", () => {
  const rules = {
    downedDurationMs: 40_000,
    bleedoutRespawnDelayMs: 20_000,
    bleedoutRespawnHealth: 50,
    reviveHealth: 40,
    reviveProtectionMs: 3_000
  };
  const revived = reviveHealthState(
    damageHealth(createHealthState(100), 100, rules).state,
    rules
  );

  const protectedHit = damageHealth(revived, 25, rules);
  assert.equal(protectedHit.appliedDamage, 0);
  assert.equal(protectedHit.state.health, 40);

  const unprotected = tickHealthState(protectedHit.state, 3_000, rules).state;
  const laterHit = damageHealth(unprotected, 25, rules);
  assert.equal(laterHit.appliedDamage, 25);
  assert.equal(laterHit.state.health, 15);
});

test("bandages and medkits heal only living Explorers and never revive a downed player", () => {
  const rules = {
    downedDurationMs: 40_000,
    bleedoutRespawnDelayMs: 20_000,
    bleedoutRespawnHealth: 50,
    reviveHealth: 40,
    reviveProtectionMs: 3_000
  };
  let state = damageHealth(createHealthState(100), 100, rules).state;
  let heal = healHealthState(state, 60, 100);
  assert.equal(heal.healed, 0);
  assert.equal(heal.state.lifeState, LIFE_STATES.DOWNED);

  state = createHealthState(100);
  state.health = 60;
  heal = healHealthState(state, 30, 100);
  assert.equal(heal.healed, 30);
  assert.equal(heal.state.health, 90);

  heal = healHealthState(heal.state, 60, 100);
  assert.equal(heal.healed, 10);
  assert.equal(heal.state.health, 100);
});

test("Wisp stun time is tracked and reduced by the shared health timer", () => {
  const stunned = addStun(createHealthState(100), 3_000);
  assert.equal(stunned.stunMsRemaining, 3_000);
  const tick = tickHealthState(stunned, 1_250, {
    downedDurationMs: 40_000,
    bleedoutRespawnDelayMs: 20_000,
    bleedoutRespawnHealth: 50,
    reviveHealth: 40,
    reviveProtectionMs: 3_000
  });
  assert.equal(tick.state.stunMsRemaining, 1_750);
});


test("medical input keys are versioned, strict and available to Explorer clients", () => {
  const input = createInputMessage(22, {
    revive: true,
    bandage: true,
    medkit: true,
    buyBandage: true,
    buyMedkit: true
  });
  assert.equal(isValidInputMessage(input), true);
  assert.equal(input.keys.revive, true);
  assert.equal(input.keys.bandage, true);
  assert.equal(input.keys.medkit, true);
  assert.equal(input.keys.buyBandage, true);
  assert.equal(input.keys.buyMedkit, true);
  assert.equal(isValidInputMessage({ ...input, targetId: "forged-player" }), false);
});

test("Explorer snapshots include health timers and personal medical inventory, Entity snapshots omit them", () => {
  const state = {
    sequence: 50,
    serverTime: 123_000,
    remainingMs: 200_000,
    rooms: [],
    players: [{
      id: "explorer-a",
      name: "Explorer A",
      x: 120,
      y: 180,
      health: 0,
      lifeState: "downed",
      downedMsRemaining: 25_000,
      respawnMsRemaining: 0,
      protectionMsRemaining: 0,
      stunMsRemaining: 0,
      bandages: 2,
      medkits: 1,
      stamina: 42,
      status: "DOWNED",
      carryingId: undefined
    }],
    noiseDots: [],
    loot: [],
    teamMoney: 75,
    gateUnlocked: false,
    gameEnded: false
  };

  const explorer = createRoleFilteredSnapshot(state, ROLES.EXPLORER);
  assert.equal(explorer.players[0].lifeState, "downed");
  assert.equal(explorer.players[0].downedMsRemaining, 25_000);
  assert.equal(explorer.players[0].bandages, 2);
  assert.equal(explorer.players[0].medkits, 1);

  const entity = createRoleFilteredSnapshot(state, ROLES.ENTITY);
  assert.equal("players" in entity, false);
  assert.equal("loot" in entity, false);
  assert.equal("teamMoney" in entity, false);
  assert.equal("bandages" in entity, false);
  assert.equal("medkits" in entity, false);
  assert.equal("lifeState" in entity, false);
});

test("host handles remote downing, revive channels, bandages and medical purchases", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  assert.ok(source.includes("this.updateRemoteHealth(remote, delta)"));
  assert.ok(source.includes("BALANCE.explorer.downedCrawlSpeed"));
  assert.ok(source.includes("this.updateReviveChannel(remote.id, sprite.x, sprite.y, keys.revive === true, delta, moving)"));
  assert.ok(source.includes("this.updateBandageChannel(remote.id, sprite.x, sprite.y, keys.bandage === true, delta, moving)"));
  assert.ok(source.includes("this.useMedkitByActor(remote.id, sprite.x, sprite.y)"));
  assert.ok(source.includes("this.buyBandageAt(sprite.x, sprite.y, remote)"));
  assert.ok(source.includes("this.buyMedkitAt(sprite.x, sprite.y, remote)"));
  assert.ok(source.includes("this.cancelMedicalChannelsForPlayer(remote.id)"));
});

test("revive and bandage channels require stationary, unstunned actors and visible in-range targets", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  assert.ok(source.includes("if (!held || moving || !actorState"));
  assert.ok(source.includes("actorState.stunMsRemaining > 0"));
  assert.ok(source.includes("BALANCE.explorer.reviveRange"));
  assert.ok(source.includes("BALANCE.explorer.bandageRange"));
  assert.ok(source.includes("isPointBlockedByWalls(x, y, remote.sprite.x, remote.sprite.y"));
});

test("van healing, respawn and revive protection are integrated into the host simulation", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  assert.ok(source.includes("private updateLocalHealth(delta: number): void"));
  assert.ok(source.includes("private updateRemoteHealth(remote: NetworkRemotePlayer, delta: number): void"));
  assert.ok(source.includes("BALANCE.explorer.vanHealPerSecond * delta / 1000"));
  assert.ok(source.includes("this.player.setPosition(this.vanX, this.vanY + 8)"));
  assert.ok(source.includes("this.emitNoiseAt(actorX, actorY, 4)"));
  assert.ok(source.includes("reviveHealthState(targetState, BALANCE.explorer)"));
});

test("Explorer HUD and prompts show medical inventory, downed timers, and revive/shop keys", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  assert.ok(source.includes('"\\nMEDICAL  " + this.bandages + " BANDAGE'));
  assert.ok(source.includes('"DOWNED  " + Math.ceil(this.downedMsRemaining / 1000) + "s"'));
  assert.ok(source.includes('"RESPAWN  " + Math.ceil(this.respawnMsRemaining / 1000) + "s"'));
  assert.ok(source.includes("hold R with a medkit to revive"));
  assert.ok(source.includes("H bandage"));
  assert.ok(source.includes("J medkit"));
  assert.ok(source.includes('"  ·  1 bandage $" + BALANCE.shop.bandagePrice'));
});


test("Wisp state expires after its lifetime and follows noise at its configured speed", () => {
  const wisp = createWispState("wisp-1", 0, 0, 1000, 25_000);
  assert.equal(wisp.expiresAt, 26_000);

  const next = getWispNextPosition(0, 0, 200, 0, 1000, 90);
  assert.deepEqual(next, { x: 90, y: 0 });

  const finalStep = getWispNextPosition(next.x, next.y, 100, 0, 1000, 90);
  assert.deepEqual(finalStep, { x: 100, y: 0 });
});

test("Wisp movement slides along a wall instead of crossing it", () => {
  const next = getWispNextPosition(
    0, 0, 100, 100, 1000, 90,
    (_fromX, _fromY, toX) => toX > 40
  );
  assert.equal(next.x, 0);
  assert.ok(next.y > 0);
  assert.ok(next.y <= 90);
});

test("Wisp touch cooldown is tracked independently for each Explorer", () => {
  let wisp = createWispState("wisp-2", 0, 0, 0, 25_000);
  assert.equal(canWispHit(wisp, "explorer-a", 100, 3000), true);
  wisp = recordWispHit(wisp, "explorer-a", 100);
  assert.equal(canWispHit(wisp, "explorer-a", 3099, 3000), false);
  assert.equal(canWispHit(wisp, "explorer-a", 3100, 3000), true);
  assert.equal(canWispHit(wisp, "explorer-b", 200, 3000), true);
});

test("Entity Wisp summon request is an edge-triggered Entity-only input", async () => {
  const [protocol, scene, entity] = await Promise.all([
    readFile(new URL("../src/net/protocol.js", import.meta.url), "utf8"),
    readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/client/scenes/EntityScene.ts", import.meta.url), "utf8")
  ]);
  assert.ok(protocol.includes('"summonWisp"'));
  const input = createInputMessage(22, { summonWisp: true });
  assert.equal(isValidInputMessage(input), true);
  assert.equal(input.keys.summonWisp, true);
  assert.equal(isValidInputMessage({ ...input, x: 999, y: 999 }), false);
  assert.ok(scene.includes("if (pressed.summonWisp) this.activateEntityWisp()"));
  assert.ok(scene.includes("this.entityProgression.dreadEarned < BALANCE.entity.wispUnlockDread"));
  assert.ok(scene.includes("this.entityInfluence < BALANCE.entity.wispInfluenceCost"));
  assert.ok(scene.includes("if (this.ended || this.networkMode !== \"host\" || !this.networkRoom) return;"));
  assert.ok(entity.includes("summonWisp: this.keys.summon.isDown"));
  assert.ok(entity.includes("private requestSummonWisp(): void"));
  assert.ok(entity.includes("Q  ·  SUMMON WISP"));
});

test("Wisp uses the plan's unlock, Influence cost, cooldown, duration, damage and stun", async () => {
  const balance = await readFile(new URL("../src/data/gameData.ts", import.meta.url), "utf8");
  assert.ok(balance.includes("wispUnlockDread: 80"));
  assert.ok(balance.includes("wispInfluenceCost: 40"));
  assert.ok(balance.includes("wispSummonCooldownMs: 45_000"));
  assert.ok(balance.includes("wispDurationMs: 25_000"));
  assert.ok(balance.includes("wispSpeed: 90"));
  assert.ok(balance.includes("wispDamage: 25"));
  assert.ok(balance.includes("wispStunMs: 3_000"));
  assert.ok(balance.includes("wispTouchRadius: 28"));
});

test("host Wisp damages and stuns both local and remote Explorers, with separate role-owned markers", async () => {
  const [scene, protocol] = await Promise.all([
    readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/net/protocol.js", import.meta.url), "utf8")
  ]);
  assert.ok(scene.includes("this.applyLocalDamage(BALANCE.entity.wispDamage, \"the Wisp\")"));
  assert.ok(scene.includes("this.applyLocalStun(BALANCE.entity.wispStunMs)"));
  assert.ok(scene.includes("this.applyRemoteDamage(remote, BALANCE.entity.wispDamage, \"the Wisp\")"));
  assert.ok(scene.includes("this.applyRemoteStun(remote, BALANCE.entity.wispStunMs)"));
  assert.ok(scene.includes("const entityThreats: Array<Record<string, unknown>> = []"));
  assert.ok(scene.includes("visibleThreats: entityThreats"));
  assert.ok(protocol.includes('snapshot.visibleThreats = pickList'));
  assert.ok(protocol.includes("snapshot.entityThreats = pickList"));
  const roleFilter = protocol.slice(protocol.indexOf("export function createRoleFilteredSnapshot"));
  const entityBranch = roleFilter.slice(roleFilter.indexOf("} else {"));
  assert.ok(!roleFilter.slice(0, roleFilter.indexOf("} else {")).includes("entityThreats"));
  assert.ok(!entityBranch.includes("visibleThreats"));
});

test("Explorer and Entity snapshots receive only their own Wisp marker fields", () => {
  const state = {
    sequence: 2,
    serverTime: 500,
    remainingMs: 100_000,
    rooms: [{ id: "gallery", name: "Gallery", column: 3, row: 0, type: "locked" }],
    doors: [{ id: "door-2-3", from: 2, to: 3, orientation: "vertical", open: false, locked: true, barricadedUntil: 0, x: 1260, y: 150, width: 80 }],
    worldSeed: 4022026,
    noiseDots: [],
    visibleThreats: [{
      id: "wisp-1", kind: "wisp", x: 300, y: 240,
      state: "active", expiresAt: 25_500
    }],
    entityThreats: [{
      id: "wisp-1", kind: "wisp", x: 300, y: 240,
      state: "active", expiresAt: 25_500
    }],
    entityResources: {
      influence: 40, influenceCap: 100, dread: 80,
      wispCooldownMsRemaining: 45_000
    },
    gameEnded: false
  };
  const explorer = createRoleFilteredSnapshot(state, ROLES.EXPLORER);
  assert.deepEqual(explorer.visibleThreats, [{
    id: "wisp-1", kind: "wisp", x: 300, y: 240,
    state: "active", expiresAt: 25_500
  }]);

  const entity = createRoleFilteredSnapshot(state, ROLES.ENTITY);
  assert.equal("visibleThreats" in entity, false);
  assert.deepEqual(entity.entityThreats, [{
    id: "wisp-1", kind: "wisp", x: 300, y: 240,
    state: "active", expiresAt: 25_500
  }]);
  assert.equal(entity.entityResources.wispCooldownMsRemaining, 45_000);
});


test("Wisp follows the nearest unexpired noise trace rather than the loudest one", () => {
  const traces = [
    { x: 400, y: 100, intensity: 4, createdAt: 90, expiresAt: 200 },
    { x: 120, y: 130, intensity: 1, createdAt: 80, expiresAt: 200 },
    { x: 105, y: 100, intensity: 3, createdAt: 95, expiresAt: 99 }
  ];
  assert.deepEqual(findNearestWispNoise(traces, 100, 100, 100), {
    x: 120, y: 130, intensity: 1, createdAt: 80, expiresAt: 200
  });
  assert.equal(findNearestWispNoise([], 100, 100, 100), null);
});

test("Wisp respects revive protection and does not apply its stun when damage is blocked", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  const wispStart = source.indexOf("private updateEntityWisp(time: number, delta: number): void");
  const wispEnd = source.indexOf("private updateEntityWispGraphic", wispStart);
  const wispUpdate = source.slice(wispStart, wispEnd);
  assert.ok(wispUpdate.includes("applyDamage: () => boolean"));
  assert.ok(wispUpdate.includes("if (!applyDamage()) return;"));
  assert.ok(wispUpdate.indexOf("if (!applyDamage()) return;") < wispUpdate.indexOf("recordWispHit(currentWisp"));
  assert.ok(wispUpdate.indexOf("if (!applyDamage()) return;") < wispUpdate.indexOf("applyStun();"));
});

test("haunted furniture aims from a room table toward a selected noise using a cardinal lane", () => {
  const lane = getHauntedFurnitureLane(
    { x: 210, y: 150 },
    { x: 500, y: 180 },
    240,
    48
  );
  assert.deepEqual(lane, { x: 210, y: 150, dx: 1, dy: 0, length: 240, width: 48 });

  const vertical = getHauntedFurnitureLane(
    { x: 210, y: 150 },
    { x: 220, y: 500 },
    240,
    48
  );
  assert.deepEqual(vertical, { x: 210, y: 150, dx: 0, dy: 1, length: 240, width: 48 });
  assert.equal(getHauntedFurnitureLane(null, { x: 0, y: 0 }, 240, 48), null);
});

test("haunted furniture sweep hits only points in the advancing lane segment", () => {
  const lane = getHauntedFurnitureLane(
    { x: 100, y: 100 },
    { x: 300, y: 100 },
    240,
    48
  );
  assert.equal(isWithinHauntedFurnitureSweep({ x: 150, y: 120 }, lane, 35, 65), true);
  assert.equal(isWithinHauntedFurnitureSweep({ x: 150, y: 140 }, lane, 35, 65), false);
  assert.equal(isWithinHauntedFurnitureSweep({ x: 180, y: 100 }, lane, 35, 65), false);
  assert.equal(isWithinHauntedFurnitureSweep({ x: 280, y: 100 }, lane, 35, 65), false);
});

test("haunted furniture is an edge-triggered Entity-only input", async () => {
  const [protocol, scene, entity] = await Promise.all([
    readFile(new URL("../src/net/protocol.js", import.meta.url), "utf8"),
    readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/client/scenes/EntityScene.ts", import.meta.url), "utf8")
  ]);
  assert.ok(protocol.includes('"hauntFurniture"'));
  const input = createInputMessage(40, { hauntFurniture: true });
  assert.equal(isValidInputMessage(input), true);
  assert.equal(input.keys.hauntFurniture, true);
  assert.equal(isValidInputMessage({ ...input, x: 500, y: 200 }), false);
  assert.equal(getPressedNetworkActions(input.keys, {}).hauntFurniture, true);
  assert.equal(getPressedNetworkActions(input.keys, input.keys).hauntFurniture, false);
  assert.ok(scene.includes("if (pressed.hauntFurniture) this.activateHauntedFurniture()"));
  assert.ok(scene.includes("private activateHauntedFurniture(): void"));
  assert.ok(scene.includes("private updateHauntedFurnitureAttack(time: number): void"));
  assert.ok(entity.includes("hauntFurniture: this.keys.haunt.isDown"));
  assert.ok(entity.includes("private requestHauntedFurniture(): void"));
  assert.ok(entity.includes("F  ·  HAUNT FURNITURE"));
  assert.ok(entity.includes("The Entity needs a recent noise trace to aim the furniture charge."));
  assert.ok(entity.includes("width < 960 ? 220 : 520"));
});

test("haunted furniture uses plan balance and only damages through a visible, unblocked lane", async () => {
  const [balance, scene] = await Promise.all([
    readFile(new URL("../src/data/gameData.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8")
  ]);
  assert.ok(balance.includes("hauntedFurnitureUnlockDread: 0"));
  assert.ok(balance.includes("hauntedFurnitureInfluenceCost: 30"));
  assert.ok(balance.includes("hauntedFurnitureCooldownMs: 25_000"));
  assert.ok(balance.includes("hauntedFurnitureWarningMs: 1_200"));
  assert.ok(balance.includes("hauntedFurnitureChargeSpeed: 420"));
  assert.ok(balance.includes("hauntedFurnitureDamage: 30"));
  assert.ok(balance.includes("hauntedFurnitureKnockback: 56"));
  assert.ok(scene.includes("isPointBlockedByWalls(attack.x, attack.y, x, y, walls)"));
  const graphicStart = scene.indexOf("private updateHauntedFurnitureGraphic(time: number): void");
  const graphicEnd = scene.indexOf("private updateEntityWispGraphic", graphicStart);
  const graphic = scene.slice(graphicStart, graphicEnd);
  assert.ok(graphic.includes("isPointBlockedByWalls(this.player.x, this.player.y, x, y, walls)"));
  assert.ok(graphic.includes("this.isInsideFlashlight(x, y)"));
  assert.ok(scene.includes("attack.hitPlayerIds.push(playerId)"));
  assert.ok(scene.includes("this.applyLocalDamage(BALANCE.entity.hauntedFurnitureDamage, \"haunted furniture\")"));
  assert.ok(scene.includes("this.applyRemoteDamage(remote, BALANCE.entity.hauntedFurnitureDamage, \"haunted furniture\")"));
});

test("Explorer and Entity snapshots receive the furniture warning through role-owned fields", () => {
  const state = {
    sequence: 70,
    serverTime: 50_000,
    remainingMs: 180_000,
    rooms: [],
    noiseDots: [],
    visibleThreats: [{
      id: "haunt-1",
      kind: "haunted-furniture",
      x: 420,
      y: 300,
      dx: 1,
      dy: 0,
      length: 240,
      width: 48,
      state: "warning",
      warningEndsAt: 51_200,
      chargeEndsAt: 51_771,
      expiresAt: 52_221
    }],
    entityThreats: [{
      id: "haunt-1",
      kind: "haunted-furniture",
      x: 420,
      y: 300,
      dx: 1,
      dy: 0,
      length: 240,
      width: 48,
      state: "warning",
      warningEndsAt: 51_200,
      chargeEndsAt: 51_771,
      expiresAt: 52_221
    }],
    entityResources: {
      influence: 40,
      influenceCap: 100,
      dread: 75,
      wispCooldownMsRemaining: 2_000,
      hauntedFurnitureCooldownMsRemaining: 25_000
    },
    gameEnded: false
  };

  const explorer = createRoleFilteredSnapshot(state, ROLES.EXPLORER);
  assert.equal(explorer.visibleThreats[0].kind, "haunted-furniture");
  assert.equal(explorer.visibleThreats[0].warningEndsAt, 51_200);
  assert.equal(explorer.visibleThreats[0].dx, 1);

  const entity = createRoleFilteredSnapshot(state, ROLES.ENTITY);
  assert.equal("visibleThreats" in entity, false);
  assert.equal("players" in entity, false);
  assert.equal("loot" in entity, false);
  assert.equal(entity.entityThreats[0].kind, "haunted-furniture");
  assert.equal(entity.entityThreats[0].warningEndsAt, 51_200);
  assert.equal(entity.entityThreats[0].dx, 1);
  assert.equal(entity.entityResources.hauntedFurnitureCooldownMsRemaining, 25_000);
});


test("Explorer team map records guest discoveries on the host and renders only the shared snapshot", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  const hostStart = source.indexOf("private updateHostRemotePlayers(time: number, delta: number): void");
  const hostEnd = source.indexOf("private findLootById", hostStart);
  const hostLoop = source.slice(hostStart, hostEnd);
  const revealStart = source.indexOf("private revealCurrentRoom(): void");
  const revealEnd = source.indexOf("private nearestLoot", revealStart);
  const revealMethod = source.slice(revealStart, revealEnd);
  const receiveStart = source.indexOf("private receiveNetworkSnapshot(snapshot:");
  const receiveEnd = source.indexOf("private updateClientNetworkPlayers", receiveStart);
  const receiveMethod = source.slice(receiveStart, receiveEnd);

  assert.ok(hostLoop.includes("this.discoverRoomAtPosition(sprite.x, sprite.y)"));
  assert.ok(source.includes("discoveredRooms: [...this.exploredRooms]"));
  assert.ok(source.includes("this.discoverRoomAtPosition(this.player.x, this.player.y)"));
  assert.ok(revealMethod.includes('if (this.networkMode === "client") return'));
  assert.ok(receiveMethod.includes("snapshot.discoveredRooms"));
  assert.ok(receiveMethod.includes("this.exploredRooms = new Set("));
  assert.ok(receiveMethod.includes("if (this.mapOpen) this.refreshMap()"));
});

test("shared map discoveries are Explorer-only and reject invalid room indices on clients", async () => {
  const [protocol, scene] = await Promise.all([
    readFile(new URL("../src/net/protocol.js", import.meta.url), "utf8"),
    readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8")
  ]);
  assert.ok(protocol.includes('snapshot.discoveredRooms = Array.isArray(state.discoveredRooms)'));
  assert.ok(protocol.includes('Number.isInteger(id)'));
  const entitySnapshotBlock = protocol.slice(
    protocol.indexOf("} else {", protocol.indexOf("export function createRoleFilteredSnapshot")),
    protocol.indexOf("return snapshot", protocol.indexOf("export function createRoleFilteredSnapshot"))
  );
  assert.ok(!entitySnapshotBlock.includes("discoveredRooms"));
  assert.ok(scene.includes("Number(id) < ROOMS.length"));
});


test("Explorer team map records guest discoveries on the host and renders only the shared snapshot", async () => {
  const source = await readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8");
  const hostStart = source.indexOf("private updateHostRemotePlayers(time: number, delta: number): void");
  const hostEnd = source.indexOf("private findLootById", hostStart);
  const hostLoop = source.slice(hostStart, hostEnd);
  const revealStart = source.indexOf("private revealCurrentRoom(): void");
  const revealEnd = source.indexOf("private nearestLoot", revealStart);
  const revealMethod = source.slice(revealStart, revealEnd);
  const receiveStart = source.indexOf("private receiveNetworkSnapshot(snapshot:");
  const receiveEnd = source.indexOf("private updateClientNetworkPlayers", receiveStart);
  const receiveMethod = source.slice(receiveStart, receiveEnd);

  assert.ok(hostLoop.includes("this.discoverRoomAtPosition(sprite.x, sprite.y)"));
  assert.ok(source.includes("discoveredRooms: [...this.exploredRooms]"));
  assert.ok(source.includes("this.discoverRoomAtPosition(this.player.x, this.player.y)"));
  assert.ok(revealMethod.includes('if (this.networkMode === "client") return'));
  assert.ok(receiveMethod.includes("snapshot.discoveredRooms"));
  assert.ok(receiveMethod.includes("this.exploredRooms = new Set("));
  assert.ok(receiveMethod.includes("if (this.mapOpen) this.refreshMap()"));
});

test("shared map discoveries are Explorer-only and reject invalid room indices on clients", async () => {
  const [protocol, scene] = await Promise.all([
    readFile(new URL("../src/net/protocol.js", import.meta.url), "utf8"),
    readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8")
  ]);
  assert.ok(protocol.includes('snapshot.discoveredRooms = Array.isArray(state.discoveredRooms)'));
  assert.ok(protocol.includes('Number.isInteger(id)'));
  const entitySnapshotBlock = protocol.slice(
    protocol.indexOf("} else {", protocol.indexOf("export function createRoleFilteredSnapshot")),
    protocol.indexOf("return snapshot", protocol.indexOf("export function createRoleFilteredSnapshot"))
  );
  assert.ok(!entitySnapshotBlock.includes("discoveredRooms"));
  assert.ok(scene.includes("Number(id) < ROOMS.length"));
});


test("Entity Dread tracks spendable and lifetime earned balances separately", () => {
  let state = createEntityProgressionState();
  assert.deepEqual(state, {
    dread: 0,
    dreadEarned: 0,
    upgrades: { lingeringEcho: false, wispHaste: false, hauntReach: false },
    passives: { influenceFlow: 0, deeperReserves: 0 }
  });

  state = gainEntityDread(state, 85);
  assert.equal(state.dread, 85);
  assert.equal(state.dreadEarned, 85);

  const purchase = purchaseEntityUpgrade(state, "lingeringEcho", 30);
  assert.equal(purchase.purchased, true);
  assert.equal(purchase.state.dread, 55);
  assert.equal(purchase.state.dreadEarned, 85);
  assert.equal(purchase.state.upgrades.lingeringEcho, true);
});

test("Entity upgrades are one-time, spendable-Dread purchases with no match persistence", () => {
  let state = gainEntityDread(createEntityProgressionState(), 100);

  let purchase = purchaseEntityUpgrade(state, "wispHaste", 40);
  assert.equal(purchase.purchased, true);
  state = purchase.state;
  assert.equal(state.dread, 60);
  assert.equal(state.dreadEarned, 100);

  purchase = purchaseEntityUpgrade(state, "wispHaste", 40);
  assert.equal(purchase.purchased, false);
  assert.equal(purchase.reason, "owned");
  assert.equal(purchase.state.dread, 60);

  purchase = purchaseEntityUpgrade(state, "hauntReach", 65);
  assert.equal(purchase.purchased, false);
  assert.equal(purchase.reason, "insufficient-dread");
  assert.equal(purchase.state, state);

  purchase = purchaseEntityUpgrade(state, "not-an-upgrade", 10);
  assert.equal(purchase.purchased, false);
  assert.equal(purchase.reason, "invalid");

  const nextMatch = createEntityProgressionState();
  assert.deepEqual(nextMatch.upgrades, {
    lingeringEcho: false,
    wispHaste: false,
    hauntReach: false
  });
  assert.deepEqual(nextMatch.passives, { influenceFlow: 0, deeperReserves: 0 });
  assert.equal(nextMatch.dread, 0);
  assert.equal(nextMatch.dreadEarned, 0);
});

test("Entity upgrade effects are exact, deterministic and separate from base stats", () => {
  const base = getEntityUpgradeEffects(createEntityProgressionState(), {
    lingeringEchoNoiseMultiplier: 1.5,
    wispHasteSpeedBonus: 30,
    hauntReachLengthBonus: 80
  });
  assert.deepEqual(base, {
    noiseLifetimeMultiplier: 1,
    wispSpeedBonus: 0,
    hauntedFurnitureLengthBonus: 0
  });

  let state = gainEntityDread(createEntityProgressionState(), 105);
  state = purchaseEntityUpgrade(state, "lingeringEcho", 30).state;
  state = purchaseEntityUpgrade(state, "wispHaste", 40).state;
  state = purchaseEntityUpgrade(state, "hauntReach", 35).state;
  const boosted = getEntityUpgradeEffects(state, {
    lingeringEchoNoiseMultiplier: 1.5,
    wispHasteSpeedBonus: 30,
    hauntReachLengthBonus: 80
  });
  assert.deepEqual(boosted, {
    noiseLifetimeMultiplier: 1.5,
    wispSpeedBonus: 30,
    hauntedFurnitureLengthBonus: 80
  });
  assert.equal(state.dread, 0);
  assert.equal(state.dreadEarned, 105);
});

test("Entity passive upgrades spend Dread by level, cap levels and affect Influence deterministically", () => {
  let state = gainEntityDread(createEntityProgressionState(), 500);
  assert.deepEqual(getEntityPassiveEffects(state), {
    influenceRegenBonusPerSecond: 0,
    influenceCapBonus: 0
  });

  let purchase = purchaseEntityPassive(state, "influenceFlow", 50, 3);
  assert.equal(purchase.purchased, true);
  state = purchase.state;
  assert.equal(state.passives.influenceFlow, 1);
  assert.equal(state.dread, 450);
  assert.equal(state.dreadEarned, 500);

  purchase = purchaseEntityPassive(state, "influenceFlow", 90, 3);
  assert.equal(purchase.purchased, true);
  state = purchase.state;
  purchase = purchaseEntityPassive(state, "influenceFlow", 140, 3);
  assert.equal(purchase.purchased, true);
  state = purchase.state;
  assert.equal(state.passives.influenceFlow, 3);
  assert.equal(state.dread, 220);
  assert.deepEqual(getEntityPassiveEffects(state), {
    influenceRegenBonusPerSecond: 3,
    influenceCapBonus: 0
  });

  purchase = purchaseEntityPassive(state, "influenceFlow", 1, 3);
  assert.equal(purchase.purchased, false);
  assert.equal(purchase.reason, "max-level");
  assert.equal(purchase.state, state);

  purchase = purchaseEntityPassive(state, "deeperReserves", 60, 2);
  assert.equal(purchase.purchased, true);
  state = purchase.state;
  purchase = purchaseEntityPassive(state, "deeperReserves", 110, 2);
  assert.equal(purchase.purchased, true);
  state = purchase.state;
  assert.equal(state.passives.deeperReserves, 2);
  assert.equal(state.dread, 50);
  assert.deepEqual(getEntityPassiveEffects(state), {
    influenceRegenBonusPerSecond: 3,
    influenceCapBonus: 50
  });
  assert.equal(purchaseEntityPassive(state, "deeperReserves", 1, 2).reason, "max-level");
  assert.equal(purchaseEntityPassive(state, "unknown", 1, 2).reason, "invalid");

  const freshMatch = createEntityProgressionState();
  assert.deepEqual(freshMatch.passives, { influenceFlow: 0, deeperReserves: 0 });
});

test("Entity role snapshots expose only its own Dread progression and purchased upgrade flags", () => {
  const entity = createRoleFilteredSnapshot({
    sequence: 10,
    serverTime: 5000,
    remainingMs: 100_000,
    rooms: [{ id: "gallery", name: "Gallery", row: 0, column: 3, wing: "Sealed Wing", type: "locked", unfamiliar: true }],
    doors: [{ id: "door-2-3", from: 2, to: 3, orientation: "vertical", open: false, locked: true, barricadedUntil: 0, x: 1260, y: 150, width: 80 }],
    worldSeed: 4022026,
    noiseDots: [],
    entityResources: {
      influence: 72,
      influenceCap: 100,
      dread: 25,
      dreadEarned: 85,
      lingeringEcho: true,
      wispHaste: false,
      hauntReach: true,
      influenceFlowLevel: 2,
      deeperReservesLevel: 1,
      wispCooldownMsRemaining: 0,
      hauntedFurnitureCooldownMsRemaining: 5000,
      barricadeCooldownMsRemaining: 12_000,
      rearrangeRoomsCooldownMsRemaining: 43_000
    },
    players: [{ id: "explorer-secret", x: 123, y: 456, health: 1 }],
    gameEnded: false
  }, ROLES.ENTITY);

  assert.deepEqual(entity.entityResources, {
    influence: 72,
    influenceCap: 100,
    dread: 25,
    dreadEarned: 85,
    lingeringEcho: true,
    wispHaste: false,
    hauntReach: true,
    influenceFlowLevel: 2,
    deeperReservesLevel: 1,
    wispCooldownMsRemaining: 0,
    hauntedFurnitureCooldownMsRemaining: 5000,
    barricadeCooldownMsRemaining: 12_000,
    rearrangeRoomsCooldownMsRemaining: 43_000
  });
  assert.equal(entity.rooms[0].type, "locked");
  assert.equal(entity.rooms[0].unfamiliar, true);
  assert.equal(entity.doors[0].locked, true);
  assert.equal(entity.worldSeed, 4022026);
  assert.equal("players" in entity, false);
  assert.equal("visibleThreats" in entity, false);
  assert.equal("loot" in entity, false);
});

test("Entity upgrade inputs are strict edge-triggered actions and cannot mutate state from the client", async () => {
  const [protocol, actions, scene, entityScene, gameData] = await Promise.all([
    readFile(new URL("../src/net/protocol.js", import.meta.url), "utf8"),
    readFile(new URL("../src/game/networkActions.js", import.meta.url), "utf8"),
    readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/client/scenes/EntityScene.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/data/gameData.ts", import.meta.url), "utf8")
  ]);

  const input = createInputMessage(60, {
    buyLingeringEcho: true,
    buyWispHaste: false,
    buyHauntReach: true,
    buyInfluenceFlow: true,
    buyDeeperReserves: false,
    barricade: true,
    rearrangeRooms: true
  });
  assert.equal(isValidInputMessage(input), true);
  assert.equal(input.keys.buyLingeringEcho, true);
  assert.equal(input.keys.buyHauntReach, true);
  assert.equal(input.keys.buyInfluenceFlow, true);
  assert.equal(input.keys.buyDeeperReserves, false);
  assert.equal(input.keys.barricade, true);
  assert.equal(input.keys.rearrangeRooms, true);
  assert.equal(isValidInputMessage({ ...input, keys: { ...input.keys, arbitrary: true } }), false);

  const pressed = getPressedNetworkActions(input.keys, {});
  assert.equal(pressed.buyLingeringEcho, true);
  assert.equal(pressed.buyHauntReach, true);
  assert.equal(getPressedNetworkActions(input.keys, input.keys).buyLingeringEcho, false);
  assert.ok(actions.includes('"buyLingeringEcho"'));
  assert.ok(actions.includes('"buyInfluenceFlow"'));
  assert.ok(actions.includes('"buyDeeperReserves"'));
  assert.ok(actions.includes('"barricade"'));
  assert.ok(actions.includes('"rearrangeRooms"'));
  assert.ok(protocol.includes('"rearrangeRooms"'));
  assert.equal(getPressedNetworkActions({ barricade: true }, {}).barricade, true);
  assert.equal(getPressedNetworkActions({ barricade: true }, { barricade: true }).barricade, false);
  assert.equal(getPressedNetworkActions({ rearrangeRooms: true }, {}).rearrangeRooms, true);
  assert.equal(getPressedNetworkActions({ rearrangeRooms: true }, { rearrangeRooms: true }).rearrangeRooms, false);
  assert.ok(protocol.includes('"barricade"'));
  assert.ok(protocol.includes('"buyLingeringEcho"'));
  assert.ok(protocol.includes('"buyInfluenceFlow"'));
  assert.ok(protocol.includes('"buyDeeperReserves"'));
  assert.ok(scene.includes('if (pressed.buyLingeringEcho) this.buyEntityUpgrade("lingeringEcho")'));
  assert.ok(scene.includes('if (pressed.buyWispHaste) this.buyEntityUpgrade("wispHaste")'));
  assert.ok(scene.includes('if (pressed.buyHauntReach) this.buyEntityUpgrade("hauntReach")'));
  assert.ok(scene.includes('if (pressed.buyInfluenceFlow) this.buyEntityPassive("influenceFlow")'));
  assert.ok(scene.includes('if (pressed.buyDeeperReserves) this.buyEntityPassive("deeperReserves")'));
  assert.ok(scene.includes('if (this.ended || this.networkMode !== "host" || !this.networkRoom) return;'));
  assert.ok(scene.includes('purchaseEntityPassiveState(this.entityProgression, key, cost, costs[key].length)'));
  assert.ok(scene.includes('influenceFlowLevel: this.entityProgression.passives.influenceFlow'));
  assert.ok(scene.includes('deeperReservesLevel: this.entityProgression.passives.deeperReserves'));
  assert.ok(scene.includes("purchaseEntityUpgradeState(this.entityProgression, key, costs[key])"));
  assert.ok(entityScene.includes("U  ·  ENTITY UPGRADES"));
  assert.ok(entityScene.includes("private requestBarricade(): void"));
  assert.ok(entityScene.includes("private requestRearrangeRooms(): void"));
  assert.ok(entityScene.includes("R  ·  REARRANGE ROOMS"));
  assert.ok(entityScene.includes("rearrangeRooms: Phaser.Input.Keyboard.KeyCodes.R"));
  assert.ok(entityScene.includes("barricade: Phaser.Input.Keyboard.KeyCodes.B"));
  assert.ok(scene.includes("private activateEntityBarricade(): void"));
  assert.ok(scene.includes("private activateEntityRoomRearrange(): void"));
  assert.ok(scene.includes("findFarthestUnoccupiedRoomPair(occupied)"));
  assert.ok(scene.includes("this.worldLayout.rooms[source]?.exitCount !== this.worldLayout.rooms[target]?.exitCount"));
  assert.ok(scene.includes("this.exploredRooms.delete(firstIndex)"));
  assert.ok(scene.includes("?? -1"));
  assert.ok(scene.includes("private updateDoorBarricades(time: number): void"));
  assert.ok(scene.includes("BALANCE.entity.barricadeDurationMs"));
  assert.ok(gameData.includes("barricadeUnlockDread: 60"));
  assert.ok(gameData.includes("barricadeInfluenceCost: 20"));
  assert.ok(gameData.includes("barricadeCooldownMs: 25_000"));
  assert.ok(gameData.includes("rearrangeRoomsUnlockDread: 200"));
  assert.ok(gameData.includes("rearrangeRoomsInfluenceCost: 60"));
  assert.ok(gameData.includes("rearrangeRoomsCooldownMs: 90_000"));
  assert.ok(scene.includes("if (pressed.barricade) this.activateEntityBarricade()"));
  assert.ok(entityScene.includes("upgradeLingeringEcho: Phaser.Input.Keyboard.KeyCodes.ONE"));
  assert.ok(entityScene.includes("upgradeInfluenceFlow: Phaser.Input.Keyboard.KeyCodes.FOUR"));
  assert.ok(entityScene.includes("upgradeDeeperReserves: Phaser.Input.Keyboard.KeyCodes.FIVE"));
  assert.ok(entityScene.includes("B  ·  BARRICADE"));
  assert.ok(entityScene.includes("barricadeCooldownMsRemaining"));
  assert.ok(entityScene.includes('key: "influenceFlow", label: "4  STRONGER INFLUENCE FLOW'));
  assert.ok(entityScene.includes('key: "deeperReserves", label: "5  DEEPER RESERVES'));
  assert.ok(entityScene.includes("private requestEntityUpgrade(key: EntityUpgradeKey): void"));
  assert.ok(entityScene.includes("resources.dreadEarned"));
  assert.ok(entityScene.includes("buyInfluenceFlow"));
  assert.ok(entityScene.includes("buyDeeperReserves"));
  assert.ok(entityScene.includes("private requestEntityPassive(key: EntityPassiveKey): void"));
});

test("Entity gameplay thresholds use lifetime Dread while purchases spend the current Dread balance", async () => {
  const [scene, gameData] = await Promise.all([
    readFile(new URL("../src/client/scenes/ExploreScene.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/data/gameData.ts", import.meta.url), "utf8")
  ]);
  const wispStart = scene.indexOf("private activateEntityWisp(): void");
  const furnitureStart = scene.indexOf("private activateHauntedFurniture(): void");
  const barricadeStart = scene.indexOf("private activateEntityBarricade(): void");
  const buyStart = scene.indexOf("private buyEntityUpgrade(key: EntityUpgradeKey): void");
  assert.ok(scene.slice(wispStart, furnitureStart).includes("this.entityProgression.dreadEarned < BALANCE.entity.wispUnlockDread"));
  assert.ok(scene.slice(furnitureStart, scene.indexOf("private updateHauntedFurnitureAttack", furnitureStart))
    .includes("this.entityProgression.dreadEarned < BALANCE.entity.hauntedFurnitureUnlockDread"));
  assert.ok(scene.slice(barricadeStart, scene.indexOf("private updateDoorBarricades", barricadeStart))
    .includes("this.entityProgression.dreadEarned < BALANCE.entity.barricadeUnlockDread"));
  assert.ok(gameData.includes("wispUnlockDread: 80"));
  assert.ok(gameData.includes("hauntedFurnitureUnlockDread: 0"));
  assert.ok(gameData.includes("barricadeUnlockDread: 60"));
  assert.ok(gameData.includes("rearrangeRoomsUnlockDread: 200"));
  const purchaseMethod = scene.slice(buyStart, scene.indexOf("private getNoiseExpiryAt", buyStart));
  assert.ok(purchaseMethod.includes("purchaseEntityUpgradeState(this.entityProgression, key, costs[key])"));
  assert.ok(purchaseMethod.includes("this.entityProgression = purchase.state"));
  assert.ok(scene.includes("BALANCE.entity.wispSpeed + this.getEntityUpgradeEffects().wispSpeedBonus"));
  assert.ok(scene.includes("BALANCE.entity.hauntedFurnitureLength + this.getEntityUpgradeEffects().hauntedFurnitureLengthBonus"));
  assert.ok(scene.includes("baseDurationMs * this.getEntityUpgradeEffects().noiseLifetimeMultiplier"));
});


test("Entity client resets Dread, upgrade ownership, cooldowns and noise UI state for a new room", async () => {
  const source = await readFile(new URL("../src/client/scenes/EntityScene.ts", import.meta.url), "utf8");
  const createStart = source.indexOf("create(data: EntitySceneData = {}): void");
  const createEnd = source.indexOf("this.roomCode = this.networkRoom.roomCode", createStart);
  const createSetup = source.slice(createStart, createEnd);
  assert.ok(createSetup.includes("this.snapshotSequence = 0"));
  assert.ok(createSetup.includes("this.dread = 0"));
  assert.ok(createSetup.includes("this.dreadEarned = 0"));
  assert.ok(createSetup.includes("this.upgrades = { lingeringEcho: false, wispHaste: false, hauntReach: false }"));
  assert.ok(createSetup.includes("this.noiseDots = []"));
  assert.ok(createSetup.includes("this.temporarySpots = []"));
  assert.ok(createSetup.includes("this.upgradePanelOpen = false"));
});
