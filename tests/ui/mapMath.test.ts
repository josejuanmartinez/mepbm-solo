import { describe, expect, it } from 'vitest';
import { tileVariant } from '../../src/ui/map/sprites';
import { terrainArtFor, terrainStyle } from '../../src/ui/map/theme';
import { routePoint } from '../../src/ui/map/route';
import { hexId, hexToPixel } from '../../src/engine/hex';
import {
  clampCamera,
  fitCamera,
  HEX_SIZE,
  mapBounds,
  MAX_ZOOM,
  panBy,
  screenToWorld,
  visibleHexRange,
  worldToScreen,
  zoomAt,
  zoomLimits,
  type Camera,
  type Viewport,
} from '../../src/ui/map/camera';
import { minimapToWorld, minimapTransform, viewportRectOnMinimap, worldToMinimap } from '../../src/ui/map/minimapMath';
import { hexAtWorld, pickHex } from '../../src/ui/map/picking';

const W = 44;
const H = 39;
const vp: Viewport = { width: 1200, height: 800 };
const b = mapBounds(W, H);
const close = (a: number, e: number, d = 1e-9): void => expect(Math.abs(a - e)).toBeLessThan(d);

describe('camera', () => {
  it('map bounds contain every hex corner', () => {
    for (const [c, r] of [
      [0, 0],
      [W - 1, H - 1],
      [1, H - 1],
      [W - 1, 0],
    ] as [number, number][]) {
      const p = hexToPixel({ col: c, row: r }, HEX_SIZE);
      // pointy-top: half width sqrt(3)/2, half height 1
      expect(p.x - (Math.sqrt(3) / 2) * HEX_SIZE).toBeGreaterThanOrEqual(b.minX - 1e-9);
      expect(p.x + (Math.sqrt(3) / 2) * HEX_SIZE).toBeLessThanOrEqual(b.maxX + 1e-9);
      expect(p.y - HEX_SIZE).toBeGreaterThanOrEqual(b.minY - 1e-9);
      expect(p.y + HEX_SIZE).toBeLessThanOrEqual(b.maxY + 1e-9);
    }
  });

  it('worldToScreen and screenToWorld are inverses', () => {
    const cam: Camera = { cx: 12.3, cy: -4.5, zoom: 23.7 };
    const p = { x: 3.25, y: 17.5 };
    const s = worldToScreen(cam, vp, p);
    const back = screenToWorld(cam, vp, s);
    close(back.x, p.x);
    close(back.y, p.y);
    const centre = worldToScreen(cam, vp, { x: cam.cx, y: cam.cy });
    close(centre.x, vp.width / 2);
    close(centre.y, vp.height / 2);
  });

  it('fitCamera shows the whole map inside the viewport', () => {
    const cam = fitCamera(b, vp, 16);
    const tl = worldToScreen(cam, vp, { x: b.minX, y: b.minY });
    const br = worldToScreen(cam, vp, { x: b.maxX, y: b.maxY });
    expect(tl.x).toBeGreaterThanOrEqual(16 - 1e-6);
    expect(tl.y).toBeGreaterThanOrEqual(16 - 1e-6);
    expect(br.x).toBeLessThanOrEqual(vp.width - 16 + 1e-6);
    expect(br.y).toBeLessThanOrEqual(vp.height - 16 + 1e-6);
    // touches at least one pair of sides
    expect(Math.min(tl.x, tl.y)).toBeCloseTo(16, 6);
  });

  it('zoomAt keeps the world point under the cursor fixed and respects limits', () => {
    const lim = zoomLimits(b, vp);
    const cam: Camera = { cx: 30, cy: 30, zoom: 20 };
    const cursor = { x: 900, y: 150 };
    const before = screenToWorld(cam, vp, cursor);
    const z = zoomAt(cam, vp, cursor, 1.7, lim);
    close(z.zoom, 34);
    const after = screenToWorld(z, vp, cursor);
    close(after.x, before.x);
    close(after.y, before.y);
    expect(zoomAt(cam, vp, cursor, 1e6, lim).zoom).toBe(MAX_ZOOM);
    expect(zoomAt(cam, vp, cursor, 1e-6, lim).zoom).toBe(lim.min);
  });

  it('panBy moves content with the pointer', () => {
    const cam: Camera = { cx: 10, cy: 10, zoom: 20 };
    const p = { x: 11, y: 9 };
    const s0 = worldToScreen(cam, vp, p);
    const s1 = worldToScreen(panBy(cam, 40, -25), vp, p);
    close(s1.x - s0.x, 40);
    close(s1.y - s0.y, -25);
  });

  it('clampCamera keeps the view over the map and centres a small map', () => {
    const lim = zoomLimits(b, vp);
    const far = clampCamera({ cx: -1000, cy: 5000, zoom: 40 }, vp, b, lim, 60);
    const tl = worldToScreen(far, vp, { x: b.minX, y: b.minY });
    const br = worldToScreen(far, vp, { x: b.maxX, y: b.maxY });
    close(tl.x, 60, 1e-6); // left edge of map at most 60px inside the viewport
    close(br.y, vp.height - 60, 1e-6);
    const out = clampCamera({ cx: 999, cy: -999, zoom: lim.min }, vp, b, lim, 60);
    close(out.cx, (b.minX + b.maxX) / 2);
    close(out.cy, (b.minY + b.maxY) / 2);
    expect(clampCamera({ cx: 0, cy: 0, zoom: 1e9 }, vp, b, lim).zoom).toBe(lim.max);
  });

  it('visibleHexRange covers all on-screen hexes and is small when zoomed in', () => {
    const cam: Camera = { cx: 30, cy: 30, zoom: 50 };
    const r = visibleHexRange(cam, vp, W, H);
    for (let x = 0; x <= vp.width; x += 37) {
      for (let y = 0; y <= vp.height; y += 41) {
        const id = pickHex(cam, vp, { x, y }, W, H);
        if (!id) continue;
        const [c, rr] = id.split(',').map(Number) as [number, number];
        expect(c).toBeGreaterThanOrEqual(r.colMin);
        expect(c).toBeLessThanOrEqual(r.colMax);
        expect(rr).toBeGreaterThanOrEqual(r.rowMin);
        expect(rr).toBeLessThanOrEqual(r.rowMax);
      }
    }
    expect((r.colMax - r.colMin + 1) * (r.rowMax - r.rowMin + 1)).toBeLessThan(W * H / 3);
    const all = visibleHexRange(fitCamera(b, vp), vp, W, H);
    expect(all).toEqual({ colMin: 0, colMax: W - 1, rowMin: 0, rowMax: H - 1 });
  });
});

