import { describe, expect, it } from 'vitest';
import { allyCalls, answerLetter, applyLetters } from '../src/engine/ai/requests';
import { createRegistry, validateOrder } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { newGame } from '../src/engine/data';
import { nationIncome } from '../src/engine/economy';
import { nameCost } from '../src/engine/orders/admin';
import { abilitiesOf } from '../src/engine/abilities';
import { generateNationOrders } from '../src/engine/ai';
import { mapOwner } from '../src/engine/state';
import { resolveTurn } from '../src/engine/turn';
import type { GameState, Order, OrdersByNation, RulesConfig } from '../src/engine/types';
import { rankGains } from '../src/ui/logic/rankGains';
import { probeOrder } from '../src/ui/logic/orderPicker';
import { paramCandidates } from '../src/ui/logic/orders';
import { addArmy, addCharacter, addPc, setRelation, smallWorld, stack } from './helpers/world';

const reg = createRegistry();
const H = '5,5';
const RW = (mut?: (r: RulesConfig) => void): RulesConfig => {
  const r = structuredClone(RULES) as RulesConfig;
  r.victory.elimination = { whenNoPcs: false, whenNoArmies: false, whenNoCharacters: false };
  mut?.(r);
  return r;
};
const R = RW();
const run = (s: GameState, orders: OrdersByNation, rules = R) => resolveTurn(s, orders, { rules, registry: reg });
const o = (characterId: string, code: string, params: Order['params'] = {}): Order => ({ characterId, code, params });
const errs = (s: GameState, order: Order, nation = 'n01') => validateOrder(s, nation, order, { rules: R, registry: reg }).join('; ');
function world(): GameState {
  const s = smallWorld(3);
  setRelation(s, 'n01', 'n11', -2);
  setRelation(s, 'n01', 'n02', 2);
  for (const n of Object.values(s.nations)) n.gold = 50_000;
  return s;
}

describe('duels', () => {
  const strong = (s: GameState) => { const a = addCharacter(s, 'a', 'n01', H); a.challenge = 300; return a; };

  it('are to the death; the winner gains rank', () => {
    const s = world(), a = strong(s);
    addCharacter(s, 'b', 'n11', H).challenge = 1;
    const best = Math.max(...Object.values(a.ranks));
    const r = run(s, { n01: [o('a', 'challenge', { characterId: 'b' })] });
    expect(r.state.characters.b!.status).toBe('dead');
    expect(Math.max(...Object.values(r.state.characters.a!.ranks))).toBeGreaterThan(best);
  });

  it('do not happen when refused, and a refusing commander costs the army morale', () => {
    const s = world();
    strong(s);
    const mine = addArmy(s, 'M', 'n01', H, { heavyInf: stack(100) });
    s.characters.a!.armyId = mine.id;
    const host = addArmy(s, 'E', 'n11', H, { heavyInf: stack(100) });
    host.morale = 50;
    const r = run(s, { n01: [o('a', 'challenge', { characterId: host.commanderId })], n11: [o(host.commanderId, 'refuse_challenges')] });
    expect(r.state.characters[host.commanderId]!.status).toBe('active');
    const e = r.reports.n01!.entries.find((x) => x.orderCode === 'challenge')!;
    expect(e.text).toMatch(/refused the challenge/);
    expect(r.reports.n11!.entries.some((x) => /loses \d+ morale/.test(x.text))).toBe(true);
  });

  it('a character without an army cannot challenge an army commander, the reverse is allowed', () => {
    const s = world();
    strong(s);
    const host = addArmy(s, 'E', 'n11', H, { heavyInf: stack(100) });
    expect(errs(s, o('a', 'challenge', { characterId: host.commanderId }))).toMatch(/commands an army/);
    expect(errs(s, o(host.commanderId, 'challenge', { characterId: 'a' }), 'n11')).toBe('');
  });

  it('a fallen commander with nobody to take over loses the army; one duel each a turn', () => {
    const s = world();
    strong(s).ranks.command = 90;
    const mine = addArmy(s, 'M', 'n01', H, { heavyInf: stack(100) });
    s.characters.a!.armyId = mine.id;
    const host = addArmy(s, 'E', 'n11', H, { heavyInf: stack(100) });
    s.characters[host.commanderId]!.challenge = 0;
    addCharacter(s, 'z', 'n11', H).challenge = 1;
    const r = run(s, { n01: [o('a', 'challenge', { characterId: host.commanderId })], n11: [o('z', 'challenge', { characterId: 'a' })] });
    expect(r.state.armies.E).toBeUndefined();
    expect(r.reports.n11!.entries.find((x) => x.orderCode === 'challenge')!.text).toMatch(/already fought/);
  });
});

