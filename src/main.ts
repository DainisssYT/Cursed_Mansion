import Phaser from "phaser";
import { MenuScene } from "./client/scenes/MenuScene";
import { ExploreScene } from "./client/scenes/ExploreScene";

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: "game",
  backgroundColor: "#101116",
  width: 1280,
  height: 720,
  pixelArt: true,
  roundPixels: true,
  scale: {
    mode: Phaser.Scale.RESIZE,
    autoCenter: Phaser.Scale.CENTER_BOTH
  },
  physics: {
    default: "arcade",
    arcade: {
      debug: false,
      gravity: { x: 0, y: 0 }
    }
  },
  input: {
    keyboard: true,
    mouse: true,
    touch: true
  },
  scene: [MenuScene, ExploreScene]
});

window.addEventListener("load", () => {
  const loading = document.getElementById("loading");
  if (loading) loading.style.display = "none";
});

window.addEventListener("beforeunload", () => game.destroy(true));
