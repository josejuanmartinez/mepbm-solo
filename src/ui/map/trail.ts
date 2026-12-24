/**
 * The route of an ordered move: one smooth ribbon in the nation's colour from the hex it leaves to an arrowhead at
 * its goal, as on a campaign map. Armies get a broad solid band, travellers a slim broken one, the chosen
 * character's a gold edge. Drawn small, cut to hard pixels and enlarged, so it matches the pixel art around it.
 * All in screen pixels; `z` is the hex size there.
 */
import type { Point } from '../../engine/hex';
import { shade } from './sprites';

export type Mover = 'character' | 'army';
export interface TrailStyle {
  mover: Mover;
  color: string;
  /** The chosen character's ribbon has a broad gold edge, the others a parchment one. */
  strong?: boolean;
  /** Overrides the colour at a step (drag preview: forced march, out of reach). */
  tint?(step: number): string | undefined;
}
/** Where the ribbon starts and stops, in hexes from either end: clear of the figure it leaves, just short of the goal. */
const TAIL = .3, TIP = .14;
const SHAPE = { army: { half: .07, headLong: .46, headHalf: .24 }, character: { half: .04, headLong: .34, headHalf: .17 } } as const;

/** Nudge routes that leave the same hex apart, so none hides another. */
export function trailShift(index: number): Point {
  if (!index) return { x: 0, y: 0 };
  const a = index * 2.4, r = Math.min(.3, .13 + index * .025);
  return { x: Math.cos(a) * r, y: Math.sin(a) * r * .8 };
}

/** A point `step` hexes along the route, on a curve that sweeps through the bends instead of turning at each centre. */
export function sweep(points: readonly Point[], step: number): Point {
  const end = points.length - 1, s = Math.max(0, Math.min(end, step)), i = Math.round(s), b = points[i]!, a = points[i - 1], c = points[i + 1], d = s - i;
  if (a && c) {
    const t = d + .5, m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, n = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
    return { x: m.x * (1 - t) ** 2 + 2 * b.x * t * (1 - t) + n.x * t * t, y: m.y * (1 - t) ** 2 + 2 * b.y * t * (1 - t) + n.y * t * t };
  }
  const to = (d < 0 ? a : c) ?? b;
  return { x: b.x + (to.x - b.x) * Math.abs(d), y: b.y + (to.y - b.y) * Math.abs(d) };
}
/** Unit direction of travel at a step. */
export function heading(points: readonly Point[], step: number): Point {
  const a = sweep(points, step - .04), b = sweep(points, step + .04), n = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / n, y: (b.y - a.y) / n };
}

const cache = new Map<string, { art: HTMLCanvasElement; shadow: HTMLCanvasElement }>();
/** The still ribbon, drawn beneath settlements and standards. */
export function drawTrail(ctx: CanvasRenderingContext2D, points: Point[], z: number, s: TrailStyle): void {
  const end = points.length - 1;
  if (end < 1) return;
  const u = Math.max(1, Math.round(z / 28)), pad = z * .5, first = points[0]!;
  const x0 = Math.min(...points.map((p) => p.x)) - pad, y0 = Math.min(...points.map((p) => p.y)) - pad;
  const w = Math.ceil((Math.max(...points.map((p) => p.x)) + pad - x0) / u), h = Math.ceil((Math.max(...points.map((p) => p.y)) + pad - y0) / u);
  const tints = s.tint ? Array.from({ length: end * 2 }, (_, i) => s.tint!(i / 2 + .25) ?? '').join() : '';
  const key = [s.mover, s.color, !!s.strong, z.toFixed(1), tints, ...points.map((p) => `${Math.round(p.x - first.x)},${Math.round(p.y - first.y)}`)].join('|');
  let ribbon = cache.get(key);
  if (!ribbon) {
    const [art, shadow] = [0, 1].map(() => Object.assign(document.createElement('canvas'), { width: w, height: h })) as [HTMLCanvasElement, HTMLCanvasElement];
    paint(art.getContext('2d', { willReadFrequently: true })!, points.map((p) => ({ x: (p.x - x0) / u, y: (p.y - y0) / u })), z / u, s);
    if (cache.size > 80) cache.clear();
    const dark = shadow.getContext('2d')!;
    dark.drawImage(art, 0, 0);
    dark.globalCompositeOperation = 'source-in';
    dark.fillRect(0, 0, w, h);
    cache.set(key, ribbon = { art, shadow });
  }
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  const at = { x: Math.round(x0), y: Math.round(y0) };
  // Its shadow on the ground first.
  ctx.globalAlpha = .3;
  ctx.drawImage(ribbon.shadow, at.x + u, at.y + 2 * u, w * u, h * u);
  ctx.globalAlpha = 1;
  ctx.drawImage(ribbon.art, at.x, at.y, w * u, h * u);
  ctx.restore();
}

