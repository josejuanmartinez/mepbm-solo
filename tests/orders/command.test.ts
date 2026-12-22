import { describe, expect, it } from 'vitest';
import { armyFoodNeed } from '../../src/engine/army';
import { commandModule, createRegistry, OrderRegistry, recruitCost, validateOrder } from '../../src/engine/orders';
import { RULES } from '../../src/engine/rules';
import { resolveTurn } from '../../src/engine/turn';
import type { GameState, Order, OrdersByNation } from '../../src/engine/types';
import { addArmy, addCharacter, addPc, setStock, smallWorld, stack } from '../helpers/world';

const reg = new OrderRegistry().use(commandModule);
const opts = { rules: RULES, registry: reg };
const run = (s: GameState, orders: OrdersByNation) => resolveTurn(s, orders, opts);
const o = (characterId: string, code: string, params: Order['params'] = {}): Order => ({ characterId, code, params });
const H = '3,3';
const C = RULES.command;

describe('create army & recruit', () => {
  it('creates an army at an own PC and recruits into it, paying gold and resources', () => {
    const s = smallWorld();
    addPc(s, H, 'n01', 'town');
    addCharacter(s, 'cmd', 'n01', H, 30);
    const before = structuredClone(s.nations.n01!);
    const r = run(s, { n01: [o('cmd', 'create_army', { troopType: 'heavyCav', count: 100 })] });
    const army = Object.values(r.state.armies).find((a) => a.nationId === 'n01')!;
    expect(army.id).toBe('army011');
    expect(army.name).toBe('Army 01-1');
    expect(army.hex).toBe(H);
    expect(army.commanderId).toBe('cmd');
    expect(r.state.characters.cmd!.armyId).toBe(army.id);
    expect(army.troops.heavyCav).toEqual({ count: 100, ...C.recruitStats.heavyCav });
    const cost = recruitCost(s, RULES, 'heavyCav', 100);
    const n = r.state.nations.n01!;
    expect(n.gold).toBe(before.gold - cost.gold - C.hireArmy.gold);
    expect(n.resources.mounts).toBe(before.resources.mounts - (cost.mounts ?? 0));
    expect(n.resources.ore).toBe(before.resources.ore - (cost.ore ?? 0));
    expect(cost.mounts).toBe(100 * RULES.troops.cost.heavyCav.mounts!);
  });

  it('validation: own PC, command rank, PC size, resources', () => {
    const s = smallWorld();
    addPc(s, H, 'n01', 'camp');
    addPc(s, '5,5', 'n11', 'city');
    addCharacter(s, 'weak', 'n01', H, C.minCommandRank - 1);
    addCharacter(s, 'away', 'n01', '5,5', 50);
    const hire = { troopType: 'levies', count: 100 };
    expect(validateOrder(s, 'n01', o('weak', 'create_army', hire), opts).join()).toMatch(/command rank/);
    expect(validateOrder(s, 'n01', o('weak', 'create_army', hire), opts).join()).toMatch(/too small/);
    expect(validateOrder(s, 'n01', o('away', 'create_army', hire), opts).join()).toMatch(/not at an own population center/);
    expect(validateOrder(s, 'n01', o('weak', 'create_army', { troopType: 'levies', count: 50 }), opts).join()).toMatch(/at least 100/);
    addArmy(s, 'A', 'n01', '5,5', { heavyInf: stack(10) });
    expect(validateOrder(s, 'n01', o('cmd-A', 'recruit', { troopType: 'heavyInf', count: 5 }), opts).join()).toMatch(/not at an own population center/);
    s.armies.A!.hex = H;
    s.characters['cmd-A']!.hex = H;
    s.pcs[`pc-${H}`]!.size = 'village';
    // village: 200 recruits a turn, whatever the troop type
    expect(validateOrder(s, 'n01', o('cmd-A', 'recruit', { troopType: 'heavyInf', count: 201 }), opts).join()).toMatch(/only 200 troops/);
    expect(validateOrder(s, 'n01', o('cmd-A', 'recruit', { troopType: 'levies', count: 200 }), opts)).toEqual([]);
    expect(validateOrder(s, 'n01', o('cmd-A', 'recruit', { troopType: 'levies', count: 201 }), opts).join()).toMatch(/only 200 troops/);
    setStock(s, 'n01', 'mounts', 3);
    expect(validateOrder(s, 'n01', o('cmd-A', 'recruit', { troopType: 'lightCav', count: 10 }), opts).join()).toMatch(/mounts/);
    expect(validateOrder(s, 'n01', o('cmd-A', 'recruit', { troopType: 'lightInf', count: 10 }), opts)).toEqual([]);
  });

  it('goods ordered from the caravans at the same PC count while orders are written', () => {
    const s = smallWorld();
    addPc(s, H, 'n01', 'village');
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(10) });
    setStock(s, 'n01', 'mounts', 3);
    const recruit = o('cmd-A', 'recruit', { troopType: 'lightCav', count: 10 });
    expect(validateOrder(s, 'n01', recruit, opts).join()).toMatch(/mounts/);
    s.pendingOrders = [o('cmd-A', 'market_buy', { resource: 'mounts', amount: 50 })];
    expect(validateOrder(s, 'n01', recruit, opts)).toEqual([]);
  });

  it('the PC recruit cap is shared by all recruit orders of the turn', () => {
    const s = smallWorld();
    addPc(s, H, 'n01', 'village');
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(10) });
    addArmy(s, 'B', 'n01', H, { heavyInf: stack(10) });
    // village: one army's levies use up most of the recruits; the other army gets only what is left (rulebook: never more in total)
    const all = RULES.troops.recruitsBySize.village;
    const r = run(s, { n01: [o('cmd-A', 'recruit', { troopType: 'levies', count: all - 10 }), o('cmd-B', 'recruit', { troopType: 'levies', count: all })] });
    const got = r.reports.n01!.entries.filter((e) => e.orderCode === 'recruit' && e.success).map((e) => Number(e.data?.count));
    expect(got.reduce((a, b) => a + b, 0)).toBe(all);
    expect(r.reports.n01!.entries.filter((e) => e.orderCode === 'recruit').every((e) => e.success)).toBe(true);
    // and while orders are written, the second commander is told so
    s.pendingOrders = [o('cmd-A', 'recruit', { troopType: 'levies', count: all })];
    expect(validateOrder(s, 'n01', s.pendingOrders[0]!, opts)).toEqual([]);
    expect(validateOrder(s, 'n01', o('cmd-B', 'recruit', { troopType: 'heavyInf', count: 10 }), opts).join()).toMatch(/no recruits left/);
    // a third order finds nothing left
    const s2 = smallWorld();
    addPc(s2, H, 'n01', 'village');
    addArmy(s2, 'A', 'n01', H, { heavyInf: stack(10) });
    addArmy(s2, 'B', 'n01', H, { heavyInf: stack(10) });
    const r2 = run(s2, { n01: [o('cmd-A', 'recruit', { troopType: 'levies', count: all }), o('cmd-B', 'recruit', { troopType: 'levies', count: 5 })] });
    expect(r2.reports.n01!.entries.filter((e) => e.orderCode === 'recruit').map((e) => e.success).sort()).toEqual([false, true]);
  });

  it('merges recruits with existing stacks (weighted quality)', () => {
    const s = smallWorld();
    addPc(s, H, 'n01', 'city');
    addArmy(s, 'A', 'n01', H, { heavyInf: { count: 100, training: 60, weapons: 60, armor: 60 } });
    const r = run(s, { n01: [o('cmd-A', 'recruit', { troopType: 'heavyInf', count: 100 })] });
    const st = r.state.armies.A!.troops.heavyInf!;
    expect(st.count).toBe(200);
    expect(st.training).toBe(Math.round((60 + C.recruitStats.heavyInf.training) / 2));
  });
});

