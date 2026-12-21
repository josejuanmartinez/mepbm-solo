import { hash } from '../brush';

/**
 * A 16-bit console background engine. Scenes are painted once as palette indices with a depth per pixel.
 * Every frame then swaps the palette (dusk, night, dawn, day), lights fires with an ordered dither, and
 * mirrors the picture into the water one scanline at a time.
 */
export const W = 560, H = 158, SHORE = 125;
export type RGB = [number, number, number];
export interface Ramp { at: number; n: number }
export type Hour = 'dusk' | 'night' | 'dawn' | 'day';
export type Foreground = 'river' | 'sea' | 'lava' | 'land';
const HOURS: Hour[] = ['dusk', 'night', 'dawn', 'day'];

export const rgb = (s: string): RGB => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)) as RGB;
export const mix = (a: RGB, b: RGB, k: number): RGB => [0, 1, 2].map(i => a[i]! + (b[i]! - a[i]!) * k) as RGB;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const bayer = (x: number, y: number) => BAYER[(y & 3) * 4 + (x & 3)]!;

export const SKY = 12;
// Fixed palette slots after the sky. Scene materials follow them.
export const INK = SKY, FLAG = INK + 1, FIRE = FLAG + 3, PANE = FIRE + 7, MIST = PANE + 2, SMOKE = MIST + 1, FOAM = SMOKE + 2, FIXED = FOAM + 2;
const fires = ['#7a2418', '#d6451f', '#ff8a2a', '#ffc34d', '#fff0a6', '#ffffff', '#c9f56a'];

interface Look { sky: string[]; water: string; grade: (c: RGB) => RGB }
export interface Mood { dusk: Look; night: Look; dawn: Look; day: Look; pane: [string, string]; start: number; stars: boolean; sun: boolean; aurora?: boolean }
const DARK: Record<Hour, number> = { dusk: 0.45, night: 1, dawn: 0.3, day: 0 };
const moon = (c: RGB): RGB => [c[0] * 0.27 + 5, c[1] * 0.42 + 9, c[2] * 0.62 + 27];
const noon = (c: RGB): RGB => [c[0] * 1.04, c[1] * 1.12, c[2] * 1.03];
const pearl = (c: RGB): RGB => mix(c, [214, 190, 196], 0.13);
const plain = (c: RGB): RGB => c;
const gold: [string, string] = ['#ffb340', '#ffe894'];

