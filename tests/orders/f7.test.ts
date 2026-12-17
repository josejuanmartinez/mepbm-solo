import { describe, expect, it } from 'vitest';
import { characterEffects, effectiveStealth } from '../../src/engine/effects';
import { edgeBetween, parseHexId } from '../../src/engine/hex';
import { countedCharacters, createRegistry, nextCharacterIdentity, validateOrder } from '../../src/engine/orders';
import { RULES } from '../../src/engine/rules';
import { resolveTurn } from '../../src/engine/turn';
import type { Character, GameState, Order, OrdersByNation, RulesConfig, Spell } from '../../src/engine/types';
import { addArmy, addCharacter, addPc, setEdge, setRelation, smallWorld, stack } from '../helpers/world';

const reg = createRegistry();

/** Rules with every emissary/agent/mage chance forced to `p` percent. */
function rulesAt(p: number, mut?: (r: RulesConfig) => void): RulesConfig {
  const r = structuredClone(RULES) as RulesConfig;
  for (const s of [r.emissary, r.agent, r.magic]) {
    s.minChance = p;
    s.maxChance = p;
  }
  mut?.(r);
  return r;
}
const WIN = rulesAt(100);
const LOSE = rulesAt(0);

const run = (s: GameState, orders: OrdersByNation, rules: RulesConfig = WIN) => resolveTurn(s, orders, { rules, registry: reg });
const o = (characterId: string, code: string, params: Order['params'] = {}): Order => ({ characterId, code, params });
const entry = (r: ReturnType<typeof run>, nation: string, code: string) => r.reports[nation]!.entries.find((e) => e.orderCode === code)!;

function world(): GameState {
  const s = smallWorld(7);
  setRelation(s, 'n01', 'n11', -2);
  return s;
}

function char(s: GameState, id: string, nation: string, hex: string, ranks: Partial<Character['ranks']> = {}): Character {
  const c = addCharacter(s, id, nation, hex, 0);
  Object.assign(c.ranks, { agent: 50, emissary: 50, mage: 50 }, ranks);
  return c;
}

