import { describe, expect, it } from 'vitest';
import { newGame, SCENARIOS } from '../src/engine/data';
import { campNames, campNameTaken, foundingRoom } from '../src/engine/founding';
import { changePcOwner } from '../src/engine/state';
import { createRegistry, validateOrder } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { migrateState } from '../src/ui/logic/save';
import campLists from '../data/camp-names.json';
import landmarks from '../data/landmarks.json';
import profiles from '../data/nation-profiles.json';
import names1650 from '../data/scenarios/1650/names.json';
import names2950 from '../data/scenarios/2950/names.json';
import type { GameState, PopulationCenter } from '../src/engine/types';

const world = () => newGame('2950', 'n01', 7);
const homes = (s: GameState) => Object.values(s.pcs).filter((p) => p.nationId === 'n01' && !p.capital);
let made = 0;
function found(s: GameState): PopulationCenter {
  const hex = Object.values(s.hexes).find((h) => h.terrain === 'plains' && !h.pcId)!;
  const pc: PopulationCenter = { id: `new${made++}`, name: campNames(s, 'n01')[0]!, hex: hex.id, nationId: 'n01', size: 'camp', fortification: 'none',
    loyalty: 50, docks: 'none', hidden: false, capital: false, foundedBy: 'n01' };
  s.pcs[pc.id] = pc;
  hex.pcId = pc.id;
  return pc;
}

describe('founding new settlements', () => {
  it('allows three, plus one for each settlement lost', () => {
    const s = world();
    const max = RULES.emissary.camp.maxNew;
    expect(max).toBe(3);
    const camps = [found(s), found(s), found(s)];
    expect(foundingRoom(s, 'n01')).toMatchObject({ founded: 3, lost: 0, left: 0 });
    const [taken, razed] = homes(s);
    changePcOwner(s, taken!, 'n11');
    delete s.pcs[razed!.id];
    expect(foundingRoom(s, 'n01')).toMatchObject({ lost: 2, limit: 5, left: 2 });
    changePcOwner(s, taken!, 'n01');
    expect(foundingRoom(s, 'n01').left).toBe(1);
    // A founded one that is lost may be founded anew.
    changePcOwner(s, camps[0]!, 'n11');
    expect(foundingRoom(s, 'n01').left).toBe(2);
    // The captor's own limit is untouched.
    expect(foundingRoom(s, 'n11')).toMatchObject({ founded: 0, left: 3 });
  });

  it('counts no gift as a loss', () => {
    const s = world();
    const camp = found(s);
    changePcOwner(s, camp, 'n02', true);
    changePcOwner(s, homes(s)[0]!, 'n02', true);
    expect(foundingRoom(s, 'n01')).toMatchObject({ founded: 1, lost: 0, left: 2 });
  });

  it('refuses the order at the limit, and a name already in use', () => {
    const s = world();
    const c = Object.values(s.characters).find((x) => x.nationId === 'n01' && !x.armyId)!;
    c.ranks.emissary = 60;
    c.hex = Object.values(s.hexes).filter((h) => h.terrain === 'plains' && !h.pcId).at(-1)!.id;
    const errors = (name: string) => validateOrder(s, 'n01', { characterId: c.id, code: 'create_camp', params: { name } }, { rules: RULES, registry: createRegistry() });
    expect(errors(campNames(s, 'n01')[0]!)).toEqual([]);
    expect(errors('carrock').join()).toMatch(/capital/);
    expect(errors('Carrock').join()).toMatch(/already exists/);
    found(s); found(s); found(s);
    expect(errors(campNames(s, 'n01')[0]!).join()).toMatch(/all the new settlements/);
  });

  it('names every nation has are valid and unique', () => {
    for (const id of ['1650', '2950'] as const) {
      const s = newGame(id, 'n01', 1);
      const all = Object.keys(s.nations).flatMap((n) => {
        const list = campNames(s, n);
        expect(list.length, `${id} ${n}`).toBeGreaterThan(RULES.emissary.camp.maxNew);
        return list;
      });
      expect(new Set(all).size).toBe(all.length);
      for (const name of all) {
        expect(name).toMatch(/^\p{Lu}\p{L}{0,16}$/u);
        expect(campNameTaken(s, name)).toBe(false);
      }
    }
  });

  it('never offers a name already in the game, in either campaign', () => {
    const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const used = new Set(fold(JSON.stringify([landmarks, profiles, names1650, names2950])).split(/[^a-z]+/));
    const all = [campLists.shared, campLists['1650'], campLists['2950']].flatMap((l) => Object.values(l).flat());
    expect(all.filter((n) => used.has(fold(n)))).toEqual([]);
  });

  it('never runs out of names nor repeats one', () => {
    const s = world();
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) seen.add(found(s).name);
    expect(seen.size).toBe(30);
    // Borrowed from friends once our own are used up, not numbered.
    expect([...seen].some((n) => n.endsWith('II'))).toBe(false);
    expect([...seen].every((n) => /^\p{Lu}\p{L}{0,16}$/u.test(n))).toBe(true);
  });

  it('old saves learn their homes and founded camps', () => {
    const s = world();
    const camp = found(s);
    delete camp.foundedBy;
    for (const n of Object.values(s.nations)) delete n.homePcs;
    delete s.pcs[homes(s).find((p) => p !== camp)!.id];
    migrateState(s);
    expect(s.nations.n01!.homePcs).toEqual(SCENARIOS['2950']!.map.pcs.filter((p) => p.nationId === 'n01').map((p) => p.id));
    expect(foundingRoom(s, 'n01')).toMatchObject({ founded: 1, lost: 1, left: 3 });
  });
});
