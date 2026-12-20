import { describe, expect, it } from 'vitest';
import { generateNationOrders } from '../src/engine/ai';
import { CATALOGS, gameTitle, getScenarioBundle, newGame } from './helpers/fixtureData';
import { createRegistry } from '../src/engine/orders';
import { RULES, validateRules } from '../src/engine/rules';
import { resolveTurn } from '../src/engine/turn';
import type { GameState, OrdersByNation, RulesConfig } from '../src/engine/types';
import { categoryValue, evaluateVictory, nationRankings, rankValues, shouldEliminate } from '../src/engine/victory';
import { validateScenarioBundle } from '../src/engine/worldData';
import { addArmy, addCharacter, addPc, smallWorld, stack } from './helpers/world';

const reg = createRegistry();
const run = (s: GameState, orders: OrdersByNation = {}, rules: RulesConfig = RULES) => resolveTurn(s, orders, { rules, registry: reg });

/** n01 (free, player) holds a town at 0,0; n11 (dark) a village at 9,9 with an army; every other nation holds nothing. */
function world(): GameState {
  const s = smallWorld(5);
  s.scenario.victory = [];
  addPc(s, '0,0', 'n01', 'city').capital = true;
  addCharacter(s, 'p1', 'n01', '0,0');
  addPc(s, '9,9', 'n11', 'village').capital = true;
  addArmy(s, 'd1', 'n11', '9,9', { heavyInf: stack(300) });
  return s;
}

describe('nation elimination', () => {
  it('eliminates a nation without PCs and armies: characters die, everyone is told', () => {
    const s = world();
    addCharacter(s, 'x1', 'n12', '5,5');
    expect(shouldEliminate(s, 'n12', RULES)).toBe(true);
    expect(shouldEliminate(s, 'n11', RULES)).toBe(false);
    const r = run(s);
    expect(r.state.nations.n12!.eliminated).toBe(true);
    expect(r.state.nations.n12!.eliminatedTurn).toBe(s.turn);
    expect(r.state.characters.x1!.status).toBe('dead');
    expect(r.state.nations.n11!.eliminated).toBe(false);
    expect(r.state.nations.n01!.eliminated).toBe(false);
    expect(r.reports.n01!.entries.some((e) => e.data?.eliminated && e.data.nationId === 'n12')).toBe(true);
    // eliminated nations get no further orders or VP
    const next = run(r.state, { n12: [{ characterId: 'x1', code: 'set_tax', params: { rate: 50 } }] });
    expect(next.state.nations.n12!.victoryPoints).toBe(r.state.nations.n12!.victoryPoints);
  });

  it('ends the game in defeat when the player is eliminated', () => {
    const s = world();
    delete s.pcs['pc-0,0'];
    delete s.hexes['0,0']!.pcId;
    const r = run(s);
    expect(r.state.nations.n01!.eliminated).toBe(true);
    expect(r.state.gameOver).toMatchObject({ condition: 'player_eliminated', playerOutcome: 'defeat' });
    expect(r.reports.n01!.entries.some((e) => e.data?.gameOver)).toBe(true);
  });

  it('a bankrupt player loses even when its alliance leads', () => {
    const s = world();
    s.nations.n01!.collapsedTurn = s.turn;
    s.nations.n01!.collapseReason = 'bankrupt';
    s.nations.n11!.victoryPoints = 0;
    s.nations.n01!.victoryPoints = 5000;
    const go = evaluateVictory(s, RULES, s.turn);
    expect(go).toMatchObject({ condition: 'player_eliminated', playerOutcome: 'defeat' });
  });
});

describe('victory points', () => {
  it('ranks values competition-style and skips zeroes', () => {
    expect(rankValues({ a: 10, b: 5, c: 10, d: 0 })).toEqual({ a: 1, c: 1, b: 3 });
  });

  it('awards rank points per category every turn and keeps a log', () => {
    const s = world();
    expect(categoryValue(s, 'n01', 'pcs', RULES)).toBe(RULES.victory.pcValue.city + RULES.victory.capitalValue);
    const r = run(s);
    const n01 = r.state.nations.n01!;
    const n11 = r.state.nations.n11!;
    expect(n01.vp?.rank.pcs).toBe(1);
    expect(n01.vp?.last.pcs).toBe(RULES.victory.rankPoints[0]);
    expect(n11.vp?.rank.pcs).toBe(2);
    expect(n11.vp?.rank.military).toBe(1);
    const sum = (o: Record<string, number | undefined>) => Object.values(o).reduce<number>((a, b) => a + (b ?? 0), 0);
    expect(n01.victoryPoints).toBe(sum(n01.vp!.total));
    const r2 = run(r.state);
    expect(r2.state.nations.n01!.victoryPoints).toBe(n01.victoryPoints); // recalculated, not cumulative
  });

  it('pays scenario goals once (or per turn)', () => {
    const s = world();
    s.nations.n01!.goals = [
      { kind: 'own_pcs', count: 1, points: 50 },
      { kind: 'hold_pcs', pcIds: ['pc-0,0'], points: 3, perTurn: true },
      { kind: 'eliminate_nation', nationId: 'n12', points: 20 },
    ];
    const r = run(s);
    expect(r.state.nations.n01!.vp?.last.goals).toBe(73);
    const r2 = run(r.state);
    expect(r2.state.nations.n01!.vp?.last.goals).toBe(3);
    expect(r2.state.nations.n01!.goalsDone).toEqual([0, 2]);
  });
});

