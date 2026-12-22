/**
 * Procedurally generated textures and pixel-art frames for the retro UI.
 * Everything is drawn at start-up into small canvases and exposed to CSS as
 * custom properties (`--tex-*`, `--frame-*`), so no image assets are shipped.
 */

type Rgb = [number, number, number];

/** Small seeded PRNG (UI only; determinism just keeps textures identical between runs). */
export function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable value noise in [0,1], `cells` lattice cells across each axis. */
export function tileNoise(w: number, h: number, cells: number, rand: () => number): Float32Array {
  const cw = Math.max(1, cells);
  const ch = Math.max(1, Math.round((cells * h) / w));
  const grid = new Float32Array(cw * ch);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const out = new Float32Array(w * h);
  const smooth = (t: number): number => t * t * (3 - 2 * t);
  for (let y = 0; y < h; y++) {
    const gy = (y / h) * ch;
    const y0 = Math.floor(gy);
    const fy = smooth(gy - y0);
    const r0 = (y0 % ch) * cw;
    const r1 = ((y0 + 1) % ch) * cw;
    for (let x = 0; x < w; x++) {
      const gx = (x / w) * cw;
      const x0 = Math.floor(gx);
      const fx = smooth(gx - x0);
      const c0 = x0 % cw;
      const c1 = (x0 + 1) % cw;
      const a = grid[r0 + c0]! + (grid[r0 + c1]! - grid[r0 + c0]!) * fx;
      const b = grid[r1 + c0]! + (grid[r1 + c1]! - grid[r1 + c0]!) * fx;
      out[y * w + x] = a + (b - a) * fy;
    }
  }
  return out;
}

/** Sum of octaves (weights normalised). */
export function fractalNoise(w: number, h: number, octaves: [cells: number, weight: number][], seed: number): Float32Array {
  const rand = prng(seed);
  const out = new Float32Array(w * h);
  const total = octaves.reduce((s, o) => s + o[1], 0) || 1;
  for (const [cells, weight] of octaves) {
    const n = tileNoise(w, h, cells, rand);
    for (let i = 0; i < out.length; i++) out[i] = out[i]! + (n[i]! * weight) / total;
  }
  return out;
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D not supported');
  return [c, ctx];
}

