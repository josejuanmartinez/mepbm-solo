import { shade } from '../../map/sprites';
import { createClay } from './sculpt';
import { rgb } from './stage';
import { expose } from './studio';

/** Furniture and gear for indoor and camp scenes, modelled in clay at drawing size. Each is painted once. */
export interface Prop { canvas: HTMLCanvasElement; /** Anchor: centre of the foot. */ ox: number; oy: number }
const cache = new Map<string, Prop>();
const M = {
  wood: '#24110f #4a2519 #7a4326 #a96a38 #d59a58 #f2c888', dark: '#120a12 #24131a #3a2020 #563026', gold: '#4a240f #94571a #d6962c #ffd766 #fffbd0',
  paper: '#8c6c4c #cbaa78 #f0dcae #fff8dc', ink: '#2a1820 #57404a', wax: '#a88c68 #e6d2a4 #fffaea', steel: '#232c44 #56667f #9fb0c0 #e6eff0',
  straw: '#5a3a16 #96682a #cf9f48 #f2d284', sack: '#4c3522 #7c5c38 #b18d5c #dcbd8a', red: '#3a0f1a #701c28 #a8303a #d8584c', blue: '#14243e #244a70 #3f7c9c #7cc0c8', green: '#12281e #22503a #3f8058 #7cb47c', plum: '#22142e #48285a #744688 #ac7cb8',
  orb: '#0f3a54 #1f7c98 #5cd0dc #d8fff8', stone: '#2a2632 #4c4654 #787080 #aaa2a6 #d8d0c8',
};
type Clay = ReturnType<typeof createClay>;
function prop(id: string, w: number, h: number, sculpt: (c: Clay) => void, extra: Record<string, string> = {}, detail?: (box: (c: string, x: number, y: number, w: number, h: number) => void) => void): Prop {
  let made = cache.get(id);
  if (made) return made;
  const clay = createClay(w, h, { ...M, ...extra }, 2);
  sculpt(clay);
  const { art } = expose(clay, 2, id, 40), canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!, image = ctx.createImageData(w, h), edge = rgb('#160d16');
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && !!art[y * w + x];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = art[y * w + x] ?? (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1) ? edge : null);
    if (c) image.data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
  }
  ctx.putImageData(image, 0, 0);
  detail?.((c, x, y, bw, bh) => { ctx.fillStyle = c; ctx.fillRect(x, y, bw, bh); });
  made = { canvas, ox: w >> 1, oy: h - 1 };
  if (cache.size > 120) cache.clear();
  cache.set(id, made);
  return made;
}
export function place(ctx: CanvasRenderingContext2D, p: Prop, x: number, y: number) { ctx.drawImage(p.canvas, Math.round(x) - p.ox, Math.round(y) - p.oy); }
const cloth = (color: string) => [-.75, -.5, -.25, 0, .25, .5].map(f => shade(color, f)).join(' ');

export const chestProp = (open: boolean) => prop('chest' + open, 44, 42, c => {
  if (open) {
    c.slab(5, 4, 34, 15, 0, 'dark', 2); for (const x of [7, 35]) c.slab(x, 3, 3, 16, 2, 'gold', .8);
    // Heaped coin, a cup and a jewel.
    for (let i = 0; i < 26; i++) c.ball(9 + i * 1.04, 21 - Math.sin(i / 25 * Math.PI) * 5 + (i * 7 % 5) * .6, 2.6, 2, 2, 4 + (i * 5 % 3), 'gold');
    c.ball(29, 13, 3, 3, 3, 8, 'orb'); c.limb(14, 17, 1.2, 14, 12, 1.2, 9, 'gold'); c.ball(14, 10, 3.6, 3, 3, 9, 'gold');
  } else for (let i = 0; i < 8; i++) c.limb(6, 19 - Math.sin(i / 7 * Math.PI / 2) * 9, 3, 37, 19 - Math.sin(i / 7 * Math.PI / 2) * 9, 3, i, 'wood');
  for (let i = 0; i < 3; i++) c.slab(4, 21 + i * 6, 36, 6, 11, 'wood', 1.4);
  for (const x of [5, 35]) c.slab(x + .5, open ? 20 : 9, 3, open ? 20 : 31, 14, 'gold', .8);
  c.slab(3, 20, 38, 2, 13, 'gold', .8); c.slab(18, 20, 8, 9, 16, 'gold', 2); c.ball(22, 25, 1.4, 2, 1, 18.5, 'dark');
});

