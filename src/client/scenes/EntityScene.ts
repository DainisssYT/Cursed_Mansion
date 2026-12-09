import Phaser from "phaser";
import { BALANCE, ROOMS } from "../../data/gameData";
import type { PeerRoom } from "../../net/peerRoom.js";
import type { EntityPassiveKey, EntityUpgradeKey } from "../../game/entityProgression.js";
import { withReadableTextPadding } from "../ui/textStyle.js";

interface EntitySceneData {
  networkRoom?: PeerRoom;
  networkMode?: "client";
}

type EntityUpgradeMenuDefinition =
  | { kind: "upgrade"; key: EntityUpgradeKey; label: string }
  | { kind: "passive"; key: EntityPassiveKey; label: string };

interface EntitySignal {
  id: string;
  x: number;
  y: number;
  intensity?: number;
  expiresAt: number;
}

interface EntityMapRoom {
  id: string;
  name: string;
  column: number;
  row: number;
  type: string;
}

interface EntityMapDoor {
  id: string;
  from: number;
  to: number;
  orientation: "vertical" | "horizontal";
  open: boolean;
  locked: boolean;
  barricaded: boolean;
  x: number;
  y: number;
  width: number;
}

interface EntityOwnedThreat {
  id: string;
  kind: "wisp" | "haunted-furniture";
  x: number;
  y: number;
  dx?: number;
  dy?: number;
  length?: number;
  width?: number;
  state?: "active" | "warning" | "charging";
  warningEndsAt?: number;
  expiresAt: number;
}

export class EntityScene extends Phaser.Scene {
  private networkRoom: PeerRoom | null = null;
  private roomCode = "";
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private mapPanel!: Phaser.GameObjects.Graphics;
  private signalGraphic!: Phaser.GameObjects.Graphics;
  private furnitureGraphic!: Phaser.GameObjects.Graphics;
  private resourcePanel!: Phaser.GameObjects.Graphics;
  private influenceBar!: Phaser.GameObjects.Graphics;
  private titleText!: Phaser.GameObjects.Text;
  private roomText!: Phaser.GameObjects.Text;
  private infoText!: Phaser.GameObjects.Text;
  private influenceText!: Phaser.GameObjects.Text;
  private dreadText!: Phaser.GameObjects.Text;
  private timeText!: Phaser.GameObjects.Text;
  private abilityText!: Phaser.GameObjects.Text;
  private wispText!: Phaser.GameObjects.Text;
  private hauntText!: Phaser.GameObjects.Text;
  private barricadeText!: Phaser.GameObjects.Text;
  private rearrangeRoomsText!: Phaser.GameObjects.Text;
  private upgradeToggleText!: Phaser.GameObjects.Text;
  private upgradeTitle!: Phaser.GameObjects.Text;
  private upgradePanel!: Phaser.GameObjects.Graphics;
  private upgradeTexts: Phaser.GameObjects.Text[] = [];
  private upgradeMenuDefinitions: EntityUpgradeMenuDefinition[] = [];
  private upgradePanelOpen = false;
  private statusText!: Phaser.GameObjects.Text;
  private roomLabels: Phaser.GameObjects.Text[] = [];
  private worldRooms: EntityMapRoom[] = ROOMS.map((room) => ({ ...room, type: "normal" }));
  private worldDoors: EntityMapDoor[] = [];
  private layoutSignature = "";
  private noiseDots: EntitySignal[] = [];
  private temporarySpots: EntitySignal[] = [];
  private ownedThreats: EntityOwnedThreat[] = [];
  private influence: number = BALANCE.entity.startingInfluence;
  private influenceCap: number = BALANCE.entity.influenceCap;
  private dread = 0;
  private dreadEarned = 0;
  private upgrades: Record<EntityUpgradeKey, boolean> = {
    lingeringEcho: false,
    wispHaste: false,
    hauntReach: false
  };
  private passives: Record<EntityPassiveKey, number> = { influenceFlow: 0, deeperReserves: 0 };
  private wispCooldownMsRemaining = 0;
  private hauntedFurnitureCooldownMsRemaining = 0;
  private barricadeCooldownMsRemaining = 0;
  private rearrangeRoomsCooldownMsRemaining = 0;
  private remainingMs = BALANCE.round.durationSeconds * 1000;
  private snapshotSequence = 0;
  private mapX = 0;
  private mapY = 0;
  private mapWidth = 0;
  private mapHeight = 0;
  private scaleX = 0;
  private scaleY = 0;
  private leaving = false;
  private expeditionEnded = false;

  private readonly worldWidth = BALANCE.world.columns * BALANCE.world.roomWidth;
  private readonly worldHeight =
    BALANCE.world.rows * BALANCE.world.roomHeight + BALANCE.world.outsideHeight;

  constructor() {
    super("EntityScene");
  }

  private addReadableText(
    x: number,
    y: number,
    text: string,
    style: Phaser.Types.GameObjects.Text.TextStyle
  ): Phaser.GameObjects.Text {
    return this.add.text(x, y, text, withReadableTextPadding(style));
  }

