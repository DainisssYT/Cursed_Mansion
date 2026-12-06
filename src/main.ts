import Phaser from "phaser";
import { MenuScene } from "./client/scenes/MenuScene";
import { ExploreScene } from "./client/scenes/ExploreScene";

// Ctrl/Meta + game keys (for example Ctrl+S, Ctrl+W, or Ctrl+D) can trigger
// browser save, close-tab, and bookmark commands while sprinting/moving.
// Cancel only combinations that use a key bound by the game; Phaser still
// receives the key event and can process the gameplay input.
const gameplayKeys = new Set([
  "w", "a", "s", "d",
  "arrowup", "arrowdown", "arrowleft", "arrowright",
  "shift", "e", "f", "m", "b", "r"
]);

window.addEventListener("keydown", (event: KeyboardEvent) => {
  if (!(event.ctrlKey || event.metaKey)) return;
  if (!gameplayKeys.has(event.key.toLowerCase())) return;
  event.preventDefault();
}, { capture: true });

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
