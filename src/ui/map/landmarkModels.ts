import { hash2, vnoise } from './sprites';
import type { Foliage } from './terrainArt';
import {
  ASH, BARK, DARK, EARTH, FIRE, GLOOM, LEAF, MARBLE, Model, PLASTER, ROCK, SNOW, STONE, THATCH, TURF, WATER, WOOD,
  bark, boards, crag, hills, leaves, masonry, patch, peaks, plain, straw, tones, turf, type Look, type Peak, type Stuff, type Tones, type V,
} from './model';

/**
 * The famous places, modelled as little solids (model.ts). Each scene fills a Model, and may paint
 * flat things behind it (trees, webs) and before it (smoke, mist, lights). `moves` scenes differ per frame.
 */
export interface Brush {
  frame: number;
  /** One fine line in pixels, for small and large sprites alike. */
  fine: number;
  tree(x: number, z: number, size: number, leaf?: Foliage, pine?: boolean): void;
  /** A spot in the scene, `w` by `h` units, at least a pixel. */
  spot(p: V, w: number, h: number, color: string, alpha?: number): void;
  line(a: V, b: V, color: string, alpha?: number): void;
  smoke(p: V, puffs?: number, color?: string): void;
}
export interface Place { model(m: Model, frame: number): void; behind?(b: Brush): void; front?(b: Brush): void; moves?: boolean }

const R = (i: number, k = 0) => hash2(i, k, 77);
const black: Stuff = () => ({ tones: DARK, glow: .1 });
const lit = (t: Tones, glow: number): Stuff => () => ({ tones: t, glow });
/** The grass of the open downs: greener and deeper than the hills on the map, so a lone hill keeps its shape. */
const DOWN = tones('#2f3a28 #44522f #5c6c3a #778446 #949d54 #b3b767 #d3d084');
const GOLD = tones('#5a3510 #94601c #cf9428 #f4c848 #fff0a0');
const RED = tones('#3a0f16 #651a20 #96272a #c23f32 #e56a48 #f7a270');
const BLUE = tones('#14233f #1f3a62 #2f588a #4b7fb0 #7fb0d2 #c0e0ee');
const CREAM = tones('#5e5348 #8d7d68 #b8a688 #dccca8 #f3e8cb #fffbe9');
const HIDE = tones('#2c2830 #46414a #645d63 #847b7c #a59a95 #c5bab0 #e2d8ca');
const FUR = tones('#1c110c #301d13 #4a2d1b #684226 #8a5c36 #ae7f50');
const CAMEL = tones('#4c3119 #75502a #a0743f #c79a5c #e4c084 #f8e2b4');
const HORSE = tones('#26130d #452416 #6b3a22 #8f5532 #b57a4c #d9a878');
const GREY = tones('#383b44 #5a5e66 #80848a #a8aaab #cfcdc8 #efece2');
const SPIDER = tones('#0c0810 #1a111e #2c1c30 #452c46 #674563 #94708c');
const skin = plain(tones('#5e3722 #8d5a38 #bd8557 #e2b07e #f9d5a8'), .05);

const grass = (cx: number, cz: number, rx: number, rz: number, t = TURF) => (x: number, z: number): Look | null => {
  const d = patch(x, z, cx, cz, rx, rz, .3);
  return d > 1 ? null : { tones: t, push: (vnoise(x * 1.2, z * 1.2, 331) - .5) * .3 - .06 };
};
/** Water with a wet rim, a paler shallow and moving glints. */
const pond = (cx: number, cz: number, rx: number, rz: number, frame: number, t: Tones = WATER, rim: Tones = EARTH) => (x: number, z: number): Look | null => {
  const d = patch(x, z, cx, cz, rx, rz, .16);
  if (d > 1.12) return null;
  if (d > 1) return { tones: rim, push: -.1 };
  const wave = vnoise(x * 1.1 + Math.sin(frame * Math.PI / 2) * .5, z * 4 + frame * .25, 332);
  return { tones: t, push: d > .9 ? .22 : wave > .78 ? .34 : wave < .2 ? -.24 : -.12 + d * .1 };
};
const first = (...list: ((x: number, z: number) => Look | null)[]) => (x: number, z: number) => { for (const f of list) { const g = f(x, z); if (g) return g; } return null; };

/** A round-headed arch of cut stones; `part` below 1 leaves it broken. */
function arch(m: Model, x: number, y: number, z: number, radius: number, stuff: Stuff, part = 1, thick = .9, deep = 1.2) {
  const n = Math.max(7, Math.round(radius * 3.4)), size = Math.PI * (radius + thick / 2) / n * 1.06;
  for (let i = 0; i < n * part; i++) {
    const a = Math.PI - (i + .5) / n * Math.PI, r = radius;
    m.box(x + Math.cos(a) * r, y + Math.sin(a) * r, z, size, thick, deep, stuff, 0, a - Math.PI / 2);
  }
}
/** A wall that time has been at: uneven tops, one slab at a time, from (x0, z0) to (x1, z1). */
function ruin(m: Model, x0: number, z0: number, x1: number, z1: number, h: number, stuff: Stuff, seed: number, low = .25) {
  const long = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.round(long / .8)), yaw = -Math.atan2(z1 - z0, x1 - x0);
  for (let i = 0; i < n; i++) {
    const t = (i + .5) / n, k = low + (1 - low) * Math.min(1, vnoise(t * long * .45, seed, 341) * 1.35), tall = Math.max(.4, h * k - (R(i, seed) < .3 ? .5 : 0));
    m.box(x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t, long / n * 1.03, tall, 1.1, stuff, yaw);
  }
}
/** Ground levelled before a gate: nothing rises within `half` of the middle, south of `z0`. */
const clear = (f: (x: number, z: number) => number, half: number, z0: number) => (x: number, z: number) => Math.abs(x) < half && z > z0 ? 0 : f(x, z);
function stones(m: Model, list: readonly (readonly [number, number, number])[], stuff: Stuff) {
  list.forEach(([x, z, s], i) => R(i, 5) < .5 ? m.box(x, 0, z, s * 1.4, s * .8, s, stuff, R(i, 6) * 3) : m.ball(x, s * .3, z, s, s * .7, s * .8, stuff));
}
/** Standing pillar with a base and, unless broken, a capital. */
function pillar(m: Model, x: number, z: number, h: number, r: number, stuff: Stuff, whole = true) {
  m.box(x, 0, z, r * 3, .6, r * 3, stuff);
  m.post(x, .6, z, h - .6, r, r * .86, stuff);
  if (whole) m.box(x, h, z, r * 2.9, .7, r * 2.9, stuff); else m.box(x - r * .2, h - .2, z, r * 1.1, .7, r, stuff, .4, .3);
}
/** A little person of robes and a head. */
function folk(m: Model, x: number, z: number, h: number, robe: Tones, y = 0, head: Stuff = skin) {
  m.post(x, y, z, h * .72, h * .21, h * .12, plain(robe));
  m.ball(x, y + h * .84, z, h * .13, h * .15, h * .13, head);
}

/** A round hobbit door or window, painted on a wall at x, y. */
function hobbitWall(base: Stuff, doors: readonly [number, number, number][], windows: readonly [number, number, number][]): Stuff {
  return (x, y, z, n) => {
    if (n[2] > .3) {
      for (const [cx, cy, r] of doors) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < .24) return { tones: GOLD, glow: .8 };
        if (d < r) return { tones: LEAF, glow: Math.abs((x - cx) / (r * .5) % 1) < .16 ? .28 : .42 + (y - cy) / r * .1 };
        if (d < r + .42) return { tones: WOOD, push: x + y < cx + cy ? .2 : -.05 };
      }
      for (const [cx, cy, r] of windows) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < r) return Math.abs(x - cx) < .13 || Math.abs(y - cy) < .13 ? { tones: WOOD, glow: .3 } : { tones: FIRE, glow: .82 };
        if (d < r + .32) return { tones: WOOD, push: .05 };
      }
    }
    return base(x, y, z, n);
  };
}
/** Square-headed openings on whatever face looks at us. */
const openings = (base: Stuff, list: readonly { x: number; y: number; w: number; h: number; glow?: boolean; arch?: boolean }[]): Stuff => (x, y, z, n) => {
  if (n[2] > .35) for (const o of list) {
    const dx = Math.abs(x - o.x), top = o.arch ? o.y + o.h - o.w / 2 + Math.sqrt(Math.max(0, (o.w / 2) ** 2 - dx * dx)) : o.y + o.h;
    if (dx < o.w / 2 && y > o.y && y < top) return o.glow ? { tones: FIRE, glow: .78 } : { tones: DARK, glow: .3 };
    if (dx < o.w / 2 + .3 && y > o.y - .2 && y < top + .3) { const l = base(x, y, z, n); return { ...l, push: (l.push ?? 0) + .16 }; }
  }
  return base(x, y, z, n);
};

function camel(m: Model, x: number, z: number, s: number, step: number, load: Tones, rider: boolean) {
  const hair = plain(CAMEL, .1), p = (a: number, b: number, c: number): V => [x + a * s, b * s, z + c * s];
  [[-1.5, .5, 0], [-1.2, -.5, 1], [1.3, .5, 1], [1.6, -.5, 0]].forEach(([lx, lz, k]) => {
    const sw = Math.sin((step + k! * 2) * Math.PI / 2) * .7;
    m.limb([p(lx!, 2.8, lz!), p(lx! + sw * .4 + .15, 1.4, lz!), p(lx! + sw, .15, lz!)], .36 * s, .2 * s, hair);
  });
  m.ball(...p(0, 3.4, 0), 2.2 * s, 1.05 * s, .95 * s, hair);
  m.ball(...p(-.1, 4.4, 0), .95 * s, 1 * s, .7 * s, hair);
  m.limb([p(1.8, 3.4, 0), p(2.8, 3, 0), p(3.3, 4.2, 0), p(3.4, 5.5, 0)], .5 * s, .3 * s, hair);
  m.tube(p(3.3, 5.6, 0), p(4.3, 5.35, 0), .38 * s, .24 * s, hair);
  m.tube(p(-2, 3.6, 0), p(-2.4, 2.2, 0), .14 * s, .1 * s, hair);
  for (const side of [1, -1]) m.box(...p(-.1, 2.8, side * 1.1), 1.9 * s, 1.5 * s, .7 * s, (a, b, c, n) => ({ tones: load, push: Math.abs((b / s - 2.8) - .8) < .16 ? .3 : (vnoise(a * 2, b * 2 + c, 342) - .5) * .2 + n[1] * .1 }));
  m.tube(p(-1, 4.7, 0), p(.8, 4.7, 0), .4 * s, .4 * s, plain(RED));
  if (rider) { m.post(...p(-.1, 4.9, 0), 1.8 * s, .75 * s, .4 * s, plain(CREAM)); m.ball(...p(-.1, 7.1, 0), .42 * s, .45 * s, .42 * s, skin); m.ball(...p(-.15, 7.4, -.05), .52 * s, .35 * s, .5 * s, plain(CREAM)); }
}
function horse(m: Model, x: number, z: number, s: number, step: number, coat: Tones) {
  const hair = plain(coat, .07), mane = plain(FUR), p = (a: number, b: number, c: number): V => [x + a * s, b * s, z + c * s], a = step * Math.PI / 2;
  ([[1.5, .4, 0], [1.7, -.4, 1.2], [-1.6, .4, 2.6], [-1.4, -.4, 3.6]] as const).forEach(([lx, lz, k]) => {
    const sw = Math.sin(a + k), up = Math.max(0, Math.cos(a + k)) * .9;
    m.limb([p(lx, 2.6, lz), p(lx + sw * .8, 1.5 + up * .3, lz), p(lx + sw * 1.7, .15 + up, lz)], .42 * s, .16 * s, hair);
  });
  m.tube(p(-1.4, 3.3, 0), p(1.4, 3.35, 0), 1 * s, .92 * s, hair);
  m.limb([p(1.7, 3.7, 0), p(2.8, 4.9, 0), p(3.2, 5.5, 0)], .72 * s, .4 * s, hair);
  m.tube(p(3.2, 5.5, 0), p(4.4, 4.9, 0), .42 * s, .25 * s, hair);
  m.limb([p(1.5, 4.5, 0), p(2.4, 5.6, 0), p(3, 6.1, 0)], .28 * s, .2 * s, mane);
  m.limb([p(-2.2, 3.7, 0), p(-3.2, 3.5 + Math.sin(a) * .3, 0), p(-4, 2.7 + Math.sin(a) * .5, 0)], .3 * s, .1 * s, mane);
}
/** Eight legs, a swollen body and too many eyes. */
function spider(m: Model, x: number, y: number, z: number, s: number, frame: number) {
  const fur = plain(SPIDER, .2, 3), p = (a: number, b: number, c: number): V => [x + a * s, y + b * s, z + c * s];
  m.ball(...p(0, 1.6, -1.6), 1.7 * s, 1.5 * s, 1.8 * s, (a, b, c, n) => {
    const l = fur(a, b, c, n), k = Math.hypot((a - x) / s, ((b - y) / s - 2) * 1.2); return k < .9 && k > .6 ? { tones: SPIDER, push: .3 } : l;
  });
  m.ball(...p(0, 1, .4), .95 * s, .7 * s, .95 * s, fur);
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
    const reach = 1.9 + (i === 0 || i === 3 ? .5 : 0), dz = [2.5, .9, -.8, -2.4][i]!, up = (frame + i) % 4 === 0 ? .35 : 0;
    m.limb([p(side * .7, 1, .6 - i * .35), p(side * reach * .8, 2.7 + up, dz * .55), p(side * reach * 1.35, 1.1 + up, dz * .9), p(side * reach * 1.6, .05 + up, dz * 1.15)], .27 * s, .1 * s, fur);
  }
  for (const [ex, ey] of [[-.3, 1.2], [.3, 1.2], [-.55, 1], [.55, 1]] as const) m.ball(...p(ex, ey, 1.25), .16 * s, .16 * s, .16 * s, lit(FIRE, .5));
}
/** Pine and leaf at the edge of a scene, the same trees as on the land around it. */
const grove = (list: readonly (readonly [number, number, number, Foliage?, boolean?])[]) => (b: Brush) => { for (const [x, z, s, leaf, pine] of [...list].sort((p, q) => p[1] - q[1])) b.tree(x, z, s, leaf, pine); };
/** A crown as a heap of leafy balls. */
function crown(m: Model, x: number, y: number, z: number, r: number, t: Tones, seed = 1) {
  const stuff = leaves(t);
  m.ball(x, y, z, r, r * .8, r * .9, stuff);
  for (let i = 0; i < 7; i++) { const a = i * 2.4 + seed, d = r * .68; m.ball(x + Math.cos(a) * d, y + (R(i, seed) - .35) * r * .7, z + Math.sin(a) * d * .8, r * .55, r * .48, r * .52, stuff); }
}
const mist = (b: Brush, color: string, y: number, n = 9) => {
  for (let i = 0; i < n; i++) b.spot([-9 + (i * 4.1 + b.frame * .45) % 17, y + R(i, 9) * .8, 1 + R(i, 8) * 5], 2.2 + R(i, 7) * 2, .3, color, .3);
};
const birds = (b: Brush, y: number, n = 3) => {
  for (let i = 0; i < n; i++) {
    const a = (b.frame + i * 1.7) * Math.PI / 2 + i, p: V = [Math.cos(a) * (3 + i), y + Math.sin(a) * .8 + i * .7, 0], up = (b.frame + i) % 2 ? .45 : -.25;
    for (const s of [-1, 1]) b.line(p, [p[0] + s * .9, p[1] + up, 0], '#1b1822');
  }
};

