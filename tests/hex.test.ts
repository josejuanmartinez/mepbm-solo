import { describe, expect, it } from 'vitest';
import {
  axialToOffset,
  distance,
  edgeBetween,
  edgeEndpoints,
  findPath,
  hexId,
  hexLabel,
  hexToPixel,
  hexesInRange,
  line,
  neighborOffset,
  neighbors,
  offsetToAxial,
  oppositeEdge,
  parseHexId,
  parseHexLabel,
  pixelToHex,
  ring,
  type Offset,
} from '../src/engine/hex';
import type { HexEdge } from '../src/engine/types';

const o = (col: number, row: number): Offset => ({ col, row });

describe('hex ids & conversions', () => {
  it('round-trips ids', () => {
    expect(parseHexId(hexId(12, 7))).toEqual(o(12, 7));
    expect(() => parseHexId('nope')).toThrow();
  });

  it('round-trips offset <-> axial', () => {
    for (let c = 0; c < 10; c++) for (let r = 0; r < 10; r++) expect(axialToOffset(offsetToAxial(o(c, r)))).toEqual(o(c, r));
  });
});

describe('neighbors (odd-r, pointy-top, Joverseer layout)', () => {
  it('even 0-based row (odd YY, unshifted)', () => {
    // NE, E, SE, SW, W, NW
    expect(neighbors(o(2, 2))).toEqual([o(2, 1), o(3, 2), o(2, 3), o(1, 3), o(1, 2), o(1, 1)]);
  });
  it('odd 0-based row (even YY, shifted right)', () => {
    expect(neighbors(o(2, 3))).toEqual([o(3, 2), o(3, 3), o(3, 4), o(2, 4), o(1, 3), o(2, 2)]);
  });
  it('matches Joverseer numbering (even YY rows shifted right)', () => {
    const nbLabels = (label: string) => neighbors(parseHexId(parseHexLabel(label))).map((n) => hexLabel(hexId(n.col, n.row)));
    // 1011: YY odd -> unshifted. NE, E, SE, SW, W, NW
    expect(nbLabels('1011')).toEqual(['1010', '1111', '1012', '0912', '0911', '0910']);
    // 1010: YY even -> shifted right
    expect(nbLabels('1010')).toEqual(['1109', '1110', '1111', '1011', '0910', '1009']);
  });
  it('edge endpoints are shared with the neighbour across the opposite edge', () => {
    for (const c of [o(2, 2), o(2, 3)]) {
      for (let e = 0; e < 6; e++) {
        const n = neighborOffset(c, e as HexEdge);
        const [a1, b1] = edgeEndpoints(c, e as HexEdge, 10);
        const [a2, b2] = edgeEndpoints(n, oppositeEdge(e as HexEdge), 10);
        expect(a1.x).toBeCloseTo(b2.x, 9);
        expect(a1.y).toBeCloseTo(b2.y, 9);
        expect(b1.x).toBeCloseTo(a2.x, 9);
        expect(b1.y).toBeCloseTo(a2.y, 9);
      }
    }
  });
  it('edge 0 (NE) is the upper-right side and edge 1 (E) is vertical', () => {
    const c = hexToPixel(o(4, 4), 10);
    const [a, b] = edgeEndpoints(o(4, 4), 0, 10);
    expect((a.y + b.y) / 2).toBeLessThan(c.y);
    expect((a.x + b.x) / 2).toBeGreaterThan(c.x);
    const [e1, e2] = edgeEndpoints(o(4, 4), 1, 10);
    expect(e1.x).toBeCloseTo(e2.x, 9);
    expect(e1.x).toBeGreaterThan(c.x);
  });
  it('all neighbours are at distance 1 and edges are symmetric', () => {
    for (const c of [o(2, 2), o(3, 2), o(0, 0), o(5, 9)]) {
      for (let e = 0; e < 6; e++) {
        const n = neighborOffset(c, e as HexEdge);
        expect(distance(c, n)).toBe(1);
        expect(edgeBetween(n, c)).toBe(oppositeEdge(e as HexEdge));
      }
    }
    expect(edgeBetween(o(0, 0), o(5, 5))).toBeNull();
  });
});

