import { expect, it } from 'vitest';
import { newGame } from '../../src/engine/data';
import { landmarksFor } from '../../src/ui/map/landmarks';
import { terrainStyle } from '../../src/ui/map/theme';

it.each(['1650', '2950'] as const)('%s: Mount Doom stands where its fire burns', (year) => {
  const s = newGame(year, 'n01', 42);
  const fire = Object.values(s.hexes).filter((h) => terrainStyle(s.scenarioId, h) === 'volcano').map((h) => h.id);
  const cone = [...landmarksFor(s.scenarioId)].filter(([, m]) => m.kind === 'mountDoom').map(([id]) => id);
  expect(fire).toHaveLength(1);
  expect(cone).toEqual(fire);
});
