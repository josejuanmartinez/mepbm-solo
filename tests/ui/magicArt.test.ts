import { describe, expect, it } from 'vitest';
import { newGame } from '../../src/engine/data';
import { relicLook } from '../../src/ui/logic/relicLook';
import { hasOwnLook, spellLook } from '../../src/ui/logic/spellLook';
import { relic, RELIC_SIZE } from '../../src/ui/pixelArt/retro/relics';

const games = [newGame('1650', 'n01', 1), newGame('2950', 'n06', 1)];

describe('artifact and spell pictures', () => {
  it('draws every artifact, each differently', () => {
    for (const s of games) {
      const seen = new Map<string, string>();
      for (const a of Object.values(s.artifacts)) {
        const { px } = relic(relicLook(a));
        expect(px.length, a.name).toBe(RELIC_SIZE ** 2);
        expect(px.filter(Boolean).length, a.name).toBeGreaterThan(200);
        expect(px.every((c) => c === '' || /^#[0-9a-f]{6}$/.test(c) || c === '#fff'), a.name).toBe(true);
        const key = px.join();
        expect(seen.get(key), a.name).toBeUndefined();
        seen.set(key, a.name);
      }
    }
  }, 60000);

  it('reads the model from the name or the power', () => {
    const look = (name: string) => relicLook({ name, alignment: 'neutral', effects: [{ type: 'combatBonus', amount: 500 }] }).model;
    expect([look('Moon-axe'), look('Palantír of Orthanc'), look('Orcrist'), look('Unheard-of Thing')]).toEqual(['axe', 'orb', 'sword', 'sword']);
  });

  it('gives every spell its own look', () => {
    for (const s of games) {
      const spells = Object.values(s.spells);
      expect(spells.filter((x) => !hasOwnLook(x.name)).map((x) => x.name)).toEqual([]);
      expect(new Set(spells.map((x) => { const l = spellLook(x); return l.scene + l.mode; })).size).toBe(spells.length);
    }
  });
});
