import { describe, expect, it } from 'vitest';
import { newGame } from '../src/engine/data';
import { armyStepCost, planArmyMove } from '../src/engine/movement';
import { createRegistry, validateOrder } from '../src/engine/orders';
import { nationSide } from '../src/engine/odds';
import { RULES } from '../src/engine/rules';
import { leftAfterSales } from '../src/engine/stores';
import { resolveTurn } from '../src/engine/turn';
import type { Order } from '../src/engine/types';
import { artifactKnown, effectHint, effectText } from '../src/ui/logic/effectText';
import { probeOrder } from '../src/ui/logic/orderPicker';
import { paramCandidates, previewRoute, rivalCandidates } from '../src/ui/logic/orders';
import { addArmy, addCharacter, addPc, setEdge, setStock, setTerrain, smallWorld, stack } from './helpers/world';

const registry = createRegistry();
const opts = { rules: RULES, registry };
const h = (c: number): string => `${c},2`;

describe('selling the same goods twice', () => {
  const world = () => {
    const s = smallWorld();
    s.playerNationId = 'n01';
    const pc = addPc(s, h(0), 'n01');
    pc.stores = {};
    setStock(s, 'n01', 'food', 3000);
    addCharacter(s, 'a', 'n01', h(0));
    addCharacter(s, 'b', 'n01', h(0));
    const sell = (characterId: string, amount: number): Order => ({ characterId, code: 'market_sell', params: { resource: 'food', amount } });
    return { s, pc, sell };
  };

  it('the second seller is told nothing is left, and the first order is untouched', () => {
    const { s, pc, sell } = world();
    const first = sell('a', 3000);
    s.pendingOrders = [first];
    expect(leftAfterSales(s, pc, 'food')).toEqual({ left: 0, sellers: ['Character a'] });
    expect(validateOrder(s, 'n01', sell('b', 1), opts)[0]).toContain('No food left to sell');
    expect(validateOrder(s, 'n01', first, opts)).toEqual([]);
    expect(first.params.amount).toBe(3000);
    const info = registry.info('market_sell', RULES)!;
    const probe = probeOrder({ state: s, nationId: 'n01', character: s.characters.b!, visible: {}, orderCode: 'market_sell', rules: RULES }, RULES, registry, info, { resource: 'food', amount: 0 });
    expect(probe.reason).toBe('Nothing left to sell here: Character a already sells it');
  });

  it('a part sale leaves the rest', () => {
    const { s, sell } = world();
    s.pendingOrders = [sell('a', 2000)];
    expect(validateOrder(s, 'n01', sell('b', 1000), opts)).toEqual([]);
    expect(validateOrder(s, 'n01', sell('b', 1001), opts)[0]).toContain('Only 1000 food left');
  });
});

describe('climbing a mountain takes food', () => {
  const world = (food: number) => {
    const s = smallWorld();
    setTerrain(s, h(1), 'mountains');
    const a = addArmy(s, 'A', 'n01', h(0), { heavyInf: stack(100) }, { food });
    return { s, a };
  };
  const move = (characterId: string, to: string): Order => ({ characterId, code: 'move_army', params: { path: [to] } });

  it('needs a full turn of rations: 1 food is not enough', () => {
    for (const [food, ok] of [[0, false], [1, false], [99, false], [100, true]] as const) {
      const { s, a } = world(food);
      const errors = validateOrder(s, 'n01', move(a.commanderId, h(1)), opts);
      expect(errors.length === 0, `${food} food`).toBe(ok);
      if (!ok) expect(errors[0]).toContain('needs 100 food to climb');
      expect(resolveTurn(s, { n01: [move(a.commanderId, h(1))] }, opts).state.armies.A!.hex).toBe(ok ? h(1) : h(0));
    }
  });

  it('comes down without food, and may use a road', () => {
    const { s, a } = world(0);
    a.hex = s.characters[a.commanderId]!.hex = h(1);
    expect(validateOrder(s, 'n01', move(a.commanderId, h(0)), opts)).toEqual([]);
    a.hex = s.characters[a.commanderId]!.hex = h(0);
    setEdge(s, h(0), h(1), ['road']);
    expect(armyStepCost(s, a, h(0), h(1), RULES)).toBeLessThanOrEqual(RULES.movement.armyPoints);
  });

  it('counts food and recruits ordered this turn', () => {
    const { s, a } = world(0);
    const c = s.characters[a.commanderId]!, go = move(c.id, h(1));
    expect(previewRoute(s, c, go, RULES)!.hungry).toContain('needs 100 food');
    s.pendingOrders = [{ characterId: c.id, code: 'pick_up_food', params: { amount: 100 } }];
    expect(validateOrder(s, 'n01', go, opts)).toEqual([]);
    s.pendingOrders.push({ characterId: c.id, code: 'recruit', params: { troopType: 'heavyInf', count: 50 } });
    expect(validateOrder(s, 'n01', go, opts)[0]).toContain('needs 150 food');
    expect(a.food).toBe(0);
  });

  it('marches to the foot of the mountain and says why it halts', () => {
    const { s, a } = world(1);
    setTerrain(s, h(1), 'plains');
    setTerrain(s, h(2), 'mountains');
    a.troops = { heavyInf: stack(100) };
    const plan = planArmyMove(s, { ...a, food: 1 }, { path: [h(1), h(2)], forced: false }, RULES);
    expect(plan).toMatchObject({ steps: [{ hex: h(1) }], outOfPoints: true });
  });
});

describe('what we know of others', () => {
  it('seeking spells offer enemies and neutrals only, with their nation', () => {
    const s = newGame('1650', 'n01', 42);
    const me = Object.values(s.characters).find((c) => c.nationId === 'n01')!;
    const spec = registry.info('cast_spell', RULES)!.params.find((p) => p.type === 'characterId')!;
    const known = paramCandidates({ state: s, nationId: 'n01', character: me, visible: {}, orderCode: 'cast_spell', rules: RULES }, spec)!;
    const rivals = rivalCandidates(s, 'n01', known);
    expect(rivals.length).toBeGreaterThan(20);
    for (const r of rivals) {
      expect(r.nationId && nationSide(s, r.nationId)).not.toBe(nationSide(s, 'n01'));
      expect(r.label).not.toContain('—');
    }
  });

  it('an artifact shows its figures only once researched or carried', () => {
    const s = newGame('1650', 'n01', 42);
    const a = Object.values(s.artifacts).find((x) => x.effects.some((e) => e.type === 'rankBonus') && !artifactKnown(s, x))!;
    const e = a.effects.find((x) => x.type === 'rankBonus')!;
    expect(effectText(s, e)).toMatch(/\d/);
    for (const x of Object.values(s.artifacts)) for (const y of x.effects) expect(effectHint(s, y)).not.toMatch(/\d/);
    a.researchedBy = ['n01'];
    expect(artifactKnown(s, a)).toBe(true);
  });
});
