/**
 * Scenario registry + new-game entry point.
 *
 * Campaigns are loaded from data/scenarios/{1650,2950}/. Each folder that holds
 * scenario.json, map.json, characters.json, armies.json and names.json
 * (artifacts.json optional) is registered under <id>. Discovery uses Vite's
 * `import.meta.glob` (eager), which works in the Vite build and in Vitest (see docs/DATA_SCHEMA.md).
 * Node scripts run via tsx must not import this module (no import.meta.glob there);
 * they use worldData.ts directly.
 */
import { livery } from './livery';
import artifactsJson from '../../data/artifacts.json';
import namesJson from '../../data/names.json';
import spellsJson from '../../data/spells.json';
import { RULES } from './rules';
import type { Alliance, Catalogs, Character, CommittedAlliance, GameState, NationId, RulesConfig, ScenarioBundle, ScenarioId, Terrain } from './types';
import { pickLeaderId } from './leaders';
import { DEFAULT_TERRAIN_LEGEND, buildGameState, mergedNames, missingNameWarnings, ScenarioDataError, validateScenarioBundle } from './worldData';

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
 * five required files are skipped. Exported for tests.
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
  const ids = [...byId.keys()].sort();
  const out: Record<ScenarioId, ScenarioBundle> = {};
  for (const id of ids) {
    const f = byId.get(id)!;
    if (!SCENARIO_FILES.every((k) => f[k] !== undefined)) continue;
    const b = { scenario: f.scenario, map: f.map, characters: f.characters, armies: f.armies, names: f.names } as ScenarioBundle;
    // Older local imports included the source application in the display name.
    const year = /^(1650|2950)$/.exec(id)?.[1];
    if (year) {
      b.names = { ...b.names, scenario: year };
      b.scenario = { ...b.scenario, nations: b.scenario.nations.map(n => ({...n, color: livery(n)})) };
    }
    if (f.magic !== undefined) b.magic = f.magic as ScenarioBundle['magic'];
    // Support previously imported catalogs in which 416 was reference only.
    const survey = b.magic?.reference.find(s => s.id === 'js416');
    if (survey && b.magic && !b.magic.spells.some(s => s.id === survey.id)) {
      b.magic = { ...b.magic, spells: [...b.magic.spells, { id: survey.id, school: 'scrying',
        requiredRank: { kind: 'mage', min: 10 }, effects: [{type:'revealProduction', range:3}] }] };
      b.names = { ...b.names, spells: { ...b.names.spells, [survey.id]: survey.name } };
    }
    if (f.artifacts !== undefined) b.artifacts = f.artifacts as ScenarioBundle['artifacts'];
    out[id] = b;
  }
  return out;
}

/** Registered scenarios (auto-discovered from data/scenarios/<id>/), in display order. */
export const SCENARIOS: Readonly<Record<ScenarioId, ScenarioBundle>> = bundlesFromFiles(
  import.meta.glob('../../data/scenarios/{1650,2950}/*.json', { eager: true, import: 'default' }),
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

/** A nation's leader as a Character built from the scenario data (new-game screen); undefined if none. */
export function scenarioLeader(scenarioId: ScenarioId, nationId: NationId): Character | undefined {
  const b = SCENARIOS[scenarioId];
  if (!b) return undefined;
  const defs = b.characters.characters;
  const id = pickLeaderId(defs, nationId, scenarioId);
  const d = defs.find((c) => c.id === id);
  if (!d) return undefined;
  const names = mergedNames(b, CATALOGS);
  return {
    id: d.id, name: names.characters?.[d.id] || d.id, nationId: d.nationId, hex: d.hex, ranks: { ...d.ranks },
    health: d.health ?? 100, stealth: d.stealth ?? 0, challenge: d.challenge ?? 0, artifacts: [...(d.artifacts ?? [])],
    spells: [...(d.spells ?? [])], status: d.status ?? 'active', champion: d.champion ?? false, createdTurn: 0,
  };
}

export function scenarioCapital(scenarioId: ScenarioId, nationId: NationId) {
  const bundle = SCENARIOS[scenarioId];
  const pc = bundle?.map.pcs.find(p => p.capital && p.nationId === nationId);
  if (!bundle || !pc) return;
  const [col, row] = pc.hex.split(',').map(Number);
  const symbol = bundle.map.terrain[row!]![col!]!;
  return {
    ...pc, name: bundle.names.pcs?.[pc.id] ?? pc.id,
    terrain: (bundle.map.legend ?? DEFAULT_TERRAIN_LEGEND)[symbol],
  };
}

/** A scenario's terrain grid (rows of terrains) and its capitals, for previews before a game exists. */
export function scenarioMapPreview(scenarioId: ScenarioId): { terrain: Terrain[][]; capitals: { hex: string; nationId: NationId }[] } | undefined {
  const bundle = SCENARIOS[scenarioId];
  if (!bundle) return;
  const legend = bundle.map.legend ?? DEFAULT_TERRAIN_LEGEND;
  return {
    terrain: bundle.map.terrain.map((row) => [...row].map((sym) => legend[sym]!)),
    capitals: bundle.map.pcs.filter((p) => p.capital && p.nationId).map((p) => ({ hex: p.hex, nationId: p.nationId! })),
  };
}

/** Only the nations the player may pick in a scenario. */
export function playableNations(scenarioId: ScenarioId): NationSummary[] {
  const s = listScenarios().find((x) => x.id === scenarioId);
  if (!s) throw new Error(`Unknown scenario "${scenarioId}"`);
  return s.nations.filter((n) => n.playable);
}

/** Default game title when data/names.json has no `game.title`. */
export const DEFAULT_GAME_TITLE = 'Middle Earth Play-Solo';

/** Game title from data/names.json `game.title` (title screen, top bar, browser tab). */
export function gameTitle(): string {
  const t = CATALOGS.names.game?.title;
  return typeof t === 'string' && t.trim() ? t.trim() : DEFAULT_GAME_TITLE;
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
