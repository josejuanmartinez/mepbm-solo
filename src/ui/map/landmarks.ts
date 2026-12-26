import { paintShip } from './ships';
import { flyingDragon } from '../pixelArt/flyingDragon';
/**
 * Iconic places of Middle-earth drawn on the map: purely visual, no gameplay effect.
 * Places come from data/landmarks.json (Joverseer hex labels); dragons appear where the
 * player's characters last met one. Every sprite is pixel art painted in code, in the
 * same style as settlements (light from the upper left, ink outlines), cached per
 * (kind, art bucket, animation frame).
 */
import data from '../../../data/landmarks.json';
import { encounterTitle } from '../../engine/encounters';
import type { GameState, HexEdge, HexId } from '../../engine/types';
import { Px, hash2, newCanvas, rand, type Sprite } from './sprites';
import { broadleaf, conifer, type Site } from './terrainArt';
import { Model, rise, type V } from './model';
import { PLACES, type Brush, type Place } from './landmarkModels';

export type LandmarkKind =
  | 'crickhollow' | 'oldForest' | 'snowCaves' | 'shipwreck' | 'webTunnel' | 'argonath' | 'eyrie' | 'pathOfDead' | 'erech' | 'webs' | 'ruinsTharbad' | 'hobbiton' | 'mountDoom'
  | 'rhosgobel' | 'beorn' | 'deadFaces' | 'barrows' | 'elvenShips' | 'ruinsFornost' | 'ruinsAnnuminas' | 'ruinsMoria'
  | 'mumakil' | 'caravan' | 'chariot' | 'amonSul' | 'trollCave' | 'whiteTowers' | 'ruinsEregion' | 'lake' | 'ruinsErebor'
  | 'ents' | 'gollumLake' | 'swans' | 'dragon' | 'heathDragon';

/** `side`: it stands on that side of its hex, in the river, instead of in the middle. */
export interface Landmark { kind: LandmarkKind; name: string; side?: HexEdge }

interface LandmarkEntry { kind: string; name: string; hexes: string[]; scenarios?: string[]; side?: number }

/** Scenery that wanders its region in the ambience layer (zoom 22+, motion allowed) instead of standing in its hex. */
export const ROAMING_LANDMARKS: ReadonlySet<LandmarkKind> = new Set<LandmarkKind>(['heathDragon', 'mumakil', 'caravan', 'chariot', 'eyrie']);
/** Size against a landmark half a hex across; the modelled places are drawn at 1.3 unless named here. */
export const LANDMARK_SIZE: Partial<Record<LandmarkKind, number>> = { mountDoom: 2, snowCaves: 1.05, webTunnel: 1.25, swans: 1.5, elvenShips: 1, ruinsTharbad: 1, dragon: 1, heathDragon: 1 };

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
      for (const h of l.hexes) out.set(labelToHexId(h), { kind: l.kind as LandmarkKind, name: l.name, ...(l.side !== undefined ? { side: l.side as HexEdge } : {}) });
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

const INK = '#191524';
type Ramp = readonly [hi: string, lit: string, mid: string, shade: string, dark: string];
const STONE: Ramp = ['#e4dac4', '#d5c8ae', '#a59f98', '#706c79', '#414359'];
const WATER = ['#1f4a66', '#196887', '#2998a7', '#96e9dc', '#d4eee8'] as const;

const cache = new Map<string, Sprite>();
export function clearLandmarkCache(): void { cache.clear(); }

/** Painting a place takes a few hundredths of a second, so a redraw does only some of it. */
const BUDGET = 24;
let slice = 0, spent = 0, owed = false;
/** True once if some landmark is still showing an older painting of itself: draw again soon. */
export function landmarksOwed(): boolean { const o = owed; owed = false; return o; }
/** For the map: the sprite itself, or for now another size or moment of it when this redraw has painted enough. */
export function landmarkSoon(kind: LandmarkKind, R: number, frame = 0): Sprite | null {
  const now = performance.now();
  if (now - slice > 60) { slice = now; spent = 0; }
  if (!PLACES[kind] || spent < BUDGET || cache.has(keyOf(kind, R, frame))) { const s = landmarkSprite(kind, R, frame); spent += performance.now() - now; return s; }
  owed = true;
  for (const [key, s] of cache) if (key.startsWith(kind + '|')) return s;
  return null;
}
const momentOf = (kind: LandmarkKind, frame: number) => PLACES[kind] && !PLACES[kind]!.moves ? 0 : frame & 3;
const keyOf = (kind: LandmarkKind, R: number, frame: number) => `${kind}|${R}|${momentOf(kind, frame)}`;
export function landmarkSprite(kind: LandmarkKind, R: number, frame = 0): Sprite {
  const f = momentOf(kind, frame);
  const key = keyOf(kind, R, frame);
  let s = cache.get(key);
  if (!s) {
    s = paint(kind, R, f);
    cache.set(key, s);
  }
  return s;
}

