import type { HexEdge, Terrain } from '../../engine/types';
import { hexToPixel, neighborOffset, pixelToHex } from '../../engine/hex';
import { BASE, GROUNDS, hash2, Px } from './sprites';
import { broadleaf, conifer, relief, type Foliage, type Site } from './terrainArt';
import type { TerrainStyle } from './theme';
import { CURRENT, type Sample } from './rivers';

/**
 * The land painted as one continuous picture instead of a stamp per hex.
 * Each pixel blends the seven nearest hexes, so borders wander, ranges join up and
 * woods share a canopy. Mountains are a height field seen from the south.
 * Runs in a worker (landWorker.ts), one square chunk at a time. No DOM in here.
 */
export interface LandHex { col: number; row: number; terrain: Terrain; style: TerrainStyle; town: boolean; roads: HexEdge[] }
export interface LandTable { id: string; season: string; hexes: LandHex[]; rivers: Sample[][] }

type RGB = readonly [number, number, number];
interface Peak { x: number; y: number; h: number; r: number; seed: number; round: boolean }
interface Cell { x: number; y: number; info: LandHex; k: number; peaks: Peak[]; near: Cell[]; paths: [number, number][] }

const KINDS: Terrain[] = ['sea', 'coastalWaters', 'coast', 'plains', 'forest', 'hills', 'mountains', 'swamp', 'desert', 'wasteland'];
const SEA = 0, SHALLOW = 1, FOREST = 4, HILLS = 5, MOUNTAINS = 6, SWAMP = 7;
export const SIZE = 384, FRAMES = 4;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bay = (x: number, y: number) => (BAYER[(y & 3) * 4 + (x & 3)]! + .5) / 16 - .5;
const rgb = (c: string): RGB => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) as unknown as RGB;
const ramp = (s: string) => s.split(' ').map(rgb);
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (v: number, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number, s: number) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177) | 0;
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
};
/** Value noise that remembers the last lattice square per seed: neighbouring pixels nearly always share it. */
const NX = new Float64Array(256).fill(NaN), NY = new Float64Array(256), NS = new Float64Array(256), NV = new Float64Array(1024);
function vnoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), k = seed & 255, o = k * 4;
  if (NX[k] !== x0 || NY[k] !== y0 || NS[k] !== seed) {
    NX[k] = x0; NY[k] = y0; NS[k] = seed;
    NV[o] = hash2(x0, y0, seed); NV[o + 1] = hash2(x0 + 1, y0, seed); NV[o + 2] = hash2(x0, y0 + 1, seed); NV[o + 3] = hash2(x0 + 1, y0 + 1, seed);
  }
  const fx = x - x0, fy = y - y0, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), a = NV[o]!, b = NV[o + 1]!, c = NV[o + 2]!;
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + NV[o + 3]!) * sx * sy;
}
const tone = <T>(r: readonly T[], v: number, x: number, y: number): T => r[clamp(Math.floor(v * r.length + bay(x, y) * .9), 0, r.length - 1)]!;

const ROCK = ramp('#2b2a3f #41405a #5f5b70 #8b8184 #b9a897 #e2cfaa #f8ecc9');
const ASHROCK = ramp('#150f19 #251823 #3c232c #5c3232 #854839 #b06a48 #d99561');
const SNOW = ramp('#5d79ad #86a5cf #b7d0e6 #e6f1f5 #fffdf0');
const DOWN = ramp('#54562f #70703a #8f8b45 #b0a754 #cfc46b #ebe08e');
/** Hills under snow: the grass shows only in the shaded folds. */
const SNOWDOWN = ramp('#5c6b70 #7f9190 #a9bab6 #cddad6 #e8f0ec #fffdf4');
const SAND = ramp('#a98a55 #c9ab6c #e3ca8b #f6e5b1');
const WATER = ramp('#16385a #1b466c #22587e #2c6e90 #3d8b9f #5dabab #8fcdb9');
const FOAM = rgb('#f4fff0'), FOAM2 = rgb('#a9dcd0');

