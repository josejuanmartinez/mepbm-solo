/**
 * MapView: interactive Canvas 2D hex map (pan/zoom/select/hover/minimap/fog).
 * Redraws on demand only (requestAnimationFrame, coalesced). Reusable by later
 * UI features (order entry uses `pickHex()`).
 */
import { cssZoom, layoutPoint, layoutRect } from '../fitScreen';
import { hexLabel, hexToPixel, type Point } from '../../engine/hex';
import { RULES } from '../../engine/rules';
import { nationName, armiesByHex, capitalOf, charactersByHex, isArmyVisible, visibleHexes, type HexSet } from '../../engine/state';
import { FORTIFICATIONS, PC_SIZES, isWater, type GameState, type HexId, type NationId } from '../../engine/types';
import {
  worldToScreen,
  clampCamera,
  fitCamera,
  HEX_SIZE,
  mapBounds,
  panBy,
  zoomAt,
  zoomLimits,
  type Bounds,
  type Camera,
  type Viewport,
} from './camera';
import { buildMinimapImage, drawMinimap } from './minimap';
import { minimapToWorld, minimapTransform, type MinimapTransform } from './minimapMath';
import { hasWarships, armySide } from '../logic/nation';
import { onLandPainted } from './livingLand';
import { figureBeat, walkFrames, walkIndex, shipSprite, armySprite, drawSprite, unitLook } from './sprites';
import { REPLAY_HEX_MS, routePoint } from './route';
import { MapEffects } from './MapEffects';
import { mountedSprite } from './mounted';
import { pickHex } from './picking';
import { DEFAULT_LAYERS, knownPcAt, renderMap, type LayerFlags, type Scene } from './renderer';
import { FORT_ICONS, PC_SIZE_ICONS, TERRAIN_ICONS, icon, type IconName } from '../icons';
import { MAP_FONTS, TERRAIN_LABELS, terrainStyle } from './theme';
import { dragonSightings, landmarksFor } from './landmarks';
import { hexMarks } from '../logic/startingLore';
import { nationBadge } from '../heraldry';
import { rankSymbol } from '../panels/widgets';
import { allyHintGroups, groupHintText, type AllyMark, type AllyPlans, type AllyRoute } from '../logic/allyPlans';

/** Ghost hints of allied plans: first delay, time shown, pause between hints (ms). */

export interface DestinationPreview {
  message: string;
  path?: HexId[];
  costs?: number[];
  army?: boolean;
  /** Steps from this index on are only reachable by forced march (drawn orange). */
  forcedFrom?: number;
  commit?: () => void;
}

export type HexCallback = (hex: HexId) => void;
/** Right-click on a hex; `move` is set when the click would also move the selected unit there. */
export type HexContextCallback = (hex: HexId, move?: DestinationPreview) => void;

const MINIMAP_W = 160;
const MINIMAP_H = 124; // pointy-top 44x39 map is ~1.33:1
const PAN_SPEED = 700; // CSS px per second for keyboard panning
const DRAG_THRESHOLD = 4;

/** Special terrain styles that are themselves famous places. */
const PEAK_NAMES: Partial<Record<string, string>> = { caradhras: 'Caradhras', lonePeak: 'The Lonely Mountain', volcano: 'Mount Doom' };

export class MapView {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly mini: HTMLCanvasElement;
  private readonly miniCtx: CanvasRenderingContext2D;
  private readonly tooltip: HTMLDivElement;
  private readonly pickBanner: HTMLDivElement;

  private readonly images = new Map<string, HTMLImageElement>();
  private illustration(url: string) {
    let img = this.images.get(url);
    if (!img) {
      img = new Image();
      this.images.set(url, img);
      img.onload = () => this.requestRedraw();
      img.src = url;
    }
    return img.complete && img.naturalWidth ? img : undefined;
  }

