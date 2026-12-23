import { describe, expect, it } from 'vitest';
import { storyOf } from '../src/ui/logic/stories';
import { nationUpkeep } from '../src/engine/economy';
import { armyLandPoints } from '../src/engine/army';
import { hexLabel } from '../src/engine/hex';
import { evasionChance, planArmyMove, armyStepCost, characterStepCost, findRoute, landStepCost, planRoute } from '../src/engine/movement';
import { createRegistry, movementModule, OrderRegistry, validateOrder } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { resolveTurn } from '../src/engine/turn';
import type { GameState, Order, OrdersByNation, Troops } from '../src/engine/types';
import { addArmy, addCharacter, addPc, setEdge, setRelation, setTerrain, smallWorld, stack } from './helpers/world';

const reg = new OrderRegistry().use(movementModule);
const opts = { rules: RULES, registry: reg };
const run = (s: GameState, orders: OrdersByNation) => resolveTurn(s, orders, opts);
const moveArmy = (s: GameState, armyId: string, params: Order['params']): Order => ({ characterId: s.armies[armyId]!.commanderId, code: 'move_army', params });
const h = (c: number, r = 2): string => `${c},${r}`;
const M = RULES.movement;

describe('step costs', () => {
  it('E-11 applies mounted road costs, major river barriers and unfed rounding', () => {
    const s = smallWorld();
    const army = addArmy(s, 'A', 'n01', h(0), { lightCav: stack(100) });
    const cost = () => armyStepCost(s, army, h(0), h(1), RULES);
    setTerrain(s, h(1), 'forest');
    setEdge(s, h(0), h(1), ['road']);
    expect(cost()).toBe(2);
    setEdge(s, h(0), h(1), ['river', 'major_river']);
    expect(cost()).toBeNull();
    setEdge(s, h(0), h(1), ['river', 'major_river', 'bridge']);
    expect(cost()).toBe(7);
    army.food = 0;
    expect(cost()).toBe(10);
  });

  it('860 actually uses the extra two points and cannot be combined with 850', () => {
    const s = smallWorld();
    const army = addArmy(s, 'A', 'n01', h(0), { heavyInf: stack(100) });
    setEdge(s, h(0), h(1), ['road']);
    const order = { characterId: army.commanderId, code: '860', params: { path: [1,2,3,4,5].map(i => h(i)) } };
    const result = resolveTurn(s, { n01: [order, { ...order, code: '850' }] }, { rules: RULES, registry: createRegistry() });
    expect(result.state.armies.A!.hex).toBe(h(5));
    expect(result.reports.n01!.entries.some(e => e.text.includes('already issues'))).toBe(true);
  });

  it('terrain, road, river, bridge and ford', () => {
    const s = smallWorld();
    const cost = (a: string, b: string) => landStepCost(s, a, b, M.armyCost, RULES);
    expect(cost(h(0), h(1))).toBe(M.armyCost.plains);
    setTerrain(s, h(1), 'forest');
    expect(cost(h(0), h(1))).toBe(M.armyCost.forest);
    setEdge(s, h(0), h(1), ['road']);
    expect(cost(h(0), h(1))).toBe(M.armyCost.forest! * M.roadMultiplier);
    setEdge(s, h(0), h(1), ['river']);
    expect(cost(h(0), h(1))).toBe(M.armyCost.forest! + M.riverCrossingCost);
    setEdge(s, h(0), h(1), ['river', 'bridge']);
    expect(cost(h(0), h(1))).toBe(M.armyCost.forest);
    setEdge(s, h(0), h(1), ['river', 'ford']);
    expect(cost(h(0), h(1))).toBe(M.armyCost.forest);
    setEdge(s, h(0), h(1), ['river', 'bridge', 'road']);
    expect(cost(h(0), h(1))).toBe(M.armyCost.forest! * M.roadMultiplier);
    expect(cost(h(0), h(2))).toBeNull(); // not adjacent
    setTerrain(s, h(2), 'sea');
    expect(characterStepCost(s, h(1), h(2), RULES)).toBeNull();
    const a = addArmy(s, 'A', 'n01', h(1), { heavyInf: stack(100) });
    expect(armyStepCost(s, a, h(1), h(2), RULES)).toBeNull(); // sea impassable without ships
  });

  it('pathfinding prefers roads and avoids unbridged rivers', () => {
    const s = smallWorld();
    for (let c = 0; c < 4; c++) setEdge(s, h(c), h(c + 1), ['road']);
    const cost = (a: string, b: string) => landStepCost(s, a, b, M.armyCost, RULES);
    const r = findRoute(s, h(0), h(4), cost)!;
    expect(r.hexes).toEqual([h(1), h(2), h(3), h(4)]);
    expect(r.cost).toBe(4 * M.armyCost.plains! * M.roadMultiplier);
    // a river on the road without a bridge makes the road worse than a detour around? cost must match planRoute
    setEdge(s, h(1), h(2), ['road', 'river']);
    const r2 = findRoute(s, h(0), h(4), cost)!;
    const plan = planRoute(h(0), r2.hexes, cost, 1000);
    expect(typeof plan).toBe('object');
    expect(plan !== null && typeof plan === 'object' && plan.fullCost).toBe(r2.cost);
    setEdge(s, h(1), h(2), ['road', 'river', 'bridge']);
    expect(findRoute(s, h(0), h(4), cost)!.cost).toBe(r.cost);
  });

  it('planRoute rejects gaps and cuts at the allowance', () => {
    const s = smallWorld();
    const cost = (a: string, b: string) => landStepCost(s, a, b, M.armyCost, RULES);
    expect(planRoute(h(0), [h(2)], cost, 99)).toMatch(/not adjacent/);
    const p = planRoute(h(0), [h(0), h(1), h(2), h(3)], cost, 7);
    expect(p).toMatchObject({ steps: [{ hex: h(1), cost: 3 }, { hex: h(2), cost: 6 }], outOfPoints: true, fullCost: 9 });
  });
});

