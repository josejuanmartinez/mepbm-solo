import { createClay } from '../pixelArt/retro/sculpt';
import { rgb } from '../pixelArt/retro/stage';
import type { Motion } from './figures';
import { shade } from './sprites';

const cache = new Map<string, HTMLCanvasElement>();
/** Foot of the horse in the 58x62 drawing, and the hand that holds the spear or standard. */
export const riderAnchor = { ox: 25, oy: 58, hand: 35 };

/** A mounted spearman of the Mark. Gallops over 8 beats, idles over 16. With `coat`, only the saddled horse, in that colour (mounted.ts adds the rider). */
export function riderFigure(color: string, motion: Motion, banner = false, coat = ''): HTMLCanvasElement {
  const id = `${color}|${motion.kind}|${motion.beat}|${banner}|${coat}`;
  let canvas = cache.get(id);
  if (canvas) return canvas;
  const cloth = [-.72, -.45, -.18, .06, .32, .58].map(f => shade(color, f)).join(' ');
  const clay = createClay(58, 62, {
    horse: coat ? [-.75, -.5, -.2, .05, .28, .5].map(f => shade(coat, f)).join(' ') : '#2a1420 #55291f #864524 #b56a30 #dc9948 #f8cc80', far: coat ? [-.82, -.66, -.45, -.3].map(f => shade(coat, f)).join(' ') : '#1e1019 #38201f #573223 #6f4229', mane: coat ? [-.7, -.55, -.35, -.1].map(f => shade(coat, f)).join(' ') : '#a87c48 #dab46c #f8e4a4 #fffbe0', sock: '#8d8078 #d5c8b4 #fff8e6',
    cloth, skin: '#7a3d30 #c07a52 #eeb07c #ffd9a8', gold: '#6a3517 #b9731f #efb13c #ffe58a #fffbdc', steel: '#2d3850 #62748e #a4b8c8 #eef6f6', leather: '#22131a #51291f #8a4d2c', wood: '#5a301f #a1663a #d59a5c', shield: '#0f2c22 #1a5238 #2e7d4c #55a562',
  });
  // Everything is modelled 12 rows up, to leave headroom for the spear.
  const ball: typeof clay.ball = (x, y, ...rest) => clay.ball(x, y + 12, ...rest);
  const limb: typeof clay.limb = (x0, y0, r0, x1, y1, ...rest) => clay.limb(x0, y0 + 12, r0, x1, y1 + 12, ...rest);
  const run = motion.kind === 'walk', idle = motion.kind === 'idle', a = motion.beat / (run ? 8 : 16) * Math.PI * 2, by = run ? Math.sin(a) * 1.4 : 0, breath = idle ? .5 + Math.sin(a) * .7 : 0;
  // At rest the horse tosses its head and paws the turf.
  const toss = idle ? [0, 0, 0, 0, -1, -2.5, -3, -1.5, .5, 1, .5, 0, 0, 0, 0, 0][motion.beat & 15]! : 0, paw = idle ? [0, 0, 0, 0, 0, 0, 0, 0, 1, 2.5, 3, 2, 3, 2, 1, 0][motion.beat & 15]! : 0;
  const aim = motion.kind === 'drill' ? [0, .1, .3, .55, .8, .95, 1, 1, 1, 1, .9, .7, .45, .25, .1, 0][motion.beat & 15]! : 0;
  // Legs swing from hip and knee. The far pair sits half a stride behind.
  const leg = (x: number, y: number, phase: number, hind: number, z: number, m: string) => {
    const s = run ? Math.sin(a + phase) : hind ? -.12 : .1, lift = run ? Math.max(0, Math.cos(a + phase)) : 0;
    const kx = x + s * 5 + (hind ? -1 : 1), ky = y + 7 - lift * 1.5, fx = kx + s * 5 - lift * 5 * (hind ? .3 : 1) + (hind ? 1 : 0), fy = Math.min(46, ky + 8.5 - lift * 4) - (m === 'horse' && !hind ? paw : 0);
    limb(x, y, hind ? 3.6 : 2.9, kx, ky, 1.9, z, m); limb(kx, ky, 1.7, fx, fy - 1.5, 1.4, z, m);
    if (m === 'horse') limb(fx, fy - 3, 1.6, fx, fy - 1.5, 1.6, z + 1, 'sock');
    limb(fx, fy, 1.6, fx + 1, fy, 1.5, z + 1, 'leather');
  };
  leg(14, 31 + by, 2.4, 1, -9, 'far'); leg(34, 31 + by, 5.2, 0, -9, 'far');
  const T = run ? Math.sin(a) * 2 : 0, swish = idle ? Math.sin(a * 2) * 2.4 : 0;
  limb(9, 25 + by, 2.4, 4, 30 + by + T, 2.8, -4, 'mane'); limb(4, 30 + by + T, 2.8, run ? 0 : 4 + swish, 39 + T, 1.4, -4, 'mane');
  ball(14, 28 + by, 8, 7.4, 7, 0, 'horse'); ball(24, 28.5 + by, 13, 6.6, 6, 0, 'horse'); ball(34, 27.5 + by, 7.4, 7.4, 7, 0, 'horse');
  leg(13, 31 + by, 0, 1, 3, 'horse'); leg(35, 31 + by, 3, 0, 3, 'horse');
  const nod = by * .6 + (run ? 1 : 0) + toss, hx = run ? 1.5 : 0;
  limb(36, 25 + by, 5.4, 43 + hx, 14 + nod, 3.4, 2, 'horse'); limb(43 + hx, 13 + nod, 3.6, 51 + hx, 18.5 + nod, 2.2, 5, 'horse'); limb(42 + hx, 11 + nod, 1.4, 42 + hx, 7 + nod, .8, 6, 'horse');
  for (let i = 0; i < 6; i++) { const t = i / 5; limb(41.5 + hx - t * 7.5, 9.5 + nod + t * 11, 2, 37.5 - t * 7 - (run ? 2 : 0), 14 + by + t * 9, 1.1, 7 - t, 'mane'); }
  limb(36, 31 + by, 1, 47 + hx, 20 + nod, .8, 9, 'leather'); limb(47 + hx, 15 + nod, .9, 46 + hx, 20 + nod, .9, 9, 'gold');
  // Saddle cloth, rider and streaming cloak.
  ball(23, 27 + by, 8, 6, 4, 5, 'cloth'); limb(16, 32 + by, .9, 30, 32 + by, .9, 9, 'gold');
  const y = by - breath, wind = run ? 5 + Math.sin(a + 1) * 1.5 : idle ? 1 + Math.sin(a) * 1.2 : 0;
  limb(21, 13 + y, 4, 14 - wind, 24 + y - wind * .7, 5, 2, 'cloth'); limb(17, 18 + y, 4, 10 - wind * 1.4, 29 + y - wind * 1.3, 3, 1, 'cloth');
  limb(25, 22 + by, 3.4, 30, 28 + by, 2.7, 10, 'leather'); limb(30, 28 + by, 2.3, 28, 35 + by, 1.9, 10, 'leather'); limb(28, 36 + by, 1.8, 32, 36 + by, 1.6, 10, 'leather');
  if (!coat) {
  limb(24, 22 + y, 4.8, 24.5, 14 + y, 5, 9, 'steel'); limb(20, 22 + y, 1.2, 29, 22 + y, 1.2, 14, 'gold');
  limb(22, 11 + y, 3.6, 28, 11.5 + y, 3, 11, 'cloth');
  ball(26, 6 + y, 4.4, 4.6, 5, 11, 'skin'); limb(21.5, 6 + y, 2, 20, 12 + y, 1.6, 12, 'mane'); limb(27, 10 + y, 2, 27, 11.5 + y, 1.4, 15, 'mane');
  ball(25.4, 3.8 + y, 5.2, 4.2, 5, 13, 'steel'); limb(21, 5.5 + y, 1.1, 30.5, 5.5 + y, 1.1, 18, 'gold'); limb(29.5, 5 + y, .9, 29.5, 8.5 + y, .8, 17, 'gold');
  limb(26, 0.8 + y, 1.6, 19, 1 + y, 1.9, 17, 'mane'); limb(19, 1 + y, 1.9, 14.5 - wind * .5, 6 + y, 1.1, 17, 'mane');
  // Spear arm and the round green shield.
  const hy = 18 + y, ang = -Math.PI / 2 + aim * 1.5, cx = Math.cos(ang), sy = Math.sin(ang);
  if (!banner) {
    limb(35 - cx * 13, hy - sy * 13, .9, 35 + cx * 17, hy + sy * 17, .9, 15, 'wood');
    limb(35 + cx * 16, hy + sy * 16, 2, 35 + cx * 22, hy + sy * 22, .8, 16, 'steel');
  } // standardBearer() draws the pole of a standard.
  limb(28, 12.5 + y, 2.4, 32, 17.5 + y, 2, 13, 'steel'); ball(34.6, hy, 2.4, 2.2, 2, 17, 'skin');
  ball(17.5, 20 + y, 6.8, 7, 3, 15, 'gold'); ball(17.5, 20 + y, 5.6, 5.8, 2.6, 16.4, 'shield'); ball(17.5, 20 + y, 2, 2, 2.4, 18.6, 'gold');
  }
  const art = clay.fire({ crease: 3.4, ink: '#160d16', relief: .8, cel: true });
  canvas = document.createElement('canvas'); canvas.width = 58; canvas.height = 62;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1b142266';
  for (const [j, w0] of [[-1, 15], [0, 20], [1, 21], [2, 17]] as const) { ctx.fillStyle = run ? '#1b142266' : j === 2 ? '#160e14' : j === 1 ? shade(color, -.2) : '#7d7a4e'; ctx.fillRect(25 - w0, 57 + j, w0 * 2, 1); }
  const image = ctx.getImageData(0, 0, 58, 62), on = (x: number, q: number) => x >= 0 && q >= 0 && x < 58 && q < 62 && !!art[q * 58 + x];
  for (let q = 0; q < 62; q++) for (let x = 0; x < 58; x++) {
    const c = art[q * 58 + x] ?? (on(x - 1, q) || on(x + 1, q) || on(x, q - 1) || on(x, q + 1) ? rgb('#1a0f18') : null);
    if (c) image.data.set([c[0], c[1], c[2], 255], (q * 58 + x) * 4);
  }
  ctx.putImageData(image, 0, 0);
  const px = (x: number, q: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(q) + 12, 1, 1); };
  px(46 + hx, 13 + nod, '#1a0f18'); px(52 + hx, 18 + nod, '#1a0f18');
  if (!coat) { px(28, 7 + y, '#1a0f18'); px(28, 6 + y, '#1a0f18'); }
  cache.set(id, canvas);
  return canvas;
}