export const tentProp = (color: string) => prop('tent' + color, 76, 50, c => {
  for (let i = -16; i <= 16; i++) { const a = Math.abs(i) / 16; c.limb(38 + i * .1, 8, 1.4, 38 + i * 2.05, 46 - a * 2, 2.6, 6 - a * 5 + (i & 1 ? .7 : 0), Math.floor((i + 18) / 4) & 1 ? 'cloth' : 'paper'); }
  for (let i = -5; i <= 5; i++) c.limb(38, 17, .8, 38 + i * 1.5, 47, 1.4, 9, 'dark');
  for (const d of [-1, 1]) c.limb(38, 14, 1.4, 38 + d * 11, 46, 2.2, 11, 'cloth');
  c.limb(38, 10, 1.1, 38, 2, 1, 12, 'wood'); c.ball(38, 3, 1.8, 1.8, 1.8, 13, 'gold');
}, { cloth: cloth(color) });

/** A straw man with a battered shield for the training yard. */
export const dummyProp = () => prop('dummy', 62, 104, c => {
  c.limb(31, 20, 3, 31, 98, 3.4, 0, 'wood'); c.limb(16, 101, 2.4, 46, 101, 2.4, 2, 'wood'); c.limb(20, 100, 1.8, 31, 84, 1.8, 3, 'wood'); c.limb(43, 100, 1.8, 31, 84, 1.8, 3, 'wood');
  c.limb(8, 42, 2.6, 54, 42, 2.6, 2, 'wood');
  c.limb(31, 44, 11, 31, 66, 9.5, 2, 'sack'); for (const d of [-1, 1]) c.limb(31 + d * 8, 41, 5, 31 + d * 18, 42, 4.4, 3, 'sack');
  for (const y of [50, 66]) c.limb(20.5, y, 1.4, 41.5, y, 1.4, 14, 'wood');
  for (let i = -4; i <= 4; i++) c.limb(31 + i * 1.6, 72, 1.4, 31 + i * 3, 83 - Math.abs(i), .8, 6, 'straw');
  for (const d of [-1, 1]) for (let i = -2; i <= 2; i++) c.limb(31 + d * 21, 42, 1.3, 31 + d * 27, 42 + i * 3, .7, 6, 'straw');
  c.ball(31, 21, 10, 11, 9, 3, 'sack'); c.limb(23, 31, 1.4, 39, 31, 1.4, 13, 'wood');
  c.ball(31, 13, 11, 7, 8, 7, 'steel'); c.limb(20, 16, 1.5, 42, 16, 1.5, 14, 'steel');
}, {}, box => {
  for (const x of [26, 34]) for (let i = -2; i <= 2; i++) { box('#2a1418', x + i, 23 + i, 1, 1); box('#2a1418', x - i, 23 + i, 1, 1); }
  for (let i = 0; i < 6; i++) box('#2a1418', 26 + i * 2, 29 - (i & 1), 1, 2);
  for (const [r, col] of [[7, '#a8303a'], [5, '#f0dcae'], [3, '#a8303a']] as const) for (let j = -r; j <= r; j++) { const w = Math.round(Math.sqrt(r * r - j * j)); box(col, 31 - w, 58 + j, w * 2 + 1, 1); }
});

/** A writing desk seen from the front: open book, scrolls, inkwell, seeing-stone and candle. The candle flame is animated by the scene. */
export const deskProp = () => prop('desk', 128, 66, c => {
  c.slab(8, 30, 112, 35, 0, 'dark', 1);
  for (const x of [8, 88]) { c.slab(x, 28, 32, 37, 3, 'wood', 2); for (const y of [32, 48]) { c.slab(x + 4, y, 24, 13, 6, 'wood', 2); c.ball(x + 16, y + 6.5, 2, 2, 2, 8, 'gold'); } }
  c.slab(2, 23, 124, 7, 9, 'wood', 2.4);
  // Open book, leaves curling from the spine.
  for (const d of [-1, 1]) for (let i = 0; i < 14; i++) c.limb(62 + d * i * 1.5, 14 - Math.sin(i / 13 * Math.PI) * 3, 1.3, 62 + d * (i * 1.8 + 1), 22 - Math.sin(i / 13 * Math.PI) * 2, 1.3, 14, 'paper');
  c.limb(35, 24, 1.3, 89, 24, 1.3, 15, 'red');
  for (const [x, y, m] of [[12, 21, 'green'], [13, 17, 'red'], [11, 13, 'blue']] as const) { c.slab(x, y - 2, 19, 4, 12, m, 1); c.slab(x + 16, y - 1, 2, 2, 13, 'paper', .4); }
  c.limb(98, 22, 1.6, 98, 19, 3, 12, 'gold'); c.ball(98, 13, 6, 6, 6, 13, 'orb');
  c.limb(112, 22, 4, 118, 22, 4, 11, 'gold'); c.limb(115, 21, 2.2, 115, 9, 2, 12, 'wax');
}, {}, box => { for (const d of [-1, 1]) for (let j = 0; j < 4; j++) box('#8a6a58', d < 0 ? 42 + j : 67, 13 + j * 2, 14, 1); box('#ffffff', 95, 9, 2, 2); });

