import { describe, expect, it } from 'vitest';
import {
  CATALOGS,
  getScenarioBundle,
  listScenarios,
  newGame,
  playableNations,
  ScenarioDataError,
  scenarioNameWarnings,
  validateScenario,
} from '../src/engine/data';
import { hexLabel, neighborOffset, oppositeEdge } from '../src/engine/hex';
import { characterLimitForTurn, ordersAllowed, RULES } from '../src/engine/rules';
import type { HexEdge, ScenarioBundle } from '../src/engine/types';
import { buildGameState, validateScenarioBundle } from '../src/engine/worldData';

const IDS = ['scenario-a', 'scenario-b'];
const clone = (b: ScenarioBundle): ScenarioBundle => JSON.parse(JSON.stringify(b)) as ScenarioBundle;
const problemsOf = (b: ScenarioBundle): string[] => validateScenarioBundle(b, CATALOGS, RULES);

describe('scenario registry', () => {
  it('lists both scenarios with 25 playable nations each (10 free, 10 dark, 5 neutral)', () => {
    // Locally imported scenarios (e.g. data/scenarios/joverseer-*) are auto-registered after the shipped ones.
    const list = listScenarios().filter((s) => IDS.includes(s.id));
    expect(list.map((s) => s.id)).toEqual(IDS);
    expect(listScenarios().slice(0, 2).map((s) => s.id)).toEqual(IDS);
    expect(list.map((s) => s.name)).toEqual(['Scenario A', 'Scenario B']);
    for (const s of list) {
      expect(s.nations).toHaveLength(25);
      expect(s.nations.map((n) => n.id)).toEqual(Array.from({ length: 25 }, (_, i) => `n${String(i + 1).padStart(2, '0')}`));
      s.nations.forEach((n, i) => expect(n.alliance).toBe(i < 10 ? 'free' : i < 20 ? 'dark' : 'neutral'));
      expect(playableNations(s.id)).toHaveLength(25);
      expect(s.width).toBe(44);
      expect(s.height).toBe(39);
    }
  });

  it('throws on unknown scenario / nation', () => {
    expect(() => newGame('nope', 'n01', 1)).toThrow(ScenarioDataError);
    expect(() => newGame('scenario-a', 'n99', 1)).toThrow(/n99/);
  });
});

