import Phaser from "phaser";
import { withReadableTextPadding } from "../ui/textStyle.js";

export class MenuScene extends Phaser.Scene {
  constructor() {
    super("MenuScene");
  }

  private addReadableText(
    x: number,
    y: number,
    text: string,
    style: Phaser.Types.GameObjects.Text.TextStyle
  ): Phaser.GameObjects.Text {
    return this.add.text(x, y, text, withReadableTextPadding(style));
  }

  create(): void {
    const width = this.scale.width;
    const height = this.scale.height;
    const centerX = width / 2;

    const backdrop = this.add.graphics();
    backdrop.fillGradientStyle(0x171820, 0x171820, 0x28202a, 0x101116, 1);
    backdrop.fillRect(0, 0, width, height);

    const moon = this.add.circle(centerX, height * 0.27, 74, 0xb9a98e, 0.1);
    moon.setStrokeStyle(2, 0xcab998, 0.28);

    const silhouette = this.add.graphics();
    silhouette.fillStyle(0x090a0f, 0.88);
    silhouette.fillTriangle(centerX - 290, height * 0.58, centerX - 220, height * 0.27, centerX - 140, height * 0.58);
    silhouette.fillTriangle(centerX - 100, height * 0.58, centerX, height * 0.19, centerX + 100, height * 0.58);
    silhouette.fillTriangle(centerX + 140, height * 0.58, centerX + 220, height * 0.27, centerX + 290, height * 0.58);
    silhouette.fillRect(centerX - 290, height * 0.46, 580, height * 0.3);
    silhouette.fillStyle(0x9b7751, 0.7);
    silhouette.fillRect(centerX - 21, height * 0.48, 42, 110);
    silhouette.fillStyle(0xc9a76b, 0.55);
    silhouette.fillCircle(centerX, height * 0.56, 4);

    this.addReadableText(centerX, height * 0.1, "THE", {
      fontFamily: "Georgia, serif",
      fontSize: "16px",
      color: "#bda987",
      letterSpacing: 12
    }).setOrigin(0.5);

    this.addReadableText(centerX, height * 0.4, "MANSION", {
      fontFamily: "Georgia, serif",
      fontSize: width < 700 ? "48px" : "68px",
      color: "#eee2cd",
      letterSpacing: 8,
      shadow: { offsetX: 0, offsetY: 3, color: "#000000", blur: 12, fill: true }
    }).setOrigin(0.5);

    this.addReadableText(centerX, height * 0.49, "SOME THINGS SHOULD STAY BURIED", {
      fontFamily: "Arial, sans-serif",
      fontSize: "11px",
      color: "#b5a58e",
      letterSpacing: 3
    }).setOrigin(0.5);

    const button = this.add.rectangle(centerX, height * 0.72, 250, 58, 0x8c704d, 0.95)
      .setStrokeStyle(1, 0xd4bd94)
      .setInteractive({ useHandCursor: true });
    const buttonLabel = this.addReadableText(centerX, height * 0.72, "ENTER THE MANSION", {
      fontFamily: "Arial, sans-serif",
      fontSize: "14px",
      color: "#fff4df",
      letterSpacing: 2,
      fontStyle: "bold"
    }).setOrigin(0.5);

    button.on("pointerover", () => button.setFillStyle(0xa4865e, 1));
    button.on("pointerout", () => button.setFillStyle(0x8c704d, 0.95));
    button.on("pointerdown", () => this.startRun());
    buttonLabel.setInteractive({ useHandCursor: true }).on("pointerdown", () => this.startRun());

    this.addReadableText(centerX, height * 0.84, "SOLO EXPLORER TRAINING RUN  •  12 ROOMS  •  MORE THREATS TO COME", {
      fontFamily: "Arial, sans-serif",
      fontSize: width < 700 ? "9px" : "10px",
      color: "#82796f",
      letterSpacing: 1
    }).setOrigin(0.5);

    this.input.keyboard?.once("keydown-SPACE", () => this.startRun());
    this.input.keyboard?.once("keydown-ENTER", () => this.startRun());
    this.scale.on("resize", () => this.scene.restart());
  }

  private startRun(): void {
    this.scene.start("ExploreScene");
  }
}
