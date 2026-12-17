/** Pure hit-testing: screen pixel -> hex id (or null when off-map). */
import { hexId, inBounds, pixelToHex, type Point } from '../../engine/hex';
import type { HexId } from '../../engine/types';
import { HEX_SIZE, screenToWorld, type Camera, type Viewport } from './camera';

/** Hex under a world point, or null when outside the width x height map. */
export function hexAtWorld(p: Point, mapWidth: number, mapHeight: number): HexId | null {
  const o = pixelToHex(p, HEX_SIZE);
  return inBounds(o, mapWidth, mapHeight) ? hexId(o.col, o.row) : null;
}

/** Hex under a screen (CSS px) point, or null when outside the map. */
export function pickHex(cam: Camera, vp: Viewport, screen: Point, mapWidth: number, mapHeight: number): HexId | null {
  return hexAtWorld(screenToWorld(cam, vp, screen), mapWidth, mapHeight);
}
