/** Synthetic worlds for engine tests only. */
import { bundlesFromFiles, CATALOGS, ScenarioDataError } from '../../src/engine/data';
import { RULES } from '../../src/engine/rules';
import { buildGameState, missingNameWarnings, validateScenarioBundle } from '../../src/engine/worldData';
export { CATALOGS, gameTitle, ScenarioDataError } from '../../src/engine/data';

const fixtures = bundlesFromFiles(import.meta.glob('../fixtures/scenarios/*/*.json', { eager: true, import: 'default' }));

export function getScenarioBundle(id: string) {
  const bundle = fixtures[id];
  if (!bundle) throw new ScenarioDataError('newGame', [`unknown scenario "${id}"`]);
  return bundle;
}

export const newGame = (id: string, nation: string, seed: number, rules = RULES) =>
  buildGameState(getScenarioBundle(id), CATALOGS, rules, nation, seed);
export const validateScenario = (id: string) => validateScenarioBundle(getScenarioBundle(id), CATALOGS, RULES);
export const scenarioNameWarnings = (id: string) => missingNameWarnings(getScenarioBundle(id), CATALOGS);
