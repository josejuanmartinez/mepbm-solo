/**
 * Iconic places of Middle-earth drawn on the map: purely visual, no gameplay effect.
 * Places come from data/landmarks.json (Joverseer hex labels); dragons appear where the
 * player's characters last met one. Every sprite is pixel art painted in code, in the
 * same style as settlements (light from the upper left, ink outlines), cached per
 * (kind, art bucket, animation frame).
 */
import data from '../../../data/landmarks.json';
import { encounterTitle } from '../../engine/encounters';
import type { GameState, HexId } from '../../engine/types';
import { Px, newCanvas, rand, type Sprite } from './sprites';

export type LandmarkKind =
  | 'argonath' | 'eyrie' | 'pathOfDead' | 'erech' | 'webs' | 'ruinsTharbad' | 'hobbiton'
  | 'rhosgobel' | 'beorn' | 'deadFaces' | 'barrows' | 'elvenShips' | 'ruinsFornost' | 'ruinsAnnuminas' | 'ruinsMoria'
  | 'mumakil' | 'caravan' | 'chariot' | 'amonSul' | 'trollCave' | 'whiteTowers' | 'ruinsEregion' | 'lake' | 'ruinsErebor'
  | 'ents' | 'gollumLake' | 'dragon';

export interface Landmark { kind: LandmarkKind; name: string }

interface LandmarkEntry { kind: string; name: string; hexes: string[]; scenarios?: string[] }

/** Kinds whose sprite changes with the map's animation tick (4 frames). */
export const ANIMATED_LANDMARKS: ReadonlySet<LandmarkKind> = new Set<LandmarkKind>(['eyrie', 'pathOfDead', 'deadFaces', 'elvenShips', 'chariot', 'webs', 'dragon', 'lake', 'gollumLake', 'ruinsMoria', 'ents', 'mumakil']);

/** Drawn smaller than a hex (fraction of the normal landmark size). */
export const LANDMARK_SIZE: Partial<Record<LandmarkKind, number>> = { beorn: .4, rhosgobel: .4, trollCave: .6, ents: .8, gollumLake: .7 };

/** Joverseer label XXYY to the 0-based hex id "col,row". */
export function labelToHexId(label: string): HexId {
  return `${Number(label.slice(0, 2)) - 1},${Number(label.slice(2)) - 1}`;
}

const byScenario = new Map<string, ReadonlyMap<HexId, Landmark>>();
export function landmarksFor(scenario: string): ReadonlyMap<HexId, Landmark> {
  let m = byScenario.get(scenario);
  if (!m) {
    const out = new Map<HexId, Landmark>();
    for (const l of (data as { landmarks: LandmarkEntry[] }).landmarks) {
      if (l.scenarios && !l.scenarios.includes(scenario)) continue;
      for (const h of l.hexes) out.set(labelToHexId(h), { kind: l.kind as LandmarkKind, name: l.name });
    }
    m = out;
    byScenario.set(scenario, m);
  }
  return m;
}

const sightingCache = new WeakMap<GameState, ReadonlyMap<HexId, string>>();
/**
 * Where the player last saw each dragon: a dragon encounter found by one of our characters
 * (report data sceneStage 'dragon'), until it is driven off or flies away with an army.
 */
export function dragonSightings(state: GameState): ReadonlyMap<HexId, string> {
  const hit = sightingCache.get(state);
  if (hit) return hit;
  const last = new Map<string, HexId>();
  for (const rep of state.history) {
    if (rep.nationId !== state.playerNationId) continue;
    for (const e of rep.entries) {
      const d = e.data;
      const hex = e.hexes?.[0];
      if (!d || d.sceneStage !== 'dragon' || !hex) continue;
      const name = String(d.sceneTitle ?? '');
      if (d.sceneResponse === undefined) last.set(name, hex);
      else if (d.sceneReward || / joined /.test(e.text)) last.delete(name);
    }
  }
  const pending = state.encounters?.[state.playerNationId];
  if (pending?.stage === 'dragon') last.set(encounterTitle(pending), pending.hex);
  const out = new Map<HexId, string>();
  for (const [name, hex] of last) out.set(hex, name);
  sightingCache.set(state, out);
  return out;
}

// ---------------------------------------------------------------------------
// Painting
// ---------------------------------------------------------------------------

const INK = '#22160c';
type Ramp = readonly [hi: string, lit: string, mid: string, shade: string, dark: string];
const STONE: Ramp = ['#e4dac4', '#cbc4b6', '#a49c8e', '#7b7366', '#565049'];
const GREY: Ramp = ['#b9b3a8', '#958f86', '#76716b', '#58534f', '#3c3836'];
const MARBLE: Ramp = ['#fffdf6', '#efeadf', '#d6cfc0', '#b3ab9c', '#8d8577'];
const GRASS: Ramp = ['#c4d77a', '#9fbb58', '#7f9f47', '#61803a', '#46632f'];
const DOWNS: Ramp = ['#b8c98a', '#94ad68', '#7a9455', '#5f7746', '#475a36'];
const HILL: Ramp = ['#ddc98e', '#cbb57a', '#b39c63', '#957f4f', '#6f5d3b'];
const TIMBER: Ramp = ['#b98a55', '#93683c', '#74502d', '#573a20', '#3b2715'];
const THATCH: Ramp = ['#ecc66a', '#d3a44c', '#b5853a', '#8f662b', '#664820'];
const MOSSY: Ramp = ['#b4c867', '#8fa94b', '#6f8a3a', '#55702e', '#3d5223'];
const ELEPHANT: Ramp = ['#b3aca4', '#918a83', '#77716b', '#5c5752', '#433f3c'];
const DRAGON: Ramp = ['#ec6d45', '#c03a26', '#8e2420', '#601619', '#3a0c10'];
const CAMEL: Ramp = ['#ecc78d', '#d3a465', '#b5854b', '#8f6537', '#664727'];
const HORSE: Ramp = ['#a8714a', '#8a5636', '#6c4129', '#502f1e', '#361f14'];
const WATER = ['#1f4a66', '#2a5d7c', '#3c7593', '#8fbac0', '#d4eee8'] as const;

const cache = new Map<string, Sprite>();
export function clearLandmarkCache(): void { cache.clear(); }

export function landmarkSprite(kind: LandmarkKind, R: number, frame = 0): Sprite {
  const f = ANIMATED_LANDMARKS.has(kind) ? frame & 3 : 0;
  const key = `${kind}|${R}|${f}`;
  let s = cache.get(key);
  if (!s) {
    s = paint(kind, R, f);
    cache.set(key, s);
  }
  return s;
}

