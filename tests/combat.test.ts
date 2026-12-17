import { describe, expect, it } from 'vitest';
import {
  applyCasualties,
  applyPcFall,
  armyBaseStrength,
  armyStrength,
  casualtyPercents,
  commandMultiplier,
  duelValue,
  effectiveTactic,
  formBattles,
  moraleMultiplier,
  pcDefenseStrength,
  qualityFactor,
  resolveDuel,
  stackStrength,
  tacticMultiplier,
  type CombatIntent,
  type StrengthInput,
} from '../src/engine/combat';
import { neighborIds } from '../src/engine/hex';
import { combatModule, healCharacters, movementModule, OrderRegistry, validateOrder } from '../src/engine/orders';
import { createRng } from '../src/engine/rng';
import { RULES } from '../src/engine/rules';
import { resolveTurn } from '../src/engine/turn';
import { TACTICS, type GameState, type Order, type OrdersByNation, type RulesConfig } from '../src/engine/types';
import { addArmy, addCharacter, addPc, setRelation, setTerrain, smallWorld, stack } from './helpers/world';

const reg = new OrderRegistry().use(movementModule).use(combatModule);
const run = (s: GameState, orders: OrdersByNation, rules: RulesConfig = RULES) => resolveTurn(s, orders, { rules, registry: reg });
const cmd = (s: GameState, armyId: string, code: string, params: Order['params'] = {}): Order => ({ characterId: s.armies[armyId]!.commanderId, code, params });
const C = RULES.combat;
const H = '5,5';

function warWorld(seed = 3): GameState {
  const s = smallWorld(seed);
  for (const [a, b] of [['n01', 'n11'], ['n01', 'n12'], ['n02', 'n11'], ['n02', 'n12']] as const) setRelation(s, a, b, -2);
  setRelation(s, 'n01', 'n02', 2);
  setRelation(s, 'n11', 'n12', 2);
  for (const n of ['n01', 'n02', 'n11', 'n12']) setRelation(s, 'n21', n, 0);
  return s;
}

const input = (over: Partial<StrengthInput> = {}): StrengthInput => ({
  role: 'attack', terrain: 'plains', tactic: 'standard', enemyTactic: 'standard', defendStance: false, fortification: null, ...over,
});