  create(data: EntitySceneData = {}): void {
    this.networkRoom = data.networkRoom ?? null;
    if (!this.networkRoom || this.networkRoom.isHost || this.networkRoom.localPlayer.role !== "entity") {
      this.add.rectangle(this.scale.width / 2, this.scale.height / 2, this.scale.width, this.scale.height, 0x11131b);
      this.addReadableText(this.scale.width / 2, this.scale.height / 2,
        "ENTITY VIEW REQUIRES AN ENTITY ROOM CONNECTION", {
          fontFamily: "Arial, sans-serif",
          fontSize: "16px",
          color: "#e5d7c3",
          align: "center"
        }).setOrigin(0.5);
      this.time.delayedCall(1800, () => this.scene.start("MenuScene"));
      return;
    }

    // Entity clients may reuse this Phaser Scene for a later room. Never
    // carry spendable Dread, owned match upgrades, or old signal markers forward.
    this.snapshotSequence = 0;
    this.worldRooms = ROOMS.map((room) => ({ ...room, type: "normal" }));
    this.worldDoors = [];
    this.layoutSignature = "";
    this.influence = BALANCE.entity.startingInfluence;
    this.influenceCap = BALANCE.entity.influenceCap;
    this.dread = 0;
    this.dreadEarned = 0;
    this.upgrades = { lingeringEcho: false, wispHaste: false, hauntReach: false };
    this.passives = { influenceFlow: 0, deeperReserves: 0 };
    this.wispCooldownMsRemaining = 0;
    this.hauntedFurnitureCooldownMsRemaining = 0;
    this.barricadeCooldownMsRemaining = 0;
    this.rearrangeRoomsCooldownMsRemaining = 0;
    this.noiseDots = [];
    this.temporarySpots = [];
    this.ownedThreats = [];
    this.remainingMs = BALANCE.round.durationSeconds * 1000;
    this.expeditionEnded = false;
    this.upgradePanelOpen = false;

    this.roomCode = this.networkRoom.roomCode;
    this.add.rectangle(this.scale.width / 2, this.scale.height / 2, this.scale.width, this.scale.height, 0x101116);

    this.mapPanel = this.add.graphics().setScrollFactor(0).setDepth(10);
    this.signalGraphic = this.add.graphics().setScrollFactor(0).setDepth(20);
    this.furnitureGraphic = this.add.graphics().setScrollFactor(0).setDepth(15);
    this.resourcePanel = this.add.graphics().setScrollFactor(0).setDepth(30);
    this.influenceBar = this.add.graphics().setScrollFactor(0).setDepth(32);
    this.upgradePanel = this.add.graphics().setScrollFactor(0).setDepth(34);

    this.titleText = this.addReadableText(22, 16, "THE ENTITY", {
      fontFamily: "Georgia, serif",
      fontSize: "24px",
      color: "#e4d7c4",
      letterSpacing: 3
    }).setScrollFactor(0).setDepth(40);

    this.roomText = this.addReadableText(0, 0, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "11px",
      color: "#bcae9a",
      letterSpacing: 2
    }).setOrigin(1, 0).setScrollFactor(0).setDepth(40);

    this.infoText = this.addReadableText(22, 50, "ROOMS + FURNITURE  ·  NOISE + OWN SPIRITS", {
      fontFamily: "Arial, sans-serif",
      fontSize: "11px",
      color: "#ba7770",
      letterSpacing: 2
    }).setScrollFactor(0).setDepth(40);

    this.timeText = this.addReadableText(0, 0, "20:00", {
      fontFamily: "Arial, sans-serif",
      fontSize: "14px",
      color: "#e7d4b0",
      letterSpacing: 2
    }).setOrigin(1, 0).setScrollFactor(0).setDepth(40);

