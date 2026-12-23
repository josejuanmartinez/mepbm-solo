import { describe, expect, it } from 'vitest';
import { newGame } from '../../src/engine/data';
import { applyPcFall } from '../../src/engine/combat';
import { RULES } from '../../src/engine/rules';
import { mapOwnerName, visibleHexes } from '../../src/engine/state';
import { knownPcAt } from '../../src/ui/map/renderer';
import { artifactWhereabouts } from '../../src/ui/logic/startingLore';
import { parseSave, serializeSave } from '../../src/ui/logic/save';

describe('population centre heraldry', () => {
  const viewer = 'n11';
  for (const year of [1650, 2950]) {
    it('knows the owners of every starting population centre that is not hidden in ' + year, () => {
      const state = newGame(String(year), viewer, 42);
      const visible = visibleHexes(state, viewer);
      const site = Object.values(state.pcs).find(pc => !visible[pc.hex] && !pc.hidden && pc.nationId)!;
      const hex = state.hexes[site.hex]!;
      expect(knownPcAt({ state, viewer, visible }, hex)).toBeNull();
      visible[site.hex] = true;
      expect(knownPcAt({ state, viewer, visible }, hex)).toMatchObject({ ownerKnown: true, nationId: site.nationId });
      expect(mapOwnerName(state, site)).not.toBe('Unknown owner');
    });
  }

  it('knows the owners of hidden starting centres until they change hands, also in older saves', () => {
    const state = newGame('2950', viewer, 42);
    const secret = Object.values(state.pcs).filter(p => p.hidden && p.nationId && p.nationId !== viewer);
    expect(secret.length).toBeGreaterThan(1);
    for (const pc of secret) {
      expect(mapOwnerName(state, pc)).toBe(state.nations[pc.nationId!]!.name);
      delete state.mapOwners![pc.id];
    }
    const taken = secret[0]!;
    taken.nationId = Object.keys(state.nations).find(n => n !== viewer && n !== taken.nationId && state.nations[n]!.alliance !== state.nations[viewer]!.alliance)!;
    const loaded = parseSave(serializeSave(state)).state;
    expect(mapOwnerName(loaded, loaded.pcs[taken.id]!)).toBe('Unknown owner');
    expect(mapOwnerName(loaded, loaded.pcs[secret[1]!.id]!)).not.toBe('Unknown owner');
  });

  it('draws the hidden centres of allies, never those of other nations', () => {
    const state = newGame('2950', 'n12', 42);
    const visible = Object.fromEntries(Object.keys(state.hexes).map(id => [id, true as const]));
    const hidden = Object.values(state.pcs).filter(p => p.hidden && p.nationId && p.nationId !== 'n12');
    const ally = hidden.filter(p => state.nations[p.nationId!]!.alliance === state.nations.n12!.alliance);
    expect(ally.map(p => p.name)).toContain('Tol Burûth');
    expect(ally.length).toBeLessThan(hidden.length);
    for (const pc of hidden) {
      const known = knownPcAt({ state, viewer: 'n12', visible }, state.hexes[pc.hex]!);
      if (ally.includes(pc)) expect(known).toMatchObject({ name: pc.name, nationId: pc.nationId, hidden: true, live: true });
      else expect(known).toBeNull();
    }
  });

  it('knows which nation holds a starting artifact until it changes hands', () => {
    const state = newGame('2950', viewer, 42);
    const holder = Object.values(state.characters).find(c => c.nationId !== viewer && c.artifacts.length)!, id = holder.artifacts[0]!;
    const nation = state.nations[holder.nationId]!.name;
    expect(artifactWhereabouts(state, id)).toBe(`Held by ${nation} since the start`);
    holder.artifacts = holder.artifacts.filter(a => a !== id);
    expect(artifactWhereabouts(state, id)).toBe(`Began with ${nation}; whereabouts now unknown`);
    Object.values(state.characters).find(c => c.nationId === viewer)!.artifacts.push(id);
    expect(artifactWhereabouts(state, id)).toContain('one of yours');
  });

  it('knows who took a PC from us or that we retook; forgets owners of PCs changing hands between others', () => {
    const state = newGame('2950', viewer, 42);
    const pc = Object.values(state.pcs).find(p => !p.capital && !p.hidden && p.nationId === viewer)!;
    const hex = state.hexes[pc.hex]!;
    const scene = { state, viewer, visible: visibleHexes(state, viewer) };
    expect(knownPcAt(scene, hex)).toMatchObject({ ownerKnown: true, nationId: viewer });
    // Our PC falls to an enemy: we know who holds it now; we retake it: ours again.
    for (const nationId of ['n01', viewer]) {
      applyPcFall(state, { pcId: pc.id, armyId: 'test', nationId, mode: 'capture' }, RULES);
      expect(pc.nationId).toBe(nationId);
      expect(knownPcAt(scene, hex)).toMatchObject({ ownerKnown: true, nationId });
    }
    // A PC changing hands between two nations that are not ours nor our allies: owner forgotten.
    const neutral = Object.values(state.nations).find(n => n.alliance === 'neutral' && !n.committedAlliance)!;
    const other = Object.values(state.pcs).find(p => !p.hidden && p.nationId === 'n01' && scene.visible[p.hex])
      ?? Object.values(state.pcs).find(p => !p.hidden && p.nationId === 'n01')!;
    scene.visible[other.hex] = true;
    state.mapOwners![other.id] = 'n01';
    neutral.relations.n01 = -2;
    applyPcFall(state, { pcId: other.id, armyId: 'test', nationId: neutral.id, mode: 'capture' }, RULES);
    expect(knownPcAt(scene, state.hexes[other.hex]!)).toMatchObject({ ownerKnown: false, nationId: null });
    const loaded = parseSave(serializeSave(state)).state;
    expect(mapOwnerName(loaded, loaded.pcs[other.id]!)).toBe('Unknown owner');
  });

  it('does not disclose the owner of a new settlement', () => {
    const state = newGame('1650', viewer, 42);
    const original = Object.values(state.pcs).find(p => p.nationId && state.nations[p.nationId]!.alliance === 'free')!;
    const hex = state.hexes[original.hex]!;
    hex.pcId = 'rebuilt';
    state.pcs.rebuilt = { ...original, id: 'rebuilt' };
    expect(knownPcAt({ state, viewer, visible: { [hex.id]: true } }, hex)).toMatchObject({ ownerKnown: false, nationId: null });
  });
});
