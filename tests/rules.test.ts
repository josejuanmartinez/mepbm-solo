import { describe, expect, it } from 'vitest';
import { RULES, validateRules } from '../src/engine/rules';

describe('rules', () => {
  it('loads default rules', () => {
    expect(RULES.limits.ordersPerCharacter).toBe(2);
    expect(RULES.movement.characterCost.sea).toBeNull();
  });
  it('rejects broken rules', () => {
    expect(() => validateRules({ version: '1' })).toThrow(/movement/);
  });
});