/** A modelled place (landmarkModels.ts): flat things behind it, the model, then smoke, mist and lights before it. */
function paintPlace(ctx: CanvasRenderingContext2D, place: Place, W: number, H: number, ox: number, oy: number, R: number, frame: number): void {
  const u = R / 10, foot = oy + 3.2 * u, p = new Px(ctx), at = (v: V): [number, number] => [ox + v[0] * u, foot - rise(v[1], v[2]) * u];
  let seed = 7;
  const brush: Brush = {
    frame, fine: Math.max(1, Math.round(u * .3)),
    tree(x, z, size, leaf = 'green', pine = false) {
      const [cx, ground] = at([x, 0, z]), site: Site = { p, ox, oy, R, u, wind: 0, small: false, rnd: () => hash2(seed++, 5, 88), scatter: () => [] };
      (pine ? conifer : broadleaf)(site, cx, ground, size * u, leaf);
    },
    spot(q, w, h, color, alpha = 1) {
      const [x, y] = at(q);
      ctx.globalAlpha = alpha;
      if (w * u > 2.5 && h * u > 2.5) p.oval(x, y, w * u / 2, h * u / 2, color); else p.rect(x - w * u / 2, y - h * u / 2, w * u, h * u, color);
      ctx.globalAlpha = 1;
    },
    line(a, b, color, alpha = 1) {
      const [x0, y0] = at(a), [x1, y1] = at(b), n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)))), w = Math.max(1, Math.round(u * .22));
      ctx.globalAlpha = alpha;
      for (let i = 0; i <= n; i++) p.rect(Math.floor(x0 + (x1 - x0) * i / n), Math.floor(y0 + (y1 - y0) * i / n), w, w, color);
      ctx.globalAlpha = 1;
    },
    smoke(q, puffs = 4, color = '#f4ead6') {
      const [x, y] = at(q);
      for (let i = 0; i < puffs; i++) {
        const age = i + frame / 4;
        ctx.globalAlpha = .75 * (1 - age / (puffs + .2));
        p.oval(x + (age * .55 + Math.sin(age * 2) * .25) * u, y - age * u * 1.1, u * (.45 + age * .2), u * (.4 + age * .15), color);
      }
      ctx.globalAlpha = 1;
    },
  };
  place.behind?.(brush);
  const model = new Model();
  place.model(model, frame);
  // Small sprites are painted twice as fine and averaged, so posts and limbs stay whole.
  const fine = R <= 24 ? 2 : 1, w = W * fine, h = H * fine, big = model.paint(w, h, ox * fine, foot * fine, u * fine);
  const [sheet, g] = newCanvas(W, H), image = g.createImageData(W, H);
  if (fine === 1) image.data.set(big);
  else for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, gr = 0, b = 0, a = 0, solid = 0;
    for (const o of [(y * 2 * w + x * 2) * 4, (y * 2 * w + x * 2 + 1) * 4, ((y * 2 + 1) * w + x * 2) * 4, ((y * 2 + 1) * w + x * 2 + 1) * 4]) { const k = big[o + 3]!; r += big[o]! * k; gr += big[o + 1]! * k; b += big[o + 2]! * k; a += k; if (k === 255) solid++; }
    if (!a) continue;
    const o = (y * W + x) * 4;
    image.data[o] = r / a; image.data[o + 1] = gr / a; image.data[o + 2] = b / a; image.data[o + 3] = solid >= 2 ? 255 : a / 4;
  }
  g.putImageData(image, 0, 0);
  ctx.drawImage(sheet, 0, 0);
  place.front?.(brush);
}