describe('distance, range, ring, line', () => {
  it('distance', () => {
    expect(distance(o(0, 0), o(0, 0))).toBe(0);
    expect(distance(o(0, 0), o(0, 5))).toBe(5);
    expect(distance(o(0, 0), o(4, 0))).toBe(4);
    expect(distance(o(0, 0), o(3, 3))).toBe(5);
    expect(distance(o(3, 3), o(0, 0))).toBe(5);
  });
  it('hexesInRange count = 3r(r+1)+1', () => {
    for (const r of [0, 1, 2, 3]) {
      const hs = hexesInRange(o(5, 5), r);
      expect(hs.length).toBe(3 * r * (r + 1) + 1);
      for (const h of hs) expect(distance(o(5, 5), h)).toBeLessThanOrEqual(r);
    }
  });
  it('ring has 6r hexes all at distance r', () => {
    const rs = ring(o(5, 5), 2);
    expect(rs.length).toBe(12);
    for (const h of rs) expect(distance(o(5, 5), h)).toBe(2);
    expect(new Set(rs.map((h) => hexId(h.col, h.row))).size).toBe(12);
  });
  it('line is contiguous', () => {
    const l = line(o(0, 0), o(6, 3));
    expect(l[0]).toEqual(o(0, 0));
    expect(l[l.length - 1]).toEqual(o(6, 3));
    expect(l.length).toBe(distance(o(0, 0), o(6, 3)) + 1);
    for (let i = 1; i < l.length; i++) expect(distance(l[i - 1]!, l[i]!)).toBe(1);
  });
});

describe('pixel conversion', () => {
  it('round-trips hex centres', () => {
    for (const size of [10, 24.5]) {
      for (let c = 0; c < 12; c++) for (let r = 0; r < 12; r++) expect(pixelToHex(hexToPixel(o(c, r), size), size)).toEqual(o(c, r));
    }
  });
  it('pointy-top layout: odd rows shifted right, rows 1.5*size apart', () => {
    const size = 10;
    expect(hexToPixel(o(0, 0), size)).toEqual({ x: 0, y: 0 });
    expect(hexToPixel(o(1, 0), size).x).toBeCloseTo(Math.sqrt(3) * size, 9);
    expect(hexToPixel(o(0, 1), size).x).toBeCloseTo((Math.sqrt(3) / 2) * size, 9);
    expect(hexToPixel(o(0, 1), size).y).toBeCloseTo(1.5 * size, 9);
  });
  it('points near the centre map to the same hex', () => {
    const size = 20;
    const p = hexToPixel(o(4, 3), size);
    expect(pixelToHex({ x: p.x + 7, y: p.y - 7 }, size)).toEqual(o(4, 3));
  });
});

describe('findPath', () => {
  const bounds = { width: 10, height: 10 };
  const uniform = () => 1;

  it('finds a shortest path on uniform cost', () => {
    const res = findPath(o(0, 0), o(6, 4), { cost: uniform, bounds, minStepCost: 1 });
    expect(res).not.toBeNull();
    expect(res!.cost).toBe(distance(o(0, 0), o(6, 4)));
    expect(res!.path.length).toBe(res!.cost + 1);
  });

  it('routes around walls', () => {
    // wall at column 3 rows 0..8, gap at row 9
    const wall = (to: Offset) => to.col === 3 && to.row < 9;
    const res = findPath(o(1, 1), o(5, 1), { cost: (_f, to) => (wall(to) ? null : 1), bounds });
    expect(res).not.toBeNull();
    expect(res!.path.some((h) => h.col === 3 && h.row === 9)).toBe(true);
    expect(res!.path.every((h) => !wall(h))).toBe(true);
  });

  it('prefers cheaper terrain', () => {
    // direct row is expensive (cost 10), detour cost 1
    const cost = (_f: Offset, to: Offset) => (to.row === 2 && to.col > 0 && to.col < 4 ? 10 : 1);
    const res = findPath(o(0, 2), o(4, 2), { cost, bounds, minStepCost: 1 });
    expect(res!.cost).toBeLessThan(10);
  });

  it('returns null when unreachable or over maxCost', () => {
    const res = findPath(o(0, 0), o(5, 5), { cost: (_f, to) => (to.col === 3 ? null : 1), bounds });
    expect(res).toBeNull();
    expect(findPath(o(0, 0), o(6, 0), { cost: uniform, bounds, maxCost: 3 })).toBeNull();
  });

  it('trivial path to self', () => {
    expect(findPath(o(2, 2), o(2, 2), { cost: uniform, bounds })).toEqual({ path: [o(2, 2)], cost: 0 });
  });
});
