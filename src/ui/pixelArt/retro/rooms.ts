import type { Hall } from './halls';
import { bookcaseProp, place, throneProp } from './props';
import { bayer, H, mix, rgb, W, type RGB } from './stage';

/** Interiors for the 560x158 scenes, lit by their own torches and painted once. */
export type Room = 'court' | 'prison' | 'study';
/** Where the scene should animate flames. */
export const SCONCES: readonly number[] = [120, 450];
/** The study's window is left transparent, for the town outside. */
export const WINDOW = { x: 282, half: 56, top: 8, sill: 88 };
const FLOOR = 104, PIERS = [10, 120, 230, 340, 450, 560], BANNERS = [65, 175, 285, 505];

export function paintRoom(kind: Room, hall: Hall, color: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!, image = ctx.createImageData(W, H);
  const ramp = (s: string) => s.split(' ').map(rgb), prison = kind === 'prison', study = kind === 'study';
  const wall = ramp(prison ? '#08080f #14141f #232433 #383a4a #555666 #7c7a80' : hall.wall), trim = ramp(hall.trim), floor = ramp(prison ? '#08070c #15131b #26222c #3c363e #5a5050' : hall.floor), flag = rgb(color), fire = rgb(hall.fire), night: RGB = [14, 8, 24];
  const pick = (r: RGB[], v: number, x: number, y: number) => r[Math.max(0, Math.min(r.length - 1, Math.floor(v * r.length + ((bayer(x, y) + .5) / 16 - .5) * .95)))]!;
  const rnd = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
  const lights = study ? [[282, 50, 130], [375, 80, 90], [60, 60, 70], [510, 60, 70]] : SCONCES.map(x => [x, 60, 150]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let lit = prison ? .06 : .2;
    for (const [lx, ly, r] of lights) lit += Math.max(0, 1 - Math.hypot(x - lx!, (y - ly!) * 1.15) / r!) ** 1.6 * (prison ? .5 : .55);
    const pier = PIERS.reduce((a, b) => Math.abs(b - x) < Math.abs(a - x) ? b : a), q = x - pier;
    let c: RGB;
    if (y < FLOOR) {
      if (study) {
        const a = Math.abs(x - WINDOW.x), arch = WINDOW.top + 30 - Math.sqrt(Math.max(0, 1 - (a / WINDOW.half) ** 2)) * 30;
        if (a < WINDOW.half - 4 && y > arch + 4 && y < WINDOW.sill) {
          // Two lights and a transom of leaded glass; the panes stay clear.
          if (a < 2 || (y > 40 && y < 43)) { c = pick(wall, .3 + lit * .5 + (a < 1 ? .1 : 0), x, y); image.data.set([...c.map(Math.round), 255], (y * W + x) * 4); }
          continue;
        }
        if (a < WINDOW.half + 2 && y >= WINDOW.sill && y < WINDOW.sill + 5) { image.data.set([...pick(trim, y === WINDOW.sill ? .95 : .35, x, y), 255], (y * W + x) * 4); continue; }
        if (a < WINDOW.half && y > arch && y < WINDOW.sill) { image.data.set([...pick(wall, .45 + lit * .5 + (x < WINDOW.x ? -.12 : .12), x, y), 255], (y * W + x) * 4); continue; }
      }
      if (hall.timber && !prison) c = pick(wall, lit * .8 + (x % 14 === 0 ? -.22 : x % 14 === 1 ? .06 : 0) + Math.sin(x * 1.1 + Math.sin(y * .12) * 2) * .05, x, y);
      else {
        const course = prison ? 13 : 10, long = prison ? 30 : 24, r = Math.floor(y / course), off = (r & 1) * (long / 2), joint = y % course === 0 || (x + off) % long === 0;
        c = pick(wall, lit * .84 + (rnd(Math.floor((x + off) / long), r) - .5) * .13 + (joint ? -.18 : y % course === 1 ? .07 : 0), x, y);
      }
      if (!study && Math.abs(q) < 11) {
        c = pick(wall, .1 + lit * .8 + (1 - (q / 11) ** 2) * .22 - q * .012 + (hall.timber && Math.sin(y * .5 + q * .6) > .7 ? -.14 : 0), x, y);
        if (y < 8 || y > 93 || y === 22 || y === 23) c = pick(prison ? wall : trim, .3 + lit * .5 - q * .03, x, y);
      }
      if (y > 98 && Math.abs(q) >= 11) c = pick(prison ? wall : trim, .1 + lit * .45 + (y === 99 ? .2 : 0), x, y);
      if (y < 8) c = mix(c, night, .5 - y * .05);
      // Straw-floored cells behind the gaoler's walk.
      if (prison && Math.abs(q) > 17 && y > 22 && y < 99) c = (Math.abs(q) - 17) % 9 < 2 || y < 25 || y === 60 ? pick(wall, .35 + lit * .5 + ((Math.abs(q) - 17) % 9 < 1 ? .15 : 0), x, y) : mix(night, wall[1]!, bayer(x, y) < 5 ? .6 : .1);
    } else {
      const z = 1 / (y - 78), wx = (x - 280) * z * 2.6, wy = z * 130, tile = (Math.floor(wx) + Math.floor(wy)) & 1;
      c = hall.timber && !prison ? pick(floor, .24 + lit * .5 + (Math.abs(wx % 1) < .08 ? -.18 : (Math.floor(wx) & 1) * .08), x, y) : pick(floor, .2 + lit * .5 + (tile ? .13 : 0), x, y);
      if (y < FLOOR + 3) c = mix(c, night, .5);
      const half = study ? Math.sqrt(Math.max(0, 1 - ((y - 139) / 15) ** 2)) * 172 : 120 + (y - FLOOR) * 1.6, d = Math.abs(x - 282);
      if (!prison && d < half) {
        // A woven runner (or the study's round rug) in the nation's colours.
        const inset = half - d, weave = Math.sin(x * .32) * Math.sin(y * .7) > .55;
        c = inset < 3 || (inset > 7 && inset < 10) ? pick(trim, .35 + lit * .55, x, y) : mix(flag, night, Math.max(.08, .62 - lit * .55 + (weave ? .14 : 0) + (bayer(x, y) - 8) * .012));
      }
    }
    if (lit > .42) c = mix(c, fire, Math.min(.16, (lit - .42) * .28));
    image.data.set([Math.round(c[0]), Math.round(c[1]), Math.round(c[2]), 255], (y * W + x) * 4);
  }
  ctx.putImageData(image, 0, 0);
  if (kind === 'court') {
    for (const bx of BANNERS) for (let y = 6; y < 78; y++) for (let x = -15; x < 15; x++) {
      if (y > 62 && Math.abs(x + .5) * 1 > 78 - y) continue;
      const edge = x < -13 || x > 12 || (y > 62 && Math.abs(x + .5) > 75 - y), fold = Math.sin(x * .55) * .18, diamond = Math.abs(x + .5) + Math.abs(y - 34);
      const c = edge || y < 8 ? pick(trim, .6 - x * .015, bx + x, y) : diamond < 11 && diamond > 7 || diamond < 4 ? pick(trim, .75, x + 16, y) : mix(flag, fold > 0 ? [255, 240, 200] : night, Math.abs(fold) + y * .003);
      ctx.fillStyle = `rgb(${c.map(Math.round).join()})`; ctx.fillRect(bx + x, y, 1, 1);
    }
    place(ctx, throneProp(color), 374, 112);
  }
  if (study) for (const [x, seed] of [[42, 1], [140, 2], [176, 5], [404, 3], [500, 4]] as const) if (seed !== 5) place(ctx, bookcaseProp(seed), x, 111);
  if (!study) for (const x of SCONCES) { ctx.fillStyle = '#160d16'; ctx.fillRect(x - 6, 68, 13, 4); ctx.fillRect(x - 2, 71, 5, 10); ctx.fillStyle = '#c08a3a'; ctx.fillRect(x - 5, 69, 11, 1); ctx.fillStyle = '#7a4a26'; ctx.fillRect(x - 1, 72, 2, 8); }
  if (prison) for (let i = 0; i < 150; i++) { const x = rnd(i, 1) * W, y = 112 + rnd(i, 2) * 44; ctx.fillStyle = ['#7a6430', '#4e4024', '#a08a48'][i % 3]!; ctx.fillRect(Math.round(x), Math.round(y), 3 + i % 5, 1); }
  return canvas;
}