describe('picking', () => {
  it('every hex centre (and points near it) picks that hex', () => {
    const cam: Camera = { cx: 20, cy: 25, zoom: 13 };
    for (let c = 0; c < W; c++) {
      for (let r = 0; r < H; r++) {
        const s = worldToScreen(cam, vp, hexToPixel({ col: c, row: r }, HEX_SIZE));
        expect(pickHex(cam, vp, s, W, H)).toBe(hexId(c, r));
        expect(pickHex(cam, vp, { x: s.x + cam.zoom * 0.7, y: s.y }, W, H)).toBe(hexId(c, r));
        expect(pickHex(cam, vp, { x: s.x, y: s.y - cam.zoom * 0.8 }, W, H)).toBe(hexId(c, r));
      }
    }
  });

  it('returns null off the map', () => {
    expect(hexAtWorld({ x: -5, y: -5 }, W, H)).toBeNull();
    expect(hexAtWorld({ x: b.maxX + 3, y: 10 }, W, H)).toBeNull();
    expect(hexAtWorld({ x: 10, y: b.maxY + 3 }, W, H)).toBeNull();
  });

  it('distinguishes neighbours across a shared edge', () => {
    const a = hexToPixel({ col: 5, row: 5 }, HEX_SIZE);
    const n = hexToPixel({ col: 6, row: 5 }, HEX_SIZE); // directly east (pointy-top)
    const mid = { x: (a.x + n.x) / 2, y: (a.y + n.y) / 2 };
    expect(hexAtWorld({ x: mid.x - 0.05, y: mid.y }, W, H)).toBe('5,5');
    expect(hexAtWorld({ x: mid.x + 0.05, y: mid.y }, W, H)).toBe('6,5');
    const s = hexToPixel({ col: 5, row: 6 }, HEX_SIZE); // row 6 (even) lies SW of odd row 5
    const mid2 = { x: (a.x + s.x) / 2, y: (a.y + s.y) / 2 };
    expect(hexAtWorld({ x: mid2.x + 0.03, y: mid2.y - 0.05 }, W, H)).toBe('5,5');
    expect(hexAtWorld({ x: mid2.x - 0.03, y: mid2.y + 0.05 }, W, H)).toBe('5,6');
  });
});

describe('minimap transforms', () => {
  const t = minimapTransform(b, 200, 180, 2);

  it('fits the map inside the minimap, centred, preserving aspect', () => {
    const tl = worldToMinimap(t, { x: b.minX, y: b.minY });
    const br = worldToMinimap(t, { x: b.maxX, y: b.maxY });
    expect(tl.x).toBeGreaterThanOrEqual(2 - 1e-9);
    expect(tl.y).toBeGreaterThanOrEqual(2 - 1e-9);
    expect(br.x).toBeLessThanOrEqual(198 + 1e-9);
    expect(br.y).toBeLessThanOrEqual(178 + 1e-9);
    close(tl.x + br.x, 200);
    close(tl.y + br.y, 180);
    close((br.x - tl.x) / (br.y - tl.y), (b.maxX - b.minX) / (b.maxY - b.minY));
  });

  it('minimapToWorld inverts worldToMinimap', () => {
    const p = { x: 17.2, y: 33.1 };
    const back = minimapToWorld(t, worldToMinimap(t, p));
    close(back.x, p.x);
    close(back.y, p.y);
  });

  it('viewport rectangle matches the camera view', () => {
    const cam = fitCamera(b, vp, 0);
    const r = viewportRectOnMinimap(t, cam, vp);
    const centre = worldToMinimap(t, { x: cam.cx, y: cam.cy });
    close(r.x + r.w / 2, centre.x);
    close(r.y + r.h / 2, centre.y);
    close(r.w / r.h, vp.width / vp.height);
    const zoomed = viewportRectOnMinimap(t, { ...cam, zoom: cam.zoom * 4 }, vp);
    close(zoomed.w, r.w / 4);
  });
});

