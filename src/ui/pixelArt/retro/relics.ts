/** Artifacts as 80x80 pixel art: one drawing per model, varied by a RelicLook (logic/relicLook.ts). Pure, like the forge. */
import { AURA_COLORS, type Aura, type Model, type RelicLook } from '../../logic/relicLook';
import { blend, forge, INK, type Forge } from './forge';

export const RELIC_SIZE = 80;
const HI = '#fffbe6', TAU = Math.PI * 2;
type UV = (u: number, v: number) => boolean;
type Tone = (u: number, v: number) => number;

/** Draw in weapon space: u runs from the butt (lower left) to the tip (upper right), v across it. */
function axis(f: Forge, L: number, bow = false) {
  const k = Math.SQRT1_2, ox = 40 - (L / 2) * k, oy = 40 + (L / 2) * k;
  const lay = (hex: string, inside: UV, tone?: Tone) => {
    const uv = (x: number, y: number): [number, number] => [(x - ox) * k - (y - oy) * k, (x - ox) * k + (y - oy) * k];
    f.lay(hex, (x, y) => inside(...uv(x, y)), tone && ((x, y) => tone(...uv(x, y))));
  };
  const at = (u: number, v: number): [number, number] => [ox + (u + v) * k, oy + (v - u) * k];
  const rod = (hex: string, u0: number, u1: number, w: number) => lay(hex, (u, v) => u >= u0 && u <= u1 && Math.abs(v) <= w, (_u, v) => 2.4 - (v / w) * 1.6);
  const bar = (hex: string, u0: number, u1: number, w: number) => lay(hex, (u, v) => u >= u0 && u <= u1 && Math.abs(v) <= w);
  return { lay, at, rod, bar, L, bow };
}
type Axis = ReturnType<typeof axis>;

function gem(f: Forge, hex: string, x: number, y: number, r: number, shape = 0) {
  const inside = [
    (a: number, b: number) => Math.hypot(a, b) <= 1,
    (a: number, b: number) => Math.abs(a) + Math.abs(b) <= 1.15,
    (a: number, b: number) => Math.max(Math.abs(a), Math.abs(b)) <= 0.9 && Math.abs(a) + Math.abs(b) <= 1.5,
    (a: number, b: number) => Math.hypot(a * 1.35, b * 0.9) <= 1,
  ][shape % 4]!;
  // Cut facets: a bright table in the middle, the rim stepping round from light to dark.
  f.lay(hex, (px, py) => inside((px - x) / r, (py - y) / r), (px, py) => {
    const a = (px - x) / r, b = (py - y) / r;
    if (Math.hypot(a, b) < 0.45) return 2.9 - (a + b) * 1.4;
    const facet = Math.round((Math.atan2(b, a) / TAU) * 8) / 8 * TAU;
    return 2 - Math.cos(facet - Math.PI / 4) * 1.7;
  });
  f.d(HI, Math.round(x - r * 0.45), Math.round(y - r * 0.5), r > 4 ? 2 : 1, 1);
}

function starPts(x: number, y: number, r: number, inner: number, n: number, turn = -Math.PI / 2): number[] {
  return Array.from({ length: n * 2 }, (_, i) => { const a = turn + (i / (n * 2)) * TAU, q = i % 2 ? inner : r; return [x + Math.cos(a) * q, y + Math.sin(a) * q]; }).flat();
}

/** The sign of an effect, worked in one colour. */
function emblem(f: Forge, aura: Aura, hex: string, x: number, y: number, r: number) {
  switch (aura) {
    case 'star': f.p(hex, ...starPts(x, y, r, r * 0.38, r > 6 ? 8 : 5)); break;
    case 'sun': f.p(hex, ...starPts(x, y, r, r * 0.62, 8)); f.o(blend(hex, HI, 0.4), x, y, r * 0.42); break;
    case 'moon': f.lay(hex, (a, b) => Math.hypot(a - x, b - y) <= r && Math.hypot(a - x - r * 0.45, b - y + r * 0.2) > r * 0.8); break;
    case 'fire': f.p(hex, x - r * 0.7, y + r * 0.5, x - r * 0.6, y - r * 0.2, x - r * 0.25, y + r * 0.1, x + r * 0.05, y - r, x + r * 0.4, y - r * 0.1, x + r * 0.75, y - r * 0.35, x + r * 0.65, y + r * 0.6, x, y + r); break;
    case 'water': case 'blood': case 'venom': f.p(hex, x, y - r, x + r * 0.68, y + r * 0.25, x + r * 0.45, y + r * 0.85, x, y + r, x - r * 0.45, y + r * 0.85, x - r * 0.68, y + r * 0.25); break;
    case 'leaf': f.p(hex, x, y - r, x + r * 0.7, y - r * 0.1, x + r * 0.4, y + r * 0.6, x, y + r, x - r * 0.4, y + r * 0.6, x - r * 0.7, y - r * 0.1); f.t(blend(hex, INK, 0.5), x, y - r * 0.5, x, y + r * 0.7); break;
    case 'storm': f.p(hex, x + r * 0.3, y - r, x - r * 0.6, y + r * 0.15, x - r * 0.05, y + r * 0.15, x - r * 0.35, y + r, x + r * 0.6, y - r * 0.2, x + r * 0.08, y - r * 0.2); break;
    case 'frost': for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI + Math.PI / 6; f.l(hex, Math.max(1.6, r * 0.24), x - Math.cos(a) * r, y - Math.sin(a) * r, x + Math.cos(a) * r, y + Math.sin(a) * r); } break;
    case 'wind': f.l(hex, Math.max(1.6, r * 0.26), x - r, y - r * 0.2, x + r * 0.4, y - r * 0.2, x + r * 0.7, y - r * 0.6, x + r * 0.2, y - r * 0.8); f.l(hex, Math.max(1.6, r * 0.26), x - r * 0.6, y + r * 0.4, x + r * 0.6, y + r * 0.4, x + r * 0.8, y + r * 0.8); break;
    case 'earth': f.p(hex, x - r, y + r * 0.7, x - r * 0.35, y - r * 0.7, x, y - r * 0.05, x + r * 0.3, y - r * 0.4, x + r, y + r * 0.7); break;
    default: { // shadow, arcane, spirit, prism: an eye
      f.p(hex, x - r, y, x - r * 0.4, y - r * 0.6, x + r * 0.4, y - r * 0.6, x + r, y, x + r * 0.4, y + r * 0.6, x - r * 0.4, y + r * 0.6);
      f.d(INK, Math.round(x - 1), Math.round(y - r * 0.45), 2, Math.max(2, Math.round(r * 0.9)));
    }
  }
}

const RUNES = [0b111101101, 0b110101100, 0b101111001, 0b010111010, 0b100110101, 0b011010110];
function rune(f: Forge, hex: string, x: number, y: number, i: number) {
  for (let k = 0; k < 9; k++) if ((RUNES[i % RUNES.length]! >> k) & 1) f.d(hex, Math.round(x) + (k % 3), Math.round(y) + Math.floor(k / 3));
}

