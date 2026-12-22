import { describe, expect, it } from 'vitest';
import { addArmy, addCharacter, addPc, setRelation, smallWorld, stack } from './helpers/world';
import { resolveDuel } from '../src/engine/combat';
import { createRng } from '../src/engine/rng';
import { dragonChance, guardianChance } from '../src/engine/encounters';
import { DRAGON_MOODS, MOOD_REPLY, dragonMood, featBonus, featKey } from '../src/engine/minigames';
import { findChance, researchChance } from '../src/engine/orders/magic';
import { RULES } from '../src/engine/rules';
import { endTurn } from '../src/engine/turn';
import type { Encounter, Spell } from '../src/engine/types';
import { encounterReplies } from '../src/ui/panels/encounter';
import { hintsFor } from '../src/ui/minigames/hints';
import { turnGames } from '../src/ui/minigames/launch';
import { ordersSummary } from '../src/ui/logic/orders';
import { getDefaultRegistry } from '../src/engine/orders';
import type { GameUi } from '../src/ui/context';
import { gap } from '../src/ui/minigames/dig';

const M = RULES.minigames;
describe('minigame bonuses', () => {
  it('scales with the share won, never below zero or above the maximum', () => {
    const s = smallWorld();
    expect(featBonus(s, RULES, 'find', 'x')).toBe(0);
    s.feats = { [featKey('find', 'x')]: 1, [featKey('find', 'y')]: 9, [featKey('find', 'z')]: -3, [featKey('find', 'w')]: .5 };
    expect(['x', 'y', 'z', 'w'].map((c) => featBonus(s, RULES, 'find', c))).toEqual([M.find, M.find, 0, M.find / 2]);
  });

  it('raises research and search chances, for that spell and that character only', () => {
    const s = smallWorld(), c = addCharacter(s, 'm', 'n01', '0,0');
    c.ranks.mage = 40;
    const ctx = { state: s, rules: RULES, character: c, nationId: 'n01' };
    const spell = { id: 'a', name: 'A', difficulty: 'average' } as Spell, other = { ...spell, id: 'b' };
    const art = { id: 'r', name: 'R', alignment: 'neutral', effects: [], location: { kind: 'hex', hex: '0,0' } } as never;
    const before = [researchChance(ctx, spell), researchChance(ctx, other), findChance(ctx, art, false)];
    s.feats = { [featKey('research', 'm', 'a')]: 1, [featKey('find', 'm')]: 1 };
    expect([researchChance(ctx, spell), researchChance(ctx, other), findChance(ctx, art, false)]).toEqual([before[0]! + M.research, before[1], before[2]! + M.find]);
  });

  it('strengthens the challenger and the army by a few percent', () => {
    const duel = (won: number) => {
      const s = smallWorld(), a = addCharacter(s, 'a', 'n01', '0,0'), b = addCharacter(s, 'b', 'n11', '0,0');
      a.challenge = b.challenge = 60;
      s.feats = { [featKey('duel', 'a', 'b')]: won };
      return resolveDuel(s, a, b, createRng(5), RULES).values.a!;
    };
    expect(duel(1) / duel(0)).toBeCloseTo(1 + M.duel / 100, 5);
    const battle = (won: number) => {
      const s = smallWorld();
      addPc(s, '9,9', 'n01').capital = true; addPc(s, '9,0', 'n11').capital = true;
      setRelation(s, 'n01', 'n11', -2);
      const army = addArmy(s, 'x', 'n01', '2,2', { heavyInf: stack(500) });
      addArmy(s, 'y', 'n11', '2,2', { heavyInf: stack(500) });
      s.pendingOrders = [{ characterId: army.commanderId, code: 'attack_army', params: { nationId: 'n11' } }];
      s.feats = { [featKey('battle', army.commanderId)]: won };
      const view = endTurn(s).reports.n01!.entries.find((e) => e.combat?.rounds.length)!.combat!;
      return view.rounds[0]!.strength[view.sides[0].nations.includes('n01') ? 0 : 1];
    };
    expect(battle(1) / battle(0)).toBeCloseTo(1 + M.battle / 100, 2);
  });

  it('helps against a guardian and forgets everything when the turn ends', () => {
    const s = smallWorld(), c = addCharacter(s, 'g', 'n01', '0,0');
    addPc(s, '0,0', 'n01').capital = true;
    const plain = guardianChance(c, RULES, s);
    s.feats = { [featKey('guardian', 'g')]: 1 };
    expect(guardianChance(c, RULES, s)).toBe(plain + M.guardian);
    expect(endTurn(s).state.feats).toBeUndefined();
  });

  it('a dragon in the right mood is easier, and the shown odds do not tell which', () => {
    const s = smallWorld(), c = addCharacter(s, 'g', s.playerNationId, '0,0');
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const e: Encounter = { hex: `${i},3`, characterId: 'g', stage: 'dragon', index: i % 5 }, mood = dragonMood(e);
      seen.add(mood);
      for (const r of ['recruit', 'offer', 'fight'] as const)
        expect(dragonChance(s, c, e, r, RULES) - dragonChance(s, c, e, r, RULES, false)).toBe(MOOD_REPLY[mood] === r ? M.dragon : 0);
    }
    expect(seen.size).toBe(DRAGON_MOODS.length);
  });
});

describe('encounter replies', () => {
  it('rules out only wrong answers, more with a better score', () => {
    const s = smallWorld(), e: Encounter = { hex: '1,1', characterId: 'g', stage: 'riddle', index: 0 };
    const bad = (score: number) => { s.feats = { [featKey('riddle', '1,1')]: score }; return encounterReplies(s, e, undefined, RULES).filter((r) => r.bad).map((r) => r.params.answer); };
    expect(bad(0)).toEqual([]);
    expect(bad(.5)).toHaveLength(1);
    expect(bad(1)).toHaveLength(2);
    expect(bad(1)).not.toContain('footprint');
    expect([0, .49, .5, .99, 1].map((x) => hintsFor(x, 2))).toEqual([0, 0, 1, 1, 2]);
  });

  it('measures hexes in the digging field', () => {
    expect([gap(0, 0), gap(0, 1), gap(0, 7), gap(8, 1), gap(0, 34)]).toEqual([0, 1, 1, 1, 8]);
  });
});

const defaultRegistry = getDefaultRegistry();
describe('games as the turn ends', () => {
  it('come once per bonus, for valid orders only, and not again once played', () => {
    const s = smallWorld(), me = s.playerNationId;
    addPc(s, '9,9', 'n01').capital = true; addPc(s, '9,0', 'n11').capital = true;
    setRelation(s, 'n01', 'n11', -2);
    const army = addArmy(s, 'x', me, '2,2', { heavyInf: stack(500) }), idle = addCharacter(s, 'idle', me, '0,0');
    addArmy(s, 'y', 'n11', '2,2', { heavyInf: stack(500) });
    s.pendingOrders = [
      { characterId: army.commanderId, code: 'attack_army', params: { nationId: 'n11' } },
      { characterId: army.commanderId, code: 'attack_army', params: {} },
      { characterId: idle.id, code: 'attack_army', params: {} }, // commands no army
    ];
    const ui = { state: s, rules: RULES, registry: defaultRegistry } as unknown as GameUi;
    const games = () => turnGames(ui, ordersSummary(s, defaultRegistry, RULES)).map((g) => g.key);
    expect(games()).toEqual([featKey('battle', army.commanderId)]);
    s.feats = { [featKey('battle', army.commanderId)]: 0 };
    expect(games()).toEqual([]);
  });
});
