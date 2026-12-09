import Phaser from "phaser";
import { playGameCue, startAmbientDrone } from "../audio/gameAudio.js";
import { BALANCE, LOOT, ROOMS, type LootDefinition } from "../../data/gameData";
import {
  generateWorldLayout,
  getRoomPassageGeometry,
  swapGeneratedRooms,
  type GeneratedWorldLayout,
  type LayoutDoorDefinition
} from "../../game/worldLayout.js";
import { roomIndexAtPosition } from "../../game/worldLayout.js";
import {
  buildVisibilityPolygon as buildOccludedVisibilityPolygon,
  castRayToWall,
  isPointBlockedByWalls
} from "../../game/visibility.js";
import { canSprint, updateStamina } from "../../game/stamina.js";
import { restartSceneIfEnded } from "../../game/runLifecycle.js";
import { getDropPosition } from "../../game/lootDrop.js";
import { getPressedNetworkActions } from "../../game/networkActions.js";
import { getEchoPulseTarget } from "../../game/entitySignals.js";
import { canWispHit, createWispState, findNearestWispNoise, getWispNextPosition, recordWispHit } from "../../game/wisp.js";
import { getHauntedFurnitureLane, isWithinHauntedFurnitureSweep } from "../../game/hauntedFurniture.js";
import {
  createEntityProgressionState,
  gainEntityDread,
  getEntityPassiveEffects,
  getEntityUpgradeEffects,
  purchaseEntityPassive as purchaseEntityPassiveState,
  purchaseEntityUpgrade as purchaseEntityUpgradeState,
  type EntityPassiveKey,
  type EntityProgressionState,
  type EntityUpgradeKey
} from "../../game/entityProgression.js";
import { claimLoot, dropLoot, secureLoot } from "../../game/teamLoot.js";
import {
  LIFE_STATES,
  addStun,
  createHealthState,
  damageHealth,
  healHealthState,
  reviveHealthState,
  tickHealthState,
  type HealthState
} from "../../game/health.js";
import type { PeerRoom } from "../../net/peerRoom.js";
import { withReadableTextPadding } from "../ui/textStyle.js";

const FOG_TEXTURE_KEY = "explorer-vision-fog";

interface WallBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface LightPoint {
  x: number;
  y: number;
}

interface LootObject extends LootDefinition {
  state: "world" | "carried" | "secured";
  carrierId?: string;
  sprite: Phaser.GameObjects.Image;
  aura: Phaser.GameObjects.Image | null;
  lightRevealed: boolean;
  discoveryCuePlayed: boolean;
}

interface NoiseEvent {
  x: number;
  y: number;
  intensity: number;
  createdAt: number;
  expiresAt: number;
}

interface TemporarySpot {
  id: string;
  x: number;
  y: number;
  expiresAt: number;
}

interface EntityWisp {
  id: string;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  expiresAt: number;
  lastHitAtByPlayer: Record<string, number>;
}

interface HauntedFurnitureAttack {
  id: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  length: number;
  width: number;
  warningEndsAt: number;
  chargeEndsAt: number;
  expiresAt: number;
  previousDistance: number;
  hitPlayerIds: string[];
}

interface NetworkRemotePlayer {
  id: string;
  displayName: string;
  sprite: Phaser.GameObjects.Sprite;
  keys: Record<string, boolean>;
  updatedAt: number;
  health: number;
  lifeState: "alive" | "downed" | "respawning";
  downedMsRemaining: number;
  respawnMsRemaining: number;
  protectionMsRemaining: number;
  stunMsRemaining: number;
  bandages: number;
  medkits: number;
  stamina: number;
  sprintLocked: boolean;
  lastMode: string;
  targetX: number;
  targetY: number;
  nextNoiseAt: number;
  nextDustAt?: number;
  carriedItemId?: string;
}

interface ExploreSceneData {
  networkRoom?: PeerRoom;
  networkMode?: "host" | "client";
  worldSeed?: number;
}

interface LayoutDoorPart {
  definition: LayoutDoorDefinition;
  sprite: Phaser.GameObjects.Rectangle;
}

export class ExploreScene extends Phaser.Scene {
  private player!: Phaser.Physics.Arcade.Sprite;
  private walls!: Phaser.Physics.Arcade.StaticGroup;
  private gateParts: Phaser.GameObjects.Rectangle[] = [];
  private doorParts = new Map<string, LayoutDoorPart>();
  private worldLayout!: GeneratedWorldLayout;
  private roomFloorParts: Array<Phaser.GameObjects.Rectangle | undefined> = [];
  private roomLabelParts: Array<Phaser.GameObjects.Text | undefined> = [];
  private roomFeatureParts: Phaser.GameObjects.GameObject[][] = [];
  private roomWallParts: Phaser.GameObjects.Rectangle[][] = [];
  private roomFurnitureParts: Phaser.GameObjects.GameObject[][] = [];
  private loot: LootObject[] = [];
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private hud!: Phaser.GameObjects.Text;
  private hudHealthText!: Phaser.GameObjects.Text;
  private hudStaminaText!: Phaser.GameObjects.Text;
  private hudPanel!: Phaser.GameObjects.Graphics;
  private hudBars!: Phaser.GameObjects.Graphics;
  private hudCamera!: Phaser.Cameras.Scene2D.Camera;
  private hudHealthOffset = 96;
  private hudStaminaOffset = 135;
  private health: number = BALANCE.explorer.maxHealth;
  private lifeState: "alive" | "downed" | "respawning" = LIFE_STATES.ALIVE;
  private downedMsRemaining = 0;
  private respawnMsRemaining = 0;
  private protectionMsRemaining = 0;
  private stunMsRemaining = 0;
  private bandages = 0;
  private medkits = 0;
  private reviveChannels = new Map<string, { targetId: string; progressMs: number }>();
  private bandageChannels = new Map<string, { targetId: string; progressMs: number }>();
  private prompt!: Phaser.GameObjects.Text;
  private message!: Phaser.GameObjects.Text;
  private mapGraphic!: Phaser.GameObjects.Graphics;
  private mapLabel!: Phaser.GameObjects.Text;
  private fogTexture!: Phaser.Textures.CanvasTexture;
  private fogContext!: CanvasRenderingContext2D;
  private fogImage!: Phaser.GameObjects.Image;
  private flashlightGraphic!: Phaser.GameObjects.Graphics;
  private flashlightVisibilityPolygon: LightPoint[] = [];
  private nextFogRefreshAt = 0;
  private flashlightAngle = 0;
  private mapOpen = false;
  private flashlightOn = true;
  private gateUnlocked = false;
  private money = 0;
  private stamina = 100;
  private sprintLocked = false;
  private carried: LootObject | null = null;
  private restarting = false;
  private exploredRooms = new Set<number>();
  private noiseEvents: NoiseEvent[] = [];
  private remainingMs = BALANCE.round.durationSeconds * 1000;
  private nextFootstepAt = 0;
  private nextSprintDustAt = 0;
  private nextNoiseAt = 0;
  private ambientEnabled = true;
  private ambientStopper: (() => void) | null = null;
  private wispCuePlayedForId = "";
  private messageUntil = 0;
  private ended = false;
  private won = false;
  private lastMode = "Walking";
  private networkRoom: PeerRoom | null = null;
  private networkMode: "host" | "client" | null = null;
  private remotePlayers = new Map<string, NetworkRemotePlayer>();
  private remotePlayerInputs = new Map<string, { keys: Record<string, boolean>; updatedAt: number }>();
  private localNetworkTarget: { x: number; y: number } | null = null;
  private networkSnapshotSequence = 0;
  private nextNetworkSnapshotAt = 0;
  private networkPlayerCount = 1;
  private entityInputKeys: Record<string, boolean> = {};
  private entityInfluence: number = BALANCE.entity.startingInfluence;
  private entityProgression: EntityProgressionState = createEntityProgressionState();
  private nextEntityDreadAt = BALANCE.entity.dreadGainIntervalMs;
  private nextEntitySpotId = 0;
  private entityTemporarySpots: TemporarySpot[] = [];
  private entityWisp: EntityWisp | null = null;
  private wispGraphic!: Phaser.GameObjects.Graphics;
  private nextWispReadyAt = 0;
  private nextWispId = 0;
  private hauntedFurnitureAttack: HauntedFurnitureAttack | null = null;
  private hauntedFurnitureGraphic!: Phaser.GameObjects.Graphics;
  private nextFurnitureReadyAt = 0;
  private nextFurnitureId = 0;
  private nextBarricadeReadyAt = 0;
  private nextRoomRearrangeReadyAt = 0;
  private roomRearrangeCount = 0;

  private readonly worldWidth = BALANCE.world.columns * BALANCE.world.roomWidth;
  private readonly worldHeight = BALANCE.world.rows * BALANCE.world.roomHeight + BALANCE.world.outsideHeight;

  private get vanX(): number {
    return BALANCE.world.roomWidth * 1.5;
  }

  private get vanY(): number {
    return BALANCE.world.rows * BALANCE.world.roomHeight + BALANCE.world.outsideHeight / 2;
  }

  constructor() {
    super("ExploreScene");
  }

  private addReadableText(
    x: number,
    y: number,
    text: string,
    style: Phaser.Types.GameObjects.Text.TextStyle
  ): Phaser.GameObjects.Text {
    return this.add.text(x, y, text, withReadableTextPadding(style));
  }

  preload(): void {
    const base = import.meta.env.BASE_URL;
    this.load.spritesheet(
      "characters",
      base + "assets/kenney/characters/characters_spritesheet.png",
      { frameWidth: 16, frameHeight: 16, spacing: 1 }
    );
    this.load.spritesheet(
      "interior",
      base + "assets/kenney/interior/interior_tilemap.png",
      { frameWidth: 16, frameHeight: 16, spacing: 1 }
    );
    this.load.atlasXML(
      "items",
      base + "assets/kenney/demo-extras/items/generic-items-spritesheet.png",
      base + "assets/kenney/demo-extras/items/generic-items-spritesheet.xml"
    );
    this.load.audio("stepA", base + "assets/kenney/demo-extras/audio/footstep00.ogg");
    this.load.audio("stepB", base + "assets/kenney/demo-extras/audio/footstep06.ogg");
    this.load.audio("doorOpen", base + "assets/kenney/demo-extras/audio/doorOpen_1.ogg");
    this.load.audio("doorClose", base + "assets/kenney/demo-extras/audio/doorClose_1.ogg");
    this.load.audio("coins", base + "assets/kenney/demo-extras/audio/handleCoins.ogg");
    this.load.image("sprintDust", base + "assets/effects/sprint-dust.svg");
    this.load.image("relicAuraMirror", base + "assets/effects/relic-aura-violet.svg");
    this.load.image("relicAuraChapel", base + "assets/effects/relic-aura-gold.svg");
    this.load.image("relicMirror", base + "assets/effects/cursed-mirror.svg");
    this.load.image("relicReliquary", base + "assets/effects/chapel-reliquary.svg");
  }

  private resetRunState(): void {
    this.gateParts = [];
    this.doorParts.clear();
    this.roomFloorParts = [];
    this.roomLabelParts = [];
    this.roomFeatureParts = [];
    this.roomWallParts = [];
    this.roomFurnitureParts = [];
    this.loot = [];
    this.flashlightVisibilityPolygon = [];
    this.nextFogRefreshAt = 0;
    this.flashlightAngle = 0;
    this.mapOpen = false;
    this.flashlightOn = true;
    this.gateUnlocked = false;
    this.money = 0;
    this.health = BALANCE.explorer.maxHealth;
    this.lifeState = LIFE_STATES.ALIVE;
    this.downedMsRemaining = 0;
    this.respawnMsRemaining = 0;
    this.protectionMsRemaining = 0;
    this.stunMsRemaining = 0;
    this.bandages = 0;
    this.medkits = 0;
    this.reviveChannels.clear();
    this.bandageChannels.clear();
    this.stamina = 100;
    this.sprintLocked = false;
    this.carried = null;
    this.exploredRooms = new Set<number>();
    this.noiseEvents = [];
    this.remainingMs = BALANCE.round.durationSeconds * 1000;
    this.nextFootstepAt = 0;
    this.nextSprintDustAt = 0;
    this.nextNoiseAt = 0;
    this.ambientStopper?.();
    this.ambientStopper = null;
    this.ambientEnabled = true;
    this.wispCuePlayedForId = "";
    this.messageUntil = 0;
    this.ended = false;
    this.won = false;
    this.restarting = false;
    this.lastMode = "Walking";
    this.remotePlayers.clear();
    this.remotePlayerInputs.clear();
    this.localNetworkTarget = null;
    this.networkSnapshotSequence = 0;
    this.nextNetworkSnapshotAt = 0;
    this.networkPlayerCount = 1;
    this.entityInputKeys = {};
    this.entityInfluence = BALANCE.entity.startingInfluence;
    this.entityProgression = createEntityProgressionState();
    this.nextEntityDreadAt = BALANCE.entity.dreadGainIntervalMs;
    this.nextEntitySpotId = 0;
    this.entityTemporarySpots = [];
    this.entityWisp = null;
    this.nextWispReadyAt = 0;
    this.nextWispId = 0;
    this.hauntedFurnitureAttack = null;
    this.nextFurnitureReadyAt = 0;
    this.nextFurnitureId = 0;
    this.nextBarricadeReadyAt = 0;
    this.nextRoomRearrangeReadyAt = 0;
    this.roomRearrangeCount = 0;
  }