function hilt(f: Forge, A: Axis, k: RelicLook, w: number) {
  const g = 15;
  for (let i = 0; i < 6; i++) A.lay(i % 2 ? blend(k.grip, INK, 0.25) : k.grip, (u, v) => u >= 3 + i * 2 && u < 5.2 + i * 2 && Math.abs(v) <= 2.1);
  const span = w + 5 + k.width * 4;
  if (k.traits.includes('horns') || k.a === 1) A.lay(k.trim, (u, v) => Math.abs(v) <= span && Math.abs(u - g - (Math.abs(v) / span) ** 2 * 6) <= 2.3 - Math.abs(v) / span);
  else if (k.a === 2) A.lay(k.trim, (u, v) => Math.abs(v) <= span && Math.abs(u - g + (Math.abs(v) / span) ** 2 * 5) <= 1.5 + (Math.abs(v) / span) * 1.3);
  else if (k.a === 3) A.lay(k.trim, (u, v) => (Math.abs(v) <= span && Math.abs(u - g) <= 1.7) || Math.hypot(u - g, Math.abs(v) - span) <= 2.7);
  else A.lay(k.trim, (u, v) => Math.abs(v) <= span && Math.abs(u - g) <= 1.4 + (1 - Math.abs(v) / span) * 2);
  if (k.traits.includes('dragon')) for (const s of [-1, 1]) A.lay(k.trim, (u, v) => { const z = v * s - span * 0.55; return z > 0 && z < span * 0.75 && Math.abs(u - g - 2 - z * 0.9) < 2.8 - z * 0.25; });
  gem(f, k.gem, ...A.at(g, 0), 2.9, k.b);
  const [px, py] = A.at(1, 0);
  if (k.traits.includes('skull')) skull(f, '#eadfbe', px, py, 4.4);
  else { f.o(k.trim, px, py, 3.4); if (k.b % 2) gem(f, k.gem, px, py, 1.9); }
}

function skull(f: Forge, hex: string, x: number, y: number, r: number) {
  f.p(hex, x - r * 0.72, y + r * 0.3, x + r * 0.72, y + r * 0.3, x + r * 0.55, y + r * 1.3, x - r * 0.55, y + r * 1.3);
  f.o(hex, x, y, r, r * 0.92);
  const e = Math.max(1, Math.round(r * 0.38));
  f.d(INK, Math.round(x - r * 0.6), Math.round(y - r * 0.05), e, e); f.d(INK, Math.round(x + r * 0.22), Math.round(y - r * 0.05), e, e);
  if (r > 6) { f.d(INK, Math.round(x - 1), Math.round(y + r * 0.42), 2, 2); for (let i = -2; i <= 2; i++) f.d(INK, Math.round(x + i * r * 0.2), Math.round(y + r * 0.9), 1, Math.round(r * 0.4)); }
}

function sword(f: Forge, k: RelicLook, kind: 'sword' | 'broken' | 'dagger' | 'scimitar') {
  const L = (kind === 'dagger' ? 46 : kind === 'scimitar' ? 62 : 62) + k.length * (kind === 'dagger' ? 12 : 20);
  const A = axis(f, L), base = 16, w = (kind === 'dagger' ? 2.8 : 3) + k.width * 3, curve = kind === 'scimitar' ? 11 : 0;
  const flame = kind === 'sword' && k.aura === 'fire' && k.b > 1;
  const half = (t: number) => {
    const tip = kind === 'broken' ? 1 : Math.min(1, (1 - t) / (0.1 + k.width * 0.14));
    const body = curve ? 0.7 + 0.75 * Math.sin(t * Math.PI * 0.85) ** 2 : k.a === 1 ? 0.8 + 0.35 * Math.sin(t * Math.PI * 1.15) : k.a === 2 ? 1.12 - 0.45 * t : 1 - 0.18 * t;
    return w * body * tip;
  };
  const bend = (t: number) => (curve ? -Math.sin(t * Math.PI) * curve * 0.62 + t * t * 3 : flame ? Math.sin(t * 17) * 1.9 : 0);
  const cut = (v: number) => (kind === 'broken' ? 0.6 + 0.07 * Math.sin(v * 2.2) + v * 0.012 : 1);
  const part = (lo: (v: number) => number, hi: (v: number) => number, du = 0, dv = 0) => A.lay(k.metal, (uu, vv) => {
    const u = uu - du, v = vv - dv, t = (u - base) / (L - base);
    return t >= lo(v) && t <= hi(v) && Math.abs(v - bend(t)) <= Math.max(0, half(t));
  }, (uu, vv) => {
    const t = (uu - du - base) / (L - base), v = vv - dv - bend(t), q = v / Math.max(0.5, half(t));
    // Two bevels meet at the ridge; a fuller runs along some blades.
    if (k.b % 2 === 0 && Math.abs(v) < 0.9 && t < 0.72 && !flame) return 0.7;
    return q < 0 ? 3.5 + q * 0.5 : 1.35 + q * 0.5;
  });
  part(() => 0, (v) => cut(v));
  if (kind === 'broken') { A.lay(k.metal, (u, v) => u > L - 14 && u < L - 1 && Math.abs(v - 3) <= Math.min(w, (L - 1 - u) * 0.6) && u > L - 12 + Math.sin(v * 2) * 2, (_u, v) => (v < 3 ? 3.4 : 1.4)); A.lay(k.metal, (u, v) => Math.abs(u - L * 0.76) + Math.abs(v + 4) * 0.8 < 3.4, (u) => (u > L * 0.76 ? 3.3 : 1.5)); }
  const glow = AURA_COLORS[k.aura];
  if (k.length > 0.55 || k.traits.includes('runes')) for (let i = 0; i < 4; i++) { const u = base + 7 + i * 7, t = (u - base) / (L - base); const [x, y] = A.at(u, bend(t)); if (kind !== 'broken' || t < 0.5) rune(f, blend(glow, HI, 0.25), x - 1, y - 1, (k.seed >>> (i * 3)) % 6); }
  if (k.traits.includes('double')) for (const s of [-1, 1]) A.lay(k.metal, (u, v) => u > base && u < base + 13 && Math.abs(v * s - w - (u - base) * 0.28) < 2.2 * (1 - (u - base) / 14), (_u, v) => (v * s > w + 2 ? 3 : 1.4));
  hilt(f, A, k, w);
}

