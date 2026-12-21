import type { Px } from './sprites';

/**
 * Ground relief and scenery for the map tiles, shaded one pixel at a time.
 * Light falls from the upper left and is dithered into short colour ramps.
 */
type RGB = readonly [number, number, number];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const dither = (x: number, y: number) => (BAYER[(y & 3) * 4 + (x & 3)]! + .5) / 16 - .5;
const rgb = (c: string): RGB => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) as unknown as RGB;
const pick = <T>(ramp: readonly T[], light: number, x: number, y: number): T =>
  ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor((light + dither(x, y) * .8 / ramp.length) * ramp.length)))]!;
const spot = (x: number, y: number, seed: number) => {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 17.3) * 43758.5453;
  return n - Math.floor(n);
};

const SAND = ['#b9683a', '#d18346', '#e59f58', '#f3b96f', '#ffd692'].map(rgb);
const MIRE = ['#1f3a3c', '#2a4f4e', '#3b6a62', '#6d9d88'].map(rgb);
const BASALT = ['#1d1519', '#2c2024', '#3d2b2d', '#533836'].map(rgb);
const LAVA = ['#7d2014', '#c73a14', '#ff7a1c', '#ffd35c'].map(rgb);
const BOG = rgb('#26372a');

type Noise = (u: number, v: number, seed: number) => number;

/** Relief that covers the whole tile. Undefined leaves the plain dithered ground. `edge` runs 0 at the centre to 1 at the border. */
export function relief(kind: string, style: string, u: number, v: number, x: number, y: number, edge: number, variant: number, noise: Noise): RGB | undefined {
  const calm = Math.max(0, Math.min(1, (1 - edge) * 5));
  if (kind === 'desert') {
    // Wind-cut dunes: a long sunlit back, a crisp crest, then a short slip face.
    const drift = v * 2.7 + u * .55 + noise(u * 1.5 + variant * 5, v * 1.5, 7) * 1.7;
    const t = drift - Math.floor(drift);
    const light = t < .68 ? .4 + t * .62 : .95 - (t - .68) * 2.9;
    const ripple = Math.sin((drift * 11 + u * 3) * 2.2) * .045;
    return pick(SAND, .56 + (Math.max(.24, light) - .56 + ripple) * calm, x, y);
  }
  if (kind === 'swamp') {
    const depth = noise(u * 1.9 + variant * 9, v * 3.1, 31) * .72 + noise(u * 6, v * 9, 32) * .28 - (1 - calm) * .4;
    if (depth > .55) {
      const glint = Math.sin(v * 46 + u * 5) > .86 && noise(u * 3, v * 14, 5) > .52;
      return glint ? MIRE[3] : pick(MIRE.slice(0, 3), 1.35 - depth * 1.3, x, y);
    }
    return depth > .515 ? BOG : undefined;
  }
  if (kind === 'wasteland' && style !== 'ash') {
    // Cooling crust. Only the seams near the hottest ground still glow.
    let first = 9, second = 9, id = 0;
    const su = u * 2.5 + 40, sv = v * 3.1 + 40;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cu = Math.floor(su) + i, cv = Math.floor(sv) + j;
      const du = cu + spot(cu, cv, variant) - su, dv = cv + spot(cv, cu, variant + 3) - sv;
      const d = Math.hypot(du, dv);
      if (d < first) { second = first; first = d; id = spot(cu, cv, 9); } else if (d < second) second = d;
    }
    const seam = second - first;
    const heat = noise(u * 1.5 + variant * 4, v * 1.5, 77) * calm;
    if (heat > .48 && seam < .15) return pick(LAVA, 1 - seam * 6.4 + (heat - .6), x, y);
    if (seam < .06) return BASALT[0];
    if (heat > .48 && seam < .25) return pick([BASALT[2]!, rgb('#702b20')], .8 - (seam - .15) * 6, x, y);
    return pick(BASALT, .32 + id * .42 + (noise(u * 8, v * 8, 4) - .5) * .5, x, y);
  }
  return undefined;
}

export interface Site {
  p: Px; ox: number; oy: number; R: number; u: number; wind: number; small: boolean;
  rnd(): number;
  scatter(n: number, lim: number): [number, number][];
}
type Blob = readonly [x: number, y: number, r: number];

