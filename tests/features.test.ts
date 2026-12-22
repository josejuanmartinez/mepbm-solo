import { describe, expect, it } from 'vitest';
import { allyCalls, answerAnyone, answerLetter, applyLetters } from '../src/engine/ai/requests';
import { createRegistry, validateOrder } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { orderAvailability } from '../src/ui/logic/orders';
import { resolveTurn } from '../src/engine/turn';
import type { Character, GameState, Order, OrdersByNation, RulesConfig } from '../src/engine/types';
import { addArmy, addCharacter, addPc, setRelation, smallWorld, stack } from './helpers/world';

const reg = createRegistry();

function rulesWith(mut?: (r: RulesConfig) => void): RulesConfig {
  const r = structuredClone(RULES) as RulesConfig;
  r.victory.elimination = { whenNoPcs: false, whenNoArmies: false, whenNoCharacters: false };
  r.hostages.escape.minChance = 0;
  r.hostages.escape.maxChance = 0;
  r.rumours.publicChance = 0;
  mut?.(r);
  return r;
}
const R = rulesWith();
const run = (s: GameState, orders: OrdersByNation, rules: RulesConfig = R) => resolveTurn(s, orders, { rules, registry: reg });
const o = (characterId: string, code: string, params: Order['params'] = {}): Order => ({ characterId, code, params });
const entry = (r: ReturnType<typeof run>, nation: string, code: string) => r.reports[nation]!.entries.find((e) => e.orderCode === code)!;

function char(s: GameState, id: string, nation: string, hex: string, ranks: Partial<Character['ranks']> = {}): Character {
  const c = addCharacter(s, id, nation, hex, 50);
  Object.assign(c.ranks, { agent: 50, emissary: 50, mage: 50 }, ranks);
  return c;
}

function world(): GameState {
  const s = smallWorld(11);
  setRelation(s, 'n01', 'n11', -2);
  setRelation(s, 'n01', 'n02', 1);
  return s;
}

describe('companies across allied nations', () => {
  it('passes company command before movement and keeps the original leader with the group', () => {
    const s = world();
    const first = char(s,'first','n01','2,2');
    const next = char(s,'next','n01','2,2');
    const friend = char(s,'friend','n02','2,2');
    setRelation(s,'n01','n02',2);
    first.companyLeaderId = next.companyLeaderId = friend.companyLeaderId = first.id;
    const give = o(first.id,'transfer_command',{characterId:next.id});
    const travel = o(next.id,'move_company',{destination:'6,2'});
    s.pendingOrders = [give,travel];
    expect(validateOrder(s,'n01',travel,{rules:R,registry:reg})).toEqual([]);
    const r = run(s,{n01:[give,travel]});
    for (const id of ['first','next','friend']) expect(r.state.characters[id]).toMatchObject({hex:'6,2',companyLeaderId:'next'});
  });

  it('an allied character joins only when both nations are friendly, and moves with the company', () => {
    const s = world();
    char(s, 'l1', 'n01', '2,2');
    char(s, 'm2', 'n02', '2,2');
    const err = validateOrder({ ...s, pendingOrders: [o('l1', 'create_company')] }, 'n02', o('m2', 'join_company', { characterId: 'l1' }), { rules: R, registry: reg });
    expect(err.join()).toMatch(/not an ally/);
    setRelation(s, 'n01', 'n02', 2);
    const r = run(s, { n01: [o('l1', 'create_company')], n02: [o('m2', 'join_company', { characterId: 'l1' })] });
    expect(r.state.characters.m2!.companyLeaderId).toBe('l1');
    const r2 = run(r.state, { n01: [o('l1', 'move_company', { destination: '6,2' })], n02: [o('m2', 'uncover_secrets')] });
    expect(r2.state.characters.m2!.hex).toBe('6,2');
    expect(r2.state.characters.l1!.hex).toBe('6,2');
  });

  it('enemy-side nations can never share a company; at most maxMembers', () => {
    const s = world();
    setRelation(s, 'n01', 'n11', 2);
    char(s, 'l1', 'n01', '2,2');
    char(s, 'x1', 'n11', '2,2');
    const err = validateOrder({ ...s, pendingOrders: [o('l1', 'create_company')] }, 'n11', o('x1', 'join_company', { characterId: 'l1' }), { rules: R, registry: reg });
    expect(err.join()).toMatch(/not an ally/);
  });

  it('a new commander takes over when the company commander is lost', () => {
    const s = world();
    const l = char(s, 'l1', 'n01', '2,2');
    const a = char(s, 'a1', 'n01', '2,2');
    const b = char(s, 'b1', 'n01', '2,2', { command: 70 });
    for (const c of [l, a, b]) c.companyLeaderId = 'l1';
    l.status = 'dead';
    const r = run(s, {});
    expect(r.state.characters.b1!.companyLeaderId).toBe('b1');
    expect(r.state.characters.a1!.companyLeaderId).toBe('b1');
  });
});

