/** The living picture in a spell's or artifact's card: a small pixel stage, painted in code. */
import type { Artifact, Spell } from '../../engine/types';
import { AURA_COLORS, relicLook, type Aura } from '../logic/relicLook';
import { spellLook, type SpellLook } from '../logic/spellLook';
import { motion as reduced } from '../logic/motion';
import type { IconName } from '../icons';
import { blend, INK, type Forge } from '../pixelArt/retro/forge';
import { glyphAt } from '../pixelArt/retro/glyphs';
import { relic } from '../pixelArt/retro/relics';
import { bayer } from '../pixelArt/retro/stage';

const SIZE = 96, C = 48, TAU = Math.PI * 2, FRAME_MS = 60, WHITE = '#fffbe6';
type Dot = (hex: string, x: number, y: number, w?: number, h?: number) => void;
interface Pic { forge: Forge; canvas: HTMLCanvasElement }
interface Stage { dot: Dot; ctx: CanvasRenderingContext2D; t: number }

const pics = new Map<string, Pic>();
function pic(key: string, make: () => Forge): Pic {
  let p = pics.get(key);
  if (!p) { const forge = make(); p = { forge, canvas: forge.canvas() }; pics.set(key, p); }
  return p;
}
const glyphPic = (name: IconName, scale: number) => pic(`${name}@${scale}`, () => glyphAt(name, scale));

/** Steady pseudo-random number 0..1 for particle i. */
const rnd = (i: number, k = 0) => {
  let n = Math.imul((i | 0) + 1, 374761393) ^ Math.imul((k | 0) + 7, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177); n = Math.imul(n ^ (n >>> 15), 2246822507);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
/** Phase 0..1 of particle i, repeating `speed` times a second. */
const phase = (t: number, i: number, speed: number) => (t * speed + rnd(i, 9)) % 1;

function glow(dot: Dot, x: number, y: number, r: number, hex: string, ry = r) {
  const R = Math.ceil(r), RY = Math.ceil(ry), cx = Math.round(x), cy = Math.round(y);
  for (let j = -RY; j <= RY; j++) for (let i = -R; i <= R; i++) {
    const d = Math.hypot(i / r, j / ry);
    if (d < 1 && (1 - d) * 15 > bayer((cx + i) & 3, (cy + j) & 3) + 2) dot(hex, cx + i, cy + j);
  }
}
function circle(dot: Dot, hex: string, x: number, y: number, rx: number, ry = rx, keep: (a: number) => boolean = () => true) {
  const n = Math.max(12, Math.round(rx * 5));
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU; if (keep(a)) dot(hex, x + Math.cos(a) * rx, y + Math.sin(a) * ry); }
}
function line(dot: Dot, hex: string, x: number, y: number, u: number, v: number, w = 1) {
  const n = Math.max(1, Math.round(Math.hypot(u - x, v - y)));
  for (let i = 0; i <= n; i++) dot(hex, x + ((u - x) * i) / n, y + ((v - y) * i) / n, w, w);
}
function spark(dot: Dot, hex: string, x: number, y: number, r: number) {
  dot(hex, x - r, y, r * 2 + 1, 1); dot(hex, x, y - r, 1, r * 2 + 1); dot(WHITE, x, y);
}
const RUNES = [0b111101101, 0b110101100, 0b101111001, 0b010111010, 0b100110101, 0b011010110];
function rune(dot: Dot, hex: string, x: number, y: number, i: number, s = 1) {
  for (let k = 0; k < 9; k++) if ((RUNES[i % 6]! >> k) & 1) dot(hex, Math.round(x) + (k % 3) * s, Math.round(y) + Math.floor(k / 3) * s, s, s);
}
function bolt(dot: Dot, hex: string, x: number, y: number, h: number, seed: number) {
  let at = x;
  for (let j = 0; j < h; j += 4) { const to = at + (rnd(seed, j) - 0.5) * 11; line(dot, hex, at, y + j, to, y + j + 4, 2); line(dot, '#ffffff', at, y + j, to, y + j + 4); at = to; }
}
/** A tongue of fire standing on (x, y). */
function flame(dot: Dot, ramp: string[], x: number, y: number, w: number, h: number, t: number) {
  for (let i = -Math.ceil(w); i <= w; i++) {
    const q = 1 - Math.abs(i / w) ** 1.6, top = h * q * (0.72 + 0.28 * Math.sin(t * 9 + i * 0.8 + x) * Math.sin(t * 5.3 + i * 0.37 + x * 2));
    for (let j = 0; j < top; j++) {
      const heat = (1 - j / top) * 1.1 * q + 0.24 + (bayer((x + i) & 3, (y - j) & 3) / 16 - 0.5) * 0.24;
      dot(ramp[Math.max(0, Math.min(4, Math.floor(heat * 4.2)))]!, x + i + Math.sin(t * 6 + j * 0.24) * (j / h) * 2, y - j);
    }
  }
}
const ramp = (hex: string) => [blend(hex, '#2a0c1c', 0.62), blend(hex, '#5a1020', 0.3), hex, blend(hex, '#fff0a0', 0.55), WHITE];
/** Draw a sprite pixel by pixel; `keep` drops or recolours pixels. */
function stamp(s: Stage, f: Forge, x: number, y: number, keep: (hex: string, i: number, j: number) => string | null) {
  for (let j = 0; j < f.size; j++) for (let i = 0; i < f.size; i++) { const c = f.px[j * f.size + i]; const to = c && keep(c, i, j); if (to) s.dot(to, x + i, y + j); }
}
const put = (s: Stage, p: Pic, x: number, y: number) => s.ctx.drawImage(p.canvas, Math.round(x - p.canvas.width / 2), Math.round(y - p.canvas.height / 2));

const backs = new Map<string, HTMLCanvasElement>();
/** Night in the picture's colour, with light welling up behind the subject. */
function backdrop(hex: string): HTMLCanvasElement {
  let canvas = backs.get(hex);
  if (canvas) return canvas;
  canvas = document.createElement('canvas'); canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!, tones = ['#0b0714', blend(hex, '#0d0818', 0.88), blend(hex, '#120a20', 0.77), blend(hex, '#180e2a', 0.64), blend(hex, '#22143a', 0.5)];
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const d = Math.hypot(x - C, (y - 44) * 1.05) / 56, k = (1 - d) * 4.3 + (bayer(x & 3, y & 3) / 16 - 0.5);
    ctx.fillStyle = tones[Math.max(0, Math.min(4, Math.round(k)))]!; ctx.fillRect(x, y, 1, 1);
  }
  backs.set(hex, canvas);
  return canvas;
}

