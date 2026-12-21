import { describe, expect, it } from 'vitest';
import { detectionChance } from '../src/engine/detection';
import { createRegistry } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { resolveTurn } from '../src/engine/turn';
import { paramCandidates } from '../src/ui/logic/orders';
import { addCharacter, addPc, smallWorld } from './helpers/world';

const registry = createRegistry();
const rules = structuredClone(RULES);
rules.victory.elimination = { whenNoPcs: false, whenNoArmies: false, whenNoCharacters: false };
const certain = structuredClone(rules);
certain.agent.minChance = certain.agent.maxChance = 100;

describe('foreign character sightings', () => {
  it('balances fame, activity, concealment, local loyalty and opposing agent ranks', () => {
    const state = smallWorld();
    const pc = addPc(state, '4,4', 'n01', 'camp');
    const target = addCharacter(state, 'spy', 'n11', pc.hex, 20);
    const scratch: Record<string, unknown> = {};
    const chance = (rank?: number) => detectionChance({ state, rules, scratch }, target, pc, rank);
    const camp = chance(), campScout = chance(20);
    pc.size = 'city';
    expect(chance()).toBeGreaterThan(camp);
    expect(chance(20)).toBeLessThan(campScout);
    expect(chance(40)).toBeGreaterThan(chance(20));
    const city = chance();
    pc.loyalty += 20;
    expect(chance()).toBeGreaterThan(city);
    const loyal = chance();
    target.ranks.mage += 40;
    expect(chance()).toBeGreaterThan(loyal);
    target.ranks.agent = 40;
    expect(chance()).toBeLessThan(loyal);
    const trained = chance();
    target.stealth += 20;
    expect(chance()).toBeLessThan(trained);
    const quiet = chance();
    scratch['acted.spy'] = true;
    expect(chance()).toBeGreaterThan(quiet);
  });

  it('reports a foreign visitor to the owner, with no live tracking or stale local targets', () => {
    const s = smallWorld();
    const pc = addPc(s, '4,4', 'n01');
    addCharacter(s, 'observer', 'n01', pc.hex);
    const spy = addCharacter(s, 'spy', 'n11', pc.hex);
    const { state, reports } = resolveTurn(s, {}, { rules: certain, registry });
    expect(reports.n01!.entries.some(e => e.text.includes(spy.name) && e.pcId === pc.id)).toBe(true);
    expect(state.characterSightings?.n01?.spy).toEqual({ id: spy.id, name: spy.name, nationId: 'n11', hex: pc.hex, turn: s.turn, source: 'settlement' });
    expect(state.characterSightings?.n11).toBeUndefined();
    const candidates = () => paramCandidates({ state, nationId: 'n01', visible: {}, character: state.characters.observer!, orderCode: 'assassinate' },
      { type: 'characterId', name: 'characterId', owner: 'other' });
    state.characters.spy!.hex = '5,4';
    expect(candidates()).toMatchObject([{ value: 'spy', hex: pc.hex }]);
    state.turn++;
    expect(candidates()).toEqual([]);
  });

  it('rolls independently in a single hex and keeps area surveys from exposing identities', () => {
    const s = smallWorld(7);
    // Remove the normal 3?95% bounds so both outcomes are deterministic.
    const unbounded = structuredClone(rules);
    unbounded.agent.minChance = 0;
    unbounded.agent.maxChance = 100;
    addCharacter(s, 'scout', 'n01', '4,4').ranks.agent = 100;
    addCharacter(s, 'visitor', 'n11', '4,4');
    const spy = addCharacter(s, 'spy', 'n11', '4,4');
    spy.ranks.agent = 100;
    spy.stealth = 80;
    const run = (code: string) => resolveTurn(s, { n01: [{ code, characterId: 'scout', params: {} }] }, { rules: unbounded, registry });
    const result = run('scout_character');
    expect(result.reports.n01!.entries.find(e => e.orderCode === 'scout_character')?.data?.spottedIds).toEqual(['visitor']);
    expect(Object.keys(result.state.characterSightings?.n01 ?? {})).toEqual(['visitor']);
    expect(result.state.characterSightings?.n01?.visitor?.source).toBe('scout');
    const area = run('scout_area');
    expect(area.state.intel.n01!['4,4']?.source).toBe('scout');
    expect(area.state.intel.n01!['4,4']?.characters).toBeUndefined();
    expect(area.state.characterSightings?.n01).toBeUndefined();
  });
});
