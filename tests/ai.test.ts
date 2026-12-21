import { describe, expect, it } from 'vitest';
import { generateBotOrders, generateNationOrders } from '../src/engine/ai';
import { cutRoute, flood, moveGraph, routeTo } from '../src/engine/ai/graph';
import { checkInvariants } from '../src/engine/ai/simulation';
import { newGame } from './helpers/fixtureData';
import { botIncomeBonus } from '../src/engine/economy';
import { findRoute, characterStepCost } from '../src/engine/movement';
import { getDefaultRegistry } from '../src/engine/orders';
import { checkOrderSet, validateOrder } from '../src/engine/orders/validate';
import { RULES } from '../src/engine/rules';
import { resolveTurn } from '../src/engine/turn';
import { addArmy, addCharacter, addPc, smallWorld, stack } from './helpers/world';

describe('generateBotOrders', () => {
  const s = newGame('scenario-a', 'n01', 77);

  it('orders every bot nation but never the player or eliminated nations', () => {
    const t = structuredClone(s);
    t.nations.n02!.eliminated = true;
    const orders = generateBotOrders(t);
    expect(orders.n01).toBeUndefined();
    expect(orders.n02).toBeUndefined();
    expect(Object.keys(orders).length).toBe(23);
    expect(Object.values(orders).every((l) => l.length > 0)).toBe(true);
  });

  it('is pure and deterministic, and does not advance the game RNG', () => {
    const before = JSON.stringify(s);
    const a = generateBotOrders(s);
    const b = generateBotOrders(s);
    expect(JSON.stringify(s)).toBe(before);
    expect(a).toEqual(b);
  });

  it('respects per-character order slots and validates against the state', () => {
    const registry = getDefaultRegistry();
    for (const [nationId, list] of Object.entries(generateBotOrders(s))) {
      const checks = checkOrderSet(s, nationId, list, { rules: RULES, registry });
      expect(checks.flatMap((c) => c.errors)).toEqual([]);
      for (const o of list) {
        // recruit right after create_army cannot validate before the army exists
        const createsArmy = list.some((x) => x.characterId === o.characterId && x.code === 'create_army');
        if (o.code === 'recruit' && createsArmy) continue;
        expect(validateOrder(s, nationId, o, { rules: RULES, registry }), `${nationId} ${o.code}`).toEqual([]);
      }
    }
  });

  it('stays within the treasury', () => {
    const t = structuredClone(s);
    for (const n of Object.values(t.nations)) n.gold = 500;
    const { state } = resolveTurn(t, generateBotOrders(t));
    expect(checkInvariants(state)).toEqual([]);
  });

  it('plans a full turn for 24 bots quickly', () => {
    const t0 = performance.now();
    generateBotOrders(newGame('scenario-b', 'n01', 5));
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});

describe('bot behaviour in small worlds', () => {
  it('orders a commander at sea to sail to a nearby enemy port', () => {
    const s = smallWorld();
    addPc(s,'1,1','n01','town','none','port');
    addPc(s,'3,1','n11','camp','none','harbor');
    s.hexes['2,1']!.terrain = 'coastalWaters';
    addArmy(s,'a1','n01','2,1',{heavyInf:stack(600)},{navy:{warships:4,transports:3}});
    const orders = generateNationOrders(s,'n01');
    expect(orders.find(o => o.code === 'move_navy')?.params.path).toEqual(['3,1']);
    expect(resolveTurn(s,{n01:orders}).state.armies.a1!.hex).toBe('3,1');
  });

  it('attacks a much weaker enemy army in its hex, defends against a stronger one', () => {
    const s = smallWorld();
    addPc(s, '1,1', 'n01', 'town');
    addArmy(s, 'a1', 'n01', '4,4', { heavyInf: stack(800) });
    addArmy(s, 'e1', 'n11', '4,4', { levies: stack(100) });
    const o = generateNationOrders(s, 'n01');
    expect(o.some((x) => x.characterId === 'cmd-a1' && x.code === 'attack_army')).toBe(true);

    const t = smallWorld();
    addPc(t, '1,1', 'n01', 'town');
    addArmy(t, 'a1', 'n01', '4,4', { lightInf: stack(100) });
    addArmy(t, 'e1', 'n11', '4,4', { heavyInf: stack(2000) });
    const o2 = generateNationOrders(t, 'n01');
    expect(o2.some((x) => x.code === 'attack_army')).toBe(false);
    expect(o2.some((x) => x.characterId === 'cmd-a1' && (x.code === 'move_army' || x.code === 'defend'))).toBe(true);
  });

  it('marches on a weak enemy PC in range and attacks it the next turn', () => {
    const s = smallWorld();
    addPc(s, '1,1', 'n01', 'town');
    addPc(s, '3,1', 'n11', 'camp');
    addArmy(s, 'a1', 'n01', '1,1', { heavyInf: stack(600), lightInf: stack(300) });
    addArmy(s, 'a2', 'n01', '1,1', { heavyInf: stack(600) });
    const o = generateNationOrders(s, 'n01');
    const moves = o.filter((x) => x.code === 'move_army');
    expect(moves.length).toBeGreaterThan(0);
    // Combat precedes movement (rulebook X-10): march this turn, assault the next.
    let state = resolveTurn(s, { n01: o }).state;
    const o2 = generateNationOrders(state, 'n01');
    expect(o2.some((x) => ['attack_pc', 'threaten_pc', 'siege_pc'].includes(x.code))).toBe(true);
    for (let t = 0; t < 3 && state.pcs['pc-3,1']!.nationId !== 'n01'; t++) state = resolveTurn(state, { n01: generateNationOrders(state, 'n01') }).state;
    expect(state.pcs['pc-3,1']!.nationId).toBe('n01');
  });

  it('uncommitted neutrals stay defensive', () => {
    const s = smallWorld();
    addPc(s, '1,1', 'n21', 'town');
    addPc(s, '3,1', null, 'camp');
    addArmy(s, 'a1', 'n21', '1,1', { heavyInf: stack(900) });
    addArmy(s, 'a2', 'n21', '1,1', { heavyInf: stack(900) });
    const o = generateNationOrders(s, 'n21');
    expect(o.some((x) => x.code === 'attack_pc' || x.code === 'attack_army')).toBe(false);
  });

  it('buys food when army rations would run out', () => {
    const s = smallWorld();
    addPc(s, '1,1', 'n01', 'camp');
    addArmy(s, 'a1', 'n01', '1,1', { heavyInf: stack(2000) });
    s.nations.n01!.resources.food = 0;
    const o = generateNationOrders(s, 'n01');
    expect(o.some((x) => x.code === 'market_buy' && x.params.resource === 'food')).toBe(true);
  });

  it('names a character when rich and under the limit', () => {
    const s = smallWorld();
    addPc(s, '1,1', 'n01', 'city').capital = true;
    addCharacter(s, 'c1', 'n01', '1,1', 30);
    s.nations.n01!.ai = { personality: 'balanced', difficulty: 'hard' };
    const o = generateNationOrders(s, 'n01');
    expect(o.some((x) => x.code === 'name_character')).toBe(true);
  });

  it('emissaries raise the loyalty of a disloyal own PC', () => {
    const s = smallWorld();
    const pc = addPc(s, '1,1', 'n01', 'town');
    pc.loyalty = 20;
    const c = addCharacter(s, 'e1', 'n01', '1,1', 0);
    c.ranks.emissary = 40;
    const o = generateNationOrders(s, 'n01');
    expect(o).toContainEqual({ characterId: 'e1', code: 'influence_up', params: { pcId: pc.id } });
  });

  const companyWorld = () => {
    const s = smallWorld();
    addPc(s, '1,1', 'n01', 'town').capital = true;
    const target = addPc(s, '3,1', 'n11', 'village');
    target.loyalty = 30;
    const res = s.nations.n01!.resources;
    for (const k of Object.keys(res) as (keyof typeof res)[]) res[k] = 0;
    addCharacter(s, 'a0', 'n01', '1,1', 30); // the capital's steward: market and court orders
    const e1 = addCharacter(s, 'e1', 'n01', '1,1', 30);
    const e2 = addCharacter(s, 'e2', 'n01', '1,1', 0);
    e1.ranks.emissary = 60;
    e2.ranks.emissary = 60;
    return { s, target };
  };

  it('emissaries form a company at a safe PC of ours and travel to the target together', () => {
    const { s, target } = companyWorld();
    const o = generateNationOrders(s, 'n01');
    expect(o).toContainEqual({ characterId: 'e1', code: 'create_company', params: {} });
    expect(o).toContainEqual({ characterId: 'e2', code: 'join_company', params: { characterId: 'e1' } });
    expect(o.some((x) => x.characterId === 'e1' && x.code === 'move_company')).toBe(true);
    expect(o.some((x) => x.characterId === 'e2' && x.code === 'move_character')).toBe(false);
    let state = resolveTurn(s, { n01: o }).state;
    expect(state.characters.e2!.hex).toBe(state.characters.e1!.hex);
    expect(state.characters.e2!.companyLeaderId).toBe('e1');
    for (let t = 0; t < 3 && state.characters.e1!.hex !== target.hex; t++) state = resolveTurn(state, { n01: generateNationOrders(state, 'n01') }).state;
    expect(state.characters.e1!.hex).toBe(target.hex);
    expect(state.characters.e2!.hex).toBe(target.hex);
    const work = generateNationOrders(state, 'n01');
    expect(work.filter((x) => x.code === 'influence_down').map((x) => x.characterId).sort()).toEqual(['e1', 'e2']);
    expect(work.some((x) => x.code === 'move_company' || x.code === 'move_character')).toBe(false);
  });

  it('without a commander or a safe rally point, emissaries go separately', () => {
    const { s } = companyWorld();
    s.characters.e1!.ranks.command = 0;
    expect(generateNationOrders(s, 'n01').some((x) => x.code === 'create_company')).toBe(false);
    const { s: t } = companyWorld();
    addArmy(t, 'x1', 'n11', '2,1', { heavyInf: stack(50) });
    expect(generateNationOrders(t, 'n01').some((x) => x.code === 'create_company')).toBe(false);
  });
});

describe('difficulty income bonus', () => {
  it('applies to bots only', () => {
    const s = newGame('scenario-a', 'n01', 1);
    const bot = s.nations.n02!;
    bot.ai = { personality: 'balanced', difficulty: 'hard' };
    expect(botIncomeBonus(bot, 1000, RULES)).toBe(Math.round((1000 * RULES.ai.difficulty.hard.incomeBonusPercent) / 100));
    bot.ai.difficulty = 'normal';
    expect(botIncomeBonus(bot, 1000, RULES)).toBe(Math.round((1000 * RULES.ai.difficulty.normal.incomeBonusPercent) / 100));
    const player = s.nations.n01!;
    player.ai = { personality: 'balanced', difficulty: 'hard' };
    expect(botIncomeBonus(player, 1000, RULES)).toBe(0);
  });
});

describe('AI movement graph', () => {
  it('matches the engine pathfinder costs and cuts routes at the allowance', () => {
    const s = newGame('scenario-a', 'n01', 2);
    const g = moveGraph(s, RULES);
    const from = s.characters.c0101!.hex;
    const f = flood(g, from, 'character', 200);
    const goal = s.characters.c0201!.hex;
    const engine = findRoute(s, from, goal, (a, b) => characterStepCost(s, a, b, RULES));
    const route = routeTo(g, f, goal);
    expect(route).not.toBeNull();
    expect(engine).not.toBeNull();
    expect(f.dist[g.index[goal]!]).toBeCloseTo(engine!.cost, 6);
    const cut = cutRoute(g, f, route!, RULES.movement.characterPoints);
    expect(cut.every((h) => f.dist[g.index[h]!]! <= RULES.movement.characterPoints)).toBe(true);
  });
});

describe('strategic play',()=>{
  it('coordinates two armies that cannot individually capture a city',()=>{
    const s=smallWorld();
    addPc(s,'3,3','n11','city');
    for (const id of ['one','two']) addArmy(s,id,'n01','3,2',{heavyInf:stack(900)});
    const orders=generateNationOrders(s,'n01');
    expect(orders.filter(o=>o.code==='move_army')).toHaveLength(2);
    // combat precedes movement: the joint assault comes once both stand at the city
    const next=generateNationOrders(resolveTurn(s,{n01:orders}).state,'n01');
    expect(next.filter(o=>['attack_pc','threaten_pc','siege_pc'].includes(o.code)).length).toBeGreaterThanOrEqual(1);
  });
  it('does not redirect a force toward a settlement outside its sight',()=>{
    const s=smallWorld();
    addPc(s,'1,1','n01','town');
    addArmy(s,'one','n01','1,1',{heavyInf:stack(1500)});
    const before=generateNationOrders(s,'n01');
    addPc(s,'6,1','n11','town').capital=true;
    expect(generateNationOrders(s,'n01')).toEqual(before);
  });
  it('uses spare mage orders for training at home on Normal',()=>{
    const s=smallWorld();
    addPc(s,'2,2','n01','town');
    addCharacter(s,'student','n01','2,2',0).ranks.mage=20;
    expect(generateNationOrders(s,'n01').some(o=>o.code==='prentice_magery')).toBe(true);
  });
});
