/**
 * Node-side scenario loader for tsx scripts.
 *
 * src/engine/data.ts discovers scenarios with Vite's `import.meta.glob`, which
 * tsx/node cannot run. Scripts use this loader instead: it reads
 * data/scenarios/<id>/*.json with node:fs and builds the game with the same pure
 * worldData.buildGameState the app uses, so results match newGame() exactly.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import artifactsJson from '../../data/artifacts.json';
import namesJson from '../../data/names.json';
import spellsJson from '../../data/spells.json';
import { RULES } from '../../src/engine/rules';
import type { Catalogs, GameState, NationId, RulesConfig, ScenarioBundle } from '../../src/engine/types';
import { buildGameState } from '../../src/engine/worldData';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export const NODE_CATALOGS = { artifacts: artifactsJson, spells: spellsJson, names: namesJson } as unknown as Catalogs;

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

/** Read data/scenarios/<id>/ into a ScenarioBundle (throws if a required file is missing). */
export function loadScenarioBundle(scenarioId: string): ScenarioBundle {
  const dir = join(ROOT, 'data', 'scenarios', scenarioId);
  const file = (name: string): unknown => {
    const p = join(dir, `${name}.json`);
    if (!existsSync(p)) throw new Error(`scenario "${scenarioId}": missing ${p}`);
    return readJson(p);
  };
  const bundle = {
    scenario: file('scenario'),
    map: file('map'),
    characters: file('characters'),
    armies: file('armies'),
    names: file('names'),
  } as ScenarioBundle;
  if (existsSync(join(dir, 'magic.json'))) bundle.magic = file('magic') as ScenarioBundle['magic'];
  const art = join(dir, 'artifacts.json');
  if (existsSync(art)) bundle.artifacts = readJson(art) as ScenarioBundle['artifacts'];
  return bundle;
}

/** newGame() equivalent for node scripts. */
export function newGameNode(scenarioId: string, playerNationId: NationId, seed: number, rules: RulesConfig = RULES): GameState {
  return buildGameState(loadScenarioBundle(scenarioId), NODE_CATALOGS, rules, playerNationId, seed);
}