function paint(kind: LandmarkKind, R: number, frame: number): Sprite {
  const W = Math.ceil(R * 2.3), H = Math.ceil(R * 2.8);
  const [cv, ctx] = newCanvas(W, H);
  const ox = Math.round(W / 2), oy = Math.round(R * 1.85);
  const u = R / 10;
  const p = new Px(ctx);
  const X = (v: number): number => ox + v * u;
  const Y = (v: number): number => oy + v * u;
  const rnd = rand(R * 131 + kind.length * 977);
  const big = R >= 17;
  const one = Math.max(1, Math.round(u * .35));

  // ------------------------------------------------------------- primitives
  const dot = (x: number, y: number, col: string): void => p.rect(x, y, 1, 1, col);
  function line(x0: number, y0: number, x1: number, y1: number, col: string, w = 1): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) p.rect(x0 + (x1 - x0) * i / n - (w - 1) / 2, y0 + (y1 - y0) * i / n - (w - 1) / 2, w, w, col);
  }
  /** Scanline polygon fill (crisp pixels). */
  function poly(pts: readonly (readonly [number, number])[], col: string): void {
    const ys = pts.map(q => q[1]);
    const y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys));
    ctx.fillStyle = col;
    for (let y = y0; y <= y1; y++) {
      const yc = y + .5, xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
        if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + (yc - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
      }
      xs.sort((m, n) => m - n);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const l = Math.round(xs[i]!), r = Math.round(xs[i + 1]!);
        if (r > l) ctx.fillRect(l, y, r - l, 1);
      }
    }
  }
  /** Inked polygon: outline one pixel wider, then fill. */
  function inkPoly(pts: readonly (readonly [number, number])[], col: string): void {
    const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length, cy = pts.reduce((s, q) => s + q[1], 0) / pts.length;
    poly(pts.map(([x, y]) => [x + Math.sign(x - cx) * 1, y + Math.sign(y - cy) * 1] as const), INK);
    poly(pts, col);
  }
  /** Ellipse shaded by a ramp, lit from the upper left. */
  function ball(cx: number, cy: number, rx: number, ry: number, ramp: Ramp, outline = true): void {
    if (outline) p.oval(cx, cy, rx + 1, ry + 1, INK);
    p.oval(cx, cy, rx, ry, ramp[3]);
    p.oval(cx - rx * .12, cy - ry * .12, rx * .82, ry * .8, ramp[2]);
    p.oval(cx - rx * .3, cy - ry * .32, rx * .5, ry * .45, ramp[1]);
    if (rx > 2) p.rect(cx - rx * .55, cy - ry * .62, Math.max(1, rx * .35), 1, ramp[0]);
  }
  /** Dome (half ellipse standing on `base`), shaded per pixel. */
  function mound(cx: number, base: number, rx: number, ry: number, ramp: Ramp): void {
    const h = Math.round(ry);
    for (let y = 0; y <= h; y++) {
      const t = 1 - y / Math.max(1, h);                 // 1 at the top, 0 at the base
      const hw = rx * Math.sqrt(Math.max(0, 1 - t * t));
      const row = Math.round(base - h + y), l = Math.round(cx - hw), r = Math.round(cx + hw);
      p.rect(l - 1, row - (y === 0 ? 1 : 0), r - l + 3, 1, INK);
      for (let x = l; x <= r; x++) {
        const fx = (x - cx) / Math.max(1, rx), k = fx * .9 + (1 - t) * .5 - .25 + (rnd() - .5) * .12;
        p.rect(x, row, 1, 1, k < -.45 ? ramp[0] : k < -.1 ? ramp[1] : k < .25 ? ramp[2] : k < .55 ? ramp[3] : ramp[4]);
      }
    }
  }
  /** Stone column with half-width hwAt(t) (t: 0 top, 1 bottom), weathered. */
  function column(cx: number, top: number, bottom: number, hwAt: (t: number) => number, ramp: Ramp = STONE, wear = .2): void {
    const h = Math.max(1, Math.round(bottom - top));
    for (let y = 0; y <= h; y++) {
      const t = y / h, hw = hwAt(t), row = Math.round(top + y);
      const l = Math.round(cx - hw), r = Math.round(cx + hw);
      p.rect(l - 1, row, r - l + 3, 1, INK);
      for (let x = l; x <= r; x++) {
        const f = (x - cx) / Math.max(1, hw);
        let col: string = f < -.78 ? ramp[0] : f < -.3 ? ramp[1] : f < .12 ? ramp[2] : f < .55 ? ramp[3] : ramp[4];
        if (rnd() < wear * .12) col = ramp[4];
        p.rect(x, row, 1, 1, col);
      }
    }
    p.rect(cx - hwAt(0) - 1, top - 1, hwAt(0) * 2 + 3, 1, INK);
  }
  /** A jagged rock peak (as on mountain tiles), with optional snow cap. */
  function peak(cx: number, base: number, hw: number, h: number, ramp: Ramp, snow = .3, lean = 0): void {
    const hh = Math.round(h);
    for (let y = 0; y <= hh; y++) {
      const t = y / hh, ridge = cx + hw * (lean * (1 - t) + .05 * Math.sin(t * 11)), span = (t + .03) * hw, row = base - hh + y;
      const l = Math.round(ridge - span * (.94 + .1 * rnd())), r = Math.round(ridge + span * (.94 + .1 * rnd()));
      p.rect(l - 1, row, r - l + 3, 1, INK);
      for (let x = l; x <= r; x++) {
        const f = (x - ridge) / Math.max(1, span), face = f + .12 * Math.sin(12 * f + 3 * t);
        const white = t < snow + Math.sin(f * 9) * .07 + rnd() * .05;
        const rock = face < -.6 ? ramp[0] : face < -.2 ? ramp[1] : face < .15 ? ramp[2] : face < .55 ? ramp[3] : ramp[4];
        p.rect(x, row, 1, 1, white ? (face < 0 ? '#fff9df' : '#b6ced9') : rock);
      }
    }
  }
  function limb(ax: number, ay: number, bx: number, by: number, w: number, ramp: Ramp): void {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay));
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i <= n; i++) {
      const t = i / Math.max(1, n), x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
      if (pass === 0) p.oval(x, y, w + 1, w + 1, INK);
      else { p.oval(x, y, w, w, ramp[3]); p.oval(x - w * .3, y - w * .25, w * .6, w * .6, ramp[1]); }
    }
  }
  function pool(cx: number, cy: number, rx: number, ry: number, light = 0): void {
    p.oval(cx, cy, rx + 1, ry + 1, '#3d3a2c');
    p.oval(cx, cy, rx, ry, WATER[0]);
    p.oval(cx - rx * .1, cy - ry * .1, rx * .8, ry * .7, WATER[1]);
    p.oval(cx - rx * .3, cy - ry * .25, rx * .45, ry * .35, WATER[2]);
    const s = Math.max(1, Math.round(u * .3));
    for (let i = 0; i < 2 + (big ? 2 : 0); i++) {
      const x = cx + (((i * 37 + light * 11) % 13) / 13 - .5) * rx * 1.2, y = cy + (((i * 53 + light * 7) % 11) / 11 - .5) * ry;
      p.rect(x - s, y, 2 * s, 1, WATER[3]);
    }
  }
  function tree(cx: number, ground: number, h: number, dark = false): void {
    p.rect(cx - 1, ground - h * .4, Math.max(2, u * .4), h * .4, '#3b2715');
    const leaf: Ramp = dark ? ['#4f7a4a', '#3a6040', '#2b4c34', '#1f3a2a', '#162a20'] : ['#9fc054', '#7d9e40', '#5e8236', '#46672c', '#334c22'];
    ball(cx, ground - h * .62, h * .34, h * .36, leaf);
  }
  function smoke(x: number, y: number, n: number): void {
    for (let i = 0; i < n; i++) p.oval(x + i * u * .5, y - i * u * 1.1, u * (.45 + i * .15), u * (.4 + i * .12), i % 2 ? '#d8d2c0' : '#ece6d4');
  }
  function brokenWall(x0: number, x1: number, base: number, h: number, ramp: Ramp = STONE): void {
    for (let x = Math.round(x0); x <= x1; x++) {
      const t = (x - x0) / Math.max(1, x1 - x0);
      const top = base - h * (.55 + .45 * Math.abs(Math.sin(t * 5.3 + 1))) - (rnd() < .2 ? u * .5 : 0);
      p.rect(x, top - 1, 1, base - top + 1, INK);
      for (let y = Math.round(top); y < base; y++) {
        const brick = ((Math.floor((y - base) / Math.max(2, u * .8)) & 1) ? x : x + u * .6) % Math.max(3, u * 1.6) < 1;
        const course = (y - base) % Math.max(2, Math.round(u * .8)) === 0;
        p.rect(x, y, 1, 1, course || brick ? ramp[3] : t < .15 ? ramp[0] : x % 3 ? ramp[1] : ramp[2]);
      }
    }
  }
  function rubble(cx: number, cy: number, n: number, ramp: Ramp = STONE): void {
    for (let i = 0; i < n; i++) {
      const x = cx + (rnd() - .5) * u * 9, y = cy + (rnd() - .5) * u * 2, s = u * (.3 + rnd() * .5);
      p.rect(x - 1, y - 1, s + 2, s + 1, INK);
      p.rect(x, y, s, s * .7, rnd() < .5 ? ramp[1] : ramp[2]);
    }
  }
  function figure(cx: number, ground: number, h: number, robe: string, head = '#e0b48a'): void {
    p.rect(cx - h * .18 - 1, ground - h * .75 - 1, h * .36 + 2, h * .75 + 1, INK);
    p.rect(cx - h * .18, ground - h * .75, h * .36, h * .75, robe);
    p.oval(cx, ground - h * .88, h * .14 + 1, h * .14 + 1, INK);
    p.oval(cx, ground - h * .88, h * .14, h * .14, head);
  }

  // ------------------------------------------------------------- the places
  switch (kind) {
    case 'argonath': {
      const Hs = 14 * u, base = Y(4.6);
      const king = (cx: number): void => {
        const ped = base - Hs * .12, waist = base - Hs * .55, shoulder = base - Hs * .76, crown = base - Hs * .97;
        column(cx, ped, base, t => Hs * (.11 + .03 * t), STONE, .6);
        column(cx, shoulder, ped, t => Hs * (.075 + .03 * t * t), STONE, .35);
        p.rect(cx - Hs * .085, waist, Hs * .17, one, STONE[4]);
        const fistX = cx - Hs * .11, fistY = waist + Hs * .02;
        limb(cx - Hs * .085, shoulder + Hs * .03, fistX, fistY, Math.max(1, Hs * .028), STONE);
        const haftX = fistX - u * .2;
        p.rect(haftX - 1, crown + Hs * .04, Math.max(2, u * .5) + 2, ped - crown - Hs * .06, INK);
        p.rect(haftX, crown + Hs * .05, Math.max(1, u * .5), ped - crown - Hs * .08, STONE[3]);
        const bx = haftX - u * .3, by = crown + Hs * .12, bw = Hs * .09, bh = Hs * .13;
        for (let y = 0; y <= bh; y++) {
          const t = y / bh, reach = bw * (.45 + .55 * Math.sin(t * Math.PI));
          p.rect(bx - reach - 1, by + y, reach + 2, 1, INK);
          p.rect(bx - reach, by + y, reach, 1, t < .45 ? STONE[1] : STONE[2]);
          dot(bx - reach, by + y, STONE[0]);
        }
        column(cx, shoulder, waist, t => Hs * (.1 - .025 * t), STONE, .2);
        const elbowX = cx + Hs * .17, elbowY = shoulder - Hs * .03, handX = cx + Hs * .19, handY = crown - Hs * .02;
        limb(cx + Hs * .09, shoulder + Hs * .02, elbowX, elbowY, Math.max(1, Hs * .03), STONE);
        limb(elbowX, elbowY, handX, handY + Hs * .07, Math.max(1, Hs * .026), STONE);
        const pw = Math.max(3, Hs * .065), ph = Math.max(3, Hs * .085);
        p.rect(handX - pw / 2 - 1, handY - 1, pw + 2, ph + 2, INK);
        p.rect(handX - pw / 2, handY, pw, ph, STONE[1]);
        const hr = Hs * .058, hy = base - Hs * .855;
        ball(cx, hy, hr, hr * 1.25, STONE);
        p.rect(cx - hr * .55, hy - hr * .1, hr * 1.1, one, STONE[4]);
        const cw = hr * 1.1, cy0 = hy - hr * 1.15;
        p.rect(cx - cw - 1, cy0 - 1, cw * 2 + 2, Math.max(2, u * .6) + 2, INK);
        p.rect(cx - cw, cy0, cw * 2, Math.max(2, u * .6), STONE[1]);
        for (const k of [-1, 0, 1]) {
          const ph2 = (k === 1 ? .35 : k === 0 ? 1.4 : 1) * u;
          p.rect(cx + k * cw * .75 - 1, cy0 - ph2 - 1, Math.max(1, u * .5) + 2, ph2 + 1, INK);
          p.rect(cx + k * cw * .75, cy0 - ph2, Math.max(1, u * .5), ph2, STONE[k < 0 ? 0 : 2]);
        }
      };
      // One king per hex: the Pillars of the Kings stand on either side of the Anduin (2619, 2719).
      king(X(0));
      break;
    }
    case 'eyrie': {
      peak(X(4), Y(5.5), 3.6 * u, 8 * u, GREY, .25, .1);
      const cx = X(-1.2), summit = Y(5) - 15 * u;
      for (let y = Math.round(summit); y <= Y(5); y++) {
        const t = (y - summit) / (Y(5) - summit), hw = u * (1.2 + 4 * t * t), c = cx + u * .8 * Math.sin(t * 3);
        const l = Math.round(c - hw), r = Math.round(c + hw);
        p.rect(l - 1, y, r - l + 3, 1, INK);
        for (let x = l; x <= r; x++) {
          const f = (x - c) / hw;
          p.rect(x, y, 1, 1, (Math.round(y / Math.max(2, u)) % 3 === 0 && f < .3) ? GREY[0] : f < -.4 ? GREY[1] : f < .2 ? GREY[2] : f < .6 ? GREY[3] : GREY[4]);
        }
      }
      p.oval(cx, summit + u * .4, 2.2 * u + 1, .8 * u + 1, INK);
      p.oval(cx, summit + u * .4, 2.2 * u, .8 * u, '#6b4423');
      for (let i = 0; i < 5; i++) line(cx - 2 * u + i * u, summit + u * (.1 + (i % 2) * .5), cx - 1.2 * u + i * u, summit + u * .8, '#3a2414');
      // a great eagle wheeling over the nest
      const ex = X(1.5), ey = Y(-12.5) + [0, -1, 0, 1][frame]! * Math.max(1, u * .5);
      const tip = [-2.6, -1.2, .6, -1.2][frame]! * u;
      for (const s of [-1, 1]) {
        const pts: [number, number][] = [[ex, ey - u * .4], [ex + s * 2.6 * u, ey + tip * .6 - u * .5], [ex + s * 5.2 * u, ey + tip], [ex + s * 4.4 * u, ey + tip + u * .7], [ex + s * 2.2 * u, ey + tip * .4 + u * .6], [ex, ey + u * .5]];
        inkPoly(pts, '#7a5128');
        line(ex + s * 3.8 * u, ey + tip + u * .2, ex + s * 5 * u, ey + tip + u * .3, '#2b1a0e', Math.max(1, Math.round(u * .3)));
      }
      ball(ex, ey, 1.2 * u, .7 * u, ['#c79a5a', '#9a6b38', '#7a5128', '#5a3a1e', '#3b2512']);
      p.oval(ex + u * .9, ey - u * .4, u * .5 + 1, u * .45 + 1, INK);
      p.oval(ex + u * .9, ey - u * .4, u * .5, u * .45, '#e4c27a');
      dot(ex + u * 1.4, ey - u * .3, '#ffcf3a');
      break;
    }
    case 'pathOfDead': {
      peak(X(-4), Y(4), 5 * u, 13 * u, GREY, .22, .1);
      peak(X(4.5), Y(4), 5 * u, 11 * u, GREY, .18, -.1);
      inkPoly([[X(-7), Y(5)], [X(-6), Y(-3)], [X(6), Y(-3)], [X(7), Y(5)]], GREY[3]);
      for (let i = 0; i < (big ? 40 : 12); i++) dot(X(-6 + rnd() * 12), Y(-3 + rnd() * 8), rnd() < .5 ? GREY[2] : GREY[4]);
      // the Dark Door: a black arch with a dead tree beside it
      p.oval(X(0), Y(0), 2.6 * u, 2.6 * u, INK);
      p.rect(X(-2.6), Y(0), 5.2 * u, 5 * u, INK);
      p.oval(X(0), Y(0), 2.1 * u, 2.1 * u, '#07060a');
      p.rect(X(-2.1), Y(0), 4.2 * u, 5 * u, '#07060a');
      for (const s of [-1, 1]) p.rect(X(s * 2.4 - .4), Y(-1.5), u * .8, 6.5 * u, GREY[0]);
      line(X(5.5), Y(5), X(5.5), Y(.5), '#2b1e14', Math.max(1, Math.round(u * .5)));
      line(X(5.5), Y(2), X(7), Y(.8), '#2b1e14');
      line(X(5.5), Y(1.2), X(4.4), Y(-.2), '#2b1e14');
      // the Dead, pale in the doorway
      ctx.globalAlpha = [.35, .6, .85, .6][frame]!;
      for (const [dx, h] of [[-1, 3.6], [.3, 4.2], [1.3, 3.2]] as const) {
        p.oval(X(dx), Y(5 - h), u * .7, u * .8, '#cff5de');
        p.rect(X(dx - .6), Y(5.2 - h), 1.2 * u, (h - .4) * u, '#9fd8bc');
        dot(X(dx - .3), Y(5 - h), '#07060a'); dot(X(dx + .2), Y(5 - h), '#07060a');
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'erech': {
      mound(X(0), Y(5.5), 8 * u, 4 * u, DOWNS);
      p.oval(X(0), Y(2.5), 3.6 * u, .9 * u, '#2b2a24');
      p.oval(X(0), Y(-.3), 3.3 * u + 1, 3.1 * u + 1, INK);
      p.oval(X(0), Y(-.3), 3.3 * u, 3.1 * u, '#1d1a22');
      p.oval(X(-.5), Y(-.8), 2.4 * u, 2.2 * u, '#2c2834');
      p.oval(X(-1.1), Y(-1.5), 1.1 * u, 1 * u, '#4a4458');
      p.rect(X(-1.5), Y(-2), Math.max(1, u * .5), one, '#8a8199');
      p.rect(X(-3.5), Y(1.5), 7 * u, one, '#2b2a24');
      for (let i = 0; i < 4; i++) { ctx.globalAlpha = .5; dot(X(-4 + i * 2.6), Y(-3.5 - (i % 2) * 1.5), '#cff5de'); }
      ctx.globalAlpha = 1;
      break;
    }
    case 'webs': {
      for (const tx of [-5.2, 5]) {
        p.rect(X(tx) - 1, Y(-9), 1.4 * u + 2, 14.5 * u, INK);
        p.rect(X(tx), Y(-9), 1.4 * u, 14.5 * u, '#2a2118');
        p.rect(X(tx), Y(-9), Math.max(1, u * .4), 14.5 * u, '#4a3b28');
        ball(X(tx + .7), Y(-10), 3.4 * u, 2.6 * u, ['#456a52', '#2f5440', '#213f36', '#162d27', '#0e1f1c']);
      }
      const cx = X(0), cy = Y(-2.5);
      const spokes = 9, rings = big ? 4 : 2;
      ctx.globalAlpha = .85;
      const pt = (k: number, r: number): [number, number] => {
        const a = k / spokes * Math.PI * 2;
        return [cx + Math.cos(a) * r * 4.8 * u, cy + Math.sin(a) * r * 4.4 * u];
      };
      for (let k = 0; k < spokes; k++) { const [x, y] = pt(k, 1.08); line(cx, cy, x, y, '#ece9df'); }
      for (let r = 1; r <= rings; r++) for (let k = 0; k < spokes; k++) {
        const [x0, y0] = pt(k, r / rings), [x1, y1] = pt(k + 1, r / rings);
        line(x0, y0, x1, y1, '#d9d6cc');
      }
      ctx.globalAlpha = 1;
      // a great spider letting itself down on a thread
      const sy = cy + [0, 1, 2, 1][frame]! * u * .5 + u * 1.6;
      line(cx + u, cy - 4.4 * u, cx + u, sy, '#ece9df');
      for (const s of [-1, 1]) for (let l = 0; l < 4; l++) {
        const kx = cx + u + s * u * 1.6, ky = sy - u * .8 + l * u * .6;
        line(cx + u, sy, kx, ky - u * .5, '#151014');
        line(kx, ky - u * .5, kx + s * u * .9, ky + u * .6, '#151014');
      }
      ball(cx + u, sy + u * .9, 1.2 * u, 1.1 * u, ['#5a4a52', '#3a2e36', '#241c24', '#151014', '#0b080b']);
      ball(cx + u, sy - u * .2, .7 * u, .6 * u, ['#5a4a52', '#3a2e36', '#241c24', '#151014', '#0b080b']);
      dot(cx + u * .7, sy - u * .3, '#ff3b2f'); dot(cx + u * 1.3, sy - u * .3, '#ff3b2f');
      break;
    }
    case 'hobbiton': {
      mound(X(0), Y(5.5), 9 * u, 6.5 * u, GRASS);
      const door = (cx: number, cy: number, r: number, col: string): void => {
        p.oval(cx, cy, r + 1.5, r + 1.5, INK);
        p.oval(cx, cy, r + 1, r + 1, '#6b4423');
        p.oval(cx, cy, r, r, col);
        p.rect(cx - r, cy, 2 * r, r + 1, col);
        p.rect(cx - r - 1, cy + r, 2 * r + 2, 1, '#6b4423');
        dot(cx, cy, '#ffd65e');
      };
      door(X(-3.2), Y(3.2), 1.3 * u, '#2e6b3a');
      door(X(3.3), Y(3.6), 1.1 * u, '#d8a43a');
      for (const [wx, wy] of [[-5.5, 3.6], [-.8, 2.6], [5.6, 4]] as const) { p.oval(X(wx), Y(wy), u * .6 + 1, u * .6 + 1, INK); p.oval(X(wx), Y(wy), u * .6, u * .6, '#ffe39a'); }
      p.rect(X(1.2) - 1, Y(-.8) - 1, u + 2, 1.6 * u + 1, INK);
      p.rect(X(1.2), Y(-.8), u, 1.6 * u, '#8a4a32');
      smoke(X(1.7), Y(-1.8), big ? 4 : 2);
      // the Party Tree on the hill
      p.rect(X(-2.4), Y(-4.5), Math.max(2, u * .7), 4 * u, '#3b2715');
      ball(X(-2.1), Y(-5.6), 3 * u, 2.3 * u, ['#b9d86a', '#8fb84e', '#6c9a3c', '#507a30', '#3a5a24']);
      for (let i = 0; i < (big ? 10 : 4); i++) dot(X(-7 + rnd() * 14), Y(4.8 + rnd() * .6), rnd() < .5 ? '#ff6b6b' : '#ffe14a');
      break;
    }
    case 'rhosgobel': {
      p.oval(X(0), Y(5), 7 * u, 1.6 * u, '#61803a');
      tree(X(-6), Y(4.5), 7 * u, true);
      tree(X(6.2), Y(4.2), 8 * u, true);
      p.rect(X(-3.2) - 1, Y(1) - 1, 6.4 * u + 2, 3.8 * u + 1, INK);
      p.rect(X(-3.2), Y(1), 6.4 * u, 3.8 * u, '#9a7a50');
      p.rect(X(-3.2), Y(1), Math.max(1, u * .6), 3.8 * u, '#b8956a');
      inkPoly([[X(-4.4), Y(1.4)], [X(-1.5), Y(-3)], [X(1.8), Y(-3.2)], [X(4.5), Y(1.4)]], MOSSY[2]);
      poly([[X(-3.9), Y(1)], [X(-1.4), Y(-2.6)], [X(.2), Y(-2.7)], [X(-1.6), Y(1)]], MOSSY[1]);
      for (let i = 0; i < (big ? 14 : 5); i++) dot(X(-3.5 + rnd() * 7.5), Y(-2.5 + rnd() * 3.6), rnd() < .5 ? MOSSY[0] : MOSSY[4]);
      p.oval(X(.4), Y(3.2), u * .9 + 1, u * .9 + 1, INK);
      p.oval(X(.4), Y(3.2), u * .9, u * .9, '#4a2f1a');
      p.rect(X(-.5), Y(3.2), 1.8 * u, 1.6 * u, '#4a2f1a');
      p.rect(X(-2.4), Y(1.8), u, u, '#ffe39a');
      p.rect(X(2.1), Y(-3.6) - 1, u, 1.4 * u, '#6b5a48');
      smoke(X(2.6), Y(-4.6), big ? 3 : 1);
      // rabbits (Radagast's sledge team)
      for (const rx of [-5, 4.8]) { p.oval(X(rx), Y(5.4), u * .7, u * .45, '#c9b08a'); p.rect(X(rx + .4), Y(4.5), Math.max(1, u * .2), u * .6, '#c9b08a'); }
      break;
    }
    case 'ents': {
      // Two shepherds of the trees: bark bodies, branch arms, leafy crowns. They sway, lift their
      // branches in turn, shift their weight from root to root and blink slowly.
      const BARK: Ramp = ['#d2ad78', '#b08656', '#8c653e', '#6c4b2c', '#4a321d'];
      const LEAF: Ramp = ['#d4e77a', '#b0cf58', '#8fb444', '#6f9436', '#4f7027'];
      p.oval(X(0), Y(6), 7 * u, 1.2 * u, '#2a3a1c');
      ([[-2.2, 1, -1, 0], [2.8, .8, 1, 2]] as const).forEach(([ex, h, lean, phase]) => {
        const f = (frame + phase) & 3;
        const sway = [0, .35, 0, -.35][f]! * h;            // crown and trunk top
        const lift = [0, .8, 1.4, .8][f]! * u * h;          // the raised branch rises and falls
        const step = [0, .25, 0, -.25][f]! * u * h;         // weight on one root, then the other
        const g = Y(5.8), top = g - 10 * u * h, w = 1.1 * u * h;
        const cx = X(ex + lean * .3 + sway);
        limb(X(ex - .9 * h), g - Math.max(0, step), X(ex - .4 * h), g - 3.2 * u * h, w * .6, BARK);
        limb(X(ex + .9 * h), g - Math.max(0, -step), X(ex + .4 * h), g - 3.2 * u * h, w * .6, BARK);
        limb(X(ex), g - 3 * u * h, cx, top + 2.4 * u * h, w, BARK);
        const up = (side: number): number => Math.sign(side) === lean ? .6 * u * h - lift : 3 * u * h;
        const hands = [-(2.8 - lean), 2.8 + lean];
        for (const hx of hands) limb(cx + (hx < 0 ? -.6 : .6) * u * h, top + 4 * u * h, cx + hx * u * h, top + up(hx), w * .4, BARK);
        ball(cx, top + 1.4 * u * h, 2.2 * u * h, 1.7 * u * h, LEAF);
        for (const hx of hands) p.oval(cx + hx * u * h, top + up(hx) - .4 * u * h, u * .7 * h, u * .5 * h, LEAF[2]);
        // deep-set green eyes (shut for a moment now and then) and a mossy beard
        const fy = top + 3.4 * u * h;
        if (f !== 3) { dot(cx - .45 * u * h, fy, '#c8f27a'); dot(cx + .45 * u * h, fy, '#c8f27a'); }
        else p.rect(cx - .6 * u * h, fy, 1.2 * u * h, 1, '#3b2a18');
        p.rect(cx - .5 * u * h, fy + u * .8 * h, u * h, 1.4 * u * h, '#6f8f45');
      });
      break;
    }
    case 'beorn': {
      p.oval(X(0), Y(5), 8 * u, 1.6 * u, '#7f9f47');
      // the long timber hall
      p.rect(X(-5.6) - 1, Y(1.4) - 1, 11.2 * u + 2, 3.4 * u + 1, INK);
      for (let x = Math.round(X(-5.6)); x < X(5.6); x++) p.rect(x, Y(1.4), 1, 3.4 * u, (x - X(-5.6)) % Math.max(2, Math.round(u)) === 0 ? TIMBER[4] : x < X(-4.6) ? TIMBER[1] : TIMBER[2]);
      inkPoly([[X(-6.6), Y(1.8)], [X(-4.6), Y(-2.6)], [X(4.8), Y(-2.6)], [X(6.6), Y(1.8)]], THATCH[2]);
      poly([[X(-6), Y(1.4)], [X(-4.4), Y(-2.2)], [X(-.5), Y(-2.2)], [X(-1.5), Y(1.4)]], THATCH[1]);
      p.rect(X(-4.6), Y(-2.6), 9.4 * u, one, THATCH[0]);
      for (const gx of [-4.6, 4.8]) { line(X(gx), Y(-2.6), X(gx - 1), Y(-3.8), TIMBER[3], Math.max(1, Math.round(u * .3))); line(X(gx), Y(-2.6), X(gx + 1), Y(-3.8), TIMBER[3], Math.max(1, Math.round(u * .3))); }
      p.rect(X(-.8), Y(2.4), 1.6 * u, 2.4 * u, '#2a1a0e');
      // beehives in front, and the bear himself
      for (const hx of [-6.6, -5, -3.4]) {
        p.oval(X(hx), Y(5.4), u * .9 + 1, u * 1.1 + 1, INK);
        p.oval(X(hx), Y(5.4), u * .9, u * 1.1, '#e0b04e');
        p.rect(X(hx - .9), Y(5.2), 1.8 * u, one, '#a77a2a');
      }
      ball(X(5.2), Y(5.2), 1.8 * u, 1.1 * u, ['#7a5236', '#5a3a24', '#4a2c1a', '#36200f', '#24150a']);
      ball(X(6.8), Y(4.6), .8 * u, .7 * u, ['#7a5236', '#5a3a24', '#4a2c1a', '#36200f', '#24150a']);
      dot(X(7.3), Y(4.5), INK);
      break;
    }
    case 'deadFaces': {
      for (let i = 0; i < (big ? 10 : 4); i++) {
        const rx = X(-7 + rnd() * 14), ry = Y(-1 + rnd() * 6);
        for (const dx of [-.4, 0, .4]) p.rect(rx + dx * u, ry - u * 1.4, Math.max(1, u * .2), 1.4 * u, '#3b4a33');
      }
      const pools = [[-3.6, 1, 0], [3, 2.6, 1], [-.6, 4.8, 2]] as const;
      for (const [px, py, k] of pools) {
        pool(X(px), Y(py), 2.6 * u, 1.1 * u, k);
        // a dead face beneath the water, fading in and out
        ctx.globalAlpha = [.25, .55, .8, .55][(frame + k) & 3]!;
        p.oval(X(px), Y(py), u * .8, u * .65, '#cff5de');
        dot(X(px - .35), Y(py - .15), '#1e3033'); dot(X(px + .3), Y(py - .15), '#1e3033');
        p.rect(X(px - .2), Y(py + .3), Math.max(1, u * .4), 1, '#1e3033');
        ctx.globalAlpha = 1;
        // corpse-candles over the pools
        const fy = Y(py - 2 - [0, .5, 1, .5][(frame + k * 2) & 3]!);
        p.oval(X(px + .8), fy, u * .4, u * .55, '#8af7c2');
        dot(X(px + .8), fy, '#f4ffe0');
      }
      break;
    }
    case 'barrows': {
      mound(X(-5.2), Y(5.8), 3.2 * u, 2.2 * u, DOWNS);
      mound(X(5.2), Y(5.6), 3.4 * u, 2.4 * u, DOWNS);
      mound(X(0), Y(4.2), 5.6 * u, 4.2 * u, DOWNS);
      inkPoly([[X(-1.1), Y(4.2)], [X(-.9), Y(1.8)], [X(.9), Y(1.8)], [X(1.1), Y(4.2)]], '#0e0c10');
      p.rect(X(-1.4), Y(1.5), 2.8 * u, Math.max(1, u * .5), STONE[1]);
      for (const sx of [-3, -1.2, 1, 3]) {
        const top = Y(-.4 - (sx === -1.2 || sx === 1 ? .9 : 0)) - u * 1.6;
        p.rect(X(sx) - 1, top - 1, u * .8 + 2, u * 1.8 + 1, INK);
        p.rect(X(sx), top, u * .8, u * 1.8, STONE[1]);
        p.rect(X(sx) + u * .5, top, Math.max(1, u * .3), u * 1.8, STONE[3]);
      }
      ctx.globalAlpha = .55;
      for (let i = 0; i < (big ? 30 : 10); i++) p.rect(X(-8 + rnd() * 16), Y(4.6 + rnd() * 1.4), u * (.6 + rnd()), 1, '#eef4e6');
      ctx.globalAlpha = 1;
      break;
    }
    case 'elvenShips': {
      const ship = (cx: number, cy: number, s: number): void => {
        const k = (v: number): number => v * u * s;
        for (let i = 0; i < 3; i++) p.rect(cx - k(6) + i * k(2.5), cy + k(1.6), k(1.6), 1, WATER[4]);
        inkPoly([[cx - k(6), cy - k(.4)], [cx + k(4.4), cy - k(.4)], [cx + k(3.2), cy + k(1.4)], [cx - k(4.8), cy + k(1.4)]], '#d9d4c6');
        p.rect(cx - k(5.6), cy - k(.4), k(10), Math.max(1, k(.5)), '#fbf8ee');
        // swan prow
        line(cx + k(4.2), cy - k(.3), cx + k(5.4), cy - k(2.2), INK, Math.max(2, Math.round(k(.7))));
        line(cx + k(4.2), cy - k(.3), cx + k(5.4), cy - k(2.2), '#fbf8ee', Math.max(1, Math.round(k(.45))));
        p.oval(cx + k(5.2), cy - k(2.6), k(.6) + 1, k(.5) + 1, INK);
        p.oval(cx + k(5.2), cy - k(2.6), k(.6), k(.5), '#fbf8ee');
        p.rect(cx + k(5.7), cy - k(2.6), k(.7), Math.max(1, k(.3)), '#e8b84a');
        p.rect(cx - k(.6), cy - k(10.5), Math.max(1, k(.4)), k(10), '#8a6a44');
        inkPoly([[cx - k(.3), cy - k(10)], [cx + k(3.2), cy - k(8.6)], [cx + k(3.6), cy - k(1.6)], [cx - k(.3), cy - k(1.2)]], '#cfd8de');
        poly([[cx, cy - k(9.6)], [cx + k(1.6), cy - k(9)], [cx + k(1.8), cy - k(1.6)], [cx, cy - k(1.4)]], '#f4f8fa');
        p.rect(cx - k(.4), cy - k(11.4), k(1.8), Math.max(1, k(.5)), '#7ab0d8');
      };
      const bob = [0, -1, 0, 1][frame]! * Math.max(1, Math.round(u * .3));
      ship(X(-3.4), Y(-1.8) - bob, .6);
      ship(X(1), Y(3.4) + bob, .9);
      break;
    }
    case 'ruinsFornost': {
      mound(X(0), Y(5.8), 9 * u, 4.6 * u, HILL);
      brokenWall(X(-7), X(-2.2), Y(3.4), 3.6 * u);
      column(X(1.3), Y(-4.5), Y(2.6), t => u * (1.6 + .3 * t), STONE, .5);
      p.rect(X(.9), Y(-2.5), u * .8, u * 1.4, '#16110c');
      p.rect(X(.9), Y(.2), u * .8, u * 1.4, '#16110c');
      for (let x = 0; x < 2 * u; x += Math.max(2, u)) p.rect(X(-.4) + x, Y(-5.4), Math.max(1, u * .6), u, STONE[2]);
      brokenWall(X(3.6), X(7), Y(3.8), 2.6 * u);
      rubble(X(0), Y(4.4), big ? 10 : 4);
      break;
    }
    case 'ruinsAnnuminas': {
      pool(X(3), Y(4.8), 6.6 * u, 2 * u, 1);
      p.rect(X(-8) - 1, Y(3) - 1, 11 * u + 2, 1.4 * u + 2, INK);
      p.rect(X(-8), Y(3), 11 * u, 1.4 * u, MARBLE[2]);
      p.rect(X(-8), Y(3), 11 * u, one, MARBLE[0]);
      const heights = [9, 5.5, 9, 3, 7];
      heights.forEach((h, i) => {
        const cx = X(-6.8 + i * 2.2);
        column(cx, Y(3) - h * u, Y(3), () => u * .7, MARBLE, .15);
        if (h > 8) p.rect(cx - u, Y(3) - h * u - 1, 2 * u, Math.max(1, u * .5), MARBLE[1]);
      });
      p.rect(X(-7.8) - 1, Y(-6.4) - 1, 6.4 * u + 2, u + 2, INK);
      p.rect(X(-7.8), Y(-6.4), 6.4 * u, u, MARBLE[1]);
      for (let d = 0; d < 3; d++) { p.oval(X(-6 + d * 2.4), Y(5.2), u * 1.1 + 1, u * .6 + 1, INK); p.oval(X(-6 + d * 2.4), Y(5.2), u * 1.1, u * .6, MARBLE[d % 2 ? 1 : 3]); }
      break;
    }
    case 'ruinsTharbad': {
      p.oval(X(0), Y(3.6), 9 * u, 2.4 * u, '#5b6744');
      inkPoly([[X(-9), Y(4.2)], [X(-3), Y(2.4)], [X(9), Y(2.6)], [X(9), Y(4.6)], [X(-3), Y(4.6)], [X(-9), Y(5.6)]], WATER[1]);
      for (let i = 0; i < 4; i++) p.rect(X(-6 + i * 3.4), Y(3.6), 1.4 * u, 1, WATER[3]);
      // the broken bridge of the Greyflood
      const deck = Y(-.4);
      for (const [x0, x1] of [[-8, -1.4], [1.8, 8]] as const) {
        p.rect(X(x0) - 1, deck - 1, (x1 - x0) * u + 2, 1.6 * u + 2, INK);
        p.rect(X(x0), deck, (x1 - x0) * u, 1.6 * u, STONE[2]);
        p.rect(X(x0), deck, (x1 - x0) * u, one, STONE[0]);
      }
      for (const px of [-6.2, -2.6, 3.4, 6.8]) column(X(px), deck + 1.6 * u, Y(4.2), t => u * (.8 + .2 * t), STONE, .4);
      for (const ax of [-4.4, 5.1]) { p.oval(X(ax), deck + 2.6 * u, 1.2 * u, 1.1 * u, '#1c2d33'); }
      for (let i = 0; i < 3; i++) p.rect(X(-1.2 + i * .9), deck + (i + 1) * u, u * .7, u * .6, STONE[3]);
      column(X(-7.4), Y(-5), deck, t => u * (1 + .2 * t), STONE, .5);
      p.rect(X(-8.2), Y(-5.6), u, u * .8, STONE[2]);
      for (let i = 0; i < (big ? 8 : 3); i++) { const rx = X(-8 + rnd() * 16); p.rect(rx, Y(5.4) - u * 1.4, Math.max(1, u * .2), 1.4 * u, '#33441f'); }
      break;
    }
    case 'ruinsMoria': {
      peak(X(0), Y(5), 9 * u, 15 * u, GREY, .25);
      p.oval(X(0), Y(0), 3.4 * u + 1, 3.4 * u + 1, INK);
      p.rect(X(-3.4) - 1, Y(0), 6.8 * u + 2, 5 * u, INK);
      p.oval(X(0), Y(0), 3 * u, 3 * u, '#07060a');
      p.rect(X(-3), Y(0), 6 * u, 5 * u, '#07060a');
      // Fire deep in the dark: a red glow rising from the depths, pulsing, with flickering embers.
      const pulse = [.55, .8, 1, .75][frame]!;
      for (const [ry, col, a] of [[4.2, '#5a0d06', .9], [3.2, '#9a1c0a', .75], [2.2, '#e0461a', .6], [1.2, '#ffb347', .45]] as const) {
        ctx.globalAlpha = a * pulse;
        p.oval(X(0), Y(5), 2.8 * u * (ry / 4.2), ry * u, col);
      }
      ctx.globalAlpha = 1;
      p.rect(X(-3.4) - 1, Y(5), 6.8 * u + 2, 2 * u, INK);
      for (let i = 0; i < (big ? 5 : 2); i++) dot(X(-2 + ((i * 7 + frame * 3) % 9) / 2.2), Y(4.4 - ((i * 5 + frame * 2) % 7) * .5), i % 2 ? '#ffd27a' : '#ff6a2a');
      column(X(-4.2), Y(-3.4), Y(5), () => u * .8, GREY, .5);
      column(X(4.2), Y(1), Y(5), () => u * .8, GREY, .5);
      p.rect(X(3.4), Y(1) - u, 1.6 * u, u, GREY[2]);
      inkPoly([[X(5.2), Y(5)], [X(8.6), Y(4)], [X(8.8), Y(5)], [X(5.4), Y(5.8)]], GREY[1]);
      rubble(X(0), Y(5.2), big ? 10 : 4, GREY);
      break;
    }
    case 'ruinsErebor': {
      p.oval(X(0), Y(1), 3 * u + 1, 3 * u + 1, INK);
      p.rect(X(-3) - 1, Y(1), 6 * u + 2, 4.4 * u, INK);
      p.oval(X(0), Y(1), 2.6 * u, 2.6 * u, '#07060a');
      p.rect(X(-2.6), Y(1), 5.2 * u, 4.4 * u, '#07060a');
      column(X(-3.8), Y(-2.6), Y(5.4), () => u * .8, GREY, .5);
      column(X(3.8), Y(2), Y(5.4), () => u * .8, GREY, .5);
      p.rect(X(-4.6) - 1, Y(-2.6) - 1, 4.6 * u + 2, u + 2, INK);
      p.rect(X(-4.6), Y(-2.6), 4.6 * u, u, GREY[1]);
      rubble(X(1), Y(5.6), big ? 12 : 4, GREY);
      // the river Running out of the gate, and the smoke of the old desolation
      inkPoly([[X(-1), Y(5.4)], [X(1), Y(5.4)], [X(2.4), Y(7)], [X(-.4), Y(7)]], WATER[1]);
      smoke(X(-.2), Y(-3.4), big ? 4 : 2);
      break;
    }
    case 'mumakil': {
      // A war-oliphaunt plodding along: legs lifting in turn, the body rocking, the trunk
      // swinging, the ear flapping and the pennant on the tower streaming.
      const mk = (cx0: number, base: number, s: number): void => {
        const k = (v: number): number => v * u * s;
        const bob = [0, .3, 0, .3][frame]!, swing = [0, .6, 1, .6][frame]!;
        const cx = cx0 + k([0, .2, .4, .2][frame]!);
        const top = base - k(bob);
        ([-3.4, -1.4, 1.8, 3.6] as const).forEach((lx, i) => {
          const lift = (i + frame) % 2 ? k(.6) : 0;
          column(cx + k(lx), top - k(4.6), base - lift, () => k(.75), ELEPHANT, .1);
        });
        ball(cx, top - k(5.6), k(5), k(2.8), ELEPHANT);
        ball(cx + k(4.6), top - k(6.6), k(1.8), k(1.9), ELEPHANT);
        ball(cx + k(3.8 - (frame & 1) * .3), top - k(6.6), k(1.1), k(1.5 + (frame & 1) * .2), ELEPHANT);
        limb(cx + k(5.8), top - k(5.8), cx + k(6.6 + swing * .4), top - k(2.4 + swing * .3), Math.max(1, k(.45)), ELEPHANT);
        limb(cx + k(6.6 + swing * .4), top - k(2.4 + swing * .3), cx + k(7.4 + swing), top - k(1.6 + swing * .8), Math.max(1, k(.4)), ELEPHANT);
        for (const ty of [0, .5]) { line(cx + k(5.4), top - k(5.2 - ty), cx + k(7.6), top - k(4.4 - ty), INK, Math.max(2, Math.round(k(.5)))); line(cx + k(5.4), top - k(5.2 - ty), cx + k(7.6), top - k(4.4 - ty), '#f3ecd8', Math.max(1, Math.round(k(.3)))); }
        dot(cx + k(5.4), top - k(7.4), INK);
        // the war-tower on its back
        p.rect(cx - k(3.2) - 1, top - k(11.6) - 1, k(5.2) + 2, k(3.6) + 2, INK);
        p.rect(cx - k(3.2), top - k(11.6), k(5.2), k(3.6), TIMBER[2]);
        p.rect(cx - k(3.6), top - k(8.4), k(6), k(1.4), '#a83224');
        p.rect(cx - k(3.6), top - k(8.4), k(6), Math.max(1, k(.35)), '#e8b84a');
        for (const f of [-2, -.2]) figure(cx + k(f), top - k(11.4), k(2.2), '#c0702e', '#8a5a3a');
        line(cx + k(1.4), top - k(14.4), cx + k(1.4), top - k(11), '#5a3a1e');
        p.rect(cx + k(1.4), top - k(14.4), k([1.4, 1.8, 1.2, 1.6][frame]!), k(.8), '#a83224');
      };
      mk(X(-.8), Y(5.6), 1);
      break;
    }
    case 'caravan': {
      const camel = (cx: number, base: number, s: number, rider: boolean): void => {
        const k = (v: number): number => v * u * s;
        for (const lx of [-1.8, -1, 1, 1.8]) p.rect(cx + k(lx) - 1, base - k(2.6), Math.max(1, k(.35)) + 2, k(2.6), INK);
        for (const lx of [-1.8, -1, 1, 1.8]) p.rect(cx + k(lx), base - k(2.6), Math.max(1, k(.35)), k(2.6), CAMEL[3]);
        ball(cx, base - k(3.4), k(2.6), k(1.3), CAMEL);
        ball(cx - k(.4), base - k(4.6), k(1.3), k(1), CAMEL);
        limb(cx + k(2.2), base - k(3.6), cx + k(3.2), base - k(5.6), Math.max(1, k(.4)), CAMEL);
        ball(cx + k(3.7), base - k(5.8), k(.8), k(.5), CAMEL);
        p.rect(cx - k(2.4), base - k(5.2), k(1.6), k(1.4), '#3a6ea5');
        p.rect(cx + k(.2), base - k(5.4), k(1.4), k(1.2), '#a83224');
        if (rider) { figure(cx - k(.4), base - k(5.2), k(2.6), '#efe6cc', '#9a6a44'); p.rect(cx - k(.9), base - k(7.8), k(1), k(.4), '#efe6cc'); }
      };
      for (let i = 0; i < (big ? 12 : 4); i++) dot(X(-8 + rnd() * 16), Y(5.2 + rnd() * .8), '#e8c88a');
      camel(X(-4), Y(5.4), .9, false);
      camel(X(2.6), Y(4.4), 1, true);
      line(X(-.8), Y(1.4), X(1.4), Y(1.4), '#5a3a1e');
      break;
    }
    case 'chariot': {
      for (let i = 0; i < (big ? 12 : 4); i++) { ctx.globalAlpha = .6; p.oval(X(-8 + i * .5 - frame * .3), Y(4.6 - (i % 3) * .4), u * (.5 + (i % 3) * .3), u * .4, '#d8c89a'); }
      ctx.globalAlpha = 1;
      // the horse, galloping
      const g = [0, 1, 2, 1][frame]! * u * .3;
      for (const [lx, sw] of [[-1.4, -1], [-.6, 1], [1.6, 1], [2.2, -1]] as const) line(X(2 + lx), Y(1.8), X(2 + lx + sw * g * 2), Y(4.8), INK, Math.max(1, Math.round(u * .45)));
      ball(X(2), Y(1.6), 2.8 * u, 1.3 * u, HORSE);
      limb(X(4.2), Y(1), X(5.2), Y(-1.2), Math.max(1, u * .55), HORSE);
      ball(X(5.8), Y(-1.4), 1.1 * u, .6 * u, HORSE);
      line(X(3.8), Y(.2), X(4.8), Y(-1.8), '#24150a', Math.max(1, Math.round(u * .4)));
      p.rect(X(4.8), Y(-2.4), u * .5, u * .9, '#e8b84a');
      // the car and its spinning wheel
      inkPoly([[X(-4.4), Y(-.4)], [X(-.6), Y(-.4)], [X(-.2), Y(2.6)], [X(-4), Y(2.6)]], '#8a3a24');
      p.rect(X(-4.4), Y(-.4), 4 * u, one, '#e8b84a');
      line(X(-.4), Y(1.8), X(1), Y(1.8), '#5a3a1e', Math.max(1, Math.round(u * .3)));
      figure(X(-2.4), Y(.2), 4 * u, '#a83224', '#c08a5a');
      p.rect(X(-3.1), Y(-3.4), 1.4 * u, u * .6, '#e8b84a');
      line(X(-1.6), Y(-2.8), X(.6), Y(-5.2), '#5a3a1e');
      const wx = X(-2.4), wy = Y(3.2), wr = 1.8 * u;
      p.oval(wx, wy, wr + 1, wr + 1, INK);
      p.oval(wx, wy, wr, wr, '#c08a4a');
      p.oval(wx, wy, wr - Math.max(1, u * .4), wr - Math.max(1, u * .4), '#3b2715');
      for (let s = 0; s < 4; s++) { const a = s * Math.PI / 4 + frame * Math.PI / 8; line(wx - Math.cos(a) * wr, wy - Math.sin(a) * wr, wx + Math.cos(a) * wr, wy + Math.sin(a) * wr, '#c08a4a'); }
      dot(wx, wy, '#e8b84a');
      break;
    }
    case 'amonSul': {
      mound(X(0), Y(5.6), 9 * u, 7 * u, HILL);
      // the broken ring of the watchtower on the summit
      const top = Y(-1.4);
      for (let a = 0; a < 16; a++) {
        if (a === 5 || a === 6 || a === 11) continue;
        const ang = a / 16 * Math.PI * 2, x = X(0) + Math.cos(ang) * 4 * u, y = top + Math.sin(ang) * 1.3 * u;
        const h = u * (1 + ((a * 7) % 5) * .35);
        p.rect(x - 1, y - h - 1, u + 2, h + 2, INK);
        p.rect(x, y - h, u, h, Math.sin(ang) > 0 ? STONE[2] : STONE[1]);
      }
      rubble(X(0), Y(1.6), big ? 6 : 2);
      break;
    }
    case 'trollCave': {
      peak(X(-1), Y(5), 7.5 * u, 11 * u, GREY, 0, .05);
      tree(X(-6.5), Y(5.2), 6 * u, true);
      tree(X(6.4), Y(5), 7 * u, true);
      p.oval(X(0), Y(2.6), 2.8 * u + 1, 2.4 * u + 1, INK);
      p.rect(X(-2.8) - 1, Y(2.6), 5.6 * u + 2, 2.6 * u, INK);
      p.oval(X(0), Y(2.6), 2.4 * u, 2 * u, '#0b0908');
      p.rect(X(-2.4), Y(2.6), 4.8 * u, 2.6 * u, '#0b0908');
      // three stone trolls frozen at dawn
      for (const [tx, tz] of [[-4.2, 1], [3.6, .9], [5.8, .7]] as const) {
        ball(X(tx), Y(5.2) - 2.2 * u * tz, 1.4 * u * tz, 2.1 * u * tz, GREY);
        ball(X(tx + .2), Y(5.2) - 4.6 * u * tz, .8 * u * tz, .7 * u * tz, GREY);
      }
      dot(X(-.6), Y(3.4), '#ffb15c'); dot(X(.6), Y(3.4), '#ffb15c');
      for (let i = 0; i < 4; i++) dot(X(-1 + i * .7), Y(5.4), '#e8e0c8');
      break;
    }
    case 'whiteTowers': {
      mound(X(0), Y(5.8), 8.6 * u, 3.4 * u, DOWNS);
      for (const [tx, h] of [[-4.6, 11], [0, 16], [4.6, 12]] as const) {
        column(X(tx), Y(4) - h * u, Y(4), t => u * (.9 + .5 * t), MARBLE, .05);
        p.rect(X(tx) - u * .3, Y(4) - h * u + u * 1.6, Math.max(1, u * .5), u, '#5a6f8a');
        p.oval(X(tx), Y(4) - h * u, u * 1.1 + 1, u * .9 + 1, INK);
        p.oval(X(tx), Y(4) - h * u, u * 1.1, u * .9, MARBLE[0]);
      }
      p.rect(X(-.2), Y(-12.8), Math.max(1, u * .4), u * 1.4, '#5a6f8a');
      dot(X(0), Y(-13), '#bfe6ff');
      break;
    }
    case 'ruinsEregion': {
      p.oval(X(0), Y(5), 8 * u, 1.6 * u, '#9fbb58');
      tree(X(-6.6), Y(4.8), 6 * u);
      tree(X(6.8), Y(4.4), 5.5 * u);
      // Ost-in-Edhil: a broken elven arch and slender pillars among holly
      column(X(-3), Y(-5), Y(4.2), () => u * .6, MARBLE, .2);
      column(X(1.2), Y(-1.5), Y(4.2), () => u * .6, MARBLE, .2);
      for (let i = 0; i <= 10; i++) { const a = Math.PI * i / 10; if (i > 6) break; p.rect(X(-.9) - Math.cos(a) * 2.1 * u - 1, Y(-5) - Math.sin(a) * 2.2 * u - 1, u + 1, u + 1, i % 2 ? MARBLE[1] : MARBLE[2]); }
      column(X(4.4), Y(0), Y(4.2), () => u * .6, MARBLE, .2);
      brokenWall(X(-6), X(-4), Y(4.4), 1.8 * u, MARBLE);
      for (const hx of [-1, 3, 5.6]) { ball(X(hx), Y(4.4), u, .8 * u, ['#4f7a4a', '#2f6040', '#244c34', '#1a3a2a', '#122a20']); dot(X(hx + .3), Y(4.2), '#d8322a'); }
      break;
    }
    case 'lake': {
      p.oval(X(0), Y(2.6), 6.6 * u + 1, 3.4 * u + 1, '#4a5a3a');
      pool(X(0), Y(2.6), 6.2 * u, 3 * u, frame);
      for (let i = 0; i < (big ? 10 : 4); i++) { const rx = X(-6 + rnd() * 12); p.rect(rx, Y(5.4) - u * 1.2, Math.max(1, u * .2), 1.2 * u, '#3f5a2a'); }
      if (frame % 2 && big) dot(X(-1.4), Y(1.6), '#ffffff');
      break;
    }
    case 'gollumLake': {
      // A cave mouth in the mountain side, a black underground lake, a little boat and two pale eyes.
      const ROCK: Ramp = ['#a39a8c', '#867d70', '#6a6257', '#4f4840', '#38332d'];
      ball(X(0), Y(1.6), 7 * u, 5 * u, ROCK);
      p.oval(X(0), Y(2.6), 5 * u + 1, 3.6 * u + 1, INK);
      p.oval(X(0), Y(2.6), 5 * u, 3.6 * u, '#0d1114');
      // the lake, faintly lit at the mouth
      p.oval(X(0), Y(4.2), 4.2 * u, 1.6 * u, '#14242c');
      p.oval(X(-.6), Y(4), 2.4 * u, .7 * u, '#1f3a45');
      if (big) for (const rx of [-2.4, .8, 2.6]) p.rect(X(rx + (frame & 1) * .3), Y(4.4), Math.max(1, u * .6), 1, '#3f6a78');
      // Gollum's boat
      p.rect(X(1), Y(3.6), 1.6 * u, Math.max(1, u * .4), '#5a4a32');
      // pale eyes, blinking now and then
      if (frame !== 3) { dot(X(-1.2), Y(2), '#d8f0a0'); dot(X(-.6), Y(2), '#d8f0a0'); }
      break;
    }
    case 'dragon': {
      for (let i = 0; i < (big ? 26 : 8); i++) dot(X(-5 + rnd() * 10), Y(4.6 + rnd() * 1.2), rnd() < .6 ? '#ffd24a' : '#fff2a0');
      // wings, beating
      const lift = [-3, -1.5, 0, -1.5][frame]! * u;
      for (const s of [-1, 1]) {
        const sx = X(1 + s * .6), sy = Y(-1.2);
        const tipX = sx + s * 7.5 * u, tipY = Y(-9) + lift * (s < 0 ? 1 : .8);
        inkPoly([[sx, sy], [tipX, tipY], [sx + s * 6.4 * u, Y(-4.4) + lift * .4], [sx + s * 4.8 * u, Y(-1.8)], [sx + s * 2.6 * u, Y(.6)]], DRAGON[3]);
        for (const k of [.45, .75]) line(sx, sy, sx + (tipX - sx) * k + s * u, sy + (tipY - sy) * k + 2 * u * k, DRAGON[4]);
        line(sx, sy, tipX, tipY, DRAGON[2], Math.max(1, Math.round(u * .4)));
      }
      // tail, body and neck
      for (let i = 0; i < 9; i++) { const t = i / 8; ball(X(-1.5 - t * 6.5), Y(3.6 + Math.sin(t * 4) * 1), u * (1.6 - t * 1.2), u * (1.2 - t * .8), DRAGON); }
      ball(X(0), Y(2.4), 4.4 * u, 2.4 * u, DRAGON);
      p.rect(X(-2.6), Y(3.6), 5.4 * u, Math.max(1, u * .6), '#e8b84a');
      for (let i = 0; i < 6; i++) { const t = i / 5; ball(X(2.6 + t * 2.6), Y(1 - t * 5.4), u * (1.3 - t * .4), u * (1.1 - t * .3), DRAGON); }
      ball(X(6), Y(-5.2), 1.9 * u, 1.1 * u, DRAGON);
      for (const hx of [5, 5.8]) line(X(hx), Y(-6), X(hx - 1.2), Y(-7.6), '#e9dcc0', Math.max(1, Math.round(u * .35)));
      dot(X(6.4), Y(-5.6), '#ffe14a'); dot(X(6.5), Y(-5.6), '#ffe14a');
      for (const lx of [-2.2, 2]) { p.rect(X(lx) - 1, Y(3.6), 1.2 * u + 2, 1.8 * u, INK); p.rect(X(lx), Y(3.6), 1.2 * u, 1.6 * u, DRAGON[2]); }
      // fire
      if (frame >= 2) {
        for (let i = 0; i < 12; i++) {
          const t = i / 11, fx = X(7.6 + t * 3.2), fy = Y(-4.8 + t * 2.6), r = u * (.5 + t * 1.1);
          p.oval(fx, fy, r, r * .8, t < .3 ? '#ffe46a' : t < .7 ? '#ff9c25' : '#d8401c');
        }
      }
      break;
    }
  }
  return { canvas: cv, ox, oy, r: R };
}
