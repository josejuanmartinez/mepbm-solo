import { describe, expect, it } from 'vitest';
import { createRng, nextFloat, nextInt, seedFromString, withRng } from '../src/engine/rng';

describe('rng', () => {
  it('is deterministic for the same seed', () => {
    const a = createRng(12345);
    const b = createRng(12345);
    const sa = Array.from({ length: 50 }, () => a.next());
    const sb = Array.from({ length: 50 }, () => b.next());
    expect(sa).toEqual(sb);
    expect(a.state).toBe(b.state);
  });

  it('differs for different seeds', () => {
    expect(createRng(1).next()).not.toBe(createRng(2).next());
  });

  it('pure API matches wrapper', () => {
    const r = createRng(99);
    const [v1, s1] = nextFloat(99);
    const [v2] = nextFloat(s1);
    expect(r.next()).toBe(v1);
    expect(r.next()).toBe(v2);
  });

  it('resumes from a stored state', () => {
    const r = createRng(7);
    r.next();
    r.next();
    const saved = r.state;
    const expected = r.next();
    expect(createRng(saved).next()).toBe(expected);
  });

  it('values are in range', () => {
    const r = createRng(42);
    for (let i = 0; i < 2000; i++) {
      const f = r.next();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      const n = r.int(3, 8);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(8);
      const d = r.d100();
      expect(d).toBeGreaterThanOrEqual(1);
      expect(d).toBeLessThanOrEqual(100);
    }
    const [n, s] = nextInt(5, 1, 6);
    expect(n).toBeGreaterThanOrEqual(1);
    expect(n).toBeLessThanOrEqual(6);
    expect(s).not.toBe(5);
  });

  it('int covers the whole range', () => {
    const r = createRng(3);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(r.int(1, 6));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('chance respects extremes and is roughly calibrated', () => {
    const r = createRng(11);
    for (let i = 0; i < 100; i++) {
      expect(r.chance(0)).toBe(false);
      expect(r.chance(100)).toBe(true);
    }
    let hits = 0;
    for (let i = 0; i < 10000; i++) if (r.chance(30)) hits++;
    expect(hits).toBeGreaterThan(2700);
    expect(hits).toBeLessThan(3300);
  });

  it('pick and shuffle are deterministic and non-mutating', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8];
    const s1 = createRng(5).shuffle(items);
    const s2 = createRng(5).shuffle(items);
    expect(s1).toEqual(s2);
    expect([...s1].sort()).toEqual(items);
    expect(items).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(createRng(5).pick(items)).toBe(createRng(5).pick(items));
    expect(() => createRng(1).pick([])).toThrow();
  });

  it('withRng writes the state back', () => {
    const holder = { rngState: 1000 };
    const v = withRng(holder, (r) => r.next());
    expect(v).toBe(createRng(1000).next());
    expect(holder.rngState).not.toBe(1000);
  });

  it('seedFromString is stable', () => {
    expect(seedFromString('abc')).toBe(seedFromString('abc'));
    expect(seedFromString('abc')).not.toBe(seedFromString('abd'));
  });
});
