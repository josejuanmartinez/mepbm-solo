import type { GameState, Hex } from './types';

const seasons = ['Spring','Summer','Autumn','Winter'] as const;
const climates = ['Polar','Severe','Cold','Cool','Mild','Warm','Hot'] as const;
// Percentages for organic products and mined resources from climateProduction.csv.
const yields = [[10,30],[20,40],[30,60],[80,100],[90,100],[100,100],[80,80]] as const;

export function calendar(s: GameState) {
  const age = Math.max(0, s.turn - 1);
  const start = Number(s.scenarioId.match(/(1650|2950)$/)?.[0]);
  const season = Math.floor(age / 6) % 4;
  return { season: seasons[season]!, year: (start || 1) + Math.floor(age / 24), seasonIndex: season, start };
}

export function climateAt(s: GameState, hex: Hex) {
  const { start, seasonIndex } = calendar(s);
  // Solo latitude bands. Older fixture worlds retain their original production.
  const latitude = Math.floor(hex.row * 4 / s.scenario.height);
  const altitude = hex.terrain === 'mountains' ? -1 : hex.terrain === 'desert' ? 1 : 0;
  const index = start ? Math.min(6, Math.max(0, 3 + latitude + altitude + [0,1,0,-2][seasonIndex]!)) : 5;
  const [organic, mineral] = yields[index]!;
  return { name: climates[index]!, organic, mineral };
}
