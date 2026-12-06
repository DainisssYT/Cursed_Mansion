import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { ROOMS } from "../src/data/rooms.js";
import { isValidRoomGrid, roomIndexAtPosition } from "../src/game/worldLayout.js";
import {
  buildVisibilityPolygon,
  castRayToWall,
  isPointBlockedByWalls
} from "../src/game/visibility.js";
import { withReadableTextPadding } from "../src/client/ui/textStyle.js";
import { canSprint, updateStamina } from "../src/game/stamina.js";
import { restartSceneIfEnded } from "../src/game/runLifecycle.js";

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

test("text padding adds top clearance and preserves larger existing padding", () => {
  assert.deepEqual(withReadableTextPadding({ fontSize: "12px" }).padding, { x: 0, y: 10 });
  assert.deepEqual(withReadableTextPadding({ padding: { x: 5, y: 3 } }).padding, { x: 5, y: 10 });
  assert.deepEqual(withReadableTextPadding({ padding: { x: 4, y: 14 } }).padding, { x: 4, y: 14 });
  assert.deepEqual(withReadableTextPadding({ padding: 12 }).padding, { x: 12, y: 12 });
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
  assert.ok(source.includes("if (Phaser.Input.Keyboard.JustDown(this.keys.drop)) this.dropCarried();"));
  assert.ok(source.includes("private updateCarriedLootVisual(): void"));
  assert.ok(source.includes("this.player.x + Math.cos(this.flashlightAngle) * carryOffset + 2"));
  assert.ok(source.includes("private dropCarried(): void"));
  assert.ok(source.includes('item.state = "world"'));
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
