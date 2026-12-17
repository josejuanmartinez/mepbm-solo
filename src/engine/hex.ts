/**
 * Hex grid math. Matches Joverseer's native layout exactly: POINTY-TOP hexes in
 * horizontal rows, "odd-r" layout — rows with an odd 0-based index (= even
 * 1-based Joverseer row number YY) are shifted half a hex to the RIGHT.
 * Storage/ids use offset coords "col,row" (0-based); the player-facing label
 * XXYY is (col+1, row+1), i.e. exactly the Joverseer hex number.
 * Math is done in axial (q,r) / cube (q,r,s with q+r+s=0).
 *
 * Edge / direction indices (clockwise from the upper-right side), shared with
 * types.ts HexEdge:
 *   0 = NE, 1 = E, 2 = SE, 3 = SW, 4 = W, 5 = NW
 * (= Joverseer hex side - 1: TopRight, Right, BottomRight, BottomLeft, Left, TopLeft).
 * Opposite edge: (e + 3) % 6.
 *
 * Pixel layout: `size` is the outer radius (centre to corner). A hex is
 * sqrt(3)*size wide and 2*size tall; rows are 1.5*size apart.
 * Hex (0,0) is centred at pixel (0,0).
 */
import type { HexEdge, HexId } from './types';

export interface Offset {
  col: number;
  row: number;
}
export interface Axial {
  q: number;
  r: number;
}
export interface Cube {
  q: number;
  r: number;
  s: number;
}
export interface Point {
  x: number;
  y: number;
}

const SQRT3 = Math.sqrt(3);

// ---------------------------------------------------------------------------
// Ids
// ---------------------------------------------------------------------------

export function hexId(col: number, row: number): HexId {
  return `${col},${row}`;
}

export function parseHexId(id: HexId): Offset {
  const comma = id.indexOf(',');
  if (comma < 0) throw new Error(`Invalid hex id: ${id}`);
  const col = Number(id.slice(0, comma));
  const row = Number(id.slice(comma + 1));
  if (!Number.isInteger(col) || !Number.isInteger(row)) throw new Error(`Invalid hex id: ${id}`);
  return { col, row };
}

/**
 * Player-facing hex label: "XXYY", column first, 1-based, each part zero-padded
 * to 2 digits (internal "0,0" -> "0101", "43,38" -> "4439"). Coordinates >= 99
 * widen both halves equally (e.g. "100,5" -> "101006") so labels stay parseable.
 */
export function hexLabel(id: HexId): string {
  const { col, row } = parseHexId(id);
  const width = Math.max(2, String(col + 1).length, String(row + 1).length);
  return String(col + 1).padStart(width, '0') + String(row + 1).padStart(width, '0');
}

/** Inverse of hexLabel: "0101" -> "0,0". Throws on malformed labels. */
export function parseHexLabel(label: string): HexId {
  const s = label.trim();
  if (!/^\d+$/.test(s) || s.length < 4 || s.length % 2 !== 0) throw new Error(`Invalid hex label: ${label}`);
  const half = s.length / 2;
  const col = Number(s.slice(0, half)) - 1;
  const row = Number(s.slice(half)) - 1;
  if (col < 0 || row < 0) throw new Error(`Invalid hex label: ${label}`);
  return hexId(col, row);
}

export function inBounds(o: Offset, width: number, height: number): boolean {
  return o.col >= 0 && o.row >= 0 && o.col < width && o.row < height;
}

// ---------------------------------------------------------------------------
// Conversions
// ---------------------------------------------------------------------------

export function offsetToAxial({ col, row }: Offset): Axial {
  return { q: col - (row - (row & 1)) / 2, r: row };
}

export function axialToOffset({ q, r }: Axial): Offset {
  return { col: q + (r - (r & 1)) / 2, row: r };
}

export function axialToCube({ q, r }: Axial): Cube {
  return { q, r, s: -q - r };
}

export function cubeToAxial({ q, r }: Cube): Axial {
  return { q, r };
}

export function offsetToCube(o: Offset): Cube {
  return axialToCube(offsetToAxial(o));
}

export function cubeToOffset(c: Cube): Offset {
  return axialToOffset(cubeToAxial(c));
}

/** Round fractional cube coords to the nearest hex. */
export function cubeRound(c: Cube): Cube {
  let q = Math.round(c.q);
  let r = Math.round(c.r);
  let s = Math.round(c.s);
  const dq = Math.abs(q - c.q);
  const dr = Math.abs(r - c.r);
  const ds = Math.abs(s - c.s);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  else s = -q - r;
  // normalise -0
  return { q: q + 0, r: r + 0, s: s + 0 };
}

// ---------------------------------------------------------------------------
// Neighbours & directions
// ---------------------------------------------------------------------------