  private scene: Scene | null = null;
  private cam: Camera = { cx: 0, cy: 0, zoom: 10 };
  private vp: Viewport = { width: 1, height: 1 };
  private dpr = 1;
  private bounds: Bounds = { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  private miniT: MinimapTransform | null = null;
  private miniImage: HTMLCanvasElement | null = null;
  private fitted = false;
  private frame = 0;
  private readonly effects = new MapEffects();
  private terrainTimer?: number;
  private flight = 0;
  private flightZoom = 0;
  private marchFrame = 0;
  private marchesFrame = 0;
  private marchesDone: (() => void) | null = null;
  private readonly marchLayer = el('canvas', 'march-layer');
  private readonly pulse = el('canvas', 'unit-pulse');
  private readonly marcher = el('canvas', 'marcher');
  /** Rising text labels anchored to hexes (turn results). */
  private readonly floatLayer = el('div', 'map-floaters');
  private floaters: { hex: HexId; el: HTMLElement; slot: number }[] = [];
  private ghostGroups: AllyRoute[][] = [];
  private readonly shownHints = new Set<number>();
  /** Called when the hint list changes (new plans). */
  onHintsChange?: () => void;
  private ghostKey = '';

  private readonly clickCbs = new Set<HexCallback>();
  private readonly contextCbs = new Set<HexContextCallback>();
  /** Right press that has not become a unit move (a plain right-click opens the hex's context widget). */
  private ctxPress: { x: number; y: number } | null = null;
  /** A widget pinned beside a hex (follows pan and zoom). */
  private readonly anchorLayer = el('div', 'map-anchors');
  private anchored: { hex: HexId; el: HTMLElement } | null = null;
  private anchorOff: (() => void) | null = null;
  private readonly visibilityCbs = new Set<() => void>();
  private readonly hoverCbs = new Set<(hex: HexId | null) => void>();
  private pickResolve: ((hex: HexId | null) => void) | null = null;

  private labelBoxes: DOMRect[] = [];
  private banners: ReturnType<typeof renderMap>['banners'] = [];
  destinationPreview?: (from: HexId, to: HexId, banner: boolean) => DestinationPreview | null;
  private moveDrag: { id: number; from: HexId; start: Point | null; press?: Point; banner: boolean; to?: HexId | null; preview?: DestinationPreview | null } | null = null;
  private drag: { id: number; x: number; y: number; moved: boolean } | null = null;
  private miniDrag = false;
  /** Last pointer position over the map canvas (null when outside). */
  private pointer: Point | null = null;
  private readonly keys = new Set<string>();
  private keyLoop = 0;
  private lastKeyTime = 0;
  private readonly cleanups: (() => void)[] = [];

  constructor(container: HTMLElement) {
    const refreshMotion = () => this.requestRedraw();
    this.effects.motion.addEventListener('change', refreshMotion);
    this.cleanups.push(() => this.effects.motion.removeEventListener('change', refreshMotion));
    this.cleanups.push(onLandPainted(() => this.requestRedraw()));
    this.root = container;
    container.classList.add('mapview');
    this.canvas = el('canvas', 'map-canvas');
    this.canvas.tabIndex = 0;
    this.mini = el('canvas', 'minimap');
    this.tooltip = el('div', 'map-tooltip');
    this.pickBanner = el('div', 'map-pick-banner');
    const controls = el('div', 'map-controls');
    controls.append(
      button('plus', 'Zoom in (+)', () => this.zoomBy(1.4)),
      button('minus', 'Zoom out (-)', () => this.zoomBy(1 / 1.4)),
      button('fit', 'Fit map (F)', () => this.fitToMap()),
      button('crown', 'Centre on capital (C)', () => this.centerOnCapital()),
    );
    const compass = el('div', 'map-compass');
    compass.setAttribute('aria-hidden', 'true');
    compass.innerHTML = `<svg viewBox="0 0 80 90">
      <circle cx="40" cy="50" r="29" fill="#241808bb" stroke="#382010" stroke-width="4"/>
      <circle cx="40" cy="50" r="29" fill="none" stroke="#f4cf77" stroke-width="2"/>
      <circle cx="40" cy="50" r="25" fill="none" stroke="#f4cf77" stroke-dasharray="1 3"/>
      <g transform="translate(40 50)" stroke="#2d180c" stroke-width="1.3">
        ${Array.from({ length: 8 }, (_, i) => {
          const length = i % 2 ? 23 : 37;
          return `<g transform="rotate(${i * 45})"><path d="M-6 0L0 -${length}L6 0Z" fill="${i ? '#ffe4a0' : '#f25f34'}"/><path d="M0 0V-${length}L6 0Z" fill="${i ? '#996322' : '#922b15'}"/></g>`;
        }).join('')}
        <circle r="6" fill="#ffd46c"/><circle r="3" fill="#7e3017"/>
      </g>
      <text x="40" y="13" text-anchor="middle" fill="#ffefae" stroke="#2d180c" stroke-width="3" paint-order="stroke" font-family="Georgia" font-size="16" font-weight="bold">N</text>
    </svg>`;
    this.pulse.hidden = true;
    this.pulse.setAttribute('aria-hidden', 'true');
    this.floatLayer.setAttribute('aria-hidden', 'true');
    container.append(compass, this.canvas, this.effects.canvas, this.pulse, this.marcher, this.marchLayer, this.floatLayer, this.anchorLayer, this.mini, this.tooltip, this.pickBanner, controls);
    const ctx = this.canvas.getContext('2d');
    const miniCtx = this.mini.getContext('2d');
    if (!ctx || !miniCtx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
    this.miniCtx = miniCtx;
    this.mini.style.width = `${MINIMAP_W}px`;
    this.mini.style.height = `${MINIMAP_H}px`;
    this.bindEvents();
    this.resize();
    // Canvas text uses the bundled fonts: redraw once they are available.
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (fonts) {
      Promise.all([fonts.load(`12px ${MAP_FONTS.label}`), fonts.load(`14px ${MAP_FONTS.name}`)])
        .catch(() => undefined)
        .then(() => this.requestRedraw());
    }
  }

  // ---------------------------------------------------------------- public API

  /** Show a game state from `viewer`'s perspective (defaults to the player nation). */
  syncOrders(rules = RULES): void {
    if (!this.scene) return;
    this.effects.orders.sync(this.scene.state, rules);
    this.requestRedraw();
  }

  setState(state: GameState, viewer: NationId = state.playerNationId): void {
    this.effects.orders.sync(state, RULES);
    const prev = this.scene;
    this.scene = {
      illustration: url => this.illustration(url),
      state,
      viewer,
      visible: visibleHexes(state, viewer, RULES),
      charsByHex: charactersByHex(state),
      armiesByHex: armiesByHex(state),
      layers: prev?.layers ?? { ...DEFAULT_LAYERS },
      hover: null,
      selected: prev && state.hexes[prev.selected ?? ''] ? prev.selected : null,
      highlightPath: prev?.state.turn === state.turn ? prev.highlightPath : [],
      ...(prev?.allyMarks ? { allyMarks: prev.allyMarks } : {}),
      ...(prev?.marks?.length ? { marks: prev.marks } : {}),
    };
    this.bounds = mapBounds(state.scenario.width, state.scenario.height);
    this.miniT = minimapTransform(this.bounds, MINIMAP_W, MINIMAP_H);
    this.rebuildMinimap();
    if (!this.fitted && this.vp.width > 1) {
      this.fitToMap();
      this.fitted = true;
    } else {
      this.setCamera(this.cam);
    }
  }

  getState(): GameState | null {
    return this.scene?.state ?? null;
  }

  /**
   * Allied plans: a seal on every hex an ally acts on. Each move (or coordinated
   * group) is a hint the player opens from the hint tray (toggleHint); open hints draw
   * their routes and a speech bubble from the nation's leader. null clears them.
   */
  setAllyPlans(plans: AllyPlans | null): void {
    if (!this.scene) return;
    if (plans) {
      // Every hex an ally acts on or travels to gets its seal (the hex panel lists the details).
      const marks: Record<HexId, AllyMark[]> = {};
      for (const [hex, list] of Object.entries(plans.marks)) if (list.length) marks[hex] = list;
      this.scene.allyMarks = marks;
      const key = JSON.stringify(plans.routes.map((r) => [r.nationId, r.path, r.text]));
      if (key !== this.ghostKey) {
        this.ghostKey = key;
        this.ghostGroups = allyHintGroups(plans.routes);
        this.shownHints.clear();
        this.renderHints();
        this.onHintsChange?.();
      }
    } else {
      delete this.scene.allyMarks;
      this.ghostGroups = [];
      this.ghostKey = '';
      this.shownHints.clear();
      this.renderHints();
      this.onHintsChange?.();
    }
    this.requestRedraw();
  }

  /** The allies' hints (one move or coordinated group each), for the hint tray. */
  hintGroups(): readonly AllyRoute[][] {
    return this.ghostGroups;
  }

  isHintShown(i: number): boolean {
    return this.shownHints.has(i);
  }

  /** Open or close one hint; returns whether it is now shown. */
  toggleHint(i: number): boolean {
    if (this.shownHints.has(i)) this.shownHints.delete(i);
    else if (this.ghostGroups[i]) this.shownHints.add(i);
    this.renderHints();
    return this.shownHints.has(i);
  }

  /** Speech text of a hint group, per nation. */
  hintText(group: readonly AllyRoute[], r: AllyRoute): string {
    const state = this.scene?.state;
    const partners = [...new Set(group.map((x) => x.nationId))].filter((id) => id !== r.nationId).map((id) => state?.nations[id]?.name ?? id);
    const together = partners.length ? `${partners.join(', ').replace(/, ([^,]*)$/, ' and $1')} and I move together. ` : '';
    return together + r.text;
  }

  private renderHints(): void {
    this.hideGhost();
    if (!this.scene) return;
    const shown = [...this.shownHints].sort((a, b) => a - b).map((i) => this.ghostGroups[i]!).filter(Boolean);
    if (!shown.length) return;
    this.scene.allyRoutes = shown.flat();
    const { state } = this.scene;
    // One bubble per hint: the lead nation speaks for the group; every nation's shield is shown.
    for (const group of shown) {
      const lead = group[0]!;
      const nations = [...new Set(group.map((r) => r.nationId))];
      const bubble = el('div', 'speech-bubble group-hint');
      bubble.style.setProperty('--livery', lead.color);
      const shields = el('div', 'speech-shields');
      for (const id of nations) {
        const s = el('span', 'speech-shield');
        s.append(nationBadge(state.nations[id]?.color ?? '#999', id, state.scenarioId));
        s.title = state.nations[id]?.name ?? id;
        shields.append(s);
      }
      const text = el('div', 'speech-text');
      text.textContent = groupHintText(state, group);
      bubble.append(shields, text);
      const outer = el('div', 'map-floater ghost-hint pinned');
      outer.append(bubble);
      this.floatLayer.append(outer);
      this.floaters.push({ hex: lead.path[lead.path.length - 1]!, el: outer, slot: 0 });
    }
    this.placeFloaters();
    this.requestRedraw();
  }

  private hideGhost(): void {
    if (this.scene) delete this.scene.allyRoutes;
    for (const f of this.floaters.filter((x) => x.el.classList.contains('ghost-hint'))) f.el.remove();
    this.floaters = this.floaters.filter((x) => !x.el.classList.contains('ghost-hint'));
    this.requestRedraw();
  }

  /** Called when the visible hex set changes because of a map filter. */
  onVisibilityChange(cb: () => void): () => void {
    this.visibilityCbs.add(cb);
    return () => this.visibilityCbs.delete(cb);
  }

  /** Hexes visible to the current viewer. */
  getVisible(): HexSet {
    return this.scene?.visible ?? {};
  }

  /** Register a hex click listener (not called while in pick mode). Returns an unsubscribe function. */
  onHexClick(cb: HexCallback): () => void {
    this.clickCbs.add(cb);
    return () => this.clickCbs.delete(cb);
  }

  /** Register a right-click listener (a right-click that did not move a unit). */
  onHexContext(cb: HexContextCallback): () => void {
    this.contextCbs.add(cb);
    return () => this.contextCbs.delete(cb);
  }

  /** Pin a widget beside a hex; it follows the map. Replaces any pinned widget. Returns a remover. */
  anchorAt(hex: HexId, widget: HTMLElement): () => void {
    this.unanchor();
    const box = el('div', 'map-anchor');
    box.append(widget);
    this.anchorLayer.append(box);
    this.anchored = { hex, el: box };
    // Esc closes the pinned widget wherever the focus is.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || this.anchored?.el !== box) return;
      e.stopPropagation();
      e.preventDefault();
      this.unanchor();
    };
    window.addEventListener('keydown', onKey, true);
    this.anchorOff = () => window.removeEventListener('keydown', onKey, true);
    this.placeFloaters();
    const mine = this.anchored;
    return () => { if (this.anchored === mine) this.unanchor(); };
  }

  unanchor(): void {
    this.anchorOff?.();
    this.anchorOff = null;
    this.anchored?.el.remove();
    this.anchored = null;
  }

  /** Register a hover listener (null = left the map). */
  onHexHover(cb: (hex: HexId | null) => void): () => void {
    this.hoverCbs.add(cb);
    return () => this.hoverCbs.delete(cb);
  }

  select(hex: HexId | null, character: string | null = null): void {
    if (!this.scene) return;
    const target = hex && this.scene.state.hexes[hex];
    if (target && hex !== this.scene.selected) this.effects.burst(hexToPixel(target, HEX_SIZE), 'select');
    this.scene.selected = hex;
    this.scene.focusedCharacter = character;
    this.requestRedraw();
  }

  getSelected(): HexId | null {
    return this.scene?.selected ?? null;
  }

  /** Show (or clear with null) the hex sides an army guards with Stand and Defend. */
  setGuardSides(guard: { hex: HexId; sides: number[] } | null): void {
    if (!this.scene) return;
    if (JSON.stringify(this.scene.guardSides ?? null) === JSON.stringify(guard)) return;
    this.scene.guardSides = guard;
    this.requestRedraw();
  }

  /** Point out hexes with gold outlines (no route between them). Pass [] to clear. */
  setMarks(hexes: HexId[]): void {
    if (!this.scene) return;
    this.scene.marks = [...hexes];
    this.requestRedraw();
  }

  /** Highlight a set of hexes (e.g. a movement path). Pass [] to clear. */
  setHighlight(hexes: HexId[], costs: number[] = [], army = false): void {
    if (!this.scene) return;
    this.scene.highlightPath = [...hexes];
    this.scene.marchCosts = costs;
    // Queued marches run on the effects canvas. Replay owns the dedicated marcher.
    if (!hexes.length) this.animateMarch([], army);
    this.requestRedraw();
  }

  // Move only a tiny sprite canvas between map redraws.
  /** opts.speed > 1 plays faster (sighted foreign armies); opts.anonymous hides the nation (grey standard, allegiance emblem only). */
  animateMarch(hexes: HexId[], army: boolean, owner?: string, follow = false, moverId?: string, opts: { speed?: number; anonymous?: boolean; warship?: boolean | undefined } = {}): void {
    cancelAnimationFrame(this.marchFrame);
    const canvas = this.marcher;
    canvas.hidden = true;
    const scene = this.scene;
    if (scene?.marching) {
      scene.marching = null;
      this.requestRedraw();
    }
    if (!scene || hexes.length < 2 || this.effects.motion.matches) return;
    // One standard per army: hide the static banner on the route while the sprite marches.
    const done = (): void => {
      canvas.hidden = true;
      if (scene.marching) {
        scene.marching = null;
        this.requestRedraw();
      }
    };
    if (army) {
      scene.marching = [{ nationId: owner ?? scene.viewer, hexes: [hexes[0]!, hexes[hexes.length - 1]!] }];
      this.requestRedraw();
    }
    const points = hexes.map(id => hexToPixel(scene.state.hexes[id]!, HEX_SIZE));
    const color = opts.anonymous ? '#77736b' : scene.state.nations[owner ?? scene.viewer]?.color ?? '#893523';
    const speed = Math.max(0.1, opts.speed ?? 1);
    canvas.width = canvas.height = 96;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.shadowColor = '#ffe798';
    const nation = owner ?? scene.viewer;
    const actor = follow ? moverId : scene.focusedCharacter;
    const look = opts.anonymous ? undefined : unitLook(nation, scene.state.scenarioId, actor ? scene.state.characters[actor] : undefined);
    const start = performance.now() + (this.flight ? 260 : 0);
    const end = points.length - 1;
    let arrived = false;
    const warship = army && (opts.warship ?? hasWarships(Object.values(scene.state.armies).find(a => a.commanderId === actor)));
    const frames = marchFrames(scene.state, color, army, nation, look);
    const tick = (now: number): void => {
      if (this.effects.motion.matches) { done(); return; }
      const step = Math.max(0, now - start) / ((follow ? REPLAY_HEX_MS : 920) / speed);
      const t = Math.min(end, step);
      const i = Math.min(end - 1, Math.floor(t));
      const a = points[i]!, b = points[i + 1]!;
      const position = routePoint(points, t);
      const { x, y } = worldToScreen(this.cam, this.vp, position);
      // Let the unit travel across the map before tracking it near the edge.
      if (follow && !arrived && !this.flight && (Math.abs(x - this.vp.width / 2) > this.vp.width * .29 ||
          Math.abs(y - this.vp.height / 2) > this.vp.height * .25)) {
        this.centerOn(hexes[Math.min(end, i + 2)]!);
      }
      if (!arrived && step >= end) {
        this.effects.burst(points[end]!, 'gold');
        arrived = true;
      }
      if (step > end + .55) { done(); return; }
      // Leave a short wake on water or dust on land. Stop emitting at arrival.
      const water = isWater(scene.state.hexes[hexes[i + (t - i < .5 ? 0 : 1)]!]!.terrain);
      ctx.clearRect(0, 0, 96, 96);
      ctx.shadowBlur = 0;
      ctx.fillStyle = water ? '#c1f6ff' : '#f4d296';
      for (let j = 0; j < 9; j++) {
        const age = (step * 2.8 + j / 9) % 1;
        if (step - age / 2.8 >= end) continue;
        const spread = Math.sin(j * 17) * age * 10;
        const dx = -(b.x - a.x) * age * 22;
        const dy = -(b.y - a.y) * age * 22;
        ctx.globalAlpha = .85 * (1 - age);
        ctx.fillRect(Math.round(48 + dx + spread), Math.round(77 + dy - (water ? 0 : age * 11)), water ? 8 : 5, water ? 2 : 5);
      }
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 6;
      const frame = arrived || step === 0 ? walkFrames.length : walkIndex(t);
      if (water) {
        const vessel = shipSprite(color, warship, army, Math.floor(now / 170) % 4);
        if (b.x < a.x) {
          ctx.translate(96,0);
          ctx.scale(-1,1);
        }
        drawSprite(ctx, vessel, 48, 77, 58);
        ctx.resetTransform();
      } else {
        if (b.x < a.x) { ctx.translate(96,0); ctx.scale(-1,1); }
        ctx.drawImage(frames[frame]!, 0, 0);
        ctx.resetTransform();
      }
      canvas.style.opacity = '1';
      const size = Math.min(106, Math.max(36, this.cam.zoom * 1.8));
      canvas.hidden = x < 0 || y < 0 || x > this.vp.width || y > this.vp.height;
      canvas.style.width = `${size}px`;
      canvas.style.transform = `translate(${Math.round(x - size / 2)}px,${Math.round(y - size * .8)}px)`;
      this.marchFrame = requestAnimationFrame(tick);
    };
    this.marchFrame = requestAnimationFrame(tick);
  }

  getLayers(): LayerFlags {
    return { ...(this.scene?.layers ?? DEFAULT_LAYERS) };
  }

  setLayers(patch: Partial<LayerFlags>): void {
    if (!this.scene) return;
    const before = this.scene.layers;
    this.scene.layers = { ...before, ...patch };
    if (before.allegiance !== this.scene.layers.allegiance) {
      const { state, viewer } = this.scene;
      this.scene.visible = visibleHexes(state, viewer, RULES);
      this.rebuildMinimap();
      for (const cb of this.visibilityCbs) cb();
    }
    if (before.fog !== this.scene.layers.fog || before.pcs !== this.scene.layers.pcs) this.rebuildMinimap();
    this.requestRedraw();
  }

  /**
   * Float a short label up from a hex (bottom to top, then fade). Labels on the same
   * hex stack and start one after another; `delay` (ms) staggers across hexes.
   */
  floatText(hex: HexId, text: string, tone: 'good' | 'bad' | 'info' | 'gold' = 'info', delay = 0): void {
    if (!this.scene?.state.hexes[hex]) return;
    const slot = this.floaters.filter((f) => f.hex === hex).length;
    const outer = el('div', 'map-floater');
    const inner = el('span', `floater-text tone-${tone}`);
    this.effects.burst(hexToPixel(this.scene.state.hexes[hex], HEX_SIZE), tone, delay + slot * 650);
    inner.textContent = text;
    inner.style.animationDelay = `${delay + slot * 650}ms`;
    outer.append(inner);
    const entry = { hex, el: outer, slot };
    this.floaters.push(entry);
    inner.addEventListener('animationend', () => {
      outer.remove();
      this.floaters = this.floaters.filter((f) => f !== entry);
    });
    this.floatLayer.append(outer);
    this.placeFloaters();
  }

  clearFloaters(): void {
    this.floatLayer.replaceChildren();
    this.floaters = [];
  }

  private placeFloaters(): void {
    if (!this.scene) return;
    if (this.anchored) {
      const h = this.scene.state.hexes[this.anchored.hex];
      if (h) {
        const { x, y } = worldToScreen(this.cam, this.vp, hexToPixel(h, HEX_SIZE));
        const w = this.anchored.el.offsetWidth, ht = this.anchored.el.offsetHeight;
        const gap = HEX_SIZE * this.cam.zoom * 0.9;
        // Right of the hex when there is room, else left; kept inside the map.
        let left = x + gap;
        if (left + w > this.vp.width - 8) left = x - gap - w;
        const top = Math.min(Math.max(8, y - ht / 2), Math.max(8, this.vp.height - ht - 8));
        this.anchored.el.style.transform = `translate(${Math.round(Math.max(8, left))}px,${Math.round(top)}px)`;
      }
    }
    for (const f of this.floaters) {
      const h = this.scene.state.hexes[f.hex];
      if (!h) continue;
      const { x, y } = worldToScreen(this.cam, this.vp, hexToPixel(h, HEX_SIZE));
      f.el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    }
    this.unstackGhosts();
  }

  /** Lift ghost-hint bubbles that would overlap each other (lowest bubble keeps its place). */
  private unstackGhosts(): void {
    if (!this.scene) return;
    const placed: { l: number; r: number; t: number; b: number }[] = [];
    const ghosts = this.floaters
      .filter((f) => f.el.classList.contains('ghost-hint'))
      .map((f) => {
        const h = this.scene!.state.hexes[f.hex]!;
        const p = worldToScreen(this.cam, this.vp, hexToPixel(h, HEX_SIZE));
        const bubble = f.el.firstElementChild as HTMLElement | null;
        return { f, x: p.x, y: p.y, w: bubble?.offsetWidth ?? 0, ht: bubble?.offsetHeight ?? 0 };
      })
      .sort((a, b) => b.y - a.y);
    const GAP = 6;
    for (const g of ghosts) {
      let y = g.y;
      for (let guard = 0; guard < 20; guard++) {
        const box = { l: g.x - g.w / 2, r: g.x + g.w / 2, t: y - g.ht - 12, b: y - 12 };
        const hit = placed.find((p) => box.l < p.r && box.r > p.l && box.t < p.b && box.b > p.t);
        if (!hit) {
          placed.push(box);
          break;
        }
        y = hit.t - GAP + 12;
      }
      g.f.el.style.transform = `translate(${Math.round(g.x)}px,${Math.round(y)}px)`;
    }
  }

  /**
   * Every move of the turn at once: one camera framing over all routes, then each unit walks (or sails)
   * its own route on a shared layer, all stepping hex by hex together. Resolves when the last arrives
   * (or at once with reduced motion); `stopMarches()` cuts it short.
   */
  animateMarches(moves: readonly MarchMove[]): Promise<void> {
    this.stopMarches();
    const scene = this.scene;
    const list = moves.filter((m) => m.hexes.length > 1 && m.hexes.every((id) => scene?.state.hexes[id]));
    if (!scene || !list.length || this.effects.motion.matches) return Promise.resolve();
    // Frame all routes once (a hex of margin), close enough to tell the units apart.
    const all = list.flatMap((m) => m.hexes.map((id) => hexToPixel(scene.state.hexes[id]!, HEX_SIZE)));
    const xs = all.map((p) => p.x), ys = all.map((p) => p.y);
    const frame = fitCamera({ minX: Math.min(...xs) - HEX_SIZE * 1.5, maxX: Math.max(...xs) + HEX_SIZE * 1.5,
      minY: Math.min(...ys) - HEX_SIZE * 1.5, maxY: Math.max(...ys) + HEX_SIZE * 1.5 }, this.vp);
    this.flyTo({ ...frame, zoom: Math.min(MARCH_MAX_ZOOM, frame.zoom) }, 700);
    scene.marching = list.filter((m) => m.army).map((m) => ({ nationId: m.owner, hexes: [m.hexes[0]!, m.hexes.at(-1)!] }));
    this.requestRedraw();
    const layer = this.marchLayer;
    const dpr = this.dpr;
    layer.width = Math.round(this.vp.width * dpr);
    layer.height = Math.round(this.vp.height * dpr);
    layer.style.width = this.vp.width + 'px';
    layer.style.height = this.vp.height + 'px';
    layer.hidden = false;
    const ctx = layer.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const units = list.map((m) => {
      const color = m.anonymous ? '#77736b' : scene.state.nations[m.owner]?.color ?? '#893523';
      const look = m.anonymous ? undefined : unitLook(m.owner, scene.state.scenarioId, m.moverId ? scene.state.characters[m.moverId] : undefined);
      return { m, color, points: m.hexes.map((id) => hexToPixel(scene.state.hexes[id]!, HEX_SIZE)),
        frames: marchFrames(scene.state, color, m.army, m.owner, look), arrived: false };
    });
    const longest = Math.max(...units.map((u) => u.points.length - 1));
    const start = performance.now() + 700;
    return new Promise((resolve) => {
      this.marchesDone = () => {
        cancelAnimationFrame(this.marchesFrame);
        layer.hidden = true;
        if (scene.marching) { scene.marching = null; this.requestRedraw(); }
        this.marchesDone = null;
        resolve();
      };
      // Never leave the playback waiting: a stalled or failing frame loop still ends on time.
      const safety = window.setTimeout(() => this.stopMarches(), 700 + (longest + 2) * REPLAY_HEX_MS);
      const finish = this.marchesDone;
      this.marchesDone = () => { clearTimeout(safety); finish(); };
      const tick = (now: number): void => {
        try { frameAt(now); } catch (error) { console.error(error); this.stopMarches(); }
      };
      const frameAt = (now: number): void => {
        if (this.effects.motion.matches) return this.stopMarches();
        const step = Math.max(0, now - start) / REPLAY_HEX_MS;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, this.vp.width, this.vp.height);
        const size = Math.min(96, Math.max(30, this.cam.zoom * 1.6));
        for (const u of units) {
          const end = u.points.length - 1;
          const t = Math.min(end, step);
          const i = Math.min(end - 1, Math.floor(t));
          const a = u.points[i]!, b = u.points[i + 1]!;
          const { x, y } = worldToScreen(this.cam, this.vp, routePoint(u.points, t));
          if (!u.arrived && step >= end) { this.effects.burst(u.points[end]!, 'gold'); u.arrived = true; }
          const water = isWater(scene.state.hexes[u.m.hexes[i + (t - i < .5 ? 0 : 1)]!]!.terrain);
          ctx.save();
          ctx.translate(Math.round(x), Math.round(y - size * .3));
          ctx.scale(size / 96 * (b.x < a.x ? -1 : 1), size / 96);
          if (water) drawSprite(ctx, shipSprite(u.color, !!u.m.warship, u.m.army, Math.floor(now / 170) % 4), 0, 29, 58);
          else ctx.drawImage(u.frames[u.arrived || step === 0 ? walkFrames.length : walkIndex(t)]!, -48, -48);
          ctx.restore();
        }
        if (step > longest + .55) return this.stopMarches();
        this.marchesFrame = requestAnimationFrame(tick);
      };
      this.marchesFrame = requestAnimationFrame(tick);
    });
  }