const fair: Mood = {
  dusk: { sky: ['#2b2350', '#553372', '#b75675', '#f3a360', '#ffeda8'], water: '#4a3a70', grade: plain },
  night: { sky: ['#070a1f', '#0e1637', '#1a2f5a', '#335681', '#527a93'], water: '#0c2348', grade: moon },
  dawn: { sky: ['#34406f', '#646a98', '#a08ea8', '#ecc8a8', '#fff0c9'], water: '#56709a', grade: pearl },
  day: { sky: ['#2f6ba8', '#5291c3', '#7db6d8', '#aad3e1', '#e0eee0'], water: '#2b7f9c', grade: noon },
  pane: gold, start: 0, stars: true, sun: true,
};
const murk = (r: number, g: number, b: number, k: number) => (c: RGB): RGB => mix(c, [r, g, b], k);
export const moods = {
  fair,
  noon: { ...fair, start: 50 },
  dawn: { ...fair, start: 41 },
  night: { ...fair, start: 20 },
  desert: {
    dusk: { sky: ['#40265c', '#8f4470', '#dd6c5c', '#fbb45c', '#fff0b4'], water: '#7a4668', grade: plain },
    night: { sky: ['#0b0a26', '#1a1743', '#33295f', '#5c4478', '#93688a'], water: '#1a2350', grade: c => [c[0] * 0.36 + 8, c[1] * 0.38 + 9, c[2] * 0.62 + 30] },
    dawn: { sky: ['#4a5a92', '#8e80a8', '#d49aa0', '#f8c698', '#fff0c4'], water: '#6a88a8', grade: pearl },
    day: { sky: ['#1f78b8', '#4aa2d0', '#86c8dc', '#cfe4cc', '#fff2c8'], water: '#1f93a8', grade: c => [c[0] * 1.07, c[1] * 1.1, c[2] * 0.98] },
    pane: gold, start: 54, stars: true, sun: true,
  },
  frost: {
    dusk: { sky: ['#1f2a58', '#4a4f8c', '#937bac', '#e0a8b8', '#ffe2d0'], water: '#4a5a90', grade: murk(120, 130, 190, 0.1) },
    night: { sky: ['#040a1e', '#081a38', '#0f3252', '#1f5468', '#3f7f84'], water: '#0a2a4c', grade: c => [c[0] * 0.28 + 6, c[1] * 0.46 + 14, c[2] * 0.62 + 34] },
    dawn: { sky: ['#4a628e', '#8094b4', '#b4bccc', '#e2dcdc', '#fff6ea'], water: '#7390b0', grade: pearl },
    day: { sky: ['#4a80b0', '#74a4c8', '#a4c8dc', '#d0e4ea', '#f4faf6'], water: '#4a8cae', grade: noon },
    pane: gold, start: 18, stars: true, sun: true, aurora: true,
  },
  shadow: {
    dusk: { sky: ['#120a16', '#3a1522', '#7e2826', '#d0582e', '#ffc068'], water: '#3a1a2c', grade: murk(70, 20, 30, 0.12) },
    night: { sky: ['#07050d', '#150a16', '#331220', '#6a2022', '#b0402a'], water: '#180d20', grade: c => [c[0] * 0.5 + 12, c[1] * 0.38 + 6, c[2] * 0.5 + 16] },
    dawn: { sky: ['#1d1822', '#3f2d36', '#6e4a48', '#a8755c', '#dcae80'], water: '#4a3a44', grade: murk(110, 80, 80, 0.15) },
    day: { sky: ['#2c2630', '#544048', '#86605a', '#b98a6c', '#dcb68a'], water: '#4c4048', grade: murk(130, 90, 70, 0.1) },
    pane: ['#ff5a1e', '#ffc04a'], start: 0, stars: false, sun: false,
  },
  sorcery: {
    dusk: { sky: ['#060d14', '#0d2429', '#1a4a46', '#3a8468', '#a0dca0'], water: '#0f2e34', grade: murk(20, 60, 60, 0.18) },
    night: { sky: ['#03070d', '#07151c', '#0e302f', '#1f6350', '#5fd093'], water: '#08202a', grade: c => [c[0] * 0.28 + 4, c[1] * 0.5 + 16, c[2] * 0.48 + 20] },
    dawn: { sky: ['#17232b', '#2f474c', '#577670', '#8fae95', '#d4e2b8'], water: '#33505a', grade: murk(90, 120, 110, 0.14) },
    day: { sky: ['#22333a', '#415b5e', '#6d8c80', '#a0b898', '#dce4b4'], water: '#3b5c60', grade: murk(100, 130, 110, 0.1) },
    pane: ['#2ed884', '#c8ffd0'], start: 14, stars: false, sun: false,
  },
  gloom: {
    dusk: { sky: ['#0d141d', '#1c2c38', '#38505a', '#6f7e70', '#c0b684'], water: '#1f3038', grade: murk(30, 50, 56, 0.22) },
    night: { sky: ['#04070d', '#0a131c', '#152631', '#263f48', '#42605e'], water: '#0a1a24', grade: c => [c[0] * 0.24 + 4, c[1] * 0.38 + 9, c[2] * 0.48 + 20] },
    dawn: { sky: ['#1f2b34', '#3b4d56', '#647a7a', '#98a890', '#d2d2a8'], water: '#3b525a', grade: murk(110, 130, 130, 0.18) },
    day: { sky: ['#2a3a42', '#4b6066', '#768c84', '#a8b494', '#dcd8a8'], water: '#40585c', grade: murk(110, 130, 110, 0.12) },
    pane: ['#e0522a', '#ffca70'], start: 0, stars: false, sun: true,
  },
} satisfies Record<string, Mood>;

const cycle: [number, Hour][] = [[0, 'dusk'], [7, 'dusk'], [15, 'night'], [36, 'night'], [42, 'dawn'], [47, 'dawn'], [52, 'day'], [66, 'day'], [72, 'dusk']];

// Painting is synchronous, so every scene shares one frame buffer.
const frame = new Uint16Array(W * H);
let screen: { ctx: CanvasRenderingContext2D; image: ImageData; out: Uint32Array } | undefined;
function display() {
  if (!screen) {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(W, H);
    screen = { ctx, image, out: new Uint32Array(image.data.buffer) };
  }
  return screen;
}
const pack = (c: RGB) => {
  const [r, g, b] = c.map(v => Math.max(0, Math.min(255, Math.round(v)))) as RGB;
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
};

