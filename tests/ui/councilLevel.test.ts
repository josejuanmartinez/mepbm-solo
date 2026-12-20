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
