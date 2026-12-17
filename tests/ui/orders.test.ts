import { describe, expect, it } from 'vitest';
import { getDefaultRegistry } from '../../src/engine/orders';
import { RULES } from '../../src/engine/rules';
import { visibleHexes } from '../../src/engine/state';
import type { Order } from '../../src/engine/types';
import {
  charactersWithoutOrders,
  cleanParams,
  describeParams,
  extendPath,
  nextInCycle,
  orderSlots,
  ordersForCharacter,
  ordersSummary,
  paramCandidates,
  previewRoute,
  setCharacterOrder,
} from '../../src/ui/logic/orders';
import { addArmy, addCharacter, addPc, smallWorld, stack } from '../helpers/world';

const registry = getDefaultRegistry();

function world() {
  const s = smallWorld();
  s.playerNationId = 'n01';
  const me = addCharacter(s, 'c0101', 'n01', '0,0', 50);
  const friend = addCharacter(s, 'c0102', 'n01', '2,0', 10);
  const foeNear = addCharacter(s, 'c1101', 'n11', '1,0', 10);
  const foeFar = addCharacter(s, 'c1102', 'n11', '9,9', 10);
  return { s, me, friend, foeNear, foeFar };
}

describe('order catalogue for a character', () => {
  it('groups orders by phase and hides rank-blocked ones unless asked', () => {
    const { me } = world();
    const groups = ordersForCharacter(me, registry, RULES);
    const codes = groups.flatMap((g) => g.orders.map((o) => o.info.code));
    expect(codes).toContain('move_character');
    expect(codes).not.toContain('scout_hex'); // agent rank 0
    expect(groups[0]!.phase).toBe('admin');
    const all = ordersForCharacter(me, registry, RULES, true).flatMap((g) => g.orders);
    const scout = all.find((o) => o.info.code === 'scout_hex');
    expect(scout?.unavailable).toMatch(/needs agent/);
  });

  it('gives champions three slots', () => {
    const { me } = world();
    expect(orderSlots(RULES, me)).toBe(RULES.limits.ordersPerCharacter);
    expect(orderSlots(RULES, { ...me, champion: true })).toBe(RULES.limits.championOrdersPerCharacter);
  });
});

describe('param candidates', () => {
  it('offers own characters (not self) and only visible foreign ones, nearest first', () => {
    const { s, me } = world();
    const ctx = { state: s, nationId: 'n01', character: me, visible: visibleHexes(s, 'n01'), orderCode: 'challenge' };
    const own = paramCandidates({ ...ctx, orderCode: 'transfer_artifact' }, { name: 'characterId', type: 'characterId', owner: 'own' })!;
    expect(own.map((c) => c.value)).toEqual(['c0102']);
    const other = paramCandidates(ctx, { name: 'characterId', type: 'characterId', owner: 'other' })!;
    expect(other.map((c) => c.value)).toEqual(['c1101']); // c1102 is out of sight
    expect(other[0]!.label).toContain('0201');
  });

  it('limits diplomacy targets to uncommitted neutrals and maps enums', () => {
    const { s, me } = world();
    const ctx = { state: s, nationId: 'n01', character: me, visible: {}, orderCode: 'diplomacy' };
    const nations = paramCandidates(ctx, { name: 'nationId', type: 'nationId', owner: 'other' })!;
    expect(nations.length).toBeGreaterThan(0);
    for (const n of nations) {
      expect(s.nations[n.value]!.alliance).toBe('neutral');
      expect(s.nations[n.value]!.committedAlliance).toBeUndefined();
    }
    const e = paramCandidates(ctx, { name: 'troopType', type: 'enum', values: ['heavyCav', 'hit_and_run'] })!;
    expect(e).toEqual([
      { value: 'heavyCav', label: 'Heavy Cav' },
      { value: 'hit_and_run', label: 'Hit and run' },
    ]);
    expect(paramCandidates(ctx, { name: 'hex', type: 'hexId' })).toBeNull();
  });

  it('offers own PCs for owner=own and known spells for cast_spell', () => {
    const { s, me } = world();
    addPc(s, '0,1', 'n01');
    addPc(s, '9,9', 'n11');
    const ctx = { state: s, nationId: 'n01', character: me, visible: visibleHexes(s, 'n01'), orderCode: 'improve_pc' };
    expect(paramCandidates(ctx, { name: 'pcId', type: 'pcId', owner: 'own' })!.map((c) => c.value)).toEqual(['pc-0,1']);
    const spellId = Object.keys(s.spells)[0]!;
    me.spells = [spellId];
    const spells = paramCandidates({ ...ctx, orderCode: 'cast_spell' }, { name: 'spellId', type: 'spellId' })!;
    expect(spells.map((x) => x.value)).toEqual([spellId]);
  });
});