function paint(ctx: CanvasRenderingContext2D, points: Point[], z: number, s: TrailStyle): void {
  const end = points.length - 1, form = SHAPE[s.mover], hex = Math.sqrt(3) * z;
  const tip = end - TIP, neck = Math.max(TAIL + .1, tip - form.headLong * z / hex), step = .05;
  const half = Math.max(1.1, form.half * z), wing = Math.max(3, form.headHalf * z);
  /** Half the band's width: it swells from a narrow tail. */
  const girth = (t: number) => half * (.4 + .6 * Math.min(1, (t - TAIL) / .9));
  const colour = (t: number) => s.tint?.(t) ?? s.color;
  // A traveller's band is broken into strides; it always ends whole at the arrowhead.
  const solid = (t: number) => s.mover === 'army' || (neck - t) % .34 < .22;
  /** A band between two offsets from the centre line, -1 (left edge) to 1 (right edge), widened by `grow` pixels. */
  const band = (from: number, to: number, grow: number, fill: (t: number) => string) => {
    for (let t = TAIL; t < neck; t += step) {
      if (!solid(t)) continue;
      const t2 = Math.min(neck + .02, t + step * 1.4), a = sweep(points, t), b = sweep(points, t2), da = heading(points, t), db = heading(points, t2), ga = girth(t), gb = girth(t2);
      const side = (p: Point, d: Point, o: number) => ctx.lineTo(p.x - d.y * o, p.y + d.x * o);
      ctx.beginPath();
      side(a, da, from * ga - grow); side(b, db, from * gb - grow); side(b, db, to * gb + grow); side(a, da, to * ga + grow);
      ctx.closePath();
      ctx.fillStyle = fill(t); ctx.fill();
      if (grow) { ctx.strokeStyle = fill(t); ctx.lineWidth = grow; ctx.stroke(); }
    }
  };
  const p = sweep(points, tip), n = sweep(points, neck), d = heading(points, tip - .05);
  const corner = (o: number, back = 0): [number, number] => [n.x - d.y * o - d.x * back, n.y + d.x * o - d.y * back];
  const head = (fill: string, grow = 0) => {
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(...corner(-wing, wing * .3)); ctx.lineTo(...corner(0)); ctx.lineTo(...corner(wing, wing * .3)); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (grow) { ctx.lineJoin = 'round'; ctx.strokeStyle = fill; ctx.lineWidth = grow * 2; ctx.stroke(); }
  };
  // Ink, then a parchment edge, then the colour: no nation's ribbon can be taken for a river or a road.
  const ink = '#1a0f12', edge = s.strong ? '#ffc93c' : '#f6e7bd', wide = s.strong ? 1.6 : 1;
  band(-1, 1, wide + 1, () => ink); head(ink, wide + 1);
  band(-1, 1, wide, () => edge); head(edge, wide);
  band(-1, 1, 0, colour); head(colour(end));
  // Light falls from the upper left: whichever edge faces it is pale, the other dark.
  if (half > 1.6) {
    const lit = (t: number) => { const q = heading(points, t); return q.y - q.x < 0 ? -1 : 1; };
    band(-1, -.45, 0, (t) => shade(colour(t), lit(t) < 0 ? .42 : -.32));
    band(.45, 1, 0, (t) => shade(colour(t), lit(t) < 0 ? -.32 : .42));
  }
  const up = -d.x + d.y < 0 ? -1 : 1;
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(...corner(wing * up, wing * .3)); ctx.lineTo(...corner(0)); ctx.closePath();
  ctx.fillStyle = shade(colour(end), .42); ctx.fill();
  // Hard pixels only.
  const image = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let i = 3; i < image.data.length; i += 4) image.data[i] = image.data[i]! > 110 ? 255 : 0;
  ctx.putImageData(image, 0, 0);
}

/** Pale chevrons that run along the ribbon towards the goal. */
export function drawFlow(ctx: CanvasRenderingContext2D, points: Point[], z: number, mover: Mover, ms: number): void {
  const end = points.length - 1 - TIP - .3, gap = .42, u = Math.max(1, Math.round(z / 28)), arm = mover === 'army' ? 2 : 1;
  ctx.save();
  ctx.fillStyle = '#fff4cf';
  for (let t = TAIL + .1 + (ms / 1500 % 1) * gap; t < end; t += gap) {
    const p = sweep(points, t), d = heading(points, t);
    ctx.globalAlpha = .95 * Math.min(1, (t - TAIL) / .3, (end - t) / .2);
    for (let k = -arm; k <= arm; k++) {
      const back = Math.abs(k) * u;
      ctx.fillRect(Math.round(p.x - d.y * k * u - d.x * back - u / 2), Math.round(p.y + d.x * k * u - d.y * back - u / 2), u, u);
    }
  }
  ctx.restore();
}
