import { describe, expect, it } from 'vitest';
import { goldShort, nationIncome, nationUpkeep, spendableGold } from '../src/engine/economy';
import { RULES } from '../src/engine/rules';
import { addPc, smallWorld } from './helpers/world';

describe('spending expected income', () => {
  it('lets orders spend next turn\'s net income, and only the treasury when the rule is off', () => {
    const s = smallWorld();
    for (let i = 0; i < 4; i++) addPc(s, `${i},0`, 'n01');
    s.nations.n01!.gold = 0;
    const net = nationIncome(s, 'n01', RULES).gold - nationUpkeep(s, 'n01', RULES).gold;
    expect(net).toBeGreaterThan(0);
    expect(spendableGold(s, 'n01', RULES)).toBe(net);
    expect(goldShort(s, 'n01', net, RULES)).toBeNull();
    expect(goldShort(s, 'n01', net + 1, RULES)).toContain(`(+${net} expected)`);
    // after the economy phase the income is already in the treasury
    expect(spendableGold(s, 'n01', RULES, 'economy')).toBe(0);
    const off = { ...RULES, economy: { ...RULES.economy, spendExpectedIncome: false } };
    expect(spendableGold(s, 'n01', off)).toBe(0);
  });
});
