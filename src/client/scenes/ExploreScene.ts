import Phaser from "phaser";
import { BALANCE, LOOT, ROOMS, type LootDefinition } from "../../data/gameData";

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
  sprite: Phaser.GameObjects.Image;
  lightRevealed: boolean;
}

interface NoiseEvent {
  x: number;
  y: number;
  intensity: number;
  createdAt: number;
  expiresAt: number;
}

export class ExploreScene extends Phaser.Scene {
  private player!: Phaser.Physics.Arcade.Sprite;
  private walls!: Phaser.Physics.Arcade.StaticGroup;
  private gateParts: Phaser.GameObjects.Rectangle[] = [];
  private loot: LootObject[] = [];
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private hud!: Phaser.GameObjects.Text;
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
  private carried: LootObject | null = null;
  private exploredRooms = new Set<number>();
  private noiseEvents: NoiseEvent[] = [];
  private remainingMs = BALANCE.round.durationSeconds * 1000;
  private nextFootstepAt = 0;
  private nextNoiseAt = 0;
  private messageUntil = 0;
  private ended = false;
  private lastMode = "Walking";

  private readonly worldWidth = BALANCE.world.columns * BALANCE.world.roomWidth;
  private readonly worldHeight = BALANCE.world.rows * BALANCE.world.roomHeight + BALANCE.world.outsideHeight;

  constructor() {
    super("ExploreScene");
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
  }

  create(): void {
    this.physics.world.setBounds(0, 0, this.worldWidth, this.worldHeight);
    this.walls = this.physics.add.staticGroup();
    this.drawEnvironment();
    this.createLoot();

    this.player = this.physics.add.sprite(630, 690, "characters", 0);
    this.player.setScale(2.4);
    this.player.setDepth(60);
    this.player.setCollideWorldBounds(true);
    this.player.body!.setSize(10, 11);
    this.player.body!.setOffset(3, 3);
    this.physics.add.collider(this.player, this.walls);

    this.cameras.main.setBounds(0, 0, this.worldWidth, this.worldHeight);
    this.cameras.main.startFollow(this.player, true, 0.09, 0.09);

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
      flashlight: Phaser.Input.Keyboard.KeyCodes.F,
      map: Phaser.Input.Keyboard.KeyCodes.M,
      buy: Phaser.Input.Keyboard.KeyCodes.B,
      restart: Phaser.Input.Keyboard.KeyCodes.R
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
    this.updateFlashlight();
    this.redrawFog(0);

    this.hud = this.add.text(18, 14, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "15px",
      color: "#f0e2c9",
      backgroundColor: "#101116cc",
      padding: { x: 10, y: 8 },
      lineSpacing: 5
    }).setScrollFactor(0).setDepth(500);