describe('train, equip, ships', () => {
  it('manoeuvres are free: army +1-5 training on every type (capped at 100)', () => {
    const s = smallWorld();
    addArmy(s, 'A', 'n01', H, { heavyInf: { count: 100, training: C.trainMax - 3, weapons: 10, armor: 10 }, archers: stack(50, 20) });
    const baseline = run(s, { n01: [] }).state.nations.n01!.gold;
    const r = run(s, { n01: [o('cmd-A', 'train_troops')] });
    const a = r.state.armies.A!;
    expect(a.troops.heavyInf!.training).toBeLessThanOrEqual(C.trainMax);
    expect(a.troops.heavyInf!.training).toBeGreaterThan(C.trainMax - 3);
    expect(a.troops.archers!.training).toBeGreaterThanOrEqual(20 + C.manoeuvres.army[0]);
    expect(a.troops.archers!.training).toBeLessThanOrEqual(20 + C.manoeuvres.army[1]);
    expect(r.state.nations.n01!.gold).toBe(baseline); // no charge for manoeuvres
  });

  it('equip needs an own PC and pays resources', () => {
    const s = smallWorld();
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(100, 20) });
    expect(validateOrder(s, 'n01', o('cmd-A', 'equip_troops', { troopType: 'heavyInf', item: 'armor' }), opts).join()).toMatch(/own population center/);
    addPc(s, H, 'n01', 'town');
    const before = structuredClone(s.nations.n01!.resources);
    const r = run(s, { n01: [o('cmd-A', 'equip_troops', { troopType: 'heavyInf', item: 'armor' })] });
    expect(r.state.armies.A!.troops.heavyInf!.armor).toBe(20 + C.equipGain);
    expect(r.state.nations.n01!.resources.leather).toBe(before.leather - 100 * C.equipCost.armor.leather!);
  });

  it('build_ships needs docks and is capped per turn', () => {
    const s = smallWorld();
    addPc(s, H, 'n01', 'town', 'none', 'port');
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(100) });
    const max = C.maxShipsByDocks.port;
    expect(validateOrder(s, 'n01', o('cmd-A', 'build_ships', { kind: 'transports', count: max + 1 }), opts).join()).toMatch(/only/);
    const r = run(s, { n01: [o('cmd-A', 'build_ships', { kind: 'transports', count: max })] });
    expect(r.state.armies.A!.navy).toEqual({ warships: 0, transports: max });
    expect(r.state.nations.n01!.resources.timber).toBe(s.nations.n01!.resources.timber - max * C.shipCost.transports.timber!);
    s.pcs[`pc-${H}`]!.docks = 'none';
    expect(validateOrder(s, 'n01', o('cmd-A', 'build_ships', { kind: 'transports', count: 1 }), opts).join()).toMatch(/no docks/);
  });
});

