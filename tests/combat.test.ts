import { describe, expect, it } from 'vitest';
import {
  applyCasualties,
  applyDamage,
  applyPcFall,
  armyBaseStrength,
  armyConstitution,
  armyStrength,
  commandMultiplier,
  duelValue,
  effectiveTactic,
  formBattles,
  moraleMultiplier,
  pcDefenseStrength,
  relationMultiplier,
  resolveDuel,
  stackStrength,
  tacticMultiplier,
  troopModifier,
  type CombatIntent,
  type StrengthInput,
} from '../src/engine/combat';
import { neighborIds } from '../src/engine/hex';
import { combatModule, healCharacters, movementModule, OrderRegistry, validateOrder } from '../src/engine/orders';
import { createRng } from '../src/engine/rng';
import { RULES } from '../src/engine/rules';
import { resolveTurn } from '../src/engine/turn';
import { TACTICS, type GameState, type Order, type OrdersByNation, type RulesConfig } from '../src/engine/types';
import { addArmy, addCharacter, addPc, setRelation, smallWorld, stack } from './helpers/world';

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
  terrain: 'plains', tactic: 'standard', enemyTactic: 'standard', enemyNation: null, ...over,
});
const M = { terrain: 'plains' as const, tactic: null, command: 0, morale: 50 };

describe('strength pieces', () => {
  it('the modifier is the average of the eight rulebook figures', () => {
    const st = stack(100, 50); // training 50, weapons 50
    // training 50 + weapons 50 + plains (good, 100) + no tactic (100) + command 0 + climate 100 + terrain 100 + morale 50
    expect(troopModifier('heavyInf', st, M, RULES)).toBeCloseTo((50 + 50 + 100 + 100 + 0 + 100 + 100 + 50) / 8);
    expect(troopModifier('heavyCav', st, { ...M, terrain: 'forest' }, RULES)).toBeCloseTo((50 + 50 + 60 + 100 + 0 + 100 + 100 + 50) / 8);
    expect(troopModifier('heavyCav', st, { ...M, tactic: 'charge' }, RULES)).toBeCloseTo((50 + 50 + 100 + 115 + 0 + 100 + 100 + 50) / 8);
    expect(troopModifier('heavyCav', st, { ...M, tactic: 'ambush' }, RULES)).toBeCloseTo((50 + 50 + 100 + 90 + 0 + 100 + 100 + 50) / 8);
    expect(troopModifier('heavyInf', st, { ...M, command: 80, morale: 90 }, RULES)).toBeCloseTo((50 + 50 + 100 + 100 + 80 + 100 + 100 + 90) / 8);
    expect(moraleMultiplier(50, RULES)).toBe(1);
    expect(commandMultiplier(0, RULES)).toBe(1);
    expect(commandMultiplier(80, RULES)).toBeGreaterThan(1);
  });

  it('stack strength and constitution use the E-7 troop values', () => {
    const st = stack(100, 50);
    const mod = troopModifier('heavyInf', st, M, RULES) / 100;
    expect(stackStrength('heavyInf', st, M, RULES)).toBeCloseTo(100 * C.troops.heavyInf.strength * mod);
    expect(C.troops.heavyCav).toEqual({ strength: 16, constitution: 16 });
    expect(C.troops.archers).toEqual({ strength: 6, constitution: 2 });
    const s = smallWorld();
    const a = addArmy(s, 'A', 'n01', H, { heavyInf: stack(100, 50), archers: { count: 10, training: 50, weapons: 50, armor: 0 } });
    // constitution raised by armour as a percent
    expect(armyConstitution(a, RULES)).toBeCloseTo(100 * 10 * 1.5 + 10 * 2);
  });

  it('army strength: commander rank, artifacts, tactics and relations', () => {
    const s = warWorld();
    const a = addArmy(s, 'A', 'n01', H, { heavyInf: stack(100, 50) });
    s.characters[a.commanderId]!.ranks.command = 0;
    const plain = armyStrength(s, a, input({ tactic: null, enemyTactic: null }), RULES);
    expect(plain.total).toBeCloseTo(armyBaseStrength(a, 'attack', 'plains', RULES) * moraleMultiplier(a.morale, RULES));
    s.characters[a.commanderId]!.ranks.command = 60;
    expect(armyStrength(s, a, input(), RULES).command).toBe(60);
    s.artifacts.tx = { id: 'tx', name: 'Artifact tx', alignment: 'neutral', effects: [{ type: 'combatBonus', amount: 10 }], location: { kind: 'character', characterId: a.commanderId } };
    s.characters[a.commanderId]!.artifacts = ['tx'];
    expect(armyStrength(s, a, input(), RULES).artifacts).toBe(10); // flat combat points
    s.artifacts.tx.usableBy = ['dark'];
    expect(armyStrength(s, a, input(), RULES).artifacts).toBe(0);
    // Effect of Relations on Combat: hated +25%, friendly -25%
    expect(relationMultiplier(s, 'n01', 'n11', RULES)).toBeCloseTo(1.25);
    expect(relationMultiplier(s, 'n01', 'n02', RULES)).toBeCloseTo(0.75);
    const base = armyStrength(s, a, input(), RULES).total;
    expect(armyStrength(s, a, input({ enemyNation: 'n11' }), RULES).total).toBeCloseTo(base * 1.25);
  });

  it('PC defence: size + fortification value, raised by loyalty as a percent', () => {
    const s = smallWorld();
    const pc = addPc(s, H, 'n11', 'town', 'none');
    pc.loyalty = 50;
    expect(pcDefenseStrength(pc, RULES)).toBe(1000 * 1.5);
    pc.fortification = 'castle';
    expect(pcDefenseStrength(pc, RULES)).toBe((1000 + 10000) * 1.5);
    pc.loyalty = 0;
    expect(pcDefenseStrength(pc, RULES)).toBe(11000);
  });
});

