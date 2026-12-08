const ACTION_KEYS = Object.freeze([
  "interact", "drop", "buy", "entityPulse", "summonWisp", "hauntFurniture", "buyLingeringEcho", "buyWispHaste", "buyHauntReach", "buyInfluenceFlow", "buyDeeperReserves", "barricade", "rearrangeRooms", "medkit", "buyBandage", "buyMedkit"
]);

// Return only rising-edge action presses. Network input arrives every frame,
// so holding a key must not repeat a pickup, drop, deposit, or purchase.
export function getPressedNetworkActions(current = {}, previous = {}) {
  return Object.fromEntries(
    ACTION_KEYS.map((key) => [key, current[key] === true && previous[key] !== true])
  );
}