describe('transfers & disbanding', () => {
  it('transfer troops between armies in the same hex', () => {
    const s = smallWorld();
    addArmy(s, 'A', 'n01', H, { heavyInf: { count: 100, training: 50, weapons: 50, armor: 50 } });
    addArmy(s, 'B', 'n01', H, { heavyInf: { count: 100, training: 10, weapons: 10, armor: 10 } });
    addArmy(s, 'X', 'n01', '0,0', { heavyInf: stack(1) });
    expect(validateOrder(s, 'n01', o('cmd-A', 'transfer_troops', { armyId: 'X', troopType: 'heavyInf', count: 1 }), opts).join()).toMatch(/same hex/);
    expect(validateOrder(s, 'n01', o('cmd-A', 'transfer_troops', { armyId: 'B', troopType: 'heavyInf', count: 101 }), opts).join()).toMatch(/only 100/);
    const r = run(s, { n01: [o('cmd-A', 'transfer_troops', { armyId: 'B', troopType: 'heavyInf', count: 40 })] });
    expect(r.state.armies.A!.troops.heavyInf!.count).toBe(60);
    expect(r.state.armies.B!.troops.heavyInf).toEqual({ count: 140, training: 21, weapons: 21, armor: 21 });
  });

  it('disbanding all troops dissolves the army and frees its characters', () => {
    const s = smallWorld();
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(100) });
    const r = run(s, { n01: [o('cmd-A', 'disband_troops', { troopType: 'heavyInf', count: 100 })] });
    expect(r.state.armies.A).toBeUndefined();
    expect(r.state.characters['cmd-A']!.armyId).toBeUndefined();
    expect(r.reports.n01!.entries.some((e) => /dissolved/.test(e.text))).toBe(true);
  });

  it('transfer command to another character in the hex', () => {
    const s = smallWorld();
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(100) });
    addCharacter(s, 'new', 'n01', H, 40);
    addCharacter(s, 'novice', 'n01', H, 0);
    expect(validateOrder(s, 'n01', o('cmd-A', 'transfer_command', { characterId: 'novice' }), opts).join()).toMatch(/command rank/);
    const r = run(s, { n01: [o('cmd-A', 'transfer_command', { characterId: 'new' })] });
    expect(r.state.armies.A!.commanderId).toBe('new');
    expect(r.state.characters.new!.armyId).toBe('A');
    expect(r.state.characters['cmd-A']!.armyId).toBe('A');
  });
});

