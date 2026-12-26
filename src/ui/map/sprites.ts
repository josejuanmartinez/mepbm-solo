/**
 * Pixel-art sprites for the map, painted procedurally into small offscreen
 * canvases and cached per (kind, colour, zoom bucket). Terrain tiles are dithered
 * hexes with hand-drawn style details (trees, mounds, peaks, reeds, dunes, cracks,
 * waves); population centres are little settlements by size with fortification
 * walls and a crown for capitals; armies carry standards and characters
 * are small figures. All art is original and generated in code.
 *
 * Geometry: a sprite stores its canvas plus the canvas pixel (ox, oy) that sits on
 * the anchor point and `r` = canvas px per hex radius, so it can be drawn in world
 * units (hex radius = 1) at any zoom.
 */
import { paintShip } from './ships';
import { FIGURE, figure, type Motion } from './figures';
import { riderAnchor, riderFigure } from './riders';
import { downs, dunes, fen, meadow, relief, strand, swell, woods, type Site } from './terrainArt';
import type { TerrainStyle } from './theme';
import { isWater } from '../../engine/types';
import type { Alliance, Fortification, PcSize, Terrain } from '../../engine/types';
import { ALLIANCE_ICON, ICONS, PALETTE } from '../icons';

const SQ3 = Math.sqrt(3);

/** Art resolutions (canvas px per hex radius). Above the largest one sprites are upscaled with nearest-neighbour (chunky pixels). */
export const ART_BUCKETS = [8, 12, 17, 24, 34, 46] as const;

/** Smallest art bucket that covers `devicePx` (hex radius in device pixels); the largest bucket beyond that. */
export function artBucket(devicePx: number): number {
  for (const b of ART_BUCKETS) if (b >= devicePx) return b;
  return ART_BUCKETS[ART_BUCKETS.length - 1]!;
}

// Adjacent hexes have different offset parity, even across staggered rows.
export function tileVariant(col: number, row: number): number {
  const block = Math.floor(hash2(col >> 2, row >> 2, 317) * 4);
  return (col & 1) + 2 * (row & 1) + 4 * (((col >> 1) + 2 * (row >> 1) + block) & 3);
}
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

