import { describe, expect, it } from 'vitest';
import { ART_BUCKETS, artBucket, hexMetric, luminance, shade } from '../../src/ui/map/sprites';
import { iconScale } from '../../src/ui/map/renderer';
import { fractalNoise, prng, tileNoise } from '../../src/ui/theme/textures';

describe('map sprite helpers', () => {
  it('picks the smallest art bucket covering the device radius, capped at the largest', () => {
    expect(artBucket(1)).toBe(ART_BUCKETS[0]);
    expect(artBucket(ART_BUCKETS[2]!)).toBe(ART_BUCKETS[2]);
    expect(artBucket(ART_BUCKETS[2]! + 0.5)).toBe(ART_BUCKETS[3]);
    expect(artBucket(10_000)).toBe(ART_BUCKETS[ART_BUCKETS.length - 1]);
    for (let i = 1; i < ART_BUCKETS.length; i++) expect(ART_BUCKETS[i]!).toBeGreaterThan(ART_BUCKETS[i - 1]!);
  });

  it('hexMetric is 1 on pointy-top corners and edge midpoints, < 1 inside', () => {
    const r = 10;
    expect(hexMetric(0, 0, r)).toBe(0);
    expect(hexMetric(0, -r, r)).toBeCloseTo(1); // top corner
    expect(hexMetric((Math.sqrt(3) / 2) * r, 0, r)).toBeCloseTo(1); // east edge midpoint
    expect(hexMetric((Math.sqrt(3) / 2) * r, r / 2, r)).toBeCloseTo(1); // lower-right corner
    expect(hexMetric(2, 3, r)).toBeLessThan(1);
    expect(hexMetric(0, -r * 1.1, r)).toBeGreaterThan(1);
  });

  it('colour helpers', () => {
    expect(luminance('#000000')).toBe(0);
    expect(luminance('#ffffff')).toBeCloseTo(1);
    expect(luminance('not-a-colour')).toBe(0.5);
    expect(shade('#808080', 0)).toBe('#808080');
    expect(shade('#808080', -1)).toBe('#000000');
    expect(shade('#808080', 1)).toBe('#ffffff');
  });

  it('icons scale up only when zoomed far out', () => {
    expect(iconScale(40)).toBe(1);
    expect(iconScale(10)).toBeGreaterThan(1);
    expect(iconScale(1)).toBeLessThanOrEqual(1.7);
  });
});

describe('procedural textures', () => {
  it('noise is deterministic, in range and tileable', () => {
    const a = tileNoise(32, 32, 4, prng(1));
    const b = tileNoise(32, 32, 4, prng(1));
    expect([...a]).toEqual([...b]);
    for (const v of a) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    const f = fractalNoise(16, 16, [[2, 1], [8, 1]], 3);
    expect(f.length).toBe(256);
    expect(Math.max(...f)).toBeLessThanOrEqual(1);
  });
});