const grounds = new Map<string, RGB[]>();
function ground(terrain: Terrain, style: TerrainStyle, autumn: boolean): RGB[] {
  const id = terrain + style + autumn;
  let r = grounds.get(id);
  if (!r) {
    const [a, b, c] = (terrain === 'forest' && style === 'plain' ? autumn ? ['#5b3f28', '#76532f', '#936c37'] : ['#26472c', '#33592f', '#456f36'] : GROUNDS[style] ?? BASE[terrain]).map(rgb) as [RGB, RGB, RGB];
    r = [mix(a, [30, 34, 60], .24), a, mix(a, b, .6), b, mix(b, c, .6), c, mix(c, [255, 244, 190], .28)];
    grounds.set(id, r);
  }
  return r;
}

interface Stamp { w: number; h: number; ox: number; oy: number; data: Uint8ClampedArray }
const stamps = new Map<string, Stamp>();
function tree(leaf: Foliage, pine: boolean, variant: number, R: number): Stamp {
  const id = `${leaf}|${pine}|${variant}|${R}`;
  let s = stamps.get(id);
  if (!s) {
    const h = R * (pine ? .56 : .5) * (.82 + variant * .09);
    const w = Math.ceil(h * 1.3) + 4, tall = Math.ceil(h * 1.25) + 4, ox = Math.floor(w / 2) - 1, oy = tall - 4 - Math.ceil(h * .1);
    const ctx = new OffscreenCanvas(w, tall).getContext('2d', { willReadFrequently: true })! as unknown as CanvasRenderingContext2D;
    let seed = variant * 77 + 5;
    const site: Site = { p: new Px(ctx), ox, oy, R, u: R / 10, wind: 0, small: false, rnd: () => hash(seed++, variant, 3), scatter: () => [] };
    (pine ? conifer : broadleaf)(site, ox, oy, h, leaf);
    s = { w, h: tall, ox, oy, data: ctx.getImageData(0, 0, w, tall).data };
    stamps.set(id, s);
  }
  return s;
}

export function survey(land: LandTable) {
  const key = (col: number, row: number) => (row + 8) * 4096 + col + 8;
  const table = new Map(land.hexes.map(x => [key(x.col, x.row), x]));
  const cells = new Map<number, Cell | null>();
  const cell = (col: number, row: number): Cell | null => {
    const id = key(col, row);
    let c = cells.get(id);
    if (c === undefined) {
      const info = table.get(id);
      c = null;
      if (info) {
        const { x, y } = hexToPixel({ col, row }, 1);
        c = { x, y, info, k: KINDS.indexOf(info.terrain), peaks: [], near: [], paths: info.roads.map(e => { const a = -Math.PI / 3 + e * Math.PI / 3; return [Math.cos(a) * .87, Math.sin(a) * .87]; }) };
        const rnd = (n: number) => hash(col, row, n);
        if (c.k === MOUNTAINS) {
          // Main summits stand off the centre; saddles between neighbours carry the ridge on.
          const main = info.town ? .5 : 1;
          c.peaks.push({ x: x + (rnd(1) - .5) * .5, y: y + (rnd(2) - .5) * .4 + (info.town ? -.45 : .08), h: (1 + rnd(3) * .5) * main, r: .78, seed: rnd(4) * 9, round: false });
          for (const e of [0, 1, 2] as const) {
            const n = neighborOffset({ col, row }, e), other = table.get(key(n.col, n.row));
            if (other?.terrain !== 'mountains') continue;
            const q = hexToPixel(n, 1);
            c.peaks.push({ x: (x + q.x) / 2 + (rnd(5 + e) - .5) * .4, y: (y + q.y) / 2 + (rnd(9 + e) - .5) * .4, h: .55 + rnd(13 + e) * .5, r: .58, seed: rnd(17 + e) * 9, round: false });
          }
          for (let i = 0; i < 2; i++) c.peaks.push({ x: x + (rnd(20 + i) - .5) * 1.3, y: y + .3 + (rnd(24 + i) - .5) * .7, h: .3 + rnd(28 + i) * .25, r: .4, seed: rnd(31 + i) * 9, round: false });
        } else if (c.k === HILLS) for (let i = 0; i < 5; i++) {
          c.peaks.push({ x: x + (rnd(i) - .5) * 1.5, y: y + (rnd(i + 9) - .5) * 1.4, h: .3 + rnd(i + 18) * .3, r: .44 + rnd(i + 27) * .24, seed: rnd(i + 36) * 9, round: true });
        }
      }
      cells.set(id, c);
    }
    return c;
  };
  let last: Cell | null = null;
  return (wx: number, wy: number): Cell | null => {
    // Well inside the last hex: no need to look it up again.
    if (last && (wx - last.x) ** 2 + (wy - last.y) ** 2 < .74) return last;
    const o = pixelToHex({ x: wx, y: wy }, 1), c = cell(o.col, o.row);
    if (c && !c.near.length) {
      c.near.push(c);
      for (let e = 0; e < 6; e++) { const n = neighborOffset(o, e as HexEdge), q = cell(n.col, n.row); if (q) c.near.push(q); }
    }
    last = c;
    return c;
  };
}
export type Survey = ReturnType<typeof survey>;