function hafted(f: Forge, k: RelicLook, kind: 'axe' | 'hammer' | 'mace' | 'spear' | 'trident') {
  const L = (kind === 'spear' || kind === 'trident' ? 82 : 66) + k.length * 10, A = axis(f, L), wood = k.traits.includes('bone') ? '#e6d6ae' : k.grip;
  A.rod(wood, 2, L - (kind === 'spear' ? 14 : 5), kind === 'spear' || kind === 'trident' ? 1.6 : 2);
  A.bar(k.trim, 0, 4, 2.7);
  for (let i = 0; i < 3 + (k.a % 2); i++) A.bar(i % 2 ? k.trim : blend(k.metal, INK, 0.2), 10 + i * 4, 12 + i * 4, 2.5);
  const c = L - 17;
  if (kind === 'axe') {
    const R = 17 + k.width * 7, wide = 10 + k.width * 5;
    const blade = (s: number, size: number) => A.lay(k.metal, (u, vv) => {
      const v = vv * s, q = v / size; if (v < 0) return false;
      const flare = 4.2 + (wide - 2) * q ** 1.7, lean = k.a === 1 ? q * 3 : k.a === 2 ? -q * 5 : 0;
      return Math.abs(u - c + lean) <= flare && v <= size - ((u - c + lean) / wide) ** 2 * (size * 0.3) && !(k.a === 3 && Math.hypot(u - c, v - size * 0.42) < 2.4);
    }, (u, vv) => { const v = vv * s, edge = size - ((u - c) / wide) ** 2 * (size * 0.3) - v; return edge < 3.2 ? 3.7 : 1.9 + (u - c) * 0.07 - (s > 0 ? 0.35 : -0.2); });
    if (k.traits.includes('double')) blade(-1, R * 0.9); else if (k.b % 2) A.lay(k.metal, (u, v) => v < 0 && v > -12 && Math.abs(u - c) < (12 + v) * 0.4); else A.bar(k.metal, c - 4, c + 4, 4.5);
    blade(1, R);
    A.bar(k.trim, c - 5, c + 5, 3.2); gem(f, k.gem, ...A.at(c, 0), 2.6, k.b);
    const [ex, ey] = A.at(c, R * 0.55); rune(f, blend(AURA_COLORS[k.aura], HI, 0.2), ex - 1, ey - 1, k.seed % 6);
    A.lay(k.metal, (u, v) => u > L - 9 && u < L && Math.abs(v) < (L - u) * 0.36);
  } else if (kind === 'hammer') {
    const reach = 13 + k.width * 6, t = 6.5 + k.width * 2.5;
    const spike = k.b % 2 === 1;
    A.lay(k.metal, (u, v) => (Math.abs(u - c) <= t && v >= (spike ? -4 : -reach) && v <= reach) || (spike && v < 0 && v > -reach - 5 && Math.abs(u - c + (v / reach) ** 2 * 3) < t * (1 + v / (reach + 5))));
    for (const s of spike ? [1] : [-1, 1]) A.lay(k.a > 1 ? k.trim : k.metal, (u, v) => v * s > reach - 5 && v * s < reach + 1 && Math.abs(u - c) <= t + 1.8);
    A.bar(k.trim, c - t - 1, c + t + 1, 3.6);
    if (k.traits.includes('wings')) for (const s of [-1, 1]) for (let i = 0; i < 3; i++) A.lay('#f0e8d4', (u, v) => { const z = v * s - 4; return z > 0 && z < 12 - i * 3 && Math.abs(u - c + 12 + i * 4 - z * 0.7) < 1.9; });
    emblem(f, k.aura, k.gem, ...A.at(c, reach * 0.52), 4.4); gem(f, k.gem, ...A.at(c, 0), 2.7, k.b);
  } else if (kind === 'mace') {
    const r = 9 + k.width * 3, [x, y] = A.at(c, 0), n = 8 + k.a * 2, spiky = k.traits.includes('horns') || k.b % 2 === 1;
    f.p(k.metal, ...starPts(x, y, r + (spiky ? 8 : 4.5), spiky ? r * 0.75 : r, n, k.b));
    f.o(k.a % 2 ? k.trim : k.metal, x, y, r); emblem(f, k.aura, k.gem, x, y, r * 0.55);
    A.bar(k.trim, c - r - 3, c - r + 1, 3.6);
  } else if (kind === 'spear') {
    const len = 22 + k.length * 7, w = 4.5 + k.width * 3.5, s = L - len;
    if (k.a > 1) for (const m of [-1, 1]) A.lay(k.metal, (u, v) => { const z = v * m; return z > 0 && z < w + 6 && Math.abs(u - s - z * (k.a === 2 ? 0.9 : -0.4)) < 2.4 * (1 - z / (w + 7)) + 0.5; });
    A.lay(k.metal, (u, v) => { const t = (u - s) / len; return t >= 0 && t <= 1 && Math.abs(v) <= w * (k.b % 2 ? Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.2)) : Math.min(t * 5, (1 - t) * 1.35)); }, (u, v) => (Math.abs(v) < 0.8 && u < L - 7 ? 0.8 : v < 0 ? 3.4 : 1.4));
    if (k.traits.includes('skull')) skull(f, '#eadfbe', ...A.at(s - 1, 0), 5); else { A.bar(k.trim, s - 5, s + 1, 3); gem(f, k.gem, ...A.at(s - 2, 0), 2.3, k.b); }
    // A pennon in the colour of the gem.
    if (k.b > 1) { const [x, y] = A.at(s - 8, 1); f.p(k.gem, x, y, x + 13, y + 3, x + 9, y + 7, x + 14, y + 12, x - 5, y + 6); }
  } else {
    const s = L - 24, gap = 7 + k.width * 3;
    A.lay(k.metal, (u, v) => { const z = Math.abs(v); return (z < 2.2 && u > s && u < L) || (Math.abs(z - gap) < 1.9 && u > s + 4 && u < L - 5) || (z < gap && Math.abs(u - s - 3 - (z / gap) ** 2 * 2) < 2); });
    for (const v of [-gap, 0, gap]) A.lay(k.metal, (u, q) => { const e = v ? L - 5 : L; return u > e - 7 && u < e + 2 && Math.abs(q - v) < (e + 2 - u) * 0.48; });
    A.bar(k.trim, s - 2, s + 3, 3.4); gem(f, k.gem, ...A.at(s, 0), 2.8, k.b);
  }
}

function flail(f: Forge, k: RelicLook) {
  f.l(k.grip, 4.2, 14, 68, 34, 24); f.l(k.trim, 5.6, 13.5, 69, 15.5, 64.5); f.l(k.trim, 5.4, 33, 26, 34.5, 22.5);
  const heads = k.a === 3 ? [[62, 44, 7], [48, 58, 6]] : [[56, 51, 9.5 + k.width * 3]];
  for (const [x, y, r] of heads as [number, number, number][]) {
    for (let i = 0; i < 7; i++) { const t = i / 6; f.o(k.metal, 35 + (x - 35) * t, 22 + (y - r - 22) * t - Math.sin(t * Math.PI) * 9, 1.9, 1.7); }
    f.p(k.metal, ...starPts(x, y, r + 6, r * 0.8, 8 + k.b)); if (k.traits.includes('skull')) skull(f, '#eadfbe', x, y - 1, r); else { f.o(k.metal, x, y, r); gem(f, k.gem, x, y, r * 0.36, k.b); }
  }
}

