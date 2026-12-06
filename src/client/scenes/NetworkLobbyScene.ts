import Phaser from "phaser";
import { PeerRoom } from "../../net/peerRoom.js";
import { withReadableTextPadding } from "../ui/textStyle.js";

interface LobbySceneData {
  mode?: "host" | "join" | "join-entity";
}

export class NetworkLobbyScene extends Phaser.Scene {
  private mode: "host" | "join" | "join-entity" = "host";
  private roomCode = "";
  private codeText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  private networkRoom: PeerRoom | null = null;
  private joining = false;
  private launching = false;
  private pendingStart = false;
  private lobbyClosed = false;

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
    this.mode = data.mode === "join" || data.mode === "join-entity" ? data.mode : "host";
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

    this.addReadableText(centerX, this.scale.height * 0.68,
      "Peer-to-peer room · One host · Up to three Explorers", {
        fontFamily: "Arial, sans-serif",
        fontSize: "11px",
        color: "#82796f",
        letterSpacing: 1
      }).setOrigin(0.5);

    this.addActionButton(centerX, this.scale.height * 0.82, "BACK TO MENU", () => this.backToMenu());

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

  private addActionButton(x: number, y: number, label: string, action: () => void): void {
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
  }

  private async createRoom(): Promise<void> {
    try {
      const room = await PeerRoom.createHost({
        role: "explorer",
        displayName: "Host Explorer",
        callbacks: {
          onPlayerJoined: (player) => {
            this.pendingStart = true;
            if (this.statusText?.active) {
              const joinedRole = player.role === "entity" ? "The Entity" : player.displayName;
              this.statusText.setText(joinedRole + " joined. Starting the expedition...");
            }
            this.startOnlineGame();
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
      this.roomCode = room.roomCode;
      this.codeText.setText(this.roomCode.split("").join(" "));
      this.statusText.setText("Share this code with another Explorer. The run starts when they join.");
      if (this.pendingStart) this.startOnlineGame();
    } catch (error) {
      this.statusText.setText("Could not create a room: " + this.errorMessage(error));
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
        role: this.mode === "join-entity" ? "entity" : "explorer",
        displayName: this.mode === "join-entity" ? "The Entity" : "Guest Explorer",
        callbacks: {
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
      this.startOnlineGame();
    } catch (error) {
      this.joining = false;
      this.statusText.setText(this.errorMessage(error) + "  ·  Check the code and try again.");
    }
  }

  private startOnlineGame(): void {
    if (this.launching || !this.networkRoom) return;
    this.launching = true;
    const sceneName = this.mode === "join-entity" ? "EntityScene" : "ExploreScene";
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
    if (!this.launching) this.networkRoom?.close();
  }
}
