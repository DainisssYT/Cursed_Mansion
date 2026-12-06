export interface HauntedFurnitureLane {
  x: number;
  y: number;
  dx: number;
  dy: number;
  length: number;
  width: number;
}

export function getHauntedFurnitureLane(
  furniture: { x: number; y: number } | null | undefined,
  noise: { x: number; y: number } | null | undefined,
  length: number,
  width: number
): HauntedFurnitureLane | null;

export function isWithinHauntedFurnitureSweep(
  point: { x: number; y: number },
  lane: HauntedFurnitureLane,
  previousDistance: number,
  currentDistance: number,
  tolerance?: number
): boolean;
