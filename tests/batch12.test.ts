import { describe, expect, it } from 'vitest';
import { estimateAssaultChance } from '../src/engine/combat';
import { createRegistry, validateOrder } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { resolveTurn } from '../src/engine/turn';
import type { Order } from '../src/engine/types';
import { addArmy, addCharacter, addPc, setRelation, smallWorld, stack } from './helpers/world';

const reg = createRegistry();
const o = (characterId: string, code: string, params: Order['params'] = {}): Order => ({ characterId, code, params });

describe('influence up / down', () => {
  it('Influence Down refuses an own PC; Influence Up fails if the PC is not ours when it runs', () => {
    const s = smallWorld();
    const own = addPc(s, '1,1', 'n01');
    const foreign = addPc(s, '5,5', 'n11');
    const e1 = addCharacter(s, 'e1', 'n01', own.hex, 0);
    const e2 = addCharacter(s, 'e2', 'n01', foreign.hex, 0);
    e1.ranks.emissary = e2.ranks.emissary = 60;
    expect(validateOrder(s, 'n01', o('e1', 'influence_down', { pcId: own.id }), { rules: RULES, registry: reg }).join()).toContain('already ours');
    expect(validateOrder(s, 'n01', o('e2', 'influence_up', { pcId: foreign.id }), { rules: RULES, registry: reg })).toEqual([]);
    const r = resolveTurn(s, { n01: [o('e1', 'influence_up', { pcId: own.id }), o('e2', 'influence_up', { pcId: foreign.id })] }, { rules: RULES, registry: reg });
    const entries = r.reports.n01!.entries.filter((e) => e.orderCode === 'influence_up');
    expect(entries.find((e) => e.characterId === 'e1')?.success).toBe(true);
    expect(entries.find((e) => e.characterId === 'e2')?.text).toContain('not ours');
  });
});

describe('no one abandons an ally', () => {
  it('a same-side army in the hex joins the attack and its march is cancelled', () => {
    const s = smallWorld();
    setRelation(s, 'n01', 'n11', -2);
    setRelation(s, 'n02', 'n11', -2);
    addArmy(s, 'a1', 'n01', '4,4', { heavyInf: stack(500) });
    addArmy(s, 'a2', 'n02', '4,4', { heavyInf: stack(400) });
    addArmy(s, 'foe', 'n11', '4,4', { heavyInf: stack(300) });
    const r = resolveTurn(s, {
      n01: [o('cmd-a1', 'attack_army', { nationId: 'n11' })],
      n02: [o('cmd-a2', 'move_army', { destination: '6,4' })],
    }, { rules: RULES, registry: reg });
    expect(r.state.armies.a2?.hex ?? '4,4').toBe('4,4');
    const move = r.reports.n02!.entries.find((e) => e.orderCode === 'move_army');
    expect(move?.text).toContain('support the attack');
    expect(r.reports.n02!.entries.some((e) => e.category === 'combat' && e.data?.battle)).toBe(true);
  });
});

describe('assault odds', () => {
  it('a huge host is sure to take a camp; a handful never takes a walled city', () => {
    const s = smallWorld();
    addPc(s, '3,3', 'n11', 'camp');
    const big = addArmy(s, 'big', 'n01', '3,3', { heavyInf: stack(3000, 60) });
    expect(estimateAssaultChance(s, big, 'capture', undefined, RULES, () => true)).toBe(100);
    const t = smallWorld();
    addPc(t, '3,3', 'n11', 'city', 'citadel');
    const small = addArmy(t, 'small', 'n01', '3,3', { levies: stack(100, 10) });
    expect(estimateAssaultChance(t, small, 'capture', undefined, RULES, () => true)).toBe(0);
  });
});

describe('neutral commitment history', () => {
  it('records the pressure toward each side every turn', () => {
    const s = smallWorld();
    const n = s.nations.n05!;
    n.alliance = 'neutral';
    delete n.committedAlliance;
    n.commitment = { free: 10, dark: 5 };
    const r = resolveTurn(s, {}, { rules: RULES, registry: reg });
    const h = r.state.nations.n05!.commitmentHistory ?? [];
    expect(h.length).toBe(1);
    expect(h[0]!.turn).toBe(s.turn);
  });
});

describe('caravan buyouts', () => {
  it('an emptied good rockets next turn and the flag clears once stock remains', async () => {
    const { updateMarket, initialMarket, priceForStock } = await import('../src/engine/market');
    const m = initialMarket(RULES);
    m.stock.ore = 0;
    updateMarket(RULES, m);
    expect(m.buyout?.ore).toBe(true);
    expect(m.prices.ore).toBe(priceForStock(RULES, 'ore', m.stock.ore) * RULES.market.buyoutFactor);
    updateMarket(RULES, m);
    expect(m.buyout).toBeUndefined();
  });

  it('allies agree on one plan and split the whole stock', async () => {
    const { buyoutPlan } = await import('../src/engine/market');
    const s = smallWorld();
    addPc(s, '1,1', 'n01');
    addPc(s, '2,1', 'n02');
    for (const n of Object.values(s.nations)) n.gold = 200000;
    let turn = 1;
    while ((turn % RULES.ai.buyout.everyTurns) !== 0) turn++;
    s.turn = turn;
    const plan = buyoutPlan(s, 'free', RULES)!;
    expect(plan).not.toBeNull();
    expect(plan.participants).toEqual(expect.arrayContaining(['n01', 'n02']));
    expect(plan.share * plan.participants.length).toBeGreaterThanOrEqual(s.market.stock[plan.resource]);
    s.turn = turn + 1;
    expect(buyoutPlan(s, 'free', RULES)).toBeNull();
  });
});

