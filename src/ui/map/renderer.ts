/**
 * Canvas 2D map renderer. Stateless: draws a Scene with a Camera into a context.
 * Retro campaign-map look: pre-rendered pixel-art terrain tiles (sprites.ts, cached
 * per terrain/variant/zoom bucket), inked coastlines with sand and ripples, wavy
 * painted rivers, dotted trails, parchment-cloud fog, settlement icons with
 * banners, army standards and character figures.
 *
 * Layers (bottom -> top): terrain tiles, shoreline, grid, rivers, roads, fog,
 * PCs, armies, characters, count badges + hex labels, highlights/selection/hover,
 * settlement names, vignette.
 */
import { EDGE_CORNERS, hexLabel, hexToPixel, inBounds, neighborOffset, type Point } from '../../engine/hex';
import { isArmyVisible, isCharacterVisible, isPcVisible, type HexSet } from '../../engine/state';
import type {
  Army,
  Character,
  Fortification,
  GameState,
  Hex,
  HexEdge,
  HexId,
  NationId,
  PcSize,
  PopulationCenter,
  Terrain,
} from '../../engine/types';
import { leatherTexture } from '../theme/textures';
import { HEX_SIZE, visibleHexRange, type Camera, type Viewport } from './camera';
import { armySprite, artBucket, characterSprite, drawSprite, fogTile, pcSprite, terrainTile, TILE_VARIANTS } from './sprites';
import { COLORS, MAP_FONTS } from './theme';

export interface LayerFlags {
  grid: boolean;
  labels: boolean;
  rivers: boolean;
  roads: boolean;
  pcs: boolean;
  units: boolean;
  fog: boolean;
}

export const DEFAULT_LAYERS: LayerFlags = {
  grid: true,
  labels: true,
  rivers: true,
  roads: true,
  pcs: true,
  units: true,
  fog: true,
};

/** Everything the renderer needs, precomputed by MapView when the state changes. */
export interface Scene {
  state: GameState;
  viewer: NationId;
  visible: HexSet;
  charsByHex: Record<HexId, Character[]>;
  armiesByHex: Record<HexId, Army[]>;
  layers: LayerFlags;
  hover: HexId | null;
  selected: HexId | null;
  highlight: HexSet;
  /** Ordered highlight (e.g. a movement route); drawn as a march line when its hexes are adjacent. */
  highlightPath?: HexId[];
}

/** A PC as the viewer knows it (live if visible, else last-known intel snapshot). */
export interface KnownPc {
  name: string;
  nationId: NationId | null;
  size: PcSize;
  fortification: Fortification;
  capital: boolean;
  hidden: boolean;
  /** true = currently observed; false = from an older intel snapshot. */
  live: boolean;
}

export function knownPcAt(scene: Pick<Scene, 'state' | 'viewer' | 'visible'>, hex: Hex): KnownPc | null {
  const pc: PopulationCenter | undefined = hex.pcId ? scene.state.pcs[hex.pcId] : undefined;
  if (pc && isPcVisible(pc, scene.viewer, scene.visible)) {
    return { name: pc.name, nationId: pc.nationId, size: pc.size, fortification: pc.fortification, capital: pc.capital, hidden: pc.hidden, live: true };
  }
  const snap = scene.state.intel[scene.viewer]?.[hex.id]?.pc;
  if (snap) {
    return { name: snap.name, nationId: snap.nationId, size: snap.size, fortification: snap.fortification, capital: snap.capital ?? false, hidden: snap.hidden ?? false, live: false };
  }
  return null;
}

const SQRT3 = Math.sqrt(3);
const MAX_CHAR_FIGURES = 4;
const UNOWNED_COLOR = '#9a8f7a';
/** Pointy-top unit corners, same order as hex.ts hexCorners (0 = upper right, clockwise). */
const UNIT_CORNERS: Point[] = Array.from({ length: 6 }, (_, i) => ({
  x: Math.cos((Math.PI / 3) * i - Math.PI / 6),
  y: Math.sin((Math.PI / 3) * i - Math.PI / 6),
}));

function hexPath(ctx: CanvasRenderingContext2D, c: Point, r: number): void {
  const first = UNIT_CORNERS[0] as Point;
  ctx.moveTo(c.x + first.x * r, c.y + first.y * r);
  for (let i = 1; i < 6; i++) {
    const p = UNIT_CORNERS[i] as Point;
    ctx.lineTo(c.x + p.x * r, c.y + p.y * r);
  }
  ctx.closePath();
}

