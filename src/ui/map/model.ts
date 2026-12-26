import { hash2, vnoise } from './sprites';

/**
 * A very small modeller for the places on the map: solids lit from the upper left, seen from the south and a little
 * above like the land itself, with cast shadows, cut to a few dithered tones. Pure pixels, no DOM.
 * x runs right, y up, z towards the viewer; ten units are one hex radius of the sprite.
 */
export type V = readonly [number, number, number];
/** Tones from dark to light. */
export type Tones = readonly (readonly [number, number, number])[];
/** What a surface is made of at a point: tones, a push lighter or darker, and a fixed light for things that glow. */
export interface Look { tones: Tones; push?: number; glow?: number }
export type Stuff = (x: number, y: number, z: number, n: V) => Look;
export type Ground = (x: number, z: number) => Look | null;

export const tones = (s: string): Tones => s.split(' ').map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) as unknown as [number, number, number]);

const TILT = 35 * Math.PI / 180, S = Math.sin(TILT), C = Math.cos(TILT);
const unit = (v: V): V => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const SUN = unit([-.62, .74, .42]), LOOK: V = [0, -S, -C];
/** Height on the screen (up) of a point, in units. */
export const rise = (y: number, z: number) => y * C - z * S;

interface Hit { t: number; n: V }
interface Solid { hit(o: V, d: V): Hit | null; stuff: Stuff; box: [number, number, number, number]; soft?: boolean }
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export class Model {
  private solids: Solid[] = [];
  ground: Ground | null = null;
  /** Things in the air leave no shadow here. */
  shadow = true;

  private add(stuff: Stuff, points: V[], r: number, hit: Solid['hit']) {
    const xs = points.map(p => p[0]), ys = points.map(p => rise(p[1], p[2]));
    this.solids.push({ stuff, hit, box: [Math.min(...xs) - r, Math.max(...xs) + r, Math.min(...ys) - r, Math.max(...ys) + r] });
  }

  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, stuff: Stuff) {
    this.add(stuff, [[x, y, z]], Math.max(rx, ry, rz), (o, d) => {
      const ox = (o[0] - x) / rx, oy = (o[1] - y) / ry, oz = (o[2] - z) / rz, dx = d[0] / rx, dy = d[1] / ry, dz = d[2] / rz;
      const a = dx * dx + dy * dy + dz * dz, b = ox * dx + oy * dy + oz * dz, h = b * b - a * (ox * ox + oy * oy + oz * oz - 1);
      if (h < 0) return null;
      const t = (-b - Math.sqrt(h)) / a;
      return { t, n: unit([(ox + dx * t) / rx, (oy + dy * t) / ry, (oz + dz * t) / rz]) };
    });
  }

  /** A limb: two round ends and everything between them. */
  tube(a: V, b: V, ra: number, rb: number, stuff: Stuff) {
    const ba: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], m0 = dot(ba, ba), rr = ra - rb, d2 = m0 - rr * rr;
    this.add(stuff, [a, b], Math.max(ra, rb), (o, d) => {
      const oa: V = [o[0] - a[0], o[1] - a[1], o[2] - a[2]], ob: V = [o[0] - b[0], o[1] - b[1], o[2] - b[2]];
      const m1 = dot(ba, oa), m2 = dot(ba, d), m3 = dot(d, oa), m5 = dot(oa, oa), m6 = dot(ob, d), m7 = dot(ob, ob);
      if (d2 > 0) {
        const k2 = d2 - m2 * m2, k1 = d2 * m3 - m1 * m2 + m2 * rr * ra, k0 = d2 * m5 - m1 * m1 + m1 * rr * ra * 2 - m0 * ra * ra, h = k1 * k1 - k0 * k2;
        if (h >= 0 && Math.abs(k2) > 1e-9) {
          const t = (-Math.sqrt(h) - k1) / k2, y = m1 - ra * rr + t * m2;
          if (y > 0 && y < d2) return { t, n: unit([d2 * (oa[0] + t * d[0]) - ba[0] * y, d2 * (oa[1] + t * d[1]) - ba[1] * y, d2 * (oa[2] + t * d[2]) - ba[2] * y]) };
        }
      }
      const h1 = m3 * m3 - m5 + ra * ra, h2 = m6 * m6 - m7 + rb * rb;
      const t1 = h1 > 0 ? -m3 - Math.sqrt(h1) : Infinity, t2 = h2 > 0 ? -m6 - Math.sqrt(h2) : Infinity;
      if (t1 === Infinity && t2 === Infinity) return null;
      const [t, q] = t1 < t2 ? [t1, oa] : [t2, ob];
      return { t, n: unit([q[0] + t * d[0], q[1] + t * d[1], q[2] + t * d[2]]) };
    });
  }
  /** A limb through several points. */
  limb(points: V[], r0: number, r1: number, stuff: Stuff) {
    const n = points.length - 1, at = (i: number) => r0 + (r1 - r0) * i / n;
    for (let i = 0; i < n; i++) this.tube(points[i]!, points[i + 1]!, at(i), at(i + 1), stuff);
  }

  /** A round upright: tower, column, chimney, or a roof when `r1` is 0. */
  post(x: number, y: number, z: number, h: number, r0: number, r1: number, stuff: Stuff) {
    const k = (r1 - r0) / h, r = Math.max(r0, r1);
    this.add(stuff, [[x, y, z], [x, y + h, z]], r, (o, d) => {
      const ox = o[0] - x, oy = o[1] - y, oz = o[2] - z;
      let best: Hit | null = null;
      const q = r0 + k * oy, a = d[0] * d[0] + d[2] * d[2] - k * k * d[1] * d[1], b = ox * d[0] + oz * d[2] - q * k * d[1], c = ox * ox + oz * oz - q * q, w = b * b - a * c;
      if (w >= 0 && Math.abs(a) > 1e-9) for (const s of [-1, 1]) {
        const t = (-b + s * Math.sqrt(w)) / a, yy = oy + d[1] * t;
        if (yy < 0 || yy > h || q + k * d[1] * t < 0 || best && best.t <= t) continue;
        const nx = ox + d[0] * t, nz = oz + d[2] * t, n = unit([nx, -k * Math.hypot(nx, nz), nz]);
        if (dot(n, d) < 0) best = { t, n };
      }
      if (r1 > 0 && d[1] < 0) { const t = (h - oy) / d[1]; if ((ox + d[0] * t) ** 2 + (oz + d[2] * t) ** 2 <= r1 * r1 && (!best || t < best.t)) best = { t, n: [0, 1, 0] }; }
      return best;
    });
  }

  /** Any solid with flat sides: planes in its own space, then rolled (about z), turned (about y) and set down at x, y, z. */
  private hull(x: number, y: number, z: number, planes: [V, number][], reach: V[], yaw: number, roll: number, stuff: Stuff) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cr = Math.cos(roll), sr = Math.sin(roll);
    const turn = (v: V): V => { const a = v[0] * cr - v[1] * sr, b = v[0] * sr + v[1] * cr; return [a * cy + v[2] * sy, b, -a * sy + v[2] * cy]; };
    const sides = planes.map(([n, k]) => { const m = unit(turn(n)), l = Math.hypot(n[0], n[1], n[2]); return [m, k / l + m[0] * x + m[1] * y + m[2] * z] as const; });
    this.add(stuff, reach.map(v => { const p = turn(v); return [p[0] + x, p[1] + y, p[2] + z]; }), 0, (o, d) => {
      let near = -Infinity, far = Infinity, n: V = [0, 1, 0];
      for (const [m, k] of sides) {
        const a = dot(m, d), b = k - dot(m, o);
        if (Math.abs(a) < 1e-9) { if (b < 0) return null; continue; }
        const t = b / a;
        if (a < 0) { if (t > near) { near = t; n = m; } } else if (t < far) far = t;
      }
      return near <= far ? { t: near, n } : null;
    });
  }
  /** x, z are its middle and y its foot. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, stuff: Stuff, yaw = 0, roll = 0) {
    const a = w / 2, b = d / 2;
    this.hull(x, y, z, [[[1, 0, 0], a], [[-1, 0, 0], a], [[0, 1, 0], h], [[0, -1, 0], 0], [[0, 0, 1], b], [[0, 0, -1], b]],
      [[-a, 0, -b], [a, 0, -b], [-a, h, -b], [a, h, -b], [-a, 0, b], [a, 0, b], [-a, h, b], [a, h, b]], yaw, roll, stuff);
  }
  /** A roof with its ridge along x; `hip` pulls the ridge ends in. */
  roof(x: number, y: number, z: number, w: number, h: number, d: number, stuff: Stuff, hip = 0, yaw = 0) {
    const a = w / 2, b = d / 2;
    this.hull(x, y, z, [[[0, b, h], b * h], [[0, b, -h], b * h], [[0, -1, 0], 0], [[h, hip, 0], a * h], [[-h, hip, 0], a * h]],
      [[-a, 0, -b], [a, 0, -b], [-a, 0, b], [a, 0, b], [-a, h, 0], [a, h, 0]], yaw, 0, stuff);
  }

  /** Ground that rises: hills and crags as a height for every x, z. */
  land(height: (x: number, z: number) => number, [x0, x1, z0, z1]: readonly [number, number, number, number], top: number, stuff: Stuff) {
    // Heights are read off a fine grid: every ray asks for dozens of them.
    const grid = .2, w = Math.ceil((x1 - x0) / grid) + 2, map = new Float32Array(w * (Math.ceil((z1 - z0) / grid) + 2));
    for (let k = 0; k < map.length; k++) map[k] = height(x0 + k % w * grid, z0 + Math.floor(k / w) * grid);
    const f = (x: number, z: number) => {
      if (x < x0 || x > x1 || z < z0 || z > z1) return 0;
      const a = (x - x0) / grid, b = (z - z0) / grid, i = Math.floor(a), j = Math.floor(b), k = j * w + i, s = a - i, t = b - j;
      return (map[k]! * (1 - s) + map[k + 1]! * s) * (1 - t) + (map[k + w]! * (1 - s) + map[k + w + 1]! * s) * t;
    };
    this.add(stuff, [[x0, 0, z0], [x1, 0, z1], [x0, top, z0], [x1, top, z1]], 0, (o, d) => {
      if (Math.abs(d[1]) < 1e-6) return null;
      let t = (top - o[1]) / d[1], end = -o[1] / d[1];
      if (d[1] > 0) { [t, end] = [0, t]; }
      t = Math.max(t, d === LOOK ? -Infinity : 0);
      const step = d === LOOK ? .22 : .5;
      let was = t;
      for (; t < end + step; was = t, t += step) {
        const h = f(o[0] + d[0] * t, o[2] + d[2] * t);
        if (h > .05 && o[1] + d[1] * t < h) {
          let a = was, b = t;
          for (let i = 0; i < 5; i++) { const m = (a + b) / 2; if (o[1] + d[1] * m < f(o[0] + d[0] * m, o[2] + d[2] * m)) b = m; else a = m; }
          const x = o[0] + d[0] * b, z = o[2] + d[2] * b, e = .16;
          return { t: b, n: unit([f(x - e, z) - f(x + e, z), 2 * e, f(x, z - e) - f(x, z + e)]) };
        }
      }
      return null;
    });
  }

  /** Paint into RGBA pixels. `ox`, `oy` is where the origin falls, `u` pixels are one unit. */
  paint(w: number, h: number, ox: number, oy: number, u: number): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(w * h * 4), depth = new Float32Array(w * h).fill(1e9), look: (Look | null)[] = new Array(w * h).fill(null), light = new Float32Array(w * h);
    const { solids } = this;
    const shade = (p: V, n: V, reach = 1e9): boolean => {
      const o: V = [p[0] + n[0] * .08 + SUN[0] * .05, p[1] + n[1] * .08 + SUN[1] * .05, p[2] + n[2] * .08 + SUN[2] * .05];
      for (const s of solids) { const hit = s.hit(o, SUN); if (hit && hit.t > .02 && hit.t < reach) return true; }
      return false;
    };
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const a = (i + .5 - ox) / u, b = (oy - j - .5) / u, o: V = [a, b * C + S * 40, -b * S + C * 40];
      let best: Hit | null = null, solid: Solid | undefined;
      for (const s of solids) {
        if (a < s.box[0] || a > s.box[1] || b < s.box[2] || b > s.box[3]) continue;
        const hit = s.hit(o, LOOK);
        if (hit && (!best || hit.t < best.t)) { best = hit; solid = s; }
      }
      const p = j * w + i, gz = -b / S, floor = o[1] / S;
      if (best && best.t <= floor + .05) {
        const at: V = [a, o[1] + LOOK[1] * best.t, o[2] + LOOK[2] * best.t], n = best.n, l = Math.max(0, dot(n, SUN));
        depth[p] = best.t;
        look[p] = solid!.stuff(at[0], at[1], at[2], n);
        light[p] = .2 + .12 * n[1] + .68 * (l > 0 && !shade(at, n) ? l : l * .15);
      } else {
        const g = this.ground?.(a, gz) ?? null, dark = this.shadow && shade([a, 0, gz], [0, 1, 0], g ? 1e9 : 9);
        if (g) { look[p] = g; light[p] = dark ? .3 : .66; depth[p] = floor; }
        else if (dark) { out[p * 4] = 16; out[p * 4 + 1] = 20; out[p * 4 + 2] = 30; out[p * 4 + 3] = 96; }
      }
    }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const p = j * w + i, m = look[p];
      if (!m) continue;
      const d = depth[p]!, near = (q: number, inside: boolean) => inside ? depth[q]! : 1e9;
      const around = [near(p - 1, i > 0), near(p + 1, i < w - 1), near(p - w, j > 0), near(p + w, j < h - 1)];
      let v = m.glow ?? light[p]! + (m.push ?? 0);
      const solid = d < 1e8 && !(this.ground && Math.abs(d - ((oy - j - .5) / u * C + S * 40) / S) < .01);
      let edge = 0;
      if (m.glow === undefined && solid) {
        // A dark rim against the world, a softer one where something nearer stands before it.
        if (around.some(q => q > 1e8)) edge = .62;
        else if (around.some(q => d - q > 1.1)) v -= .16;
        else if (around.some(q => q - d > 1.6)) v += .05;
      }
      const t = m.tones, k = Math.max(0, Math.min(t.length - 1, Math.floor(v * t.length + (BAYER[(j & 3) * 4 + (i & 3)]! / 16 - .47) * .8))), c = t[k]!, o = p * 4;
      out[o] = c[0] + (22 - c[0]) * edge; out[o + 1] = c[1] + (17 - c[1]) * edge; out[o + 2] = c[2] + (28 - c[2]) * edge; out[o + 3] = 255;
    }
    return out;
  }
}