describe('army movement allowance', () => {
  const finalHex = (troops: Troops, forced = false): string => {
    const s = smallWorld();
    addArmy(s, 'A', 'n01', h(0), troops);
    const r = run(s, { n01: [moveArmy(s, 'A', { destination: h(9), ...(forced ? { forcedMarch: true } : {}) })] });
    return r.state.armies.A!.hex;
  };
  const steps = (pts: number): string => h(Math.floor(pts / M.armyCost.plains!));

  it('infantry, cavalry-only, slow and forced march', () => {
    expect(armyLandPoints({ troops: { lightCav: stack(1), heavyCav: stack(1) } } as never, RULES)).toBe(M.cavalryArmyPoints);
    expect(finalHex({ heavyInf: stack(100) })).toBe(steps(M.armyPoints));
    expect(finalHex({ heavyCav: stack(100), lightCav: stack(50) })).toBe(h(6));
    expect(finalHex({ heavyCav: stack(100), levies: stack(50) })).toBe(steps(M.slowArmyPoints));
    expect(M.forcedMarchPoints).toBe(14);
    expect(finalHex({ heavyInf: stack(100) }, true)).toBe(steps(M.forcedMarchPoints));
  });

  it('forced march costs morale and food; characters follow the army; report gives path and reason', () => {
    const s = smallWorld();
    const a = addArmy(s, 'A', 'n01', h(0), { heavyInf: stack(100) }, { morale: 50, food: 1000 });
    const rider = addCharacter(s, 'rider', 'n01', h(0));
    rider.armyId = 'A';
    const r = run(s, { n01: [moveArmy(s, 'A', { destination: h(9), forcedMarch: true })] });
    const out = r.state.armies.A!;
    expect(out.morale).toBeGreaterThanOrEqual(45);
    expect(out.morale).toBeLessThan(50);
    expect(out.food).toBe(1000 - 100 * RULES.troops.upkeep.heavyInf.food * (M.forcedMarchFoodPercent / 100));
    expect(r.state.characters[a.commanderId]!.hex).toBe(out.hex);
    expect(r.state.characters.rider!.hex).toBe(out.hex);
    const e = r.reports.n01!.entries.find((x) => x.category === 'movement' && x.armyId === 'A')!;
    expect(e.text).toContain(`${hexLabel(h(0))} > ${hexLabel(h(1))}`);
    expect(e.text).toMatch(/out of movement points/);
    expect(e.data).toMatchObject({ stopped: 'points', forced: true });
  });

  it('explicit path: arrives, rejects impassable steps', () => {
    const s = smallWorld();
    addArmy(s, 'A', 'n01', h(0), { heavyInf: stack(100) });
    const r = run(s, { n01: [moveArmy(s, 'A', { path: [h(1), h(2)] })] });
    expect(r.state.armies.A!.hex).toBe(h(2));
    expect(r.reports.n01!.entries.find((x) => x.category === 'movement')!.text).toMatch(/arrived/);
    setTerrain(s, h(1), 'sea');
    const errs = validateOrder(s, 'n01', moveArmy(s, 'A', { path: [h(1), h(2)] }), opts);
    expect(errs.join()).toMatch(/cannot move/);
    expect(validateOrder(s, 'n01', moveArmy(s, 'A', {}), opts).join()).toMatch(/either a destination or a path/);
  });
});