describe.each(IDS)('%s data', (id) => {
  it('validates with no problems and every entity has a name', () => {
    expect(validateScenario(id)).toEqual([]);
    expect(scenarioNameWarnings(id)).toEqual([]);
  });

  it('newGame is deterministic for a seed and JSON-serialisable', () => {
    const a = newGame(id, 'n03', 42);
    const b = newGame(id, 'n03', 42);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    expect(newGame(id, 'n03', 43).rngState).not.toBe(a.rngState);
    // a fresh structure each call: mutating one game does not leak into the next
    a.nations.n03!.gold = -1;
    expect(newGame(id, 'n03', 42).nations.n03!.gold).not.toBe(-1);
  });

  it('satisfies world invariants', () => {
    const s = newGame(id, 'n21', 7);
    const { width, height } = s.scenario;
    expect(Object.keys(s.hexes)).toHaveLength(width * height);
    expect(s.nations.n21!.isPlayer).toBe(true);
    expect(Object.values(s.nations).filter((n) => n.isPlayer)).toHaveLength(1);
    const land = (hex: string): boolean => s.hexes[hex] !== undefined && s.hexes[hex]!.terrain !== 'sea';

    // every nation: exactly one capital it owns, 1 + 4..8 other PCs, 4-6 characters, 1-3 armies
    for (const n of Object.values(s.nations)) {
      const pcs = Object.values(s.pcs).filter((p) => p.nationId === n.id);
      expect(pcs.filter((p) => p.capital)).toHaveLength(1);
      expect(pcs.length - 1).toBeGreaterThanOrEqual(4);
      expect(pcs.length - 1).toBeLessThanOrEqual(8);
      const chars = Object.values(s.characters).filter((c) => c.nationId === n.id);
      expect(chars.length).toBeGreaterThanOrEqual(4);
      expect(chars.length).toBeLessThanOrEqual(6);
      expect(chars.length).toBeLessThanOrEqual(characterLimitForTurn(RULES, s.turn));
      const armies = Object.values(s.armies).filter((a) => a.nationId === n.id);
      expect(armies.length).toBeGreaterThanOrEqual(1);
      expect(armies.length).toBeLessThanOrEqual(3);
      expect(n.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(n.name).toMatch(/^Nation \d\d$/);
    }
    // ids unique across all entity kinds
    const all = [...Object.keys(s.pcs), ...Object.keys(s.characters), ...Object.keys(s.armies), ...Object.keys(s.nations), ...Object.keys(s.artifacts), ...Object.keys(s.spells)];
    expect(new Set(all).size).toBe(all.length);
    // PCs, characters, armies on land; hex.pcId consistent
    for (const pc of Object.values(s.pcs)) {
      expect(land(pc.hex)).toBe(true);
      expect(s.hexes[pc.hex]!.pcId).toBe(pc.id);
      expect(pc.name).toContain(hexLabel(pc.hex));
    }
    for (const c of Object.values(s.characters)) expect(land(c.hex)).toBe(true);
    for (const a of Object.values(s.armies)) {
      expect(land(a.hex)).toBe(true);
      const cmd = s.characters[a.commanderId]!;
      expect(cmd.hex).toBe(a.hex);
      expect(cmd.armyId).toBe(a.id);
    }
    // edge features mirrored on both sides
    for (const h of Object.values(s.hexes)) {
      for (const [e, feats] of Object.entries(h.edges)) {
        const nb = neighborOffset(h, Number(e) as HexEdge);
        const other = s.hexes[`${nb.col},${nb.row}`];
        expect(other?.edges[oppositeEdge(Number(e) as HexEdge)]).toEqual(feats);
      }
    }
    // the world has varied terrain, rivers and roads
    const terrains = new Set(Object.values(s.hexes).map((h) => h.terrain));
    expect(terrains.size).toBe(9);
    const feats = Object.values(s.hexes).flatMap((h) => Object.values(h.edges).flat());
    for (const f of ['river', 'road', 'bridge']) expect(feats).toContain(f);
    // artifacts: held ones point at their holder
    for (const art of Object.values(s.artifacts)) {
      if (art.location.kind === 'character') expect(s.characters[art.location.characterId]!.artifacts).toContain(art.id);
      if (art.location.kind === 'hex') expect(land(art.location.hex)).toBe(true);
    }
    // relations are symmetric by default and alliance-based
    expect(s.nations.n01!.relations.n02).toBe(RULES.setup.relations.sameAlliance);
    expect(s.nations.n01!.relations.n11).toBe(RULES.setup.relations.opposingAlliance);
    expect(s.nations.n21!.relations.n01).toBe(RULES.setup.relations.withNeutral);
  });
});

describe('scenario differences', () => {
  it('scenario B is stronger than scenario A', () => {
    const a = newGame('scenario-a', 'n01', 1);
    const b = newGame('scenario-b', 'n01', 1);
    const troops = (s: typeof a): number =>
      Object.values(s.armies).reduce((sum, ar) => sum + Object.values(ar.troops).reduce((x, t) => x + (t?.count ?? 0), 0), 0);
    const gold = (s: typeof a): number => Object.values(s.nations).reduce((x, n) => x + n.gold, 0);
    expect(troops(b)).toBeGreaterThan(troops(a));
    expect(gold(b)).toBeGreaterThan(gold(a));
    expect(Object.values(b.nations).some((n) => n.committedAlliance)).toBe(true);
  });
});

describe('rules helpers', () => {
  it('character limit follows the turn schedule', () => {
    expect([1, 5, 6, 10, 11, 15, 16, 20, 21, 99].map((t) => characterLimitForTurn(RULES, t))).toEqual([12, 12, 15, 15, 17, 17, 19, 19, 21, 21]);
  });
  it('champions get an extra order', () => {
    expect(ordersAllowed(RULES, { champion: false })).toBe(2);
    expect(ordersAllowed(RULES, { champion: true })).toBe(3);
  });
});

describe('validation catches injected errors', () => {
  const base = getScenarioBundle('scenario-a');
  const firstChar = (b: ScenarioBundle) => b.characters.characters[0]!;
  const seaHex = (b: ScenarioBundle): string => {
    for (let r = 0; r < b.map.height; r++) {
      const c = b.map.terrain[r]!.indexOf('~');
      if (c >= 0) return `${c},${r}`;
    }
    throw new Error('no sea');
  };

  const cases: [string, (b: ScenarioBundle) => void, RegExp][] = [
    ['dangling nation id on a character', (b) => (firstChar(b).nationId = 'n99'), /unknown nationId "n99"/],
    ['character on sea', (b) => (firstChar(b).hex = seaHex(b)), /placed on sea hex/],
    ['character off the map', (b) => (firstChar(b).hex = '60,2'), /off the map/],
    ['PC off the map', (b) => (b.map.pcs[0]!.hex = '0,77'), /off the map/],
    ['two PCs in one hex', (b) => (b.map.pcs[1]!.hex = b.map.pcs[0]!.hex), /already holds pc/],
    ['nation without capital', (b) => b.map.pcs.forEach((p) => p.nationId === 'n05' && (p.capital = false)), /n05.*no capital/],
    ['duplicate character id', (b) => (b.characters.characters[1]!.id = firstChar(b).id), /duplicate id/],
    ['army commander missing', (b) => (b.armies.armies[0]!.commanderId = 'ghost'), /commanderId "ghost"/],
    ['army commander elsewhere', (b) => (b.armies.armies[0]!.hex = b.map.pcs.find((p) => p.hex !== b.armies.armies[0]!.hex)!.hex), /commander .* is at/],
    ['unknown artifact', (b) => (firstChar(b).artifacts = ['zz']), /artifact "zz" is not in artifacts.json/],
    ['unknown spell', (b) => (firstChar(b).spells = ['zz']), /spell "zz" is not in spells.json/],
    ['bad terrain char', (b) => (b.map.terrain[5] = 'X' + b.map.terrain[5]!.slice(1)), /unknown terrain char "X"/],
    ['short terrain row', (b) => (b.map.terrain[3] = b.map.terrain[3]!.slice(1)), /row 3 has 43 chars/],
    ['bridge without river', (b) => b.map.edges.push({ hex: '5,5', edge: 2, features: ['bridge'] }), /bridge\/ford requires "river"/],
    ['too many characters for turn 1', (b) => {
      for (let i = 0; i < 12; i++) b.characters.characters.push({ ...firstChar(b), id: `extra${i}` });
    }, /exceeds the character limit of 12/],
    ['committedAlliance on a non-neutral', (b) => (b.scenario.nations[0]!.committedAlliance = 'dark'), /only allowed for neutral/],
    ['captive without captor', (b) => (firstChar(b).status = 'captive'), /captorNationId/],
    ['names.json key for unknown id', (b) => (b.names.characters = { ...b.names.characters, nobody: 'X' }), /"nobody" does not match/],
    ['relation with unknown nation', (b) => (b.scenario.nations[0]!.relations = { n77: 1 }), /unknown nation "n77"/],
    ['victory pc missing', (b) => b.scenario.victory.push({ kind: 'hold_pcs', pcIds: ['pcXXXX'], turns: 3 }), /unknown pc "pcXXXX"/],
  ];

  it.each(cases)('%s', (_name, mutate, pattern) => {
    const b = clone(base);
    mutate(b);
    const problems = problemsOf(b);
    expect(problems.some((p) => pattern.test(p)), problems.join('\n')).toBe(true);
  });

  const catalogCases: [string, (c: typeof CATALOGS) => void, RegExp][] = [
    ['unknown effect type', (c) => (c.spells.spells[0]!.effects = [{ type: 'explode' } as never]), /unknown effect type "explode"/],
    ['effect missing param', (c) => (c.spells.spells[1]!.effects = [{ type: 'heal' } as never]), /heal\.amount must be a number/],
    ['bad scry target', (c) => (c.spells.spells[0]!.effects = [{ type: 'scry', target: 'moon', range: 2 } as never]), /scry\.target/],
    ['grantSpell to unknown spell', (c) => (c.artifacts.artifacts[0]!.effects = [{ type: 'grantSpell', spellId: 'zz' }]), /grantSpell\.spellId "zz"/],
    ['empty effects', (c) => (c.artifacts.artifacts[0]!.effects = []), /effects must be a non-empty array/],
    ['bad requiredRank', (c) => (c.spells.spells[0]!.requiredRank = { kind: 'wizard', min: 10 } as never), /requiredRank: must be/],
    ['bad usableBy', (c) => (c.artifacts.artifacts[0]!.usableBy = ['light' as never]), /usableBy must be/],
    ['bad alignment', (c) => (c.artifacts.artifacts[0]!.alignment = 'light' as never), /alignment must be free\|dark\|neutral/],
    ['shared names for unknown artifact', (c) => (c.names.artifacts = { a99: 'X' }), /"a99" does not match/],
  ];

  it.each(catalogCases)('catalog: %s', (_name, mutate, pattern) => {
    const cat = JSON.parse(JSON.stringify(CATALOGS)) as typeof CATALOGS;
    mutate(cat);
    const problems = validateScenarioBundle(clone(base), cat, RULES);
    expect(problems.some((p) => pattern.test(p)), problems.join('\n')).toBe(true);
  });

  it('catalogs demonstrate every effect type', async () => {
    const { EFFECT_TYPES } = await import('../src/engine/types');
    const used = new Set([...CATALOGS.spells.spells, ...CATALOGS.artifacts.artifacts].flatMap((x) => x.effects.map((e) => e.type)));
    expect([...EFFECT_TYPES].filter((t) => !used.has(t))).toEqual([]);
  });

  it('spell defaults are filled from rules.setup', () => {
    const s = newGame('scenario-a', 'n01', 1);
    expect(s.spells.s05!.successBase).toBe(60);
    expect(s.spells.s05!.learnable).toBe(true);
    expect(s.spells.s05!.cost).toEqual({ gold: 0, health: 0 });
    expect(s.spells.s07!.learnable).toBe(false);
  });

  it('missing names only warn, and fall back to ids', () => {
    const b = clone(base);
    b.names = {};
    expect(problemsOf(b)).toEqual([]);
    const s = buildGameState(b, { ...CATALOGS, names: {} }, RULES, 'n01', 1);
    expect(s.nations.n01!.name).toBe('n01');
    expect(s.scenario.name).toBe('scenario-a');
    expect(s.artifacts.a01!.name).toBe('a01');
  });

  it('buildGameState throws ScenarioDataError listing all problems', () => {
    const b = clone(base);
    firstChar(b).nationId = 'n99';
    b.map.pcs[0]!.size = 'huge' as never;
    try {
      buildGameState(b, CATALOGS, RULES, 'n01', 1);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ScenarioDataError);
      expect((e as ScenarioDataError).problems.length).toBeGreaterThanOrEqual(2);
      expect((e as Error).message).toMatch(/n99/);
    }
  });
});