  stopMarches(): void {
    this.marchesDone?.();
  }

  /** The camera as it stands (to return to it later with `restoreCamera`). */
  saveCamera(): Camera {
    return { ...this.cam };
  }

  restoreCamera(cam: Camera, durationMs = 700): void {
    this.flyTo({ ...cam }, durationMs);
  }

  /** Centre the camera on a hex (optionally also setting zoom). */
  /** durationMs: a slower, cinematic glide (default: a quick hop). */
  centerOn(hex: HexId, zoom?: number, durationMs?: number): void {
    const h = this.scene?.state.hexes[hex];
    if (!h) return;
    const p = hexToPixel(h, HEX_SIZE);
    this.flyTo({ cx: p.x, cy: p.y, zoom: zoom ?? (this.flight ? this.flightZoom : this.cam.zoom) }, durationMs);
  }

  /** Centre on the viewer's capital (zooming in if far out) and select it. */
  centerOnCapital(): void {
    if (!this.scene) return;
    const cap = capitalOf(this.scene.state, this.scene.viewer);
    if (!cap) return;
    this.centerOn(cap.hex, Math.max(this.cam.zoom, 49));
    this.select(cap.hex);
    this.emitClick(cap.hex);
  }

  fitToMap(): void {
    this.flyTo(fitCamera(this.bounds, this.vp));
  }