describe('blocking and passage', () => {
  it('charges twice the rounded unfed cost and scales evasion by rank and size', () => {
    const s = smallWorld();
    const a = addArmy(s,'A','n01',h(0),{heavyInf:stack(100)});
    a.food = 0;
    const plan = planArmyMove(s,a,{path:[h(1)],forced:false,evasive:true},RULES);
    expect(plan).toMatchObject({fullCost:2*armyStepCost(s,a,h(0),h(1),RULES)!});
    expect(evasionChance(85,a)).toBeGreaterThan(evasionChance(40,a));
    const chance = evasionChance(85,a);
    a.troops.heavyInf!.count = 4000;
    expect(evasionChance(85,a)).toBeLessThan(chance);
  });

  it('evasion can pass a guarded fort but never the same-hex stand', () => {
    const s = smallWorld();
    setRelation(s,'n01','n11',-2);
    const a = addArmy(s,'A','n01',h(0),{heavyCav:stack(100)});
    s.characters[a.commanderId]!.ranks.command = 100;
    const foe = addArmy(s,'E','n11',h(1),{heavyInf:stack(300)});
    addPc(s,h(1),'n11','town','fort');
    const orders = {n01:[moveArmy(s,'A',{path:[h(1),h(2)],evasive:true})],
      n11:[{characterId:foe.commanderId,code:'stand_and_defend',params:{side:'e'}}]};
    const full = {rules:RULES,registry:createRegistry()};
    expect(resolveTurn(s,orders,full).state.armies.A!.hex).toBe(h(2));
    foe.hex = s.characters[foe.commanderId]!.hex = h(0);
    expect(resolveTurn(s,orders,full).state.armies.A!.hex).toBe(h(0));
  });

  it('stops on entering a hex with a hostile army; both sides are informed', () => {
    const s = smallWorld();
    setRelation(s, 'n01', 'n11', -2);
    addArmy(s, 'A', 'n01', h(0), { heavyCav: stack(100) });
    addArmy(s, 'E', 'n11', h(2), { heavyInf: stack(300) });
    const r = run(s, { n01: [moveArmy(s, 'A', { destination: h(9) })] });
    expect(r.state.armies.A!.hex).toBe(h(2));
    const mine = r.reports.n01!.entries.find((x) => x.category === 'movement')!;
    expect(mine.text).toMatch(/halted at .* on meeting an army of/);
    expect(mine.data?.stopped).toBe('enemy');
    expect(r.reports.n11!.entries.some((x) => x.data?.encounter === true && x.hexes?.[0] === h(2))).toBe(true);
  });

  it('only tolerant or friendly armies (both ways) let an army pass (rulebook E)', () => {
    const s = smallWorld();
    setRelation(s, 'n01', 'n21', 1);
    setRelation(s, 'n01', 'n02', 2);
    addArmy(s, 'A', 'n01', h(0), { heavyCav: stack(100) });
    addArmy(s, 'N', 'n21', h(1), { heavyInf: stack(50) });
    addArmy(s, 'F', 'n02', h(2), { heavyInf: stack(50) });
    const r = run(s, { n01: [moveArmy(s, 'A', { destination: h(9) })] });
    expect(r.state.armies.A!.hex).toBe(h(6));
    s.nations.n21!.relations.n01 = 0; // merely neutral toward n01 now
    expect(run(s, { n01: [moveArmy(s, 'A', { destination: h(9) })] }).state.armies.A!.hex).toBe(h(1));
  });

  it('a far larger army forces its way past, or overruns and destroys the blockers', () => {
    const M = RULES.movement;
    const s = smallWorld();
    setRelation(s, 'n01', 'n11', -2);
    addArmy(s, 'A', 'n01', h(0), { heavyCav: stack(100 * M.forcePastRatio) });
    addArmy(s, 'E', 'n11', h(1), { heavyInf: stack(100) });
    const past = run(s, { n01: [moveArmy(s, 'A', { destination: h(3) })] });
    expect(past.state.armies.A!.hex).toBe(h(3));
    expect(past.state.armies.E).toBeDefined();
    expect(past.reports.n01!.entries.find((x) => x.category === 'movement')!.text).toMatch(/forced its way past/);
    s.armies.A!.troops = { heavyCav: stack(100 * M.overrunRatio) };
    const over = run(s, { n01: [moveArmy(s, 'A', { destination: h(3) })] });
    expect(over.state.armies.A!.hex).toBe(h(3));
    expect(over.state.armies.E).toBeUndefined();
    expect(over.state.characters['cmd-E']!.status).toBe('dead');
    expect(over.reports.n11!.entries.some((x) => x.data?.overrun === true)).toBe(true);
    s.armies.A!.troops = { heavyCav: stack(100 * M.forcePastRatio - 1) };
    expect(run(s, { n01: [moveArmy(s, 'A', { destination: h(3) })] }).state.armies.A!.hex).toBe(h(1));
  });

  it('840 Stand and Defend always stops an enemy leaving through the guarded sides (rulebook), unless overrun', () => {
    const s = smallWorld();
    setRelation(s, 'n01', 'n11', -2);
    addArmy(s, 'A', 'n01', h(1), { heavyCav: stack(100) });
    addArmy(s, 'S', 'n11', h(1), { heavyInf: stack(100) });
    const stand = (side: string): Order => ({ characterId: s.armies.S!.commanderId, code: 'stand_and_defend', params: { side } });
    const full = { rules: RULES, registry: createRegistry() };
    for (let seed = 0; seed < 5; seed++) {
      s.seed = seed;
      const r = resolveTurn(s, { n01: [moveArmy(s, 'A', { destination: h(4) })], n11: [stand('e')] }, full);
      expect(r.state.armies.A!.hex).toBe(h(1));
    }
    const wrong = resolveTurn(s, { n01: [moveArmy(s, 'A', { destination: h(4) })], n11: [stand('w')] }, full);
    expect(wrong.state.armies.A!.hex).not.toBe(h(1));
    s.armies.A!.troops = { heavyCav: stack(100 * M.overrunRatio) };
    const over = resolveTurn(s, { n01: [moveArmy(s, 'A', { destination: h(4) })], n11: [stand('e')] }, full);
    expect(over.state.armies.S).toBeUndefined();
    expect(over.state.armies.A!.hex).not.toBe(h(1));
  });

  it('fortified PCs of nations not tolerant/friendly stop armies; tolerant fortifications and open towns do not', () => {
    const s = smallWorld();
    setRelation(s, 'n01', 'n11', -2);
    setRelation(s, 'n01', 'n21', 0);
    addArmy(s, 'A', 'n01', h(0), { heavyCav: stack(100) });
    addPc(s, h(1), 'n11', 'village', 'none');
    setRelation(s, 'n01', 'n21', 1);
    addPc(s, h(2), 'n21', 'town', 'castle');
    addPc(s, h(4), 'n11', 'town', 'fort');
    const r = run(s, { n01: [moveArmy(s, 'A', { destination: h(9) })] });
    expect(r.state.armies.A!.hex).toBe(h(4));
    const e = r.reports.n01!.entries.find((x) => x.category === 'movement')!;
    expect(e.data?.stopped).toBe('fort');
    expect(e.text).toMatch(/fortifications/);
  });

  it('other nations that can see the final hex get a sighting', () => {
    const s = smallWorld();
    addArmy(s, 'A', 'n01', h(0), { heavyInf: stack(120) });
    addCharacter(s, 'watcher', 'n05', h(5));
    addCharacter(s, 'far', 'n16', h(9, 9));
    const r = run(s, { n01: [moveArmy(s, 'A', { destination: h(4) })] });
    expect(r.state.armies.A!.hex).toBe(h(4));
    const seen = r.reports.n05!.entries.find((x) => x.data?.sighting === true)!;
    expect(seen.hexes).toEqual([h(4)]);
    expect(seen.data?.approxTroops).toBe(100);
    expect(r.reports.n16!.entries.some((x) => x.data?.sighting === true)).toBe(false);
  });
});