/** What drifts, burns or falls around an artifact. `front` = the part before it. */
function auraOf(s: Stage, aura: Aura, front: boolean) {
  const { dot, t } = s, hex = AURA_COLORS[aura], n = front ? 9 : 18, off = front ? 50 : 0;
  const each = (count: number, speed: number, f: (i: number, p: number, x: number) => void) => { for (let i = off; i < off + count; i++) f(i, phase(t, i, speed), rnd(i, 1) * SIZE); };
  switch (aura) {
    case 'fire':
      if (!front) for (let i = 0; i < 7; i++) flame(dot, ramp(hex), 6 + i * 14, 97, 9, 20 + rnd(i) * 16, t + i);
      each(n, 0.5, (i, p, x) => dot(p > 0.6 ? '#c8341c' : p > 0.3 ? hex : '#ffe890', x + Math.sin(t * 3 + i) * 3, 94 - p * 90, p < 0.4 ? 2 : 1, p < 0.4 ? 2 : 1)); break;
    case 'frost':
      if (!front) for (let i = 0; i < 9; i++) { const h = 8 + rnd(i) * 14; for (let j = 0; j < h; j++) dot(j < 2 ? '#fff' : (i + j) % 3 ? hex : '#dff6ff', i * 12 + 2 - (h - j) * 0.02, 96 - h + j, Math.max(1, (j / h) * 6), 1); }
      each(n, 0.16, (i, p, x) => { const a = x + Math.sin(t + i) * 5; if (i % 3) dot('#e8faff', a, p * 98); else spark(dot, hex, a, p * 98, 1); }); break;
    case 'storm': {
      if (!front) for (let i = 0; i < 9; i++) glow(dot, i * 13 + Math.sin(t * 0.6 + i) * 4, 4 + rnd(i) * 7, 13, '#4a568c', 7);
      const beat = Math.floor(t * 1.4 + (front ? 0.5 : 0)); if ((t * 1.4 + (front ? 0.5 : 0)) % 1 < 0.22) bolt(dot, hex, 12 + rnd(beat, 3) * 72, 8, front ? 26 : 84, beat);
      each(n, 1.1, (_i, p, x) => dot('#7c8cd0', x - p * 8, p * 98, 1, 3)); break;
    }
    case 'shadow': each(n, 0.22, (i, p, x) => { const a = x + Math.sin(t * 1.3 + i) * 7; glow(dot, a, 98 - p * 76, front ? 5 : 9 - p * 5, i % 3 ? '#2c1450' : '#5c2c94'); if (p > 0.4 && i % 2) dot(hex, a, 92 - p * 80); }); break;
    case 'star': case 'moon':
      if (aura === 'moon' && !front) { glow(dot, 74, 20, 20, '#4a5c94'); for (let j = -9; j <= 9; j++) for (let i = -9; i <= 9; i++) if (Math.hypot(i, j) < 9.2 && Math.hypot(i + 4, j + 2) > 7.6) dot(i > 4 ? '#ffffff' : '#d8e4f8', 74 + i, 20 + j); }
      each(n, 0.4, (i, p, x) => { const y = rnd(i, 2) * 90 + 3, b = Math.sin(p * Math.PI); if (b > 0.8 && i % 3 === 0) spark(dot, hex, x, y, 2); else if (b > 0.3) dot(b > 0.7 ? '#ffffff' : hex, x, y); }); break;
    case 'sun':
      if (!front) for (let k = 0; k < 14; k++) { const a = (k / 14) * TAU + t * 0.16; for (let r = 24; r < 62; r++) if (bayer(r & 3, k & 3) > (r - 24) * 0.42 + (k % 2) * 3) dot(k % 2 ? '#c88a28' : hex, C + Math.cos(a) * r, 44 + Math.sin(a) * r, 2, 2); }
      each(n, 0.3, (i, p, x) => dot(i % 2 ? '#fff4b0' : hex, x, 92 - p * 86)); break;
    case 'water':
      if (!front) for (let y = 80; y < SIZE; y++) for (let x = 0; x < SIZE; x++) { const w = Math.sin(x * 0.2 + y * 0.9 + t * 2) + Math.sin(x * 0.07 - t); dot(w > 1.2 ? '#c8f4ff' : w > 0 ? hex : '#1c5c94', x, y); }
      each(n, 0.3, (i, p, x) => { if (i % 2) { circle(dot, '#a8ecff', x, 90 - p * 84, 1.6); dot('#ffffff', x - 1, 89 - p * 84); } else dot(hex, x, 92 - p * 88, 1, 2); }); break;
    case 'wind': each(front ? 4 : 9, 0.35, (i, p) => { const y = 8 + rnd(i, 4) * 80; for (let k = 0; k < 26; k++) dot(k > 18 ? '#ffffff' : hex, p * 150 - 40 + k, y + Math.sin((p * 150 + k) * 0.09 + i) * 5, 1, 1); }); break;
    case 'leaf': each(front ? 6 : 13, 0.17, (i, p, x) => { const a = x + Math.sin(t * 1.6 + i) * 9, y = p * 104 - 4, flip = Math.sin(t * 4 + i) > 0; dot(i % 3 ? hex : '#e8c84a', a, y, flip ? 3 : 2, flip ? 1 : 2); dot(i % 3 ? '#4a8a34' : '#b88428', a + (flip ? 3 : 0), y + (flip ? 1 : 2)); }); break;
    case 'blood': case 'venom': each(n, 0.4, (i, p, x) => { const q = p * p; dot(blend(hex, INK, 0.35), x, q * 98, 2, 3); dot(hex, x, q * 98 + 1, 1, 3); if (aura === 'venom' && i % 2) circle(dot, hex, rnd(i, 5) * SIZE, 94 - p * 60, 1 + p * 2); }); if (!front) for (let x = 0; x < SIZE; x++) { const h = 5 + Math.sin(x * 0.16 + t) * 2 + Math.sin(x * 0.37 - t * 1.4); dot(blend(hex, INK, 0.5), x, SIZE - h, 1, h); dot(hex, x, SIZE - h); } break;
    case 'earth': if (!front) for (let i = 0; i < 12; i++) { const h = 5 + rnd(i) * 11, x = i * 9 - 3; for (let j = 0; j < h; j++) dot(j < 2 ? '#e8b878' : j > h * 0.6 ? '#4a3020' : '#8a6038', x + (h - j) * 0.3, SIZE - h + j, 4 + j * 0.6, 1); }
      each(n, 0.2, (i, p, x) => { const y = 92 - Math.sin(p * Math.PI) * (20 + rnd(i, 3) * 40); dot('#4a3020', x + 1, y + 1, 2, 2); dot(hex, x, y, 2, 2); }); break;
    case 'prism': each(n, 0.25, (i, p) => { const a = (i / n) * TAU + t * 0.8, r = 22 + p * 28; dot(['#ff6a6a', '#ffc850', '#8ae060', '#60c8ff', '#c080ff'][i % 5]!, C + Math.cos(a) * r, C + Math.sin(a) * r, 2, 2); }); break;
    default: // arcane, spirit
      if (!front) { circle(dot, blend(hex, INK, 0.3), C, C, 43, 43, (a) => Math.sin(a * 9 + t) > -0.6); for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU + t * 0.25; rune(dot, hex, C + Math.cos(a) * 38 - 1, C + Math.sin(a) * 38 - 1, i); } }
      each(n, 0.3, (i, p, x) => { if (aura === 'spirit') { const y = 98 - p * 100, a = x + Math.sin(t * 2 + i) * 5; glow(dot, a, y, 4, hex); dot('#e8fff4', a, y, 2, 2); dot(hex, a - Math.cos(t * 2 + i), y + 3, 1, 3); } else dot(i % 2 ? hex : '#ffffff', x, 94 - p * 90, 1, 2); });
  }
}

type Painter = (s: Stage) => void;

