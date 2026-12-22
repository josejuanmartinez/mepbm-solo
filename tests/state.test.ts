import { describe, expect, it } from 'vitest';
import { newGame } from './helpers/fixtureData';
import { distanceIds, hexId } from '../src/engine/hex';
import { RULES } from '../src/engine/rules';
import {
  armiesByHex,
  armyTroopCount,
  capitalOf,
  charactersByHex,
  isArmyVisible,
  isCharacterVisible,
  isPcVisible,
  nationName,
  sightSources,
  visibleHexes,
} from '../src/engine/state';
import type { GameState, RulesConfig } from '../src/engine/types';

const fresh = (): GameState => newGame('scenario-a', 'n01', 7);

/** Strip a state down to one nation-n01 character at `hex` (no PCs/armies). */
function lone(hex: string): GameState {
  const s = fresh();
  const c = Object.values(s.characters).find((x) => x.nationId === 'n01');
  if (!c) throw new Error('no n01 character');
  s.characters = { [c.id]: { ...c, hex, status: 'active' } };
  s.pcs = {};
  s.armies = {};
  return s;
}

describe('visibleHexes', () => {
  it('covers every hex within sight range of own assets, only in bounds', () => {
    const s = fresh();
    const vis = visibleHexes(s, 'n01', RULES, 'nation');
    const sources = sightSources(s, 'n01');
    expect(sources.length).toBeGreaterThan(0);
    for (const [hex, range] of sources) {
      for (const id of Object.keys(s.hexes)) {
        if (distanceIds(hex, id) <= range) expect(vis[id]).toBe(true);
      }
    }
    for (const id of Object.keys(vis)) {
      expect(s.hexes[id]).toBeDefined();
      expect(sources.some(([h, r]) => distanceIds(h, id) <= r)).toBe(true);
    }
  });

  it('uses rules.visibility.characterSight and clips at map edges', () => {
    const s = lone(hexId(10, 10));
    expect(Object.keys(visibleHexes(s, 'n01', RULES, 'nation'))).toHaveLength(1 + 6 * RULES.visibility.characterSight * (RULES.visibility.characterSight + 1) / 2);
    const rules: RulesConfig = { ...RULES, visibility: { ...RULES.visibility, characterSight: 2 } };
    expect(Object.keys(visibleHexes(s, 'n01', rules, 'nation'))).toHaveLength(19);
    const corner = lone(hexId(0, 0));
    const v = visibleHexes(corner, 'n01', rules, 'nation');
    expect(Object.keys(v).every((id) => corner.hexes[id])).toBe(true);
    expect(Object.keys(v).length).toBeLessThan(19);
  });

  it('dead or captive characters give no sight; PC range depends on size', () => {
    const s = lone(hexId(10, 10));
    const c = Object.values(s.characters)[0]!;
    c.status = 'captive';
    expect(Object.keys(visibleHexes(s, 'n01', RULES, 'nation'))).toHaveLength(0);
    c.status = 'dead';
    expect(Object.keys(visibleHexes(s, 'n01', RULES, 'nation'))).toHaveLength(0);
    c.status = 'hidden';
    expect(Object.keys(visibleHexes(s, 'n01', RULES, 'nation')).length).toBeGreaterThan(0);

    const t = lone(hexId(10, 10));
    t.characters = {};
    t.pcs = { p: { id: 'p', name: 'P', hex: hexId(20, 20), nationId: 'n01', size: 'city', fortification: 'none', loyalty: 50, docks: 'none', hidden: false, capital: false } };
    const r = RULES.visibility.pcSight.city;
    expect(Object.keys(visibleHexes(t, 'n01', RULES, 'nation'))).toHaveLength(1 + 3 * r * (r + 1));
  });

  it('other nations see nothing of n01-only sources', () => {
    const s = lone(hexId(10, 10));
    expect(Object.keys(visibleHexes(s, 'n02', RULES, 'nation'))).toHaveLength(0);
  });
});

describe('entity visibility', () => {
  it('own entities always visible; foreign ones only in visible hexes, hidden PCs/characters never', () => {
    const s = fresh();
    const vis = visibleHexes(s, 'n01', RULES, 'nation');
    for (const pc of Object.values(s.pcs)) {
      if (pc.nationId === 'n01') expect(isPcVisible(pc, 'n01', vis)).toBe(true);
      else expect(isPcVisible(pc, 'n01', vis)).toBe(!pc.hidden && vis[pc.hex] === true);
    }
    const foreign = Object.values(s.pcs).find((p) => p.nationId !== 'n01')!;
    const v2 = { [foreign.hex]: true as const };
    expect(isPcVisible({ ...foreign, hidden: false }, 'n01', v2)).toBe(true);
    expect(isPcVisible({ ...foreign, hidden: true }, 'n01', v2)).toBe(false);
    expect(isPcVisible({ ...foreign, hidden: true }, 'n01', {})).toBe(false);

    const side = (id: string) => s.nations[id]!.alliance;
    const ch = Object.values(s.characters).find((c) => side(c.nationId) !== side('n01'))!;
    // sworn allies tell each other where their people are
    const friend = Object.values(s.characters).find((c) => c.nationId !== 'n01' && side(c.nationId) === side('n01') && c.status === 'active')!;
    expect(isCharacterVisible(friend, 'n01', {}, s)).toBe(true);
    const at = { [ch.hex]: true as const };
    // other foreign characters are not seen just by sharing sight of the hex
    expect(isCharacterVisible({ ...ch, status: 'active', armyId: undefined }, 'n01', at, s)).toBe(false);
    const led = Object.values(s.armies).find((a) => side(a.nationId) !== side('n01'))!;
    const cmdr = s.characters[led.commanderId]!;
    // a foreign commander must be scouted like anyone else
    expect(isCharacterVisible({ ...cmdr, status: 'active' }, 'n01', { [cmdr.hex]: true as const }, s)).toBe(false);
    expect(isCharacterVisible({ ...ch, status: 'hidden' }, 'n01', at)).toBe(false);
    expect(isCharacterVisible({ ...ch, status: 'active' }, 'n01', {})).toBe(false);
    expect(isCharacterVisible({ ...ch, status: 'hidden' }, ch.nationId, {})).toBe(true);
    expect(isCharacterVisible({ ...ch, status: 'dead' }, ch.nationId, {})).toBe(false);

    const army = Object.values(s.armies).find((a) => a.nationId !== 'n01')!;
    expect(isArmyVisible(army, 'n01', {})).toBe(false);
    expect(isArmyVisible(army, 'n01', { [army.hex]: true })).toBe(true);
    expect(isArmyVisible(army, army.nationId, {})).toBe(true);
  });
});

describe('lookups', () => {
  it('indexes, capital, names, troop counts', () => {
    const s = fresh();
    const byHex = charactersByHex(s);
    const n = Object.values(byHex).reduce((acc, l) => acc + l.length, 0);
    expect(n).toBe(Object.values(s.characters).filter((c) => c.status !== 'dead').length);
    const ab = armiesByHex(s);
    expect(Object.values(ab).flat()).toHaveLength(Object.keys(s.armies).length);
    const cap = capitalOf(s, 'n01');
    expect(cap?.capital).toBe(true);
    expect(cap?.nationId).toBe('n01');
    expect(nationName(s, 'n01')).toBe(s.nations.n01!.name);
    expect(nationName(s, null)).toBe('Independent');
    const a = Object.values(s.armies)[0]!;
    expect(armyTroopCount(a)).toBe(Object.values(a.troops).reduce((x, t) => x + (t?.count ?? 0), 0));
  });
});