describe('Guard Character', () => {
  it('stops an assassin', () => {
    const rules = RW((r) => { r.agent.minChance = 0; r.agent.maxChance = 100; r.agent.guard.thwartBonus = 1000; r.agent.guard.thiefKillPercent = 100; });
    const s = world();
    addCharacter(s, 'v', 'n01', H);
    addCharacter(s, 'g', 'n01', H).ranks.agent = 60;
    addCharacter(s, 'k', 'n11', H).ranks.agent = 60;
    const r = run(s, { n01: [o('g', 'guard_character', { characterId: 'v' })], n11: [o('k', 'assassinate', { characterId: 'v' })] }, rules);
    expect(r.state.characters.v!.status).toBe('active');
    expect(r.state.characters.k!.status).toBe('dead');
    expect(errs(s, o('g', 'guard_character', { characterId: 'g' }))).toMatch(/themselves/);
  });
});

describe('naming characters', () => {
  it('own class anywhere for less; other classes only by commanders at the capital', () => {
    const s = world();
    const pc = addPc(s, '3,3', 'n01', 'camp');
    const mage = addCharacter(s, 'm', 'n01', '3,3');
    mage.ranks = { command: 0, agent: 0, emissary: 0, mage: 40 };
    expect(errs(s, o('m', 'name_character', { pcId: pc.id, rank: 'mage' }))).toBe('');
    expect(errs(s, o('m', 'name_character', { pcId: pc.id, rank: 'agent' }))).toMatch(/own classes/);
    const cmd = addCharacter(s, 'c', 'n01', '3,3');
    cmd.ranks = { command: 40, agent: 0, emissary: 0, mage: 0 };
    expect(errs(s, o('c', 'name_character', { pcId: pc.id, rank: 'agent' }))).toMatch(/capital/);
    const base = run(s, {}).state.nations.n01!.gold;
    const r = run(s, { n01: [o('m', 'name_character', { pcId: pc.id, rank: 'mage' })] });
    expect(base - r.state.nations.n01!.gold).toBe(RULES.characters.nameOwnClassCost);
    // never above the namer's own rank away from the capital
    mage.ranks.mage = 20;
    const weak = run(s, { n01: [o('m', 'name_character', { pcId: pc.id, name: 'Haldamir', gender: 'm' })] });
    expect(Object.values(weak.state.characters).find((c) => c.name === 'Haldamir')!.ranks.mage).toBe(20);
    expect(errs(s, o('m', 'name_character', { pcId: pc.id, name: 'Haldamir', gender: 'm', mage: 30 }))).toMatch(/own rank/);
    // at the capital a commander may go higher, for more
    const cap = Object.values(s.pcs).find((p) => p.nationId === 'n01' && p.capital) ?? Object.assign(addPc(s, '2,2', 'n01', 'city'), { capital: true });
    const low = addCharacter(s, 'low', 'n01', cap.hex);
    low.ranks = { command: 20, agent: 0, emissary: 0, mage: 0 };
    const ask = (command: number) => ({ pcId: cap.id, name: 'Haldamir', gender: 'm', command });
    expect(errs(s, o('low', 'name_character', ask(30)))).toBe('');
    expect(nameCost(s, low, ask(30), RULES)).toBe(RULES.characters.nameCost);
    expect(nameCost(s, low, ask(20), RULES)).toBe(RULES.characters.nameOwnClassCost);
    mage.ranks.mage = 40;
    // unspent points go to the namer's own class
    const named = run(s, { n01: [o('m', 'name_character', { pcId: pc.id, name: 'Belegorn', gender: 'm' })] });
    expect(Object.values(named.state.characters).find((c) => c.name === 'Belegorn')!.ranks.mage).toBe(30);
  });
});