// ----------------------------------------------------------------- what things are made of

export const ROCK = tones('#2b2a3f #41405a #5f5b70 #8b8184 #b9a897 #e2cfaa #f8ecc9');
export const ASH = tones('#150f19 #251823 #3c232c #5c3232 #854839 #b06a48 #d99561');
export const SNOW = tones('#5d79ad #86a5cf #b7d0e6 #e6f1f5 #fffdf0');
export const TURF = tones('#2e4028 #41592e #587636 #769340 #97ae4e #bcc966 #dfe08c');
export const STONE = tones('#2d2c3a #48465a #6b6672 #918a87 #b8ac9b #d8cab0 #f2e8cf');
export const MARBLE = tones('#4a4c6b #6f7292 #9a9cb3 #c3c1c8 #e2dccf #f7efd9 #fffdf2');
export const WOOD = tones('#22140f #3a2216 #573520 #774c2b #9a6a3b #be8d52 #dfb679');
export const BARK = tones('#1c1512 #33241a #4d3824 #6b5033 #8d6e46 #b0905f #d3b683');
export const THATCH = tones('#3d2a17 #61431f #8a6229 #b08537 #d0a748 #e8c866 #f9e695');
export const LEAF = tones('#152a20 #1f4029 #2f5a30 #477a37 #6b9a3f #9abb4e #cddc72');
export const GLOOM = tones('#0b1717 #122524 #1b3831 #28503f #3b6a4b #588659 #82a56f');
export const PLASTER = tones('#5c4436 #8a6a4c #b28f64 #d3b27e #ead09a #f7e6ba #fff7dc');
export const WATER = tones('#16385a #1b466c #22587e #2c6e90 #3d8b9f #5dabab #8fcdb9');
export const DARK = tones('#07060c #0d0a14 #15111d #1e1926');
export const FIRE = tones('#6a1407 #b0300c #e9641a #ffa336 #ffe27a #fff8cf');
export const EARTH = tones('#33261b #503c26 #725735 #957549 #b8965f #d8b97f #efd9a6');

