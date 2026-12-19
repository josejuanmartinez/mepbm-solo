import type { Point } from '../../engine/hex';

export const REPLAY_HEX_MS = 780;

/** Round the middle of a turn while leaving the hex crossings straight. */
export function routePoint(points: Point[], step: number): Point {
  const corner = Math.round(step);
  const a = points[corner - 1], b = points[corner]!, c = points[corner + 1];
  const d = step - corner;
  const radius = 0.24;
  if (a && c && Math.abs(d) < radius) {
    const t = (d + radius) / (2 * radius);
    const u = radius * (1 - t) ** 2, v = radius * t ** 2;
    return {
      x: b.x + (a.x - b.x) * u + (c.x - b.x) * v,
      y: b.y + (a.y - b.y) * u + (c.y - b.y) * v,
    };
  }
  const next = (d < 0 ? a : c) ?? b;
  return { x: b.x + (next.x - b.x) * Math.abs(d), y: b.y + (next.y - b.y) * Math.abs(d) };
}