  zoomBy(factor: number, at?: Point): void {
    const p = at ?? { x: this.vp.width / 2, y: this.vp.height / 2 };
    this.setCamera(zoomAt(this.cam, this.vp, p, factor, zoomLimits(this.bounds, this.vp)));
  }

  /** Where a hex's centre is on screen (client px) and its on-screen radius; null if unknown. */
  hexClientPoint(hex: HexId): { x: number; y: number; r: number; radius: number; rect: DOMRect } | null {
    const h = this.scene?.state.hexes[hex];
    if (!h) return null;
    // CSS pixels (see fitScreen.ts): ready for left/top of fixed elements under page zoom.
    const lr = layoutRect(this.canvas);
    const rect = new DOMRect(lr.left, lr.top, lr.width, lr.height);
    const p = worldToScreen(this.cam, this.vp, hexToPixel(h, HEX_SIZE));
    return { x: rect.left + p.x, y: rect.top + p.y, r: this.cam.zoom, radius: HEX_SIZE * this.cam.zoom, rect };
  }

  /** Find room for speech above the speaker, avoiding nameplates and stack counts. */
  speechPosition(at: {x:number;y:number;radius:number;rect:DOMRect}, width:number,height:number) {
    const {rect,radius} = at;
    const x=at.x-rect.left, y=at.y-rect.top;
    let best=Infinity, left=0, bottom=0;
    for (const shift of [.5,.2,.8]) {
      const l=Math.max(5,Math.min(rect.width-width-5,x-shift*width));
      for (let rise=0;rise<=154;rise+=7) {
        const b=Math.round(y-radius*.83-10-rise);
        if (b<height+6 && rise) break;
        const top=Math.max(6,b-height);
        let score=rise+Math.abs(shift-.5)*18;
        for (const box of this.labelBoxes) {
          const dx=Math.min(l+width,box.right+4)-Math.max(l,box.left-4);
          const dy=Math.min(top+height+10,box.bottom+3)-Math.max(top,box.top-3);
          if (dx>0 && dy>0) score+=dx*dy;
        }
        if (score<best) { best=score; left=l; bottom=top+height; }
        if (score===rise+Math.abs(shift-.5)*18) break;
      }
    }
    return {left:rect.left+left,bottom:rect.top+bottom,tail:Math.max(8,Math.min(width-24,x-left-6))};
  }