/** 0 in a town square or on a road, rising to 1 in open country. */
function wild(c: Cell, wx: number, wy: number): number {
  let open = 1;
  for (const n of c.near) {
    const dx = wx - n.x, dy = wy - n.y, d2 = dx * dx + dy * dy;
    if (d2 > 1.7) continue;
    if (n.info.town) open = Math.min(open, smooth(.36, .74, Math.hypot(dx, dy * 1.15)));
    for (const [ex, ey] of n.paths) {
      const t = clamp((dx * ex + dy * ey) / .757), d = Math.hypot(dx - ex * t, dy - ey * t);
      open = Math.min(open, smooth(.08, .3, d));
    }
  }
  return open;
}

export interface Chunk { land: ImageBitmap; water: ImageBitmap[]; river: ImageBitmap[] }

/** How far a river's banks and its valley reach from the water, in hexes. */
const BANK = .055, VALLEY = .3;
/** For each pixel near a river: distance to the water's edge (below 0: in it), place along the current and across it. */
function riverbed(lines: Sample[][], x0: number, y0: number, w: number, h: number, R: number) {
  let edge: Float32Array | undefined, run!: Float32Array, across!: Float32Array;
  for (const l of lines) for (let n = 1; n < l.length; n++) {
    const a = l[n - 1]!, b = l[n]!, reach = Math.max(a.half, b.half) + VALLEY;
    const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - reach) * R - x0)), i1 = Math.min(w - 1, Math.ceil((Math.max(a.x, b.x) + reach) * R - x0));
    const j0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - reach) * R - y0)), j1 = Math.min(h - 1, Math.ceil((Math.max(a.y, b.y) + reach) * R - y0));
    if (i0 > i1 || j0 > j1) continue;
    if (!edge) { edge = new Float32Array(w * h).fill(9); run = new Float32Array(w * h); across = new Float32Array(w * h); }
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy || 1e-9, len = Math.sqrt(len2);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = (x0 + i) / R - a.x, py = (y0 + j) / R - a.y, t = clamp((px * dx + py * dy) / len2);
      const d = Math.hypot(px - dx * t, py - dy * t) - (a.half + (b.half - a.half) * t), p = j * w + i;
      if (d < edge[p]!) { edge[p] = d; run[p] = a.run + (b.run - a.run) * t; across[p] = (px * dy - py * dx) / len; }
    }
  }
  return edge && { edge, run, across };
}

