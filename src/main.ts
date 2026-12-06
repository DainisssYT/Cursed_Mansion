import Phaser from "phaser";
import { MenuScene } from "./client/scenes/MenuScene";
import { ExploreScene } from "./client/scenes/ExploreScene";
import { NetworkLobbyScene } from "./client/scenes/NetworkLobbyScene";
import { EntityScene } from "./client/scenes/EntityScene";

// Some browser-level shortcuts overlap with the game's WASD controls
// (Ctrl+W closes a tab, Ctrl+D bookmarks, Ctrl+S saves, Ctrl+R reloads).
// Sprint uses C instead of Ctrl so players never need a browser modifier
// while moving. Also cancel modifier shortcuts on game-bound physical keys
// whenever the browser exposes a cancelable key event. Do not stop propagation:
// Phaser must still receive the movement key.
const gameKeyCodes = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD",
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  "ShiftLeft", "ShiftRight",
  "KeyE", "KeyF", "KeyM", "KeyB", "KeyR", "KeyC", "KeyG"
]);

const preventBrowserGameShortcuts = (event: KeyboardEvent): void => {
  if (!(event.ctrlKey || event.metaKey)) return;
  if (!gameKeyCodes.has(event.code)) return;
  if (event.cancelable) event.preventDefault();
};

window.addEventListener("keydown", preventBrowserGameShortcuts, {
  capture: true,
  passive: false
});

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
  scene: [MenuScene, NetworkLobbyScene, ExploreScene, EntityScene]
});

window.addEventListener("load", () => {
  const loading = document.getElementById("loading");
  if (loading) loading.style.display = "none";
});

window.addEventListener("beforeunload", () => game.destroy(true));