describe('food', () => {
  const full = createRegistry();

  it('pick up and drop food at an own PC, limited by capacity and stock', () => {
    const s = smallWorld();
    addPc(s, H, 'n01', 'town');
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(100) }, { food: 0 });
    const cap = 100 * C.foodCarryPerTroop;
    expect(validateOrder(s, 'n01', o('cmd-A', 'pick_up_food', { amount: cap + 1 }), opts).join()).toMatch(/carry only/);
    const r = run(s, { n01: [o('cmd-A', 'pick_up_food', { amount: 500 })] });
    expect(r.state.armies.A!.food).toBe(500);
    // the army at an own PC also eats its ration from the stores (economy phase)
    expect(r.state.nations.n01!.resources.food).toBe(s.nations.n01!.resources.food - 500 - armyFoodNeed(s.armies.A!, RULES));
    const r2 = run(r.state, { n01: [o('cmd-A', 'drop_food', { amount: 200 })] });
    expect(r2.state.armies.A!.food).toBe(300);
  });

  it('armies at own PCs eat from stores; away they eat carried food; empty = starvation', () => {
    const s = smallWorld();
    addPc(s, H, 'n01', 'camp');
    const home = addArmy(s, 'H', 'n01', H, { heavyCav: stack(100) }, { food: 500, morale: 50 });
    const away = addArmy(s, 'W', 'n01', '7,7', { heavyInf: stack(100) }, { food: 500, morale: 50 });
    const hungry = addArmy(s, 'S', 'n01', '8,8', { archers: stack(100) }, { food: 10, morale: 50 });
    const needH = armyFoodNeed(home, RULES);
    const needW = armyFoodNeed(away, RULES);
    setStock(s, 'n01', 'food', 10000);
    const r = resolveTurn(s, {}, { rules: RULES, registry: full });
    expect(r.state.armies.H!.food).toBe(500);
    expect(r.state.armies.W!.food).toBe(500 - needW);
    expect(r.state.armies.H!.morale).toBe(50 + C.fedMoraleGain);
    const st = r.state.armies.S!;
    expect(st.food).toBe(0);
    expect(st.morale).toBe(50 - RULES.economy.starvationMoraleLoss);
    expect(st.troops.archers!.count).toBe(100 - Math.floor((100 * RULES.economy.starvationDesertionPercent) / 100));
    expect(r.reports.n01!.entries.some((e) => e.data?.starving === true && e.armyId === 'S')).toBe(true);
    const sum = r.reports.n01!.entries.find((e) => e.data?.armyFoodFromStock !== undefined)!;
    expect(sum.data!.armyFoodFromStock).toBe(needH);
    expect(hungry.food).toBe(10); // input state untouched
  });
});
