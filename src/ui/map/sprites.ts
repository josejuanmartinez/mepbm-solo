/**
 * Pixel-art sprites for the map, painted procedurally into small offscreen
 * canvases and cached per (kind, colour, zoom bucket). Terrain tiles are dithered
 * hexes with hand-drawn style details (trees, mounds, peaks, reeds, dunes, cracks,
 * waves); population centres are little settlements by size with fortification
 * walls and a banner in the owner's colour; armies are standards and characters
 * are small figures. All art is original and generated in code.
 *
 * Geometry: a sprite stores its canvas plus the canvas pixel (ox, oy) that sits on
 * the anchor point and `r` = canvas px per hex radius, so it can be drawn in world
 * units (hex radius = 1) at any zoom.
 */
import type { Fortification, PcSize, Terrain } from '../../engine/types';
import { ICONS, PALETTE } from '../icons';

const SQ3 = Math.sqrt(3);

/** Art resolutions (canvas px per hex radius). Above the largest one sprites are upscaled with nearest-neighbour (chunky pixels). */
export const ART_BUCKETS = [8, 12, 17, 24, 34, 46] as const;

/** Smallest art bucket that covers `devicePx` (hex radius in device pixels); the largest bucket beyond that. */
export function artBucket(devicePx: number): number {
  for (const b of ART_BUCKETS) if (b >= devicePx) return b;
  return ART_BUCKETS[ART_BUCKETS.length - 1]!;
}

export const TILE_VARIANTS = 4;
/** Terrain tiles extend slightly beyond the hex so neighbouring tiles leave no seams. */
export const TILE_OVERDRAW = 1.07;

export interface Sprite {
  canvas: HTMLCanvasElement;
  ox: number;
  oy: number;
  r: number;
}

/** Normalised pointy-top hex distance: 1 on the hex border, < 1 inside. */
export function hexMetric(x: number, y: number, r: number): number {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  return Math.max(ax, 0.5 * ax + (SQ3 / 2) * ay) / ((SQ3 / 2) * r);
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x: number, y: number): number => (BAYER[(y & 3) * 4 + (x & 3)]! + 0.5) / 16;

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function vnoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function rand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Shade a hex colour: f < 0 darkens, f > 0 lightens. */
export function shade(c: string, f: number): string {
  const [r, g, b] = hexToRgb(c);
  const t = f < 0 ? 0 : 255;
  const k = Math.abs(f);
  const ch = (v: number): string => Math.round(v + (t - v) * k).toString(16).padStart(2, '0');
  return `#${ch(r)}${ch(g)}${ch(b)}`;
}

function newCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D not supported');
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

