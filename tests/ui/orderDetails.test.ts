import { describe, expect, it } from 'vitest';
import { orderDetail, pointGlyph, sentences } from '../../src/ui/logic/orderDetails';
import { createRegistry } from '../../src/engine/orders';
import { RULES } from '../../src/engine/rules';

describe('order details', () => {
  it('splits difficulty, lead and glyph rows', () => {
    const d = orderDetail('Hard. Steal gold here. Teaches the agent more; a guard may kill the thief.\nheavy cavalry 3 gold');
    expect(d.difficulty).toBe('Hard');
    expect(d.lead).toBe('Steal gold here.');
    expect(d.points.map((p) => p.glyph)).toEqual(['agent', 'skull']);
    expect(d.points[1]!.text).toBe('A guard may kill the thief.');
    expect(d.rows).toEqual(['heavy cavalry 3 gold']);
  });

  it('keeps sentences whole and picks the rank the text names', () => {
    expect(sentences('Loyalty +1-10. At loyalty 15 or less (rare) it may change.')).toHaveLength(2);
    expect(pointGlyph('Every commander with the army gains 1-5 command.')).toBe('command');
    expect(pointGlyph('Not while the PC is under siege.')).toBe('fail');
  });

  it('every order description opens with a lead and has no leaked config keys', () => {
    const registry = createRegistry();
    for (const info of registry.list(RULES)) {
      const text = info.description;
      expect(text, info.code).not.toMatch(/\b(command|movement|rules)\.[a-z]+[A-Z]/);
      expect(text, info.code).not.toMatch(/\$\{|undefined|NaN/);
      expect(orderDetail(text).lead.length, info.code).toBeGreaterThan(10);
    }
  });
});
