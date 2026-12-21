import { bayer, FIRE, FLAG, FOAM, H, INK, PANE, SHORE, SMOKE, W, type Ramp, type Stage } from './stage';

export type Texture = 'log' | 'stone' | 'plaster' | 'frame' | 'iron';
export interface Material { wall: Ramp; roof: Ramp; trim: Ramp; tex: Texture }
export type Top = 'crenel' | 'cone' | 'dome' | 'onion' | 'spike' | 'none';
type Dir = 1 | -1;

const RAMPS = {
  leaf: '#12261f #1d3f2b #2f5f33 #4d8238 #7ea644 #b9c95a',
  goldLeaf: '#4a2415 #7d3f18 #b86a1c #e29a2a #f8c844 #fff08c',
  darkLeaf: '#0c1519 #14252a #1f3936 #2f5145 #4b6b52',
  autumn: '#3d1a1a #6d2a1d #a5441f #d3702a #eea23c #ffd46a',
  bark: '#1d1218 #38211f #583426 #7f4f31 #a87343',
  pale: '#4b4660 #7d7a92 #b1adb8 #ddd6d0 #fff6e0',
  log: '#2a1619 #4a2620 #6f3b27 #985a33 #c28348 #e4b26a',
  thatch: '#3a2020 #643522 #8f5328 #ba7a33 #dda548 #f6d077',
  path: '#6a4833 #93683f #bb8f56 #dcb877',
  bear: '#1a1014 #3b2119 #5f3622 #87532f',
  skin: '#8f5538 #d99a68 #f0bd8a',
  orc: '#3d4a2c #6d7d3e #97a552',
  steel: '#2c3346 #56617a #8b97ab #dfe8ee',
  cloth: '#3b1b1d #8a2f2a #c65a35',
  sail: '#6d5a5c #b09a88 #e2d2b0 #fff4d6',
  gold: '#6a3f1a #a86c24 #e0a63a #ffdf80',
  fish: '#7d8796 #dfe8ee',
  horse: '#2a1719 #5a3020 #8c5330 #c08a4e',
  scale: '#1f0d18 #4a1726 #8a2430 #c84a30 #f29643',
} as const;