describe('emissary orders', () => {
  it('influence_pc raises own loyalty and lowers foreign loyalty (owner informed)', () => {
    const s = world();
    const own = addPc(s, '2,2', 'n01');
    const foreign = addPc(s, '5,5', 'n11');
    char(s, 'e1', 'n01', '2,2');
    char(s, 'e2', 'n01', '5,5');
    const r = run(s, { n01: [o('e1', 'influence_pc', { pcId: own.id }), o('e2', 'influence_pc', { pcId: foreign.id })] });
    expect(r.state.pcs[own.id]!.loyalty).toBeGreaterThan(60);
    expect(r.state.pcs[foreign.id]!.loyalty).toBeLessThan(60);
    expect(r.reports.n11!.entries.some((e) => /Unrest/.test(e.text))).toBe(true);
  });

  it('influence_pc failure can be detected by the owner; must stand at the PC', () => {
    const s = world();
    const pc = addPc(s, '5,5', 'n11');
    char(s, 'e1', 'n01', '5,5');
    char(s, 'e2', 'n01', '1,1');
    const r = run(s, { n01: [o('e1', 'influence_pc', { pcId: pc.id }), o('e2', 'influence_pc', { pcId: pc.id })] }, rulesAt(0, (x) => (x.emissary.detectPercent = 100)));
    expect(r.state.pcs[pc.id]!.loyalty).toBe(60);
    expect(r.reports.n11!.entries.some((e) => e.data?.detected === true)).toBe(true);
    const fails = r.reports.n01!.entries.filter((e) => e.orderCode === 'influence_pc' && e.success === false);
    expect(fails.some((e) => /must be at/.test(e.text))).toBe(true);
  });

  it('take_pc needs low loyalty and no garrison; success changes the owner', () => {
    const s = world();
    const pc = addPc(s, '5,5', 'n11');
    char(s, 'e1', 'n01', '5,5');
    pc.loyalty = 80;
    expect(validateOrder(s, 'n01', o('e1', 'take_pc', { pcId: pc.id }), { rules: WIN, registry: reg }).join()).toMatch(/too loyal/);
    pc.loyalty = 20;
    addArmy(s, 'g', 'n11', '5,5', { heavyInf: stack(100) });
    expect(validateOrder(s, 'n01', o('e1', 'take_pc', { pcId: pc.id }), { rules: WIN, registry: reg }).join()).toMatch(/garrisoned/);
    delete s.armies.g;
    const r = run(s, { n01: [o('e1', 'take_pc', { pcId: pc.id })] });
    expect(r.state.pcs[pc.id]!.nationId).toBe('n01');
    expect(r.state.pcs[pc.id]!.loyalty).toBe(WIN.emissary.take.newLoyalty);
    expect(r.reports.n11!.entries.some((e) => e.data?.pcLost === true)).toBe(true);
    const fail = run(s, { n01: [o('e1', 'take_pc', { pcId: pc.id })] }, LOSE);
    expect(fail.state.pcs[pc.id]!.nationId).toBe('n11');
  });

  it('create_camp founds a camp (cost charged) but not next to another PC', () => {
    const s = world();
    char(s, 'e1', 'n01', '2,2');
    char(s, 'e2', 'n01', '7,7');
    addPc(s, '7,8', 'n02');
    const base = run(s, {}).state.nations.n01!.gold;
    const r = run(s, { n01: [o('e1', 'create_camp'), o('e2', 'create_camp')] });
    const pcId = r.state.hexes['2,2']!.pcId!;
    expect(r.state.pcs[pcId]).toMatchObject({ nationId: 'n01', size: 'camp', name: 'Camp 0303' });
    expect(r.state.hexes['7,7']!.pcId).toBeUndefined();
    // the cost is charged once; the new camp already yields a little tax this turn
    const gold = r.state.nations.n01!.gold;
    expect(gold).toBeGreaterThanOrEqual(base - WIN.emissary.camp.cost);
    expect(gold).toBeLessThanOrEqual(base - WIN.emissary.camp.cost + RULES.production.goldBySize.camp);
  });

  it('improve_pc grows, fortify_pc and dismantle_fortification change walls', () => {
    const s = world();
    const pc = addPc(s, '2,2', 'n01', 'village', 'tower');
    char(s, 'e1', 'n01', '2,2');
    const r1 = run(s, { n01: [o('e1', 'improve_pc', { pcId: pc.id }), o('e1', 'fortify_pc', { pcId: pc.id })] });
    expect(r1.state.pcs[pc.id]).toMatchObject({ size: 'town', fortification: 'fort' });
    const r2 = run(r1.state, { n01: [o('e1', 'dismantle_fortification', { pcId: pc.id })] });
    expect(r2.state.pcs[pc.id]!.fortification).toBe('tower');
    const camp = addPc(s, '6,6', 'n01', 'camp', 'tower');
    char(s, 'e2', 'n01', '6,6');
    expect(validateOrder(s, 'n01', o('e2', 'fortify_pc', { pcId: camp.id }), { rules: WIN, registry: reg }).join()).toMatch(/cannot be fortified/);
  });

  it('recruit_character turns a foreign character; failure is detected', () => {
    const s = world();
    char(s, 'e1', 'n01', '4,4');
    char(s, 'x1', 'n11', '4,4');
    const r = run(s, { n01: [o('e1', 'recruit_character', { characterId: 'x1' })] });
    expect(r.state.characters.x1!.nationId).toBe('n01');
    expect(r.reports.n11!.entries.some((e) => /defected/.test(e.text))).toBe(true);
    const f = run(s, { n01: [o('e1', 'recruit_character', { characterId: 'x1' })] }, rulesAt(0, (x) => (x.emissary.detectPercent = 100)));
    expect(f.state.characters.x1!.nationId).toBe('n11');
    expect(f.reports.n11!.entries.some((e) => e.data?.detected === true)).toBe(true);
  });

  it('diplomacy pushes a neutral until it commits to the emissary side', () => {
    const s = world();
    addPc(s, '3,3', 'n21');
    char(s, 'e1', 'n01', '3,3');
    const r = run(s, { n01: [o('e1', 'diplomacy', { nationId: 'n21' })] }, rulesAt(100, (x) => (x.emissary.diplomacy.gainBase = 200)));
    const n = r.state.nations.n21!;
    expect(n.committedAlliance).toBe('free');
    expect(n.relations.n01).toBe(RULES.setup.relations.sameAlliance);
    expect(r.state.nations.n11!.relations.n21).toBe(RULES.setup.relations.opposingAlliance);
    expect(r.reports.n15!.entries.some((e) => e.data?.commitment === true)).toBe(true);
    // a committed neutral can no longer be courted
    expect(validateOrder(r.state, 'n01', o('e1', 'diplomacy', { nationId: 'n21' }), { rules: WIN, registry: reg }).join()).toMatch(/not an uncommitted/);
  });

  it('relations alone build commitment pressure over turns', () => {
    let s = world();
    for (const id of Object.keys(s.nations)) if (s.nations[id]!.alliance === 'dark') setRelation(s, 'n22', id, 2);
    const rules = rulesAt(100, (x) => (x.emissary.diplomacy.commitThreshold = 30));
    s = run(s, {}, rules).state;
    expect(s.nations.n22!.commitment?.dark).toBeGreaterThan(0);
    s = run(s, {}, rules).state;
    expect(s.nations.n22!.committedAlliance).toBe('dark');
  });
});