function paint(kind: LandmarkKind, R: number, frame: number): Sprite {
  const W = Math.ceil(R * (PLACES[kind] ? 3.3 : 2.3)), H = Math.ceil(R * 2.8);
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

  // ------------------------------------------------------------- the places
  const place = PLACES[kind];
  if (place) { paintPlace(ctx, place, W, H, ox, oy, R, place.moves ? frame : 0); return { canvas: cv, ox, oy, r: R }; }
  // Ground contact and a cool reflected shadow keep light sprites readable over busy terrain.
  p.oval(ox + u*.6, Y(5.5), 7.6*u, 1.4*u, '#12122255');
  switch (kind) {
    case 'elvenShips': {
      const ship = (cx: number, cy: number, s: number): void =>
        paintShip(ctx, cx, cy, 'swan', { flag: ['#33658f', '#5b9cc6', '#a8d8ec'], scale: u * s * .3, phase: frame });
      const bob = [0, -1, 0, 1][frame]! * Math.max(1, Math.round(u * .3));
      ship(X(-3.4), Y(-1.8) - bob, .6);
      ship(X(1), Y(3.4) + bob, .9);
      break;
    }
    case 'ruinsTharbad': {
      // The great bridge over the Greyflood, seen along the road that crosses it: its middle has fallen into the
      // river, and the stones make a ford. The map's own river runs beneath, so the only water here
      // is the strip that covers the road in the gap.
      const at = (t: number, across: number, up = 0): [number, number] => [X(t * .5 + across * .866), Y(t * .866 - across * .5 - up)];
      const wide = 1.75, high = 1.5;
      const foam = (x: number, y: number, k: number) => p.rect(x + ((frame + k) % 4 - 1.5) * u * .35, y, 1.5 * u, one, (frame + k) % 2 ? WATER[4] : WATER[3]);
      poly([at(-1.9, -.75), at(-1.9, .75), at(1.9, .75), at(1.9, -.75)], '#2c6e90');
      // Fallen stones in the gap, the water breaking on them.
      for (const [t, a, r] of [[-1.5, -.9, .8], [-1.1, 1, .7], [-.1, .1, .95], [.4, -1.5, .6], [.9, 1.3, .75], [1.5, -.4, .85], [.1, 2.6, .5], [.5, -3, .5]] as const) {
        const [x, y] = at(t, a);
        foam(x - r * u, y + r * u * .8, Math.round(t * 3 + 9));
        ball(x, y, r * u, r * u * .7, STONE);
      }
      const span = (from: number, to: number, broken: 'from' | 'to') => {
        const jag = (end: number, which: 'from' | 'to') => which === broken
          ? [[end, -wide], [end + .7, -.8], [end - .5, 0], [end + .5, .9], [end - .3, wide]] as const : [[end, -wide], [end, wide]] as const;
        // The side towards us, with its arches.
        inkPoly([at(from, -wide, high), at(to, -wide, high), at(to, -wide, -.9), at(from, -wide, -.9)], STONE[3]);
        for (let t = from + .9; t + 1.5 < to; t += 2.3) poly([at(t, -wide, -.9), at(t, -wide, .3), at(t + .75, -wide, .9), at(t + 1.5, -wide, .3), at(t + 1.5, -wide, -.9)], '#1c2d33');
        // The roadway, worn paving and grass between the slabs.
        inkPoly([...jag(from, 'from').map(([t, a]) => at(t, a, high)), ...[...jag(to, 'to')].reverse().map(([t, a]) => at(t, a, high))], STONE[2]);
        for (let t = from + .8; t < to - .5; t += .95) {
          line(...at(t, -wide + .3, high), ...at(t, wide - .3, high), STONE[3], one);
          const [x, y] = at(t + .4, (rnd() - .5) * 2, high);
          p.rect(x, y, u * .7, one, rnd() < .4 ? '#6d8a45' : STONE[1]);
        }
        // Parapets, missing a few stones.
        for (const side of [wide, -wide]) for (let t = from + .3; t < to - .2; t += .5) {
          if (rnd() < .2) continue;
          const [x, y] = at(t, side, high + .5);
          p.rect(x - u * .35, y, u * .75, u * .75, side > 0 ? STONE[1] : STONE[0]);
        }
      };
      /** A gate pillar at the bridgehead, snapped off at the top. */
      const post = (t: number, across: number, tall: number) => {
        const [x, y] = at(t, across);
        column(x, y - tall * u, y + .4 * u, q => u * (.75 + .2 * q), STONE, .5);
        p.rect(x - u * .7, y - tall * u - one, u * .7, one * 2, STONE[0]);
      };
      post(-7, wide + .3, 3.2); post(-7, -wide - .3, 2.2);
      span(-7, -2.2, 'to');
      span(2.2, 7, 'from');
      for (const t of [-2.4, 2.6]) { const [x, y] = at(t, -wide, -1); foam(x - u, y, t > 0 ? 1 : 2); }
      post(7, wide + .3, 1.8); post(7, -wide - .3, 2.8);
      break;
    }
    case 'swans': {
      // A reedy pool of the Swanfleet: swans gliding, one with its head under, one stretching its wings.
      const SWAN: Ramp = ['#ffffff', '#fbfaf2', '#dfe6ec', '#a9bccb', '#7f93a8'];
      p.oval(X(0), Y(1.6), 8.6 * u + 1, 4.8 * u + 1, '#33482f');
      pool(X(0), Y(1.6), 8.2 * u, 4.4 * u, frame);
      const reeds = (x: number, y: number, n: number): void => {
        for (let i = 0; i < n; i++) {
          const rx = X(x + i * .55), h = (1.8 + rnd() * 1.4) * u;
          line(rx, Y(y), rx + (frame & 1 ? one : 0), Y(y) - h, '#4d6a2c', Math.max(1, u * .16));
          if (i % 2) p.rect(rx - one / 2, Y(y) - h, one, Math.max(1, u * .7), '#6d4425');
        }
      };
      reeds(-7.6, 0, 5); reeds(5.4, -.6, 5);
      const swan = (sx: number, sy: number, k: number, dir: 1 | -1, pose: 'glide' | 'dip' | 'wings'): void => {
        const at = (v: number): number => X(sx + dir * v * k), up = (v: number): number => Y(sy + v * k), w = Math.max(1, u * .5 * k);
        p.rect(Math.min(at(-2.6), at(2.6)), up(1), 5.2 * k * u, Math.max(1, u * .2), '#96e9dc');
        for (let j = 1; j < 3; j++) p.rect(at(-2.4 - j * 1.1 - (frame & 1) * .4), up(.5 + j * .25), Math.max(1, u * .8 * k), 1, '#d4eee8');
        if (pose === 'wings') for (const [bx, lift] of [[-1.3, 1], [.5, .8]] as const) {
          const beat = (frame & 1 ? 3.6 : 4.6) * lift;
          inkPoly([[at(bx - .4), up(0)], [at(bx - 1.8), up(-beat)], [at(bx - .4), up(-beat * .85)], [at(bx + 1), up(-.4)]], SWAN[1]);
          line(at(bx - .8), up(-beat * .5), at(bx), up(-.6), SWAN[3]);
        }
        ball(at(-.2), up(0), 2.2 * k * u, 1.15 * k * u, SWAN);
        inkPoly([[at(-1.6), up(-.5)], [at(-3.1), up(-1.1)], [at(-1.9), up(.5)]], SWAN[2]);
        if (pose === 'dip') { line(at(1.5), up(-.5), at(2.3), up(-.7), INK, w + 2); line(at(2.3), up(-.7), at(2.7), up(.8), INK, w + 2); line(at(1.5), up(-.5), at(2.3), up(-.7), SWAN[1], w); line(at(2.3), up(-.7), at(2.7), up(.8), SWAN[1], w); return; }
        const neck = [[1.4, -.3], [2.1, -1.3], [1.6, -2.5], [2, -3.4], [2.7, -3.4]] as const;
        for (const [c, t] of [[INK, w + 2], [SWAN[1], w]] as const) for (let i = 0; i + 1 < neck.length; i++) line(at(neck[i]![0]), up(neck[i]![1]), at(neck[i + 1]![0]), up(neck[i + 1]![1]), c, t);
        line(at(3), up(-3.2), at(3.7), up(-2.9), '#ef8a2c', Math.max(1, w * .6));
        dot(at(2.6), up(-3.5), INK);
      };
      const drift = [0, .25, .45, .25][frame]!;
      swan(-3.6 + drift, .2, .8, 1, 'glide');
      swan(3.6, .4, .78, -1, frame < 2 ? 'dip' : 'glide');
      swan(-.6 - drift, 3.6, 1, 1, 'wings');
      if (big) for (const x of [2.4, 3.5, 4.5]) { ball(X(x + drift), Y(3.6), .55 * u, .4 * u, ['#d8d2c8', '#c0b9ae', '#a19a92', '#7d7774', '#5e5a5b']); dot(X(x + drift) + .5 * u, Y(3.2), '#c0b9ae'); }
      break;
    }
    case 'heathDragon':
    case 'dragon': {
      const sighting = kind === 'dragon';
      const phase = frame * Math.PI / 2;
      if (sighting) {
        // Only a reported encounter has a hoard beneath the dragon.
        for (let i=0;i<32;i++) p.rect(X(-5+rnd()*10),Y(4+rnd()*1.5),one,one,i%2 ? '#ffdd60' : '#ef9324');
      }
      ctx.imageSmoothingEnabled = false;
      flyingDragon(ctx,phase/4.6,X(.85*Math.sin(phase)),Y(-2+Math.cos(phase)),R/48,sighting ? -1 : 1);
      break;
    }
  }
  return { canvas: cv, ox, oy, r: R };
}