/** Axial direction vectors indexed by HexEdge (0=NE .. 5=NW), pointy-top. */
export const DIRECTIONS: readonly Axial[] = [
  { q: 1, r: -1 }, // 0 NE
  { q: 1, r: 0 }, // 1 E
  { q: 0, r: 1 }, // 2 SE
  { q: -1, r: 1 }, // 3 SW
  { q: -1, r: 0 }, // 4 W
  { q: 0, r: -1 }, // 5 NW
];

export const EDGE_NAMES = ['NE', 'E', 'SE', 'SW', 'W', 'NW'] as const;

export function oppositeEdge(e: HexEdge): HexEdge {
  return ((e + 3) % 6) as HexEdge;
}

export function neighborOffset(o: Offset, edge: HexEdge): Offset {
  const a = offsetToAxial(o);
  const d = DIRECTIONS[edge] as Axial;
  return axialToOffset({ q: a.q + d.q, r: a.r + d.r });
}

/** All 6 neighbours in edge order (may be out of map bounds). */
export function neighbors(o: Offset): Offset[] {
  return ([0, 1, 2, 3, 4, 5] as HexEdge[]).map((e) => neighborOffset(o, e));
}

export function neighborIds(id: HexId): HexId[] {
  return neighbors(parseHexId(id)).map((n) => hexId(n.col, n.row));
}

/** Edge of `a` that touches `b`, or null if not adjacent. */
export function edgeBetween(a: Offset, b: Offset): HexEdge | null {
  for (let e = 0; e < 6; e++) {
    const n = neighborOffset(a, e as HexEdge);
    if (n.col === b.col && n.row === b.row) return e as HexEdge;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Distance, range, line, ring
// ---------------------------------------------------------------------------

export function cubeDistance(a: Cube, b: Cube): number {
  return Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.s - b.s));
}

export function distance(a: Offset, b: Offset): number {
  return cubeDistance(offsetToCube(a), offsetToCube(b));
}

export function distanceIds(a: HexId, b: HexId): number {
  return distance(parseHexId(a), parseHexId(b));
}

/** All hexes within `radius` of centre (inclusive, includes centre). Unbounded. */
export function hexesInRange(center: Offset, radius: number): Offset[] {
  const c = offsetToCube(center);
  const out: Offset[] = [];
  for (let dq = -radius; dq <= radius; dq++) {
    const rMin = Math.max(-radius, -dq - radius);
    const rMax = Math.min(radius, -dq + radius);
    for (let dr = rMin; dr <= rMax; dr++) {
      out.push(cubeToOffset({ q: c.q + dq, r: c.r + dr, s: c.s - dq - dr }));
    }
  }
  return out;
}

/** Hexes exactly `radius` away (ring). radius 0 => [center]. */
export function ring(center: Offset, radius: number): Offset[] {
  if (radius <= 0) return [center];
  const out: Offset[] = [];
  const c = offsetToAxial(center);
  const start = DIRECTIONS[4] as Axial; // W; walking dirs 0..5 then traces the ring
  let cur: Axial = { q: c.q + start.q * radius, r: c.r + start.r * radius };
  for (let side = 0; side < 6; side++) {
    const d = DIRECTIONS[side] as Axial;
    for (let i = 0; i < radius; i++) {
      out.push(axialToOffset(cur));
      cur = { q: cur.q + d.q, r: cur.r + d.r };
    }
  }
  return out;
}

