import { expect, it } from 'vitest';
import { powerEffect } from '../src/engine/arcana';
import { listScenarios, newGame } from '../src/engine/data';
import { effectText } from '../src/ui/logic/effectText';
import { migrateState } from '../src/ui/logic/save';

it('no artifact of either campaign is without a power', () => {
  for (const { id } of listScenarios()) {
    const s = newGame(id, 'n01', 42);
    for (const a of Object.values(s.artifacts)) {
      expect(a.effects.length, a.name).toBeGreaterThan(0);
      for (const e of a.effects) expect(effectText(s, e)).toBeTruthy();
    }
  }
  expect(powerEffect('Open Seas -', [])).toEqual({ type: 'openSeas' });
  expect(powerEffect('Hide Pop-Center -', [])).toEqual({ type: 'hidePc' });
});

it('older saves regain the powers', () => {
  const s = newGame('2950', 'n01', 42);
  s.artifacts.ja120!.effects = [];
  expect(migrateState(s).artifacts.ja120!.effects).toEqual([{ type: 'openSeas' }]);
});