describe('agent orders', () => {
  it('scout_hex records an intel snapshot including hidden PCs and characters', () => {
    const s = world();
    const pc = addPc(s, '4,4', 'n11');
    pc.hidden = true;
    char(s, 'h1', 'n11', '4,4').status = 'hidden';
    char(s, 'a1', 'n01', '2,4');
    const r = run(s, { n01: [o('a1', 'scout_hex', { hexId: '4,4' })] });
    const snap = r.state.intel.n01!['4,4']!;
    expect(snap).toMatchObject({ source: 'scout', pc: { id: pc.id, hidden: true } });
    expect(snap.characters?.some((c) => c.id === 'h1' && c.hidden)).toBe(true);
    expect(r.reports.n01!.entries.some((e) => /Scouting report/.test(e.text))).toBe(true);
    const far = validateOrder(s, 'n01', o('a1', 'scout_hex', { hexId: '9,9' }), { rules: WIN, registry: reg });
    expect(far.join()).toMatch(/hexes away/);
  });

  it('scout_area, scout_pc and scout_character produce intel', () => {
    const s = world();
    const pc = addPc(s, '5,4', 'n11');
    char(s, 'x1', 'n11', '5,4');
    char(s, 'a1', 'n01', '4,4');
    char(s, 'a2', 'n01', '4,4');
    const r = run(s, { n01: [o('a1', 'scout_area'), o('a2', 'scout_pc', { pcId: pc.id }), o('a1', 'scout_character', { characterId: 'x1' })] });
    expect(Object.keys(r.state.intel.n01!).length).toBe(7);
    expect(r.state.intel.n01!['5,4']!.pc?.loyalty).toBe(60);
    expect(r.reports.n01!.entries.some((e) => /Agent report: Character x1/.test(e.text) && /mage 50/.test(e.text))).toBe(true);
  });

  it('steal_gold moves gold, the victim is told', () => {
    const s = world();
    const pc = addPc(s, '5,5', 'n11', 'city');
    char(s, 'a1', 'n01', '5,5');
    const base = run(s, {});
    const r = run(s, { n01: [o('a1', 'steal_gold', { pcId: pc.id })] });
    const stolen = r.reports.n01!.entries.find((e) => e.orderCode === 'steal_gold')!.data!.gold as number;
    expect(stolen).toBeGreaterThan(0);
    expect(r.state.nations.n01!.gold).toBe(base.state.nations.n01!.gold + stolen);
    expect(r.state.nations.n11!.gold).toBe(base.state.nations.n11!.gold - stolen);
    expect(r.reports.n11!.entries.some((e) => e.data?.goldStolen === stolen)).toBe(true);
  });

  it('steal_gold is refused against friendly nations', () => {
    const s = world();
    const pc = addPc(s, '5,5', 'n02');
    char(s, 'a1', 'n01', '5,5');
    expect(validateOrder(s, 'n01', o('a1', 'steal_gold', { pcId: pc.id }), { rules: WIN, registry: reg }).join()).toMatch(/too friendly/);
  });

  it('sabotage_fortification and sabotage_bridge', () => {
    const s = world();
    const pc = addPc(s, '5,5', 'n11', 'town', 'castle');
    setEdge(s, '5,5', '6,5', ['river', 'bridge']);
    char(s, 'a1', 'n01', '5,5');
    char(s, 'a2', 'n01', '5,5');
    const r = run(s, { n01: [o('a1', 'sabotage_fortification', { pcId: pc.id }), o('a2', 'sabotage_bridge', { hexId: '6,5' })] });
    expect(r.state.pcs[pc.id]!.fortification).toBe('fort');
    const e = edgeBetween(parseHexId('5,5'), parseHexId('6,5'))!;
    expect(r.state.hexes['5,5']!.edges[e]).toEqual(['river']);
    expect(r.state.hexes['6,5']!.edges[((e + 3) % 6) as 0]).toEqual(['river']);
    expect(r.reports.n11!.entries.filter((x) => x.data?.sabotage === true).length).toBe(2);
  });

  it('assassinate kills; the victim drops its artifacts', () => {
    const s = world();
    char(s, 'a1', 'n01', '5,5');
    const t = char(s, 'x1', 'n11', '5,5');
    t.artifacts = ['a01'];
    s.artifacts.a01!.location = { kind: 'character', characterId: 'x1' };
    const r = run(s, { n01: [o('a1', 'assassinate', { characterId: 'x1' })] });
    expect(r.state.characters.x1!.status).toBe('dead');
    expect(r.state.artifacts.a01!.location).toEqual({ kind: 'hex', hex: '5,5' });
    expect(r.reports.n11!.entries.some((e) => e.data?.assassinated === true)).toBe(true);
    expect(r.state.characters.a1!.ranks.agent).toBe(50 + RULES.characters.xpPerSuccess.agent);
  });

  it('a failed agent can be caught and executed or imprisoned at the captor capital', () => {
    const s = world();
    const cap = addPc(s, '9,9', 'n11');
    cap.capital = true;
    char(s, 'a1', 'n01', '5,5');
    char(s, 'x1', 'n11', '5,5');
    const killed = run(s, { n01: [o('a1', 'assassinate', { characterId: 'x1' })] }, rulesAt(0, (x) => { x.agent.assassinate.caughtPercent = 100; x.agent.caughtKillPercent = 100; }));
    expect(killed.state.characters.a1!.status).toBe('dead');
    expect(killed.state.characters.x1!.status).toBe('active');
    expect(killed.reports.n11!.entries.some((e) => e.data?.agentCaught === true && e.data.killed === true)).toBe(true);
    const held = run(s, { n01: [o('a1', 'assassinate', { characterId: 'x1' })] }, rulesAt(0, (x) => { x.agent.assassinate.caughtPercent = 100; x.agent.caughtKillPercent = 0; }));
    expect(held.state.characters.a1).toMatchObject({ status: 'captive', captorNationId: 'n11', hex: '9,9' });
    const detected = run(s, { n01: [o('a1', 'assassinate', { characterId: 'x1' })] }, rulesAt(0, (x) => { x.agent.assassinate.caughtPercent = 0; x.agent.detectPercent = 100; }));
    expect(detected.state.characters.a1!.status).toBe('active');
    expect(detected.reports.n11!.entries.some((e) => e.data?.agentDetected === true)).toBe(true);
  });

  it('kidnap takes a hostage (still counted for its nation), rescue frees it', () => {
    const s = world();
    const cap = addPc(s, '1,1', 'n01');
    cap.capital = true;
    char(s, 'a1', 'n01', '5,5');
    char(s, 'x1', 'n11', '5,5');
    const before11 = countedCharacters(s, 'n11');
    const before01 = countedCharacters(s, 'n01');
    const r = run(s, { n01: [o('a1', 'kidnap', { characterId: 'x1' })] });
    expect(r.state.characters.x1).toMatchObject({ status: 'captive', captorNationId: 'n01', hex: '1,1' });
    expect(countedCharacters(r.state, 'n11')).toBe(before11);
    expect(countedCharacters(r.state, 'n01')).toBe(before01);
    expect(r.reports.n11!.entries.some((e) => e.data?.kidnapped === true)).toBe(true);
    // n11 sends a rescuer to the captor's capital
    const s2 = r.state;
    char(s2, 'r1', 'n11', '1,1');
    const r2 = run(s2, { n11: [o('r1', 'rescue', { characterId: 'x1' })] });
    expect(r2.state.characters.x1!.status).toBe('active');
    expect(r2.state.characters.x1!.captorNationId).toBeUndefined();
    expect(r2.reports.n01!.entries.some((e) => e.data?.rescued === true)).toBe(true);
  });

  it('guards make enemy agents easier to catch and are told', () => {
    const s = world();
    const pc = addPc(s, '5,5', 'n11', 'city');
    char(s, 'a1', 'n01', '5,5');
    char(s, 'g1', 'n11', '5,5');
    const rules = rulesAt(0, (x) => { x.agent.steal.caughtPercent = 0; x.agent.guardCaughtBonus = 100; x.agent.caughtKillPercent = 100; });
    const r = run(s, { n01: [o('a1', 'steal_gold', { pcId: pc.id })], n11: [o('g1', 'guard')] }, rules);
    expect(r.state.characters.a1!.status).toBe('dead');
    const unguarded = run(s, { n01: [o('a1', 'steal_gold', { pcId: pc.id })] }, rules);
    expect(unguarded.state.characters.a1!.status).toBe('active');
  });

  it('hide makes a character untargetable; reveal_character brings it back', () => {
    const s = world();
    char(s, 'x1', 'n11', '5,5');
    char(s, 'a1', 'n01', '5,5');
    const r = run(s, { n11: [o('x1', 'hide')] });
    expect(r.state.characters.x1!.status).toBe('hidden');
    expect(validateOrder(r.state, 'n01', o('a1', 'assassinate', { characterId: 'x1' }), { rules: WIN, registry: reg }).join()).toMatch(/cannot be found/);
    const r2 = run(r.state, { n11: [o('x1', 'reveal_character')] });
    expect(r2.state.characters.x1!.status).toBe('active');
  });
});

