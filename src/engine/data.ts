/**
 * Scenario registry + new-game entry point.
 *
 * All data JSON is imported statically (bundled by Vite, read natively by
 * Vitest), so this works in the browser and in tests without fetch/fs.
 * To add a scenario: create data/scenarios/<id>/ with the five JSON files and
 * add one entry to SCENARIOS below (see docs/DATA_SCHEMA.md).
 */
import artifactsJson from '../../data/artifacts.json';
import namesJson from '../../data/names.json';
import spellsJson from '../../data/spells.json';
import aArmies from '../../data/scenarios/scenario-a/armies.json';
import aCharacters from '../../data/scenarios/scenario-a/characters.json';
import aMap from '../../data/scenarios/scenario-a/map.json';
import aNames from '../../data/scenarios/scenario-a/names.json';
import aScenario from '../../data/scenarios/scenario-a/scenario.json';
import bArmies from '../../data/scenarios/scenario-b/armies.json';
import bCharacters from '../../data/scenarios/scenario-b/characters.json';
import bMap from '../../data/scenarios/scenario-b/map.json';
import bNames from '../../data/scenarios/scenario-b/names.json';
import bScenario from '../../data/scenarios/scenario-b/scenario.json';
import { RULES } from './rules';
import type { Alliance, Catalogs, CommittedAlliance, GameState, NationId, RulesConfig, ScenarioBundle, ScenarioId } from './types';
import { buildGameState, mergedNames, missingNameWarnings, ScenarioDataError, validateScenarioBundle } from './worldData';

export { ScenarioDataError } from './worldData';

/** Shared catalogs (artifacts, spells, their names). */
export const CATALOGS: Catalogs = {
  artifacts: artifactsJson as unknown as Catalogs['artifacts'],
  spells: spellsJson as unknown as Catalogs['spells'],
  names: namesJson as unknown as Catalogs['names'],
};

const bundle = (scenario: unknown, map: unknown, characters: unknown, armies: unknown, names: unknown): ScenarioBundle =>
  ({ scenario, map, characters, armies, names }) as ScenarioBundle;

/** Registered scenarios, in display order. */
export const SCENARIOS: Readonly<Record<ScenarioId, ScenarioBundle>> = {
  'scenario-a': bundle(aScenario, aMap, aCharacters, aArmies, aNames),
  'scenario-b': bundle(bScenario, bMap, bCharacters, bArmies, bNames),
};

export interface NationSummary {
  id: NationId;
  name: string;
  short: string;
  color: string;
  alliance: Alliance;
  committedAlliance?: CommittedAlliance;
  playable: boolean;
  description?: string;
}

export interface ScenarioSummary {
  id: ScenarioId;
  name: string;
  description: string;
  width: number;
  height: number;
  nations: NationSummary[];
}

/** Returns the raw bundle of a registered scenario; throws for unknown ids. */
export function getScenarioBundle(scenarioId: ScenarioId): ScenarioBundle {
  const b = SCENARIOS[scenarioId];
  if (!b) throw new Error(`Unknown scenario "${scenarioId}". Known: ${Object.keys(SCENARIOS).join(', ')}`);
  return b;
}

/** All scenarios with their nations (for the new-game screen). */
export function listScenarios(): ScenarioSummary[] {
  return Object.entries(SCENARIOS).map(([id, b]) => {
    const names = mergedNames(b, CATALOGS);
    return {
      id,
      name: names.scenario || id,
      description: b.scenario.description,
      width: b.map.width,
      height: b.map.height,
      nations: b.scenario.nations.map((n) => {
        const s: NationSummary = {
          id: n.id,
          name: names.nations?.[n.id] || n.id,
          short: n.short,
          color: n.color,
          alliance: n.alliance,
          playable: n.playable,
        };
        if (n.committedAlliance) s.committedAlliance = n.committedAlliance;
        if (n.description) s.description = n.description;
        return s;
      }),
    };
  });
}

/** Only the nations the player may pick in a scenario. */
export function playableNations(scenarioId: ScenarioId): NationSummary[] {
  const s = listScenarios().find((x) => x.id === scenarioId);
  if (!s) throw new Error(`Unknown scenario "${scenarioId}"`);
  return s.nations.filter((n) => n.playable);
}

/** Validation problems for a registered scenario (empty = valid). */
export function validateScenario(scenarioId: ScenarioId, rules: RulesConfig = RULES): string[] {
  return validateScenarioBundle(getScenarioBundle(scenarioId), CATALOGS, rules);
}

/** Entities that lack a display name (non-fatal; they show their id). */
export function scenarioNameWarnings(scenarioId: ScenarioId): string[] {
  return missingNameWarnings(getScenarioBundle(scenarioId), CATALOGS);
}

/**
 * Start a new game. Deterministic: same (scenario, nation, seed) -> identical
 * state. Throws ScenarioDataError listing every data problem, or if the nation
 * is unknown / not playable. The returned state is a fresh deep structure (safe to mutate).
 */
export function newGame(scenarioId: ScenarioId, playerNationId: NationId, seed: number, rules: RulesConfig = RULES): GameState {
  const b = SCENARIOS[scenarioId];
  if (!b) throw new ScenarioDataError('newGame', [`unknown scenario "${scenarioId}" (known: ${Object.keys(SCENARIOS).join(', ')})`]);
  return buildGameState(b, CATALOGS, rules, playerNationId, seed);
}
