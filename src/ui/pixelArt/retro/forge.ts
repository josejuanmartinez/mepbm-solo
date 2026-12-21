/**
 * A tiny pixel foundry for glyphs and arms. Shapes are laid down in one flat colour; the forge
 * bevels and dithers each of them (light from the upper left), then inks the outlines.
 * Pure: it fills an array of colours, so it also runs without a canvas.
 */
type Rgb = [number, number, number];
export const INK = '#1d1020';
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
export function blend(a: string, b: string, k: number): string {
  const x = rgb(a), y = rgb(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i]! - v) * k).toString(16).padStart(2, '0')).join('');
}

const ramps = new Map<string, string[]>();
/** Five tones, cooling into the shade and warming into the light. */
function ramp(hex: string): string[] {
  let r = ramps.get(hex);
  if (!r) {
    r = [blend(hex, '#1c1038', 0.62), blend(hex, '#2a1648', 0.34), hex, blend(hex, '#ffe9a8', 0.38), blend(hex, '#fffbe6', 0.76)];
    ramps.set(hex, r);
  }
  return r;
}

export function forge(size: number) {
  const px: string[] = new Array<string>(size * size).fill('');
  const reach = Math.max(2, Math.round(size / 16));
  let clip: ((x: number, y: number) => boolean) | undefined;

  function lay(hex: string, inside: (x: number, y: number) => boolean, tone?: (x: number, y: number) => number) {
    const mask = new Uint8Array(size * size);
    let top = size, bottom = 0;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (!inside(x + 0.5, y + 0.5) || (clip && !clip(x + 0.5, y + 0.5))) continue;
      mask[y * size + x] = 1;
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    const on = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && mask[y * size + x] === 1;
    const colors = ramp(hex);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const at = y * size + x;
      if (!mask[at]) {
        if (px[at] && (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1))) px[at] = INK;
        continue;
      }
      let t: number;
      if (tone) t = tone(x + 0.5, y + 0.5);
      else {
        let nx = 0, ny = 0, w = 0;
        for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
          if (!i && !j) continue;
          const k = 1 / (i * i + j * j);
          w += k;
          if (!on(x + i, y + j)) { nx += i * k; ny += j * k; }
        }
        t = 2.3 - (nx * 0.62 + ny * 0.8) / w * 5.5 - ((y - top) / Math.max(1, bottom - top) - 0.5) * 0.9;
      }
      const d = (BAYER[(y % 4) * 4 + (x % 4)]! / 16 - 0.47) * 0.55;
      px[at] = colors[Math.max(0, Math.min(4, Math.round(t + d)))]!;
    }
  }

  /** Filled polygon. */
  function p(hex: string, ...pts: number[]) {
    lay(hex, (x, y) => {
      let inside = false;
      for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
        const yi = pts[i + 1]!, yj = pts[j + 1]!;
        if (yi > y !== yj > y && x < pts[i]! + ((y - yi) * (pts[j]! - pts[i]!)) / (yj - yi)) inside = !inside;
      }
      return inside;
    });
  }
  /** A ball or ellipsoid. */
  function o(hex: string, cx: number, cy: number, rx: number, ry = rx) {
    lay(hex, (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1, (x, y) => {
      const a = (x - cx) / rx, b = (y - cy) / ry;
      return 0.4 + 3.7 * (0.68 * Math.sqrt(Math.max(0, 1 - a * a - b * b)) - 0.5 * a - 0.62 * b);
    });
  }
  /** A rounded stroke of width w through the points. */
  function l(hex: string, w: number, ...pts: number[]) {
    lay(hex, (x, y) => {
      for (let i = 0; i + 3 < pts.length; i += 2) {
        const ax = pts[i]!, ay = pts[i + 1]!, dx = pts[i + 2]! - ax, dy = pts[i + 3]! - ay;
        const k = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        if (Math.hypot(x - ax - dx * k, y - ay - dy * k) <= w / 2) return true;
      }
      return false;
    });
  }
  /** Flat pixels, without shading or outline. */
  function d(hex: string, x: number, y: number, w = 1, h = 1) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      if (i >= 0 && j >= 0 && i < size && j < size && (!clip || clip(i + 0.5, j + 0.5))) px[j * size + i] = hex;
    }
  }
  /** Flat thin line. */
  function t(hex: string, x: number, y: number, u: number, v: number) {
    const n = Math.max(Math.abs(u - x), Math.abs(v - y), 1);
    for (let i = 0; i <= n; i++) d(hex, Math.round(x + ((u - x) * i) / n), Math.round(y + ((v - y) * i) / n));
  }
  /** Punch an elliptical hole. */
  function x(cx: number, cy: number, rx: number, ry = rx) {
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++)
      if (((i + 0.5 - cx) / rx) ** 2 + ((j + 0.5 - cy) / ry) ** 2 <= 1) px[j * size + i] = '';
  }
  /** Limit what follows to a region. */
  function within(f?: (x: number, y: number) => boolean) { clip = f; }
  /** Ink the silhouette. */
  function outline() {
    const was = px.map((c) => c !== '');
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      if (was[j * size + i]) continue;
      if ((i > 0 && was[j * size + i - 1]) || (i < size - 1 && was[j * size + i + 1]) ||
        (j > 0 && was[(j - 1) * size + i]) || (j < size - 1 && was[(j + 1) * size + i])) px[j * size + i] = INK;
    }
  }
  function canvas() {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d')!;
    px.forEach((hex, i) => {
      if (!hex) return;
      ctx.fillStyle = hex;
      ctx.fillRect(i % size, Math.floor(i / size), 1, 1);
    });
    return c;
  }
  return { size, px, lay, p, o, l, d, t, x, within, outline, canvas };
}
export type Forge = ReturnType<typeof forge>;
