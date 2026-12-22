import { describe, expect, it } from 'vitest';
import nationAbilities from '../../data/nation-abilities.json';
import { createRegistry } from '../../src/engine/orders';
import { RULES } from '../../src/engine/rules';
import { RESOURCE_KINDS, TROOP_TYPES, type NationAbility } from '../../src/engine/types';
import { families } from '../../src/ui/logic/orderFamilies';
import { abilityScene, familiesByClass, resourceUses, richGround, tacticFacts, troopFacts } from '../../src/ui/logic/pedia';

describe('pedia facts', () => {
  it('has a scene for every ability in the data', () => {
    const kinds = new Set([...JSON.stringify(nationAbilities).matchAll(/"kind":"(\w+)"/g)].map((m) => m[1] as NationAbility['kind']));
    expect(kinds.size).toBeGreaterThan(5);
    for (const k of kinds) expect(abilityScene(k)).toBeTruthy();
  });

  it('lists every order family once, under one class', () => {
    const names = Object.values(familiesByClass(createRegistry(), RULES)).flat().map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeGreaterThan(families.length - 4);
  });

  it('gives every troop type both sides of the story, in either economy', () => {
    for (const simple of [true, false]) for (const t of TROOP_TYPES) {
      const f = troopFacts(t, RULES, simple);
      expect(f.pros.length, t).toBeGreaterThan(0);
      expect(f.cons.length + f.poor.length, t).toBeGreaterThan(0);
    }
    expect(troopFacts('heavyCav', RULES, false).pros).toContain('Hits hardest of all troops');
  });

  it('says what every product is for and where it is found', () => {
    for (const k of ['gold', ...RESOURCE_KINDS] as const) expect(resourceUses(k, RULES, {}).length, k).toBeGreaterThan(0);
    expect(richGround('timber', RULES)[0]![0]).toBe('forest');
  });

  it('gives every tactic something to use it against, and something to fear', () => {
    for (const t of tacticFacts(RULES)) { expect(t.strong.length, t.name).toBeGreaterThan(0); expect(t.weak.length, t.name).toBeGreaterThan(0); expect(t.swing).toBeGreaterThan(0); }
  });
});