const LEAVES = {
  green: ['#17331f', '#24502a', '#397034', '#5c933b', '#92ba4b', '#cfdb70'],
  olive: ['#1c3320', '#335028', '#4f6e2e', '#758f38', '#a7b34a', '#dcd675'],
  gold: ['#5d2a17', '#8f431b', '#c26a20', '#e2982e', '#f7c74e', '#fff094'],
  red: ['#4c1c1a', '#7a2b1c', '#ab421f', '#d2672a', '#ef9640', '#ffcf74'],
  gloom: ['#0c211f', '#143430', '#1f4b41', '#316852', '#4d8762', '#7aa877'],
  pine: ['#102a20', '#1a4029', '#285a33', '#3e763a', '#669746', '#9dba5c'],
  frost: ['#1c3b3e', '#2c5654', '#48766e', '#86aaa0', '#c9ddd6', '#fbfff8'],
};
export type Foliage = keyof typeof LEAVES;

/** One leafy mass built from overlapping spheres, with an ink edge and speckled clumps. */
function crown(p: Px, blobs: Blob[], leaf: Foliage, seed: number) {
  const ramp = LEAVES[leaf];
  const x0 = Math.floor(Math.min(...blobs.map(b => b[0] - b[2]))) - 1, x1 = Math.ceil(Math.max(...blobs.map(b => b[0] + b[2]))) + 1;
  const y0 = Math.floor(Math.min(...blobs.map(b => b[1] - b[2]))) - 1, y1 = Math.ceil(Math.max(...blobs.map(b => b[1] + b[2]))) + 1;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    let light = -1, rim = false;
    for (const [bx, by, r] of blobs) {
      const nx = (x - bx) / r, ny = (y - by) / (r * .88), d = nx * nx + ny * ny;
      if (d < 1) light = Math.max(light, .47 - nx * .3 - ny * .43 + (1 - d) * .12);
      else if (d < (1 + 1.25 / r) ** 2) rim = true;
    }
    if (light > -1) p.rect(x, y, 1, 1, pick(ramp, light + (spot(x >> 1, y >> 1, seed) - .5) * .23, x, y));
    else if (rim) p.rect(x, y, 1, 1, '#122318');
  }
}

export function broadleaf(s: Site, cx: number, ground: number, h: number, leaf: Foliage) {
  const { p, wind } = s;
  const r = h * .3, lean = wind * 1.1;
  p.oval(cx + r * .6, ground, r * 1.45, Math.max(1, h * .1), '#1c2f1d99');
  p.rect(cx - 1, ground - h * .4, 3, h * .42, '#2a1c14');
  p.rect(cx - 1, ground - h * .4, 1, h * .4, '#94643a');
  const jig = () => (s.rnd() - .5) * r * .35;
  crown(p, [
    [cx - r * .72 + jig() + lean * .5, ground - h * .46, r * .74], [cx + r * .76 + jig() + lean * .5, ground - h * .44, r * .72],
    [cx + lean * .7, ground - h * .53, r], [cx - r * .18 + jig() + lean, ground - h * .76, r * .74],
  ], leaf, Math.floor(s.rnd() * 99));
}

export function conifer(s: Site, cx: number, ground: number, h: number, leaf: Foliage) {
  const { p, wind } = s;
  const ramp = LEAVES[leaf], half = h * .3, seed = Math.floor(s.rnd() * 99);
  p.oval(cx + half * .6, ground, half * 1.25, Math.max(1, h * .08), '#13251c99');
  p.rect(cx - 1, ground - h * .16, 3, h * .17, '#2a1c14');
  p.rect(cx - 1, ground - h * .16, 1, h * .15, '#865a35');
  const tall = Math.round(h * .9), step = Math.max(3, Math.round(h * .19));
  for (let k = 0; k <= tall; k++) {
    // Each skirt of branches flares, then tucks back under the next.
    const flare = (k % step) / step, t = k / tall;
    const w = Math.max(.4, half * (t * .78 + flare * .3) + (spot(k, 1, seed) - .5));
    const mid = cx + wind * (1 - t) * 1.3, y = Math.round(ground - h + k);
    const l = Math.round(mid - w), r = Math.round(mid + w);
    p.rect(l - 1, y, r - l + 3, 1, '#0d1e19');
    for (let x = l; x <= r; x++) {
      const side = (x - mid) / (w + .5);
      p.rect(x, y, 1, 1, pick(ramp, .5 - side * .36 + (.4 - flare) * .3 + (spot(x, k, seed) - .5) * .2, x, y));
    }
  }
}

