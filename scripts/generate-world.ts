/**
 * Deterministic generator for the test fixture world (both scenarios).
 *
 *   npx tsx scripts/generate-world.ts        (or: npm run generate-world)
 *
 * Writes tests/fixtures/scenarios/scenario-{a,b}/{scenario,map,characters,armies,names}.json.
 * The output is committed; the game never runs this script. Re-running it with
 * the same constants reproduces the files byte-for-byte. All names are neutral
 * placeholders ("Nation 01", "Town 2213"); the owner replaces them in names.json.
 *
 * The continent is shaped by hand-placed parameters (coast ellipse, bays,
 * mountain-range polylines, forest/desert/swamp/wasteland regions) plus light
 * seeded noise, so it reads as a plausible landmass rather than random noise.
 *
 * Grid: 44 columns (XX 01-44) x 39 rows (YY 01-39) in the engine's layout
 * (pointy-top, even YY rows shifted right — same as Joverseer). Ids are
 * "XX-1,YY-1"; PC ids are pc<XXYY>.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EDGE_CORNERS, findPath, hexCorners, hexId, hexLabel, hexToPixel, hexesInRange, distance, inBounds, neighborOffset, parseHexId, type Offset } from '../src/engine/hex';
import { createRng, type Rng } from '../src/engine/rng';
import { RULES } from '../src/engine/rules';
import { buildGameState, missingNameWarnings, validateScenarioBundle } from '../src/engine/worldData';
import type {
  Alliance,
  ArmyDef,
  CommittedAlliance,
  Catalogs,
  CharacterDef,
  EdgeDef,
  EdgeFeature,
  Fortification,
  HexEdge,
  HexFlag,
  MapFile,
  NamesFile,
  NationDef,
  PcDef,
  PcSize,
  RankKind,
  ScenarioBundle,
  ScenarioFile,
  Terrain,
  Troops,
} from '../src/engine/types';
import artifactsJson from '../data/artifacts.json';
import spellsJson from '../data/spells.json';
import namesJson from '../data/names.json';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WIDTH = 44;
const HEIGHT = 39;
const WORLD_SEED = 20261216;

const CATALOGS = { artifacts: artifactsJson, spells: spellsJson, names: namesJson } as unknown as Catalogs;

// ---------------------------------------------------------------------------
// Noise helpers
// ---------------------------------------------------------------------------

function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const s = (t: number): number => t * t * (3 - 2 * t);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  const top = a + (b - a) * s(fx);
  const bot = c + (d - c) * s(fx);
  return top + (bot - top) * s(fy);
}

/** Fractal noise in [-1, 1] at normalised position (u, v). */
function fbm(u: number, v: number, seed: number, baseFreq = 4): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let f = baseFreq;
  for (let o = 0; o < 4; o++) {
    sum += amp * (valueNoise(u * f, v * f, seed + o * 101) * 2 - 1);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

// ---------------------------------------------------------------------------
// Terrain
// ---------------------------------------------------------------------------

type P = [number, number];

/**
 * Normalised (u,v) in [0,1]^2 of a hex centre (pointy-top, odd rows shifted
 * right; the rightmost centre is on a shifted row).
 */
const PX_W = hexToPixel({ col: WIDTH - 1, row: 1 }, 1).x;
const PX_H = hexToPixel({ col: 0, row: HEIGHT - 1 }, 1).y;
function uv(o: Offset): P {
  const p = hexToPixel(o, 1);
  return [p.x / PX_W, p.y / PX_H];
}

function distToSegment(p: P, a: P, b: P): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function distToPolyline(p: P, line: P[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) best = Math.min(best, distToSegment(p, line[i] as P, line[i + 1] as P));
  return best;
}

/** Bays and inland seas cut out of the continent: [u, v, radius]. */
const BAYS: [number, number, number][] = [
  [0.0, 0.46, 0.15], // western gulf
  [0.08, 0.47, 0.1],
  [0.56, 0.0, 0.11], // northern bay
  [1.0, 0.56, 0.11], // eastern bay
  [0.47, 1.0, 0.12], // southern bay
  [0.6, 0.63, 0.035], // inland lake
  [0.0, 0.9, 0.12], // south-west strait
];

const RANGES: { line: P[]; width: number }[] = [
  { line: [[0.18, 0.19], [0.3, 0.13], [0.45, 0.16]], width: 0.02 }, // northern spine
  { line: [[0.63, 0.1], [0.61, 0.3], [0.67, 0.42], [0.8, 0.45], [0.9, 0.37]], width: 0.026 }, // eastern horseshoe
  { line: [[0.4, 0.55], [0.47, 0.69]], width: 0.022 }, // central ridge
  { line: [[0.16, 0.7], [0.23, 0.81]], width: 0.022 }, // south-western ridge
  { line: [[0.83, 0.6], [0.92, 0.66]], width: 0.018 }, // eastern coastal ridge
];

const REGIONS: { terrain: Terrain; at: P; r: number }[] = [
  { terrain: 'wasteland', at: [0.78, 0.25], r: 0.14 },
  { terrain: 'desert', at: [0.78, 0.8], r: 0.13 },
  { terrain: 'desert', at: [0.66, 0.73], r: 0.06 },
  { terrain: 'forest', at: [0.22, 0.3], r: 0.11 },
  { terrain: 'forest', at: [0.42, 0.4], r: 0.09 },
  { terrain: 'forest', at: [0.14, 0.58], r: 0.07 },
  { terrain: 'forest', at: [0.56, 0.84], r: 0.06 },
  { terrain: 'forest', at: [0.71, 0.58], r: 0.05 },
  { terrain: 'forest', at: [0.36, 0.7], r: 0.05 },
  { terrain: 'swamp', at: [0.33, 0.84], r: 0.055 },
  { terrain: 'swamp', at: [0.53, 0.49], r: 0.035 },
  { terrain: 'swamp', at: [0.1, 0.4], r: 0.03 },
];

function generateTerrain(): Terrain[][] {
  const grid: Terrain[][] = [];
  for (let row = 0; row < HEIGHT; row++) {
    const line: Terrain[] = [];
    for (let col = 0; col < WIDTH; col++) {
      const o = { col, row };
      const [u, v] = uv(o);
      if (col === 0 || row === 0 || col === WIDTH - 1 || row === HEIGHT - 1) {
        line.push('sea');
        continue;
      }
      const d = Math.hypot((u - 0.5) / 0.56, (v - 0.5) / 0.55);
      let e = 1 - d + 0.28 * fbm(u, v, WORLD_SEED);
      for (const [bu, bv, br] of BAYS) {
        const bd = Math.hypot(u - bu, v - bv);
        if (bd < br) e -= 0.6 * (1 - bd / br) + 0.12;
      }
      if (e < 0.06) {
        line.push('sea');
        continue;
      }
      let t: Terrain = 'plains';
      const jitter = 0.012 * fbm(u, v, WORLD_SEED + 7, 9);
      for (const rg of RANGES) {
        const rd = distToPolyline([u, v], rg.line) + jitter;
        if (rd < rg.width) t = 'mountains';
        else if (rd < rg.width * 1.9 && t !== 'mountains') t = 'hills';
      }
      if (t === 'plains') {
        for (const rgn of REGIONS) {
          const rd = Math.hypot(u - rgn.at[0], v - rgn.at[1]) + 0.04 * fbm(u, v, WORLD_SEED + 13, 7);
          if (rd < rgn.r) t = rgn.terrain;
        }
      }
      if (t === 'plains') {
        // scattered hills and woods so the plains are not featureless
        const n = fbm(u, v, WORLD_SEED + 29, 8);
        if (n > 0.5) t = 'hills';
        else if (n < -0.48) t = 'forest';
      }
      line.push(t);
    }
    grid.push(line);
  }
  // coast: plains touching the sea
  const isSea = (o: Offset): boolean => inBounds(o, WIDTH, HEIGHT) && grid[o.row]![o.col] === 'sea';
  for (let row = 0; row < HEIGHT; row++) {
    for (let col = 0; col < WIDTH; col++) {
      if (grid[row]![col] !== 'plains') continue;
      if (([0, 1, 2, 3, 4, 5] as HexEdge[]).some((e) => isSea(neighborOffset({ col, row }, e)))) grid[row]![col] = 'coast';
    }
  }
  // drop single-hex islands (look like noise)
  for (let row = 1; row < HEIGHT - 1; row++) {
    for (let col = 1; col < WIDTH - 1; col++) {
      if (grid[row]![col] === 'sea') continue;
      if (([0, 1, 2, 3, 4, 5] as HexEdge[]).every((e) => isSea(neighborOffset({ col, row }, e)))) grid[row]![col] = 'sea';
    }
  }
  return grid;
}

const TERRAIN_CHAR: Record<Terrain, string> = {
  sea: '~',
  coastalWaters: '=',
  coast: 'c',
  plains: '.',
  forest: 'f',
  hills: 'h',
  mountains: 'M',
  swamp: 's',
  desert: 'd',
  wasteland: 'w',
};

// ---------------------------------------------------------------------------
// Edge features
// ---------------------------------------------------------------------------

class EdgeSet {
  private map = new Map<string, { hex: string; edge: HexEdge; features: EdgeFeature[] }>();
  private key(o: Offset, e: HexEdge): { k: string; hex: string; edge: HexEdge } {
    // canonical side: the hex with the smaller id string among the two
    const nb = neighborOffset(o, e);
    const a = hexId(o.col, o.row);
    const b = hexId(nb.col, nb.row);
    if (a < b || !inBounds(nb, WIDTH, HEIGHT)) return { k: `${a}|${e}`, hex: a, edge: e };
    const oe = ((e + 3) % 6) as HexEdge;
    return { k: `${b}|${oe}`, hex: b, edge: oe };
  }
  add(o: Offset, e: HexEdge, f: EdgeFeature): void {
    const { k, hex, edge } = this.key(o, e);
    const cur = this.map.get(k) ?? { hex, edge, features: [] };
    if (!cur.features.includes(f)) cur.features.push(f);
    this.map.set(k, cur);
  }
  has(o: Offset, e: HexEdge, f: EdgeFeature): boolean {
    return this.map.get(this.key(o, e).k)?.features.includes(f) ?? false;
  }
  list(): EdgeDef[] {
    const order: EdgeFeature[] = ['river', 'ford', 'bridge', 'road'];
    return [...this.map.values()]
      .map((x) => ({ hex: x.hex, edge: x.edge, features: order.filter((f) => x.features.includes(f)) }))
      .sort((a, b) => {
        const pa = parseHexId(a.hex);
        const pb = parseHexId(b.hex);
        return pa.row - pb.row || pa.col - pb.col || a.edge - b.edge;
      });
  }
}

/** Rivers run along hex edges: a path through the hex-vertex graph. */
function generateRivers(grid: Terrain[][], edges: EdgeSet, rng: Rng): void {
  const tAt = (o: Offset): Terrain | undefined => (inBounds(o, WIDTH, HEIGHT) ? grid[o.row]![o.col] : undefined);
  const vkey = (x: number, y: number): string => `${Math.round(x * 100)},${Math.round(y * 100)}`;
  // vertex -> adjacent edges (as hex+edge with the vertex at the other end)
  const adj = new Map<string, { to: string; o: Offset; e: HexEdge }[]>();
  const touchesSea = new Set<string>();
  const pairs = EDGE_CORNERS;
  for (let row = 0; row < HEIGHT; row++) {
    for (let col = 0; col < WIDTH; col++) {
      const o = { col, row };
      const corners = hexCorners(o, 2).map((c) => vkey(c.x, c.y));
      if (tAt(o) === 'sea') for (const c of corners) touchesSea.add(c);
      for (let e = 0; e < 6; e++) {
        const nb = neighborOffset(o, e as HexEdge);
        if (!inBounds(nb, WIDTH, HEIGHT)) continue;
        const [i, j] = pairs[e]!;
        const a = corners[i]!;
        const b = corners[j]!;
        if (!adj.has(a)) adj.set(a, []);
        if (!adj.has(b)) adj.set(b, []);
        adj.get(a)!.push({ to: b, o, e: e as HexEdge });
        adj.get(b)!.push({ to: a, o, e: e as HexEdge });
      }
    }
  }
  const penalty: Record<Terrain, number> = { sea: 99, coastalWaters: 99, coast: 0, plains: 0, forest: 0.3, hills: 1.5, mountains: 6, swamp: 0, desert: 0.5, wasteland: 0.5 };

  // sources: hills next to mountains, spread apart
  const sources: Offset[] = [];
  const cands: Offset[] = [];
  for (let row = 0; row < HEIGHT; row++) {
    for (let col = 0; col < WIDTH; col++) {
      const o = { col, row };
      if (tAt(o) !== 'hills') continue;
      if (([0, 1, 2, 3, 4, 5] as HexEdge[]).some((e) => tAt(neighborOffset(o, e)) === 'mountains')) cands.push(o);
    }
  }
  for (const c of rng.shuffle(cands)) {
    if (sources.length >= 10) break;
    if (sources.every((s) => distance(s, c) >= 7)) sources.push(c);
  }

  for (const src of sources) {
    const corner = hexCorners(src, 2)[rng.int(0, 5)]!;
    const startKey = vkey(corner.x, corner.y);
    if (!adj.has(startKey)) continue;
    const dist = new Map<string, number>([[startKey, 0]]);
    const prev = new Map<string, { from: string; o: Offset; e: HexEdge }>();
    const open: [number, string][] = [[0, startKey]];
    let goal: string | null = null;
    while (open.length > 0) {
      open.sort((a, b) => a[0] - b[0]);
      const [dcur, cur] = open.shift()!;
      if (dcur > (dist.get(cur) ?? Infinity)) continue;
      if (touchesSea.has(cur) && cur !== startKey) {
        goal = cur;
        break;
      }
      for (const nx of adj.get(cur) ?? []) {
        const nb = neighborOffset(nx.o, nx.e);
        const t1 = tAt(nx.o)!;
        const t2 = tAt(nb)!;
        if (t1 === 'sea' || t2 === 'sea') continue;
        const [u, v] = uv(nx.o);
        const cost = 1 + penalty[t1] + penalty[t2] + 0.8 * (fbm(u, v, WORLD_SEED + 41, 10) + 1);
        const nd = dcur + cost;
        if (nd < (dist.get(nx.to) ?? Infinity)) {
          dist.set(nx.to, nd);
          prev.set(nx.to, { from: cur, o: nx.o, e: nx.e });
          open.push([nd, nx.to]);
        }
      }
    }
    if (!goal) continue;
    const steps: { o: Offset; e: HexEdge }[] = [];
    for (let k: string = goal; k !== startKey; ) {
      const p = prev.get(k)!;
      steps.push({ o: p.o, e: p.e });
      k = p.from;
    }
    if (steps.length < 5 || steps.length > 40) continue;
    for (const s of steps) edges.add(s.o, s.e, 'river');
  }
}

// ---------------------------------------------------------------------------
// Scenario specs
// ---------------------------------------------------------------------------

const COLORS = [
  // free 1-10
  '#3b6fd4', '#4fa3e0', '#2e9e6a', '#7cc35a', '#d9b43a', '#f0d878', '#5fc9b8', '#8a9ef0', '#b7d7f5', '#e8e8e0',
  // dark 11-20
  '#b3261e', '#e0533a', '#7a1f4f', '#a645b5', '#5a2a82', '#3a3a3a', '#8c5a2b', '#d1408a', '#6e0e0e', '#c97a2b',
  // neutral 21-25
  '#9c8f6e', '#6f7f6a', '#b0a090', '#5f8f9f', '#a8784f',
];

/** Home positions (u,v) of nations n01..n25 in scenario A. */
const HOMES_A: P[] = [
  [0.2, 0.26], [0.11, 0.34], [0.32, 0.22], [0.43, 0.26], [0.13, 0.62],
  [0.28, 0.4], [0.38, 0.47], [0.24, 0.55], [0.3, 0.66], [0.5, 0.33],
  [0.74, 0.2], [0.86, 0.25], [0.7, 0.33], [0.84, 0.52], [0.66, 0.55],
  [0.88, 0.7], [0.75, 0.73], [0.66, 0.86], [0.84, 0.84], [0.57, 0.71],
  [0.41, 0.8], [0.2, 0.8], [0.52, 0.58], [0.52, 0.89], [0.3, 0.89],
];

/** Scenario B: later era — the dark alliance has pushed west, neutrals have shifted. */
const HOMES_B: P[] = HOMES_A.map(([u, v], i) => {
  if (i < 10) return [Math.max(0.08, u - 0.03), v] as P;
  if (i < 20) return [u - 0.06, v + (i % 2 === 0 ? 0.02 : -0.02)] as P;
  const rot = HOMES_A[20 + ((i - 20 + 2) % 5)]!;
  return [rot[0], rot[1]] as P;
});

interface ScenarioSpec {
  id: string;
  title: string;
  description: string;
  homes: P[];
  seed: number;
  otherPcs: [number, number];
  chars: [number, number];
  armies: [number, number];
  gold: [number, number];
  rankBase: [number, number];
  lordBase: [number, number];
  troopScale: number;
  training: [number, number];
  capitalSize: PcSize[];
  capitalFort: Fortification[];
  sizeWeights: Record<PcSize, number>;
  fortWeights: Record<Fortification, number>;
  heldArtifacts: number;
  placedArtifacts: number;
  independents: number;
  committedNeutrals: Record<string, CommittedAlliance>;
}

const SPECS: ScenarioSpec[] = [
  {
    id: 'scenario-a',
    title: 'Scenario A',
    description: 'Early era: many young nations with small holdings and modest armies.',
    homes: HOMES_A,
    seed: 101,
    otherPcs: [4, 6],
    chars: [4, 5],
    armies: [1, 2],
    gold: [7000, 12000],
    rankBase: [15, 35],
    lordBase: [30, 45],
    troopScale: 1,
    training: [20, 45],
    capitalSize: ['major_town', 'city'],
    capitalFort: ['castle', 'keep'],
    sizeWeights: { camp: 3, village: 5, town: 3, major_town: 1, city: 0 },
    fortWeights: { none: 6, tower: 4, fort: 2, castle: 1, keep: 0, citadel: 0 },
    heldArtifacts: 3,
    placedArtifacts: 4,
    independents: 18,
    committedNeutrals: {},
  },
  {
    id: 'scenario-b',
    title: 'Scenario B',
    description: 'Late era: established nations with large cities, veteran characters and big armies.',
    homes: HOMES_B,
    seed: 202,
    otherPcs: [5, 7],
    chars: [5, 6],
    armies: [2, 3],
    gold: [14000, 24000],
    rankBase: [30, 55],
    lordBase: [45, 65],
    troopScale: 1.9,
    training: [40, 70],
    capitalSize: ['city'],
    capitalFort: ['keep', 'citadel'],
    sizeWeights: { camp: 1, village: 4, town: 4, major_town: 2, city: 1 },
    fortWeights: { none: 3, tower: 4, fort: 3, castle: 2, keep: 1, citadel: 0 },
    heldArtifacts: 5,
    placedArtifacts: 2,
    independents: 10,
    committedNeutrals: { n22: 'free', n24: 'dark' },
  },
];

// ---------------------------------------------------------------------------
// Scenario building
// ---------------------------------------------------------------------------

const pad2 = (n: number): string => String(n).padStart(2, '0');
const SIZE_WORD: Record<PcSize, string> = { camp: 'Camp', village: 'Village', town: 'Town', major_town: 'Major Town', city: 'City' };

function weighted<T extends string>(rng: Rng, w: Record<T, number>): T {
  const entries = Object.entries(w) as [T, number][];
  const total = entries.reduce((s, [, x]) => s + x, 0);
  let r = rng.next() * total;
  for (const [k, x] of entries) {
    r -= x;
    if (r < 0) return k;
  }
  return entries[entries.length - 1]![0];
}

function buildScenario(spec: ScenarioSpec, grid: Terrain[][], baseEdges: EdgeSet): ScenarioBundle {
  const rng = createRng(spec.seed);
  const tAt = (o: Offset): Terrain | undefined => (inBounds(o, WIDTH, HEIGHT) ? grid[o.row]![o.col] : undefined);
  const isLand = (o: Offset): boolean => {
    const t = tAt(o);
    return t !== undefined && t !== 'sea';
  };
  const coastal = (o: Offset): boolean => ([0, 1, 2, 3, 4, 5] as HexEdge[]).some((e) => tAt(neighborOffset(o, e)) === 'sea');
  const occupied = new Set<string>();
  const near = (o: Offset): boolean => hexesInRange(o, 1).some((n) => occupied.has(hexId(n.col, n.row)));

  // nearest good land hex to a (u,v) home
  const allLand: Offset[] = [];
  for (let row = 0; row < HEIGHT; row++) for (let col = 0; col < WIDTH; col++) if (isLand({ col, row })) allLand.push({ col, row });
  const nearestHex = (p: P, ok: (o: Offset) => boolean): Offset => {
    let best: Offset | null = null;
    let bd = Infinity;
    for (const o of allLand) {
      if (!ok(o)) continue;
      const [u, v] = uv(o);
      const d = Math.hypot(u - p[0], v - p[1]);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    if (!best) throw new Error('no land hex found');
    return best;
  };

  const nations: NationDef[] = [];
  const pcs: PcDef[] = [];
  const characters: CharacterDef[] = [];
  const armies: ArmyDef[] = [];
  const names: NamesFile = { scenario: spec.title, nations: {}, characters: {}, pcs: {}, armies: {} };

  const capitals: Offset[] = [];
  for (let i = 0; i < 25; i++) {
    const cap = nearestHex(spec.homes[i]!, (o) => tAt(o) !== 'mountains' && !occupied.has(hexId(o.col, o.row)) && capitals.every((c) => distance(c, o) >= 3));
    capitals.push(cap);
    occupied.add(hexId(cap.col, cap.row));
  }
  const ownerOf = (o: Offset): number => {
    let best = 0;
    let bd = Infinity;
    capitals.forEach((c, i) => {
      const d = distance(c, o);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  };

  const addPc = (o: Offset, nationId: string | null, size: PcSize, fort: Fortification, capital: boolean): PcDef => {
    const id = hexId(o.col, o.row);
    const label = hexLabel(id);
    const pc: PcDef = { id: `pc${label}`, hex: id, nationId, size, fortification: fort };
    pc.loyalty = capital ? rng.int(80, 95) : nationId ? rng.int(45, 80) : rng.int(20, 50);
    if (coastal(o)) {
      if (capital || size === 'city' || size === 'major_town') pc.docks = 'harbor';
      else if (size === 'town' || rng.chance(30)) pc.docks = 'port';
    }
    if (capital) pc.capital = true;
    if (!capital && size === 'camp' && rng.chance(15)) pc.hidden = true;
    pcs.push(pc);
    occupied.add(id);
    names.pcs![pc.id] = `${SIZE_WORD[size]} ${label}`;
    return pc;
  };

  const artifactIds = CATALOGS.artifacts.artifacts.map((a) => a.id);
  const shuffledArtifacts = rng.shuffle(artifactIds);
  const heldPool = shuffledArtifacts.slice(0, spec.heldArtifacts);
  const placedPool = shuffledArtifacts.slice(spec.heldArtifacts, spec.heldArtifacts + spec.placedArtifacts);
  const artifactRecipients = new Set(rng.shuffle([...Array(25).keys()]).slice(0, heldPool.length));
  const spells = CATALOGS.spells.spells;

  for (let i = 0; i < 25; i++) {
    const n = i + 1;
    const nid = `n${pad2(n)}`;
    const alliance: Alliance = i < 10 ? 'free' : i < 20 ? 'dark' : 'neutral';
    const nation: NationDef = {
      id: nid,
      short: `N${pad2(n)}`,
      color: COLORS[i]!,
      alliance,
      playable: true,
      gold: Math.round(rng.int(spec.gold[0], spec.gold[1]) / 100) * 100,
      resources: {
        food: rng.int(15, 30) * 100 * spec.troopScale,
        timber: rng.int(3, 8) * 100,
        ore: rng.int(2, 6) * 100,
        mounts: rng.int(1, 4) * 100,
        leather: rng.int(2, 6) * 100,
        rare: rng.int(0, 3) * 5,
      },
      ai: { personality: rng.pick(['aggressive', 'balanced', 'economic'] as const), difficulty: 'normal' },
    };
    nation.resources.food = Math.round(nation.resources.food);
    const committed = spec.committedNeutrals[nid];
    if (committed) nation.committedAlliance = committed;
    nations.push(nation);
    names.nations![nid] = `Nation ${pad2(n)}`;

    // population centers
    const cap = capitals[i]!;
    const nationPcs: PcDef[] = [addPc(cap, nid, rng.pick(spec.capitalSize), rng.pick(spec.capitalFort), true)];
    const want = rng.int(spec.otherPcs[0], spec.otherPcs[1]);
    const ring = hexesInRange(cap, 6).filter((o) => isLand(o) && distance(o, cap) >= 2 && ownerOf(o) === i);
    const ordered = rng.shuffle(ring).sort((a, b) => (tAt(a) === 'mountains' ? 1 : 0) - (tAt(b) === 'mountains' ? 1 : 0));
    for (const pass of [0, 1]) {
      for (const o of ordered) {
        if (nationPcs.length - 1 >= want) break;
        const id = hexId(o.col, o.row);
        if (occupied.has(id)) continue;
        if (pass === 0 && near(o)) continue;
        const size = weighted(rng, spec.sizeWeights);
        const fort = size === 'camp' ? 'none' : weighted(rng, spec.fortWeights);
        nationPcs.push(addPc(o, nid, size, fort, false));
      }
    }

    // characters (commanders first so each army gets one)
    const charCount = rng.int(spec.chars[0], spec.chars[1]);
    const armyCount = Math.min(rng.int(spec.armies[0], spec.armies[1]), charCount >= 6 ? 3 : 2);
    const roles: string[] = ['lord', 'captain'];
    if (charCount >= 6) roles.push('captain');
    roles.push('emissary', 'mage');
    if (charCount >= 5) roles.push('agent');
    const nationChars: CharacterDef[] = [];
    const armyHexes = [cap, ...rng.shuffle(nationPcs.slice(1).map((p) => parseHexId(p.hex)))];
    roles.slice(0, charCount).forEach((role, k) => {
      const cid = `c${pad2(n)}${pad2(k + 1)}`;
      const r = (): number => rng.int(spec.rankBase[0], spec.rankBase[1]);
      const low = (): number => (rng.chance(40) ? rng.int(5, 20) : 0);
      const ranks: Record<RankKind, number> = { command: low(), agent: low(), emissary: low(), mage: low() };
      if (role === 'lord') {
        ranks.command = rng.int(spec.lordBase[0], spec.lordBase[1]);
        ranks.emissary = Math.max(ranks.emissary, r() - 10);
      } else if (role === 'captain') ranks.command = r();
      else if (role === 'emissary') ranks.emissary = r();
      else if (role === 'agent') ranks.agent = r();
      else ranks.mage = r();
      const atHex = k < armyCount ? armyHexes[k] ?? cap : role === 'emissary' && nationPcs.length > 1 ? parseHexId(rng.pick(nationPcs).hex) : cap;
      const c: CharacterDef = { id: cid, nationId: nid, hex: hexId(atHex.col, atHex.row), ranks };
      c.challenge = 5 + Math.round((ranks.command + ranks.agent) / 4) + rng.int(0, 10);
      if (role === 'agent') c.stealth = rng.int(5, 20);
      if (role === 'mage') {
        const known = rng.shuffle(spells.filter((s) => s.requiredRank.min <= ranks[s.requiredRank.kind])).slice(0, rng.int(1, 3));
        if (known.length > 0) c.spells = known.map((s) => s.id).sort();
      }
      if (k === 0 && (spec.id === 'scenario-b' || i % 2 === 0)) c.champion = true;
      nationChars.push(c);
      characters.push(c);
      names.characters![cid] = `Character ${pad2(n)}-${pad2(k + 1)}`;
    });
    if (artifactRecipients.has(i)) {
      const holder = rng.pick(nationChars);
      holder.artifacts = [heldPool.pop()!];
    }

    // armies
    for (let k = 0; k < armyCount; k++) {
      const cmd = nationChars[k]!;
      const aid = `army${pad2(n)}${k + 1}`;
      const s = spec.troopScale * (k === 0 ? 1 : 0.6);
      const stack = (lo: number, hi: number): { count: number; training: number; weapons: number; armor: number } => ({
        count: Math.round((rng.int(lo, hi) * s) / 10) * 10,
        training: rng.int(spec.training[0], spec.training[1]),
        weapons: rng.int(spec.training[0], spec.training[1] + 10),
        armor: rng.int(spec.training[0] - 10, spec.training[1]),
      });
      const troops: Troops = { heavyInf: stack(100, 300), lightInf: stack(100, 300), archers: stack(50, 150) };
      if (rng.chance(60)) troops.lightCav = stack(50, 150);
      if (spec.troopScale > 1 || rng.chance(30)) troops.heavyCav = stack(50, 200);
      if (rng.chance(50)) troops.levies = stack(100, 300);
      const total = Object.values(troops).reduce((sum, t) => sum + (t?.count ?? 0), 0);
      armies.push({ id: aid, nationId: nid, commanderId: cmd.id, hex: cmd.hex, troops, morale: rng.int(55, 80), food: total * 2 });
      names.armies![aid] = `Army ${pad2(n)}-${k + 1}`;
    }
  }

  // independent PCs scattered in the gaps
  const free = rng.shuffle(allLand.filter((o) => tAt(o) !== 'mountains' && !near(o)));
  for (const o of free) {
    if (pcs.filter((p) => p.nationId === null).length >= spec.independents) break;
    if (near(o)) continue;
    addPc(o, null, rng.pick(['camp', 'village', 'village', 'town'] as PcSize[]), rng.pick(['none', 'none', 'tower'] as Fortification[]), false);
  }

  // ruins / lairs on empty hexes, some holding artifacts
  const flags: { hex: string; flags: HexFlag[] }[] = [];
  const empties = rng.shuffle(allLand.filter((o) => !occupied.has(hexId(o.col, o.row))));
  const artifactPlacements: Record<string, string> = {};
  for (let k = 0; k < Math.max(12, placedPool.length); k++) {
    const o = empties[k]!;
    const id = hexId(o.col, o.row);
    flags.push({ hex: id, flags: [tAt(o) === 'mountains' || tAt(o) === 'wasteland' ? 'lair' : 'ruins'] });
    const art = placedPool[k];
    if (art) artifactPlacements[art] = id;
  }
  flags.sort((a, b) => {
    const pa = parseHexId(a.hex);
    const pb = parseHexId(b.hex);
    return pa.row - pb.row || pa.col - pb.col;
  });

  // roads: capital MST + capital -> own towns
  const edges = new EdgeSet();
  for (const e of baseEdges.list()) for (const f of e.features) edges.add(parseHexId(e.hex), e.edge, f);
  const roadCost: Record<Terrain, number | null> = { sea: null, coastalWaters: null, coast: 1, plains: 1, forest: 2, hills: 2.5, mountains: 7, swamp: 4, desert: 2.5, wasteland: 2.5 };
  const buildRoad = (a: Offset, b: Offset): void => {
    const res = findPath(a, b, {
      bounds: { width: WIDTH, height: HEIGHT },
      cost: (from, to, edge) => {
        const c = roadCost[tAt(to)!];
        if (c === null) return null;
        const reuse = edges.has(from, edge, 'road') ? 0.3 : 1;
        const river = edges.has(from, edge, 'river') ? 1.5 : 0;
        return c * reuse + river;
      },
    });
    if (!res) return;
    for (let k = 0; k + 1 < res.path.length; k++) {
      const from = res.path[k]!;
      const to = res.path[k + 1]!;
      for (let e = 0; e < 6; e++) {
        const nb = neighborOffset(from, e as HexEdge);
        if (nb.col !== to.col || nb.row !== to.row) continue;
        edges.add(from, e as HexEdge, 'road');
        if (edges.has(from, e as HexEdge, 'river')) edges.add(from, e as HexEdge, 'bridge');
      }
    }
  };
  const inTree = new Set<number>([0]);
  while (inTree.size < capitals.length) {
    let best: [number, number, number] = [-1, -1, Infinity];
    for (const a of inTree) {
      for (let b = 0; b < capitals.length; b++) {
        if (inTree.has(b)) continue;
        const d = distance(capitals[a]!, capitals[b]!);
        if (d < best[2]) best = [a, b, d];
      }
    }
    buildRoad(capitals[best[0]]!, capitals[best[1]]!);
    inTree.add(best[1]);
  }
  for (const pc of pcs) {
    if (pc.capital || pc.nationId === null || !(pc.size === 'town' || pc.size === 'major_town' || pc.size === 'city')) continue;
    const ni = Number(pc.nationId.slice(1)) - 1;
    buildRoad(capitals[ni]!, parseHexId(pc.hex));
  }
  // a few fords on river edges without roads
  const edgeList = edges.list();
  for (const e of edgeList) {
    if (e.features.includes('river') && !e.features.includes('road') && rng.chance(10)) edges.add(parseHexId(e.hex), e.edge, 'ford');
  }

  const map: MapFile = {
    width: WIDTH,
    height: HEIGHT,
    terrain: grid.map((r) => r.map((t) => TERRAIN_CHAR[t]).join('')),
    edges: edges.list(),
    flags,
    pcs,
  };
  const scenario: ScenarioFile = {
    id: spec.id,
    description: spec.description,
    startTurn: 1,
    victory: [
      { kind: 'eliminate_alliance', alliance: 'dark' },
      { kind: 'eliminate_alliance', alliance: 'free' },
      { kind: 'victory_points', points: spec.id === 'scenario-a' ? 1900 : 2000 },
      { kind: 'turn_limit', turn: 60 },
    ],
    nations,
    artifactPlacements,
  };
  return { scenario, map, characters: { characters }, armies: { armies }, names };
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

/** JSON with one array element / record entry per line (diff- and hand-friendly). */
function fmt(value: Record<string, unknown>): string {
  const parts = Object.entries(value).map(([k, v]) => {
    let body: string;
    if (Array.isArray(v) && v.length > 0) body = `[\n    ${v.map((x) => JSON.stringify(x)).join(',\n    ')}\n  ]`;
    else if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0) {
      body = `{\n    ${Object.entries(v).map(([kk, vv]) => `${JSON.stringify(kk)}: ${JSON.stringify(vv)}`).join(',\n    ')}\n  }`;
    } else body = JSON.stringify(v);
    return `  ${JSON.stringify(k)}: ${body}`;
  });
  return `{\n${parts.join(',\n')}\n}\n`;
}

function main(): void {
  const grid = generateTerrain();
  const rivers = new EdgeSet();
  generateRivers(grid, rivers, createRng(WORLD_SEED));

  const counts: Record<string, number> = {};
  for (const r of grid) for (const t of r) counts[t] = (counts[t] ?? 0) + 1;
  console.log(grid.map((r, i) => `${String(i).padStart(2)} ${r.map((t) => TERRAIN_CHAR[t]).join('')}`).join('\n'));
  console.log('terrain counts', counts, 'river edges', rivers.list().length);

  let failed = false;
  for (const spec of SPECS) {
    const bundle = buildScenario(spec, grid, rivers);
    const problems = validateScenarioBundle(bundle, CATALOGS, RULES);
    if (problems.length > 0) {
      failed = true;
      console.error(`${spec.id}: ${problems.length} problems\n  ${problems.slice(0, 40).join('\n  ')}`);
      continue;
    }
    buildGameState(bundle, CATALOGS, RULES, 'n01', 1);
    const warnings = missingNameWarnings(bundle, CATALOGS);
    if (warnings.length > 0) console.warn(`${spec.id}: ${warnings.length} name warnings`);
    const dir = join(ROOT, 'tests', 'fixtures', 'scenarios', spec.id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'scenario.json'), fmt(bundle.scenario as unknown as Record<string, unknown>));
    writeFileSync(join(dir, 'map.json'), fmt(bundle.map as unknown as Record<string, unknown>));
    writeFileSync(join(dir, 'characters.json'), fmt(bundle.characters as unknown as Record<string, unknown>));
    writeFileSync(join(dir, 'armies.json'), fmt(bundle.armies as unknown as Record<string, unknown>));
    writeFileSync(join(dir, 'names.json'), fmt(bundle.names as unknown as Record<string, unknown>));
    const indep = bundle.map.pcs.filter((p) => p.nationId === null).length;
    console.log(
      `${spec.id}: ${bundle.scenario.nations.length} nations, ${bundle.map.pcs.length} pcs (${indep} independent), ` +
        `${bundle.characters.characters.length} characters, ${bundle.armies.armies.length} armies, ${bundle.map.edges.length} edge entries`,
    );
  }
  if (failed) process.exit(1);
}

main();