    this.prompt = this.add.text(this.scale.width / 2, this.scale.height - 44, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "14px",
      color: "#fff0d6",
      backgroundColor: "#101116dd",
      padding: { x: 12, y: 8 }
    }).setOrigin(0.5).setScrollFactor(0).setDepth(510);

    this.message = this.add.text(this.scale.width / 2, this.scale.height * 0.23, "", {
      fontFamily: "Georgia, serif",
      fontSize: "20px",
      color: "#f2d9a8",
      backgroundColor: "#111119dd",
      padding: { x: 14, y: 10 },
      align: "center"
    }).setOrigin(0.5).setScrollFactor(0).setDepth(520).setVisible(false);

    this.mapGraphic = this.add.graphics().setScrollFactor(0).setDepth(505);
    this.mapLabel = this.add.text(this.scale.width - 210, 18, "TEAM MAP  [M]", {
      fontFamily: "Arial, sans-serif",
      fontSize: "10px",
      color: "#d7c6a9",
      letterSpacing: 2
    }).setScrollFactor(0).setDepth(506);
    this.refreshMap();

    this.scale.on("resize", (size: Phaser.Structs.Size) => {
      this.prompt.setPosition(size.width / 2, size.height - 44);
      this.message.setPosition(size.width / 2, size.height * 0.23);
      this.mapLabel.setPosition(size.width - 210, 18);
    });

    this.revealCurrentRoom();
    this.showMessage("Find valuables, sell them at the van, then unlock the sealed wing.", 4200);
    this.updateHud();
  }

  update(time: number, delta: number): void {
    if (this.ended) {
      if (Phaser.Input.Keyboard.JustDown(this.keys.restart)) this.restartRun();
      return;
    }

    this.updateMovement(time, delta);
    this.updateFlashlight();
    this.redrawFog(time);
    this.updateLootVisibility();
    this.revealCurrentRoom();
    this.updateInteractionPrompt();
    this.updateHud();
    this.noiseEvents = this.noiseEvents.filter((event) => event.expiresAt > time);

    if (this.mapOpen) this.refreshMap();

    this.remainingMs = Math.max(0, this.remainingMs - delta);
    if (this.remainingMs <= 0) this.finishRun(false);
  }

  private drawEnvironment(): void {
    const roomW = BALANCE.world.roomWidth;
    const roomH = BALANCE.world.roomHeight;
    const wall = BALANCE.world.wallThickness;
    const door = BALANCE.world.doorWidth;

    this.add.rectangle(this.worldWidth / 2, this.worldHeight / 2, this.worldWidth, this.worldHeight, 0x111217).setDepth(-10);

    ROOMS.forEach((room, index) => {
      const x = room.column * roomW;
      const y = room.row * roomH;
      this.add.rectangle(x + roomW / 2, y + roomH / 2, roomW - wall, roomH - wall, index % 2 === 0 ? 0x38302b : 0x342d2a).setDepth(0);
      for (let plank = 0; plank < 10; plank += 1) {
        const lineY = y + 34 + plank * 25;
        this.add.line(0, lineY, x + wall, lineY, x + roomW - wall, lineY, 0x78604a, 0.16).setOrigin(0).setDepth(1);
      }
      this.add.rectangle(x + roomW / 2, y + roomH / 2 + 5, 142, 92, index % 2 === 0 ? 0x524038 : 0x4a3c35, 0.84)
        .setStrokeStyle(3, 0x9a7956, 0.45)
        .setDepth(2);
      this.add.text(x + 32, y + 28, room.name.toUpperCase(), {
        fontFamily: "Georgia, serif",
        fontSize: "11px",
        color: "#b6a48c",
        letterSpacing: 1
      }).setDepth(3);

      this.drawFurniture(x, y, index);
    });

    // Exterior walls.
    this.addWall(0, 0, this.worldWidth, wall);
    this.addWall(0, 0, wall, this.worldHeight - BALANCE.world.outsideHeight);
    this.addWall(this.worldWidth - wall, 0, wall, this.worldHeight - BALANCE.world.outsideHeight);
    this.addWall(0, roomH * 2, roomW + 110, wall);
    this.addWall(roomW * 2 - 110, roomH * 2, roomW + 110, wall);

    // Open passages between the front-wing rooms.
    for (let row = 0; row < BALANCE.world.rows; row += 1) {
      const y = row * roomH;
      this.addWall(roomW, y, wall, (roomH - door) / 2);
      this.addWall(roomW, y + (roomH + door) / 2, wall, (roomH - door) / 2);
    }

    // The sealed wing has a gate in each passage. One purchase opens both doors.
    for (let row = 0; row < BALANCE.world.rows; row += 1) {
      const y = row * roomH + (roomH - door) / 2;
      this.addWall(roomW * 2, row * roomH, wall, (roomH - door) / 2);
      this.addWall(roomW * 2, row * roomH + (roomH + door) / 2, wall, (roomH - door) / 2);
      const gate = this.add.rectangle(roomW * 2 + wall / 2, y + door / 2, wall, door, 0x765d43)
        .setStrokeStyle(3, 0xc0a276)
        .setDepth(5);
      this.physics.add.existing(gate, true);
      this.walls.add(gate);
      this.gateParts.push(gate);
      this.add.rectangle(roomW * 2 + wall / 2, y + 8, wall + 8, 8, 0xc4a16d).setDepth(6);
      this.add.rectangle(roomW * 2 + wall / 2, y + door - 8, wall + 8, 8, 0xc4a16d).setDepth(6);
    }

    // Room-to-room passages between the upper and lower floors.
    for (let column = 0; column < BALANCE.world.columns; column += 1) {
      const x = column * roomW;
      this.addWall(x, roomH, (roomW - door) / 2, wall);
      this.addWall(x + (roomW + door) / 2, roomH, (roomW - door) / 2, wall);
    }

    const doorGraphics = this.add.graphics().setDepth(7);
    doorGraphics.lineStyle(4, 0x947451, 0.9);
    for (let row = 0; row < 2; row += 1) {
      const y = row * roomH + roomH / 2;
      doorGraphics.strokeRect(roomW - 8, y - door / 2, 30, door);
      doorGraphics.strokeRect(roomW * 2 - 8, y - door / 2, 30, door);
    }
    for (let col = 0; col < 3; col += 1) {
      const x = col * roomW + roomW / 2;
      doorGraphics.strokeRect(x - door / 2, roomH - 8, door, 30);
    }
    doorGraphics.strokeRect(roomW + roomW / 2 - door / 2, roomH * 2 - 8, door, 30);

    this.add.rectangle(630, 682, 280, 110, 0x25262b).setStrokeStyle(2, 0x504b4c).setDepth(1);
    const van = this.add.graphics().setDepth(8);
    van.fillStyle(0x8a8e8d, 1);
    van.fillRoundedRect(548, 642, 164, 64, 10);
    van.fillStyle(0x404b52, 1);
    van.fillRoundedRect(572, 650, 54, 29, 4);
    van.fillRoundedRect(634, 650, 61, 29, 4);
    van.fillStyle(0x1a1b20, 1);
    van.fillCircle(579, 704, 13);
    van.fillCircle(681, 704, 13);
    van.fillStyle(0xd0b77f, 1);
    van.fillRect(548, 685, 164, 6);
    this.add.text(630, 730, "THE VAN  ·  SAFE ZONE", {
      fontFamily: "Arial, sans-serif",
      fontSize: "11px",
      color: "#d2c1a6",
      letterSpacing: 2
    }).setOrigin(0.5).setDepth(8);
    this.add.text(630, 626, "ENTRANCE", {
      fontFamily: "Arial, sans-serif",
      fontSize: "9px",
      color: "#bba98b",
      letterSpacing: 2
    }).setOrigin(0.5).setDepth(8);
  }

  private drawFurniture(roomX: number, roomY: number, roomIndex: number): void {
    const offset = roomIndex % 3;
    const furnitureFrames = [0, 1, 2, 3, 7, 8, 9, 10, 11, 12, 13, 14];
    const spots = [
      [76, 80], [330, 84], [88, 232], [334, 230],
      [160, 62], [264, 242]
    ];
    spots.forEach((spot, index) => {
      const frame = furnitureFrames[(index + offset * 3) % furnitureFrames.length];
      this.add.image(roomX + spot[0], roomY + spot[1], "interior", frame)
        .setScale(2)
        .setDepth(4);
    });

    const tableX = roomX + 210;
    const tableY = roomY + 150;
    this.add.rectangle(tableX, tableY, 70, 38, 0x5c4331).setStrokeStyle(3, 0x9c7951).setDepth(5);
    this.add.rectangle(tableX, tableY + 21, 8, 13, 0x33271f).setDepth(4);
    this.add.rectangle(tableX - 28, tableY + 21, 8, 13, 0x33271f).setDepth(4);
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
      const sprite = this.add.image(definition.x, definition.y, "items", definition.icon)
        .setScale(definition.kind === "relic" ? 0.42 : 0.34)
        .setDepth(25)
        .setAlpha(0.95)
        .setVisible(false);
      return { ...definition, state: "world" as const, sprite, lightRevealed: false };
    });
  }

  private updateMovement(time: number, delta: number): void {
    let dx = 0;
    let dy = 0;
    if (this.keys.left.isDown || this.keys.arrowLeft.isDown) dx -= 1;
    if (this.keys.right.isDown || this.keys.arrowRight.isDown) dx += 1;
    if (this.keys.up.isDown || this.keys.arrowUp.isDown) dy -= 1;
    if (this.keys.down.isDown || this.keys.arrowDown.isDown) dy += 1;

    const moving = dx !== 0 || dy !== 0;
    const sneaking = this.keys.sneak.isDown;
    const sprinting = !sneaking && this.keys.sprint.isDown && this.stamina > 0 && moving;
    const speed = sneaking
      ? BALANCE.explorer.sneakSpeed
      : sprinting
        ? BALANCE.explorer.sprintSpeed
        : BALANCE.explorer.walkSpeed;

    if (moving) {
      const direction = new Phaser.Math.Vector2(dx, dy).normalize();
      this.player.setVelocity(direction.x * speed, direction.y * speed);
      this.lastMode = sneaking ? "Sneaking" : sprinting ? "Sprinting" : "Walking";
    } else {
      this.player.setVelocity(0, 0);
      this.lastMode = "Resting";
    }

    if (sprinting) {
      this.stamina = Math.max(0, this.stamina - (delta / 1000 / BALANCE.explorer.staminaSeconds) * 100);
    } else {
      this.stamina = Math.min(100, this.stamina + (delta / 1000 / BALANCE.explorer.staminaRecoverySeconds) * 100);
    }

    if (moving) {
      const interval = sneaking ? BALANCE.audio.sneakStepMs : sprinting ? BALANCE.audio.sprintStepMs : BALANCE.audio.walkStepMs;
      if (time >= this.nextFootstepAt) {
        this.nextFootstepAt = time + interval;
        if (!sneaking) {
          const key = Math.random() > 0.5 ? "stepA" : "stepB";
          this.sound.play(key, { volume: BALANCE.audio.footstepVolume * (sprinting ? 1.5 : 1) });
        }
      }

      if (!sneaking && time >= this.nextNoiseAt) {
        this.noiseEvents.push({
          x: this.player.x,
          y: this.player.y,
          intensity: sprinting ? 3 : 1,
          createdAt: time,
          expiresAt: time + (sprinting ? 2400 : 1100)
        });
        this.nextNoiseAt = time + (sprinting ? 350 : 650);
      }
    }

    if (Phaser.Input.Keyboard.JustDown(this.keys.flashlight)) {
      this.flashlightOn = !this.flashlightOn;
      this.showMessage(this.flashlightOn ? "Flashlight on." : "Flashlight off.", 1000);
    }
    if (Phaser.Input.Keyboard.JustDown(this.keys.map)) {
      this.mapOpen = !this.mapOpen;
      this.refreshMap();
    }
    if (Phaser.Input.Keyboard.JustDown(this.keys.interact)) this.interact();
    if (Phaser.Input.Keyboard.JustDown(this.keys.buy)) this.buyGateKey();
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
      64,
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
    // Slab intersection for a ray against an axis-aligned wall rectangle.
    // Start the interval at zero so a light source that is ever placed inside
    // a blocker cannot illuminate through it.
    let entryDistance = 0;
    let exitDistance = maxDistance;
    const parallelEpsilon = 0.000001;

    if (Math.abs(directionX) < parallelEpsilon) {
      if (originX < wall.left || originX > wall.right) return maxDistance;
    } else {
      const firstX = (wall.left - originX) / directionX;
      const secondX = (wall.right - originX) / directionX;
      entryDistance = Math.max(entryDistance, Math.min(firstX, secondX));
      exitDistance = Math.min(exitDistance, Math.max(firstX, secondX));
      if (entryDistance > exitDistance) return maxDistance;
    }

    if (Math.abs(directionY) < parallelEpsilon) {
      if (originY < wall.top || originY > wall.bottom) return maxDistance;
    } else {
      const firstY = (wall.top - originY) / directionY;
      const secondY = (wall.bottom - originY) / directionY;
      entryDistance = Math.max(entryDistance, Math.min(firstY, secondY));
      exitDistance = Math.min(exitDistance, Math.max(firstY, secondY));
      if (entryDistance > exitDistance) return maxDistance;
    }

    if (exitDistance < 0 || entryDistance > maxDistance) return maxDistance;
    return Phaser.Math.Clamp(entryDistance, 0, maxDistance);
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
    const fullCircle = Math.PI * 2;
    const sweep = Math.min(angleRange, fullCircle);
    const angles: number[] = [];

    for (let index = 0; index <= rayCount; index += 1) {
      angles.push((index / rayCount) * sweep);
    }

    // Add rays just either side of every nearby wall corner. These extra rays
    // make the shadow edge tight and prevent light leaking through corners.
    const epsilon = 0.00035;
    for (const wall of walls) {
      // Ignore corners outside this light's reach. The rectangle itself is
      // still tested by every ray, so a long wall crossing the range is kept.
      const nearestX = Phaser.Math.Clamp(originX, wall.left, wall.right);
      const nearestY = Phaser.Math.Clamp(originY, wall.top, wall.bottom);
      if (Phaser.Math.Distance.Between(originX, originY, nearestX, nearestY) > maxDistance) {
        continue;
      }

      const corners = [
        [wall.left, wall.top],
        [wall.right, wall.top],
        [wall.right, wall.bottom],
        [wall.left, wall.bottom]
      ];
      for (const [cornerX, cornerY] of corners) {
        const worldAngle = Math.atan2(cornerY - originY, cornerX - originX);
        let relativeAngle = (worldAngle - startAngle) % fullCircle;
        if (relativeAngle < 0) relativeAngle += fullCircle;
        if (sweep < fullCircle - epsilon && relativeAngle > sweep) continue;
        const clamped = Phaser.Math.Clamp(relativeAngle, 0, sweep);
        angles.push(
          Phaser.Math.Clamp(clamped - epsilon, 0, sweep),
          clamped,
          Phaser.Math.Clamp(clamped + epsilon, 0, sweep)
        );
      }
    }

    angles.sort((a, b) => a - b);
    const uniqueAngles: number[] = [];
    for (const angle of angles) {
      if (uniqueAngles.length === 0 || angle - uniqueAngles[uniqueAngles.length - 1] > 0.000001) {
        uniqueAngles.push(angle);
      }
    }

    const boundaryPoints = uniqueAngles.map((relativeAngle) => {
      const angle = startAngle + relativeAngle;
      const directionX = Math.cos(angle);
      const directionY = Math.sin(angle);
      let distance = maxDistance;
      for (const wall of walls) {
        distance = Math.min(
          distance,
          this.rayDistanceToWall(
            originX, originY, directionX, directionY, wall, maxDistance
          )
        );
      }
      return {
        x: originX + directionX * distance,
        y: originY + directionY * distance
      };
    });

    // The boundary points are ordered by ray angle. Include the emitter as
    // the first vertex so a sector closes back to its apex, not as a chord
    // between its left and right ends. This is shared by the flashlight cone
    // and the 360-degree ambient sight polygon.
    return [{ x: originX, y: originY }, ...boundaryPoints];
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
    const dx = targetX - this.player.x;
    const dy = targetY - this.player.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= 1) return false;

    const directionX = dx / distance;
    const directionY = dy / distance;
    for (const wall of walls) {
      const hitDistance = this.rayDistanceToWall(
        this.player.x, this.player.y, directionX, directionY, wall, distance
      );
      if (hitDistance < distance - 1) return true;
    }
    return false;
  }

  private updateLootVisibility(): void {
    const walls = this.getVisionWallBounds();
    for (const item of this.loot) {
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
      item.sprite.setVisible(
        !blockedByWall && (
          closeEnough || (item.lightRevealed && (withinLocalSight || illuminated))
        )
      );
    }
  }

  private revealCurrentRoom(): void {
    if (this.player.y >= this.worldHeight - BALANCE.world.outsideHeight) return;
    const column = Phaser.Math.Clamp(Math.floor(this.player.x / BALANCE.world.roomWidth), 0, 2);
    const row = Phaser.Math.Clamp(Math.floor(this.player.y / BALANCE.world.roomHeight), 0, 1);
    const index = row * 3 + column;
    if (!this.exploredRooms.has(index)) {
      this.exploredRooms.add(index);
      this.refreshMap();
      this.showMessage("Discovered: " + ROOMS[index].name, 1800);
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
    if (this.isAtVan()) {
      if (this.carried) {
        this.depositCarried();
      } else {
        this.showMessage("The van is your safe zone. Press B to buy the sealed-wing key.", 2200);
      }
      return;
    }

    const item = this.nearestLoot();
    if (this.carried) {
      this.showMessage("Your hands are full. Return to the van first.", 1800);
      return;
    }
    if (!item) {
      const gateDistance = Phaser.Math.Distance.Between(this.player.x, this.player.y, 840, 150);
      if (!this.gateUnlocked && gateDistance < 96) {
        this.showMessage("The iron gate is locked. Buy a gate key at the van.", 2200);
      } else {
        this.showMessage("Nothing useful nearby.", 900);
      }
      return;
    }

    item.state = "carried";
    item.sprite.setVisible(false);
    this.carried = item;
    this.emitInteractionNoise(2);
    this.showMessage("Picked up: " + item.name + ". Bring it back to the van.", 2300);
  }

  private depositCarried(): void {
    if (!this.carried) return;
    const item = this.carried;
    item.state = "secured";
    this.carried = null;

    if (item.kind === "valuable") {
      this.money += item.value;
      this.sound.play("coins", { volume: 0.35 });
      this.showMessage("Sold " + item.name + " for $" + item.value + ".", 2100);
    } else {
      this.sound.play("doorOpen", { volume: 0.25 });
      this.showMessage(item.name + " secured. Keep going.", 2200);
      const secured = this.loot.filter((loot) => loot.kind === "relic" && loot.state === "secured").length;
      if (secured >= BALANCE.round.relicsToSecure) this.finishRun(true);
    }
  }

  private buyGateKey(): void {
    if (!this.isAtVan()) {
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
    this.gateUnlocked = true;
    this.gateParts.forEach((part) => {
      const body = part.body as Phaser.Physics.Arcade.StaticBody;
      body.enable = false;
      part.setVisible(false);
    });
    this.sound.play("doorOpen", { volume: 0.55 });
    this.showMessage("Gate key purchased. The sealed wing is open.", 2400);
  }

  private isAtVan(): boolean {
    return Phaser.Math.Distance.Between(this.player.x, this.player.y, 630, 682) < 82;
  }

  private emitInteractionNoise(intensity: number): void {
    const now = this.time.now;
    this.noiseEvents.push({
      x: this.player.x,
      y: this.player.y,
      intensity,
      createdAt: now,
      expiresAt: now + 1800
    });
  }

  private updateInteractionPrompt(): void {
    let line = "WASD move  ·  SHIFT sneak  ·  C sprint  ·  F flashlight  ·  M map";
    if (this.isAtVan()) {
      line = this.carried
        ? "E  Return " + this.carried.name + " to the van"
        : "B  Buy the sealed-wing key ($" + BALANCE.round.gateKeyPrice + ")   ·   E  Van info";
    } else if (this.carried) {
      line = "Return to the van with " + this.carried.name + "  ·  E to drop it off";
    } else {
      const item = this.nearestLoot();
      if (item) line = "E  Pick up " + item.name + (item.kind === "valuable" ? "  ($" + item.value + ")" : "  ·  RELIC");
      else if (!this.gateUnlocked && Phaser.Math.Distance.Between(this.player.x, this.player.y, 840, 150) < 105) {
        line = "The gate is sealed. Buy a key at the van.";
      }
    }
    this.prompt.setText(line);
  }

  private refreshMap(): void {
    this.mapGraphic.clear();
    this.mapGraphic.setVisible(this.mapOpen);
    this.mapLabel.setVisible(true);
    if (!this.mapOpen) return;

    const startX = this.scale.width - 198;
    const startY = 44;
    const roomW = 54;
    const roomH = 42;
    this.mapGraphic.fillStyle(0x11131b, 0.94);
    this.mapGraphic.fillRoundedRect(startX - 14, startY - 14, 190, 124, 8);
    this.mapGraphic.lineStyle(1, 0x9f8968, 0.7);
    for (let index = 0; index < ROOMS.length; index += 1) {
      const room = ROOMS[index];
      const x = startX + room.column * (roomW + 3);
      const y = startY + room.row * (roomH + 3);
      const explored = this.exploredRooms.has(index);
      this.mapGraphic.fillStyle(explored ? 0x6b5945 : 0x272730, 1);
      this.mapGraphic.fillRect(x, y, roomW, roomH);
      this.mapGraphic.strokeRect(x, y, roomW, roomH);
      this.mapGraphic.fillStyle(explored ? 0xe3c48e : 0x67616a, 1);
      this.mapGraphic.fillCircle(x + roomW / 2, y + roomH / 2, explored ? 3 : 2);
    }
    this.mapGraphic.fillStyle(0xc39a5d, 1);
    this.mapGraphic.fillCircle(startX + 81, startY + 100, 4);
    this.mapGraphic.fillStyle(this.gateUnlocked ? 0x6d9d70 : 0xa44646, 1);
    this.mapGraphic.fillRect(startX + 118, startY + 17, 4, 11);
  }

  private updateHud(): void {
    const seconds = Math.ceil(this.remainingMs / 1000);
    const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
    const remainder = (seconds % 60).toString().padStart(2, "0");
    const relics = this.loot.filter((item) => item.kind === "relic" && item.state === "secured").length;
    const carriedName = this.carried ? this.carried.name : "Nothing";
    const staminaBlocks = Math.round(this.stamina / 10);
    const bar = "█".repeat(staminaBlocks) + "░".repeat(10 - staminaBlocks);
    this.hud.setText(
      "THE MANSION  ·  " + minutes + ":" + remainder +
      "\nMONEY  $" + this.money + "     RELICS  " + relics + "/" + BALANCE.round.relicsToSecure +
      "\nCARRYING  " + carriedName +
      "\nSTAMINA  " + bar + "   " + this.lastMode.toUpperCase()
    );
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
    this.player.setVelocity(0, 0);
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
    this.add.text(centerX, centerY - 48, title, {
      fontFamily: "Georgia, serif",
      fontSize: "28px",
      color: won ? "#e8d6ad" : "#c98a82",
      align: "center"
    }).setOrigin(0.5).setScrollFactor(0).setDepth(601);
    this.add.text(centerX, centerY + 4, subtitle, {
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

    this.add.text(centerX, centerY + 68, "RESTART  [R]", {
      fontFamily: "Arial, sans-serif",
      fontSize: "13px",
      color: "#fff1d9",
      letterSpacing: 2
    })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(603)
      .setInteractive({ useHandCursor: true })
      .on("pointerdown", () => this.restartRun());
  }

  private handleSceneKeydown(event: KeyboardEvent): void {
    if (!this.ended || event.code !== "KeyR") return;
    event.preventDefault();
    this.restartRun();
  }

  private restartRun(): void {
    if (!this.ended) return;
    this.scene.restart();
  }

  private handleSceneShutdown(): void {
    this.input.keyboard?.off("keydown", this.handleSceneKeydown, this);
    this.fogImage.destroy();
    if (this.textures.exists(FOG_TEXTURE_KEY)) {
      this.textures.remove(FOG_TEXTURE_KEY);
    }
  }
}
