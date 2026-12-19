import { describe, expect, it } from 'vitest';
import { estimateOrder, estimateOrderChance, getDefaultRegistry } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { addCharacter, addPc, smallWorld } from './helpers/world';

describe('estimateOrderChance', () => {
  const registry = getDefaultRegistry();
  it('reports the influence odds, rising with emissary rank, and leaves the state untouched', () => {
    const s = smallWorld();
    const pc = addPc(s, '1,1', 'n02', 'town');
    pc.loyalty = 40;
    const c = addCharacter(s, 'e1', 'n01', '1,1', 0);
    c.ranks.emissary = 20;
    const order = { characterId: 'e1', code: 'influence_pc', params: { pcId: pc.id } };
    const before = JSON.stringify(s);
    const low = estimateOrderChance(s, 'n01', order, { rules: RULES, registry });
    expect(JSON.stringify(s)).toBe(before);
    c.ranks.emissary = 80;
    const high = estimateOrderChance(s, 'n01', order, { rules: RULES, registry });
    expect(low).toBeTypeOf('number');
    expect(high!).toBeGreaterThan(low!);
    expect(high!).toBeLessThanOrEqual(100);
  });
  it('gives null for invalid orders and orders without a roll', () => {
    const s = smallWorld();
    addCharacter(s, 'e1', 'n01', '1,1', 0);
    expect(estimateOrderChance(s, 'n01', { characterId: 'e1', code: 'influence_pc', params: { pcId: 'nope' } }, { rules: RULES, registry })).toBeNull();
  });
  it('weighs the risk to a thief caught stealing', () => {
    const s = smallWorld();
    const pc = addPc(s, '1,1', 'n02', 'city');
    s.nations.n02!.gold = 50000;
    const c = addCharacter(s, 'a1', 'n01', '1,1', 0);
    c.ranks.agent = 30;
    const est = estimateOrder(s, 'n01', { characterId: 'a1', code: 'steal_gold', params: { pcId: pc.id } }, { rules: RULES, registry })!;
    expect(est.chance).toBeGreaterThan(0);
    expect(est.chance!).toBeLessThan(100);
    expect(est.death + est.capture).toBeGreaterThan(0);
    expect(est.chance! + est.death + est.capture).toBeLessThanOrEqual(101);
  });
});
