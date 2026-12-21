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
const BASE: Record<Terrain, [string, string, string]> = {
  sea: ['#204b67', '#265977', '#2e6784'],
  coast: ['#af995f', '#d2bc7d', '#e3d29b'],
  coastalWaters: ['#317882', '#398894', '#519da0'],
  plains: ['#a3af5b', '#b6bb67', '#c6c673'],
  forest: ['#54783c', '#618746', '#729450'],
  hills: ['#aa9058', '#bda367', '#cbb57a'],
  mountains: ['#8e8879', '#a49984', '#b5aa93'],
  swamp: ['#5b6744', '#67734e', '#737e58'],
  desert: ['#d88c4c', '#e8a45e', '#f3b975'],
  wasteland: ['#281f22', '#433030', '#664035'],
};

const GROUNDS: Partial<Record<TerrainStyle, [string,string,string]>> = {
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
  const seasonal = autumn ? ['#816234','#97743a','#ae8747']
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
  // A low sun from the upper left gives each tiny tree a lit edge and a shadow.
  function tree(cx: number, ground: number, h: number, pine: boolean) {
    const gloom = style === 'mirkwood';
    const w = h * (pine ? 0.33 : 0.44);
    const y = ground - h;
    p.oval(cx + w * 0.4, ground, w * 1.1, h * 0.11, gloom ? '#162f28' : '#405528');
    p.rect(cx - 1, ground - h * 0.38, 3, h * 0.39, '#302515');
    p.rect(cx, ground - h * 0.3, 1, h * 0.26, '#996036');
    if (pine) {
      for (let tier = 2; tier >= 0; tier--) {
        const tip = cx + wind * (1 - tier * .45);
        const top = y + tier * h * 0.18;
        const bottom = top + h * 0.45;
        const r = w * (0.62 + tier * 0.19);
        p.tri(tip, top - 1, bottom + 1, r + 1, '#172e20');
        p.tri(tip, top, bottom, r, gloom ? '#326956' : '#42743a', gloom ? '#102f2e' : '#214c32');
        p.tri(tip - r * 0.22, top + 1, top + h * 0.3, r * 0.34, gloom ? '#659467' : '#80a947');
      }
    } else {
      const bright = rnd() > 0.45;
      const leaf = autumn ? (bright ? '#dda13b' : '#b95525') : bright ? '#779b36' : '#548235';
      for (const [dx, dy, size] of [[0,0.44,1],[-0.43,0.46,0.64],[0.44,0.43,0.63],[0,0.28,0.72]] as const) {
        const x = cx + w * dx + wind * (1.45 - dy * 2), mid = y + h * dy, r = w * size;
        p.oval(x, mid, r + 1, r * 0.86 + 1, '#1b371d');
        p.oval(x, mid, r, r * 0.86, autumn ? '#79371e' : '#305726');
        p.oval(x - r * 0.16, mid - r * 0.23, r * 0.76, r * 0.57, leaf);
        p.rect(x - r * 0.52, mid - r * 0.59, r * 0.64, 1, autumn ? '#ffd976' : '#afc85a');
      }
    }
  }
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
      // Sandy ground with small beach grass clumps. Surf belongs on the wet side.
      for (const [x, y] of scatter(small ? 3 : 7, 0.8)) {
        const cx = ox + x, cy = oy + y;
        p.rect(cx - u, cy, 2 * u, 1, '#9d824f');
        p.rect(cx - u, cy + 1, u, 1, '#f5e8b3');
        if (rnd() < 0.6) {
          p.rect(cx, cy - u, 1, u, '#646632');
          p.rect(cx + 1, cy - u * .65, 1, u * .65, '#899243');
        }
      }
      break;
    }
    case 'plains': {
      for (const [x, y] of scatter(small ? 4 : 9, 0.85)) {
        const cx = ox + x;
        const cy = oy + y;
        p.rect(cx - u * 0.5, cy - u * 0.8, Math.max(1, u * 0.18), u * 0.8, '#6f7a37');
        p.rect(cx + u * 0.3, cy - u * 0.9, Math.max(1, u * 0.18), u * 0.9, '#6f7a37');
        p.rect(cx - u * 0.1 + wind, cy - u * 1.1, Math.max(1, u * 0.18), u * 1.1, '#808b42');
        if (rnd() < 0.25 && !small) p.rect(cx + u * 0.9, cy - u * 0.4, Math.max(1, u * 0.3), Math.max(1, u * 0.3), rnd() < 0.5 ? '#f1e3a2' : '#d9774a');
      }
      // Low banks of grass follow the contours. Keep their geometry fixed in the wind.
      if (R >= 17) {
        const frost = style === 'tundra';
        for (const [x,y] of scatter(5,.64)) {
          const w = R * (.08 + rnd()*.16);
          for (let i=-Math.floor(w); i<=w; i++) {
            const edge = oy+y+(i*i/w)*.19;
            p.rect(ox+x+i,edge,1,1,frost?'#697f81':'#788438');
            if (i<0) p.rect(ox+x+i,edge-1,1,1,frost?'#eff4ea':'#e2da84');
          }
        }
        if ((style === 'plain' && variant % 3 !== 0) || frost) {
          for (const [x,y] of scatter(2,.54)) {
            const h = R*(.17+rnd()*.15);
            tree(ox+x,oy+y,h,frost);
            if (!frost) tree(ox+x+h*.38,oy+y+h*.12,h*.68,false);
          }
        }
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
      const pine = variant % 3 === 0;
      for (const [x, y] of scatter(small ? 5 : style === 'mirkwood' ? 16 : 10 + variant % 5, 0.81)) {
        const size = (3.3 + rnd() * 1.55) * u;
        tree(ox + x, oy + y + size * 0.32, size, rnd() < (style === 'mirkwood' ? .92 : pine ? .8 : .38));
      }
      break;
    }
    case 'hills': {
      const mounds: [number, number, number, number][] = variant % 3 === 0 ? [
        [-.24, -.1, .41, .32], [.25, .22, .39, .36], [-.28, .4, .26, .18],
      ] : variant % 3 === 1 ? [
        [.12, -.08, .5, .29], [-.19, .29, .46, .33],
      ] : [
        [-0.32, 0.18, 0.36, 0.26],
        [0.28, -0.12, 0.34, 0.24],
        [0.12, 0.45, 0.3, 0.2],
      ];
      for (const [mx, my, w, hgt] of mounds) {
        const cx = ox + (mx * (variant % 2 ? 1 : -1) + (rnd() - 0.5) * 0.16) * R;
        const base = oy + (my + (rnd() - 0.5) * 0.1) * R;
        const hw = w * R;
        const hh = Math.max(2, hgt * R * (0.85 + rnd() * 0.48));
        // Broken escarpments with a sunlit shoulder and eroded strata.
        const lean = rnd()*.48-.24;
        const phase = rnd()*6;
        p.oval(cx+hw*.09,base,hw,.06*R,'#88673d');
        for (let i=-Math.floor(hw); i<=hw; i++) {
          const t = i/hw;
          const ridge = 1-Math.abs(t-lean*(1-t*t));
          const height = Math.round(hh*ridge**.67*(1+.09*Math.sin(t*7+phase)+.055*rnd()));
          const x = cx+i, y = base-height;
          const lit = t < lean + .12*Math.sin(phase+t*10);
          p.rect(x,y-1,1,height+2,'#57412c');
          p.rect(x,y,1,height,lit?'#c79e5c':'#80583a');
          p.rect(x,y,1,height*.46,lit?'#e4be78':'#997446');
          p.rect(x,y,1,Math.max(1,height*.18),lit?'#ffe5a0':'#b99b5d');
          if (!small && height>4) {
            p.rect(x,y+height*.66+Math.sin(i*.4),1,1,lit?'#aa8147':'#6a482f');
            if (rnd()<.3) p.rect(x,base,1,2,'#82713a');
          }
        }
      }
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
      for (const [x, y] of scatter(small ? 2 : 3, 0.6)) {
        const cx = ox + x;
        const cy = oy + y;
        const rx = u * (1.6 + rnd());
        p.oval(cx, cy, rx + 1, u * 0.7 + 1, '#3b4a33');
        p.oval(cx, cy, rx, u * 0.7, '#3d5d58');
        p.rect(cx - rx * 0.5, cy - u * 0.35, Math.max(1, rx * 0.6), 1, '#7fa298');
        if (style === 'marshes') {
          p.oval(cx, cy - u, .48*u, .75*u, '#387970');
          p.oval(cx, cy - u, .24*u, .42*u, '#92f4c2');
          p.rect(cx - .4*u, cy + 1, .9*u, 1, '#73be9a');
        }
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
          p.rect(cx - len / 2 + i, yy, 1, 1, '#ffda97');
          p.rect(cx - len / 2 + i, yy + 1, 1, Math.max(1, u * 0.5), '#bd713b');
        }
      }
      for (let i = 0; i < (small ? 3 : 8); i++) {
        const x = (rnd() - 0.5) * R * 1.4;
        const y = (rnd() - 0.5) * R * 1.4;
        if (inside(x, y, 0.85)) p.rect(ox + x, oy + y, 1, 1, '#a95e32');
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
          p.oval(ox+x, oy+y, u*.4, u*.4, '#a42e17');
          p.rect(ox + x, oy + y, Math.max(1,u*.29), Math.max(1,u*.29), '#ff9c25');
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
              if (inside(bx, by, 0.85)) p.rect(ox + bx, oy + by, 1, 1, '#ea4220');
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
      const col = terrain === 'sea' ? '#7ea5a7' : '#a9cdc3';
      for (const [x, y] of scatter(small ? 2 : terrain === 'sea' ? 4 : 5, 0.8)) {
        const cx = ox + x + wind * 2;
        const cy = oy + y - Math.abs(wind);
        const s = Math.max(1, Math.round(u * 0.34));
        p.rect(cx - 3*s, cy + s, 5*s, 1, terrain === 'sea' ? '#1f425e' : '#236d7c');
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
    const top = 5 - height;
    p.oval(ox, Y(4.5), width * u * .48, u * 1.1, '#20172077');
    ctx.save();
    // Round off roads, water and hills at the edge of the hex.
    ctx.beginPath();
    ctx.ellipse(ox, Y(top + height * .53), width * u * .54, height * u * .57, 0, 0, Math.PI * 2);
    ctx.clip();
    // Downsample the card first. Outline its actual skyline at map resolution.
    const w=Math.round(width*u), h=Math.round(height*u);
    const [cutout,brush]=newCanvas(w,h);
    brush.imageSmoothingEnabled=false;
    brush.drawImage(layer.canvas,layer.left,layer.top,layer.width,layer.height,0,0,w,h);
    const left=Math.round(ox-w/2), upper=Math.round(Y(top));
    brush.globalCompositeOperation='source-in';
    brush.fillStyle=darkFortress ? '#be8354' : '#302027';
    brush.fillRect(0,0,w,h);
    for (const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]] as const)
      ctx.drawImage(cutout,left+dx*one,upper+dy*one);
    ctx.drawImage(layer.canvas,layer.left,layer.top,layer.width,layer.height,left,upper,w,h);
    ctx.restore();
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
  const [canvas, ctx] = newCanvas(44, 44);
  const p = new Px(ctx);
  const swell = [0,-1,0,1][phase] ?? 0;
  const wind = [0,1,2,1][phase] ?? 0;
  const trim = '#ffcb63', foam = '#dcffff';
  if (moored) {
    p.oval(22,38,19,3,'#30211d66');
    p.oval(22,37,15,2,'#24172099');
  } else {
    p.oval(22,39,19,3,'#103852');
    p.rect(2+wind,40,12,1,foam);
    p.rect(26-wind,41,12,1,'#81e3ed');
    p.rect(12+phase,43,9,1,'#81e3ed');
  }
  ctx.translate(0,swell);
  const mast = war ? 16 : 21;
  const sail = (x: number, top: number, half: number, height: number) => {
    p.rect(x-1,top-5,3,36-top,INK);
    p.rect(x,top-4,1,34-top,'#e6b369');
    p.rect(x-half-2,top-1,half*2+5,3,INK);
    p.rect(x-half-1,top,half*2+3,1,trim);
    if (moored) {
      // Rigging, scalloped sailcloth and three bindings along the yard.
      for (const dir of [-1,1]) for (let i=0;i<27-top;i++) {
        p.rect(x+dir*Math.round((half-1)*i/(27-top)),top+i,1,1,'#4e372b');
      }
      for (let i=-half;i<=half;i++) {
        const tie = i===0 || Math.abs(i)===half-1;
        const drop = Math.round(Math.sin(Math.abs(i)*Math.PI/half)*2);
        p.rect(x+i,top+1,1,4+drop,INK);
        p.rect(x+i,top+1,1,3+drop,tie ? '#785031' : war ? color : '#c8a373');
        p.rect(x+i,top+1+drop,1,1,tie ? trim : war ? shade(color,.5) : '#fff5ce');
      }
      return;
    }
    for (let i=0; i<height; i++) {
      const t = i/height;
      const bow = Math.round(Math.sin(t*Math.PI)*(2+wind));
      const left = x-half+bow, w = half*2-Math.floor(t*2);
      p.rect(left-1,top+i+1,w+2,2,INK);
      p.rect(left,top+i+1,w,1,war ? '#3d3341' : '#ffecc0');
      p.rect(left+w-3,top+i+1,3,1,war ? '#211e2c' : '#b88550');
      p.rect(left+1,top+i+1,2,1,war ? '#b54632' : color);
      if (half >= 9) {
        const d = Math.abs(i-Math.floor(height/2));
        if (d < 5) p.rect(x+bow-4+d,top+i+1,9-2*d,1,war ? trim : color);
        if (d < 3) p.rect(x+bow-2+d,top+i+1,5-2*d,1,war ? color : '#fffad6');
      }
    }
  };
  if (war) sail(32,16,6,10);
  sail(mast,war ? 10 : 11,war ? 9 : 12,war ? 15 : 14);
  if (army) {
    for (let i=0; i<14; i++) {
      const y = 2+Math.round(Math.sin(i*.32+phase*Math.PI/2)*i/12);
      const h = 6-Math.floor(i/4);
      p.rect(mast+i,y-1,1,h+2,INK);
      p.rect(mast+i,y,1,h,trim);
      p.rect(mast+i,y+1,1,h-2,color);
    }
  }
  // Raised stern and a swept prow, above a tapering keel.
  for (let x=2; x<=41; x++) {
    const end = Math.abs(x-21.5)/19.5;
    const top = 29-Math.round(end**4*(war ? 9 : 5));
    const bottom = 38-Math.round(end**4*10);
    p.rect(x,top,1,bottom-top+1,INK);
    if (x===2 || x===41) continue;
    p.rect(x,top+1,1,bottom-top-1,war ? '#493139' : '#914826');
    p.rect(x,top+1,1,1,trim);
    p.rect(x,top+3,1,2,color);
  }
  if (war) {
    for (let x=9; x<=33; x+=6) {
      if (!moored) for (let j=0; j<7; j++) p.rect(x-1-j*(.52+swell*.24),33+j,2,1,'#ecd196');
      p.oval(x,32,3,3,INK);
      p.oval(x,32,2,2,trim);
      p.rect(x-1,31,2,3,color);
    }
  } else {
    for (let x=13; x<=31; x+=5) p.rect(x,34,2,2,'#ffdb85');
  }
  ctx.resetTransform();
  if (moored) {
    p.rect(37,27,1,7,INK);
    p.grid(ICONS.anchor,31,31,1);
  } else {
    p.rect(35+wind,37,6,1,foam);
    p.rect(39+wind,35-swell,2,1,foam);
  }
  const sprite = { canvas, ox:22, oy:39, r:army ? 46 : 54 };
  unitCache.set(key,sprite);
  return sprite;
}

