/**
 * AI movement graph: the map as index arrays with precomputed land step costs
 * for characters and armies (movement.ts landStepCost, so roads/rivers/bridges
 * count exactly as in the engine), plus a bounded Dijkstra flood with a binary
 * heap. One flood per unit gives the distance to every hex in range, so the AI
 * can score many targets without running a pathfinder per target.
 *
 * Armies are planned over land only (naval moves are left to the player).
 */
import { neighborIds } from '../hex';
import { landStepCost } from '../movement';
import type { GameState, HexId, RulesConfig } from '../types';

export interface MoveGraph {
  ids: HexId[];
  index: Record<HexId, number>;
  /** neighbor index per (node * 6 + k), -1 if none. */
  nbr: Int32Array;
  /** step cost per (node * 6 + k); Infinity = impassable. */
  charCost: Float64Array;
  armyCost: Float64Array;
}

export type MoveKind = 'character' | 'army';

const cache = new WeakMap<object, MoveGraph>();

/** Build (or reuse, keyed by the state's hexes object) the movement graph. */
export function moveGraph(state: GameState, rules: RulesConfig): MoveGraph {
  const hit = cache.get(state.hexes);
  if (hit) return hit;
  const ids = Object.keys(state.hexes).sort();
  const index: Record<HexId, number> = {};
  ids.forEach((id, i) => (index[id] = i));
  const n = ids.length;
  const nbr = new Int32Array(n * 6).fill(-1);
  const charCost = new Float64Array(n * 6).fill(Infinity);
  const armyCost = new Float64Array(n * 6).fill(Infinity);
  for (let i = 0; i < n; i++) {
    const from = ids[i]!;
    let k = 0;
    for (const to of neighborIds(from)) {
      const j = index[to];
      if (j === undefined) continue;
      nbr[i * 6 + k] = j;
      const c = landStepCost(state, from, to, rules.movement.characterCost, rules);
      const a = landStepCost(state, from, to, rules.movement.armyCost, rules);
      if (c !== null) charCost[i * 6 + k] = c;
      if (a !== null) armyCost[i * 6 + k] = a;
      k++;
    }
  }
  const g: MoveGraph = { ids, index, nbr, charCost, armyCost };
  cache.set(state.hexes, g);
  return g;
}

export interface Flood {
  start: number;
  dist: Float64Array;
  prev: Int32Array;
}

/** Dijkstra from `start` over the graph, stopping beyond `maxCost`. */
export function flood(g: MoveGraph, start: HexId, kind: MoveKind, maxCost: number): Flood {
  const n = g.ids.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const s = g.index[start] ?? -1;
  if (s < 0) return { start: s, dist, prev };
  const cost = kind === 'army' ? g.armyCost : g.charCost;
  // binary heap of [priority, node]
  const hp: number[] = [];
  const hn: number[] = [];
  const push = (p: number, v: number): void => {
    let i = hp.length;
    hp.push(p);
    hn.push(v);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (hp[parent]! <= p) break;
      hp[i] = hp[parent]!;
      hn[i] = hn[parent]!;
      i = parent;
    }
    hp[i] = p;
    hn[i] = v;
  };
  const pop = (): number => {
    const top = hn[0]!;
    const lp = hp.pop()!;
    const ln = hn.pop()!;
    if (hp.length > 0) {
      let i = 0;
      const len = hp.length;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= len) break;
        const r = l + 1;
        const c = r < len && hp[r]! < hp[l]! ? r : l;
        if (hp[c]! >= lp) break;
        hp[i] = hp[c]!;
        hn[i] = hn[c]!;
        i = c;
      }
      hp[i] = lp;
      hn[i] = ln;
    }
    return top;
  };
  dist[s] = 0;
  push(0, s);
  while (hp.length > 0) {
    const d = hp[0]!;
    const u = pop();
    if (d > dist[u]!) continue;
    for (let k = 0; k < 6; k++) {
      const v = g.nbr[u * 6 + k]!;
      if (v < 0) continue;
      const nd = d + cost[u * 6 + k]!;
      if (nd > maxCost || nd >= dist[v]!) continue;
      dist[v] = nd;
      prev[v] = u;
      push(nd, v);
    }
  }
  return { start: s, dist, prev };
}

/** Cost to reach a hex (Infinity if out of range/unreachable). */
export function costTo(g: MoveGraph, f: Flood, hex: HexId): number {
  const i = g.index[hex];
  return i === undefined ? Infinity : f.dist[i]!;
}

/** Route (start excluded) to `hex`, or null if unreachable. */
export function routeTo(g: MoveGraph, f: Flood, hex: HexId): HexId[] | null {
  const t = g.index[hex];
  if (t === undefined || !Number.isFinite(f.dist[t]!)) return null;
  const out: HexId[] = [];
  for (let v = t; v !== f.start; v = f.prev[v]!) {
    if (v < 0) return null;
    out.push(g.ids[v]!);
  }
  return out.reverse();
}

/** The longest prefix of a route whose cumulative cost fits `allowance`. */
export function cutRoute(g: MoveGraph, f: Flood, route: readonly HexId[], allowance: number): HexId[] {
  const out: HexId[] = [];
  for (const h of route) {
    if (f.dist[g.index[h]!]! > allowance + 1e-9) break;
    out.push(h);
  }
  return out;
}