export function createKit(s: Stage) {
  const { put, rect, line, tone, rnd, ramp, plot, block, stroke, disc } = s;
  // Register every colour before the first frame fixes the palette.
  const R = Object.fromEntries(Object.entries(RAMPS).map(([name, list]) => [name, ramp(list)])) as Record<keyof typeof RAMPS, Ramp>;

  // Texture one wall pixel. `v` is the light on that face.
  function wallTone(m: Material, v: number, i: number, j: number, x: number, y: number) {
    if (m.tex === 'log') return ((j % 4) + 4) % 4 === 3 ? m.wall.at : tone(m.wall, v - (((j % 4) + 4) % 4) * 0.13, x, y);
    if (m.tex === 'stone') {
      const row = Math.floor(j / 4), at = i + (row & 1) * 4 + 800, block = Math.floor(at / 8);
      const joint = ((j % 4) + 4) % 4 === 3 || at % 8 === 7;
      return tone(m.wall, v - (joint ? 0.2 : 0) + Math.sin(block * 12.9 + row * 7.7) * 0.07, x, y);
    }
    if (m.tex === 'iron') return tone(m.wall, v + (((i % 5) + 5) % 5 === 0 ? 0.3 : ((i % 5) + 5) % 5 === 1 ? -0.2 : 0) - (((j % 9) + 9) % 9 === 8 ? 0.18 : 0), x, y);
    if (m.tex === 'frame' && ((((i % 9) + 9) % 9 === 0) || ((j % 8) + 8) % 8 === 7)) return m.trim.at;
    return tone(m.wall, v + Math.sin(i * 1.7 + j * 0.6) * 0.04, x, y);
  }
  function window(x: number, y: number, w: number, h: number, d = 6) {
    rect(x - 1, y - 1, w + 2, h + 2, INK, d);
    rect(x, y, w, h, PANE, d);
    rect(x, y, Math.ceil(w / 2), Math.ceil(h / 2), PANE + 1, d);
    s.windows.push([Math.round(x), Math.round(y)]);
  }
  function arch(x: number, y: number, w: number, h: number, d = 6, glow = true) {
    for (let j = 0; j < h; j++) {
      const half = j < w ? Math.round(w * Math.sqrt(1 - (1 - j / w) ** 2)) : w;
      for (let i = -half - 1; i <= half + 1; i++) put(x + i, y - h + j, Math.abs(i) > half - 1 || !j ? INK : glow ? (Math.abs(i) < half * 0.5 && j > 2 ? PANE + 1 : PANE) : INK, d);
    }
  }
  /** A gabled house whose front faces us, with its long side running back to one side. */
  function house(x: number, y: number, w: number, wall: number, rise: number, len: number, dir: Dir, m: Material, d = 6, tall = 1.22) {
    s.features.push([w > 18 ? 'Great hall' : 'House', x + (len / 2) * dir, y, w * 2 + len, wall + rise]);
    const eaves = y - wall;
    for (let j = 0; j < wall; j++) {
      for (let i = -w + 3; i < w + len - 3; i++) {
        const side = i > w - 3;
        put(x + i * dir, eaves + j, wallTone(m, side ? 0.46 : 0.72 - (i / w) * 0.12, i, j, x + i, y + j), d);
      }
      for (const i of [-w + 3, w - 3, w + len - 4]) put(x + i * dir, eaves + j, m.tex === 'log' ? m.wall.at + 4 - (j & 1) : tone(m.trim, 0.4, x + i, y + j), d);
    }
    for (let j = 0; j <= rise + 3; j++) {
      const u = j / rise, half = (w + 1) * u ** tall, top = eaves - rise + j;
      for (let i = Math.ceil(-half); i <= half + len; i++) {
        const edge = half - Math.abs(i);
        let c: number;
        if (i > half) {
          const course = (j + (Math.floor(i / 7) % 2)) % 6;
          c = i > half + len - 1 || j > rise + 1 ? m.roof.at : tone(m.roof, 0.82 - u * 0.42 - (course === 5 ? 0.32 : 0) + Math.sin(i * 2.3) * 0.06, x + i, top);
        } else if (edge < (w > 14 ? 4 : 3)) c = tone(m.roof, edge < 1 ? 0.2 : i < 0 ? 1 : 0.72, x + i, top);
        else if (j > rise) continue;
        else if (m.tex === 'log') c = (i + 40) % 4 === 0 || edge < 5 ? m.wall.at : tone(m.wall, 0.6 - u * 0.12, x + i, top);
        else c = wallTone(m, 0.66 - u * 0.1, i, j, x + i, top);
        put(x + i * dir, top, c, d);
      }
    }
    line(x, eaves - rise - 1, x + len * dir, eaves - rise - 1, m.roof.at + m.roof.n - 1, d);
  }
  function cottage(x: number, y: number, size: number, dir: Dir, m: Material, d = 6) {
    const w = Math.round(size), wall = Math.round(size * 1.05);
    house(x, y, w, wall, Math.round(size * 1.5), Math.round(size * 1.25), dir, m, d);
    window(x - 1, y - wall + 3, 3, 4, d);
    if (size > 8) window(x + dir * (w + 4), y - wall + 4, 3, 3, d);
    s.lamp(x, y - wall / 2, 19);
  }
  function finial(x: number, y: number, m: Material, d: number) {
    rect(x, y - 6, 1, 7, INK, d);
    put(x, y - 7, m.trim.at + m.trim.n - 1, d);
  }
  /** A round tower, lit from the left. */
  function tower(x: number, y: number, w: number, h: number, m: Material, top: Top, d = 6) {
    s.features.push(['Tower', x, y, w * 2 + 4, h + w]);
    const up = y - h;
    for (let j = 0; j < h; j++) {
      const flare = j > h - 5 ? (j - h + 5) * 0.4 : 0, half = Math.round(w + flare);
      for (let i = -half; i <= half; i++) {
        const v = 0.95 - 0.85 * ((i + half) / (2 * half || 1)) ** 0.9;
        put(x + i, up + j, Math.abs(i) === half ? m.wall.at : wallTone(m, i < -half * 0.75 ? v - 0.15 : v, i, j, x + i, up + j), d);
      }
    }
    for (let j = 7; j < h - 8; j += 14) window(x - 1 + (j % 28 > 14 ? 2 : -1) * (w > 6 ? 1 : 0), up + j, w > 5 ? 2 : 1, 5, d);
    const cap = w + 2;
    if (top === 'crenel' || top === 'none') {
      for (let i = -cap; i <= cap; i++) for (let j = 0; j < 5; j++) put(x + i, up + j - 1, j === 4 || Math.abs(i) === cap ? m.wall.at : tone(m.wall, 0.9 - ((i + cap) / (2 * cap)) * 0.6, x + i, up + j), d);
      if (top === 'crenel') for (let i = -cap; i <= cap; i++) if ((i + cap) % 5 < 3) for (let j = 1; j < 5; j++) put(x + i, up - 1 - j, (i + cap) % 5 === 2 ? m.wall.at + 1 : tone(m.wall, 0.95 - ((i + cap) / (2 * cap)) * 0.5, x + i, up - j), d);
      return;
    }
    if (top === 'cone') {
      const rise = Math.round(w * 2.6 + 4);
      for (let j = 0; j <= rise; j++) {
        const half = Math.round((cap + 1) * (j / rise) ** 1.12);
        for (let i = -half; i <= half; i++) put(x + i, up - rise + j, j === rise ? m.roof.at : tone(m.roof, 0.95 - ((i + half) / (2 * half || 1)) * 0.8 - (j % 5 === 4 ? 0.14 : 0), x + i, up + j), d);
      }
      finial(x, up - rise, m, d);
    } else if (top === 'dome' || top === 'onion') {
      const rise = Math.round(w * (top === 'onion' ? 1.9 : 1.25));
      for (let j = 0; j <= rise; j++) {
        const u = 1 - j / rise;
        const half = Math.round(cap * (top === 'onion' ? Math.sqrt(Math.max(0, 1 - u * u)) * (u > 0.55 ? 1.35 - u * 0.65 : 1.05 - (0.55 - u) * 0.35) : Math.sqrt(Math.max(0, 1 - u * u))));
        for (let i = -half; i <= half; i++) put(x + i, up - rise + j, tone(m.roof, 0.85 - Math.abs(i / (half || 1) + 0.4) * 0.6 - (j / rise) * 0.15, x + i, up + j), d);
      }
      rect(x - cap, up, cap * 2 + 1, 2, m.trim.at + m.trim.n - 1, d); rect(x - cap, up + 2, cap * 2 + 1, 1, m.wall.at, d);
      finial(x, up - rise, m, d);
    } else {
      // Black talons around a needle.
      const rise = Math.round(w * 2.4 + 6);
      for (let j = 0; j <= rise; j++) {
        const half = Math.round((w * 0.75) * (j / rise) ** 1.7);
        for (let i = -half; i <= half; i++) put(x + i, up - rise + j, tone(m.roof, 0.8 - ((i + half) / (2 * half || 1)) * 0.8, x + i, up + j), d);
      }
      for (const dir of [-1, 1]) for (let j = 0; j <= w + 8; j++) {
        const u = j / (w + 8), at = x + dir * (w - 1 + Math.sin(u * 2.6) * 4), thick = Math.max(1, Math.round((1 - u) * w * 0.5));
        for (let i = 0; i < thick; i++) put(at - dir * i, up + 5 - j * 1.3, i === 0 && dir < 0 ? m.wall.at + m.wall.n - 1 : tone(m.wall, dir < 0 ? 0.6 : 0.25, at, up - j), d);
      }
    }
  }
  /** A square keep with a shaded right flank. */
  function keep(x: number, y: number, w: number, h: number, m: Material, d = 6, flank = Math.round(w * 0.35)) {
    s.features.push(['Keep', x, y, w * 2, h]);
    for (let j = 0; j < h; j++) for (let i = -w; i <= w; i++) {
      const side = i > w - flank;
      put(x + i, y - h + j, Math.abs(i) === w ? m.wall.at : wallTone(m, side ? 0.26 : 0.8 - ((i + w) / (2 * w)) * 0.18 - (i === w - flank ? 0.3 : 0), i, j, x + i, y - h + j), d);
    }
    for (let i = -w - 2; i <= w + 2; i++) {
      for (let j = 0; j < 4; j++) put(x + i, y - h - 1 + j, j === 3 ? m.wall.at : tone(m.wall, i > w - flank ? 0.35 : 0.9, x + i, j), d);
      if ((i + w + 2) % 6 < 4) for (let j = 1; j < 5; j++) put(x + i, y - h - 1 - j, (i + w + 2) % 6 === 3 ? m.wall.at + 1 : tone(m.wall, i > w - flank ? 0.4 : 0.95, x + i, j), d);
    }
  }
  function wall(a: number, b: number, y: number, h: number, m: Material, d = 8, slope = 0, spikes = false) {
    s.features.push(['Wall', (a + b) / 2, y, Math.abs(b - a), h + 5]);
    const mid = 280;
    for (let x = Math.min(a, b); x <= Math.max(a, b); x++) {
      const base = Math.round(y - Math.abs(x - mid) * slope), top = base - h;
      for (let j = 0; j < h; j++) put(x, top + j, j < 2 ? tone(m.wall, 0.95, x, j) : j === 2 ? m.wall.at : wallTone(m, 0.7 - (j / h) * 0.3, x, j, x, top + j), d);
      const k = ((x % 7) + 7) % 7;
      if (spikes) { if (k < 5) for (let j = 1; j < 7 - Math.abs(k - 2) * 2.4; j++) put(x, top - j, tone(m.wall, k < 2 ? 0.8 : 0.2, x, j), d); }
      else if (k < 4) for (let j = 1; j < 5; j++) put(x, top - j, k === 3 ? m.wall.at + 1 : tone(m.wall, 0.92, x, j), d);
    }
  }
  function palisade(a: number, b: number, y: number, h: number, d = 8, m = R.log) {
    s.features.push(['Palisade', (a + b) / 2, y, Math.abs(b - a), h + 4]);
    for (let i = 0; i < Math.abs(b - a) / 4; i++) {
      const x = Math.min(a, b) + i * 4, base = y - Math.round(Math.abs(x - 280) * 0.025), top = base - h - (i & 1);
      for (let j = top; j < base; j++) for (let k = 0; k < 4; k++) put(x + k, j, k === 3 ? m.at : tone(m, 0.78 - k * 0.2 - (j - top) / 45, x + k, j), d);
      put(x, top, m.at + 1, d); put(x + 1, top - 1, m.at + m.n - 1, d); put(x + 1, top - 2, m.at + m.n - 1, d);
      if (i % 2 === 0) rect(x, top + 5, 4, 1, R.path.at + 3, d);
    }
  }
  function gate(x: number, y: number, w: number, h: number, m: Material, d = 8) {
    s.features.push(['Gate', x, y, w * 2 + 4, h]);
    keep(x, y, w, h, m, d, 0);
    s.features.pop();
    arch(x, y, Math.round(w * 0.55), Math.round(h * 0.68), d);
    for (let i = -Math.round(w * 0.5); i <= w * 0.5; i += 3) line(x + i, y - h * 0.6, x + i, y - h * 0.36, INK, d);
    s.lamp(x, y - 4, w * 3);
  }
  /** Broken rock, lit from the left, with an optional turf cap. */
  function crag(x: number, y: number, w: number, h: number, r: Ramp, d: number, sharp = 1.4, turf?: Ramp) {
    const p = rnd(90);
    for (let i = -w; i <= w; i++) {
      const u = Math.abs(i / w), top = Math.round(h * (1 - u ** sharp) + Math.sin(i * 0.31 + p) * h * 0.05 + Math.sin(i * 0.83 + p) * 1.6);
      for (let j = 0; j < top; j++) {
        // Split the face into leaning slabs, each with a lit edge and a shaded one.
        const slab = 9 + Math.sqrt(w), a = i + (i < 0 ? -j : j) * -0.32 + Math.sin(j * 0.21 + p) * 2.2 + 900, n = Math.floor(a / slab), f = a / slab - n;
        const b = j + n * 7.3 + f * 6, ledge = 13 + (n % 3) * 4, shelf = (((b % ledge) + ledge) % ledge) / ledge;
        const v = 0.62 + Math.sin(n * 4.7 + p) * 0.1 - f * 0.4 - shelf * 0.2 - (i / w) * 0.2 - (j / h) * 0.12 - (f > 0.93 || shelf > 0.93 ? 0.22 : 0);
        put(x + i, y - top + j, turf && j < 3 + Math.sin(i * 0.7) * 1.5 + (turf.n > 4 && h > 60 ? h * 0.13 * (1 - u) + Math.sin(i * 0.4) * 3 : 0) ? tone(turf, 0.85 - f * 0.35 - u * 0.2, x + i, y + j) : tone(r, v, x + i, y - top + j), d);
      }
    }
  }
  function mound(x: number, y: number, w: number, h: number, r: Ramp, d = 5) {
    for (let i = -w; i <= w; i++) {
      const top = Math.round(h * Math.cos((i / w) * 1.5708) ** 0.8);
      for (let j = 0; j < top; j++) put(x + i, y - top + j, tone(r, j === 0 ? 1 : 0.76 - (i / w) * 0.2 - (j / h) * 0.4 + Math.sin(i * 0.2 + j * 0.7) * 0.07, x + i, y - top + j), d);
    }
  }
  function leaves(x: number, y: number, rx: number, ry: number, d: number, bright = 0, r = R.leaf) {
    for (let j = -ry; j <= ry; j++) for (let i = -rx; i <= rx; i++) {
      const u = i / rx, v = j / ry, ragged = Math.sin((x + i) * 1.7 + (y + j) * 0.9) * 0.13 + Math.sin((x + i) * 0.8 - (y + j) * 1.9) * 0.1;
      if (u * u + v * v + ragged < 0.9) put(x + i, y + j, tone(r, 0.42 - u * 0.24 - v * 0.42 + ragged * 0.7 + bright, x + i, y + j), d);
    }
  }
  function tree(x: number, y: number, r: number, d = 5, leaf = R.leaf, bark = R.bark) {
    rect(x - 1, y - r, 3, r, bark.at + 1, d); rect(x - 1, y - r, 1, r, bark.at + 3, d);
    for (const [dx, dy] of [[-0.5, -1], [0.5, -1.1], [0, -1.6]] as const) leaves(Math.round(x + dx * r), Math.round(y + dy * r), Math.round(r * 0.75), Math.round(r * 0.62), d, dy < -1.5 ? 0.12 : 0, leaf);
  }
  function pine(x: number, y: number, h: number, r: Ramp, d: number, snow?: Ramp) {
    for (let j = 0; j < h; j++) {
      const w = Math.floor(j * 0.23 + (j % 5) * 0.6);
      for (let i = -w; i <= w; i++) put(x + i, y - h + j, snow && (j % 5 < 2 || j < h * 0.2) ? tone(snow, 0.85 - (i / (w + 1)) * 0.3, x + i, y + j) : tone(r, 0.62 - (i / (w + 1)) * 0.42 - (j % 5) * 0.06, x + i, y + j), d);
    }
  }
  function deadTree(x: number, y: number, h: number, d = 5) {
    const branch = (u: number, v: number, a: number, len: number, w: number) => {
      const e = u + Math.cos(a) * len, f = v - Math.sin(a) * len;
      line(u, v, e, f, R.darkLeaf.at + (w > 2 ? 1 : 0), d, w);
      if (w > 1) line(u - 1, v, e - 1, f, R.bark.at + 2, d);
      if (len > 5) for (const s of [-1, 1]) branch(e, f, a + s * (0.35 + rnd(40) / 100), len * 0.66, Math.max(1, w - 1));
    };
    branch(x, y, 1.57 + (rnd(20) - 10) / 60, h * 0.42, 3);
  }
  function palm(x: number, y: number, h: number, d = 5) {
    for (let j = 0; j < h; j++) { const at = x + Math.sin((j / h) * 1.6) * h * 0.18; rect(at, y - j, 2, 1, R.bark.at + (j % 3 ? 3 : 2), d); put(at + 2, y - j, R.bark.at + 1, d); }
    const tx = x + Math.sin(1.6) * h * 0.18, ty = y - h;
    for (let k = 0; k < 7; k++) { const a = -0.5 + k * 0.7; for (let j = 0; j < 11; j++) { const px = tx + Math.cos(a) * j * 1.15, py = ty - Math.sin(a) * j * 0.75 + j * j * 0.075; put(px, py, R.leaf.at + (Math.sin(a) > 0 ? 4 : 2), d); put(px, py + 1, R.leaf.at + 1, d); } }
    rect(tx - 1, ty, 3, 2, R.thatch.at + 2, d);
  }
  /** A felt ger or a hide hut under a round roof. */
  function ger(x: number, y: number, r: number, m: Material, d = 6) {
    s.features.push(['House', x, y, r * 2, r * 1.7]);
    const h = Math.round(r * 0.75), rise = Math.round(r * 0.75);
    for (let j = 0; j < h; j++) for (let i = -r; i <= r; i++) put(x + i, y - h + j, j === 1 || j === h - 3 ? tone(m.trim, 0.7 - i / r * 0.3, x + i, j) : tone(m.wall, 0.85 - ((i + r) / (2 * r)) * 0.65, x + i, y + j), d);
    for (let j = 0; j <= rise; j++) {
      const half = Math.round((r + 2) * Math.sin((j / rise) * 1.57)) || 1;
      for (let i = -half; i <= half; i++) put(x + i, y - h - rise + j, j === rise ? m.roof.at : tone(m.roof, 0.95 - ((i + half) / (2 * half)) * 0.7 - ((i * 7 / half | 0) % 2 ? 0.1 : 0), x + i, y - j), d);
    }
    arch(x, y, Math.max(2, Math.round(r * 0.26)), Math.round(h * 0.9), d);
    rect(x - 2, y - h - rise - 1, 5, 2, m.trim.at + 1, d);
    s.lamp(x, y - 3, r * 2);
  }
  function tent(x: number, y: number, r: number, cloth: Ramp, d = 6) {
    s.features.push(['Tent', x, y, r * 2, r * 1.6]);
    const h = Math.round(r * 1.5);
    for (let j = 0; j <= h; j++) { const half = Math.round(r * (j / h) ** 1.15); for (let i = -half; i <= half; i++) put(x + i, y - h + j, i === half || i === -half ? cloth.at : tone(cloth, (i < half * 0.15 ? 0.9 : 0.4) - (j % 6 === 5 ? 0.12 : 0), x + i, y + j), d); }
    for (let j = 0; j < h * 0.6; j++) for (let i = 0; i <= j * 0.3; i++) put(x - 1 + i - j * 0.15, y - h * 0.6 + j, i < j * 0.12 ? PANE : INK, d);
    line(x, y - h, x - 2, y - h - 4, R.bark.at + 3, d); line(x, y - h, x + 2, y - h - 4, R.bark.at + 3, d);
    s.lamp(x, y - 3, r * 2);
  }
  /** An ancient oak carrying a lit watch-house. */
  function oak(x: number, dir: Dir, base = 113, leaf = R.leaf, bark = R.bark, hut: Material | null = null, deck = 66) {
    for (let y = 8; y < base; y++) {
      const flare = y > base - 17 ? ((y - base + 17) / 6) ** 2 : 0, w = 7 + flare + Math.sin(y * 0.11);
      for (let i = -Math.round(w); i <= w; i++) {
        const groove = Math.sin(i * 1.5 + Math.sin(y * 0.16) * 1.8) > 0.55 ? 0.28 : 0;
        put(x + i, y, Math.abs(i) > w - 1 ? bark.at : tone(bark, 0.66 - (i / w) * 0.32 - groove, x + i, y), 7);
      }
    }
    for (const [u, v] of [[-32, 23], [30, 19], [-22, 8]] as const) line(x - 2, 45, x + u, v, bark.at + 1, 7, 5);
    for (const [u, v, r] of [[-33, 24, 17], [31, 21, 17], [0, 27, 18], [-20, 13, 20], [20, 9, 20], [-41, 11, 15], [42, 10, 14], [0, 5, 20]] as const) leaves(x + u, v, r, Math.round(r * 0.66), 7, v < 12 ? 0.08 : 0, leaf);
    const wood = hut?.wall ?? R.log, roof = hut?.roof ?? R.thatch, c = x + dir * 5, y = deck;
    s.features.push(['Watchtower', c, y + 4, 36, 32]);
    rect(c - 11, y - 14, 22, 14, wood.at + 1, 7);
    for (let j = 0; j < 14; j += 3) line(c - 11, y - 13 + j, c + 10, y - 13 + j, wood.at + 3, 7);
    window(c - 2, y - 10, 5, 5, 7);
    for (let j = 0; j < 11; j++) for (let i = -4 - j; i <= 4 + j; i++) put(c + i, y - 25 + j, tone(roof, 0.9 - (i / 20) * 0.5 - (j % 4 === 3 ? 0.35 : 0), c + i, y + j), 7);
    rect(c - 17, y, 34, 3, wood.at + 4, 7); rect(c - 17, y + 2, 34, 1, wood.at, 7);
    for (let i = -16; i <= 16; i += 4) if (Math.abs(i) > 11) rect(c + i, y - 6, 1, 6, wood.at + 3, 7);
    line(c - 14, y + 3, x - 5, y + 13, wood.at + 2, 7, 2); line(c + 13, y + 3, x + 5, y + 13, wood.at + 2, 7, 2);
    for (let j = y + 3; j < base - 2; j++) {
      put(x + dir * 12, j, wood.at + 3, 7); put(x + dir * 16, j, wood.at + 2, 7);
      if (j % 4 === 0) rect(x + dir * 14 - 2, j, 5, 1, wood.at + wood.n - 1, 7);
    }
    s.lamp(c, y - 7, 25);
  }
  function road(x: number, y: number, to: number, r: Ramp, half = 7, d = 8) {
    for (let j = y; j < to; j++) {
      const w = half + (j - y) * 0.35, at = x + Math.sin((j - y) * 0.13) * 5;
      for (let i = -w; i <= w; i++) if (Math.abs(i) < w - (bayer(Math.round(at + i), j) & 1)) put(at + i, j, tone(r, 0.62 + Math.sin(i * 0.9 + j) * 0.13, at + i, j), d);
    }
  }
  function stairs(x: number, y: number, to: number, r: Ramp, half = 5, spread = 0.5, d = 7) {
    for (let j = y; j < to; j++) { const w = Math.round(half + (j - y) * spread); for (let i = -w; i <= w; i++) put(x + i, j, Math.abs(i) >= w - 1 ? r.at : tone(r, j % 3 === 0 ? 1 : j % 3 === 1 ? 0.65 : 0.3, x + i, j), d); }
  }
  function jetty(x: number, w: number, y = SHORE - 3, len = 20) {
    if (s.small) return;
    s.features.push(['Jetty', x, y + len, w * 2, len + 6]);
    for (let j = 0; j < len; j++) { const half = w + Math.round(j * 0.25); for (let i = -half; i <= half; i++) put(x + i, y + j, j % 4 === 3 ? R.log.at : tone(R.log, 0.82 - (Math.abs(i) / half) * 0.2, x + i, y + j), 8); }
    for (let j = 2; j < len; j += 8) for (const k of [-1, 1]) { const at = x + k * (w + Math.round(j * 0.25)); rect(at - 1, y + j - 5, 3, 9, R.log.at + 1, 8); rect(at - 1, y + j - 5, 2, 1, R.log.at + 5, 8); }
  }
  function bridge(a: number, b: number, y: number, r: Ramp, arcs: number, d = 7) {
    s.features.push(['Bridge', (a + b) / 2, y + 22, b - a, 30]);
    const span = (b - a) / arcs;
    for (let x = a; x <= b; x++) {
      const u = (((x - a) % span) / span) * 2 - 1, open = Math.sqrt(Math.max(0, 1 - (u * 1.22) ** 2)) * span * 0.42, rise = Math.round(Math.sin(((x - a) / (b - a)) * Math.PI) * 6);
      for (let j = -rise; j < 25 - open; j++) put(x, y + j, tone(r, j < 2 - rise ? 1 : j < 4 - rise ? 0.2 : 0.62 - (u + 1) * 0.12 + Math.sin(Math.floor(x / 6) * 5 + Math.floor(j / 4) * 3) * 0.1, x, y + j), d);
      if (x % 6 < 4) rect(x, y - rise - 3, 1, 3, r.at + r.n - 2, d);
    }
  }

  // ---- Moving things. ------------------------------------------------------------------------
  function fire(x: number, y: number, r: number, t: number) {
    for (let i = -r; i <= r; i++) {
      const h = Math.max(1, (r - Math.abs(i)) * 2.1 + Math.sin(t * 11 + i * 2.1) * 1.6 + Math.sin(t * 17 + i) * 1.2);
      for (let j = 0; j < h; j++) plot(x + i, y - j, FIRE + (j > h * 0.75 ? 1 : j > h * 0.45 ? 2 : Math.abs(i) < r * 0.5 ? 4 : 3));
    }
    for (let i = 0; i < r; i++) { const f = (t * 0.7 + i * 0.37) % 1; plot(x + Math.sin(t * 2 + i * 9) * 5 * f, y - r * 2 - f * 22, FIRE + (f > 0.6 ? 1 : 3)); }
  }
  function torch(x: number, y: number, r = 3, reach = 30) {
    s.build(() => { rect(x - 1, y, 3, 5, INK, 8); rect(x, y, 1, 5, R.log.at + 4, 8); });
    s.lamp(x, y - 1, reach);
    s.act(t => fire(x, y - 1, r, t + x));
  }
  function smoke(x: number, y: number, size = 0.6, d = 6) {
    const n = size > 0.8 ? 13 : 7;
    s.act(t => {
      for (let i = 0; i < n; i++) {
        const f = (t * 0.13 + i / n) % 1, r = (1.5 + f * 6) * size, px = x + f * 30 * size + Math.sin(f * 8 + t * 0.7) * 3 * f, py = y - f * 44 * size;
        disc(px, py, r, r * 0.8, SMOKE, d, 15 - f * 14);
        disc(px - 1, py - 1, r * 0.6, r * 0.5, SMOKE + 1, d, 14 - f * 14);
      }
    });
  }
  function banner(x: number, y: number, h = 24, size = 1) {
    s.act(t => {
      block(x, y, 1, h, INK); plot(x, y - 1, FIRE + 3);
      const len = Math.round(25 * size), tall = 11 * size;
      for (let i = 0; i < len; i++) {
        const fold = Math.sin(i * 0.36 - t * 5 + x), wave = fold * i * 0.1, k = i / len, high = k > 0.72 ? tall - (k - 0.72) * tall * 1.6 : tall;
        for (let j = 0; j < high; j++) plot(x + 1 + i, y + 1 + j + wave, FLAG + (j < 1 || j >= high - 1 ? 2 : fold > 0.25 ? 0 : 1));
        if (k > 0.25 && k < 0.5) plot(x + 1 + i, y + 1 + tall / 2 + wave, FIRE + 3);
      }
    });
  }
  function hanging(x: number, y: number, w: number, h: number, d = 8) {
    s.build(() => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (j < h - 3 || Math.abs(i - w / 2 + 0.5) > (j - h + 3) * 0.8) put(x + i, y + j, i === 0 || i === w - 1 ? R.gold.at + 2 : FLAG + (i < w / 2 ? 1 : 0), d); });
  }
  type Kin = 'man' | 'orc' | 'elf' | 'dwarf' | 'guard';
  function folk(x: number, y: number, dir: number, coat: number, kin: Kin = 'man', t = 0, sit = false, spear = false) {
    x = Math.round(x);
    const step = Math.round(Math.sin(t * 7)), small = kin === 'dwarf' ? 2 : 0, skin = kin === 'orc' ? R.orc.at + 1 : R.skin.at + 1;
    if (!sit) { block(x - 2 + (t ? step : 0), y - 4, 2, 4, INK); block(x + 1 - (t ? step : 0), y - 4, 2, 4, INK); }
    const b = sit ? y : y - 4 + small;
    block(x - 3, b - 7, 7, 7, INK); block(x - 2, b - 6, 5, 6, coat); block(x - 2, b - 2, 5, 1, R.path.at + 3);
    block(x - 2, b - 11, 5, 5, INK); block(x - 1, b - 10, 4, 3, skin);
    const hat = kin === 'guard' || kin === 'orc' || kin === 'dwarf' ? R.steel.at + 2 : kin === 'elf' ? R.gold.at + 2 : R.bark.at + 2;
    block(x - 2, b - 12, 5, 2, hat); plot(x + (dir > 0 ? 2 : -1), b - 9, INK);
    if (kin === 'dwarf') block(x - 1, b - 7, 4, 4, R.autumn.at + 2); else if (kin === 'man') block(x - 1, b - 7, 4, 1, R.bark.at + 3);
    if (spear) { block(x + 4 * dir, b - 15, 1, 19, R.log.at + 4); block(x + 4 * dir, b - 17, 1, 3, R.steel.at + 3); }
  }
  function walkers(n: number, y: number, from: number, to: number, kin: Kin = 'man', coats: number[] = [FLAG + 1], spear = false, speed = 1) {
    const p = rnd(100);
    s.act(t => {
      for (let i = 0; i < n; i++) {
        const u = (t * 0.028 * speed + i * 0.37 + p / 100) % 1, there = u < 0.5, k = there ? u * 2 : 2 - u * 2;
        folk(from + (to - from) * k, y + (i % 2), there ? 1 : -1, coats[i % coats.length]!, kin, t + i, false, spear);
      }
    });
  }
  function rider(x: number, y: number, dir: number, t: number, coat: number, shade = 2) {
    const g = t * 9, bob = Math.round(Math.sin(g) * 1.4), h = R.horse.at;
    for (const [dx, ph] of [[-7, 0], [-5, 0.7], [5, 2.6], [7, 3.3]] as const) stroke(x + dx * dir, y - 6 + bob, x + (dx + Math.sin(g + ph) * 4) * dir, y, h, 2);
    disc(x, y - 9 + bob, 9, 4.5, INK); disc(x, y - 9 + bob, 8, 3.5, h + shade); disc(x - 1, y - 11 + bob, 6, 1.4, h + Math.min(3, shade + 1));
    // Arched neck, then a long head carried forward, pricked ear, eye, pale muzzle and bridle.
    const ny = y + bob, lit = h + Math.min(3, shade + 1), px = (dx: number, w: number) => dir > 0 ? x + dx : x - dx - w + 1;
    stroke(x + 6 * dir, ny - 11, x + 10 * dir, ny - 18, INK, 6); stroke(x + 6 * dir, ny - 11, x + 10 * dir, ny - 18, h + shade, 4);
    block(px(9, 5), ny - 22, 5, 7, INK); block(px(13, 6), ny - 20, 6, 6, INK);
    block(px(9, 5), ny - 21, 5, 5, h + shade); block(px(13, 5), ny - 19, 5, 4, h + shade); block(px(10, 7), ny - 21, 4, 1, lit); block(px(13, 4), ny - 19, 4, 1, lit);
    block(px(10, 2), ny - 24, 2, 3, h + shade); block(px(16, 2), ny - 18, 2, 3, lit); plot(x + 12 * dir, ny - 19, INK); plot(x + 17 * dir, ny - 17, INK);
    block(px(14, 1), ny - 19, 1, 4, R.gold.at + 2); stroke(x + 14 * dir, ny - 15, x + 3 * dir, ny - 12, R.gold.at + 1);
    stroke(x + 5 * dir, ny - 13, x + 9 * dir, ny - 21, h, 3); stroke(x - 8 * dir, ny - 10, x - 14 * dir, ny - 6 + Math.sin(g) * 2, h, 2);
    folk(x - dir, y - 11 + bob, dir, coat, 'guard', 0, true, true);
  }
  function riders(n: number, y: number, coat = FLAG + 1) {
    s.act(t => { for (let i = 0; i < n; i++) { const u = (t * 0.06 + i * 0.13) % 1.6; if (u < 1) rider(120 + u * 330, y + (i % 2) * 2, 1, t + i, coat, 1 + (i % 2)); } });
  }
  /** A shaggy brown bear ambles along the bank: Beorn keeps an eye on his neighbours. */
  function bear(y: number) {
    s.act(t => {
      const walk = (t * 0.045 + 0.22) % 1, there = walk < 0.5, u = there ? walk * 2 : 2 - walk * 2;
      const still = u > 0.46 && u < 0.6, way = u <= 0.46 ? u / 0.92 : u >= 0.6 ? 0.5 + (u - 0.6) / 0.8 : 0.5;
      const x = 142 + way * 280, dir = there ? 1 : -1, step = still ? 0 : t * 5, bob = still ? 0 : Math.round(Math.abs(Math.sin(step)));
      const at = (dx: number, dy: number, rx: number, ry: number, c: number) => disc(x + dx * dir, y + dy - bob, rx, ry, c), fur = R.bear.at;
      for (const [dx, phase, c] of [[-7, 2, 0], [6, 0.8, 0], [-9, 0, 1], [8, 3.1, 1]] as const) {
        const swing = still ? 0 : Math.round(Math.sin(step + phase) * 2);
        block(x + dx * dir + swing - 2, y - 6, 4, 6, fur + c); block(x + dx * dir + swing - 2 + dir, y - 1, 4, 1, INK);
      }
      at(-1, -10, 13, 7, INK); at(7, -13, 7, 6, INK); at(15, still ? -8 : -12, 6.5, 5.5, INK);
      at(-1, -10, 12, 6, fur + 1); at(6, -13, 6, 5, fur + 1); at(-2, -12, 10, 3.4, fur + 2); at(6, -15, 5, 2.6, fur + 2); at(-3, -14, 7, 1.2, fur + 3);
      const hy = still ? -8 + Math.round(Math.sin(t * 3)) : -12;
      at(14.5, hy, 5, 4.2, fur + 2); at(12, hy - 4, 1.8, 1.8, fur + 1); at(19, hy + 1, 2.6, 2, fur + 3);
      plot(x + 21 * dir, y + hy - bob, INK); plot(x + 16 * dir, y + hy - 1 - bob, FIRE + 4);
    });
  }
  function woodcutter(x: number, y: number) {
    s.act(t => {
      const chop = (t * 0.75) % 1, wood = R.log.at;
      block(x + 9, y - 4, 8, 5, INK); block(x + 10, y - 4, 6, 4, wood + 3); block(x + 10, y - 4, 6, 1, wood + 5);
      folk(x, y, 1, R.cloth.at + 1);
      if (chop > 0.62) {
        stroke(x + 3, y - 8, x + 11, y - 7, wood + 4, 2); block(x + 11, y - 9, 3, 5, R.steel.at + 3);
        const f = (chop - 0.62) / 0.38;
        for (const k of [-1, 1]) block(x + 12 + k * (2 + f * 9), y - 7 - Math.sin(f * 3.1) * 8 + f * 5, 3, 2, wood + 5);
      } else {
        stroke(x + 2, y - 9, x - 3, y - 18, wood + 4, 2); block(x - 6, y - 20, 4, 4, R.steel.at + 3); block(x + 11, y - 9, 4, 5, wood + 4);
      }
      for (let r = 0; r < 2; r++) for (let i = 0; i < 4 - r; i++) { block(x - 20 + i * 4 + r * 2, y - 3 - r * 4, 4, 4, wood); block(x - 20 + i * 4 + r * 2, y - 3 - r * 4, 3, 3, wood + 4 + r); }
    });
  }
  function campfire(x: number, y: number, kin: Kin = 'man') {
    s.lamp(x, y - 2, 46);
    s.act(t => {
      block(x - 6, y, 13, 2, INK); block(x - 5, y - 1, 11, 2, R.log.at + 2);
      fire(x, y - 1, 5, t);
      folk(x - 14, y + 2, 1, FLAG + 1, kin, 0, true); folk(x + 15, y + 2, -1, R.cloth.at + 2, kin, 0, true);
    });
  }
  type Hull = 'cog' | 'swan' | 'corsair' | 'boat' | 'longship';
  function ship(x: number, y: number, kind: Hull, sway = 0, front = true, scale = 1) {
    (front ? s.front : s.act)(t => {
      const px = Math.round(x + Math.sin(t * 0.22 + sway) * (kind === 'boat' ? 14 : 22)), bob = Math.round(Math.sin(t * 1.7 + sway)), py = y + bob;
      const len = Math.round((kind === 'boat' ? 9 : 19) * scale), hull = kind === 'swan' ? R.pale : R.log;
      for (let j = 0; j < 7 * scale; j++) for (let i = -len; i <= len; i++) {
        const lift = Math.round((Math.abs(i) / len) ** 3 * 6 * scale);
        if (Math.abs(i) < len - j * 1.3) plot(px + i, py - lift + j - 6 * scale, j === 0 ? hull.at + hull.n - 1 : hull.at + Math.max(0, hull.n - 3 - Math.floor(j / 2) - (i > 0 ? 1 : 0)));
      }
      if (kind === 'swan') { stroke(px + len - 2, py - 11, px + len + 1, py - 20, R.pale.at + 4, 3); block(px + len + 1, py - 21, 5, 3, R.pale.at + 4); block(px + len + 6, py - 20, 2, 1, FIRE + 3); }
      if (kind === 'longship' || kind === 'corsair') { stroke(px + len, py - 11, px + len + 3, py - 17, hull.at + 3, 2); for (let i = -12; i < 13; i += 4) stroke(px + i, py - 2, px + i - 3 + Math.sin(t * 3) * 2, py + 2, hull.at + 4); }
      if (kind === 'boat') { folk(px - 2, py - 3, 1, FLAG + 1, 'man', 0, true); stroke(px + 2, py - 10, px + 11, py - 15, R.log.at + 5); plot(px + 11, py - 14 + 6, FOAM + 1); return; }
      block(px, py - 37 * scale, 2, 32 * scale, INK);
      const dark = kind === 'corsair';
      for (let j = 0; j < 23 * scale; j++) {
        const belly = Math.sin((j / (23 * scale)) * 3.1) * (4 + Math.sin(t * 0.9) * 1.2), half = (kind === 'corsair' ? 4 + j * 0.55 : 12) * scale;
        for (let i = -half; i < half; i++) plot(px + i + belly, py - 35 * scale + j, dark ? (Math.floor((i + 40) / 5) % 2 ? FLAG : INK) : Math.abs(i) < 4 && j > 6 && j < 15 ? FLAG + 1 : R.sail.at + (i < -half * 0.3 ? 3 : i < half * 0.5 ? 2 : 1));
      }
      for (let i = 0; i < 8; i++) plot(px + 2 + i, py - 38 * scale + Math.sin(i * 0.7 - t * 5) * 1.2, FLAG + 2);
      for (let i = 0; i < 12; i++) plot(px - len - i * 2 + Math.sin(t * 3 + i), py + 1 + (i % 2), FOAM + 1);
    });
  }
  function waterfall(x: number, y: number, h: number, w: number, d = 6) {
    s.features.push(['Waterfall', x + w / 2, y + h, w + 4, h]);
    s.act(t => {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const v = Math.sin((j - t * 42) * 0.33 + i * 2.1) + Math.sin((j - t * 60) * 0.17 + i * 0.9);
        plot(x + i, y + j, i === 0 || i === w - 1 ? FOAM : v > 0.5 ? FOAM + 1 : v > -0.7 ? FOAM : SMOKE, d);
      }
      for (let i = 0; i < 9; i++) { const f = (t * 0.6 + i * 0.29) % 1; disc(x + w / 2 + Math.sin(i * 5) * (w * 0.6 + f * 8), y + h - f * 7, 2 + f * 3, 1.5 + f * 2, FOAM + 1, 8, 13 - f * 12); }
    });
  }
  function petals(n: number, c: number, wind = 6) {
    s.front(t => { for (let i = 0; i < n; i++) { const f = (t * 0.07 + i * 0.391) % 1; block(((i * 97 + t * wind) % (W + 20)) + Math.sin(f * 12 + i) * 8 - 10, f * s.floor, 2, 1, c); } });
  }
  function snowfall(n = 170) {
    const white = ramp('#dfeaf5 #ffffff', true);
    s.front(t => { for (let i = 0; i < n; i++) { const speed = 13 + (i % 4) * 6; block((i * 71 + t * (6 + (i % 3) * 4) + Math.sin(t + i) * 6) % W, (i * 53 + t * speed) % H, i % 7 ? 1 : 2, i % 7 ? 1 : 2, white.at + (i & 1)); } });
  }
  function embers(n = 46) {
    s.front(t => { for (let i = 0; i < n; i++) { const f = (t * 0.1 + i * 0.391) % 1; plot(150 + ((i * 67) % 260) + Math.sin(f * 9 + i) * 7 + f * 14, s.floor - f * 110, FIRE + (f > 0.65 ? 0 : f > 0.3 ? 2 : 3)); } });
  }
  function fireflies(n = 26, y = 88) {
    s.front((t, dark) => { if (dark > 0.4) for (let i = 0; i < n; i++) if (Math.sin(t * 1.7 + i * 2.1) > 0.1) plot(130 + ((i * 47) % 300) + Math.sin(t * 0.6 + i) * 11, y + ((i * 13) % 32) + Math.sin(t * 0.9 + i * 3) * 6, FIRE + 6); });
  }
  function dust(r: Ramp, n = 60) {
    s.front(t => { for (let i = 0; i < n; i++) block((i * 83 + t * (28 + (i % 5) * 9)) % W, 78 + ((i * 29) % 78) + Math.sin(t * 2 + i) * 2, 2 + (i % 5), 1, r.at + r.n - 1); });
  }
  function trout(x: number) {
    s.front(t => {
      const leap = (t + 4) % 8;
      if (leap < 0.9) {
        const f = leap / 0.9, px = x + f * 24, py = 142 - Math.sin(f * Math.PI) * 13, tip = Math.round(Math.cos(f * Math.PI) * -3);
        for (let i = -4; i <= 4; i++) block(px + i, py + (tip * i) / 4, 1, i === -4 ? 4 : 3 - Math.floor(Math.abs(i) / 3), R.fish.at + (i < -2 ? 0 : 1));
      }
      for (const [px, begin] of [[x, 0], [x + 24, 0.9]] as const) { const f = (leap - begin) / 1.6; if (f > 0 && f < 1) for (let a = 0; a < 44; a++) if (a % 11 > f * 7) plot(px + Math.cos(a / 7) * f * 17, 142 + Math.sin(a / 7) * f * 4, FOAM + 1); }
    });
  }
  function reeds(leaf = R.leaf) {
    s.front(t => {
      for (let i = 0; i < 64; i++) {
        const side = i % 4, x = [156, 404, 0, 560][side]! + (side % 2 ? -1 : 1) * ((i * 7) % 43), h = 9 + ((i * 11) % 19) - ((i * 7) % 43) * 0.2;
        for (let j = 0; j < h; j++) plot(x + Math.sin(t * 1.3 + i) * (j / h) ** 2 * 3, 157 - j, j > h - 5 && i % 3 === 0 ? R.bark.at + 2 : leaf.at + (i % 2));
      }
    });
  }
  /** A winged shape against the sky: a dragon, or a Nazgul's mount. */
  function flyer(y: number, size: number, skin: Ramp, breath = false, speed = 0.05) {
    s.act(t => {
      const u = (t * speed + 0.3) % 1.3, x = 120 + u * 340, py = y + Math.sin(t * 0.8) * 5, flap = Math.sin(t * 4.2);
      if (u > 1) return;
      for (const [k, c] of [[-1, 0], [1, 2]] as const) for (let i = 0; i < 26 * size; i++) {
        const v = i / (26 * size), top = py - flap * Math.sin(v * 2) * 13 * size - v * 3, ray = 7 * size * (1 - v) + (i % 6) * 0.7;
        for (let j = 0; j < ray; j++) plot(x - i * 0.55 * k - (k > 0 ? 4 : -2), top + j, j < 1 ? skin.at + skin.n - 1 : skin.at + (i % 6 === 0 ? 0 : c), 3);
      }
      for (let i = -22 * size; i < 15 * size; i++) { const fat = Math.max(0.8, (i < 0 ? 4 + i * 0.16 : 4 - i * 0.16) * size), cy = py + 3 + Math.sin(i * 0.13 - t * 2.5) * (i < 0 ? -i * 0.12 : i * 0.1); for (let j = -fat; j < fat; j++) plot(x + i, cy + j, skin.at + (j < -fat * 0.3 ? 3 : j < fat * 0.4 ? 2 : 1), 3); }
      const hx = x + 16 * size, hy = py + 3 + Math.sin(2 - t * 2.5) * 1.5;
      disc(hx, hy, 3.6 * size, 2.2 * size, skin.at + 3, 3); plot(hx + 1, hy - 1, FIRE + 4, 3);
      if (breath && t % 6 > 4.4) for (let i = 0; i < 34; i++) { const f = i / 34; disc(hx + 4 + i, hy + f * 9 + Math.sin(t * 20 + i) * f * 2, 1 + f * 4, 1 + f * 3, FIRE + (f < 0.3 ? 4 : f < 0.65 ? 3 : 2), 3, 14 - f * 8); }
    });
  }

  return { ...{ R, wallTone, window, arch, house, cottage, tower, keep, wall, palisade, gate, crag, mound, leaves, tree, pine, deadTree, palm, ger, tent, oak, road, stairs, jetty, bridge }, fire, torch, smoke, banner, hanging, folk, walkers, riders, bear, woodcutter, campfire, ship, waterfall, petals, snowfall, embers, fireflies, dust, trout, reeds, flyer };
}
export type Kit = ReturnType<typeof createKit>;