/** Pixel drawing helpers bound to a context (all coordinates rounded to whole pixels). */
class Px {
  constructor(readonly ctx: CanvasRenderingContext2D) {}
  rect(x: number, y: number, w: number, h: number, col: string): void {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    this.ctx.fillStyle = col;
    this.ctx.fillRect(x0, y0, Math.max(1, Math.round(x + w) - x0), Math.max(1, Math.round(y + h) - y0));
  }
  /** Filled ellipse by scanlines. */
  oval(cx: number, cy: number, rx: number, ry: number, col: string): void {
    this.ctx.fillStyle = col;
    const r = Math.max(0.5, ry);
    for (let yy = Math.ceil(-r); yy <= Math.floor(r); yy++) {
      const hw = rx * Math.sqrt(Math.max(0, 1 - (yy * yy) / (r * r)));
      const x0 = Math.round(cx - hw);
      const x1 = Math.round(cx + hw);
      this.ctx.fillRect(x0, Math.round(cy + yy), Math.max(1, x1 - x0), 1);
    }
  }
  /** Triangle with apex at (cx, top) and base [cx-hw, cx+hw] at y = base; `split` paints the right half in col2. */
  tri(cx: number, top: number, base: number, hw: number, col: string, col2?: string): void {
    const t = Math.round(top);
    const b = Math.round(base);
    const h = Math.max(1, b - t);
    for (let y = t; y <= b; y++) {
      const w = hw * ((y - t + 0.5) / h);
      const x0 = Math.round(cx - w);
      const x1 = Math.max(x0 + 1, Math.round(cx + w));
      if (col2) {
        const mid = Math.round(cx);
        this.ctx.fillStyle = col;
        this.ctx.fillRect(x0, y, Math.max(1, mid - x0), 1);
        this.ctx.fillStyle = col2;
        this.ctx.fillRect(mid, y, Math.max(1, x1 - mid), 1);
      } else {
        this.ctx.fillStyle = col;
        this.ctx.fillRect(x0, y, x1 - x0, 1);
      }
    }
  }
  /** Raster a palette grid (icons.ts format) at integer scale with its top-left at (x, y). */
  grid(rows: readonly string[], x: number, y: number, s: number): void {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const col = PALETTE[row[i]!];
        if (!col) continue;
        this.ctx.fillStyle = col;
        this.ctx.fillRect(Math.round(x) + i * s, Math.round(y) + j * s, s, s);
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Terrain tiles
// ---------------------------------------------------------------------------

/** Dithered base shades per terrain (dark, mid, light) — muted, parchment-tinted. */
const BASE: Record<Terrain, [string, string, string]> = {
  sea: ['#2c5563', '#36616d', '#416c76'],
  coast: ['#4a7d81', '#558889', '#619392'],
  plains: ['#9b9f58', '#adb069', '#c0bd7b'],
  forest: ['#4f6a35', '#5b783c', '#688645'],
  hills: ['#9c8455', '#ae9765', '#c1aa77'],
  mountains: ['#857a6b', '#968b7b', '#a59b8b'],
  swamp: ['#5b6744', '#67734e', '#737e58'],
  desert: ['#d2b97f', '#ddc68c', '#e8d3a0'],
  wasteland: ['#7b6b57', '#887761', '#95846c'],
};

const TERRAIN_SEED: Record<Terrain, number> = { sea: 11, coast: 23, plains: 37, forest: 41, hills: 53, mountains: 67, swamp: 79, desert: 83, wasteland: 97 };

const tileCache = new Map<string, Sprite>();
const fogCache = new Map<number, Sprite>();
const pcCache = new Map<string, Sprite>();
const unitCache = new Map<string, Sprite>();

export function clearSpriteCaches(): void {
  tileCache.clear();
  fogCache.clear();
  pcCache.clear();
  unitCache.clear();
}

export function terrainTile(terrain: Terrain, variant: number, R: number): Sprite {
  const key = `${terrain}|${variant}|${R}`;
  let s = tileCache.get(key);
  if (!s) {
    s = paintTerrain(terrain, variant, R);
    tileCache.set(key, s);
  }
  return s;
}

function paintTerrain(terrain: Terrain, variant: number, R: number): Sprite {
  const W = Math.ceil(SQ3 * R * TILE_OVERDRAW) + 2;
  const H = Math.ceil(2 * R * TILE_OVERDRAW) + 2;
  const ox = W / 2;
  const oy = H / 2;
  const [cv, ctx] = newCanvas(W, H);
  const seed = TERRAIN_SEED[terrain] * 101 + variant * 7;
  const shades = BASE[terrain].map(hexToRgb);
  const img = ctx.createImageData(cv.width, cv.height);
  const water = terrain === 'sea' || terrain === 'coast';
  for (let y = 0; y < cv.height; y++) {
    for (let x = 0; x < cv.width; x++) {
      const dx = x + 0.5 - ox;
      const dy = y + 0.5 - oy;
      if (hexMetric(dx, dy, R) > TILE_OVERDRAW) continue;
      const u = dx / R;
      const v = dy / R;
      const n = water
        ? vnoise(u * 2.2 + variant * 3, v * 5, seed) * 0.6 + vnoise(u * 7, v * 12, seed + 1) * 0.4
        : vnoise(u * 2.6 + variant * 3, v * 2.6, seed) * 0.62 + vnoise(u * 8, v * 8, seed + 1) * 0.38;
      const t = n + (bayer(x, y) - 0.5) * 0.26;
      const col = shades[t < 0.43 ? 0 : t < 0.6 ? 1 : 2]!;
      const i = (y * cv.width + x) * 4;
      img.data[i] = col[0];
      img.data[i + 1] = col[1];
      img.data[i + 2] = col[2];
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const p = new Px(ctx);
  const rnd = rand(seed * 13 + R);
  const u = R / 10;
  const inside = (x: number, y: number, lim = 0.72): boolean => hexMetric(x, y, R) < lim;
  /** Jittered sample points over the hex (stratified), in px relative to the centre. */
  const scatter = (n: number, lim: number): [number, number][] => {
    const out: [number, number][] = [];
    const g = Math.ceil(Math.sqrt(n * 1.6));
    for (let gy = 0; gy < g; gy++) {
      for (let gx = 0; gx < g; gx++) {
        const x = ((gx + 0.15 + rnd() * 0.7) / g - 0.5) * 2 * R * 0.9;
        const y = ((gy + 0.15 + rnd() * 0.7) / g - 0.5) * 2 * R * 0.9;
        if (inside(x, y, lim)) out.push([x, y]);
      }
    }
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out.slice(0, n).sort((a, b) => a[1] - b[1]);
  };
  const small = R < 12;
  switch (terrain) {
    case 'plains': {
      for (const [x, y] of scatter(small ? 4 : 9, 0.85)) {
        const cx = ox + x;
        const cy = oy + y;
        p.rect(cx - u * 0.5, cy - u * 0.8, Math.max(1, u * 0.18), u * 0.8, '#6f7a37');
        p.rect(cx + u * 0.3, cy - u * 0.9, Math.max(1, u * 0.18), u * 0.9, '#6f7a37');
        p.rect(cx - u * 0.1, cy - u * 1.1, Math.max(1, u * 0.18), u * 1.1, '#808b42');
        if (rnd() < 0.25 && !small) p.rect(cx + u * 0.9, cy - u * 0.4, Math.max(1, u * 0.3), Math.max(1, u * 0.3), rnd() < 0.5 ? '#f1e3a2' : '#d9774a');
      }
      break;
    }
    case 'forest': {
      for (const [x, y] of scatter(small ? 5 : 9, 0.8)) {
        const cx = ox + x;
        const cy = oy + y;
        if (rnd() < 0.45) {
          // conifer
          const hh = u * (2.8 + rnd() * 0.9);
          p.tri(cx, cy - hh - 1, cy + 1, u * 1.35 + 1, '#1e2f17');
          p.tri(cx, cy - hh, cy, u * 1.35, '#3f6a2b', '#2c4a22');
          p.rect(cx - u * 0.2, cy, Math.max(1, u * 0.4), Math.max(1, u * 0.6), '#4a3019');
        } else {
          const r = u * (1.25 + rnd() * 0.4);
          p.rect(cx - u * 0.2, cy - u * 0.2, Math.max(1, u * 0.45), Math.max(1, u * 0.9), '#4a3019');
          p.oval(cx, cy - r * 0.9, r + 1, r * 0.92 + 1, '#1e2f17');
          p.oval(cx, cy - r * 0.9, r, r * 0.92, '#3c6329');
          p.oval(cx + r * 0.25, cy - r * 0.7, r * 0.7, r * 0.6, '#2f5021');
          if (!small) p.oval(cx - r * 0.35, cy - r * 1.25, r * 0.4, r * 0.32, '#6a9442');
        }
      }
      break;
    }
    case 'hills': {
      const mounds: [number, number, number, number][] = [
        [-0.32, 0.18, 0.36, 0.26],
        [0.28, -0.12, 0.34, 0.24],
        [0.12, 0.45, 0.3, 0.2],
      ];
      for (const [mx, my, w, hgt] of mounds) {
        const cx = ox + (mx + (rnd() - 0.5) * 0.12) * R;
        const base = oy + (my + (rnd() - 0.5) * 0.1) * R;
        const hw = w * R;
        const hh = Math.max(2, hgt * R);
        for (let yy = 0; yy <= hh; yy++) {
          const k = Math.sqrt(Math.max(0, 1 - ((hh - yy) / hh) ** 2));
          const rw = hw * k;
          const y = Math.round(base - hh + yy);
          const x0 = cx - rw;
          p.rect(x0 - 1, y, rw * 2 + 2, 1, '#5c4526');
          p.rect(x0, y, rw * 0.9, 1, '#cdb382');
          p.rect(x0 + rw * 0.9, y, rw * 0.75, 1, '#ad9462');
          p.rect(x0 + rw * 1.65, y, rw * 0.35, 1, '#8a6f43');
        }
        if (!small) {
          p.rect(cx - hw * 0.4, base - hh * 0.45, Math.max(1, u * 0.5), 1, '#e0c995');
          p.rect(cx - hw * 0.2, base - hh * 0.7, Math.max(1, u * 0.4), 1, '#e0c995');
        }
      }
      break;
    }
    case 'mountains': {
      const peaks: [number, number, number, number][] = [
        [-0.28, 0.38, 0.42, 0.78],
        [0.3, 0.42, 0.34, 0.58],
        [0.02, 0.6, 0.26, 0.36],
      ];
      for (const [mx, my, w, hgt] of peaks) {
        const cx = ox + (mx + (rnd() - 0.5) * 0.08) * R;
        const base = oy + my * R;
        const hw = w * R;
        const hh = hgt * R * (0.9 + rnd() * 0.2);
        const top = base - hh;
        p.tri(cx, top - 1, base, hw + 1.5, '#3e372f');
        p.tri(cx, top, base, hw, '#b5ab9b', '#6e6558');
        // ridge line + rock strata
        if (!small) {
          for (let k = 1; k < 4; k++) {
            const yy = top + (hh * k) / 4;
            const rw = hw * (k / 4);
            p.rect(cx + rw * 0.25, yy, Math.max(1, rw * 0.5), 1, '#574f44');
            p.rect(cx - rw * 0.8, yy + u * 0.4, Math.max(1, rw * 0.35), 1, '#cfc6b6');
          }
        }
        // snow cap with a jagged lower edge
        const snowH = hh * 0.32;
        for (let yy = 0; yy <= snowH; yy++) {
          const rw = hw * ((yy + 0.5) / hh);
          const jag = yy > snowH - 2 ? ((Math.round(cx + yy) & 1) ? 0.4 : 1) : 1;
          p.rect(cx - rw * jag, top + yy, rw * jag, 1, '#f4f1ea');
          p.rect(cx, top + yy, rw * jag * 0.85, 1, '#cfd3d8');
        }
      }
      break;
    }
    case 'swamp': {
      for (const [x, y] of scatter(small ? 2 : 3, 0.6)) {
        const cx = ox + x;
        const cy = oy + y;
        const rx = u * (1.6 + rnd());
        p.oval(cx, cy, rx + 1, u * 0.7 + 1, '#3b4a33');
        p.oval(cx, cy, rx, u * 0.7, '#3d5d58');
        p.rect(cx - rx * 0.5, cy - u * 0.35, Math.max(1, rx * 0.6), 1, '#7fa298');
      }
      for (const [x, y] of scatter(small ? 4 : 8, 0.82)) {
        const cx = ox + x;
        const cy = oy + y;
        for (const dx of [-0.6, 0, 0.6]) {
          const hh = u * (1.2 + rnd() * 1.1);
          p.rect(cx + dx * u, cy - hh, Math.max(1, u * 0.2), hh, '#33441f');
          if (rnd() < 0.4 && !small) p.rect(cx + dx * u - u * 0.1, cy - hh - u * 0.2, Math.max(1, u * 0.4), Math.max(2, u * 0.7), '#6b4423');
        }
      }
      break;
    }
    case 'desert': {
      for (const [x, y] of scatter(small ? 2 : 4, 0.7)) {
        const cx = ox + x;
        const cy = oy + y;
        const len = u * (3 + rnd() * 2);
        const amp = u * (0.7 + rnd() * 0.5);
        for (let i = 0; i <= len; i++) {
          const yy = cy - Math.sin((i / len) * Math.PI) * amp;
          p.rect(cx - len / 2 + i, yy, 1, 1, '#f6e7bf');
          p.rect(cx - len / 2 + i, yy + 1, 1, Math.max(1, u * 0.5), '#bfa065');
        }
      }
      for (let i = 0; i < (small ? 3 : 8); i++) {
        const x = (rnd() - 0.5) * R * 1.4;
        const y = (rnd() - 0.5) * R * 1.4;
        if (inside(x, y, 0.85)) p.rect(ox + x, oy + y, 1, 1, '#a98a52');
      }
      break;
    }
    case 'wasteland': {
      for (let k = 0; k < (small ? 2 : 4); k++) {
        let x = (rnd() - 0.5) * R * 1.1;
        let y = (rnd() - 0.5) * R * 1.1;
        let dir = rnd() * Math.PI * 2;
        const steps = Math.round(R * (0.3 + rnd() * 0.3));
        for (let s = 0; s < steps; s++) {
          if (!inside(x, y, 0.85)) break;
          p.rect(ox + x, oy + y, 1, 1, '#463a2d');
          dir += (rnd() - 0.5) * 1.2;
          x += Math.cos(dir);
          y += Math.sin(dir);
          if (rnd() < 0.08) {
            // side crack
            let bx = x;
            let by = y;
            const bd = dir + (rnd() < 0.5 ? 1.3 : -1.3);
            for (let q = 0; q < R * 0.12; q++) {
              bx += Math.cos(bd);
              by += Math.sin(bd);
              if (inside(bx, by, 0.85)) p.rect(ox + bx, oy + by, 1, 1, '#5a4c3b');
            }
          }
        }
      }
      for (const [x, y] of scatter(small ? 2 : 4, 0.75)) {
        const r = u * (0.5 + rnd() * 0.5);
        p.oval(ox + x, oy + y, r + 1, r * 0.75 + 1, '#3f352a');
        p.oval(ox + x, oy + y, r, r * 0.75, '#9c9079');
        p.rect(ox + x - r * 0.4, oy + y - r * 0.4, Math.max(1, r * 0.5), 1, '#c0b49c');
      }
      break;
    }
    case 'sea':
    case 'coast': {
      const col = terrain === 'sea' ? '#7ea5a7' : '#a9cdc3';
      for (const [x, y] of scatter(small ? 2 : terrain === 'sea' ? 4 : 5, 0.8)) {
        const cx = ox + x;
        const cy = oy + y;
        const s = Math.max(1, Math.round(u * 0.45));
        // a small "~" wave mark
        p.rect(cx - 2 * s, cy, s, s, col);
        p.rect(cx - s, cy - s, s * 2, s, col);
        p.rect(cx + s, cy, s, s, col);
        p.rect(cx + 2 * s, cy + s, s * 2, s, col);
      }
      break;
    }
  }
  return { canvas: cv, ox, oy, r: R };
}

/** Cloudy parchment fog tile with a dithered fade beyond the hex border. */
export function fogTile(R: number): Sprite {
  let s = fogCache.get(R);
  if (s) return s;
  const reach = 1.16;
  const W = Math.ceil(SQ3 * R * reach) + 2;
  const H = Math.ceil(2 * R * reach) + 2;
  const [cv, ctx] = newCanvas(W, H);
  const ox = W / 2;
  const oy = H / 2;
  const img = ctx.createImageData(cv.width, cv.height);
  const dark = hexToRgb('#c9b083');
  const mid = hexToRgb('#dcc79c');
  const light = hexToRgb('#ebdcb9');
  for (let y = 0; y < cv.height; y++) {
    for (let x = 0; x < cv.width; x++) {
      const dx = x + 0.5 - ox;
      const dy = y + 0.5 - oy;
      const m = hexMetric(dx, dy, R);
      if (m > reach) continue;
      const b = bayer(x, y);
      if (m > 0.98 && b > (reach - m) / (reach - 0.98)) continue;
      const n = vnoise(dx / R * 2.4 + 3, dy / R * 2.4, 5) * 0.7 + vnoise(dx / R * 6, dy / R * 6, 6) * 0.3;
      const t = n + (b - 0.5) * 0.3;
      const col = t < 0.42 ? dark : t < 0.62 ? mid : light;
      const i = (y * cv.width + x) * 4;
      img.data[i] = col[0];
      img.data[i + 1] = col[1];
      img.data[i + 2] = col[2];
      img.data[i + 3] = 140;
    }
  }
  ctx.putImageData(img, 0, 0);
  s = { canvas: cv, ox, oy, r: R };
  fogCache.set(R, s);
  return s;
}

// ---------------------------------------------------------------------------
// Population centres
// ---------------------------------------------------------------------------

const INK = '#22160c';
const STONE = '#a49c8e';
const STONE_D = '#6f685d';
const STONE_L = '#cbc4b6';
const WALL = '#e8d6a8';
const WALL_D = '#bfa877';
const ROOF = '#a4472b';
const THATCH = '#c79a45';

const FORT_LEVEL: Record<Fortification, number> = { none: 0, tower: 1, fort: 2, castle: 3, keep: 4, citadel: 5 };

export function pcSprite(size: PcSize, fort: Fortification, color: string, capital: boolean, R: number): Sprite {
  const key = `${size}|${fort}|${color}|${capital ? 1 : 0}|${R}`;
  let s = pcCache.get(key);
  if (!s) {
    s = paintPc(size, fort, color, capital, R);
    pcCache.set(key, s);
  }
  return s;
}

function paintPc(size: PcSize, fort: Fortification, color: string, capital: boolean, R: number): Sprite {
  const W = Math.ceil(R * 1.9);
  const H = Math.ceil(R * 2.6);
  const [cv, ctx] = newCanvas(W, H);
  const ox = W / 2;
  const oy = Math.round(R * 1.75);
  const u = R / 10;
  const p = new Px(ctx);
  const X = (v: number): number => ox + v * u;
  const Y = (v: number): number => oy + v * u;
  const one = Math.max(1, Math.round(u * 0.3));

  const house = (x: number, base: number, w: number, h: number, rh: number, roof: string): void => {
    p.rect(X(x) - one, Y(base - h) - one, w * u + 2 * one, h * u + 2 * one, INK);
    p.tri(X(x + w / 2), Y(base - h - rh) - one, Y(base - h) + one, (w / 2 + 0.5) * u + one, INK);
    p.rect(X(x), Y(base - h), w * u, h * u, WALL);
    p.rect(X(x + w * 0.65), Y(base - h), w * 0.35 * u, h * u, WALL_D);
    p.tri(X(x + w / 2), Y(base - h - rh), Y(base - h), (w / 2 + 0.5) * u, roof, shade(roof, -0.3));
    if (w * u >= 3) p.rect(X(x + w * 0.3), Y(base - h * 0.55), Math.max(1, u * 0.6), Math.max(1, u * 0.6), '#3a2614');
  };
  const tower = (x: number, base: number, w: number, h: number, roof: string | null): void => {
    p.rect(X(x) - one, Y(base - h) - one, w * u + 2 * one, h * u + 2 * one, INK);
    p.rect(X(x), Y(base - h), w * u, h * u, STONE);
    p.rect(X(x + w * 0.6), Y(base - h), w * 0.4 * u, h * u, STONE_D);
    p.rect(X(x), Y(base - h), Math.max(1, w * 0.25 * u), h * u, STONE_L);
    p.rect(X(x + w * 0.4), Y(base - h * 0.6), Math.max(1, u * 0.45), Math.max(1, u * 0.8), INK);
    if (roof) {
      p.tri(X(x + w / 2), Y(base - h - w * 1.3) - one, Y(base - h) + one, (w / 2 + 0.35) * u + one, INK);
      p.tri(X(x + w / 2), Y(base - h - w * 1.3), Y(base - h), (w / 2 + 0.35) * u, roof, shade(roof, -0.35));
    } else {
      crenels(x, base - h, w);
    }
  };
  const crenels = (x: number, top: number, w: number): void => {
    const n = Math.max(2, Math.round(w / 0.9));
    const cw = w / (n * 2 - 1);
    for (let i = 0; i < n; i++) {
      const cx = x + i * 2 * cw;
      p.rect(X(cx) - one, Y(top - 0.8) - one, cw * u + 2 * one, 0.8 * u + one, INK);
      p.rect(X(cx), Y(top - 0.8), cw * u, 0.8 * u, i === 0 ? STONE_L : STONE);
    }
  };
  const wall = (x0: number, x1: number, base: number, h: number): void => {
    p.rect(X(x0) - one, Y(base - h) - one, (x1 - x0) * u + 2 * one, h * u + 2 * one, INK);
    p.rect(X(x0), Y(base - h), (x1 - x0) * u, h * u, STONE);
    p.rect(X(x0), Y(base - h * 0.35), (x1 - x0) * u, h * 0.35 * u, STONE_D);
    for (let x = x0 + 0.6; x < x1 - 0.4; x += 1.7) p.rect(X(x), Y(base - h * 0.75), Math.max(1, u * 0.7), 1, STONE_L);
    crenels(x0, base - h, x1 - x0);
  };
  const banner = (x: number, top: number): void => {
    p.rect(X(x) - one, Y(top) - one, one * 3, 5 * u + one, INK);
    p.rect(X(x), Y(top), one, 5 * u, '#d9c7a0');
    const fw = 3 * u;
    const fh = 1.9 * u;
    p.rect(X(x) + one, Y(top) - one, fw + one, fh + 2 * one, INK);
    p.rect(X(x) + one, Y(top), fw, fh, color);
    p.rect(X(x) + one, Y(top), fw, Math.max(1, fh * 0.3), shade(color, 0.25));
    // swallowtail notch
    p.tri(X(x) + one + fw, Y(top) + fh * 0.25, Y(top) + fh * 0.75, Math.max(1, u * 0.6), INK);
    p.rect(X(x) - one, Y(top) - one * 2, one * 3, one * 2, '#f4c542');
  };
  const shadow = (rx: number, cy: number): void => {
    ctx.globalAlpha = 0.28;
    p.oval(X(0), Y(cy), rx * u, 1.3 * u, '#1a0f06');
    ctx.globalAlpha = 1;
  };

  let flag: [number, number] = [0, -4];
  switch (size) {
    case 'camp': {
      shadow(4.6, 3.6);
      const tent = (cx: number, base: number, hw: number, hh: number): void => {
        p.tri(X(cx), Y(base - hh) - one, Y(base) + one, hw * u + one * 1.5, INK);
        p.tri(X(cx), Y(base - hh), Y(base), hw * u, '#e6d3a2', '#b79c66');
        p.tri(X(cx), Y(base - hh * 0.45), Y(base), hw * 0.28 * u, '#3a2614');
      };
      tent(2.6, 2.8, 2.1, 2.9);
      tent(-1.4, 3.6, 2.7, 3.7);
      p.rect(X(2.4), Y(3.4), one * 2, one * 2, '#e57b2c');
      p.rect(X(2.4) + one * 0.5, Y(3.4) - one, one, one, '#f4c542');
      flag = [-1.4, -4.1];
      break;
    }
    case 'village': {
      shadow(5.2, 3.8);
      house(-0.6, 2.4, 3.8, 2.7, 2, THATCH);
      house(-4.8, 3.4, 3.4, 2.3, 1.7, ROOF);
      house(2.6, 3.9, 3, 2.2, 1.6, ROOF);
      flag = [1.3, -6.3];
      break;
    }
    case 'town':
    case 'major_town': {
      const major = size === 'major_town';
      shadow(major ? 6.6 : 6, 4.3);
      tower(-0.9, 2.6, 2.2, major ? 7 : 6, '#55657a');
      house(-4.8, 2.9, 3.2, 2.3, 1.7, ROOF);
      house(1.6, 2.5, 3.4, 2.6, 1.8, THATCH);
      house(-3.0, 3.8, 2.8, 2.0, 1.5, THATCH);
      if (major) house(3.4, 3.6, 2.8, 2.1, 1.5, ROOF);
      wall(major ? -5.8 : -5.6, major ? 5.8 : 5.6, 4.8, 1.5);
      if (major) {
        tower(-6.6, 4.9, 1.9, 3.6, null);
        tower(4.7, 4.9, 1.9, 3.6, null);
      }
      flag = [0.2, major ? -9.6 : -8.6];
      break;
    }
    case 'city': {
      shadow(7, 4.6);
      // keep
      p.rect(X(-2.6) - one, Y(-4.2) - one, 5.2 * u + 2 * one, 6.6 * u + 2 * one, INK);
      p.rect(X(-2.6), Y(-4.2), 5.2 * u, 6.6 * u, STONE);
      p.rect(X(0.9), Y(-4.2), 1.7 * u, 6.6 * u, STONE_D);
      p.rect(X(-2.6), Y(-4.2), 0.8 * u, 6.6 * u, STONE_L);
      crenels(-2.6, -4.2, 5.2);
      p.rect(X(-1.3), Y(-2.4), Math.max(1, u * 0.6), Math.max(1, u * 1.1), INK);
      p.rect(X(0.8), Y(-2.4), Math.max(1, u * 0.6), Math.max(1, u * 1.1), INK);
      tower(-0.7, -4.6, 1.4, 2.2, color);
      // flanking towers with roofs in the owner's colour
      tower(-6.2, 4.6, 2.3, 6.2, color);
      tower(3.9, 4.6, 2.3, 6.2, color);
      wall(-4.0, 4.0, 4.8, 2.6);
      // gate
      p.rect(X(-0.9), Y(3.0), 1.8 * u, 1.8 * u, INK);
      p.rect(X(-0.6), Y(3.3), 1.2 * u, 1.5 * u, '#4a3019');
      flag = [-0.1, -11.4];
      break;
    }
  }

  // Fortification in front of the settlement.
  const level = FORT_LEVEL[fort];
  if (level === 1) {
    tower(5.6, 4.2, 1.7, 4.8, null);
  } else if (level === 2) {
    for (let x = -6.8; x <= 6.8; x += 0.9) {
      const base = 5.5 - Math.cos((x / 7) * (Math.PI / 2)) * 0.9;
      p.rect(X(x) - one, Y(base - 1.7) - one, 0.6 * u + 2 * one, 1.7 * u + 2 * one, INK);
      p.rect(X(x), Y(base - 1.7), 0.6 * u, 1.7 * u, '#8a5a2b');
      p.rect(X(x), Y(base - 1.7), Math.max(1, 0.25 * u), 1.7 * u, '#b07a40');
    }
  } else if (level >= 3) {
    wall(-7.2, 7.2, 6.4, 1.6);
    const towers = level === 3 ? [-7.6, 6.0] : level === 4 ? [-7.6, -0.9, 6.0] : [-7.6, -4.2, 2.4, 6.0];
    for (const tx of towers) tower(tx, 6.6, 1.8, 3.1, null);
    if (level === 5) wall(-6.0, 6.0, 7.4, 0.9);
  }

  banner(flag[0], flag[1]);
  if (capital) {
    if (R >= 24) {
      const s = Math.max(1, Math.round(R / 26));
      p.grid(ICONS.crown, X(flag[0]) - 6 * s + one, Y(flag[1]) - 11 * s, s);
    } else {
      const cx = X(flag[0]) + one;
      const top = Y(flag[1]) - 2.6 * u;
      p.rect(cx - 1.5 * u - 1, top - 1, 3 * u + 2, 1.6 * u + 2, INK);
      p.rect(cx - 1.5 * u, top, 3 * u, 1.6 * u, '#f4c542');
      p.rect(cx - 1.5 * u, top - 1, 1, 1, '#f4c542');
      p.rect(cx + 1.5 * u - 1, top - 1, 1, 1, '#f4c542');
    }
  }
  return { canvas: cv, ox, oy, r: R };
}

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

/** Army standard: a gonfalon in the nation's colour on a pole; anchor = foot of the pole. */
export function armySprite(color: string, R: number): Sprite {
  const key = `army|${color}|${R}`;
  let s = unitCache.get(key);
  if (s) return s;
  const u = R / 10;
  const W = Math.ceil(5.5 * u) + 4;
  const H = Math.ceil(9.5 * u) + 4;
  const [cv, ctx] = newCanvas(W, H);
  const ox = Math.round(W / 2);
  const oy = H - Math.ceil(1.2 * u) - 1;
  const p = new Px(ctx);
  const one = Math.max(1, Math.round(u * 0.3));
  tokenBase(p, ox, oy, 2 * u, 0.75 * u, color);
  // pole + crossbar
  p.rect(ox - one, oy - 8 * u - one, one * 3, 8 * u + one, INK);
  p.rect(ox, oy - 8 * u, one, 8 * u, '#cfa86a');
  p.rect(ox - 2.1 * u - one, oy - 7.2 * u - one, 4.2 * u + 2 * one, one * 3, INK);
  // cloth with a swallowtail
  const top = oy - 7.2 * u + one;
  const bw = 3.8 * u;
  const bh = 3.6 * u;
  p.rect(ox - bw / 2 - one, top, bw + 2 * one, bh + one, INK);
  p.rect(ox - bw / 2, top, bw, bh, color);
  p.rect(ox - bw / 2, top, Math.max(1, bw * 0.22), bh, shade(color, 0.22));
  p.rect(ox + bw * 0.25, top, Math.max(1, bw * 0.25), bh, shade(color, -0.25));
  p.tri(ox - bw / 4, top + bh - 0.2 * u, top + bh + 1.4 * u, bw / 4 + one, INK);
  p.tri(ox + bw / 4, top + bh - 0.2 * u, top + bh + 1.4 * u, bw / 4 + one, INK);
  p.tri(ox - bw / 4, top + bh - 0.2 * u, top + bh + 1.1 * u, bw / 4, color);
  p.tri(ox + bw / 4, top + bh - 0.2 * u, top + bh + 1.1 * u, bw / 4, shade(color, -0.15));
  // emblem: light chevron
  const em = luminance(color) > 0.55 ? '#2a1a0e' : '#f3e6c4';
  for (let i = 0; i < Math.max(2, Math.round(u * 1.1)); i++) {
    p.rect(ox - u * 1.1 + i, top + bh * 0.62 - i, one, one * 2, em);
    p.rect(ox + u * 1.1 - i - one, top + bh * 0.62 - i, one, one * 2, em);
  }
  // finial
  p.rect(ox - one, oy - 8.6 * u - one, one * 3, one * 3, '#f4c542');
  s = { canvas: cv, ox, oy, r: R };
  unitCache.set(key, s);
  return s;
}

/** Small hooded figure in the nation's colour; anchor = feet. */
export function characterSprite(color: string, R: number): Sprite {
  const key = `char|${color}|${R}`;
  let s = unitCache.get(key);
  if (s) return s;
  const u = R / 10;
  const W = Math.ceil(3.6 * u) + 4;
  const H = Math.ceil(5.6 * u) + 4;
  const [cv, ctx] = newCanvas(W, H);
  const ox = Math.round(W / 2);
  const oy = H - Math.ceil(0.6 * u) - 1;
  const p = new Px(ctx);
  const one = Math.max(1, Math.round(u * 0.25));
  tokenBase(p, ox, oy, 1.6 * u, 0.6 * u, color);
  p.tri(ox, oy - 3.6 * u - one, oy + one, 1.45 * u + one, INK);
  p.tri(ox, oy - 3.6 * u, oy, 1.45 * u, shade(color, 0.12), shade(color, -0.25));
  p.oval(ox, oy - 3.9 * u, 0.85 * u + one, 0.85 * u + one, INK);
  p.oval(ox, oy - 3.9 * u, 0.85 * u, 0.85 * u, shade(color, -0.1));
  p.rect(ox - 0.35 * u, oy - 3.9 * u, Math.max(1, 0.7 * u), Math.max(1, 0.55 * u), '#f0c9a0');
  s = { canvas: cv, ox, oy, r: R };
  unitCache.set(key, s);
  return s;
}

/** Game-piece base under unit tokens: ink rim, cream top, nation-coloured edge. */
function tokenBase(p: Px, x: number, y: number, rx: number, ry: number, color: string): void {
  p.oval(x, y + 1, rx + 1, ry + 1, INK);
  p.oval(x, y + 1, rx, ry, color);
  p.oval(x, y, rx, ry * 0.8, '#efe2c0');
}

/** Relative luminance (0..1) of a #rrggbb colour. */
export function luminance(c: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(c)) return 0.5;
  const [r, g, b] = hexToRgb(c);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Draw a sprite in world units (current transform = world, hex radius = 1) anchored at (x, y), scaled by `scale`. */
export function drawSprite(ctx: CanvasRenderingContext2D, s: Sprite, x: number, y: number, scale = 1): void {
  const k = scale / s.r;
  ctx.drawImage(s.canvas, x - s.ox * k, y - s.oy * k, s.canvas.width * k, s.canvas.height * k);
}
