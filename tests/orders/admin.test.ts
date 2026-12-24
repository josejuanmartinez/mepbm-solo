import { describe, expect, it } from 'vitest';
import { newGame } from '../helpers/fixtureData';
import { createRegistry, nextCharacterIdentity, validateOrder } from '../../src/engine/orders';
import { characterLimitForTurn, RULES } from '../../src/engine/rules';
import { resolveTurn } from '../../src/engine/turn';
import type { Character, GameState, Order, OrdersByNation } from '../../src/engine/types';

const fresh = (): GameState => newGame('scenario-a', 'n01', 11);
const opts = { rules: RULES, registry: createRegistry() };
const run = (s: GameState, orders: Order[], rules = RULES) => resolveTurn(s, { n01: orders } as OrdersByNation, { ...opts, rules });
const odds = (p: number) => ({ ...RULES, command: { ...RULES.command, relations: { ...RULES.command.relations, minChance: p, maxChance: p } } });
const SURE = odds(100);
const NEVER = odds(0);

function capital(s: GameState): { pcId: string; hex: string; atCapital: Character[] } {
  const pc = Object.values(s.pcs).find((p) => p.nationId === 'n01' && p.capital)!;
  return { pcId: pc.id, hex: pc.hex, atCapital: Object.values(s.characters).filter((c) => c.nationId === 'n01' && c.hex === pc.hex) };
}

