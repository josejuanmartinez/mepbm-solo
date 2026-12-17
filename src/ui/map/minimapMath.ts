/** Pure minimap transforms: whole-map world bounds <-> minimap pixels. */
import type { Point } from '../../engine/hex';
import { screenToWorld, type Bounds, type Camera, type Viewport } from './camera';

export interface MinimapTransform {
  /** Minimap px per world unit. */
  scale: number;
  /** Minimap px offset of world (minX, minY) (letterboxing). */
  offX: number;
  offY: number;
  bounds: Bounds;
}

/** Fit the map bounds into a w x h minimap, preserving aspect ratio, centred. */
export function minimapTransform(b: Bounds, w: number, h: number, padding = 2): MinimapTransform {
  const bw = b.maxX - b.minX;
  const bh = b.maxY - b.minY;
  const scale = Math.min((w - 2 * padding) / bw, (h - 2 * padding) / bh);
  return { scale, offX: (w - bw * scale) / 2, offY: (h - bh * scale) / 2, bounds: b };
}

export function worldToMinimap(t: MinimapTransform, p: Point): Point {
  return { x: t.offX + (p.x - t.bounds.minX) * t.scale, y: t.offY + (p.y - t.bounds.minY) * t.scale };
}

export function minimapToWorld(t: MinimapTransform, p: Point): Point {
  return { x: (p.x - t.offX) / t.scale + t.bounds.minX, y: (p.y - t.offY) / t.scale + t.bounds.minY };
}

/** The main viewport as a rectangle in minimap px. */
export function viewportRectOnMinimap(
  t: MinimapTransform,
  cam: Camera,
  vp: Viewport,
): { x: number; y: number; w: number; h: number } {
  const tl = worldToMinimap(t, screenToWorld(cam, vp, { x: 0, y: 0 }));
  const br = worldToMinimap(t, screenToWorld(cam, vp, { x: vp.width, y: vp.height }));
  return { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y };
}