export function woods(s: Site, style: string, variant: number, autumn: boolean) {
  const gloom = style === 'mirkwood', pines = gloom ? .8 : variant % 3 === 0 ? .72 : .26;
  const n = s.small ? 6 : gloom ? 21 : 17 + variant % 4;
  // Ferns and fallen leaves on the forest floor.
  if (!s.small) for (const [x, y] of s.scatter(14, .86)) {
    const c = autumn ? '#d98f3c' : gloom ? '#3f7457' : '#8fae55';
    s.p.rect(s.ox + x, s.oy + y, 1, 1, c);
    s.p.rect(s.ox + x + 1, s.oy + y - 1, 1, 1, c);
  }
  for (const [x, y] of s.scatter(n, .8)) {
    const size = (3.7 + s.rnd() * 1.7) * s.u, ground = s.oy + y + size * .38, roll = s.rnd();
    if (s.rnd() < pines) conifer(s, s.ox + x, ground, size * 1.16, gloom ? 'gloom' : 'pine');
    else broadleaf(s, s.ox + x, ground, size, autumn ? (roll < .5 ? 'gold' : 'red') : gloom ? 'gloom' : roll < .62 ? 'green' : 'olive');
  }
}

const DOWNS = ['#5c4a2c', '#7c6a38', '#9c8b45', '#bcab57', '#dbcb72', '#f7eaa0'];

/** Rounded downs, back to front, with sheep-track terraces and outcrops of stone. */
export function downs(s: Site, variant: number) {
  const { p, R, u, ox, oy } = s, flip = variant % 2 ? 1 : -1;
  const mounds: [number, number, number, number][] = variant % 3 === 0
    ? [[-.3, -.2, .42, .34], [.32, -.02, .46, .42], [-.2, .3, .54, .42], [.33, .56, .36, .24]]
    : variant % 3 === 1 ? [[.2, -.2, .48, .4], [-.36, .1, .42, .36], [.2, .42, .56, .42], [-.38, .54, .28, .17]]
    : [[-.02, -.26, .4, .3], [-.4, .06, .36, .3], [.34, .16, .46, .42], [-.16, .52, .52, .38]];
  for (const [mx, my, w, hgt] of mounds) {
    const cx = ox + (mx * flip + (s.rnd() - .5) * .08) * R, base = Math.round(oy + my * R + u * .8);
    const hw = w * R, hh = hgt * R * (.9 + s.rnd() * .25), lean = (s.rnd() - .5) * .5, phase = s.rnd() * 6;
    p.oval(cx + hw * .16, base, hw * 1.03, Math.max(1, .07 * R), '#4b3b2466');
    for (let i = -Math.floor(hw); i <= hw; i++) {
      const t = i / hw, bend = t - lean * (1 - t * t) * .5;
      const height = Math.round(hh * Math.max(0, Math.cos(bend * Math.PI / 2)) ** 1.15 * (1 + .05 * Math.sin(t * 8 + phase)));
      if (height < 1) continue;
      const x = Math.round(cx + i), belly = Math.round(Math.sqrt(1 - t * t) * u * .9);
      p.rect(x, base - height - 1, 1, 1, '#453620');
      for (let k = 0; k < height + belly; k++) {
        const y = base - height + k, d = k / (height + belly);
        const terrace = !s.small && (k + Math.round(Math.sin(t * 5 + phase) * 2)) % Math.max(4, Math.round(u * 1.4)) === 0;
        p.rect(x, y, 1, 1, pick(DOWNS, .7 - bend * .4 - d * .33 - (terrace ? .13 : 0) + (k === 0 && bend < .35 ? .22 : 0), x, y));
      }
    }
    if (!s.small && s.rnd() < .62) {
      const x = cx + (s.rnd() - .3) * hw * .7, y = base - hh * .3;
      boulder(s, x, y, u * .75);
    }
    if (!s.small && s.rnd() < .5) broadleaf(s, cx - hw * .5, base + u * .3, u * 2.1, 'olive');
  }
}

function boulder(s: Site, x: number, y: number, r: number, ramp = ['#4b4743', '#77716a', '#a69f92', '#d9d2c0']) {
  s.p.oval(x + r * .4, y + r * .5, r * 1.2, r * .5, '#2b241c66');
  for (let j = Math.floor(-r); j <= r * .6; j++) for (let i = Math.floor(-r * 1.15); i <= r * 1.15; i++) {
    const d = (i / (r * 1.15)) ** 2 + (j / r) ** 2;
    if (d <= 1.05) s.p.rect(x + i, y + j, 1, 1, d > .82 && i + j > 0 ? '#35302c' : pick(ramp, .55 - i / r * .3 - j / r * .35, Math.round(x + i), Math.round(y + j)));
  }
}

