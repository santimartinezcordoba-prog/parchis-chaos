import { ROUTES, tileAt, type BoardColor } from '../core/board';
import { worldPoint } from './board-print';

export const TILE_HEIGHT = 0.29;
export const GOAL_HEIGHT = 0.373;
export const HOME_FLOOR = 0.254;
export const HOME_SLOTS = [
  { x: -0.41, z: 0.45 },
  { x: 0.41, z: 0.45 },
  { x: -0.41, z: 1.28 },
  { x: 0.41, z: 1.28 },
] as const;

export function homeLayout(color: BoardColor) {
  const corner = worldPoint(tileAt(ROUTES[color].start));
  const x = Math.sign(corner.x) * 10.55;
  const z = Math.sign(corner.z) * 10.55;
  return { x, z, angle: Math.atan2(-x, -z) };
}