describe('strength pieces', () => {
  it('quality, morale and command factors', () => {
    expect(qualityFactor(50, 0.6)).toBe(1);
    expect(qualityFactor(100, 0.6)).toBeCloseTo(1.3);
    expect(qualityFactor(0, 0.6)).toBeCloseTo(0.7);
    expect(moraleMultiplier(50, RULES)).toBe(1);
    expect(moraleMultiplier(100, RULES)).toBeGreaterThan(moraleMultiplier(20, RULES));
    expect(commandMultiplier(0, RULES)).toBe(1);
    expect(commandMultiplier(100, RULES)).toBeCloseTo(1 + C.commandFactor);
  });

  it('stack strength: count, base values, training, gear, terrain by troop type', () => {
    const st = stack(100, 50);
    expect(stackStrength('heavyInf', st, 'attack', 'plains', RULES)).toBeCloseTo(100 * C.attack.heavyInf);
    expect(stackStrength('heavyInf', st, 'defend', 'plains', RULES)).toBeCloseTo(100 * C.defense.heavyInf);
    expect(stackStrength('heavyInf', stack(200, 50), 'attack', 'plains', RULES)).toBeCloseTo(200 * C.attack.heavyInf);
    expect(stackStrength('heavyInf', stack(100, 80), 'attack', 'plains', RULES)).toBeGreaterThan(stackStrength('heavyInf', st, 'attack', 'plains', RULES));
    expect(stackStrength('heavyCav', st, 'attack', 'forest', RULES)).toBeLessThan(stackStrength('heavyCav', st, 'attack', 'plains', RULES));
    expect(stackStrength('lightInf', st, 'attack', 'forest', RULES)).toBeGreaterThan(stackStrength('lightInf', st, 'attack', 'plains', RULES));
  });

  it('army strength: commander, artifacts, defence bonuses', () => {
    const s = warWorld();
    const a = addArmy(s, 'A', 'n01', H, { heavyInf: stack(100, 50) });
    s.characters[a.commanderId]!.ranks.command = 0;
    const plain = armyStrength(s, a, input(), RULES);
    expect(plain.total).toBeCloseTo(armyBaseStrength(a, 'attack', 'plains', RULES));
    s.characters[a.commanderId]!.ranks.command = 60;
    expect(armyStrength(s, a, input(), RULES).command).toBeCloseTo(commandMultiplier(60, RULES));
    // artifact combatBonus on a character with the army
    s.artifacts.tx = { id: 'tx', name: 'Artifact tx', alignment: 'neutral', effects: [{ type: 'combatBonus', amount: 10 }], location: { kind: 'character', characterId: a.commanderId } };
    s.characters[a.commanderId]!.artifacts = ['tx'];
    expect(armyStrength(s, a, input(), RULES).artifacts).toBeCloseTo(1.1);
    expect(armyStrength(s, a, input({ role: 'defend' }), RULES).artifacts).toBe(1); // combatBonus is attack only
    // usableBy filter
    s.artifacts.tx.usableBy = ['dark'];
    expect(armyStrength(s, a, input(), RULES).artifacts).toBe(1);
    // defenders: terrain, fortification, stance
    const d0 = armyStrength(s, a, input({ role: 'defend' }), RULES).total;
    expect(armyStrength(s, a, input({ role: 'defend', terrain: 'hills' }), RULES).terrain).toBeCloseTo(1 + C.terrainDefense.hills! / 100);
    expect(armyStrength(s, a, input({ role: 'defend', fortification: 'castle' }), RULES).total).toBeCloseTo(d0 * (1 + C.fortificationDefensePercent.castle / 100));
    expect(armyStrength(s, a, input({ role: 'defend', defendStance: true }), RULES).total).toBeCloseTo(d0 * (1 + C.defendBonusPercent / 100));
    expect(armyStrength(s, a, input({ role: 'attack', fortification: 'castle', defendStance: true }), RULES).fortification).toBe(1);
  });

  it('PC defence grows with size, fortification and loyalty', () => {
    const s = smallWorld();
    const pc = addPc(s, H, 'n11', 'town', 'none');
    pc.loyalty = 50;
    expect(pcDefenseStrength(pc, RULES)).toBe(C.pcSizeDefense.town);
    pc.fortification = 'castle';
    expect(pcDefenseStrength(pc, RULES)).toBe(C.pcSizeDefense.town + C.fortification.castle);
    const before = pcDefenseStrength(pc, RULES);
    pc.loyalty = 90;
    expect(pcDefenseStrength(pc, RULES)).toBeGreaterThan(before);
  });
});

describe('tactics', () => {
  it('matrix is complete, zero on the diagonal, rock-paper-scissors-like', () => {
    for (const a of TACTICS) {
      expect(tacticMultiplier(a, a, RULES)).toBe(1);
      for (const b of TACTICS) expect(typeof C.tactics.matrix[a][b]).toBe('number');
    }
    expect(tacticMultiplier('charge', 'hold', RULES)).toBeLessThan(1);
    expect(tacticMultiplier('hold', 'charge', RULES)).toBeGreaterThan(1);
    expect(tacticMultiplier('ambush', 'charge', RULES)).toBeGreaterThan(1);
    expect(tacticMultiplier('surround', 'ambush', RULES)).toBeGreaterThan(1);
    expect(tacticMultiplier('hit_and_run', 'hold', RULES)).toBeGreaterThan(1);
  });

  it('terrain-restricted tactics fall back to the default', () => {
    expect(effectiveTactic('ambush', 'plains', RULES)).toBe(C.tactics.default);
    expect(effectiveTactic('ambush', 'forest', RULES)).toBe('ambush');
    expect(effectiveTactic('charge', 'plains', RULES)).toBe('charge');
  });

  it('set_tactic persists on the army and changes battle strength', () => {
    const s = warWorld();
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(100) });
    const r = run(s, { n01: [cmd(s, 'A', 'set_tactic', { tactic: 'hold' })] });
    expect(r.state.armies.A!.tactic).toBe('hold');
    const a = r.state.armies.A!;
    const vsCharge = armyStrength(r.state, a, input({ tactic: 'hold', enemyTactic: 'charge' }), RULES).total;
    const vsRun = armyStrength(r.state, a, input({ tactic: 'hold', enemyTactic: 'hit_and_run' }), RULES).total;
    expect(vsCharge).toBeGreaterThan(vsRun);
  });
});