  getCamera(): Camera {
    return { ...this.cam };
  }

  /**
   * Pick-hex mode for order entry: the next map click resolves with that hex;
   * Escape (or another pickHex/cancelPick call) resolves with null.
   */
  pickHex(prompt = 'Click a hex (Esc to cancel)'): Promise<HexId | null> {
    this.cancelPick();
    this.root.classList.add('picking');
    this.pickBanner.textContent = prompt;
    return new Promise((resolve) => {
      this.pickResolve = resolve;
    });
  }

  isMovingUnit(): boolean { return !!this.moveDrag; }

  isPicking(): boolean {
    return this.pickResolve !== null || !!this.moveDrag;
  }

  cancelPick(): void {
    this.endMoveDrag();
    this.finishPick(null);
  }

  /** Schedule a redraw on the next animation frame (coalesced). */
  requestRedraw(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  destroy(): void {
    this.endMoveDrag();
    clearTimeout(this.terrainTimer);
    this.effects.destroy();
    cancelAnimationFrame(this.flight);
    for (const img of this.images.values()) img.onload = null;
    this.images.clear();
    cancelAnimationFrame(this.marchFrame);
    this.stopMarches();
    for (const c of this.cleanups) c();
    if (this.frame) cancelAnimationFrame(this.frame);
    if (this.keyLoop) cancelAnimationFrame(this.keyLoop);
    this.root.replaceChildren();
  }

  // ---------------------------------------------------------------- internals

  private finishPick(hex: HexId | null): void {
    const r = this.pickResolve;
    this.pickResolve = null;
    this.root.classList.remove('picking');
    if (r) r(hex);
  }

  private emitClick(hex: HexId): void {
    for (const cb of this.clickCbs) cb(hex);
  }

  private flyTo(destination: Camera, durationMs?: number): void {
    const from = this.cam;
    const to = clampCamera(destination, this.vp, this.bounds, zoomLimits(this.bounds, this.vp));
    const distance = Math.hypot(to.cx - from.cx, to.cy - from.cy) * from.zoom;
    if (!this.fitted || this.effects.motion.matches || (distance < 1 && from.zoom === to.zoom)) {
      this.setCamera(to);
      return;
    }
    cancelAnimationFrame(this.flight);
    const start = performance.now();
    this.flightZoom = to.zoom;
    const duration = durationMs ?? Math.min(350, 190 + distance * .25);
    const step = (now: number) => {
      this.flight = 0;
      const t = Math.max(0, Math.min(1, (now - start) / duration));
      const u = t * t * (3 - 2 * t);
      this.setCamera({
        cx: from.cx + (to.cx - from.cx) * u,
        cy: from.cy + (to.cy - from.cy) * u,
        zoom: from.zoom * (to.zoom / from.zoom) ** u,
      });
      if (t < 1) this.flight = requestAnimationFrame(step);
    };
    this.flight = requestAnimationFrame(step);
  }

  private setCamera(c: Camera): void {
    cancelAnimationFrame(this.flight);
    this.flight = 0;
    this.cam = clampCamera(c, this.vp, this.bounds, zoomLimits(this.bounds, this.vp));
    // Keep hover/tooltip in sync with what is now under a resting pointer.
    if (this.pointer && this.moveDrag) this.previewMove(this.pointer);
    if (this.pointer && !this.drag?.moved) this.setHover(this.hexAt(this.pointer), this.pointer);
    this.requestRedraw();
  }

  private rebuildMinimap(): void {
    if (!this.scene || !this.miniT) return;
    this.miniImage = buildMinimapImage(this.scene, this.miniT, MINIMAP_W, MINIMAP_H, this.dpr);
    this.requestRedraw();
  }

  private resize(): void {
    // Layout size in CSS pixels; the backing store follows the screen pixels (page zoom included).
    const w = Math.max(1, Math.round(this.root.clientWidth));
    const h = Math.max(1, Math.round(this.root.clientHeight));
    const dpr = (window.devicePixelRatio || 1) * cssZoom();
    const dprChanged = dpr !== this.dpr;
    this.vp = { width: w, height: h };
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.mini.width = Math.round(MINIMAP_W * dpr);
    this.mini.height = Math.round(MINIMAP_H * dpr);
    if (dprChanged) this.rebuildMinimap();
    if (this.scene && !this.fitted && w > 1) {
      this.fitted = true;
      this.fitToMap();
    } else {
      // Opening the command bar resizes the map mid-flight. Keep its destination.
      if (this.flight) this.requestRedraw();
      else this.setCamera(this.cam);
    }
  }

  private draw(): void {
    if (!this.scene) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      return;
    }
    const preview = this.moveDrag?.preview;
    this.scene.trails = this.effects.orders.trails;
    const scene = preview ? { ...this.scene, liveRoute: true, liveArmy: !!preview.army, highlightPath: preview.path ?? [], marchCosts: preview.costs ?? [], forcedFrom: preview.forcedFrom } : this.scene;
    clearTimeout(this.terrainTimer);
    const tick = this.cam.zoom >= 34 && !this.effects.motion.matches ? 1 + Math.floor(performance.now() / 250) : 0;
    const { token, terrain, banners, countBounds, plates, marquees, shines, animated } = renderMap(this.ctx, scene, this.cam, this.vp, this.dpr, tick, tick ? figureBeat(performance.now()) : 0);
    if (animated) this.terrainTimer = window.setTimeout(() => this.requestRedraw(), Math.max(16, Math.min(tick * 250, figureBeat(performance.now()) * 110) - performance.now()));
    this.banners = banners;
    this.labelBoxes = [...plates,...countBounds];
    this.effects.update(this.cam, this.vp, terrain, scene.state, scene.layers, countBounds, marquees, scene.layers.fog ? scene.visible : null, plates, shines, scene.selected && scene.state.hexes[scene.selected] ? hexToPixel(scene.state.hexes[scene.selected]!, HEX_SIZE) : null);
    // Animate only a transparent copy of the focused sprite, never the whole map.
    this.pulse.hidden = !token;
    if (token) {
      const { sprite, point, size } = token;
      const scale = size / sprite.r;
      this.pulse.width = sprite.canvas.width;
      this.pulse.height = sprite.canvas.height;
      this.pulse.getContext('2d')!.drawImage(sprite.canvas, 0, 0);
      this.pulse.style.width = sprite.canvas.width * scale + 'px';
      this.pulse.style.height = sprite.canvas.height * scale + 'px';
      this.pulse.style.transform = `translate(${point.x - sprite.ox * scale}px, ${point.y - sprite.oy * scale}px)`;
    }
    this.placeFloaters();
    if (this.miniT) drawMinimap(this.miniCtx, this.miniImage, this.miniT, this.cam, this.vp, MINIMAP_W, MINIMAP_H, this.dpr);
  }

