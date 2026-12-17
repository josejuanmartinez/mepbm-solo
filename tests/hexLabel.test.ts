import { describe, expect, it } from 'vitest';
import { hexId, hexLabel, parseHexLabel } from '../src/engine/hex';

describe('hex display labels (XXYY, column first, 1-based)', () => {
  it('formats ids', () => {
    expect(hexLabel('0,0')).toBe('0101');
    expect(hexLabel('43,38')).toBe('4439');
    expect(hexLabel('9,4')).toBe('1005');
    expect(hexLabel('100,5')).toBe('101006');
  });
  it('parses labels', () => {
    expect(parseHexLabel('0101')).toBe('0,0');
    expect(parseHexLabel('4439')).toBe('43,38');
    expect(parseHexLabel(' 1005 ')).toBe('9,4');
    expect(parseHexLabel('101006')).toBe('100,5');
  });
  it('round-trips the whole 44x39 grid', () => {
    for (let c = 0; c < 44; c++) for (let r = 0; r < 39; r++) expect(parseHexLabel(hexLabel(hexId(c, r)))).toBe(hexId(c, r));
  });
  it('rejects malformed labels', () => {
    for (const bad of ['', '12', '123', 'ab01', '0001', '0100', '12345']) expect(() => parseHexLabel(bad)).toThrow();
  });
});
