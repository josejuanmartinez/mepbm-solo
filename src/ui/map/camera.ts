/**
 * Pure camera math for the hex map (no DOM).
 *
 * World space: hexToPixel with HEX_SIZE (outer radius) = 1 world unit.
 * Screen space: CSS pixels relative to the canvas' top-left corner.
 * Camera: (cx, cy) = world point at the viewport centre, zoom = CSS px per world unit
 * (so a hex's outer radius on screen is `zoom` px).
 */
import { hexToPixel, type Point } from '../../engine/hex';

export const HEX_SIZE = 1;
const SQRT3 = Math.sqrt(3);

export interface Camera {
  cx: number;
  cy: number;
  zoom: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ZoomLimits {
  min: number;
  max: number;
}

/** Absolute maximum zoom (px per hex radius). */
export const MAX_ZOOM = 140;

/** World-space bounding box of a width x height pointy-top odd-r map. */
export function mapBounds(width: number, height: number): Bounds {
  const lastRowY = hexToPixel({ col: 0, row: Math.max(0, height - 1) }, HEX_SIZE).y;
  const oddShift = height > 1 ? 0.5 : 0;
  return {
    minX: (-SQRT3 / 2) * HEX_SIZE,
    minY: -HEX_SIZE,
    maxX: SQRT3 * HEX_SIZE * (Math.max(0, width - 1) + oddShift) + (SQRT3 / 2) * HEX_SIZE,
    maxY: lastRowY + HEX_SIZE,
  };
}

export function worldToScreen(cam: Camera, vp: Viewport, p: Point): Point {
  return { x: (p.x - cam.cx) * cam.zoom + vp.width / 2, y: (p.y - cam.cy) * cam.zoom + vp.height / 2 };
}

export function screenToWorld(cam: Camera, vp: Viewport, p: Point): Point {
  return { x: (p.x - vp.width / 2) / cam.zoom + cam.cx, y: (p.y - vp.height / 2) / cam.zoom + cam.cy };
}

/** Zoom that fits the whole bounds into the viewport with `padding` px on each side. */
export function fitZoom(b: Bounds, vp: Viewport, padding = 16): number {
  const w = Math.max(1, vp.width - 2 * padding);
  const h = Math.max(1, vp.height - 2 * padding);
  return Math.max(1e-3, Math.min(w / (b.maxX - b.minX), h / (b.maxY - b.minY)));
}

/** Camera showing the whole map, centred. */
export function fitCamera(b: Bounds, vp: Viewport, padding = 16): Camera {
  return { cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, zoom: fitZoom(b, vp, padding) };
}

/** Zoom range: can zoom out a little beyond fit-to-map, in up to MAX_ZOOM. */
export function zoomLimits(b: Bounds, vp: Viewport): ZoomLimits {
  const min = fitZoom(b, vp) * 0.75;
  return { min, max: Math.max(min, MAX_ZOOM) };
}

function clampAxis(c: number, lo: number, hi: number, half: number, margin: number): number {
  const span = hi - lo + 2 * margin;
  if (span <= 2 * half) return (lo + hi) / 2;
  return Math.min(Math.max(c, lo - margin + half), hi + margin - half);
}

/**
 * Keep the camera over the map: zoom within limits; along each axis the view may
 * go at most `marginPx` screen px beyond the map edge; if the map is smaller than the
 * view along an axis it is centred.
 */
export function clampCamera(cam: Camera, vp: Viewport, b: Bounds, limits: ZoomLimits, marginPx = 60): Camera {
  const zoom = Math.min(Math.max(cam.zoom, limits.min), limits.max);
  const m = marginPx / zoom;
  return {
    zoom,
    cx: clampAxis(cam.cx, b.minX, b.maxX, vp.width / 2 / zoom, m),
    cy: clampAxis(cam.cy, b.minY, b.maxY, vp.height / 2 / zoom, m),
  };
}

/** Zoom by `factor` keeping the world point under `screen` fixed (unclamped). */
export function zoomAt(cam: Camera, vp: Viewport, screen: Point, factor: number, limits: ZoomLimits): Camera {
  const w = screenToWorld(cam, vp, screen);
  const zoom = Math.min(Math.max(cam.zoom * factor, limits.min), limits.max);
  return {
    zoom,
    cx: w.x - (screen.x - vp.width / 2) / zoom,
    cy: w.y - (screen.y - vp.height / 2) / zoom,
  };
}

/** Pan by a screen-space delta (dragging the map by dx,dy moves content with the pointer). */
export function panBy(cam: Camera, dxPx: number, dyPx: number): Camera {
  return { ...cam, cx: cam.cx - dxPx / cam.zoom, cy: cam.cy - dyPx / cam.zoom };
}

/** Camera centred on a world point, keeping zoom. */
export function centerOnPoint(cam: Camera, p: Point): Camera {
  return { ...cam, cx: p.x, cy: p.y };
}

export interface HexRange {
  colMin: number;
  colMax: number;
  rowMin: number;
  rowMax: number;
}

/**
 * Inclusive col/row range of hexes that may intersect the viewport, clipped to the
 * map. Includes a one-hex margin so edge features of neighbours are drawn. Empty
 * ranges have colMin > colMax or rowMin > rowMax.
 */
export function visibleHexRange(cam: Camera, vp: Viewport, mapWidth: number, mapHeight: number): HexRange {
  const tl = screenToWorld(cam, vp, { x: 0, y: 0 });
  const br = screenToWorld(cam, vp, { x: vp.width, y: vp.height });
  const colW = SQRT3 * HEX_SIZE;
  const colMin = Math.floor(tl.x / colW - 1) - 1;
  const colMax = Math.ceil(br.x / colW + 1) + 1;
  const rowMin = Math.floor((tl.y - HEX_SIZE) / (1.5 * HEX_SIZE)) - 1;
  const rowMax = Math.ceil((br.y + HEX_SIZE) / (1.5 * HEX_SIZE)) + 1;
  return {
    colMin: Math.max(0, colMin),
    colMax: Math.min(mapWidth - 1, colMax),
    rowMin: Math.max(0, rowMin),
    rowMax: Math.min(mapHeight - 1, rowMax),
  };
}
