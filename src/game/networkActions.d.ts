export function getPressedNetworkActions(
  current?: Record<string, boolean>,
  previous?: Record<string, boolean>
): {
  interact: boolean;
  drop: boolean;
  buy: boolean;
  entityPulse: boolean;
  medkit: boolean;
  buyBandage: boolean;
  buyMedkit: boolean;
  summonWisp: boolean;
  hauntFurniture: boolean;
  buyLingeringEcho: boolean;
  buyWispHaste: boolean;
  buyHauntReach: boolean;
  buyInfluenceFlow: boolean;
  buyDeeperReserves: boolean;
  barricade: boolean;
  rearrangeRooms: boolean;
};