describe('casualties', () => {
  it('stay within bounds; the loser suffers more; annihilation at high ratios', () => {
    for (const ratio of [1, 1.1, 1.5, 2, 3, 5, 5.99]) {
      const c = casualtyPercents(1000 * ratio, 1000, RULES);
      expect(c.annihilated).toBe(false);
      for (const p of [c.winner, c.loser]) {
        expect(p).toBeGreaterThanOrEqual(C.minCasualties);
        expect(p).toBeLessThanOrEqual(C.maxCasualties);
      }
      expect(c.loser).toBeGreaterThanOrEqual(c.winner);
    }
    expect(casualtyPercents(1000 * C.annihilationRatio, 1000, RULES)).toMatchObject({ annihilated: true, loser: 100 });
    expect(casualtyPercents(10, 0, RULES).annihilated).toBe(true);
  });

  it('applyCasualties removes a share of every stack, never below zero', () => {
    const s = smallWorld();
    const a = addArmy(s, 'A', 'n01', H, { heavyInf: stack(100), levies: stack(7) });
    expect(applyCasualties(a, 50)).toBe(50 + 4);
    expect(a.troops.heavyInf!.count).toBe(50);
    expect(applyCasualties(a, 100)).toBe(53);
    expect(a.troops).toEqual({});
    expect(applyCasualties(a, 100)).toBe(0);
  });
});

