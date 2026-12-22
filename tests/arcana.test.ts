import { describe, expect, it } from 'vitest';
import { newGame } from '../src/engine/data';
import { createRegistry, validateOrder } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { resolveTurn } from '../src/engine/turn';
import type { Character, GameState, Order, OrdersByNation, RulesConfig } from '../src/engine/types';
import { addCharacter, addPc, setEdge, setRelation, smallWorld } from './helpers/world';

const reg = createRegistry();
function rulesAt(p: number): RulesConfig {
  const r = structuredClone(RULES) as RulesConfig;
  for (const s of [r.emissary, r.agent, r.magic]) {
    s.minChance = p;
    s.maxChance = p;
  }
  r.agent.steal.caughtPercent = 0;
  r.agent.steal.alliedCaughtPercent = 0;
  r.victory.elimination = { whenNoPcs: false, whenNoArmies: false, whenNoCharacters: false };
  return r;
}
const WIN = rulesAt(100);
const run = (s: GameState, orders: OrdersByNation, rules: RulesConfig = WIN) => resolveTurn(s, orders, { rules, registry: reg });
const o = (characterId: string, code: string, params: Order['params'] = {}): Order => ({ characterId, code, params });
const char = (s: GameState, id: string, nation: string, hex: string, ranks: Partial<Character['ranks']> = {}): Character => {
  const c = addCharacter(s, id, nation, hex, 0);
  Object.assign(c.ranks, { command: 30, agent: 50, emissary: 50, mage: 50 }, ranks);
  return c;
};

describe('bridges', () => {
  it('tears a bridge down at an own PC and rebuilds it for timber and gold', () => {
    const s = smallWorld(4);
    const pc = addPc(s, '2,2', 'n01');
    char(s, 'b1', 'n01', '2,2');
    setEdge(s, '2,2', '3,2', ['river', 'bridge']);
    const r = run(s, { n01: [o('b1', 'destroy_bridge', { hexId: '3,2' })] });
    const e = Object.values(r.state.hexes['2,2']!.edges).flat();
    expect(e).toContain('river');
    expect(e).not.toContain('bridge');
    expect(r.state.bridgeRuins).toEqual(['2,2|3,2']);
    const t = r.state;
    t.nations.n01!.gold = 100000;
    t.pcs[pc.id]!.stores = { ...t.pcs[pc.id]!.stores, timber: RULES.command.bridges.minorTimber };
    t.nations.n01!.resources.timber = RULES.command.bridges.minorTimber;
    const b = run(t, { n01: [o('b1', 'build_bridge', { hexId: '3,2' })] });
    expect(Object.values(b.state.hexes['2,2']!.edges).flat()).toContain('bridge');
    expect(b.state.bridgeRuins).toBeUndefined();
  });

  it('a great river needs a road for a bridge; bridges need a river', () => {
    const s = smallWorld(4);
    addPc(s, '2,2', 'n01');
    char(s, 'b1', 'n01', '2,2');
    s.nations.n01!.gold = 100000;
    setEdge(s, '2,2', '3,2', ['major_river']);
    expect(validateOrder(s, 'n01', o('b1', 'build_bridge', { hexId: '3,2' }), { rules: WIN, registry: reg }).join()).toMatch(/needs a road/);
    expect(validateOrder(s, 'n01', o('b1', 'build_bridge', { hexId: '1,2' }), { rules: WIN, registry: reg }).join()).toMatch(/no river/);
  });
});

describe('agent theft', () => {
  it('stealing from an enemy teaches more than robbing an ally', () => {
    const s = smallWorld(5);
    s.nations.n01!.alliance = 'free';
    s.nations.n02!.alliance = 'free';
    s.nations.n11!.alliance = 'dark';
    setRelation(s, 'n01', 'n11', -2);
    const foe = addPc(s, '4,4', 'n11');
    const ally = addPc(s, '6,6', 'n02');
    char(s, 'a1', 'n01', '4,4');
    char(s, 'a2', 'n01', '6,6');
    const r = run(s, { n01: [o('a1', 'steal_gold', { pcId: foe.id }), o('a2', 'steal_gold', { pcId: ally.id })] });
    const within = (rank: number, [lo, hi]: [number, number]) => { expect(rank).toBeGreaterThanOrEqual(50 + lo); expect(rank).toBeLessThanOrEqual(50 + hi); };
    within(r.state.characters.a1!.ranks.agent, RULES.characters.orderXp.steal_gold!);
    within(r.state.characters.a2!.ranks.agent, RULES.agent.steal.alliedXp);
    expect(RULES.agent.steal.alliedXp[1]).toBeLessThan(RULES.characters.orderXp.steal_gold![1]);
  });

  it('steal_artifact takes a carried artifact from a foreign character', () => {
    const s = smallWorld(5);
    setRelation(s, 'n01', 'n11', -2);
    char(s, 'a1', 'n01', '4,4');
    const v = char(s, 'v1', 'n11', '4,4');
    v.artifacts = ['a01'];
    s.artifacts.a01!.location = { kind: 'character', characterId: 'v1' };
    const r = run(s, { n01: [o('a1', 'steal_artifact', { characterId: 'v1' })] });
    expect(r.state.characters.a1!.artifacts).toContain('a01');
    expect(r.state.characters.v1!.artifacts).not.toContain('a01');
    expect(r.state.artifacts.a01!.location).toEqual({ kind: 'character', characterId: 'a1' });
  });
});

describe('world setup', () => {
  it('opening relations always leave a step of room; artifacts are carried or secreted; spells have proficiency', () => {
    const s = newGame('1650', Object.values(newGame('1650', 'n01', 1).nations).find((n) => n.isPlayer)?.id ?? 'n01', 1);
    for (const n of Object.values(s.nations)) for (const v of Object.values(n.relations)) expect(Math.abs(v)).toBeLessThan(2);
    const arts = Object.values(s.artifacts);
    expect(arts.some((a) => a.location.kind === 'character')).toBe(true);
    expect(arts.some((a) => a.hidden && a.location.kind === 'hex')).toBe(true);
    expect(arts.filter((a) => a.hidden).some((a) => a.guard === 'riddle')).toBe(true);
    for (const a of arts.filter((x) => x.location.kind === 'character')) {
      const holder = s.characters[(a.location as { characterId: string }).characterId]!;
      expect(holder.artifacts).toContain(a.id);
    }
    const mages = Object.values(s.characters).filter((c) => c.spells.length > 0);
    expect(mages.length).toBeGreaterThan(0);
    for (const c of mages) for (const id of c.spells) expect(c.spellRanks?.[id]).toBeGreaterThan(0);
    expect(Object.values(s.spells).filter((sp) => sp.lost).length).toBeGreaterThan(0);
  });
});