describe('tactics', () => {
  it('Tactic vs Tactic table: +10 best against, -10 worst against', () => {
    for (const a of TACTICS) {
      expect(tacticMultiplier(a, a, RULES)).toBe(1);
      for (const b of TACTICS) expect(typeof C.tactics.matrix[a][b]).toBe('number');
    }
    expect(tacticMultiplier('charge', 'hit_and_run', RULES)).toBeCloseTo(1.1);
    expect(tacticMultiplier('charge', 'ambush', RULES)).toBeCloseTo(0.9);
    expect(tacticMultiplier('ambush', 'charge', RULES)).toBeCloseTo(1.1);
    expect(tacticMultiplier('standard', 'flank', RULES)).toBeCloseTo(1.1);
  });

  it('unknown tactics (old saves) fall back to the default', () => {
    expect(effectiveTactic('hold' as never, 'plains', RULES)).toBe(C.tactics.default);
    expect(effectiveTactic('charge', 'plains', RULES)).toBe('charge');
  });
});

describe('damage', () => {
  it('damage takes the same share of every troop type; a pool soaks it first', () => {
    const s = smallWorld();
    const a = addArmy(s, 'A', 'n01', H, { heavyInf: { count: 100, training: 50, weapons: 50, armor: 0 }, levies: { count: 100, training: 50, weapons: 50, armor: 0 } });
    const total = armyConstitution(a, RULES); // 1000 + 200
    const pool = { left: 200 };
    applyDamage(a, 200 + total / 2, pool, RULES);
    expect(pool.left).toBe(0);
    expect(a.troops.heavyInf!.count).toBe(50);
    expect(a.troops.levies!.count).toBe(50);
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
  it('fights rounds until one side is gone; both sides get detailed reports and a combat view', () => {
    const s = warWorld();
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(1000, 60) });
    addArmy(s, 'B', 'n11', H, { levies: stack(200) });
    const r = run(s, { n01: [cmd(s, 'A', 'attack_army', { nationId: 'n11' })] });
    expect(r.state.armies.B).toBeUndefined();
    expect(r.state.armies.A!.troops.heavyInf!.count).toBeLessThan(1000);
    const own = r.reports.n01!.entries.find((e) => e.category === 'combat')!;
    expect(own.hexes).toContain(H);
    expect(own.data).toMatchObject({ battle: true, won: true, side: 'attacker' });
    expect(own.text).toMatch(/VICTORY/);
    expect(own.combat?.kind).toBe('battle');
    expect(own.combat!.rounds.length).toBeGreaterThan(0);
    expect(own.combat!.sides[1].armies[0]!.outcome).toBe('destroyed');
    expect(own.combat!.sides[0].armies[0]!.before.heavyInf).toBe(1000);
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

  it('a beaten army never routs away: it stays in the hex with its commander', () => {
    const s = warWorld();
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(600, 50) });
    addArmy(s, 'B', 'n11', H, { heavyInf: stack(300, 50) }, { morale: 45 });
    addPc(s, neighborIds(H)[0]!, 'n11', 'village');
    const r = run(s, { n01: [cmd(s, 'A', 'attack_army', { nationId: 'n11' })] });
    expect(r.state.armies.A!.morale).toBeGreaterThanOrEqual(50 + C.moraleGainWinner[0]);
    expect(r.state.armies.A!.morale).toBeLessThanOrEqual(50 + C.moraleGainWinner[1]);
    const b = r.state.armies.B;
    if (b) {
      expect(b.hex).toBe(H);
    }
    const commander = r.state.characters[s.armies.B!.commanderId]!;
    if (commander.status === 'active') expect(commander.hex).toBe(H);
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

  it('preserves embedded casters and only active combat spells for playback', () => {
    const s = warWorld();
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(900) });
    addArmy(s, 'B', 'n11', H, { heavyInf: stack(300) });
    const mage = addCharacter(s, 'caster', 'n01', H);
    mage.armyId = 'A';
    const spell = Object.values(s.spells)[0]!;
    mage.buffs = [
      { spellId: spell.id, untilTurn: s.turn, effects: [{ type: 'combatPoints', side: 'offense', min: 30, max: 30 }] },
      { untilTurn: s.turn - 1, effects: [{ type: 'battleMorale', target: 'own', min: 10, max: 10 }] },
      { untilTurn: s.turn, effects: [{ type: 'stealthBonus', amount: 5 }] },
    ];
    const result = run(s, { n01: [cmd(s, 'A', 'attack_army', { nationId: 'n11' })] });
    const view = result.reports.n01!.entries.find(e => e.combat)!.combat!;
    expect(view.fates.find(f => f.characterId === mage.id)).toMatchObject({ armyId: 'A', battleSpells: [spell.name] });
    expect(view.fates.filter(f => f.battleSpells)).toHaveLength(1);
  });

  it('losers may be captured as hostages, killed or wounded; the victorious commander always survives', () => {
    const rules = structuredClone(RULES) as RulesConfig;
    rules.combat.loserFate = { capturePercent: 0, killPercent: 100, woundPercent: 0 };
    rules.combat.winnerCharacterRisk = 100;
    const s = warWorld();
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(900) });
    const b = addArmy(s, 'B', 'n11', H, { heavyInf: stack(300) }, { morale: 90 });
    const r = run(s, { n01: [cmd(s, 'A', 'attack_army', { nationId: 'n11' })] }, rules);
    expect(r.state.characters[b.commanderId]!.status).toBe('dead');
    expect(r.state.characters[s.armies.A!.commanderId]!.status).toBe('active');
    expect(r.state.characters[s.armies.A!.commanderId]!.health).toBe(100);

    rules.combat.loserFate = { capturePercent: 100, killPercent: 0, woundPercent: 0 };
    const s2 = warWorld();
    addArmy(s2, 'A', 'n01', H, { heavyInf: stack(900) });
    const b2 = addArmy(s2, 'B', 'n11', H, { heavyInf: stack(300) }, { morale: 90 });
    s2.artifacts.tx = { id: 'tx', name: 'Artifact tx', alignment: 'neutral', effects: [{ type: 'combatBonus', amount: 10 }], location: { kind: 'character', characterId: b2.commanderId } };
    s2.characters[b2.commanderId]!.artifacts = ['tx'];
    const r2 = run(s2, { n01: [cmd(s2, 'A', 'attack_army', { nationId: 'n11' })] }, rules);
    const cmdr = r2.state.characters[b2.commanderId]!;
    expect(cmdr.status).toBe('captive');
    expect(cmdr.heldById).toBe(s2.armies.A!.commanderId);
    expect(r2.state.characters[s2.armies.A!.commanderId]!.artifacts).toContain('tx');
    const view = r2.reports.n01!.entries.find((e) => e.combat)!.combat!;
    expect(view.fates.find((f) => f.characterId === b2.commanderId)).toMatchObject({ kind: 'captured', artifacts: ['Artifact tx'], artifactsTo: 'captor' });
  });

  it('a beaten army of 100+ troops stays in the hex; under 100 it disbands', () => {
    const rules = structuredClone(RULES) as RulesConfig;
    rules.combat.loserFate = { capturePercent: 0, killPercent: 0, woundPercent: 0 };
    const s = warWorld(5);
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(1200) });
    addArmy(s, 'B', 'n11', H, { heavyInf: stack(800) });
    const r = run(s, { n01: [cmd(s, 'A', 'attack_army', { nationId: 'n11' })] }, rules);
    const b = r.state.armies.B;
    if (b) {
      expect(b.hex).toBe(H);
      expect(Object.values(b.troops).reduce((n, t) => n + (t?.count ?? 0), 0)).toBeGreaterThanOrEqual(100);
    } else expect(r.state.characters[s.armies.B?.commanderId ?? 'x']?.hex ?? H).toBe(H);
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
    expect(lossEntry.phase).toBe('combat');
    expect(lossEntry.data).toMatchObject({ capitalLost: true, newCapitalId: other.id });
    expect(r.reports.n01!.entries.some((e) => e.data?.pcFall === true && /captured/.test(e.text))).toBe(true);
  });

  it('a garrison must be beaten first; the walls hold unless strength reaches the defensive value', () => {
    const s = warWorld();
    const pc = addPc(s, H, 'n11', 'city', 'citadel');
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(200, 50) });
    const r = run(s, { n01: [cmd(s, 'A', 'attack_pc')] });
    expect(r.state.pcs[pc.id]!.nationId).toBe('n11');
    const rep = r.reports.n01!.entries.find((e) => e.data?.assault === true)!;
    expect(rep.data).toMatchObject({ won: false });
    expect(rep.combat?.pc).toMatchObject({ success: false, size: 'city' });

    const s2 = warWorld();
    const pc2 = addPc(s2, H, 'n11', 'camp', 'none');
    pc2.loyalty = 0;
    addArmy(s2, 'A', 'n01', H, { heavyInf: stack(400, 50) });
    const r2 = run(s2, { n01: [cmd(s2, 'A', 'attack_pc')] });
    expect(r2.state.pcs[pc2.id]?.nationId).toBe('n01');
    expect(r2.state.pcs[pc2.id]!.fortification).toBe('none');
  });

  it('destroy reduces a PC to ruins; capture drops it one size (rulebook 250/255)', () => {
    const s = warWorld();
    const pc = addPc(s, H, 'n11', 'camp', 'none');
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(800) });
    const r = run(s, { n01: [cmd(s, 'A', 'destroy_pc')] });
    expect(r.state.pcs[pc.id]).toBeUndefined();
    expect(r.state.hexes[H]!.pcId).toBeUndefined();

    const s2 = smallWorld();
    const town = addPc(s2, H, 'n11', 'town', 'none');
    const res = applyPcFall(s2, { pcId: town.id, nationId: 'n01', armyId: 'x', mode: 'raze' }, RULES);
    expect(res).toMatchObject({ destroyed: true, mode: 'raze' });
    expect(s2.pcs[town.id]).toBeUndefined();
    const city = addPc(s2, '5,5', 'n11', 'town', 'none');
    expect(applyPcFall(s2, { pcId: city.id, nationId: 'n01', armyId: 'x', mode: 'capture' }, RULES)).toMatchObject({ destroyed: false, mode: 'capture' });
    expect(s2.pcs[city.id]).toMatchObject({ size: 'village', nationId: 'n01' });
  });

  it('a PC an ally already took this turn is not taken again', () => {
    const s = smallWorld();
    setRelation(s, 'n01', 'n02', 2);
    const pc = addPc(s, H, 'n02', 'town', 'none');
    expect(applyPcFall(s, { pcId: pc.id, nationId: 'n01', armyId: 'x', mode: 'capture' }, RULES)).toBeNull();
    expect(s.pcs[pc.id]!.nationId).toBe('n02');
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
    const [lo, hi] = RULES.characters.healRange;
    const h1 = r.state.characters.c1!.health;
    expect(h1).toBeGreaterThanOrEqual(50 + lo);
    expect(h1).toBeLessThanOrEqual(50 + hi);
    healCharacters({ state: r.state, rules: RULES, rng: createRng(7) } as never);
    expect(r.state.characters.c1!.health - h1).toBeGreaterThanOrEqual(lo);
    expect(r.state.characters.c1!.health - h1).toBeLessThanOrEqual(hi);
  });
});

describe('allied population centres', () => {
  it('cannot be captured, destroyed, threatened or besieged, even with poor relations', () => {
    const s = warWorld();
    setRelation(s, 'n01', 'n02', -2);
    addPc(s, H, 'n02', 'town', 'none');
    addArmy(s, 'A', 'n01', H, { heavyInf: stack(1000) });
    s.characters['cmd-A']!.ranks.command = 80;
    for (const code of ['attack_pc', 'destroy_pc', 'threaten_pc', 'siege_pc']) {
      const errs = validateOrder(s, 'n01', cmd(s, 'A', code), { rules: RULES, registry: reg });
      expect(errs.join(), code).toMatch(/our ally/);
    }
  });
});
