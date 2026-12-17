/**
 * MapView: interactive Canvas 2D hex map (pan/zoom/select/hover/minimap/fog).
 * Redraws on demand only (requestAnimationFrame, coalesced). Reusable by later
 * UI features (order entry uses `pickHex()`).
 */
import { hexLabel, hexToPixel, type Point } from '../../engine/hex';
import { armiesByHex, capitalOf, charactersByHex, visibleHexes, type HexSet } from '../../engine/state';
import type { GameState, HexId, NationId } from '../../engine/types';
import {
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
import { pickHex } from './picking';
import { DEFAULT_LAYERS, knownPcAt, renderMap, type LayerFlags, type Scene } from './renderer';
import { icon, type IconName } from '../icons';
import { MAP_FONTS, TERRAIN_LABELS } from './theme';

export type HexCallback = (hex: HexId) => void;

const MINIMAP_W = 200;
const MINIMAP_H = 156; // pointy-top 44x39 map is ~1.33:1
const PAN_SPEED = 700; // CSS px per second for keyboard panning
const DRAG_THRESHOLD = 4;

export class MapView {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly mini: HTMLCanvasElement;
  private readonly miniCtx: CanvasRenderingContext2D;
  private readonly tooltip: HTMLDivElement;
  private readonly pickBanner: HTMLDivElement;

  private scene: Scene | null = null;
  private cam: Camera = { cx: 0, cy: 0, zoom: 10 };
  private vp: Viewport = { width: 1, height: 1 };
  private dpr = 1;
  private bounds: Bounds = { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  private miniT: MinimapTransform | null = null;
  private miniImage: HTMLCanvasElement | null = null;
  private fitted = false;
  private frame = 0;

  private readonly clickCbs = new Set<HexCallback>();
  private readonly hoverCbs = new Set<(hex: HexId | null) => void>();
  private pickResolve: ((hex: HexId | null) => void) | null = null;

  private drag: { id: number; x: number; y: number; moved: boolean } | null = null;
  private miniDrag = false;
  /** Last pointer position over the map canvas (null when outside). */
  private pointer: Point | null = null;
  private readonly keys = new Set<string>();
  private keyLoop = 0;
  private lastKeyTime = 0;
  private readonly cleanups: (() => void)[] = [];

  constructor(container: HTMLElement) {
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
      button('minus', 'Zoom out (−)', () => this.zoomBy(1 / 1.4)),
      button('fit', 'Fit map (F)', () => this.fitToMap()),
      button('crown', 'Centre on capital (C)', () => this.centerOnCapital()),
    );
    container.append(this.canvas, this.mini, this.tooltip, this.pickBanner, controls);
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
  setState(state: GameState, viewer: NationId = state.playerNationId): void {
    const prev = this.scene;
    this.scene = {
      state,
      viewer,
      visible: visibleHexes(state, viewer),
      charsByHex: charactersByHex(state),
      armiesByHex: armiesByHex(state),
      layers: prev?.layers ?? { ...DEFAULT_LAYERS },
      hover: null,
      selected: prev && state.hexes[prev.selected ?? ''] ? prev.selected : null,
      highlight: prev?.highlight ?? {},
      highlightPath: prev?.highlightPath ?? [],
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

  /** Hexes visible to the current viewer. */
  getVisible(): HexSet {
    return this.scene?.visible ?? {};
  }

  /** Register a hex click listener (not called while in pick mode). Returns an unsubscribe function. */
  onHexClick(cb: HexCallback): () => void {
    this.clickCbs.add(cb);
    return () => this.clickCbs.delete(cb);
  }

  /** Register a hover listener (null = left the map). */
  onHexHover(cb: (hex: HexId | null) => void): () => void {
    this.hoverCbs.add(cb);
    return () => this.hoverCbs.delete(cb);
  }

  select(hex: HexId | null): void {
    if (!this.scene) return;
    this.scene.selected = hex;
    this.requestRedraw();
  }

  getSelected(): HexId | null {
    return this.scene?.selected ?? null;
  }

  /** Highlight a set of hexes (e.g. a movement path). Pass [] to clear. */
  setHighlight(hexes: HexId[]): void {
    if (!this.scene) return;
    const h: HexSet = {};
    for (const id of hexes) h[id] = true;
    this.scene.highlight = h;
    this.scene.highlightPath = [...hexes];
    this.requestRedraw();
  }

  getLayers(): LayerFlags {
    return { ...(this.scene?.layers ?? DEFAULT_LAYERS) };
  }

  setLayers(patch: Partial<LayerFlags>): void {
    if (!this.scene) return;
    const before = this.scene.layers;
    this.scene.layers = { ...before, ...patch };
    if (before.fog !== this.scene.layers.fog || before.pcs !== this.scene.layers.pcs) this.rebuildMinimap();
    this.requestRedraw();
  }

  /** Centre the camera on a hex (optionally also setting zoom). */
  centerOn(hex: HexId, zoom?: number): void {
    const h = this.scene?.state.hexes[hex];
    if (!h) return;
    const p = hexToPixel(h, HEX_SIZE);
    this.setCamera({ cx: p.x, cy: p.y, zoom: zoom ?? this.cam.zoom });
  }

  /** Centre on the viewer's capital (zooming in if far out) and select it. */
  centerOnCapital(): void {
    if (!this.scene) return;
    const cap = capitalOf(this.scene.state, this.scene.viewer);
    if (!cap) return;
    this.centerOn(cap.hex, Math.max(this.cam.zoom, 40));
    this.select(cap.hex);
    this.emitClick(cap.hex);
  }

  fitToMap(): void {
    this.setCamera(fitCamera(this.bounds, this.vp));
  }

  zoomBy(factor: number, at?: Point): void {
    const p = at ?? { x: this.vp.width / 2, y: this.vp.height / 2 };
    this.setCamera(zoomAt(this.cam, this.vp, p, factor, zoomLimits(this.bounds, this.vp)));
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

  isPicking(): boolean {
    return this.pickResolve !== null;
  }

  cancelPick(): void {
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

  private setCamera(c: Camera): void {
    this.cam = clampCamera(c, this.vp, this.bounds, zoomLimits(this.bounds, this.vp));
    // Keep hover/tooltip in sync with what is now under a resting pointer.
    if (this.pointer && !this.drag?.moved) this.setHover(this.hexAt(this.pointer), this.pointer);
    this.requestRedraw();
  }

  private rebuildMinimap(): void {
    if (!this.scene || !this.miniT) return;
    this.miniImage = buildMinimapImage(this.scene, this.miniT, MINIMAP_W, MINIMAP_H, this.dpr);
    this.requestRedraw();
  }

  private resize(): void {
    const rect = this.root.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = window.devicePixelRatio || 1;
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
      this.setCamera(this.cam);
    }
  }

  private draw(): void {
    if (!this.scene) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      return;
    }
    renderMap(this.ctx, this.scene, this.cam, this.vp, this.dpr);
    if (this.miniT) drawMinimap(this.miniCtx, this.miniImage, this.miniT, this.cam, this.vp, MINIMAP_W, MINIMAP_H, this.dpr);
  }

  private localPoint(e: MouseEvent, target: HTMLElement): Point {
    const r = target.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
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
    this.tooltip.replaceChildren();
    const title = el('div', 'tt-title');
    title.textContent = `${hexLabel(h.id)} · ${TERRAIN_LABELS[h.terrain]}`;
    this.tooltip.append(title);
    if (pc) {
      const line = el('div', 'tt-pc');
      line.textContent = pc.name;
      this.tooltip.append(line);
    }
    if (!s.visible[h.id]) {
      const fog = el('div', 'tt-fog');
      fog.textContent = 'Not observed';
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

  private bindEvents(): void {
    const cv = this.canvas;
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.root);
    this.cleanups.push(() => ro.disconnect());
    this.listen(window, 'resize', () => this.resize());

    this.listen(cv, 'pointerdown', (e) => {
      if (e.button !== 0) return;
      cv.focus({ preventScroll: true });
      cv.setPointerCapture(e.pointerId);
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    });
    this.listen(cv, 'pointermove', (e) => {
      const p = this.localPoint(e, cv);
      this.pointer = p;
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
        this.setCamera(panBy(this.cam, dx, dy));
        return;
      }
      this.setHover(this.hexAt(p), p);
    });
    const endDrag = (e: PointerEvent, click: boolean): void => {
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
      if (k === 'Escape' && this.pickResolve) {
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
    this.listen(window, 'blur', () => this.keys.clear());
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
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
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