export type Actor = (t: number, dark: number) => void;

export function createStage(key: string, mood: Mood, color: string, foreground: Foreground, buildingsOnly = false) {
  const picture = new Uint16Array(W * H), depth = new Uint8Array(W * H), light = new Uint8Array(W * H), lampOf = new Uint8Array(W * H), solid = new Uint8Array(W * H);
  const base: RGB[] = [];
  const shine = new Set<number>();
  const known = new Map<string, Ramp>();
  const lamps: [number, number, number][] = [];
  const windows: [number, number][] = [];
  const actors: Actor[] = [], early: Actor[] = [];
  const features: [string, number, number, number, number][] = [];
  let seed = hash(key);
  let building = false;
  const wet = foreground === 'river' || foreground === 'sea';
  const floor = foreground === 'land' ? H : SHORE;

  function rnd(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  }
  /** Register a colour ramp, shadow first. `glow` colours shine by themselves at any hour. */
  function ramp(colors: string, glow = false): Ramp {
    const existing = known.get(colors);
    if (existing) return existing;
    const list = colors.split(' ').map(rgb), at = FIXED + base.length;
    base.push(...list);
    if (glow) list.forEach((_, i) => shine.add(at + i));
    const r = { at, n: list.length };
    known.set(colors, r);
    return r;
  }
  function put(x: number, y: number, c: number, d: number) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H || (buildingsOnly && !building)) return;
    const p = y * W + x;
    picture[p] = c; depth[p] = d;
    if (building) solid[p] = 1;
  }
  function rect(x: number, y: number, w: number, h: number, c: number, d: number) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(x + i, y + j, c, d);
  }
  function line(x: number, y: number, u: number, v: number, c: number, d: number, w = 1) {
    const n = Math.max(1, Math.abs(u - x), Math.abs(v - y));
    for (let i = 0; i <= n; i++) rect(x + ((u - x) * i) / n, y + ((v - y) * i) / n, w, 1, c, d);
  }
  /** Pick a tone (0 dark, 1 light); the ordered dither blends neighbouring tones. */
  function tone(r: Ramp, v: number, x: number, y: number) {
    const k = Math.floor(v * (r.n - 1) + (bayer(Math.round(x), Math.round(y)) + 0.5) / 16);
    return r.at + Math.max(0, Math.min(r.n - 1, k));
  }
  function oval(x: number, y: number, rx: number, ry: number, r: Ramp | number, d: number, shade = 0.5) {
    for (let j = -Math.ceil(ry); j <= ry; j++) for (let i = -Math.ceil(rx); i <= rx; i++) {
      const u = i / rx, v = j / ry;
      if (u * u + v * v <= 1) put(x + i, y + j, typeof r === 'number' ? r : tone(r, shade - u * 0.28 - v * 0.32, x + i, y + j), d);
    }
  }
  /** Everything painted by `draw` belongs to the settlement and also appears on the map icon. */
  function build(draw: () => void) {
    const outer = building;
    building = true;
    draw();
    building = outer;
  }
  function backdrop(draw: () => void) {
    if (!buildingsOnly) draw();
  }

  for (let y = 0; y < H && !buildingsOnly; y++) for (let x = 0; x < W; x++)
    picture[y * W + x] = Math.min(SKY - 1, Math.floor((Math.min(y, 80) / 74) * (SKY - 1) + (bayer(x, y) + 0.5) / 16));

  // Painting surface for actors: only pixels at or in front of depth `d` are covered.
  let x0 = 0, x1 = W;
  function plot(x: number, y: number, c: number, d = 9) {
    x = Math.round(x); y = Math.round(y);
    if (x >= x0 && y >= 0 && x < x1 && y < H && depth[y * W + x]! <= d) frame[y * W + x] = c;
  }
  function block(x: number, y: number, w: number, h: number, c: number, d = 9) {
    x = Math.round(x); y = Math.round(y);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) plot(x + i, y + j, c, d);
  }
  function stroke(x: number, y: number, u: number, v: number, c: number, w = 1, d = 9) {
    const n = Math.max(1, Math.abs(u - x), Math.abs(v - y));
    for (let i = 0; i <= n; i++) block(x + ((u - x) * i) / n, y + ((v - y) * i) / n, w, w, c, d);
  }
  function disc(x: number, y: number, rx: number, ry: number, c: number, d = 9, cover = 16) {
    if (x + rx < x0 || x - rx > x1) return;
    for (let j = -Math.ceil(ry); j <= ry; j++) for (let i = -Math.ceil(rx); i <= rx; i++)
      if ((i / rx) ** 2 + (j / ry) ** 2 <= 1 && bayer(Math.round(x + i), Math.round(y + j)) < cover) plot(x + i, y + j, c, d);
  }

  let palettes: Record<Hour, RGB[]> | undefined;
  let count = 0, lut = new Uint32Array(0), shown = '';
  function prepare() {
    count = FIXED + base.length;
    lut = new Uint32Array(count * 4);
    palettes = {} as Record<Hour, RGB[]>;
    const flag = rgb(color), [paneLow, paneHigh] = mood.pane.map(rgb) as [RGB, RGB];
    for (const hour of HOURS) {
      const { sky: stops, water, grade } = mood[hour], dark = DARK[hour], tint = rgb(water);
      const sky = Array.from({ length: SKY }, (_, i) => {
        const at = (i / (SKY - 1)) * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(at));
        return mix(rgb(stops[k]!), rgb(stops[k + 1]!), at - k);
      });
      const raw = [...sky, rgb('#140d18'), mix(flag, [20, 10, 30], 0.45), flag, mix(flag, [255, 240, 200], 0.4), ...fires.map(rgb),
        mix(rgb('#3a2a2c'), paneLow, 0.25 + dark * 0.75), mix(rgb('#6d5a4a'), paneHigh, 0.25 + dark * 0.75),
        mix(sky[8]!, [235, 232, 240], hour === 'night' ? 0.08 : 0.3), rgb('#a58e9b'), rgb('#dcc5bd'),
        mix(tint, sky[9]!, 0.45), mix(tint, [255, 255, 240], hour === 'night' ? 0.5 : 0.75), ...base];
      const fixed = (i: number) => i < SKY || (i >= FIRE && i <= MIST) || (i >= FOAM && i < FIXED) || shine.has(i);
      const plainBank = raw.map((c, i) => (fixed(i) ? c : grade(c)));
      const lit = plainBank.map((c, i): RGB => {
        if (fixed(i)) return c;
        const b = raw[i]!;
        return mix(c, mix([b[0] * 1.2 + 34, b[1] * 1.02 + 14, b[2] * 0.72], mix(b, paneLow, 0.35), mood.pane === gold ? 0 : 0.7), 0.3 + dark * 0.6);
      });
      const under = (c: RGB) => mix(c, tint, 0.42);
      palettes[hour] = [...plainBank, ...lit, ...plainBank.map(under), ...lit.map(under)];
    }
    if (!buildingsOnly) lamps.forEach(([x, y, r], n) => {
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        const px = Math.round(x) + i, py = Math.round(y) + j;
        if (px < 0 || px >= W || py < 0 || py >= floor) continue;
        const v = Math.round(19 * (1 - Math.hypot(i, j * 1.35) / r)), p = py * W + px;
        if (v <= light[p]! || depth[p]! < 4) continue;
        light[p] = v; lampOf[p] = n;
      }
    });
  }
  function setHour(at: number) {
    if (!palettes) prepare();
    const k = Math.max(0, cycle.findIndex(([s], i) => at >= s && at < (cycle[i + 1]?.[0] ?? 999)));
    const [from, a] = cycle[k]!, [to, b] = cycle[k + 1] ?? cycle[k]!;
    // Hold each blend for a moment so the light changes in visible, old-fashioned steps.
    const f = a === b ? 0 : Math.floor(((at - from) / (to - from)) * 14) / 14;
    const id = a + b + f;
    if (id !== shown) {
      shown = id;
      for (let i = 0; i < lut.length; i++) lut[i] = pack(mix(palettes![a][i]!, palettes![b][i]!, f));
    }
    return DARK[a] + (DARK[b] - DARK[a]) * f;
  }

  const sunX = 322 + (hash(key) % 5) * 3;
  function heavens(t: number, at: number, dark: number) {
    if (mood.stars && dark > 0.6) {
      for (let i = 0; i < 90; i++) if (Math.sin(t * 2 + i * 2.7) > -0.6 || i % 3) plot((i * 97) % W, (i * 31) % 52, i % 4 ? SKY - 1 : FIRE + 5, 0);
      const f = (t % 9) / 0.7;
      if (f < 1) for (let i = 0; i < 16; i++) plot(sunX - 10 - f * 95 + i, 8 + f * 30 - i * 0.32, i < 4 ? FIRE + 5 : SKY - 1, 0);
    }
    if (mood.aurora && dark > 0.5) for (let x = x0; x < x1; x++) {
      const y = 22 + Math.sin(x * 0.021 + t * 0.35) * 11 + Math.sin(x * 0.06 - t * 0.5) * 4, h = 17 + Math.sin(x * 0.13 + t * 1.1) * 8;
      for (let j = 0; j < h; j++) if (bayer(x, Math.round(y - j)) < 12 * (1 - j / h)) plot(x, y - j, j < h * 0.45 ? FIRE + 6 : SKY - 2, 0);
    }
    if (mood.sun) {
      const sun = at < 15 ? 47 + at * 2.4 : at > 42 ? Math.max(20, 80 - (at - 42) * 5) + Math.max(0, at - 60) * 2.25 : 99;
      if (sun < 90) { disc(sunX, sun, 17, 17, FIRE + 3, 0, 5); disc(sunX, sun, 13, 13, FIRE + 3, 0); disc(sunX, sun, 11, 11, FIRE + 4, 0); }
      if (at > 11 && at < 46) {
        const y = at < 38 ? Math.max(24, 80 - (at - 11) * 6) : 24 + (at - 38) * 7;
        disc(sunX, y, 17, 17, SKY - 1, 0, 3); disc(sunX, y, 11, 11, FIRE + 5, 0);
        for (const [dx, dy, r] of [[-4, -3, 3], [4, 2, 2], [-2, 5, 2]] as const) disc(sunX + dx, y + dy, r, r, SKY - 1, 0, 10);
      }
    } else if (t % 11 < 0.35 && (t * 20 & 1)) {
      // Lightning forks through the reek.
      const id = Math.floor(t / 11);
      for (let j = 0, x = 190 + ((id * 67) % 190); j < 60; j++) { x += Math.sin(j * 1.9 + id) * 1.6; block(x, j, 2, 1, FIRE + 5, 0); }
    }
    for (let i = 0; i < 6; i++) {
      const x = ((i * 113 + t * (2 + (i % 3))) % (W + 120)) - 60, y = 15 + ((i * 17) % 34);
      for (const [dx, r] of [[-20, 2], [-8, 4], [6, 5], [20, 3]] as const) disc(x + dx, y - r * 0.4, 13, r, MIST, 0, mood.sun ? 11 : 7);
    }
    for (const [d, y0, h, speed] of [[2, 76, 17, 5], [3, 86, 14, -9]] as const) for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x1; x++) {
      if (depth[y * W + x]! > d) continue;
      const v = (1 - Math.abs((y - y0) / h - 0.55) * 1.9) * 9 + 3.2 * Math.sin((x + t * speed) * 0.045 + y * 0.12) + 2.3 * Math.sin((x - t * speed * 0.6) * 0.11);
      if (v > bayer(x, y)) frame[y * W + x] = MIST;
    }
  }
  function lava(t: number) {
    for (let y = SHORE; y < H; y++) for (let x = x0; x < x1; x++) {
      if (depth[y * W + x]! > 4) continue;
      // Dark crust plates drift apart over the melt.
      const u = x + t * 5, a = Math.sin(u * 0.06 + Math.sin(y * 0.17 + 1) * 3 + Math.sin(u * 0.021) * 2), b = Math.sin(y * 0.3 + Math.sin(u * 0.045 + t * 0.15) * 2.4 + Math.sin(u * 0.13) * 0.7), seam = Math.min(Math.abs(a), Math.abs(b)) + (bayer(x, y) - 8) * 0.012;
      frame[y * W + x] = y === SHORE || seam < 0.1 ? FIRE + 4 : seam < 0.2 ? FIRE + 3 : seam < 0.32 ? FIRE + 2 : seam < 0.45 ? FIRE + 1 : seam < 0.6 ? FIRE : INK;
    }
  }
  function water(t: number) {
    const swell = foreground === 'sea' ? 1.45 : 1;
    for (let y = SHORE; y < H; y++) {
      const deep = y - SHORE, from = Math.max(0, SHORE - 4 - Math.floor(deep * 1.5 + deep * deep * 0.045));
      const shift = Math.round((Math.sin(y * 0.85 + t * 2.4) * (0.6 + deep * 0.1) + Math.sin(y * 0.31 - t * 1.6) * 1.5) * swell);
      for (let x = x0; x < x1; x++) {
        if (depth[y * W + x]! > 4) continue;
        const c = frame[from * W + Math.max(x0, Math.min(x1 - 1, x + shift))]!;
        const crest = (Math.sin(x * 0.055 + y * 1.9 + t * 1.3) + Math.sin(x * 0.021 - y * 2.7 - t * 0.8)) * (foreground === 'sea' ? 1.07 : 1);
        frame[y * W + x] = crest > 1.86 ? FOAM + 1 : crest > 1.6 && (x + y) & 1 ? FOAM : (c % (count * 2)) + count * 2;
      }
    }
    for (let x = x0; x < x1; x++) if (Math.sin(x * 0.19 + t * 1.5) + Math.sin(x * 0.07 - t) > -0.5) plot(x, SHORE, FOAM + 1, 4);
  }

  /** Paint one moment. `from` and `to` limit the work to the visible columns; `hour` (0-72) overrides the clock. Returns the darkness. */
  function paint(target: CanvasRenderingContext2D, t: number, from = 0, to = W, hour?: number): number {
    const { ctx, image, out } = display();
    x0 = from; x1 = to;
    const at = hour ?? (t + mood.start) % 72, dark = setHour(at);
    frame.set(picture);
    heavens(t, at, dark);
    for (const act of early) act(t, dark);
    for (let y = 20; y < floor; y++) for (let x = x0; x < x1; x++) {
      const p = y * W + x, v = light[p]!;
      if (v && v + Math.sin(t * 9 + lampOf[p]! * 4) * 1.3 + Math.sin(t * 5.3 + lampOf[p]!) > bayer(x, y) + 2) frame[p] = frame[p]! + count;
    }
    if (foreground === 'lava') lava(t);
    if (wet) water(t);
    for (const act of actors) act(t, dark);
    for (const [x, y] of windows) if (Math.sin(t * 5 + x) + Math.sin(t * 7.3 + y) > 1.1) block(x, y, 2, 2, FIRE + 4);
    for (let y = 0; y < H; y++) for (let x = x0; x < x1; x++) out[y * W + x] = lut[frame[y * W + x]!]!;
    ctx.putImageData(image, 0, 0, x0, 0, x1 - x0, H);
    target.drawImage(ctx.canvas, x0, 0, x1 - x0, H, x0, 0, x1 - x0, H);
    return dark;
  }
  /** Just the settlement in clear daylight, trimmed, on a transparent ground. */
  function cutout() {
    let left = W, right = 0, top = H, bottom = 0;
    for (let p = 0; p < solid.length; p++) if (solid[p]) {
      const x = p % W, y = (p - x) / W;
      if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > bottom) bottom = y;
    }
    const width = right - left + 1, height = bottom - top + 1;
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!, image = ctx.createImageData(width, height), out = new Uint32Array(image.data.buffer);
    setHour(55);
    const night = palettes!.night;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const p = (y + top) * W + x + left, c = picture[p]!;
      if (solid[p]) out[y * width + x] = c === PANE || c === PANE + 1 ? pack(night[c]!) : lut[c]!;
    }
    ctx.putImageData(image, 0, 0);
    return { canvas, left: 0, top: 0, width, height };
  }

  return {
    rnd, ramp, put, rect, line, tone, oval, build, backdrop, plot, block, stroke, disc, paint, cutout, features, windows, foreground, floor, wet, small: buildingsOnly,
    lamp: (x: number, y: number, r: number) => { lamps.push([x, y, r]); },
    /** Actors in the scene are lit and reflected; `front` actors stand before everything, in full colour. */
    act: (a: Actor) => { early.push(a); },
    front: (a: Actor) => { actors.push(a); },
  };
}
export type Stage = ReturnType<typeof createStage>;