const elephantLegs = [[-2.6, 1.1, 0], [-2.2, -1.1, 2], [2, 1.1, 3], [2.4, -1.1, 1]] as const;
const HOBBITON: Peak[] = [{ x: 0, z: -1.6, h: 6.3, r: 8.6 }, { x: 7, z: -2.4, h: 3.2, r: 4.2 }];
const BARROWS: Peak[] = [{ x: 0, z: -.4, h: 4.6, r: 6 }, { x: -6.6, z: -3, h: 2.9, r: 3.9 }, { x: 6.8, z: -3.2, h: 2.6, r: 3.7 }, { x: -6, z: 3.6, h: 1.5, r: 2.7 }];

export const PLACES: Record<string, Place> = {
  argonath: {
    // One king to a hex: they stand on either side of the Anduin with the left hand raised in warning.
    moves: true,
    model(m) {
      const cut = plain(STONE, .16), robe: Stuff = (x, y, _z, n) => ({ tones: STONE, push: Math.sin(Math.atan2(n[2], n[0]) * 11) * .13 + (vnoise(x, y, 350) - .5) * .2 - (y < 8 ? .04 : 0) });
      m.land(peaks([{ x: -3.4, z: -1, h: 4.2, r: 4.6 }, { x: 3.6, z: -.6, h: 3.6, r: 4.4 }, { x: 0, z: 1.4, h: 2.6, r: 4 }]), [-9, 9, -5, 5], 5, crag());
      m.box(0, 0, 0, 6, 3.4, 4.6, masonry(STONE, 1.1)); m.box(0, 3.4, 0, 5, .8, 3.9, masonry(STONE, .8));
      m.post(0, 4.2, 0, 9.4, 2.25, 1.5, robe);
      m.ball(0, 13.6, 0, 2.15, 2.6, 1.45, robe);
      m.box(0, 11.2, 0, 3.4, .55, 2.9, cut);
      // Head, beard, helm and crown.
      m.tube([0, 15.8, .2], [0, 16.6, .3], .7, .7, cut);
      m.ball(0, 17.5, .3, 1.05, 1.3, 1.05, (x, y, _z, n) => ({ tones: STONE, push: n[2] > .3 && Math.abs(y - 17.7) < .18 && Math.abs(Math.abs(x) - .42) < .24 ? -.4 : 0 }));
      m.ball(0, 16.5, .95, .7, 1.05, .5, robe);
      m.post(0, 18.1, .3, .8, 1.18, 1.22, cut);
      for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2 + .22; m.post(Math.cos(a) * 1.05, 18.8, .3 + Math.sin(a) * 1.05, i % 2 ? 1 : 1.5, .22, 0, cut); }
      // The raised hand, palm outward; the axe in the other.
      m.limb([[1.8, 14.8, .1], [3.3, 14.2, 1], [3.5, 16.6, 1.6]], .78, .5, cut);
      m.box(3.5, 16.7, 1.7, 1.1, 1.5, .5, cut); for (let i = 0; i < 4; i++) m.tube([3.08 + i * .28, 18.1, 1.7], [3.05 + i * .3, 18.9 - Math.abs(i - 1.4) * .16, 1.7], .15, .12, cut);
      m.limb([[-1.8, 14.8, .1], [-2.9, 12.6, 1], [-2.6, 11.4, 2]], .78, .5, cut);
      m.tube([-2.7, 4.4, 2.1], [-2.7, 14.6, 2.1], .24, .24, cut);
      m.box(-3.4, 12.6, 2.1, 1.5, 2.1, .3, cut); m.ball(-4.1, 13.65, 2.1, .7, 1.45, .2, cut);
    },
    front(b) { birds(b, 21, 2); },
  },
  eyrie: {
    // A Great Eagle on the wing. In motion they wheel over the hexes around the eyrie (ambience.ts).
    moves: true,
    model(m, frame) {
      m.shadow = false;
      const flap = [1.5, .5, -.9, .4][frame]!, y = 6.5 + [0, .2, .5, .2][frame]!, quill: Stuff = (x, _y, z) => ({ tones: FUR, push: Math.sin(x * 5 + z) * .1 + .12 });
      const pale = plain(CAMEL, .1);
      m.tube([-1.7, y, 0], [1.6, y + .25, 0], .75, .95, plain(FUR, .2, 3));
      m.tube([1.9, y + .5, 0], [2.7, y + .8, 0], .72, .55, pale);
      m.tube([3.1, y + .75, 0], [3.65, y + .4, 0], .24, .08, lit(GOLD, .7));
      m.ball(2.9, y + .98, .42, .13, .13, .1, black);
      for (let i = -2; i <= 2; i++) m.tube([-1.8, y, i * .15], [-4, y - .1, i * .62], .3, .24, i % 2 ? quill : pale);
      for (const s of [-1, 1]) {
        const elbow: V = [.9, y + flap * .5 + .3, s * 3], wrist: V = [.5, y + flap, s * 5.4];
        m.limb([[.8, y + .4, s * .5], elbow, wrist], .62, .36, plain(FUR, .2, 3));
        for (let i = 0; i < 9; i++) {
          const t = i / 8, q = Math.min(1, t * 1.5), base: V = t < .66 ? [.8, y + .3 + flap * .5 * q, s * (.8 + q * 2.4)] : [.7, y + flap * (.5 + (t - .66) * 1.5), s * (3 + (t - .66) * 7)];
          m.tube(base, [base[0] - 2.3 + t * .9, base[1] - .15 + flap * t * .35, base[2] + s * t * 2.6], .34, .16, i % 3 ? quill : plain(CAMEL, .1));
        }
      }
    },
  },
  pathOfDead: {
    // The Dark Door under the Dwimorberg, a line of old stones leading to it, and those who wait inside.
    moves: true,
    model(m) {
      m.ground = grass(0, 3.5, 7.5, 4.4, tones('#23262b #33383a #474d48 #5f655a #7b7f6d #99997f'));
      m.land(peaks([{ x: -4.6, z: -3.4, h: 13, r: 6.6 }, { x: 4.4, z: -4, h: 15, r: 7 }, { x: 0, z: -2.4, h: 8.5, r: 5.6 }, { x: 8, z: -1.6, h: 6, r: 4 }, { x: -8, z: -1.4, h: 5, r: 3.6 }]), [-11, 11, -10, 4], 17, crag(tones('#1c1b2b #2e2d42 #45434f #625c62 #847a76 #aa9c8c #d3c3a6'), 10.5));
      const old = masonry(ROCK, 1);
      m.box(0, 0, .9, 5.6, 6.6, 2.6, openings(old, [{ x: 0, y: 0, w: 3, h: 5.4, arch: true }]));
      for (const s of [-1, 1]) m.box(s * 2.5, 0, 2.4, 1, 6, .9, old, 0, -s * .06);
      m.box(0, 6, 2.2, 6.4, 1, 1.3, old, 0, .03);
      for (const [x, z, h] of [[-2.6, 4.4, 2.2], [2.7, 4.6, 1.8], [-3.3, 6.6, 1.5], [3.6, 6.8, 2]] as const) m.box(x, 0, z, .9, h, .7, old, x, x * .03);
      const dead = bark(BARK);
      m.limb([[6.8, 0, 3], [6.6, 2.4, 3], [7.2, 4.4, 2.8], [6.7, 6, 2.8]], .5, .14, dead); m.limb([[6.7, 2.7, 3], [5.6, 4, 3], [5.4, 5.2, 3]], .26, .08, dead); m.limb([[7.1, 4, 2.9], [8.3, 5, 3]], .22, .07, dead);
    },
    front(b) {
      const a = [.35, .6, .85, .6][b.frame]!;
      for (const [x, z, h] of [[-.75, 2.5, 3.1], [.7, 2.6, 3.4], [0, 3.3, 3.8]] as const) {
        b.spot([x, h * .42, z], 1, h * .62, '#8fd8bb', a * .5); b.spot([x, h * .86, z], .7, .8, '#d9fff0', a);
        for (const s of [-1, 1]) b.spot([x + s * .2, h * .88, z], .12, .16, '#0d2220', a);
      }
      mist(b, '#bfeadb', .3, 7);
    },
  },
  erech: {
    // A black globe, tall as a man and half sunk in the crown of its hill.
    moves: true,
    model(m, frame) {
      m.land(hills([{ x: 0, z: 0, h: 3.6, r: 9.4 }]), [-9.6, 9.6, -8, 8], 4, (x, y, z, n) => Math.hypot(x, z * 1.1) < 3.7 ? { tones: EARTH, push: -.12 + (vnoise(x * 2, z * 2, 351) - .5) * .3 } : turf(DOWN)(x, y, z, n));
      m.ball(0, 5, 0, 3, 3, 3, (x, y, _z, n) => { const s = n[0] * -.55 + n[1] * .72 + n[2] * .42; return s > .955 ? { tones: MARBLE, glow: .95 } : { tones: tones('#0b0a12 #15131f #221f30 #343046 #504a66 #7d7698'), push: (vnoise(x * 2, y * 2, 352) - .5) * .12 + (n[0] > .7 ? .14 + frame * .02 : 0) }; });
      for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2 + .3; if (i === 2) continue; m.box(Math.cos(a) * 6.3, 1.4, Math.sin(a) * 5.2, .9, 1.2 + R(i) * 1.5, .7, masonry(STONE, 2), a, (R(i, 2) - .5) * .4); }
    },
    front(b) { for (let i = 0; i < 6; i++) { const a = i * 1.05 + b.frame * .25; b.spot([Math.cos(a) * 4.6, 4.4 + (i * .9 + b.frame * .5) % 3.4, Math.sin(a) * 3.8 + 1], .35, .8, '#c9ffe6', .55); } },
  },
  webs: {
    moves: true,
    behind(b) {
      grove([[-8, -5, 11, 'gloom', true], [-3.4, -7, 12, 'gloom', true], [2.2, -7.4, 11, 'gloom', true], [7.6, -5.4, 12, 'gloom', true]])(b);
      // Three great webs between the trunks.
      for (const [cx, cy, r, z] of [[0, 7.4, 4.5, 0], [-6.6, 4, 2.4, 1.6], [6.9, 4.4, 2.6, 1.4]] as const) {
        const n = r > 3 ? 11 : 8, at = (k: number, q: number): V => { const a = k / n * Math.PI * 2 + .2; return [cx + Math.cos(a) * r * q, cy + Math.sin(a) * r * q * 1.05, z]; };
        for (let k = 0; k < n; k++) b.line([cx, cy, z], at(k, 1.15), '#e9eee4', .75);
        for (let q = 1; q <= (r > 3 ? 5 : 3); q++) for (let k = 0; k < n; k++) b.line(at(k, q / (r > 3 ? 5 : 3)), at(k + 1, q / (r > 3 ? 5 : 3)), '#cfdad2', .7);
      }
    },
    model(m, frame) {
      m.ground = grass(0, 1.5, 9, 5, GLOOM);
      const old = bark(tones('#0f0d10 #1d191b #2f2926 #463d33 #625543 #857558'));
      for (const [x, z, h, s] of [[-4.8, 0, 13, 1], [4.9, .3, 14, -1]] as const) {
        m.limb([[x, 0, z], [x + s * .4, h * .35, z], [x - s * .3, h * .7, z], [x + s * .2, h, z - .4]], 1.25, .7, old);
        for (let i = 0; i < 5; i++) { const a = i * 1.3 + x; m.tube([x, 1, z], [x + Math.cos(a) * 2.7, 0, z + Math.sin(a) * 1.7], .7, .16, old); }
        m.limb([[x, h * .6, z], [x + s * 2, h * .74, z + .4], [x + s * 3.4, h * .72, z + .6]], .5, .14, old); m.limb([[x, h * .75, z], [x - s * 2.2, h * .88, z], [x - s * 3, h * .84, z]], .45, .14, old);
        crown(m, x, h + 1, z - .4, 3.6, GLOOM, x);
      }
      // Dinner, wrapped and hung.
      const silk = plain(MARBLE, .3, 4);
      m.ball(-2.6, 3 + (frame & 1) * .15, 2.4, .6, 1.35, .6, silk); m.ball(2.4, 2.4, 2.8, .55, 1.15, .55, silk);
      spider(m, .3, 0, 4.2, .92, frame);
    },
    front(b) { b.line([-2.6, 4.3, 2.4], [-3.4, 9.4, 1], '#e9eee4', .8); b.line([2.4, 3.5, 2.8], [3.4, 10.6, 1], '#e9eee4', .8); },
  },
  crickhollow: {
    moves: true,
    behind: grove([[-7.4, -4, 9.5], [7.6, -3.6, 11, 'olive'], [3.6, -6, 9]]),
    model(m) {
      m.ground = first((x, z) => Math.abs(x - (z - 2) * .22) < .85 && z > 2 && z < 7.6 ? { tones: EARTH, push: .14 } : null, grass(0, 1.6, 10, 6.2));
      const wall = hobbitWall(plain(PLASTER, .07), [[0, 1.9, 1.6]], [[-3.4, 2.3, 1], [3.4, 2.3, 1]]);
      m.box(0, 0, .6, 12, 4.6, 5, wall);
      m.roof(0, 4.5, .4, 13.6, 3.6, 6, straw(THATCH), 2.6);
      m.tube([-4.2, 8, .4], [4.2, 8, .4], .42, .42, boards(THATCH, .9));
      m.box(-3.4, 6, -.8, 1.4, 3.7, 1.4, masonry(RED, .55)); m.box(3.8, 6, -.8, 1.2, 3.1, 1.2, masonry(RED, .55));
      // The hedge, with a gap for the gate.
      for (let i = 0; i < 12; i++) { const x = -8.4 + i * 1.5; if (Math.abs(x - .9) > 1.5) m.ball(x, .5, 6.6 - Math.abs(x) * .16, 1, .75, .7, leaves(LEAF)); }
      for (const x of [-.4, 2.2]) m.box(x, 0, 6.8, .35, 1.4, .35, plain(WOOD));
    },
    front(b) { b.smoke([-3.4, 10, -.8]); for (let i = 0; i < 10; i++) b.spot([-5.6 + i * 1.3 + (i > 4 ? 1.6 : -.6), .4, 3.8], .36, .4, ['#ff7a5c', '#ffe27a', '#e6b4ff', '#fff'][i % 4]!); },
  },
  hobbiton: {
    moves: true,
    behind: grove([[-8.4, -5, 8.5], [8.8, -6, 8, 'olive']]),
    model(m) {
      m.ground = first((x, z) => Math.abs(x - Math.sin(z * .5) * 1.1 + .3) < .75 && z > 3 && z < 8 ? { tones: EARTH, push: .2 } : null, grass(0, 1, 10.5, 6.6));
      m.land(hills(HOBBITON), [-9, 11, -9, 6], 6.6, turf());
      // The front of the hole, let into the bank.
      m.ball(0, .4, 3, 5.6, 4.1, 2.2, hobbitWall((x, y, _z, n) => ({ tones: PLASTER, push: (vnoise(x * 2, y * 2, 353) - .5) * .1 + n[1] * .05 }), [[0, 2.2, 1.55]], [[-3.1, 2, .8], [3.1, 2, .8]]));
      m.ball(0, 1.5, 2.2, 6.6, 4.2, 2, (x, y, z, n) => turf()(x * 1.4, y, z * 1.4, n));
      m.ball(7.3, .2, 0, 2.4, 2.1, 1.6, hobbitWall(plain(PLASTER, .08), [[7.3, 1.05, .75]], []));
      m.box(-3.2, 5, -1, 1, 2.4, 1, masonry(RED, .5)); m.box(3.4, 4.6, -1.4, .9, 2.3, .9, masonry(RED, .5));
      // The oak on top.
      m.limb([[.8, 5.4, -2.6], [1, 8, -2.6], [.4, 9.6, -2.6]], .75, .5, bark(BARK)); m.tube([1, 7.6, -2.6], [2.8, 9.4, -2.6], .4, .25, bark(BARK));
      crown(m, .8, 11.3, -2.6, 3.3, LEAF, 4);
      for (let i = 0; i < 9; i++) { const x = -7.6 + i * 1.9; if (Math.abs(x) > 1.4) { m.box(x, 0, 6.2, .28, 1.3, .28, plain(WOOD)); if (i < 8 && Math.abs(x + 1.9) > 1.4) m.box(x + .95, .75, 6.2, 1.9, .24, .16, plain(WOOD)); } }
    },
    front(b) { b.smoke([-3.2, 7.8, -1]); for (let i = 0; i < 12; i++) { const s = i % 2 ? 1 : -1; b.spot([s * (1.9 + i * .33), .4 + R(i) * .4, 5.2], .34, .34, ['#ff7a5c', '#ffe27a', '#fff4d8'][i % 3]!); } },
  },
  rhosgobel: {
    // Radagast's cottage, grown rather than built, round the foot of an old tree.
    moves: true,
    behind: grove([[-8.2, -4.4, 11, 'gloom', true], [8.2, -4, 12, 'gloom', true], [-5.2, -6.6, 11, 'gloom']]),
    model(m) {
      m.ground = first((x, z) => Math.abs(x + 1 - z * .2) < .7 && z > 3 && z < 7.4 ? { tones: EARTH } : null, grass(0, 1, 9.6, 6));
      const old = bark(BARK), moss = (x: number, y: number, z: number, n: V): Look => vnoise(x * .9, y * .9 + z * .5, 354) > .44 ? turf()(x, y, z, n) : straw(BARK)(x, y, z, n);
      m.limb([[2, 0, -1.8], [2.4, 5, -1.8], [1.6, 9, -1.8], [2.2, 12.8, -1.8]], 1.6, .8, old);
      m.limb([[1.9, 8, -1.8], [-.6, 10.4, -1.6], [-2, 11, -1.6]], .7, .3, old); m.limb([[2, 8.8, -1.8], [4.6, 10.8, -1.6]], .7, .3, old);
      crown(m, 2, 14.4, -1.9, 4.2, LEAF, 2); crown(m, -2, 13.2, -1.6, 2.5, LEAF, 5); crown(m, 5.4, 13, -1.6, 2.4, LEAF, 3);
      m.box(-.8, 0, .6, 7.8, 4.8, 5, hobbitWall(boards(WOOD, .8), [], [[-3.2, 2.5, .8], [2, 2.5, .8]]), .05);
      m.box(-.6, 0, 3.05, 2.1, 3.1, .3, boards(LEAF, .5), .05); m.box(-.6, 3, 3.2, 2.7, .4, .7, plain(CAMEL), .05);
      m.roof(-.8, 4.7, .4, 9.2, 4.4, 6, moss, 1.2, .05);
      m.post(-3.4, 6.6, -.2, 3.4, .75, .55, masonry(STONE, .6));
      for (let i = 0; i < 4; i++) m.tube([2.6, .8, -.4], [4.6 + i * .5, 0, 2.8 - i * 1.3], .7, .2, old);
      // Mushrooms and the rabbits that draw his sled.
      for (const [x, z, s] of [[4.6, 4, 1], [5.6, 4.6, .7], [-5.4, 4, .8]] as const) { m.post(x, 0, z, s, .22 * s, .2 * s, plain(CREAM)); m.ball(x, s, z, .75 * s, .5 * s, .75 * s, (a, _b, c) => ({ tones: hash2(Math.floor(a * 2.6), Math.floor(c * 2.6), 3) < .25 ? CREAM : RED })); }
      for (const [x, z] of [[-4.4, 5.6], [2.4, 5.8]] as const) { m.ball(x, .6, z, .85, .6, .55, plain(FUR, .2)); m.ball(x + .8, .95, z, .42, .4, .38, plain(FUR)); for (const e of [0, .25]) m.tube([x + .65 + e, 1.2, z], [x + .45 + e, 2, z], .14, .1, plain(CAMEL)); }
    },
    front(b) { b.smoke([-3.4, 10.2, -.2]); for (let i = 0; i < 3; i++) { const a = b.frame * Math.PI / 2 + i * 2; b.line([-5 + Math.cos(a), 9 + i, 0], [-5.6 + Math.cos(a), 9.3 + i, 0], '#5b3a22'); b.line([-5 + Math.cos(a), 9 + i, 0], [-4.4 + Math.cos(a), 9.3 + i, 0], '#5b3a22'); } },
  },
  beorn: {
    moves: true,
    behind: grove([[-8.2, -5, 11, 'green'], [8, -5.6, 12, 'olive'], [3, -7.4, 11], [-3, -7.6, 10, 'olive']]),
    model(m, frame) {
      m.ground = first((x, z) => patch(x, z, .4, 4.2, 2.6, 2.2) < 1 ? { tones: EARTH, push: .05 } : null, grass(0, .8, 10.6, 6.6));
      const log = boards(WOOD, .7, true);
      m.box(0, 0, -.8, 13, 4.8, 5.4, openings(log, [{ x: 0, y: 0, w: 2.2, h: 3.4 }, { x: -4, y: 1.6, w: 1.2, h: 1.2, glow: true }, { x: 4, y: 1.6, w: 1.2, h: 1.2, glow: true }]));
      m.roof(0, 4.7, -.8, 14.6, 4.2, 6.8, straw(THATCH));
      // Carved gable beams crossed at the ends of the ridge, and the pillars of the veranda.
      for (const x of [-7.2, 7.2]) for (const s of [-1, 1]) m.tube([x, 4.7, -.8 + s * 3.5], [x, 10.2, -.8 - s * .9], .27, .2, plain(WOOD));
      for (const x of [-5.6, -2.8, 2.8, 5.6]) m.post(x, 0, 2.5, 4.8, .3, .26, bark(BARK));
      for (const x of [-7.8, -5.9, -4]) { m.box(x, 0, 5.4, 1.7, .5, 1.3, boards(WOOD, .4)); m.ball(x, 1.2, 5.4, .85, 1.35, .75, (a, y) => a > x - .3 && a < x + .2 && y < .95 ? { tones: DARK, glow: .2 } : { tones: THATCH, push: y * 2.4 % 1 < .3 ? -.16 : .04 }); }
      // The master of the house, out of his man's shape.
      const fur = plain(FUR, .25, 3), x = 4.6, z = 5.2, nod = [0, .15, .3, .15][frame]!;
      for (const [lx, lz] of [[-1.5, .6], [-1.3, -.6], [1.4, .6], [1.6, -.6]] as const) m.tube([x + lx, 1.6, z + lz], [x + lx + .1, .3, z + lz], .62, .5, fur);
      m.tube([x - 1.3, 2.1, z], [x + 1.2, 2.3, z], 1.25, 1.15, fur); m.ball(x + .9, 3, z, 1, .8, .8, fur);
      m.ball(x + 2.6, 2.7 - nod, z + .2, .85, .75, .75, fur); m.tube([x + 3, 2.5 - nod, z + .3], [x + 3.7, 2.2 - nod, z + .35], .4, .28, plain(CAMEL)); for (const s of [-1, 1]) m.ball(x + 2.4, 3.4 - nod, z + .2 + s * .5, .26, .28, .2, fur);
    },
    front(b) { for (let i = 0; i < 7; i++) { const a = b.frame * Math.PI / 2 + i * 1.9; b.spot([-6 + Math.cos(a) * (1 + i * .35), 2.6 + Math.sin(a * 1.3) * 1.1, 5.6], .22, .22, i % 2 ? '#ffe062' : '#2b1a0e'); } b.smoke([1, 9.2, -.8], 3); },
  },
  oldForest: {
    // Old Man Willow: a split trunk, roots in the water, and trailing curtains of leaves.
    moves: true,
    behind: grove([[-8.6, -4, 12, 'gloom'], [8.6, -4.4, 13, 'gloom'], [-5, -7, 13, 'green'], [5.4, -7, 12, 'gloom']]),
    model(m, frame) {
      m.ground = first(pond(-1, 5.4, 7.4, 2, frame), grass(0, 1, 10, 6, GLOOM));
      const old = bark(BARK), knot: Stuff = (x, y, z, n) => {
        if (n[2] > .1) {
          if (Math.abs(x + .2 - Math.sin(y) * .25) < .85 - Math.abs(y - 3.1) * .27) return { tones: DARK, glow: .2 };
          for (const s of [-1, 1]) if (Math.hypot((x - .1 - s * 1.05) * .8, (y - 6.5) * 1.8) < .42) return { tones: DARK, glow: .3 };
        }
        return old(x, y, z, n);
      };
      m.limb([[0, 0, 0], [.2, 4, 0], [0, 7.4, -.2]], 3, 2.1, knot);
      m.limb([[-.8, 6.6, 0], [-3.4, 9.4, 0], [-5.6, 10, .4]], 1.2, .5, old); m.limb([[.8, 6.8, 0], [3.2, 9.8, -.2], [5.6, 10.4, .3]], 1.2, .5, old); m.limb([[0, 7, -.4], [.4, 11, -.6]], 1.2, .7, old);
      for (let i = 0; i < 8; i++) { const a = i * .8 + .2; m.limb([[Math.cos(a) * 1.8, 1.4, Math.sin(a) * 1.4], [Math.cos(a) * 3.8, .7, Math.sin(a) * 2.8], [Math.cos(a) * 5.8, 0, Math.sin(a) * 4]], .85, .2, old); }
      crown(m, 0, 13, -.8, 4.2, LEAF, 1); crown(m, -5.2, 11, -.2, 3, LEAF, 2); crown(m, 5.3, 11.4, -.2, 3.1, LEAF, 6);
    },
    front(b) {
      for (let i = 0; i < 26; i++) {
        const s = i % 2 ? 1 : -1, x = s * (2.9 + (i >> 1) * .42), long = 3.4 + R(i) * 4, top = 10.6 - Math.abs(Math.abs(x) - 5) * .3, sway = Math.sin(b.frame * Math.PI / 2 + i * .5) * .3;
        b.line([x, top, 2.4], [x + sway, top - long, 2.4], ['#6b9a3f', '#477a37', '#9abb4e'][i % 3]!);
      }
      for (let i = 0; i < 6; i++) if ((i + b.frame) % 4) b.spot([-7 + i * 2.9, 2 + 1.6 * Math.sin(i * 4 + b.frame), 3], .28, .28, '#fff0a0');
    },
  },
  ents: {
    // Two shepherds of the trees, swaying, lifting a branch in turn and shifting from root to root.
    moves: true,
    model(m, frame) {
      m.ground = grass(0, .6, 8.4, 4.6);
      for (const [x, z, s, side, phase, leaf] of [[-3.4, -.4, 1.12, 1, 0, LEAF], [4, 1.4, .86, -1, 2, tones('#25330f #3e5218 #5f7a22 #86a130 #b4c746 #e2e572')]] as const) {
        const f = (frame + phase) & 3, sway = [0, .35, 0, -.35][f]!, lift = [0, .8, 1.5, .8][f]!, step = [0, .5, 0, 0][f]!, step2 = [0, 0, 0, .5][f]!;
        const old = bark(BARK), p = (a: number, b: number, c = 0): V => [x + (a + sway * b / 12) * s, b * s, z + c * s];
        for (const [q, up] of [[-1, step], [1, step2]] as const) {
          m.limb([p(q * .7, 5), p(q * 1.1, 2.6 + up, .3), p(q * 1.2, .5 + up, .3)], .95 * s, .7 * s, old);
          for (let i = 0; i < 4; i++) m.tube(p(q * 1.2, .7 + up, .3), p(q * 1.2 + (i - 1.5) * .7, up, 1.5 - Math.abs(i - 1.5) * .4), .4 * s, .14 * s, old);
        }
        m.limb([p(0, 4.6), p(.1, 7.4), p(0, 10)], 1.55 * s, 1.35 * s, (a, y, c, n) => {
          const fx = (a - x) / s - sway * .75, fy = y / s;
          if (n[2] > .25) {
            for (const e of [-.62, .62]) { const d = Math.hypot(fx - e, (fy - 9.7) * 1.25); if (d < .2) return { tones: FIRE, glow: f === 3 ? .2 : .85 }; if (d < .44) return { tones: DARK, glow: .4 }; }
            if (Math.abs(fx) < .5 && Math.abs(fy - 8.35) < .14) return { tones: DARK, glow: .2 };
          }
          return old(a, y, c, n);
        });
        m.tube(p(0, 9.4, 1.3), p(.05, 8.8, 1.75), .3 * s, .36 * s, old);
        for (let i = -2; i <= 2; i++) m.tube(p(i * .3, 8.1 - Math.abs(i) * .1, 1.35), p(i * .24, 5.4 + Math.abs(i) * .8, 1.7), .3 * s, .1 * s, leaves(TURF));
        const hands: V[] = [p(side * 4.4, 11.4 + lift, 1), p(-side * 3.7, 4.4 - lift * .3, 1.6)];
        m.limb([p(side * 1.1, 8.2), p(side * 3, 7.6 + lift * .5, .6), hands[0]!], .62 * s, .32 * s, old);
        m.limb([p(-side * 1.1, 8.2), p(-side * 2.9, 6.8, .6), hands[1]!], .62 * s, .32 * s, old);
        hands.forEach((h, k) => { for (let i = 0; i < 4; i++) m.tube(h, [h[0] + (i - 1.5) * .5 * s, h[1] + (k ? -1.2 : 1.3) * s, h[2] + .2], .2 * s, .08 * s, old); });
        for (const q of [-1, 1]) m.limb([p(q * .6, 10.6), p(q * 1.9, 12.4), p(q * 2.3, 13.6)], .42 * s, .16 * s, old);
        crown(m, p(0, 12.9)[0], 12.6 * s, z - .3, 2.35 * s, leaf, phase + 1);
      }
    },
  },
  deadFaces: {
    // The Dead Marshes: black meres, pale faces under the water and the candles of corpses.
    moves: true,
    model(m, frame) {
      const MIRE = tones('#10201f #18302d #23413a #34564a #4f7460 #7c9d80'), MUD = tones('#22281c #333a26 #475031 #606a3e #7f8650 #a3a368');
      const meres = [[-4.2, -.8, 3.6, 2], [3.8, .4, 4, 2.4], [-1.4, 4.4, 4, 2.1]] as const;
      m.ground = (x, z) => {
        if (patch(x, z, 0, 1.4, 10.4, 7, .3) > 1) return null;
        for (let i = 0; i < 3; i++) {
          const [cx, cz, rx, rz] = meres[i]!, d = patch(x, z, cx, cz, rx, rz, .2);
          if (d > 1.12) continue;
          if (d > 1) return { tones: MUD, push: -.26 };
          // A face looking up, now clear, now dim.
          const a = [.1, .3, .46, .3][(frame + i) & 3]!, fx = (x - cx + .2) / 1.05, fz = (z - cz) / 1.35, q = fx * fx + fz * fz;
          if (q < 1) {
            if (Math.hypot((Math.abs(fx) - .4) * 1.2, fz + .15) < .24 || Math.hypot(fx, (fz - .5) * 1.7) < .22) return { tones: MIRE, glow: .06 };
            return { tones: tones('#1d3b38 #3a6a60 #69a08c #a5d3b8 #dcf7e0'), glow: .2 + a * (1.3 - q * .5) };
          }
          if (q < 3.4 && fz < .2 && vnoise(x * 3, z * 2 + frame * .2, 361) > .52) return { tones: MIRE, glow: .55 };
          return { tones: MIRE, push: vnoise(x * 1.2 + frame * .2, z * 4, 362) > .74 ? .2 : -.34 };
        }
        return { tones: MUD, push: (vnoise(x * 1.4, z * 1.8, 363) - .5) * .4 - .12 };
      };
      const dead = bark(tones('#151312 #26211c #3b342a #564c3a #766a50'));
      m.limb([[7.4, 0, -2.6], [7, 2.6, -2.6], [7.8, 4.8, -2.6]], .55, .14, dead); m.limb([[7.1, 2.4, -2.6], [5.6, 4.1, -2.4]], .25, .07, dead);
      m.limb([[-8, 0, -2.4], [-7.6, 1.9, -2.4], [-8.4, 3.3, -2.4]], .5, .12, dead); m.tube([-7.4, .2, 3.4], [-4.9, .5, 2.6], .34, .2, dead);
    },
    front(b) {
      for (let i = 0; i < 34; i++) { const a = i * 2.39, x = Math.cos(a) * (5.4 + R(i) * 4), z = 1.4 + Math.sin(a) * (3 + R(i, 1) * 3), h = 1.2 + R(i, 2) * 1.7; b.line([x, 0, z], [x + (b.frame & 1 ? .15 : 0) + .2, h, z], i % 3 ? '#5f6a3a' : '#8d8a50'); if (i % 5 === 0) b.spot([x + .2, h, z], .3, .7, '#6a4528'); }
      for (const [x, z, k] of [[-5.6, -1, 0], [5.4, .4, 2], [.6, 4.6, 1]] as const) { const y = 1.7 + [0, .35, .7, .35][(b.frame + k) & 3]!; b.spot([x, y, z], 1.7, 1.9, '#7dffc0', .16); b.spot([x, y, z], .8, 1.1, '#8af7c2', .55); b.spot([x, y, z], .36, .6, '#f6ffe8'); }
      mist(b, '#cfe8d2', .4, 8);
    },
  },
  barrows: {
    // The downs of the dead: green mounds, a door that should be shut, and teeth of stone in the fog.
    moves: true,
    model(m) {
      const grey = masonry(STONE, 2.2, .2), h = hills(BARROWS);
      m.ground = grass(0, .6, 11, 7, DOWN);
      m.land((x, z) => h(x, z) * (Math.abs(x) < 1.6 && z > 2 ? .2 : 1), [-11, 11, -7, 7], 5, turf(DOWN));
      // Kerb of boulders round the great barrow, and its door.
      for (let i = 0; i < 17; i++) { const a = i / 17 * Math.PI * 2, x = Math.cos(a) * 6.1, z = -.4 + Math.sin(a) * 5; if (z > 0 && Math.abs(x) < 2.6) continue; m.ball(x, .35, z, .7 + R(i) * .3, .6 + R(i, 1) * .3, .6, grey); }
      m.box(0, 0, 2.8, 3, 3.4, 1.4, black);
      for (const s of [-1, 1]) m.box(s * 1.8, 0, 3.7, 1.05, 3.6, 1.2, grey, s * .1, -s * .05);
      m.box(0, 3.4, 3.6, 5.2, 1, 1.5, grey, .04, -.04);
      m.box(2.9, 0, 5, 2, 2.7, .6, grey, .7, .16);
      for (const [x, z, t] of [[-1.9, -1.4, 4.6], [.2, -2, 5.4], [2.1, -1.2, 4], [-6.8, -3, 3.2], [6.9, -3.4, 3.6]] as const) m.box(x, h(x, z) - .4, z, 1, t * .72, .8, grey, x * .3, (R(Math.round(x * 3)) - .5) * .24);
      stones(m, [[-3.4, 5.6, .5], [5.2, 4.4, .6], [-8.4, .8, .5]], grey);
    },
    front(b) {
      if (b.frame !== 3) for (const s of [-1, 1]) b.spot([s * .42, 1.9, 3.4], .34, .24, '#8affd4');
      b.spot([0, .5, 4.4], 2.2, .7, '#8affd4', .16 + b.frame % 2 * .08);
      mist(b, '#eef6ea', .5, 14);
    },
  },
  ruinsFornost: {
    // Norbury of the Kings, now Deadmen's Dike.
    moves: true,
    model(m) {
      const old = masonry(STONE, .85, .2), dirt = first((x, z) => Math.abs(x - 1.2 + z * .1) < 1 && z > 0 ? { tones: EARTH } : null, grass(0, .6, 10.8, 6.8, DOWN));
      m.ground = dirt;
      ruin(m, -8.4, -4, 8.4, -4.4, 5, old, 3, .3);
      // The keep, open to the sky.
      const keep = openings(old, [{ x: 5, y: 2.2, w: .7, h: 1.6 }, { x: 5, y: 6, w: .7, h: 1.6 }]);
      m.post(5, 0, -1.6, 8.6, 2.7, 2.45, keep);
      for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; m.box(5 + Math.cos(a) * 2.1, 8.3, -1.6 + Math.sin(a) * 2.1, 1.5, [2.6, .4, 1, 0.2, 2.2, 3.4, 4, 3.6, 3][i]!, .8, old, -a + Math.PI / 2); }
      m.post(5, 8.55, -1.6, .1, 1.7, 1.7, black);
      // The gate between its two towers.
      m.box(-1.6, 0, 1.6, 2, 6.2, 2.2, old); m.box(3.4 - 1, 0, 1.6, 1.7, 3.4, 2.2, old, 0, .03);
      arch(m, .5, 3.4, 1.6, 1.5, old, .62, .9, 1.7);
      m.post(-6.6, 0, -.6, 6.4, 1.9, 1.7, openings(old, [{ x: -6.6, y: 3, w: .6, h: 1.4 }])); m.box(-7.3, 6.2, -1, 1.3, 1.6, 1.3, old, .5); m.box(-6, 6.2, -1.6, 1, .9, 1, old);
      ruin(m, -7, 2.6, -2.6, 2.2, 3.4, old, 5); ruin(m, 3.6, 2.2, 8.4, 3.4, 2.8, old, 8);
      stones(m, [[-4, 4.8, .7], [-2.8, 5.4, .45], [3.4, 5, .8], [6.6, 5.4, .5], [.2, 4.6, .4], [-6.4, 5, .5]], old);
      for (const [x, y, z, s] of [[-7.6, 2, 1.2, 1], [-2.4, 1, 2.9, .8], [7.4, 1, 3.8, 1], [6.9, 3.4, .3, .7]] as const) m.ball(x, y, z, s, s * 1.4, s * .5, leaves(LEAF));
    },
    front(b) { birds(b, 15); },
  },
  ruinsAnnuminas: {
    // The king's city on Lake Evendim: white columns with their feet in the water.
    moves: true,
    model(m, frame) {
      const white = masonry(MARBLE, 1, .12), wall = masonry(MARBLE, .8, .2);
      m.ground = first(pond(1, 5.6, 9.6, 3.5, frame), grass(0, -.6, 10.4, 5.4));
      m.box(-.6, 0, -1.6, 14, .8, 6.6, white); m.box(-.4, 0, 2.4, 9, .4, 1.6, white);
      // A great hall: the drum of its dome still stands on one side.
      m.post(4.4, .8, -2, 6.6, 3, 2.9, openings(wall, [{ x: 3, y: 1.4, w: 1.1, h: 3.4, arch: true }, { x: 5.4, y: 1.4, w: 1.1, h: 3.4, arch: true }]));
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, up = Math.sin(a) < .2 ? 1 : 0; if (up) for (let k = 0; k < (i > 8 ? 4 : i > 6 ? 3 : 1); k++) m.box(4.4 + Math.cos(a) * (2.7 - k * k * .16), 7.4 + k * .95, -2 + Math.sin(a) * (2.7 - k * k * .16), 1.5 - k * .16, 1.1, .6, plain(BLUE, .15), -a + Math.PI / 2); }
      m.post(4.4, 7.35, -2, .12, 2.2, 2.2, black);
      for (const [x, h, whole] of [[-6.4, 8, true], [-3.8, 8, true], [-1.2, 5, false]] as const) pillar(m, x, .8, h, .6, white, whole);
      m.box(-5.1, 8.7, .8, 4.4, 1, 1.7, white);
      for (const [x, h, whole] of [[-6.4, 8, true], [-3.8, 3.6, false], [-1.2, 7, false]] as const) pillar(m, x, -3.6, h, .55, white, whole);
      m.tube([-1.6, .7, 3.8], [2.2, .7, 4.8], .55, .5, white); m.tube([3.4, .5, 5.4], [5.2, .4, 5.8], .5, .5, white);
      ruin(m, -8.6, -4.4, 1, -4.8, 4, wall, 4);
      stones(m, [[-7.4, 3.4, .6], [-3.4, 4.4, .5], [7.6, 3, .7]], white);
      for (const [x, y, z, s] of [[-6.2, 3, 1.4, .7], [7, 3, -.6, 1], [-8, 1.4, -3.6, 1.1]] as const) m.ball(x, y, z, s, s * 1.8, s * .5, leaves(LEAF));
    },
    front(b) { birds(b, 14, 2); for (let i = 0; i < 6; i++) b.spot([-6 + i * 2.6 + (b.frame & 1) * .5, 0, 6 + i % 3 * .7], 1.5, .2, '#d8f4ee', .8); },
  },
  ruinsMoria: {
    moves: true,
    model(m, frame) {
      const old = masonry(ROCK, 1, .16);
      m.ground = (x, z) => {
        const d = Math.hypot(x, (z - 3) * 1.3); if (Math.abs(x) < 3.4 && z > 2 && z < 7.4) return d < 3.2 + frame % 2 * .5 ? { tones: FIRE, glow: .3 - d * .06 } : { tones: ROCK, push: Math.abs(z * .9 % 1) < .16 ? -.35 : -.18 };
        return patch(x, z, 0, 2.6, 9, 4.4) < 1 ? { tones: ROCK, push: (vnoise(x * 2, z * 2, 371) - .5) * .4 - .2 } : null;
      };
      m.land(clear(peaks([{ x: 0, z: -4, h: 17, r: 8.4 }, { x: -6.4, z: -2.6, h: 10, r: 5.6 }, { x: 6.6, z: -3, h: 12, r: 6 }]), 4.6, 1), [-11, 11, -11, 3], 18, crag(ROCK, 11));
      const glow = [.0, .1, .2, .08][frame]!;
      m.box(0, 0, .6, 9.4, 8.6, 3, (x, y, z, n) => {
        if (n[2] > .5) {
          const r = Math.abs(x) < 2.6 && y < 4.4 ? 0 : Math.hypot(x, y - 4.4);
          if (r < 2.6) { const deep = Math.hypot(x * .8, y - .6); return deep < 4.4 + glow * 3 ? { tones: FIRE, glow: Math.max(.02, .95 - deep * .21 + glow + (vnoise(x * 2, y * 2 + frame, 372) - .5) * .3) } : { tones: DARK, glow: .2 }; }
          if (r < 3.3) return { tones: ROCK, push: .22 };
          if (y > 7.5 && y < 7.95) return { tones: GOLD, push: -.1 };
        }
        return old(x, y, z, n);
      });
      for (const s of [-1, 1]) { pillar(m, s * 4.4, 2.8, s < 0 ? 8.8 : 5.2, .85, old, s < 0); m.box(s * 3.1, 0, 3.6, 2.5, s < 0 ? 5 : 3.2, .45, boards(WOOD, .6), s * -.9, s * .08); }
      m.tube([4.6, .7, 5.2], [7.8, .6, 4.4], .75, .75, old);
      stones(m, [[-2.6, 6, .5], [2.2, 6.4, .6], [-5.8, 4.6, .7], [5.4, 6.4, .45], [-7.4, 3.4, .6]], old);
    },
    front(b) { for (let i = 0; i < 7; i++) b.spot([-2 + (i * 7 + b.frame * 3) % 9 * .5, .6 + (i * 5 + b.frame * 2) % 7 * .8, 2.6], .25, .25, i % 2 ? '#ffe27a' : '#ff7a2a'); b.smoke([0, 7.4, 2], 3, '#3a3038'); },
  },
  ruinsErebor: {
    // The Lonely Mountain, its front gate broken, the Running River pouring out between the stone guards.
    moves: true,
    model(m, frame) {
      const old = masonry(ROCK, .8, .14);
      m.ground = (x, z) => {
        const bend = Math.sin(z * .55) * .8, d = Math.abs(x - bend);
        if (z > 1.6 && d < 1.35 + z * .06) return { tones: WATER, push: d > 1.1 + z * .06 ? .3 : vnoise(x * 2.4, z * 1.2 - frame * .5, 373) > .66 ? .4 : -.1 };
        return patch(x, z, 0, 2.2, 9.4, 4.8) < 1 ? { tones: ASH, push: (vnoise(x * 1.6, z * 1.6, 374) - .5) * .4 - .02 } : null;
      };
      m.land(clear(peaks([{ x: 0, z: -4.4, h: 20, r: 9 }, { x: -6.6, z: -2, h: 8, r: 5.4 }, { x: 6.4, z: -2, h: 9, r: 5.4 }]), 6.4, 1), [-11, 11, -12, 3], 21, crag(ROCK, 12.5));
      m.box(0, 0, .8, 7.4, 6.8, 2.6, openings(old, [{ x: 0, y: 0, w: 3.6, h: 5.2, arch: true }, { x: -2.8, y: 4.6, w: .5, h: 1 }, { x: 2.8, y: 4.6, w: .5, h: 1 }]));
      m.box(-1.6, 6.8, .8, 4.2, .9, 2.8, old); for (let i = 0; i < 3; i++) m.box(-3.2 + i * 1.5, 7.7, 1.7, .8, .8, .8, old);
      // Two dwarf-kings in stone; dragon-fire has taken one's head.
      for (const s of [-1, 1]) {
        const x = s * 5.2, z = 2.6, cut = plain(STONE, .15);
        m.box(x, 0, z, 2.8, 1.3, 2.4, old); m.post(x, 1.3, z, 4.4, 1.3, 1.05, cut); m.ball(x, 5.6, z, 1.5, 1.2, 1, cut);
        m.tube([x, 1.5, z + 1.2], [x, 5, z + 1.2], .2, .2, cut); m.box(x, 1.3, z + 1.25, 1.7, 1.1, .4, cut); for (const q of [-1, 1]) m.limb([[x + q * 1.4, 5.8, z], [x + q * 1.3, 4.6, z + .8], [x + q * .25, 4.7, z + 1.2]], .45, .32, cut);
        if (s < 0) { m.ball(x, 7.2, z + .1, .8, .85, .75, cut); m.ball(x, 6.4, z + .7, .65, 1, .4, cut); m.post(x, 7.6, z + .1, 1, .85, .2, cut); }
      }
      stones(m, [[-3, 5.2, .6], [3.6, 5.4, .75], [7.4, 4.4, .6], [-7.2, 4.6, .5], [5.6, 6.2, .4]], old);
    },
    front(b) { for (let i = 0; i < 6; i++) b.spot([-1 + R(i) * 2, 1.2 + (i % 2) * .4 + (b.frame + i) % 3 * .3, 2.6], .22, .2, '#ffd75e', b.frame === i % 4 ? 1 : .5); birds(b, 16, 2); },
  },
  mumakil: {
    moves: true,
    model(m, frame) {
      const hide = plain(HIDE, .16, 2.4), bob = [0, .2, 0, .2][frame]!, sw = [-.5, 0, .5, 0][frame]!, y = (v: number) => v + bob;
      for (const [x, z, k] of elephantLegs) { const a = (frame + k) * Math.PI / 2, f = Math.sin(a) * .8, up = Math.max(0, Math.cos(a)) * .7; m.limb([[x, y(5.2), z], [x + f * .5, 2.7 + up * .5, z], [x + f, .6 + up, z]], 1.15, .82, hide); for (let i = 0; i < 3; i++) m.ball(x + f + .45 + i * .16, .3 + up, z + .5 - i * .4, .24, .24, .24, plain(CREAM)); }
      m.ball(-.4, y(6.8), 0, 4.4, 2.9, 2.5, hide);
      m.ball(4, y(8.2), 0, 1.9, 2.1, 1.7, hide); m.ball(3.7, y(9.7), 0, 1.2, 1, 1.1, hide);
      // Great ears, a searching trunk, and the curved tusks bound with gold.
      m.ball(3, y(8), 1.7, 1.5, 1.95, .35, plain(HIDE, .1)); m.ball(5.05, y(8.9), 1.25, .22, .2, .16, black);
      m.limb([[5.4, y(7.8), 0], [6.7, y(5.8), .1], [7, y(3.4) + sw * .3, .2], [7.7 + sw, y(1.9), .3], [8.7 + sw, y(2.3), .3]], .85, .3, hide);
      const ivory: Stuff = (x) => x > 6.6 && x < 7 ? { tones: GOLD, push: .1 } : { tones: CREAM, push: .05 };
      for (const z of [1.1, -1.1]) { m.limb([[5, y(6.8), z], [6.6, y(5), z * 1.5], [8.4, y(4.5), z * 1.6], [9.9, y(5.7), z * 1.3]], .48, .1, ivory); }
      m.limb([[-4.6, y(7.2), 0], [-5.4, y(5.2), .2], [-5.5 - sw * .5, y(3.4), .2]], .24, .1, hide);
      // Scarlet cloth and the war-tower.
      m.ball(-.6, y(7), 0, 3.3, 2.95, 2.65, (x, yy, _z, n) => yy < y(5.4) ? { tones: GOLD, push: x * 2 % 1 > -.5 ? .05 : -.2 } : yy < y(6) ? { tones: GOLD } : { tones: RED, push: (Math.abs((x + 20) % 1.5 - .75) + Math.abs(yy - y(7.4)) < .5 ? .4 : 0) + n[1] * .05 });
      const wood = boards(WOOD, .55);
      m.box(-.7, y(9.3), 0, 4.6, 2.5, 3.6, (x, yy, z, n) => n[2] > .5 && yy < y(10.6) && yy > y(9.9) ? { tones: RED, push: x * 1.4 % 1 > -.5 ? .1 : -.05 } : wood(x, yy, z, n));
      for (const x of [-2.7, 1.3]) for (const z of [-1.6, 1.6]) m.post(x, y(11.6), z, 2.6, .18, .16, plain(WOOD));
      for (const [x, z] of [[-1.7, .6], [.2, .8], [-.7, -.7]] as const) { m.post(x, y(11.2), z, 1.7, .55, .4, plain(RED)); m.ball(x, y(13.3), z, .4, .45, .4, plain(FUR)); m.tube([x + .5, y(11.4), z + .3], [x + .8, y(15), z + .3], .1, .06, plain(WOOD)); }
      m.roof(-.7, y(14.2), 0, 5.6, 1.7, 4.6, (x, yy) => ({ tones: (Math.floor((x + 20) * 1.1) & 1) ? RED : GOLD, push: yy < y(14.5) ? -.12 : 0 }), 2);
      m.tube([-.7, y(15.7), 0], [-.7, y(18.3), 0], .13, .1, plain(WOOD));
      for (let i = 0; i < 4; i++) m.box(-1.3 - i * .7, y(16.7) + Math.sin(frame * Math.PI / 2 + i) * .2, 0, .8, 1.3 - i * .22, .14, plain(RED));
    },
  },
  caravan: {
    moves: true,
    model(m, frame) {
      camel(m, -6.6, -2.8, 1.08, frame + 1, BLUE, false);
      camel(m, .4, -.6, 1.25, frame, tones('#3b2a12 #6a4c1e #9c7430 #cba04a #ecc977'), true);
      camel(m, 6.6, 3.2, 1.2, frame + 2, tones('#2d1530 #50264e #7a3d6e #a75f8d #d490af'), false);
      const sw = Math.sin(frame * Math.PI / 2) * .3;
      folk(m, 1.8, 5.2, 4.6, CREAM); m.tube([2.7, 0, 5.6], [2.7 + sw * .3, 5.2, 5.6], .13, .11, plain(WOOD));
    },
    front(b) { b.line([-2.2, 5.6, -2.8], [-1.9, 4.4, -.6], '#4a2f1a'); b.line([5, 6.6, -.4], [4.4, 4.4, 3], '#4a2f1a'); for (let i = 0; i < 6; i++) b.spot([-9 + i * 2.6 - b.frame * .3, .2 + i % 2 * .2, 3 - i * .1], 1 + i % 3 * .3, .4, '#ecd6a4', .45); },
  },
  chariot: {
    moves: true,
    model(m, frame) {
      horse(m, 4.6, -1.7, 1, frame, GREY); horse(m, 4.2, .9, 1, frame + 1, HORSE);
      const x = -3.4, wheel = (z: number) => m.ball(x, 2, z, 2, 2, .22, (a, y) => {
        const dx = a - x, dy = y - 2, r = Math.hypot(dx, dy), t = (Math.atan2(dy, dx) - frame * Math.PI / 16 + 9) % (Math.PI / 4);
        return r > 1.55 ? { tones: GOLD, push: r > 1.8 ? -.25 : .05 } : r < .42 ? { tones: GOLD, push: .1 } : t < .2 || t > Math.PI / 4 - .06 ? { tones: WOOD, push: .15 } : { tones: DARK, glow: .4 };
      });
      wheel(-1.9);
      const panel: Stuff = (a, y, z, n) => y > 4.4 ? { tones: GOLD } : Math.hypot(a - x, (y - 3.3)) < .7 && n[2] > .5 ? { tones: GOLD, push: .1 } : { tones: RED, push: (vnoise(a * 2, y * 2 + z, 381) - .5) * .14 };
      m.box(x, 1.8, 0, 3.6, .4, 3, boards(WOOD, .5)); m.box(x + .2, 2.1, 1.35, 3.2, 2.6, .3, panel); m.box(x + .2, 2.1, -1.35, 3.2, 2.6, .3, panel); m.box(x + 1.7, 2.1, 0, .3, 3.1, 3, panel);
      m.tube([x + 1.6, 2.1, -.4], [5.6, 3.2, -.4], .2, .16, plain(WOOD)); m.tube([5.4, 3.9, -2.4], [5.4, 3.9, 1.6], .18, .18, plain(GOLD));
      wheel(1.8);
      // Driver and spearman of Rhûn.
      for (const [dx, dz, t] of [[.6, .3, BLUE], [-.9, -.2, RED]] as const) { m.post(x + dx, 2.2, dz, 3.6, .75, .6, plain(t)); m.ball(x + dx, 6.6, dz, .5, .55, .5, skin); m.post(x + dx, 6.7, dz, 1, .62, .1, plain(GOLD)); }
      m.limb([[x + .9, 5.4, .7], [x + 2, 4.6, .8]], .3, .2, plain(BLUE)); m.limb([[x - 1, 5.4, .3], [x - .6, 6.4, 1]], .3, .2, plain(RED));
      m.tube([x - 2.2, 5.4, 1], [x + 3.4, 8, 1], .12, .1, plain(WOOD)); m.post(x + 3.4, 7.8, 1, .9, .24, 0, plain(GREY));
      m.tube([x - 1.7, 2.2, -1], [x - 1.7, 11, -1], .14, .12, plain(WOOD));
      for (let i = 0; i < 5; i++) m.box(x - 2.2 - i * .75, 8.7 + Math.sin(frame * Math.PI / 2 + i * .9) * .25, -1, .8, 2.1 - i * .3, .14, plain(RED));
    },
    front(b) { for (const z of [.2, 1.3]) b.line([-1.4, 4.7, .8], [6.8, 5.2, z - .6], '#2c1a10'); for (let i = 0; i < 9; i++) b.spot([-6 - i * .55 - b.frame * .25, .3 + (i * 3 + b.frame) % 4 * .35, 2 - i % 3], .9 + i % 3 * .5, .7, '#e4cd9c', .5 - i * .035); },
  },
  amonSul: {
    // Weathertop: a lone hill, its watchtower burnt to a ring of broken teeth, and the old road winding up.
    moves: true,
    model(m) {
      const cone = (x: number, z: number) => { const d = Math.hypot(x, z * 1.15), a = Math.atan2(z, x); return Math.min(7.4, (10.2 - d) * 1.16 + Math.sin(a * 5 + d) * .35 * Math.min(1, Math.max(0, d - 3.6))) + (vnoise(x, z, 383) - .5) * .5; };
      m.land(cone, [-10.4, 10.4, -9, 9], 8.8, (x, y, z, n) => {
        const a = Math.atan2(z, x), coil = Math.abs(((y * .33 + a / (Math.PI * 2)) % 1 + 1) % 1 - .5);
        if (y < 7.7 && coil < .055 && z > -2) return { tones: EARTH, push: .16 };
        return n[1] < .62 && vnoise(x * 1.4, y * 1.1, 384) > .68 ? { tones: STONE, push: -.08 } : turf(DOWN)(x, y, z, n);
      });
      const old = masonry(STONE, .75, .2);
      for (let i = 0; i < 15; i++) { const a = i / 15 * Math.PI * 2 + .1, h = Math.sin(a) < 0 ? 1.6 + R(i, 4) * 4 : .5 + R(i, 4) * .9; if (i === 4) continue; m.box(Math.cos(a) * 3.2, 7, Math.sin(a) * 2.8, 1.35, h, .75, old, -a + Math.PI / 2); }
      m.box(-1.5, 7, -2.6, 1.1, 5.6, .9, old, .1, .04); m.box(2.4, 7, -1.9, 1, 3.8, .8, old, -.4);
      stones(m, [[-7, 5.6, .6], [6.6, 5.6, .7], [3.4, 7.6, .5]], old);
    },
    front(b) { birds(b, 16); },
  },
  webTunnel: {
    // Torech Ungol: the cleft under the pass, hung with old web, and She who comes out of it.
    moves: true,
    model(m, frame) {
      m.ground = (x, z) => patch(x, z, 0, 3.4, 8.6, 4.4) < 1 ? { tones: ASH, push: (vnoise(x * 2, z * 2, 391) - .5) * .4 - .22 } : null;
      const black2 = tones('#0d0b13 #191621 #2a2531 #413944 #5f5359 #857570 #b39f8c');
      m.land(peaks([{ x: -5, z: -2.8, h: 14, r: 6.4 }, { x: 5, z: -3, h: 17, r: 6.6 }, { x: 0, z: -4, h: 10, r: 6 }, { x: -8.4, z: 0, h: 6, r: 3.4 }, { x: 8.4, z: .4, h: 5.4, r: 3.4 }], 1.4), [-11.5, 11.5, -10, 4], 18, crag(black2));
      m.ball(0, 1.4, .4, 4.4, 5.8, 2.2, (x, y, _z, n) => n[2] > .1 && Math.hypot(x / 3.7, (y - 1.4) / 5) < 1 ? { tones: DARK, glow: .1 + Math.max(0, 1 - Math.hypot(x, y - 2) / 5) * .3 } : { tones: black2, push: .1 });
      for (const s of [-1, 1]) m.post(s * 4.6, 0, 2, 7.4 - s, 1.2, .1, crag(black2));
      for (const [x, z] of [[-3, 5.4], [3.6, 5.8], [5.6, 4.6]] as const) { m.ball(x, .4, z, .5, .48, .5, plain(CREAM)); m.tube([x + .6, .15, z + .4], [x + 1.8, .15, z + .1], .15, .15, plain(CREAM)); }
      spider(m, 0, 0, 3.4, 1.3, frame);
    },
    front(b) {
      for (const s of [-1, 1]) for (let i = 0; i < 5; i++) b.line([s * (4.2 - i * .1), 7 - i, 2.6], [s * (.6 + i * .7), 7.6 - i * i * .22, 2.6], '#d8d4dc', .7);
      for (let i = 0; i < 4; i++) { const y = 7.2 - i * 1; b.line([-3.4 - i * .1, y, 2.7], [0, y - .8, 2.7], '#d8d4dc', .5); b.line([0, y - .8, 2.7], [3.4 + i * .1, y, 2.7], '#d8d4dc', .5); }
    },
  },
  shipwreck: {
    // Her back broken on a rock, ribs bare to the weather.
    moves: true,
    behind(b) { for (let i = 0; i < 9; i++) b.line([-1.9 + i * .33, 11.3 - i * .13, 0], [-1 + i * .42 + (b.frame & 1) * .15, 7 - i % 3 * 1.3, .6], '#cdb78c'); },
    model(m, frame) {
      m.shadow = false;
      m.ground = (x, z) => { const d = patch(x, z, 0, 1.4, 10, 4.2, .3); if (d > 1) return null; const w = vnoise(x * 1.2 + frame * .3, z * 3 - frame * .2, 392); return d > .84 || w > .66 ? { tones: MARBLE, glow: .84 } : { tones: WATER, push: (w - .5) * .5 }; };
      const plank = boards(WOOD, .5, true), beam = plain(WOOD, .2), LONG = 8.6;
      /** A point on the hull: s along it, q from keel (0) to rail (1), on the near (+1) or far side. */
      const hull = (s: number, q: number, side: number): V => {
        const wide = (1 - Math.abs(s) ** 2.4) * 2.5 * Math.sqrt(q), aft = s < .1, sag = aft ? (s - .1) * -2.2 : (s - .1) * 1.6;
        return [s * LONG + (aft ? 0 : .7), .1 - 1.2 + q * 3.1 + sag + Math.abs(s) ** 3 * 2.2, side * wide + 1];
      };
      for (const side of [-1, 1]) for (let k = 1; k <= 5; k++) for (let i = -8; i < 8; i++) {
        const a = i / 8, b = (i + 1) / 8;
        if (i === 0 || i === 1 && k > 1 || i === 2 && k > 2 || side > 0 && i === 3 && k > 3 || i === -1 && k > 3) continue;
        m.tube(hull(a, k / 5, side), hull(b, k / 5, side), .4, .4, k === 5 ? beam : plank);
      }
      for (let i = -6; i <= 6; i++) for (const side of [-1, 1]) m.limb([hull(i / 8, .05, side), hull(i / 8, .5, side), hull(i / 8, 1.12, side)], .22, .17, beam);
      m.limb([[-LONG, 3.2, 1], [-LONG - .8, 5.4, 1], [-LONG - .3, 6.6, 1], [-LONG + .6, 6.4, 1]], .42, .24, beam);
      m.limb([[-1, 0, .8], [-2.2, 6.4, .5], [-3, 12.4, .2]], .4, .24, beam); m.tube([-5.4, 9.6, .3], [1.8, 11.9, .2], .22, .18, beam);
      m.ball(1, .2, 2.4, 1.7, 1.3, 1.1, crag()); m.ball(3, .1, 3.6, 1.1, .8, .8, crag()); m.ball(-6.6, .1, 4.2, .9, .6, .7, crag());
    },
    front(b) { for (let i = 0; i < 7; i++) b.spot([-7 + i * 2.3 + Math.sin(b.frame * Math.PI / 2 + i) * .4, 0, 4.4 + i % 3 * .5], 1.6, .22, '#e6fbf2', .9); birds(b, 14, 2); },
  },
  snowCaves: {
    // The Ettenmoors: a hole in the fells, a fire inside and bones outside.
    moves: true,
    behind: grove([[-8.8, -2.6, 7.5, 'frost', true], [8.8, -3, 8.5, 'frost', true], [-6.6, -6, 8, 'frost', true]]),
    model(m) {
      m.ground = (x, z) => patch(x, z, 0, 2, 10, 5.4) < 1 ? { tones: SNOW, push: (vnoise(x * 1.2, z * 1.5, 393) - .5) * .3 } : null;
      m.land(peaks([{ x: -1.6, z: -3, h: 13, r: 7 }, { x: 4.8, z: -3.4, h: 15.5, r: 6.4 }, { x: -6.6, z: -1, h: 6.6, r: 4 }, { x: 8.2, z: -.4, h: 5, r: 3.4 }]), [-11, 11, -10, 4], 17, crag(ROCK, 3.6));
      m.ball(-.6, 1.2, 1.4, 3.9, 4, 2, (x, y, z, n) => Math.hypot((x + .6) / 2.7, (y - .8) / 3.2) < 1 && n[2] > 0 ? { tones: FIRE, glow: Math.max(0, .5 - Math.hypot(x + .6, y - .4) * .17) } : n[1] > .5 ? { tones: SNOW, push: .1 } : crag()(x, y, z, n));
      for (const [x, z, s] of [[-4.8, 3, 1.3], [3.7, 3.2, 1.2], [5.4, 3.6, .8]] as const) m.ball(x, s * .5, z, s, s * .9, s * .8, (a, y, c, n) => n[1] > .55 ? { tones: SNOW, push: .1 } : crag()(a, y, c, n));
      for (const [x, z] of [[-2, 4.8], [1.4, 5.2]] as const) { m.ball(x, .4, z, .42, .4, .4, plain(CREAM)); m.tube([x + .5, .15, z + .3], [x + 1.7, .15, z], .14, .14, plain(CREAM)); }
    },
    front(b) { if (b.frame !== 3) for (const s of [-1, 1]) b.spot([-.6 + s * .5 + (b.frame - 1) * .2, 2.4, 3.4], .3, .22, '#fff0a0'); for (let i = 0; i < 26; i++) b.spot([R(i, 20) * 19 - 9.5, 14 - (R(i, 21) * 14 + b.frame * 3.5) % 14, 2], .2, .2, '#ffffff', .9); },
  },
  trollCave: {
    // William, Bert and Tom, caught by the dawn beside their cold fire.
    behind: grove([[-8.8, -4, 10, 'olive'], [8.8, -4.4, 11], [-5.4, -7, 11], [6, -7.2, 10, 'olive']]),
    model(m) {
      m.ground = first((x, z) => { const d = Math.hypot(x - .4, (z - 4.6) * 1.2); return d < 1.5 ? { tones: DARK, glow: .4 + R(Math.floor(x * 3), Math.floor(z * 3)) * .5 } : patch(x, z, .4, 4, 5.4, 2.8) < 1 ? { tones: EARTH, push: -.05 } : null; }, grass(0, 1, 10.4, 6.4));
      m.land(hills([{ x: 1, z: -6, h: 7.4, r: 7.4 }, { x: -7, z: -6, h: 4.4, r: 4.6 }, { x: 8, z: -5.6, h: 4.6, r: 4.4 }]), [-11.6, 12.4, -13, 1.4], 8, (x, y, z, n) => n[1] > .62 ? turf()(x, y, z, n) : crag()(x, y, z, n));
      m.ball(2.3, 1.2, -1.6, 2.6, 3.4, 1.8, (x, y, z, n) => n[2] > .1 && Math.hypot((x - 2.3) / 1.9, (y - .8) / 2.8) < 1 ? { tones: DARK, glow: .2 } : crag()(x, y, z, n));
      const stone: Stuff = (x, y, z, n) => vnoise(x * 1.1, y * 1.1 + z, 394) > .62 && n[1] > .1 ? turf()(x, y, z, n) : { tones: STONE, push: (vnoise(x * 2, y * 2 + z, 395) - .5) * .3 + .03 };
      const troll = (x: number, z: number, s: number, lean: number, arm: number) => {
        const p = (a: number, b: number, c = 0): V => [x + (a + lean * b * .12) * s, b * s, z + c * s];
        for (const q of [-1, 1]) { m.limb([p(q * .9, 3), p(q * 1.15, 1.6, .3), p(q * 1.1, .3, .1)], .85 * s, .6 * s, stone); m.ball(...p(q * 1.15, .3, .5), .75 * s, .4 * s, .9 * s, stone); }
        m.ball(...p(0, 3.9, .2), 1.8 * s, 1.7 * s, 1.5 * s, stone); m.ball(...p(0, 5.7), 2 * s, 1.4 * s, 1.3 * s, stone);
        m.ball(...p(lean * .4, 7.3, .7), .95 * s, 1 * s, .95 * s, (a, b, c, n) => { const fx = (a - p(lean * .4, 7.3)[0]) / s, fy = b / s; return n[2] > .3 && (Math.abs(fy - 7.5) < .16 && Math.abs(Math.abs(fx) - .4) < .2 || Math.abs(fy - 6.85) < .12 && Math.abs(fx) < .45) ? { tones: DARK, glow: .5 } : stone(a, b, c, n); });
        m.ball(...p(lean * .4, 7.2, 1.6), .32 * s, .4 * s, .32 * s, stone); for (const q of [-1, 1]) m.ball(...p(lean * .4 + q, 7.3, .5), .3 * s, .42 * s, .2 * s, stone);
        m.limb([p(-1.8, 6), p(-2.7, 4.3, .4), p(-2.5, 2.4, .9)], .75 * s, .6 * s, stone);
        m.limb([p(1.8, 6), p(2.9, 5.2 + arm * .4, .5), p(2.8 + arm * .3, 3.4 + arm * 3.2, 1.2)], .75 * s, .6 * s, stone);
      };
      troll(-6.2, 1.8, 1.16, .8, 0); troll(6.4, 1.6, 1.24, -.9, 1); troll(-1.3, .2, 1.1, .3, .55);
      for (let i = 0; i < 5; i++) { const a = i * 1.3; m.tube([.4 + Math.cos(a) * 1.3, .15, 4.6 + Math.sin(a)], [.4, .6, 4.6], .2, .14, plain(tones('#0c0a0c #1a1616 #2c2624 #453b35'))); }
    },
  },
  whiteTowers: {
    // The Tower Hills. The tallest looks to the sea and holds a seeing-stone.
    moves: true,
    behind: grove([[-9, -3, 6], [9, -3.4, 6.5, 'olive']]),
    model(m) {
      m.ground = grass(0, 1, 10.6, 6.6);
      m.land(hills([{ x: .4, z: -1.6, h: 4.4, r: 7 }, { x: -6.2, z: 1, h: 2.8, r: 4.8 }, { x: 6.4, z: 1.2, h: 2.6, r: 4.6 }]), [-11, 11, -9, 7], 5, turf());
      const tower = (x: number, y: number, z: number, h: number, r: number) => {
        const white = masonry(MARBLE, .9, .06), slits: { x: number; y: number; w: number; h: number; arch: boolean; glow?: boolean }[] = [{ x, y: y + .4, w: r * .8, h: 1.9, arch: true }];
        for (let i = 1; i < 4; i++) slits.push({ x: x - r * .1, y: y + h * (.16 + i * .2), w: .36, h: 1, arch: true });
        m.post(x, y - .6, z, 1.6, r * 1.45, r * 1.15, white);
        m.post(x, y, z, h, r * 1.08, r * .74, openings(white, slits));
        m.post(x, y + h * .55, z, .4, r * 1.06, r * 1.06, white);
        m.post(x, y + h - .5, z, .8, r * .8, r * 1.25, white); m.post(x, y + h + .3, z, .4, r * 1.25, r * 1.25, white);
        m.post(x, y + h + .6, z, 1.7, r * .68, r * .66, openings(white, [{ x: x - .2, y: y + h + .9, w: .7, h: 1.2, arch: true, glow: true }]));
        m.post(x, y + h + 2.2, z, 3, r * 1.02, 0, (a, b, c, n) => ({ tones: BLUE, push: (vnoise(a * 4, b * .7 + c, 396) - .5) * .2 + n[1] * .1 }));
        m.tube([x, y + h + 5, z], [x, y + h + 6, z], .1, .06, plain(GOLD));
      };
      tower(-6, 2.5, .6, 6.8, 1.25); tower(6.2, 2.3, .8, 7.8, 1.25); tower(.4, 4.1, -1.8, 12, 1.6);
    },
    front(b) { const [x, y, z] = ([[-6, 15.4, .6], [.4, 22.2, -1.8], [6.2, 16.2, .8]] as const)[b.frame % 3]!; b.spot([x, y, z], .3, 1.7, '#fff6c4', .9); b.spot([x, y, z], 1.7, .3, '#fff6c4', .9); },
  },
  ruinsEregion: {
    // Ost-in-Edhil: slender elven work among the holly.
    moves: true,
    behind: grove([[-8.4, -4.4, 9, 'gloom'], [8.6, -4, 9, 'green']]),
    model(m) {
      const white = masonry(MARBLE, .9, .12);
      m.ground = first((x, z) => Math.hypot(x, (z + .4) * 1.15) < 5.4 ? { tones: MARBLE, push: Math.abs(Math.hypot(x, z * 1.15) % 1.6 - .8) < .12 || Math.abs(Math.atan2(z, x) * 4 % 1) < .1 ? -.3 : -.12 - (vnoise(x, z, 397) > .62 ? .3 : 0) } : null, grass(0, .8, 10.6, 6.6));
      for (const x of [-3, 3]) pillar(m, x, -3, 7, .62, white);
      arch(m, 0, 7.7, -3, 3, white, 1, .8, 1.1); arch(m, 0, 7.9, -3, 2, white, .34, .4, .6);
      pillar(m, -5.4, 1, 6.6, .55, white); pillar(m, 5.4, .8, 3.4, .55, white, false); pillar(m, -2.8, 3.6, 2.2, .5, white, false);
      arch(m, -8, 7.2, .4, 2.6, white, 0); m.box(-5.4, 7.2, .4, 1.4, .8, 2.4, white, 0, .06);
      m.tube([2, .5, 4.6], [6.4, .5, 3.6], .55, .5, white); m.tube([.2, .4, 5.4], [1.4, .4, 5.2], .5, .5, white);
      // The forge of the smiths, cold.
      m.post(0, 0, -.2, 1.1, 1.2, 1, white); m.box(0, 1.1, -.2, 1.9, .5, .9, plain(GREY));
      const holly: Stuff = (x, y, z, n) => hash2(Math.floor(x * 2.2), Math.floor((y - z) * 2.2), 9) < .09 ? { tones: RED, glow: .68 } : leaves(GLOOM)(x, y, z, n);
      for (const [x, z, s] of [[-7, 3.6, 1.5], [7.6, 1.8, 1.6], [4.4, -3.4, 1.3], [-4.6, -3.2, 1.4], [8, 4.4, 1], [-4.8, 5.4, .9]] as const) { m.ball(x, s * .75, z, s, s * 1.1, s * .9, holly); m.ball(x + s * .5, s * .5, z + .3, s * .7, s * .7, s * .7, holly); }
      for (let i = 0; i < 8; i++) m.ball(-3 + Math.sin(i * 1.1) * .45, .8 + i * .75, -2.45, .4, .42, .3, leaves(LEAF));
      stones(m, [[-.8, 6, .4], [3.4, 6, .5], [-6.6, 5.6, .4]], white);
    },
    front(b) { for (let i = 0; i < 7; i++) { const f = ((i * 3 + b.frame) % 8) / 8; b.spot([-5 + i * 1.7 + Math.sin(f * 6), 10 * (1 - f), 1], .26, .26, i % 2 ? '#ffda56' : '#d8f0a0'); } },
  },
  mountDoom: {
    // Orodruin: a great cone of ash with its head blown off, fire in the crater and down the gullies. The crater sits
    // where ambience.ts lights its glow, the plume and the fountains.
    moves: true,
    model(m, frame) {
      const SLAG = tones('#120c12 #1f141b #331f26 #4d2d2f #704038 #965a45 #bf8360'), top = 9.8;
      const cone = (x: number, z: number) => {
        const d = Math.hypot(x, z * 1.1), a = Math.atan2(z, x);
        if (d < 2.3) return top - 2.6 + d * .5;
        const rib = Math.abs(Math.sin(a * 4 + d * .35)) * .9 + Math.abs(Math.sin(a * 11 - d * .8)) * .35, k = Math.max(0, 1 - (d - 2.3) / 7.7);
        return Math.min(top - (z > 0 ? .7 : 0) + Math.sin(a * 7) * .35, k ** 1.45 * (top + .8)) - rib * Math.min(1, (d - 2.3) * .4) * Math.min(1, k * 3) + (vnoise(x * 1.1, z * 1.1, 411) - .5) * .7 * Math.min(1, k * 4);
      };
      /** How far a point is from one of the lava streams, which wander down the southern side. */
      const stream = (x: number, z: number) => {
        let near = 9;
        for (const [lean, end] of [[-.62, 8.6], [.06, 6.4], [.7, 9.2]] as const) if (z > 0 && z < end) near = Math.min(near, Math.abs(x - z * lean - Math.sin(z * 1.3 + lean * 5) * .45) - .1 - z * .03);
        return near;
      };
      m.ground = (x, z) => {
        const d = patch(x, z, 0, 0, 11.4, 9.6, .22);
        if (d > 1) return null;
        const crack = Math.abs(vnoise(x * .7, z * .9, 412) - .5);
        return crack < .02 && d > .6 ? { tones: FIRE, glow: .4 + frame % 2 * .08 } : { tones: SLAG, push: (vnoise(x * 1.6, z * 1.6, 413) - .5) * .3 - .2 };
      };
      m.land(cone, [-10.6, 10.6, -9.6, 9.6], top + 1, (x, y, z, n) => {
        const d = Math.hypot(x, z * 1.1);
        if (d < 2.5 && y < top - .9) return { tones: FIRE, glow: .5 + vnoise(x * 1.4 + frame * .4, z * 1.4, 414) * .5 };
        const q = stream(x, z);
        if (q < .22) return { tones: FIRE, glow: .78 - z * .045 + (vnoise(x * 2, z * 2 - frame * .5, 415) - .5) * .4 };
        if (q < .6) return { tones: FIRE, glow: .1 };
        return { tones: SLAG, push: (vnoise(x * 1.8, y * .9 - z * .5, 416) - .5) * .32 + (n[1] < .5 ? -.05 : .04) + (d < 3.4 ? .12 : 0) };
      });
    },
  },
  lake: {
    // A still mountain tarn that keeps the stars, ringed with rock and pine.
    moves: true,
    behind: grove([[-7.6, -4.6, 10, 'pine', true], [-4.6, -6, 11, 'pine', true], [4.8, -6, 12, 'pine', true], [8, -4.4, 9.5, 'pine', true], [0, -7, 9, 'pine', true]]),
    model(m, frame) {
      const DEEP = tones('#0c1c38 #11294c #183a62 #225179 #32708f #56a0ac #a2dcd4');
      m.ground = (x, z) => {
        const d = patch(x, z, 0, .8, 7.8, 5.2, .22);
        if (d > 1.2) return null;
        if (d > 1.05) return { tones: TURF, push: -.12 }; if (d > 1) return { tones: STONE, push: -.12 };
        // The far peaks stand upside down in the water.
        const peak = Math.max(3.4 - Math.abs(x + 2) * 1.2, 4.6 - Math.abs(x - 2) * 1.3) + (vnoise(x * 2, z + frame * .2, 398) - .5), mirrored = z + 3 < peak;
        const ring = vnoise(x * .9, z * 5 + frame * .3, 399);
        return { tones: DEEP, push: d > .93 ? .24 : mirrored ? .12 - (ring > .7 ? .14 : 0) : ring > .82 ? .16 : -.3 + (z + 3) * .02 };
      };
      for (let i = 0; i < 15; i++) { const a = i / 15 * Math.PI * 2 + R(i) * .3, s = .55 + R(i, 1) * .7; if (i > 2 && i < 6) continue; m.ball(Math.cos(a) * 8, s * .3, .8 + Math.sin(a) * 5.4, s * 1.2, s, s, (x, y, z, n) => n[1] > .75 && i % 3 === 0 ? turf()(x, y, z, n) : crag()(x, y, z, n)); }
      m.box(6.6, 0, -2.6, .9, 4, .8, masonry(STONE, 1.3), .3, .05);
    },
    front(b) {
      for (let i = 0; i < 7; i++) if ((i + b.frame) % 4) b.spot([-4 + R(i, 30) * 9, 0, .6 + R(i, 31) * 3.6], .24, .24, '#f4fbff');
      for (const [x, z] of [[-6.4, 3.8], [5.8, 4.4]] as const) for (let i = 0; i < 5; i++) b.line([x + i * .4, 0, z], [x + i * .4 + .2 + (b.frame & 1) * .1, 1.4 + i % 3 * .5, z], '#6f8a3a');
    },
  },
  gollumLake: {
    // Cut open to look inside: the black water under the mountain, an island, a small boat and two pale eyes.
    moves: true,
    model(m, frame) {
      const COLD = tones('#1a1a28 #29293a #3e3c4c #58545e #7b7472 #a39888 #cdbfa4'), DEEP = tones('#060a12 #0a121e #0f1d2c #17303f #265060 #4d8790');
      m.ground = (x, z) => {
        const d = patch(x, z, 0, 1.4, 7.8, 5, .14);
        if (d > 1.14) return null; if (d > 1) return { tones: COLD, push: -.1 };
        const w = vnoise(x * .8, z * 5 + frame * .25, 401), ripple = Math.abs(Math.hypot(x - 1, (z - 2.2) * 1.8) % 1.5 - frame * .35);
        return { tones: DEEP, push: d > .92 ? .1 : ripple < .1 && Math.hypot(x - 1, z - 2.2) < 4 ? .14 : w > .78 ? .1 : -.34 };
      };
      const h = peaks([{ x: 0, z: -5, h: 12, r: 9.4 }, { x: -7, z: -3, h: 10, r: 5.4 }, { x: 7, z: -3, h: 9.6, r: 5.4 }], 1.2);
      m.land((x, z) => Math.hypot(x / 7.4, (z - 1.4) / 5.4) < 1 ? 0 : h(x, z), [-11.4, 11.4, -11, 2.4], 13, (x, y, z, n) => { const l = crag(COLD)(x, y, z, n); return Math.hypot(x / 8.2, (z - 1.4) / 6) < 1.05 ? { ...l, push: (l.push ?? 0) - .22 } : l; });
      // The roof that is left, with its stone teeth.
      for (let i = 0; i < 9; i++) { const t = i / 8, x = -6.8 + t * 13.6; m.ball(x, 7.6 + Math.sin(t * Math.PI) * 2, -.8 - Math.sin(t * Math.PI) * 1, 1.6, 1.25, 1.8, crag(COLD)); if (i % 2 || i === 4) { const long = 1.4 + R(i, 3) * 2; m.tube([x, 7 + Math.sin(t * Math.PI) * 1.8, -.2], [x, 7 + Math.sin(t * Math.PI) * 1.8 - long, -.2], .5, .06, crag(COLD)); } }
      for (const [x, z, t] of [[-6, 3.4, 2], [6.6, 2.8, 2.6], [5.6, 4.4, 1.2], [-7, 1.6, 1.4]] as const) m.post(x, 0, z, t, .6, .05, crag(COLD));
      m.ball(-2.8, 0, -.2, 2.4, .85, 1.4, crag(COLD));
      const pale = plain(tones('#35443c #55685a #7d9180 #a9b9a0 #d5dfc0'));
      m.ball(-2.8, 1.4, 0, .75, .7, .6, pale); m.ball(-2.4, 2.35, .3, .55, .52, .5, pale); m.limb([[-2.4, 1.6, .4], [-1.8, 1.1, .7], [-1.6, .8, .8]], .2, .12, pale); m.limb([[-3.2, 1.2, .3], [-3.5, 1.7, .7], [-3.6, .9, .9]], .24, .14, pale);
      for (const s of [-.1, .5]) m.tube([1, .35, 2.2 + s], [3.6, .45, 2 + s], .28, .2, plain(WOOD));
    },
    front(b) { if (b.frame !== 3) for (const s of [-1, 1]) b.spot([-2.3 + s * .22, 2.45, .85], .26, .26, '#e8ffa0'); b.spot([-2.4, 0, 2.6], 1.2, .2, '#e8ffa0', .25); },
  },
};