describe('army vs army', () => {
  it('a crushing attack annihilates the defender; both sides get detailed reports', () => {
    const s = warWorld();
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(1000, 60) });
    addArmy(s, 'B', 'n11', H, { levies: stack(50) });
    const r = run(s, { n01: [cmd(s, 'A', 'attack_army', { nationId: 'n11' })] });
    expect(r.state.armies.B).toBeUndefined();
    expect(r.state.armies.A!.troops.heavyInf!.count).toBeLessThan(1000);
    expect(r.state.armies.A!.troops.heavyInf!.count).toBeGreaterThanOrEqual(1000 * (1 - C.maxCasualties / 100));
    const own = r.reports.n01!.entries.find((e) => e.category === 'combat')!;
    expect(own.hexes).toContain(H);
    expect(own.data).toMatchObject({ battle: true, won: true, side: 'attacker' });
    expect(own.text).toMatch(/VICTORY/);
    const theirs = r.reports.n11!.entries.find((e) => e.category === 'combat')!;
    expect(theirs.data).toMatchObject({ battle: true, won: false, side: 'defender', destroyed: ['B'] });
    expect(theirs.text).toMatch(/DEFEAT/);
    expect(theirs.text).toMatch(/~\d+ troops/); // enemy forces only as estimates
  });

  it('no battle without an attack order or against no one', () => {
    const s = warWorld();
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(100) });
    addArmy(s, 'B', 'n11', H, { heavyInf: stack(100) });
    const r = run(s, { n01: [cmd(s, 'A', 'defend')], n11: [cmd(s, 'B', 'defend')] });
    expect(r.reports.n01!.entries.some((e) => e.category === 'combat')).toBe(false);
    const s2 = warWorld();
    addArmy(s2, 'A', 'n01', H, { heavyInf: stack(100) });
    const r2 = run(s2, { n01: [cmd(s2, 'A', 'attack_army')] });
    expect(r2.reports.n01!.entries.find((e) => e.orderCode === 'attack_army')!.success).toBe(false);
  });

  it('a beaten army with low morale routs to an adjacent own PC; with no exit it is destroyed', () => {
    const setup = (): GameState => {
      const s = warWorld();
      addArmy(s, 'A', 'n01', H, { heavyInf: stack(600, 50) });
      addArmy(s, 'B', 'n11', H, { heavyInf: stack(300, 50) }, { morale: 45 });
      return s;
    };
    const s = setup();
    const refuge = neighborIds(H)[0]!;
    addPc(s, refuge, 'n11', 'village');
    const r = run(s, { n01: [cmd(s, 'A', 'attack_army', { nationId: 'n11' })] });
    const b = r.state.armies.B!;
    expect(b.hex).toBe(refuge);
    expect(b.morale).toBe(45 - C.moraleLossLoser);
    expect(r.state.armies.A!.hex).toBe(H);
    expect(r.state.armies.A!.morale).toBe(50 + C.moraleGainWinner);
    const commander = r.state.characters[b.commanderId]!;
    if (commander.status === 'active') expect(commander.hex).toBe(refuge);
    expect(r.reports.n11!.entries.find((e) => e.category === 'combat')!.data).toMatchObject({ routed: ['B'] });

    const s2 = setup();
    for (const n of neighborIds(H)) setTerrain(s2, n, 'sea');
    const r2 = run(s2, { n01: [cmd(s2, 'A', 'attack_army', { nationId: 'n11' })] });
    expect(r2.state.armies.B).toBeUndefined();
  });

  it('multi-army battles: allies join each side, neutrals only watch', () => {
    const s = warWorld();
    addArmy(s, 'A1', 'n01', H, { heavyInf: stack(300) });
    addArmy(s, 'A2', 'n02', H, { heavyCav: stack(200) });
    addArmy(s, 'B1', 'n11', H, { heavyInf: stack(200) });
    addArmy(s, 'B2', 'n12', H, { lightInf: stack(200) });
    addArmy(s, 'N', 'n21', H, { levies: stack(100) });
    const intents: Record<string, CombatIntent> = { A1: { armyId: 'A1', nationId: 'n01', attackAll: false, attackNations: ['n11'], defend: false } };
    expect(formBattles(s, H, intents, RULES)).toEqual([{ hex: H, sides: [['n01', 'n02'], ['n11', 'n12']] }]);
    const r = run(s, { n01: [cmd(s, 'A1', 'attack_army', { nationId: 'n11' })] });
    for (const n of ['n01', 'n02', 'n11', 'n12']) {
      const e = r.reports[n]!.entries.find((x) => x.category === 'combat' && x.data?.battle === true)!;
      expect(e.data!.observed).toBeUndefined();
    }
    const obs = r.reports.n21!.entries.find((x) => x.category === 'combat')!;
    expect(obs.data).toMatchObject({ battle: true, observed: true });
    expect(r.state.armies.N!.troops.levies!.count).toBe(100);
  });

  it('is deterministic for the same state and orders', () => {
    const make = (): GameState => {
      const s = warWorld(77);
      addArmy(s, 'A', 'n01', H, { heavyInf: stack(400), archers: stack(100) });
      addArmy(s, 'B', 'n11', H, { heavyInf: stack(350), lightCav: stack(100) });
      return s;
    };
    const s1 = make();
    const s2 = make();
    const o1 = { n01: [cmd(s1, 'A', 'attack_army', { tactic: 'charge' })], n11: [cmd(s1, 'B', 'defend', { tactic: 'hold' })] };
    const a = run(s1, o1);
    const b = run(s2, o1);
    expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
    expect(JSON.stringify(a.reports)).toBe(JSON.stringify(b.reports));
  });

  it('characters with a losing army risk death; a dead commander is replaced', () => {
    const rules = structuredClone(RULES) as RulesConfig;
    rules.combat.commanderRisk = 100;
    rules.combat.destroyedCharacterRisk = 100;
    rules.combat.winnerCharacterRisk = 0;
    rules.combat.characterKillPercent = 100;
    const s = warWorld();
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(900) });
    const b = addArmy(s, 'B', 'n11', H, { heavyInf: stack(300) }, { morale: 90 });
    const r = run(s, { n01: [cmd(s, 'A', 'attack_army', { nationId: 'n11' })] }, rules);
    expect(r.state.characters[b.commanderId]!.status).toBe('dead');
    expect(r.state.characters[s.armies.A!.commanderId]!.status).toBe('active');

    // capture instead of death
    rules.combat.characterKillPercent = 0;
    rules.combat.characterCapturePercent = 100;
    const s2 = warWorld();
    addArmy(s2, 'A', 'n01', H, { heavyInf: stack(900) });
    const b2 = addArmy(s2, 'B', 'n11', H, { heavyInf: stack(300) }, { morale: 90 });
    const deputy = addCharacter(s2, 'dep', 'n11', H, 40);
    deputy.armyId = 'B';
    const r2 = run(s2, { n01: [cmd(s2, 'A', 'attack_army', { nationId: 'n11' })] }, rules);
    const cap = r2.state.characters[b2.commanderId]!;
    expect(cap.status).toBe('captive');
    expect(cap.captorNationId).toBe('n01');
    expect(cap.armyId).toBeUndefined();
  });
});

