import Phaser from "phaser";
import { PeerRoom } from "../../net/peerRoom.js";
import { withReadableTextPadding } from "../ui/textStyle.js";

interface LobbySceneData {
  mode?: "host" | "join";
}

export class NetworkLobbyScene extends Phaser.Scene {
  private mode: "host" | "join" = "host";
  private roomCode = "";
  private codeText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  private seedText?: Phaser.GameObjects.Text;
  private worldSeed = Math.floor(Math.random() * 0xffffffff) >>> 0;
  private seedDigits = String(this.worldSeed);
  private seedEditing = false;
  private networkRoom: PeerRoom | null = null;
  private joining = false;
  private launching = false;
  private lobbyClosed = false;
  private ready = false;
  private readyButtonText?: Phaser.GameObjects.Text;
  private hostRosterObjects: Phaser.GameObjects.GameObject[] = [];

  constructor() {
    super("NetworkLobbyScene");
  }

  private addReadableText(
    x: number,
    y: number,
    text: string,
    style: Phaser.Types.GameObjects.Text.TextStyle
  ): Phaser.GameObjects.Text {
    return this.add.text(x, y, text, withReadableTextPadding(style));
  }

  create(data: LobbySceneData = {}): void {
    this.mode = data.mode === "join" ? "join" : "host";
    if (this.mode === "host") {
      // Phaser reuses scene instances between visits; choose a fresh default
      // seed for every new lobby unless the host edits it below.
      this.worldSeed = Math.floor(Math.random() * 0x1_0000_0000) >>> 0;
      this.seedDigits = String(this.worldSeed);
      this.seedEditing = false;
    }
    this.lobbyClosed = false;
    const centerX = this.scale.width / 2;
    const centerY = this.scale.height / 2;

    this.add.rectangle(centerX, centerY, this.scale.width, this.scale.height, 0x11131b);
    this.addReadableText(centerX, this.scale.height * 0.18, "ONLINE EXPEDITION", {
      fontFamily: "Georgia, serif",
      fontSize: "30px",
      color: "#eee2cd",
      letterSpacing: 4
    }).setOrigin(0.5);

    this.codeText = this.addReadableText(centerX, this.scale.height * 0.42, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "38px",
      color: "#f0d7a9",
      letterSpacing: 12,
      fontStyle: "bold"
    }).setOrigin(0.5);

    this.statusText = this.addReadableText(centerX, this.scale.height * 0.57, "", {
      fontFamily: "Arial, sans-serif",
      fontSize: "15px",
      color: "#d0c3ad",
      align: "center",
      wordWrap: { width: Math.min(this.scale.width - 48, 620) }
    }).setOrigin(0.5);

    if (this.mode === "host") {
      this.seedText = this.addReadableText(centerX, this.scale.height * 0.50, "", {
        fontFamily: "Arial, sans-serif",
        fontSize: "13px",
        color: "#e5c992",
        letterSpacing: 1
      }).setOrigin(0.5);
      this.updateHostSeedText();
      this.input.keyboard?.on("keydown", this.handleHostSeedKeydown, this);
    }

