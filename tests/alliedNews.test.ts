import { describe, expect, it } from 'vitest';
import { addArmy, addCharacter, addPc, setRelation, smallWorld, stack } from './helpers/world';
import { aidPlan } from '../src/engine/ai/support';
import { applyLetters } from '../src/engine/ai/requests';
import { pcUnderSiege } from '../src/engine/economy';
import { knownCommander } from '../src/engine/intel';
import { getDefaultRegistry, validateOrder } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { endTurn } from '../src/engine/turn';
import type { GameState, Order } from '../src/engine/types';
import { hexMarks } from '../src/ui/logic/startingLore';

const registry = getDefaultRegistry(), opts = { rules: RULES, registry };
/** Four free nations (n01 the player) and dark n11, each with a capital and someone in it. */
function world(): GameState {
  const s = smallWorld(4);
  for (const [n, hex] of [['n01', '2,2'], ['n02', '7,7'], ['n03', '0,8'], ['n04', '5,0'], ['n11', '9,0']] as const) {
    addPc(s, hex, n).capital = true;
    addCharacter(s, 'at-' + n, n, hex);
    s.nations[n]!.alliance = n === 'n11' ? 'dark' : 'free';
    s.nations[n]!.gold = 40000;
  }
  for (const n of ['n01', 'n02', 'n03', 'n04']) setRelation(s, n, 'n11', -2);
  s.playerNationId = 'n01';
  return s;
}
const total = (s: GameState, to: string) => aidPlan(s, 'free', RULES, 'n02').filter((g) => g.to === to).reduce((n, g) => n + g.amount, 0);

describe('allied gold is planned by the whole side', () => {
  it('sends about what is missing, however many allies are rich', () => {
    const s = world();
    s.nations.n01!.gold = 0;
    addArmy(s, 'host', 'n01', '2,2', { heavyInf: stack(600) }); // 2400 or so of upkeep
    const sent = total(s, 'n01');
    expect(sent).toBeGreaterThanOrEqual(RULES.ai.aid.minGift);
    s.nations.n01!.gold = 100000;
    expect(total(s, 'n01')).toBe(0);
    s.nations.n01!.gold = 0;
    for (const n of ['n02', 'n03', 'n04']) s.nations[n]!.gold = 400000;
    expect(total(s, 'n01')).toBe(sent); // richer friends do not make the need any greater
  });
  it('backs one fighter a turn, up to a limit', () => {
    const s = world();
    s.nations.n01!.gold = 20000;
    addArmy(s, 'host', 'n01', '8,1', { heavyInf: stack(900) });
    for (const n of ['n02', 'n03', 'n04']) s.nations[n]!.gold = 400000;
    expect(total(s, 'n01')).toBe(RULES.ai.support.maxGift);
  });
  it('gold asked for by letter replaces what was coming unasked', () => {
    const s = world(), home = Object.values(s.pcs).find((p) => p.nationId === 'n01')!.id;
    const gift = (from: string, amount: number): Order => ({ characterId: 'at-' + from, code: 'caravan_transport', params: { fromPcId: 'x', pcId: home, resource: 'gold', amount } });
    const mine = gift('n03', 3000);
    s.letters = [{ id: 1, turn: s.turn, to: 'n03', kind: 'send_gold', hex: '2,2', accepted: true, reply: '', amount: 3000, characterId: 'at-n03', orders: [mine] }];
    const out = applyLetters(s, { n02: [gift('n02', 2000)], n03: [] }, RULES);
    expect(out.n02).toEqual([]);
    expect(out.n03).toEqual([mine]);
  });
});