function bow(f: Forge, k: RelicLook) {
  const L = 72 + k.length * 14, A = axis(f, L), deep = 13 + k.width * 6, bone = k.traits.includes('bone');
  const vAt = (t: number) => { const q = Math.abs(t * 2 - 1); return -deep * (1 - q ** 2) + (q > 0.82 ? -(q - 0.82) * (24 + k.a * 14) : 0); };
  const [sx, sy] = A.at(4, vAt(0.05) + 1), [ex, ey] = A.at(L - 4, vAt(0.95) + 1);
  // The arrow lies across the bow.
  f.l('#caa26a', 1.8, ...A.at(L / 2, 15), ...A.at(L / 2, -deep - 13));
  const [hx, hy] = A.at(L / 2, -deep - 17); f.p(k.trim, hx, hy, ...A.at(L / 2 - 4, -deep - 9), ...A.at(L / 2, -deep - 11), ...A.at(L / 2 + 4, -deep - 9));
  for (const s of [-1, 1]) f.p(k.gem, ...A.at(L / 2, 9), ...A.at(L / 2 + 4 * s, 13), ...A.at(L / 2 + 4 * s, 18), ...A.at(L / 2, 15));
  f.t(blend(AURA_COLORS[k.aura], HI, 0.55), sx, sy, ex, ey);
  A.lay(k.metal, (u, v) => { const t = u / L, q = Math.abs(t * 2 - 1); return t >= 0 && t <= 1 && Math.abs(v - vAt(t)) <= 3.4 - q * 1.7 + (bone && Math.floor(u / 5) % 3 === 0 ? 0.9 : 0); }, (u, v) => 2.6 - (v - vAt(u / L)) * 0.65);
  for (const t of [0.16, 0.3, 0.7, 0.84]) if (k.b !== 3 || t > 0.2) A.lay(k.trim, (u, v) => Math.abs(u / L - t) < 0.017 && Math.abs(v - vAt(t)) < 3.8);
  A.lay(k.grip, (u, v) => Math.abs(u / L - 0.5) < 0.09 && Math.abs(v - vAt(u / L)) < 3.9); gem(f, k.gem, ...A.at(L / 2, vAt(0.5)), 2.8, k.b);
}

function sickle(f: Forge, k: RelicLook) {
  f.l(k.grip, 5, 24, 70, 32, 53); f.l(k.trim, 6.5, 23, 71.5, 24, 69); 
  const cx = 41, cy = 32, R = 24;
  f.lay(k.metal, (x, y) => { const a = Math.atan2(y - cy, x - cx), t = (a - 2.1 + TAU) % TAU / 4.7; if (t > 1) return false; const r = Math.hypot(x - cx, y - cy); return r <= R && r >= R - 9 * Math.sin(Math.PI * Math.min(1, t * 0.72 + 0.28)); }, (x, y) => { const r = Math.hypot(x - cx, y - cy); return r > R - 2.5 ? 1.3 : r < R - 6 ? 3.7 : 2.4; });
  f.l(k.trim, 7, 32, 54, 34, 50); gem(f, k.gem, 33, 52, 3, k.b); for (const [x, y] of [[45, 28], [35, 34], [47, 38], [41, 20]]) { f.d(k.gem, x! - 2, y!, 5, 1); f.d(k.gem, x!, y! - 2, 1, 5); }
}

function tube(f: Forge, hex: string, at: (t: number) => [number, number, number], lo = 0, hi = 1, extra = 0) {
  const pts = Array.from({ length: 48 }, (_, i) => at(lo + ((hi - lo) * i) / 47));
  f.lay(hex, (x, y) => pts.some(([px, py, r]) => Math.hypot(x - px, y - py) <= r + extra));
}
/** A band round a tube: only the points nearest to that stretch of it. */
function band(f: Forge, hex: string, at: (t: number) => [number, number, number], lo: number, hi: number) {
  const pts = Array.from({ length: 80 }, (_, i) => at(i / 79));
  f.lay(hex, (x, y) => {
    let best = 0, near = Infinity;
    pts.forEach(([px, py], i) => { const d = Math.hypot(x - px, y - py); if (d < near) { near = d; best = i; } });
    return best / 79 >= lo && best / 79 <= hi && near <= pts[best]![2] + 0.9;
  });
}
/** A spread wing: feathers from the root, longest on top (s = side). */
function wing(f: Forge, hex: string, x: number, y: number, s: number, size: number) {
  for (let i = 3; i >= 0; i--) { const a = 1.25 - i * 0.36, len = size * (1 - i * 0.17); f.p(hex, x, y + i * 2 - 3, x + s * Math.cos(a) * len * 0.75 - s * 1, y - Math.sin(a) * len * 0.85 - 2, x + s * Math.cos(a) * len, y - Math.sin(a) * len, x + s * Math.cos(a) * len * 0.8 + s * 2, y - Math.sin(a) * len * 0.55 + 2, x, y + i * 2 + 4); }
}

function horn(f: Forge, k: RelicLook) {
  const big = 9 + k.width * 3.5, curl = 26 + k.length * 7;
  const at = (t: number): [number, number, number] => { const a = 0.15 + t * 2.75; return [37 + Math.cos(a) * (curl - 4 - t * 3), 34 + Math.sin(a) * (24 + k.a * 2) - (1 - t) * 6, 1.8 + (1 - t) ** 1.3 * big]; };
  tube(f, k.grip, (t) => [13 + t * 47, 36 - Math.sin(t * Math.PI) * 25 - t * 14, 1.1]);
  tube(f, k.metal, at); for (const t of [0.14, 0.4, 0.66, 0.9]) band(f, k.trim, at, t, t + 0.06);
  const [mx, my, mr] = at(0); f.o(k.trim, mx, my - 1, mr + 2.5, mr * 0.55 + 2); f.o('#2a1420', mx, my - 1, mr - 0.5, mr * 0.55 - 0.5);
  for (const t of [0.3, 0.56]) { const [x, y] = at(t); gem(f, k.gem, x, y, 3, k.b); }
  const [bx, by] = at(1); f.o(k.trim, bx, by, 3.2);
}

