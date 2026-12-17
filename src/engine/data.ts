/**
 * Scenario registry + new-game entry point.
 *
 * Scenarios are auto-discovered: every folder data/scenarios/<id>/ that holds
 * scenario.json, map.json, characters.json, armies.json and names.json
 * (artifacts.json optional) is registered under <id>. Discovery uses Vite's
 * `import.meta.glob` (eager), which works in the Vite build and in Vitest, so no
 * code change is needed to add a scenario (see docs/DATA_SCHEMA.md).
 * Node scripts run via tsx must not import this module (no import.meta.glob there);
 * they use worldData.ts directly.
 */
import artifactsJson from '../../data/artifacts.json';
import namesJson from '../../data/names.json';
import spellsJson from '../../data/spells.json';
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

const SCENARIO_FILES = ['scenario', 'map', 'characters', 'armies', 'names'] as const;

/**
 * Group raw files by scenario folder into bundles. `files` maps a path like
 * ".../scenarios/<id>/<file>.json" to its parsed JSON. Folders missing one of the
 * five required files are skipped. Order: shipped "scenario-*" folders first, then
 * the rest, each alphabetically. Exported for tests.
 */
export function bundlesFromFiles(files: Record<string, unknown>): Record<ScenarioId, ScenarioBundle> {
  const byId = new Map<string, Record<string, unknown>>();
  for (const [path, json] of Object.entries(files)) {
    const m = /scenarios\/([^/]+)\/([^/]+)\.json$/.exec(path.replace(/\\/g, '/'));
    if (!m) continue;
    const [, id, file] = m as unknown as [string, string, string];
    const entry = byId.get(id) ?? {};
    entry[file] = json;
    byId.set(id, entry);
  }
  const rank = (id: string): string => (id.startsWith('scenario-') ? `0${id}` : `1${id}`);
  const ids = [...byId.keys()].sort((a, b) => rank(a).localeCompare(rank(b)));
  const out: Record<ScenarioId, ScenarioBundle> = {};
  for (const id of ids) {
    const f = byId.get(id)!;
    if (!SCENARIO_FILES.every((k) => f[k] !== undefined)) continue;
    const b = { scenario: f.scenario, map: f.map, characters: f.characters, armies: f.armies, names: f.names } as ScenarioBundle;
    if (f.artifacts !== undefined) b.artifacts = f.artifacts as ScenarioBundle['artifacts'];
    out[id] = b;
  }
  return out;
}

/** Registered scenarios (auto-discovered from data/scenarios/<id>/), in display order. */
export const SCENARIOS: Readonly<Record<ScenarioId, ScenarioBundle>> = bundlesFromFiles(
  import.meta.glob('../../data/scenarios/*/*.json', { eager: true, import: 'default' }),
);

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
