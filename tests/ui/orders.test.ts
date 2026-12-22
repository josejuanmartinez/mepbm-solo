import { families } from '../../src/ui/logic/orderFamilies';
import { describe, expect, it } from 'vitest';
import { orderName, priceFor, probeOrder } from '../../src/ui/logic/orderPicker';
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
  orderProgress,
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
  // foreign characters are only seen as commanders of armies
  addArmy(s, 'foeArmy', 'n11', '1,0', { heavyInf: stack(100) }, { commanderId: 'c1101' });
  foeNear.armyId = 'foeArmy';
  delete s.characters['cmd-foeArmy'];
  const foeFar = addCharacter(s, 'c1102', 'n11', '9,9', 10);
  return { s, me, friend, foeNear, foeFar };
}

describe('order catalogue for a character', () => {
  it('covers every selectable engine order exactly once', () => {
    const hidden = ['drop_food','leave_army','leave_company','respond_encounter','scout_pc'];
    const codes = families.flatMap(f => Object.keys(f.modes));
    expect(codes.sort()).toEqual(registry.list(RULES).map(i => i.code).filter(c => !hidden.includes(c)).sort());
  });
  it('groups orders by phase and hides rank-blocked ones unless asked', () => {
    const { me } = world();
    const groups = ordersForCharacter(me, registry, RULES);
    const codes = groups.flatMap((g) => g.orders.map((o) => o.info.code));
    expect(codes).toContain('move_character');
    expect(codes).not.toContain('reveal_character');
    expect(codes).not.toContain('hide');
    expect(codes).not.toContain('use_hiding_artifact');
    expect(codes).not.toContain('transfer_gold');
    expect(registry.info('move_character', RULES)?.numericCode).toBe(810);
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
  it('offers only the troop types in the army when an order acts on existing troops', () => {
    const { s, me } = world();
    addArmy(s, 'mine', 'n01', '0,0', { heavyInf: stack(100), archers: stack(50), levies: stack(0) }, { commanderId: me.id });
    me.armyId = 'mine';
    const ctx = { state: s, nationId: 'n01', character: me, visible: visibleHexes(s, 'n01') };
    const spec = (code: string) => registry.info(code, RULES)!.params.find((p) => p.name === 'troopType')!;
    const types = (code: string) => paramCandidates({ ...ctx, orderCode: code }, spec(code))!.map((x) => x.value).sort();
    for (const code of ['train_troops', 'equip_troops', 'transfer_troops', 'disband_troops']) expect(types(code)).toEqual(['archers', 'heavyInf']);
    expect(types('recruit')).toHaveLength(6);
  });

  it('offers own characters (not self) and only visible foreign ones, nearest first', () => {
    const { s, me, friend } = world();
    const ctx = { state: s, nationId: 'n01', character: me, visible: visibleHexes(s, 'n01'), orderCode: 'scout_character' };
    // transfer_artifact needs the recipient in the same hex
    expect(paramCandidates({ ...ctx, orderCode: 'transfer_artifact' }, { name: 'characterId', type: 'characterId', owner: 'own' })!).toEqual([]);
    friend.hex = me.hex;
    const own = paramCandidates({ ...ctx, orderCode: 'transfer_artifact' }, { name: 'characterId', type: 'characterId', owner: 'own' })!;
    expect(own.map((c) => c.value)).toEqual(['c0102']);
    // foreign characters (army commanders too) are offered only once scouted
    expect(paramCandidates(ctx, { name: 'characterId', type: 'characterId', owner: 'other' })!).toEqual([]);
    s.intel.n01 = { '1,0': { hex: '1,0', turn: s.turn, characters: [{ id: 'c1101', nationId: s.characters.c1101!.nationId, name: s.characters.c1101!.name }] } } as never;
    const other = paramCandidates(ctx, { name: 'characterId', type: 'characterId', owner: 'other' })!;
    expect(other.map((c) => c.value)).toEqual(['c1101']);
  });

  it('offers other nations for relation orders and maps enums', () => {
    const { s, me } = world();
    const ctx = { state: s, nationId: 'n01', character: me, visible: {}, orderCode: 'upgrade_relations' };
    const nations = paramCandidates(ctx, { name: 'nationId', type: 'nationId', owner: 'other' })!;
    expect(nations.length).toBeGreaterThan(0);
    expect(nations.some((n) => n.value === 'n01')).toBe(false);
    // opponents are listed but locked for an upgrade
    const side = (id: string) => s.nations[id]!.committedAlliance ?? s.nations[id]!.alliance;
    const foe = nations.find((n) => side(n.value) !== side('n01') && side(n.value) !== 'neutral' && side('n01') !== 'neutral');
    if (foe) expect(foe.unavailable).toMatch(/opponents cannot be improved/);
    const e = paramCandidates(ctx, { name: 'troopType', type: 'enum', values: ['heavyCav', 'hit_and_run'] })!;
    expect(e).toEqual([
      { value: 'heavyCav', label: 'Heavy cavalry' },
      { value: 'hit_and_run', label: 'Hit and run' },
    ]);
    expect(paramCandidates(ctx, { name: 'hex', type: 'hexId' })).toBeNull();
  });

  it('offers own PCs for owner=own and known spells for cast_spell', () => {
    const { s, me } = world();
    addPc(s, '0,1', 'n01');
    addPc(s, '9,9', 'n11');
    const ctx = { state: s, nationId: 'n01', character: me, visible: visibleHexes(s, 'n01'), orderCode: 'improve_pc' };
    // PC orders act where the character stands
    expect(paramCandidates(ctx, { name: 'pcId', type: 'pcId', owner: 'own' })!).toEqual([]);
    me.hex = '0,1';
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
    expect(p.costs).toEqual([1, 2, 3].map(n => n * RULES.movement.characterCost.plains!));
    expect(p.fullCost).toBe(3 * RULES.movement.characterCost.plains!);
    expect(p.allowance).toBe(RULES.movement.characterPoints);
    expect(p.outOfPoints).toBe(false);
  });

  it('flags routes beyond the allowance and previews army moves', () => {
    const { s, me } = world();
    const far: Order = { characterId: me.id, code: 'move_character', params: { path: Array.from({ length: 13 }, (_, i) => i % 2 ? '2,0' : '1,0') } };
    const p = previewRoute(s, me, far, RULES)!;
    expect(p.outOfPoints).toBe(true);
    expect(p.reachable.length).toBe(12);
    expect(p.costs).toHaveLength(p.reachable.length);
    expect(p.costs.at(-1)).toBeLessThanOrEqual(p.allowance);
    const army = addArmy(s, 'army011', 'n01', '0,5', { heavyInf: stack(100) });
    const cmd = s.characters[army.commanderId]!;
    const ap = previewRoute(s, cmd, { characterId: cmd.id, code: 'move_army', params: { destination: '2,5' } }, RULES)!;
    expect(ap.costs.at(-1)).toBe(ap.usedCost);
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
    const a: Order = { characterId: 'x', code: 'scout_area', params: {} };
    const b: Order = { characterId: 'x', code: 'guard', params: {} };
    const o: Order = { characterId: 'y', code: 'scout_area', params: {} };
    let p = setCharacterOrder([o], 'x', 0, a);
    p = setCharacterOrder(p, 'x', 1, b);
    expect(p.filter((q) => q.characterId === 'x').map((q) => q.code)).toEqual(['scout_area', 'guard']);
    p = setCharacterOrder(p, 'x', 0, { ...a, code: 'scout_hex' });
    expect(p.filter((q) => q.characterId === 'x').map((q) => q.code)).toEqual(['scout_hex', 'guard']);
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
    expect(describeParams(s, registry.info('market_buy', RULES), { resource: 'food', amount: 5 })).toMatch(/food.*5/i);
  });

  it('requires valid full slots, including champions, and skips captives', () => {
    const { s, me, friend } = world();
    friend.status = 'captive';
    me.champion = true;
    const progress = () => orderProgress(ordersSummary(s, registry, RULES));
    expect(progress()).toMatchObject({ total: 1, missing: 3, complete: false });
    const move = { characterId: me.id, code: 'move_character', params: { destination: '1,0' } };
    s.pendingOrders = [move, move];
    expect(progress()).toMatchObject({ invalid: 1, missing: 1, unfinished: [me.id] });
    s.nations.n01!.gold = 5000;
    addPc(s, me.hex, 'n01');
    const give = { characterId: me.id, code: 'market_buy', params: { resource: 'food', amount: 5 } };
    s.pendingOrders = [move, give, give];
    expect(progress()).toMatchObject({ invalid: 0, missing: 0, ready: 1, complete: true, unfinished: [] });
    s.pendingOrders[0] = { ...move, params: {} };
    expect(progress()).toMatchObject({ invalid: 1, missing: 0, ready: 0, complete: false });
  });

  it('cycles through ids', () => {
    expect(nextInCycle([], null)).toBeNull();
    expect(nextInCycle(['a', 'c'], null)).toBe('a');
    expect(nextInCycle(['a', 'c'], 'b')).toBe('c');
    expect(nextInCycle(['a', 'c'], 'c')).toBe('a');
  });
});

describe('order picker', () => {
  it('hides rulebook codes including ranges and lists', () => {
    for (const info of registry.list(RULES)) expect(orderName(info)).not.toMatch(/^\d/);
    expect(orderName(registry.info('cast_spell', RULES)!)).toBe('Cast Spell');
    expect(orderName(registry.info('recruit', RULES)!)).toBe('Recruit Troops');
  });

  it('finds a usable troop stack and prices the whole stack', () => {
    const { s } = world();
    addPc(s, '0,0', 'n01');
    const army = addArmy(s, 'a', 'n01', '0,0', { heavyInf: stack(5) });
    const character = s.characters[army.commanderId]!;
    const ctx = { character, state: s, orderCode: 'train_troops', nationId: 'n01', visible: visibleHexes(s, 'n01') };
    const info = registry.info(ctx.orderCode, RULES)!;
    s.nations.n01!.gold = 10000;
    expect(probeOrder(ctx, RULES, registry, info, {}).reason).toBeUndefined();
    expect(priceFor(ctx, RULES, info, {})).toEqual({});
    s.nations.n01!.gold = 0;
    expect(probeOrder(ctx, RULES, registry, info, {}).reason).toBeUndefined(); // manoeuvres are free
  });

  it('offers Cast Spell when any known spell can be cast, not only the first', () => {
    const { s } = world();
    addPc(s, '0,0', 'n01');
    const mage = addCharacter(s, 'mg', 'n01', '0,0', 0);
    mage.ranks.mage = 40;
    mage.spells = ['js512', 'js2']; // conjure troops (needs an army) + heal
    mage.health = 60;
    const ctx = { character: mage, state: s, orderCode: 'cast_spell', nationId: 'n01', visible: visibleHexes(s, 'n01') };
    const info = registry.info('cast_spell', RULES)!;
    const probe = probeOrder(ctx, RULES, registry, info, {});
    expect(probe.reason).toBeUndefined();
    expect(probe.params.spellId).toBe('js2');
  });
});