function fromField(w: number, h: number, shade: (i: number, x: number, y: number) => Rgb | [number, number, number, number]): HTMLCanvasElement {
  const [c, ctx] = canvas(w, h);
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = shade(i, x, y);
      img.data[i * 4] = p[0];
      img.data[i * 4 + 1] = p[1];
      img.data[i * 4 + 2] = p[2];
      img.data[i * 4 + 3] = p.length === 4 ? p[3] : 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * Vellum in the game's pixel style: a few close tones in 2px pixels, broken up by ordered dither,
 * with short fibres and the odd fleck. Even enough to read on; no soft clouds, which looked blurred.
 */
export function parchmentTexture(size = 256, seed = 7): HTMLCanvasElement {
  const PX = 2;
  const cells = size / PX;
  const tones: Rgb[] = [[246, 233, 201], [242, 227, 192], [237, 220, 182], [230, 211, 170]];
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const n = fractalNoise(cells, cells, [[4, 0.5], [16, 0.3], [32, 0.2]], seed);
  const rand = prng(seed + 2);
  const level = Array.from({ length: cells * cells }, (_, i) => {
    const x = i % cells;
    const y = Math.floor(i / cells);
    const t = 0.35 + (0.5 - n[i]!) * 1.5 + (bayer[(y % 4) * 4 + (x % 4)]! / 16 - 0.5) * 0.3;
    return Math.min(2, Math.max(0, Math.floor(t * 3)));
  });
  for (let k = 0; k < cells; k++) {
    const y = Math.floor(rand() * cells);
    const x = Math.floor(rand() * cells);
    const length = 1 + Math.floor(rand() * 4);
    const tone = rand() < 0.6 ? 3 : 0;
    for (let d = 0; d < length; d++) level[y * cells + ((x + d) % cells)] = tone;
  }
  return fromField(size, size, (_, x, y) => tones[level[Math.floor(y / PX) * cells + Math.floor(x / PX)]!]!);
}

/** Horizontal wood planks with grain. */
export function woodTexture(w = 256, h = 128, seed = 11): HTMLCanvasElement {
  const n = fractalNoise(w, h, [[3, 0.6], [12, 0.4]], seed);
  const fine = fractalNoise(w, h, [[96, 1]], seed + 3);
  const light: Rgb = [122, 80, 44];
  const dark: Rgb = [58, 36, 19];
  const plank = 32;
  return fromField(w, h, (i, x, y) => {
    const row = Math.floor(y / plank);
    const grain = Math.sin((y + n[i]! * 26 + row * 7) * 0.55 + Math.sin(x * 0.02 + row) * 2) * 0.5 + 0.5;
    let t = 0.35 + grain * 0.3 + (fine[i]! - 0.5) * 0.35;
    const yy = y % plank;
    if (yy === 0) t = 1;
    else if (yy === 1) t -= 0.25;
    else if (yy === plank - 1) t += 0.25;
    return mix(light, dark, Math.min(1, Math.max(0, t)));
  });
}

/** Dressed stone blocks with mortar. */
export function stoneTexture(size = 128, seed = 5): HTMLCanvasElement {
  const n = fractalNoise(size, size, [[8, 0.5], [32, 0.5]], seed);
  const rand = prng(seed + 9);
  const bw = 32;
  const bh = 16;
  const shades: number[] = Array.from({ length: (size / bw + 1) * (size / bh) }, () => rand());
  const light: Rgb = [118, 112, 104];
  const dark: Rgb = [62, 58, 54];
  return fromField(size, size, (i, x, y) => {
    const r = Math.floor(y / bh);
    const off = r % 2 ? bw / 2 : 0;
    const cx = Math.floor((x + off) / bw);
    const inX = (x + off) % bw;
    const inY = y % bh;
    if (inX === 0 || inY === 0) return [40, 36, 33];
    let t = 0.3 + shades[(r * (size / bw + 1) + cx) % shades.length]! * 0.3 + (n[i]! - 0.5) * 0.5;
    if (inY === 1 || inX === 1) t -= 0.18;
    if (inY === bh - 1 || inX === bw - 1) t += 0.15;
    return mix(light, dark, Math.min(1, Math.max(0, t)));
  });
}

/** Dark tooled leather (app background). */
export function leatherTexture(size = 192, seed = 3): HTMLCanvasElement {
  const n = fractalNoise(size, size, [[6, 0.4], [20, 0.3], [70, 0.3]], seed);
  const light: Rgb = [74, 46, 30];
  const dark: Rgb = [30, 18, 12];
  return fromField(size, size, (i) => mix(light, dark, Math.min(1, Math.max(0, n[i]! * 1.3 - 0.1))));
}

type FrameStyle = { rings: string[]; light: string; shade: string; rivet: string; rivetDark: string };

const FRAME_STYLES: Record<'gold' | 'wood' | 'iron', FrameStyle> = {
  gold: { rings: ['#1a0f07', '#ffe08a', '#d9a441', '#d9a441', '#8a5a14', '#1a0f07'], light: '#fff1bf', shade: '#7a4c10', rivet: '#ffd970', rivetDark: '#7a4c10' },
  wood: { rings: ['#140b05', '#9a6a3c', '#6e4524', '#6e4524', '#3e2511', '#140b05'], light: '#b88452', shade: '#2e1a0b', rivet: '#e2b65a', rivetDark: '#6d4a12' },
  iron: { rings: ['#0e0d0c', '#a7a29a', '#6d6964', '#6d6964', '#3a3835', '#0e0d0c'], light: '#cfcac1', shade: '#2a2826', rivet: '#c9c3b8', rivetDark: '#4a4743' },
};

/**
 * Bevelled pixel frame for `border-image` (slice = 8 px). Rings are bevelled
 * (lit top/left, shaded bottom/right) with ornamental corner studs.
 */
export function frameImage(style: keyof typeof FRAME_STYLES): HTMLCanvasElement {
  const S = 24;
  const st = FRAME_STYLES[style];
  const [c, ctx] = canvas(S, S);
  const px = (x: number, y: number, col: string): void => {
    ctx.fillStyle = col;
    ctx.fillRect(x, y, 1, 1);
  };
  st.rings.forEach((col, r) => {
    for (let i = r; i < S - r; i++) {
      const bevel = r === 1 || r === 2;
      px(i, r, bevel && r === 1 ? st.light : col); // top
      px(r, i, bevel && r === 1 ? st.light : col); // left
      px(i, S - 1 - r, r === 1 || r === 2 ? st.shade : col); // bottom
      px(S - 1 - r, i, r === 1 || r === 2 ? st.shade : col); // right
    }
  });
  // corner studs (5x5 diamond on a dark plate)
  const stud = (ox: number, oy: number): void => {
    for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) px(ox + x, oy + y, st.rings[0]!);
    const d = [
      '..k..',
      '.kLk.',
      'kLRDk',
      '.kDk.',
      '..k..',
    ];
    d.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        if (ch === '.') px(ox + 1 + x, oy + 1 + y, st.rings[3]!);
        else px(ox + 1 + x, oy + 1 + y, ch === 'k' ? st.rings[0]! : ch === 'L' ? st.light : ch === 'R' ? st.rivet : st.rivetDark);
      }),
    );
  };
  stud(0, 0);
  stud(S - 7, 0);
  stud(0, S - 7);
  stud(S - 7, S - 7);
  return c;
}

