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

/** Aged parchment: blotchy fibres and speckles. */
export function parchmentTexture(size = 256, seed = 7): HTMLCanvasElement {
  const n = fractalNoise(size, size, [[4, 0.45], [9, 0.3], [24, 0.15], [64, 0.1]], seed);
  const fibre = fractalNoise(size, size, [[128, 1]], seed + 1);
  const rand = prng(seed + 2);
  const light: Rgb = [243, 229, 192];
  const dark: Rgb = [205, 178, 128];
  const c = fromField(size, size, (i) => {
    let t = Math.min(1, Math.max(0, (1 - n[i]!) * 1.35 - 0.2));
    t += (fibre[i]! - 0.5) * 0.12;
    if (rand() < 0.004) t += 0.35;
    return mix(light, dark, Math.min(1, Math.max(0, t)));
  });
  return c;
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
    set('--frame-wood', frameImage('wood'));
    set('--frame-iron', frameImage('iron'));
  } catch (e) {
    // Textures are decoration only: fall back to the flat CSS colours.
    console.warn('Retro theme textures unavailable', e);
  }
}