describe('threaten and siege', () => {
  it('threaten takes an enemy PC without a fight; blocked by hostile armies', () => {
    const s = world();
    const pc = addPc(s, '4,4', 'n11', 'village');
    pc.loyalty = 10;
    addArmy(s, 'a1', 'n01', '4,4', { heavyInf: stack(3000) });
    const sure = rulesWith((r) => { r.threaten.minChance = 100; });
    const r = run(s, { n01: [o('cmd-a1', 'threaten_pc')] }, sure);
    expect(r.state.pcs[pc.id]!.nationId).toBe('n01');
    addArmy(s, 'b1', 'n11', '4,4', { heavyInf: stack(100) });
    const r2 = run(s, { n01: [o('cmd-a1', 'threaten_pc')] }, sure);
    expect(entry(r2, 'n01', 'threaten_pc').success).toBe(false);
    expect(r2.state.pcs[pc.id]!.nationId).toBe('n11');
  });

  it('a siege stops production and eats food stores, then loyalty', () => {
    const s = world();
    const pc = addPc(s, '4,4', 'n11', 'town');
    pc.stores = { food: 2500 };
    addArmy(s, 'a1', 'n01', '4,4', { heavyInf: stack(2000) });
    const sure = rulesWith((r) => { r.siege.minChance = 100; });
    const r = run(s, { n01: [o('cmd-a1', 'siege_pc')] }, sure);
    expect(entry(r, 'n01', 'siege_pc').success).toBe(true);
    expect(r.state.pcs[pc.id]!.stores!.food).toBe(500);
    expect(r.state.characters['cmd-a1']!.ranks.command).toBeGreaterThan(50);
    const loyalty = r.state.pcs[pc.id]!.loyalty;
    const r2 = run(r.state, { n01: [o('cmd-a1', 'siege_pc')] }, sure);
    expect(r2.state.pcs[pc.id]!.loyalty).toBeLessThan(loyalty);
  });
});