/**
 * Carved frame in the given metal for `border-image` (slice = 22 px of 56): a slim moulding
 * whose corners carry a jewelled boss, a spur along each side and a leaf pointing inwards.
 */
export function ornateFrame(metal: string, gem = '#c23a2e'): HTMLCanvasElement {
  const S = 56;
  const [c, ctx] = canvas(S, S);
  const solid = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= S || y >= S) return false;
    const u = Math.min(x, S - 1 - x), v = Math.min(y, S - 1 - y); // same shape in all four corners
    const near = Math.min(u, v), far = Math.max(u, v);
    if (near >= 1 && near <= 4) return true;
    const du = Math.abs(u - 7), dv = Math.abs(v - 7);
    if (near >= 1 && Math.max(du, dv) <= 6 && du + dv <= 9) return true;
    if (near <= 7 && near >= 1 && far >= 13 && far < 20 && near <= 4 + Math.ceil((20 - far) / 2.4)) return true;
    const along = (u + v) / 2;
    return along > 9 && along <= 17 && Math.abs(u - v) <= (along > 14 ? 17 - along : 1.2);
  };
  const shade = (hex: string, t: number): string => `color-mix(in srgb, ${hex}, ${t > 0 ? '#fffdf0' : '#140a08'} ${Math.abs(t) * 100}%)`;
  const px = (x: number, y: number, col: string): void => { ctx.fillStyle = col; ctx.fillRect(x, y, 1, 1); };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (!solid(x, y)) {
      if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) px(x, y, '#140a08');
      continue;
    }
    const lit = !solid(x - 1, y) || !solid(x, y - 1), dim = !solid(x + 1, y) || !solid(x, y + 1);
    const near = Math.min(x, y, S - 1 - x, S - 1 - y);
    px(x, y, shade(metal, lit && !dim ? .6 : dim && !lit ? -.6 : near === 3 ? -.42 : -.12));
  }
  for (const cx of [7, S - 8]) for (const cy of [7, S - 8]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
    const d = Math.abs(x) + Math.abs(y);
    if (d > 5 || Math.max(Math.abs(x), Math.abs(y)) > 4) continue;
    px(cx + x, cy + y, d === 5 || Math.max(Math.abs(x), Math.abs(y)) === 4 ? '#140a08' : x === -1 && y === -1 ? '#fff4dc' : shade(gem, x + y < -1 ? .4 : x + y > 1 ? -.45 : 0));
  }
  return c;
}

let installed = false;

/** Generate all textures/frames once and expose them as CSS custom properties on :root. */
export function installRetroTheme(root: HTMLElement = document.documentElement): void {
  if (installed) return;
  installed = true;
  try {
    const set = (name: string, cv: HTMLCanvasElement): void => root.style.setProperty(name, `url(${cv.toDataURL('image/png')})`);
    set('--tex-parchment', parchmentTexture());
    set('--tex-wood', woodTexture());
    set('--tex-stone', stoneTexture());
    set('--tex-leather', leatherTexture());
    set('--frame-gold', frameImage('gold'));
    set('--frame-ornate', ornateFrame('#e0ab52'));
    set('--frame-wood', frameImage('wood'));
    set('--frame-iron', frameImage('iron'));
  } catch (e) {
    // Textures are decoration only: fall back to the flat CSS colours.
    console.warn('Retro theme textures unavailable', e);
  }
}