function staff(f: Forge, k: RelicLook, short: boolean) {
  const L = short ? 60 : 84 + k.length * 6, A = axis(f, L), top = L - 12, shaft = short ? k.metal : k.metal;
  A.lay(shaft, (u, v) => u > 1 && u < top && Math.abs(v - (short ? 0 : Math.sin(u * 0.22 + k.a) * (k.a % 2 ? 1.1 : 0.3))) < (short ? 2.6 : 2), (_u, v) => 2.4 - v * 0.7);
  A.bar(k.trim, 0, 4, 3); for (let i = 0; i < 3; i++) A.bar(k.trim, L * 0.42 + i * 5, L * 0.42 + 2 + i * 5, 3);
  const [x, y] = A.at(top, 0);
  if (k.traits.includes('serpent')) {
    const coil = (t: number): [number, number, number] => { const [px, py] = A.at(L * 0.45 + t * (top - L * 0.45), Math.sin(t * 13) * 5.5); return [px, py, 1.7 + t * 0.9]; };
    tube(f, blend(k.metal, HI, 0.25), coil); f.o(blend(k.metal, HI, 0.25), x + 2, y, 6.5, 5); f.d('#ffe040', Math.round(x + 2), Math.round(y - 2), 2, 2); f.d(k.gem, Math.round(x + 8), Math.round(y - 1), 5, 1); f.d(k.gem, Math.round(x + 13), Math.round(y - 2)); f.d(k.gem, Math.round(x + 13), Math.round(y));
  } else if (short) { f.p(k.trim, ...starPts(x, y, 11, 6, 8)); gem(f, k.gem, x, y, 6.5, k.b); A.lay(k.trim, (u, v) => u > L - 4 && u < L + 5 && Math.abs(v) < (L + 5 - u) * 0.4); }
  else if (k.aura === 'leaf') { for (const [dx, dy, r] of [[-7, 3, 7], [6, 6, 7], [2, -6, 9]] as const) emblem(f, 'leaf', r > 8 ? k.trim : k.gem, x + dx, y + dy, r); }
  else if (k.aura === 'star' || k.aura === 'moon') { f.lay(k.trim, (a, b) => Math.hypot(a - x - 2, b - y + 2) < 12 && Math.hypot(a - x - 6, b - y + 6) > 9.5); emblem(f, 'star', k.gem, x + 5, y - 5, 7); }
  else if (k.aura === 'storm') { for (const s of [-1, 1]) A.lay(k.trim, (u, v) => { const z = v * s; return z > 1 && z < 11 && Math.abs(u - top - z * 1.1 + (z > 7 ? (z - 7) * 1.5 : 0)) < 2; }); gem(f, k.gem, ...A.at(top + 6, 0), 7, 1); }
  else { for (const s of [-1, 1]) A.lay(k.trim, (u, v) => { const q = (u - top + 6) / 18; return q > 0 && q < 1 && Math.abs(v * s - 9 * Math.sin(q * 2.6)) < 1.8; }); gem(f, k.gem, ...A.at(top + 4, 0), 7.2, k.b); }
}

function ring(f: Forge, k: RelicLook) {
  const thick = 5 + k.width * 4 + (k.traits.includes('wide') ? 2 : 0), R = 23, cx = 40, cy = 46, plain = k.traits.includes('plain');
  // The far inside of the band shows below the near rim.
  f.lay(blend(k.metal, INK, 0.45), (x, y) => Math.hypot(x - cx, (y - cy + 3) * 1.05) <= R - 1 && Math.hypot(x - cx, (y - cy - 2) * 1.05) > R - thick - 1);
  f.lay(k.metal, (x, y) => { const r = Math.hypot(x - cx, y - cy); return r <= R && r >= R - thick; }, (x, y) => {
    const r = (Math.hypot(x - cx, y - cy) - R + thick / 2) / (thick / 2), a = Math.atan2(y - cy, x - cx);
    return 2.3 - Math.sin(a + 0.8) * 1.2 - r * Math.sin(a + 0.8) * 0.9 - Math.abs(r) * 0.4 + (Math.abs(a + 2.3) < 0.22 ? 1.6 : 0);
  });
  if (k.traits.includes('runes') || k.a === 2) for (let i = 0; i < 12; i++) { const a = 0.35 + i * 0.22; rune(f, AURA_COLORS[k.aura], cx + Math.cos(a) * (R - thick / 2) - 1, cy + Math.sin(a) * (R - thick / 2) - 1, (k.seed >>> i) % 6); }
  if (k.a === 1 && !plain) for (let i = 0; i < 9; i++) { const a = 0.5 + i * 0.27; f.o(k.trim, cx + Math.cos(a) * (R - thick / 2), cy + Math.sin(a) * (R - thick / 2), 1.6); }
  if (plain) return;
  const y = cy - R + 1, r = 7 + k.length * 4;
  if (k.traits.includes('serpent')) for (const s of [-1, 1]) { tube(f, blend(k.metal, k.gem, 0.3), (t) => [cx + s * (17 - t * 9), y + 9 - Math.sin(t * 2.4) * 10, 3.4 - t * 0.4]); f.d('#ffe040', cx + s * 9 - 1, y + 1, 2, 1); }
  else if (k.a === 3) for (const s of [-1, 1]) gem(f, k.gem, cx + s * (r + 5), y + 3.5, 3.6, k.b);
  else f.p(k.trim, cx - r - 3, y + 6, cx - r * 0.7, y - 2, cx + r * 0.7, y - 2, cx + r + 3, y + 6, cx + 5, y + 8, cx - 5, y + 8);
  if (k.traits.includes('skull')) { skull(f, blend(k.metal, HI, 0.45), cx, y - 4, r); f.d(k.gem, Math.round(cx - r * 0.6), Math.round(y - 4), 3, 3); f.d(k.gem, Math.round(cx + r * 0.22), Math.round(y - 4), 3, 3); return; }
  if (k.traits.includes('bone')) for (const s of [-1, 1]) f.l(k.metal, 3, cx + s * 5, y + 3, cx + s * (r + 1), y - 5, cx + s * (r - 2), y - 12);
  gem(f, k.gem, cx, y - r * 0.5, r, k.b);
  for (const s of [-1, 1]) f.l(k.trim, 2.2, cx + s * r * 0.8, y + r * 0.2, cx + s * r * 0.7, y - r * 0.8);
}

function amulet(f: Forge, k: RelicLook, broad: boolean) {
  const cy = broad ? 44 : 51, r = 12 + k.width * 5;
  for (let i = 0; i <= 22; i++) { const t = i / 22, x = 40 + (t * 2 - 1) * 27, y = 8 + Math.sin(t * Math.PI) * (broad ? 21 : cy - r - 8); f.o(k.a % 2 ? k.trim : k.metal, x, y, i % 2 ? 1.5 : 2.1); }
  if (broad) {
    f.lay(k.metal, (x, y) => { const a = Math.hypot((x - 40) / 31, (y - 24) / (27 + k.width * 8)), b = Math.hypot((x - 40) / 20, (y - 18) / 17); return a <= 1 && b >= 1 && y > 20; });
    f.lay(k.trim, (x, y) => { const a = Math.hypot((x - 40) / 31, (y - 24) / (27 + k.width * 8)); return a <= 1 && a > 0.9 && y > 22; });
    for (let i = 0; i < 5; i++) { const a = 0.35 + i * 0.61; gem(f, i === 2 ? k.gem : k.trim, 40 + Math.cos(a) * 25, 23 + Math.sin(a) * (22 + k.width * 5), i === 2 ? 5.5 : 3.2, k.b); }
    return;
  }
  if (k.traits.includes('wings')) for (const s of [-1, 1]) wing(f, '#e8eefa', 40 + s * 8, cy + 2, s, 30);
  const shape = k.a;
  if (shape === 0) f.o(k.metal, 40, cy, r);
  else if (shape === 1) f.p(k.metal, 40, cy - r - 2, 40 + r, cy, 40, cy + r + 4, 40 - r, cy);
  else if (shape === 2) f.p(k.metal, ...starPts(40, cy, r + 4, r * 0.7, 8));
  else f.p(k.metal, 40 - r, cy - r * 0.8, 40 + r, cy - r * 0.8, 40 + r * 0.8, cy + r * 0.4, 40, cy + r + 3, 40 - r * 0.8, cy + r * 0.4);
  f.o(blend(k.metal, INK, 0.45), 40, cy, r * 0.72);
  if (['star', 'moon', 'sun', 'leaf', 'fire'].includes(k.aura) && k.b < 2) emblem(f, k.aura, k.gem, 40, cy, r * 0.66); else gem(f, k.gem, 40, cy, r * 0.58, k.b);
  for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + (shape === 1 ? 0.78 : 0); f.o(k.trim, 40 + Math.cos(a) * r * 0.88, cy + Math.sin(a) * r * 0.88, 1.7); }
}