  private localPoint(e: MouseEvent, target: HTMLElement): Point {
    const r = layoutRect(target), p = layoutPoint(e);
    return { x: p.x - r.left, y: p.y - r.top };
  }

  private hexAt(p: Point): HexId | null {
    if (!this.scene) return null;
    const { width, height } = this.scene.state.scenario;
    return pickHex(this.cam, this.vp, p, width, height);
  }

  private setHover(hex: HexId | null, p?: Point): void {
    if (!this.scene) return;
    if (this.scene.hover !== hex) {
      this.scene.hover = hex;
      for (const cb of this.hoverCbs) cb(hex);
      this.requestRedraw();
    }
    this.updateTooltip(hex, p);
  }

  private updateTooltip(hex: HexId | null, p?: Point): void {
    const s = this.scene;
    const h = hex && s ? s.state.hexes[hex] : undefined;
    if (!s || !h || !p || this.drag?.moved) {
      this.tooltip.style.display = 'none';
      return;
    }
    const pc = knownPcAt(s, h);
    const st = s.state;
    this.tooltip.replaceChildren();
    const shield = (nationId: NationId, title: string): HTMLElement => {
      const n = st.nations[nationId];
      const sh = el('span', 'tt-shield');
      sh.append(nationBadge(n?.color ?? '#8a7650', nationId, st.scenarioId));
      sh.title = title;
      return sh;
    };
    const chip = (name: IconName, text: string, title: string): HTMLElement => {
      const c = el('span', 'tt-chip');
      c.title = title;
      c.append(icon(name), el('span', 'tt-chip-num'));
      c.lastElementChild!.textContent = text;
      return c;
    };
    const title = el('div', 'tt-title');
    title.append(icon(TERRAIN_ICONS[h.terrain], 'tt-terrain'), el('b', 'hex-num'), el('span', 'tt-terrain-name'));
    title.children[1]!.textContent = hexLabel(h.id);
    title.children[2]!.textContent = TERRAIN_LABELS[h.terrain];
    this.tooltip.append(title);
    // Named places drawn on the map (visual only): landmarks, special peaks, dragon sightings.
    const sighting = dragonSightings(st).has(h.id);
    const landmark = landmarksFor(st.scenarioId).get(h.id);
    const places = [sighting && landmark?.kind === 'heathDragon' ? 'Withered Heath' : landmark?.name, PEAK_NAMES[terrainStyle(st.scenarioId, h)],
      sighting ? 'A dragon was seen here' : undefined].filter((x): x is string => !!x);
    for (const name of places) {
      const line = el('div', 'tt-landmark');
      line.textContent = name;
      this.tooltip.append(line);
    }
    for (const m of hexMarks(st, this.scene!.viewer)[h.id] ?? []) {
      const line = el('div', 'tt-landmark');
      line.textContent = m.text;
      this.tooltip.append(line);
    }
    if (pc) {
      const line = el('div', 'tt-pc');
      if (pc.ownerKnown && pc.nationId) line.append(shield(pc.nationId, nationName(st, pc.nationId)));
      else line.append(el('span', 'tt-shield unknown'));
      if (!(pc.ownerKnown && pc.nationId)) line.lastElementChild!.textContent = '?';
      const name = el('div', 'tt-pc-name');
      name.append(el('b', ''), el('span', 'tt-owner'));
      name.firstElementChild!.textContent = pc.name + (pc.capital ? ' \u2605' : '');
      name.lastElementChild!.textContent = pc.ownerKnown ? (pc.nationId ? nationName(st, pc.nationId) : 'Independent') : 'Unknown owner';
      line.append(name);
      const chips = el('div', 'tt-chips');
      const sizes = PC_SIZES;
      chips.append(chip(PC_SIZE_ICONS[pc.size], String(sizes.indexOf(pc.size) + 1), `${pc.size.replace('_', ' ')} (level ${sizes.indexOf(pc.size) + 1} of 5)`));
      const forts = FORTIFICATIONS;
      const fi = FORT_ICONS[pc.fortification];
      if (fi) chips.append(chip(fi, String(forts.indexOf(pc.fortification)), `${pc.fortification} (level ${forts.indexOf(pc.fortification)} of 5)`));
      if (pc.docks) chips.append(chip('anchor', pc.docks === 'port' ? '2' : '1', pc.docks));
      if (!pc.live) chips.append(chip('hourglass', '', 'Last known'));
      this.tooltip.append(line, chips);
    }
    // Shields of the nations with armies seen here.
    const armies = (s.armiesByHex[h.id] ?? []).filter((a) => isArmyVisible(a, s.viewer, s.visible));
    if (armies.length) {
      const row = el('div', 'tt-armies');
      row.append(icon('army', 'tt-army-glyph'));
      const by = new Map<NationId, number>();
      for (const a of armies) by.set(a.nationId, (by.get(a.nationId) ?? 0) + 1);
      for (const [id, count] of by) {
        const sh = shield(id, `${nationName(st, id)}: ${count} arm${count > 1 ? 'ies' : 'y'}`);
        if (count > 1) { const n = el('span', 'tt-count'); n.textContent = '\u00d7' + count; sh.append(n); }
        row.append(sh);
      }
      this.tooltip.append(row);
    }
    // Allied plans for this hex (the faint seals on the map).
    const plans = s.allyMarks?.[h.id] ?? [];
    if (plans.length) {
      const sec = el('div', 'tt-plans');
      for (const m of plans.slice(0, 4)) {
        const c = m.characterId ? st.characters[m.characterId] : undefined;
        const rank = m.mover === 'army' ? null : m.letter === 'S' ? 'agent' : m.letter === 'E' ? 'emissary' : m.letter === 'W' ? 'mage'
          : c ? (['command', 'agent', 'emissary', 'mage'] as const).reduce((b, k) => (c.ranks[k] > c.ranks[b] ? k : b), 'command') : null;
        const seal = el('span', 'ally-seal' + (m.arrives === false ? ' short' : ''));
        seal.style.background = m.letter === 'H' ? '#2f7d32' : m.color;
        seal.append(rank ? rankSymbol(rank, 'ally-rank') : icon('army'));
        const line = el('div', 'tt-plan');
        const text = el('span', '');
        text.textContent = m.text;
        line.append(seal, text);
        sec.append(line);
      }
      if (plans.length > 4) { const more = el('div', 'tt-more'); more.textContent = `+${plans.length - 4} more (click the hex)`; sec.append(more); }
      this.tooltip.append(sec);
    }
    if (!s.visible[h.id]) {
      const fog = el('div', 'tt-fog');
      fog.append(icon('eye'), document.createTextNode(' Not observed'));
      this.tooltip.append(fog);
    }
    this.tooltip.style.display = 'block';
    const tw = this.tooltip.offsetWidth;
    const th = this.tooltip.offsetHeight;
    let x = p.x + 16;
    let y = p.y + 16;
    if (x + tw > this.vp.width - 4) x = p.x - tw - 12;
    if (y + th > this.vp.height - 4) y = p.y - th - 12;
    this.tooltip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  private moveCameraToMinimap(p: Point): void {
    if (!this.miniT) return;
    const w = minimapToWorld(this.miniT, p);
    this.setCamera({ ...this.cam, cx: w.x, cy: w.y });
  }

  private listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement | Window,
    type: K,
    fn: (e: HTMLElementEventMap[K]) => void,
    opts?: AddEventListenerOptions,
  ): void {
    const f = fn as EventListener;
    target.addEventListener(type, f, opts);
    this.cleanups.push(() => target.removeEventListener(type, f, opts));
  }