  create(data: ExploreSceneData = {}): void {
    // Phaser reuses this Scene instance on restart, so reset all run-owned
    // state before rebuilding the world and HUD.
    this.resetRunState();
    this.networkRoom = data.networkRoom ?? null;
    this.networkMode = data.networkMode ?? null;
    const requestedSeed = this.networkRoom?.worldSeed ?? data.worldSeed ?? (Math.floor(Math.random() * 0x1_0000_0000) >>> 0);
    this.worldLayout = generateWorldLayout(requestedSeed, ROOMS, {
      columns: BALANCE.world.columns,
      rows: BALANCE.world.rows,
      roomWidth: BALANCE.world.roomWidth,
      roomHeight: BALANCE.world.roomHeight,
      doorWidth: BALANCE.world.doorWidth,
      gateColumn: BALANCE.world.columns - 1
    });
    this.physics.world.setBounds(0, 0, this.worldWidth, this.worldHeight);
    this.walls = this.physics.add.staticGroup();
    this.drawEnvironment();
    this.createLoot();

    const spawnOffset = this.networkMode === "client" ? 42 : 0;
    this.player = this.physics.add.sprite(this.vanX + spawnOffset, this.vanY + 8, "characters", 0);
    this.player.setScale(2.4);
    this.player.setDepth(60);
    this.player.setCollideWorldBounds(true);
    this.player.body!.setSize(10, 11);
    this.player.body!.setOffset(3, 3);
    this.physics.add.collider(this.player, this.walls);

    this.cameras.main.setBounds(0, 0, this.worldWidth, this.worldHeight);
    this.cameras.main.setZoom(1.35);
    this.cameras.main.startFollow(this.player, true, 0.13, 0.13);

    this.keys = this.input.keyboard!.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.W,
      down: Phaser.Input.Keyboard.KeyCodes.S,
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
      arrowUp: Phaser.Input.Keyboard.KeyCodes.UP,
      arrowDown: Phaser.Input.Keyboard.KeyCodes.DOWN,
      arrowLeft: Phaser.Input.Keyboard.KeyCodes.LEFT,
      arrowRight: Phaser.Input.Keyboard.KeyCodes.RIGHT,
      sneak: Phaser.Input.Keyboard.KeyCodes.SHIFT,
      sprint: Phaser.Input.Keyboard.KeyCodes.C,
      interact: Phaser.Input.Keyboard.KeyCodes.E,
      drop: Phaser.Input.Keyboard.KeyCodes.G,
      flashlight: Phaser.Input.Keyboard.KeyCodes.F,
      map: Phaser.Input.Keyboard.KeyCodes.M,
      ambientToggle: Phaser.Input.Keyboard.KeyCodes.V,
      buy: Phaser.Input.Keyboard.KeyCodes.B,
      revive: Phaser.Input.Keyboard.KeyCodes.R,
      bandage: Phaser.Input.Keyboard.KeyCodes.H,
      medkit: Phaser.Input.Keyboard.KeyCodes.J,
      buyBandage: Phaser.Input.Keyboard.KeyCodes.ONE,
      buyMedkit: Phaser.Input.Keyboard.KeyCodes.TWO
    }) as Record<string, Phaser.Input.Keyboard.Key>;
    this.input.keyboard?.on("keydown", this.handleSceneKeydown, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleSceneShutdown, this);

    // Draw fog into its own canvas texture and erase the illuminated areas.
    // Unlike inverted GeometryMasks, Canvas compositing behaves the same with
    // both Phaser's WebGL and Canvas renderers.
    if (this.textures.exists(FOG_TEXTURE_KEY)) this.textures.remove(FOG_TEXTURE_KEY);
    const fogScale = BALANCE.vision.textureScale;
    const texture = this.textures.createCanvas(
      FOG_TEXTURE_KEY,
      Math.ceil(this.worldWidth * fogScale),
      Math.ceil(this.worldHeight * fogScale)
    );
    if (!texture) throw new Error("Could not create the Explorer vision texture.");
    this.fogTexture = texture;
    this.fogContext = texture.getContext();
    this.fogImage = this.add.image(0, 0, FOG_TEXTURE_KEY)
      .setOrigin(0)
      .setScale(1 / fogScale)
      .setDepth(40);
    this.flashlightGraphic = this.add.graphics().setDepth(41);
    this.wispGraphic = this.add.graphics().setDepth(59);
    this.hauntedFurnitureGraphic = this.add.graphics().setDepth(58);
    this.updateFlashlight();
    this.redrawFog(0);

    this.hudPanel = this.add.graphics().setScrollFactor(0).setDepth(498);
    this.hudBars = this.add.graphics().setScrollFactor(0).setDepth(501);
    this.hud = this.addReadableText(0, 0, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "13px",
      color: "#f0e2c9",
      lineSpacing: 3
    }).setScrollFactor(0).setDepth(500);
    this.hudHealthText = this.addReadableText(0, 0, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "11px",
      color: "#e5b3aa"
    }).setScrollFactor(0).setDepth(502);
    this.hudStaminaText = this.addReadableText(0, 0, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "11px",
      color: "#e7d09d"
    }).setScrollFactor(0).setDepth(502);
    this.layoutHud(this.scale.width, this.scale.height);

    this.prompt = this.addReadableText(this.scale.width / 2, this.scale.height - 44, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "14px",
      color: "#fff0d6",
      backgroundColor: "#101116dd",
      padding: { x: 12, y: 8 }
    }).setOrigin(0.5).setScrollFactor(0).setDepth(510);

    this.message = this.addReadableText(this.scale.width / 2, this.scale.height * 0.23, "", {
      fontFamily: "Georgia, serif",
      fontSize: "20px",
      color: "#f2d9a8",
      backgroundColor: "#111119dd",
      padding: { x: 14, y: 10 },
      align: "center"
    }).setOrigin(0.5).setScrollFactor(0).setDepth(520).setVisible(false);

    this.mapGraphic = this.add.graphics().setScrollFactor(0).setDepth(505);
    this.mapLabel = this.addReadableText(this.scale.width - 190, 18, "TEAM MAP  [M]", {
      fontFamily: "Arial, sans-serif",
      fontSize: "10px",
      color: "#d7c6a9",
      letterSpacing: 2
    }).setScrollFactor(0).setDepth(506);
    this.refreshMap();
    this.layoutMapLabel(this.scale.width, this.scale.height);
    this.layoutExplorerOverlays(this.scale.width, this.scale.height);

    this.scale.on("resize", (size: Phaser.Structs.Size) => {
      this.hudCamera?.setViewport(0, 0, size.width, size.height).setScroll(0, 0).setZoom(1);
      this.layoutHud(size.width, size.height);
      this.layoutExplorerOverlays(size.width, size.height);
      this.layoutMapLabel(size.width, size.height);
    });

    this.setupHudCamera();
    this.setupNetworkRoom();
    this.ambientStopper = startAmbientDrone(this);
    this.revealCurrentRoom();
    this.showMessage(
      this.networkRoom
        ? "Online Explorer run started. Stay together and watch the darkness."
        : "Find valuables, sell them at the van, then unlock the sealed wing.",
      4200
    );
    this.updateHud();
  }

  update(time: number, delta: number): void {
    if (this.ended) return;

    if (this.networkMode !== "client") this.updateLocalHealth(delta);
    this.updateMovement(time, delta);
    if (this.networkMode === "host") {
      this.updateHostRemotePlayers(time, delta);
      this.updateEntityResources(time, delta);
      this.updateEntityWisp(time, delta);
      this.updateHauntedFurnitureAttack(time);
      this.updateDoorBarricades(time);
      this.entityTemporarySpots = this.entityTemporarySpots.filter((spot) => spot.expiresAt > time);
      if (time >= this.nextNetworkSnapshotAt) {
        this.nextNetworkSnapshotAt = time + 1000 / 15;
        this.broadcastNetworkSnapshot(time);
      }
    } else if (this.networkMode === "client") {
      this.updateClientNetworkPlayers(delta);
    }

    this.updateFlashlight();
    this.updateNetworkPlayerVisibility();
    this.updateEntityWispGraphic(time);
    this.updateHauntedFurnitureGraphic(time);
    this.redrawFog(time);
    this.updateLootVisibility();
    this.updateRelicAuraVisuals(time);
    this.revealCurrentRoom();
    this.updateInteractionPrompt();
    this.updateHud();
    this.noiseEvents = this.noiseEvents.filter((event) => event.expiresAt > time);

    if (this.mapOpen) this.refreshMap();

    if (this.networkMode !== "client") {
      this.remainingMs = Math.max(0, this.remainingMs - delta);
      if (this.remainingMs <= 0) this.finishRun(false);
    }
  }

  private drawEnvironment(): void {
    const roomW = BALANCE.world.roomWidth;
    const roomH = BALANCE.world.roomHeight;
    const wall = BALANCE.world.wallThickness;
    const door = BALANCE.world.doorWidth;
    const floorHeight = BALANCE.world.rows * roomH;
    const entranceHalfWidth = 110;

    this.add.rectangle(
      this.worldWidth / 2,
      this.worldHeight / 2,
      this.worldWidth,
      this.worldHeight,
      0x111217
    ).setDepth(-10);

    this.worldLayout.rooms.forEach((room, index) => {
      const x = room.column * roomW;
      const y = room.row * roomH;
      this.roomFloorParts[index] = this.add.rectangle(
        x + roomW / 2,
        y + roomH / 2,
        roomW - wall,
        roomH - wall,
        room.type === "corridor" ? 0x302a29 :
          room.type === "t-junction" ? 0x42372f :
            room.type === "locked" ? 0x302b35 :
              index % 2 === 0 ? 0x38302b : 0x342d2a
      ).setDepth(0);
      this.roomFeatureParts[index] = [];
      this.roomWallParts[index] = [];
      this.roomFurnitureParts[index] = [];
      this.drawRoomFeature(index);

      for (let plank = 0; plank < 10; plank += 1) {
        const lineY = y + 34 + plank * 25;
        this.add.line(0, lineY, x + wall, lineY, x + roomW - wall, lineY, 0x78604a, 0.16)
          .setOrigin(0)
          .setDepth(1);
      }

      this.roomLabelParts[index] = this.addReadableText(x + 32, y + 28, room.name.toUpperCase(), {
        fontFamily: "Georgia, serif",
        fontSize: "11px",
        color: "#b6a48c",
        letterSpacing: 1
      }).setDepth(3);

      if (room.type === "normal" || room.type === "locked") {
        this.drawFurniture(x, y, room.id, this.roomFurnitureParts[index]);
      }
    });

    // Exterior shell. The opening at the bottom aligns with the van.
    this.addWall(0, 0, this.worldWidth, wall);
    this.addWall(0, 0, wall, floorHeight);
    this.addWall(this.worldWidth - wall, 0, wall, floorHeight);
    this.addWall(0, floorHeight, this.vanX - entranceHalfWidth, wall);
    this.addWall(
      this.vanX + entranceHalfWidth,
      floorHeight,
      this.worldWidth - (this.vanX + entranceHalfWidth),
      wall
    );

    // Only generated graph edges receive doorways. Every other cell boundary
    // is a solid wall, so the floor plan changes when the seed changes.
    const doorByPair = new Map(
      this.worldLayout.doors.map((door) => [door.from + "-" + door.to, door])
    );
    for (let row = 0; row < BALANCE.world.rows; row += 1) {
      const roomY = row * roomH;
      for (let boundaryColumn = 1; boundaryColumn < BALANCE.world.columns; boundaryColumn += 1) {
        const boundaryX = boundaryColumn * roomW;
        const from = row * BALANCE.world.columns + boundaryColumn - 1;
        const to = from + 1;
        const layoutDoor = doorByPair.get(from + "-" + to);
        if (!layoutDoor) {
          this.addWall(boundaryX, roomY, wall, roomH);
          continue;
        }
        this.addWall(boundaryX, roomY, wall, (roomH - door) / 2);
        this.addWall(boundaryX, roomY + (roomH + door) / 2, wall, (roomH - door) / 2);
        this.createLayoutDoor(layoutDoor, boundaryX + wall / 2, roomY + roomH / 2, wall, door);
      }
    }

    for (let boundaryRow = 1; boundaryRow < BALANCE.world.rows; boundaryRow += 1) {
      const boundaryY = boundaryRow * roomH;
      for (let column = 0; column < BALANCE.world.columns; column += 1) {
        const from = (boundaryRow - 1) * BALANCE.world.columns + column;
        const to = boundaryRow * BALANCE.world.columns + column;
        const layoutDoor = doorByPair.get(from + "-" + to);
        if (!layoutDoor) {
          this.addWall(column * roomW, boundaryY, roomW, wall);
          continue;
        }
        const roomX = column * roomW;
        this.addWall(roomX, boundaryY, (roomW - door) / 2, wall);
        this.addWall(roomX + (roomW + door) / 2, boundaryY, (roomW - door) / 2, wall);
        this.createLayoutDoor(layoutDoor, roomX + roomW / 2, boundaryY + wall / 2, door, wall);
      }
    }

    // The safe van sits outside the central entrance and remains the extraction
    // and purchasing point as the room grid grows.
    this.add.rectangle(this.vanX, this.vanY, 280, 110, 0x25262b)
      .setStrokeStyle(2, 0x504b4c)
      .setDepth(1);
    const van = this.add.graphics().setDepth(8);
    van.fillStyle(0x8a8e8d, 1);
    van.fillRoundedRect(this.vanX - 82, this.vanY - 40, 164, 64, 10);
    van.fillStyle(0x404b52, 1);
    van.fillRoundedRect(this.vanX - 58, this.vanY - 32, 54, 29, 4);
    van.fillRoundedRect(this.vanX + 4, this.vanY - 32, 61, 29, 4);
    van.fillStyle(0x1a1b20, 1);
    van.fillCircle(this.vanX - 51, this.vanY + 22, 13);
    van.fillCircle(this.vanX + 51, this.vanY + 22, 13);
    van.fillStyle(0xd0b77f, 1);
    van.fillRect(this.vanX - 82, this.vanY + 3, 164, 6);
    this.addReadableText(this.vanX, this.vanY + 48, "THE VAN  ·  SAFE ZONE", {
      fontFamily: "Arial, sans-serif",
      fontSize: "11px",
      color: "#d2c1a6",
      letterSpacing: 2
    }).setOrigin(0.5).setDepth(8);
    this.addReadableText(this.vanX, floorHeight - 24, "ENTRANCE", {
      fontFamily: "Arial, sans-serif",
      fontSize: "9px",
      color: "#bba98b",
      letterSpacing: 2
    }).setOrigin(0.5).setDepth(8);
  }

  private drawRoomFeature(roomIndex: number): void {
    const room = this.worldLayout.rooms[roomIndex];
    if (!room) return;
    const roomW = BALANCE.world.roomWidth;
    const roomH = BALANCE.world.roomHeight;
    const x = room.column * roomW;
    const y = room.row * roomH;
    const parts = this.roomFeatureParts[roomIndex] ?? (this.roomFeatureParts[roomIndex] = []);

    if (room.type !== "corridor" && room.type !== "t-junction") {
      parts.push(
        this.add.rectangle(
          x + roomW / 2,
          y + roomH / 2 + 5,
          142,
          92,
          room.type === "locked" ? 0x3e3440 : roomIndex % 2 === 0 ? 0x524038 : 0x4a3c35,
          0.84
        ).setStrokeStyle(3, room.type === "locked" ? 0xa44646 : 0x9a7956, 0.55).setDepth(2)
      );
      return;
    }

    const geometry = getRoomPassageGeometry(this.worldLayout, roomIndex, {
      wallThickness: BALANCE.world.wallThickness,
      laneWidth: 76
    });
    if (!geometry) return;
    const carpet = this.add.graphics().setDepth(2);
    carpet.fillStyle(room.type === "corridor" ? 0x514238 : 0x5a493b, 0.82);
    for (const rect of geometry.floorRects) {
      carpet.fillRoundedRect(rect.x, rect.y, rect.width, rect.height, 6);
    }
    parts.push(carpet);

    for (const wall of geometry.wallRects) {
      this.createRoomDivider(roomIndex, wall.x, wall.y, wall.width, wall.height);
    }
  }

  private createRoomDivider(
    roomIndex: number,
    centerX: number,
    centerY: number,
    width: number,
    height: number
  ): void {
    const divider = this.add.rectangle(centerX, centerY, width, height, 0x55474a)
      .setStrokeStyle(2, 0x2a252b)
      .setDepth(10);
    this.physics.add.existing(divider, true);
    this.walls.add(divider);
    (this.roomWallParts[roomIndex] ?? (this.roomWallParts[roomIndex] = [])).push(divider);
  }

  private applyRoomPresentation(roomIndex: number): void {
    const room = this.worldLayout.rooms[roomIndex];
    if (!room) return;
    this.roomFloorParts[roomIndex]?.setFillStyle(
      room.type === "corridor" ? 0x302a29 :
        room.type === "t-junction" ? 0x42372f :
          room.type === "locked" ? 0x302b35 :
            roomIndex % 2 === 0 ? 0x38302b : 0x342d2a
    );
    this.roomLabelParts[roomIndex]?.setText(room.name.toUpperCase());
    for (const divider of this.roomWallParts[roomIndex] ?? []) {
      this.walls.remove(divider, true, true);
    }
    this.roomWallParts[roomIndex] = [];
    for (const part of this.roomFeatureParts[roomIndex] ?? []) part.destroy();
    this.roomFeatureParts[roomIndex] = [];
    this.drawRoomFeature(roomIndex);
    for (const part of this.roomFurnitureParts[roomIndex] ?? []) part.destroy();
    this.roomFurnitureParts[roomIndex] = [];
    if (room.type === "normal" || room.type === "locked") {
      this.drawFurniture(
        room.column * BALANCE.world.roomWidth,
        room.row * BALANCE.world.roomHeight,
        room.id,
        this.roomFurnitureParts[roomIndex]
      );
    }
  }

  private syncLayoutDoorSprites(): void {
    for (const part of this.doorParts.values()) {
      const door = part.definition;
      const barricaded = door.barricadedUntil > this.time.now;
      const blocked = door.locked || !door.open || barricaded;
      const body = part.sprite.body as Phaser.Physics.Arcade.StaticBody | undefined;
      if (body) body.enable = blocked;
      part.sprite.setVisible(blocked);
      if (barricaded) {
        part.sprite.setFillStyle(0x75434e).setStrokeStyle(3, 0xc98b99);
      } else {
        part.sprite.setFillStyle(door.kind === "gate" ? 0x765040 :
          door.kind === "locked-room" ? 0x68434a : 0x705942)
          .setStrokeStyle(3, door.kind === "normal" ? 0xc2a274 : 0xe0a26d);
      }
    }
  }

  private moveRoomLoot(firstIndex: number, secondIndex: number): void {
    const first = this.worldLayout.rooms[firstIndex];
    const second = this.worldLayout.rooms[secondIndex];
    if (!first || !second) return;
    const deltaX = (second.column - first.column) * BALANCE.world.roomWidth;
    const deltaY = (second.row - first.row) * BALANCE.world.roomHeight;
    for (const item of this.loot) {
      if (item.state !== "world") continue;
      if (item.room === firstIndex) {
        item.x += deltaX;
        item.y += deltaY;
        item.room = secondIndex;
        item.sprite.setPosition(item.sprite.x + deltaX, item.sprite.y + deltaY);
      } else if (item.room === secondIndex) {
        item.x -= deltaX;
        item.y -= deltaY;
        item.room = firstIndex;
        item.sprite.setPosition(item.sprite.x - deltaX, item.sprite.y - deltaY);
      }
    }
  }

  private findFarthestUnoccupiedRoomPair(occupied: Set<number>): [number, number] | null {
    const available = this.worldLayout.rooms
      .map((room) => room.index)
      .filter((index) => !occupied.has(index));
    if (available.length < 2) return null;

    const adjacency = this.worldLayout.rooms.map(() => [] as number[]);
    for (const door of this.worldLayout.doors) {
      adjacency[door.from]?.push(door.to);
      adjacency[door.to]?.push(door.from);
    }

    let bestDistance = -1;
    const bestPairs: Array<[number, number]> = [];
    for (let a = 0; a < available.length; a += 1) {
      const source = available[a];
      const distances = new Map<number, number>([[source, 0]]);
      const queue = [source];
      for (let cursor = 0; cursor < queue.length; cursor += 1) {
        const current = queue[cursor];
        for (const next of adjacency[current] ?? []) {
          if (distances.has(next)) continue;
          distances.set(next, distances.get(current)! + 1);
          queue.push(next);
        }
      }
      for (let b = a + 1; b < available.length; b += 1) {
        const target = available[b];
        if (this.worldLayout.rooms[source]?.exitCount !== this.worldLayout.rooms[target]?.exitCount) continue;
        const distance = distances.get(target) ?? -1;
        if (distance > bestDistance) {
          bestDistance = distance;
          bestPairs.length = 0;
          bestPairs.push([source, target]);
        } else if (distance === bestDistance) {
          bestPairs.push([source, target]);
        }
      }
    }
    if (bestPairs.length === 0) return null;
    return bestPairs[(this.worldLayout.seed + this.roomRearrangeCount) % bestPairs.length];
  }

  private activateEntityRoomRearrange(): void {
    if (this.ended || this.networkMode !== "host" || !this.networkRoom) return;
    const now = this.time.now;
    if (this.entityProgression.dreadEarned < BALANCE.entity.rearrangeRoomsUnlockDread) return;
    if (now < this.nextRoomRearrangeReadyAt) return;
    if (this.entityInfluence < BALANCE.entity.rearrangeRoomsInfluenceCost) return;

    const occupied = new Set<number>();
    const markOccupied = (x: number, y: number): void => {
      const index = roomIndexAtPosition(
        x, y,
        BALANCE.world.roomWidth, BALANCE.world.roomHeight,
        BALANCE.world.columns, BALANCE.world.rows
      );
      if (index !== null) occupied.add(index);
    };
    if (this.lifeState !== LIFE_STATES.RESPAWNING) markOccupied(this.player.x, this.player.y);
    for (const remote of this.remotePlayers.values()) {
      if (remote.lifeState !== LIFE_STATES.RESPAWNING) markOccupied(remote.sprite.x, remote.sprite.y);
    }

    const pair = this.findFarthestUnoccupiedRoomPair(occupied);
    if (!pair) return;
    const [firstIndex, secondIndex] = pair;
    if (!swapGeneratedRooms(this.worldLayout, firstIndex, secondIndex, this.gateUnlocked)) return;

    this.moveRoomLoot(firstIndex, secondIndex);
    this.exploredRooms.delete(firstIndex);
    this.exploredRooms.delete(secondIndex);
    this.applyRoomPresentation(firstIndex);
    this.applyRoomPresentation(secondIndex);
    this.syncLayoutDoorSprites();
    this.entityInfluence -= BALANCE.entity.rearrangeRoomsInfluenceCost;
    this.nextRoomRearrangeReadyAt = now + BALANCE.entity.rearrangeRoomsCooldownMs;
    this.roomRearrangeCount += 1;
    this.refreshMap();
    this.showMessage("The mansion shifts. Two empty rooms have traded places.", 2200);
  }

  private drawFurniture(
    roomX: number,
    roomY: number,
    roomId: string,
    parts: Phaser.GameObjects.GameObject[]
  ): void {
    const offset = [...roomId].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 3;
    const furnitureFrames = [0, 1, 2, 3, 7, 8, 9, 10, 11, 12, 13, 14];
    const spots = [
      [76, 80], [330, 84], [88, 232], [334, 230],
      [160, 62], [264, 242]
    ];
    spots.forEach((spot, index) => {
      const frame = furnitureFrames[(index + offset * 3) % furnitureFrames.length];
      parts.push(
        this.add.image(roomX + spot[0], roomY + spot[1], "interior", frame)
          .setScale(2)
          .setDepth(4)
      );
    });

    const tableX = roomX + 210;
    const tableY = roomY + 150;
    parts.push(
      this.add.rectangle(tableX, tableY, 70, 38, 0x5c4331).setStrokeStyle(3, 0x9c7951).setDepth(5),
      this.add.rectangle(tableX, tableY + 21, 8, 13, 0x33271f).setDepth(4),
      this.add.rectangle(tableX - 28, tableY + 21, 8, 13, 0x33271f).setDepth(4)
    );
  }

  private createLayoutDoor(
    definition: LayoutDoorDefinition,
    x: number,
    y: number,
    width: number,
    height: number
  ): void {
    const color = definition.kind === "gate" ? 0x765040 :
      definition.kind === "locked-room" ? 0x68434a : 0x705942;
    const sprite = this.add.rectangle(x, y, width, height, color)
      .setStrokeStyle(3, definition.kind === "normal" ? 0xc2a274 : 0xe0a26d)
      .setDepth(7);
    this.physics.add.existing(sprite, true);
    this.walls.add(sprite);
    this.doorParts.set(definition.id, { definition, sprite });
    if (definition.kind === "gate") this.gateParts.push(sprite);
  }

  private nearestClosedDoor(x: number, y: number, maxDistance = 92): LayoutDoorPart | null {
    let nearest: LayoutDoorPart | null = null;
    let nearestDistance = maxDistance;
    for (const part of this.doorParts.values()) {
      if (part.definition.open) continue;
      const distance = Phaser.Math.Distance.Between(x, y, part.sprite.x, part.sprite.y);
      if (distance < nearestDistance) {
        nearest = part;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  private openLayoutDoor(part: LayoutDoorPart): boolean {
    const door = part.definition;
    if (door.open) return false;
    if (door.barricadedUntil > this.time.now) {
      this.showMessage("The Entity's barricade is still holding.", 1800);
      return false;
    }
    if (door.locked) {
      this.showMessage("This door is locked. Buy a gate key at the van.", 1900);
      return false;
    }
    door.open = true;
    const body = part.sprite.body as Phaser.Physics.Arcade.StaticBody | undefined;
    if (body) body.enable = false;
    part.sprite.setVisible(false);
    this.sound.play("doorOpen", { volume: 0.35 });
    this.emitNoiseAt(part.sprite.x, part.sprite.y, 1.5);
    this.refreshMap();
    return true;
  }

  private tryOpenNearbyDoor(x: number, y: number, playerName = "You"): boolean {
    const door = this.nearestClosedDoor(x, y);
    if (!door) return false;
    if (door.definition.barricadedUntil > this.time.now) {
      this.showMessage(playerName + ": the Entity has barricaded this passage.", 1800);
      return true;
    }
    if (door.definition.locked) {
      this.showMessage(playerName + ": this door is locked. Buy a gate key at the van.", 1900);
      return true;
    }
    if (this.openLayoutDoor(door)) {
      if (playerName !== "You") this.showMessage(playerName + " opened a door.", 1200);
    }
    return true;
  }

  private addWall(x: number, y: number, width: number, height: number): void {
    const block = this.add.rectangle(x + width / 2, y + height / 2, width, height, 0x55474a)
      .setStrokeStyle(2, 0x2a252b)
      .setDepth(10);
    this.physics.add.existing(block, true);
    this.walls.add(block);
    if (height <= BALANCE.world.wallThickness + 1) {
      this.add.rectangle(x + width / 2, y + height / 2 - 4, width, 5, 0x8f7357).setDepth(11);
    }
  }

  private createLoot(): void {
    this.loot = LOOT.map((definition) => {
      const isRelic = definition.kind === "relic";
      const texture = definition.id === "mirror" ? "relicMirror" : definition.id === "chapel-relic" ? "relicReliquary" : "";
      const sprite = isRelic ? this.add.image(definition.x, definition.y, texture).setScale(0.92) :
        this.add.image(definition.x, definition.y, "items", definition.icon).setScale(0.34);
      const auraTexture = definition.id === "mirror" ? "relicAuraMirror" : definition.id === "chapel-relic" ? "relicAuraChapel" : "";
      const aura = isRelic ? this.add.image(definition.x, definition.y + 4, auraTexture)
        .setScale(0.78).setDepth(24).setAlpha(0.36).setVisible(false) : null;
      sprite.setDepth(25).setAlpha(0.96).setVisible(false);
      return { ...definition, state: "world" as const, sprite, aura, lightRevealed: false, discoveryCuePlayed: false };
    });
  }

  private localHealthState(): HealthState {
    return {
      health: this.health,
      lifeState: this.lifeState,
      downedMsRemaining: this.downedMsRemaining,
      respawnMsRemaining: this.respawnMsRemaining,
      protectionMsRemaining: this.protectionMsRemaining,
      stunMsRemaining: this.stunMsRemaining
    };
  }

  private setLocalHealthState(state: HealthState): void {
    this.health = state.health;
    this.lifeState = state.lifeState;
    this.downedMsRemaining = state.downedMsRemaining;
    this.respawnMsRemaining = state.respawnMsRemaining;
    this.protectionMsRemaining = state.protectionMsRemaining;
    this.stunMsRemaining = state.stunMsRemaining;

    if (this.player?.active) {
      const body = this.player.body as Phaser.Physics.Arcade.Body | undefined;
      if (body) {
        body.enable = this.lifeState !== LIFE_STATES.RESPAWNING;
        if (!body.enable) body.stop();
      }
      this.player.setVisible(this.lifeState !== LIFE_STATES.RESPAWNING);
      if (this.lifeState === LIFE_STATES.DOWNED) this.player.setTint(0xaaa0a0);
      else this.player.clearTint();
    }
  }

  private remoteHealthState(remote: NetworkRemotePlayer): HealthState {
    return {
      health: remote.health,
      lifeState: remote.lifeState,
      downedMsRemaining: remote.downedMsRemaining,
      respawnMsRemaining: remote.respawnMsRemaining,
      protectionMsRemaining: remote.protectionMsRemaining,
      stunMsRemaining: remote.stunMsRemaining
    };
  }

  private setRemoteHealthState(remote: NetworkRemotePlayer, state: HealthState): void {
    remote.health = state.health;
    remote.lifeState = state.lifeState;
    remote.downedMsRemaining = state.downedMsRemaining;
    remote.respawnMsRemaining = state.respawnMsRemaining;
    remote.protectionMsRemaining = state.protectionMsRemaining;
    remote.stunMsRemaining = state.stunMsRemaining;

    const sprite = remote.sprite as Phaser.Physics.Arcade.Sprite;
    if (this.networkMode === "host" && sprite.body) {
      sprite.body.enable = state.lifeState !== LIFE_STATES.RESPAWNING;
      if (!sprite.body.enable) sprite.setVelocity(0, 0);
    }
    if (state.lifeState === LIFE_STATES.RESPAWNING) {
      sprite.setVisible(false);
    } else {
      sprite.setVisible(true);
      if (state.lifeState === LIFE_STATES.DOWNED) sprite.setTint(0xaaa0a0);
      else sprite.setTint(this.networkMode === "host" ? 0x9bc6df : 0xffffff);
    }
  }

  private cancelMedicalChannelsForPlayer(playerId: string): void {
    this.reviveChannels.delete(playerId);
    this.bandageChannels.delete(playerId);
    for (const [actorId, channel] of this.reviveChannels) {
      if (channel.targetId === playerId) this.reviveChannels.delete(actorId);
    }
    for (const [actorId, channel] of this.bandageChannels) {
      if (channel.targetId === playerId) this.bandageChannels.delete(actorId);
    }
  }

  private addEntityDread(amount: number): void {
    if (!this.networkRoom || this.networkMode !== "host" || amount <= 0) return;
    this.entityProgression = gainEntityDread(this.entityProgression, amount);
  }

  private applyLocalDamage(amount: number, source: string): boolean {
    const result = damageHealth(this.localHealthState(), amount, BALANCE.explorer);
    if (result.appliedDamage <= 0) return false;
    this.setLocalHealthState(result.state);
    this.addEntityDread(BALANCE.entity.dreadOnExplorerHit);
    this.emitInteractionNoise(4);

    if (result.becameDowned) {
      this.dropCarried();
      this.cancelMedicalChannelsForPlayer(this.localExplorerId());
      this.addEntityDread(BALANCE.entity.dreadOnExplorerDowned);
      this.emitInteractionNoise(4);
      this.showMessage("DOWNED! Crawl and wait for a teammate with a medkit.", 3200);
    } else {
      this.showMessage(source + " hit you for " + result.appliedDamage + " damage.", 1600);
    }
    return true;
  }

  private applyRemoteDamage(remote: NetworkRemotePlayer, amount: number, source: string): boolean {
    const result = damageHealth(this.remoteHealthState(remote), amount, BALANCE.explorer);
    if (result.appliedDamage <= 0) return false;
    this.setRemoteHealthState(remote, result.state);
    this.addEntityDread(BALANCE.entity.dreadOnExplorerHit);
    this.emitNoiseAt(remote.sprite.x, remote.sprite.y, 4);

    if (result.becameDowned) {
      this.dropForRemotePlayer(remote);
      this.cancelMedicalChannelsForPlayer(remote.id);
      this.addEntityDread(BALANCE.entity.dreadOnExplorerDowned);
      this.emitNoiseAt(remote.sprite.x, remote.sprite.y, 4);
      this.showMessage(remote.displayName + " is down! Revive them with a medkit.", 3000);
    } else {
      this.showMessage(remote.displayName + " was hit by " + source + ".", 1500);
    }
    return true;
  }

  private applyLocalStun(durationMs: number): void {
    this.setLocalHealthState(addStun(this.localHealthState(), durationMs));
    this.player.setVelocity(0, 0);
  }

  private applyRemoteStun(remote: NetworkRemotePlayer, durationMs: number): void {
    this.setRemoteHealthState(remote, addStun(this.remoteHealthState(remote), durationMs));
    (remote.sprite as Phaser.Physics.Arcade.Sprite).setVelocity(0, 0);
  }

  private updateLocalHealth(delta: number): void {
    const tick = tickHealthState(this.localHealthState(), delta, BALANCE.explorer);
    this.setLocalHealthState(tick.state);

    if (tick.bledOut) {
      this.showMessage("You bled out. Returning to the van in 20 seconds.", 2500);
      this.emitInteractionNoise(3);
    }
    if (tick.respawned) {
      this.player.setPosition(this.vanX, this.vanY + 8).setVisible(true).clearTint();
      this.showMessage("Recovered at the van with 50 HP.", 2200);
    }

    if (this.lifeState === LIFE_STATES.ALIVE && this.isAtVan() && this.health < BALANCE.explorer.maxHealth) {
      const healed = healHealthState(
        this.localHealthState(),
        BALANCE.explorer.vanHealPerSecond * delta / 1000,
        BALANCE.explorer.maxHealth
      );
      this.setLocalHealthState(healed.state);
    }
  }

  private updateRemoteHealth(remote: NetworkRemotePlayer, delta: number): void {
    const tick = tickHealthState(this.remoteHealthState(remote), delta, BALANCE.explorer);
    this.setRemoteHealthState(remote, tick.state);

    if (tick.bledOut) {
      this.showMessage(remote.displayName + " bled out. They will recover at the van.", 2200);
    }
    if (tick.respawned) {
      const remoteIndex = Math.max(0, [...this.remotePlayers.keys()].indexOf(remote.id));
      remote.sprite.setPosition(this.vanX + 42 + remoteIndex * 22, this.vanY + 8);
      remote.sprite.setVisible(true).setTint(0x9bc6df);
      this.showMessage(remote.displayName + " recovered at the van.", 1800);
    }

    if (
      remote.lifeState === LIFE_STATES.ALIVE &&
      this.isAtVanPosition(remote.sprite.x, remote.sprite.y) &&
      remote.health < BALANCE.explorer.maxHealth
    ) {
      const healed = healHealthState(
        this.remoteHealthState(remote),
        BALANCE.explorer.vanHealPerSecond * delta / 1000,
        BALANCE.explorer.maxHealth
      );
      this.setRemoteHealthState(remote, healed.state);
    }
  }

  private updateMovement(time: number, delta: number): void {
    let dx = 0;
    let dy = 0;
    if (this.keys.left.isDown || this.keys.arrowLeft.isDown) dx -= 1;
    if (this.keys.right.isDown || this.keys.arrowRight.isDown) dx += 1;
    if (this.keys.up.isDown || this.keys.arrowUp.isDown) dy -= 1;
    if (this.keys.down.isDown || this.keys.arrowDown.isDown) dy += 1;

    const moving = dx !== 0 || dy !== 0;
    const downed = this.lifeState === LIFE_STATES.DOWNED;
    const respawning = this.lifeState === LIFE_STATES.RESPAWNING;
    const sneaking = !downed && this.keys.sneak.isDown;
    const sprintRequested = !downed && !respawning && !sneaking && this.keys.sprint.isDown && moving;
    const sprinting = canSprint(sprintRequested, this.stamina, this.sprintLocked);
    const stunned = this.stunMsRemaining > 0;
    const networkClient = this.networkMode === "client" && this.networkRoom !== null;

    if (networkClient) {
      this.networkRoom!.sendInput({
        up: this.keys.up.isDown || this.keys.arrowUp.isDown,
        down: this.keys.down.isDown || this.keys.arrowDown.isDown,
        left: this.keys.left.isDown || this.keys.arrowLeft.isDown,
        right: this.keys.right.isDown || this.keys.arrowRight.isDown,
        sneak: this.keys.sneak.isDown,
        sprint: this.keys.sprint.isDown,
        interact: this.keys.interact.isDown,
        drop: this.keys.drop.isDown,
        buy: this.keys.buy.isDown,
        revive: this.keys.revive.isDown,
        bandage: this.keys.bandage.isDown,
        medkit: this.keys.medkit.isDown,
        buyBandage: this.keys.buyBandage.isDown,
        buyMedkit: this.keys.buyMedkit.isDown
      });
      // Predict locally for responsive movement, while the host simulates the
      // matching remote Arcade body and corrects this position from snapshots.
      const clientSpeed = respawning || stunned
        ? 0
        : downed
          ? BALANCE.explorer.downedCrawlSpeed
          : sneaking
            ? BALANCE.explorer.sneakSpeed
            : sprinting
              ? BALANCE.explorer.sprintSpeed
              : BALANCE.explorer.walkSpeed;
      if (moving && clientSpeed > 0) {
        const direction = new Phaser.Math.Vector2(dx, dy).normalize();
        this.player.setVelocity(direction.x * clientSpeed, direction.y * clientSpeed);
      } else {
        this.player.setVelocity(0, 0);
      }
      this.lastMode = downed ? "DOWNED" : respawning ? "RESPAWNING" :
        moving ? (sneaking ? "Sneaking" : sprinting ? "Sprinting" : "Walking") : "Resting";
    } else {
      const speed = respawning || stunned
        ? 0
        : downed
          ? BALANCE.explorer.downedCrawlSpeed
          : sneaking
            ? BALANCE.explorer.sneakSpeed
            : sprinting
              ? BALANCE.explorer.sprintSpeed
              : BALANCE.explorer.walkSpeed;

      if (moving && speed > 0) {
        const direction = new Phaser.Math.Vector2(dx, dy).normalize();
        this.player.setVelocity(direction.x * speed, direction.y * speed);
        this.lastMode = downed ? "DOWNED" : sneaking ? "Sneaking" : sprinting ? "Sprinting" : "Walking";
      } else {
        this.player.setVelocity(0, 0);
        this.lastMode = downed ? "DOWNED" : respawning ? "RESPAWNING" : stunned ? "STUNNED" : "Resting";
      }

      if (!downed && !respawning) {
        const staminaState = updateStamina(
          this.stamina,
          this.sprintLocked,
          sprinting,
          delta,
          BALANCE.explorer.staminaSeconds,
          BALANCE.explorer.staminaRecoverySeconds
        );
        this.stamina = staminaState.stamina;
        this.sprintLocked = staminaState.sprintLocked;
      }

      this.updateReviveChannel(
        this.localExplorerId(),
        this.player.x,
        this.player.y,
        this.keys.revive.isDown,
        delta,
        moving
      );
      this.updateBandageChannel(
        this.localExplorerId(),
        this.player.x,
        this.player.y,
        this.keys.bandage.isDown,
        delta,
        moving
      );
      if (this.lifeState === LIFE_STATES.ALIVE && Phaser.Input.Keyboard.JustDown(this.keys.medkit)) {
        this.useMedkitByActor(this.localExplorerId(), this.player.x, this.player.y);
      }
      if (this.lifeState === LIFE_STATES.ALIVE && Phaser.Input.Keyboard.JustDown(this.keys.buyBandage)) {
        this.buyBandageAt(this.player.x, this.player.y);
      }
      if (this.lifeState === LIFE_STATES.ALIVE && Phaser.Input.Keyboard.JustDown(this.keys.buyMedkit)) {
        this.buyMedkitAt(this.player.x, this.player.y);
      }
    }

    if (moving && this.lifeState !== LIFE_STATES.RESPAWNING && this.stunMsRemaining <= 0) {
      const interval = sneaking ? BALANCE.audio.sneakStepMs : sprinting ? BALANCE.audio.sprintStepMs : BALANCE.audio.walkStepMs;
      if (time >= this.nextFootstepAt) {
        this.nextFootstepAt = time + interval;
        if (!sneaking) {
          const key = Math.random() > 0.5 ? "stepA" : "stepB";
          this.sound.play(key, {
            volume: BALANCE.audio.footstepVolume * (sprinting ? 1.25 : 0.82),
            rate: sprinting ? Phaser.Math.FloatBetween(1.02, 1.12) : Phaser.Math.FloatBetween(0.94, 1.04)
          });
          if (sprinting) playGameCue(this, "sprint-step");
        }
      }

      if (sprinting && this.lifeState === LIFE_STATES.ALIVE && !stunned && time >= this.nextSprintDustAt) {
        const body = this.player.body as Phaser.Physics.Arcade.Body | undefined;
        if (body && body.velocity.length() > 40) this.emitSprintDust(this.player.x, this.player.y, this.player.depth, dx, dy);
        this.nextSprintDustAt = time + BALANCE.audio.sprintStepMs * Phaser.Math.FloatBetween(0.88, 1.12);
      } else if (!sprinting) {
        this.nextSprintDustAt = time;
      }

      if (!sneaking && time >= this.nextNoiseAt) {
        this.noiseEvents.push({
          x: this.player.x,
          y: this.player.y,
          intensity: sprinting ? 3 : 1,
          createdAt: time,
          expiresAt: this.getNoiseExpiryAt(time, sprinting ? 2400 : 1100)
        });
        this.nextNoiseAt = time + (sprinting ? 350 : 650);
      }
    }

    if (Phaser.Input.Keyboard.JustDown(this.keys.ambientToggle)) this.toggleAmbient();

    if (Phaser.Input.Keyboard.JustDown(this.keys.flashlight)) {
      this.flashlightOn = !this.flashlightOn;
      this.showMessage(this.flashlightOn ? "Flashlight on." : "Flashlight off.", 1000);
    }
    if (Phaser.Input.Keyboard.JustDown(this.keys.map)) {
      this.mapOpen = !this.mapOpen;
      this.refreshMap();
      this.layoutHud(this.scale.width, this.scale.height);
      this.layoutExplorerOverlays(this.scale.width, this.scale.height);
      this.updateHud();
    }
    if (!networkClient && this.lifeState === LIFE_STATES.ALIVE) {
      if (Phaser.Input.Keyboard.JustDown(this.keys.interact)) this.interact();
      if (Phaser.Input.Keyboard.JustDown(this.keys.drop)) this.dropCarried();
      if (Phaser.Input.Keyboard.JustDown(this.keys.buy)) this.buyGateKey();
    }
  }

  private setupNetworkRoom(): void {
    if (!this.networkRoom || !this.networkMode) return;

    this.networkRoom.setCallbacks({
      onInput: (input) => {
        if (this.networkMode !== "host") return;
        if (input.role === "entity") {
          const pressed = getPressedNetworkActions(input.keys, this.entityInputKeys);
          this.entityInputKeys = input.keys;
          if (pressed.entityPulse) this.activateEntityPulse();
          if (pressed.summonWisp) this.activateEntityWisp();
          if (pressed.hauntFurniture) this.activateHauntedFurniture();
          if (pressed.barricade) this.activateEntityBarricade();
          if (pressed.rearrangeRooms) this.activateEntityRoomRearrange();
          if (pressed.buyLingeringEcho) this.buyEntityUpgrade("lingeringEcho");
          if (pressed.buyWispHaste) this.buyEntityUpgrade("wispHaste");
          if (pressed.buyHauntReach) this.buyEntityUpgrade("hauntReach");
          if (pressed.buyInfluenceFlow) this.buyEntityPassive("influenceFlow");
          if (pressed.buyDeeperReserves) this.buyEntityPassive("deeperReserves");
          return;
        }
        if (input.role !== "explorer") return;
        // Ensure the guest has a host-simulated Arcade body before accepting
        // movement input. The host remains authoritative for position/collisions.
        this.syncHostNetworkPlayers();
        if (!this.remotePlayers.has(input.playerId)) return;
        this.remotePlayerInputs.set(input.playerId, {
          keys: input.keys,
          updatedAt: this.time.now
        });
      },
      onSnapshot: (snapshot) => {
        if (this.networkMode === "client") this.receiveNetworkSnapshot(snapshot);
      }
    });

    if (this.networkMode === "host") this.syncHostNetworkPlayers();
  }

  private syncHostNetworkPlayers(): void {
    if (!this.networkRoom || this.networkMode !== "host") return;
    const roster = this.networkRoom.getPlayers();
    const explorers = roster.filter((player) => player.role === "explorer");
    if (!roster.some((player) => player.role === "entity")) this.entityInputKeys = {};
    const rosterIds = new Set(explorers.map((player) => player.id));

    explorers.forEach((player) => {
      if (player.id === this.networkRoom!.localPlayer.id) return;
      if (!this.remotePlayers.has(player.id)) {
        const index = this.remotePlayers.size;
        this.createNetworkRemotePlayer(
          player.id,
          player.displayName,
          this.vanX + 42 + index * 26,
          this.vanY + 8,
          true
        );
      }
    });

    for (const [playerId, remote] of this.remotePlayers) {
      if (rosterIds.has(playerId)) continue;
      if (remote.carriedItemId) this.dropForRemotePlayer(remote);
      this.cancelMedicalChannelsForPlayer(playerId);
      remote.sprite.destroy();
      this.remotePlayers.delete(playerId);
      this.remotePlayerInputs.delete(playerId);
    }
    this.networkPlayerCount = explorers.length;
  }

  private createNetworkRemotePlayer(
    playerId: string,
    displayName: string,
    x: number,
    y: number,
    simulateOnHost: boolean
  ): NetworkRemotePlayer {
    const sprite = simulateOnHost
      ? this.physics.add.sprite(x, y, "characters", 0)
      : this.add.sprite(x, y, "characters", 0);
    sprite.setScale(2.4).setDepth(60).setTint(0x9bc6df);
    if (simulateOnHost) {
      const physicsSprite = sprite as Phaser.Physics.Arcade.Sprite;
      physicsSprite.setCollideWorldBounds(true);
      physicsSprite.body!.setSize(10, 11);
      physicsSprite.body!.setOffset(3, 3);
      this.physics.add.collider(physicsSprite, this.walls);
    }

    const remote: NetworkRemotePlayer = {
      id: playerId,
      displayName,
      sprite,
      keys: {},
      updatedAt: 0,
      health: BALANCE.explorer.maxHealth,
      lifeState: LIFE_STATES.ALIVE,
      downedMsRemaining: 0,
      respawnMsRemaining: 0,
      protectionMsRemaining: 0,
      stunMsRemaining: 0,
      bandages: 0,
      medkits: 0,
      stamina: 100,
      sprintLocked: false,
      lastMode: "Walking",
      targetX: x,
      targetY: y,
      nextNoiseAt: 0
    };
    this.remotePlayers.set(playerId, remote);
    return remote;
  }

  private updateHostRemotePlayers(time: number, delta: number): void {
    if (!this.networkRoom || this.networkMode !== "host") return;
    this.syncHostNetworkPlayers();

    for (const remote of this.remotePlayers.values()) {
      const input = this.remotePlayerInputs.get(remote.id);
      const keys = input && time - input.updatedAt <= 350 ? input.keys : {};
      const pressedActions = getPressedNetworkActions(keys, remote.keys);
      remote.keys = keys;
      this.updateRemoteHealth(remote, delta);

      const sprite = remote.sprite as Phaser.Physics.Arcade.Sprite;
      const downed = remote.lifeState === LIFE_STATES.DOWNED;
      const respawning = remote.lifeState === LIFE_STATES.RESPAWNING;
      const stunned = remote.stunMsRemaining > 0;

      let dx = 0;
      let dy = 0;
      if (keys.left) dx -= 1;
      if (keys.right) dx += 1;
      if (keys.up) dy -= 1;
      if (keys.down) dy += 1;

      const moving = dx !== 0 || dy !== 0;
      const sneaking = !downed && keys.sneak === true;
      const sprinting = !downed && !respawning && !stunned &&
        canSprint(!sneaking && keys.sprint === true && moving, remote.stamina, remote.sprintLocked);
      const speed = respawning || stunned
        ? 0
        : downed
          ? BALANCE.explorer.downedCrawlSpeed
          : sneaking
            ? BALANCE.explorer.sneakSpeed
            : sprinting
              ? BALANCE.explorer.sprintSpeed
              : BALANCE.explorer.walkSpeed;

      if (moving && speed > 0) {
        const direction = new Phaser.Math.Vector2(dx, dy).normalize();
        sprite.setVelocity(direction.x * speed, direction.y * speed);
        remote.lastMode = downed ? "DOWNED" : sneaking ? "Sneaking" : sprinting ? "Sprinting" : "Walking";
      } else {
        sprite.setVelocity(0, 0);
        remote.lastMode = downed ? "DOWNED" : respawning ? "RESPAWNING" : stunned ? "STUNNED" : "Resting";
      }

      if (!respawning) this.discoverRoomAtPosition(sprite.x, sprite.y);

      if (sprinting && moving && remote.lifeState === LIFE_STATES.ALIVE && time >= (remote.nextDustAt ?? 0)) {
        const body = sprite.body as Phaser.Physics.Arcade.Body | undefined;
        if (body && body.velocity.length() > 40) this.emitSprintDust(sprite.x, sprite.y, sprite.depth, dx, dy);
        remote.nextDustAt = time + BALANCE.audio.sprintStepMs * Phaser.Math.FloatBetween(0.88, 1.12);
      } else if (!sprinting) {
        remote.nextDustAt = time;
      }

      if (!downed && !respawning) {
        const staminaState = updateStamina(
          remote.stamina,
          remote.sprintLocked,
          sprinting,
          delta,
          BALANCE.explorer.staminaSeconds,
          BALANCE.explorer.staminaRecoverySeconds
        );
        remote.stamina = staminaState.stamina;
        remote.sprintLocked = staminaState.sprintLocked;
      }

      if (moving && !respawning && !stunned && time >= remote.nextNoiseAt) {
        this.noiseEvents.push({
          x: sprite.x,
          y: sprite.y,
          intensity: sprinting ? 3 : 1,
          createdAt: time,
          expiresAt: this.getNoiseExpiryAt(time, sprinting ? 2400 : 1100)
        });
        remote.nextNoiseAt = time + (sprinting ? 350 : 650);
      }

      if (remote.lifeState === LIFE_STATES.ALIVE) {
        if (pressedActions.interact) this.interactForRemotePlayer(remote);
        if (pressedActions.drop) this.dropForRemotePlayer(remote);
        if (pressedActions.buy) this.buyGateKeyAt(sprite.x, sprite.y);
        if (pressedActions.medkit) this.useMedkitByActor(remote.id, sprite.x, sprite.y);
        if (pressedActions.buyBandage) this.buyBandageAt(sprite.x, sprite.y, remote);
        if (pressedActions.buyMedkit) this.buyMedkitAt(sprite.x, sprite.y, remote);
      }
      this.updateReviveChannel(remote.id, sprite.x, sprite.y, keys.revive === true, delta, moving);
      this.updateBandageChannel(remote.id, sprite.x, sprite.y, keys.bandage === true, delta, moving);
      this.updateRemoteCarriedLootVisual(remote);
    }
  }

  private findLootById(itemId: string | undefined): LootObject | null {
    if (!itemId) return null;
    return this.loot.find((item) => item.id === itemId) ?? null;
  }

  private nearestLootAt(x: number, y: number): LootObject | null {
    let nearest: LootObject | null = null;
    let nearestDistance = 56;
    const walls = this.getVisionWallBounds();
    for (const item of this.loot) {
      if (item.state !== "world") continue;
      const distance = Phaser.Math.Distance.Between(x, y, item.x, item.y);
      if (distance >= nearestDistance || isPointBlockedByWalls(x, y, item.x, item.y, walls)) continue;
      nearest = item;
      nearestDistance = distance;
    }
    return nearest;
  }

  private updateRemoteCarriedLootVisual(remote: NetworkRemotePlayer): void {
    const item = this.findLootById(remote.carriedItemId);
    if (!item) return;
    item.x = remote.sprite.x;
    item.y = remote.sprite.y;
    item.sprite
      .setPosition(remote.sprite.x + 2, remote.sprite.y - 10)
      .setScale(item.kind === "relic" ? 0.92 : 0.5)
      .setDepth(62)
      .setAlpha(1)
      .setVisible(remote.sprite.visible);
  }

  private localExplorerId(): string {
    return this.networkRoom?.localPlayer.id ?? "solo-host";
  }

  private findNearestDownedTeammate(
    actorId: string,
    x: number,
    y: number
  ): { id: string; distance: number } | null {
    let nearest: { id: string; distance: number } | null = null;
    const localId = this.localExplorerId();

    if (localId !== actorId && this.lifeState === LIFE_STATES.DOWNED) {
      const distance = Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y);
      const blocked = isPointBlockedByWalls(x, y, this.player.x, this.player.y, this.getVisionWallBounds());
      if (distance <= BALANCE.explorer.reviveRange && !blocked) nearest = { id: localId, distance };
    }

    for (const remote of this.remotePlayers.values()) {
      if (remote.id === actorId || remote.lifeState !== LIFE_STATES.DOWNED) continue;
      const distance = Phaser.Math.Distance.Between(x, y, remote.sprite.x, remote.sprite.y);
      const blocked = isPointBlockedByWalls(x, y, remote.sprite.x, remote.sprite.y, this.getVisionWallBounds());
      if (distance > BALANCE.explorer.reviveRange || blocked) continue;
      if (!nearest || distance < nearest.distance) nearest = { id: remote.id, distance };
    }
    return nearest;
  }

  private findNearestInjuredTeammate(
    actorId: string,
    x: number,
    y: number
  ): { id: string; distance: number } | null {
    let nearest: { id: string; distance: number } | null = null;
    const localId = this.localExplorerId();

    if (this.lifeState === LIFE_STATES.ALIVE && this.health < BALANCE.explorer.maxHealth) {
      const distance = Phaser.Math.Distance.Between(x, y, this.player.x, this.player.y);
      const blocked = isPointBlockedByWalls(x, y, this.player.x, this.player.y, this.getVisionWallBounds());
      if (distance <= BALANCE.explorer.bandageRange && !blocked) nearest = { id: localId, distance };
    }

    for (const remote of this.remotePlayers.values()) {
      if (remote.lifeState !== LIFE_STATES.ALIVE || remote.health >= BALANCE.explorer.maxHealth) continue;
      const distance = Phaser.Math.Distance.Between(x, y, remote.sprite.x, remote.sprite.y);
      const blocked = isPointBlockedByWalls(x, y, remote.sprite.x, remote.sprite.y, this.getVisionWallBounds());
      if (distance > BALANCE.explorer.bandageRange || blocked) continue;
      if (!nearest || distance < nearest.distance) nearest = { id: remote.id, distance };
    }
    return nearest;
  }

  private actorMedicalInventory(actorId: string): { bandages: number; medkits: number } | null {
    if (actorId === this.localExplorerId()) {
      return { bandages: this.bandages, medkits: this.medkits };
    }
    const remote = this.remotePlayers.get(actorId);
    return remote ? { bandages: remote.bandages, medkits: remote.medkits } : null;
  }

  private changeActorMedicalInventory(actorId: string, field: "bandages" | "medkits", delta: number): void {
    if (actorId === this.localExplorerId()) {
      this[field] = Math.max(0, this[field] + delta);
      return;
    }
    const remote = this.remotePlayers.get(actorId);
    if (remote) remote[field] = Math.max(0, remote[field] + delta);
  }

  private setHealthStateForPlayer(playerId: string, state: HealthState): void {
    if (playerId === this.localExplorerId()) {
      this.setLocalHealthState(state);
      return;
    }
    const remote = this.remotePlayers.get(playerId);
    if (remote) this.setRemoteHealthState(remote, state);
  }

  private healthStateForPlayer(playerId: string): HealthState | null {
    if (playerId === this.localExplorerId()) return this.localHealthState();
    const remote = this.remotePlayers.get(playerId);
    return remote ? this.remoteHealthState(remote) : null;
  }

  private updateReviveChannel(
    actorId: string,
    actorX: number,
    actorY: number,
    held: boolean,
    delta: number,
    moving: boolean
  ): void {
    const actorState = this.healthStateForPlayer(actorId);
    const inventory = this.actorMedicalInventory(actorId);
    if (!held || moving || !actorState || actorState.lifeState !== LIFE_STATES.ALIVE ||
        actorState.stunMsRemaining > 0 || !inventory || inventory.medkits <= 0) {
      this.reviveChannels.delete(actorId);
      return;
    }

    const target = this.findNearestDownedTeammate(actorId, actorX, actorY);
    if (!target) {
      this.reviveChannels.delete(actorId);
      return;
    }

    let channel = this.reviveChannels.get(actorId);
    if (!channel || channel.targetId !== target.id) {
      channel = { targetId: target.id, progressMs: 0 };
      this.reviveChannels.set(actorId, channel);
    }
    channel.progressMs += Math.max(0, delta);

    if (channel.progressMs < BALANCE.explorer.reviveChannelMs) return;

    const targetState = this.healthStateForPlayer(target.id);
    const revived = targetState ? reviveHealthState(targetState, BALANCE.explorer) : null;
    if (!revived) {
      this.reviveChannels.delete(actorId);
      return;
    }

    this.changeActorMedicalInventory(actorId, "medkits", -1);
    this.setHealthStateForPlayer(target.id, revived);
    this.reviveChannels.delete(actorId);
    this.emitNoiseAt(actorX, actorY, 4);
    const targetRemote = this.remotePlayers.get(target.id);
    const targetName = target.id === this.localExplorerId()
      ? "you"
      : targetRemote?.displayName ?? "your teammate";
    const actorRemote = this.remotePlayers.get(actorId);
    const actorName = actorId === this.localExplorerId() ? "You" : actorRemote?.displayName ?? "A teammate";
    this.showMessage(actorName + " revived " + targetName + "!", 2200);
  }

  private updateBandageChannel(
    actorId: string,
    actorX: number,
    actorY: number,
    held: boolean,
    delta: number,
    moving: boolean
  ): void {
    const actorState = this.healthStateForPlayer(actorId);
    const inventory = this.actorMedicalInventory(actorId);
    if (!held || moving || !actorState || actorState.lifeState !== LIFE_STATES.ALIVE ||
        actorState.stunMsRemaining > 0 || !inventory || inventory.bandages <= 0) {
      this.bandageChannels.delete(actorId);
      return;
    }

    const target = this.findNearestInjuredTeammate(actorId, actorX, actorY);
    if (!target) {
      this.bandageChannels.delete(actorId);
      return;
    }

    let channel = this.bandageChannels.get(actorId);
    if (!channel || channel.targetId !== target.id) {
      channel = { targetId: target.id, progressMs: 0 };
      this.bandageChannels.set(actorId, channel);
    }
    channel.progressMs += Math.max(0, delta);
    if (channel.progressMs < BALANCE.explorer.bandageChannelMs) return;

    const targetState = this.healthStateForPlayer(target.id);
    const healed = targetState
      ? healHealthState(targetState, BALANCE.explorer.bandageHeal, BALANCE.explorer.maxHealth)
      : null;
    if (!healed || healed.healed <= 0) {
      this.bandageChannels.delete(actorId);
      return;
    }

    this.changeActorMedicalInventory(actorId, "bandages", -1);
    this.setHealthStateForPlayer(target.id, healed.state);
    this.bandageChannels.delete(actorId);
    this.emitNoiseAt(actorX, actorY, 2);
    this.showMessage("Bandage used. Restored " + Math.round(healed.healed) + " HP.", 1800);
  }

  private useMedkitByActor(actorId: string, actorX: number, actorY: number): void {
    const inventory = this.actorMedicalInventory(actorId);
    if (!inventory || inventory.medkits <= 0) return;

    const target = this.findNearestInjuredTeammate(actorId, actorX, actorY);
    if (!target) {
      this.showMessage("No injured Explorer is close enough for a medkit.", 1500);
      return;
    }

    const targetState = this.healthStateForPlayer(target.id);
    if (!targetState) return;
    const healed = healHealthState(targetState, BALANCE.explorer.medkitHeal, BALANCE.explorer.maxHealth);
    if (healed.healed <= 0) return;

    this.changeActorMedicalInventory(actorId, "medkits", -1);
    this.setHealthStateForPlayer(target.id, healed.state);
    this.emitNoiseAt(actorX, actorY, 2);
    const targetRemote = this.remotePlayers.get(target.id);
    const targetName = target.id === this.localExplorerId()
      ? "yourself"
      : targetRemote?.displayName ?? "your teammate";
    this.showMessage("Medkit used on " + targetName + ". Restored " + Math.round(healed.healed) + " HP.", 1800);
  }

  private buyBandageAt(x: number, y: number, buyer?: NetworkRemotePlayer): void {
    if (!this.isAtVanPosition(x, y)) return;
    if (this.money < BALANCE.shop.bandagePrice) {
      this.showMessage("A bandage costs $" + BALANCE.shop.bandagePrice + ".", 1500);
      return;
    }
    this.money -= BALANCE.shop.bandagePrice;
    if (buyer) buyer.bandages += 1;
    else this.bandages += 1;
    this.showMessage("Bandage purchased. Hold H for 2.5 seconds to heal 30 HP.", 1800);
  }

  private buyMedkitAt(x: number, y: number, buyer?: NetworkRemotePlayer): void {
    if (!this.isAtVanPosition(x, y)) return;
    if (this.money < BALANCE.shop.medkitPrice) {
      this.showMessage("A medkit costs $" + BALANCE.shop.medkitPrice + ".", 1500);
      return;
    }
    this.money -= BALANCE.shop.medkitPrice;
    if (buyer) buyer.medkits += 1;
    else this.medkits += 1;
    this.showMessage("Medkit purchased. Hold R near a downed teammate to revive.", 1800);
  }

  private interactForRemotePlayer(remote: NetworkRemotePlayer): void {
    const x = remote.sprite.x;
    const y = remote.sprite.y;
    const carried = this.findLootById(remote.carriedItemId);

    if (this.isAtVanPosition(x, y) && carried) {
      this.depositRemoteCarried(remote);
      return;
    }
    if (this.tryOpenNearbyDoor(x, y, remote.displayName)) return;
    if (carried) {
      this.showMessage(remote.displayName + " is carrying an item. They need the van.", 1200);
      return;
    }

    const item = this.nearestLootAt(x, y);
    if (!item) return;

    if (!claimLoot(item, remote.id)) return;
    remote.carriedItemId = item.id;
    this.emitNoiseAt(x, y, 2);
    this.showMessage(remote.displayName + " picked up " + item.name + ".", 1200);
  }

  private dropForRemotePlayer(remote: NetworkRemotePlayer): void {
    const item = this.findLootById(remote.carriedItemId);
    if (!item) return;

    const dropPoint = getDropPosition(remote.sprite.x, remote.sprite.y);
    if (!dropLoot(item, remote.id, dropPoint.x, dropPoint.y)) return;
    item.room = roomIndexAtPosition(
      dropPoint.x, dropPoint.y,
      BALANCE.world.roomWidth, BALANCE.world.roomHeight,
      BALANCE.world.columns, BALANCE.world.rows
    ) ?? -1;
    item.lightRevealed = true;
    item.sprite
      .setPosition(dropPoint.x, dropPoint.y + 22)
      .setScale(item.kind === "relic" ? 0.92 : 0.34)
      .setDepth(59)
      .setAlpha(0.95)
      .setVisible(true);
    remote.carriedItemId = undefined;
    this.emitNoiseAt(dropPoint.x, dropPoint.y, 1.2);
    this.showMessage(remote.displayName + " dropped " + item.name + ".", 1200);
  }

  private depositRemoteCarried(remote: NetworkRemotePlayer): void {
    const item = this.findLootById(remote.carriedItemId);
    if (!item) {
      remote.carriedItemId = undefined;
      return;
    }

    if (!secureLoot(item, remote.id)) return;
    remote.carriedItemId = undefined;
    if (item.kind === "valuable") {
      this.money += item.value;
      this.sound.play("coins", { volume: 0.35 });
      this.showMessage(remote.displayName + " sold " + item.name + " for $" + item.value + ".", 1800);
    } else {
      playGameCue(this, "relic-secured");
      this.showMessage(remote.displayName + " secured " + item.name + ".", 1800);
      const secured = this.loot.filter((loot) => loot.kind === "relic" && loot.state === "secured").length;
      if (secured >= BALANCE.round.relicsToSecure) this.finishRun(true);
    }
  }

  private receiveNetworkSnapshot(snapshot: Record<string, unknown>): void {
    if (this.networkMode !== "client" || !this.networkRoom) return;
    const sequence = Number(snapshot.sequence);
    if (!Number.isSafeInteger(sequence) || sequence <= this.networkSnapshotSequence) return;
    this.networkSnapshotSequence = sequence;

    if (Number.isFinite(snapshot.teamMoney)) this.money = Math.max(0, Number(snapshot.teamMoney));
    if (snapshot.gateUnlocked === true && !this.gateUnlocked) this.applyGateUnlocked();
    if (Array.isArray(snapshot.rooms)) {
      let roomsChanged = false;
      for (const rawRoom of snapshot.rooms as Array<Record<string, unknown>>) {
        if (!Number.isInteger(rawRoom.index)) continue;
        const index = Number(rawRoom.index);
        const room = this.worldLayout.rooms[index];
        if (!room || typeof rawRoom.id !== "string" || typeof rawRoom.name !== "string") continue;
        const nextType = rawRoom.type === "corridor" || rawRoom.type === "t-junction" || rawRoom.type === "locked"
          ? rawRoom.type : "normal";
        const nextShape = rawRoom.shape === "corridor" || rawRoom.shape === "T"
          ? rawRoom.shape : "rectangular";
        const unfamiliar = rawRoom.unfamiliar === true;
        if (room.id !== rawRoom.id || room.name !== rawRoom.name || room.type !== nextType ||
          room.shape !== nextShape || room.unfamiliar !== unfamiliar || room.locked !== (rawRoom.locked === true)) {
          room.id = rawRoom.id;
          room.name = rawRoom.name;
          room.type = nextType;
          room.shape = nextShape;
          room.locked = rawRoom.locked === true;
          room.unfamiliar = unfamiliar;
          if (typeof rawRoom.wing === "string") room.wing = rawRoom.wing;
          this.applyRoomPresentation(index);
          roomsChanged = true;
        }
      }
      if (roomsChanged && this.mapOpen) this.refreshMap();
    }

    if (Array.isArray(snapshot.doors)) {
      for (const rawDoor of snapshot.doors as Array<Record<string, unknown>>) {
        if (typeof rawDoor.id !== "string") continue;
        const part = this.doorParts.get(rawDoor.id);
        if (!part) continue;
        if (typeof rawDoor.locked === "boolean") part.definition.locked = rawDoor.locked;
        if (rawDoor.kind === "normal" || rawDoor.kind === "gate" || rawDoor.kind === "locked-room") {
          part.definition.kind = rawDoor.kind;
        }
        if (Number.isFinite(rawDoor.barricadedUntil)) {
          const barricadeRemaining = Number(rawDoor.barricadedUntil) - Number(snapshot.serverTime ?? 0);
          part.definition.barricadedUntil = barricadeRemaining > 0
            ? this.time.now + barricadeRemaining
            : 0;
          if (barricadeRemaining > 0) {
            part.sprite.setFillStyle(0x75434e).setStrokeStyle(3, 0xc98b99);
          } else {
            part.sprite.setFillStyle(part.definition.kind === "gate" ? 0x765040 :
              part.definition.kind === "locked-room" ? 0x68434a : 0x705942)
              .setStrokeStyle(3, part.definition.kind === "normal" ? 0xc2a274 : 0xe0a26d);
          }
        }
        if (typeof rawDoor.open === "boolean") {
          part.definition.open = rawDoor.open;
          const body = part.sprite.body as Phaser.Physics.Arcade.StaticBody | undefined;
          if (body) body.enable = !rawDoor.open;
          part.sprite.setVisible(!rawDoor.open);
        }
      }
      this.syncLayoutDoorSprites();
      if (this.mapOpen) this.refreshMap();
    }
    if (Array.isArray(snapshot.discoveredRooms)) {
      this.exploredRooms = new Set(
        snapshot.discoveredRooms.filter((id): id is number =>
          Number.isInteger(id) && Number(id) >= 0 && Number(id) < ROOMS.length
        )
      );
      if (this.mapOpen) this.refreshMap();
    }

    const threats = Array.isArray(snapshot.visibleThreats)
      ? snapshot.visibleThreats as Array<Record<string, unknown>>
      : [];
    const wispThreat = threats.find((threat) =>
      threat.kind === "wisp" &&
      threat.state === "active" &&
      typeof threat.id === "string" &&
      Number.isFinite(threat.x) &&
      Number.isFinite(threat.y) &&
      Number.isFinite(threat.expiresAt)
    );
    this.entityWisp = wispThreat
      ? {
          id: String(wispThreat.id),
          x: Number(wispThreat.x),
          y: Number(wispThreat.y),
          targetX: Number(wispThreat.x),
          targetY: Number(wispThreat.y),
          expiresAt: this.time.now + Math.max(0, Number(wispThreat.expiresAt) - Number(snapshot.serverTime ?? 0)),
          lastHitAtByPlayer: {}
        }
      : null;

    const furnitureThreat = threats.find((threat) =>
      threat.kind === "haunted-furniture" &&
      typeof threat.id === "string" &&
      Number.isFinite(threat.x) && Number.isFinite(threat.y) &&
      Number.isFinite(threat.dx) && Number.isFinite(threat.dy) &&
      Number.isFinite(threat.length) && Number.isFinite(threat.width) &&
      Number.isFinite(threat.warningEndsAt) && Number.isFinite(threat.chargeEndsAt) &&
      Number.isFinite(threat.expiresAt)
    );
    const serverTime = Number.isFinite(snapshot.serverTime) ? Number(snapshot.serverTime) : 0;
    this.hauntedFurnitureAttack = furnitureThreat
      ? {
          id: String(furnitureThreat.id),
          x: Number(furnitureThreat.x),
          y: Number(furnitureThreat.y),
          dx: Number(furnitureThreat.dx),
          dy: Number(furnitureThreat.dy),
          length: Number(furnitureThreat.length),
          width: Number(furnitureThreat.width),
          warningEndsAt: this.time.now + Math.max(0, Number(furnitureThreat.warningEndsAt) - serverTime),
          chargeEndsAt: this.time.now + Math.max(0, Number(furnitureThreat.chargeEndsAt) - serverTime),
          expiresAt: this.time.now + Math.max(0, Number(furnitureThreat.expiresAt) - serverTime),
          previousDistance: 0,
          hitPlayerIds: []
        }
      : null;

    if (Array.isArray(snapshot.loot)) {
      const knownLoot = new Map(this.loot.map((item) => [item.id, item]));
      for (const rawItem of snapshot.loot as Array<Record<string, unknown>>) {
        if (typeof rawItem.id !== "string") continue;
        const item = knownLoot.get(rawItem.id);
        if (!item) continue;
        if (Number.isFinite(rawItem.x)) item.x = Number(rawItem.x);
        if (Number.isFinite(rawItem.y)) item.y = Number(rawItem.y);
        if (rawItem.state === "world" || rawItem.state === "carried" || rawItem.state === "secured") {
          item.state = rawItem.state;
        }
        item.carrierId = typeof rawItem.carrierId === "string" ? rawItem.carrierId : undefined;
        if (typeof rawItem.lightRevealed === "boolean") item.lightRevealed = rawItem.lightRevealed;
        if (item.state === "world") {
          item.sprite.setPosition(item.x, item.y + 22);
        } else if (item.state === "secured") {
          item.sprite.setVisible(false);
        }
      }
    }

    const players = Array.isArray(snapshot.players) ? snapshot.players as Array<Record<string, unknown>> : [];
    const visiblePlayerIds = new Set<string>();
    for (const player of players) {
      if (typeof player.id !== "string" || !Number.isFinite(player.x) || !Number.isFinite(player.y)) continue;
      const playerId = player.id;
      const x = Number(player.x);
      const y = Number(player.y);
      const carryingId = typeof player.carryingId === "string" ? player.carryingId : undefined;
      const lifeState = player.lifeState === LIFE_STATES.DOWNED || player.lifeState === LIFE_STATES.RESPAWNING
        ? player.lifeState
        : LIFE_STATES.ALIVE;
      const healthState: HealthState = {
        health: Number.isFinite(player.health) ? Phaser.Math.Clamp(Number(player.health), 0, BALANCE.explorer.maxHealth) : BALANCE.explorer.maxHealth,
        lifeState,
        downedMsRemaining: Number.isFinite(player.downedMsRemaining) ? Math.max(0, Number(player.downedMsRemaining)) : 0,
        respawnMsRemaining: Number.isFinite(player.respawnMsRemaining) ? Math.max(0, Number(player.respawnMsRemaining)) : 0,
        protectionMsRemaining: Number.isFinite(player.protectionMsRemaining) ? Math.max(0, Number(player.protectionMsRemaining)) : 0,
        stunMsRemaining: Number.isFinite(player.stunMsRemaining) ? Math.max(0, Number(player.stunMsRemaining)) : 0
      };

      if (playerId === this.networkRoom.localPlayer.id) {
        this.localNetworkTarget = { x, y };
        this.setLocalHealthState(healthState);
        if (Number.isFinite(player.bandages)) this.bandages = Math.max(0, Math.floor(Number(player.bandages)));
        if (Number.isFinite(player.medkits)) this.medkits = Math.max(0, Math.floor(Number(player.medkits)));
        if (Number.isFinite(player.stamina)) this.stamina = Number(player.stamina);
        this.carried = this.findLootById(carryingId);
        if (this.carried) this.carried.carrierId = playerId;
        continue;
      }

      visiblePlayerIds.add(playerId);
      const remote = this.remotePlayers.get(playerId) ??
        this.createNetworkRemotePlayer(playerId, String(player.name ?? "Explorer"), x, y, false);
      remote.displayName = String(player.name ?? remote.displayName);
      remote.targetX = x;
      remote.targetY = y;
      this.setRemoteHealthState(remote, healthState);
      if (Number.isFinite(player.bandages)) remote.bandages = Math.max(0, Math.floor(Number(player.bandages)));
      if (Number.isFinite(player.medkits)) remote.medkits = Math.max(0, Math.floor(Number(player.medkits)));
      if (Number.isFinite(player.stamina)) remote.stamina = Number(player.stamina);
      if (typeof player.status === "string") remote.lastMode = player.status;
      remote.carriedItemId = carryingId;
    }

    for (const [playerId, remote] of this.remotePlayers) {
      if (visiblePlayerIds.has(playerId)) continue;
      remote.sprite.destroy();
      this.remotePlayers.delete(playerId);
    }
    this.networkPlayerCount = players.length;
    if (Number.isFinite(snapshot.remainingMs)) this.remainingMs = Math.max(0, Number(snapshot.remainingMs));
    if (snapshot.gameEnded === true && !this.ended) {
      this.finishRun(snapshot.explorersWon === true);
    }
  }

  private updateClientNetworkPlayers(delta: number): void {
    if (this.networkMode !== "client") return;
    const smoothing = Math.min(1, delta / 55);

    if (this.localNetworkTarget) {
      this.player.setPosition(
        Phaser.Math.Linear(this.player.x, this.localNetworkTarget.x, smoothing),
        Phaser.Math.Linear(this.player.y, this.localNetworkTarget.y, smoothing)
      );
    }
    for (const remote of this.remotePlayers.values()) {
      remote.sprite.setPosition(
        Phaser.Math.Linear(remote.sprite.x, remote.targetX, smoothing),
        Phaser.Math.Linear(remote.sprite.y, remote.targetY, smoothing)
      );
    }
  }

  private updateNetworkPlayerVisibility(): void {
    if (!this.networkRoom) return;
    const ambientRadius = BALANCE.vision.explorer.ambientRadius;
    const walls = this.getVisionWallBounds();
    for (const remote of this.remotePlayers.values()) {
      const distance = Phaser.Math.Distance.Between(
        this.player.x, this.player.y, remote.sprite.x, remote.sprite.y
      );
      const blocked = this.isPointBlockedByWall(remote.sprite.x, remote.sprite.y, walls);
      const illuminated = this.isInsideFlashlight(remote.sprite.x, remote.sprite.y);
      remote.sprite.setVisible(
        remote.lifeState !== LIFE_STATES.RESPAWNING &&
        !blocked &&
        (distance <= ambientRadius || illuminated)
      );
    }
  }

  private getEntityPassiveEffects() {
    return getEntityPassiveEffects(this.entityProgression, {
      influenceRegenBonusPerLevel: BALANCE.entity.strongerInfluenceFlowRegenPerLevel,
      influenceCapBonusPerLevel: BALANCE.entity.deeperReservesCapPerLevel
    });
  }

  private getEntityInfluenceCap(): number {
    return BALANCE.entity.influenceCap + this.getEntityPassiveEffects().influenceCapBonus;
  }

  private activateEntityBarricade(): void {
    if (this.ended || this.networkMode !== "host" || !this.networkRoom) return;
    const now = this.time.now;
    if (this.entityProgression.dreadEarned < BALANCE.entity.barricadeUnlockDread) return;
    if (now < this.nextBarricadeReadyAt) return;
    if (this.entityInfluence < BALANCE.entity.barricadeInfluenceCost) return;

    const recentNoise = this.noiseEvents
      .filter((event) => event.expiresAt > now)
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!recentNoise) return;

    const occupied = [
      { x: this.player.x, y: this.player.y },
      ...[...this.remotePlayers.values()]
        .filter((remote) => remote.lifeState === LIFE_STATES.ALIVE)
        .map((remote) => ({ x: remote.sprite.x, y: remote.sprite.y }))
    ];
    const candidates = [...this.doorParts.values()]
      .filter((part) =>
        part.definition.open &&
        !part.definition.locked &&
        part.definition.barricadedUntil <= now &&
        occupied.every((player) =>
          Phaser.Math.Distance.Between(player.x, player.y, part.sprite.x, part.sprite.y) > 112
        )
      )
      .sort((a, b) =>
        Phaser.Math.Distance.Between(a.sprite.x, a.sprite.y, recentNoise.x, recentNoise.y) -
        Phaser.Math.Distance.Between(b.sprite.x, b.sprite.y, recentNoise.x, recentNoise.y)
      );
    const target = candidates[0];
    if (!target) return;

    this.entityInfluence -= BALANCE.entity.barricadeInfluenceCost;
    this.nextBarricadeReadyAt = now + BALANCE.entity.barricadeCooldownMs;
    target.definition.open = false;
    target.definition.barricadedUntil = now + BALANCE.entity.barricadeDurationMs;
    const body = target.sprite.body as Phaser.Physics.Arcade.StaticBody | undefined;
    if (body) body.enable = true;
    target.sprite.setVisible(true).setFillStyle(0x75434e);
    target.sprite.setStrokeStyle(3, 0xc98b99);
    this.showMessage("The Entity barricaded a passage!", 1800);
  }

  private updateDoorBarricades(time: number): void {
    for (const part of this.doorParts.values()) {
      const door = part.definition;
      if (door.barricadedUntil <= 0 || door.barricadedUntil > time) continue;
      door.barricadedUntil = 0;
      door.open = true;
      const body = part.sprite.body as Phaser.Physics.Arcade.StaticBody | undefined;
      if (body) body.enable = false;
      part.sprite.setVisible(false);
    }
  }

  private updateEntityResources(time: number, delta: number): void {
    const passiveEffects = this.getEntityPassiveEffects();
    const influenceCap = BALANCE.entity.influenceCap + passiveEffects.influenceCapBonus;
    const influenceRegen = BALANCE.entity.influenceRegenPerSecond + passiveEffects.influenceRegenBonusPerSecond;
    this.entityInfluence = Math.min(
      influenceCap,
      this.entityInfluence + influenceRegen * delta / 1000
    );
    while (time >= this.nextEntityDreadAt) {
      this.entityProgression = gainEntityDread(this.entityProgression, 1);
      this.nextEntityDreadAt += BALANCE.entity.dreadGainIntervalMs;
    }
  }

  private getEntityUpgradeEffects() {
    return getEntityUpgradeEffects(this.entityProgression, {
      lingeringEchoNoiseMultiplier: BALANCE.entity.lingeringEchoNoiseMultiplier,
      wispHasteSpeedBonus: BALANCE.entity.wispHasteSpeedBonus,
      hauntReachLengthBonus: BALANCE.entity.hauntReachLengthBonus
    });
  }

  private buyEntityUpgrade(key: EntityUpgradeKey): void {
    if (this.ended || this.networkMode !== "host" || !this.networkRoom) return;
    const costs: Record<EntityUpgradeKey, number> = {
      lingeringEcho: BALANCE.entity.lingeringEchoCost,
      wispHaste: BALANCE.entity.wispHasteCost,
      hauntReach: BALANCE.entity.hauntReachCost
    };
    const purchase = purchaseEntityUpgradeState(this.entityProgression, key, costs[key]);
    if (!purchase.purchased) return;
    this.entityProgression = purchase.state;
  }

  private buyEntityPassive(key: EntityPassiveKey): void {
    if (this.ended || this.networkMode !== "host" || !this.networkRoom) return;
    const costs: Record<EntityPassiveKey, readonly number[]> = {
      influenceFlow: BALANCE.entity.strongerInfluenceFlowCosts,
      deeperReserves: BALANCE.entity.deeperReservesCosts
    };
    const currentLevel = this.entityProgression.passives[key];
    const cost = costs[key][currentLevel];
    if (cost === undefined) return;
    const purchase = purchaseEntityPassiveState(this.entityProgression, key, cost, costs[key].length);
    if (!purchase.purchased) return;
    this.entityProgression = purchase.state;
  }

  private getNoiseExpiryAt(now: number, baseDurationMs: number): number {
    return now + baseDurationMs * this.getEntityUpgradeEffects().noiseLifetimeMultiplier;
  }

  private activateEntityPulse(): void {
    if (this.ended || this.networkMode !== "host" || !this.networkRoom) return;
    if (this.entityInfluence < BALANCE.entity.echoPulseCost) return;

    const now = this.time.now;
    const recentNoise = getEchoPulseTarget(this.noiseEvents, now);
    if (!recentNoise) return;

    this.entityInfluence -= BALANCE.entity.echoPulseCost;
    this.entityTemporarySpots.push({
      id: "echo-" + (++this.nextEntitySpotId),
      x: recentNoise.x,
      y: recentNoise.y,
      expiresAt: now + BALANCE.entity.echoPulseDurationMs
    });
  }

  private activateEntityWisp(): void {
    if (this.ended || this.networkMode !== "host" || !this.networkRoom) return;
    const now = this.time.now;

    if (this.entityProgression.dreadEarned < BALANCE.entity.wispUnlockDread) return;
    if (now < this.nextWispReadyAt) return;
    if (this.entityWisp && this.entityWisp.expiresAt > now) return;
    if (this.entityInfluence < BALANCE.entity.wispInfluenceCost) return;

    // The Wisp enters at the mansion's central hall, then hunts noise traces.
    // It never spawns at, or receives, a live Explorer position.
    const spawn = {
      x: this.worldWidth / 2,
      y: this.worldHeight / 2
    };

    this.entityInfluence -= BALANCE.entity.wispInfluenceCost;
    this.nextWispReadyAt = now + BALANCE.entity.wispSummonCooldownMs;
    this.entityWisp = createWispState(
      "wisp-" + (++this.nextWispId),
      spawn.x,
      spawn.y,
      now,
      BALANCE.entity.wispDurationMs
    );
  }

  private updateEntityWisp(time: number, delta: number): void {
    const wisp = this.entityWisp;
    if (!wisp) return;
    if (wisp.expiresAt <= time) {
      this.entityWisp = null;
      return;
    }

    const target = findNearestWispNoise(this.noiseEvents, wisp.x, wisp.y, time);
    if (target) {
      wisp.targetX = target.x;
      wisp.targetY = target.y;
    }
    const walls = this.getVisionWallBounds();
    const next = getWispNextPosition(
      wisp.x,
      wisp.y,
      wisp.targetX,
      wisp.targetY,
      delta,
      BALANCE.entity.wispSpeed + this.getEntityUpgradeEffects().wispSpeedBonus,
      (fromX, fromY, toX, toY) =>
        isPointBlockedByWalls(fromX, fromY, toX, toY, walls)
    );
    wisp.x = next.x;
    wisp.y = next.y;

    const attackIfClose = (
      playerId: string,
      x: number,
      y: number,
      lifeState: string,
      applyDamage: () => boolean,
      applyStun: () => void
    ) => {
      if (lifeState !== LIFE_STATES.ALIVE) return;
      if (Phaser.Math.Distance.Between(wisp.x, wisp.y, x, y) > BALANCE.entity.wispTouchRadius) return;
      if (isPointBlockedByWalls(wisp.x, wisp.y, x, y, this.getVisionWallBounds())) return;
      const currentWisp = this.entityWisp;
      if (!currentWisp || !canWispHit(currentWisp, playerId, time, BALANCE.entity.wispHitCooldownMs)) return;

      // A fresh revive-protection window prevents both damage and its stun.
      if (!applyDamage()) return;
      this.entityWisp = recordWispHit(currentWisp, playerId, time);
      applyStun();
    };

    attackIfClose(
      this.localExplorerId(),
      this.player.x,
      this.player.y,
      this.lifeState,
      () => this.applyLocalDamage(BALANCE.entity.wispDamage, "the Wisp"),
      () => this.applyLocalStun(BALANCE.entity.wispStunMs)
    );

    for (const remote of this.remotePlayers.values()) {
      attackIfClose(
        remote.id,
        remote.sprite.x,
        remote.sprite.y,
        remote.lifeState,
        () => this.applyRemoteDamage(remote, BALANCE.entity.wispDamage, "the Wisp"),
        () => this.applyRemoteStun(remote, BALANCE.entity.wispStunMs)
      );
    }
  }

  private activateHauntedFurniture(): void {
    if (this.ended || this.networkMode !== "host" || !this.networkRoom) return;
    const now = this.time.now;
    if (this.entityProgression.dreadEarned < BALANCE.entity.hauntedFurnitureUnlockDread) return;
    if (now < this.nextFurnitureReadyAt) return;
    if (this.hauntedFurnitureAttack && this.hauntedFurnitureAttack.expiresAt > now) return;
    if (this.entityInfluence < BALANCE.entity.hauntedFurnitureInfluenceCost) return;

    const noise = getEchoPulseTarget(this.noiseEvents, now);
    if (!noise) return;

    // Each room's centre table is a valid furniture anchor. The Entity chooses
    // the anchor nearest a noise trace, not a live Explorer position.
    let furniture = { x: this.worldWidth / 2, y: this.worldHeight / 2 };
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const room of ROOMS) {
      const candidate = {
        x: (room.column + 0.5) * BALANCE.world.roomWidth,
        y: (room.row + 0.5) * BALANCE.world.roomHeight
      };
      const distance = Phaser.Math.Distance.Between(candidate.x, candidate.y, noise.x, noise.y);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        furniture = candidate;
      }
    }

    const lane = getHauntedFurnitureLane(
      furniture,
      noise,
      BALANCE.entity.hauntedFurnitureLength + this.getEntityUpgradeEffects().hauntedFurnitureLengthBonus,
      BALANCE.entity.hauntedFurnitureLaneWidth
    );
    if (!lane) return;

    this.entityInfluence -= BALANCE.entity.hauntedFurnitureInfluenceCost;
    this.nextFurnitureReadyAt = now + BALANCE.entity.hauntedFurnitureCooldownMs;
    const warningEndsAt = now + BALANCE.entity.hauntedFurnitureWarningMs;
    const chargeEndsAt = warningEndsAt +
      lane.length / BALANCE.entity.hauntedFurnitureChargeSpeed * 1000;

    this.hauntedFurnitureAttack = {
      id: "haunt-" + (++this.nextFurnitureId),
      ...lane,
      warningEndsAt,
      chargeEndsAt,
      expiresAt: chargeEndsAt + 450,
      previousDistance: 0,
      hitPlayerIds: []
    };
  }

  private updateHauntedFurnitureAttack(time: number): void {
    const attack = this.hauntedFurnitureAttack;
    if (!attack) return;
    if (time >= attack.expiresAt) {
      this.hauntedFurnitureAttack = null;
      return;
    }
    if (time < attack.warningEndsAt) return;

    const currentDistance = Math.min(
      attack.length,
      Math.max(0, (time - attack.warningEndsAt) * BALANCE.entity.hauntedFurnitureChargeSpeed / 1000)
    );
    if (currentDistance <= attack.previousDistance) return;

    const walls = this.getVisionWallBounds();
    const tryHit = (
      playerId: string,
      x: number,
      y: number,
      lifeState: string,
      applyDamage: () => boolean,
      applyKnockback: () => void
    ) => {
      if (lifeState !== LIFE_STATES.ALIVE || attack.hitPlayerIds.includes(playerId)) return;
      if (!isWithinHauntedFurnitureSweep(
        { x, y }, attack, attack.previousDistance, currentDistance
      )) return;
      // Furniture cannot strike through a wall even if the lane itself crosses it.
      if (isPointBlockedByWalls(attack.x, attack.y, x, y, walls)) return;
      if (!applyDamage()) return;

      attack.hitPlayerIds.push(playerId);
      applyKnockback();
    };

    const knockback = (x: number, y: number, moveTo: (x: number, y: number) => void) => {
      const targetX = x + attack.dx * BALANCE.entity.hauntedFurnitureKnockback;
      const targetY = y + attack.dy * BALANCE.entity.hauntedFurnitureKnockback;
      if (!isPointBlockedByWalls(x, y, targetX, targetY, walls)) moveTo(targetX, targetY);
    };

    tryHit(
      this.localExplorerId(),
      this.player.x,
      this.player.y,
      this.lifeState,
      () => this.applyLocalDamage(BALANCE.entity.hauntedFurnitureDamage, "haunted furniture"),
      () => knockback(this.player.x, this.player.y, (x, y) => this.player.setPosition(x, y))
    );

    for (const remote of this.remotePlayers.values()) {
      tryHit(
        remote.id,
        remote.sprite.x,
        remote.sprite.y,
        remote.lifeState,
        () => this.applyRemoteDamage(remote, BALANCE.entity.hauntedFurnitureDamage, "haunted furniture"),
        () => knockback(remote.sprite.x, remote.sprite.y, (x, y) => remote.sprite.setPosition(x, y))
      );
    }

    attack.previousDistance = currentDistance;
  }

  private updateHauntedFurnitureGraphic(time: number): void {
    if (!this.hauntedFurnitureGraphic) return;
    const graphics = this.hauntedFurnitureGraphic;
    graphics.clear();
    const attack = this.hauntedFurnitureAttack;
    if (!attack || time >= attack.expiresAt || !this.player?.active) return;

    const warning = time < attack.warningEndsAt;
    const distance = warning
      ? attack.length
      : Math.min(
          attack.length,
          Math.max(0, (time - attack.warningEndsAt) * BALANCE.entity.hauntedFurnitureChargeSpeed / 1000)
        );
    if (distance <= 0) return;

    const walls = this.getVisionWallBounds();
    const isVisible = (x: number, y: number): boolean => {
      if (isPointBlockedByWalls(this.player.x, this.player.y, x, y, walls)) return false;
      const nearby = Phaser.Math.Distance.Between(this.player.x, this.player.y, x, y) <=
        BALANCE.vision.explorer.ambientRadius;
      return nearby || this.isInsideFlashlight(x, y);
    };

    // Draw the attack in short pieces, but only where this Explorer could
    // actually see it. The underlying snapshot never grants room-wide vision.
    const segmentLength = 12;
    for (let offset = 0; offset < distance; offset += segmentLength) {
      const length = Math.min(segmentLength, distance - offset);
      const sampleDistance = offset + length / 2;
      const sampleX = attack.x + attack.dx * sampleDistance;
      const sampleY = attack.y + attack.dy * sampleDistance;
      if (!isVisible(sampleX, sampleY)) continue;

      graphics.fillStyle(0xb24e4b, warning ? 0.13 : 0.12);
      if (attack.dx !== 0) {
        const startX = attack.dx > 0
          ? attack.x + offset
          : attack.x - offset - length;
        graphics.fillRect(startX, attack.y - attack.width / 2, length, attack.width);
      } else {
        const startY = attack.dy > 0
          ? attack.y + offset
          : attack.y - offset - length;
        graphics.fillRect(attack.x - attack.width / 2, startY, attack.width, length);
      }
    }

    const frontDistance = warning ? 0 : distance;
    const frontX = attack.x + attack.dx * frontDistance;
    const frontY = attack.y + attack.dy * frontDistance;
    if (isVisible(attack.x, attack.y)) {
      const pulse = 0.68 + Math.sin(time / 90) * 0.24;
      graphics.lineStyle(3, 0xe7b56e, warning ? pulse : 0.65);
      graphics.strokeCircle(attack.x, attack.y, warning ? 16 + Math.sin(time / 120) * 3 : 10);
      graphics.fillStyle(0x483a35, 0.95);
      graphics.fillCircle(attack.x, attack.y, 7);
    }

    if (!warning && isVisible(frontX, frontY)) {
      graphics.fillStyle(0xe5a08a, 0.85);
      if (attack.dx !== 0) {
        graphics.fillRect(
          frontX - 7,
          attack.y - attack.width / 2 - 4,
          14,
          attack.width + 8
        );
      } else {
        graphics.fillRect(
          attack.x - attack.width / 2 - 4,
          frontY - 7,
          attack.width + 8,
          14
        );
      }
    }
  }

  private updateEntityWispGraphic(time: number): void {
    if (!this.wispGraphic) return;
    this.wispGraphic.clear();
    const wisp = this.entityWisp;
    if (!wisp || wisp.expiresAt <= time) return;

    const distance = Phaser.Math.Distance.Between(this.player.x, this.player.y, wisp.x, wisp.y);
    const visible = !this.isPointBlockedByWall(wisp.x, wisp.y, this.getVisionWallBounds()) &&
      (distance <= BALANCE.vision.explorer.ambientRadius || this.isInsideFlashlight(wisp.x, wisp.y));
    if (!visible) return;

    if (this.wispCuePlayedForId !== wisp.id) {
      this.wispCuePlayedForId = wisp.id;
      playGameCue(this, "wisp-warning");
    }
    const pulse = 0.76 + Math.sin(time / 95) * 0.18;
    this.wispGraphic.fillStyle(0x9b7de4, 0.2 * pulse);
    this.wispGraphic.fillCircle(wisp.x, wisp.y, 22);
    this.wispGraphic.fillStyle(0xb9a1f2, 0.95);
    this.wispGraphic.fillCircle(wisp.x, wisp.y, 8);
    this.wispGraphic.lineStyle(2, 0xe4d8ff, 0.72 * pulse);
    this.wispGraphic.strokeCircle(wisp.x, wisp.y, 14 + Math.sin(time / 120) * 2);
  }

  private broadcastNetworkSnapshot(time: number): void {
    if (!this.networkRoom || this.networkMode !== "host") return;
    const players: Array<Record<string, unknown>> = [{
      id: this.networkRoom.localPlayer.id,
      name: this.networkRoom.localPlayer.displayName,
      x: this.player.x,
      y: this.player.y,
      health: this.health,
      lifeState: this.lifeState,
      downedMsRemaining: this.downedMsRemaining,
      respawnMsRemaining: this.respawnMsRemaining,
      protectionMsRemaining: this.protectionMsRemaining,
      stunMsRemaining: this.stunMsRemaining,
      bandages: this.bandages,
      medkits: this.medkits,
      stamina: this.stamina,
      status: this.lastMode,
      carryingId: this.carried?.id
    }];

    for (const remote of this.remotePlayers.values()) {
      players.push({
        id: remote.id,
        name: remote.displayName,
        x: remote.sprite.x,
        y: remote.sprite.y,
        health: remote.health,
        lifeState: remote.lifeState,
        downedMsRemaining: remote.downedMsRemaining,
        respawnMsRemaining: remote.respawnMsRemaining,
        protectionMsRemaining: remote.protectionMsRemaining,
        stunMsRemaining: remote.stunMsRemaining,
        bandages: remote.bandages,
        medkits: remote.medkits,
        stamina: remote.stamina,
        status: remote.lastMode,
        carryingId: remote.carriedItemId
      });
    }

    const visibleThreats: Array<Record<string, unknown>> = [];
    if (this.entityWisp && this.entityWisp.expiresAt > time) {
      visibleThreats.push({
        id: this.entityWisp.id,
        kind: "wisp",
        x: this.entityWisp.x,
        y: this.entityWisp.y,
        state: "active",
        expiresAt: this.entityWisp.expiresAt
      });
    }
    const furnitureAttack = this.hauntedFurnitureAttack;
    if (furnitureAttack && furnitureAttack.expiresAt > time) {
      visibleThreats.push({
        id: furnitureAttack.id,
        kind: "haunted-furniture",
        x: furnitureAttack.x,
        y: furnitureAttack.y,
        dx: furnitureAttack.dx,
        dy: furnitureAttack.dy,
        length: furnitureAttack.length,
        width: furnitureAttack.width,
        state: time < furnitureAttack.warningEndsAt ? "warning" : "charging",
        warningEndsAt: furnitureAttack.warningEndsAt,
        chargeEndsAt: furnitureAttack.chargeEndsAt,
        expiresAt: furnitureAttack.expiresAt
      });
    }

    this.networkRoom.broadcastSnapshot({
      sequence: ++this.networkSnapshotSequence,
      serverTime: time,
      remainingMs: this.remainingMs,
      worldSeed: this.worldLayout.seed,
      rooms: this.worldLayout.rooms,
      doors: this.worldLayout.doors,
      players,
      noiseDots: this.noiseEvents.map((event, index) => ({
        id: "noise-" + index,
        x: event.x,
        y: event.y,
        intensity: event.intensity,
        expiresAt: event.expiresAt
      })),
      temporarySpots: this.entityTemporarySpots.map((spot) => ({ ...spot })),
      entityResources: {
        influence: this.entityInfluence,
        influenceCap: this.getEntityInfluenceCap(),
        dread: this.entityProgression.dread,
        dreadEarned: this.entityProgression.dreadEarned,
        lingeringEcho: this.entityProgression.upgrades.lingeringEcho,
        wispHaste: this.entityProgression.upgrades.wispHaste,
        hauntReach: this.entityProgression.upgrades.hauntReach,
        influenceFlowLevel: this.entityProgression.passives.influenceFlow,
        deeperReservesLevel: this.entityProgression.passives.deeperReserves,
        wispCooldownMsRemaining: Math.max(0, this.nextWispReadyAt - time),
        hauntedFurnitureCooldownMsRemaining: Math.max(0, this.nextFurnitureReadyAt - time),
        barricadeCooldownMsRemaining: Math.max(0, this.nextBarricadeReadyAt - time),
        rearrangeRoomsCooldownMsRemaining: Math.max(0, this.nextRoomRearrangeReadyAt - time)
      },
      loot: this.loot.map((item) => ({
        id: item.id,
        x: item.x,
        y: item.y,
        kind: item.kind,
        state: item.state,
        carrierId: item.carrierId,
        lightRevealed: item.lightRevealed
      })),
      teamMoney: this.money,
      gateUnlocked: this.gateUnlocked,
      securedRelics: this.loot.filter((item) => item.kind === "relic" && item.state === "secured").length,
      gameEnded: this.ended,
      explorersWon: this.won,
      discoveredRooms: [...this.exploredRooms],
      visibleThreats
    });
  }

  private updateFlashlight(): void {
    this.flashlightGraphic.clear();
    this.flashlightVisibilityPolygon = [];
    if (!this.flashlightOn) return;

    const pointer = this.cameras.main.getWorldPoint(this.input.activePointer.x, this.input.activePointer.y);
    this.flashlightAngle = Phaser.Math.Angle.Between(
      this.player.x, this.player.y, pointer.x, pointer.y
    );
    const halfAngle = Phaser.Math.DegToRad(BALANCE.explorer.flashlightAngleDegrees / 2);
    const range = BALANCE.explorer.flashlightRange;
    const walls = this.getVisionWallBounds();

    // Cast the flashlight's rays against the same static wall bodies used by
    // Arcade Physics. The visual beam and the fog opening therefore terminate
    // on exactly the same surfaces.
    this.flashlightVisibilityPolygon = this.buildVisibilityPolygon(
      this.player.x,
      this.player.y,
      range,
      this.flashlightAngle - halfAngle,
      halfAngle * 2,
      144,
      walls
    );
    this.fillWorldPolygon(this.flashlightGraphic, this.flashlightVisibilityPolygon, 0xffdca2, 0.095);
  }

  private getVisionWallBounds(): WallBounds[] {
    const bounds: WallBounds[] = [];
    for (const child of this.walls.getChildren()) {
      const body = (child as Phaser.GameObjects.GameObject & {
        body?: Phaser.Physics.Arcade.StaticBody;
      }).body;
      if (!body || !body.enable) continue;
      bounds.push({
        left: body.x,
        top: body.y,
        right: body.x + body.width,
        bottom: body.y + body.height
      });
    }
    return bounds;
  }

  private rayDistanceToWall(
    originX: number,
    originY: number,
    directionX: number,
    directionY: number,
    wall: WallBounds,
    maxDistance: number
  ): number {
    return castRayToWall(originX, originY, directionX, directionY, wall, maxDistance);
  }

  private buildVisibilityPolygon(
    originX: number,
    originY: number,
    maxDistance: number,
    startAngle: number,
    angleRange: number,
    rayCount: number,
    walls: WallBounds[]
  ): LightPoint[] {
    return buildOccludedVisibilityPolygon(
      originX,
      originY,
      maxDistance,
      startAngle,
      angleRange,
      rayCount,
      walls
    );
  }

  private fillWorldPolygon(
    graphics: Phaser.GameObjects.Graphics,
    points: LightPoint[],
    color: number,
    alpha: number
  ): void {
    if (points.length < 3) return;
    graphics.fillStyle(color, alpha);
    graphics.beginPath();
    graphics.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length; index += 1) {
      graphics.lineTo(points[index].x, points[index].y);
    }
    graphics.closePath();
    graphics.fillPath();

    // A restrained outline makes the cone's wall-clipped edge legible without
    // drawing the old fixed-length, unoccluded triangular beam.
    graphics.lineStyle(1, 0xffe8c1, 0.12);
    graphics.beginPath();
    graphics.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length; index += 1) {
      graphics.lineTo(points[index].x, points[index].y);
    }
    graphics.closePath();
    graphics.strokePath();
  }

  private eraseFogInsidePolygon(
    points: LightPoint[],
    centerX: number,
    centerY: number,
    radius: number,
    edgeAlpha: number,
    textureScale: number
  ): void {
    if (points.length < 3) return;

    const context = this.fogContext;
    context.save();
    context.beginPath();
    context.moveTo(points[0].x * textureScale, points[0].y * textureScale);
    for (let index = 1; index < points.length; index += 1) {
      context.lineTo(points[index].x * textureScale, points[index].y * textureScale);
    }
    context.closePath();
    context.clip();

    const scaledCenterX = centerX * textureScale;
    const scaledCenterY = centerY * textureScale;
    const scaledRadius = radius * textureScale;
    const gradient = context.createRadialGradient(
      scaledCenterX, scaledCenterY, scaledRadius * 0.12,
      scaledCenterX, scaledCenterY, scaledRadius
    );
    gradient.addColorStop(0, "rgba(0, 0, 0, 0.98)");
    gradient.addColorStop(0.88, `rgba(0, 0, 0, ${edgeAlpha})`);
    gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
    context.fillStyle = gradient;
    context.fillRect(
      (centerX - radius) * textureScale,
      (centerY - radius) * textureScale,
      scaledRadius * 2,
      scaledRadius * 2
    );
    context.restore();
  }

  private redrawFog(time: number): void {
    // The fog layer is refreshed at 30 FPS to avoid uploading a full-size
    // texture to the GPU on every game frame.
    if (time < this.nextFogRefreshAt) return;
    this.nextFogRefreshAt = time + BALANCE.vision.refreshIntervalMs;

    const context = this.fogContext;
    const textureScale = BALANCE.vision.textureScale;
    const width = this.fogTexture.width;
    const height = this.fogTexture.height;
    const walls = this.getVisionWallBounds();
    const ambientRadius = BALANCE.vision.explorer.ambientRadius;
    const ambientPolygon = this.buildVisibilityPolygon(
      this.player.x,
      this.player.y,
      ambientRadius,
      0,
      Math.PI * 2,
      96,
      walls
    );

    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, width, height);
    context.fillStyle = `rgba(5, 6, 12, ${BALANCE.vision.darknessAlpha})`;
    context.fillRect(0, 0, width, height);

    // Only the ray-cast polygon inside the wall edges is erased from the fog.
    context.globalCompositeOperation = "destination-out";
    this.eraseFogInsidePolygon(
      ambientPolygon,
      this.player.x,
      this.player.y,
      ambientRadius,
      0.94,
      textureScale
    );

    if (this.flashlightOn) {
      this.eraseFogInsidePolygon(
        this.flashlightVisibilityPolygon,
        this.player.x,
        this.player.y,
        BALANCE.explorer.flashlightRange,
        0.78,
        textureScale
      );
    }

    context.restore();
    this.fogTexture.refresh();
  }

  private isInsideFlashlight(x: number, y: number): boolean {
    const distance = Phaser.Math.Distance.Between(this.player.x, this.player.y, x, y);
    if (!this.flashlightOn || distance > BALANCE.explorer.flashlightRange) return false;

    const itemAngle = Phaser.Math.Angle.Between(this.player.x, this.player.y, x, y);
    const difference = Math.abs(Phaser.Math.Angle.Wrap(itemAngle - this.flashlightAngle));
    return difference <= Phaser.Math.DegToRad(BALANCE.explorer.flashlightAngleDegrees / 2);
  }

  private isPointBlockedByWall(
    targetX: number,
    targetY: number,
    walls: WallBounds[]
  ): boolean {
    return isPointBlockedByWalls(this.player.x, this.player.y, targetX, targetY, walls);
  }

  private updateCarriedLootVisual(): void {
    if (!this.carried) return;
    const item = this.carried;
    const carryOffset = 14;
    item.sprite
      .setPosition(
        this.player.x + Math.cos(this.flashlightAngle) * carryOffset + 2,
        this.player.y + Math.sin(this.flashlightAngle) * carryOffset - 10
      )
      .setScale(item.kind === "relic" ? 0.92 : 0.5)
      .setDepth(62)
      .setAlpha(1)
      .setVisible(true);
  }

  private updateNetworkCarriedLootVisual(item: LootObject): void {
    const carrierId = item.carrierId;
    if (!carrierId || !this.networkRoom) {
      item.sprite.setVisible(false);
      return;
    }

    let carrier: Phaser.GameObjects.Sprite | Phaser.Physics.Arcade.Sprite | null = null;
    if (carrierId === this.networkRoom.localPlayer.id) {
      carrier = this.player;
    } else {
      carrier = this.remotePlayers.get(carrierId)?.sprite ?? null;
    }
    if (!carrier) {
      item.sprite.setVisible(false);
      return;
    }

    item.x = carrier.x;
    item.y = carrier.y;
    item.sprite
      .setPosition(carrier.x + 2, carrier.y - 10)
      .setScale(item.kind === "relic" ? 0.92 : 0.5)
      .setDepth(62)
      .setAlpha(1)
      .setVisible(carrier.visible);
  }

  private emitSprintDust(x: number, y: number, depth: number, dx: number, dy: number): void {
    const direction = new Phaser.Math.Vector2(dx, dy).normalize();
    const puff = this.add.image(x - direction.x * 9 + Phaser.Math.Between(-3, 3), y - direction.y * 8 + 7 + Phaser.Math.Between(-2, 2), "sprintDust")
      .setDepth(depth - 1).setAlpha(0.72).setScale(Phaser.Math.FloatBetween(0.72, 0.96))
      .setRotation(Math.atan2(dy, dx) * 0.14 + Phaser.Math.FloatBetween(-0.2, 0.2));
    this.tweens.add({ targets: puff, x: puff.x - direction.x * 4, y: puff.y + 2, alpha: 0,
      scaleX: puff.scaleX * 1.28, scaleY: puff.scaleY * 1.18, duration: 300, ease: "Quad.Out", onComplete: () => puff.destroy() });
  }

  private updateRelicAuraVisuals(time: number): void {
    for (const item of this.loot) {
      if (!item.aura) continue;
      const visible = item.state !== "secured" && item.sprite.visible;
      item.aura.setVisible(visible).setPosition(item.sprite.x, item.sprite.y + 4)
        .setDepth(item.state === "carried" ? 61 : 24).setRotation(Math.sin(time / 1600) * 0.035)
        .setAlpha(visible ? 0.31 + Math.sin(time / 520) * 0.055 : 0);
    }
  }

  private updateLootVisibility(): void {
    const walls = this.getVisionWallBounds();
    for (const item of this.loot) {
      if (item.state === "carried") {
        if (item === this.carried) this.updateCarriedLootVisual();
        else if (this.networkRoom && item.carrierId) this.updateNetworkCarriedLootVisual(item);
        else item.sprite.setVisible(false);
        continue;
      }
      if (item.state !== "world") {
        item.sprite.setVisible(false);
        continue;
      }

      const distance = Phaser.Math.Distance.Between(
        this.player.x, this.player.y, item.x, item.y
      );
      const closeEnough = distance <= BALANCE.vision.explorer.itemProximityRadius;
      const blockedByWall = this.isPointBlockedByWall(item.x, item.y, walls);
      const illuminated = !blockedByWall && this.isInsideFlashlight(item.x, item.y);

      // A wall blocks item recognition too; illumination on the other side of
      // a wall cannot reveal the item through the fog.
      if (illuminated) item.lightRevealed = true;
      const withinLocalSight = distance <= BALANCE.vision.explorer.ambientRadius;
      const visible = !blockedByWall && (closeEnough || (item.lightRevealed && (withinLocalSight || illuminated)));
      item.sprite.setVisible(visible);
      if (visible && item.kind === "relic" && !item.discoveryCuePlayed) {
        item.discoveryCuePlayed = true;
        playGameCue(this, "relic-discovery");
      }
    }
  }

  private discoverRoomAtPosition(x: number, y: number): number | null {
    const index = roomIndexAtPosition(
      x,
      y,
      BALANCE.world.roomWidth,
      BALANCE.world.roomHeight,
      BALANCE.world.columns,
      BALANCE.world.rows
    );
    if (index === null || this.exploredRooms.has(index)) return null;

    const room = this.worldLayout.rooms[index];
    if (room?.unfamiliar) room.unfamiliar = false;
    this.exploredRooms.add(index);
    if (this.mapOpen) this.refreshMap();
    return index;
  }

  private revealCurrentRoom(): void {
    // Network guests do not author map discoveries locally. The host detects
    // every Explorer's room entries and sends one shared team map in snapshots.
    if (this.networkMode === "client") return;
    const index = this.discoverRoomAtPosition(this.player.x, this.player.y);
    if (index !== null) {
      this.showMessage("Discovered: " + this.worldLayout.rooms[index].name, 1800);
    }
  }

  private nearestLoot(): LootObject | null {
    let nearest: LootObject | null = null;
    let nearestDistance = 56;
    for (const item of this.loot) {
      if (item.state !== "world" || !item.sprite.visible) continue;
      const distance = Phaser.Math.Distance.Between(this.player.x, this.player.y, item.x, item.y);
      if (distance < nearestDistance) {
        nearest = item;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  private interact(): void {
    const atVan = this.isAtVan();
    if (atVan && this.carried) {
      this.depositCarried();
      return;
    }

    if (this.tryOpenNearbyDoor(this.player.x, this.player.y)) return;

    // Check nearby dropped loot before falling back to van information. This
    // also lets players pick up an item they dropped directly at the van.
    const item = this.nearestLoot();
    if (this.carried) {
      this.showMessage("Your hands are full. Return to the van first.", 1800);
      return;
    }
    if (!item) {
      if (atVan) {
        this.showMessage("The van is your safe zone. Press B to buy the sealed-wing key.", 2200);
      } else if (!this.gateUnlocked && this.distanceToNearestLockedGate() < 96) {
        this.showMessage("The iron gate is locked. Buy a gate key at the van.", 2200);
      } else {
        this.showMessage("Nothing useful nearby.", 900);
      }
      return;
    }

    if (!claimLoot(item, this.networkRoom?.localPlayer.id)) return;
    this.carried = item;
    this.updateCarriedLootVisual();
    this.emitInteractionNoise(2);
    this.showMessage("Picked up: " + item.name + ". Bring it back to the van.", 2300);
  }

  private dropCarried(): void {
    const item = this.carried;
    if (!item) return;

    // Drop at the Explorer's actual world position regardless of facing,
    // nearby walls, or the direction the flashlight is pointing.
    const dropPoint = getDropPosition(this.player.x, this.player.y);
    if (!dropLoot(item, this.networkRoom?.localPlayer.id, dropPoint.x, dropPoint.y)) return;
    item.x = dropPoint.x;
    item.y = dropPoint.y;
    item.room = roomIndexAtPosition(
      dropPoint.x, dropPoint.y,
      BALANCE.world.roomWidth, BALANCE.world.roomHeight,
      BALANCE.world.columns, BALANCE.world.rows
    ) ?? -1;
    item.lightRevealed = true;
    item.sprite
      // Render just below the Explorer's feet so the item is visible while
      // its interaction position remains exactly where it was dropped.
      .setPosition(dropPoint.x, dropPoint.y + 22)
      .setScale(item.kind === "relic" ? 0.92 : 0.34)
      .setDepth(59)
      .setAlpha(0.95)
      .setVisible(true);
    this.carried = null;
    this.emitInteractionNoise(1.2);
    this.showMessage("Dropped: " + item.name + ".", 1500);
  }

  private depositCarried(): void {
    if (!this.carried) return;
    const item = this.carried;
    if (!secureLoot(item, this.networkRoom?.localPlayer.id)) return;
    this.carried = null;

    if (item.kind === "valuable") {
      this.money += item.value;
      this.sound.play("coins", { volume: 0.35 });
      this.showMessage("Sold " + item.name + " for $" + item.value + ".", 2100);
    } else {
      playGameCue(this, "relic-secured");
      this.showMessage(item.name + " secured. Keep going.", 2200);
      const secured = this.loot.filter((loot) => loot.kind === "relic" && loot.state === "secured").length;
      if (secured >= BALANCE.round.relicsToSecure) this.finishRun(true);
    }
  }

  private buyGateKey(): void {
    this.buyGateKeyAt(this.player.x, this.player.y);
  }

  private buyGateKeyAt(x: number, y: number): void {
    if (!this.isAtVanPosition(x, y)) {
      this.showMessage("The shop is at the van.", 1400);
      return;
    }
    if (this.gateUnlocked) {
      this.showMessage("The sealed wing is already open.", 1400);
      return;
    }
    const price = BALANCE.round.gateKeyPrice;
    if (this.money < price) {
      this.showMessage("Gate key costs $" + price + ". Sell more valuables first.", 2000);
      return;
    }

    this.money -= price;
    this.applyGateUnlocked();
    this.sound.play("doorOpen", { volume: 0.55 });
    this.showMessage("Gate key purchased. The sealed wing is open.", 2400);
  }

  private applyGateUnlocked(): void {
    this.gateUnlocked = true;
    for (const part of this.doorParts.values()) {
      if (part.definition.kind === "locked-room") {
        part.definition.locked = false;
        continue;
      }
      if (part.definition.kind === "gate") {
        part.definition.locked = false;
        part.definition.open = true;
        const body = part.sprite.body as Phaser.Physics.Arcade.StaticBody | undefined;
        if (body) body.enable = false;
        part.sprite.setVisible(false);
      }
    }
    this.refreshMap();
  }

  private isAtVanPosition(x: number, y: number): boolean {
    return Phaser.Math.Distance.Between(x, y, this.vanX, this.vanY) < 82;
  }

  private isAtVan(): boolean {
    return this.isAtVanPosition(this.player.x, this.player.y);
  }

  private distanceToNearestLockedGate(): number {
    let nearest = Number.POSITIVE_INFINITY;
    for (const gate of this.gateParts) {
      const body = gate.body as Phaser.Physics.Arcade.StaticBody | undefined;
      if (!body?.enable) continue;
      nearest = Math.min(nearest, Phaser.Math.Distance.Between(this.player.x, this.player.y, gate.x, gate.y));
    }
    return nearest;
  }

  private emitInteractionNoise(intensity: number): void {
    this.emitNoiseAt(this.player.x, this.player.y, intensity);
  }

  private emitNoiseAt(x: number, y: number, intensity: number): void {
    const now = this.time.now;
    this.noiseEvents.push({
      x,
      y,
      intensity,
      createdAt: now,
      expiresAt: this.getNoiseExpiryAt(now, 1800)
    });
  }

  private updateInteractionPrompt(): void {
    if (this.lifeState === LIFE_STATES.DOWNED) {
      this.prompt.setText("DOWNED  ·  Crawl slowly  ·  Teammate: hold R with a medkit to revive");
      return;
    }
    if (this.lifeState === LIFE_STATES.RESPAWNING) {
      this.prompt.setText("BLEED OUT  ·  Returning to the van in " + Math.ceil(this.respawnMsRemaining / 1000) + "s");
      return;
    }

    const shopPrompt = "B gate key $" + BALANCE.round.gateKeyPrice +
      "  ·  1 bandage $" + BALANCE.shop.bandagePrice +
      "  ·  2 medkit $" + BALANCE.shop.medkitPrice;

    if (this.networkMode === "client") {
      let line = "WASD move  ·  SHIFT sneak  ·  C sprint  ·  H bandage  ·  J medkit";
      if (this.isAtVan()) {
        line = shopPrompt + (this.carried
          ? "  ·  E deposit  ·  G drop"
          : "  ·  E van");
      } else if (this.nearestClosedDoor(this.player.x, this.player.y, 100)) {
        const door = this.nearestClosedDoor(this.player.x, this.player.y, 100)!;
        line = door.definition.barricadedUntil > this.time.now
          ? "BARRICADED  ·  The Entity's temporary block is holding"
          : door.definition.locked
            ? "LOCKED DOOR  ·  Buy the gate key at the van"
            : "E  ·  OPEN DOOR";
      } else if (this.carried) {
        line = "G drop " + this.carried.name + "  ·  Return to van  ·  H bandage";
      } else {
        const nearby = this.nearestLoot();
        if (nearby) line = "E pick up " + nearby.name + "  ·  R revive  ·  H bandage";
        else line = "R revive  ·  H bandage  ·  J medkit";
      }
      this.prompt.setText(line);
      return;
    }

    let line = "WASD move  ·  SHIFT sneak  ·  C sprint  ·  G drop  ·  H bandage  ·  J medkit";
    if (this.isAtVan()) {
      line = this.carried
        ? "E deposit " + this.carried.name + "  ·  G drop  ·  " + shopPrompt
        : shopPrompt + "  ·  E van";
    } else if (this.nearestClosedDoor(this.player.x, this.player.y, 100)) {
      const door = this.nearestClosedDoor(this.player.x, this.player.y, 100)!;
      line = door.definition.barricadedUntil > this.time.now
        ? "BARRICADED  ·  The Entity's temporary block is holding"
        : door.definition.locked
          ? "LOCKED DOOR  ·  Buy the gate key at the van"
          : "E  ·  OPEN DOOR";
    } else if (this.carried) {
      line = "G drop " + this.carried.name + "  ·  Return to van  ·  H bandage";
    } else {
      const item = this.nearestLoot();
      if (item) line = "E pick up " + item.name + "  ·  R revive  ·  H bandage";
      else if (!this.gateUnlocked && this.distanceToNearestLockedGate() < 105) {
        line = "The gate is sealed. Buy a key at the van.";
      } else {
        line = "R revive  ·  H bandage  ·  J medkit";
      }
    }
    this.prompt.setText(line);
  }

  private refreshMap(): void {
    this.mapGraphic.clear();
    this.mapGraphic.setVisible(this.mapOpen);
    this.mapLabel.setVisible(true);
    if (!this.mapOpen) return;

    const columns = BALANCE.world.columns;
    const rows = BALANCE.world.rows;
    const compactMap = this.scale.width < 560;
    const cellWidth = compactMap ? 26 : 34, cellHeight = compactMap ? 19 : 24, gutter = compactMap ? 3 : 4;
    const boardWidth = columns * cellWidth + (columns - 1) * gutter;
    const boardHeight = rows * cellHeight + (rows - 1) * gutter;
    const startX = this.scale.width - boardWidth - 22;
    const startY = 48;

    this.mapGraphic.fillStyle(0x11131b, 0.94);
    this.mapGraphic.fillRoundedRect(startX - 10, startY - 10, boardWidth + 20, boardHeight + 40, 8);
    this.mapGraphic.lineStyle(1, 0x9f8968, 0.7);

    for (let index = 0; index < this.worldLayout.rooms.length; index += 1) {
      const room = this.worldLayout.rooms[index];
      const x = startX + room.column * (cellWidth + gutter);
      const y = startY + room.row * (cellHeight + gutter);
      const explored = this.exploredRooms.has(index);
      const typeColor = room.type === "corridor" ? 0x514a48 :
        room.type === "t-junction" ? 0x66513d :
          room.type === "locked" ? 0x633f49 : 0x6b5945;
      this.mapGraphic.fillStyle(explored ? typeColor : 0x272730, 1);
      this.mapGraphic.fillRect(x, y, cellWidth, cellHeight);
      this.mapGraphic.strokeRect(x, y, cellWidth, cellHeight);
      if (room.unfamiliar) {
        const cx = x + cellWidth / 2;
        const cy = y + cellHeight / 2;
        this.mapGraphic.lineStyle(2, 0xf0cc8a, 1);
        this.mapGraphic.lineBetween(cx - 4, cy - 5, cx + 2, cy - 5);
        this.mapGraphic.lineBetween(cx + 2, cy - 5, cx + 4, cy - 1);
        this.mapGraphic.lineBetween(cx + 4, cy - 1, cx, cy + 2);
        this.mapGraphic.lineBetween(cx, cy + 2, cx, cy + 5);
        this.mapGraphic.fillStyle(0xf0cc8a, 1);
        this.mapGraphic.fillCircle(cx, cy + 8, 1.4);
      } else {
        this.mapGraphic.fillStyle(explored ? 0xe3c48e : 0x67616a, 1);
        this.mapGraphic.fillCircle(x + cellWidth / 2, y + cellHeight / 2, explored ? 3 : 2);
      }
    }

    // Each generated passage is marked separately. Closed doors remain visible
    // on the shared map, so Explorers can plan which branches to open.
    for (const door of this.worldLayout.doors) {
      const first = this.worldLayout.rooms[door.from];
      const second = this.worldLayout.rooms[door.to];
      const firstX = startX + (first.column + 0.5) * (cellWidth + gutter) - gutter / 2;
      const firstY = startY + (first.row + 0.5) * (cellHeight + gutter) - gutter / 2;
      const secondX = startX + (second.column + 0.5) * (cellWidth + gutter) - gutter / 2;
      const secondY = startY + (second.row + 0.5) * (cellHeight + gutter) - gutter / 2;
      const x = (firstX + secondX) / 2;
      const y = (firstY + secondY) / 2;
      this.mapGraphic.fillStyle(
        door.barricadedUntil > this.time.now ? 0x9b6fc4 :
          door.locked ? 0xa44646 : door.open ? 0x6d9d70 : 0xd1ae73,
        1
      );
      this.mapGraphic.fillRect(x - (door.orientation === "vertical" ? 2 : 5),
        y - (door.orientation === "horizontal" ? 2 : 5),
        door.orientation === "vertical" ? 4 : 10,
        door.orientation === "horizontal" ? 4 : 10);
    }

    const vanMapX = startX + (this.vanX / this.worldWidth) * boardWidth;
    this.mapGraphic.fillStyle(0xc39a5d, 1);
    this.mapGraphic.fillCircle(vanMapX, startY + boardHeight + 19, 3);
  }

  private layoutMapLabel(width: number, height: number): void {
    this.mapLabel.setText(width < 560 ? "MAP  [M]" : "TEAM MAP  [M]")
      .setPosition(width - 12, 14).setOrigin(1, 0);
  }

  private setupHudCamera(): void {
    const hudElements: Phaser.GameObjects.GameObject[] = [
      this.hudPanel,
      this.hudBars,
      this.hud,
      this.hudHealthText,
      this.hudStaminaText
    ];
    this.cameras.main.ignore(hudElements);
    this.hudCamera = this.cameras.add(0, 0, this.scale.width, this.scale.height);
    this.hudCamera.setScroll(0, 0).setZoom(1);
    const nonHudElements = this.children.list.filter((child) => !hudElements.includes(child));
    this.hudCamera.ignore(nonHudElements);
  }

  private layoutHud(width: number, height: number): void {
    const compact = width < 600, mapCompact = this.mapOpen && width < 400;
    const panelWidth = Math.min(width - 20, compact ? (mapCompact ? 190 : 210) : 296);
    const rows = this.networkRoom ? (mapCompact ? 5 : 6) : 5;
    const font = compact ? (mapCompact ? 9 : 10) : 12, rowHeight = font + 3;
    this.hudHealthOffset = 8 + rows * rowHeight + 3;
    this.hudStaminaOffset = this.hudHealthOffset + 36;
    const panelHeight = this.hudStaminaOffset + 34, x = 10, y = 10;
    this.hudPanel.clear(); this.hudPanel.fillStyle(0x101116, 0.94);
    this.hudPanel.fillRoundedRect(x, y, panelWidth, panelHeight, 8);
    this.hudPanel.lineStyle(1, 0x9b8668, 0.72); this.hudPanel.strokeRoundedRect(x, y, panelWidth, panelHeight, 8);
    this.hud.setPosition(x + 12, y + 7).setFontSize(font).setLineSpacing(compact ? 1 : 2);
    this.hud.setWordWrapWidth(panelWidth - 24);
    this.hudHealthText.setPosition(x + 12, y + this.hudHealthOffset);
    this.hudStaminaText.setPosition(x + 12, y + this.hudStaminaOffset);
    this.drawHudBars(panelWidth, x, y);
  }

  private drawHudBars(panelWidth: number, x: number, y: number): void {
    const bx = x + 12, bw = Math.max(36, panelWidth - 24), bh = 7;
    const hy = y + this.hudHealthOffset + 16, sy = y + this.hudStaminaOffset + 16;
    this.hudBars.clear();
    this.hudBars.fillStyle(0x3a292b, 1); this.hudBars.fillRoundedRect(bx, hy, bw, bh, 3);
    this.hudBars.fillStyle(0xb65e59, 1);
    this.hudBars.fillRoundedRect(bx, hy, Math.max(0, bw * Phaser.Math.Clamp(this.health / BALANCE.explorer.maxHealth, 0, 1)), bh, 3);
    this.hudBars.fillStyle(0x38342b, 1); this.hudBars.fillRoundedRect(bx, sy, bw, bh, 3);
    this.hudBars.fillStyle(0xd0a75c, 1);
    this.hudBars.fillRoundedRect(bx, sy, Math.max(0, bw * Phaser.Math.Clamp(this.stamina / 100, 0, 1)), bh, 3);
  }

  private layoutExplorerOverlays(width: number, height: number): void {
    const compact = width < 560;
    this.prompt.setPosition(width / 2, height - 31).setFontSize(compact ? 11 : 13)
      .setWordWrapWidth(Math.max(180, width - 28));
    const safeTop = 10 + this.hudStaminaOffset + 34;
    const msgY = Math.max(safeTop + 44, Math.min(height * 0.38, height - 108));
    this.message.setPosition(width / 2, msgY).setFontSize(compact ? 15 : 20)
      .setWordWrapWidth(Math.max(180, width - 36));
  }

  private updateHud(): void {
    const seconds = Math.ceil(this.remainingMs / 1000);
    const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
    const remainder = (seconds % 60).toString().padStart(2, "0");
    const relics = this.loot.filter((item) => item.kind === "relic" && item.state === "secured").length;
    const carried = this.carried ? this.carried.name : "Nothing";
    const shortCarry = carried.length > 19 ? carried.slice(0, 17) + "…" : carried;
    const mapCompact = this.mapOpen && this.scale.width < 400;
    this.hud.setText(
      "MANSION  " + minutes + ":" + remainder +
      "\n$" + this.money + "  ·  RELICS  " + relics + "/" + BALANCE.round.relicsToSecure +
      "\nCARRY  " + shortCarry +
      "\nMEDICAL  " + this.bandages + " BANDAGE  ·  " + this.medkits + " MEDKIT" +
      (this.networkRoom && !mapCompact
        ? "\nROOM  " + this.networkRoom.roomCode + "  ·  " + this.networkPlayerCount + "/3"
        : "") +
      "\nV  AMBIENCE  " + (this.ambientEnabled ? "ON" : "OFF")
    );

    const healthLabel = this.lifeState === LIFE_STATES.ALIVE
      ? "HP  " + Math.round(this.health) + "/" + BALANCE.explorer.maxHealth
      : this.lifeState === LIFE_STATES.DOWNED
        ? "DOWNED  " + Math.ceil(this.downedMsRemaining / 1000) + "s"
        : "RESPAWN  " + Math.ceil(this.respawnMsRemaining / 1000) + "s";
    this.hudHealthText.setText(healthLabel);
    this.hudStaminaText.setText("STAMINA  " + Math.round(this.stamina) + "%  ·  " + this.lastMode.toUpperCase());
    const compact = this.scale.width < 600;
    const panelWidth = Math.min(this.scale.width - 20, compact ? (mapCompact ? 190 : 210) : 296);
    this.drawHudBars(panelWidth, 10, 10);
  }

  private toggleAmbient(): void {
    this.ambientEnabled = !this.ambientEnabled;
    this.ambientStopper?.();
    this.ambientStopper = this.ambientEnabled ? startAmbientDrone(this) : null;
    this.showMessage(this.ambientEnabled ? "Mansion ambience enabled." : "Mansion ambience muted.", 1300);
    this.updateHud();
  }

  private showMessage(text: string, durationMs: number): void {
    this.message.setText(text).setVisible(true);
    this.messageUntil = this.time.now + durationMs;
    this.time.delayedCall(durationMs, () => {
      if (this.message.active && this.time.now >= this.messageUntil) this.message.setVisible(false);
    });
  }

  private finishRun(won: boolean): void {
    if (this.ended) return;
    this.ended = true;
    this.won = won;
    this.player.setVelocity(0, 0);
    if (this.networkMode === "host") this.broadcastNetworkSnapshot(this.time.now);
    const title = won ? "THE RELICS ARE SAFE" : "TIME HAS RUN OUT";
    const subtitle = won
      ? "You escaped with both relics and $" + this.money + "."
      : "At least one relic remains inside the mansion.";
    const centerX = this.scale.width / 2;
    const centerY = this.scale.height / 2;
    this.add.rectangle(centerX, centerY, 520, 220, 0x101116, 0.96)
      .setStrokeStyle(2, won ? 0xb79a68 : 0x9b5854)
      .setScrollFactor(0)
      .setDepth(600);
    this.addReadableText(centerX, centerY - 48, title, {
      fontFamily: "Georgia, serif",
      fontSize: "28px",
      color: won ? "#e8d6ad" : "#c98a82",
      align: "center"
    }).setOrigin(0.5).setScrollFactor(0).setDepth(601);
    this.addReadableText(centerX, centerY + 4, subtitle, {
      fontFamily: "Arial, sans-serif",
      fontSize: "15px",
      color: "#d8ccba",
      align: "center"
    }).setOrigin(0.5).setScrollFactor(0).setDepth(601);

    const restartButton = this.add.rectangle(centerX, centerY + 68, 190, 42, 0x806342, 1)
      .setStrokeStyle(1, 0xcbb48b)
      .setScrollFactor(0)
      .setDepth(602)
      .setInteractive({ useHandCursor: true });
    restartButton.on("pointerover", () => restartButton.setFillStyle(0xa4865e, 1));
    restartButton.on("pointerout", () => restartButton.setFillStyle(0x806342, 1));
    restartButton.on("pointerdown", () => this.restartRun());

    this.addReadableText(centerX, centerY + 68, "RESTART  [R]", {
      fontFamily: "Arial, sans-serif",
      fontSize: "13px",
      color: "#fff1d9",
      letterSpacing: 2
    })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(603);
  }

  private handleSceneKeydown(event: KeyboardEvent): void {
    if (!this.ended || this.restarting || event.code !== "KeyR") return;
    event.preventDefault();
    this.restartRun();
  }

  private restartRun(): void {
    if (this.restarting) return;
    if (this.networkRoom) {
      this.networkRoom.close();
      this.scene.start("MenuScene");
      return;
    }
    this.restarting = restartSceneIfEnded(this.scene, this.ended);
  }

  private handleSceneShutdown(): void {
    this.input.keyboard?.off("keydown", this.handleSceneKeydown, this);
    this.ambientStopper?.();
    this.ambientStopper = null;
    this.networkRoom?.close();
    this.fogImage.destroy();
    if (this.textures.exists(FOG_TEXTURE_KEY)) {
      this.textures.remove(FOG_TEXTURE_KEY);
    }
  }
}
