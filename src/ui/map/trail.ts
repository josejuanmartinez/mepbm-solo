/**
 * The trail of an ordered move: prints pressed along the route (boots, a marching column, a ship's wake),
 * and a pennant planted at the far end. All in screen pixels; `z` is the hex size there.
 */
import type { Point } from '../../engine/hex';
import { routePoint } from './route';
import { shade } from './sprites';

export type Mover = 'character' | 'army';
export interface TrailStyle {
  mover: Mover;
  color: string;
  /** The chosen character's trail burns gold; the others keep the nation's colour. */
  strong?: boolean;
  /** Is the ground at this step (hexes along the route) water? */
  water(step: number): boolean;
  /** Overrides the colour at a step (drag preview: forced march, out of reach). */
  tint?(step: number): string | undefined;
}
interface Print { x: number; y: number; dx: number; dy: number; t: number; side: number }

/** Nudge routes that leave the same hex apart, so none hides another. */
export function trailShift(index: number): Point {
  if (!index) return { x: 0, y: 0 };
  const a = index * 2.4, r = Math.min(.3, .13 + index * .025);
  return { x: Math.cos(a) * r, y: Math.sin(a) * r * .8 };
}

/** Evenly spaced steps, left and right of the route. */
export function printsAlong(points: Point[], gap: number): Print[] {
  const end = points.length - 1, n = Math.floor((end - .3) / gap), out: Print[] = [];
  for (let i = 1; i <= n; i++) {
    const t = .15 + i * gap, a = routePoint(points, Math.max(0, t - .06)), b = routePoint(points, Math.min(end, t + .06)), p = routePoint(points, t);
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    out.push({ x: p.x, y: p.y, dx: (b.x - a.x) / len, dy: (b.y - a.y) / len, t, side: i % 2 ? 1 : -1 });
  }
  return out;
}
export const PRINT_GAP = 1 / 5;

/** One print: sole and heel on land, a curl of foam on water. */
export function drawPrint(ctx: CanvasRenderingContext2D, p: Print, z: number, mover: Mover, water: boolean, fill: string, edge: string | null, grow = 1): void {
  const u = Math.max(1, z * .036) * grow;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(Math.atan2(p.dy, p.dx));
  const bar = (x: number, y: number, w: number, h: number) => {
    if (edge) { ctx.fillStyle = edge; ctx.fillRect(x - u * .6, y - u * .6, w + u * 1.2, h + u * 1.2); }
    ctx.fillStyle = fill; ctx.fillRect(x, y, w, h);
  };
  if (water) for (const s of [-1, 1]) { ctx.save(); ctx.rotate(s * .42); bar(-u * 4, s * u * 3 - u * .5, u * 5, u); ctx.restore(); }
  else for (const lane of mover === 'army' ? [-1, 1] : [0]) {
    // A company marches two abreast, out of step.
    const y = lane * u * 3.6 + p.side * u * (lane ? 1 : 2.3), x = lane * p.side * u * 1.4;
    bar(x - u * .4, y - u, u * 3, u * 2); bar(x - u * 2.6, y - u * .8, u * 1.4, u * 1.6);
  }
  ctx.restore();
}

/** The still trail, drawn beneath settlements and standards. */
export function drawTrail(ctx: CanvasRenderingContext2D, points: Point[], z: number, s: TrailStyle): void {
  const end = points.length - 1;
  if (end < 1) return;
  const light = s.strong ? '#ffdf7a' : shade(s.color, .55);
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  // Trodden ground (or a paler lane of water) with the nation's colour along it.
  const lane = (width: number, color: (step: number) => string, alpha: number) => {
    ctx.lineWidth = width; ctx.globalAlpha = alpha;
    for (let i = 0; i < end; i++) for (const half of [0, .5]) {
      ctx.beginPath();
      for (let k = 0; k <= 6; k++) { const p = routePoint(points, i + half + k / 12); if (k) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }
      ctx.strokeStyle = color(i + half + .25); ctx.stroke();
    }
  };
  const wide = z * (s.mover === 'army' ? .42 : .3);
  lane(wide, (t) => s.tint?.(t) ?? (s.water(t) ? '#2f7f9a' : s.strong ? '#a8661f' : '#2a170c'), s.strong ? .6 : .2);
  if (s.strong) lane(wide * .5, (t) => s.tint?.(t) ?? '#ffcf5c', .3);
  ctx.globalAlpha = 1;
  for (const p of printsAlong(points, PRINT_GAP)) drawPrint(ctx, p, z, s.mover, s.water(p.t), s.tint?.(p.t) ? '#fff4cf' : s.water(p.t) ? '#dcf8ff' : light, z > 26 ? '#1c100acc' : null);
  ctx.restore();
}

/** The nation's pennant at the journey's end: it ripples, and lands with a bounce when `drop` (0-1) is running. */
export function drawPennant(ctx: CanvasRenderingContext2D, at: Point, z: number, color: string, mover: Mover, ms: number, drop = 1): void {
  const u = Math.max(1, Math.round(z * .03)), tall = Math.round(z * .82 / u), fall = drop < 1 ? Math.abs(Math.cos(drop * Math.PI * 1.5)) * (1 - drop) * z * .7 : 0;
  const x0 = Math.round(at.x), y0 = Math.round(at.y - fall);
  const box = (x: number, y: number, w: number, h: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(x0 + x * u, y0 + y * u, w * u, h * u); };
  ctx.save();
  ctx.globalAlpha = .45; ctx.fillStyle = '#120a06';
  ctx.fillRect(Math.round(at.x) - 4 * u, Math.round(at.y) - u, 9 * u, 2 * u);
  ctx.globalAlpha = 1;
  box(-1, -tall - 1, 3, tall + 1, '#1a0f0a'); box(0, -tall, 1, tall, '#d9a65a'); box(-1, -tall - 2, 3, 2, '#ffe58a');
  // Column by column, so the cloth ripples; armies fly a swallowtail, travellers a pennon.
  const long = mover === 'army' ? 17 : 14, high = mover === 'army' ? 10 : 9;
  for (let i = 0; i < long; i++) {
    const wave = Math.round(Math.sin(ms / 190 - i * .55) * (i / long) * 1.7), taper = mover === 'army' ? 0 : Math.floor(i * high / long / 2);
    const top = -tall + wave + taper, h = high - taper * 2, notch = mover === 'army' && i > long - 5 ? (i - long + 5) * 2 : 0;
    if (h <= 0) continue;
    box(2 + i, top - 1, 1, h + 2, '#1a0f0a');
    box(2 + i, top, 1, h, Math.cos(ms / 190 - i * .55) > .3 ? shade(color, .28) : color);
    box(2 + i, top, 1, 1, '#ffe29b');
    if (notch) box(2 + i, top + (high - notch) / 2, 1, notch, '#1a0f0a');
  }
  ctx.restore();
}