function edgePts(c: Point, edge: HexEdge): [Point, Point] {
  const [i, j] = EDGE_CORNERS[edge] as readonly [number, number];
  const a = UNIT_CORNERS[i] as Point;
  const b = UNIT_CORNERS[j] as Point;
  return [
    { x: c.x + a.x * HEX_SIZE, y: c.y + a.y * HEX_SIZE },
    { x: c.x + b.x * HEX_SIZE, y: c.y + b.y * HEX_SIZE },
  ];
}

/** Deterministic per-hex pseudo-random in [0,1). */
function hash01(col: number, row: number, k: number): number {
  let h = (col * 374761393 + row * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const isWater = (t: Terrain): boolean => t === 'sea' || t === 'coast';

interface VisHex {
  hex: Hex;
  c: Point;
}

function collectVisible(state: GameState, cam: Camera, vp: Viewport): VisHex[] {
  const { width, height } = state.scenario;
  const r = visibleHexRange(cam, vp, width, height);
  const out: VisHex[] = [];
  for (let row = r.rowMin; row <= r.rowMax; row++) {
    for (let col = r.colMin; col <= r.colMax; col++) {
      const hex = state.hexes[`${col},${row}`];
      if (hex) out.push({ hex, c: hexToPixel({ col, row }, HEX_SIZE) });
    }
  }
  return out;
}

/** A wavy segment a -> b (control point pushed sideways by `bend`, in world units). */
function curve(ctx: CanvasRenderingContext2D, a: Point, b: Point, bend: number): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const mx = (a.x + b.x) / 2 - (dy / len) * bend;
  const my = (a.y + b.y) / 2 + (dx / len) * bend;
  ctx.moveTo(a.x, a.y);
  ctx.quadraticCurveTo(mx, my, b.x, b.y);
}

const patterns = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();
function tablePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (!patterns.has(ctx)) {
    let p: CanvasPattern | null = null;
    try {
      p = ctx.createPattern(leatherTexture(), 'repeat');
    } catch {
      p = null;
    }
    patterns.set(ctx, p);
  }
  return patterns.get(ctx) ?? null;
}

/** Sprite scale-up at low zoom so settlements and units stay recognisable. */
export function iconScale(zoom: number): number {
  return zoom < 20 ? Math.min(1.7, Math.sqrt(20 / zoom)) : 1;
}