function crown(f: Forge, k: RelicLook) {
  const slim = k.traits.includes('slim'), y = 50, tall = 14 + k.length * 14, n = 5 + (k.a % 2) * 2;
  f.o(blend(k.metal, INK, 0.5), 40, y - 6, 27, 8);
  if (!slim) {
    const pts = [13, y + 5];
    for (let i = 0; i < n; i++) { const a = 13 + (54 * i) / n, w = 54 / n, h = tall * (0.6 + 0.4 * Math.sin(((i + 0.5) / n) * Math.PI)); pts.push(a, y - 7, a + w / 2, y - 7 - h); }
    f.p(k.metal, ...pts, 67, y - 7, 67, y + 5);
    for (let i = 0; i < n; i++) { const w = 54 / n, h = tall * (0.6 + 0.4 * Math.sin(((i + 0.5) / n) * Math.PI)); gem(f, k.gem, 13 + w * (i + 0.5), y - 7 - h, 2.8); }
  }
  f.lay(k.metal, (x, yy) => { const bow = Math.sqrt(Math.max(0, 1 - ((x - 40) / 28) ** 2)) * 7; return Math.abs(x - 40) <= 28 && yy >= y - 8 + bow && yy <= y + (slim ? 1 : 5) + bow; }, (x) => 3.2 - Math.abs(x - 32) * 0.07);
  for (const [x, r] of [[24, 3], [40, slim ? 6 : 4.6], [56, 3]] as const) gem(f, x === 40 ? k.gem : k.trim, x, y + (slim ? -4 : -1) + Math.sqrt(1 - ((x - 40) / 28) ** 2) * 7, r, k.b);
}

function helm(f: Forge, k: RelicLook) {
  const has = (t: RelicLook['traits'][number]) => k.traits.includes(t), dark = '#150c18', plume = !has('horns') && !has('wings') && !has('dragon') && !has('skull');
  if (plume && k.b < 3) tube(f, k.gem, (t) => [40 - t * 25, 13 - Math.sin(t * 2.4) * 6 + t * 26, 4.5 + Math.sin(t * 3) * 2]);
  if (has('horns')) for (const s of [-1, 1]) tube(f, '#e6d6ae', (t) => [40 + s * (17 + Math.sin(t * 2) * 15), 33 - t * 27, 5.5 - t * 4.6]);
  if (has('wings')) for (const s of [-1, 1]) wing(f, '#e8eefa', 40 + s * 18, 37, s, 33);
  if (has('dragon')) for (const s of [-1, 1]) f.p(k.gem, 40 + s * 17, 34, 40 + s * 22, 8, 40 + s * 30, 3, 40 + s * 38, 12, 40 + s * 32, 14, 40 + s * 35, 22, 40 + s * 28, 22, 40 + s * 28, 30, 40 + s * 20, 36);
  if (has('skull')) { skull(f, k.metal, 40, 36, 24); for (const s of [-1, 1]) f.d(k.gem, 40 + s * 10 - 1, 38, 3, 3); f.p(k.trim, 17, 26, 22, 14, 40, 7, 58, 14, 63, 26, 40, 20); gem(f, k.gem, 40, 15, 4.5, k.b); return; }
  f.p(k.metal, 19, 40, 21, 24, 29, 14, 40, k.a === 2 ? 5 : 11, 51, 14, 59, 24, 61, 40, 59, 62, 50, 70, 46, 56, 34, 56, 30, 70, 21, 62);
  f.p(dark, 25, 40, 37, 43, 37, 47, 26, 46); f.p(dark, 55, 40, 43, 43, 43, 47, 54, 46);
  f.p(dark, 35, 53, 45, 53, 48, 72, 32, 72);
  if (k.aura === 'fire' || k.aura === 'shadow' || k.aura === 'venom') { f.d(k.gem, 30, 42, 3, 2); f.d(k.gem, 48, 42, 3, 2); }
  f.p(k.trim, 18, 38, 40, 41, 62, 38, 62, 33, 40, 35, 18, 33); f.p(k.trim, 37.5, 36, 42.5, 36, 42, 55, 40, 58, 38, 55);
  if (k.a % 2) f.l(k.trim, 3, 40, 12, 40, 34);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) f.d(HI, 40 + s * (17 - i * 0.5) - 1, 46 + i * 5);
  if (has('dragon')) {
    // The beast looks out over the brow.
    for (const s of [-1, 1]) f.p(k.trim, 40 + s * 4, 10, 40 + s * 13, 1, 40 + s * 10, 12);
    f.p(k.trim, 31, 9, 40, 5, 49, 9, 47, 18, 44, 27, 40, 30, 36, 27, 33, 18); for (const s of [-1, 1]) { f.d(INK, 40 + s * 5 - 2, 13, 4, 3); f.d(k.gem, 40 + s * 5 - 1, 14, 2, 1); f.d(INK, 40 + s * 2 - 1, 25); }
    return;
  }
  gem(f, k.gem, 40, 29, 4 + k.width * 1.5, k.b);
}