    this.influenceText = this.addReadableText(0, 0, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "12px",
      color: "#e3c18a"
    }).setScrollFactor(0).setDepth(40);

    this.dreadText = this.addReadableText(0, 0, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "12px",
      color: "#c58d91"
    }).setScrollFactor(0).setDepth(40);

    this.abilityText = this.addReadableText(0, 0, "SPACE  ·  ECHO PULSE  ·  30 INFLUENCE", {
      fontFamily: "Arial, sans-serif",
      fontSize: "12px",
      color: "#f0d7b1",
      backgroundColor: "#4b3036",
      padding: { x: 12, y: 8 },
      letterSpacing: 1
    }).setOrigin(1, 0).setScrollFactor(0).setDepth(41).setInteractive({ useHandCursor: true });

    this.statusText = this.addReadableText(22, 0, "Listen for movement. A noise trace is not a live player position.", {
      fontFamily: "Arial, sans-serif",
      fontSize: "11px",
      color: "#a99e91"
    }).setScrollFactor(0).setDepth(40);

    this.wispText = this.addReadableText(0, 0, "Q  ·  SUMMON WISP  ·  40 INFLUENCE / 80 DREAD", {
      fontFamily: "Arial, sans-serif",
      fontSize: "11px",
      color: "#e5d6ef",
      backgroundColor: "#3d344e",
      padding: { x: 12, y: 8 },
      letterSpacing: 1
    }).setOrigin(1, 0).setScrollFactor(0).setDepth(41).setInteractive({ useHandCursor: true });

    this.hauntText = this.addReadableText(0, 0, "F  ·  HAUNT FURNITURE  ·  30 INFLUENCE / 60 DREAD", {
      fontFamily: "Arial, sans-serif",
      fontSize: "11px",
      color: "#f0d2b0",
      backgroundColor: "#543d32",
      padding: { x: 12, y: 8 },
      letterSpacing: 1
    }).setOrigin(1, 0).setScrollFactor(0).setDepth(41).setInteractive({ useHandCursor: true });

    this.barricadeText = this.addReadableText(0, 0, "B  ·  BARRICADE  ·  20 INFLUENCE / 60 DREAD", {
      fontFamily: "Arial, sans-serif",
      fontSize: "11px",
      color: "#e5d6ef",
      backgroundColor: "#3d344e",
      padding: { x: 12, y: 8 },
      letterSpacing: 1
    }).setOrigin(1, 0).setScrollFactor(0).setDepth(41).setInteractive({ useHandCursor: true });

    this.rearrangeRoomsText = this.addReadableText(0, 0, "R  ·  REARRANGE ROOMS  ·  60 INFLUENCE / 200 DREAD", {
      fontFamily: "Arial, sans-serif",
      fontSize: "11px",
      color: "#e5d6ef",
      backgroundColor: "#3d344e",
      padding: { x: 12, y: 8 },
      letterSpacing: 1
    }).setOrigin(1, 0).setScrollFactor(0).setDepth(41).setInteractive({ useHandCursor: true });

    this.upgradeToggleText = this.addReadableText(0, 0, "U  ·  ENTITY UPGRADES", {
      fontFamily: "Arial, sans-serif",
      fontSize: "11px",
      color: "#e5c992",
      backgroundColor: "#38332a",
      padding: { x: 10, y: 6 },
      letterSpacing: 1
    }).setScrollFactor(0).setDepth(41).setInteractive({ useHandCursor: true });
    this.upgradeToggleText.on("pointerdown", () => this.setUpgradePanelOpen(!this.upgradePanelOpen));

    this.upgradeTitle = this.addReadableText(0, 0, "MATCH UPGRADES  ·  RESET NEXT MATCH", {
      fontFamily: "Arial, sans-serif",
      fontSize: "10px",
      color: "#e9c991",
      letterSpacing: 1
    }).setScrollFactor(0).setDepth(42).setVisible(false);

    this.upgradeMenuDefinitions = [
      { kind: "upgrade", key: "lingeringEcho", label: "1  LINGERING ECHO  ·  +50% noise lifetime" },
      { kind: "upgrade", key: "wispHaste", label: "2  WISP HASTE  ·  +30 Wisp speed" },
      { kind: "upgrade", key: "hauntReach", label: "3  HAUNT REACH  ·  +80 charge length" },
      { kind: "passive", key: "influenceFlow", label: "4  STRONGER INFLUENCE FLOW  ·  +1 INFLUENCE / SEC PER LEVEL" },
      { kind: "passive", key: "deeperReserves", label: "5  DEEPER RESERVES  ·  +25 INFLUENCE CAP PER LEVEL" }
    ];
    this.upgradeTexts = this.upgradeMenuDefinitions.map((definition) =>
      this.addReadableText(0, 0, definition.label, {
        fontFamily: "Arial, sans-serif",
        fontSize: "10px",
        color: "#d8cbb8",
        backgroundColor: "#28262a",
        padding: { x: 8, y: 5 }
      }).setScrollFactor(0).setDepth(42).setInteractive({ useHandCursor: true })
        .setVisible(false)
        .on("pointerdown", () => {
          if (definition.kind === "upgrade") this.requestEntityUpgrade(definition.key);
          else this.requestEntityPassive(definition.key);
        })
    );

    this.abilityText.on("pointerdown", () => this.requestEchoPulse());
    this.wispText.on("pointerdown", () => this.requestSummonWisp());
    this.hauntText.on("pointerdown", () => this.requestHauntedFurniture());
    this.barricadeText.on("pointerdown", () => this.requestBarricade());
    this.rearrangeRoomsText.on("pointerdown", () => this.requestRearrangeRooms());
    this.keys = this.input.keyboard!.addKeys({
      pulse: Phaser.Input.Keyboard.KeyCodes.SPACE,
      summon: Phaser.Input.Keyboard.KeyCodes.Q,
      haunt: Phaser.Input.Keyboard.KeyCodes.F,
      barricade: Phaser.Input.Keyboard.KeyCodes.B,
      rearrangeRooms: Phaser.Input.Keyboard.KeyCodes.R,
      shop: Phaser.Input.Keyboard.KeyCodes.U,
      upgradeLingeringEcho: Phaser.Input.Keyboard.KeyCodes.ONE,
      upgradeWispHaste: Phaser.Input.Keyboard.KeyCodes.TWO,
      upgradeHauntReach: Phaser.Input.Keyboard.KeyCodes.THREE,
      upgradeInfluenceFlow: Phaser.Input.Keyboard.KeyCodes.FOUR,
      upgradeDeeperReserves: Phaser.Input.Keyboard.KeyCodes.FIVE,
      leave: Phaser.Input.Keyboard.KeyCodes.ESC
    }) as Record<string, Phaser.Input.Keyboard.Key>;

    this.networkRoom.setCallbacks({
      onSnapshot: (snapshot) => this.receiveSnapshot(snapshot),
      onStatus: (status) => {
        if (status === "connection-lost" || status === "disconnected") {
          this.statusText?.setText("Connection to the mansion host was lost.");
        }
      },
      onError: (error) => this.statusText?.setText("Network error: " + error.message)
    });

    this.layoutUi(this.scale.width, this.scale.height);
    this.scale.on("resize", this.handleResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);
  }

  update(time: number): void {
    if (!this.networkRoom || this.leaving) return;

    if (Phaser.Input.Keyboard.JustDown(this.keys.leave)) {
      this.leaveRoom();
      return;
    }
    if (Phaser.Input.Keyboard.JustDown(this.keys.shop)) {
      this.setUpgradePanelOpen(!this.upgradePanelOpen);
    }

    // Only the Entity ability request is sent. The Entity never sends, receives,
    // or renders a live Explorer coordinate or an unrestricted world snapshot.
    this.networkRoom.sendInput({
      entityPulse: this.keys.pulse.isDown,
      summonWisp: this.keys.summon.isDown,
      hauntFurniture: this.keys.haunt.isDown,
      barricade: this.keys.barricade.isDown,
      rearrangeRooms: this.keys.rearrangeRooms.isDown,
      buyLingeringEcho: Phaser.Input.Keyboard.JustDown(this.keys.upgradeLingeringEcho),
      buyWispHaste: Phaser.Input.Keyboard.JustDown(this.keys.upgradeWispHaste),
      buyHauntReach: Phaser.Input.Keyboard.JustDown(this.keys.upgradeHauntReach),
      buyInfluenceFlow: Phaser.Input.Keyboard.JustDown(this.keys.upgradeInfluenceFlow),
      buyDeeperReserves: Phaser.Input.Keyboard.JustDown(this.keys.upgradeDeeperReserves)
    });
    if (this.expeditionEnded) {
      this.statusText.setText("THE EXPEDITION HAS ENDED  ·  ESC TO LEAVE");
    }
    this.drawSignals(time);
    this.updateResourcesUi();
  }

  private receiveSnapshot(snapshot: Record<string, unknown>): void {
    if (!this.networkRoom || snapshot.type !== "snapshot") return;
    const sequence = Number(snapshot.sequence);
    if (!Number.isSafeInteger(sequence) || sequence <= this.snapshotSequence) return;
    this.snapshotSequence = sequence;

    const serverTime = Number.isFinite(snapshot.serverTime) ? Number(snapshot.serverTime) : 0;
    this.remainingMs = Number.isFinite(snapshot.remainingMs)
      ? Math.max(0, Number(snapshot.remainingMs))
      : this.remainingMs;

    if (Array.isArray(snapshot.rooms) && Array.isArray(snapshot.doors)) {
      const nextRooms = snapshot.rooms.flatMap((record) => {
        if (!record || typeof record !== "object") return [];
        const room = record as Record<string, unknown>;
        if (typeof room.id !== "string" || typeof room.name !== "string" ||
          !Number.isInteger(room.column) || !Number.isInteger(room.row)) return [];
        return [{
          id: room.id,
          name: room.name,
          column: Number(room.column),
          row: Number(room.row),
          type: typeof room.type === "string" ? room.type : "normal"
        }];
      });
      const nextDoors = snapshot.doors.flatMap((record) => {
        if (!record || typeof record !== "object") return [];
        const door = record as Record<string, unknown>;
        if (typeof door.id !== "string" || !Number.isInteger(door.from) || !Number.isInteger(door.to) ||
          (door.orientation !== "vertical" && door.orientation !== "horizontal") ||
          !Number.isFinite(door.x) || !Number.isFinite(door.y) || !Number.isFinite(door.width)) return [];
        const orientation = door.orientation as "vertical" | "horizontal";
        return [{
          id: door.id,
          from: Number(door.from),
          to: Number(door.to),
          orientation,
          open: door.open === true,
          locked: door.locked === true,
          barricaded: Number(door.barricadedUntil) > serverTime,
          x: Number(door.x),
          y: Number(door.y),
          width: Number(door.width)
        }];
      });
      const signature = JSON.stringify([nextRooms, nextDoors]);
      if (nextRooms.length === ROOMS.length && signature !== this.layoutSignature) {
        this.worldRooms = nextRooms;
        this.worldDoors = nextDoors;
        this.layoutSignature = signature;
        this.layoutUi(this.scale.width, this.scale.height);
      }
    }

    const convertSignals = (records: unknown): EntitySignal[] => {
      if (!Array.isArray(records)) return [];
      return records.flatMap((record) => {
        if (!record || typeof record !== "object") return [];
        const signal = record as Record<string, unknown>;
        if (typeof signal.id !== "string" || !Number.isFinite(signal.x) || !Number.isFinite(signal.y)) return [];
        const remaining = Number(signal.expiresAt) - serverTime;
        if (!Number.isFinite(remaining) || remaining <= 0) return [];
        return [{
          id: signal.id,
          x: Number(signal.x),
          y: Number(signal.y),
          intensity: Number.isFinite(signal.intensity) ? Number(signal.intensity) : undefined,
          expiresAt: this.time.now + remaining
        }];
      });
    };

    this.noiseDots = convertSignals(snapshot.noiseDots);
    this.temporarySpots = convertSignals(snapshot.temporarySpots);
    this.ownedThreats = Array.isArray(snapshot.entityThreats)
      ? snapshot.entityThreats.flatMap((record) => {
        if (!record || typeof record !== "object") return [];
        const threat = record as Record<string, unknown>;
        if (typeof threat.id !== "string" ||
          (threat.kind !== "wisp" && threat.kind !== "haunted-furniture") ||
          !Number.isFinite(threat.x) || !Number.isFinite(threat.y) ||
          !Number.isFinite(threat.expiresAt)) return [];
        const remaining = Number(threat.expiresAt) - serverTime;
        if (remaining <= 0) return [];
        return [{
          id: threat.id,
          kind: threat.kind,
          x: Number(threat.x),
          y: Number(threat.y),
          dx: Number.isFinite(threat.dx) ? Number(threat.dx) : undefined,
          dy: Number.isFinite(threat.dy) ? Number(threat.dy) : undefined,
          length: Number.isFinite(threat.length) ? Number(threat.length) : undefined,
          width: Number.isFinite(threat.width) ? Number(threat.width) : undefined,
          state: threat.state === "warning" || threat.state === "charging" ? threat.state : "active",
          warningEndsAt: Number.isFinite(threat.warningEndsAt)
            ? this.time.now + Math.max(0, Number(threat.warningEndsAt) - serverTime)
            : undefined,
          expiresAt: this.time.now + remaining
        }];
      })
      : [];

    if (snapshot.entityResources && typeof snapshot.entityResources === "object") {
      const resources = snapshot.entityResources as Record<string, unknown>;
      if (Number.isFinite(resources.influenceCap)) this.influenceCap = Math.max(1, Number(resources.influenceCap));
      if (Number.isFinite(resources.influence)) this.influence = Phaser.Math.Clamp(Number(resources.influence), 0, this.influenceCap);
      if (Number.isFinite(resources.dread)) this.dread = Math.max(0, Number(resources.dread));
      if (Number.isFinite(resources.dreadEarned)) this.dreadEarned = Math.max(0, Number(resources.dreadEarned));
      this.upgrades = {
        lingeringEcho: resources.lingeringEcho === true,
        wispHaste: resources.wispHaste === true,
        hauntReach: resources.hauntReach === true
      };
      if (Number.isFinite(resources.influenceFlowLevel)) {
        this.passives.influenceFlow = Phaser.Math.Clamp(Math.floor(Number(resources.influenceFlowLevel)), 0, BALANCE.entity.strongerInfluenceFlowCosts.length);
      }
      if (Number.isFinite(resources.deeperReservesLevel)) {
        this.passives.deeperReserves = Phaser.Math.Clamp(Math.floor(Number(resources.deeperReservesLevel)), 0, BALANCE.entity.deeperReservesCosts.length);
      }
      if (Number.isFinite(resources.wispCooldownMsRemaining)) {
        this.wispCooldownMsRemaining = Math.max(0, Number(resources.wispCooldownMsRemaining));
      }
      if (Number.isFinite(resources.hauntedFurnitureCooldownMsRemaining)) {
        this.hauntedFurnitureCooldownMsRemaining = Math.max(0, Number(resources.hauntedFurnitureCooldownMsRemaining));
      }
      if (Number.isFinite(resources.barricadeCooldownMsRemaining)) {
        this.barricadeCooldownMsRemaining = Math.max(0, Number(resources.barricadeCooldownMsRemaining));
      }
      if (Number.isFinite(resources.rearrangeRoomsCooldownMsRemaining)) {
        this.rearrangeRoomsCooldownMsRemaining = Math.max(0, Number(resources.rearrangeRoomsCooldownMsRemaining));
      }
    }

    if (this.remainingMs <= 0 || snapshot.gameEnded === true) this.expeditionEnded = true;
    this.updateResourcesUi();
    this.drawSignals(this.time.now);
  }

  private layoutUi(width: number, height: number): void {
    this.roomText.setPosition(width - 22, 20);
    this.timeText.setPosition(width - 22, 48);

    const top = 88;
    const bottom = 170;
    const availableWidth = Math.max(180, width - 48);
    const availableHeight = Math.max(150, height - top - bottom);
    const worldAspect = this.worldWidth / this.worldHeight;

    let mapWidth = Math.min(availableWidth, 1120);
    let mapHeight = mapWidth / worldAspect;
    if (mapHeight > availableHeight) {
      mapHeight = availableHeight;
      mapWidth = mapHeight * worldAspect;
    }

    this.mapWidth = mapWidth;
    this.mapHeight = mapHeight;
    this.mapX = (width - mapWidth) / 2;
    this.mapY = top + (availableHeight - mapHeight) / 2;
    this.scaleX = mapWidth / this.worldWidth;
    this.scaleY = mapHeight / this.worldHeight;

    this.mapPanel.clear();
    this.mapPanel.fillStyle(0x171a20, 1);
    this.mapPanel.fillRoundedRect(this.mapX - 8, this.mapY - 8, mapWidth + 16, mapHeight + 16, 8);
    this.mapPanel.lineStyle(2, 0x766957, 0.9);
    this.mapPanel.strokeRoundedRect(this.mapX - 8, this.mapY - 8, mapWidth + 16, mapHeight + 16, 8);

    const floorHeight = BALANCE.world.rows * BALANCE.world.roomHeight;
    this.mapPanel.fillStyle(0x272a31, 1);
    this.mapPanel.fillRect(this.mapX, this.mapY, mapWidth, floorHeight * this.scaleY);
    this.mapPanel.fillStyle(0x302a2a, 1);
    this.mapPanel.fillRect(this.mapX, this.mapY + floorHeight * this.scaleY, mapWidth, BALANCE.world.outsideHeight * this.scaleY);

    for (const room of this.worldRooms) {
      const x = this.mapX + room.column * BALANCE.world.roomWidth * this.scaleX;
      const y = this.mapY + room.row * BALANCE.world.roomHeight * this.scaleY;
      const roomWidth = BALANCE.world.roomWidth * this.scaleX;
      const roomHeight = BALANCE.world.roomHeight * this.scaleY;
      const roomColor = room.type === "corridor" ? 0x514a48 :
        room.type === "t-junction" ? 0x66513d :
          room.type === "locked" ? 0x633f49 :
            room.row === 2 ? 0x40393b : 0x383c43;
      this.mapPanel.fillStyle(roomColor, 1);
      this.mapPanel.fillRect(x + 4, y + 4, roomWidth - 8, roomHeight - 8);
      this.mapPanel.lineStyle(1, 0x7d7468, 0.9);
      this.mapPanel.strokeRect(x + 4, y + 4, roomWidth - 8, roomHeight - 8);
    }

    this.drawRoomFurniture();

    for (const door of this.worldDoors) {
      const x = this.mapX + door.x * this.scaleX;
      const y = this.mapY + door.y * this.scaleY;
      this.mapPanel.fillStyle(
        door.barricaded ? 0x9b6fc4 : door.locked ? 0xb34f4f : door.open ? 0x6da979 : 0xd4b477,
        1
      );
      if (door.orientation === "vertical") {
        this.mapPanel.fillRect(x - 2, y - (door.width * this.scaleY) / 2, 4, door.width * this.scaleY);
      } else {
        this.mapPanel.fillRect(x - (door.width * this.scaleX) / 2, y - 2, door.width * this.scaleX, 4);
      }
    }

    for (const label of this.roomLabels) label.destroy();
    this.roomLabels = this.worldRooms.map((room) => {
      const x = this.mapX + (room.column + 0.5) * BALANCE.world.roomWidth * this.scaleX;
      const y = this.mapY + (room.row + 0.5) * BALANCE.world.roomHeight * this.scaleY;
      const roomKind = room.type === "normal" ? "" : "\n" + room.type.toUpperCase();
      return this.addReadableText(x, y, room.name.toUpperCase() + roomKind, {
        fontFamily: "Arial, sans-serif",
        fontSize: Math.max(8, Math.min(13, mapWidth / 80)) + "px",
        color: "#c6bdad",
        align: "center",
        wordWrap: { width: BALANCE.world.roomWidth * this.scaleX - 18 }
      }).setOrigin(0.5).setScrollFactor(0).setDepth(12);
    });

    const vanX = this.mapX + (BALANCE.world.roomWidth * 1.5) * this.scaleX;
    const vanY = this.mapY + (floorHeight + BALANCE.world.outsideHeight * 0.5) * this.scaleY;
    this.mapPanel.fillStyle(0xa48660, 1);
    this.mapPanel.fillRoundedRect(vanX - 12, vanY - 7, 24, 14, 3);

    // Keep the bottom-left resource panel clear of the stacked ability buttons.
    const panelWidth = Math.min(width < 960 ? 220 : 520, width - 44);
    const panelX = 22;
    const panelY = height - 90;
    this.resourcePanel.clear();
    this.resourcePanel.fillStyle(0x17151a, 0.96);
    this.resourcePanel.fillRoundedRect(panelX, panelY, panelWidth, 68, 8);
    this.resourcePanel.lineStyle(1, 0x826b63, 0.75);
    this.resourcePanel.strokeRoundedRect(panelX, panelY, panelWidth, 68, 8);

    this.influenceText.setPosition(panelX + 14, panelY + 9);
    this.dreadText.setPosition(panelX + 14, panelY + 37);
    this.upgradeToggleText.setPosition(22, height - 154);
    this.hauntText.setPosition(width - 22, height - 134);
    this.barricadeText.setPosition(width - 22, height - 180);
    this.rearrangeRoomsText.setPosition(width - 22, height - 226);
    this.abilityText.setPosition(width - 22, height - 88);
    this.wispText.setPosition(width - 22, height - 42);
    this.statusText.setPosition(22, height - 112);
    this.infoText.setPosition(22, 50);
    this.titleText.setPosition(22, 16);
    this.drawResourceBar(panelX + 150, panelY + 16, Math.max(40, panelWidth - 330));
    this.layoutUpgradePanel(width, height);
  }

  private drawResourceBar(x: number, y: number, width: number): void {
    this.influenceBar.clear();
    this.influenceBar.fillStyle(0x382e2c, 1);
    this.influenceBar.fillRoundedRect(x, y, width, 9, 4);
    this.influenceBar.fillStyle(0xc08d60, 1);
    this.influenceBar.fillRoundedRect(
      x, y, width * Phaser.Math.Clamp(this.influence / Math.max(1, this.influenceCap), 0, 1), 9, 4
    );
  }

  private drawRoomFurniture(): void {
    if (!this.furnitureGraphic) return;
    this.furnitureGraphic.clear();
    const spots = [
      [76, 80], [330, 84], [88, 232], [334, 230],
      [160, 62], [264, 242]
    ];
    const roomWidth = BALANCE.world.roomWidth;
    const roomHeight = BALANCE.world.roomHeight;

    for (const room of this.worldRooms) {
      const roomX = room.column * roomWidth;
      const roomY = room.row * roomHeight;
      this.furnitureGraphic.fillStyle(0x887258, 0.88);
      for (const [spotX, spotY] of spots) {
        const x = this.mapX + (roomX + spotX) * this.scaleX;
        const y = this.mapY + (roomY + spotY) * this.scaleY;
        const width = Math.max(2.4, 7 * this.scaleX);
        const height = Math.max(2.4, 7 * this.scaleY);
        this.furnitureGraphic.fillRoundedRect(x - width / 2, y - height / 2, width, height, 1);
      }

      // Each room's centre table is the anchor used by Haunted Furniture.
      const tableX = this.mapX + (roomX + roomWidth / 2) * this.scaleX;
      const tableY = this.mapY + (roomY + roomHeight / 2) * this.scaleY;
      const tableWidth = Math.max(8, 70 * this.scaleX);
      const tableHeight = Math.max(5, 38 * this.scaleY);
      this.furnitureGraphic.fillStyle(0x654b36, 1);
      this.furnitureGraphic.fillRoundedRect(
        tableX - tableWidth / 2, tableY - tableHeight / 2,
        tableWidth, tableHeight, 2
      );
      this.furnitureGraphic.lineStyle(1, 0xc19a68, 0.95);
      this.furnitureGraphic.strokeRoundedRect(
        tableX - tableWidth / 2, tableY - tableHeight / 2,
        tableWidth, tableHeight, 2
      );
    }
  }

  private drawSignals(time: number): void {
    if (!this.signalGraphic) return;
    this.signalGraphic.clear();

    for (const dot of this.noiseDots) {
      const remaining = dot.expiresAt - time;
      if (remaining <= 0) continue;
      const x = this.mapX + dot.x * this.scaleX;
      const y = this.mapY + dot.y * this.scaleY;
      const pulse = 0.72 + Math.sin(time / 160 + dot.x * 0.01) * 0.18;
      const radius = dot.intensity && dot.intensity >= 3 ? 7 : 5;
      this.signalGraphic.fillStyle(0xd65750, pulse * Math.min(1, remaining / 250));
      this.signalGraphic.fillCircle(x, y, radius + 3);
      this.signalGraphic.fillStyle(0xf07867, 0.95);
      this.signalGraphic.fillCircle(x, y, radius);
    }

    for (const spot of this.temporarySpots) {
      const remaining = spot.expiresAt - time;
      if (remaining <= 0) continue;
      const x = this.mapX + spot.x * this.scaleX;
      const y = this.mapY + spot.y * this.scaleY;
      const pulse = 0.62 + Math.sin(time / 120) * 0.22;
      this.signalGraphic.lineStyle(2, 0xe7bd7c, pulse);
      this.signalGraphic.strokeCircle(x, y, 13 + Math.sin(time / 180) * 2);
      this.signalGraphic.fillStyle(0xe7bd7c, 0.9);
      this.signalGraphic.fillCircle(x, y, 3);
    }

    for (const threat of this.ownedThreats) {
      if (threat.expiresAt <= time) continue;
      const x = this.mapX + threat.x * this.scaleX;
      const y = this.mapY + threat.y * this.scaleY;
      if (threat.kind === "wisp") {
        const pulse = 0.78 + Math.sin(time / 95) * 0.18;
        this.signalGraphic.fillStyle(0x9b7de4, 0.18 * pulse);
        this.signalGraphic.fillCircle(x, y, 15);
        this.signalGraphic.fillStyle(0xb9a1f2, 0.98);
        this.signalGraphic.fillCircle(x, y, 4.5);
        this.signalGraphic.lineStyle(1.5, 0xe4d8ff, 0.9 * pulse);
        this.signalGraphic.strokeCircle(x, y, 8 + Math.sin(time / 120) * 1.2);
      } else if (threat.kind === "haunted-furniture") {
        const dx = (threat.dx ?? 0) * (threat.length ?? 0) * this.scaleX;
        const dy = (threat.dy ?? 0) * (threat.length ?? 0) * this.scaleY;
        const warning = threat.state === "warning";
        const color = warning ? 0xf0c66f : 0xe17a56;
        this.signalGraphic.lineStyle(
          Math.max(2, (threat.width ?? 48) * Math.min(this.scaleX, this.scaleY) * 0.5),
          color,
          0.62
        );
        this.signalGraphic.lineBetween(x, y, x + dx, y + dy);
        this.signalGraphic.lineStyle(2, 0xffe0ad, 0.95);
        this.signalGraphic.strokeCircle(x, y, 6);
        this.signalGraphic.fillStyle(color, 1);
        this.signalGraphic.fillCircle(x, y, 3);
      }
    }

  }

  private updateResourcesUi(): void {
    if (!this.influenceText?.active) return;
    const seconds = Math.ceil(this.remainingMs / 1000);
    const timeLabel = Math.floor(seconds / 60).toString().padStart(2, "0") + ":" +
      (seconds % 60).toString().padStart(2, "0");
    this.roomText.setText("ROOM  " + this.roomCode);
    this.timeText.setText(timeLabel);
    this.influenceText.setText("INFLUENCE  " + Math.floor(this.influence) + "/" + this.influenceCap);
    this.dreadText.setText(
      "DREAD  " + Math.floor(this.dread) + " SPENDABLE  ·  " + Math.floor(this.dreadEarned) + " EARNED"
    );
    if (this.dreadEarned < BALANCE.entity.wispUnlockDread) {
      this.wispText.setText("Q  ·  WISP LOCKED  ·  " + BALANCE.entity.wispUnlockDread + " DREAD");
    } else if (this.wispCooldownMsRemaining > 0) {
      this.wispText.setText("WISP COOLDOWN  ·  " + Math.ceil(this.wispCooldownMsRemaining / 1000) + "s");
    } else if (this.influence < BALANCE.entity.wispInfluenceCost) {
      this.wispText.setText("WISP NEEDS  ·  " + BALANCE.entity.wispInfluenceCost + " INFLUENCE");
    } else {
      this.wispText.setText("Q  ·  SUMMON WISP  ·  " + BALANCE.entity.wispInfluenceCost + " INFLUENCE");
    }

    if (this.dreadEarned < BALANCE.entity.barricadeUnlockDread) {
      this.barricadeText.setText("B  ·  BARRICADE LOCKED  ·  " + BALANCE.entity.barricadeUnlockDread + " DREAD");
    } else if (this.barricadeCooldownMsRemaining > 0) {
      this.barricadeText.setText("BARRICADE COOLDOWN  ·  " + Math.ceil(this.barricadeCooldownMsRemaining / 1000) + "s");
    } else if (this.influence < BALANCE.entity.barricadeInfluenceCost) {
      this.barricadeText.setText("B  ·  NEEDS  " + BALANCE.entity.barricadeInfluenceCost + " INFLUENCE");
    } else {
      this.barricadeText.setText("B  ·  BARRICADE OPEN DOOR  ·  " + BALANCE.entity.barricadeInfluenceCost + " INFLUENCE");
    }

    if (this.dreadEarned < BALANCE.entity.rearrangeRoomsUnlockDread) {
      this.rearrangeRoomsText.setText("R  ·  REARRANGE LOCKED  ·  " + BALANCE.entity.rearrangeRoomsUnlockDread + " DREAD");
    } else if (this.rearrangeRoomsCooldownMsRemaining > 0) {
      this.rearrangeRoomsText.setText("REARRANGE COOLDOWN  ·  " + Math.ceil(this.rearrangeRoomsCooldownMsRemaining / 1000) + "s");
    } else if (this.influence < BALANCE.entity.rearrangeRoomsInfluenceCost) {
      this.rearrangeRoomsText.setText("R  ·  NEEDS  " + BALANCE.entity.rearrangeRoomsInfluenceCost + " INFLUENCE");
    } else {
      this.rearrangeRoomsText.setText("R  ·  REARRANGE ROOMS  ·  " + BALANCE.entity.rearrangeRoomsInfluenceCost + " INFLUENCE");
    }

    if (this.dreadEarned < BALANCE.entity.hauntedFurnitureUnlockDread) {
      this.hauntText.setText(
        "F  ·  FURNITURE LOCKED  ·  " + BALANCE.entity.hauntedFurnitureUnlockDread + " DREAD"
      );
    } else if (this.hauntedFurnitureCooldownMsRemaining > 0) {
      this.hauntText.setText(
        "FURNITURE COOLDOWN  ·  " + Math.ceil(this.hauntedFurnitureCooldownMsRemaining / 1000) + "s"
      );
    } else if (this.influence < BALANCE.entity.hauntedFurnitureInfluenceCost) {
      this.hauntText.setText(
        "FURNITURE NEEDS  ·  " + BALANCE.entity.hauntedFurnitureInfluenceCost + " INFLUENCE"
      );
    } else if (!this.noiseDots.some((dot) => dot.expiresAt > this.time.now)) {
      this.hauntText.setText("F  ·  NEED A RECENT NOISE");
    } else {
      this.hauntText.setText(
        "F  ·  HAUNT FURNITURE  ·  " + BALANCE.entity.hauntedFurnitureInfluenceCost + " INFLUENCE"
      );
    }

    this.drawResourceBar(
      22 + 150,
      this.scale.height - 90 + 16,
      Math.max(40, Math.min(this.scale.width < 960 ? 220 : 520, this.scale.width - 44) - 330)
    );
    this.refreshUpgradeUi();
  }

  private requestEchoPulse(): void {
    if (!this.networkRoom || this.leaving || this.expeditionEnded) return;
    if (this.influence < BALANCE.entity.echoPulseCost) {
      this.statusText.setText("Not enough Influence. Wait for it to recover.");
      return;
    }
    this.networkRoom.sendInput({ entityPulse: true });
    this.statusText.setText("Echo Pulse requested. Watching for a recent noise trace...");
  }

  private requestSummonWisp(): void {
    if (!this.networkRoom || this.leaving || this.expeditionEnded) return;
    if (this.dreadEarned < BALANCE.entity.wispUnlockDread) {
      this.statusText.setText("Wisp unlocks at " + BALANCE.entity.wispUnlockDread + " lifetime Dread.");
      return;
    }
    if (this.wispCooldownMsRemaining > 0) {
      this.statusText.setText("Wisp cooldown: " + Math.ceil(this.wispCooldownMsRemaining / 1000) + " seconds.");
      return;
    }
    if (this.influence < BALANCE.entity.wispInfluenceCost) {
      this.statusText.setText("Wisp requires " + BALANCE.entity.wispInfluenceCost + " Influence.");
      return;
    }
    this.networkRoom.sendInput({ summonWisp: true });
    this.statusText.setText("Wisp summoned. It will follow recent noise and strike nearby Explorers.");
  }

  private requestHauntedFurniture(): void {
    if (!this.networkRoom || this.leaving || this.expeditionEnded) return;
    if (this.dreadEarned < BALANCE.entity.hauntedFurnitureUnlockDread) {
      this.statusText.setText(
        "Haunted furniture unlocks at " + BALANCE.entity.hauntedFurnitureUnlockDread + " lifetime Dread."
      );
      return;
    }
    if (this.hauntedFurnitureCooldownMsRemaining > 0) {
      this.statusText.setText(
        "Furniture cooldown: " + Math.ceil(this.hauntedFurnitureCooldownMsRemaining / 1000) + " seconds."
      );
      return;
    }
    if (this.influence < BALANCE.entity.hauntedFurnitureInfluenceCost) {
      this.statusText.setText(
        "Haunted furniture requires " + BALANCE.entity.hauntedFurnitureInfluenceCost + " Influence."
      );
      return;
    }
    if (!this.noiseDots.some((dot) => dot.expiresAt > this.time.now)) {
      this.statusText.setText("The Entity needs a recent noise trace to aim the furniture charge.");
      return;
    }
    this.networkRoom.sendInput({ hauntFurniture: true });
    this.statusText.setText("A nearby table is charging toward a recent noise. Explorers have 1.2 seconds to react.");
  }

  private requestBarricade(): void {
    if (!this.networkRoom || this.leaving || this.expeditionEnded) return;
    if (this.dreadEarned < BALANCE.entity.barricadeUnlockDread) {
      this.statusText.setText("Barricade unlocks at " + BALANCE.entity.barricadeUnlockDread + " lifetime Dread.");
      return;
    }
    if (this.barricadeCooldownMsRemaining > 0) {
      this.statusText.setText("Barricade cooldown: " + Math.ceil(this.barricadeCooldownMsRemaining / 1000) + " seconds.");
      return;
    }
    if (this.influence < BALANCE.entity.barricadeInfluenceCost) {
      this.statusText.setText("Barricade requires " + BALANCE.entity.barricadeInfluenceCost + " Influence.");
      return;
    }
    if (!this.noiseDots.some((dot) => dot.expiresAt > this.time.now)) {
      this.statusText.setText("The Entity needs a recent noise trace before barricading a passage.");
      return;
    }
    this.networkRoom.sendInput({ barricade: true });
    this.statusText.setText("Barricade requested. An open, unoccupied passage near the latest noise will be blocked for 12 seconds.");
  }

  private requestRearrangeRooms(): void {
    if (!this.networkRoom || this.leaving || this.expeditionEnded) return;
    if (this.dreadEarned < BALANCE.entity.rearrangeRoomsUnlockDread) {
      this.statusText.setText("Rearrange Rooms unlocks at " + BALANCE.entity.rearrangeRoomsUnlockDread + " lifetime Dread.");
      return;
    }
    if (this.rearrangeRoomsCooldownMsRemaining > 0) {
      this.statusText.setText("Room rearrangement cooldown: " + Math.ceil(this.rearrangeRoomsCooldownMsRemaining / 1000) + " seconds.");
      return;
    }
    if (this.influence < BALANCE.entity.rearrangeRoomsInfluenceCost) {
      this.statusText.setText("Rearrange Rooms requires " + BALANCE.entity.rearrangeRoomsInfluenceCost + " Influence.");
      return;
    }
    this.networkRoom.sendInput({ rearrangeRooms: true });
    this.statusText.setText("Rearrangement requested. The host will swap two rooms that contain no Explorers.");
  }

  private setUpgradePanelOpen(open: boolean): void {
    this.upgradePanelOpen = open;
    this.layoutUpgradePanel(this.scale.width, this.scale.height);
  }

  private layoutUpgradePanel(width: number, height: number): void {
    if (!this.upgradePanel || !this.upgradeTitle || !this.upgradeToggleText) return;
    const panelWidth = Math.min(440, width - 44);
    const panelX = 22;
    const panelY = Math.max(70, height - 390);
    const panelHeight = 204;

    this.upgradePanel.clear();
    this.upgradePanel.setVisible(this.upgradePanelOpen);
    this.upgradeTitle.setVisible(this.upgradePanelOpen);
    this.upgradeTitle.setPosition(panelX + 14, panelY + 10);

    if (this.upgradePanelOpen) {
      this.upgradePanel.fillStyle(0x17151a, 0.97);
      this.upgradePanel.fillRoundedRect(panelX, panelY, panelWidth, panelHeight, 8);
      this.upgradePanel.lineStyle(1, 0x9a805d, 0.9);
      this.upgradePanel.strokeRoundedRect(panelX, panelY, panelWidth, panelHeight, 8);
    }

    this.upgradeTexts.forEach((text, index) => {
      text.setPosition(panelX + 12, panelY + 34 + index * 31);
      text.setVisible(this.upgradePanelOpen);
      text.setFixedSize(panelWidth - 24, 26);
    });
  }

  private refreshUpgradeUi(): void {
    if (!this.upgradeTitle?.active) return;
    this.upgradeTitle.setText("MATCH UPGRADES  ·  U TO CLOSE  ·  RESET AFTER MATCH");

    const costs: Record<EntityPassiveKey, readonly number[]> = {
      influenceFlow: BALANCE.entity.strongerInfluenceFlowCosts,
      deeperReserves: BALANCE.entity.deeperReservesCosts
    };
    this.upgradeMenuDefinitions.forEach((row, index) => {
      const text = this.upgradeTexts[index];
      let cost = 0;
      let completed = false;
      if (row.kind === "upgrade") {
        const upgradeCosts: Record<EntityUpgradeKey, number> = {
          lingeringEcho: BALANCE.entity.lingeringEchoCost,
          wispHaste: BALANCE.entity.wispHasteCost,
          hauntReach: BALANCE.entity.hauntReachCost
        };
        cost = upgradeCosts[row.key];
        completed = this.upgrades[row.key] === true;
      } else {
        const level = this.passives[row.key];
        const nextCost = costs[row.key][level];
        cost = nextCost ?? 0;
        completed = nextCost === undefined;
      }
      const affordable = !completed && this.dread >= cost;
      const suffix = completed
        ? (row.kind === "passive" ? "  ·  MAX LEVEL" : "  ·  OWNED")
        : affordable
          ? "  ·  BUY FOR " + cost + " DREAD"
          : "  ·  NEED " + (cost - Math.floor(this.dread)) + " MORE DREAD";
      const levelLabel = row.kind === "passive"
        ? "  ·  LEVEL " + this.passives[row.key] + "/" + costs[row.key].length
        : "";
      text.setText(row.label + levelLabel + suffix);
      text.setColor(completed ? "#a8d0aa" : affordable ? "#f0d7b1" : "#aaa09a");
      text.setAlpha(completed ? 0.82 : affordable ? 1 : 0.72);
    });
  }

  private requestEntityUpgrade(key: EntityUpgradeKey): void {
    if (!this.networkRoom || this.leaving || this.expeditionEnded) return;
    const costs: Record<EntityUpgradeKey, number> = {
      lingeringEcho: BALANCE.entity.lingeringEchoCost,
      wispHaste: BALANCE.entity.wispHasteCost,
      hauntReach: BALANCE.entity.hauntReachCost
    };
    if (this.upgrades[key]) {
      this.statusText.setText("That upgrade is already active for this match.");
      return;
    }
    if (this.dread < costs[key]) {
      this.statusText.setText("Not enough spendable Dread for that upgrade.");
      return;
    }

    const actions = {
      lingeringEcho: { buyLingeringEcho: true },
      wispHaste: { buyWispHaste: true },
      hauntReach: { buyHauntReach: true }
    } as const;
    this.networkRoom.sendInput(actions[key]);
    this.statusText.setText("Upgrade purchase requested. The host will confirm it in your Dread total.");
  }

  private requestEntityPassive(key: EntityPassiveKey): void {
    if (!this.networkRoom || this.leaving || this.expeditionEnded) return;
    const costs: Record<EntityPassiveKey, readonly number[]> = {
      influenceFlow: BALANCE.entity.strongerInfluenceFlowCosts,
      deeperReserves: BALANCE.entity.deeperReservesCosts
    };
    const level = this.passives[key];
    const cost = costs[key][level];
    if (cost === undefined) {
      this.statusText.setText("That passive is already at maximum level for this match.");
      return;
    }
    if (this.dread < cost) {
      this.statusText.setText("Not enough spendable Dread for that passive.");
      return;
    }
    const actions = {
      influenceFlow: { buyInfluenceFlow: true },
      deeperReserves: { buyDeeperReserves: true }
    } as const;
    this.networkRoom.sendInput(actions[key]);
    this.statusText.setText("Passive purchase requested. The host will confirm it in your Dread and Influence stats.");
  }

  private leaveRoom(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.networkRoom?.close();
    this.scene.start("MenuScene");
  }

  private handleResize(size: Phaser.Structs.Size): void {
    this.layoutUi(size.width, size.height);
  }

  private handleShutdown(): void {
    this.scale.off("resize", this.handleResize, this);
    if (!this.leaving) this.networkRoom?.close();
  }
}
