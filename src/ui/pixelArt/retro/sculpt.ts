import { bayer, mix, rgb, type RGB } from './stage';

/**
 * Pixel sculpture: shapes are pressed into a height map, then lit from the
 * upper left and dithered into short ramps. Gives real form at any sprite size.
 * With `scale`, every shape keeps its coordinates on a finer canvas.
 */
export function createClay(w: number, h: number, materials: Record<string, string>, scale = 1) {
  w *= scale; h *= scale;
  const names = Object.keys(materials), ramps = names.map(n => materials[n]!.split(' ').map(rgb));
  const z = new Float32Array(w * h).fill(-99), mat = new Int8Array(w * h).fill(-1);
  const press = (x: number, y: number, v: number, m: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = y * w + x;
    if (v > z[p]!) { z[p] = v; mat[p] = m; }
  };
  function ball(cx: number, cy: number, rx: number, ry: number, rz: number, z0: number, m: string, keep?: (x: number, y: number) => boolean) {
    cx *= scale; cy *= scale; rx *= scale; ry *= scale; rz *= scale; z0 *= scale;
    const k = names.indexOf(m);
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (d < 1 && (!keep || keep(x / scale, y / scale))) press(x, y, z0 + rz * Math.sqrt(1 - d), k);
    }
  }
  function limb(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number, z0: number, m: string, z1 = z0) {
    x0 *= scale; y0 *= scale; r0 *= scale; x1 *= scale; y1 *= scale; r1 *= scale; z0 *= scale; z1 *= scale;
    const k = names.indexOf(m), r = Math.max(r0, r1), dx = x1 - x0, dy = y1 - y0, len = dx * dx + dy * dy || 1;
    for (let y = Math.floor(Math.min(y0, y1) - r); y <= Math.max(y0, y1) + r; y++) for (let x = Math.floor(Math.min(x0, x1) - r); x <= Math.max(x0, x1) + r; x++) {
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len)), q = r0 + (r1 - r0) * t;
      const d = ((x - x0 - dx * t) ** 2 + (y - y0 - dy * t) ** 2) / (q * q);
      if (d < 1) press(x, y, z0 + (z1 - z0) * t + q * Math.sqrt(1 - d), k);
    }
  }
  /** Cut cloth: a flat-hemmed panel tapering between two half widths, with `folds` pleats and only a slight roll at its sides. */
  function panel(x0: number, y0: number, w0: number, x1: number, y1: number, w1: number, z0: number, m: string, folds = 0, roll = 3) {
    x0 *= scale; y0 *= scale; w0 *= scale; x1 *= scale; y1 *= scale; w1 *= scale; z0 *= scale; roll *= scale;
    const k = names.indexOf(m);
    for (let y = Math.round(y0); y < Math.round(y1); y++) {
      const t = (y + .5 - y0) / (y1 - y0), cx = x0 + (x1 - x0) * t, hw = w0 + (w1 - w0) * t;
      for (let x = Math.round(cx - hw); x < Math.round(cx + hw); x++) {
        const u = (x + .5 - cx) / hw, pleat = folds ? Math.abs(((u + 1) / 2 * folds % 1) - .4) * 2.4 * Math.min(1, t * 2) : 0;
        press(x, y, z0 + roll * Math.sqrt(Math.max(0, 1 - u * u)) - pleat * roll * .4, k);
      }
    }
  }
  /** A board or block with bevelled edges, from its top left corner. */
  function slab(x: number, y: number, bw: number, bh: number, z0: number, m: string, bevel = 1.5) {
    x *= scale; y *= scale; bw *= scale; bh *= scale; z0 *= scale; bevel *= scale;
    const k = names.indexOf(m), x1 = Math.round(x + bw), y1 = Math.round(y + bh);
    for (let j = Math.round(y); j < y1; j++) for (let i = Math.round(x); i < x1; i++) press(i, j, z0 + Math.min(bevel, i - Math.round(x) + .5, x1 - i - .5, j - Math.round(y) + .5, y1 - j - .5), k);
  }
  /** Push the surface out (or in) under a soft thumb. */
  function thumb(cx: number, cy: number, rx: number, ry: number, amount: number) {
    cx *= scale; cy *= scale; rx *= scale; ry *= scale; amount *= scale;
    for (let y = Math.max(0, Math.floor(cy - ry * 2.5)); y <= Math.min(h - 1, cy + ry * 2.5); y++) for (let x = Math.max(0, Math.floor(cx - rx * 2.5)); x <= Math.min(w - 1, cx + rx * 2.5); x++) {
      const p = y * w + x;
      if (mat[p]! >= 0) z[p] = z[p]! + amount * Math.exp(-(((x - cx) / rx) ** 2) - ((y - cy) / ry) ** 2);
    }
  }
  /** Change material without changing form. */
  function stain(m: string, where: (x: number, y: number, now: string) => boolean) {
    const k = names.indexOf(m);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = y * w + x; if (mat[p]! >= 0 && where(x / scale, y / scale, names[mat[p]!]!)) mat[p] = k; }
  }
  /** Lit colours, null where empty. `crease` is the height step that draws an ink line. */
  function fire(opts: { crease: number; ink: string; soft?: number; relief?: number; /** Sprite shading: four flat tones with hard edges, no dither. */ cel?: boolean; tweak?(x: number, y: number, m: string): number }) {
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
      let c = r[opts.cel ? Math.min(r.length - 1, Math.floor((lum < .36 ? .14 : lum < .56 ? .4 : lum < .84 ? .62 : lum < .95 ? .82 : .99) * r.length)) : i]!;
      // Whatever stands behind a nearer form gets a dark contact line.
      const over = Math.max(at(x + 1, y, v), at(x - 1, y, v), at(x, y + 1, v), at(x, y - 1, v)) - v;
      if (over > opts.crease) c = mix(r[0]!, ink, .55);
      out[p] = c;
    }
    // No orphan pixels: a tone stands in clusters or not at all.
    if (opts.cel) {
      const same = (a: RGB | null | undefined, b: RGB) => !!a && a[0] === b[0] && a[1] === b[1] && a[2] === b[2], before = out.slice();
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const p = y * w + x, c = before[p];
        if (!c || same(before[p - 1], c) || same(before[p + 1], c) || same(before[p - w], c) || same(before[p + w], c)) continue;
        const near = [p - 1, p - w, p + 1, p + w].find(q => before[q] && mat[q] === mat[p]);
        if (near !== undefined) out[p] = before[near]!;
      }
    }
    return out;
  }
  return { ball, limb, slab, panel, thumb, stain, fire, z, mat, names, ramps, w, h };
}
