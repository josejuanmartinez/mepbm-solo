import { describe, expect, it } from 'vitest';
import { newGame } from '../../src/engine/data';
import { createRegistry, nextCharacterIdentity } from '../../src/engine/orders';
import { characterLimitForTurn, RULES } from '../../src/engine/rules';
import { resolveTurn } from '../../src/engine/turn';
import type { Character, GameState, Order, OrdersByNation } from '../../src/engine/types';

const fresh = (): GameState => newGame('scenario-a', 'n01', 11);
const opts = { rules: RULES, registry: createRegistry() };
const run = (s: GameState, orders: Order[]) => resolveTurn(s, { n01: orders } as OrdersByNation, opts);

function capital(s: GameState): { pcId: string; hex: string; atCapital: Character[] } {
  const pc = Object.values(s.pcs).find((p) => p.nationId === 'n01' && p.capital)!;
  return { pcId: pc.id, hex: pc.hex, atCapital: Object.values(s.characters).filter((c) => c.nationId === 'n01' && c.hex === pc.hex) };
}

describe('admin orders', () => {
  it('set_tax changes the tax rate', () => {
    const r = run(fresh(), [{ characterId: 'c0101', code: 'set_tax', params: { rate: 60 } }]);
    expect(r.state.nations.n01!.taxRate).toBe(60);
    expect(r.reports.n01!.entries.find((e) => e.orderCode === 'set_tax')).toMatchObject({ success: true, phase: 'admin' });
  });

  it('transfer_gold moves gold and informs the recipient', () => {
    const s = fresh();
    const base = run(s, []).state;
    const r = run(s, [{ characterId: 'c0101', code: 'transfer_gold', params: { nationId: 'n02', amount: 1234 } }]);
    expect(r.state.nations.n01!.gold).toBe(base.nations.n01!.gold - 1234);
    expect(r.state.nations.n02!.gold).toBe(base.nations.n02!.gold + 1234);
    expect(r.reports.n02!.entries.some((e) => /Received 1234 gold/.test(e.text))).toBe(true);
    // third parties learn nothing
    expect(r.reports.n03!.entries.some((e) => /1234/.test(e.text))).toBe(false);
  });

  it('transfer_gold fails when the treasury is short', () => {
    const s = fresh();
    const r = run(s, [{ characterId: 'c0101', code: 'transfer_gold', params: { nationId: 'n02', amount: s.nations.n01!.gold + 1 } }]);
    expect(r.reports.n01!.entries.find((e) => e.orderCode === 'transfer_gold')).toMatchObject({ success: false });
  });

  it('set_relation sets relations', () => {
    const r = run(fresh(), [{ characterId: 'c0101', code: 'set_relation', params: { nationId: 'n11', relation: 1 } }]);
    expect(r.state.nations.n01!.relations.n11).toBe(1);
  });

  it('name_character creates a placeholder-named character at the PC and charges the cost', () => {
    const s = fresh();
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