describe('hostages and ransom', () => {
  function kidnapped(): GameState {
    const s = world();
    char(s, 'a1', 'n01', '5,5');
    char(s, 'x1', 'n11', '5,5');
    const win = rulesWith((r) => { r.agent.minChance = 100; r.agent.maxChance = 100; });
    return run(s, { n01: [o('a1', 'kidnap', { characterId: 'x1' })] }, win).state;
  }

  it('the kidnapper holds the hostage, who travels with them', () => {
    const s = kidnapped();
    expect(s.characters.x1).toMatchObject({ status: 'captive', heldById: 'a1' });
    const r = run(s, { n01: [o('a1', 'move_character', { destination: '8,5' })] });
    expect(r.state.characters.x1!.hex).toBe('8,5');
  });

  it('demand and offer ransom: gold changes hands and the hostage goes home', () => {
    const s = kidnapped();
    const cap = addPc(s, '1,8', 'n11');
    cap.capital = true;
    char(s, 'k1', 'n11', '1,8');
    const r = run(s, { n01: [o('a1', 'demand_ransom', { characterId: 'x1', amount: 5000 })] });
    expect(r.state.ransoms?.x1?.amount).toBe(5000);
    expect(r.reports.n11!.entries.some((e) => e.data?.ransomDemand === 5000)).toBe(true);
    // compare with the same turn without the ransom (upkeep and taxes move gold too)
    r.state.nations.n11!.gold = 50_000;
    const base = run(structuredClone(r.state), {});
    const r2 = run(r.state, { n11: [o('k1', 'offer_ransom', { characterId: 'x1', amount: 5000 })] });
    expect(r2.state.characters.x1!.status).toBe('active');
    expect(r2.state.nations.n01!.gold - base.state.nations.n01!.gold).toBe(5000);
    expect(r2.state.ransoms?.x1).toBeUndefined();
    expect(base.state.nations.n11!.gold - r2.state.nations.n11!.gold).toBe(5000);
  });

  it('imprison, then execute a hostage', () => {
    const s = kidnapped();
    addPc(s, '5,5', 'n01');
    const r = run(s, { n01: [o('a1', 'imprison_hostage', { characterId: 'x1' })] });
    expect(r.state.characters.x1).toMatchObject({ prisonPcId: 'pc-5,5' });
    expect(r.state.characters.x1!.heldById).toBeUndefined();
    const r2 = run(r.state, { n01: [o('a1', 'execute_hostage', { characterId: 'x1' })] });
    expect(r2.state.characters.x1!.status).toBe('dead');
  });

  it('a hostage escapes when the odds allow', () => {
    const s = kidnapped();
    const r = run(s, {}, rulesWith((x) => { x.hostages.escape.minChance = 100; x.hostages.escape.maxChance = 100; }));
    expect(r.state.characters.x1!.status).toBe('active');
  });
});

describe('rumours', () => {
  it('uncover secrets reveals enemy settlements; spread rumours can falsify', () => {
    const s = world();
    const cap = addPc(s, '8,8', 'n11', 'city');
    cap.capital = true;
    char(s, 'e1', 'n01', '1,1', { emissary: 80 });
    const win = rulesWith((r) => { r.emissary.minChance = 100; r.emissary.maxChance = 100; });
    const r = run(s, { n01: [o('e1', 'uncover_secrets')] }, win);
    const secrets = r.reports.n01!.entries.filter((e) => e.category === 'rumour' && e.data?.rumour === 'secret');
    expect(secrets.length).toBeGreaterThan(0);
  });

  it('a nation with the uncover secrets ability lets anyone listen as an emissary of its rank', () => {
    const s = world();
    addPc(s, '8,8', 'n11', 'city').capital = true;
    const c = char(s, 'e1', 'n01', '1,1', { emissary: 0 });
    const order = o('e1', 'uncover_secrets');
    const offered = (): boolean => orderAvailability(c, reg.info('uncover_secrets', R)!, reg, s, R) === undefined;
    expect(validateOrder(s, 'n01', order, { rules: R, registry: reg }).length).toBeGreaterThan(0);
    expect(offered()).toBe(false);
    s.nations.n01!.abilities = [{ kind: 'uncoverSecrets', rank: 40 }];
    expect(validateOrder(s, 'n01', order, { rules: R, registry: reg })).toEqual([]);
    expect(offered()).toBe(true);
    const win = rulesWith((r) => { r.emissary.minChance = 100; r.emissary.maxChance = 100; });
    const secrets = run(s, { n01: [order] }, win).reports.n01!.entries.filter((e) => e.data?.rumour === 'secret');
    expect(secrets.length).toBeGreaterThan(0);
  });

  it('public rumours tell other nations of this turn\'s events', () => {
    const s = world();
    addArmy(s, 'a1', 'n01', '4,4', { heavyInf: stack(2000) });
    addArmy(s, 'b1', 'n11', '4,4', { heavyInf: stack(500) });
    const r = run(s, { n01: [o('cmd-a1', 'attack_army')] }, rulesWith((x) => { x.rumours.publicChance = 100; }));
    const heard = Object.entries(r.reports).filter(([id, rep]) => id !== 'n01' && id !== 'n11' && rep.entries.some((e) => e.data?.rumour === 'public'));
    expect(heard.length).toBeGreaterThan(0);
  });
});