export function paint(land: LandTable, find: Survey, X: number, Y: number, R: number): Chunk {
  const pad = Math.ceil(R * .5), below = Math.ceil(R * 1.75), w = SIZE + pad * 2, h = SIZE + pad + below;
  const autumn = land.season === 'Autumn';
  const height = new Float32Array(w * h), kind = new Uint8Array(w * h).fill(255), wet = new Float32Array(w * h), open = new Float32Array(w * h);
  const owner: (Cell | null)[] = new Array(w * h).fill(null);
  const weight = new Float32Array(10), best: (Cell | null)[] = new Array(10).fill(null), top = new Float32Array(10);
  const x0 = X * SIZE - pad, y0 = Y * SIZE - pad;
  const bed = riverbed(land.rivers, x0, y0, w, h, R);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const gx = x0 + i, gy = y0 + j, bx = gx / R, by = gy / R, p = j * w + i;
    if (!find(bx, by)) continue;
    // Borders wander by up to a fifth of a hex.
    const wx = bx + (vnoise(bx * 1.9, by * 1.9, 3) - .5) * .42 + (vnoise(bx * 6, by * 6, 5) - .5) * .13;
    const wy = by + (vnoise(bx * 1.9, by * 1.9, 7) - .5) * .42 + (vnoise(bx * 6, by * 6, 9) - .5) * .13;
    const c = find(wx, wy) ?? find(bx, by)!;
    weight.fill(0); top.fill(0);
    let sum = 0;
    for (const n of c.near) {
      const g = Math.exp(-((wx - n.x) ** 2 + (wy - n.y) ** 2) / .4);
      weight[n.k]! += g; sum += g;
      if (g > top[n.k]!) { top[n.k] = g; best[n.k] = n; }
    }
    const water = (weight[SEA]! + weight[SHALLOW]!) / sum;
    let k = -1, high = -1;
    const grit = bay(gx, gy) * .1 + (hash(gx >> 1, gy >> 1, 1) - .5) * .12;
    for (let q = 0; q < 10; q++) if (weight[q]! > 0 && (water >= .5) === q < 2) {
      const v = weight[q]! / sum + (q & 1 ? grit : -grit);
      if (v > high) { high = v; k = q; }
    }
    if (k < 0) k = c.k;
    kind[p] = k; owner[p] = best[k] ?? c; wet[p] = water;
    // No trees in the river, and it lies in a valley.
    const free = wild(c, bx, by) * (bed ? smooth(.02, VALLEY, bed.edge[p]!) : 1);
    open[p] = free;
    if (water >= .5) continue;
    const rise = (weight[MOUNTAINS]! + weight[HILLS]!) / sum;
    if (rise < .12) continue;
    let e = 0;
    for (const n of c.near) for (const m of n.peaks) {
      const dx = bx - m.x, dy = (by - m.y) * 1.12, d = Math.sqrt(dx * dx + dy * dy);
      if (d > m.r * 1.3) continue;
      if (m.round) { const t = d / m.r; if (t < 1) e = Math.max(e, m.h * (1 - t * t) ** 1.4); continue; }
      // Spurs run down from the summit like the ribs of an umbrella.
      const a = Math.atan2(dy, dx), rib = Math.abs(Math.sin(a * 2.5 + m.seed + d * 1.5)) * .34 + Math.abs(Math.sin(a * 6 - m.seed + d * 5)) * .12;
      e = Math.max(e, m.h * (1 - d / m.r * (.78 + rib)));
    }
    if (e > 0) {
      const crag = weight[MOUNTAINS]! > weight[HILLS]! ? (vnoise(bx * 6, by * 6, 21) - .5) * .13 : 0;
      height[p] = Math.max(0, e + crag * Math.min(1, e * 3)) * smooth(.12, .5, rise) * (.12 + .88 * free);
    }
  }
  // Paint the ground from north to south, so nearer slopes hide what lies behind them.
  const out = new Uint8ClampedArray(w * h * 4), depth = new Int32Array(w * h).fill(-1);
  const put = (x: number, y: number, c: RGB, a = 1) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const q = (y * w + x) * 4;
    out[q] = out[q]! + (c[0] - out[q]!) * a; out[q + 1] = out[q + 1]! + (c[1] - out[q + 1]!) * a; out[q + 2] = out[q + 2]! + (c[2] - out[q + 2]!) * a; out[q + 3] = 255;
  };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const p = j * w + i, k = kind[p]!;
    if (k === 255 || k < 2) continue;
    const gx = x0 + i, gy = y0 + j, bx = gx / R, by = gy / R, cell = owner[p]!, H = height[p]!, style = cell.info.style;
    const L = height[i > 2 ? p - 3 : p]!, E = height[i < w - 3 ? p + 3 : p]!, N = height[j > 2 ? p - 3 * w : p]!, Z = height[j < h - 3 ? p + 3 * w : p]!;
    const sx = (E - L) * R / 6, sy = (Z - N) * R / 6;
    const light = clamp(.5 + (sx * .62 - sy * .2) / Math.sqrt(1 + (sx * sx + sy * sy) * .55) * .62);
    const field = vnoise(bx * 1.3, by * 1.3, 40) * .5 + vnoise(bx * 4.5, by * 4.5, 41) * .3 + vnoise(bx * 13, by * 13, 42) * .2;
    let c: RGB;
    if (wet[p]! > .37 && H < .12 && k !== SWAMP) {
      c = style === 'tundra' ? tone(SNOW, wet[p]! > .468 ? .2 : .5 + field * .5 - (wet[p]! - .37) * 2, gx, gy)
        : wet[p]! > .468 ? SAND[0]! : tone(SAND, .35 + field * .6 - (wet[p]! - .37), gx, gy);
    } else if (k === MOUNTAINS && H > .07 + field * .1) {
      const ash = style === 'ash';
      const line = (style === 'caradhras' ? .1 : style === 'tundra' ? .42 : .74) + (field - .5) * .4 + (light < .5 ? .08 : 0);
      c = !ash && H > line ? tone(SNOW, .12 + light * .92, gx, gy)
        : tone(ash ? ASHROCK : ROCK, light * .92 + (vnoise(bx * 11, by * 4 - H * 9, 50) - .5) * .16 - (H < .2 ? .1 : 0), gx, gy);
    } else if (k === HILLS || H > .05 && k !== MOUNTAINS) {
      const track = Math.abs((H * 13 + field * .8) % 1 - .5) < .07 ? -.07 : 0;
      c = tone(style === 'tundra' ? SNOWDOWN : DOWN, .1 + light * .72 + (field - .5) * .3 + Math.min(.12, H * .3) + track, gx, gy);
    } else {
      const g = ground(cell.info.terrain, style, autumn);
      c = relief(cell.info.terrain, style, bx, by, gx, gy, .5, 0, vnoise) ?? tone(g, .08 + field * .84 + (light - .5) * .8, gx, gy);
      // Snow lies in drifts over the frozen ground.
      if (style === 'tundra' && (k === 3 || k === 2) && field + bay(gx, gy) * .1 > .47) c = tone(SNOW, .38 + (field - .47) * 2.2 + (light - .5) * .8, gx, gy);
      // Blades of grass, in loose drifts.
      else if (k === 3 && field > .4) {
        const t = hash(gx >> 1, gy, 60);
        if (t < .035) c = g[1]!; else if (hash(gx >> 1, gy + 1, 60) < .035) c = g[6]!;
        else if (field > .56 && hash(gx, gy, 61) < .012) c = rgb(['#fff6cf', '#f0a35c', '#fbe05e', '#d6b2e6'][Math.floor(vnoise(bx * .8, by * .8, 62) * 3.99)]!);
      }
    }
    const lift = Math.round(H * R), under = j + 1 < h ? Math.round(height[p + w]! * R) : lift;
    const from = j - lift, to = Math.max(from, j + 1 - under - 1);
    for (let y = from; y <= to; y++) if (y >= 0 && y < h) { put(i, y, c); depth[y * w + i] = j; }
  }
  // Trees, back to front.
  const step = .235, c0 = Math.floor(x0 / R / step), c1 = Math.ceil((x0 + w) / R / step);
  for (let r = Math.floor(y0 / R / step * 1.35), end = (y0 + h) / R / step * 1.35; r < end; r++) {
    const row: [number, number, number, number][] = [];
    for (let q = c0; q < c1; q++) row.push([(q + .5 * (r & 1) + hash(q, r, 70) * .7) * step, (r + hash(q, r, 71) * .7) * step / 1.35, q, r]);
    row.sort((a, b) => a[1] - b[1]);
    for (const [tx, ty, q] of row) {
      const i = Math.round(tx * R - x0), j = Math.round(ty * R - y0);
      if (i < 0 || j < 0 || i >= w || j >= h) continue;
      const p = j * w + i, k = kind[p]!;
      if (k === 255 || k < 2 || wet[p]! > .4 || open[p]! < .5) continue;
      const roll = hash(q, r, 72), H = height[p]!, style = owner[p]!.info.style;
      const thick = vnoise(tx * .9, ty * .9, 73);
      const grows = k === FOREST ? .97 : k === 3 && style !== 'rohan' ? (thick > .66 ? .5 : .012) : k === HILLS ? (thick > .76 ? .2 : .01) : k === MOUNTAINS && H < .22 && style !== 'ash' ? .3 : 0;
      if (roll > grows) continue;
      const frost = style === 'tundra';
      const pine = frost ? true : style === 'lorien' || style === 'fangorn' ? false : k === MOUNTAINS || hash(q, r, 74) < (style === 'mirkwood' ? .8 : vnoise(tx * .7, ty * .7, 75) > .55 ? .8 : .12);
      const tint = hash(q, r, 76);
      const leaf: Foliage = frost ? 'frost' : style === 'lorien' ? 'gold' : style === 'mirkwood' || style === 'fangorn' && tint < .6 ? 'gloom' : pine ? 'pine'
        : autumn && k === FOREST ? (tint < .5 ? 'gold' : 'red') : tint < .66 ? 'green' : 'olive';
      const s = tree(leaf, pine, Math.floor(hash(q, r, 77) * 5), R), foot = j - Math.round(H * R);
      for (let b = 0; b < s.h; b++) for (let a = 0; a < s.w; a++) {
        const alpha = s.data[(b * s.w + a) * 4 + 3]!;
        if (!alpha) continue;
        const x = i + a - s.ox, y = foot + b - s.oy;
        if (x < 0 || y < 0 || x >= w || y >= h || depth[y * w + x]! > j + 3 || depth[y * w + x]! < 0) continue;
        const o = (b * s.w + a) * 4;
        put(x, y, [s.data[o]!, s.data[o + 1]!, s.data[o + 2]!], alpha / 255);
      }
    }
  }
  const sheet = (data: Uint8ClampedArray) => {
    const canvas = new OffscreenCanvas(SIZE, SIZE);
    const ctx = canvas.getContext('2d')!, image = ctx.createImageData(SIZE, SIZE);
    for (let y = 0; y < SIZE; y++) image.data.set(data.subarray(((y + pad) * w + pad) * 4, ((y + pad) * w + pad + SIZE) * 4), y * SIZE * 4);
    ctx.putImageData(image, 0, 0);
    return canvas.transferToImageBitmap();
  };
  const water: ImageBitmap[] = [];
  /** Above 0: pack ice. It crowds the shore and thins out to open water at the edge of the frozen sea. */
  const pack = (cell: Cell, bx: number, by: number, v: number): number => {
    let cold = 0, sum = 0;
    for (const n of cell.near) {
      const g = Math.exp(-((bx - n.x) ** 2 + (by - n.y) ** 2) / .4);
      sum += g; if (n.info.style === 'tundra') cold += g;
    }
    if (!cold) return -1;
    const crack = Math.abs(vnoise(bx * 2.3, by * 3.1, 91) - .5) < .035 ? .3 : 0;
    return vnoise(bx * 1.2, by * 1.7, 90) * .6 + vnoise(bx * 5, by * 7, 92) * .4 + (1 - v) * .5 - crack - .52 - (1 - cold / sum) * .7;
  };
  let any = false;
  for (let p = 0; p < kind.length && !any; p++) any = kind[p]! < 2;
  if (any) for (let f = 0; f < FRAMES; f++) {
    const sea = new Uint8ClampedArray(w * h * 4), turn = f / FRAMES * Math.PI * 2;
    for (let j = pad; j < pad + SIZE; j++) for (let i = pad; i < pad + SIZE; i++) {
      const p = j * w + i;
      if (kind[p]! > 1) continue;
      const gx = x0 + i, gy = y0 + j, bx = gx / R, by = gy / R, v = wet[p]!;
      const slow = vnoise(bx * 1.1, by * 1.6, 80), sway = Math.sin(turn + slow * 9);
      let c = tone(WATER, clamp((kind[p] === SEA ? .12 : .42) + (1 - v) * 1 + (slow - .5) * .3 + (vnoise(bx * 5 + sway * .1, by * 11, 81) - .5) * .22), gx, gy);
      const chop = vnoise(bx * 4.5 + Math.cos(turn) * .16, by * 17 + Math.sin(turn) * .2, 82);
      if (chop > .84) c = mix(c, FOAM2, .55); else if (chop < .14) c = mix(c, WATER[0]!, .35);
      // Surf breaks on the beach, draws back, and a second line follows it in.
      const edge = v - .5 - (vnoise(bx * 7, by * 7, 83) - .5) * .05, surf = .035 + .022 * sway;
      if (edge < surf - .012) c = bay(gx, gy) < 0 ? FOAM2 : WATER[6]!;
      else if (edge < surf + .012) c = FOAM;
      else if (Math.abs(edge - .13 - .025 * Math.sin(turn + slow * 9 + 1.6)) < .007 && vnoise(bx * 6, by * 6, 84) > .4) c = FOAM2;
      const cell = owner[p]!, ice = pack(cell, bx, by, v);
      if (ice > 0) c = pack(cell, bx, by + 2.5 / R, v) > 0 ? tone(SNOW, .5 + Math.min(.4, ice * 2) + (slow - .5) * .3, gx, gy) : SNOW[0]!;
      else if (ice > -.08) c = mix(c, SNOW[1]!, .45);
      const o = p * 4;
      sea[o] = c[0]; sea[o + 1] = c[1]; sea[o + 2] = c[2]; sea[o + 3] = 255;
    }
    water.push(sheet(sea));
  }
  const river: ImageBitmap[] = [];
  let runs = !!bed;
  if (bed) for (let f = 0; f < FRAMES && runs; f++) {
    runs = false;
    const sheetData = new Uint8ClampedArray(w * h * 4), t = f / FRAMES;
    for (let j = pad; j < pad + SIZE; j++) for (let i = pad; i < pad + SIZE; i++) {
      const p = j * w + i;
      // It ends where the lake or the sea begins.
      if (bed.edge[p]! > BANK * 2 || kind[p]! < 2 || kind[p] === 255) continue;
      const gx = x0 + i, gy = y0 + j, bx = gx / R, by = gy / R, o = p * 4, cell = owner[p]!, frost = cell.info.style === 'tundra';
      const d = bed.edge[p]! + (vnoise(bx * 9, by * 9, 95) - .5) * .035;
      let c: RGB, a = 1;
      if (d > 0) {
        // The bank: wet earth at the brink, then sand and grit that thin out into the grass.
        const lip = 1.3 / R, width = BANK * (.35 + vnoise(bx * 4, by * 4, 96) * 1.1);
        if (d < lip) c = mix([out[o]!, out[o + 1]!, out[o + 2]!], [42, 34, 30], .62);
        else if (d < width + bay(gx, gy) * .03) c = frost ? SNOW[3]! : tone(SAND, .2 + d / width * .5, gx, gy);
        else continue;
        if (d >= lip) a = .72;
      } else {
        const run = bed.run[p]!, side = bed.across[p]!, deep = -d;
        c = tone(WATER, .74 - Math.min(.42, deep * 5.5) + (vnoise(bx * 3, by * 3, 97) - .5) * .16, gx, gy);
        // Threads of current: two copies of one pattern slide downstream and hand over to each other, so the loop has no seam.
        const beat = 1 / (CURRENT * FRAMES / 4), thread = (u: number) => vnoise(u * beat, side * 30 + Math.sin(run * 5) * .5, 98) * .75 + vnoise(u * beat * 2, side * 55, 99) * .25;
        const v = thread(run - t / beat) * (1 - t) + thread(run - (t - 1) / beat) * t;
        const rough = Math.min(.12, height[p]! * .3) + (kind[p] === MOUNTAINS ? .1 : kind[p] === HILLS ? .04 : 0);
        if (v > .73 - rough) c = FOAM; else if (v > .62 - rough) c = FOAM2; else if (v < .33) c = mix(c, WATER[1]!, .5);
        // Ripples lap at the brink; in the north the edges stay frozen.
        if (deep < 1.2 / R) c = frost ? SNOW[3]! : v > .5 ? FOAM2 : WATER[5]!;
      }
      runs = true;
      sheetData[o] = c[0]; sheetData[o + 1] = c[1]; sheetData[o + 2] = c[2]; sheetData[o + 3] = a * 255;
    }
    if (runs) river.push(sheet(sheetData));
  }
  return { land: sheet(out), water, river };
}