/** Plain stuff with a little grain. */
export const plain = (t: Tones, grain = .12, size = 1.6): Stuff => (x, y, z) => ({ tones: t, push: (vnoise(x * size + z, y * size - z * .6, 311) - .5) * grain * 2 });
/** Dressed stone: courses, joints, and blocks of slightly different colour. */
export const masonry = (t: Tones, size = .9, wear = .1): Stuff => (x, y, z, n) => {
  if (n[1] > .8) return { tones: t, push: (vnoise(x * 2, z * 2, 312) - .5) * .2 };
  const row = Math.floor(y / size), run = (Math.abs(n[0]) > Math.abs(n[2]) ? z : x) / (size * 1.7) + (row & 1) * .5, block = Math.floor(run);
  const joint = y / size - row < .16 || run - block < .1;
  return { tones: t, push: joint ? -.17 : (hash2(block, row, 313) - .5) * .13 + (vnoise(x * 1.3 + z, y * 1.3, 314) - .5) * wear * 2 };
};
/** Boards, upright or lying. */
export const boards = (t: Tones, size = .7, lying = false): Stuff => (x, y, z, n) => {
  const run = (lying ? y : Math.abs(n[0]) > Math.abs(n[2]) ? z : x) / size, k = Math.floor(run);
  return { tones: t, push: run - k < .2 ? -.18 : (hash2(k, 3, 315) - .5) * .16 + (vnoise(x * (lying ? .6 : 3), y * (lying ? 3 : .6), 316) - .5) * .12 };
};
export const straw = (t: Tones): Stuff => (x, y, z) => ({ tones: t, push: (vnoise(x * 3.4, (y - z) * .5, 317) - .5) * .34 + (y * 1.1 % 1 < .16 ? -.09 : 0) });
export const leaves = (t: Tones): Stuff => (x, y, z) => ({ tones: t, push: (hash2(Math.floor(x * 2.4), Math.floor((y - z * .7) * 2.4), 318) - .5) * .3 + (vnoise(x * 1.5, y * 1.5 - z, 319) - .5) * .3 });
export const bark = (t: Tones): Stuff => (x, y, z) => ({ tones: t, push: (vnoise(x * 3.2 + Math.sin(y * .8) * .5, y * .7 + z, 320) - .5) * .5 });
export const turf = (t: Tones = TURF): Stuff => (x, _y, z, n) => ({ tones: t, push: (vnoise(x * .7, z * .7, 321) - .5) * .22 + (hash2(Math.floor(x * 4), Math.floor(z * 5), 322) < .08 ? .14 : 0) + (n[1] < .5 ? -.1 : 0) });
/** Bare rock with strata; snow above `line` and ledges that catch it. */
export const crag = (t: Tones = ROCK, line = 1e9): Stuff => (x, y, z, n) => y + (vnoise(x * .8, z * .8, 323) - .5) * 3 > line && n[1] > .3
  ? { tones: SNOW, push: .16 } : { tones: t, push: (vnoise(x * 1.7, y * .8 - z * .5, 324) - .5) * .3 - (y < 1 ? .06 : 0) };