describe('mage orders and artifacts', () => {
  const addSpell = (s: GameState, sp: Partial<Spell> & Pick<Spell, 'id' | 'effects'>): Spell => {
    const full: Spell = { name: sp.id, school: 'conjuring', requiredRank: { kind: 'mage', min: 10 }, cost: { gold: 0, health: 0 }, successBase: 50, learnable: true, ...sp };
    s.spells[sp.id] = full;
    return full;
  };

  it('cast_spell heal, with the spell known; unknown spells are refused', () => {
    const s = world();
    const m = char(s, 'm1', 'n01', '5,5');
    m.spells = ['s02'];
    const w = char(s, 'w1', 'n01', '5,5');
    w.health = 40;
    expect(validateOrder(s, 'n01', o('m1', 'cast_spell', { spellId: 's03', characterId: 'w1' }), { rules: WIN, registry: reg }).join()).toMatch(/does not know/);
    const r = run(s, { n01: [o('m1', 'cast_spell', { spellId: 's02', characterId: 'w1' })] });
    // healed 25 by the spell, then the turn's healing for a resting character
    expect(r.state.characters.w1!.health).toBe(40 + 25 + RULES.characters.healPerTurn);
    expect(r.state.characters.m1!.ranks.mage).toBe(50 + RULES.characters.xpPerSuccess.mage);
  });

  it('curse damages a foreign character; protection blocks it; costs are paid even on failure', () => {
    const s = world();
    const m = char(s, 'm1', 'n01', '5,5');
    m.spells = ['s03'];
    char(s, 'x1', 'n11', '5,6');
    const r = run(s, { n01: [o('m1', 'cast_spell', { spellId: 's03', characterId: 'x1' })] });
    expect(r.state.characters.x1!.health).toBe(100 - 30 + RULES.characters.healPerTurn);
    expect(r.reports.n11!.entries.some((e) => e.data?.cursed === true)).toBe(true);
    s.characters.x1!.artifacts = ['a06'];
    s.artifacts.a06!.effects = [{ type: 'protection', amount: 100 }];
    const b = run(s, { n01: [o('m1', 'cast_spell', { spellId: 's03', characterId: 'x1' })] });
    expect(entry(b, 'n01', 'cast_spell').success).toBe(false);
    expect(b.state.characters.x1!.health).toBe(100);
    expect(b.state.characters.m1!.health).toBe(100 - 5 + RULES.characters.healPerTurnActive);
  });

  it('buff spells apply generic effects for buffDuration turns, then expire', () => {
    const s = world();
    const m = char(s, 'm1', 'n01', '5,5');
    addSpell(s, { id: 'tb', effects: [{ type: 'stealthBonus', amount: 15 }, { type: 'combatBonus', amount: 10 }] });
    m.spells = ['tb'];
    const r = run(s, { n01: [o('m1', 'cast_spell', { spellId: 'tb' })] });
    const c = r.state.characters.m1!;
    expect(effectiveStealth(r.state, c)).toBe(15);
    expect(characterEffects(r.state, c).some((e) => e.type === 'combatBonus')).toBe(true);
    let st = r.state;
    for (let i = 0; i < RULES.magic.buffDuration; i++) st = run(st, {}).state;
    expect(effectiveStealth(st, st.characters.m1!)).toBe(0);
    expect(st.characters.m1!.buffs).toBeUndefined();
  });

  it('scry, reveal, teleport, loyalty, morale, grant and locate effects', () => {
    const s = world();
    const m = char(s, 'm1', 'n01', '5,5', { mage: 80, emissary: 50 });
    m.spells = ['s01', 's04', 's05', 's06', 's07', 's08'];
    const hiddenChar = char(s, 'h1', 'n11', '5,6');
    hiddenChar.status = 'hidden';
    const pc = addPc(s, '6,5', 'n11');
    addArmy(s, 'ar', 'n11', '4,5', { heavyInf: stack(100) });
    s.artifacts.a03!.location = { kind: 'hex', hex: '9,0' };
    const r = run(s, {
      n01: [
        o('m1', 'cast_spell', { spellId: 's01', hexId: '7,7' }),
        o('m1', 'cast_spell', { spellId: 's05' }),
      ],
    });
    expect(r.state.intel.n01!['7,7']!.source).toBe('magic');
    expect(r.state.characters.h1!.status).toBe('active');

    const r2 = run(s, { n01: [o('m1', 'cast_spell', { spellId: 's06', pcId: pc.id }), o('m1', 'cast_spell', { spellId: 's07', armyId: 'ar' })] });
    expect(r2.state.pcs[pc.id]!.loyalty).toBe(70);
    expect(r2.reports.n11!.entries.some((e) => /Magic was worked on/.test(e.text))).toBe(true);
    expect(r2.state.armies.ar!.morale).toBeLessThan(50);

    const r3 = run(s, { n01: [o('m1', 'cast_spell', { spellId: 's08', artifactId: 'a03' }), o('m1', 'cast_spell', { spellId: 's04', hexId: '9,2' })] });
    expect(entry(r3, 'n01', 'cast_spell').text).toMatch(/lies at 1001|vanishes/);
    expect(r3.state.characters.m1!.hex).toBe('9,2');

    addSpell(s, { id: 'tg', effects: [{ type: 'grantSpell', spellId: 's02' }] });
    m.spells.push('tg');
    char(s, 'p1', 'n01', '5,5');
    const r4 = run(s, { n01: [o('m1', 'cast_spell', { spellId: 'tg', characterId: 'p1' })] });
    expect(r4.state.characters.p1!.spells).toContain('s02');
  });

  it('research_spell learns a learnable spell; non-learnable ones are refused', () => {
    const s = world();
    char(s, 'm1', 'n01', '5,5');
    const r = run(s, { n01: [o('m1', 'research_spell', { spellId: 's01' })] });
    expect(r.state.characters.m1!.spells).toContain('s01');
    expect(validateOrder(s, 'n01', o('m1', 'research_spell', { spellId: 's07' }), { rules: WIN, registry: reg }).join()).toMatch(/cannot be learned/);
    const f = run(s, { n01: [o('m1', 'research_spell', { spellId: 's01' })] }, LOSE);
    expect(f.state.characters.m1!.spells).not.toContain('s01');
    expect(f.state.characters.m1!.ranks.mage).toBe(50);
  });

  it('locate_artifact, pick up, transfer and drop artifacts; passive effects apply', () => {
    const s = world();
    char(s, 'm1', 'n01', '5,5');
    char(s, 'k1', 'n01', '5,5');
    s.artifacts.a04!.location = { kind: 'hex', hex: '5,5' };
    s.artifacts.a01!.location = { kind: 'hex', hex: '2,2' };
    const r = run(s, { n01: [o('m1', 'locate_artifact', { artifactId: 'a01' }), o('k1', 'pick_up_artifact', { artifactId: 'a04' })] });
    expect(entry(r, 'n01', 'locate_artifact').text).toMatch(/lies at 0303/);
    expect(r.state.characters.k1!.artifacts).toEqual(['a04']);
    // a04 is usable by dark nations only
    expect(effectiveStealth(r.state, r.state.characters.k1!)).toBe(0);
    const r2 = run(r.state, { n01: [o('k1', 'transfer_artifact', { artifactId: 'a04', characterId: 'm1' })] });
    expect(r2.state.characters.m1!.artifacts).toEqual(['a04']);
    expect(r2.state.artifacts.a04!.location).toEqual({ kind: 'character', characterId: 'm1' });
    const r3 = run(r2.state, { n01: [o('m1', 'drop_artifact', { artifactId: 'a04' })] });
    expect(r3.state.artifacts.a04!.location).toEqual({ kind: 'hex', hex: '5,5' });
    const d = world();
    const dk = char(d, 'd1', 'n11', '5,5');
    dk.artifacts = ['a04'];
    expect(effectiveStealth(d, dk)).toBe(20);
  });
});

