import { edgeEndpoints, hexToPixel, neighborIds, type Point } from '../../engine/hex';
import { isWater, type GameState, type Hex, type HexEdge } from '../../engine/types';
import { vnoise } from './sprites';

/**
 * Rivers as running water. The game keeps them on hex sides; here those sides become one network that
 * knows which way it runs (down to the sea, through lakes on the way), gathers water as it goes, and
 * bends smoothly instead of turning at each hex corner. No DOM: landPaint.ts paints it in a worker,
 * renderer.ts strokes it when zoomed out, ambience.ts lets light drift down it. World units (hex radius 1).
 */
export interface Sample extends Point {
  /** Half the river's width. */
  half: number;
  /** Way downstream, in hex sides: grows with the current, so patterns can travel along it. */
  run: number;
  /** 0 at a bridge or ford, 1 in open water. */
  free: number;
}
export interface Rivers { lines: Sample[][]; id: string; /** Where a point on a hex side really lies on the winding river. */ drift(p: Point): Point }

/** How far the current carries things in a second, in hex sides. The painted frames keep the same pace. */
export const CURRENT = .25;
const STEPS = 10;
/** Water bodies of this many hexes or more are the sea, where every river wants to go. */
const SEA_SIZE = 20;

const key = (p: Point) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
interface Side { ends: [string, string]; major: boolean; water: number }

const known = new WeakMap<GameState['hexes'], Rivers>();
export function riversOf(state: GameState): Rivers {
  let net = known.get(state.hexes);
  if (!net) known.set(state.hexes, net = trace(state.hexes));
  return net;
}

