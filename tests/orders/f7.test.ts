import { describe, expect, it } from 'vitest';
import { characterEffects, effectiveStealth } from '../../src/engine/effects';
import { edgeBetween, parseHexId } from '../../src/engine/hex';
import { castChance, countedCharacters, createRegistry, nextCharacterIdentity, validateOrder } from '../../src/engine/orders';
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
  // small worlds have no PCs: no elimination in these tests
  r.victory.elimination = { whenNoPcs: false, whenNoArmies: false, whenNoCharacters: false };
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

/** Health after the turn's random recovery (rules.characters.healRange) on top of `before`. */
function expectHealed(hp: number, before: number): void {
  const [lo, hi] = RULES.characters.healRange;
  expect(hp).toBeGreaterThanOrEqual(Math.min(100, before + lo));
  expect(hp).toBeLessThanOrEqual(Math.min(100, before + hi));
}

describe('emissary orders', () => {
  it('influence_pc raises own loyalty and lowers foreign loyalty (owner informed)', () => {
    const s = world();
    const own = addPc(s, '2,2', 'n01');
    const foreign = addPc(s, '5,5', 'n11');
    char(s, 'e1', 'n01', '2,2', { command: 50 });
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

  it('525 lowers a foreign PC by 5-15, may take it at 15 or less, and hostile armies block it', () => {
    const s = world();
    const pc = addPc(s, '5,5', 'n11');
    const e1 = char(s, 'e1', 'n01', '5,5');
    pc.loyalty = 20;
    const xp0 = e1.ranks.emissary;
    const take = rulesAt(100, (x) => { x.emissary.influence.takeoverPercent = 100; });
    const r = run(s, { n01: [o('e1', 'influence_pc', { pcId: pc.id })] }, take);
    expect(r.state.pcs[pc.id]!.nationId).toBe('n01');
    expect(r.state.pcs[pc.id]!.loyalty).toBeLessThanOrEqual(15);
    const gain = r.state.characters.e1!.ranks.emissary - xp0;
    expect(gain).toBeGreaterThanOrEqual(1);
    expect(gain).toBeLessThanOrEqual(10);
    expect(r.reports.n11!.entries.some((e) => e.data?.pcLost === true)).toBe(true);
    s.nations.n11!.relations.n01 = -2;
    addArmy(s, 'g', 'n11', '5,5', { heavyInf: stack(100) });
    const blocked = run(s, { n01: [o('e1', 'influence_pc', { pcId: pc.id })] }, take);
    expect(blocked.state.pcs[pc.id]!.nationId).toBe('n11');
    expect(blocked.state.pcs[pc.id]!.loyalty).toBe(20);
  });

  it('555 permits neighbouring camps but a hostile army blocks creation', () => {
    const s = world();
    char(s, 'e1', 'n01', '2,2', { command: 50 });
    char(s, 'e2', 'n01', '7,7');
    addPc(s, '2,3', 'n02');
    addArmy(s, 'block', 'n11', '7,7', { heavyInf: stack(100) });
    const base = run(s, {}).state.nations.n01!.gold;
    const r = run(s, { n01: [o('e1', 'create_camp', { name: 'Northwatch' }), o('e2', 'create_camp', { name: 'Eastwatch' })] });
    const pcId = r.state.hexes['2,2']!.pcId!;
    expect(r.state.pcs[pcId]).toMatchObject({ nationId: 'n01', size: 'camp', name: 'Northwatch' });
    expect(r.state.hexes['7,7']!.pcId).toBeUndefined();
    // the cost is charged once; the new camp already yields a little tax this turn
    const gold = r.state.nations.n01!.gold;
    expect(gold).toBeGreaterThanOrEqual(base - WIN.emissary.camp.cost);
    expect(gold).toBeLessThanOrEqual(base - WIN.emissary.camp.cost + RULES.production.goldBySize.camp);
  });

  it('improve_pc grows, fortify_pc and dismantle_fortification change walls', () => {
    const s = world();
    const pc = addPc(s, '2,2', 'n01', 'village', 'tower');
    char(s, 'e1', 'n01', '2,2', { command: 50 });
    const r1 = run(s, { n01: [o('e1', 'improve_pc', { pcId: pc.id }), o('e1', 'fortify_pc', { pcId: pc.id })] });
    expect(r1.state.pcs[pc.id]).toMatchObject({ size: 'town', fortification: 'fort' });
    const r2 = run(r1.state, { n01: [o('e1', 'dismantle_fortification', { pcId: pc.id })] });
    expect(r2.state.pcs[pc.id]!.fortification).toBe('tower');
    const camp = addPc(s, '6,6', 'n01', 'camp', 'tower');
    char(s, 'e2', 'n01', '6,6', { command: 50 });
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
  it('915 inspects the current hex without revealing character identities', () => {
    const s = world();
    const pc = addPc(s, '4,4', 'n11');
    pc.hidden = true;
    char(s, 'h1', 'n11', '4,4').status = 'hidden';
    char(s, 'a1', 'n01', '4,4');
    const r = run(s, { n01: [o('a1', 'scout_hex')] });
    const snap = r.state.intel.n01!['4,4']!;
    expect(snap).toMatchObject({ source: 'scout', pc: { id: pc.id, hidden: true } });
    expect(snap.characters).toBeUndefined();
    expect(validateOrder(s, 'n01', o('a1', 'scout_hex', { hexId: '9,9' }), { rules: WIN, registry: reg }).join()).toMatch(/unknown parameter/);
  });

  it('910, 920 and 930 scout locally without requiring target IDs', () => {
    const s = world();
    addPc(s, '4,4', 'n11');
    char(s, 'x1', 'n11', '4,4');
    char(s, 'x2', 'n11', '5,4');
    char(s, 'a1', 'n01', '4,4');
    char(s, 'a2', 'n01', '4,4');
    // Scout Area and Scout for Characters are both agent orders: one per character and turn.
    const twice = run(s, { n01: [o('a1', 'scout_area'), o('a1', 'scout_character')] });
    expect(entry(twice, 'n01', 'scout_character').text).toMatch(/only one agent order/);
    const r = run(s, { n01: [o('a1', 'scout_area'), o('a2', 'scout_character')] });
    expect(Object.keys(r.state.intel.n01!).length).toBe(7);
    const text = entry(r, 'n01', 'scout_character').text;
    expect(text).toContain('Character x1');
    expect(text).not.toMatch(/x2|mage 50/);
    const t = run(s, { n01: [o('a2', 'scout_pc')] });
    expect(t.state.intel.n01!['4,4']!.pc?.loyalty).toBe(60);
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

  it('theft and hostile influence work against friendly neighbours but theft is forbidden at home', () => {
    const s = world();
    const pc = addPc(s, '5,5', 'n02');
    char(s, 'a1', 'n01', '5,5');
    const orders = ['steal_gold','influence_pc'].map(code=>o('a1',code,{pcId:pc.id}));
    const r=run(s,{n01:orders});
    expect(entry(r,'n01','steal_gold').success).toBe(true);
    expect(r.state.pcs[pc.id]!.loyalty).toBeLessThan(pc.loyalty);
    expect(entry(r,'n01','influence_pc').success).toBe(true);
    pc.nationId='n01';
    expect(validateOrder(s,'n01',orders[0]!,{rules:WIN,registry:reg}).length).toBeGreaterThan(0);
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
    const [lo, hi] = RULES.characters.orderXp.assassinate!;
    expect(r.state.characters.a1!.ranks.agent).toBeGreaterThanOrEqual(50 + lo);
    expect(r.state.characters.a1!.ranks.agent).toBeLessThanOrEqual(50 + hi);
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
    // the kidnapper holds the hostage (rulebook: up to three each); it travels with them
    expect(r.state.characters.x1).toMatchObject({ status: 'captive', captorNationId: 'n01', heldById: 'a1', hex: '5,5' });
    expect(countedCharacters(r.state, 'n11')).toBe(before11);
    expect(countedCharacters(r.state, 'n01')).toBe(before01);
    expect(r.reports.n11!.entries.some((e) => e.data?.kidnapped === true)).toBe(true);
    // n11 sends a rescuer to the kidnapper's hex
    const s2 = r.state;
    char(s2, 'r1', 'n11', '5,5');
    const r2 = run(s2, { n11: [o('r1', 'rescue', { characterId: 'x1' })] });
    expect(r2.state.characters.x1!.status).toBe('active');
    expect(r2.state.characters.x1!.captorNationId).toBeUndefined();
    expect(r2.state.characters.x1!.heldById).toBeUndefined();
    expect(r2.reports.n01!.entries.some((e) => e.data?.rescued === true)).toBe(true);
  });

  it('Guard Location (605) gains rank when ordered and thwarts theft, killing the thief', () => {
    const s = world();
    const pc = addPc(s, '5,5', 'n11', 'city');
    char(s, 'a1', 'n01', '5,5');
    const g = char(s, 'g1', 'n11', '5,5');
    const before = g.ranks.agent;
    const rules = rulesAt(0, (x) => {
      x.agent.steal.caughtPercent = 0; x.agent.maxChance = 100;
      x.agent.guard = { ...x.agent.guard, thwartBonus: 100, thiefKillPercent: 100 };
    });
    const r = run(s, { n01: [o('a1', 'steal_gold', { pcId: pc.id })], n11: [o('g1', 'guard')] }, rules);
    expect(r.state.characters.a1!.status).toBe('dead');
    const gained = r.state.characters.g1!.ranks.agent - before;
    expect(gained).toBeGreaterThanOrEqual(2 * rules.agent.guard.xpMin);
    expect(gained).toBeLessThanOrEqual(2 * rules.agent.guard.xpMax);
    expect(r.reports.n11!.entries.some((e) => e.data?.guardThwart === true)).toBe(true);
    const unguarded = run(s, { n01: [o('a1', 'steal_gold', { pcId: pc.id })] }, rules);
    expect(unguarded.state.characters.a1!.status).toBe('active');
  });

  it('945 hides only one centre at a time and requires possession and matching allegiance', () => {
    expect(reg.get('hide')).toBeUndefined();
    expect(reg.get('reveal_character')).toBeUndefined();
    expect(reg.get(945)?.code).toBe('use_hiding_artifact');
    const s = world();
    const c = char(s, 'a1', 'n01', '5,5');
    const first = addPc(s, '5,5', 'n01');
    const second = addPc(s, '6,5', 'n01');
    const order = o(c.id, 'use_hiding_artifact', { artifactId: 'ja041' });
    const check = () => validateOrder(s, 'n01', order, { rules: WIN, registry: reg }).join();
    const mantle = s.artifacts.ja041 = {
      id: 'ja041', name: 'Mantle of Doriath', alignment: 'free', effects: [],
      location: { kind: 'character', characterId: c.id },
    };
    expect(check()).toMatch(/carry/);
    c.artifacts.push(mantle.id);
    s.artifacts.ja041!.alignment = 'dark';
    expect(check()).toMatch(/allegiance/);
    s.artifacts.ja041!.alignment = 'free';
    const t = run(s, { n01: [order] }).state;
    expect(t.pcs[first.id]!.hidden).toBe(true);
    expect(t.characters.a1!.status).toBe('active');
    expect(validateOrder(t, 'n01', order, { rules: WIN, registry: reg }).join()).toMatch(/already hidden/);
    t.characters.a1!.hex = second.hex;
    const u = run(t, { n01: [order] }).state;
    expect(u.pcs[first.id]!.hidden).toBe(false);
    expect(u.pcs[second.id]!.hidden).toBe(true);
  });
});

describe('mage orders and artifacts', () => {
  const addSpell = (s: GameState, sp: Partial<Spell> & Pick<Spell, 'id' | 'effects'>): Spell => {
    const full: Spell = { name: sp.id, school: 'conjuring', requiredRank: { kind: 'mage', min: 10 }, cost: { gold: 0, health: 0 }, successBase: 50, learnable: true, ...sp };
    s.spells[sp.id] = full;
    return full;
  };

  it('prentice magery requires a home settlement and grants 1-5 ranks',()=>{
    const s=world();
    char(s,'m','n01','4,4');
    const orders={n01:[o('m','prentice_magery')]};
    expect(run(s,orders).state.characters.m!.ranks.mage).toBe(50);
    addPc(s,'4,4','n01');
    const rank=run(s,orders).state.characters.m!.ranks.mage;
    expect(rank).toBeGreaterThan(50);
    expect(rank).toBeLessThanOrEqual(55);
  });

  it('reveals nearby resource locations without disclosing full settlement intelligence',()=>{
    const s=world();
    char(s,'m','n01','4,4').spells=['survey'];
    addSpell(s,{id:'survey',effects:[{type:'revealProduction',range:3}]});
    addPc(s,'5,4','n11');
    addPc(s,'9,9','n11');
    const r=run(s,{n01:[o('m','cast_spell',{spellId:'survey',material:'food'})]});
    const result=entry(r,'n01','cast_spell');
    expect(result.success).toBe(true);
    expect(result.hexes).toContain('5,4');
    expect(result.hexes).not.toContain('9,9');
    expect(r.state.intel.n01?.['5,4']?.pc?.output).toBeUndefined();
  });

  it('cast_spell heal, with the spell known; unknown spells are refused', () => {
    const s = world();
    addSpell(s, { id: 'th', effects: [{ type: 'heal', amount: 25 }] });
    addSpell(s, { id: 'tc', effects: [{ type: 'curse', damage: 30 }] });
    const m = char(s, 'm1', 'n01', '5,5');
    m.spells = ['th'];
    const w = char(s, 'w1', 'n01', '5,5');
    w.health = 40;
    expect(validateOrder(s, 'n01', o('m1', 'cast_spell', { spellId: 'tc', characterId: 'w1' }), { rules: WIN, registry: reg }).join()).toMatch(/does not know/);
    const r = run(s, { n01: [o('m1', 'cast_spell', { spellId: 'th', characterId: 'w1' })] });
    // healed 25 by the spell, then the turn's healing for a resting character
    expectHealed(r.state.characters.w1!.health, 40 + 25);
    expect(r.state.characters.m1!.ranks.mage).toBe(50); // casting trains the spell, not the mage
    // proficiency grows with every successful cast
    expect(r.state.characters.m1!.spellRanks?.th).toBeGreaterThan(50);
  });

  it('casting chance follows the spell proficiency and difficulty; a second spell costs health', () => {
    const s = world();
    const m = char(s, 'm1', 'n01', '5,5');
    addSpell(s, { id: 'th', difficulty: 'easy', effects: [{ type: 'heal', amount: 5 }] });
    addSpell(s, { id: 'ts', difficulty: 'hard', effects: [{ type: 'scry', target: 'hex', range: 3 }] });
    m.spells = ['th', 'ts'];
    m.spellRanks = { th: 40, ts: 40 };
    const ctx = { state: s, rules: RULES, character: m };
    expect(castChance(ctx, s.spells.th!)).toBe(40 + RULES.magic.castEase.easy);
    expect(castChance(ctx, s.spells.ts!)).toBe(40 + RULES.magic.castEase.hard);
    const r = run(s, { n01: [o('m1', 'cast_spell', { spellId: 'th', characterId: 'm1' }), o('m1', 'cast_spell', { spellId: 'ts', hexId: '7,7' })] });
    const [lo, hi] = RULES.magic.secondSpellHealth;
    // the heal finds the caster at full health; the second spell costs 1-5 health, then the turn heals 1-5
    const hp = r.state.characters.m1!.health;
    expect(hp).toBeLessThanOrEqual(100);
    expect(hp).toBeGreaterThanOrEqual(100 - hi + RULES.characters.healRange[0]);
    expect(r.reports.n01!.entries.some((e) => e.orderCode === 'cast_spell' && /health/.test(e.text))).toBe(lo > 0);
  });

  it('curse damages a foreign character; protection blocks it; costs are paid even on failure', () => {
    const s = world();
    addSpell(s, { id: 'tc', cost: { gold: 0, health: 5 }, effects: [{ type: 'curse', damage: 30 }] });
    const m = char(s, 'm1', 'n01', '5,5');
    m.spells = ['tc'];
    char(s, 'x1', 'n11', '5,5'); // curses reach the caster's own hex
    const r = run(s, { n01: [o('m1', 'cast_spell', { spellId: 'tc', characterId: 'x1' })] });
    expectHealed(r.state.characters.x1!.health, 100 - 30);
    expect(r.reports.n11!.entries.some((e) => e.data?.cursed === true)).toBe(true);
    s.characters.x1!.artifacts = ['a06'];
    s.artifacts.a06!.effects = [{ type: 'protection', amount: 100 }];
    const b = run(s, { n01: [o('m1', 'cast_spell', { spellId: 'tc', characterId: 'x1' })] });
    expect(entry(b, 'n01', 'cast_spell').success).toBe(false);
    expect(b.state.characters.x1!.health).toBe(100);
    expectHealed(b.state.characters.m1!.health, 100 - 5);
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
    addSpell(s, { id: 's01', effects: [{ type: 'scry', target: 'hex', range: 3 }] });
    addSpell(s, { id: 's04', effects: [{ type: 'teleport', range: 8 }] });
    addSpell(s, { id: 's05', effects: [{ type: 'revealHidden', range: 2 }] });
    addSpell(s, { id: 's06', requiredRank: { kind: 'emissary', min: 20 }, effects: [{ type: 'loyaltyChange', amount: 10 }] });
    addSpell(s, { id: 's07', effects: [{ type: 'moraleChange', amount: -15 }] });
    addSpell(s, { id: 's08', effects: [{ type: 'locateArtifact' }] });
    addSpell(s, { id: 's02', effects: [{ type: 'heal', amount: 25 }] });
    m.spells = ['s01', 's04', 's05', 's06', 's07', 's08'];
    const hiddenChar = char(s, 'h1', 'n11', '5,6');
    hiddenChar.status = 'hidden';
    const pc = addPc(s, '6,5', 'n11');
    addArmy(s, 'ar', 'n11', '4,5', { heavyInf: stack(100) });
    s.artifacts.a03!.location = { kind: 'hex', hex: '9,0' };
    s.artifacts.a03!.locatePercentPerMageRank = 100; // always found (locate is a roll now)
    // Both are lore spells: only one cast per spell category and turn.
    const twice = run(s, { n01: [o('m1', 'cast_spell', { spellId: 's01', hexId: '7,7' }), o('m1', 'cast_spell', { spellId: 's05' })] });
    expect(twice.reports.n01!.entries.some((e) => /only one lore spell order/.test(e.text))).toBe(true);
    const r = run(s, { n01: [o('m1', 'cast_spell', { spellId: 's01', hexId: '7,7' })] });
    expect(r.state.intel.n01!['7,7']!.source).toBe('magic');
    const rv = run(s, { n01: [o('m1', 'cast_spell', { spellId: 's05' })] });
    expect(rv.state.characters.h1!.status).toBe('active');

    const r2 = run(s, { n01: [o('m1', 'cast_spell', { spellId: 's06', pcId: pc.id }), o('m1', 'cast_spell', { spellId: 's07', armyId: 'ar' })] });
    expect(r2.state.pcs[pc.id]!.loyalty).toBe(70);
    expect(r2.reports.n11!.entries.some((e) => /Magic was worked on/.test(e.text))).toBe(true);
    expect(r2.state.armies.ar!.morale).toBeLessThan(50);

    const r3 = run(s, { n01: [o('m1', 'cast_spell', { spellId: 's08', artifactId: 'a03' }), o('m1', 'cast_spell', { spellId: 's04', hexId: '9,2' })] });
    expect(entry(r3, 'n01', 'cast_spell').text).toMatch(/is at 1001|vanishes/);
    expect(r3.state.characters.m1!.hex).toBe('9,2');

    addSpell(s, { id: 'tg', effects: [{ type: 'grantSpell', spellId: 's02' }] });
    m.spells.push('tg');
    char(s, 'p1', 'n01', '5,5');
    const r4 = run(s, { n01: [o('m1', 'cast_spell', { spellId: 'tg', characterId: 'p1' })] });
    expect(r4.state.characters.p1!.spells).toContain('s02');
  });

  it('research_spell: own PC, gold paid even on failure, hierarchy and lost lists', () => {
    const s = world();
    const m = char(s, 'm1', 'n01', '5,5');
    const order = o('m1', 'research_spell', { spellId: 'js414' });
    expect(validateOrder(s, 'n01', order, { rules: WIN, registry: reg }).join()).toMatch(/population centers/);
    addPc(s, '5,5', 'n01');
    const r = run(s, { n01: [order] });
    expect(r.state.characters.m1!.spells).toContain('js414');
    expect(r.state.characters.m1!.spellRanks?.js414).toBeGreaterThan(0);
    // average spell of a list needs an easy/average one of the same list first
    expect(validateOrder(s, 'n01', o('m1', 'research_spell', { spellId: 'js415' }), { rules: WIN, registry: reg }).join()).toMatch(/learn one of these first/);
    // lost list: needs an ability or an artifact
    expect(validateOrder(s, 'n01', o('m1', 'research_spell', { spellId: 'js502' }), { rules: WIN, registry: reg }).join()).toMatch(/lost spell/);
    s.artifacts.a01!.effects = [{ type: 'spellAccess', list: 'Spirit Mastery' }];
    s.artifacts.a01!.location = { kind: 'character', characterId: 'm1' };
    m.artifacts = ['a01'];
    expect(validateOrder(s, 'n01', o('m1', 'research_spell', { spellId: 'js502' }), { rules: WIN, registry: reg }).join()).not.toMatch(/lost spell/);
    m.artifacts = [];
    const f = run(s, { n01: [order] }, LOSE);
    expect(f.state.characters.m1!.spells).not.toContain('js414');
    expect(f.reports.n01!.entries.find((e) => e.orderCode === 'research_spell')!.text).toMatch(/gold spent/);
  });

  it('find_artifact recovers a secreted artifact; a guarded one opens its riddle', () => {
    const s = world();
    char(s, 'm1', 'n01', '5,5');
    Object.assign(s.artifacts.a04!, { location: { kind: 'hex', hex: '5,5' }, hidden: true });
    expect(validateOrder(s, 'n01', o('m1', 'pick_up_artifact', { artifactId: 'a04' }), { rules: WIN, registry: reg }).join()).toMatch(/not lying/);
    const r = run(s, { n01: [o('m1', 'find_artifact', {})] });
    expect(r.state.characters.m1!.artifacts).toContain('a04');
    expect(r.state.artifacts.a04!.hidden).toBeUndefined();
    Object.assign(s.artifacts.a01!, { location: { kind: 'hex', hex: '5,5' }, hidden: true, guard: 'riddle' });
    s.artifacts.a04!.location = { kind: 'unknown' };
    const g = run(s, { n01: [o('m1', 'find_artifact', { artifactId: 'a01' })] });
    expect(g.state.encounters?.n01).toMatchObject({ stage: 'riddle', artifactId: 'a01' });
    expect(g.state.characters.m1!.artifacts).not.toContain('a01');
  });

  it('pick up, transfer and drop artifacts; passive effects apply', () => {
    const s = world();
    char(s, 'm1', 'n01', '5,5');
    char(s, 'k1', 'n01', '5,5');
    s.artifacts.a04!.location = { kind: 'hex', hex: '5,5' };
    const r = run(s, { n01: [o('k1', 'pick_up_artifact', { artifactId: 'a04' })] });
    expect(r.state.characters.k1!.artifacts).toEqual(['a04']);
    // a04 is usable by dark nations only
    expect(effectiveStealth(r.state, r.state.characters.k1!)).toBe(0);
    const r2 = run(r.state, { n01: [o('k1', 'transfer_artifact', { artifactId: 'a04', characterId: 'm1' })] });
    expect(r2.state.characters.m1!.artifacts).toEqual(['a04']);
    expect(r2.state.artifacts.a04!.location).toEqual({ kind: 'character', characterId: 'm1' });
    const r3 = run(r2.state, { n01: [o('m1', 'drop_artifact', { artifactId: 'a04' })] });
    expect(r3.state.artifacts.a04!.location).toEqual({ kind: 'hex', hex: '5,5' });
    expect(r3.state.artifacts.a04!).toMatchObject({ hidden: true, droppedBy: 'n01' });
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
    // own-PC influence (520) always succeeds; a failed foreign attempt (525) teaches nothing
    const foreign = addPc(s, '3,3', 'n11');
    s.characters.e2!.hex = '3,3';
    const f = run(s, { n01: [o('e2', 'influence_pc', { pcId: foreign.id })] }, LOSE);
    expect(f.state.characters.e2!.ranks.emissary).toBe(50);
  });

  it('healing: every free injured character recovers 1-5 health a turn', () => {
    const s = world();
    addPc(s, '2,2', 'n01');
    const a = char(s, 'h1', 'n01', '5,5');
    const b = char(s, 'h2', 'n01', '5,5');
    const c = char(s, 'h3', 'n01', '2,2');
    for (const x of [a, b, c]) x.health = 30;
    const r = run(s, { n01: [o('h2', 'scout_area')] });
    for (const id of ['h1', 'h2', 'h3']) expectHealed(r.state.characters[id]!.health, 30);
  });

  it('character ids are never reused after retirement', () => {
    const s = world();
    const pc = addPc(s, '2,2', 'n01', 'city');
    pc.capital = true;
    char(s, 'c0101', 'n01', '2,2', { command: 10 });
    char(s, 'c0102', 'n01', '2,2');
    const r = run(s, { n01: [o('c0102', 'retire_character')] });
    expect(nextCharacterIdentity(r.state, 'n01').id).toBe('c0103');
    const r2 = run(r.state, { n01: [o('c0101', 'name_character', { pcId: pc.id, rank: 'agent' })] });
    expect(r2.state.characters.c0103).toBeDefined();
    expect(r2.state.characterSeq?.n01).toBe(3);
  });
});

it('includes a full PC survey in Inspect Hex and dates each discovery',()=>{
  const s=world();
  const pc=addPc(s,'4,4','n11');
  char(s,'spy','n01',pc.hex);
  const scout=(code:string)=>run(s,{n01:[o('spy',code)]}).state;
  expect(scout('scout_area').intel.n01![pc.hex]!.pc?.output).toBeUndefined();
  const terrain=scout('scout_hex').intel.n01![pc.hex]!.pc!;
  expect(terrain.output?.resources.food).toBeGreaterThan(0);
  expect(terrain.loyalty).toBe(pc.loyalty);
  const surveyed=scout('scout_pc');
  surveyed.pcs[pc.id]!.loyalty=11;
  surveyed.pcs[pc.id]!.production={food:0};
  const next=run(surveyed,{}).state.intel.n01![pc.hex]!.pc!;
  expect(next.loyalty).toBe(pc.loyalty);
  expect(next.surveyedTurn).toBe(s.turn);
  expect(next.output).toEqual(terrain.output);
});