function artifactPainter(a: Pick<Artifact, 'name' | 'alignment' | 'effects'>): Painter {
  const look = relicLook(a), { forge: f, canvas } = pic('relic:' + a.name + a.alignment, () => relic(look)), hex = AURA_COLORS[look.aura];
  const orb = look.model === 'orb', mirror = look.model === 'mirror';
  return (s) => {
    const { dot, ctx, t } = s, y = 8 + Math.round(Math.sin(t * 1.7) * 2);
    ctx.drawImage(backdrop(hex), 0, 0);
    glow(dot, C, 91, 26 - Math.sin(t * 1.7) * 2, '#0a0612', 4);
    auraOf(s, look.aura, false);
    ctx.drawImage(canvas, 8, y);
    if (orb || mirror) { // Something stirs in the glass.
      const cy = orb ? 34 : 30, rx = orb ? 19 : 25, ry = orb ? 19 : 7;
      for (let j = -ry; j <= ry; j++) for (let i = -rx; i <= rx; i++) {
        const d = Math.hypot(i / rx, j / ry); if (d > 0.96) continue;
        const v = Math.sin(i * 0.2 + t * 1.3 + Math.sin(j * 0.25 + t) * 2) + Math.sin(j * 0.23 - t * 0.9) - d * 0.8 + (bayer((i + 64) & 3, (j + 64) & 3) / 16 - 0.5) * 0.7;
        if (v > 1.05) dot(WHITE, C + i, y + cy + j); else if (v > 0.55) dot(blend(look.gem, WHITE, 0.4), C + i, y + cy + j); else if (v > 0.05) dot(look.gem, C + i, y + cy + j);
      }
    }
    // A glint runs over the piece every few seconds.
    const at = ((t * 70) % 260) - 20;
    if (at < 170) for (let j = 0; j < f.size; j++) for (let k = 0; k < 6; k++) { const i = Math.round(at - j) + k, c = i >= 0 && i < f.size ? f.px[j * f.size + i] : ''; if (c && c !== INK && k !== 4) dot(blend(c.length === 7 ? c : '#ffffff', '#ffffff', k === 5 ? 0.35 : 0.6), 8 + i, y + j); }
    auraOf(s, look.aura, true);
  };
}

/** A burst of light on the floor under a scene. */
function magicCircle(s: Stage, hex: string, y: number, r: number) {
  const { dot, t } = s;
  glow(dot, C, y, r + 4, blend(hex, INK, 0.45), r * 0.36);
  circle(dot, hex, C, y, r, r * 0.3); circle(dot, blend(hex, WHITE, 0.4), C, y, r * 0.72, r * 0.21, (a) => Math.sin(a * 6 + t * 3) > -0.5);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + t * 0.6; rune(dot, WHITE, C + Math.cos(a) * r * 0.86 - 1, y + Math.sin(a) * r * 0.26 - 1, i); }
}

/** Fire and wind share their stagings: call, wild, wall, bolts, balls, storm, spirit. */
function element(s: Stage, k: SpellLook) {
  const { dot, t } = s, cold = k.scene === 'wind', hex = k.color, r = cold ? [blend(hex, '#0c2040', 0.66), blend(hex, '#1c4a80', 0.4), hex, blend(hex, '#ffffff', 0.5), '#ffffff'] : ramp(hex);
  const gust = (y: number, w: number, i: number, dir = 1) => { for (let q = 0; q < w; q++) { const x = ((t * 60 * (0.7 + rnd(i)) + q + rnd(i, 2) * 130) % 140) - 20; dot(r[q > w * 0.75 ? 4 : q > w * 0.4 ? 3 : 2]!, dir > 0 ? x : SIZE - x, y + Math.sin(x * 0.1 + i) * 4, 1, q > w * 0.5 ? 2 : 1); } };
  const ball = (x: number, y: number, size: number, ang: number) => {
    for (let q = 0; q < 26; q++) { const d = q * size * 0.24, w = size * (1 - q / 26); dot(r[q < 5 ? 3 : q < 13 ? 2 : 1]!, x - Math.cos(ang) * d + (rnd(q, Math.floor(t * 14)) - 0.5) * w, y - Math.sin(ang) * d + (rnd(q, Math.floor(t * 14) + 5) - 0.5) * w, 2, 2); }
    glow(dot, x, y, size * 1.9, r[1]!);
    for (let j = -size; j <= size; j++) for (let i = -size; i <= size; i++) { const d = Math.hypot(i, j) / size; if (d <= 1) dot(r[Math.max(1, Math.min(4, Math.round(4.3 - d * 2.8 + Math.sin(i * 0.9 + j * 0.6 + t * 12) * 0.5)))]!, x + i, y + j); }
  };
  if (k.mode === 0) {
    if (!cold) { for (let i = -2; i <= 2; i++) { line(dot, '#5a3420', C - 16, 86 - Math.abs(i), C + 16, 80 + i, 2); line(dot, '#8a5430', C + 16, 87 + i, C - 16, 81, 1); } flame(dot, r, C, 84, 19, 58, t); flame(dot, r, C - 13, 86, 8, 26, t + 2); flame(dot, r, C + 14, 86, 8, 22, t + 4); }
    else for (let j = 0; j < 60; j++) { const w = 4 + j * 0.42, a = t * 6 - j * 0.3; for (let q = 0; q < 3; q++) dot(r[2 + ((j + q) % 3)]!, C + Math.cos(a + q * 2.1) * w, 86 - j, 3, 1); }
  } else if (k.mode === 1) {
    if (!cold) for (const [x, y, w, h] of [[14, 66, 7, 26], [80, 60, 8, 30], [34, 78, 8, 34], [64, 84, 11, 42], [18, 94, 10, 34], [86, 95, 8, 28], [46, 95, 9, 26]] as const) { glow(dot, x, y, w * 1.8, r[1]!, 5); flame(dot, r, x, y, w, h * (0.8 + 0.3 * Math.sin(t * 3 + x)), t + x); }
    else for (let i = 0; i < 14; i++) gust(8 + i * 6, 18 + rnd(i) * 26, i, i % 3 ? 1 : -1);
  } else if (k.mode === 2) {
    if (!cold) for (let i = 0; i < 9; i++) flame(dot, r, i * 12, 90 + (i % 2) * 4, 10, 48 + (i % 3) * 9, t + i * 1.3);
    else for (let x = 4; x < SIZE; x += 8) for (let y = 0; y < 82; y++) { const q = Math.sin(y * 0.16 - t * 7 + x * 0.4); if (q > -0.35) dot(r[q > 0.75 ? 4 : q > 0.3 ? 3 : 2]!, x + Math.sin(y * 0.12 + t * 3 + x) * 3, 90 - y, 3, 1); }
  } else if (k.mode === 3) for (let i = 0; i < 9; i++) {
    const p = (t * 0.75 + i * 0.382) % 1, x = p * 150 - 26, y = 6 + i * 9 + p * 10; line(dot, r[1]!, x - 26, y - 5, x, y, 3); line(dot, r[2]!, x - 18, y - 3, x, y, 2); line(dot, r[4]!, x - 8, y - 1, x + 4, y + 1, 1);
    for (const e of [-1, 1]) line(dot, r[3]!, x + 5, y + 1, x - 2, y + 1 + e * 3);
  } else if (k.mode === 4) { const p = (t * 0.55) % 1; ball(C + Math.cos(t * 2.1) * 8, 42 + Math.sin(t * 2.6) * 6, 15, -0.7); for (let i = 0; i < 2; i++) { const q = (p + i / 2) % 1; ball(q * 130 - 18, 88 - q * 40 - i * 34, 5, -0.3); } }
  else if (k.mode === 5) {
    if (!cold) { for (let i = 0; i < 8; i++) { const p = phase(t, i, 0.7); ball(rnd(i, 1) * 110 - 4 - p * 20 + 14, p * 104 - 12, 3 + (i % 3), 1.85); } for (let i = 0; i < 6; i++) flame(dot, r, i * 19, 97, 9, 15, t + i); }
    else { for (let j = 0; j < 78; j++) { const w = 3 + (j / 78) ** 1.4 * 34, a = t * 8 - j * 0.23; for (let q = 0; q < 5; q++) { const b = a + q * 1.26; dot(r[Math.sin(b) > 0.3 ? 3 : Math.sin(b) > -0.4 ? 2 : 1]!, C + Math.cos(b) * w + Math.sin(t * 2 + j * 0.07) * 4, 90 - j, 3, 1); } } if ((t * 1.6) % 1 < 0.2) bolt(dot, '#fff4a0', 16 + rnd(Math.floor(t * 1.6)) * 64, 0, 88, Math.floor(t * 1.6)); }
  } else { // A spirit: flowing body, arms and burning eyes.
    const sway = Math.sin(t * 1.8) * 4;
    if (!cold) { flame(dot, r, C - 27 + sway, 60 + Math.sin(t * 3) * 6, 7, 30, t); flame(dot, r, C + 27 + sway, 60 - Math.sin(t * 3) * 6, 7, 30, t + 2); flame(dot, r, C, 95, 25, 60, t); flame(dot, r, C + sway * 0.6, 60, 15, 48, t + 1); }
    else for (let j = 0; j < 84; j++) { const w = j < 50 ? 3 + j * 0.34 : 19 * Math.sqrt(Math.max(0, 1 - ((j - 60) / 25) ** 2)); for (let x = -w; x <= w; x++) { const v = Math.sin(x * 0.3 + j * 0.35 - t * 7) + 0.4 - Math.abs(x) / (w + 1); if (v > -0.35) dot(r[v > 0.9 ? 4 : v > 0.4 ? 3 : v > 0 ? 2 : 1]!, C + x + Math.sin(j * 0.07 + t * 2) * 5, 94 - j); } }
    if (cold) for (const e of [-1, 1]) for (let q = 0; q < 22; q++) dot(r[q % 3 + 1]!, C + sway + e * (17 + q), 52 + Math.sin(q * 0.3 + t * 5) * 5 - q * 0.6, 2, 3);
    const ex = C + (cold ? Math.sin(60 * 0.07 + t * 2) * 5 : sway * 0.6), ey = cold ? 34 : 44; for (const e of [-1, 1]) { dot(cold ? '#12305c' : '#3a0a14', ex + e * 6 - 2, ey - 1, 5, 4); dot(cold ? '#ffffff' : '#fff6b0', ex + e * 6 - 1, ey, 3, 2); }
  }
  for (let i = 0; i < 16; i++) { const p = phase(t, i, cold ? 0.3 : 0.6); if (cold) dot(i % 3 ? r[3]! : '#ffffff', p * 104 - 4, rnd(i, 3) * 94 + Math.sin(t * 2 + i) * 4, i % 3 ? 1 : 2, 1); else dot(p > 0.6 ? r[1]! : r[3]!, rnd(i, 3) * SIZE + Math.sin(t * 4 + i) * 2, 92 - p * 92); }
}