export function renderMap(ctx: CanvasRenderingContext2D, scene: Scene, cam: Camera, vp: Viewport, dpr: number): void {
  const z = cam.zoom;
  const px = 1 / z; // one CSS pixel in world units
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = tablePattern(ctx) ?? COLORS.background;
  ctx.fillRect(0, 0, vp.width, vp.height);
  ctx.fillStyle = 'rgba(16,9,4,0.45)';
  ctx.fillRect(0, 0, vp.width, vp.height);

  // World transform: draw in hex units.
  const worldT = (): void =>
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (vp.width / 2 - cam.cx * z), dpr * (vp.height / 2 - cam.cy * z));
  const screenT = (): void => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const toScreen = (p: Point): Point => ({ x: (p.x - cam.cx) * z + vp.width / 2, y: (p.y - cam.cy) * z + vp.height / 2 });

  const vis = collectVisible(scene.state, cam, vp);
  const { layers, state } = scene;
  const { width, height } = state.scenario;
  const R = artBucket(z * dpr);
  worldT();
  ctx.imageSmoothingEnabled = false;

  // 1. Terrain tiles (row order so the overdraw of lower rows lies on top consistently).
  for (const v of vis) {
    const variant = Math.floor(hash01(v.hex.col, v.hex.row, 7) * TILE_VARIANTS);
    drawSprite(ctx, terrainTile(v.hex.terrain, variant, R), v.c.x, v.c.y);
  }

  // 2. Shoreline: ripples in the water, a sand band and an inked coastline.
  const shore: [Point, Point][] = [];
  const ripples: [Point, Point][] = [];
  for (const v of vis) {
    if (isWater(v.hex.terrain)) continue;
    for (let e = 0 as HexEdge; e < 6; e = (e + 1) as HexEdge) {
      const nb = neighborOffset({ col: v.hex.col, row: v.hex.row }, e);
      if (!inBounds(nb, width, height)) continue;
      const nh = state.hexes[`${nb.col},${nb.row}`];
      if (!nh || !isWater(nh.terrain)) continue;
      const seg = edgePts(v.c, e);
      shore.push(seg);
      const nc = hexToPixel(nb, HEX_SIZE);
      const dx = (nc.x - v.c.x) / SQRT3;
      const dy = (nc.y - v.c.y) / SQRT3;
      for (const off of [0.16, 0.3]) {
        const [a, b] = seg;
        const k = off * 0.9;
        ripples.push([
          { x: a.x + dx * off + (b.x - a.x) * k, y: a.y + dy * off + (b.y - a.y) * k },
          { x: b.x + dx * off - (b.x - a.x) * k, y: b.y + dy * off - (b.y - a.y) * k },
        ]);
      }
    }
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (ripples.length && z >= 12) {
    ctx.strokeStyle = COLORS.ripple;
    ctx.lineWidth = Math.max(0.03, 1 * px);
    ctx.setLineDash([0.12, 0.08]);
    ctx.beginPath();
    for (const [a, b] of ripples) {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (shore.length) {
    ctx.beginPath();
    for (const [a, b] of shore) {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.strokeStyle = COLORS.shoreSand;
    ctx.lineWidth = Math.max(0.15, 3 * px);
    ctx.stroke();
    ctx.strokeStyle = COLORS.shoreInk;
    ctx.lineWidth = Math.max(0.035, 1.2 * px);
    ctx.stroke();
  }

  // 3. Grid.
  if (layers.grid && z >= 7) {
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = px;
    ctx.beginPath();
    for (const v of vis) hexPath(ctx, v.c, HEX_SIZE);
    ctx.stroke();
  }

  // 4. Rivers: wavy painted lines along hex edges (each shared edge once: edges 0-2 belong to the hex).
  const ownsEdge = (h: Hex, e: HexEdge): boolean => e <= 2 || !inBounds(neighborOffset({ col: h.col, row: h.row }, e), width, height);
  if (layers.rivers) {
    const segs: { a: Point; b: Point; bend: number }[] = [];
    for (const v of vis) {
      for (const [k, feats] of Object.entries(v.hex.edges)) {
        const e = Number(k) as HexEdge;
        if (!feats?.includes('river') || !ownsEdge(v.hex, e)) continue;
        const [a, b] = edgePts(v.c, e);
        segs.push({ a, b, bend: (hash01(v.hex.col, v.hex.row, 20 + e) - 0.5) * 0.36 });
      }
    }
    if (segs.length) {
      const w = Math.max(0.08, 2.4 * px);
      const path = (): void => {
        ctx.beginPath();
        for (const s of segs) curve(ctx, s.a, s.b, s.bend);
      };
      ctx.lineCap = 'round';
      path();
      ctx.strokeStyle = COLORS.riverCasing;
      ctx.lineWidth = w + Math.max(0.05, 2 * px);
      ctx.stroke();
      ctx.strokeStyle = COLORS.river;
      ctx.lineWidth = w;
      ctx.stroke();
      if (z >= 22) {
        ctx.strokeStyle = COLORS.riverShine;
        ctx.lineWidth = w * 0.3;
        ctx.setLineDash([0.18, 0.22]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  // 5. Roads (dotted trails centre to centre) + bridges/fords at edge midpoints.
  if (layers.roads) {
    const roads: { a: Point; b: Point; bend: number }[] = [];
    const crossings: { mid: Point; dir: Point; kind: 'bridge' | 'ford' }[] = [];
    for (const v of vis) {
      for (const [k, feats] of Object.entries(v.hex.edges)) {
        const e = Number(k) as HexEdge;
        if (!feats || !ownsEdge(v.hex, e)) continue;
        const nb = neighborOffset({ col: v.hex.col, row: v.hex.row }, e);
        const nc = hexToPixel(nb, HEX_SIZE);
        const mid = { x: (v.c.x + nc.x) / 2, y: (v.c.y + nc.y) / 2 };
        if (feats.includes('road')) roads.push({ a: v.c, b: nc, bend: (hash01(v.hex.col, v.hex.row, 40 + e) - 0.5) * 0.3 });
        const dir = { x: (nc.x - v.c.x) / SQRT3, y: (nc.y - v.c.y) / SQRT3 };
        if (feats.includes('bridge')) crossings.push({ mid, dir, kind: 'bridge' });
        else if (feats.includes('ford')) crossings.push({ mid, dir, kind: 'ford' });
      }
    }
    if (roads.length) {
      ctx.beginPath();
      for (const r of roads) curve(ctx, r.a, r.b, r.bend);
      ctx.lineCap = 'round';
      ctx.strokeStyle = COLORS.roadCasing;
      ctx.lineWidth = Math.max(0.12, 3.5 * px);
      ctx.stroke();
      ctx.strokeStyle = COLORS.road;
      if (z >= 10) {
        ctx.lineWidth = Math.max(0.075, 2.2 * px);
        ctx.setLineDash([0.001, Math.max(0.17, 5 * px)]);
      } else {
        ctx.lineWidth = Math.max(0.06, 1.2 * px);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (z >= 10) for (const cr of crossings) drawCrossing(ctx, cr.mid, cr.dir, cr.kind, px);
  }

  // 6. Fog of war: cloudy parchment over unobserved hexes.
  if (layers.fog) {
    const fog = fogTile(R);
    for (const v of vis) if (!scene.visible[v.hex.id]) drawSprite(ctx, fog, v.c.x, v.c.y);
  }

  // 7. Population centres (last-known ones from intel are drawn faded, over the fog).
  const scale = iconScale(z);
  const RS = artBucket(z * dpr * scale);
  if (layers.pcs) {
    for (const v of vis) {
      const pc = knownPcAt(scene, v.hex);
      if (!pc) continue;
      const color = state.nations[pc.nationId ?? '']?.color ?? UNOWNED_COLOR;
      ctx.globalAlpha = pc.live ? (pc.hidden ? 0.72 : 1) : 0.62;
      drawSprite(ctx, pcSprite(pc.size, pc.fortification, color, pc.capital, RS), v.c.x, v.c.y, scale * 0.9);
    }
    ctx.globalAlpha = 1;
  }

  // 8. Armies (standards, lower left) and characters (figures, lower right).
  const armyCounts: { c: Point; n: number }[] = [];
  const charCounts: { c: Point; n: number }[] = [];
  if (layers.units) {
    // Units step aside when a settlement occupies the middle of the hex.
    const hasPc = (v: VisHex): boolean => layers.pcs && knownPcAt(scene, v.hex) !== null;
    for (const v of vis) {
      const armies = (scene.armiesByHex[v.hex.id] ?? []).filter((a) => isArmyVisible(a, scene.viewer, scene.visible));
      if (!armies.length) continue;
      const x0 = v.c.x - (hasPc(v) ? 0.62 : 0.36);
      const shown = armies.slice(0, 3);
      for (let i = shown.length - 1; i >= 0; i--) {
        const a = shown[i] as Army;
        const color = state.nations[a.nationId]?.color ?? '#999999';
        drawSprite(ctx, armySprite(color, RS), x0 + i * 0.14, v.c.y + 0.42 - i * 0.07, scale);
      }
      if (armies.length > 1) armyCounts.push({ c: { x: x0, y: v.c.y - 0.5 * scale - 0.12 }, n: armies.length });
    }
    for (const v of vis) {
      const chars = (scene.charsByHex[v.hex.id] ?? []).filter((c) => isCharacterVisible(c, scene.viewer, scene.visible));
      if (!chars.length) continue;
      const n = z < 12 ? 1 : Math.min(chars.length, MAX_CHAR_FIGURES);
      const x0 = v.c.x + (hasPc(v) ? 0.42 : 0.14);
      const gap = Math.min(0.15, 0.42 / Math.max(1, n - 1));
      for (let i = 0; i < n; i++) {
        const ch = chars[i] as Character;
        const color = state.nations[ch.nationId]?.color ?? '#cccccc';
        drawSprite(ctx, characterSprite(color, RS), x0 + i * gap, v.c.y + 0.5 - (i % 2) * 0.06, scale);
      }
      if (chars.length > n) charCounts.push({ c: { x: x0 + 0.2, y: v.c.y + 0.02 }, n: chars.length });
    }
  }

  // 9. Labels (screen space): unit counts, hex labels, PC names.
  screenT();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (layers.units && z >= 14) {
    ctx.font = `600 ${Math.round(Math.min(13, Math.max(10, z * 0.2)))}px ${MAP_FONTS.label}`;
    for (const b of armyCounts) badge(ctx, toScreen(b.c), String(b.n));
    for (const b of charCounts) badge(ctx, toScreen(b.c), String(b.n));
  }
  if (layers.labels && z >= 30) {
    const fs = Math.round(Math.min(13, Math.max(9, z * 0.19)));
    ctx.font = `${fs}px ${MAP_FONTS.label}`;
    ctx.textBaseline = 'top';
    for (const v of vis) {
      ctx.fillStyle = isWater(v.hex.terrain) ? COLORS.labelOnDark : COLORS.label;
      const p = toScreen({ x: v.c.x, y: v.c.y - 0.8 * HEX_SIZE });
      ctx.fillText(hexLabel(v.hex.id), p.x, p.y);
    }
  }
  // 10. Highlights, selection, hover.
  worldT();
  const hl = Object.keys(scene.highlight);
  if (hl.length) {
    ctx.fillStyle = COLORS.highlightFill;
    ctx.strokeStyle = COLORS.highlight;
    ctx.lineWidth = 2 * px;
    ctx.setLineDash([6 * px, 4 * px]);
    ctx.beginPath();
    for (const id of hl) {
      const h = state.hexes[id];
      if (h) hexPath(ctx, hexToPixel(h, HEX_SIZE), HEX_SIZE * 0.9);
    }
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    if (scene.highlightPath && scene.highlightPath.length >= 2) drawMarchLine(ctx, state, scene.highlightPath, px);
  }
  const outline = (id: HexId | null, color: string, lw: number, r: number): void => {
    const h = id ? state.hexes[id] : undefined;
    if (!h) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = lw * px;
    ctx.beginPath();
    hexPath(ctx, hexToPixel(h, HEX_SIZE), r);
    ctx.stroke();
  };
  ctx.lineJoin = 'miter';
  outline(scene.selected, 'rgba(26,15,6,0.85)', 6, HEX_SIZE * 0.94);
  outline(scene.selected, COLORS.selected, 3, HEX_SIZE * 0.94);
  outline(scene.selected, 'rgba(255,246,214,0.9)', 1, HEX_SIZE * 0.94 - 2 * px);
  if (scene.hover !== scene.selected) {
    outline(scene.hover, 'rgba(26,15,6,0.55)', 4, HEX_SIZE * 0.96);
    outline(scene.hover, COLORS.hover, 2, HEX_SIZE * 0.96);
  }

  // 11. Settlement names (on top of the selection outline), then the vignette.
  screenT();
  if (layers.pcs && z >= 40) {
    const fs = Math.round(Math.min(16, z * 0.18));
    ctx.font = `${fs}px ${MAP_FONTS.name}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    for (const v of vis) {
      const pc = knownPcAt(scene, v.hex);
      if (!pc) continue;
      const p = toScreen({ x: v.c.x, y: v.c.y + 0.8 });
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(243,230,196,0.92)';
      ctx.strokeText(pc.name, p.x, p.y);
      ctx.fillStyle = pc.live ? COLORS.ink : 'rgba(60,44,26,0.75)';
      ctx.fillText(pc.name, p.x, p.y);
    }
  }
  const g = ctx.createRadialGradient(vp.width / 2, vp.height / 2, Math.min(vp.width, vp.height) * 0.35, vp.width / 2, vp.height / 2, Math.hypot(vp.width, vp.height) * 0.62);
  g.addColorStop(0, 'rgba(30,16,6,0)');
  g.addColorStop(1, 'rgba(30,16,6,0.42)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, vp.width, vp.height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** Old-map style route: dashed red line through adjacent hex centres with an arrowhead. */
function drawMarchLine(ctx: CanvasRenderingContext2D, state: GameState, path: HexId[], px: number): void {
  const pts: Point[] = [];
  for (const id of path) {
    const h = state.hexes[id];
    if (!h) return;
    const p = hexToPixel(h, HEX_SIZE);
    const prev = pts[pts.length - 1];
    if (prev && Math.abs(Math.hypot(p.x - prev.x, p.y - prev.y) - SQRT3 * HEX_SIZE) > 0.01) return; // not a contiguous route
    pts.push(p);
  }
  const first = pts[0] as Point;
  const last = pts[pts.length - 1] as Point;
  const before = pts[pts.length - 2] as Point;
  const trace = (): void => {
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    for (const p of pts.slice(1, -1)) ctx.lineTo(p.x, p.y);
    // stop short of the last centre so the arrowhead sits on it
    const dx = last.x - before.x;
    const dy = last.y - before.y;
    const len = Math.hypot(dx, dy) || 1;
    ctx.lineTo(last.x - (dx / len) * 0.25, last.y - (dy / len) * 0.25);
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  trace();
  ctx.strokeStyle = 'rgba(243,230,196,0.85)';
  ctx.lineWidth = Math.max(0.12, 5 * px);
  ctx.stroke();
  ctx.strokeStyle = '#9c2a20';
  ctx.lineWidth = Math.max(0.06, 2.5 * px);
  ctx.setLineDash([Math.max(0.16, 7 * px), Math.max(0.1, 4 * px)]);
  ctx.stroke();
  ctx.setLineDash([]);
  const ang = Math.atan2(last.y - before.y, last.x - before.x);
  const s = Math.max(0.24, 10 * px);
  ctx.beginPath();
  ctx.moveTo(last.x, last.y);
  ctx.lineTo(last.x - Math.cos(ang - 0.45) * s, last.y - Math.sin(ang - 0.45) * s);
  ctx.lineTo(last.x - Math.cos(ang + 0.45) * s, last.y - Math.sin(ang + 0.45) * s);
  ctx.closePath();
  ctx.fillStyle = '#9c2a20';
  ctx.strokeStyle = 'rgba(243,230,196,0.9)';
  ctx.lineWidth = Math.max(0.03, 1.5 * px);
  ctx.fill();
  ctx.stroke();
  // start marker
  ctx.beginPath();
  ctx.arc(first.x, first.y, Math.max(0.07, 3 * px), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function badge(ctx: CanvasRenderingContext2D, p: Point, text: string): void {
  const w = Math.max(16, ctx.measureText(text).width + 9);
  ctx.fillStyle = '#26170c';
  ctx.fillRect(Math.round(p.x - w / 2) - 1, Math.round(p.y - 9) - 1, Math.round(w) + 2, 20);
  ctx.fillStyle = '#f4c542';
  ctx.fillRect(Math.round(p.x - w / 2), Math.round(p.y - 9), Math.round(w), 18);
  ctx.fillStyle = '#26170c';
  ctx.fillText(text, p.x, p.y + 1);
}

function drawCrossing(ctx: CanvasRenderingContext2D, mid: Point, dir: Point, kind: 'bridge' | 'ford', px: number): void {
  // dir = unit vector across the edge (along the road).
  const perp = { x: -dir.y, y: dir.x };
  if (kind === 'bridge') {
    const L = 0.22;
    const W = 0.1;
    ctx.fillStyle = '#7a5230';
    ctx.strokeStyle = '#26170c';
    ctx.lineWidth = Math.max(1.2 * px, 0.02);
    ctx.beginPath();
    ctx.moveTo(mid.x - dir.x * L + perp.x * W, mid.y - dir.y * L + perp.y * W);
    ctx.lineTo(mid.x + dir.x * L + perp.x * W, mid.y + dir.y * L + perp.y * W);
    ctx.lineTo(mid.x + dir.x * L - perp.x * W, mid.y + dir.y * L - perp.y * W);
    ctx.lineTo(mid.x - dir.x * L - perp.x * W, mid.y - dir.y * L - perp.y * W);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // planks
    ctx.strokeStyle = 'rgba(38,23,12,0.6)';
    ctx.beginPath();
    for (const t of [-0.5, 0, 0.5]) {
      ctx.moveTo(mid.x + dir.x * L * t + perp.x * W, mid.y + dir.y * L * t + perp.y * W);
      ctx.lineTo(mid.x + dir.x * L * t - perp.x * W, mid.y + dir.y * L * t - perp.y * W);
    }
    ctx.stroke();
  } else {
    ctx.fillStyle = '#d8cdb6';
    ctx.strokeStyle = '#26170c';
    ctx.lineWidth = Math.max(1 * px, 0.015);
    for (const s of [-1, 0, 1]) {
      ctx.beginPath();
      ctx.arc(mid.x + perp.x * s * 0.1 + dir.x * s * 0.03, mid.y + perp.y * s * 0.1 + dir.y * s * 0.03, 0.045, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}