describe('order picking', () => {
  it('Cast Spell is offered for practice when no spell has a target, and a second only of another kind', () => {
    const s = world();
    const m = addCharacter(s, 'm', 'n01', H);
    m.ranks.mage = 40;
    m.spells = Object.values(s.spells).filter((x) => x.effects.some((e) => e.type === 'curse')).slice(0, 1).map((x) => x.id);
    if (!m.spells.length) { s.spells.tc = { ...Object.values(s.spells)[0]!, id: 'tc', category: 'combat', effects: [{ type: 'curse', damage: 9 }] }; m.spells = ['tc']; }
    const ctx = { state: s, nationId: 'n01', character: m, visible: {}, orderCode: 'cast_spell', rules: R };
    const info = reg.info('cast_spell', R)!;
    expect(probeOrder(ctx, R, reg, info, {})).toEqual({ params: { spellId: m.spells[0], practice: true } });
    expect(probeOrder(ctx, R, reg, info, {}, new Set(['combat', 'conjuring', 'healing', 'lore', 'movement'])).reason).toMatch(/another kind/);
  });

  it('only the commander may disband the army; Pass is always valid; last turn is remembered', () => {
    const s = world();
    const a = addArmy(s, 'M', 'n01', H, { heavyInf: stack(100) });
    addCharacter(s, 'x', 'n01', H).armyId = a.id;
    expect(errs(s, o('x', 'disband_army'))).toMatch(/does not command/);
    const r = run(s, { n01: [o('x', 'pass'), o('x', 'pass')] });
    expect(r.reports.n01!.entries.filter((e) => e.orderCode === 'pass' && e.success)).toHaveLength(2);
    if (s.playerNationId === 'n01') expect(r.state.lastOrders).toHaveLength(2);
  });

  it('lists settlements by nation, ours first, then by name', () => {
    const s = world();
    for (const [i, n] of (['n02', 'n01', 'n02', 'n01'] as const).entries()) addPc(s, `${i + 1},2`, n).name = 'DCBA'[i]!;
    const me = addCharacter(s, 'x', 'n01', H);
    const visible = Object.fromEntries(Object.keys(s.hexes).map((id) => [id, true as const]));
    const list = paramCandidates({ state: s, nationId: 'n01', character: me, visible, orderCode: 'caravan_transport' }, { name: 'pcId', type: 'pcId' })!;
    const heads = list.map((c) => c.heading);
    expect(heads[0]).toBe(s.nations.n01!.name);
    for (const h of new Set(heads)) {
      const at = heads.flatMap((x, i) => (x === h ? [i] : []));
      expect(at.at(-1)! - at[0]!).toBe(at.length - 1);
      const names = at.map((i) => list[i]!.label);
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    }
  });

  it('an old sighting of our lost settlement still names the captor', () => {
    const s = world(), pc = addPc(s, '3,3', 'n11');
    s.mapOwners = { [pc.id]: 'n11' };
    expect(mapOwner(s, { id: pc.id, nationId: s.playerNationId }, s.playerNationId)).toBe('n11');
  });
});

describe('letters', () => {
  it('an ally sends a mage to curse a known enemy, then acts on arrival', () => {
    const s = world();
    const rules = RW((r) => { r.letters.willingness = 100; r.letters.busyPenalty = 0; });
    setRelation(s, 'n02', 'n11', -2);
    s.spells.tc = { ...Object.values(s.spells)[0]!, id: 'tc', category: 'combat', effects: [{ type: 'curse', damage: 9 }] } as GameState['spells'][string];
    const m = addCharacter(s, 'm', 'n02', '5,6');
    m.ranks.mage = 50; m.spells = ['tc'];
    addCharacter(s, 'foe', 'n11', H);
    const ans = answerLetter(s, [], { to: 'n02', kind: 'send_curse', hex: H }, rules);
    expect(ans).toMatchObject({ accepted: true, characterId: 'm' });
    expect(ans.orders![0]!.code).toBe('move_character');
    s.letters = [ans];
    s.turn += 1;
    m.hex = H;
    s.characterSightings = { n02: { foe: { id: 'foe', name: 'foe', nationId: 'n11', hex: H, turn: s.turn } } } as unknown as GameState['characterSightings'];
    expect(applyLetters(s, {}, rules).n02![0]).toMatchObject({ code: 'cast_spell', params: { spellId: 'tc', characterId: 'foe' } });
  });

  it('a poor ally asks for gold, and the order it proposes is valid', () => {
    const s = world();
    s.playerNationId = 'n01';
    const rules = RW((r) => { r.letters.aid.chance = 100; });
    for (const n of ['n01', 'n02']) {
      const cap = Object.values(s.pcs).find((p) => p.nationId === n && p.capital) ?? Object.assign(addPc(s, n === 'n01' ? '2,2' : '7,7', n), { capital: true });
      if (!Object.values(s.characters).some((c) => c.nationId === n && c.hex === cap.hex)) addCharacter(s, 'w' + n, n, cap.hex);
    }
    const pleads = () => allyCalls(s, {}, ['n02'], rules).some((c) => c.kind === 'aid' && c.orders[0]!.params.resource === 'gold');
    const cap2 = Object.values(s.pcs).find((p) => p.nationId === 'n02' && p.capital)!;
    s.nations.n01!.gold = 100_000;
    s.nations.n02!.gold = 0;
    s.nations.n02!.gold = -1000 - (nationIncome({ ...s, nations: { ...s.nations, n02: { ...s.nations.n02!, taxRate: 100 } } }, 'n02', rules).gold);
    cap2.stores = { mounts: 5000 }; // goods to sell cover it: no plea, however empty the purse
    expect(pleads()).toBe(false);
    cap2.stores = {}; // nothing left to sell and top taxes fall short
    expect(pleads()).toBe(true);
    rules.letters.aid.chance = 0; // a nation about to go under always writes
    expect(pleads()).toBe(true);
    const call = allyCalls(s, {}, ['n02'], rules).find((c) => c.kind === 'aid')!;
    expect(call.orders[0]).toMatchObject({ code: 'caravan_transport', params: { resource: 'gold' } });
    expect(errs(s, call.orders[0]!)).toBe('');
  });
});