describe('movement ribbon', () => {
  const turn = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }];
  it('keeps the endpoints and edge crossings fixed', () => {
    expect(routePoint(turn, 0)).toEqual(turn[0]);
    expect(routePoint(turn, .5)).toEqual({ x: .5, y: 0 });
    expect(routePoint(turn, 1.5)).toEqual({ x: 1, y: .5 });
    expect(routePoint(turn, 2)).toEqual(turn[2]);
  });
  it('rounds a corner inside the turning hex without a jump', () => {
    const p = routePoint(turn, 1);
    expect(p.x).toBeCloseTo(.94);
    expect(p.y).toBeCloseTo(.06);
    for (const t of [.76, 1, 1.24]) {
      const a = routePoint(turn, t - .001), b = routePoint(turn, t + .001);
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(.0021);
    }
  });
});

describe('volcanic terrain art', () => {
  it.each(['1650', '2950'])('keeps southern deserts sandy in %s', scenario => {
    const desert = { col: 34, row: 23, terrain: 'desert' as const };
    expect(terrainArtFor(scenario, desert)).toBe('wasteland');
    expect(terrainArtFor(scenario, { ...desert, row: 35 })).toBe('desert');
    expect(terrainArtFor(scenario, { ...desert, terrain: 'mountains' })).toBe('mountains');
    expect(terrainArtFor('other', desert)).toBe('desert');
  });
});

describe('regional terrain artwork', () => {
  it.each(['1650', '2950'])('only decorates matching terrain in %s', scenario => {
    const woods = Object.freeze({col:24, row:13, terrain:'forest' as const});
    expect(terrainStyle(scenario, woods)).toBe('lorien');
    expect(terrainStyle(scenario, {col:18,row:4,terrain:'plains'})).toBe('tundra');
    // Snow also lies on the wastes above Angmar and on the Withered Heath, but not south of them.
    for (const [col,row] of [[20,0],[28,2],[30,2]] as const) expect(terrainStyle(scenario, {col,row,terrain:'plains'})).toBe('tundra');
    expect(terrainStyle(scenario, {col:18,row:2,terrain:'hills'})).toBe('tundra');
    expect(terrainStyle(scenario, {col:28,row:3,terrain:'mountains'})).toBe('tundra');
    expect(terrainStyle(scenario, {col:28,row:5,terrain:'plains'})).toBe('plain');
    // Forochel is frozen, its Ice Bay included; the coast south of it is not.
    for (const terrain of ['coast','coastalWaters','plains','mountains'] as const) expect(terrainStyle(scenario, {col:8,row:2,terrain})).toBe('tundra');
    expect(terrainStyle(scenario, {col:5,row:9,terrain:'coastalWaters'})).toBe('plain');
    expect(terrainStyle(scenario, {col:24,row:24,terrain:'plains'})).toBe('gondor');
    expect(terrainStyle(scenario, {col:24,row:24,terrain:'sea'})).toBe('plain');
    expect(terrainStyle('custom', {col:18,row:4,terrain:'plains'})).toBe('plain');
    expect(terrainArtFor(scenario, woods)).toBe('forest');
    expect(terrainStyle(scenario, {...woods, terrain:'plains'})).toBe('plain');
    expect(terrainStyle(scenario, {...woods, col:26})).toBe('mirkwood');
    expect(terrainStyle(scenario, {...woods, col:22, row:16})).toBe('fangorn');
    expect(terrainStyle(scenario, {col:33,row:23,terrain:'desert'})).toBe('volcano');
    expect(terrainStyle('custom', woods)).toBe('plain');
  });
  it('uses 16 stable layouts without repeats on adjacent hexes', () => {
    const ids = new Set<number>();
    for (let x=0; x<44; x++) for (let y=0; y<39; y++) {
      const id = tileVariant(x,y);
      ids.add(id);
      expect([tileVariant(x+1,y),tileVariant(x,y+1),tileVariant(x+1,y+1),tileVariant(x-1,y+1)]).not.toContain(id);
    }
    expect(ids.size).toBe(16);
  });
});