/** Straight line of hexes from a to b inclusive. */
export function line(a: Offset, b: Offset): Offset[] {
  const ca = offsetToCube(a);
  const cb = offsetToCube(b);
  const n = cubeDistance(ca, cb);
  if (n === 0) return [a];
  const eps = 1e-6;
  const out: Offset[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push(
      cubeToOffset(
        cubeRound({
          q: ca.q + (cb.q - ca.q) * t + eps,
          r: ca.r + (cb.r - ca.r) * t + eps,
          s: ca.s + (cb.s - ca.s) * t - 2 * eps,
        }),
      ),
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pixel conversion (rendering)
// ---------------------------------------------------------------------------

export function hexToPixel(o: Offset, size: number): Point {
  return {
    x: size * SQRT3 * (o.col + 0.5 * (o.row & 1)),
    y: size * 1.5 * o.row,
  };
}

export function pixelToHex(p: Point, size: number): Offset {
  const q = ((SQRT3 / 3) * p.x - (1 / 3) * p.y) / size;
  const r = ((2 / 3) * p.y) / size;
  return cubeToOffset(cubeRound({ q, r, s: -q - r }));
}

/**
 * The 6 corner points of a hex (pointy-top), clockwise (y down), starting at the
 * upper-right corner: 0=upper right, 1=lower right, 2=bottom, 3=lower left,
 * 4=upper left, 5=top.
 */
export function hexCorners(o: Offset, size: number): Point[] {
  const c = hexToPixel(o, size);
  const pts: Point[] = [];
  for (let i = 0; i < 6; i++) {
    const ang = (Math.PI / 180) * (60 * i - 30);
    pts.push({ x: c.x + size * Math.cos(ang), y: c.y + size * Math.sin(ang) });
  }
  return pts;
}

/** Corner index pairs (into hexCorners) per edge: NE=5-0, E=0-1, SE=1-2, SW=2-3, W=3-4, NW=4-5. */
export const EDGE_CORNERS: readonly (readonly [number, number])[] = [
  [5, 0],
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 5],
];

/** Endpoints of a given edge (for drawing rivers/roads on edges). */
export function edgeEndpoints(o: Offset, edge: HexEdge, size: number): [Point, Point] {
  const corners = hexCorners(o, size);
  const [i, j] = EDGE_CORNERS[edge] as readonly [number, number];
  return [corners[i] as Point, corners[j] as Point];
}

// ---------------------------------------------------------------------------
// Pathfinding (A*)
// ---------------------------------------------------------------------------

/**
 * Cost to step from `from` into neighbour `to` across edge `edge` of `from`.
 * Return null (or a non-finite number) for impassable.
 */
export type StepCostFn = (from: Offset, to: Offset, edge: HexEdge) => number | null;

export interface PathOptions {
  cost: StepCostFn;
  /** If given, hexes outside [0,width)x[0,height) are never entered. */
  bounds?: { width: number; height: number };
  /** Abort paths whose total cost would exceed this. */
  maxCost?: number;
  /** Safety cap on expanded nodes (default 200000). */
  maxNodes?: number;
}

export interface PathResult {
  /** Hexes from start to goal inclusive. */
  path: Offset[];
  /** Total cost (sum of step costs, start excluded). */
  cost: number;
}

class MinHeap<T> {
  private items: { k: number; v: T }[] = [];
  get size(): number {
    return this.items.length;
  }
  push(k: number, v: T): void {
    const a = this.items;
    a.push({ k, v });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((a[p] as { k: number }).k <= (a[i] as { k: number }).k) break;
      [a[p], a[i]] = [a[i] as { k: number; v: T }, a[p] as { k: number; v: T }];
      i = p;
    }
  }
  pop(): T | undefined {
    const a = this.items;
    if (a.length === 0) return undefined;
    const top = a[0] as { k: number; v: T };
    const last = a.pop() as { k: number; v: T };
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && (a[l] as { k: number }).k < (a[m] as { k: number }).k) m = l;
        if (r < a.length && (a[r] as { k: number }).k < (a[m] as { k: number }).k) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i] as { k: number; v: T }, a[m] as { k: number; v: T }];
        i = m;
      }
    }
    return top.v;
  }
}

/**
 * A* from start to goal. Heuristic = hex distance * `minStepCost`.
 * `minStepCost` must be <= the cheapest possible step (e.g. road cost) to keep
 * the result optimal; it defaults to 0, which degrades to Dijkstra (always
 * correct, just slower). Returns null if unreachable / over maxCost.
 */
export function findPath(
  start: Offset,
  goal: Offset,
  opts: PathOptions & { minStepCost?: number },
): PathResult | null {
  const startId = hexId(start.col, start.row);
  const goalId = hexId(goal.col, goal.row);
  if (opts.bounds && (!inBounds(start, opts.bounds.width, opts.bounds.height) || !inBounds(goal, opts.bounds.width, opts.bounds.height))) {
    return null;
  }
  if (startId === goalId) return { path: [start], cost: 0 };

  const h = (o: Offset): number => distance(o, goal) * (opts.minStepCost ?? 0);
  const maxNodes = opts.maxNodes ?? 200000;
  const gScore: Record<HexId, number> = { [startId]: 0 };
  const cameFrom: Record<HexId, HexId> = {};
  const closed: Record<HexId, true> = {};
  const open = new MinHeap<Offset>();
  open.push(h(start), start);
  let expanded = 0;

  while (open.size > 0) {
    const cur = open.pop() as Offset;
    const curId = hexId(cur.col, cur.row);
    if (closed[curId]) continue;
    if (curId === goalId) {
      const path: Offset[] = [];
      let id: HexId | undefined = goalId;
      while (id !== undefined) {
        path.push(parseHexId(id));
        id = cameFrom[id];
      }
      path.reverse();
      return { path, cost: gScore[goalId] as number };
    }
    closed[curId] = true;
    if (++expanded > maxNodes) return null;
    const g = gScore[curId] as number;

    for (let e = 0; e < 6; e++) {
      const edge = e as HexEdge;
      const nb = neighborOffset(cur, edge);
      if (opts.bounds && !inBounds(nb, opts.bounds.width, opts.bounds.height)) continue;
      const nbId = hexId(nb.col, nb.row);
      if (closed[nbId]) continue;
      const step = opts.cost(cur, nb, edge);
      if (step === null || !Number.isFinite(step) || step < 0) continue;
      const ng = g + step;
      if (opts.maxCost !== undefined && ng > opts.maxCost) continue;
      const old = gScore[nbId];
      if (old === undefined || ng < old) {
        gScore[nbId] = ng;
        cameFrom[nbId] = curId;
        open.push(ng + h(nb), nb);
      }
    }
  }
  return null;
}