export function meadow(s: Site, style: string, variant: number) {
  const { p, ox, oy, u, wind } = s, frost = style === 'tundra';
  const dark = frost ? '#71867f' : '#7f8f3c', mid = frost ? '#e8efe2' : '#d9d886';
  // Sweeps of taller grass bend together along the slope.
  for (const [x, y] of s.scatter(s.small ? 5 : 17, .87)) {
    const n = s.small ? 1 : 2 + Math.floor(s.rnd() * 4);
    for (let i = 0; i < n; i++) {
      const gx = ox + x + i * 3, gy = oy + y + Math.round(Math.sin(i * 1.4 + x) * 1.3), h = Math.max(2, Math.round(u * .5));
      p.rect(gx, gy - 1, 1, h, dark);
      p.rect(gx + 1 + wind, gy - h, 1, h, dark);
      p.rect(gx + wind, gy - 2, 1, 1, mid);
    }
  }
  if (s.small || style !== 'plain' && !frost) return;
  // Flowers grow in drifts of one colour.
  const bloom = frost ? '#ffffff' : ['#fff4c0', '#ee7f55', '#f5cf4c', '#c9a0dc'][variant % 4]!;
  for (const [x, y] of s.scatter(2, .6)) for (let i = 0; i < 9; i++) {
    const fx = ox + x + (s.rnd() - .5) * u * 4.4, fy = oy + y + (s.rnd() - .5) * u * 2;
    p.rect(fx, fy, 1, 1, bloom);
    p.rect(fx, fy + 1, 1, 1, dark);
  }
  if (variant % 2) for (const [x, y] of s.scatter(2, .66)) boulder(s, ox + x, oy + y, u * (.45 + s.rnd() * .35), frost ? ['#5f7079', '#8ea1a5', '#c8d6d2', '#ffffff'] : undefined);
  if (variant % 3) for (const [x, y] of s.scatter(2, .56)) {
    const h = u * (2.3 + s.rnd() * 1.4);
    if (frost) conifer(s, ox + x, oy + y, h, 'frost');
    else {
      broadleaf(s, ox + x, oy + y, h, 'green');
      broadleaf(s, ox + x + h * .55, oy + y + h * .16, h * .66, 'olive');
    }
  }
}

export function fen(s: Site, style: string, variant: number) {
  const { p, ox, oy, u } = s, dead = style === 'marshes';
  for (const [x, y] of s.scatter(s.small ? 4 : 13, .83)) for (const dx of [-.55, 0, .5]) {
    const h = u * (1 + s.rnd() * 1.1), gx = ox + x + dx * u, gy = oy + y, w = Math.max(1, u * .2);
    p.rect(gx, gy - h, w, h, '#24351d');
    p.rect(gx + s.wind * .5, gy - h, 1, h * .5, dead ? '#7d8d69' : '#8fa050');
    if (!s.small && s.rnd() < .33) p.rect(gx - 1 + s.wind * .5, gy - h - 1, Math.max(2, u * .4), Math.max(2, u * .65), '#744524');
  }
  if (s.small) return;
  for (const [x, y] of s.scatter(5, .6)) {
    p.rect(ox + x, oy + y, 3, 1, '#83ad5c');
    p.rect(ox + x + 1, oy + y + 1, 2, 1, '#48763f');
    if (s.rnd() < .4) p.rect(ox + x + 1, oy + y - 1, 1, 1, '#ffd7e0');
  }
  for (const [x, y] of s.scatter(dead ? 3 : 1 + variant % 2, .52)) {
    // A drowned tree, bare and leaning.
    const h = u * (3.3 + s.rnd() * 1.6), dir = s.rnd() < .5 ? -1 : 1, bx = ox + x, by = oy + y + u;
    p.oval(bx, by, u * 1.2, u * .35, '#1b2c2a');
    for (let k = 0; k < h; k++) {
      const t = k / h, cx = bx + dir * t * t * u * .9;
      p.rect(cx - 1, by - k, t < .5 ? 4 : 3, 1, '#1a1815');
      p.rect(cx, by - k, 1, 1, dead ? '#a9a78e' : '#8a7354');
      for (const [at, side, len] of [[.45, -1, 1.5], [.62, 1, 1.7], [.8, -1, 1]] as const) {
        const reach = (t - at) * h;
        if (reach > 0 && reach < len * u) p.rect(cx + side * reach * 1.15, by - k, 2, 1, '#2a251e');
      }
    }
  }
  if (dead) for (const [x, y] of s.scatter(4, .62)) {
    // Candles of the dead over the water.
    p.oval(ox + x, oy + y, u * .85, u * 1.05, '#4fb79a44');
    p.oval(ox + x, oy + y, u * .4, u * .65, '#8df5c8');
    p.rect(ox + x, oy + y - u * .2, 1, Math.max(1, u * .5), '#f2fff0');
  }
}