describe('simultaneous movement', () => {
  const setup = (seed: number): GameState => {
    const s = smallWorld(seed);
    setRelation(s, 'n01', 'n11', -2);
    addArmy(s, 'A', 'n01', h(0), { heavyInf: stack(100) });
    addArmy(s, 'B', 'n11', h(6), { heavyInf: stack(100) });
    return s;
  };
  const orders = (s: GameState): OrdersByNation => ({
    n01: [moveArmy(s, 'A', { destination: h(9) })],
    n11: [moveArmy(s, 'B', { destination: h(0) })],
  });

  it('armies marching at each other meet in the middle regardless of RNG order', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = setup(seed);
      const r = run(s, orders(s));
      expect(r.state.armies.A!.hex).toBe(h(3));
      expect(r.state.armies.B!.hex).toBe(h(3));
      const stops = [r.reports.n01!, r.reports.n11!].map((rep) => rep.entries.find((x) => x.category === 'movement')!.data?.stopped).sort();
      expect(stops).toEqual(['enemy', 'pinned']);
    }
  });

  it('an army that has already moved on does not block; one that stays does', () => {
    const s = smallWorld();
    setRelation(s, 'n01', 'n11', -2);
    addArmy(s, 'A', 'n01', h(0), { heavyInf: stack(100) });
    addArmy(s, 'B', 'n11', h(2), { heavyInf: stack(100) });
    // B leaves h(2) (t=0.25) before A gets there (t=0.5); A passes freely.
    const r = run(s, { n01: [moveArmy(s, 'A', { destination: h(4) })], n11: [moveArmy(s, 'B', { destination: h(2, 6) })] });
    expect(r.state.armies.A!.hex).toBe(h(4));
    expect(r.state.armies.B!.hex).toBe(h(2, 6));
    const r2 = run(s, { n01: [moveArmy(s, 'A', { destination: h(4) })] });
    expect(r2.state.armies.A!.hex).toBe(h(2));
  });

  it('is deterministic', () => {
    const a = run(setup(9), orders(setup(9)));
    const b = run(setup(9), orders(setup(9)));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('characters', () => {
  it('move by destination only and reject manual paths or out-of-range moves', () => {
    const s = smallWorld(3, 15);
    addCharacter(s, 'x', 'n01', h(0));
    const reach = 12;
    setTerrain(s, h(6), 'sea');
    const ok = run(s, { n01: [{ characterId: 'x', code: 'move_character', params: { destination: h(reach) } }] });
    expect(ok.state.characters.x!.hex).toBe(h(reach));
    expect(validateOrder(s, 'n01', { characterId: 'x', code: 'move_character', params: { destination: h(reach + 1) } }, opts).join()).toMatch(/out of range/);
    expect(validateOrder(s, 'n01', { characterId: 'x', code: 'move_character', params: { path: Array.from({ length: 13 }, (_, i) => h(i % 2 + 1)) } }, opts).join()).toMatch(/unknown parameter/);
    const p = run(s, { n01: [{ characterId: 'x', code: 'move_character', params: { path: [h(1), h(1, 3)] } }] });
    expect(p.state.characters.x!.hex).toBe(h(0));
  });

  it('a commander who orders Move Character only flees if the army is gone; members leave by moving independently', () => {
    const s = smallWorld();
    const a = addArmy(s, 'A', 'n01', h(0), { heavyInf: stack(100) });
    addCharacter(s, 'x', 'n01', h(0));
    const flee = { characterId: a.commanderId, code: 'move_character', params: { destination: h(1) } };
    expect(validateOrder(s, 'n01', flee, opts)).toEqual([]);
    const stood = run(s, { n01: [flee] });
    expect(stood.state.characters[a.commanderId]!.hex).toBe(h(0));
    expect(stood.reports.n01!.entries.find((e) => e.orderCode === 'move_character')).toMatchObject({ success: false });
    const r = run(s, { n01: [{ characterId: 'x', code: 'join_army', params: { armyId: 'A' } }, moveArmy(s, 'A', { destination: h(2) })] });
    expect(r.state.characters.x!.armyId).toBe('A');
    expect(r.state.characters.x!.hex).toBe(h(2));
    const r2 = run(r.state, { n01: [{ characterId: 'x', code: 'move_character', params: { destination: h(1) } }, moveArmy(r.state, 'A', { destination: h(4) })] });
    expect(r2.state.characters.x!.armyId).toBeUndefined();
    expect(r2.state.characters.x!.hex).toBe(h(1));
    expect(r2.state.armies.A!.hex).toBe(h(4));
    expect(validateOrder(s, 'n01', { characterId: a.commanderId, code: 'leave_army', params: {} }, opts).join()).toMatch(/transfer command/);
  });
});

describe('navies', () => {
  it('Shore supports land movement, while both water types require ships', () => {
    const s = smallWorld();
    const a = addArmy(s, 'A', 'n01', h(0), { heavyInf: stack(100) });
    setTerrain(s, h(1), 'coast');
    expect(characterStepCost(s, h(0), h(1), RULES)).toBe(1);
    expect(armyStepCost(s, a, h(0), h(1), RULES)).toBe(3);
    setTerrain(s, h(2), 'coastalWaters');
    setTerrain(s, h(3), 'sea');
    expect(characterStepCost(s, h(1), h(2), RULES)).toBeNull();
    expect(armyStepCost(s, a, h(1), h(2), RULES)).toBeNull();
    a.navy = { warships: 0, transports: 1 };
    expect(armyStepCost(s, a, h(2), h(3), RULES)).toBe(1);
    expect(armyStepCost(s, a, h(2), h(1), RULES)).toBe(1);
  });

  const coastWorld = (): GameState => {
    const s = smallWorld();
    for (let c = 0; c < 10; c++) {
      setTerrain(s, h(c, 0), 'sea');
      setTerrain(s, h(c, 1), 'sea');
    }
    setTerrain(s, h(4), 'coast');
    addPc(s, h(0), 'n01', 'town', 'none', 'port');
    return s;
  };
  const seaPath = [h(0, 1), h(1, 1), h(2, 1), h(3, 1), h(4, 1), h(4)];

  it('794, 798 and 830 share anchored ships and auto-load only the required mixed capacity', () => {
    const s = coastWorld();
    const a = addArmy(s,'A','n01',h(0),{heavyInf:stack(125),lightCav:stack(75)},{navy:{warships:3,transports:4}});
    const order = (code:string,params:Order['params']) => ({characterId:a.commanderId,code,params});
    const anchored = run(s,{n01:[order('anchor_ships',{warships:3,transports:4})]}).state;
    expect(anchored.armies.A!.navy).toBeUndefined();
    setTerrain(anchored,h(0,1),'coastalWaters');
    const sailed = run(anchored,{n01:[order('pick_up_ships',{warships:1}),order('move_navy',{path:[h(0,1)]})]}).state;
    expect(sailed.armies.A!.hex).toBe(h(0,1));
    expect(sailed.armies.A!.navy).toEqual({warships:1,transports:1});
    expect(sailed.anchoredShips?.n01?.[h(0)]).toEqual({warships:2,transports:3});
  });

  it('830 follows a major river at double cost when evasive and stops at shore', () => {
    const s = coastWorld();
    const a = addArmy(s,'A','n01',h(0),{heavyInf:stack(250)},{navy:{warships:0,transports:1}});
    setEdge(s,h(1),h(2),['major_river']);
    setTerrain(s,h(3),'coast');
    const req = {naval:true,forced:false,evasive:true};
    expect(planArmyMove(s,a,{...req,path:[h(1),h(2),h(3)]},RULES)).toMatchObject({allowance:14,fullCost:6});
    expect(typeof planArmyMove(s,a,{...req,path:[h(1),h(2),h(3),h(2)]},RULES)).toBe('string');
  });

  it('storms or piracy interrupt open-sea travel but spare coastal water', () => {
    const s = coastWorld();
    setTerrain(s,h(0,1),'coastalWaters');
    const a = addArmy(s,'A','n01',h(0),{heavyInf:stack(100)},{navy:{warships:0,transports:1}});
    const rules = {...RULES,movement:{...RULES.movement,seaRiskPercent:100}};
    const r = resolveTurn(s,{n01:[{characterId:a.commanderId,code:'move_navy',params:{path:seaPath}}]},{...opts,rules});
    expect(r.state.armies.A!.hex).toBe(h(0,1));
    expect(r.reports.n01!.entries.some(e => /pirates|storm/.test(e.text))).toBe(true);
  });

  it('a storm-proof nation is halted only by pirates', () => {
    const rules = {...RULES,movement:{...RULES.movement,seaRiskPercent:100}};
    const halts = (proof: boolean, amulet = false): string[] => Array.from({length:24},(_,seed) => {
      const s = coastWorld();
      setTerrain(s,h(0,1),'coastalWaters');
      s.rngState = seed + 1;
      if (proof) s.nations.n01!.abilities = [{kind:'stormProof'}];
      const a = addArmy(s,'A','n01',h(0),{heavyInf:stack(100)},{navy:{warships:0,transports:1}});
      if (amulet) {
        s.artifacts.sea = {id:'sea',name:'Amulet',alignment:'neutral',effects:[{type:'openSeas'}],lore:'',location:{type:'character',characterId:a.commanderId}} as unknown as GameState['artifacts'][string];
        s.characters[a.commanderId]!.artifacts.push('sea');
      }
      const r = resolveTurn(s,{n01:[{characterId:a.commanderId,code:'move_navy',params:{path:seaPath}}]},{...opts,rules});
      return r.reports.n01!.entries.map(e => /pirates halted|storm halted/.exec(e.text)?.[0]).find(Boolean) ?? 'none';
    });
    expect(halts(false)).toContain('storm halted');
    expect(halts(true)).not.toContain('storm halted');
    expect(halts(true)).toContain('pirates halted');
    expect(halts(false,true)).not.toContain('storm halted');
    expect(halts(false,true)).toContain('pirates halted');
  });

  it('an inland march leaves the fleet at its port and keeps charging upkeep', () => {
    const s = coastWorld();
    addArmy(s,'A','n01',h(0),{heavyInf:stack(150)},{navy:{warships:2,transports:1}});
    const upkeep = nationUpkeep(s,'n01',RULES).navy;
    const r = run(s,{n01:[moveArmy(s,'A',{path:[h(1)]})]}).state;
    expect(r.armies.A!.navy).toBeUndefined();
    expect(r.anchoredShips?.n01?.[h(0)]).toEqual({warships:2,transports:1});
    expect(nationUpkeep(r,'n01',RULES).navy).toBe(upkeep);
  });

  it('naval combat screens transports with warships', () => {
    const s = coastWorld();
    const hex = h(1,1);
    setRelation(s,'n01','n11',-2);
    const a = addArmy(s,'A','n01',hex,{heavyInf:stack(100)},{navy:{warships:1,transports:1}});
    addArmy(s,'B','n11',hex,{heavyInf:stack(100)},{navy:{warships:10,transports:1}});
    const r = resolveTurn(s,{n01:[{characterId:a.commanderId,code:'attack_army',params:{nationId:'n11'}}]},{rules:RULES,registry:createRegistry()});
    const report = r.reports.n01!.entries.find(e => e.data?.naval)!;
    expect(storyOf(report)).toBe('naval');
    expect(report.data?.sunk).toEqual([1,1,10-r.state.armies.B!.navy!.warships,0]);
    expect(r.state.armies.B!.navy!.warships).toBeLessThan(10);
    expect(r.state.armies.B!.navy!.transports).toBe(1);
    expect(r.state.armies.A).toBeUndefined();
  });

  it('armies with enough transports embark at docks, sail and land on a coast', () => {
    const s = coastWorld();
    addArmy(s, 'A', 'n01', h(0), { heavyInf: stack(300) }, { navy: { warships: 0, transports: 3 } });
    const r = run(s, { n01: [moveArmy(s, 'A', { path: seaPath })] });
    expect(r.state.armies.A!.hex).toBe(h(4));
    expect(r.reports.n01!.entries.find((x) => x.category === 'movement')!.text).toMatch(/arrived/);
  });

  it('no transports, too few transports or no docks: cannot go to sea', () => {
    const s = coastWorld();
    addArmy(s, 'A', 'n01', h(0), { heavyInf: stack(300) });
    expect(validateOrder(s, 'n01', moveArmy(s, 'A', { path: seaPath }), opts).join()).toMatch(/cannot move/);
    s.armies.A!.navy = { warships: 0, transports: 1 };
    expect(validateOrder(s, 'n01', moveArmy(s, 'A', { path: seaPath }), opts).join()).toMatch(/cannot move/);
    s.armies.A!.navy = { warships: 0, transports: 3 };
    s.pcs[`pc-${h(0)}`]!.docks = 'none';
    expect(validateOrder(s, 'n01', moveArmy(s, 'A', { path: seaPath }), opts).join()).toMatch(/cannot move/);
  });
});

describe('integration', () => {
  it('the default registry has the movement and command orders', () => {
    const codes = createRegistry().codes();
    for (const c of ['move_army', 'move_character', 'join_army', 'leave_army', 'recruit', 'create_army', 'transfer_troops', 'pick_up_food']) {
      expect(codes).toContain(c);
    }
  });
});

it('forms and moves a company by destination and disbands when the companion leaves',()=>{
  const s=smallWorld();
  addCharacter(s,'leader','n01',h(0));
  addCharacter(s,'member','n01',h(0));
  const result=run(s,{n01:[
    {characterId:'leader',code:'create_company',params:{}},
    {characterId:'member',code:'join_company',params:{characterId:'leader'}},
    {characterId:'leader',code:'move_company',params:{destination:h(3)}},
  ]});
  for (const code of ['create_company','join_company','move_company']) {
    expect(result.reports.n01!.entries.find(e => e.orderCode === code)?.data?.companyIds).toEqual(['leader','member']);
  }
  expect(result.state.characters.member).toMatchObject({hex:h(3),companyLeaderId:'leader'});
  expect(result.state.characters.leader!.hex).toBe(h(3));
  const next=run(result.state,{n01:[{characterId:'member',code:'leave_company',params:{}}]});
  expect(next.state.characters.leader!.companyLeaderId).toBeUndefined();
});
