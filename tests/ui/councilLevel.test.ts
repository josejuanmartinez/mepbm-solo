import { describe, expect, it } from 'vitest';
import { councilLevel, xpToNext } from '../../src/ui/logic/councilLevel';

describe('council level', () => {
  it('starts at level 1 and grows with completed suggestions', () => {
    expect(councilLevel(0)).toEqual({ level: 1, into: 0, need: xpToNext(1) });
    expect(councilLevel(xpToNext(1)).level).toBe(2);
    expect(councilLevel(xpToNext(1) + xpToNext(2) - 1)).toEqual({ level: 2, into: xpToNext(2) - 1, need: xpToNext(2) });
  });
  it('each level needs more than the one before', () => {
    expect(xpToNext(3)).toBeGreaterThan(xpToNext(2));
  });
  it('ignores bad stored values', () => {
    expect(councilLevel(-5).level).toBe(1);
    expect(councilLevel(Number.NaN).level).toBe(1);
  });
});

describe('council experience per scenario and nation', () => {
  it('keeps separate levels and resets one', async () => {
    const store = new Map<string, string>();
    globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } as Storage;
    const { councilKey, loadCouncilXp, saveCouncilXp, resetCouncilXp } = await import('../../src/ui/logic/councilLevel');
    const a = councilKey('1650', 'n01'), b = councilKey('2950', 'n01'), c = councilKey('1650', 'n02');
    saveCouncilXp(a, 12);
    saveCouncilXp(c, 3);
    expect(loadCouncilXp(a)).toBe(12);
    expect(loadCouncilXp(b)).toBe(0);
    resetCouncilXp(a);
    expect(loadCouncilXp(a)).toBe(0);
    expect(loadCouncilXp(c)).toBe(3);
  });
});