    this.addActionButton(centerX, this.scale.height * 0.92, "BACK TO MENU", () => this.backToMenu());

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.handleShutdown, this);

    if (this.mode === "host") {
      this.codeText.setText("----");
      this.statusText.setText("Creating a room...");
      void this.createRoom();
    } else {
      this.roomCode = "";
      this.updateJoinCodeDisplay();
      this.statusText.setText(
        this.mode === "join-entity"
          ? "Join as the Entity. Type the four-letter room code, then press ENTER."
          : "Join as an Explorer. Type the four-letter room code, then press ENTER."
      );
      this.input.keyboard?.on("keydown", this.handleJoinKeydown, this);
    }
  }

  private addActionButton(x: number, y: number, label: string, action: () => void): Phaser.GameObjects.Text {
    const button = this.add.rectangle(x, y, 220, 42, 0x745a3e)
      .setStrokeStyle(1, 0xcbb48b)
      .setInteractive({ useHandCursor: true });
    const text = this.addReadableText(x, y, label, {
      fontFamily: "Arial, sans-serif",
      fontSize: "12px",
      color: "#fff1d9",
      letterSpacing: 2,
      fontStyle: "bold"
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });

    button.on("pointerover", () => button.setFillStyle(0x93724d));
    button.on("pointerout", () => button.setFillStyle(0x745a3e));
    button.on("pointerdown", action);
    text.on("pointerdown", action);
    return text;
  }

  private async createRoom(): Promise<void> {
    try {
      const room = await PeerRoom.createHost({
        role: "explorer",
        displayName: "Host Explorer",
        worldSeed: this.worldSeed,
        callbacks: {
          onPlayersChanged: (players) => this.updateHostLobbyStatus(players),
          onError: (error) => {
            if (this.statusText?.active) this.statusText.setText("Connection error: " + error.message);
          }
        }
      });

      if (this.lobbyClosed) {
        room.close();
        return;
      }
      // The host may have edited the seed while PeerJS was connecting.
      room.worldSeed = this.worldSeed;
      this.networkRoom = room;
      this.roomCode = room.roomCode;
      this.codeText.setText(this.roomCode.split("").join(" "));
      this.addActionButton(
        this.scale.width / 2,
        this.scale.height * 0.84,
        "START EXPEDITION",
        () => this.requestHostStart()
      );
      this.updateHostLobbyStatus(room.getPlayers());
    } catch (error) {
      this.statusText.setText("Could not create a room: " + this.errorMessage(error));
    }
  }

  private updateHostSeedText(): void {
    if (!this.seedText?.active) return;
    this.seedText.setText(this.seedEditing
      ? "MAP SEED  ·  " + this.seedDigits + "_  ·  ENTER TO SAVE"
      : "MAP SEED  ·  " + this.worldSeed + "  ·  PRESS S TO EDIT");
  }

  private handleHostSeedKeydown(event: KeyboardEvent): void {
    if (this.mode !== "host" || this.launching) return;
    if (!this.seedEditing) {
      if (event.code !== "KeyS") return;
      event.preventDefault();
      this.seedEditing = true;
      this.seedDigits = String(this.worldSeed);
      this.statusText.setText("Type a number for this floor. Press ENTER to save.");
      this.updateHostSeedText();
      return;
    }

    if (event.code === "Enter") {
      event.preventDefault();
      const parsed = Number(this.seedDigits);
      if (Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 0xffffffff) {
        this.worldSeed = parsed >>> 0;
        if (this.networkRoom) this.networkRoom.worldSeed = this.worldSeed;
        this.seedEditing = false;
        this.updateHostSeedText();
        this.statusText.setText("Seed saved. Share the room code when ready.");
      } else {
        this.statusText.setText("Use a whole number from 0 to 4294967295.");
      }
      return;
    }

    if (event.code === "Escape") {
      event.preventDefault();
      this.seedEditing = false;
      this.seedDigits = String(this.worldSeed);
      this.updateHostSeedText();
      this.statusText.setText("Seed edit cancelled.");
      return;
    }

    if (event.code === "Backspace") {
      event.preventDefault();
      this.seedDigits = this.seedDigits.slice(0, -1);
      this.updateHostSeedText();
      return;
    }

    if (/^\\d$/.test(event.key) && this.seedDigits.length < 10) {
      event.preventDefault();
      this.seedDigits = (this.seedDigits === "0" ? "" : this.seedDigits) + event.key;
      const parsed = Number(this.seedDigits);
      if (parsed <= 0xffffffff) this.worldSeed = parsed >>> 0;
      this.updateHostSeedText();
    }
  }

  private handleJoinKeydown(event: KeyboardEvent): void {
    if (this.mode !== "join" || this.joining || this.launching) return;
    if (event.code === "Backspace") {
      event.preventDefault();
      this.roomCode = this.roomCode.slice(0, -1);
      this.updateJoinCodeDisplay();
      return;
    }
    if (event.code === "Enter") {
      event.preventDefault();
      if (this.roomCode.length === 4) void this.joinRoom();
      return;
    }

    const letter = event.key.toUpperCase();
    if (!/^[A-Z]$/.test(letter) || letter === "I" || letter === "O") return;
    if (this.roomCode.length >= 4) return;
    this.roomCode += letter;
    this.updateJoinCodeDisplay();
  }

  private updateJoinCodeDisplay(): void {
    const slots = this.roomCode.padEnd(4, "_").split("").join(" ");
    this.codeText.setText(slots);
  }

  private async joinRoom(): Promise<void> {
    if (this.joining || this.roomCode.length !== 4) return;
    this.joining = true;
    this.statusText.setText("Connecting to " + this.roomCode + "...");
    try {
      const room = await PeerRoom.join({
        roomCode: this.roomCode,
        displayName: "Guest Explorer",
        callbacks: {
          onStart: () => this.startOnlineGame(),
          onRoleChanged: (role) => {
            if (this.statusText?.active) {
              this.statusText.setText(
                "The host assigned you as " + role.toUpperCase() +
                (this.ready ? ". You are READY; waiting for the host to start." : ". Press READY when you are ready.")
              );
            }
          },
          onError: (error) => {
            if (this.statusText?.active) this.statusText.setText("Connection error: " + error.message);
          }
        }
      });
      if (this.lobbyClosed) {
        room.close();
        return;
      }
      this.networkRoom = room;
      this.ready = false;
      this.readyButtonText = this.addActionButton(
        this.scale.width / 2,
        this.scale.height * 0.80,
        "READY",
        () => this.toggleReady()
      );
      this.statusText.setText("Connected. Waiting for the host to assign your role; you can press READY meanwhile.");
    } catch (error) {
      this.joining = false;
      this.statusText.setText(this.errorMessage(error) + "  ·  Check the code and try again.");
    }
  }

  private updateHostLobbyStatus(players: Array<{ id: string; role: string; displayName: string; ready?: boolean }>): void {
    if (!this.statusText?.active || !this.networkRoom || this.mode !== "host") return;
    const guests = players.filter((player) => player.id !== this.networkRoom!.localPlayer.id);
    const readyCount = guests.filter((player) => player.ready === true).length;
    const entity = guests.find((player) => player.role === "entity");

    this.statusText.setText(guests.length === 0
      ? "Room created. Share the code with your players."
      : readyCount + "/" + guests.length + " players ready · " +
        (entity ? entity.displayName + " is the Entity." : "No Entity selected.") +
        "\nChoose which connected player will control the Entity.");

    for (const object of this.hostRosterObjects) object.destroy();
    this.hostRosterObjects = [];
    guests.forEach((player, index) => {
      const x = this.scale.width / 2;
      const y = this.scale.height * 0.63 + index * 36;
      const isEntity = player.role === "entity";
      const label = (isEntity ? "ENTITY ✓  ·  " : "MAKE ENTITY  ·  ") +
        player.displayName + (player.ready ? "  ·  READY" : "  ·  NOT READY");
      const button = this.add.rectangle(x, y, 300, 30, isEntity ? 0x76513f : 0x514b55)
        .setStrokeStyle(1, isEntity ? 0xe0b77d : 0x9b8c81)
        .setInteractive({ useHandCursor: true });
      const text = this.addReadableText(x, y, label, {
        fontFamily: "Arial, sans-serif",
        fontSize: "10px",
        color: "#fff1d9",
        letterSpacing: 1
      }).setOrigin(0.5).setInteractive({ useHandCursor: true });
      const assign = () => this.assignEntity(player.id);
      button.on("pointerdown", assign);
      text.on("pointerdown", assign);
      this.hostRosterObjects.push(button, text);
    });
  }

  private assignEntity(playerId: string): void {
    if (this.mode !== "host" || !this.networkRoom || this.launching) return;
    if (!this.networkRoom.assignEntity(playerId)) {
      this.statusText.setText("Could not assign that player as the Entity.");
    }
  }

  private requestHostStart(): void {
    if (this.mode !== "host" || this.launching || !this.networkRoom) return;
    const guests = this.networkRoom.getPlayers().filter(
      (player) => player.id !== this.networkRoom!.localPlayer.id
    );
    if (guests.length === 0) {
      this.statusText.setText("At least one other player must join to control the Entity.");
      return;
    }
    const notReady = guests.filter((player) => player.ready !== true);
    if (notReady.length > 0) {
      this.statusText.setText("Waiting for " + notReady.map((player) => player.displayName).join(", ") + " to press READY.");
      return;
    }
    const selectedEntity = guests.find((player) => player.role === "entity");
    if (!selectedEntity) {
      const confirmed = typeof window !== "undefined" && window.confirm(
        "You have not assigned an Entity. Are you sure you want to start with a randomly selected player controlling the Entity?"
      );
      if (!confirmed) return;
      const randomPlayer = guests[Math.floor(Math.random() * guests.length)];
      if (!this.networkRoom.assignEntity(randomPlayer.id)) {
        this.statusText.setText("Could not assign a random player as the Entity.");
        return;
      }
    }
    if (!this.networkRoom.startGame()) {
      this.statusText.setText("Could not start the expedition. Check the room connection.");
      return;
    }
    this.startOnlineGame();
  }

  private toggleReady(): void {
    if (this.mode === "host" || !this.networkRoom || this.launching) return;
    const nextReady = !this.ready;
    if (!this.networkRoom.sendReady(nextReady)) {
      this.statusText.setText("Could not send your Ready status. Check the connection.");
      return;
    }
    this.ready = nextReady;
    this.readyButtonText?.setText(this.ready ? "CANCEL READY" : "READY");
    this.statusText.setText(this.ready
      ? "You are READY. Waiting for the host to start the expedition."
      : "You are not ready. Press READY when you are.");
  }

  private startOnlineGame(): void {
    if (this.launching || !this.networkRoom) return;
    this.launching = true;
    const sceneName = this.networkRoom.localPlayer.role === "entity" ? "EntityScene" : "ExploreScene";
    this.scene.start(sceneName, {
      networkRoom: this.networkRoom,
      networkMode: this.mode === "host" ? "host" : "client"
    });
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : "Unexpected networking error.";
  }

  private backToMenu(): void {
    this.lobbyClosed = true;
    this.networkRoom?.close();
    this.scene.start("MenuScene");
  }

  private handleShutdown(): void {
    this.lobbyClosed = true;
    this.input.keyboard?.off("keydown", this.handleJoinKeydown, this);
    this.input.keyboard?.off("keydown", this.handleHostSeedKeydown, this);
    for (const object of this.hostRosterObjects) object.destroy();
    this.hostRosterObjects = [];
    if (!this.launching) this.networkRoom?.close();
  }
}