/** Peaks as on the painted mountains: spurs run down from each summit like the ribs of an umbrella. */
export interface Peak { x: number; z: number; h: number; r: number; seed?: number }
export const peaks = (list: Peak[], rough = 1) => (x: number, z: number): number => {
  let e = 0;
  for (const m of list) {
    const dx = x - m.x, dz = (z - m.z) * 1.15, d = Math.hypot(dx, dz) / m.r, s = m.seed ?? m.x * 1.7 + m.h;
    if (d > 1.3) continue;
    const a = Math.atan2(dz, dx), rib = Math.abs(Math.sin(a * 2.5 + s + d * 1.5)) * .34 + Math.abs(Math.sin(a * 6 - s + d * 5)) * .12;
    e = Math.max(e, m.h * (1 - d * (.78 + rib)));
  }
  return e > 0 ? e + (vnoise(x * 1.1, z * 1.1, 325) - .5) * rough * Math.min(1, e) : 0;
};
/** Smooth rounded hills. */
export const hills = (list: Peak[]) => (x: number, z: number): number => {
  let e = 0;
  for (const m of list) { const q = 1 - ((x - m.x) ** 2 + ((z - m.z) * 1.2) ** 2) / (m.r * m.r); if (q > 0) e = Math.max(e, m.h * Math.min(1, q ** .8 * 1.04)); }
  return e;
};
/** An uneven oval on the ground: below 1 inside. */
export const patch = (x: number, z: number, cx: number, cz: number, rx: number, rz: number, rough = .25): number =>
  Math.hypot((x - cx) / rx, (z - cz) / rz) + (vnoise(x * .8, z * .8, 326) - .5) * rough * 2;