describe('armies at our settlements', () => {
  it('an ally in the hex is no siege, even if disliked; an enemy is', () => {
    const s = world(), pc = Object.values(s.pcs).find((p) => p.nationId === 'n02')!;
    setRelation(s, 'n01', 'n02', -2);
    addArmy(s, 'friend', 'n01', '7,7', { heavyInf: stack(300) });
    expect(pcUnderSiege(s, pc, RULES)).toBe(false);
    addArmy(s, 'foe', 'n11', '7,7', { heavyInf: stack(300) });
    expect(pcUnderSiege(s, pc, RULES)).toBe(true);
  });
  it('the settlement names the commander to every ally', () => {
    const s = world();
    const foe = addArmy(s, 'foe', 'n11', '7,7', { heavyInf: stack(300) });
    expect(knownCommander(s, 'n01', foe)?.id).toBe(foe.commanderId);
    foe.hex = '4,4';
    expect(knownCommander(s, 'n01', foe)).toBeUndefined();
    foe.hex = '7,7';
    const r = endTurn(s);
    for (const n of ['n01', 'n02', 'n03']) expect(r.state.characterSightings?.[n]?.[foe.commanderId]).toMatchObject({ hex: '7,7', source: 'settlement' });
    expect(r.reports.n01!.entries.some((e) => /reports an army of .* led by/.test(e.text))).toBe(true);
    expect(r.state.characterSightings?.n11?.[foe.commanderId]).toBeUndefined();
  });
});

describe('food bought or sent by a commander', () => {
  const buy = (foodTo?: string) => {
    const s = world(), army = addArmy(s, 'host', 'n01', '2,2', { heavyInf: stack(300) });
    army.food = 0;
    const o: Order = { characterId: army.commanderId, code: 'market_buy', params: { resource: 'food', amount: 200, ...(foodTo ? { foodTo } : {}) } };
    expect(validateOrder(s, 'n01', o, opts)).toEqual([]);
    s.pendingOrders = [o];
    return endTurn(s).reports.n01!.entries.find((e) => e.orderCode === 'market_buy')!;
  };
  it('goes to the baggage, as the rulebook says, or to the stores when told to', () => {
    expect(buy().text).toMatch(/loaded by the army/);
    expect(buy('army').text).toMatch(/loaded by the army/);
    expect(buy('pc').text).not.toMatch(/loaded/);
  });
  it('caravans fill the stores unless told to supply the army there', () => {
    for (const foodTo of ['army', undefined]) {
      const s = world(), farm = addPc(s, '4,4', 'n01'), home = Object.values(s.pcs).find((p) => p.nationId === 'n01' && p.capital)!;
      const army = addArmy(s, 'host', 'n01', '2,2', { heavyInf: stack(300) });
      farm.stores = { food: 1000 };
      s.pendingOrders = [{ characterId: army.commanderId, code: 'caravan_transport', params: { fromPcId: farm.id, pcId: home.id, resource: 'food', amount: 200, ...(foodTo ? { foodTo } : {}) } }];
      const e = endTurn(s).reports.n01!.entries.find((x) => x.orderCode === 'caravan_transport')!;
      expect(e.success).toBe(true);
      expect(/loaded by the army/.test(e.text)).toBe(foodTo === 'army');
    }
  });
});

describe('marks on the map', () => {
  it('shows the pending encounter and people revealed by magic last turn, near or exact', () => {
    const s = world();
    s.encounters = { n01: { hex: '2,2', characterId: 'at-n01', index: 0, stage: 'riddle' } };
    const seen = (near?: number) => ({ id: 'at-n11', name: 'Foe', nationId: 'n11', hex: '4,4', turn: s.turn - 1, source: 'magic' as const, ...(near ? { near } : {}) });
    s.characterSightings = { n01: { 'at-n11': seen(1) } };
    expect(hexMarks(s)['2,2']?.[0]).toMatchObject({ kind: 'encounter' });
    expect(hexMarks(s)['4,4']?.[0]).toMatchObject({ kind: 'character', exact: false });
    s.characterSightings.n01!['at-n11'] = seen();
    expect(hexMarks(s)['4,4']?.[0]).toMatchObject({ exact: true });
    s.turn++;
    expect(hexMarks(s)['4,4']).toBeUndefined();
  });
});
