import { describe, expect, it } from 'vitest';
import { armyLandPoints } from '../src/engine/army';
import { hexLabel } from '../src/engine/hex';
import { armyStepCost, characterStepCost, findRoute, landStepCost, planRoute } from '../src/engine/movement';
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
    expect(finalHex({ heavyCav: stack(100), lightCav: stack(50) })).toBe(steps(M.cavalryArmyPoints));
    expect(finalHex({ heavyCav: stack(100), levies: stack(50) })).toBe(steps(M.slowArmyPoints));
    expect(finalHex({ heavyInf: stack(100) }, true)).toBe(steps(M.armyPoints * (1 + M.forcedMarchPercent / 100)));
  });

  it('forced march costs morale and food; characters follow the army; report gives path and reason', () => {
    const s = smallWorld();
    const a = addArmy(s, 'A', 'n01', h(0), { heavyInf: stack(100) }, { morale: 50, food: 1000 });
    const rider = addCharacter(s, 'rider', 'n01', h(0));
    rider.armyId = 'A';
    const r = run(s, { n01: [moveArmy(s, 'A', { destination: h(9), forcedMarch: true })] });
    const out = r.state.armies.A!;
    expect(out.morale).toBe(50 - M.forcedMarchMoraleLoss);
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

  it('disliked (one-sided) counts as hostile; neutral and friendly armies let it pass', () => {
    const s = smallWorld();
    setRelation(s, 'n01', 'n21', 0);
    setRelation(s, 'n01', 'n02', 2);
    addArmy(s, 'A', 'n01', h(0), { heavyCav: stack(100) });
    addArmy(s, 'N', 'n21', h(1), { heavyInf: stack(50) });
    addArmy(s, 'F', 'n02', h(2), { heavyInf: stack(50) });
    const r = run(s, { n01: [moveArmy(s, 'A', { destination: h(9) })] });
    expect(r.state.armies.A!.hex).toBe(h(6));
    s.nations.n21!.relations.n01 = -1; // the neutral now dislikes n01
    expect(run(s, { n01: [moveArmy(s, 'A', { destination: h(9) })] }).state.armies.A!.hex).toBe(h(1));
  });

  it('hostile fortified PCs stop armies; neutral fortifications and open towns do not', () => {
    const s = smallWorld();
    setRelation(s, 'n01', 'n11', -2);
    setRelation(s, 'n01', 'n21', 0);
    addArmy(s, 'A', 'n01', h(0), { heavyCav: stack(100) });
    addPc(s, h(1), 'n11', 'village', 'none');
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
    addCharacter(s, 'far', 'n06', h(9, 9));
    const r = run(s, { n01: [moveArmy(s, 'A', { destination: h(4) })] });
    expect(r.state.armies.A!.hex).toBe(h(4));
    const seen = r.reports.n05!.entries.find((x) => x.data?.sighting === true)!;
    expect(seen.hexes).toEqual([h(4)]);
    expect(seen.data?.approxTroops).toBe(100);
    expect(r.reports.n06!.entries.some((x) => x.data?.sighting === true)).toBe(false);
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
  it('move within range by destination or path; out of range is rejected', () => {
    const s = smallWorld();
    addCharacter(s, 'x', 'n01', h(0));
    const reach = Math.floor(M.characterPoints / M.characterCost.plains!);
    const ok = run(s, { n01: [{ characterId: 'x', code: 'move_character', params: { destination: h(reach) } }] });
    expect(ok.state.characters.x!.hex).toBe(h(reach));
    expect(validateOrder(s, 'n01', { characterId: 'x', code: 'move_character', params: { destination: h(reach + 1) } }, opts).join()).toMatch(/out of range/);
    expect(validateOrder(s, 'n01', { characterId: 'x', code: 'move_character', params: { path: [h(1), h(2), h(3), h(4), h(5), h(6), h(7)] } }, opts).join()).toMatch(/movement points/);
    const p = run(s, { n01: [{ characterId: 'x', code: 'move_character', params: { path: [h(1), h(1, 3)] } }] });
    expect(p.state.characters.x!.hex).toBe(h(1, 3));
  });

  it('commanders must use move_army; join and leave armies', () => {
    const s = smallWorld();
    const a = addArmy(s, 'A', 'n01', h(0), { heavyInf: stack(100) });
    addCharacter(s, 'x', 'n01', h(0));
    expect(validateOrder(s, 'n01', { characterId: a.commanderId, code: 'move_character', params: { destination: h(1) } }, opts).join()).toMatch(/use move_army/);
    const r = run(s, { n01: [{ characterId: 'x', code: 'join_army', params: { armyId: 'A' } }, moveArmy(s, 'A', { destination: h(2) })] });
    expect(r.state.characters.x!.armyId).toBe('A');
    expect(r.state.characters.x!.hex).toBe(h(2));
    const r2 = run(r.state, { n01: [{ characterId: 'x', code: 'leave_army', params: {} }, moveArmy(r.state, 'A', { destination: h(4) })] });
    expect(r2.state.characters.x!.armyId).toBeUndefined();
    expect(r2.state.characters.x!.hex).toBe(h(2));
    expect(r2.state.armies.A!.hex).toBe(h(4));
    expect(validateOrder(s, 'n01', { characterId: a.commanderId, code: 'leave_army', params: {} }, opts).join()).toMatch(/transfer command/);
  });
});

describe('navies', () => {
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
    s.armies.A!.navy = { warships: 0, transports: 2 };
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