const SCENES: Record<SpellLook['scene'], (s: Stage, k: SpellLook) => void> = {
  fire: element, wind: element,
  heal(s, k) {
    const { dot, t } = s, n = k.mode, hex = k.color;
    for (let i = 0; i < 6 + n * 3; i++) { const a = (i / (6 + n * 3)) * TAU + t * 0.2; for (let r = 18; r < 34 + n * 7; r++) if (bayer(r & 3, i & 3) > (r - 14) * 0.45) dot(hex, C + Math.cos(a) * r, 44 + Math.sin(a) * r); }
    glow(dot, C, 44, 27 + n * 3 + Math.sin(t * 4) * 2, blend(hex, INK, 0.3));
    // Athelas around a beating heart: one more pair of leaves for each greater healing.
    for (let i = 0; i <= n; i++) for (const e of [-1, 1]) { const y = 80 - i * 15, x = C + e * (24 + (i % 2) * 6), sway = Math.sin(t * 2 + i) * 1.5; line(dot, '#2f6a34', C + e * 6, 92, x, y); for (let q = 0; q < 15; q++) { const w = Math.sin((q / 14) * Math.PI) * 4.4; dot(q > 9 ? '#b8f090' : '#62b84c', x + e * q * 0.75 + sway, y - q * 0.75 - w, 1, w * 2); dot('#2f7a3c', x + e * q * 0.75 + sway, y - q * 0.75 + w - 1, 1, 1); dot('#d8ffc0', x + e * q * 0.75 + sway, y - q * 0.75); } }
    const beat = Math.sin(t * 5) > 0.55 ? 2 : 0; put(s, glyphPic('heart', 1.9), C, 44 - beat); if (n === 3) circle(dot, '#ffe890', C, 17, 13, 4);
    for (let i = 0; i < 10 + n * 5; i++) { const p = phase(t, i, 0.4), x = rnd(i, 1) * 80 + 8, y = 92 - p * 86; if (i % 3) dot(i % 2 ? hex : WHITE, x, y, 1, 2); else { dot(hex, x - 1, y, 3, 1); dot(hex, x, y - 1, 1, 3); } }
  },
  ward(s, k) {
    const { dot, t } = s, hex = k.color, lite = blend(hex, WHITE, 0.55), deep = blend(hex, INK, 0.5);
    if (k.mode === 0) for (let i = 0; i < 7; i++) { const x = 8 + i * 12, h = 46 + Math.sin(t * 3 + i) * 5 + (i % 2) * 8; for (let y = 0; y < h; y++) { dot(y % 9 === 0 ? WHITE : deep, x, 88 - y, 7, 1); dot(lite, x, 88 - y); dot(hex, x + 1, 88 - y, 3, 1); } for (let q = 0; q < 6; q++) dot(lite, x + q / 2, 88 - h - q, 7 - q, 1); rune(dot, WHITE, x + 2, 58 + Math.sin(t * 2 + i) * 6, i); if (i < 6) for (const y of [52, 74]) dot(hex, x + 7, y, 5, 3); }
    else if (k.mode === 1) {
      glow(dot, C, C, 36, deep); put(s, glyphPic('shield', 2.6), C, 50);
      for (let i = 0; i < 5; i++) { const p = phase(t, i, 0.6), a = -2.8 + i * 0.62, hit = 0.55, r = p < hit ? 72 - (p / hit) * 40 : 32 + (p - hit) * 70, b = p < hit ? a : a + (p - hit) * 1.9, x = C + Math.cos(b) * r, y = 50 + Math.sin(b) * r, d = p < hit ? b : b + p * 9; line(dot, '#caa26a', x, y, x + Math.cos(d) * 10, y + Math.sin(d) * 10); dot('#e8f0f8', x - 1, y - 1, 3, 3); if (Math.abs(p - hit) < 0.08) { spark(dot, lite, x, y, 6); circle(dot, WHITE, C, 50, 32, 34, (q) => Math.abs(Math.atan2(Math.sin(q - a), Math.cos(q - a))) < 0.6); } }
    } else if (k.mode === 2) { glow(dot, C, C, 24, deep); put(s, glyphPic('figure', 1.5), C, 54); const all = [0, 1, 2, 3].map((i) => t * 1.3 + (i * TAU) / 4).sort((a, b) => Math.sin(a) - Math.sin(b)); circle(dot, hex, C, 54, 33, 11); for (const a of all) { if (Math.sin(a) < 0) glow(dot, C + Math.cos(a) * 33, 52 + Math.sin(a) * 11, 14, deep); put(s, glyphPic('shield', Math.sin(a) > 0 ? 1.3 : 1), C + Math.cos(a) * 33, 52 + Math.sin(a) * 11); } }
    else for (let j = 0; j < 10; j++) for (let i = -1; i < 7; i++) { const x = i * 16 + (j % 2) * 8, y = 88 - j * 8, up = Math.max(0, Math.sin(t * 0.9 - j * 0.12 - rnd(i + 9, j) * 0.4) * 1.6 + 1); if (up < 0.35) continue; const shine = Math.sin(x * 0.08 + y * 0.1 - t * 4) > 0.75; dot(shine ? WHITE : lite, x, y, 15, 7); dot(shine ? lite : (i + j) % 3 ? hex : blend(hex, INK, 0.2), x + 1, y + 1, 14, 6); dot(deep, x + 1, y + 6, 14, 1); if ((i * 3 + j) % 7 === 0) rune(dot, WHITE, x + 6, y + 2, i + j + 3); }
  },
  dome(s, k) {
    const { dot, t } = s, hex = k.color, deep = blend(hex, INK, 0.5), m = k.mode;
    magicCircle(s, hex, 83, 36);
    if (m === 1) for (let i = 0; i < 6; i++) { const x = 10 + i * 15 + Math.sin(t * 0.7 + i) * 3; for (let y = 0; y < 84; y++) for (let q = 0; q < 6; q++) if (bayer((x + q) & 3, y & 3) > 7 + y * 0.05) dot(i % 2 ? hex : '#fff6c8', x + q - (y - 42) * 0.12, y); }
    put(s, glyphPic(k.glyph, m === 3 ? 2 : 1.9), C, 60);
    if (m === 3) for (const [x, w] of [[14, 0], [28, 1], [66, 2], [80, 3]] as const) { const y0 = 14 + Math.sin(t * 2 + w) * 4; for (let y = y0; y < 90; y++) for (let q = 0; q < 6; q++) if (q === 0 || q === 5 || y < y0 + 1 || bayer((x + q) & 3, Math.round(y + t * 12) & 3) > 9) dot(q === 0 ? WHITE : hex, x + q, y + (q - 3) * 0.6); }
    else {
      const R = m === 2 ? 42 : 36, cy = 58;
      for (let j = -R; j <= 28; j++) for (let i = -R; i <= R; i++) { const d = Math.hypot(i, j) / R; if (d > 1) continue; const wave = Math.sin(d * 14 - t * 5); if (d > 0.965) dot(m ? WHITE : hex, C + i, cy + j); else if (d > 0.78 && bayer((C + i) & 3, (cy + j) & 3) > 19 - d * 14 - wave * 2) dot(hex, C + i, cy + j); }
      circle(dot, WHITE, C - 13, 34, 9, 5, (a) => a > 2.6 && a < 4.6);
      if (m === 2) for (let i = 0; i < 14; i++) { const a = Math.PI + (i / 14) * Math.PI + ((t * 0.3) % (Math.PI / 14)); rune(dot, WHITE, C + Math.cos(a) * 35 - 1, cy + Math.sin(a) * 35 - 1, i); }
    }
    for (let i = 0; i < 14; i++) { const p = phase(t, i, 0.35); dot(i % 2 ? hex : WHITE, rnd(i, 1) * 90 + 3, m === 1 ? p * 88 : 88 - p * 84); }
    if (m === 0) for (let i = 0; i < 4; i++) { const p = phase(t, i, 0.5), a = -2.6 + i * 0.7, r = 60 - Math.min(p, 0.6) * 40; dot(deep, C + Math.cos(a) * r, 58 + Math.sin(a) * r, 4, 4); dot('#ff8060', C + Math.cos(a) * r, 58 + Math.sin(a) * r, 2, 2); if (p > 0.55 && p < 0.72) spark(dot, WHITE, C + Math.cos(a) * 36, 58 + Math.sin(a) * 36, 5); }
  },
  words(s, k) {
    const { dot, t } = s, hex = k.color, m = k.mode, calm = m === 1, shake = m === 0 || m === 3 ? Math.round(Math.sin(t * 31)) : 0;
    // The word is spoken: rings of letters run outwards.
    for (let q = 0; q < 4; q++) { const p = (t * (calm ? 0.25 : 0.5) + q / 4) % 1, r = 16 + p * 40, n = 10 + q * 2; circle(dot, p > 0.6 ? blend(hex, INK, 0.5) : hex, C, C, r, r, (a) => calm || Math.sin(a * (m + 5) + q) > (m === 2 ? 0.3 : -0.2)); if (q % 2 === 0) for (let i = 0; i < n; i++) { const a = (i / n) * TAU + q + (m === 4 ? t : t * 0.2), jag = m === 0 || m === 3 ? (i % 2) * 6 : 0; rune(dot, p > 0.7 ? hex : WHITE, C + Math.cos(a) * (r + jag) - 1, C + Math.sin(a) * (r + jag) - 1, i + m, p > 0.45 ? 2 : 1); } }
    glow(dot, C, C, 24 + Math.sin(t * 5) * 3, blend(hex, INK, 0.42));
    put(s, glyphPic(k.glyph, m === 5 || m === 6 ? 2.1 : 1.8), C + shake, C + (calm ? Math.sin(t * 2) * 3 : 0));
    if (m === 2) for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + 0.2; line(dot, hex, C + Math.cos(a) * 46, C + Math.sin(a) * 46, C + Math.cos(a) * 24, C + Math.sin(a) * 24, 2); line(dot, WHITE, C + Math.cos(a) * 46, C + Math.sin(a) * 46, C + Math.cos(a) * 26, C + Math.sin(a) * 26); }
    if (m === 4) for (let i = 0; i < 5; i++) { const a = t * 3 + (i / 5) * TAU; spark(dot, '#ffe070', C + Math.cos(a) * 25, C - 16 + Math.sin(a) * 8, 3); }
    if (m === 3) for (let i = 0; i < 3; i++) if ((t * 2 + i / 3) % 1 < 0.4) bolt(dot, hex, 14 + i * 32, 6 + i * 6, 76, Math.floor(t * 2) + i * 7);
    if (m === 0) for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU, r = 25 + ((t * 40 + i * 9) % 22); line(dot, WHITE, C + Math.cos(a) * r, C + Math.sin(a) * r, C + Math.cos(a) * (r + 7), C + Math.sin(a) * (r + 7)); }
    if (m === 6) for (let i = 0; i < 14; i++) { const p = phase(t, i, 0.35); glow(dot, rnd(i, 1) * SIZE, 98 - p * 60, 7 - p * 5, '#2a1048'); }
  },
  omen(s, k) {
    const { dot, t, ctx } = s, hex = k.color;
    if (k.mode === 0) {
      auraOf(s, 'shadow', false); const beat = Math.sin(t * 7) > 0.6 ? 2 : 0; glow(dot, C, C, 30, '#5a1c80'); put(s, glyphPic('heart', 2.5), C + Math.round(Math.sin(t * 26)), 50 - beat);
      // Cracks across the heart, and claws of shadow closing on it.
      let x = C - 2; for (let y = 34; y < 66; y += 4) { const to = C + (rnd(y) - 0.5) * 13; line(dot, INK, x, y, to, y + 4, 2); x = to; }
      for (const e of [-1, 1]) for (let q = 0; q < 4; q++) { const reach = 20 + Math.sin(t * 1.8) * 5; for (let i = 0; i < reach; i++) { const w = 5 - (i / reach) * 4; dot('#120820', C + e * (47 - i), 28 + q * 13 + Math.sin(i * 0.16 + q) * 5, w, w); if (i > reach - 3) dot(hex, C + e * (47 - i), 28 + q * 13 + Math.sin(i * 0.16 + q) * 5); } }
    } else if (k.mode === 1) {
      ctx.drawImage(glyphPic('tMountains', 1.5).canvas, 4, 62); ctx.drawImage(glyphPic('tMountains', 1.8).canvas, 48, 58); const flash = (t * 1.3) % 1 < 0.2;
      for (let i = 0; i < 46; i++) { const p = phase(t, i, 1.5); dot('#6a7cc0', rnd(i, 1) * 104 - p * 12, 22 + p * 74, 1, 4); }
      for (let i = 0; i < 16; i++) { const x = ((rnd(i, 1) * 110 + t * 4 * (i % 2 ? 1 : 0.6)) % 116) - 10, y = 9 + rnd(i, 2) * 20; for (let j = -8; j <= 8; j++) { const w = Math.sqrt(64 - j * j) * 1.5; dot(j < -4 ? (flash ? '#e8ecff' : '#7480b4') : j < 2 ? '#414a78' : '#252a4c', x - w, y + j, w * 2, 1); } }
      if (flash) { const b = Math.floor(t * 1.3); bolt(dot, '#fff2a0', 18 + rnd(b) * 60, 26, 62, b); }
    } else {
      for (let i = 0; i < 7; i++) flame(dot, ramp(hex), 4 + i * 15, 97, 11, 30 + Math.abs(i - 3) * 8, t + i); glow(dot, C, 40, 34, '#8a2010'); put(s, glyphPic('burningEye', 2.4), C, 40);
      for (let i = 0; i < 6; i++) { const x = 8 + i * 16, up = Math.abs(Math.sin(t * 5 + i * 1.1)) * 6; dot('#140a14', x, 82 - up, 7, 16); dot('#140a14', x + 1, 77 - up, 5, 6); line(dot, '#140a14', x + 7, 84 - up, x + 10, 66 - up, 2); dot('#d8c8c0', x + 10, 62 - up, 2, 5); dot('#ff5030', x + 2, 79 - up); dot('#ff5030', x + 4, 79 - up); }
    }
  },
  curse(s, k) {
    const { dot, t } = s, hex = k.color, m = k.mode, f = glyphPic(k.glyph, m === 2 ? 2.4 : 2.7).forge, x0 = Math.round(C - f.size / 2), y0 = Math.round(50 - f.size / 2 + (m === 2 ? Math.sin(t * 2) * 2 : 0));
    if (m === 2) { for (let i = 0; i < 7; i++) flame(dot, [blend(hex, INK, 0.7), blend(hex, INK, 0.35), hex, blend(hex, WHITE, 0.4), WHITE], 14 + i * 12, 94, 10, 60 - Math.abs(i - 3) * 9, t + i); glow(dot, C, 48, 26, '#2a1048'); }
    else glow(dot, C, 52, 36, blend(hex, INK, 0.5));
    const drain = (Math.sin(t * 1.1) + 1) / 2;
    stamp(s, f, x0, y0, (c, i, j) => { if (c.length !== 7 || c === INK) return c; if (m === 2) return (j > f.size * 0.3 && j < f.size * 0.56 && c === '#1d1020') ? hex : c; if (m === 1) return blend(c, hex, 0.25 + 0.35 * drain + (bayer(i & 3, j & 3) > 11 ? 0.2 : 0)); return j < f.size * drain ? blend(c, '#5a5f70', 0.8) : c; });
    if (m === 0) for (let i = 0; i < 24; i++) { const p = phase(t, i, 0.45), a = rnd(i, 1) * TAU; dot(p < 0.5 ? '#ff8080' : hex, C + Math.cos(a + p * 2) * p * 46, 50 + Math.sin(a + p * 2) * p * 44, p < 0.4 ? 2 : 1, p < 0.4 ? 2 : 1); }
    if (m === 1) for (let i = 0; i < 13; i++) { const p = phase(t, i, 0.3), x = rnd(i, 1) * 90 + 3; circle(dot, hex, x, 94 - p * 88, 1.5 + rnd(i, 2) * 3); glow(dot, x + 5, 92 - p * 60, 7, '#4a6a18'); }
    if (m === 2) for (let i = 0; i < 6; i++) { const a = t * 0.9 + (i / 6) * TAU; rune(dot, WHITE, C + Math.cos(a) * 40 - 2, 46 + Math.sin(a) * 30, i, 2); }
  },
  conjure(s, k) {
    const { t, dot } = s, hex = k.color, rise = Math.min(1, ((t * 0.32) % 1.25) * 1.5); magicCircle(s, hex, 80, 38);
    const one = (scale: number, x: number, floor: number, late: number) => { const f = glyphPic(k.glyph, scale).forge, up = Math.max(0, Math.min(1, rise * 1.4 - late)), edge = f.size * (1 - up); stamp(s, f, Math.round(x - f.size / 2), floor - f.size, (c, i, j) => (j < edge ? null : j < edge + 3 ? WHITE : j < edge + 9 && bayer(i & 3, j & 3) > 7 ? hex : c)); };
    if (k.mode === 1) { one(1.2, 24, 78, 0.25); one(1.2, 72, 78, 0.35); one(2, C, 86, 0); } else if (k.mode === 2) { one(1.5, 22, 74, 0.3); one(1.5, 74, 74, 0.4); one(2.1, C, 90, 0); } else one(2.9, C, 86, 0);
    for (let i = 0; i < 18; i++) { const p = phase(t, i, 0.4), a = rnd(i, 1) * TAU; if (i % 3 === 0) glow(dot, C + Math.cos(a) * 38, 84 - p * 26, 8 - p * 5, blend(hex, '#d8d0e0', 0.5)); else dot(i % 2 ? hex : WHITE, C + Math.cos(a) * 38, 80 + Math.sin(a) * 10 - p * 66, 1, 2); }
  },
  stride(s, k) {
    const { dot, t } = s, hex = k.color, m = k.mode, v = 30 + m * 28;
    for (let x = 0; x < SIZE; x++) { const a = x + t * v * 0.25, b = x + t * v * 0.6, y = 52 - Math.abs(Math.sin(a * 0.045)) * 17 - Math.abs(Math.sin(a * 0.11)) * 5, z = 68 - Math.sin(b * 0.07) * 4; dot(blend(hex, '#141030', 0.72), x, y, 1, 50); dot(blend(hex, '#1c2430', 0.55), x, z, 1, 30); }
    if (m === 2) for (let y = 70; y < SIZE; y++) { const q = (y - 70) / 26, w = 4 + q * 26, x = C + Math.sin((1 - q) * 4 + t) * (1 - q) * 14; dot('#c89a40', x - w, y, w * 2, 1); dot('#ffe898', x - w * 0.8, y, w * 1.6, 1); if (Math.floor(y * 0.5 - t * 9) % 4 === 0) dot('#d8ac50', x - 1, y, 3, 1); } else for (let i = 0; i < 14; i++) dot(hex, ((i * 23 - t * v * 1.6) % 110 + 110) % 110 - 6, 76 + (i * 5) % 18, 5, 1);
    for (let i = 0; i < 6 + m * 5; i++) { const p = phase(t, i, 0.8 + m * 0.35), y = 24 + rnd(i, 3) * 50; line(dot, i % 3 ? hex : WHITE, 100 - p * 130, y, 112 + m * 8 - p * 130, y); }
    for (const [d, late] of [[-7, 0.5], [9, 0]] as const) { const a = t * (5 + m * 2.5) + late * TAU, x = C + d + Math.cos(a) * 9, y = 52 - Math.max(0, Math.sin(a)) * 13; for (let q = 0; q < m + 1; q++) for (let i = 0; i < 9; i++) dot(q ? hex : WHITE, x - 19 - i - q * 2, y - 8 + q * 5 - Math.sin(i * 0.3) * 6, 2, 2); put(s, glyphPic('boot', 1.7), x, y); }
  },
  gate(s, k) {
    const { dot, t, ctx } = s, hex = k.color, r = 27;
    for (let j = -38; j <= 38; j++) for (let i = -r; i <= r; i++) { const d = Math.hypot(i / r, j / 38); if (d > 1) continue; const a = Math.atan2(j / 38, i / r), v = Math.sin(a * 3 + d * 9 - t * 5) + (bayer((i + 64) & 3, (j + 64) & 3) / 16 - 0.5) * 0.9; dot(d < 0.3 ? blend(hex, WHITE, 0.6) : v > 0.6 ? blend(hex, WHITE, 0.35) : v > -0.2 ? hex : blend(hex, INK, 0.55), C + i, 46 + j); }
    if (k.mode === 3) { const f = glyphPic(k.glyph, 2.1).forge, gone = (Math.sin(t * 1.5) + 1) * 8.4; stamp(s, f, C - 25, 22, (c, i, j) => { const b = bayer(i & 3, j & 3); return b < gone - 1 ? null : b < gone + 1 ? WHITE : c; }); for (let i = 0; i < 26; i++) { const p = phase(t, i, 0.6), a = rnd(i, 1) * TAU + p * 3; dot(i % 2 ? WHITE : hex, C + Math.cos(a) * p * 45, 46 + Math.sin(a) * p * 45, 2, 2); } for (let q = 0; q < 3; q++) circle(dot, q % 2 ? hex : WHITE, C, 46, r + 3 + q * 4, 41 + q * 3, (a) => Math.sin(a * 5 + t * (q % 2 ? 4 : -4)) > 0); return; }
    glow(dot, C, 50, 24, blend(hex, WHITE, 0.6)); put(s, glyphPic(k.glyph, 1.8), C, 50 + Math.sin(t * 2));
    // A stone arch of the homeland, or a leafy one for any small hold.
    for (let i = 0; i <= 40; i++) { const q = i / 40, a = Math.PI * (1 + q), side = q < 0.02 || q > 0.98, x = C + Math.cos(a) * 32, y = 44 + Math.sin(a) * 38; if (k.mode === 2) { dot('#5a3c20', x - 2, y, 5, 5); if (i % 2) { dot('#5cb04a', x - 4 + (i % 4) * 2, y - 3, 5, 4); dot('#b8f080', x - 3 + (i % 4) * 2, y - 3, 2, 1); } } else { dot(INK, x - 5, y - 1, 11, 8); dot(i % 4 ? '#b8a890' : '#8a7c70', x - 4, y, 9, 6); dot('#f0e4c8', x - 4, y, 9, 1); } if (side) for (let j = 0; j < 50; j++) { if (k.mode === 2) dot('#5a3c20', x - 2, y + j, 5, 1); else { dot(INK, x - 5, y + j, 11, 1); dot(j % 8 ? (j % 16 < 8 ? '#b8a890' : '#a0917e') : '#6c6058', x - 4, y + j, 9, 1); } } }
    if (k.mode === 0) ctx.drawImage(glyphPic('crown', 0.9).canvas, C - 11, 0); else if (k.mode === 1) for (const x of [16, 80]) flame(dot, ramp('#ff8a2a'), x, 28, 4, 14, t + x);
    for (let i = 0; i < 12; i++) { const p = phase(t, i, 0.5), a = rnd(i, 1) * TAU; dot(WHITE, C + Math.cos(a) * 26 * (1 - p), 46 + Math.sin(a) * 36 * (1 - p)); }
  },
  lore(s, k) {
    const { dot, t } = s, hex = k.color;
    // An open book: letters rise from the page and the answer takes shape above it.
    for (let i = 0; i < 7; i++) { const x0 = C - 30 + i * 10; for (let y = 0; y < 52; y++) for (let q = 0; q < 6; q++) if (bayer((x0 + q) & 3, y & 3) > 9 + (y / 52) * 5 + Math.sin(t * 2 + i) * 2) dot(blend(hex, INK, 0.25), C + (x0 + q - C) * (1 + y / 90), 78 - y); }
    dot(INK, 9, 77, 78, 15); dot('#7a3a28', 10, 78, 76, 13); dot('#b0643c', 10, 78, 76, 1);
    for (const e of [-1, 1]) for (let i = 1; i < 36; i++) { const x = C + e * i - (e > 0 ? 1 : 0), y = 80 - Math.sin((i / 36) * Math.PI) * 7; dot('#e8d8b0', x, y, 1, 9); dot('#fff8e0', x, y, 1, 2); if (i > 4 && i < 32 && i % 4) for (const l of [3, 5, 7]) dot('#a88c60', x, y + l); } dot('#7a5a3a', C - 1, 79, 1, 10);
    glow(dot, C, 38, 28 + Math.sin(t * 3) * 2, blend(hex, INK, 0.45)); circle(dot, hex, C, 38, 29, 29, (a) => Math.sin(a * 8 + t * 2) > -0.4); circle(dot, blend(hex, WHITE, 0.5), C, 38, 32, 32, (a) => Math.sin(a * (3 + k.mode) - t * 3) > 0.35);
    const f = glyphPic(k.glyph, 1.9).forge, scan = ((t * 34) % 90) - 20; stamp(s, f, C - 23, Math.round(15 + Math.sin(t * 2) * 1.5), (c, _i, j) => (Math.abs(j - scan) < 1.5 ? WHITE : c.length === 7 && Math.abs(j - scan) < 4 ? blend(c, hex, 0.6) : c));
    for (let i = 0; i < 12; i++) { const p = phase(t, i, 0.3); rune(dot, p > 0.6 ? hex : WHITE, 14 + rnd(i, 1) * 66 + Math.sin(t + i) * 3, 78 - p * 70, i); }
  },
  dial(s, k) {
    const { dot, t } = s, hex = k.color, deep = blend(hex, INK, 0.55), exact = k.mode === 4 || k.mode === 6, sweep = t * 1.8;
    // A diviner's chart: hexes, a turning beam, and the quarry flaring as it passes.
    for (let j = -44; j <= 44; j++) for (let i = -44; i <= 44; i++) { const d = Math.hypot(i, j); if (d > 43) continue; const lag = (((sweep - Math.atan2(j, i)) % TAU) + TAU) % TAU; if (lag < 1.3 && bayer((i + 64) & 3, (j + 64) & 3) > lag * 12) dot(lag < 0.12 ? WHITE : deep, C + i, C + j); }
    for (let q = -3; q <= 3; q++) for (let r = -3; r <= 3; r++) { const x = C + q * 14 + (r & 1) * 7, y = C + r * 12; if (Math.hypot(x - C, y - C) < 40) for (let e = 0; e < 6; e++) { const a = (e / 6) * TAU + Math.PI / 6, b = a + TAU / 6; if (e < 3) line(dot, blend(hex, INK, 0.72), x + Math.cos(a) * 8, y + Math.sin(a) * 8, x + Math.cos(b) * 8, y + Math.sin(b) * 8); } }
    for (const r of [43, 45]) circle(dot, r > 44 ? '#8a6428' : '#ffd878', C, C, r); for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; line(dot, i % 6 ? '#c89a40' : WHITE, C + Math.cos(a) * 42, C + Math.sin(a) * 42, C + Math.cos(a) * (i % 6 ? 40 : 36), C + Math.sin(a) * (i % 6 ? 40 : 36)); }
    const blips = k.mode === 1 || k.mode === 3 ? [[-20, -14], [18, -20], [22, 14], [-14, 22]] : k.mode === 2 ? [[22, -16], [-22, 14]] : [];
    for (const [x, y] of blips as [number, number][]) { const lag = (((sweep - Math.atan2(y, x)) % TAU) + TAU) % TAU; if (lag < 4.4) put(s, glyphPic(k.glyph, 0.7), C + x, C + y); if (lag < 0.8) circle(dot, WHITE, C + x, C + y, 6 + lag * 9); }
    const pulse = (t * 0.8) % 1; circle(dot, pulse > 0.6 ? deep : hex, C, C, 14 + pulse * (exact ? 6 : 20)); put(s, glyphPic(k.glyph, exact ? 1.7 : blips.length ? 1.1 : 1.4), C, C + (exact ? 0 : Math.sin(t * 2) * 2));
    if (exact) { const r = 23 + Math.sin(t * 4) * 2; for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) { dot(WHITE, C + x * r - (x > 0 ? 7 : 0), C + y * r, 8, 2); dot(WHITE, C + x * r, C + y * r - (y > 0 ? 6 : 0), 2, 8); } }
  },
  orb(s, k) {
    const { dot, t, ctx } = s, hex = k.color, R = 35, cy = 42;
    glow(dot, C, cy, 46, blend(hex, INK, 0.5));
    for (const e of [-1, 1]) for (let i = 0; i < 26; i++) { const x = C + e * (31 - i * 0.6), y = 62 + i; dot(INK, x - 3, y, 7, 1); dot('#d89c38', x - 2, y, 5, 1); dot('#ffe08a', x - 2, y); } dot(INK, 23, 86, 50, 8); dot('#c88a30', 24, 87, 48, 6); dot('#ffe08a', 24, 87, 48, 1); for (let i = 0; i < 6; i++) rune(dot, '#6a3c18', 29 + i * 7, 89, i);
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const d = Math.hypot(i, j) / R; if (d > 1) continue; const v = Math.sin(i * 0.12 + t + Math.sin(j * 0.13 + t * 0.7) * 2) + Math.sin(j * 0.15 - t * 0.8) + (bayer((i + 64) & 3, (j + 64) & 3) / 16 - 0.5); dot(d > 0.96 ? INK : v > 1.1 ? blend(hex, WHITE, 0.35) : v > 0.1 ? blend(hex, '#20104a', 0.25) : blend(hex, '#160a30', 0.6), C + i, cy + j); }
    // The vision swims into focus.
    const clear = Math.min(1, 0.85 + 0.45 * Math.sin(t * 1.1)); glow(dot, C, cy, R - 3, blend(hex, '#120828', 0.8)); ctx.save(); ctx.beginPath(); ctx.arc(C, cy, R - 2, 0, TAU); ctx.clip();
    const show = (g: IconName, scale: number, x: number, y: number) => { const f = glyphPic(g, scale).forge; stamp(s, f, Math.round(x - f.size / 2), Math.round(y - f.size / 2), (_c, i, j) => { const w = Math.sin(j * 0.4 + t * 5) * (1 - clear) * 3; const at = f.px[j * f.size + Math.max(0, Math.min(f.size - 1, Math.round(i + w)))]; return bayer(i & 3, j & 3) / 16 < clear + 0.25 ? at || null : null; }); };
    if (k.mode === 2) { show('tForest', 1.2, C - 17, cy + 9); show('tPlains', 1.2, C + 17, cy + 9); show(k.glyph, 1.4, C, cy - 9); } else show(k.glyph, k.mode === 1 ? 2.1 : 2.3, C, cy + 1); ctx.restore();
    for (let i = 0; i < 8; i++) dot(WHITE, C - 22 + i, cy - 15 - i * 0.9 - (i > 3 ? 2 : 0), 3, 2); for (let i = 0; i < 10; i++) { const p = phase(t, i, 0.3); dot(i % 2 ? hex : WHITE, rnd(i, 1) * 92, 90 - p * 88); }
  },
  vision(s, k) {
    const { dot, t } = s, hex = k.color, blink = (t % 5) < 0.35 ? Math.abs((t % 5) / 0.175 - 1) : 1, H = 29 * Math.max(0.06, blink);
    for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU + t * 0.1; for (let r = 40; r < 62; r++) if (bayer(r & 3, i & 3) > (r - 38) * 0.6) dot(hex, C + Math.cos(a) * r, C + Math.sin(a) * r * 0.86); }
    for (let i = -44; i <= 44; i++) { const h = H * (1 - (i / 44) ** 2) ** 0.8; dot(INK, C + i, C - h - 3, 1, h * 2 + 6); dot('#d8a848', C + i, C - h - 2, 1, 2); dot('#a87830', C + i, C + h, 1, 2);
      for (let j = -h; j < h; j++) { const d = Math.hypot(i, j); dot(d < 25 ? (d > 23 ? INK : d < 17 ? blend(hex, '#10081c', 0.8) : Math.sin(Math.atan2(j, i) * 14 + t) > 0 ? hex : blend(hex, INK, 0.4)) : Math.abs(i) > 36 ? '#e0b8b0' : '#f4ead8', C + i, C + j); } }
    if (blink > 0.7) { put(s, glyphPic(k.glyph, 1.35), C, C + Math.sin(t * 2)); dot('#ffffff', C - 13, C - 15, 5, 3); dot('#ffffff', C - 15, C - 12, 3, 2); }
    if (k.mode === 2) { circle(dot, WHITE, C, C, 20); for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) dot(WHITE, C + x * 21 - (x ? 2 : 0), C + y * 21 - (y ? 2 : 0), x ? 5 : 1, y ? 5 : 1); }
    if (k.mode === 0) for (let i = 0; i < 9; i++) { const p = phase(t, i, 0.4); dot('#ffd860', rnd(i, 1) * 90, 94 - p * 24, 3, 2); }
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU - t * 0.3; rune(dot, hex, C + Math.cos(a) * 43 - 1, C + Math.sin(a) * 40 - 1, i); }
  },
};