describe('route preview', () => {
  it('previews a character destination route with costs', () => {
    const { s, me } = world();
    const order: Order = { characterId: me.id, code: 'move_character', params: { destination: '3,0' } };
    const p = previewRoute(s, me, order, RULES)!;
    expect(p.error).toBeUndefined();
    expect(p.route).toEqual(['0,0', '1,0', '2,0', '3,0']);
    expect(p.fullCost).toBe(3 * RULES.movement.characterCost.plains!);
    expect(p.allowance).toBe(RULES.movement.characterPoints);
    expect(p.outOfPoints).toBe(false);
  });

  it('flags routes beyond the allowance and previews army moves', () => {
    const { s, me } = world();
    const far: Order = { characterId: me.id, code: 'move_character', params: { path: ['1,0', '2,0', '3,0', '4,0', '5,0', '6,0', '7,0', '8,0'] } };
    const p = previewRoute(s, me, far, RULES)!;
    expect(p.outOfPoints).toBe(true);
    expect(p.reachable.length).toBeLessThan(8);
    const army = addArmy(s, 'army011', 'n01', '0,5', { heavyInf: stack(100) });
    const cmd = s.characters[army.commanderId]!;
    const ap = previewRoute(s, cmd, { characterId: cmd.id, code: 'move_army', params: { destination: '2,5' } }, RULES)!;
    expect(ap.route[0]).toBe('0,5');
    expect(ap.route[ap.route.length - 1]).toBe('2,5');
    expect(previewRoute(s, me, { characterId: me.id, code: 'move_army', params: { destination: '2,5' } }, RULES)!.error).toMatch(/does not command/);
    expect(previewRoute(s, me, { characterId: me.id, code: 'move_character', params: {} }, RULES)).toBeNull();
  });

  it('extends a path, filling gaps with the cheapest route', () => {
    const { s, me } = world();
    expect(extendPath(s, me, 'move_character', [], '1,0', RULES)).toEqual(['1,0']);
    const p = extendPath(s, me, 'move_character', ['1,0'], '4,0', RULES);
    expect(p).toEqual(['1,0', '2,0', '3,0', '4,0']);
  });
});

describe('pending orders & summary', () => {
  it('sets and clears slots per character', () => {
    const a: Order = { characterId: 'x', code: 'hide', params: {} };
    const b: Order = { characterId: 'x', code: 'guard', params: {} };
    const o: Order = { characterId: 'y', code: 'hide', params: {} };
    let p = setCharacterOrder([o], 'x', 0, a);
    p = setCharacterOrder(p, 'x', 1, b);
    expect(p.filter((q) => q.characterId === 'x').map((q) => q.code)).toEqual(['hide', 'guard']);
    p = setCharacterOrder(p, 'x', 0, { ...a, code: 'scout_area' });
    expect(p.filter((q) => q.characterId === 'x').map((q) => q.code)).toEqual(['scout_area', 'guard']);
    p = setCharacterOrder(p, 'x', 0, null);
    expect(p.filter((q) => q.characterId === 'x').map((q) => q.code)).toEqual(['guard']);
    expect(p).toContain(o);
  });

  it('cleans empty params', () => {
    expect(cleanParams({ a: '', b: [], c: undefined, d: 0, e: false, f: ['1,1'], g: Number.NaN })).toEqual({ d: 0, e: false, f: ['1,1'] });
  });

  it('summarises orders with warnings and finds idle characters', () => {
    const { s, me, friend } = world();
    s.pendingOrders = [{ characterId: me.id, code: 'move_character', params: { destination: '3,0' } }];
    const rows = ordersSummary(s, registry, RULES);
    const mine = rows.find((r) => r.character.id === me.id)!;
    expect(mine.orders[0]!.errors).toEqual([]);
    expect(mine.orders[0]!.details).toBe('Destination: 0401');
    expect(mine.warnings[0]).toMatch(/unused order slot/);
    expect(rows.find((r) => r.character.id === friend.id)!.warnings).toContain('no orders');
    expect(rows.some((r) => r.character.nationId !== 'n01')).toBe(false);
    expect(charactersWithoutOrders(s)).toEqual(['c0102']);
    expect(describeParams(s, registry.info('transfer_gold', RULES), { nationId: 'n11', amount: 5 })).toBe(`Recipient: ${s.nations.n11!.name}, Gold: 5`);
  });

  it('cycles through ids', () => {
    expect(nextInCycle([], null)).toBeNull();
    expect(nextInCycle(['a', 'c'], null)).toBe('a');
    expect(nextInCycle(['a', 'c'], 'b')).toBe('c');
    expect(nextInCycle(['a', 'c'], 'c')).toBe('a');
  });
});
