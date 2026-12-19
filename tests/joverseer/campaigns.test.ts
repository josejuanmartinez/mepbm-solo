import { migrateState } from '../../src/ui/logic/save';
import { describe, expect, it } from 'vitest';
import { listScenarios, playableNations, newGame, SCENARIOS, scenarioNameWarnings, validateScenario } from '../../src/engine/data';

it('offers only imported years in the campaign picker', () => {
  const list = listScenarios();
  expect(list.map(s => s.name)).toEqual(['1650', '2950'].filter(y => SCENARIOS[y]));
  for (const s of list) {
    expect(playableNations(s.id)).toHaveLength(25);
    expect([s.width, s.height]).toEqual([44, 39]);
    s.nations.forEach((n, i) => expect(n.alliance).toBe(i < 10 ? 'free' : i < 20 ? 'dark' : 'neutral'));
  }
});

for (const [year, pcs, people, armies, artifacts, city] of [
  ['1650', 220, 200, 90, 190, 'Minas Anor'],
  ['2950', 135, 199, 64, 213, 'Minas Tirith'],
] as const) {
  const id = String(year);
  describe.skipIf(!SCENARIOS[id]?.magic)(id, () => {
    it('loads the full campaign without template entities', () => {
      expect(validateScenario(id)).toEqual([]);
      expect(scenarioNameWarnings(id)).toEqual([]);
      const game = newGame(id, 'n01', 42);
      expect(game.scenario.name).toBe(year);
      expect(game.spells.js416?.effects[0]?.type).toBe('revealProduction');
      expect(new Set(Object.values(game.nations).map(n=>n.color)).size).toBe(25);
      expect(Object.keys(game.hexes)).toHaveLength(1716);
      const hexes = Object.values(game.hexes);
      expect(hexes.filter(h => h.terrain === 'coast')).toHaveLength(124);
      expect(hexes.filter(h => h.terrain === 'coastalWaters')).toHaveLength(127);
      expect(hexes.filter(h => h.terrain === 'sea')).toHaveLength(384);
      for (const h of hexes) if (h.terrain === 'coastalWaters') h.terrain = 'sea';
      migrateState(game);
      expect(hexes.filter(h => h.terrain === 'coastalWaters')).toHaveLength(127);
      expect(Object.keys(game.nations)).toHaveLength(25);
      expect(Object.keys(game.pcs)).toHaveLength(pcs);
      expect(game.pcs.pc2924?.name).toBe(city);
      expect(Object.keys(game.characters)).toHaveLength(people);
      expect(Object.keys(game.armies)).toHaveLength(armies);
      expect(Object.keys(game.artifacts)).toHaveLength(artifacts);
      expect(game.artifacts.ja001?.name).toBe('Ring of Wind');
      expect(game.spells.js414?.name).toBe('Scry Hex');
      expect(game.spells.s01).toBeUndefined();
      expect(SCENARIOS[id]!.magic!.reference).toHaveLength(71);
      for (const a of Object.values(game.armies)) {
        const c = game.characters[a.commanderId]!;
        expect(c.hex).toBe(a.hex);
        expect(c.name).not.toContain('Unknown');
      }
    });
  });
}