export function dunes(s: Site, variant: number) {
  if (s.small) return;
  const { p, ox, oy, u } = s, pick3 = variant % 3;
  for (const [x, y] of s.scatter(pick3 === 1 ? 2 : 1, .5)) {
    const bx = ox + x, by = oy + y;
    if (pick3 === 0) {
      // Wind-worn stacks of banded sandstone.
      for (const [dx, w, h] of [[-1.7, 1, 2], [0, 1.6, 3.7], [1.9, .9, 1.4]] as const) {
        const cx = bx + dx * u, hw = w * u, tall = Math.round(h * u);
        p.oval(cx + hw * .8, by, hw * 1.7, u * .4, '#7c3f2b77');
        for (let k = 0; k < tall; k++) {
          const span = Math.round(hw * (.72 + .28 * k / tall + (Math.floor(k / 3) % 2 ? .1 : 0)));
          p.rect(cx - span - 1, by - tall + k, span * 2 + 2, 1, '#55271f');
          for (let i = -span; i < span; i++) p.rect(cx + i, by - tall + k, 1, 1,
            pick(['#813c28', '#a85633', '#cd7a43', '#eda866'], .62 - i / span * .42 + (Math.floor(k / 3) % 2 ? -.12 : .06), Math.round(cx + i), k));
        }
      }
    } else if (pick3 === 1) {
      p.oval(bx, by, u * .9, u * .32, '#8b4c2e');
      for (const [i, h] of [[-1, 1], [0, 1.6], [1, .9], [2, .6]] as const) {
        p.rect(bx + i * u * .4, by - h * u, 1, h * u, '#6d6e35');
        p.rect(bx + i * u * .4 + 1, by - h * u, 1, h * u * .6, '#b4ab52');
      }
    } else {
      // The ribs of some great beast, half buried.
      for (let i = 0; i < 5; i++) {
        const h = u * (1.7 - Math.abs(i - 1.7) * .3), rx = bx + (i - 2) * u * .95;
        for (let k = 0; k < h; k++) {
          const bend = Math.sin(k / h * 2.4) * u * .45;
          p.rect(rx + bend, by - k, 2, 1, '#8d5336');
          p.rect(rx + bend, by - k, 1, 1, '#fff0cc');
        }
      }
      p.rect(bx - 2.4 * u, by, 4.6 * u, 1, '#ad6a40');
    }
  }
}

export function strand(s: Site) {
  const { p, ox, oy, u } = s;
  for (const [x, y] of s.scatter(s.small ? 3 : 9, .8)) {
    const len = u * (1.6 + s.rnd() * 2);
    for (let i = 0; i < len; i++) {
      const wy = oy + y + Math.round(Math.sin(i / len * 6) * u * .16);
      p.rect(ox + x + i - len / 2, wy, 1, 1, '#fff3c4');
      p.rect(ox + x + i - len / 2, wy + 1, 1, 1, '#ab8f58');
    }
  }
  if (s.small) return;
  for (const [x, y] of s.scatter(4, .74)) {
    for (let i = -2; i <= 2; i++) {
      const h = u * (.7 + s.rnd() * .7);
      p.rect(ox + x + i * 2 + s.wind * .6, oy + y - h, 1, h, i % 2 ? '#a5a752' : '#5e6b34');
    }
  }
  for (const [x, y] of s.scatter(5, .8)) p.rect(ox + x, oy + y, 2, 1, s.rnd() < .5 ? '#ffffff' : '#d98a72');
}

/** Long rolling crests, bright along the lip and dark in the trough. */
export function swell(s: Site, deep: boolean) {
  const { p, ox, oy, u, wind } = s;
  const crest = deep ? '#79aabd' : '#c4ead7', lip = deep ? '#4684a2' : '#73bdb5', trough = deep ? '#193f5a' : '#25707f';
  for (const [x, y] of s.scatter(s.small ? 3 : 8, .82)) {
    const len = Math.max(5, u * (2.2 + s.rnd() * 2.6)), rise = u * (.35 + s.rnd() * .3), drift = wind * 2;
    for (let i = 0; i < len; i++) {
      const t = i / len, wy = Math.round(oy + y - Math.sin(t * Math.PI) * rise), wx = Math.round(ox + x + i - len / 2 + drift);
      p.rect(wx, wy + 1, 1, 1, lip);
      if (t > .16 && t < .84) p.rect(wx, wy + 2, 1, 1, trough);
      if (t > .28 && t < .72 && (i + Math.round(x)) % 5 !== 0) p.rect(wx, wy, 1, 1, crest);
    }
  }
  if (!s.small) for (const [x, y] of s.scatter(5, .8)) p.rect(ox + x - wind, oy + y, 2, 1, crest);
}