describe('starting artifacts', () => {
  it('a skill artifact starts with someone who has that skill', async () => {
    const { newGame } = await import('../src/engine/data');
    for (const sc of ['2950', '1650']) {
      const s = newGame(sc, 'n14', 1);
      const wasted = Object.values(s.characters).flatMap((c) => c.artifacts.filter((id) => {
        const a = s.artifacts[id]!;
        const b = a.effects.filter((e) => e.type === 'rankBonus');
        if (!b.length || b.length !== a.effects.length || b.some((e) => e.type === 'rankBonus' && c.ranks[e.rank] > 0)) return false;
        // only wasted if the nation has someone who could use it
        return Object.values(s.characters).some((t) => t.nationId === c.nationId && b.some((e) => e.type === 'rankBonus' && t.ranks[e.rank] > 0));
      }));
      expect(wasted, sc).toEqual([]);
      // only one weapon counts: nobody keeps a spare while a nation-mate has none
      const weapons = (c: { artifacts: string[] }) => c.artifacts.filter((id) => s.artifacts[id]!.effects.some((e) => e.type === 'combatBonus'));
      for (const c of Object.values(s.characters)) {
        if (weapons(c).length < 2) continue;
        const free = Object.values(s.characters).some((t) => t.nationId === c.nationId && weapons(t).length === 0 && t.artifacts.length < 6);
        expect(free, `${sc} ${c.name} keeps a spare weapon`).toBe(false);
      }
    }
    const s = newGame('2950', 'n14', 1);
    const helm = s.artifacts.ja056!;
    expect(helm.location.kind).toBe('character');
  });
});

describe('weapon in use', () => {
  it('only the chosen weapon adds combat; the strongest by default; falls back when it is gone', async () => {
    const { characterEffects, wieldedWeapon } = await import('../src/engine/effects');
    const s = smallWorld();
    const c = addCharacter(s, 'w1', 'n01', '1,1', 50);
    s.artifacts.wa = { id: 'wa', name: 'Small blade', alignment: 'neutral', effects: [{ type: 'combatBonus', amount: 500 }], location: { kind: 'character', characterId: 'w1' } } as never;
    s.artifacts.wb = { id: 'wb', name: 'Great blade', alignment: 'neutral', effects: [{ type: 'combatBonus', amount: 750 }], location: { kind: 'character', characterId: 'w1' } } as never;
    c.artifacts = ['wa', 'wb'];
    const combat = () => characterEffects(s, c).filter((e) => e.type === 'combatBonus').map((e) => (e as { amount: number }).amount);
    expect(wieldedWeapon(s, c)).toBe('wb');
    expect(combat()).toEqual([750]);
    c.weaponId = 'wa';
    expect(combat()).toEqual([500]);
    c.artifacts = ['wb'];
    expect(wieldedWeapon(s, c)).toBe('wb');
  });
});

describe('starting army food', () => {
  it('armies start with rations for armyFoodTurns turns', async () => {
    const { newGame } = await import('../src/engine/data');
    const { armyFoodNeed } = await import('../src/engine/army');
    const s = newGame('2950', 'n01', 1);
    for (const a of Object.values(s.armies)) {
      const need = armyFoodNeed(a, RULES);
      if (need > 0) expect(a.food, a.name).toBe(need * RULES.setup.armyFoodTurns);
    }
  });
});

describe('commander of a disbanded army moves alone', () => {
  const setup = () => {
    const s = smallWorld();
    addArmy(s, 'a1', 'n01', '3,3', { heavyInf: stack(100) });
    return s;
  };
  it('retiring every troop turns Move Army into a character move', async () => {
    const { disbandsArmy } = await import('../src/engine/army');
    const s = setup();
    const cmd = s.characters['cmd-a1']!;
    s.pendingOrders = [o('cmd-a1', 'disband_troops', { troopType: 'heavyInf', count: 100 }), o('cmd-a1', 'move_army', { destination: '9,3' })];
    expect(disbandsArmy(s, cmd)).toBe(true);
    expect(validateOrder(s, 'n01', s.pendingOrders[1]!, { rules: RULES, registry: reg })).toEqual([]);
    const r = resolveTurn(s, { n01: s.pendingOrders }, { rules: RULES, registry: reg });
    expect(r.state.armies.a1).toBeUndefined();
    expect(r.state.characters['cmd-a1']!.hex).toBe('9,3');
  });
  it('775 Disband Army: the army is gone, its baggage lost, and the commander moves alone', () => {
    const s = setup();
    s.armies.a1!.food = 500;
    const r = resolveTurn(s, { n01: [o('cmd-a1', 'disband_army'), o('cmd-a1', 'move_army', { destination: '9,3' })] }, { rules: RULES, registry: reg });
    expect(r.state.armies.a1).toBeUndefined();
    expect(r.state.characters['cmd-a1']!.armyId).toBeUndefined();
    expect(r.state.characters['cmd-a1']!.hex).toBe('9,3');
  });
});