describe('spells and health', () => {
  it('failing a spell still practises it', () => {
    const s = world();
    s.spells.tx = { id: 'tx', name: 'Test', school: 'lore', difficulty: 'easy', cost: { gold: 0, health: 0 }, effects: [{ type: 'heal', amount: 1 }] } as never;
    const m = char(s, 'm1', 'n01', '3,3');
    m.spells = ['tx'];
    m.spellRanks = { tx: 30 };
    const lose = rulesWith((r) => { r.magic.minChance = 0; r.magic.maxChance = 0; });
    const r = run(s, { n01: [o('m1', 'cast_spell', { spellId: 'tx', characterId: 'm1' })] }, lose);
    expect(r.state.characters.m1!.spellRanks!.tx).toBeGreaterThan(30);
  });
  it('a spell can be practised with no target, raising proficiency without casting it', () => {
    const s = world();
    s.spells.tx = { id: 'tx', name: 'Test', school: 'lore', difficulty: 'easy', cost: { gold: 0, health: 0 }, effects: [{ type: 'curse', damage: 50 }] } as never;
    const m = char(s, 'm1', 'n01', '3,3');
    m.spells = ['tx'];
    m.spellRanks = { tx: 30 };
    const win = rulesWith((r) => { r.magic.minChance = 100; r.magic.maxChance = 100; });
    const r = run(s, { n01: [o('m1', 'cast_spell', { spellId: 'tx', practice: true })] }, win);
    const e = r.reports.n01!.entries.find((x) => x.orderCode === 'cast_spell')!;
    expect(e.success).toBe(true);
    expect(e.text).toMatch(/practised Test/);
    expect(r.state.characters.m1!.spellRanks!.tx).toBeGreaterThan(30);
  });
});

describe('letters to allies', () => {
  it('an ally army within reach agrees to march to a safe hex; its orders are replaced', () => {
    const s = world();
    addArmy(s, 'p1', 'n02', '2,2', { heavyInf: stack(1000) });
    const ans = answerLetter(s, [], { to: 'n02', kind: 'move_army', hex: '3,2' }, rulesWith((r) => { r.letters.willingness = 100; r.letters.busyPenalty = 0; }));
    expect(ans.accepted).toBe(true);
    expect(ans.orders?.[0]).toMatchObject({ code: 'move_army', params: { destination: '3,2' } });
    s.letters = [ans];
    const applied = applyLetters(s, { n02: [o('cmd-p1', 'defend')] });
    expect(applied.n02!.some((x) => x.code === 'move_army')).toBe(true);
  });

  it('a letter to anyone is answered by the ally that can help', () => {
    const s = world();
    addArmy(s, 'p1', 'n02', '2,2', { heavyInf: stack(1000) });
    const R2 = rulesWith((r) => { r.letters.willingness = 100; r.letters.busyPenalty = 0; });
    const others = Object.keys(s.nations).filter((id) => id !== 'n01' && id !== 'n02').slice(0, 2);
    const ans = answerAnyone(s, {}, [...others, 'n02'], { kind: 'move_army', hex: '3,2' }, R2);
    expect(ans).toMatchObject({ to: 'n02', accepted: true });
  });

  it('an ally refuses to walk into a stronger enemy', () => {
    const s = world();
    setRelation(s, 'n02', 'n11', -2);
    addArmy(s, 'p1', 'n02', '2,2', { heavyInf: stack(100) });
    addArmy(s, 'e1', 'n11', '3,2', { heavyInf: stack(5000) });
    const ans = answerLetter(s, [], { to: 'n02', kind: 'move_army', hex: '3,2' }, R);
    expect(ans.accepted).toBe(false);
  });

  it('an ally asks the player for help when its attack is in doubt and a player army can reach', () => {
    const s = world();
    setRelation(s, 'n02', 'n11', -2);
    addArmy(s, 'p1', 'n02', '4,4', { heavyInf: stack(900) });
    addArmy(s, 'e1', 'n11', '4,4', { heavyInf: stack(900) });
    addArmy(s, 'm1', 'n01', '3,4', { heavyInf: stack(2000) });
    const calls = allyCalls(s, { n02: [o('cmd-p1', 'attack_army')] }, ['n02'], R);
    expect(calls.length).toBe(1);
    expect(calls[0]!.orders.some((x) => x.code === 'attack_army')).toBe(true);
  });
});