export function trace(hexes: Record<string, Hex>): Rivers {
  const spots = new Map<string, Point>(), sides = new Map<string, Side>(), at = new Map<string, Side[]>();
  const crossings: Point[] = [];
  for (const h of Object.values(hexes)) for (const [k, feats] of Object.entries(h.edges)) {
    if (!feats?.includes('river') && !feats?.includes('major_river')) continue;
    const [a, b] = edgeEndpoints(h, Number(k) as HexEdge, 1), ends = [key(a), key(b)].sort() as [string, string], id = ends.join(' ');
    if (sides.has(id)) { if (feats.includes('major_river')) sides.get(id)!.major = true; continue; }
    const side: Side = { ends, major: feats.includes('major_river'), water: 0 };
    sides.set(id, side);
    spots.set(key(a), a); spots.set(key(b), b);
    for (const e of ends) at.set(e, [...at.get(e) ?? [], side]);
    if (feats.includes('bridge') || feats.includes('ford')) crossings.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  }

  // Lakes and seas: which river corners each one touches, and the way out into its water.
  const bodies: { size: number; corners: Set<string> }[] = [], out = new Map<string, Point>(), lakeAt = new Map<string, number>(), done = new Set<string>();
  for (const start of Object.values(hexes)) {
    if (!isWater(start.terrain) || done.has(start.id)) continue;
    const body = { size: 0, corners: new Set<string>() }, wave = [start];
    done.add(start.id);
    for (const h of wave) {
      body.size++;
      const c = hexToPixel(h, 1);
      for (let e = 0; e < 6; e++) {
        const corner = key(edgeEndpoints(h, e as HexEdge, 1)[0]);
        if (at.has(corner)) {
          body.corners.add(corner); lakeAt.set(corner, bodies.length);
          const p = spots.get(corner)!, o = out.get(corner) ?? { x: 0, y: 0 };
          out.set(corner, { x: o.x + c.x - p.x, y: o.y + c.y - p.y });
        }
      }
      for (const id of neighborIds(h.id)) { const n = hexes[id]; if (n && isWater(n.terrain) && !done.has(id)) { done.add(id); wave.push(n); } }
    }
    bodies.push(body);
  }

  // Distance from the mouth, spreading upstream. Seas first, then lakes no sea was reached from, then rivers that just end.
  const far = new Map<string, number>();
  const flood = (starts: string[]) => {
    let edge = starts.filter(s => !far.has(s));
    for (const s of edge) far.set(s, 0);
    for (let d = 0; edge.length; d++) {
      // A lake is level: reaching one shore reaches them all.
      for (const s of edge) { const lake = lakeAt.get(s); if (lake !== undefined) for (const c of bodies[lake]!.corners) if (!far.has(c)) { far.set(c, d); edge.push(c); } }
      const next: string[] = [];
      for (const s of edge) for (const side of at.get(s)!) for (const e of side.ends) if (!far.has(e)) { far.set(e, d + 1); next.push(e); }
      edge = next;
    }
  };
  flood(bodies.filter(b => b.size >= SEA_SIZE).flatMap(b => [...b.corners]));
  for (const b of [...bodies].sort((a, c) => c.size - a.size)) flood([...b.corners]);
  // Landlocked: it leaves by the end with the most ordinary country round it, or off the map.
  const lowness = (s: string) => {
    const p = spots.get(s)!;
    let v = 0;
    for (const h of Object.values(hexes)) { const c = hexToPixel(h, 1); if (Math.hypot(c.x - p.x, c.y - p.y) < 1.1) v += h.terrain === 'mountains' ? 3 : h.terrain === 'hills' ? 2 : 1; }
    return v;
  };
  const tips = [...at].filter(([s, list]) => list.length === 1 && !far.has(s)).map(([s]) => ({ s, v: lowness(s) })).sort((a, b) => a.v - b.v);
  for (const t of tips) flood([t.s]);
  for (const s of at.keys()) flood([s]);

  const up = (s: Side) => { const [a, b] = s.ends; return far.get(a)! > far.get(b)! || far.get(a) === far.get(b) && a > b ? a : b; };
  const down = (s: Side) => s.ends[0] === up(s) ? s.ends[1] : s.ends[0];
  // Gather the water from the springs down.
  const gathered = new Map<string, number>();
  for (const s of [...sides.values()].sort((a, b) => far.get(up(b))! - far.get(up(a))! || (up(a) < up(b) ? 1 : -1))) {
    const lake = lakeAt.get(up(s));
    const corners = lake === undefined ? [up(s)] : [...bodies[lake]!.corners];
    s.water = 1 + corners.reduce((sum, c) => sum + (gathered.get(c) ?? 0), 0) / at.get(up(s))!.filter(o => up(o) === up(s)).length;
    gathered.set(down(s), (gathered.get(down(s)) ?? 0) + s.water);
  }
  const half = (s: Side) => s.major ? .1 + Math.min(.035, s.water * .0008) : .045 + Math.min(.03, s.water * .002);
  const mid = (s: Side): Point => { const a = spots.get(s.ends[0])!, b = spots.get(s.ends[1])!; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };

  // Slow bends and small ripples of the course, none where a road crosses.
  const calm = (p: Point) => { let k = 1; for (const c of crossings) { const d = Math.hypot(c.x - p.x, c.y - p.y); if (d < .55) k = Math.min(k, Math.max(0, (d - .2) / .35)); } return k; };
  const drift = (p: Point): Point => {
    const k = calm(p);
    return { x: p.x + k * ((vnoise(p.x * 2.1, p.y * 2.1, 201) - .5) * .3 + (vnoise(p.x * 6, p.y * 6, 203) - .5) * .07),
      y: p.y + k * ((vnoise(p.x * 2.1, p.y * 2.1, 202) - .5) * .3 + (vnoise(p.x * 6, p.y * 6, 204) - .5) * .07) };
  };
  const lines: Sample[][] = [];
  /** A bend from a to b that leans on the corner c. */
  const bend = (a: Point, c: Point, b: Point, wa: number, wb: number, run: number, length: number) => {
    lines.push(Array.from({ length: STEPS + 1 }, (_, i) => {
      const t = i / STEPS, q = 1 - t, p = { x: a.x * q * q + 2 * c.x * q * t + b.x * t * t, y: a.y * q * q + 2 * c.y * q * t + b.y * t * t };
      return { ...drift(p), half: lerp(wa, wb, t), run: run + length * t, free: calm(p) };
    }));
  };
  for (const [s, list] of at) {
    const c = spots.get(s)!, ins = list.filter(e => down(e) === s).sort((a, b) => half(b) - half(a)), outs = list.filter(e => up(e) === s).sort((a, b) => half(b) - half(a));
    const run = -far.get(s)!, open = out.get(s);
    if (open) {
      // The mouth widens into the water; a river that leaves a lake starts broad.
      const n = Math.hypot(open.x, open.y) || 1, sea = { x: c.x + open.x / n * .5, y: c.y + open.y / n * .5 };
      for (const e of ins) bend(mid(e), c, sea, half(e), half(e) * 2.1, run - .5, 1);
      for (const e of outs) bend(sea, c, mid(e), half(e) * 1.6, half(e), run - .5, 1);
      continue;
    }
    if (!ins.length || !outs.length) {
      for (const e of outs) { const m = mid(e); bend(c, { x: (c.x + m.x) / 2, y: (c.y + m.y) / 2 }, m, .012, half(e), run, .5); }
      for (const e of ins) { const m = mid(e); bend(m, { x: (c.x + m.x) / 2, y: (c.y + m.y) / 2 }, c, half(e), half(e), run - .5, .5); }
      continue;
    }
    for (const e of ins) bend(mid(e), c, mid(outs[0]!), half(e), half(outs[0]!), run - .5, 1);
    for (const e of outs.slice(1)) bend(mid(ins[0]!), c, mid(e), half(e), half(e), run - .5, 1);
  }
  return { lines, drift, id: crossings.map(key).sort().join(';') };
}

/** Plain strokes, for the map seen from afar and while the painted river is not ready. `px` is one screen pixel. */
export function strokeRivers(ctx: CanvasRenderingContext2D, net: Rivers, box: { left: number; top: number; right: number; bottom: number }, px: number): void {
  const seen = net.lines.filter(l => l.some(p => p.x > box.left - 1 && p.x < box.right + 1 && p.y > box.top - 1 && p.y < box.bottom + 1));
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  // Bank, water, and the lighter middle of the current.
  for (const [color, scale, least, extra] of [['rgba(58,48,28,.62)', 2, 1.5, 1.3], ['#2f7698', 2, 1.5, 0], ['#5faebb', .8, .6, 0]] as const) {
    ctx.strokeStyle = color;
    for (const l of seen) {
      // Two strokes a bend are enough for the width to change unnoticed.
      for (const [from, to] of [[0, STEPS / 2], [STEPS / 2, STEPS]] as const) {
        ctx.lineWidth = Math.max((l[from]!.half + l[to]!.half) / 2 * scale, least * px) + extra * px;
        ctx.beginPath();
        for (let i = from; i <= to; i++) ctx.lineTo(l[i]!.x, l[i]!.y);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}