describe('army vs PC and post-combat', () => {
  it('captures an undefended PC; the capital moves and the old owner loses gold and loyalty', () => {
    const s = warWorld();
    const cap = addPc(s, H, 'n11', 'town', 'none');
    cap.capital = true;
    const other = addPc(s, '1,1', 'n11', 'village', 'none');
    other.loyalty = 60;
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(1000, 60) });
    const gold = s.nations.n11!.gold;
    const r = run(s, { n01: [cmd(s, 'A', 'attack_pc')] });
    const pc = r.state.pcs[cap.id]!;
    expect(pc.nationId).toBe('n01');
    expect(pc.loyalty).toBe(C.capturedLoyalty);
    expect(pc.capital).toBe(false);
    expect(r.state.pcs[other.id]!.capital).toBe(true);
    expect(r.state.pcs[other.id]!.loyalty).toBe(60 - C.capitalLossLoyalty);
    expect(r.state.nations.n11!.gold).toBe(gold - Math.floor((gold * C.capitalLossGoldPercent) / 100));
    const lossEntry = r.reports.n11!.entries.find((e) => e.data?.pcFall === true)!;
    expect(lossEntry.phase).toBe('postCombat');
    expect(lossEntry.data).toMatchObject({ capitalLost: true, newCapitalId: other.id });
    expect(r.reports.n01!.entries.some((e) => e.data?.pcFall === true && /captured/.test(e.text))).toBe(true);
  });

  it('a garrison must be beaten first; strong fortifications only get damaged', () => {
    const s = warWorld();
    const pc = addPc(s, H, 'n11', 'city', 'citadel');
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(200, 50) });
    const r = run(s, { n01: [cmd(s, 'A', 'attack_pc')] });
    expect(r.state.pcs[pc.id]!.nationId).toBe('n11');
    expect(r.reports.n01!.entries.find((e) => e.data?.assault === true)!.data).toMatchObject({ won: false });

    const s2 = warWorld();
    const pc2 = addPc(s2, H, 'n11', 'village', 'castle');
    pc2.loyalty = 50;
    // attack beats the defence but not by pcCaptureRatio: walls come down, PC holds (no random factor here)
    const rules = structuredClone(RULES) as RulesConfig;
    rules.combat.randomMinPercent = 100;
    rules.combat.randomMaxPercent = 100;
    const def = pcDefenseStrength(pc2, RULES) * tacticMultiplier(C.pcTactic, 'standard', RULES);
    const perUnit = C.attack.heavyInf * tacticMultiplier('standard', C.pcTactic, RULES);
    addArmy(s2, 'A', 'n01', H, { heavyInf: stack(Math.ceil((def * 1.2) / perUnit), 50) });
    s2.characters[s2.armies.A!.commanderId]!.ranks.command = 0;
    const r2 = run(s2, { n01: [cmd(s2, 'A', 'attack_pc')] }, rules);
    const after = r2.state.pcs[pc2.id]!;
    expect(after.fortification).toBe('fort');
    expect(after.nationId).toBe('n11');
  });

  it('raze reduces size; a razed camp is destroyed', () => {
    const s = warWorld();
    const pc = addPc(s, H, 'n11', 'camp', 'none');
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(800) });
    const r = run(s, { n01: [cmd(s, 'A', 'attack_pc', { mode: 'raze' })] });
    expect(r.state.pcs[pc.id]).toBeUndefined();
    expect(r.state.hexes[H]!.pcId).toBeUndefined();

    const s2 = smallWorld();
    const town = addPc(s2, H, 'n11', 'town', 'none');
    const res = applyPcFall(s2, { pcId: town.id, nationId: 'n01', armyId: 'x', mode: 'raze' }, RULES);
    expect(res).toMatchObject({ destroyed: false, mode: 'raze' });
    expect(s2.pcs[town.id]).toMatchObject({ size: 'village', nationId: 'n11' });
  });

  it('attack_pc validation: own PC and friendly owners are rejected while resolving', () => {
    const s = warWorld();
    addPc(s, H, 'n01', 'town');
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(100) });
    const r = run(s, { n01: [cmd(s, 'A', 'attack_pc')] });
    const e = r.reports.n01!.entries.find((x) => x.orderCode === 'attack_pc')!;
    expect(e.success).toBe(false);
    expect(e.text).toMatch(/our own/);
    // attack_army against an ally is invalid even in the UI
    const errs = validateOrder(s, 'n01', cmd(s, 'A', 'attack_army', { nationId: 'n02' }), { rules: RULES, registry: reg });
    expect(errs.join()).toMatch(/too friendly/);
  });
});

