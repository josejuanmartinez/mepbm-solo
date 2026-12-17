/**
 * Canvas 2D map renderer. Stateless: draws a Scene with a Camera into a context.
 * Layers (bottom -> top): terrain (+glyphs), grid, rivers, roads, PCs, armies,
 * characters, hex labels, fog, highlights/selection/hover.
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
import { HEX_SIZE, visibleHexRange, type Camera, type Viewport } from './camera';
import { COLORS, PC_RADIUS, TERRAIN_COLORS, TERRAIN_GLYPH } from './theme';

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
const MAX_CHAR_DOTS = 4;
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

interface VisHex {
  hex: Hex;
  c: Point;
}

function collectVisible(state: GameState, cam: Camera, vp: Viewport): VisHex[] {
  const { width, height } = state.scenario;
  const r = visibleHexRange(cam, vp, width, height);
  const out: VisHex[] = [];
  for (let col = r.colMin; col <= r.colMax; col++) {
    for (let row = r.rowMin; row <= r.rowMax; row++) {
      const hex = state.hexes[`${col},${row}`];
      if (hex) out.push({ hex, c: hexToPixel({ col, row }, HEX_SIZE) });
    }
  }
  return out;
}

export function renderMap(ctx: CanvasRenderingContext2D, scene: Scene, cam: Camera, vp: Viewport, dpr: number): void {
  const z = cam.zoom;
  const px = 1 / z; // one CSS pixel in world units
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, vp.width, vp.height);

  // World transform: draw in hex units.
  const worldT = (): void =>
    ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * (vp.width / 2 - cam.cx * z), dpr * (vp.height / 2 - cam.cy * z));
  const screenT = (): void => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const toScreen = (p: Point): Point => ({ x: (p.x - cam.cx) * z + vp.width / 2, y: (p.y - cam.cy) * z + vp.height / 2 });

  const vis = collectVisible(scene.state, cam, vp);
  const { layers, state } = scene;
  worldT();

  // 1. Terrain fill, batched by terrain.
  const byTerrain: Partial<Record<Terrain, VisHex[]>> = {};
  for (const v of vis) (byTerrain[v.hex.terrain] ??= []).push(v);
  const fillR = HEX_SIZE + 0.6 * px;
  for (const [terrain, list] of Object.entries(byTerrain) as [Terrain, VisHex[]][]) {
    ctx.fillStyle = TERRAIN_COLORS[terrain];
    ctx.beginPath();
    for (const v of list) hexPath(ctx, v.c, fillR);
    ctx.fill();
  }

  // 1b. Terrain glyphs at sufficient zoom.
  if (z >= 13) drawTerrainGlyphs(ctx, vis, z);

  // 2. Grid.
  if (layers.grid && z >= 5) {
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = px;
    ctx.beginPath();
    for (const v of vis) hexPath(ctx, v.c, HEX_SIZE);
    ctx.stroke();
  }

  // 3. Rivers (edges, drawn once per shared edge: edges 0-2 = NE/E/SE are owned by the hex).
  const { width, height } = state.scenario;
  const ownsEdge = (h: Hex, e: HexEdge): boolean =>
    e <= 2 || !inBounds(neighborOffset({ col: h.col, row: h.row }, e), width, height);
  if (layers.rivers) {
    const segs: [Point, Point][] = [];
    for (const v of vis) {
      for (const [k, feats] of Object.entries(v.hex.edges)) {
        const e = Number(k) as HexEdge;
        if (feats?.includes('river') && ownsEdge(v.hex, e)) segs.push(edgePts(v.c, e));
      }
    }
    if (segs.length) {
      ctx.lineCap = 'round';
      const w = Math.max(0.13, 3 * px);
      for (const [style, lw] of [
        [COLORS.riverCasing, w + 2 * px],
        [COLORS.river, w],
      ] as [string, number][]) {
        ctx.strokeStyle = style;
        ctx.lineWidth = lw;
        ctx.beginPath();
        for (const [a, b] of segs) {
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
        ctx.stroke();
      }
    }
  }

  // 4. Roads (centre to neighbour centre) + bridges/fords at edge midpoints.
  if (layers.roads) {
    const roads: [Point, Point][] = [];
    const crossings: { mid: Point; dir: Point; kind: 'bridge' | 'ford' }[] = [];
    for (const v of vis) {
      for (const [k, feats] of Object.entries(v.hex.edges)) {
        const e = Number(k) as HexEdge;
        if (!feats || !ownsEdge(v.hex, e)) continue;
        const nb = neighborOffset({ col: v.hex.col, row: v.hex.row }, e);
        const nc = hexToPixel(nb, HEX_SIZE);
        const mid = { x: (v.c.x + nc.x) / 2, y: (v.c.y + nc.y) / 2 };
        if (feats.includes('road')) roads.push([v.c, nc]);
        const dir = { x: (nc.x - v.c.x) / SQRT3, y: (nc.y - v.c.y) / SQRT3 };
        if (feats.includes('bridge')) crossings.push({ mid, dir, kind: 'bridge' });
        else if (feats.includes('ford')) crossings.push({ mid, dir, kind: 'ford' });
      }
    }
    if (roads.length) {
      ctx.lineCap = 'round';
      ctx.strokeStyle = COLORS.roadCasing;
      ctx.lineWidth = Math.max(0.09, 2.5 * px) + 2 * px;
      ctx.beginPath();
      for (const [a, b] of roads) {
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
      ctx.strokeStyle = COLORS.road;
      ctx.lineWidth = Math.max(0.09, 2.5 * px);
      ctx.lineCap = 'butt';
      ctx.setLineDash([0.22, 0.12]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (z >= 10) {
      for (const cr of crossings) drawCrossing(ctx, cr.mid, cr.dir, cr.kind, px);
    }
  }

  // 5. Population centres.
  if (layers.pcs) {
    for (const v of vis) {
      const pc = knownPcAt(scene, v.hex);
      if (pc) drawPc(ctx, v.c, pc, state.nations[pc.nationId ?? '']?.color ?? '#9a9a9a', z);
    }
  }

  // 6/7. Armies and characters.
  if (layers.units) {
    for (const v of vis) {
      const armies = (scene.armiesByHex[v.hex.id] ?? []).filter((a) => isArmyVisible(a, scene.viewer, scene.visible));
      if (armies.length) drawArmies(ctx, v.c, armies, state, z);
    }
    for (const v of vis) {
      const chars = (scene.charsByHex[v.hex.id] ?? []).filter((c) => isCharacterVisible(c, scene.viewer, scene.visible));
      if (chars.length) drawCharacters(ctx, v.c, chars, state, z);
    }
  }

  // 8. Labels (screen space): army counts, hex labels, PC names.
  screenT();
  if (layers.units && z >= 14) {
    ctx.font = `600 ${Math.round(Math.min(13, z * 0.2))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const v of vis) {
      const n = (scene.armiesByHex[v.hex.id] ?? []).filter((a) => isArmyVisible(a, scene.viewer, scene.visible)).length;
      if (n > 1) badge(ctx, toScreen({ x: v.c.x - 0.34, y: v.c.y - 0.42 }), String(n));
      const nc = (scene.charsByHex[v.hex.id] ?? []).filter((c) => isCharacterVisible(c, scene.viewer, scene.visible)).length;
      if (nc > MAX_CHAR_DOTS) badge(ctx, toScreen({ x: v.c.x + 0.5, y: v.c.y - 0.22 }), `${nc}`);
    }
  }
  if (layers.labels && z >= 32) {
    const fs = Math.round(Math.min(13, Math.max(9, z * 0.2)));
    ctx.font = `${fs}px ui-monospace, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const v of vis) {
      const dark = v.hex.terrain === 'sea' || v.hex.terrain === 'coast';
      ctx.fillStyle = dark ? COLORS.labelOnDark : COLORS.label;
      // pointy-top: the top corner is at -HEX_SIZE; start the label where the hex is wide enough
      const p = toScreen({ x: v.c.x, y: v.c.y - 0.74 * HEX_SIZE });
      ctx.fillText(hexLabel(v.hex.id), p.x, p.y);
    }
  }
  if (layers.pcs && z >= 44) {
    const fs = Math.round(Math.min(14, z * 0.16));
    ctx.font = `600 ${fs}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    for (const v of vis) {
      const pc = knownPcAt(scene, v.hex);
      if (!pc) continue;
      const p = toScreen({ x: v.c.x, y: v.c.y + PC_RADIUS[pc.size] + 0.1 });
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(10,12,16,0.8)';
      ctx.strokeText(pc.name, p.x, p.y);
      ctx.fillStyle = '#f3efe4';
      ctx.fillText(pc.name, p.x, p.y);
    }
  }

  // 9. Fog of war.
  worldT();
  if (layers.fog) {
    ctx.fillStyle = COLORS.fog;
    ctx.beginPath();
    let any = false;
    for (const v of vis) {
      if (!scene.visible[v.hex.id]) {
        hexPath(ctx, v.c, fillR);
        any = true;
      }
    }
    if (any) ctx.fill();
  }

  // 10. Highlights, selection, hover.
  const hl = Object.keys(scene.highlight);
  if (hl.length) {
    ctx.fillStyle = 'rgba(80,200,255,0.18)';
    ctx.strokeStyle = COLORS.highlight;
    ctx.lineWidth = 2 * px;
    ctx.beginPath();
    for (const id of hl) {
      const h = state.hexes[id];
      if (h) hexPath(ctx, hexToPixel(h, HEX_SIZE), HEX_SIZE * 0.92);
    }
    ctx.fill();
    ctx.stroke();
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
  outline(scene.selected, 'rgba(0,0,0,0.6)', 5, HEX_SIZE * 0.95);
  outline(scene.selected, COLORS.selected, 3, HEX_SIZE * 0.95);
  if (scene.hover !== scene.selected) outline(scene.hover, COLORS.hover, 2, HEX_SIZE * 0.97);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function badge(ctx: CanvasRenderingContext2D, p: Point, text: string): void {
  const w = Math.max(14, ctx.measureText(text).width + 8);
  ctx.fillStyle = 'rgba(12,14,18,0.85)';
  ctx.beginPath();
  ctx.roundRect(p.x - w / 2, p.y - 8, w, 16, 8);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillText(text, p.x, p.y + 0.5);
}

function drawCrossing(ctx: CanvasRenderingContext2D, mid: Point, dir: Point, kind: 'bridge' | 'ford', px: number): void {
  // dir = unit vector across the edge (along the road).
  const perp = { x: -dir.y, y: dir.x };
  if (kind === 'bridge') {
    const L = 0.2;
    const W = 0.09;
    ctx.fillStyle = '#5a3b22';
    ctx.strokeStyle = '#efe2c4';
    ctx.lineWidth = 1.2 * px;
    ctx.beginPath();
    ctx.moveTo(mid.x - dir.x * L + perp.x * W, mid.y - dir.y * L + perp.y * W);
    ctx.lineTo(mid.x + dir.x * L + perp.x * W, mid.y + dir.y * L + perp.y * W);
    ctx.lineTo(mid.x + dir.x * L - perp.x * W, mid.y + dir.y * L - perp.y * W);
    ctx.lineTo(mid.x - dir.x * L - perp.x * W, mid.y - dir.y * L - perp.y * W);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillStyle = '#e8f4ff';
    ctx.strokeStyle = '#2a5f8f';
    ctx.lineWidth = 1.2 * px;
    for (const s of [-1, 0, 1]) {
      ctx.beginPath();
      ctx.arc(mid.x + perp.x * s * 0.09, mid.y + perp.y * s * 0.09, 0.045, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}

function drawTerrainGlyphs(ctx: CanvasRenderingContext2D, vis: VisHex[], z: number): void {
  const px = 1 / z;
  const detail = z >= 28;
  for (const { hex, c } of vis) {
    const { col, row } = hex;
    const j = (k: number, amp: number): number => (hash01(col, row, k) - 0.5) * amp;
    ctx.fillStyle = TERRAIN_GLYPH[hex.terrain];
    ctx.strokeStyle = TERRAIN_GLYPH[hex.terrain];
    switch (hex.terrain) {
      case 'forest': {
        const spots: Point[] = [
          { x: -0.35, y: -0.15 },
          { x: 0.05, y: -0.35 },
          { x: 0.38, y: -0.05 },
          { x: -0.12, y: 0.25 },
          { x: 0.25, y: 0.35 },
        ];
        for (let i = 0; i < spots.length; i++) {
          const s = spots[i] as Point;
          const x = c.x + s.x + j(i, 0.12);
          const y = c.y + s.y + j(i + 9, 0.12);
          ctx.beginPath();
          ctx.moveTo(x, y - 0.17);
          ctx.lineTo(x + 0.12, y + 0.08);
          ctx.lineTo(x - 0.12, y + 0.08);
          ctx.closePath();
          ctx.fill();
          if (detail) ctx.fillRect(x - 0.015, y + 0.08, 0.03, 0.06);
        }
        break;
      }
      case 'hills': {
        ctx.lineWidth = Math.max(1.3 * px, 0.04);
        ctx.lineCap = 'round';
        for (const [dx, dy, s] of [
          [-0.3, 0.05, 0.22],
          [0.22, -0.18, 0.2],
          [0.15, 0.32, 0.17],
        ] as [number, number, number][]) {
          ctx.beginPath();
          ctx.arc(c.x + dx + j(dx * 10, 0.08), c.y + dy + s * 0.5, s, Math.PI * 1.15, Math.PI * 1.85);
          ctx.stroke();
        }
        break;
      }
      case 'mountains': {
        for (const [dx, dy, s] of [
          [-0.22, 0.12, 0.34],
          [0.24, 0.18, 0.26],
        ] as [number, number, number][]) {
          const x = c.x + dx + j(dx * 7, 0.06);
          const y = c.y + dy;
          ctx.fillStyle = TERRAIN_GLYPH.mountains;
          ctx.beginPath();
          ctx.moveTo(x - s * 0.75, y + s * 0.3);
          ctx.lineTo(x, y - s * 0.9);
          ctx.lineTo(x + s * 0.75, y + s * 0.3);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = 'rgba(240,240,245,0.75)';
          ctx.beginPath();
          ctx.moveTo(x - s * 0.22, y - s * 0.55);
          ctx.lineTo(x, y - s * 0.9);
          ctx.lineTo(x + s * 0.22, y - s * 0.55);
          ctx.closePath();
          ctx.fill();
        }
        break;
      }
      case 'swamp': {
        ctx.lineWidth = Math.max(1.2 * px, 0.035);
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (const [dx, dy] of [
          [-0.3, -0.2],
          [0.2, -0.05],
          [-0.1, 0.3],
        ] as [number, number][]) {
          const x = c.x + dx + j(dx * 5, 0.1);
          const y = c.y + dy + j(dy * 5, 0.1);
          ctx.moveTo(x - 0.16, y);
          ctx.lineTo(x + 0.16, y);
          for (const t of [-0.08, 0, 0.08]) {
            ctx.moveTo(x + t, y);
            ctx.lineTo(x + t * 1.4, y - 0.12);
          }
        }
        ctx.stroke();
        break;
      }
      case 'desert': {
        const r = Math.max(0.025, 1.2 * px);
        ctx.beginPath();
        for (let i = 0; i < 9; i++) {
          const x = c.x + j(i, 1.2);
          const y = c.y + j(i + 20, 1.1);
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, Math.PI * 2);
        }
        ctx.fill();
        break;
      }
      case 'wasteland': {
        ctx.lineWidth = Math.max(1.1 * px, 0.03);
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const x = c.x + j(i, 1.0);
          const y = c.y + j(i + 30, 0.9);
          ctx.moveTo(x - 0.08, y - 0.08);
          ctx.lineTo(x + 0.08, y + 0.08);
          ctx.moveTo(x + 0.08, y - 0.08);
          ctx.lineTo(x - 0.08, y + 0.08);
        }
        ctx.stroke();
        break;
      }
      case 'sea':
      case 'coast': {
        if (!detail) break;
        ctx.lineWidth = Math.max(1 * px, 0.025);
        ctx.beginPath();
        for (let i = 0; i < 2; i++) {
          const x = c.x + j(i, 0.8);
          const y = c.y + j(i + 40, 0.8);
          ctx.moveTo(x - 0.16, y);
          ctx.quadraticCurveTo(x - 0.08, y - 0.07, x, y);
          ctx.quadraticCurveTo(x + 0.08, y + 0.07, x + 0.16, y);
        }
        ctx.stroke();
        break;
      }
      case 'plains': {
        if (!detail) break;
        ctx.lineWidth = Math.max(1 * px, 0.02);
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const x = c.x + j(i, 1.1);
          const y = c.y + j(i + 50, 1.0);
          ctx.moveTo(x - 0.04, y);
          ctx.lineTo(x - 0.06, y - 0.08);
          ctx.moveTo(x + 0.04, y);
          ctx.lineTo(x + 0.06, y - 0.08);
        }
        ctx.stroke();
        break;
      }
    }
  }
}

const FORT_LEVEL: Record<Fortification, number> = { none: 0, tower: 1, fort: 2, castle: 3, keep: 4, citadel: 5 };

function drawPc(ctx: CanvasRenderingContext2D, c: Point, pc: KnownPc, color: string, z: number): void {
  const px = 1 / z;
  const r = Math.max(PC_RADIUS[pc.size], 3 * px);
  const level = FORT_LEVEL[pc.fortification];
  ctx.globalAlpha = pc.live ? 1 : 0.6;
  // Fortification: stone square behind the icon; castle+ gets corner towers, citadel a double wall.
  if (level > 0) {
    const s = r + 0.07;
    ctx.fillStyle = '#d8d0bf';
    ctx.strokeStyle = '#2b2620';
    ctx.lineWidth = 1.2 * px;
    ctx.beginPath();
    ctx.rect(c.x - s, c.y - s, 2 * s, 2 * s);
    ctx.fill();
    ctx.stroke();
    if (level >= 3) {
      const tr = 0.06 + 0.01 * level;
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as [number, number][]) {
        ctx.beginPath();
        ctx.arc(c.x + sx * s, c.y + sy * s, tr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    if (level === 5) {
      ctx.beginPath();
      ctx.rect(c.x - s - 0.05, c.y - s - 0.05, 2 * s + 0.1, 2 * s + 0.1);
      ctx.stroke();
    }
    if (level === 2 || level === 4) {
      // battlement ticks on the top wall
      ctx.beginPath();
      for (const t of [-0.5, 0, 0.5]) {
        ctx.moveTo(c.x + t * s, c.y - s);
        ctx.lineTo(c.x + t * s, c.y - s - 0.06);
      }
      ctx.stroke();
    }
  }
  // Body: camp = triangle (tent), others = circle; city gets an inner ring.
  ctx.fillStyle = color;
  ctx.strokeStyle = '#101215';
  ctx.lineWidth = Math.max(1.4 * px, 0.03);
  if (pc.hidden) ctx.setLineDash([0.06, 0.04]);
  ctx.beginPath();
  if (pc.size === 'camp') {
    ctx.moveTo(c.x, c.y - r * 1.1);
    ctx.lineTo(c.x + r, c.y + r * 0.8);
    ctx.lineTo(c.x - r, c.y + r * 0.8);
    ctx.closePath();
  } else {
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);
  if (pc.size === 'city' || pc.size === 'major_town') {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = Math.max(1 * px, 0.025);
    ctx.beginPath();
    ctx.arc(c.x, c.y, r * 0.6, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (pc.capital) drawStar(ctx, { x: c.x, y: c.y }, r * 0.55, px);
  ctx.globalAlpha = 1;
}

function drawStar(ctx: CanvasRenderingContext2D, c: Point, r: number, px: number): void {
  ctx.fillStyle = '#ffd54a';
  ctx.strokeStyle = '#3a2a00';
  ctx.lineWidth = px;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (Math.PI / 5) * i;
    const rr = i % 2 === 0 ? r : r * 0.45;
    const x = c.x + Math.cos(a) * rr;
    const y = c.y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawArmies(ctx: CanvasRenderingContext2D, c: Point, armies: Army[], state: GameState, z: number): void {
  const px = 1 / z;
  // Banner on a pole at the upper-left of the hex; stacked banners offset slightly.
  const shown = armies.slice(0, 3);
  for (let i = shown.length - 1; i >= 0; i--) {
    const a = shown[i] as Army;
    const color = state.nations[a.nationId]?.color ?? '#999';
    const bx = c.x - 0.5 + i * 0.07;
    const by = c.y - 0.05 - i * 0.05;
    const poleTop = by - 0.42;
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = Math.max(1.5 * px, 0.035);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx, poleTop);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(1 * px, 0.02);
    ctx.beginPath();
    ctx.moveTo(bx, poleTop);
    ctx.lineTo(bx + 0.3, poleTop);
    ctx.lineTo(bx + 0.24, poleTop + 0.1);
    ctx.lineTo(bx + 0.3, poleTop + 0.2);
    ctx.lineTo(bx, poleTop + 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function drawCharacters(ctx: CanvasRenderingContext2D, c: Point, chars: Character[], state: GameState, z: number): void {
  const px = 1 / z;
  const r = Math.max(0.065, 2.5 * px);
  // Row of dots at the upper right of the hex (banners sit upper left, PC name below the icon).
  const n = z < 12 ? 1 : Math.min(chars.length, MAX_CHAR_DOTS);
  const gap = Math.min(r * 2.3, 0.4 / Math.max(1, n - 1));
  const y = c.y - 0.42;
  const x0 = c.x + 0.24;
  ctx.strokeStyle = '#0d0f12';
  ctx.lineWidth = Math.max(1 * px, 0.02);
  for (let i = 0; i < n; i++) {
    const ch = chars[i] as Character;
    ctx.fillStyle = state.nations[ch.nationId]?.color ?? '#ccc';
    ctx.beginPath();
    ctx.arc(x0 + i * gap, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}