function cloak(f: Forge, k: RelicLook, robe: boolean) {
  const flare = 23 + k.width * 9, seed = k.a * 1.7, fold = (x: number, y: number) => 2.1 + Math.sin((x - 40) * (0.52 + k.b * 0.09) / (0.6 + y / 90) + seed) * 1.25 - (x - 40) * 0.025;
  const wave = (x: number) => 72 + Math.sin(x * 0.42 + seed) * 2;
  const body = (inset: number) => (x: number, y: number) => { const t = (y - 22) / 50; return t >= 0 && y <= wave(x) - inset && Math.abs(x - 40 - Math.sin(t * 2.2) * (k.aura === 'wind' ? 6 : 0)) <= 13 + (flare - 13) * t ** 0.75 - inset; };
  if (robe) for (const s of [-1, 1]) { f.p(k.metal, 40 + s * 10, 22, 40 + s * 17, 25, 40 + s * 34, 50, 40 + s * 27, 59, 40 + s * 12, 40); f.p(k.trim, 40 + s * 35, 49, 40 + s * 26, 60, 40 + s * 23, 57, 40 + s * 32, 46); }
  f.lay(k.trim, body(0), fold); f.lay(k.metal, body(3), fold);
  if (robe) { f.p(k.trim, 37, 28, 43, 28, 44, 69, 36, 69); f.p(k.grip, 25, 43, 55, 43, 56, 48, 24, 48); f.o(k.trim, 40, 45.5, 4.5); gem(f, k.gem, 40, 45.5, 2.8, k.b); }
  else {
    // The front falls open over the lining.
    f.lay(blend(k.grip, INK, 0.35), (x, y) => y > 30 && y < wave(x) - 3 && Math.abs(x - 40) < (y - 30) * 0.24, (x) => 1.6 + Math.sin(x * 0.9));
    const bits: [number, number][] = [[24, 50], [56, 50], [21, 63], [59, 63], [30, 40], [50, 40]];
    if (k.aura === 'star' || k.aura === 'moon' || k.aura === 'leaf' || k.b > 1) for (const [x, y] of bits) if (k.b % 2 || Math.abs(x - 40) > 12) emblem(f, k.aura, k.gem, x, y, 3.3);
  }
  f.p(k.metal, 24, 30, 26, 13, 33, 6, 40, 3, 47, 6, 54, 13, 56, 30, 47, 34, 40, 36, 33, 34);
  f.lay('#120a18', (x, y) => Math.hypot((x - 40) / 9.5, (y - 20) / 11.5) <= 1, () => 0);
  if (['shadow', 'fire', 'venom', 'spirit'].includes(k.aura)) { f.d(k.gem, 35, 19, 3, 2); f.d(k.gem, 42, 19, 3, 2); }
  f.o(k.trim, 40, 33, 5); gem(f, k.gem, 40, 33, 3.3, k.b);
}

function shield(f: Forge, k: RelicLook) {
  const grow = 26 + k.width * 5, shape = k.a;
  const inside = (x: number, y: number, r: number) => { const a = (x - 40) / r, b = (y - 40) / r; return shape === 0 ? Math.hypot(a, b) <= 1 : shape === 1 ? Math.abs(a) <= 0.9 * (b < 0.05 ? 1 : Math.sqrt(Math.max(0, 1 - ((b - 0.05) / 1.1) ** 2))) && b > -0.95 - Math.abs(a) * 0.1 : shape === 2 ? Math.hypot(a * (b > 0 ? 1.3 + b * 0.6 : 1.3), b * (b > 0 ? 0.84 : 1.05)) <= 1 : Math.hypot(a * 1.3, b * 0.92) <= 1; };
  f.lay(k.trim, (x, y) => inside(x, y, grow)); f.lay(k.metal, (x, y) => inside(x, y, grow - 4.5));
  const second = blend(k.metal, k.gem, 0.55);
  if (k.b % 2) f.lay(second, (x, y) => inside(x, y, grow - 5.5) && (x - 40) * (y - 40) > 0); else f.lay(second, (x, y) => inside(x, y, grow - 5.5) && Math.abs(x - 40) < 5);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU + 0.3; let r = grow; while (!inside(40 + Math.cos(a) * r, 40 + Math.sin(a) * r, grow - 2) && r > 5) r -= 0.5; f.d(HI, Math.round(40 + Math.cos(a) * r), Math.round(40 + Math.sin(a) * r)); }
  f.o(k.trim, 40, 39, 12.5); f.o(blend(k.metal, INK, 0.45), 40, 39, 10.5); emblem(f, k.aura, k.gem, 40, 39, 9);
}

function plate(f: Forge, k: RelicLook) {
  f.p(blend(k.metal, INK, 0.35), 25, 56, 55, 56, 60, 73, 50, 70, 40, 75, 30, 70, 20, 73);
  f.p(k.metal, 24, 18, 33, 13, 36, 20, 44, 20, 47, 13, 56, 18, 58, 36, 53, 58, 40, 62, 27, 58, 22, 36);
  f.l(blend(k.metal, INK, 0.55), 1.6, 40, 24, 40, 58); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) f.t(blend(k.metal, INK, 0.5), 40 + s * 3, 47 + i * 4, 40 + s * 13, 44 + i * 4);
  f.p(k.trim, 25, 55, 55, 55, 54, 60, 26, 60);
  for (const s of [-1, 1]) { f.o(k.metal, 40 + s * 21, 22, 11, 9.5); f.o(k.trim, 40 + s * 24, 27, 9, 4); if (k.traits.includes('dragon') || k.a > 1) for (let i = 0; i < 3; i++) f.p(k.trim, 40 + s * (15 + i * 5), 14 + i * 2, 40 + s * (19 + i * 6), 5 + i * 5, 40 + s * (20 + i * 5), 16 + i * 2); }
  emblem(f, k.aura, k.gem, 40, 35, 9.5);
}

function worn(f: Forge, k: RelicLook, kind: 'belt' | 'bracers' | 'gauntlets' | 'boots') {
  if (kind === 'belt') {
    f.lay(blend(k.grip, INK, 0.4), (x, y) => { const r = Math.hypot((x - 40) / 32, (y - 33) / 13); return r <= 1 && r > 0.72 && y < 33; });
    f.lay(k.grip, (x, y) => { const c = Math.sqrt(Math.max(0, 1 - ((x - 40) / 32) ** 2)) * 13 + 33; return Math.abs(x - 40) < 32 && Math.abs(y - c) < 6; }, (x) => 2.8 - Math.abs(x - 34) * 0.05);
    for (const x of [16, 24, 56, 64]) gem(f, x % 16 ? k.gem : k.trim, x, 33 + Math.sqrt(1 - ((x - 40) / 32) ** 2) * 13, 3.2, k.b);
    f.p(k.metal, ...starPts(40, 46, 16, 12, 8)); f.o(k.trim, 40, 46, 9.5); emblem(f, k.aura, k.gem, 40, 46, 7); return;
  }
  for (const s of [-1, 1]) {
    const x = 40 + s * 17, lift = s * 3;
    if (kind === 'bracers') {
      f.p(k.metal, x - 12, 14 + lift, x + 12, 14 + lift, x + 9, 64 + lift, x - 9, 64 + lift);
      f.o('#1a0f1c', x, 14 + lift, 11, 3.5); for (const y of [20, 56]) f.p(k.trim, x - 12, y + lift, x + 12, y + lift, x + 11, y + 5 + lift, x - 11, y + 5 + lift);
      if (k.b % 2) for (let i = 0; i < 3; i++) f.t(blend(k.metal, INK, 0.5), x - 8, 30 + i * 9 + lift, x + 8, 34 + i * 9 + lift);
      emblem(f, k.aura, k.gem, x, 39 + lift, 7);
    } else if (kind === 'gauntlets') {
      for (let i = 0; i < 4; i++) f.l(k.metal, 4.6, x - 7 + i * 4.8, 36 + lift, x - 8 + i * 5.2, 13 + Math.abs(i - 1.6) * 3 + lift);
      f.l(k.metal, 5, x - s * 8, 44 + lift, x - s * 14, 32 + lift); f.p(k.metal, x - 10, 33 + lift, x + 10, 33 + lift, x + 8, 50 + lift, x - 8, 50 + lift);
      for (let i = 0; i < 4; i++) f.o(k.trim, x - 7 + i * 4.8, 34 + lift, 2.1); f.p(k.trim, x - 8, 49 + lift, x + 8, 49 + lift, x + 13, 69 + lift, x - 13, 69 + lift); gem(f, k.gem, x, 43 + lift, 4, k.b);
    } else {
      f.p(k.metal, x - 8, 14 + lift, x + 9, 14 + lift, x + 8, 48 + lift, x + 15, 56 + lift, x + 16, 64 + lift, x - 8, 64 + lift); f.p(k.grip, x - 9, 62 + lift, x + 17, 62 + lift, x + 17, 67 + lift, x - 9, 67 + lift);
      f.p(k.trim, x - 10, 12 + lift, x + 11, 12 + lift, x + 10, 20 + lift, x - 9, 20 + lift); for (const y of [30, 42]) f.l(k.trim, 3, x - 8, y + lift, x + 8, y + lift); gem(f, k.gem, x, 30 + lift, 3.4, k.b);
    }
  }
}