describe('victory conditions', () => {
  it('eliminate_alliance: the other side wins when every member is gone', () => {
    const s = world();
    s.scenario.victory = [{ kind: 'eliminate_alliance', alliance: 'dark' }];
    delete s.pcs['pc-9,9'];
    delete s.hexes['9,9']!.pcId;
    delete s.armies.d1;
    const r = run(s);
    expect(r.state.gameOver).toMatchObject({ condition: 'eliminate_alliance', winner: 'free', alliance: 'free', playerOutcome: 'victory' });
    expect(r.state.gameOver!.rankings![0]!.eliminated).toBe(false);
  });

  it('eliminate_alliance: an alliance that holds almost nothing collapses', () => {
    const s = world();
    for (let i = 0; i < 30; i++) addPc(s, `${i % 10},${1 + Math.floor(i / 10)}`, 'n01', 'village');
    s.scenario.victory = [{ kind: 'eliminate_alliance', alliance: 'dark' }];
    const r = run(s);
    expect(r.state.nations.n11!.eliminated).toBe(false);
    expect(r.state.gameOver).toMatchObject({ condition: 'alliance_collapse', winner: 'free' });
  });

  it('victory_points: the first nation over the threshold wins', () => {
    const s = world();
    s.scenario.victory = [{ kind: 'victory_points', points: 100 }];
    s.nations.n11!.victoryPoints = 150;
    const r = run(s);
    expect(r.state.gameOver).toMatchObject({ condition: 'victory_points', winner: 'n11', alliance: 'dark', playerOutcome: 'defeat', topNationId: 'n11' });
  });

  it('hold_pcs: one side must hold the PCs for N consecutive turns', () => {
    const s = world();
    s.scenario.victory = [{ kind: 'hold_pcs', pcIds: ['pc-0,0'], turns: 2 }];
    const r1 = run(s);
    expect(r1.state.gameOver).toBeUndefined();
    expect(r1.state.victoryProgress?.['hold_pcs:0']).toEqual({ side: 'free', turns: 1 });
    const r2 = run(r1.state);
    expect(r2.state.gameOver).toMatchObject({ condition: 'hold_pcs', winner: 'free' });
  });

  it('turn_limit: the side with more VP wins; the state is final', () => {
    const s = world();
    s.scenario.victory = [{ kind: 'turn_limit', turn: s.turn }];
    s.nations.n11!.victoryPoints = 500;
    const r = run(s);
    expect(r.state.gameOver).toMatchObject({ condition: 'turn_limit', winner: 'dark', playerOutcome: 'defeat', turn: s.turn });
    // evaluating again keeps the first result
    expect(evaluateVictory(r.state, RULES, r.state.turn)).toBe(r.state.gameOver);
  });

  it('rankings put survivors first by VP', () => {
    const s = world();
    for (const n of Object.values(s.nations)) n.victoryPoints = 0;
    s.nations.n11!.victoryPoints = 7;
    s.nations.n12!.eliminated = true;
    s.nations.n12!.victoryPoints = 99;
    const ranks = nationRankings(s);
    expect(ranks[0]!.nationId).toBe('n11');
    expect(ranks.findIndex((x) => x.nationId === 'n12')).toBeGreaterThan(ranks.findIndex((x) => x.nationId === 'n01'));
  });
});

describe('intel sightings and bot fog of war', () => {
  it('records foreign units the player sees as last-known snapshots and clears stale ones', () => {
    const s = world();
    addArmy(s, 'd2', 'n11', '1,0', { lightInf: stack(120) });
    const r = run(s);
    const snap = r.state.intel.n01!['1,0'];
    expect(snap).toMatchObject({ source: 'sight', turn: s.turn });
    expect(snap!.armies?.[0]).toMatchObject({ id: 'd2', nationId: 'n11' });
    expect(r.state.intel.n11?.['0,0']?.source).toBe('sight');
    const moved = structuredClone(r.state);
    moved.armies.d2!.hex = '9,8';
    moved.characters['cmd-d2']!.hex = '9,8';
    const r2 = run(moved);
    expect(r2.state.intel.n01!['1,0']).toBeUndefined();
  });

  it('with ai.omniscient = false every nation records sightings and bots still plan', () => {
    const rules = structuredClone(RULES) as RulesConfig;
    rules.ai.omniscient = false;
    const s = world();
    addArmy(s, 'd2', 'n11', '1,0', { lightInf: stack(120) });
    const r = run(s, {}, rules);
    expect(r.state.intel.n11!['0,0']).toMatchObject({ source: 'sight' });
    const g = newGame('scenario-a', 'n01', 3);
    const fog = generateNationOrders(g, 'n11', { rules });
    expect(fog.length).toBeGreaterThan(0);
  });
});

describe('data: rules and game title', () => {
  it('validates the victory section and ai.omniscient', () => {
    const bad = structuredClone(RULES) as unknown as Record<string, any>;
    delete bad.victory;
    expect(() => validateRules(bad)).toThrow(/victory/);
    const bad2 = structuredClone(RULES) as unknown as Record<string, any>;
    delete bad2.ai.omniscient;
    expect(() => validateRules(bad2)).toThrow(/ai\.omniscient/);
  });

  it('reads the title from data/names.json and validates nation goals', () => {
    expect(gameTitle()).toBe(CATALOGS.names.game?.title || 'Middle Earth Play-Solo');
    const b = structuredClone(getScenarioBundle('scenario-a'));
    b.scenario.nations[0]!.goals = [{ kind: 'hold_pcs', pcIds: ['nope'], points: 5 }];
    const catalogs = structuredClone(CATALOGS);
    (catalogs.names as Record<string, unknown>).game = { title: 7 };
    const problems = validateScenarioBundle(b, catalogs, RULES);
    expect(problems.some((p) => /goals\[0\]: unknown pc "nope"/.test(p))).toBe(true);
    expect(problems.some((p) => /"game" must be/.test(p))).toBe(true);
  });
});