export function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function vnoise(x: number, y: number, seed: number): number {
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

export function rand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hexToRgb(c: string): [number, number, number] {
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

export function newCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D not supported');
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

/** Pixel drawing helpers bound to a context (all coordinates rounded to whole pixels). */
export class Px {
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
export const BASE: Record<Terrain, [string, string, string]> = {
  sea: ['#204b67', '#265977', '#2e6784'],
  coast: ['#af995f', '#d2bc7d', '#e3d29b'],
  coastalWaters: ['#317882', '#398894', '#519da0'],
  plains: ['#a3af5b', '#b6bb67', '#c6c673'],
  forest: ['#365c33', '#44703a', '#578344'],
  hills: ['#9b8b4c', '#b2a259', '#c4b56a'],
  mountains: ['#8e8879', '#a49984', '#b5aa93'],
  swamp: ['#5b6744', '#67734e', '#737e58'],
  desert: ['#d88c4c', '#e8a45e', '#f3b975'],
  wasteland: ['#281f22', '#433030', '#664035'],
};

export const GROUNDS: Partial<Record<TerrainStyle, [string,string,string]>> = {
  tundra: ['#81908b','#a5b2a1','#cdd4bc'],
  gondor: ['#608444','#83a253','#a9b962'],
  lorien: ['#877231','#ad9439','#c5ad4a'],
  fangorn: ['#354829','#46582c','#596831'],
  mirkwood: ['#213f36','#2f5440','#436347'],
  shire: ['#749c48','#93af50','#b1c762'],
  rohan: ['#a69b44','#c1ad4f','#ddc56c'],
  ash: ['#44383b','#58484a','#67544e'],
  lonePeak: ['#a3af5b','#b6bb67','#c6c673'], // Erebor rises alone from the plains
  marshes: ['#324746','#40594e','#506956'],
  volcano: ['#351f27','#48272b','#6d3025'],
};

const TERRAIN_SEED: Record<Terrain, number> = { sea: 11, coastalWaters: 23, coast: 29, plains: 37, forest: 41, hills: 53, mountains: 67, swamp: 79, desert: 83, wasteland: 97 };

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

export function terrainTile(terrain: Terrain, variant: number, R: number, style: TerrainStyle = 'plain', wind = 0, season = ''): Sprite {
  const palette = isWater(terrain) ? (season==='Winter' || season==='Summer' ? season : '') : season === 'Autumn' && terrain === 'forest' ? season : '';
  const key = `${terrain}|${variant}|${R}|${style}|${wind}|${palette}`;
  let s = tileCache.get(key);
  if (!s) {
    s = paintTerrain(terrain, variant, R, style, wind, palette);
    tileCache.set(key, s);
  }
  return s;
}

function paintTerrain(terrain: Terrain, variant: number, R: number, style: TerrainStyle, wind: number, season: string): Sprite {
  const W = Math.ceil(SQ3 * R * TILE_OVERDRAW) + 2;
  const H = Math.ceil(2 * R * TILE_OVERDRAW) + 2;
  const ox = W / 2;
  const oy = H / 2;
  const [cv, ctx] = newCanvas(W, H);
  const seed = TERRAIN_SEED[terrain] * 101 + variant * 7;
  const autumn = season === 'Autumn' && style === 'plain' && terrain === 'forest';
  const winter = season === 'Winter', summer = season === 'Summer';
  const seasonal = autumn ? ['#71502c','#8a6434','#a3783e']
    : terrain === 'sea' && winter ? ['#29435b','#385671','#496b81']
    : terrain === 'coastalWaters' && winter ? ['#486f82','#548698','#70a3ab']
    : terrain === 'sea' && summer ? ['#174e68','#1e6279','#27778b']
    : terrain === 'coastalWaters' && summer ? ['#247c80','#329598','#51aa9e'] : undefined;
  const shades = (seasonal ?? GROUNDS[style] ?? BASE[terrain]).map(hexToRgb);
  const img = ctx.createImageData(cv.width, cv.height);
  const water = isWater(terrain);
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
      const col = relief(terrain, style, u, v, x, y, hexMetric(dx, dy, R), variant, vnoise) ?? shades[t < 0.43 ? 0 : t < 0.6 ? 1 : 2]!;
      const i = (y * cv.width + x) * 4;
      img.data[i] = col[0];
      img.data[i + 1] = col[1];
      img.data[i + 2] = col[2];
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const p = new Px(ctx);
  const rnd = rand(seed * 13);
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
  const site: Site = { p, ox, oy, R, u, wind, small, rnd, scatter };
  // Rounded branching crowns for the old woods, separate from the pine silhouettes.
  function oldTree(cx: number, ground: number, h: number) {
    const gold = style === 'lorien';
    const bark = gold ? '#fff1be' : '#997246';
    const shade = gold ? '#9a551a' : '#203821';
    const leaf = gold ? (rnd() < .5 ? '#f2aa16' : '#e58a13') : '#446c2c';
    const sun = gold ? '#ffe151' : '#79963b';
    const top = ground - h;
    const w = h * (.35 + rnd() * .12);
    p.oval(cx + w * .26, ground, w, h * .1, gold ? '#766327' : '#253c22');
    for (let k = 0; k < h * .62; k++) {
      const t = k / h;
      const x = cx + Math.sin(t * 10) * h * .045;
      const r = Math.max(1, h * (.045 + .12 * Math.exp(-t * 15)));
      p.rect(x - r - 1, ground - k, r * 2 + 2, 1, '#3c301e');
      p.rect(x - r, ground - k, r * 1.25, 1, bark);
      if (t > .22) for (const dir of [-1, 1]) {
        const fork = cx + dir * (t - .22) * h * .8;
        p.rect(fork - 1, ground - k, 3, 1, '#3c301e');
        p.rect(fork, ground - k, 1, 1, bark);
      }
    }
    for (const [dx,dy,scale] of [[0,.35,1],[-.65,.43,.58],[.72,.38,.55],[-.34,.27,.68],[.24,.23,.74],[0,.14,.52]] as const) {
      const x = cx + wind * (1.35 - dy * 2) + w * (dx + rnd() * .22 - .11), y = top + (dy + rnd() * .1 - .05) * h, r = w * scale;
      p.oval(x, y, r + 1, r * .64 + 1, gold ? '#623914' : '#142b21');
      p.oval(x, y, r, r * .64, shade);
      p.oval(x - r * .08, y - r * .17, r * .89, r * .48, leaf);
      p.oval(x - r * .23, y - r * .32, r * .63, r * .32, sun);
      p.rect(x - r * .52, y - r * .55, Math.max(1, r * .61), 1, gold ? '#fffbb0' : '#a9bd54');
      for (let k = 0; !small && k < r * 1.7; k++) {
        const lx = x + (rnd() - .5) * r * 1.5, ly = y + (rnd() - .67) * r;
        p.rect(lx, ly, Math.max(1, r*.18), 1, rnd() < .4 ? shade : gold ? '#fff292' : '#93aa4a');
      }
    }
  }
  switch (terrain) {
    case 'coast': {
      strand(site);
      break;
    }
    case 'plains': {
      meadow(site, style, variant);
      if (R >= 17) {
        if (style === 'gondor') {
          // Terraced vines, with pale stone retaining walls.
          for (let row=0; row<4; row++) for (let i=-R*.42; i<R*.42; i++) {
            const y = oy+R*(row*.13-.17)+i*.22;
            p.rect(ox+i,y,1,u,'#685736');
            p.rect(ox+i,y,1,u*.63,'#354f28');
            p.rect(ox+i,y-1,1,1,i%4<1?'#819d42':'#aaba55');
            if (row===3) p.rect(ox+i,y+u,1,2,'#efe0b7');
          }
        }
      }
      if (style === 'shire') {
        // Hedge-bound vegetable plots scattered between the roads.
        for (const [x,y] of scatter(4,.59)) {
          const w = (.22 + rnd() * .16) * R, h = .21 * R;
          const cx = ox + x - w / 2, cy = oy + y - h / 2;
          const crop = rnd() < .5 ? '#f0ce6c' : '#cdd664';
          const tilt = rnd() > .5 ? 1 : -1;
          for (let k = 0; k < w; k++) {
            const edge = cy + tilt * (k - w / 2) * .32;
            const furrow = k % Math.max(2, Math.round(u*.63));
            p.rect(cx+k, edge, 1, h, furrow < 1 ? '#896134' : furrow < 2 ? crop : '#bd9746');
            if (k % Math.max(2, Math.round(u*.75)) === 0) {
              p.oval(cx+k, edge+h, u*.53, u*.45, '#365228');
              p.oval(cx+k, edge+h-1, u*.4, u*.3, '#779439');
            }
          }
        }
      }
      if (style === 'rohan') {
        for (const [x,y] of scatter(14,.8)) {
          const cx = ox+x, cy = oy+y;
          for (let k=0; k<3; k++) {
            const h = Math.round(u*(.6+rnd()));
            for (let j=0; j<h; j++) p.rect(cx+k*u*.37+j*.42,cy-j,1,1,j<h*.63?'#8a6c2a':'#ffe396');
          }
        }
      }
      break;
    }
    case 'forest': {
      if (style === 'lorien' || style === 'fangorn') {
        for (const [x,y] of scatter(small ? 5 : 12, .75)) {
          const h = u * (4.1 + rnd() * 2.4);
          oldTree(ox + x, oy + y + h * .43, h);
        }
        break;
      }
      woods(site, style, variant, autumn);
      break;
    }
    case 'hills': {
      downs(site, variant);
      break;
    }
    case 'mountains': {
      // Broken slopes, irregular snow lines and ridges instead of straight cones.
      // Overlap three ridgelines, with the highest summits behind the scree.
      // Clip broad slopes to the hex so they cannot spill onto adjacent plains.
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        ctx.lineTo(ox + R * Math.sin(a), oy - R * Math.cos(a));
      }
      ctx.closePath();
      ctx.clip();
      const lone = style === 'lonePeak';
      const peaks: [number, number, number, number][] = [];
      const mirror = variant % 2 ? 1 : -1;
      if (lone) {
        peaks.push([0,.54,.69,1.42],[-.42,.43,.29,.57],[.41,.46,.32,.6]);
      } else {
        const ridge = rand(seed * 71);
        const summit = (x: number, base: number, width: number, height: number) => {
          peaks.push([mirror*x, base + .09*(ridge()-.5), width, height*(.94+.12*ridge())]);
        };
        summit(-.55,.09,.43,.67);
        summit(.46,.13,.48,.77);
        summit(.02,.13,.55,1.03);
        summit(-.62,.45,.44,.72);
        summit(.59,.43,.44,.79);
        if (variant % 3 === 0) {
          summit(-.23,.48,.52,1.12);
          summit(.24,.56,.47,.97);
        } else {
          summit(-.12,.52,.62,1.22);
          summit(.32,.54,.43,variant % 3 === 1 ? .78 : 1.03);
        }
        if (!small) {
          summit(-.42,.69,.38,.54);
          summit(.28,.72,.44,.43);
          summit(-.06,.83,.33,.38);
        }
      }
      for (const [mx, my, width, height] of peaks) {
        const cx = ox + (mx + (rnd() - 0.5) * 0.13) * R;
        const base = oy + my * R;
        const hw = width * R;
        const hh = Math.round(height * R * (0.84 + rnd() * 0.22));
        const lean = rnd() * 0.45 - 0.2;
        p.oval(cx, base, hw, 0.09 * R, '#716551');
        for (let y = 0; y <= hh; y++) {
          const t = y / hh;
          const ridge = cx + hw * (lean * (1 - t) + 0.06 * Math.sin(t * 11));
          const span = (t + 0.02) * hw;
          const row = base - hh + y;
          const left = Math.round(ridge - span * (0.93 + 0.13 * rnd()));
          const right = Math.round(ridge + span * (0.93 + 0.14 * rnd()));
          p.rect(left - 1, row, right - left + 3, 1, '#3a3431');
          for (let x = left; x <= right; x++) {
            const f = (x - ridge) / span;
            const face = f + 0.12 * Math.sin(12 * f + 3 * t);
            const snow = style !== 'ash' && t < (style === 'caradhras' ? 1.2 : lone ? .5 : height < .6 ? -.16 : height < .8 ? .16 : .32) + Math.sin(f * 9) * 0.08 + rnd() * 0.05;
            const rock = style === 'ash' ? (face < -.5 ? '#975d4a' : face < 0 ? '#704445' : face < .5 ? '#231d28' : '#47303a')
              : face < -0.75 ? '#988876' : face < -0.34 ? '#dac8a3'
              : face < 0 ? '#b7a792' : face < 0.28 ? '#504a52' : face < 0.7 ? '#726d71' : '#4c4a4b';
            p.rect(x, row, 1, 1, snow ? (face < 0 ? '#fff9df' : '#b6ced9') :
              (t > 0.88 && rnd() < 0.36 ? '#867969' : rock));
          }
        }
      }
      ctx.restore();
      break;
    }
    case 'swamp': {
      fen(site, style, variant);
      break;
    }
    case 'desert': {
      dunes(site, variant);
      break;
    }
    case 'wasteland': {
      for (const [x, y] of scatter(small ? 2 : 4, 0.75)) {
        const r = u * (0.5 + rnd() * 0.5);
        p.oval(ox + x, oy + y, r + 1, r * 0.75 + 1, '#3f352a');
        p.oval(ox + x, oy + y, r, r * 0.75, '#9c9079');
        p.rect(ox + x - r * 0.4, oy + y - r * 0.4, Math.max(1, r * 0.5), 1, '#c0b49c');
      }
      if (style === 'volcano') {
        // A broken basalt cone and incandescent vent above the lava field.
        const rim = oy - .36 * R;
        p.oval(ox, oy + .36 * R, R * .66, R * .15, '#27171c');
        for (let i = 0; i < .76 * R; i++) {
          const t = i / (.76 * R);
          const span = R * (.18 + .46 * t ** 1.5);
          const y = rim + i;
          for (let j = -Math.floor(span); j <= span; j++) {
            const ridge = j / span + .05 * Math.sin(i * .6) + rnd() * .09;
            const rock = ridge < -.75 ? '#95432c' : ridge < -.45 ? '#633132' :
              ridge < -.15 ? '#331e2b' : ridge < .26 ? '#492730' : '#1c1720';
            p.rect(ox+j, y, 1, 1, rock);
          }
          for (const [slope, length] of [[-.72, .6], [.44, 1], [.04,.34]] as const) {
            if (t > length) continue;
            const x = ox + span * slope + Math.sin(t * 15) * u * .42;
            p.rect(x-u*.48, y, u*.96, 1, '#a02b15');
            p.rect(x-u*.24, y, u*.48, 1, '#ff6314');
            p.rect(x, y, 1, 1, '#ffdb55');
          }
        }
        p.oval(ox, rim, 2*u, .74*u, '#361a1a');
        p.oval(ox, rim, 1.86*u, .57*u, '#ff5514');
        p.oval(ox, rim, 1.32*u, .3*u, '#ffed90');
        for (let i = 0; i < 13; i++) {
          const t = i/13;
          p.oval(ox + (t * 2.3 + rnd() - .5)*u, rim - (.9 + t*3.1)*u,
            u*(.48 + t*.6), u*.65, i % 2 ? '#392731' : '#5e4140');
          p.rect(ox + (rnd()-.5)*3*u, rim - rnd()*3*u, 1, 1, '#ffac28');
        }
      }
      break;
    }
    case 'sea':
    case 'coastalWaters': {
      swell(site, terrain === 'sea');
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
      const t = n + (b - 0.5) * 0.13;
      const col = t < 0.42 ? dark : t < 0.62 ? mid : light;
      const i = (y * cv.width + x) * 4;
      img.data[i] = col[0];
      img.data[i + 1] = col[1];
      img.data[i + 2] = col[2];
      img.data[i + 3] = 128;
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
// Roof, facade, trim. Timber fortifications use the same local materials.
const architecture = {
  common: ['#a4472b','#e8d6a8','#c79a45'],
  dwarven: ['#546680','#98a5af','#ffaf3c'],
  woodland: ['#308455','#96603b','#ffdd75'],
  elven: ['#209d91','#fff5d5','#ffdc6b'],
  mordor: ['#67192a','#292037','#ff802e'],
  harad: ['#b86842','#cb8657','#f4be80'],
  woodmen: ['#62351f','#ac6b38','#edb568'],
  eastern: ['#fff0cc','#e2c89d','#b63422'],
  eothraim: ['#d99b40','#a65829','#ffe694'],
  rohan: ['#edb445','#96502a','#ffec93'],
  isengard: ['#273046','#626b77','#e8f4ff'],
  gondor: ['#4468a4','#f3f4ed','#aee1ff'],
} as const;
export type Architecture = keyof typeof architecture;

export function pcArchitecture(scenario: string, nation: string | null): Architecture {
  if (!nation || (scenario !== '1650' && scenario !== '2950')) return 'common';
  const late = scenario === '2950';
  switch (nation) {
    case 'n01': return 'woodmen';
    case 'n03': return late ? 'rohan' : 'eothraim';
    case 'n05': return late ? 'woodland' : 'common';
    case 'n06': case 'n07': case 'n21': return 'gondor';
    case 'n08': return 'dwarven';
    case 'n09': return 'woodland';
    case 'n10': return 'elven';
    case 'n22': return late ? 'eastern' : 'harad';
    case 'n24': return late ? 'isengard' : 'common';
    case 'n25': return 'eastern';
    default: return /^n(1[1-9]|20)$/.test(nation) ? 'mordor' : 'common';
  }
}
const ROOF = '#a4472b';
const THATCH = '#c79a45';

const FORT_LEVEL: Record<Fortification, number> = { none: 0, tower: 1, fort: 2, castle: 3, keep: 4, citadel: 5 };

interface BuildingLayer {
  id: string;
  draw: () => { canvas: HTMLCanvasElement; left: number; top: number; width: number; height: number };
}

export function pcSprite(size: PcSize, fort: Fortification, color: string, capital: boolean, R: number, style: Architecture = 'common', buildings?: BuildingLayer): Sprite {
  const key = `${buildings?.id ?? ''}|${size}|${fort}|${color}|${capital ? 1 : 0}|${R}|${style}`;
  let s = pcCache.get(key);
  if (!s) {
    s = paintPc(size, fort, color, capital, R, style, buildings);
    pcCache.set(key, s);
  }
  return s;
}

/** How far down a painting its broad base sits. Bridges and stairs may hang below. */
function footing(canvas: HTMLCanvasElement): number {
  const { width, height } = canvas;
  const data = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height).data;
  for (let y = height - 1; y > height * .55; y--) {
    let filled = 0;
    for (let x = 0; x < width; x += 2) if (data[(y * width + x) * 4 + 3]! > 100) filled += 2;
    if (filled > width * .5) return (y + 1) / height;
  }
  return 1;
}

function paintPc(size: PcSize, fort: Fortification, color: string, capital: boolean, R: number, style: Architecture, buildings?: BuildingLayer): Sprite {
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

  const [tile, facade, trim] = architecture[style];
  const plain = style === 'common';
  const darkFortress = style === 'mordor';
  const windowColor = darkFortress || style === 'dwarven' || style === 'isengard' ? trim : INK;
  // All roofs share a baseline and footprint. Change the profile inside that box.
  const cap = (cx: number, base: number, hw: number, height: number, fallback: string) => {
    const roof = plain ? fallback : tile;
    const dark = shade(roof, -.36);
    const top = base - height;
    if (darkFortress) {
      // Split black spires around a recessed, ember-red face.
      p.tri(cx,top-one,base,hw+one,'#100d19');
      p.tri(cx,top+height*.24,base,hw*.72,roof,dark);
      for (const dir of [-1,1]) {
        const x = cx+dir*hw*.78;
        p.tri(x,top+height*.16,base+one,hw*.3+one,'#100d19');
        p.rect(x,base-height*.38,one,height*.38,'#544264');
      }
      p.rect(cx-hw,base,hw*2,one,'#991f22');
      p.rect(cx-one*.5,base-height*.32,one,height*.32,trim);
      return;
    }
    if (style === 'harad') {
      // Flat earthen parapet and exposed timber beam ends.
      p.rect(cx-hw-one,base-height*.38-one,2*hw+2*one,height*.38+2*one,INK);
      p.rect(cx-hw,base-height*.38,2*hw,height*.38,roof);
      p.rect(cx-hw,base-height*.38,2*hw,one,trim);
      for (const offset of [-.7,0,.7]) p.rect(cx+offset*hw,base+one,one,one,INK);
    } else if (style === 'woodmen') {
      p.tri(cx,top-one,base+one,hw+one,INK);
      p.tri(cx,top,base,hw,roof,dark);
      p.tri(cx,top+height*.36,base,hw*.62,facade);
      p.rect(cx-one,top-one,2*one,2*one,trim);
    } else if (style === 'dwarven' || style === 'isengard') {
      const iron = style === 'isengard';
      for (let i=0; i<3; i++) {
        const half = hw * (iron ? .74 : .46 + .27*i);
        const y = top + i*height/3;
        p.rect(cx-half-one,y-one,2*half+2*one,height/3+2*one,INK);
        p.rect(cx-half,y,2*half,height/3+one,roof);
        p.rect(cx,y,half,height/3+one,dark);
      }
      if (iron) for (const dir of [-1,1]) {
        const x = cx + dir*hw*.64;
        p.tri(x,top-height*.36,base,hw*.27,INK);
        p.rect(x,top,one,height*.7,trim);
      }
    } else {
      const peak = style === 'elven' ? top-height*.26 : top;
      p.tri(cx,peak-one,base+one,hw+one,INK);
      p.tri(cx,peak,base,hw,roof,dark);
      if (style === 'elven') {
        for (const dir of [-1,1]) {
          const x = cx + dir*hw*.88;
          p.tri(x,base-height*.44,base,hw*.22,roof);
        }
        p.rect(cx,peak-one,one,height*.4,trim);
      }
      if (style === 'rohan' || style === 'eothraim') for (const dir of [-1,1]) {
        p.rect(cx+dir*one-one,top-one,one*2,one*2,trim);
        p.rect(cx+dir*2*one,top-2*one,one,one,INK);
      }
    }
    if (!plain) p.rect(cx-hw,base,hw*2,one,trim);
  };

  const timber = style === 'woodmen' || style === 'eothraim';
  const localMaterial = darkFortress || style === 'woodland' || timber || style === 'harad' || style === 'eastern';
  const wallBase = localMaterial ? (style === 'eastern' ? '#95603a' : facade) : STONE;
  const wallDark = localMaterial ? shade(wallBase,-.35) : STONE_D;
  const wallLight = darkFortress ? '#524365' : localMaterial ? shade(wallBase,.32) : STONE_L;
  const logs = (x: number, base: number, w: number, h: number) => {
    if (!timber) return;
    for (let y = base - .65; y > base-h; y -= .7) {
      p.rect(X(x),Y(y),w*u,one,wallDark);
      p.rect(X(x)-one,Y(y),2*one,one,trim);
    }
    for (const post of [x,x+w-.35]) p.rect(X(post),Y(base-h),one,h*u,tile);
  };
  const house = (x: number, base: number, w: number, h: number, rh: number, roof: string): void => {
    p.rect(X(x) - one, Y(base - h) - one, w * u + 2 * one, h * u + 2 * one, INK);
    p.rect(X(x), Y(base - h), w * u, h * u, facade);
    p.rect(X(x + w * 0.65), Y(base - h), w * 0.35 * u, h * u, plain ? '#bfa877' : shade(facade,-.32));
    logs(x,base,w,h);
    cap(X(x + w / 2), Y(base - h), (w / 2 + .5)*u, rh*u, roof);
    if (w * u >= 3) p.rect(X(x + w * 0.3), Y(base - h * 0.55), Math.max(1, u * 0.6), Math.max(1, u * 0.6), windowColor);
  };
  const tower = (x: number, base: number, w: number, h: number, roof: string | null): void => {
    p.rect(X(x) - one, Y(base - h) - one, w * u + 2 * one, h * u + 2 * one, INK);
    p.rect(X(x), Y(base - h), w * u, h * u, wallBase);
    p.rect(X(x + w * 0.6), Y(base - h), w * 0.4 * u, h * u, wallDark);
    p.rect(X(x), Y(base - h), Math.max(1, w * 0.25 * u), h * u, wallLight);
    logs(x,base,w,h);
    p.rect(X(x + w * 0.4), Y(base - h * 0.6), Math.max(1, u * 0.45), Math.max(1, u * 0.8), INK);
    if (darkFortress) {
      p.rect(X(x+w*.4),Y(base-h*.7),one,h*u*.3,trim);
      p.rect(X(x+w*.4),Y(base-h*.65),one,one,'#ffda67');
    }
    if (timber) {
      // Open watch platform on timber posts with overhanging pitched eaves.
      p.rect(X(x-.25), Y(base-h), (w+.5)*u, h*.32*u, INK);
      for (const dx of [0, w-.3]) p.rect(X(x+dx), Y(base-h), .3*u, h*.36*u, wallLight);
      cap(X(x+w/2), Y(base-h), (w/2+.55)*u, w*.8*u, tile);
      return;
    }
    if (roof) {
      cap(X(x+w/2), Y(base-h), (w/2+.35)*u, w*1.3*u, roof);
      if (!plain) p.rect(X(x+w*.38),Y(base-h*.72),one,h*u*.3,windowColor);
    } else {
      crenels(x, base - h, w);
    }
  };
  const crenels = (x: number, top: number, w: number): void => {
    const n = Math.max(2, Math.round(w / 0.9));
    const cw = w / (n * 2 - 1);
    for (let i = 0; i < n; i++) {
      const cx = x + i * 2 * cw;
      if (darkFortress) {
        const tip = Y(top - (i === 0 || i === n-1 ? 1.5 : .9));
        p.tri(X(cx+cw/2),tip,Y(top)+one,cw*u*.5+one,'#100d19');
        p.rect(X(cx),Y(top-.45),one,.45*u,wallLight);
        continue;
      }
      p.rect(X(cx) - one, Y(top - 0.8) - one, cw * u + 2 * one, 0.8 * u + one, INK);
      p.rect(X(cx), Y(top - 0.8), cw * u, 0.8 * u, i === 0 ? wallLight : wallBase);
    }
  };
  const wall = (x0: number, x1: number, base: number, h: number): void => {
    if (timber) {
      for (let x = x0; x < x1; x += .8) {
        const y = base - h;
        p.rect(X(x), Y(y), .81*u, h*u, '#4d291b');
        p.rect(X(x), Y(y), .54*u, h*u, wallBase);
        p.tri(X(x+.34), Y(y-.87), Y(y)+one, .4*u, '#eab374', wallBase);
      }
      p.rect(X(x0), Y(base-.6), (x1-x0)*u, one, '#5b301c');
      return;
    }
    p.rect(X(x0) - one, Y(base - h) - one, (x1 - x0) * u + 2 * one, h * u + 2 * one, INK);
    p.rect(X(x0), Y(base - h), (x1 - x0) * u, h * u, wallBase);
    p.rect(X(x0), Y(base - h * 0.35), (x1 - x0) * u, h * 0.35 * u, wallDark);
    for (let x = x0 + 0.6; x < x1 - 0.4; x += 1.7) p.rect(X(x), Y(base - h * 0.75), Math.max(1, u * 0.7), 1, darkFortress ? trim : wallLight);
    logs(x0,base,x1-x0,h);
    crenels(x0, base - h, x1 - x0);
  };
  const shadow = (rx: number, cy: number): void => {
    ctx.globalAlpha = 0.28;
    p.oval(X(0), Y(cy), rx * u, 1.3 * u, '#1a0f06');
    ctx.globalAlpha = 1;
  };

  // A low stepped footprint separates the settlement from roads and hill textures.
  const radius = {camp:5.2,village:6,town:7,major_town:7.8,city:8.6}[size];
  const ground = size==='camp' ? 3.4 : size==='village' ? 3.9 : 4.7;
  const soil = darkFortress ? '#503238' : timber ? '#826038' : '#98754c';
  p.oval(ox,Y(ground+.38),radius*u,1.42*u,'#26172488');
  p.oval(ox,Y(ground),radius*u,1.22*u,soil);
  p.oval(ox,Y(ground-.18),(radius-.32)*u,1.04*u,darkFortress ? '#6d4c48' : '#cda669');
  for (let i=0;i<8;i++) {
    const x=(i-3.5)*radius/4;
    p.rect(X(x),Y(ground+.53-.42*(x/radius)**2),u*.62,one,i%2 ? soil : trim);
  }
  let crownAnchor: [number, number] = [0, -4];
  if (buildings) {
    const layer = buildings.draw();
    const span = { city: 18, major_town: 17, town: 15, village: 13, camp: 11 }[size];
    const aspect = layer.width / layer.height;
    const width = span * Math.min(1, aspect * .94);
    const height = span * Math.min(.82, 1.15 / aspect);
    // Behind real walls the town stands on higher ground.
    const top = (FORT_LEVEL[fort] > 1 ? 3.6 : 5) - height * (FORT_LEVEL[fort] > 1 ? footing(layer.canvas) : 1);
    p.oval(ox, Y(4.5), width * u * .48, u * 1.1, '#20172077');
    if (FORT_LEVEL[fort] > 1) p.oval(ox, Y(3.7), width * u * .47, u * 1.5, soil);
    // Average the painting down to map resolution, then harden its skyline and restore the contrast.
    const w=Math.max(1,Math.round(width*u)), h=Math.max(1,Math.round(height*u));
    const small=document.createElement('canvas');
    small.width=w;
    small.height=h;
    const shrink=small.getContext('2d',{willReadFrequently:true})!;
    shrink.imageSmoothingEnabled=true;
    shrink.imageSmoothingQuality='high';
    shrink.drawImage(layer.canvas,layer.left,layer.top,layer.width,layer.height,0,0,w,h);
    const art=shrink.getImageData(0,0,w,h);
    for (let i=0;i<art.data.length;i+=4) {
      art.data[i+3]=art.data[i+3]!>105 ? 255 : 0;
      const mean=(art.data[i]!+art.data[i+1]!+art.data[i+2]!)/3;
      for (let j=0;j<3;j++) art.data[i+j]=124+(mean+(art.data[i+j]!-mean)*1.2-122)*(mean>122 ? 1.04 : 1.12);
    }
    shrink.putImageData(art,0,0);
    const [cutout,brush]=newCanvas(w,h);
    brush.drawImage(small,0,0);
    const left=Math.round(ox-w/2), upper=Math.round(Y(top));
    brush.globalCompositeOperation='source-in';
    brush.fillStyle=darkFortress ? '#be8354' : '#302027';
    brush.fillRect(0,0,w,h);
    for (const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]] as const)
      ctx.drawImage(cutout,left+dx*one,upper+dy*one);
    ctx.drawImage(small,left,upper);
    crownAnchor = [-5.5, Math.max(-6.3,Math.min(-4.4,top+1.6))];
  } else if (timber && size !== 'camp' && size !== 'village') {
    const wide = size === 'town' ? 5 : size === 'major_town' ? 6 : 7;
    shadow(wide, 4);
    for (const d of [-1, 1]) {
      house(d * 3 - 2, .4, 4, 2.8, 2.7, tile);
      house(d * (wide - 1.6) - 1.7, 3.5, 3.4, 2.5, 2.2, tile);
    }
    const half = style === 'woodmen' ? 3 : 3.8;
    house(-half, 3.6, half * 2, 5, size === 'town' ? 3.3 : 4.5, tile);
    for (const d of [-1,1]) {
      p.rect(X(d * (half-.5)), Y(-1.3), .45*u, 5*u, '#592a1a');
      p.rect(X(d*1.7-.35), Y(.1), .75*u, 1.15*u, '#ffcb68');
      if (size === 'city') tower(d * 5 - 1, 2, 2, 6, tile);
    }
    p.rect(X(-.95), Y(.6), 1.9*u, 3*u, INK);
    p.rect(X(-1.3), Y(.3), 2.6*u, .4*u, trim);
    for (const d of [-1,1]) wall(d < 0 ? -wide : 1.3, d < 0 ? -1.3 : wide, 4.5, 1.6);
    crownAnchor = [0, -6.5];
  } else if (style === 'woodland') {
    const rank = { camp: 0, village: 1, town: 2, major_town: 3, city: 4 }[size];
    const deck = 1 - rank * 1.48;
    const spread = 2.4 + rank * .28;
    shadow(4 + rank * .78, 4);
    // An open lantern hall under each canopy, with roots bracing the platform.
    const tree = (x: number, floor: number, radius: number) => {
      const cx = X(x), cy = Y(floor), r = radius*u;
      const base = Y(4), trunk = .21*r;
      p.tri(cx,cy,base,r*.56,INK);
      p.tri(cx,cy,base-one,r*.43,facade,wallDark);
      p.rect(cx-trunk-one,cy,2*trunk+2*one,base-cy,INK);
      p.rect(cx-trunk,cy,2*trunk,base-cy,facade);
      p.rect(cx,cy,trunk,base-cy,wallDark);
      for (const dir of [-1,1]) {
        for (let j=0; j<r*.6; j++) {
          const bx = cx+dir*(trunk+j);
          p.rect(bx,cy+r*.6-j,one,one*2,INK);
          p.rect(bx,cy+r*.6-j,one,one,wallLight);
        }
      }
      p.rect(cx-r*.64,cy-r*.78,r*1.28,r*.78,'#153138');
      for (const d of [-.5,0,.5]) {
        p.rect(cx+r*d-one,cy-r*.57,one*2,r*.46,'#fff4ba');
        p.rect(cx+r*d-one,cy-r*.29,one*2,r*.18,trim);
      }
      p.rect(cx-r*.86,cy-one,r*1.72,one*3,INK);
      p.rect(cx-r*.82,cy,r*1.64,one,trim);
      // Overlapping leaf clusters with a shaded underside and sunlit tips.
      for (const d of [-1,1,0]) {
        const lx = cx + d*r*.53, ly = cy-r*(d ? .86 : 1.21);
        const w = r*(d ? .54 : .69);
        p.oval(lx,ly,w+one,w*.73+one,'#102b28');
        p.oval(lx,ly,w,w*.73,'#165439');
        p.oval(lx-w*.1,ly-w*.16,w*.87,w*.54,tile);
        p.oval(lx-w*.23,ly-w*.35,w*.57,w*.32,'#80b64b');
        p.rect(lx-w*.48,ly-w*.52,w*.48,one,'#def281');
      }
    };
    if (rank >= 2) {
      // Rope bridges drop from the high central hall to the outlying trees.
      for (const dir of [-1,1]) {
        const reach = 4.65*u;
        for (let i=0; i<=reach; i++) {
          const t = i/reach;
          const y = Y(deck+(1.45-deck)*t+1.15*Math.sin(Math.PI*t));
          p.rect(X(0)+dir*i,y,1,2*one,INK);
          p.rect(X(0)+dir*i,y,1,one,trim);
          p.rect(X(0)+dir*i,y-u,1,one,wallLight);
        }
      }
    }
    tree(0,deck,spread);
    if (rank >= 1) tree(-3.9,1.7,1.85);
    if (rank >= 2) tree(4.3,1.45,2.1);
    if (rank >= 3) tree(-.7,.45,2.16);
    if (rank === 4) tree(2.7,-1.7,1.85);
    crownAnchor = [0,deck-spread*1.73-.45];
  } else if (style === 'eastern') {
    // Layer low felt gers around a larger central pavilion.
    const ger = (x: number, base: number, radius: number) => {
      const cx = X(x), r = radius*u, floor = Y(base), eave = floor-r*.72;
      p.oval(cx,floor,r+one,r*.23+one,INK);
      p.rect(cx-r-one,eave,2*r+2*one,r*.72,INK);
      p.oval(cx,floor,r,r*.23,facade);
      p.rect(cx-r,eave,2*r,r*.72,facade);
      p.rect(cx+r*.55,eave,r*.45,r*.72,shade(facade,-.29));
      p.tri(cx,eave-r*.68-one,eave+one,r+2*one,INK);
      p.tri(cx,eave-r*.68,eave,r+one,tile,facade);
      p.rect(cx-r*.24,eave-r*.68,r*.48,one,INK);
      p.rect(cx-r,eave,2*r,one,trim);
      p.rect(cx-r*.26,floor-r*.49,r*.52,r*.66,trim);
      p.rect(cx-r*.13,floor-r*.38,r*.26,r*.55,INK);
    };
    const rank = { camp: 0, village: 1, town: 2, major_town: 3, city: 4 }[size];
    shadow(4.6+rank*.65,3.8);
    if (rank === 0) {
      ger(2.4,2.1,2);
      ger(-1.6,3.4,2.7);
    } else {
      const r = 2.4 + rank*.48;
      const base = 2.4 - rank*.82;
      crownAnchor = [0,base-r*1.4-.5];
      if (rank >= 3) {
        ger(-4.4,.1,2);
        ger(4.4,.1,2);
      }
      ger(0,base,r);
      ger(-2.7-rank*.37,3.3,1.9+rank*.15);
      ger(2.7+rank*.37,3.3,1.9+rank*.15);
      if (rank >= 2) ger(0,4.2,2.1);
      if (rank === 4) {
        for (const x of [-5,5]) {
          p.rect(X(x),Y(-6),one,5*u,INK);
          p.rect(X(x),Y(-6),2*u,u,trim);
          p.rect(X(x),Y(-5),u,one,tile);
        }
      }
    }
  } else switch (size) {
    case 'camp': {
      shadow(4.6, 3.6);
      const tent = (cx: number, base: number, hw: number, hh: number): void => {
        p.tri(X(cx), Y(base - hh) - one, Y(base) + one, hw * u + one * 1.5, INK);
        p.tri(X(cx), Y(base - hh), Y(base), hw * u, plain ? '#e6d3a2' : tile, plain ? '#b79c66' : shade(tile,-.32));
        if (!plain) p.rect(X(cx-hw*.7),Y(base-hh*.25),hw*u*1.4,one,trim);
        p.tri(X(cx), Y(base - hh * 0.45), Y(base), hw * 0.28 * u, '#3a2614');
      };
      if (darkFortress || timber || style === 'harad') {
        house(1,2.8,3,1.7,1.3,ROOF);
        house(-3.8,3.6,4,2,1.7,ROOF);
      } else {
        tent(2.4, 2.6, 2.4, 3.5);
        tent(-1.5, 3.6, 3.1, 4.8);
        p.rect(X(-1.5),Y(-3.1),one,1.9*u,INK);
        p.rect(X(-1.5),Y(-3.1),2.2*u,.8*u,color);
        p.rect(X(-1.5),Y(-3.1),2.2*u,one,trim);
      }
      p.oval(X(2.5),Y(3.8),u*1.1,u*.48,INK);
      p.tri(X(2.5),Y(1.7),Y(3.8),.74*u,'#e65120');
      p.tri(X(2.4),Y(2.4),Y(3.8),.42*u,'#fff093');
      crownAnchor = [0, -3.4];
      break;
    }
    case 'village': {
      shadow(5.2, 3.8);
      p.rect(X(.8),Y(-4.2),u,3*u,INK);
      p.rect(X(.95),Y(-4),u*.55,2*u,'#ad7653');
      house(-2.1, 2.6, 4.6, 3.4, 2.9, THATCH);
      house(-5.3, 3.6, 3.7, 2.6, 1.9, ROOF);
      house(1.8, 3.9, 3.6, 2.5, 2, ROOF);
      p.rect(X(-.64),Y(.45),1.3*u,2.4*u,INK);
      p.rect(X(-.35),Y(.74),.7*u,1.8*u,'#7c4223');
      for (const x of [-4.3,2.8]) p.rect(X(x),Y(2.1),.6*u,.7*u,'#ffcb57');
      crownAnchor = [0, -4.7];
      break;
    }
    case 'town':
    case 'major_town': {
      const major = size === 'major_town';
      shadow(major ? 6.6 : 6, 4.3);
      // Twin roofed towers remain visible even behind a citadel.
      if (major) tower(-3.1, 2.6, 2, 6, '#55657a');
      tower(major ? .1 : -.9, 2.6, 2.2, major ? 7 : 6, '#55657a');
      house(-4.8, 2.9, 3.2, 2.3, 1.7, ROOF);
      house(1.6, 2.5, 3.4, 2.6, 1.8, THATCH);
      house(-3.0, 3.8, 2.8, 2.0, 1.5, THATCH);
      if (major) house(3.4, 3.6, 2.8, 2.1, 1.5, ROOF);
      wall(major ? -5.8 : -5.6, major ? 5.8 : 5.6, 4.8, 1.5);
      if (major) {
        tower(-6.6, 4.9, 1.9, 3.6, null);
        tower(4.7, 4.9, 1.9, 3.6, null);
      }
      crownAnchor = [0, major ? -8.5 : -7.5];
      break;
    }
    case 'city': {
      shadow(7, 4.6);
      // keep
      p.rect(X(-2.6) - one, Y(-4.2) - one, 5.2 * u + 2 * one, 6.6 * u + 2 * one, INK);
      p.rect(X(-2.6), Y(-4.2), 5.2 * u, 6.6 * u, wallBase);
      p.rect(X(0.9), Y(-4.2), 1.7 * u, 6.6 * u, wallDark);
      p.rect(X(-2.6), Y(-4.2), 0.8 * u, 6.6 * u, wallLight);
      crenels(-2.6, -4.2, 5.2);
      p.rect(X(-1.3), Y(-2.4), Math.max(1, u * 0.6), Math.max(1, u * 1.1), INK);
      p.rect(X(0.8), Y(-2.4), Math.max(1, u * 0.6), Math.max(1, u * 1.1), INK);
      tower(-0.7, -4.6, 1.4, 2.2, color);
      if (!plain) {
        p.rect(X(-2.5),Y(-3.9),5*u,5*u,facade);
        p.rect(X(-2.5),Y(-3.9),5*u,one,trim);
        logs(-2.5,1.1,5,5);
        for (const x of [-1.6,-.3,1]) p.rect(X(x),Y(-3.1),u*.6,2*u,windowColor);
      }
      // flanking towers with roofs in the owner's colour
      tower(-6.2, 4.6, 2.3, 6.2, color);
      tower(3.9, 4.6, 2.3, 6.2, color);
      wall(-4.0, 4.0, 4.8, 2.6);
      // gate
      p.rect(X(-0.9), Y(3.0), 1.8 * u, 1.8 * u, INK);
      p.rect(X(-0.6), Y(3.3), 1.2 * u, 1.5 * u, '#4a3019');
      if (darkFortress) {
        p.tri(X(0),Y(1.7),Y(3.2),1.2*u,'#100d19');
        p.rect(X(-.6),Y(3.2),1.2*u,1.6*u,'#a12419');
        for (const x of [-.38,.15]) p.rect(X(x),Y(3.5),one,1.3*u,trim);
      }
      crownAnchor = [0, -9.4];
      break;
    }
  }

  // Fortification in front of the settlement.
  // Leave the card gates visible above the fortification marker.
  const level = FORT_LEVEL[fort];
  ctx.save();
  ctx.translate(ox,Y(ground+1));
  ctx.scale(Math.min(1,radius/8),buildings ? .81 : .88);
  ctx.translate(-ox,-Y(6));
  if (level === 1) {
    tower(5.35, 5.7, 2.1, 6, null);
    p.rect(X(6.1),Y(.5),.52*u,.94*u,darkFortress ? '#ff5d29' : '#ffde8a');
  } else if (level === 2 && timber) {
    wall(-6.7, 6.7, 5.7, 2);
  } else if (level === 2) {
    for (let x = -6.8; x <= 6.8; x += 0.9) {
      const base = 5.5 - Math.cos((x / 7) * (Math.PI / 2)) * 0.9;
      p.rect(X(x) - one, Y(base - 1.7) - one, 0.6 * u + 2 * one, 1.7 * u + 2 * one, INK);
      p.rect(X(x), Y(base - 1.7), 0.6 * u, 1.7 * u, darkFortress ? wallBase : '#8a5a2b');
      p.rect(X(x), Y(base - 1.7), Math.max(1, 0.25 * u), 1.7 * u, darkFortress ? wallLight : '#b07a40');
    }
  } else if (level >= 3) {
    wall(-7.2, 7.2, 6.4, 1.6);
    const towers = level === 3 ? [-7.6, 6.0] : level === 4 ? [-7.6, -0.9, 6.0] : [-7.6, -4.2, 2.4, 6.0];
    for (const tx of towers) tower(tx, 6.6, 1.8, 3.1, null);
    if (level === 5) wall(-6.0, 6.0, 7.4, 0.9);
  }

  if (level>=2) {
    // Reopen the gate through each wall, including the double ring of a citadel.
    const base=level===5 ? 7.4 : level===2 ? 5.6 : 6.4;
    const lintel=base-(level>=4 ? 3.3 : 2.5);
    p.rect(X(-1.35),Y(lintel),2.7*u,(base-lintel)*u,INK);
    p.rect(X(-1.04),Y(lintel+.25),2.08*u,(base-lintel-.25)*u,wallLight);
    p.oval(ox,Y(lintel+1.35),.74*u,.73*u,INK);
    p.rect(X(-.74),Y(lintel+1.28),1.48*u,(base-lintel-1.28)*u,INK);
    p.rect(X(-.38),Y(base-.7),.76*u,.7*u,darkFortress ? '#e85520' : '#9d592f');
    for (const dir of [-1,1]) {
      p.rect(X(dir*1.57)-one,Y(lintel+.64),2*one,3*one,INK);
      p.rect(X(dir*1.57)-one,Y(lintel+.71),2*one,2*one,'#ffca51');
    }
  }
  ctx.restore();
  if (capital) {
    if (R >= 24) {
      const s = Math.max(1, Math.round(R / 26));
      p.grid(ICONS.crown, Math.round(X(crownAnchor[0]) - 6 * s), Y(crownAnchor[1]) - 11 * s, s);
    } else {
      const cx = X(crownAnchor[0]);
      const top = Y(crownAnchor[1]) - 2.6 * u;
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

/** Moored fleets share one still frame with bundled canvas and shipped oars. */
export function shipSprite(color: string, war: boolean, army: boolean, phase = 0, moored = false): Sprite {
  if (moored) phase = 0;
  const key = ['ship', color, war, army, phase, moored].join('|');
  const cached = unitCache.get(key);
  if (cached) return cached;
  const [canvas, ctx] = newCanvas(62, 52);
  if (moored) new Px(ctx).oval(31, 46, 17, 2, '#24172066');
  paintShip(ctx, 31, 46 + ([0, -1, 0, 1][phase] ?? 0), war ? 'warship' : 'cog',
    { flag: flagTones(color), phase, furled: moored, standard: army });
  const sprite = { canvas, ox: 31, oy: 47, r: army ? 46 : 54 };
  unitCache.set(key, sprite);
  return sprite;
}
/** Dark, middle and light cloth of a nation. */
export const flagTones = (color: string): [string, string, string] => [shade(color, -.4), color, shade(color, .35)];

export const walkFrames = ['step0','step1','step2','step3','step4','step5','step6','step7'] as const;
export function walkIndex(hexes: number) {
  return Math.floor(hexes * 2 * walkFrames.length) % walkFrames.length;
}
export type Pose = typeof walkFrames[number] | 'rest' | 'inhale' | 'blink' | 'left' | 'right' | 'pass' | 'guard' | 'lower' | 'level' | 'thrust' | `idle${number}` | `drill${number}`;

/** Smooth sixteen-beat loops at `beat` steps of about a ninth of a second. */
export const figureBeat = (now: number) => 1 + Math.floor(now / 110);
export function livePose(beat: number, id: string, ordered = false): Pose {
  if (!beat) return ordered ? 'level' : 'rest';
  let phase = beat;
  for (const c of id) phase += c.charCodeAt(0) * 7;
  return `${ordered ? 'drill' : 'idle'}${phase & 15}`;
}

export function idlePose(tick: number, id: string): Pose {
  if (!tick) return 'rest';
  let phase = tick;
  for (const c of id) phase += c.charCodeAt(0) * 7;
  if (phase % 23 === 0) return 'blink';
  return phase % 14 < 6 ? 'inhale' : 'rest';
}

export function armySprite(color: string, side: Alliance, look: Look = side === 'dark' ? 'orc' : 'guard', pose: Pose = 'rest'): Sprite {
  const key = `army|${side}|${look}|${color}|${pose}`;
  const cached = unitCache.get(key);
  if (cached) return cached;
  const sprite = standardBearer(color, side, look, pose);
  unitCache.set(key, sprite);
  return sprite;
}

// Clothing follows the nation of origin. Allegiance is conveyed by the standard.
const earlyLooks = ['woodsman','northman','rider','guard','guard','guard','guard','dwarf','elf','elf',
  'orc','orc','orc','orc','orc','orc','orc','orc','orc','orc',
  'corsair','desert','highlander','ranger','east'] as const;
// Starting roster identities differ between the two campaigns.
const wraiths = {
  '1650': ['c1106','c1203','c1305','c1404','c1501','c1602','c1704','c1802','c1903'],
  '2950': ['c1107','c1204','c1303','c1404','c1501','c1604','c1701','c1802','c1907'],
};
const heraldry = {
  star: ['....v....','.v..v..v.','..vvgvv..','..vgggv..','vvggvggvv','..vgggv..','..vvgvv..','.v..v..v.','....v....'],
  leaf: ['......ggg','...gggbag','..gggbabg','.gggbabg.','.ggbabgg.','.gbabgg..','.babgg...','.agg.....','g........'],
  sun: ['....g....','.g.....g.','...ggg...','..ggvgg..','g.gvsvg.g','..ggvgg..','...ggg...','.g.....g.','....g....'],
  axe: ['.v..g..v.','.vvvgvvv.','vvvmgmvvv','vv..g..vv','v...g...v','....g....','....g....','....g....','....g....'],
  paw: ['..g...g..','..g...g..','g.......g','g..ggg..g','..ggvgg..','.ggvvvgg.','.gggvggg.','.gg...gg.','.........'],
  tower: ['v...v...v','vv.vvv.vv','vvvvvvvvv','.mmmmmmm.','..vvvvv..','..vvgvv..','..vvgvv..','.vvxxxvv.','vvvvvvvvv'],
  moon: ['...vvvv..','..vvv....','.vvv.....','.vvv...g.','.vvv..ggg','.vvv...g.','..vvv....','...vvvvv.','....vvv..'],
  blade: ['....v....','...vvv...','...vvm...','...vvm...','...vvm...','.g.vvm.g.','..ggggg..','....g....','....g....'],
};
type Coat = typeof earlyLooks[number] | 'wizard' | 'shade';
const heroes: Record<string, [Coat,string,keyof typeof heraldry]> = {
  'Aragorn II':['ranger','#243964','star'], Legolas:['elf','#276641','leaf'],
  Gimli:['dwarf','#952e19','axe'], Beorn:['woodsman','#753914','paw'],
  Galadriel:['elf','#216580','sun'], Elrond:['elf','#543573','moon'],
  Thranduil:['elf','#76491a','leaf'], Glorfindel:['elf','#315594','star'],
  Boromir:['guard','#842b28','tower'], Faramir:['ranger','#214e42','tower'],
  Eomer:['rider','#8a281d','blade'], Eowyn:['rider','#205367','star'],
  Theoden:['rider','#265232','sun'], 'Thorin Oakenshield':['dwarf','#2b4478','axe'],
  'Saruman the White':['wizard','#422950','tower'], 'Bard I':['northman','#303657','blade'],
  'Dain II':['dwarf','#653529','sun'], Gothmog:['orc','#901f15','blade'],
};
type Look = Coat | `hero:${string}`;

/** The coat and shield a named hero wears. */
export function heroCrest(look: Look) {
  const hero = look.startsWith('hero:') ? heroes[look.slice(5)] : undefined;
  return hero ? { coat: hero[0], color: hero[1], art: heraldry[hero[2]] } : null;
}

function modelled(color: string, look: Look, pose: Pose, banner: boolean): HTMLCanvasElement {
  const step = walkFrames.findIndex(f => f === pose);
  const beat = Number(/\d+$/.exec(pose)?.[0] ?? 0);
  const kind = step >= 0 || pose === 'left' || pose === 'right' || pose === 'pass' ? 'walk' : pose.startsWith('idle') ? 'idle' : pose.startsWith('drill') ? 'drill' : 'still';
  const stage = pose === 'guard' ? 2 : pose === 'lower' ? 3 : pose === 'level' ? 5 : pose === 'thrust' ? 7 : -1;
  const motion: Motion = stage >= 0 ? { kind: 'drill', beat: stage } : { kind, beat: step >= 0 ? step : pose === 'left' ? 1 : pose === 'right' ? 5 : pose === 'pass' ? 3 : pose === 'inhale' ? 4 : beat };
  if (pose === 'inhale' || pose === 'blink') motion.kind = 'idle';
  if (pose === 'blink') motion.beat = 6;
  if (look === 'rider') return riderFigure(color, motion, banner);
  const hero = look.startsWith('hero:') ? heroes[look.slice(5)] : undefined;
  return figure(color, hero ? hero[0] : look, motion, 1, hero ? { color: hero[1], art: heraldry[hero[2]] } : null, banner);
}

/** A swallow-tailed banner bearing the alliance device, its hoist on the right (or on the left with `flip`), at `s` pixels a stitch. */
function silkOf(color: string, side: Alliance, s = 1, flip = false): HTMLCanvasElement {
  const [silk, brush] = newCanvas(26 * s, 20 * s), p = new Px(brush), H = 20 * s, W = 26 * s;
  for (let y = 0; y < H; y++) {
    const x = Math.floor(Math.min(y, H - 1 - y) / 2), left = (at: number, w: number) => flip ? W - at - w : at;
    p.rect(left(x, W - x), y, W - x, 1, INK);
    if (y > 0 && y < H - 1) p.rect(left(x + 1, W - x - 1), y, W - x - 1, 1, '#ffe29b');
    if (y > s && y < H - 1 - s) p.rect(left(x + 1 + s, W - x - 1 - s), y, W - x - 1 - s, 1, color);
  }
  p.grid(ICONS[ALLIANCE_ICON[side]], (flip ? 5 : 9) * s, 4 * s, s);
  return silk;
}
const silks = new Map<string, HTMLCanvasElement>();
/** A standard flying to the right of its pole, which stands at `x` from `top` down to `foot`. */
export function flyStandard(ctx: CanvasRenderingContext2D, color: string, side: Alliance, x: number, top: number, foot: number, t: number, s = 1): void {
  const id = color + side + s, silk = silks.get(id) ?? silkOf(color, side, s, true);
  silks.set(id, silk);
  x = Math.round(x); top = Math.round(top);
  ctx.fillStyle = INK; ctx.fillRect(x - 2, top, 5, foot - top);
  ctx.fillStyle = '#7f4d2e'; ctx.fillRect(x - 1, top + 4, 3, foot - top - 5);
  ctx.fillStyle = '#d59a58'; ctx.fillRect(x - 1, top + 4, 1, foot - top - 5);
  ctx.fillStyle = '#ffd766'; ctx.fillRect(x - 1, top + 1, 3, 3);
  for (let i = 0; i < silk.width; i++) {
    const far = i / silk.width, a = t * 4 - i * .34 / s, dy = Math.round(Math.sin(a) * far * 2.4 * s), light = Math.cos(a) * far;
    ctx.drawImage(silk, i, 0, 1, silk.height, x + 2 + i, top + 5 + dy, 1, silk.height);
    if (Math.abs(light) > .3) { ctx.fillStyle = light > 0 ? '#fff6c838' : '#12082248'; ctx.fillRect(x + 2 + i, top + 6 + dy, 1, silk.height - 2 - Math.floor(Math.max(0, i - silk.width + 10 * s) / 2)); }
  }
}

/** The army's silk ripples from the pole outwards, once per idle loop. */
export function standardBearer(color: string, side: Alliance, look: Look, pose: Pose): Sprite {
  const at = look === 'rider' ? riderAnchor : FIGURE, body = modelled(color, look, pose, true);
  // Lift the cloth clear of helmets and crests.
  const lift = 16;
  const [canvas, ctx] = newCanvas(body.width, body.height + lift);
  // One pole from finial to butt, so it can never part from the grip: behind the fist on foot,
  // and in front of the horse for a rider, whose fist is then laid back over it.
  const pole = at.hand, butt = look === 'rider' ? lift + 42 : lift + at.oy - 3;
  const shaft = () => {
    ctx.fillStyle = INK; ctx.fillRect(pole - 1, 0, 3, butt);
    ctx.fillStyle = '#edbc62'; ctx.fillRect(pole, 1, 1, butt - 2);
    ctx.fillStyle = '#fff0a5'; ctx.fillRect(pole - 1, 0, 3, 2);
  };
  if (look !== 'rider') shaft();
  ctx.drawImage(body, 0, lift);
  if (look === 'rider') { shaft(); ctx.drawImage(body, pole - 3, 27, 6, 7, pole - 3, lift + 27, 6, 7); }
  const silk = silkOf(color, side);
  const beat = Number(/\d+$/.exec(pose)?.[0] ?? 0), walking = pose.startsWith('step'), turn = beat / (walking ? 8 : 16) * Math.PI * 2;
  for (let x = 0; x < 26; x++) {
    const far = (26 - x) / 26, wave = Math.sin(turn * (walking ? 1 : 2) + x * .34), dy = Math.round(wave * far * 2.6), left = pole - 26 + x;
    ctx.drawImage(silk, x, 0, 1, 20, left, 4 + dy, 1, 20);
    const light = Math.cos(turn * (walking ? 1 : 2) + x * .34) * far;
    ctx.fillStyle = light > 0 ? `rgba(255,246,200,${light * .3})` : `rgba(18,8,34,${-light * .38})`;
    if (x > 9) ctx.fillRect(left, 5 + dy, 1, 18);
  }
  return { canvas, ox: at.ox, oy: at.oy + lift, r: 46 };
}

export function unitLook(nation: string, scenario: string, person?: { id: string; name: string }): Look {
  if (person && (scenario === '1650' || scenario === '2950')) {
    if (wraiths[scenario].includes(person.id)) return 'shade';
    if (/^c[0-9]{4}$/.test(person.id) && Object.hasOwn(heroes, person.name)) return `hero:${person.name}`;
  }
  if (scenario.endsWith('2950')) {
    if (nation === 'n04') return 'ranger';
    if (nation === 'n05') return 'elf';
    if (nation === 'n22') return 'east';
    if (nation === 'n24') return 'orc';
  }
  return earlyLooks[Number(nation.slice(1)) - 1] ?? 'ranger';
}

/** Layer a face and distinctive headgear over a nation-coloured travelling coat. */
export function characterSprite(color: string, look: Look = 'ranger', pose: Pose = 'rest'): Sprite {
  const key = 'char|' + color + '|' + look + '|' + pose;
  const cached = unitCache.get(key);
  if (cached) return cached;
  const canvas = modelled(color, look, pose, false);
  const at = look === 'rider' ? riderAnchor : FIGURE;
  const sprite = { canvas, ox: at.ox, oy: at.oy, r: 46 };
  unitCache.set(key, sprite);
  return sprite;
}

/** Relative luminance (0..1) of a #rrggbb colour. */
export function luminance(c: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(c)) return 0.5;
  const [r, g, b] = hexToRgb(c);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Draw a sprite in world units (current transform = world, hex radius = 1) anchored at (x, y), scaled by `scale`. */
const rims = new WeakMap<HTMLCanvasElement, Map<string, HTMLCanvasElement>>();

/** A thin outline hugging a sprite, about `width` thick in world units (one art pixel at least). Draw it with the sprite. */
export function drawRim(ctx: CanvasRenderingContext2D, s: Sprite, x: number, y: number, scale: number, color: string, width: number): void {
  const k = scale / s.r, t = Math.max(1, Math.round(width / k)), key = color + t;
  let cache = rims.get(s.canvas);
  if (!cache) rims.set(s.canvas, cache = new Map());
  let rim = cache.get(key);
  if (!rim) {
    const [canvas, pen] = newCanvas(s.canvas.width + 2 * t, s.canvas.height + 2 * t);
    for (let dy = -t; dy <= t; dy++) for (let dx = -t; dx <= t; dx++) if (dx * dx + dy * dy <= t * t + 1) pen.drawImage(s.canvas, t + dx, t + dy);
    pen.globalCompositeOperation = 'source-in';
    pen.fillStyle = color;
    pen.fillRect(0, 0, canvas.width, canvas.height);
    // Hollow, so nothing shows through a faded sprite.
    pen.globalCompositeOperation = 'destination-out';
    pen.drawImage(s.canvas, t, t);
    cache.set(key, rim = canvas);
  }
  ctx.drawImage(rim, x - (s.ox + t) * k, y - (s.oy + t) * k, rim.width * k, rim.height * k);
}

export function drawSprite(ctx: CanvasRenderingContext2D, s: Sprite, x: number, y: number, scale = 1): void {
  const k = scale / s.r;
  ctx.drawImage(s.canvas, x - s.ox * k, y - s.oy * k, s.canvas.width * k, s.canvas.height * k);
}
