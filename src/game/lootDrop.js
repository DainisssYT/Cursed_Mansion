// World position where a carried object is released. The sprite may be
// drawn a little lower than this point so it appears beside the Explorer's feet.
export function getDropPosition(playerX, playerY) {
  return {
    x: Number.isFinite(playerX) ? playerX : 0,
    y: Number.isFinite(playerY) ? playerY : 0
  };
}
