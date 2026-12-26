import { expect, it } from 'vitest';
import { newGame } from '../../src/engine/data';
import { edgeEndpoints } from '../../src/engine/hex';
import type { HexEdge } from '../../src/engine/types';
import { riversOf } from '../../src/ui/map/rivers';

it.each(['1650', '2950'] as const)('%s: rivers run on without a break, close to the hex sides they stand for', (year) => {
  const s = newGame(year, 'n01', 42), net = riversOf(s), points = net.lines.flat();
  for (const h of Object.values(s.hexes)) for (const [k, feats] of Object.entries(h.edges)) {
    if (!feats?.includes('river')) continue;
    const [a, b] = edgeEndpoints(h, Number(k) as HexEdge, 1), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const gap = Math.min(...points.map((p) => Math.hypot(p.x - mid.x, p.y - mid.y)));
    expect(gap, `${h.id} side ${k}`).toBeLessThan(feats.includes('bridge') || feats.includes('ford') ? .01 : .25);
  }
  for (const l of net.lines) {
    expect(l.every((p) => Number.isFinite(p.x + p.y + p.half + p.run) && p.half > 0)).toBe(true);
    expect(l.at(-1)!.run, 'always downstream').toBeGreaterThan(l[0]!.run);
  }
  // The great rivers of the map (Anduin above all) run south.
  const broad = net.lines.filter((l) => l[0]!.half >= .1);
  expect(broad.length).toBeGreaterThan(20);
  expect(broad.reduce((sum, l) => sum + l.at(-1)!.y - l[0]!.y, 0)).toBeGreaterThan(10);
  expect(riversOf(s)).toBe(net);
});