describe('challenges', () => {
  it('duel value uses challenge, artifacts, ranks and health', () => {
    const s = smallWorld();
    const c = addCharacter(s, 'c1', 'n01', H, 0);
    c.challenge = 20;
    expect(duelValue(s, c, RULES)).toBeCloseTo(20);
    s.artifacts.ty = { id: 'ty', name: 'Artifact ty', alignment: 'neutral', effects: [{ type: 'challengeBonus', amount: 25 }], location: { kind: 'character', characterId: 'c1' } };
    c.artifacts = ['ty'];
    expect(duelValue(s, c, RULES)).toBeCloseTo(45);
    c.ranks.command = 50;
    expect(duelValue(s, c, RULES)).toBeCloseTo(45 + 50 * C.challenge.commandWeight);
    const healthy = duelValue(s, c, RULES);
    c.health = 50;
    expect(duelValue(s, c, RULES)).toBeLessThan(healthy);
  });

  it('a far stronger challenger kills the opponent; artifacts drop in phase 8', () => {
    const s = warWorld();
    const a = addCharacter(s, 'c1', 'n01', H);
    a.challenge = 300;
    const b = addCharacter(s, 'c2', 'n11', H);
    b.challenge = 1;
    s.artifacts.tz = { id: 'tz', name: 'Artifact tz', alignment: 'neutral', effects: [], location: { kind: 'character', characterId: 'c2' } };
    b.artifacts = ['tz'];
    const r = run(s, { n01: [{ characterId: 'c1', code: 'challenge', params: { characterId: 'c2' } }] });
    expect(r.state.characters.c2!.status).toBe('dead');
    expect(r.state.characters.c2!.artifacts).toEqual([]);
    expect(r.state.artifacts.tz!.location).toEqual({ kind: 'hex', hex: H });
    expect(r.reports.n01!.entries.find((e) => e.orderCode === 'challenge')!.success).toBe(true);
    expect(r.reports.n11!.entries.some((e) => e.data?.duel === true)).toBe(true);
    expect(r.reports.n11!.entries.some((e) => e.data?.artifactsDropped !== undefined)).toBe(true);
  });

  it('resolveDuel is deterministic and wounds or kills the loser', () => {
    const duel = () => {
      const s = smallWorld();
      const a = addCharacter(s, 'c1', 'n01', H);
      const b = addCharacter(s, 'c2', 'n11', H);
      const rng = createRng(1234);
      return { r: resolveDuel(s, a, b, rng, RULES), s };
    };
    const x = duel();
    const y = duel();
    expect(x.r).toEqual(y.r);
    const loser = x.s.characters[x.r.loserId]!;
    expect(loser.status === 'dead' || loser.health < 100).toBe(true);
  });

  it('challenge validation: opponent must be hostile and in the same hex', () => {
    const s = warWorld();
    addCharacter(s, 'c1', 'n01', H);
    addCharacter(s, 'c2', 'n02', H);
    addCharacter(s, 'c3', 'n11', '1,1');
    expect(validateOrder(s, 'n01', { characterId: 'c1', code: 'challenge', params: { characterId: 'c2' } }, { rules: RULES, registry: reg }).join()).toMatch(/friendly/);
    const r = run(s, { n01: [{ characterId: 'c1', code: 'challenge', params: { characterId: 'c3' } }] });
    expect(r.reports.n01!.entries.find((e) => e.orderCode === 'challenge')!.success).toBe(false);
  });

  it('wounded characters heal each turn', () => {
    const s = smallWorld();
    const c = addCharacter(s, 'c1', 'n01', H);
    c.health = 50;
    const r = run(s, {});
    expect(r.state.characters.c1!.health).toBe(50 + RULES.characters.healPerTurn);
    healCharacters({ state: r.state, rules: RULES } as never);
    expect(r.state.characters.c1!.health).toBe(50 + 2 * RULES.characters.healPerTurn);
  });
});
