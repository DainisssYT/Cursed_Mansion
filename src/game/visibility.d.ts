export interface WallBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface LightPoint {
  x: number;
  y: number;
}

export function castRayToWall(
  originX: number,
  originY: number,
  directionX: number,
  directionY: number,
  wall: WallBounds,
  maxDistance: number
): number;

export function buildVisibilityPolygon(
  originX: number,
  originY: number,
  maxDistance: number,
  startAngle: number,
  angleRange: number,
  rayCount: number,
  walls: WallBounds[]
): LightPoint[];

export function isPointBlockedByWalls(
  originX: number,
  originY: number,
  targetX: number,
  targetY: number,
  walls: WallBounds[]
): boolean;
