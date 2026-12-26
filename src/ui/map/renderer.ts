import { drawLand, drawRiverWater, landReady } from './livingLand';
import { riversOf, strokeRivers } from './rivers';
import { shade } from './sprites';
import { siteArt } from '../art';
import { mapBuildings } from '../pixelArt/scenes';
/**
 * Canvas 2D map renderer. Stateless: draws a Scene with a Camera into a context.
 * Retro campaign-map look: pre-rendered pixel-art terrain tiles (sprites.ts, cached
 * per terrain/variant/zoom bucket), inked coastlines with sand and ripples, wavy
 * flowing rivers, dotted trails, parchment-cloud fog, settlement icons with
 * banners, army standards and character figures.
 *
 * Layers (bottom -> top): terrain tiles, shoreline, grid, rivers, roads, fog,
 * PCs, armies, characters, count badges + hex labels, highlights/selection/hover,
 * settlement names, vignette.
 */
import { motion } from '../logic/motion';
import { knownCommander } from '../../engine/intel';
import { nationLogo } from '../heraldry';
import { artUrl } from '../art';

const RANK_ART = { command: 'commander', agent: 'agent', emissary: 'emmissary', mage: 'mage' } as const;
import { iconCanvas, PALETTE, type IconName } from '../icons';
import { isNavalCapable } from '../../engine/army';
import { RULES } from '../../engine/rules';
import { isWater } from '../../engine/types';
import { dockEdge } from './dockEdge';
import { dockSprite } from '../pixelArt/docks';
import { ownerStripe, ownerStroke } from './ownerStripe';
import { ruins } from '../pixelArt/ruins';
import { hexMarks, MARK_LOOK } from '../logic/startingLore';
import { EDGE_CORNERS, hexLabel, hexToPixel, inBounds, neighborIds, neighborOffset, type Point } from '../../engine/hex';
import { hasWarships, armySide, showMapCharacter } from '../logic/nation';
import { calendar } from '../../engine/calendar';
import { armyTroopCount, mapOwner, isAllyHiddenPc, isArmyVisible, isPcVisible, type HexSet } from '../../engine/state';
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
} from '../../engine/types';
import { leatherTexture } from '../theme/textures';
import type { OrderTrail } from './OrderEffects';
import { drawTrail } from './trail';
import { HEX_SIZE, visibleHexRange, type Camera, type Viewport } from './camera';
import { type Sprite, shipSprite, livePose, unitLook, armySprite, artBucket, characterSprite, drawRim, drawSprite, pcArchitecture, pcSprite, terrainTile, tileVariant } from './sprites';
import { fogSheet } from './fogSheet';
import { FINIAL_ROOM, PLATE_MARGIN, nameplate, plateFrame, plateStyle, type Shine } from './nameplates';
import { COLORS, canvasFont, terrainArtFor, terrainStyle } from './theme';
import { LANDMARK_SIZE, ROAMING_LANDMARKS, dragonSightings, landmarkSoon, landmarksOwed, landmarksFor, type LandmarkKind } from './landmarks';

export interface LayerFlags {
  owners: boolean;
  grid: boolean;
  labels: boolean;
  regions: boolean;
  rivers: boolean;
  roads: boolean;
  pcs: boolean;
  units: boolean;
  fog: boolean;
  /** Allies' planned moves and actions (routes + letters). */
  allyPlans: boolean;
  /** Joverseer allegiance map filter: combine the views of all nations of our side. */
  allegiance: boolean;
}

export const DEFAULT_LAYERS: LayerFlags = {
  owners: false,
  grid: false,
  labels: false,
  regions: true,
  rivers: true,
  roads: true,
  pcs: true,
  units: true,
  fog: true,
  allyPlans: true,
  allegiance: false,
};

/** Everything the renderer needs, precomputed by MapView when the state changes. */
export interface Scene {
  illustration?: (url: string) => HTMLImageElement | undefined;
  state: GameState;
  viewer: NationId;
  visible: HexSet;
  charsByHex: Record<HexId, Character[]>;
  armiesByHex: Record<HexId, Army[]>;
  layers: LayerFlags;
  hover: HexId | null;
  selected: HexId | null;
  focusedCharacter?: string | null;
  /** Ordered hexes for the movement ribbon. */
  highlightPath?: HexId[];
  /** Unordered hexes to point out (guided tour): each gets a gold outline, never a route. */
  marks?: HexId[];
  /** Stand and Defend preview: the guarded hex sides of an army's hex (0=NE .. 5=NW). */
  guardSides?: { hex: HexId; sides: number[] } | null;
  liveRoute?: boolean;
  liveArmy?: boolean;
  /** Moves ordered this turn (OrderEffects). */
  trails?: OrderTrail[];
  /** Live route steps from this index on need a forced march. */
  forcedFrom?: number;
  marchCosts?: number[];
  /** Allied planned routes and per-hex intention letters (logic/allyPlans.ts). */
  allyRoutes?: { path: HexId[]; color: string; army: boolean; previous?: HexId[] }[];
  allyMarks?: Record<HexId, { letter: string; color: string; text: string; mover?: 'army' | 'character'; characterId?: string; arrives?: boolean }[]>;
  /** An army march being animated: its standard is drawn only by the moving sprite. */
  /** Armies being animated along their routes: their static standards hide at both ends. */
  marching?: { nationId: NationId; hexes: HexId[] }[] | null;
}

/** A PC as the viewer knows it (live if visible, else last-known intel snapshot). */
export interface KnownPc {
  ownerKnown: boolean;
  name: string;
  nationId: NationId | null;
  size: PcSize;
  fortification: Fortification;
  capital: boolean;
  hidden: boolean;
  /** Harbor / port, when known. */
  docks?: 'harbor' | 'port';
  /** true = currently observed; false = from an older intel snapshot. */
  live: boolean;
}

export function knownPcAt(scene: Pick<Scene, 'state' | 'viewer' | 'visible'>, hex: Hex): KnownPc | null {
  const pc: PopulationCenter | undefined = hex.pcId ? scene.state.pcs[hex.pcId] : undefined;
  if (pc && (isPcVisible(pc, scene.viewer, scene.visible) || isAllyHiddenPc(scene.state, pc, scene.viewer))) {
    const owner = mapOwner(scene.state, pc, scene.viewer);
    return { name: pc.name, ownerKnown: owner !== undefined, nationId: owner ?? null, size: pc.size, fortification: pc.fortification, capital: pc.capital, hidden: pc.hidden, live: true, ...(pc.docks !== 'none' ? { docks: pc.docks } : {}) };
  }
  const snap = scene.state.intel[scene.viewer]?.[hex.id]?.pc;
  if (snap) {
    const owner = mapOwner(scene.state, snap, scene.viewer);
    return { name: snap.name, ownerKnown: owner !== undefined, nationId: owner ?? null, size: snap.size, fortification: snap.fortification, capital: snap.capital ?? false, hidden: snap.hidden ?? false, live: false, ...(snap.docks && snap.docks !== 'none' ? { docks: snap.docks } : {}) };
  }
  return null;
}

const SQRT3 = Math.sqrt(3);
/** Settlements stand this far above the middle of their hex (hex radii), so the nameplate does not cover them. */
const PC_LIFT = .17;
/** Free space a settlement's name needs around it, in CSS px. */
const LABEL_AIR = { x: 16, y: 10 };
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

export function edgePts(c: Point, edge: HexEdge): [Point, Point] {
  const [i, j] = EDGE_CORNERS[edge] as readonly [number, number];
  const a = UNIT_CORNERS[i] as Point;
  const b = UNIT_CORNERS[j] as Point;
  return [
    { x: c.x + a.x * HEX_SIZE, y: c.y + a.y * HEX_SIZE },
    { x: c.x + b.x * HEX_SIZE, y: c.y + b.y * HEX_SIZE },
  ];
}

/** A settlement name too long for its plate: MapEffects scrolls it inside the box (CSS px). */
export interface Marquee { text: string; font: string; color: string; left: number; top: number; width: number; height: number; y: number }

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
  for (let row = r.rowMin; row <= r.rowMax; row++) {
    for (let col = r.colMin; col <= r.colMax; col++) {
      const hex = state.hexes[`${col},${row}`];
      if (hex) out.push({ hex, c: hexToPixel({ col, row }, HEX_SIZE) });
    }
  }
  return out;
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