const SPINES = ['red', 'blue', 'green', 'plum', 'wood', 'sack'] as const;
/** A carved bookcase with arched crown, uneven books, leaning volumes, scrolls and curios. */
export const bookcaseProp = (seed: number) => prop('case' + seed, 92, 106, c => {
  const rnd = (i: number) => { const n = Math.sin(i * 91.7 + seed * 47.3) * 43758.5; return n - Math.floor(n); };
  c.slab(4, 10, 84, 95, -6, 'dark', .5);
  for (const x of [2, 82]) c.slab(x, 8, 8, 97, 6, 'wood', 2.4);
  for (let s = 0; s < 4; s++) {
    const floor = 34 + s * 22; let x = 11, n = s * 40;
    while (x < 79) {
      const kind = rnd(n++);
      if (kind > .975 && x < 70) { for (const [dx, dy] of [[2, -2], [7, -2], [4.5, -6]] as const) c.ball(x + dx, floor + dy, 2.6, 2.6, 2.6, 0, 'paper'); x += 11; }
      else if (kind > .92 && x < 70) { c.limb(x + 4, floor - 2, 2.6, x + 4, floor - 5, 1.2, 0, 'gold'); c.ball(x + 4, floor - 8, 3.4, 3.4, 3.4, 0, rnd(n) > .5 ? 'orb' : 'stone'); x += 9; }
      else if (kind > .84 && x < 72) { c.limb(x + 1, floor - 1, 1.7, x + 6, floor - 14, 1.7, 0, SPINES[Math.floor(rnd(n++) * 6)]!); x += 8; }
      else { const w = 3 + Math.floor(rnd(n++) * 3), h = 11 + Math.floor(rnd(n++) * 6), m = SPINES[Math.floor(rnd(n++) * 6)]!; if (x + w > 81) break; c.slab(x, floor - h, w, h, rnd(n++) * 1.6, m, 1.2); if (h > 12) c.slab(x, floor - h + 3, w, 1, 2.6, 'gold', .3); x += w; }
    }
    c.slab(8, floor, 76, 3, 5, 'wood', 1);
  }
  c.slab(0, 5, 92, 5, 9, 'wood', 1.6); c.slab(0, 100, 92, 6, 9, 'wood', 1.6);
  for (const x of [6, 86]) c.ball(x, 3, 3, 3, 3, 10, 'gold');
});

export const throneProp = (color: string) => prop('throne' + color, 78, 104, c => {
  c.slab(2, 94, 74, 10, 0, 'stone', 1.6); c.slab(9, 86, 60, 9, 2, 'stone', 1.6);
  for (let i = -9; i <= 9; i++) c.limb(39 + i * 2.2, 18 - Math.sqrt(81 - i * i) * 1.1, 2.4, 39 + i * 2.2, 86, 2.4, 2, 'wood');
  for (let i = -6; i <= 6; i++) c.limb(39 + i * 2.2, 22 - Math.sqrt(36 - i * i) * 1.2, 2, 39 + i * 2.2, 66, 2, 5 + (i & 1) * .5, 'cloth');
  for (const d of [-1, 1]) { c.limb(39 + d * 22, 18, 2.8, 39 + d * 22, 86, 3, 7, 'gold'); c.ball(39 + d * 22, 13, 4, 4, 4, 9, 'gold'); c.limb(39 + d * 24, 60, 3.6, 39 + d * 25, 62, 4, 12, 'wood'); c.limb(39 + d * 25, 62, 2.6, 39 + d * 25, 86, 3, 10, 'wood'); }
  c.slab(17, 66, 44, 8, 10, 'cloth', 3); c.slab(17, 74, 44, 12, 9, 'wood', 2); c.ball(39, 8, 4, 4, 4, 9, 'orb');
}, { cloth: cloth(color) });

/** Iron-bound cell front, drawn over the captive. */
export const barsProp = () => prop('bars', 164, 150, c => {
  for (let i = 0; i < 6; i++) c.limb(7 + i * 30, 2, 2, 7 + i * 30, 148, 2, 4, 'steel');
  for (const y of [14, 128]) { c.slab(0, y, 164, 6, 5, 'steel', 1.6); for (let i = 0; i < 6; i++) c.ball(7 + i * 30, y + 3, 2.4, 2.4, 2.4, 6, 'steel'); }
});