describe('recon area (925)', () => {
  it('lets a commander without agent rank survey the hexes around, and trains nothing', () => {
    const s = world(), c = addCharacter(s, 'a', 'n01', H);
    c.ranks = { command: 100, agent: 0, emissary: 0, mage: 0 };
    addArmy(s, 'foe', 'n11', '6,5', { heavyInf: stack(500) });
    expect(errs(s, o('a', 'scout_area'))).not.toBe('');
    expect(errs(s, o('a', 'recon_area'))).toBe('');
    const r = run(s, { n01: [o('a', 'recon_area')] }, RW((x) => { x.agent.maxChance = 100; x.agent.reconArea.base = 100; }));
    expect(r.state.intel.n01!['6,5']?.armies?.length).toBe(1);
    expect(r.state.characters.a!.ranks.command).toBe(100);
    c.ranks.command = 0;
    expect(errs(s, o('a', 'recon_area'))).not.toBe('');
  });
});

describe('skill gains (rulebook ranges)', () => {
  const sure = RW((x) => { x.agent.minChance = x.agent.maxChance = 100; x.emissary.minChance = x.emissary.maxChance = 100; });
  const gainOf = (r: ReturnType<typeof run>, code: string) => /Rank up: (\w+) (\d+) -> (\d+)/.exec(r.reports.n01!.entries.find((e) => e.orderCode === code)!.text);

  it('scouting, taxes and other orders without a listed gain train nothing', () => {
    const s = world(), c = addCharacter(s, 'a', 'n01', H);
    c.ranks = { command: 40, agent: 40, emissary: 0, mage: 0 };
    const r = run(s, { n01: [o('a', 'scout_area'), o('a', 'scout_hex')] }, sure);
    expect(r.state.characters.a!.ranks).toEqual(c.ranks);
    for (const code of ['set_tax', 'recruit', 'name_character', 'attack_pc', 'dismantle_fortification', 'research_spell', 'find_artifact', 'cast_spell', 'uncover_secrets'])
      expect(RULES.characters.orderXp[code]).toBeUndefined();
    for (const code of Object.keys(RULES.characters.orderXp)) expect(reg.get(code)?.requiredRank, code).toBeTruthy();
  });

  it('fortifying is a commander\'s order; each gain stands on its own row', () => {
    const s = world(), pc = addPc(s, H, 'n01', 'town'), c = addCharacter(s, 'a', 'n01', H);
    pc.loyalty = 90;
    c.ranks = { command: 0, agent: 0, emissary: 40, mage: 0 };
    expect(errs(s, o('a', 'fortify_pc', { pcId: pc.id }))).toMatch(/command/);
    c.ranks.command = 40;
    const r = run(s, { n01: [o('a', 'fortify_pc', { pcId: pc.id }), o('a', 'improve_pc', { pcId: pc.id })] }, sure);
    const wall = gainOf(r, 'fortify_pc')!, grow = gainOf(r, 'improve_pc')!;
    expect(wall[1]).toBe('command');
    expect(grow[1]).toBe('emissary');
    expect(Number(wall[3]) - Number(wall[2])).toBeLessThanOrEqual(5);
    expect(Number(grow[3]) - Number(grow[2])).toBeLessThanOrEqual(10);
    expect(r.state.characters.a!.ranks).toMatchObject({ command: Number(wall[3]), emissary: Number(grow[3]) });
  });

  it('commanders of the winning army gain command rank, the losers do not', () => {
    const s = world();
    addArmy(s, 'big', 'n01', H, { heavyInf: stack(3000, 80) });
    addArmy(s, 'small', 'n11', H, { levies: stack(200, 10) });
    const before = s.characters['cmd-big']!.ranks.command, foe = s.characters['cmd-small']!.ranks.command;
    const r = run(s, { n01: [o('cmd-big', 'attack_army')] });
    const gain = r.state.characters['cmd-big']!.ranks.command - before;
    expect(gain).toBeGreaterThanOrEqual(1);
    expect(gain).toBeLessThanOrEqual(5);
    expect(r.state.characters['cmd-small']!.ranks.command).toBe(foe);
    expect(rankGains(r.reports.n01!.entries.find((e) => e.data?.battle)!)).toEqual([{ rank: 'command', gain, who: s.characters['cmd-big']!.name }]);
  });
});