export function renderMap(ctx: CanvasRenderingContext2D, scene: Scene, cam: Camera, vp: Viewport, dpr: number, tick = 0, beat = 0) {
  // All marker reservations use CSS pixels, independent of the canvas DPR.
  const occupiedRects: DOMRect[] = [];
  const plates: DOMRect[] = [];
  const overlap = (x:number,y:number,w:number,h:number,boxes:DOMRect[]) => {
    let area=0;
    for (const b of boxes) {
      const dx=Math.min(x+w,b.right+2)-Math.max(x,b.left-2);
      if (dx<=0) continue;
      const dy=Math.min(y+h,b.bottom+2)-Math.max(y,b.top-2);
      if (dy>0) area+=dx*dy;
    }
    return area;
  };
  const banners: { hex: HexId; left: number; top: number; width: number; height: number; own: boolean }[] = [];
  let selectedToken: { sprite: Sprite; point: Point; size: number } | null = null;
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
  const ownership = layers.owners;
  const { width, height } = state.scenario;
  const R = artBucket(z * dpr);
  worldT();
  ctx.imageSmoothingEnabled = false;

  // 1. Terrain tiles (row order so the overdraw of lower rows lies on top consistently).
  let animated = false;
  const {season} = calendar(state);
  const painted = R >= 24;
  const stamps = () => {
    for (const v of vis) {
      const variant = tileVariant(v.hex.col, v.hex.row);
      const art = terrainArtFor(state.scenarioId, v.hex);
      const moves = tick && (!layers.fog || scene.visible[v.hex.id]) && (isWater(art) || art === 'forest' || art === 'plains');
      if (moves) animated = true;
      const phase = tick * (isWater(art) ? .56 : .33) - v.hex.col * .78 + v.hex.row * .34 + variant * .07;
      const wind = moves ? Math.round(Math.sin(phase)) : 0;
      drawSprite(ctx, terrainTile(art, variant, R, terrainStyle(state.scenarioId, v.hex), wind, season), v.c.x, v.c.y);
    }
  };
  const rivers = riversOf(state);
  const view = { left: cam.cx - vp.width / 2 / z, right: cam.cx + vp.width / 2 / z, top: cam.cy - vp.height / 2 / z, bottom: cam.cy + vp.height / 2 / z };
  if (painted) {
    // Only towns the viewer knows about may shape the ground.
    const towns = new Set<string>();
    if (layers.pcs) for (const id of Object.keys(state.hexes)) if (knownPcAt(scene, state.hexes[id]!)) towns.add(id);
    if (drawLand(ctx, {
      id: `${state.scenarioId}|${season}|${[...towns].join(' ')}|${rivers.id}`, season, rivers: rivers.lines,
      hexes: () => Object.values(state.hexes).map(hex => ({ col: hex.col, row: hex.row, terrain: terrainArtFor(state.scenarioId, hex), style: terrainStyle(state.scenarioId, hex),
        town: towns.has(hex.id), roads: ([0, 1, 2, 3, 4, 5] as HexEdge[]).filter(e => hex.edges[e]?.some(f => f === 'road')) })),
    }, view, R, tick, stamps)) animated = true;
  } else stamps();

  // Feather unlike land edges with a seeded mix of grass, leaf litter and scree.
  // Draw each shared edge once, before roads, grid and hidden-territory overlays.
  if (z >= 23 && !painted) for (const {hex,c} of vis) {
    if (isWater(hex.terrain)) continue;
    for (const e of [0,1,2] as const) {
      const n = neighborOffset(hex,e);
      const other = state.hexes[n.col+','+n.row];
      if (!other || isWater(other.terrain) || other.terrain === hex.terrain) continue;
      const [a,b] = edgePts(c,e);
      const dx=b.x-a.x, dy=b.y-a.y;
      const pair = [hex.terrain,other.terrain];
      const forest = pair.includes('forest');
      const rock = pair.includes('mountains');
      // Soften the join without washing out the tile centres or the grid.
      const midX=(a.x+b.x)/2, midY=(a.y+b.y)/2;
      const tint = forest ? (season==='Autumn' ? '#995425' : '#748541') : rock ? '#9a845a' : '#b99f5e';
      const fade=ctx.createLinearGradient(midX-dy*.18,midY+dx*.18,midX+dy*.18,midY-dx*.18);
      fade.addColorStop(0,tint+'00');
      fade.addColorStop(.5,tint+'80');
      fade.addColorStop(1,tint+'00');
      ctx.strokeStyle=fade;
      ctx.lineWidth=.36;
      ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.stroke();
      ctx.fillStyle = forest ? (season==='Autumn' ? '#96532360' : '#48663455') : rock ? '#73654e55' : '#bf994945';
      for (let j=0;j<20;j++) {
        const t = (j+.5)/20;
        const d = (hash01(hex.col,hex.row,e*23+j)-.5)*.25;
        const x=a.x+t*dx-dy*d, y=a.y+t*dy+dx*d;
        const w = .032 + Math.abs(d)*.46;
        ctx.fillRect(x-w/2,y-w/3,w,w*.65);
      }
    }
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
  if (ripples.length && z >= 12 && !painted) {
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
  if (shore.length && !painted) {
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
    ctx.beginPath();
    for (const v of vis) hexPath(ctx, v.c, HEX_SIZE);
    ctx.save();
    if (!scene.liveRoute && !scene.highlightPath?.length && !layers.labels) ctx.globalAlpha = .54;
    // A fine light rim keeps the same grid legible on dark rock and pale sand.
    if (z >= 30) {
      ctx.strokeStyle = 'rgba(255,226,164,0.28)';
      ctx.lineWidth = 2.5 * px;
      ctx.stroke();
    }
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = px;
    ctx.stroke();
    ctx.restore();
  }

  // 4. Rivers: painted water (landPaint.ts); plain strokes from afar and until the paint is ready.
  const ownsEdge = (h: Hex, e: HexEdge): boolean => e <= 2 || !inBounds(neighborOffset({ col: h.col, row: h.row }, e), width, height);
  if (layers.rivers) {
    if (!painted) strokeRivers(ctx, rivers, view, px);
    else {
      if (!landReady()) strokeRivers(ctx, rivers, view, px);
      if (drawRiverWater(ctx, tick) && tick) animated = true;
    }
  }

  // 5. Each hex supplies the road between its edge midpoints. Matching tangents
  // at those midpoints keep turns smooth and bridge approaches straight.
  if (layers.roads) {
    const crossings: { mid: Point; dir: Point; kind: 'bridge' | 'ford' }[] = [];
    ctx.save();
    ctx.beginPath();
    for (const {hex,c} of vis) {
      const exits: Point[] = [];
      for (const [k, feats] of Object.entries(hex.edges)) {
        const e = Number(k) as HexEdge;
        if (!feats) continue;
        const nc = hexToPixel(neighborOffset(hex,e),HEX_SIZE);
        const mid = { x:(c.x+nc.x)/2, y:(c.y+nc.y)/2 };
        if (feats.includes('road')) exits.push(mid);
        if (!ownsEdge(hex,e)) continue;
        const dir = { x:(nc.x-c.x)/SQRT3, y:(nc.y-c.y)/SQRT3 };
        // A landmark on this side, such as the broken bridge of Tharbad, is its own crossing.
        if (!ownership && z >= 9 && landmarksFor(state.scenarioId).get(hex.id)?.side === e) continue;
        if (feats.includes('bridge')) crossings.push({mid,dir,kind:'bridge'});
        else if (feats.includes('ford')) crossings.push({mid,dir,kind:'ford'});
      }
      if (!exits.length) continue;
      const bend = (hash01(hex.col,hex.row,41)-.5)*.24;
      const hub = {x:c.x+bend,y:c.y+bend*.55};
      if (exits.length===2) {
        const a=exits[0]!, b=exits[1]!;
        const turn = Math.hypot(a.x+b.x-2*c.x,a.y+b.y-2*c.y)>.01;
        ctx.moveTo(a.x,a.y);
        if (turn) {
          ctx.bezierCurveTo(c.x,c.y,c.x,c.y,b.x,b.y);
        } else {
          const mx=c.x+(a.y-c.y)*bend, my=c.y-(a.x-c.x)*bend;
          const dx=(b.x-a.x)*.18, dy=(b.y-a.y)*.18;
          ctx.bezierCurveTo(a.x+dx,a.y+dy,mx-dx,my-dy,mx,my);
          ctx.bezierCurveTo(mx+dx,my+dy,b.x-dx,b.y-dy,b.x,b.y);
        }
      } else for (const exit of exits) {
        ctx.moveTo(exit.x,exit.y);
        ctx.quadraticCurveTo((exit.x+c.x)/2,(exit.y+c.y)/2,hub.x,hub.y);
      }
    }
    ctx.lineJoin=ctx.lineCap='round';
    const strokeRoad = (color:string, width:number) => {
      ctx.strokeStyle=color;
      ctx.lineWidth=width;
      ctx.stroke();
    };
    if (z<21) {
      strokeRoad(COLORS.roadCasing,3*px);
      strokeRoad(COLORS.road,1.35*px);
    } else {
      // Earth shoulder, sunlit verge and two shallow wheel ruts.
      strokeRoad('#51351ec2',Math.max(.127,3.8*px));
      strokeRoad('#efd395',Math.max(.096,2.4*px));
      strokeRoad('#b9824b',.071);
      strokeRoad('#e2bc7c',.041);
      if (z>=44) {
        ctx.lineCap='butt';
        ctx.setLineDash([.038,.14,.02,.28,.05,.22]);
        strokeRoad('#fff0ba99',.064);
      }
    }
    ctx.restore();
    if (z >= 10) for (const cr of crossings) drawCrossing(ctx, cr.mid, cr.dir, cr.kind, px);
  }

  const lmScale = iconScale(z);
  // 5b. Landmarks (visual only) and dragons where our characters last met one, drawn beneath the
  // fog of war so the clouds cover them. Beside a settlement they shrink into the lower-left corner.
  if (!ownership && z >= 9) {
    const marks = landmarksFor(state.scenarioId);
    const dragons = dragonSightings(state);
    const frame = tick & 3;
    for (const v of vis) {
      const mark = marks.get(v.hex.id);
      const dragon = dragons.has(v.hex.id);
      if (!mark && !dragon) continue;
      const crowded = layers.pcs && knownPcAt(scene, v.hex) !== null;
      const draw = (kind: LandmarkKind, dx: number, dy: number, size: number): void => {
        if (tick) animated = true;
        const k = size * (LANDMARK_SIZE[kind] ?? 1.3);
        const sprite = landmarkSoon(kind, artBucket(z * dpr * lmScale * k), kind === 'heathDragon' ? frame + v.hex.col : frame);
        if (sprite) drawSprite(ctx, sprite, v.c.x + dx, v.c.y + dy, lmScale * k);
      };
      // Roaming scenery (heath dragons, mûmakil, caravans, chariots) moves in the ambience layer when it
      // runs (zoom 22+, motion allowed); else a sprite in its hex.
      const flying = !!mark && ROAMING_LANDMARKS.has(mark.kind) && z >= 22 && !motion.matches;
      // Decorative shallows only. They lie where the river winds.
      if (mark?.kind==='crickhollow' && layers.rivers && v.hex.edges[5]?.includes('river')) {
        const neighbor=neighborOffset(v.hex,5);
        const [a,b]=edgePts(hexToPixel(neighbor,HEX_SIZE),2);
        const dir={x:(a.y-b.y)/HEX_SIZE,y:(b.x-a.x)/HEX_SIZE};
        const mid=rivers.drift({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
        drawCrossing(ctx,mid,dir,'ford',px);
      }
      if (mark?.side !== undefined) {
        const [a,b]=edgePts({x:0,y:0},mark.side), mid=rivers.drift({x:v.c.x+(a.x+b.x)/2,y:v.c.y+(a.y+b.y)/2});
        draw(mark.kind,mid.x-v.c.x,mid.y-v.c.y,.82);
      }
      // A mountain fills its hex, whatever is built at its feet; the fire on it is ambience.ts's.
      else if (mark?.kind==='mountDoom') draw(mark.kind,0,.12,.5);
      else if (mark?.kind==='snowCaves') draw(mark.kind,-.24,-.58,.39);
      else if (mark?.kind==='webTunnel') draw(mark.kind,0,-.68,.32);
      else if (mark && !flying && !(crowded && mark.kind === 'amonSul') && !(dragon && mark.kind === 'heathDragon')) draw(mark.kind, crowded ? -.52 : 0, crowded ? .42 : .12, crowded ? .34 : .5);
      if (dragon) {
        const shared = crowded || (mark && mark.kind !== 'heathDragon');
        draw('dragon', shared ? .48 : 0, shared ? .36 : .12, shared ? .34 : .5);
      }
    }
  }

  if (landmarksOwed()) animated = true;

  // 6. Fog of war: cloudy parchment over unobserved hexes.
  if (layers.fog) {
    const sheet = fogSheet(state, scene.visible);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(sheet.canvas, sheet.x, sheet.y, sheet.w, sheet.h);
    ctx.imageSmoothingEnabled = false;
    for (const v of vis) if (!scene.visible[v.hex.id]) {
      if (z < 32 || !tick || hash01(v.hex.col,v.hex.row,19) > .42) continue;
      animated = true;
      const drift = Math.sin(tick*.055+v.hex.row*13+v.hex.col)*.23;
      ctx.save();
      ctx.translate(v.c.x+drift,v.c.y-.14);
      ctx.scale(.62,.27);
      const haze = ctx.createRadialGradient(0,0,0,0,0,1);
      haze.addColorStop(0,'#fffae238');
      haze.addColorStop(1,'#fffae200');
      ctx.fillStyle=haze;
      ctx.fillRect(-1,-1,2,2);
      ctx.restore();
    }
  }

  // Stand and Defend: a palisade along each guarded side, and the hexes beyond it tinted.
  const guard = scene.guardSides;
  if (guard && state.hexes[guard.hex]) {
    const c = hexToPixel(state.hexes[guard.hex]!, HEX_SIZE);
    ctx.save();
    ctx.lineCap = 'round';
    for (const side of guard.sides) {
      const [i, j] = EDGE_CORNERS[side]!;
      const a = UNIT_CORNERS[i]!, b = UNIT_CORNERS[j]!;
      // the neighbour across this side, tinted as ground the enemy cannot leave by
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      ctx.beginPath();
      // the edge midpoint lies halfway to the neighbour's centre
      hexPath(ctx, { x: c.x + mid.x * 2, y: c.y + mid.y * 2 }, .92);
      ctx.fillStyle = '#c0392b26';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(c.x + a.x * .97, c.y + a.y * .97);
      ctx.lineTo(c.x + b.x * .97, c.y + b.y * .97);
      ctx.strokeStyle = '#2b1208';
      ctx.lineWidth = .2;
      ctx.stroke();
      ctx.strokeStyle = '#e0533d';
      ctx.lineWidth = .11;
      ctx.stroke();
      // stakes across the side
      for (let k = 1; k <= 3; k++) {
        const t = k / 4, px0 = a.x + (b.x - a.x) * t, py0 = a.y + (b.y - a.y) * t;
        ctx.beginPath();
        ctx.moveTo(c.x + px0 * .86, c.y + py0 * .86);
        ctx.lineTo(c.x + px0 * 1.1, c.y + py0 * 1.1);
        ctx.strokeStyle = '#ffe3a0';
        ctx.lineWidth = .05;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Lay the route beneath settlements and standards to keep their art legible.
  const path = scene.highlightPath;
  // Every move ordered this turn keeps its trail; the focused character's is drawn last, in gold.
  const trails = (scene.trails ?? []).map((t) => ({ ...t, strong: !!path && path.length > 1 && t.characterId === scene.focusedCharacter }))
    .sort((a, b) => Number(a.strong) - Number(b.strong));
  if (trails.length) {
    screenT();
    for (const t of trails) {
      const points = t.path.map((id) => { const p = hexToPixel(state.hexes[id]!, HEX_SIZE); return toScreen({ x: p.x + t.shift.x, y: p.y + t.shift.y }); });
      drawTrail(ctx, points, z, { mover: t.mover, color: t.color, strong: t.strong });
    }
    worldT();
  }

  // Selection and hover outlines sit under settlements, standards and their badges.
  const outline = (id: HexId | null, color: string, lw: number, r: number): void => {
    const h = id ? state.hexes[id] : undefined;
    if (!h) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = lw * px;
    ctx.beginPath();
    hexPath(ctx, hexToPixel(h, HEX_SIZE), r);
    ctx.stroke();
  };
  ctx.save();
  ctx.lineJoin = 'miter';
  for (const id of scene.marks ?? []) {
    outline(id, 'rgba(26,15,6,0.8)', 7, HEX_SIZE * 0.9);
    outline(id, '#f2c14e', 4, HEX_SIZE * 0.9);
  }
  // What magic or searches placed last turn (dashed over the neighbours when only near), and the encounter that waits for a reply.
  const marked = hexMarks(state, scene.viewer);
  for (const [id, list] of Object.entries(marked)) {
    const color = MARK_LOOK[list[0]!.kind].color, vague = list.find((m) => !m.exact);
    if (vague) {
      ctx.setLineDash([5 * px, 4 * px]);
      for (const n of neighborIds(id)) outline(state.hexes[n] ? n : null, MARK_LOOK[vague.kind].color, 2, HEX_SIZE * 0.86);
      ctx.setLineDash([]);
    }
    outline(id, 'rgba(12,16,22,0.85)', 7, HEX_SIZE * 0.9);
    outline(id, color, 4, HEX_SIZE * 0.9);
  }
  // Selecting a hex outlines what stands in it (settlement, units, nameplate; see `rim`). Only an empty hex gets its six corners marked.
  const chosen = scene.selected ? state.hexes[scene.selected] : undefined;
  const ships = chosen && state.anchoredShips?.[scene.viewer]?.[chosen.id];
  const holdsArt = !!chosen && !ownership && ((layers.pcs && !!knownPcAt(scene, chosen)) || (layers.units && (!!ships && ships.warships + ships.transports > 0 ||
    !!scene.armiesByHex[chosen.id]?.some(a => isArmyVisible(a, scene.viewer, scene.visible)) || !!scene.charsByHex[chosen.id]?.some(c => showMapCharacter(c, scene.viewer)))));
  const rim = (id: HexId, sprite: Sprite, x: number, y: number, size: number): void => {
    if (id === scene.selected) drawRim(ctx, sprite, x, y, size, COLORS.selected, 2 * px);
  };
  if (chosen && !holdsArt) {
    const c = hexToPixel(chosen, HEX_SIZE), r = HEX_SIZE * 0.94, arm = 0.26;
    ctx.beginPath();
    UNIT_CORNERS.forEach((p, i) => {
      const a = UNIT_CORNERS[(i + 5) % 6]!, b = UNIT_CORNERS[(i + 1) % 6]!;
      ctx.moveTo(c.x + (p.x + (a.x - p.x) * arm) * r, c.y + (p.y + (a.y - p.y) * arm) * r);
      ctx.lineTo(c.x + p.x * r, c.y + p.y * r);
      ctx.lineTo(c.x + (p.x + (b.x - p.x) * arm) * r, c.y + (p.y + (b.y - p.y) * arm) * r);
    });
    ctx.strokeStyle = 'rgba(26,15,6,0.7)'; ctx.lineWidth = 5 * px; ctx.stroke();
    ctx.strokeStyle = COLORS.selected; ctx.lineWidth = 2.5 * px; ctx.stroke();
  }
  if (scene.hover !== scene.selected) {
    outline(scene.hover, 'rgba(26,15,6,0.55)', 4, HEX_SIZE * 0.96);
    outline(scene.hover, COLORS.hover, 2, HEX_SIZE * 0.96);
  }
  ctx.restore();

  // 7. Population centres (last-known ones from intel are drawn faded, over the fog).
  const scale = iconScale(z);
  const RS = artBucket(z * dpr * scale);

  if (layers.pcs || ownership) {
    const razed = new Set(state.history.at(-1)?.entries
      .filter(e => e.data?.pcFall && e.data.destroyed).map(e => e.hexes?.[0]));
    for (const v of vis) {
      const pc = knownPcAt(scene, v.hex);
      if (!pc) {
        if (!ownership && scene.visible[v.hex.id] && razed.has(v.hex.id)) {
          ctx.globalAlpha = 1;
          drawSprite(ctx, ruins(v.hex.col*17+v.hex.row), v.c.x, v.c.y, scale*.9);
        }
        continue;
      }
      const color = state.nations[pc.nationId ?? '']?.color ?? UNOWNED_COLOR;
      ctx.globalAlpha = pc.live ? (pc.hidden ? 0.72 : 1) : 0.62;
      if (ownership) {
        ctx.beginPath();
        hexPath(ctx, v.c, .96);
        ctx.fillStyle = color;
        ctx.globalAlpha = .52;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#211505';
        ctx.lineWidth = 4 * px;
        ctx.stroke();
        ctx.save();
        ctx.lineCap='butt';
        if (pc.ownerKnown && pc.nationId) {
          ctx.setLineDash(ownerStroke(pc.nationId).map(length=>length*Math.min(px,.045)));
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.8 * px;
        ctx.stroke();
        ctx.strokeStyle = '#ffffff52';
        ctx.lineWidth = px;
        ctx.stroke();
        ctx.restore();
      } else {
        const style = pcArchitecture(state.scenarioId, pc.nationId);
        const buildings = mapBuildings(siteArt(pc, state.scenarioId));
        const sprite = pcSprite(pc.size, pc.fortification, color, false, RS, style, buildings);
        const busy = layers.units && (scene.armiesByHex[v.hex.id]?.some(a=>isArmyVisible(a,scene.viewer,scene.visible)) ||
          scene.charsByHex[v.hex.id]?.some(c=>showMapCharacter(c,scene.viewer)));
        const buildingScale = scale * (busy ? .76 : .9);
        // Stand clear of the nameplate below.
        const base = v.c.y - PC_LIFT;
        drawSprite(ctx,sprite,v.c.x,base,buildingScale);
        rim(v.hex.id,sprite,v.c.x,base,buildingScale);
        const site = toScreen({ x: v.c.x, y: base });
        // At tactical zoom the crown belongs to the nameplate. At atlas zoom
        // centre it over the keep, clear of the two flank positions for units.
        if (pc.capital && z<40) {
          ctx.save();
          screenT();
          const width=z<18 ? 9 : 15;
          const top=Math.round(site.y-z*.52-width*.34);
          const left=Math.round(site.x-width/2);
          capitalCrown(ctx,left,top,width);
          occupiedRects.push(new DOMRect(left,top,width,Math.ceil(width*.68)));
          ctx.restore();
        }
        const head = pc.size==='city' ? .74 : pc.size==='major_town' ? .56 : .41;
        occupiedRects.push(new DOMRect(site.x-.39*z,site.y-head*z,.78*z,(head+.34)*z));
        if (pc.live && pc.ownerKnown && pc.nationId && z>=48 && pc.fortification!=='none') {
          // A narrow forked standard at the left wall, away from the crown.
          const step = Math.max(px,scale/54);
          const x = v.c.x-.32*scale, y = base-.10*scale;
          ctx.fillStyle='#422b22';
          ctx.fillRect(x-step,y-16*step,2*step,27*step);
          ctx.fillStyle='#ffda82';
          ctx.fillRect(x-step,y-17*step,2*step,2*step);
          if (tick) animated=true;
          for (let j=0;j<12;j++) {
            const wave = Math.round(Math.sin(j*.55-tick*.55+v.hex.row)*j/10);
            const top=y+(-16+wave)*step, notch=Math.max(0,j-8);
            ctx.fillStyle='#38242a';
            ctx.fillRect(x-j*step,top-step,step,(5-notch)*step);
            ctx.fillRect(x-j*step,top+(4+notch)*step,step,(5-notch)*step);
            ctx.fillStyle=j===3 ? '#ffdb83' : color;
            ctx.fillRect(x-j*step,top,step,(4-notch)*step);
            ctx.fillRect(x-j*step,top+(4+notch)*step,step,(4-notch)*step);
          }
        }
        if (pc.docks && z>=16) {
          const moving=pc.live && tick && z>=32;
          if (moving) animated=true;
          const frame=moving ? Math.floor(tick/3)+v.hex.col : 0;
          const edge=dockEdge(state,v.hex);
          if (edge!==undefined) {
            const [a,b]=edgePts(v.c,edge);
            // Shift along lower banks towards the outside corner, clear of the caption.
            const south=edge===2 || edge===3;
            const weight = edge===2 ? .11 : edge===3 ? .89 : .5;
            const dx=a.x*(1-weight)+b.x*weight-v.c.x;
            const dy=a.y*(1-weight)+b.y*weight-v.c.y;
            const dockY = v.c.y + dy - (south ? .08 : .12);
            drawSprite(ctx,dockSprite(pc.docks,frame),v.c.x+dx,dockY,.5);
          }
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  // 8. One figure for our party, with a standard when an army is present.
  // Keep other forces separate so a visitor never inherits a foreign banner.
  const counts: { p: Point; text: string; selected:boolean; side:number }[] = [];
  if (layers.units && !ownership) {
    for (const v of vis) {
      const march = scene.marching;
      const armies = (scene.armiesByHex[v.hex.id] ?? []).filter(a => isArmyVisible(a, scene.viewer, scene.visible) &&
        !march?.some((m) => m.nationId === a.nationId && m.hexes.includes(v.hex.id)));
      const chars = (scene.charsByHex[v.hex.id] ?? []).filter(c => showMapCharacter(c, scene.viewer));
      // Unassigned ships are visible to their owner even without a commander.
      const anchored = state.anchoredShips?.[scene.viewer]?.[v.hex.id];
      if (anchored && (anchored.warships || anchored.transports)) {
        const color = state.nations[scene.viewer]?.color ?? '#866642';
        const occupied = armies.length || chars.length || (layers.pcs && knownPcAt(scene,v.hex));
        if (!occupied) {
          const hull = shipSprite(color,anchored.warships>0,false,0,true);
          drawSprite(ctx,hull,v.c.x,v.c.y+.3,scale*.9);
          rim(v.hex.id,hull,v.c.x,v.c.y+.3,scale*.9);
        } else {
          // A second hull would obscure the roofs or appear to float above them.
          ctx.save();
          ctx.translate(v.c.x+.48,v.c.y-.46);
          const center=toScreen(v.c);
          occupiedRects.push(new DOMRect(center.x+.48*z-9,center.y-.46*z-9,18,18));
          const unit = Math.max(px,.021);
          ctx.scale(unit,unit);
          ctx.fillStyle='#271919';
          ctx.fillRect(-8,-8,16,16);
          ctx.fillStyle='#e2bc68';
          ctx.fillRect(-7,-7,14,14);
          ctx.fillStyle='#1a3645';
          ctx.fillRect(-6,-6,12,12);
          drawPixelIcon(ctx,'anchor',-6,-6,12);
          ctx.restore();
        }
      }
      if (!armies.length && !chars.length) continue;
      // Characters without command get their own figure, so selecting one never
      // highlights the army banner standing in the same hex (and vice versa).
      const commanders = new Set(armies.filter(a => a.nationId === scene.viewer).map(a => a.commanderId));
      const loose = chars.filter(c => !commanders.has(c.id));
      const LOOSE = scene.viewer + ':party';
      const parties = new Map<string, Army[]>();
      if (loose.length) parties.set(LOOSE, []);
      for (const a of armies) {
        const key = a.nationId === scene.viewer ? scene.viewer : armySide(state, a.nationId);
        if (!parties.has(key)) parties.set(key, []);
        parties.get(key)!.push(a);
      }
      const place = layers.pcs ? knownPcAt(scene,v.hex) : null;
      const hasPc = !!place;
      const berth = place?.docks ? dockEdge(state,v.hex) : undefined;
      const water = isWater(v.hex.terrain);
      const size = scale * (parties.size === 1 ? 1 : parties.size === 2 ? .82 : Math.min(.66, 2.45 / parties.size));
      let i = 0;
      for (const [key, forces] of parties) {
        const own = key === scene.viewer || key === LOOSE;
        const force = forces.find(a => a.commanderId === scene.focusedCharacter) ?? (water ? forces.find(hasWarships) : undefined) ?? forces[0];
        const sailing = water || !!force && isNavalCapable(force,RULES);
        const person = force ? knownCommander(state, scene.viewer, force)
          : loose.find(c => c.id === scene.focusedCharacter) ?? loose[0];
        const nation = force?.nationId ?? scene.viewer;
        const color = state.nations[nation]?.color ?? '#999999';
        const look = unitLook(nation, state.scenarioId, person);
        if (tick && (!sailing || water)) animated = true;
        const ordered = own && person?.nationId === scene.viewer && state.pendingOrders.some(o => o.characterId === person.id);
        const pose = livePose(beat, person?.id ?? force?.id ?? nation, ordered);
        const wave = tick ? (tick + v.hex.col + 3*v.hex.row + i) % 4 : 0;
        const tokenSize = !hasPc ? size : Math.min(size,scale*(sailing ? .64 : .74));
        const sprite = sailing ? shipSprite(color, hasWarships(force), !!force, wave, !water)
          : forces.length ? armySprite(color, armySide(state, nation), look, pose) : characterSprite(color, look, pose);
        const offset = parties.size === 1 ? (hasPc ? (berth!==undefined && berth<3 ? -.59 : .59) : 0)
          : parties.size === 2 ? (i ? -1 : 1) * (hasPc ? .59 : sailing ? .4 : .28)
          : (i - (parties.size - 1) / 2) * 1.24 / (parties.size - 1);
        const x = v.c.x + offset;
        const y = v.c.y + (hasPc ? .29 : .37);
        // Extra ranks only for the viewer's own force. Never reveal enemy numbers.
        if (force && own && !hasPc && parties.size===1 && z>=44) {
          const count = sailing ? (force.navy?.warships ?? 0)+(force.navy?.transports ?? 0) : armyTroopCount(force);
          const ranks = count >= (sailing ? 12 : 3000) ? 2 : count >= (sailing ? 5 : 1000) ? 1 : 0;
          for (let j=0;j<ranks;j++) {
            const escort = sailing ? shipSprite(color,j===0 && hasWarships(force),false,(wave+j+1)%4,!water)
              : characterSprite(color,unitLook(nation,state.scenarioId),livePose(beat && beat + j * 5, force.id));
            drawSprite(ctx,escort,x+(j===0 ? -.38 : .38),y-.14,size*.61);
          }
        }
        drawSprite(ctx, sprite, x, y, tokenSize);
        rim(v.hex.id, sprite, x, y, tokenSize);
        const foot = toScreen({ x, y });
        const k = z * tokenSize / sprite.r;
        occupiedRects.push(new DOMRect(foot.x-sprite.ox*k,foot.y-sprite.oy*k,sprite.canvas.width*k,sprite.canvas.height*k));
        if (forces.length) {
          banners.push({ hex: v.hex.id, own, left: foot.x - sprite.ox * k, top: foot.y - sprite.oy * k,
            width: sprite.canvas.width * k, height: (sailing ? sprite.canvas.height : sprite.oy - characterSprite(color, look).oy) * k });
        }
        const focused = scene.focusedCharacter;
        const picked = key === LOOSE ? loose.some(c => c.id === focused)
          : own && forces.some(a => a.commanderId === focused);
        if (focused && picked) {
          selectedToken = { sprite, point: toScreen({ x, y }), size: z * tokenSize };
        }
        const totals: string[] = [];
        if (forces.length > 1) totals.push(forces.length + 'A');
        if (key === LOOSE && loose.length > 1) totals.push('\u00d7' + loose.length); // characters sharing this figure
        // Above the figure; for a standard, clear of the flag's top (badge is ~20px tall).
        if (totals.length) counts.push({p:{x:foot.x,y:foot.y-sprite.oy*k-12},
          selected:scene.selected===v.hex.id,side:offset<0 ? -1 : 1,text:totals.join('/')});
        i++;
      }
    }
  }

  // Region lettering at atlas scale, below tactical badges.
  if (layers.regions && !ownership && !scene.liveRoute && !scene.highlightPath?.length && z >= 6 && z < 22 &&
      (state.scenarioId === '1650' || state.scenarioId === '2950')) {
    ctx.save();
    screenT();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold ' + Math.round(9+z*.42) + 'px Georgia, serif';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#f9e3b2cc';
    ctx.fillStyle = '#35271c';
    ctx.globalAlpha = Math.min(.88,(22-z)/5);
    for (const [name,col,row,tilt] of [
      ['ERIADOR',12,10,-.18], ['ANGMAR',18,4,.09], ['MIRKWOOD',27,10,1.31],
      ['ROHAN',23,19,-.12], ['GONDOR',24,25,-.25], ['MORDOR',35,23,.08],
      ['HARAD',33,31,.14], ['RH?N',39,12,-.1],
    ] as const) {
      if (col >= width || row >= height) continue;
      const center = toScreen(hexToPixel({col,row},HEX_SIZE));
      const spacing = Math.min(Math.max(11,z*1.23),23);
      for (let i=0;i<name.length;i++) {
        const t = i-(name.length-1)/2;
        ctx.save();
        ctx.translate(center.x,center.y);
        ctx.rotate(tilt);
        ctx.translate(t*spacing,t*t*spacing*.048);
        ctx.rotate(t*.096);
        ctx.strokeText(name[i]!,0,0);
        ctx.fillText(name[i]!,0,0);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // 9. Labels (screen space): unit counts, hex labels, PC names.
  screenT();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const countBounds: DOMRect[] = [];
  const marquees: Marquee[] = [];
  const shines: Shine[] = [];
  if (layers.labels && !ownership && z >= 22) {
    const fs = Math.round(Math.min(14, Math.max(10, z * 0.2)));
    ctx.font = canvasFont(fs);
    ctx.textBaseline = 'top';
    for (const v of vis) {
      if (z<36 && v.hex.id!==scene.selected && v.hex.id!==scene.hover && (v.hex.col%2 || v.hex.row%2)) continue;
      // The lower corners of the two hexes above can contain ownership captions.
      if (layers.pcs && z >= 40 && z < 72) {
        const col = v.hex.col + (v.hex.row & 1);
        const above = [col - 1, col].some(c => {
          const hex = state.hexes[c + ',' + (v.hex.row - 1)];
          return hex && knownPcAt(scene, hex);
        });
        if (above) continue;
      }
      ctx.globalAlpha = layers.fog && !scene.visible[v.hex.id] ? 0.5 : 0.94;
      const p = toScreen({ x: v.c.x, y: v.c.y - (z >= 40 && z < 64 ? 0.58 : 0.69) * HEX_SIZE });
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#241908bd';
      ctx.strokeText(hexLabel(v.hex.id), p.x, p.y);
      ctx.fillStyle = '#fff1be';
      ctx.fillText(hexLabel(v.hex.id), p.x, p.y);
    }
  }
  ctx.globalAlpha = 1;
  // 10. Highlights, selection, hover.
  worldT();
  if (layers.allyPlans && scene.allyRoutes) {
    // ghost hints: translucent
    // a route changed by the player's letter: the old plan faded beneath the new one
    ctx.globalAlpha = 0.22;
    for (const r of scene.allyRoutes) if (r.previous && r.previous.length >= 2) drawMarchLine(ctx, state, r.previous, px * 0.5, '#5a4a3a', '#1b120a');
    ctx.globalAlpha = 0.6;
    for (const r of scene.allyRoutes) if (r.path.length >= 2) drawMarchLine(ctx, state, r.path, px * (r.army ? 0.8 : 0.55), r.color, '#1b120a');
    ctx.globalAlpha = 1;
  }
  if (path && path.length > 1 && z >= 28 && scene.marchCosts) {
    ctx.save();
    screenT();
    ctx.font = canvasFont(12);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    scene.marchCosts.forEach((cost, i) => {
      const hex = state.hexes[path[i + 1]!];
      if (!hex) return;
      const pos = toScreen(hexToPixel(hex, HEX_SIZE));
      const x = Math.round(pos.x + z * .45), y = Math.round(pos.y - z * .37);
      const label = String(Math.round(cost * 100) / 100);
      const w = Math.ceil(ctx.measureText(label).width / 2) + 4;
      ctx.beginPath();
      ctx.roundRect(x - w - 2, y - 9, w * 2 + 4, 18, 9);
      ctx.fillStyle = '#112d30';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffcf65';
      ctx.stroke();
      ctx.fillStyle = '#fff1be';
      ctx.fillText(label, x, y + 1);
    });
    ctx.restore();
  }
  // Reserve the building row for settlements and units. Only the Owners layer gets free-standing crests.
  screenT();
  if ((layers.pcs || ownership) && z >= (ownership ? 7 : 28)) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Row order lets each caption reserve half the gap to its nearest neighbour.
    // Towns just off screen count too, so names do not blink at the window's edge.
    const labels = collectVisible(scene.state, cam, { width: vp.width + 8 * z, height: vp.height + 8 * z }).flatMap(v => {
      const pc = knownPcAt(scene, v.hex);
      return pc ? [{ pc, hex: v.hex, row: v.hex.row, p: toScreen(v.c), spacing: Infinity }] : [];
    });
    labels.forEach((label, i) => {
      const next = labels[i + 1];
      if (next?.row !== label.row) return;
      const gap = next.p.x - label.p.x;
      label.spacing = Math.min(label.spacing, gap);
      next.spacing = gap;
    });
    // Level of detail: names claim their room in order of importance (selected town, capitals, size,
    // our own). One that would crowd a neighbour, or cover a greater town, stays hidden until the player zooms in or points at it.
    // The town under the pointer comes last, over its neighbours.
    const weight = ({ pc, hex }: (typeof labels)[number]) => scene.hover === hex.id ? -1 : scene.selected === hex.id ? 100
      : (pc.capital ? 50 : 0) + ['camp', 'village', 'town', 'major_town', 'city'].indexOf(pc.size) * 2 + (pc.ownerKnown && pc.nationId === scene.viewer ? 1 : 0);
    if (!ownership) labels.sort((a, b) => weight(b) - weight(a) || a.hex.row - b.hex.row || a.hex.col - b.hex.col);
    else labels.sort((a, b) => Number(scene.hover === a.hex.id) - Number(scene.hover === b.hex.id));
    const claimed: DOMRect[] = [];
    for (const label of labels) {
      const { pc, hex, p, spacing } = label, mine = weight(label);
      const owner = pc.ownerKnown && pc.nationId ? state.nations[pc.nationId] : undefined;
      const name = owner?.name ?? (pc.ownerKnown ? 'Independent' : 'Unknown owner');
      const color = owner?.color ?? '#484640';
      const x = Math.round(p.x), y = Math.round(p.y);
      const showText = z >= (ownership ? 30 : 40);
      if (!ownership && !showText) continue;
      const fs = Math.round(Math.max(13, Math.min(19, z * .235)));
      let size = ownership ? Math.round(Math.min(98, z * .94)) : 0;
      let crestX = x, crestY = Math.round(y - (showText ? .18 * z : 0));
      const focus = scene.hover === hex.id || scene.selected === hex.id;
      const detail = !ownership && focus;
      const crowdedBelow = !ownership && overlap(x-.83*z,y+.86*z,1.66*z,.39*z,occupiedRects)>0;
      ctx.globalAlpha = pc.live || focus ? 1 : .9;
      if (showText) {
        // The capital's crown rides on the rim, so the name keeps the full width.
        // The frame doubles only once the hex is wide enough for a whole name inside it; sooner, plates balloon at middle zooms.
        const large = z >= 84;
        const crown = pc.capital && !ownership ? (large ? 30 : 17) : 0;
        const tier = ownership ? 1 : ['camp', 'village', 'town', 'major_town', 'city'].indexOf(pc.size) + 1;
        const scale = large ? 2 : 1, frame = plateFrame(tier, !!crown) * scale;
        const widestPlate = 2.45 * z;
        const limit = Math.floor(detail && scene.hover === hex.id ? Math.max(widestPlate, 230) : Math.min(spacing - Math.max(9, z * .16), widestPlate));
        const roomFor = limit - frame * 2 - 8;
        const fit = (text: string, start: number, wrap: boolean) => {
          const widest = (lines: string[]) => Math.max(...lines.map(l => ctx.measureText(l).width));
          const done = (lines: string[], scroll = '') => ({ lines, font: ctx.font, size: fs, width: Math.min(roomFor, widest(lines)), scroll });
          let fs = start;
          ctx.font = canvasFont(fs);
          // One line, a little smaller if need be, before two.
          for (; fs >= Math.max(11, start - 3); ctx.font = canvasFont(--fs)) if (widest([text]) <= roomFor) return done([text]);
          ctx.font = canvasFont(fs = start);
          // Two lines read better than one squeezed or cut: break where the halves are most even.
          const breaks = wrap ? [...text.matchAll(/[ -]/g)].map(m => [text.slice(0, m.index + (m[0] === '-' ? 1 : 0)), text.slice(m.index + 1)]) : [];
          const pair = breaks.sort((a, b) => widest(a) - widest(b))[0];
          const lines = pair ?? [text];
          while (fs > 11 && widest(lines) > roomFor) ctx.font = canvasFont(--fs);
          // The browser condenses up to a third; past that a name scrolls (see Marquee), or ends in "…" when still.
          if (widest(lines) <= roomFor * 1.34) return done(lines);
          if (tick) return done([text], text);
          let prefix = text;
          while (prefix && ctx.measureText(prefix + '\u2026').width > roomFor) prefix = prefix.slice(0,-1);
          return done([prefix + '\u2026']);
        };
        const title = fit(ownership ? name : pc.name, fs, true);
        // The nation's name shows only when it fits whole under a one-line title; the hex panel always has it.
        const nationLine = detail && title.lines.length === 1 && (!crowdedBelow || z>=84) ? fit(name, Math.max(11,fs-2), false) : null;
        const subtitle = nationLine?.lines[0] === name && !nationLine.scroll ? nationLine : null;
        const textWidth = Math.ceil(Math.max(title.width, subtitle?.width ?? 0)) + frame * 2 + 8;
        // Never shrink or truncate a name to fit a crest in a crowded row.
        const diameter = Math.min(32, limit - textWidth - 4);
        if ((detail || crown) && owner && diameter >= 18) size = diameter;
        const inset = ownership || !size ? 0 : size + 4;
        const width = Math.ceil((textWidth + inset) / scale) * scale;
        const textX = x + inset / 2;
        const left = Math.round(x - width / 2);
        const bank = pc.docks && !ownership ? dockEdge(state,hex) : undefined;
        const lead = frame + (crown ? 5 : 1), lineH = title.size + 1, crownRise = Math.round(crown * .5);
        const top = Math.round(y + (ownership ? .34 : (bank===2 || bank===3) && !crowdedBelow ? .61 : .42) * z) + (crown ? 3 : 0);
        const titleBottom = top + 2 + frame + lead + title.lines.length * lineH;
        const bottom = top + Math.ceil((titleBottom - top + (subtitle ? subtitle.size + 1 : 0)) / scale) * scale;
        const slim = scene.hover !== hex.id && spacing < width + FINIAL_ROOM * scale * 2 + 4;
        if (!ownership && scene.hover !== hex.id) {
          // Unrounded, so the choice holds still while the map is dragged.
          const room = new DOMRect(p.x - width / 2, p.y + top - y - crownRise, width, bottom - top + crownRise);
          const airy = new DOMRect(room.x - LABEL_AIR.x, room.y - LABEL_AIR.y, room.width + 2 * LABEL_AIR.x, room.height + 2 * LABEL_AIR.y);
          if (scene.selected !== hex.id && (overlap(airy.x, airy.y, airy.width, airy.height, claimed) > .5
            || labels.some(o => weight(o) > mine && overlap(room.x, room.y, room.width, room.height, [new DOMRect(o.p.x - .4 * z, o.p.y - .3 * z, .8 * z, .6 * z)]) > .5))) {
            if (crown) capitalCrown(ctx, Math.round(x - crown / 2), Math.round(y - .62 * z), crown);
            continue;
          }
          claimed.push(room);
        }
        plates.push(new DOMRect(left-(slim ? 2 : FINIAL_ROOM)*scale,top-2*scale-crownRise,width+(slim ? 4 : FINIAL_ROOM*2)*scale,bottom-top+5*scale+crownRise));
        if (inset) {
          crestX = left + frame + 3 + Math.floor(size / 2);
          crestY = Math.round((top + bottom) / 2);
        }
        const own = !!owner && owner.id === scene.viewer;
        const plate = nameplate({ w: width, h: bottom - top, style: plateStyle(owner?.id, state.scenarioId), color, tier, capital: pc.capital && !ownership, focus, slim, scale, own });
        if (own && !ownership) shines.push({ art: plate, x: left - PLATE_MARGIN.x * scale, y: top - PLATE_MARGIN.top * scale, scale });
        ctx.drawImage(plate, left - PLATE_MARGIN.x * scale, top - PLATE_MARGIN.top * scale);
        if (crown) capitalCrown(ctx, Math.round(x - crown / 2), top - crownRise, crown);
        // Gilded lettering: pale above, warm below, on a hard shadow.
        const write = (text: string, y: number, ink: string, size: number) => {
          ctx.fillStyle = '#0b0608';
          for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 2]] as const) ctx.fillText(text, textX + dx, y + dy, textWidth - frame * 2 - 4);
          const gilt = ctx.createLinearGradient(0, y - size * .4, 0, y + size * .42);
          gilt.addColorStop(0, '#ffffff');
          gilt.addColorStop(.5, ink);
          gilt.addColorStop(1, shade(ink, -.1));
          ctx.fillStyle = gilt;
          ctx.fillText(text, textX, y, textWidth - frame * 2 - 4);
        };
        const ink = pc.capital && !ownership ? '#ffe07a' : '#fff3d2';
        ctx.font = title.font;
        const lineY = (i: number) => Math.round(top + 1 + lead + i * lineH + title.size / 2);
        if (title.scroll) marquees.push({ text: title.scroll, font: title.font, color: ink, left: textX - (textWidth - frame * 2 - 4) / 2, top: top + 2, width: textWidth - frame * 2 - 4, height: title.size + 4, y: lineY(0) });
        else title.lines.forEach((line, i) => write(line, lineY(i), ink, title.size));
        if (subtitle) {
          ctx.font = subtitle.font;
          const at = bottom - Math.round(subtitle.size / 2) - frame - 1;
          write(subtitle.lines[0]!, at, '#e4cfaa', subtitle.size);
        }
        if (owner && ownership) ownerStripe(ctx,owner.id,color,x,bottom,width);
      }
      if (!size) continue;
      const logo = owner && nationLogo(owner.id, state.scenarioId, color);
      const art = logo && scene.illustration?.(logo.url);
      const dx = crestX - Math.floor(size / 2), dy = crestY - Math.floor(size / 2);
      if (art && logo) {
        ctx.shadowColor = '#100a04';
        ctx.shadowBlur = 3 * dpr;
        ctx.beginPath();
        ctx.arc(crestX, crestY, size / 2, 0, Math.PI * 2);
        ctx.fillStyle = '#21160d';
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.save();
        ctx.clip();
        const side = Math.min(art.naturalWidth, art.naturalHeight);
        const sy = (art.naturalHeight - side) * logo.position;
        ctx.drawImage(art, 0, sy, side, side, dx, dy, size, size);
        ctx.restore();
        ctx.strokeStyle = '#f1cc82';
        ctx.lineWidth = 1.3;
        ctx.stroke();
      } else if (!owner) {
        ctx.beginPath();
        ctx.arc(crestX, crestY, size * .44, 0, Math.PI * 2);
        ctx.fillStyle = '#302e2a';
        ctx.fill();
        ctx.strokeStyle = '#fff0c8';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.font = canvasFont(Math.round(size * .72));
        ctx.fillStyle = '#fff1cb';
        ctx.fillText(pc.ownerKnown ? 'I' : '?', crestX, crestY + 1);
      }
    }
    ctx.restore();
  }
  // Place counters after the nameplates. Look above the relevant figure first,
  // then to either side. Never erase scrolling text with a badge cutout.
  if (layers.units && z>=14) {
    ctx.font=canvasFont(Math.round(Math.min(13,Math.max(10,z*.2))));
    for (const {p,text,side,selected} of counts.sort((a,b)=>Number(b.selected)-Number(a.selected))) {
      const w=Math.max(16,ctx.measureText(text).width+9)+2;
      const room=Math.min(.36*z,w*.79);
      const offsets=[[0,0],[-side*room*.5,0],[side*room*.5,0],[side*room,0],[-side*room,0],
        [0,-9],[side*room,8],[-side*room,8],[0,9]] as const;
      let best: Point | undefined;
      let min=Infinity;
      for (const [dx,dy] of offsets) {
        const x=p.x+dx-w/2, y=p.y+dy-10;
        if (overlap(x,y,w,20,plates) || overlap(x,y,w,20,countBounds)) continue;
        const cost=overlap(x,y,w,20,occupiedRects)+Math.abs(dx)+Math.abs(dy);
        if (cost<min) { best={x:p.x+dx,y:p.y+dy}; min=cost; }
        if (!cost) break;
      }
      if (best && (selected || z>=32 || min<w*7)) countBounds.push(badge(ctx,best,text));
    }
  }
  // Seals that say what was found in the marked hexes, at the upper left; an encounter's is larger.
  if (z >= 9) for (const v of vis) {
    const kinds = [...new Set((marked[v.hex.id] ?? []).map((m) => m.kind))];
    let x = 0;
    for (const kind of kinds) {
      const look = MARK_LOOK[kind], r = Math.max(9, Math.min(15, z * 0.26)) * (kind === 'encounter' ? 1.3 : 1), g = Math.round(r * 1.4), at = toScreen({ x: v.c.x - 0.5, y: v.c.y - 0.62 }), p = { x: at.x + x, y: at.y };
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = look.ground;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = look.color;
      ctx.stroke();
      drawPixelIcon(ctx, look.glyph, p.x - g / 2, p.y - g / 2, g);
      ctx.restore();
      x += r * 2 + 2;
    }
  }
  // Allied intentions: small lettered seals at the upper right of each hex.
  if (!ownership && layers.allyPlans && scene.allyMarks && z >= 9) {
    const r = Math.max(7, Math.min(12, z * 0.2));
    ctx.font = canvasFont(Math.round(r * 1.3));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const v of vis) {
      const marks = scene.allyMarks[v.hex.id];
      if (!marks?.length) continue;
      // One seal per kind of visitor: an army glyph or the character's class glyph; faded
      // and dashed when the ordered goal lies here but will not be reached this turn.
      const glyphOf = (m: (typeof marks)[number]): IconName | null => {
        if (m.mover === 'army') return 'army';
        if (m.letter === 'S') return 'agent';
        if (m.letter === 'E') return 'emissary';
        if (m.letter === 'W') return 'mage';
        const c = m.characterId ? state.characters[m.characterId] : undefined;
        if (!c) return null;
        const best = (['command', 'agent', 'emissary', 'mage'] as const).reduce((b, k) => (c.ranks[k] > c.ranks[b] ? k : b), 'command');
        return best;
      };
      const seals = [...new Map(marks.map((m) => [`${m.letter}|${glyphOf(m)}|${m.arrives !== false}`, m])).values()].slice(0, 3);
      seals.forEach((m, i) => {
        const p = toScreen({ x: v.c.x + 0.5 - i * 0.34, y: v.c.y - 0.62 });
        const short = m.arrives === false;
        ctx.save();
        // Seals stay discreet (25% opaque) until the hex is hovered or selected.
        const lit = v.hex.id === scene.hover || v.hex.id === scene.selected;
        ctx.globalAlpha = lit ? (short ? 0.6 : 1) : 0.25;
        if (short) ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = m.letter === 'H' ? '#2f7d32' : m.color;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = m.letter === 'H' ? '#d8ffcf' : '#1b120a';
        ctx.stroke();
        ctx.setLineDash([]);
        const glyph = glyphOf(m);
        // Classes use the same rank art as the rest of the UI; armies the army glyph.
        const rankArt = glyph && glyph !== 'army' ? scene.illustration?.(artUrl('ranks', RANK_ART[glyph as keyof typeof RANK_ART])) : undefined;
        if (rankArt) {
          const g = r * 1.6;
          ctx.drawImage(rankArt, p.x - g / 2, p.y - g / 2, g, g);
        } else if (glyph) {
          const g = Math.round(r * 1.3);
          drawPixelIcon(ctx, glyph, p.x - g / 2, p.y - g / 2, g);
        } else {
          ctx.fillStyle = '#fff8e0';
          ctx.strokeStyle = '#1b120a';
          ctx.lineWidth = 2.5;
          ctx.strokeText(m.letter, p.x, p.y + 0.5);
          ctx.fillText(m.letter, p.x, p.y + 0.5);
        }
        ctx.restore();
      });
    }
  }
  // Mark the current character separately from the settlement label below.
  const focus = scene.focusedCharacter ? state.characters[scene.focusedCharacter] : undefined;
  if (!ownership && !path?.length && focus && focus.nationId === scene.viewer && focus.hex === scene.selected && z >= 24) {
    const point = toScreen(hexToPixel(state.hexes[focus.hex]!, HEX_SIZE));
    const center = Math.round(point.x);
    ctx.save();
    ctx.font = canvasFont(14);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    // second line: class glyphs with levels, plus an army glyph for commanders
    const chips: { icon: IconName; text: string }[] = [];
    for (const k of ['command', 'agent', 'emissary', 'mage'] as const) if (focus.ranks[k] > 0) chips.push({ icon: k, text: String(focus.ranks[k]) });
    if (focus.armyId && state.armies[focus.armyId]?.commanderId === focus.id) chips.push({ icon: 'army', text: '' });
    const G = 12; // glyph size (px)
    ctx.font = canvasFont(12);
    const chipW = chips.map((c) => G + (c.text ? 2 + ctx.measureText(c.text).width : 0));
    const row2 = chipW.reduce((s, w) => s + w, 0) + Math.max(0, chips.length - 1) * 7;
    ctx.font = canvasFont(14);
    const half = Math.ceil(Math.max(Math.min(160, ctx.measureText(focus.name).width), row2) / 2) + 10;
    const hgt = chips.length ? 38 : 22;
    // Search nearby empty space for the selected character's two-line panel.
    // Keep its pointer over the selected hex even when shifted horizontally.
    let x=center, top=0, bestScore=Infinity;
    for (const rise of [.9,1.15,1.48,1.85,2.2]) for (const offset of [0,-.55,.55,-1,1]) {
      const cx=Math.max(half+4,Math.min(vp.width-half-4,center+Math.round(offset*(half-9))));
      const ty=Math.max(4,Math.round(point.y-z*rise-hgt-9));
      const score=overlap(cx-half,ty,half*2,hgt+5,plates)*10+
        overlap(cx-half,ty,half*2,hgt+5,countBounds)*10+
        overlap(cx-half,ty,half*2,hgt+5,occupiedRects)+rise*40+Math.abs(offset)*20;
      if (score<bestScore) {x=cx;top=ty;bestScore=score;}
    }
    plates.push(new DOMRect(x-half,top,half*2,hgt));
    const pointer=Math.max(x-half+8,Math.min(x+half-8,center));
    const y=top+hgt-11;
    ctx.beginPath();
    ctx.roundRect(x - half, top, 2 * half, hgt, 3);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#281808';
    ctx.stroke();
    const brass = ctx.createLinearGradient(0, top, 0, top + hgt);
    brass.addColorStop(0, '#fff3b1');
    brass.addColorStop(.52, '#ffdc7f');
    brass.addColorStop(1, '#d4963c');
    ctx.fillStyle = brass;
    ctx.fill();
    ctx.fillStyle = '#163536';
    ctx.fillRect(x - half + 2, top + 2, 2 * half - 4, chips.length ? 18 : hgt - 4);
    ctx.fillStyle = brass;
    ctx.beginPath();
    ctx.moveTo(pointer - 6, y + 10);
    ctx.lineTo(pointer, y + 17);
    ctx.lineTo(pointer + 6, y + 10);
    ctx.stroke();
    ctx.fill();
    ctx.fillStyle = '#ffe3a2';
    ctx.fillText(focus.name, x, top + 12, 160);
    if (chips.length) {
      let cx = x - row2 / 2;
      const cy = top + 22;
      ctx.font = canvasFont(12);
      ctx.textAlign = 'left';
      chips.forEach((c, i) => {
        drawPixelIcon(ctx, c.icon, cx, cy, G);
        if (c.text) {
          ctx.fillStyle = '#301c0e';
          ctx.fillText(c.text, cx + G + 2, cy + G / 2 + 1);
        }
        cx += chipW[i]! + 7;
      });
    }
    ctx.restore();
  }
  const g = ctx.createRadialGradient(vp.width / 2, vp.height / 2, Math.min(vp.width, vp.height) * 0.35, vp.width / 2, vp.height / 2, Math.hypot(vp.width, vp.height) * 0.62);
  g.addColorStop(0, 'rgba(30,16,6,0)');
  g.addColorStop(1, 'rgba(30,16,6,0.42)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, vp.width, vp.height);
  // Paint drag feedback above city plates and units. Only affordable steps
  // have cumulative costs, so the first unpriced edge starts the dashed line.
  if (scene.liveRoute && path && path.length > 1) {
    ctx.save();
    screenT();
    const points = path.map(id => toScreen(hexToPixel(state.hexes[id]!, HEX_SIZE)));
    const reached = scene.marchCosts?.length ?? 0, color = state.nations[scene.viewer]?.color ?? '#893523';
    drawTrail(ctx, points, z, { mover: scene.liveArmy ? 'army' : 'character', color, strong: true,
      tint: (step) => (step > reached ? '#c8402c' : scene.forcedFrom !== undefined && step > scene.forcedFrom ? '#e87a1c' : undefined) });
    ctx.restore();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return { animated, banners, countBounds, plates, marquees, shines, token: selectedToken, terrain: layers.fog ? vis.filter(v => scene.visible[v.hex.id]) : vis };
}

// Dedicated map glyph. Snap each pixel boundary once so the centre jewel
// and the three points remain symmetrical at fractional display scales.
function capitalCrown(ctx:CanvasRenderingContext2D,x:number,y:number,width:number) {
  const rows = [
    '.......k.......',
    'kk....kwk....kk',
    'kwk..kwyyk..kwk',
    'kyykkwyyyykkyyk',
    'kyyyyyyyyyyyyyk',
    '.kyywyyryywyyk.',
    '.kYyyyrrryyyYk.',
    '.kwwyyyyyyywyk.',
    '.kYYYYYYYYYYYk.',
    '.kkkkkkkkkkkkk.',
  ];
  const step = (i:number) => Math.round(i*width/15);
  rows.forEach((row,j)=>{
    for (let i=0;i<row.length;i++) {
      const color=PALETTE[row[i]!];
      if (!color) continue;
      ctx.fillStyle=color;
      ctx.fillRect(x+step(i),y+step(j),step(i+1)-step(i),step(j+1)-step(j));
    }
  });
}

/** Draw an interface glyph at (x, y) with size `size` px. */
function drawPixelIcon(ctx: CanvasRenderingContext2D, name: IconName, x: number, y: number, size: number): void {
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = size % 24 !== 0;
  ctx.drawImage(iconCanvas(name), x, y, size, size);
  ctx.imageSmoothingEnabled = smooth;
}

/** Old-map style route: dashed red line through adjacent hex centres with an arrowhead. */
function drawMarchLine(ctx: CanvasRenderingContext2D, state: GameState, path: HexId[], px: number, ink = '#9c2a20', edge = 'rgba(243,230,196,0.85)'): void {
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
  ctx.strokeStyle = edge;
  ctx.lineWidth = Math.max(0.12, 5 * px);
  ctx.stroke();
  ctx.strokeStyle = ink;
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
  ctx.fillStyle = ink;
  ctx.strokeStyle = edge;
  ctx.lineWidth = Math.max(0.03, 1.5 * px);
  ctx.fill();
  ctx.stroke();
  // start marker
  ctx.beginPath();
  ctx.arc(first.x, first.y, Math.max(0.07, 3 * px), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function badge(ctx: CanvasRenderingContext2D, p: Point, text: string): DOMRect {
  const w = Math.max(16, ctx.measureText(text).width + 9);
  const height = Math.min(19,parseInt(ctx.font,10)+6);
  const bounds = new DOMRect(Math.round(p.x-w/2)-1,Math.round(p.y-height/2),Math.round(w)+2,height);
  ctx.beginPath();
  ctx.roundRect(bounds.x+.75,bounds.y+.75,bounds.width-1.5,height-1.5,4);
  ctx.fillStyle='#ffda78';
  ctx.fill();
  ctx.lineWidth=1.5;
  ctx.strokeStyle='#352010';
  ctx.stroke();
  ctx.fillStyle = '#26170c';
  ctx.fillText(text, Math.round(p.x), Math.round(p.y)+1);
  return bounds;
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
    // Plank highlights, raised handrails and stone abutments.
    ctx.save();
    ctx.translate(mid.x,mid.y);
    ctx.rotate(Math.atan2(dir.y,dir.x));
    for (let j=0;j<7;j++) {
      const x=-L+j*2*L/7;
      ctx.fillStyle=j%2 ? '#a06939' : '#c08b53';
      ctx.fillRect(x,-W,2*L/7,2*W);
      ctx.fillStyle='#edd097';
      ctx.fillRect(x,-W,.012,2*W);
    }
    for (const sign of [-1,1]) {
      ctx.fillStyle='#402618';
      ctx.fillRect(-L,sign*W-.022,2*L,.044);
      ctx.fillStyle='#e2ab62';
      ctx.fillRect(-L,sign*W-.016,2*L,.012);
      for (const end of [-1,1]) {
        ctx.fillStyle='#342319';
        ctx.fillRect(end*L-.038,sign*W-.038,.076,.076);
        ctx.fillStyle='#ceb588';
        ctx.fillRect(end*L-.024,sign*W-.025,.045,.04);
      }
    }
    ctx.restore();
    // planks
    ctx.strokeStyle = 'rgba(38,23,12,0.38)';
    ctx.beginPath();
    for (const t of [-5/7,-3/7,-1/7,1/7,3/7,5/7]) {
      ctx.moveTo(mid.x + dir.x * L * t + perp.x * W, mid.y + dir.y * L * t + perp.y * W);
      ctx.lineTo(mid.x + dir.x * L * t - perp.x * W, mid.y + dir.y * L * t - perp.y * W);
    }
    ctx.stroke();
  } else {
    // Flood the track between sandy banks. The stones follow the road.
    ctx.save();
    ctx.translate(mid.x, mid.y);
    ctx.rotate(Math.atan2(dir.y, dir.x));
    const pool = ctx.createLinearGradient(0, -.14, 0, .14);
    pool.addColorStop(0, '#4287a000');
    pool.addColorStop(.26, '#438fa7');
    pool.addColorStop(.5, '#76c2bc');
    pool.addColorStop(.74, '#438fa7');
    pool.addColorStop(1, '#4287a000');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.ellipse(0, 0, .155, .14, 0, 0, Math.PI * 2);
    ctx.fill();
    for (const i of [-1, 0, 1]) {
      const x = i * .092, y = i === 0 ? -.018 : .014;
      ctx.fillStyle = '#285766';
      ctx.beginPath();
      ctx.ellipse(x, y, .043, .033, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d4ba88';
      ctx.beginPath();
      ctx.ellipse(x, y - .009, .034, .022, 0, 0, Math.PI * 2);
      ctx.fill();
      if (px < .03) {
        ctx.fillStyle = '#fff0bd';
        ctx.fillRect(x - .021, y - .026, .039, .012);
        ctx.fillStyle = '#ccfafa';
        ctx.fillRect(x - .023, y + .031, .056, .012);
      }
    }
    ctx.restore();
  }
}