describe('ranks, healing and ids', () => {
  it('experience only for successful orders, capped at maxRank', () => {
    const s = world();
    const pc = addPc(s, '2,2', 'n01');
    char(s, 'e1', 'n01', '2,2', { emissary: 99 });
    char(s, 'e2', 'n01', '2,2');
    const r = run(s, { n01: [o('e1', 'influence_pc', { pcId: pc.id })] });
    expect(r.state.characters.e1!.ranks.emissary).toBe(RULES.characters.maxRank);
    const f = run(s, { n01: [o('e2', 'influence_pc', { pcId: pc.id })] }, LOSE);
    expect(f.state.characters.e2!.ranks.emissary).toBe(50);
  });

  it('healing: resting, acting and at an own PC', () => {
    const s = world();
    addPc(s, '2,2', 'n01');
    const a = char(s, 'h1', 'n01', '5,5');
    const b = char(s, 'h2', 'n01', '5,5');
    const c = char(s, 'h3', 'n01', '2,2');
    for (const x of [a, b, c]) x.health = 30;
    const r = run(s, { n01: [o('h2', 'scout_area')] });
    const ch = RULES.characters;
    expect(r.state.characters.h1!.health).toBe(30 + ch.healPerTurn);
    expect(r.state.characters.h2!.health).toBe(30 + ch.healPerTurnActive);
    expect(r.state.characters.h3!.health).toBe(30 + ch.healPerTurn + ch.healAtOwnPcBonus);
  });

  it('character ids are never reused after retirement', () => {
    const s = world();
    const pc = addPc(s, '2,2', 'n01', 'city');
    char(s, 'c0101', 'n01', '2,2');
    char(s, 'c0102', 'n01', '2,2');
    const r = run(s, { n01: [o('c0102', 'retire_character')] });
    expect(nextCharacterIdentity(r.state, 'n01').id).toBe('c0103');
    const r2 = run(r.state, { n01: [o('c0101', 'name_character', { pcId: pc.id, rank: 'agent' })] });
    expect(r2.state.characters.c0103).toBeDefined();
    expect(r2.state.characterSeq?.n01).toBe(3);
  });
});