  private previewMove(p: Point): void {
    const drag = this.moveDrag;
    if (!drag) return;
    const inside = p.x >= 0 && p.y >= 0 && p.x < this.vp.width && p.y < this.vp.height;
    const moved = !drag.start || Math.hypot(p.x - drag.start.x, p.y - drag.start.y) >= DRAG_THRESHOLD;
    const to = !moved ? drag.from : inside ? this.hexAt(p) : null;
    if (to === drag.to) return;
    drag.to = to;
    drag.preview = to ? this.destinationPreview?.(drag.from, to, drag.banner) : null;
    this.pickBanner.textContent = drag.preview?.message ?? 'Release to cancel';
    this.root.classList.toggle('valid-drop', !!drag.preview?.commit);
    this.requestRedraw();
  }

  private endMoveDrag(drop = false): void {
    const drag = this.moveDrag;
    if (!drag) return;
    this.moveDrag = null;
    this.root.classList.remove('picking', 'moving-unit', 'valid-drop');
    if (this.canvas.hasPointerCapture(drag.id)) this.canvas.releasePointerCapture(drag.id);
    this.requestRedraw();
    if (drop) drag.preview?.commit?.();
  }

  private bindEvents(): void {
    const cv = this.canvas;
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.root);
    this.cleanups.push(() => ro.disconnect());
    this.listen(window, 'resize', () => this.resize());