describe('admin orders', () => {
  it('180 and 185 change relations by one level within the allegiance limits; 300 requires the capital', () => {
    const s = fresh();
    s.nations.n01!.relations.n11 = -2;
    const rel = (code: string, nationId = 'n11') => ({ characterId: 'c0101', code, params: { nationId } });
    s.nations.n01!.relations.n11 = -1;
    expect(run(s, [rel('185')], SURE).state.nations.n01!.relations.n11).toBe(-2);
    s.nations.n01!.relations.n11 = -2;
    const check = (st: GameState, o: Order) => validateOrder(st, 'n01', o, opts).join();
    expect(check(s, rel('185'))).toMatch(/already hate/);
    // an opposing nation can never be improved
    expect(check(s, rel('180'))).toMatch(/opponents cannot be improved/);
    // a same-allegiance nation starts tolerant: one step to friendly, never worsened
    expect(s.nations.n01!.relations.n02).toBe(RULES.setup.relations.sameAlliance);
    expect(run(s, [rel('180', 'n02')], SURE).state.nations.n01!.relations.n02).toBe(2);
    expect(check(s, rel('185', 'n02'))).toMatch(/allies cannot be worsened/);
    // an uncommitted neutral: any level, both ways
    const neutral = Object.keys(s.nations).find((id) => s.nations[id]!.alliance === 'neutral' && !s.nations[id]!.committedAlliance)!;
    s.nations.n01!.relations[neutral] = 1;
    expect(check(s, rel('180', neutral))).toBe('');
    s.nations.n01!.relations[neutral] = -1;
    expect(check(s, rel('185', neutral))).toBe('');
    const away = run(s, [{ characterId: 'c0103', code: '300', params: { rate: 99 } }]);
    expect(away.state.nations.n01!.taxRate).toBe(s.nations.n01!.taxRate);
  });

  it('185 fails when the command roll fails', () => {
    const s = fresh();
    const r = run(s, [{ characterId: 'c0101', code: '185', params: { nationId: 'n11' } }], NEVER);
    expect(r.state.nations.n01!.relations.n11).toBe(s.nations.n01!.relations.n11);
  });

  it('725 accepts a named recruit and assigns spare points to command', () => {
    const s = fresh();
    const id = nextCharacterIdentity(s, 'n01').id;
    const params = { name: 'Aranor', gender: 'f', pcId: capital(s).pcId, agent: 10, mage: 10 };
    const recruit = (agent: number) => run(s, [{ characterId: 'c0101', code: '725', params: { ...params, agent } }]);
    expect(recruit(10).state.characters[id]).toMatchObject({
      name: 'Aranor', gender: 'f', ranks: { command: 10, agent: 10, mage: 10, emissary: 0 },
    });
    expect(recruit(30).state.characters[id]).toBeUndefined();
  });

  it('set_tax changes the tax rate', () => {
    const r = run(fresh(), [{ characterId: 'c0101', code: 'set_tax', params: { rate: 60 } }]);
    expect(r.state.nations.n01!.taxRate).toBe(60);
    expect(r.reports.n01!.entries.find((e) => e.orderCode === 'set_tax')).toMatchObject({ success: true, phase: 'admin' });
  });

  it('948 caravans carry gold treasury to treasury with a fee, and the recipient is told', () => {
    const s = fresh();
    const base = run(s, []).state;
    const to = Object.values(s.pcs).find((p) => p.nationId === 'n02' && p.capital)!;
    const r = run(s, [{ characterId: 'c0101', code: 'caravan_transport', params: { fromPcId: capital(s).pcId, pcId: to.id, resource: 'gold', amount: 1000 } }]);
    const fee = 1000 * RULES.economy.transport.feePercent / 100;
    expect(r.state.nations.n01!.gold).toBe(base.nations.n01!.gold - 1000 - fee);
    expect(r.state.nations.n02!.gold).toBe(base.nations.n02!.gold + 1000);
    expect(r.reports.n02!.entries.some((e) => e.data?.received === true && /delivered 1000 gold/.test(e.text))).toBe(true);
    expect(r.reports.n03!.entries.some((e) => e.data?.received === true)).toBe(false);
  });

  it('948 carries products to a foreign PC; gold needs the capital; hidden foreign PCs take only gold', () => {
    const s = fresh();
    const cap = s.pcs[capital(s).pcId]!;
    cap.stores = { ...cap.stores, timber: 500 };
    const to = Object.values(s.pcs).find((p) => p.nationId === 'n02' && !p.capital)!;
    const before = run(s, []).state.pcs[to.id]!.stores?.timber ?? 0; // with what it makes itself this turn
    const order = (params: Record<string, string | number>, who = 'c0101'): Order => ({ characterId: who, code: 'caravan_transport', params: { fromPcId: cap.id, pcId: to.id, resource: 'timber', amount: 100, ...params } });
    const r = run(s, [order({})]);
    expect(r.state.pcs[to.id]!.stores?.timber).toBe(before + 100);
    expect(r.reports.n02!.entries.some((e) => e.data?.received === true)).toBe(true);
    const away = Object.values(s.characters).find((c) => c.nationId === 'n01' && c.hex !== cap.hex)!;
    expect(validateOrder(s, 'n01', order({ resource: 'gold' }, away.id), opts).join()).toMatch(/capital/);
    to.hidden = true;
    expect(validateOrder(s, 'n01', order({}), opts).join()).toMatch(/only gold/);
    expect(validateOrder(s, 'n01', order({ resource: 'gold', amount: 5000 }), opts).join()).toMatch(/capital to capital/);
    const seat = Object.values(s.pcs).find((p) => p.nationId === 'n02' && p.capital)!;
    seat.hidden = true;
    expect(validateOrder(s, 'n01', order({ pcId: seat.id, resource: 'gold', amount: 10 }), opts).join()).toMatch(/at least/);
  });

  it('947 gathers a percentage from every other own PC into the destination, minus the fee', () => {
    const s = fresh();
    const cap = s.pcs[capital(s).pcId]!;
    const others = Object.values(s.pcs).filter((p) => p.nationId === 'n01' && p.id !== cap.id);
    for (const p of others) p.stores = { ...p.stores, ore: 100 };
    const start = cap.stores?.ore ?? 0;
    const r = run(s, [{ characterId: 'c0101', code: 'nation_transport', params: { pcId: cap.id, resource: 'ore', percent: 50 } }]);
    const e = r.reports.n01!.entries.find((x) => x.orderCode === 'nation_transport')!;
    expect(e.success).toBe(true);
    expect(e.data?.amount).toBe(50 * others.length);
    for (const p of others) expect(r.state.pcs[p.id]!.stores?.ore).toBeLessThanOrEqual(100 - 50 - 5 + 100);
    expect(r.state.pcs[cap.id]!.stores?.ore).toBeGreaterThanOrEqual(start + 50 * others.length - 1);
  });

  it('name_character creates a placeholder-named character at the PC and charges the cost', () => {
    const s = fresh();
    s.nations.n01!.gold = 200_000; // no forced tax rise muddying the comparison
    const cap = capital(s);
    const namer = cap.atCapital[0]!;
    const expected = nextCharacterIdentity(s, 'n01');
    expect(expected.id).toMatch(/^c01\d\d$/);
    expect(expected.name).toBe(`Character 01-${expected.id.slice(3)}`);
    const base = run(s, []).state;
    const r = run(s, [{ characterId: namer.id, code: 'name_character', params: { pcId: cap.pcId, rank: 'agent' } }]);
    const c = r.state.characters[expected.id]!;
    expect(c).toMatchObject({ name: expected.name, nationId: 'n01', hex: cap.hex, status: 'active', createdTurn: s.turn + 1 });
    expect(c.ranks.agent).toBe(RULES.characters.newCharacterRank);
    expect(r.state.nations.n01!.gold).toBe(base.nations.n01!.gold - RULES.characters.nameCost);
  });

  it('name_character: one per turn, and the character limit counts hostages', () => {
    const s = fresh();
    const cap = capital(s);
    expect(cap.atCapital.length).toBeGreaterThanOrEqual(2);
    const [a, b] = cap.atCapital as [Character, Character];
    const two = run(s, [
      { characterId: a.id, code: 'name_character', params: { pcId: cap.pcId, rank: 'mage' } },
      { characterId: b.id, code: 'name_character', params: { pcId: cap.pcId, rank: 'mage' } },
    ]);
    const results = two.reports.n01!.entries.filter((e) => e.orderCode === 'name_character').map((e) => e.success);
    expect(results.sort()).toEqual([false, true]);

    // fill up to the limit with a captive (hostage) among them
    const t = fresh();
    const limit = characterLimitForTurn(RULES, t.turn);
    let i = 0;
    while (Object.values(t.characters).filter((c) => c.nationId === 'n01' && c.status !== 'dead').length < limit) {
      const id = `cx${i++}`;
      t.characters[id] = { ...a, id, hex: '0,0', status: i === 1 ? 'captive' : 'active', captorNationId: 'n11', armyId: undefined } as Character;
      if (i !== 1) delete t.characters[id]!.captorNationId;
    }
    const full = run(t, [{ characterId: a.id, code: 'name_character', params: { pcId: cap.pcId, rank: 'mage' } }]);
    const e = full.reports.n01!.entries.find((x) => x.orderCode === 'name_character')!;
    expect(e.success).toBe(false);
    expect(e.text).toMatch(/character limit/);
  });

  it('name_character must be at the PC', () => {
    const s = fresh();
    const cap = capital(s);
    const away = Object.values(s.characters).find((c) => c.nationId === 'n01' && c.hex !== cap.hex)!;
    const r = run(s, [{ characterId: away.id, code: 'name_character', params: { pcId: cap.pcId, rank: 'mage' } }]);
    expect(r.reports.n01!.entries.find((x) => x.orderCode === 'name_character')!.text).toMatch(/must be at/);
  });

  it('retire_character removes the character; army commanders cannot retire', () => {
    const s = fresh();
    const commander = Object.values(s.characters).find((c) => c.nationId === 'n01' && c.armyId)!;
    const free = Object.values(s.characters).find((c) => c.nationId === 'n01' && !c.armyId)!;
    const r = run(s, [
      { characterId: free.id, code: 'retire_character', params: {} },
      { characterId: commander.id, code: 'retire_character', params: {} },
    ]);
    expect(r.state.characters[free.id]).toBeUndefined();
    expect(r.state.characters[commander.id]).toBeDefined();
    const fail = r.reports.n01!.entries.find((x) => x.orderCode === 'retire_character' && x.success === false)!;
    expect(fail.text).toMatch(/commands/);
  });

  it('a retired character\'s later orders fail', () => {
    const s = fresh();
    const free = Object.values(s.characters).find((c) => c.nationId === 'n01' && !c.armyId)!;
    const r = run(s, [
      { characterId: free.id, code: 'retire_character', params: {} },
      { characterId: free.id, code: 'market_sell', params: { resource: 'food', amount: 10 } },
    ]);
    expect(r.reports.n01!.entries.find((x) => x.orderCode === 'market_sell')).toMatchObject({ success: false });
  });
});