function orb(f: Forge, k: RelicLook) {
  const r = 22 + k.width * 4, cy = 34;
  // The crystal takes the gem's colour under a dark skin; its light is drawn by the animation.
  const legs = k.a;
  f.p(k.metal, 24, 74, 28, 66, 52, 66, 56, 74); f.p(k.trim, 27, 62, 53, 62, 55, 67, 25, 67);
  f.lay(blend(k.gem, '#140a2c', 0.5), (x, y) => Math.hypot(x - 40, y - cy) <= r, (x, y) => {
    const a = (x - 40) / r, b = (y - cy) / r, d = Math.hypot(a, b);
    // Dark glass: light pools at the lower right, one window of glare at the upper left.
    return Math.hypot(a + 0.45, b + 0.5) < 0.2 ? 4 : 0.5 + Math.max(0, a * 0.6 + b * 0.7) * d * 2.6 - (d > 0.93 ? 0.5 : 0);
  });
  for (const s of legs % 2 ? [-1, 0, 1] : [-1, 1]) f.p(k.metal, 40 + s * 17 - 4, 64, 40 + s * 17 + 4, 64, 40 + s * 19 + 2, 50, 40 + s * 21, s ? 42 : 48, 40 + s * 18 - 2, 51);
  if (legs > 1) for (const s of [-1, 1]) f.o(k.trim, 40 + s * 21, 43, 2.7);
  gem(f, k.gem, 40, 70, 3, k.b); if (k.traits.includes('runes')) for (let i = 0; i < 5; i++) rune(f, HI, 28 + i * 5, 63, i);
}

function lore(f: Forge, k: RelicLook, kind: 'book' | 'tablets' | 'mirror') {
  if (kind === 'book') {
    f.p('#e6d6ae', 20, 12, 64, 12, 66, 70, 22, 72); for (let i = 0; i < 4; i++) f.t('#a08858', 62 + (i % 2), 16, 64 + (i % 2), 69);
    f.p(k.metal, 14, 10, 58, 10, 61, 70, 17, 72); f.p(blend(k.metal, INK, 0.3), 14, 10, 22, 10, 25, 71.5, 17, 72);
    for (const y of [16, 64]) f.l(k.trim, 3, 16, y, 60, y); for (const y of [28, 52]) f.p(k.trim, 52, y - 3, 68, y - 3, 68, y + 3, 52, y + 3);
    f.o(k.trim, 40, 40, 14); f.o('#160c18', 40, 40, 11.5); emblem(f, k.aura, k.gem, 40, 40, 9); return;
  }
  if (kind === 'tablets') for (const [x, y] of [[28, 38], [52, 44]] as const) {
    f.p(k.metal, x - 14, y + 27, x - 14, y - 18, x - 8, y - 27, x + 7, y - 28, x + 14, y - 18, x + 13, y + 28);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 4; c++) rune(f, blend(AURA_COLORS[k.aura], HI, 0.15), x - 10 + c * 5, y - 18 + r * 5, (k.seed >>> ((r * 4 + c) % 27)) % 6);
    f.l(INK, 1.4, x + 6, y - 28, x + 3, y - 20, x + 8, y - 14);
  } else {
    f.p('#d8d4e0', 34, 48, 46, 48, 45, 66, 35, 66); f.p('#d8d4e0', 24, 75, 29, 65, 51, 65, 56, 75); tube(f, k.gem, (t) => [40 + Math.sin(t * 11) * 6, 49 + t * 17, 1.6]);
    f.p(k.metal, 9, 32, 71, 32, 60, 48, 46, 54, 34, 54, 20, 48); f.o(k.metal, 40, 30, 33, 13); f.o(blend(k.gem, '#10284c', 0.5), 40, 30, 28, 9.5);
    for (let i = 0; i < 7; i++) emblem(f, 'star', k.trim, 17 + i * 7.7, 44 + Math.sin((i / 6) * Math.PI) * 3, 2.6);
  }
}

const DRAW: Record<Model, (f: Forge, k: RelicLook) => void> = {
  sword: (f, k) => sword(f, k, 'sword'), broken: (f, k) => sword(f, k, 'broken'), dagger: (f, k) => sword(f, k, 'dagger'), scimitar: (f, k) => sword(f, k, 'scimitar'),
  axe: (f, k) => hafted(f, k, 'axe'), hammer: (f, k) => hafted(f, k, 'hammer'), mace: (f, k) => hafted(f, k, 'mace'), spear: (f, k) => hafted(f, k, 'spear'), trident: (f, k) => hafted(f, k, 'trident'),
  flail, bow, sickle, horn, staff: (f, k) => staff(f, k, false), sceptre: (f, k) => staff(f, k, true), ring, amulet: (f, k) => amulet(f, k, false), collar: (f, k) => amulet(f, k, true),
  crown, helm, cloak: (f, k) => cloak(f, k, false), robe: (f, k) => cloak(f, k, true), belt: (f, k) => worn(f, k, 'belt'), shield, plate,
  bracers: (f, k) => worn(f, k, 'bracers'), gauntlets: (f, k) => worn(f, k, 'gauntlets'), boots: (f, k) => worn(f, k, 'boots'),
  orb, book: (f, k) => lore(f, k, 'book'), tablets: (f, k) => lore(f, k, 'tablets'), mirror: (f, k) => lore(f, k, 'mirror'),
};

export function relic(k: RelicLook): Forge {
  const f = forge(RELIC_SIZE);
  DRAW[k.model](f, k);
  f.outline();
  return f;
}