    this.listen(cv, 'contextmenu', e => e.preventDefault());
    this.listen(cv, 'pointerdown', (e) => {
      if (this.drag || this.moveDrag) return;
      if (e.button === 2) {
        this.ctxPress = this.pickResolve ? null : { x: e.clientX, y: e.clientY };
        if (this.pickResolve || !this.scene?.layers.units || this.scene.layers.owners) return;
        const p = this.localPoint(e, cv);
        const banner = this.banners.find(b => p.x >= b.left && p.x < b.left + b.width && p.y >= b.top && p.y < b.top + b.height);
        const pressed = this.hexAt(p);
        if (!pressed || !this.destinationPreview) return;
        const source = banner?.own ? banner.hex : pressed;
        const onUnit = !banner || banner.own ? this.destinationPreview(source, source, !!banner) : null;
        // A press on terrain previews a destination for the selected mover immediately.
        const from = onUnit ? source : this.scene.focusedCharacter && this.scene.selected;
        if (!from || (!onUnit && !this.destinationPreview(from, from, false))) return;
        e.preventDefault();
        cancelAnimationFrame(this.flight);
        this.flight = 0;
        cv.focus({ preventScroll: true });
        cv.setPointerCapture(e.pointerId);
        this.ctxPress = null;
        this.moveDrag = { id: e.pointerId, from, start: onUnit ? p : null, press: p, banner: !!banner?.own };
        this.root.classList.add('picking', 'moving-unit');
        this.previewMove(p);
        return;
      }
      cancelAnimationFrame(this.flight);
      this.flight = 0;
      if (e.button !== 0) return;
      cv.focus({ preventScroll: true });
      cv.setPointerCapture(e.pointerId);
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    });
    this.listen(cv, 'pointermove', (e) => {
      const p = this.localPoint(e, cv);
      this.pointer = p;
      if (this.moveDrag?.id === e.pointerId) {
        this.setHover(this.hexAt(p), p);
        this.previewMove(p);
        return;
      }
      const d = this.drag;
      if (d && d.id === e.pointerId) {
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        if (!d.moved) {
          d.moved = true;
          this.root.classList.add('dragging');
          this.tooltip.style.display = 'none';
        }
        d.x = e.clientX;
        d.y = e.clientY;
        // Screen pixels to CSS pixels, so the map follows the pointer under page zoom.
        const z = cssZoom();
        this.setCamera(panBy(this.cam, dx / z, dy / z));
        return;
      }
      this.setHover(this.hexAt(p), p);
    });
    const endDrag = (e: PointerEvent, click: boolean): void => {
      if (this.moveDrag?.id === e.pointerId) {
        const drop = click && e.button === 2 && document.elementFromPoint(e.clientX, e.clientY) === cv;
        const at = this.localPoint(e, cv);
        if (drop) this.previewMove(at);
        // A quick right-click on open ground: offer the move and the hex's other actions instead of moving at once.
        const md = this.moveDrag;
        if (drop && !md.start && md.press && Math.hypot(at.x - md.press.x, at.y - md.press.y) < DRAG_THRESHOLD && this.contextCbs.size) {
          const hex = this.hexAt(at);
          const move = md.preview?.commit ? md.preview : undefined;
          this.endMoveDrag(false);
          if (hex) for (const cb of this.contextCbs) cb(hex, move);
          return;
        }
        this.endMoveDrag(drop);
        return;
      }
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      this.drag = null;
      this.root.classList.remove('dragging');
      if (cv.hasPointerCapture(e.pointerId)) cv.releasePointerCapture(e.pointerId);
      if (!click || d.moved) return;
      const hex = this.hexAt(this.localPoint(e, cv));
      if (!hex) return;
      if (this.pickResolve) {
        this.finishPick(hex);
        return;
      }
      this.select(hex);
      this.emitClick(hex);
    };
    this.listen(cv, 'pointerup', (e) => endDrag(e, true));
    this.listen(cv, 'pointerup', (e) => {
      const press = this.ctxPress;
      this.ctxPress = null;
      if (e.button !== 2 || !press || this.moveDrag || Math.hypot(e.clientX - press.x, e.clientY - press.y) > DRAG_THRESHOLD) return;
      const hex = this.hexAt(this.localPoint(e, cv));
      if (hex) for (const cb of this.contextCbs) cb(hex);
    });
    this.listen(cv, 'lostpointercapture', e => { if (this.moveDrag?.id === e.pointerId) this.endMoveDrag(); });
    this.listen(cv, 'pointercancel', (e) => endDrag(e, false));
    this.listen(cv, 'pointerleave', () => {
      this.pointer = null;
      if (!this.drag) this.setHover(null);
    });
    this.listen(
      cv,
      'wheel',
      (e) => {
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.vp.height : 1;
        const factor = Math.exp(-e.deltaY * unit * 0.0015);
        this.pointer = this.localPoint(e, cv);
        this.zoomBy(factor, this.pointer);
      },
      { passive: false },
    );

    // Minimap: click/drag to move the camera.
    this.listen(this.mini, 'pointerdown', (e) => {
      if (e.button !== 0) return;
      this.miniDrag = true;
      this.mini.setPointerCapture(e.pointerId);
      this.moveCameraToMinimap(this.localPoint(e, this.mini));
    });
    this.listen(this.mini, 'pointermove', (e) => {
      if (this.miniDrag) this.moveCameraToMinimap(this.localPoint(e, this.mini));
    });
    const endMini = (e: PointerEvent): void => {
      this.miniDrag = false;
      if (this.mini.hasPointerCapture(e.pointerId)) this.mini.releasePointerCapture(e.pointerId);
    };
    this.listen(this.mini, 'pointerup', endMini);
    this.listen(this.mini, 'pointercancel', endMini);
    this.listen(this.mini, 'wheel', (e) => e.preventDefault(), { passive: false });

    // Keyboard (ignored while typing in form fields).
    this.listen(window, 'keydown', (e) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === 'Escape' && this.isPicking()) {
        this.cancelPick();
        e.preventDefault();
        return;
      }
      if (PAN_KEYS[k]) {
        e.preventDefault();
        this.keys.add(k);
        this.startKeyLoop();
        return;
      }
      if (k === '+' || k === '=') this.zoomBy(1.25);
      else if (k === '-' || k === '_') this.zoomBy(0.8);
      else if (k === 'c' || k === 'Home') this.centerOnCapital();
      else if (k === 'f') this.fitToMap();
      else return;
      e.preventDefault();
    });
    this.listen(window, 'keyup', (e) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      this.keys.delete(k);
    });
    this.listen(window, 'blur', () => { this.keys.clear(); this.endMoveDrag(); });
  }

  private startKeyLoop(): void {
    if (this.keyLoop) return;
    this.lastKeyTime = performance.now();
    const step = (t: number): void => {
      const dt = Math.min(0.05, (t - this.lastKeyTime) / 1000);
      this.lastKeyTime = t;
      let dx = 0;
      let dy = 0;
      for (const k of this.keys) {
        const d = PAN_KEYS[k];
        if (d) {
          dx += d[0];
          dy += d[1];
        }
      }
      if (this.keys.size === 0) {
        this.keyLoop = 0;
        return;
      }
      // Moving the view right = content moves left.
      this.setCamera(panBy(this.cam, -dx * PAN_SPEED * dt, -dy * PAN_SPEED * dt));
      this.keyLoop = requestAnimationFrame(step);
    };
    this.keyLoop = requestAnimationFrame(step);
  }
}

const PAN_KEYS: Record<string, [number, number] | undefined> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  a: [-1, 0],
  d: [1, 0],
  w: [0, -1],
  s: [0, 1],
};

function isTyping(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  if (t instanceof HTMLInputElement) return t.type !== 'checkbox' && t.type !== 'radio';
  return t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}

function button(name: IconName, title: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', 'map-btn');
  b.type = 'button';
  b.append(icon(name));
  b.title = title;
  b.setAttribute('aria-label', title);
  b.addEventListener('click', onClick);
  return b;
}

/** One unit's route for `MapView.animateMarches`. */
export interface MarchMove {
  hexes: HexId[];
  army: boolean;
  owner: string;
  moverId?: string | undefined;
  warship?: boolean | undefined;
  /** Grey, faceless standard: a foreign army whose nation we do not know. */
  anonymous?: boolean | undefined;
}

/** Closest the camera zooms in to frame the turn's marches (px per hex radius). */
const MARCH_MAX_ZOOM = 56;

/** Walk frames (and the resting pose last) of a marching unit on its gold-ringed footing, 96×96 each. */
function marchFrames(state: GameState, color: string, army: boolean, nation: string, look: ReturnType<typeof unitLook> | undefined): HTMLCanvasElement[] {
  return ([...walkFrames, 'rest'] as const).map((pose, i) => {
    const mover = army ? armySprite(color, armySide(state, nation), look, pose) : mountedSprite(color, look ?? 'ranger', i % walkFrames.length);
    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = 96;
    const foot = sprite.getContext('2d')!;
    foot.imageSmoothingEnabled = false;
    foot.fillStyle = '#211507cb';
    foot.strokeStyle = '#ffdb72';
    foot.lineWidth = 2;
    foot.beginPath();
    foot.ellipse(48, 77, 20, 7, 0, 0, 2 * Math.PI);
    foot.fill();
    foot.stroke();
    drawSprite(foot, mover, 48, 77, 47);
    return sprite;
  });
}
