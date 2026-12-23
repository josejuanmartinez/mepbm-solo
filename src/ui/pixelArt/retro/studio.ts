import type { createClay } from './sculpt';
import { bayer, mix, type RGB } from './stage';

/**
 * Large figures and furniture in the manner of early VGA games, made the way those were: a model is lit
 * under one lamp with real cast shadows, shrunk, and reduced to a small palette of its own.
 */
type Clay = ReturnType<typeof createClay>;
export type Shot = { w: number; h: number; art: (RGB | null)[] };
const clamp = (v: number, lo = 0, hi = 1) => v < lo ? lo : v > hi ? hi : v;
/** How far a material is smoothed, in model pixels: flesh and cloth flow, metal keeps its edges. */
const SOFT: Record<string, number> = { skin: 1, cloth: 2, under: 2, field: 1, wrap: 1, leather: 1, hair: 1, horse: 2, far: 2 };
/** Gloss strength and tightness, and how much of its ramp the lamp reaches. */
const GLOSS: Record<string, [number, number, number]> = { skin: [.08, 12, .84], hair: [.08, 8, .84], leather: [.12, 10, .86], steel: [.6, 18, .74], blade: [.7, 20, .8], gold: [.6, 16, .78], gem: [.8, 16, .8], orb: [.8, 16, .75], wood: [.06, 8, .84], horse: [.12, 10, .82] };
const palettes = new Map<string, RGB[]>();

/** `id` names the subject whatever its pose: all its frames share one palette, so nothing shimmers. */
export function expose(clay: Clay, scale: number, id: string, colors = 28): Shot {
  const { mat, names, ramps, w: W, h: H } = clay, size = W * H, z = Float32Array.from(clay.z), next = new Float32Array(size), soft = names.map(n => (SOFT[n] ?? 0));
  for (let pass = 0; pass < 2; pass++) {
    next.set(z);
    for (let p = 0; p < size; p++) {
      const m = mat[p]!, r = m < 0 ? 0 : soft[m]!; if (!r) continue;
      let sum = 0, n = 0;
      for (let d = -r; d <= r; d++) { const x = p % W + (pass ? 0 : d), q = p + (pass ? d * W : d); if (x < 0 || x >= W || q < 0 || q >= size) continue; if (mat[q] === m && Math.abs(z[q]! - z[p]!) < 3 * scale) { sum += z[q]!; n++; } }
      next[p] = sum / n;
    }
    z.set(next);
  }
  const at = (x: number, y: number, or: number) => { if (x < 0 || y < 0 || x >= W || y >= H) return or; const p = y * W + x; return mat[p]! < 0 ? or : z[p]!; };
  const L = [-.5, -.52, .69] as const, lit = new Float32Array(size * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x, m = mat[p]!; if (m < 0) continue;
    const v = z[p]!, name = names[m]!, [gloss, tight, reach] = GLOSS[name] ?? [0, 1, .86], step = (a: number) => clamp(a - v, -4, 4);
    const gx = (step(at(x + 1, y, v - 3)) - step(at(x - 1, y, v - 3))) / 2, gy = (step(at(x, y + 1, v - 3)) - step(at(x, y - 1, v - 3))) / 2, len = Math.sqrt(gx * gx + gy * gy + 1), nx = -gx / len, ny = -gy / len, nz = 1 / len;
    let open = 1, sunk = 0;
    for (let t = 2; t < 11 * scale && open > 0; t += t < 6 ? 1 : 2) { const over = at(Math.round(x + L[0] * t * 1.386), Math.round(y + L[1] * t * 1.386), -99) - v - t * .956; if (over > 0) open = Math.min(open, 1 - clamp(over / (1 + t * .2))); }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [.7, .7], [-.7, .7], [.7, -.7], [-.7, -.7]] as const) sunk += clamp(at(Math.round(x + dx * scale * 1.6), Math.round(y + dy * scale * 1.6), v) - v, 0, 5);
    let lum = (Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]) * (.15 + .85 * open) * .86 + .17 + Math.max(0, nx * .8 + nz * .3) * .09) * (1 - Math.min(.45, sunk / scale * .035));
    if (name === 'steel' || name === 'blade') lum = lum * .78 + .22 * clamp(-ny * 1.6);
    lum = clamp(lum);
    const ramp = ramps[m]!, f = lum * reach * (ramp.length - 1), i = Math.min(ramp.length - 2, Math.floor(f));
    let c = mix(ramp[i]!, ramp[i + 1]!, f - i);
    if (gloss) c = mix(c, [255, 244, 214], clamp(Math.max(0, nx * -.27 + ny * -.28 + nz * .92) ** tight * gloss * open));
    c = mix(c, [40, 44, 78], (1 - clamp(lum * 1.8)) * .2);
    lit.set(c, p * 3);
  }
  const w = Math.floor(W / scale), h = Math.floor(H / scale), art: (RGB | null)[] = new Array(w * h).fill(null), seen: RGB[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = 0; j < scale; j++) for (let i = 0; i < scale; i++) { const p = (y * scale + j) * W + x * scale + i; if (mat[p]! >= 0) { r += lit[p * 3]!; g += lit[p * 3 + 1]!; b += lit[p * 3 + 2]!; n++; } }
    if (n * 2 >= scale * scale) { const c: RGB = [r / n, g / n, b / n]; art[y * w + x] = c; seen.push(c); }
  }
  let palette = palettes.get(id);
  if (!palette) { palette = choose(seen, colors); if (palettes.size > 300) palettes.clear(); palettes.set(id, palette); }
  // Each pixel takes one of the two nearest colours, in an ordered pattern that holds still between frames.
  for (let p = 0; p < art.length; p++) {
    const c = art[p]; if (!c) continue;
    let a = palette[0]!, b = a, da = Infinity, db = Infinity;
    for (const q of palette) { const d = (q[0] - c[0]) ** 2 * .9 + (q[1] - c[1]) ** 2 * 1.4 + (q[2] - c[2]) ** 2 * .6; if (d < da) { b = a; db = da; a = q; da = d; } else if (d < db) { b = q; db = d; } }
    const near = Math.sqrt(da), far = Math.sqrt(db), share = near / (near + far || 1), gap = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    art[p] = gap < 60 && share * 16 > bayer(p % w, p / w | 0) + 3 ? b : a;
  }
  return { w, h, art };
}

/** Median cut: the picture chooses its own few colours. */
function choose(all: RGB[], colors: number): RGB[] {
  const spread = (b: RGB[]) => { let best = 0, axis = 0; for (let i = 0; i < 3; i++) { let lo = 255, hi = 0; for (const c of b) { if (c[i]! < lo) lo = c[i]!; if (c[i]! > hi) hi = c[i]!; } if (hi - lo > best) { best = hi - lo; axis = i; } } return { best, axis }; };
  const boxes = [{ b: all, ...spread(all) }];
  while (boxes.length < colors) {
    boxes.sort((a, b) => b.best * b.b.length ** .4 - a.best * a.b.length ** .4);
    const { b, axis, best } = boxes[0]!; if (best < 3) break;
    b.sort((p, q) => p[axis]! - q[axis]!);
    const lo = b.slice(0, b.length >> 1), hi = b.slice(b.length >> 1);
    boxes.splice(0, 1, { b: lo, ...spread(lo) }, { b: hi, ...spread(hi) });
  }
  return boxes.map(({ b }) => [0, 1, 2].map(i => Math.round(b.reduce((s, c) => s + c[i]!, 0) / b.length / 4.047) * 4.047) as RGB);
}