describe('spoils and flight', () => {
  const clash = () => {
    const s = world();
    addPc(s, '2,2', 'n11', 'town');
    addArmy(s, 'big', 'n01', H, { heavyInf: stack(5000, 60) });
    addArmy(s, 'small', 'n11', H, { levies: stack(150, 10) }, { food: 2000 });
    return s;
  };

  it('winners gain morale, training and part of the food of a destroyed army', () => {
    const s = clash(), r = run(s, { n01: [o('cmd-big', 'attack_army')] });
    const won = r.state.armies.big!, c = R.combat;
    expect(r.state.armies.small).toBeUndefined();
    const view = r.reports.n01!.entries.find((e) => e.data?.battle)!.combat!;
    const spoils = view.sides.flatMap((x) => x.armies).find((a) => a.armyId === 'big')!.spoils!;
    expect(spoils.food).toBeGreaterThanOrEqual(2000 * c.spoilsFoodPercent[0] / 100);
    expect(spoils.food).toBeLessThanOrEqual(2000 * c.spoilsFoodPercent[1] / 100);
    expect(won.troops.heavyInf!.training).toBe(60 + spoils.training.heavyInf!);
    expect(view.sides.flatMap((x) => x.armies).find((a) => a.armyId === 'small')!.spoils).toBeUndefined();
  });

  it('a beaten commander who survives gets away', () => {
    const s = clash(), sure = RW((x) => { x.combat.loserFate = { ...x.combat.loserFate, ...Object.fromEntries(Object.keys(x.combat.loserFate).map((k) => [k, 0])) }; });
    const r = run(s, { n01: [o('cmd-big', 'attack_army')], n11: [o('cmd-small', 'move_character', { destination: '2,2' })] }, sure);
    expect(r.state.characters['cmd-small']).toMatchObject({ status: 'active', hex: '2,2' });
  });

  it('a bot facing certain defeat orders its commander to flee', () => {
    const s = clash();
    const orders = generateNationOrders(s, 'n11', { rules: R, registry: reg });
    expect(orders.filter((x) => x.characterId === 'cmd-small').map((x) => x.code)).toContain('move_character');
  });
});

describe('starting spell books', () => {
  it('hold no lost spell the nation has no ability for, nor one of the other side', () => {
    for (const year of ['1650', '2950']) {
      const s = newGame(year, 'n01', 42);
      for (const c of Object.values(s.characters)) for (const id of c.spells) {
        const spell = s.spells[id]!;
        if (spell.lost) expect(abilitiesOf(s, c.nationId).some((a) => a.kind === 'lostSpell' && a.spell === spell.number), `${c.name} ${spell.name}`).toBe(true);
        if (spell.alignment) expect(s.nations[c.nationId]!.alliance).toBe(spell.alignment);
      }
    }
  });
});

it('no ally pleads for gold on the first turn of a campaign', () => {
  const rules = RW((r) => { r.letters.aid.chance = 100; });
  for (const year of ['1650', '2950']) {
    const s = newGame(year, 'n14', 42);
    for (const n of Object.values(s.nations).filter((x) => x.alliance === 'dark' && x.id !== 'n14'))
      expect(allyCalls(s, {}, [n.id], rules).some((c) => c.kind === 'aid' && c.orders[0]!.params.resource === 'gold'), `${year} ${n.name}`).toBe(false);
  }
});
