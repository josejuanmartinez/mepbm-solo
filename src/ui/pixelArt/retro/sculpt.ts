import { bayer, mix, rgb, type RGB } from './stage';

/**
 * Pixel sculpture: shapes are pressed into a height map, then lit from the
 * upper left and dithered into short ramps. Gives real form at any sprite size.
 */
export function createClay(w: number, h: number, materials: Record<string, string>) {
  const names = Object.keys(materials), ramps = names.map(n => materials[n]!.split(' ').map(rgb));
  const z = new Float32Array(w * h).fill(-99), mat = new Int8Array(w * h).fill(-1);
  const press = (x: number, y: number, v: number, m: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = y * w + x;
    if (v > z[p]!) { z[p] = v; mat[p] = m; }
  };
  function ball(cx: number, cy: number, rx: number, ry: number, rz: number, z0: number, m: string, keep?: (x: number, y: number) => boolean) {
    const k = names.indexOf(m);
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (d < 1 && (!keep || keep(x, y))) press(x, y, z0 + rz * Math.sqrt(1 - d), k);
    }
  }
  function limb(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number, z0: number, m: string, z1 = z0) {
    const k = names.indexOf(m), r = Math.max(r0, r1), dx = x1 - x0, dy = y1 - y0, len = dx * dx + dy * dy || 1;
    for (let y = Math.floor(Math.min(y0, y1) - r); y <= Math.max(y0, y1) + r; y++) for (let x = Math.floor(Math.min(x0, x1) - r); x <= Math.max(x0, x1) + r; x++) {
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len)), q = r0 + (r1 - r0) * t;
      const d = ((x - x0 - dx * t) ** 2 + (y - y0 - dy * t) ** 2) / (q * q);
      if (d < 1) press(x, y, z0 + (z1 - z0) * t + q * Math.sqrt(1 - d), k);
    }
  }
  /** Push the surface out (or in) under a soft thumb. */
  function thumb(cx: number, cy: number, rx: number, ry: number, amount: number) {
    for (let y = Math.max(0, Math.floor(cy - ry * 2.5)); y <= Math.min(h - 1, cy + ry * 2.5); y++) for (let x = Math.max(0, Math.floor(cx - rx * 2.5)); x <= Math.min(w - 1, cx + rx * 2.5); x++) {
      const p = y * w + x;
      if (mat[p]! >= 0) z[p] = z[p]! + amount * Math.exp(-(((x - cx) / rx) ** 2) - ((y - cy) / ry) ** 2);
    }
  }
  /** Change material without changing form. */
  function stain(m: string, where: (x: number, y: number, now: string) => boolean) {
    const k = names.indexOf(m);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = y * w + x; if (mat[p]! >= 0 && where(x, y, names[mat[p]!]!)) mat[p] = k; }
  }
  /** Lit colours, null where empty. `crease` is the height step that draws an ink line. */
  function fire(opts: { crease: number; ink: string; soft?: number; relief?: number; tweak?(x: number, y: number, m: string): number }) {
    const out: (RGB | null)[] = new Array(w * h).fill(null), ink = rgb(opts.ink), s = opts.soft ?? 1, relief = opts.relief ?? 1;
    const at = (x: number, y: number, or: number) => { if (x < 0 || y < 0 || x >= w || y >= h) return or; const p = y * w + x; return mat[p]! < 0 ? or - 3 : Math.max(or - 5, Math.min(or + 5, z[p]!)); };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x, k = mat[p]!;
      if (k < 0) continue;
      const v = z[p]!, r = ramps[k]!;
      const gx = (at(x + s, y, v) - at(x - s, y, v)) / 2 / s * relief, gy = (at(x, y + s, v) - at(x, y - s, v)) / 2 / s * relief;
      const n = Math.sqrt(gx * gx + gy * gy + 1);
      const light = (gx * .56 + gy * .5 + .66) / n;
      const lum = .1 + Math.max(0, light) * .86 + (opts.tweak?.(x, y, names[k]!) ?? 0);
      const i = Math.max(0, Math.min(r.length - 1, Math.floor(lum * r.length + ((bayer(x, y) + .5) / 16 - .5) * .85)));
      let c = r[i]!;
      // Whatever stands behind a nearer form gets a dark contact line.
      const over = Math.max(at(x + 1, y, v), at(x - 1, y, v), at(x, y + 1, v), at(x, y - 1, v)) - v;
      if (over > opts.crease) c = mix(r[0]!, ink, .55);
      out[p] = c;
    }
    return out;
  }
  return { ball, limb, thumb, stain, fire, w, h };
}