export const walkFrames = ['step0','step1','step2','step3','step4','step5','step6','step7'] as const;
export function walkIndex(hexes: number) {
  return Math.floor(hexes * 2 * walkFrames.length) % walkFrames.length;
}
export type Pose = typeof walkFrames[number] | 'rest' | 'inhale' | 'blink' | 'left' | 'right' | 'pass' | 'guard' | 'lower' | 'level' | 'thrust';

export function orderedPose(tick: number): Pose {
  if (!tick) return 'level';
  return (['guard','lower','level','thrust','thrust','thrust','level','lower','guard','guard'] as const)[tick % 10]!;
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
  // Extend the traveller's staff into a standard. Match the exact foot anchor
  // and scale of the traveller, including during animated marches.
  const figure = characterSprite(color, look, pose);
  const [canvas, ctx] = newCanvas(figure.canvas.width + 2, 54);
  const p = new Px(ctx);
  p.rect(20, 2, 3, 29, INK);
  p.rect(21, 2, 1, 29, '#edbc62');
  p.oval(21, 2, 2, 2, INK);
  p.oval(21, 2, 1, 1, '#fff0a5');
  // Gold-edged swallowtail, with the allegiance emblem in the cloth.
  for (let y = 0; y < 16; y++) {
    const x = Math.floor(Math.min(y, 15 - y) / 2);
    p.rect(x, y + 4, 21 - x, 1, INK);
    if (y > 0 && y < 15) p.rect(x + 1, y + 4, 19 - x, 1, '#ffe29b');
    if (y > 1 && y < 14) p.rect(x + 2, y + 4, 17 - x, 1, color);
  }
  p.grid(ICONS[ALLIANCE_ICON[side]], 6, 6, 1);
  // A travelling fold dies away as it reaches the pole.
  if (pose !== 'rest') {
    const cloth = ctx.getImageData(0, 4, 20, 16);
    const phase = pose === 'left' || pose === 'inhale' ? 0 : pose === 'right' ? 3 : 1.5;
    ctx.clearRect(0,4,20,16);
    for (let x = 0; x < 20; x++) {
      const dy = Math.round((20-x)*.1*Math.sin(x*.31 + phase));
      ctx.putImageData(cloth, 0, 4+dy, x, 0, 1, 16);
    }
  }
  ctx.drawImage(figure.canvas, 1, 20);
  const sprite = { canvas, ox: figure.ox + 1, oy: figure.oy + 20, r: figure.r };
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

export function unitLook(nation: string, scenario: string, person?: { id: string; name: string }): Look {
  if (person && (scenario === '1650' || scenario === '2950')) {
    if (wraiths[scenario].includes(person.id)) return 'shade';
    if (/^c[0-9]{4}$/.test(person.id) && Object.hasOwn(heroes, person.name)) return `hero:${person.name}`;
  }
  if (scenario.endsWith('2950')) {
    if (nation === 'n04') return 'ranger';
    if (nation === 'n05') return 'elf';
    if (nation === 'n22') return 'east';
    if (nation === 'n24') return 'wizard';
  }
  return earlyLooks[Number(nation.slice(1)) - 1] ?? 'ranger';
}

/** Layer a face and distinctive headgear over a nation-coloured travelling coat. */
export function characterSprite(color: string, look: Look = 'ranger', pose: Pose = 'rest'): Sprite {
  const key = 'char|' + color + '|' + look + '|' + pose;
  const cached = unitCache.get(key);
  if (cached) return cached;
  const angle = pose === 'guard' ? .35 : pose === 'lower' ? .77 : pose === 'level' ? 1.17 : pose === 'thrust' ? 1.46 : 0;
  const [canvas, ctx] = newCanvas(angle ? 44 : 24, 34);
  const p = new Px(ctx);
  if (pose.startsWith('step')) p.oval(11,32,10,1,'#21162777');
  else tokenBase(p, 11, 31, 9, 2, color);
  const hero = look.startsWith('hero:') ? heroes[look.slice(5)] : undefined;
  if (hero) look = hero[0];
  const orc = look === 'orc';
  const dark = look === 'shade', white = look === 'wizard';
  const cloth = dark ? '#262334' : white ? '#dddacc' : color;
  const light = shade(cloth, dark ? .4 : .36), deep = shade(cloth, -.45);
  const metal = look === 'east' || look === 'rider' ? '#ce943a' : '#8298af';
  const gold = '#ffcf65', silver = '#eaf3fa';
  const hair = look === 'corsair' ? '#332330' : look === 'northman' ? '#dfab55' : look === 'ranger' ? '#563629' : white ? silver : look === 'elf' ? '#f0ce7e' : look === 'highlander' ? '#673a27' : '#ae5020';
  const skin = orc ? '#94a454' : look === 'desert' || look === 'corsair' ? '#bd7044' : '#f4b578';
  const palette: Record<string,string> = {
    x:dark ? '#101019' : INK, a:cloth, b:light, c:deep, s:skin, t:shade(skin,-.28), h:hair, d:shade(hair,-.47),
    l:shade(hair,.42), m:metal, v:silver, g:gold, r:'#e94924', w:'#54311c', k:'#070810',
  };
  palette.f = shade(skin,.41);
  palette.u = shade(metal,-.44);
  palette.j = '#56e1ca';
  const frame = walkFrames.findIndex(p => p === pose);
  const stride = pose === 'left' ? -1 : pose === 'right' ? 1 : 0;
  const walking = frame >= 0 || stride !== 0 || pose === 'pass';
  const dip = frame >= 0 ? (frame % 4 === 2 ? -1 : 0) : pose === 'inhale' || pose === 'pass' ? 1 : 0;
  const squat = look === 'dwarf';
  function stamp(left: number, top: number, rows: string[]) {
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const col = palette[row[x]!];
        if (!col) continue;
        const rowY = top + y;
        const body = left < 16;
        // Hold the staff and foot anchor steady as the shoulders settle.
        const bob = body && rowY < 22 && top !== 19 ? dip : 0;
        const swing = body && rowY >= 24 && top !== 19 ? stride : 0;
        p.rect(left + x + swing, rowY + bob, 1, 1, col);
      }
    });
  }
  // The grip stays at x=20 for all weapons and standards.
  if (!angle) {
    p.rect(19, 6, 3, 26, INK);
    p.rect(20, 6, 1, 24, '#bc8142');
    p.rect(20, 23, 1, 5, '#85552f');
    stamp(17, 1, ['...x','..xvx','..xvmx','.xvvmmx','.xvmmmx','..xmx','..xgx']);
  }
  stamp(1, squat ? 18 : 15, [
    '....xxxxxxxxxxxx','...xbbaaaggbaaccxx','..xbbbaagvgaaaaccxxx',
    '..xbaaaaagaaaaccccxsx','..xaacbaaaaacxxccxtsx','..xaccbbaaacxx.xxxxx',
    '..xtsxxwwggwwx','..xttxaaaggacxx','..xxcbbaaacaccx',
    '.xbacbbaaacaccxx','.xaacbaaaccacccx','xbacgbaaccgacccxx',
    'xaccxxxxxxxcccccx','xxxxwwx..xwwxxxxx','...xxxx..xxxxx',
  ].slice(0, walking ? (squat ? 9 : 12) : squat ? 12 : 15));
  if (frame >= 0) {
    // Each foot travels backwards during contact, then swings through with a bent knee.
    const gait = [[5,0],[3,0],[0,0],[-3,0],[-5,0],[-3,2],[0,3],[4,2]] as const;
    for (const near of [0,1]) {
      const [reach,lift] = gait[(frame+near*4)%8]!;
      const hip = 10;
      const foot = hip + reach;
      const knee = hip + Math.round(reach*.5) + lift;
      const boot = near ? '#bf7539' : '#71402e';
      for (let j=0;j<=5-lift;j++) {
        const x = Math.round(j<2 ? hip+(knee-hip)*j/2 : knee+(foot-knee)*(j-2)/Math.max(1,3-lift));
        p.rect(x-2,25+j,5,2,INK);
        p.rect(x-1,25+j,3,1,j<2 ? deep : boot);
      }
      p.rect(foot-2,29-lift,7,3,INK);
      p.rect(foot-1,29-lift,5,2,boot);
      p.rect(foot+2,29-lift,2,1,near ? '#faca81' : '#a66b40');
    }
  } else if (walking && !dark) {
    for (const side of [-1,1]) {
      const raised = side === stride;
      const x = 8 + side * (stride ? 4 : 2);
      p.rect(x,26,4,raised ? 3 : 5,INK);
      p.rect(x+1,27,2,raised ? 1 : 3,'#905231');
      p.rect(x-1,raised ? 28 : 30,6,2,INK);
      p.rect(x,raised ? 28 : 30,4,1,'#bd7940');
    }
  }
  if (orc) {
    stamp(0,0,[
      '.........xx','........xvmx','......xxvmmxx','....xxvvmmmmmxx',
      '...xvvvmmrmmmmmx','..xvvmmmmrmmmmmmx','..xmmrrrrgrrrrrmx',
      'xxxmxssssssssstmx.xx','xstxssxxxssxxxstxxsx','.xstskggksskggkstsx',
      '..xtssssttsssstttx','...xsstskkkstsstx','...xsvsttttttsvtx',
      '...xtvkkkkkkkkvtx','....xttvttttvttx','..xxxtttttttttxxx',
      '.xvmxxxtttttxxxvmx','xvvmmmmxxxxxmmmmmxx','xmmmxcccrrrcccxmmmx','xxxx...xrgrx...xxx'
    ]);
    if (!angle) stamp(17,2,['...x','x.xvx.x','xvxmxvx','xvmmvmx','xmmrmmx','.xmmmx','..xgx','..xxx']);
  } else if (dark) {
    stamp(0, 0, [
      '.........xxxx','.......xxbbacx','......xbbaaacxx','.....xbbaaaaaccx',
      '....xbbaacccaacx','....xbaaxxxxccacx','...xbaaxkkkkxxacx',
      '...xbaxkkkkkkkxcx','...xaaxkkkkkkkxcxx','..xbacxkkkkkkkkxcx',
      '..xaacxkrrkkkrkxcx','..xaacxkkkkkkkkxcx','.xbacccxkkkkkkxcacx',
      '.xaaccccxkkkkxcacxx','xxaccacccxxxxcacccx','xaccaaaccccccaaccxx',
      'xccccaabaccbaacccx','xxcccccaaagaaaccxx','..xxxccccgvgccxx',
    ]);
    if (frame < 0) stamp(1,23,['.xaacabcccacacx','xacacabcccacaccx','xacaccacccacaccx','xacaccacccacaccx','xaccxcaccxacccxcx','xaccxcacxxacccxcx','xcxx.xcx.xxaccx.x','xx...xx....xxxx']);
  } else {
    const y = squat ? 6 : 2;
    stamp(3, y, [
      '....xxxxxxx','..xxllhhhhxx','.xlhhhhhhhhdx','.xlhhhhdhhhdx',
      'xlhhhdhhhhdddx','xhhhssssssstdx','xhdsssstsssstx','xhdxxxxxxxxxtx',
      'xhdssxxsssxxtx','xhdssxxsssxxtx','xdhtssssttsstx','xdhhtttsssstx',
      '.xddhtwwwwtx','.xddhhttttx','..xxxxxxxx',
    ]);
    if (look === 'elf') {
      stamp(0, 3, ['....xxllhhhhhxx','...xlllhhhhhhhxx','...xlhhllllhhhhdx','...xhhggghgggghdx',
        'xx.xhhhhhgvghhhdx.xx','xsxxlhhhssgssshdxxsx','.xsslhxssssssshdssx',
        '..xtlhx.......hdtx','...xlhx.......hdx','...xlhx.......hdx','...xlhx.......hdx',
        '..xlhhx.......hdx','..xlhx........hdx','.xlhhx........hdx','.xhdx.........xdx','.xdx...........xx']);
    }
    if (['woodsman','dwarf','northman','wizard','highlander','rider'].includes(look)) {
      stamp(4,y+10, ['xhhstsssstttx','xdhhhddddhhdx','xhlhdssssdhhx','xhlhhhddhhhdx','.xhlhhhdhhdx','.xdhlhhdhdx','..xdhlhddx','...xdhhdx','....xdxx']);
    }
    if (look === 'woodsman') {
      stamp(1,1,['..xxx..xxxxxx..xxx','.xlhhxxlhhhhhxxhhx','.xhdhhlhhhhhhhdhdx',
        '..xhhhhhddhhhhdhx','..xlhhxhhhhhhxhhx','..xhhhghttthhghdx','..xhhhtxxxxxtthdx','..xdxtttxxxtttxdx']);
    }
    if (look === 'highlander') {
      stamp(2, 1, ['....xxxxxxxxx','...xhlhhhdhhhxx','..xlhhhhdhdhhdx','.xhhhhdhdhhhdddx',
        '.xaaaagggaaaaaax','.xbbbbbbbbbbbbax','xaaahsssssssthdx','xadx','xax']);
    }
    if (['northman','guard','rider','east','dwarf'].includes(look)) {
      stamp(2,y-1,['........xx','......xxvvxx','....xxvvvmmmx','...xvvvmmgmmmxx',
        '..xvvvmmmgmmmmx','..xvvmmmmgmmmmx','.xmmmmmmmgmmmmmx','.xgggggggggggggx',
        '.xvmxxxxxgxxxxmx','.xvmx....g...xmx','.xmmx....g...xmx','.xmmx........xmx','..xxx........xxx']);
      if (look === 'guard') {
        stamp(0,0,['x........xx.......x','xvx......xvx....xvx','xvvx.....xmx...xvvx','xvmvx....xmx..xvmvx','.xvmvx...xmx.xvmvx','.xvmvx.......xvmvx','..xvmvx.....xvmvx','...xmmx.....xmmx']);
      }
      if (look === 'east' || look === 'rider') stamp(5,0,['..xxxxxxx','.xrrrrrvxx','xrrxxxxgxx','xrx...xgx','xx....xgx']);
    }
    if (look === 'ranger' || white) {
      stamp(1,0,['.......xxxx','......xbbacxx','.....xbbaaaccx','....xbbbaaaaccx','...xbbaaaaaaccx',
        '..xbbaacccccacxx','..xbaacxxxxxxacx','.xbacxx......xacx','.xbax.........xcx',
        '.xbax.........xcx','.xbax.........xcx','xbacx.........xcx','xbacx.........xccx','xaacx.........xccx','xacx...........xcx']);
    }
    if (look === 'corsair' || look === 'desert') {
      stamp(1,2,['.....xxxxxxxx','...xxvvvvvvvvxx','..xvvvmmmmvvvvxx','..xmmvvvvvvvvvmx',
        '.xvvvvvmmmmmmmvvx','.xmmmmvvvgvvvvmmx','.xvvvvvvvgvvvvvvx','.xmmxxxxxxxxxxxxx',
        'xvmx','xvmx','xvmx','xvmx','xvmx','xmmx']);
      if (look === 'desert') stamp(5,12,['xccccaaaaaax','xaaaaaaaaccx','.xaabbbaccx','..xacccccx','...xxxxxx']);
    }
  }
  if (squat || look === 'woodsman' || look === 'highlander') {
    if (!angle) stamp(16, 5, ['...xx.xx','..xggxvx','.xmmgvvx','..xmgvmx','...xgxmx','...xgx.x','...xxx']);
  }
  if (look === 'elf') {
    stamp(4, 1, ['x....x.....x','.x..xgx...x','.xggggggggx','..xggvgxgx']);
    if (!angle) stamp(17, 7, ['..gx','..xgx','..xgx','..x.gx','..x.gx','..x.gx','..x..gx','..x..gx',
      '..x..gx','..x..gx','..x..gx','..x..gx','..x..gx','..x..gx','..x.gx','..x.gx','..xgx','..gx']);
  }
  if (dark) {
    if (!angle) stamp(17, 4, ['...x','..xvx','..xvmx','..xvmx','..xvmx','..xvmx','..xvmx','..xvmx',
      '..xvmx','..xvmx','..xvmx','x.xvmxx','xgggggx','.xxxxx']);
    stamp(5, 14, ['b.........b','.b.......b','..b.....b','...bgggb','....grg','.....g']);
  }
  if (look === 'rider') stamp(0,0,['...xxxxxxx','..xvvvgggx','.xvvxxxxxx','.xvx','xvx','xvx','xx']);
  // Break the brow line and keep the eye highlights legible at map zoom.
  if (!dark && !orc) {
    const y = squat ? 14 : 10;
    stamp(8,y,['xx.f.xx','vk.s.vk','ts.f.ts']);
    if (look === 'corsair') {
      stamp(5,8,['x........xx','.xx.....xx','..xxxx.xxx','..xkkx','..xxxx']);
      stamp(3,14,['gg','g.g','.g']);
    }
    if (white && !angle) {
      stamp(17,0,['..xxx','.xvjgx','xvjjjgx','xgjjjgx','.xgggx','..xgx','..xwx','..xgx']);
    }
    if (look === 'east') stamp(4,11,['x..g...g..x','xg.ggggg.gx','.xgummmugx','..xgggggx','...xxxxx']);
    if (look === 'ranger') stamp(1,14,['.xxbaaacx','xbbaaaaaccxx','xaacccaaagvgx','.xccxxaaacgx','......xxxx']);
    if (look === 'dwarf') stamp(5,18,['.hhdhhdhh','..hghdhg','..hdhhdh','..hgddgh','...hggd','....hd']);
  }
  if (!hero && !dark) {
    // Layered shoulder plate and leather baldric, fastened with a gilt brooch.
    stamp(2,squat ? 21 : 18,['.xvvmmx','xvmmuux','xmuugx','xxxx']);
    stamp(7,squat ? 22 : 19,['.....xgx','....xgvgg','...xwxgx','..xwwx','.xwwx','xggx']);
  }
  if (pose === 'blink') {
    if (dark) p.rect(7,10,8,1,palette.k!);
    else if (orc) {
      p.rect(6,9,2,1,INK);
      p.rect(12,9,2,1,INK);
    } else {
      for (const x of [8,13]) {
        p.rect(x,squat ? 15 : 11,2,1,INK);
        p.rect(x,squat ? 16 : 12,2,1,skin);
      }
    }
  }
  // Rotate a pixel spear about the hand while the feet and banner stay planted.
  const reach = pose === 'thrust' ? 3 : pose === 'level' ? 1 : 0;
  if (angle) {
    p.rect(17,18,4+reach,4,INK);
    p.rect(17,19,4+reach,2,light);
    const [weapon, brush] = newCanvas(7,31);
    const shaft = new Px(brush);
    shaft.rect(2,5,3,26,INK);
    shaft.rect(3,5,1,25,'#cc843f');
    shaft.rect(2,6,3,2,gold);
    for(let i=0;i<6;i++) {
      const w=Math.min(i,3,6-i);
      shaft.rect(3-w,i,2*w+1,1,INK);
      if(w) shaft.rect(4-w,i,2*w-1,1,silver);
    }
    ctx.save();
    ctx.imageSmoothingEnabled=false;
    ctx.translate(20+reach,20);
    ctx.rotate(angle);
    ctx.drawImage(weapon,-3,-19);
    ctx.restore();
  }
  stamp(17+reach,18+dip,['.xxxx','xgsssx','xstttx','.xxxx']);
  if (hero) {
    ctx.save();
    ctx.translate(-stride,dip);
    p.oval(6,23,7,7,INK);
    p.oval(6,23,6,6,gold);
    p.oval(6,23,5,5,hero[1]);
    stamp(2,19,heraldry[hero[2]]);
    ctx.restore();
  }
  const sprite = { canvas, ox: 11, oy: 31, r: 46 };
  unitCache.set(key, sprite);
  return sprite;
}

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