function spellPainter(spell: Pick<Spell, 'name' | 'school' | 'difficulty'>): Painter {
  const look = spellLook(spell);
  return (s) => { s.ctx.drawImage(backdrop(look.color), 0, 0); SCENES[look.scene](s, look); };
}

function animate(paint: Painter): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE; canvas.className = 'magic-art'; canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d')!;
  const dot: Dot = (hex, x, y, w = 1, h = 1) => { ctx.fillStyle = hex; ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); };
  const at = (t: number) => paint({ dot, ctx, t });
  at(2);
  const start = performance.now(); let last = start;
  const tick = (now: number) => {
    // The card is built just before it is shown: a canvas off the page is done with.
    if (!canvas.isConnected) return;
    if (!reduced.matches && now - last >= FRAME_MS) { last = now; at((now - start) / 1000 + 2); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return canvas;
}

export const artifactArt = (a: Pick<Artifact, 'name' | 'alignment' | 'effects'>): HTMLCanvasElement => animate(artifactPainter(a));
export const spellArt = (s: Pick<Spell, 'name' | 'school' | 'difficulty'>): HTMLCanvasElement => animate(spellPainter(s));
/** One still frame at time t (tests and contact sheets). */
export function paintMagic(ctx: CanvasRenderingContext2D, what: { spell: Pick<Spell, 'name' | 'school' | 'difficulty'> } | { artifact: Pick<Artifact, 'name' | 'alignment' | 'effects'> }, t: number): void {
  const dot: Dot = (hex, x, y, w = 1, h = 1) => { ctx.fillStyle = hex; ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); };
  ('spell' in what ? spellPainter(what.spell) : artifactPainter(what.artifact))({ dot, ctx, t });
}
