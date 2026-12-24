/**
 * Pure scenario-data handling: validate raw JSON bundles and build a GameState.
 * No JSON imports here (see data.ts for the static scenario registry), so this
 * module can also be used by scripts that generate data in memory.
 */
import { isWater } from './types';
import { hexId, inBounds, neighborOffset, oppositeEdge } from './hex';
import { initialMarket } from './market';
import { createRng, seedFrom } from './rng';
import { pickStartingSpells } from './effects';
import { ensureSpellRanks, normalizeArtifactEffects, placeStartingArtifacts } from './arcana';
import { ensurePcStores } from './stores';
import { assignIndividualConditions } from './ivc';
import { assignAbilities, scenarioAbilities } from './abilities';
import { assignLeaders } from './leaders';
import { recordMapOwners } from './state';
import { recordHomes } from './founding';
import { assignKnownSites } from './intel';
import { armyFoodCapacity, armyFoodNeed, refreshArmyNames } from './army';
import { characterLimitForTurn } from './rules';
import { refreshVictoryPoints } from './victory';
import {
  ALLIANCES,
  EFFECT_TYPES,
  SCRY_TARGETS,
  type EffectType,
  FORTIFICATIONS,
  PC_SIZES,
  RANK_KINDS,
  RESOURCE_KINDS,
  TERRAINS,
  TROOP_TYPES,
  type Alliance,
  type Army,
  type Artifact,
  type ArtifactDef,
  type Catalogs,
  type Character,
  type EdgeFeature,
  type GameState,
  type Hex,
  type NamesFile,
  type HexEdge,
  type HexFlag,
  type HexId,
  type Nation,
  type NationId,
  type PopulationCenter,
  type Relation,
  type RulesConfig,
  type SpellCategory,
  type SpellReference,
  type SpellDifficulty,
  type ScenarioBundle,
  type Spell,
  type Terrain,
} from './types';

/** Save-format version written into GameState.version. */
export const SAVE_VERSION = 1;

/** Default one-character terrain legend for map.json `terrain` rows. */
export const DEFAULT_TERRAIN_LEGEND: Readonly<Record<string, Terrain>> = {
  '~': 'sea',
  '=': 'coastalWaters',
  c: 'coast',
  '.': 'plains',
  f: 'forest',
  h: 'hills',
  M: 'mountains',
  s: 'swamp',
  d: 'desert',
  w: 'wasteland',
};

const EDGE_FEATURES: readonly EdgeFeature[] = ['river', 'major_river', 'road', 'bridge', 'ford'];
const HEX_FLAGS: readonly HexFlag[] = ['road', 'ruins', 'lair', 'ford', 'major_river'];
const ALLIANCE_LIST = ALLIANCES.join('|');
const DOCKS = ['none', 'port', 'harbor'] as const;
const CHAR_STATUSES = ['active', 'dead', 'captive', 'hidden'] as const;
const SPELL_SCHOOLS = ['lore', 'scrying', 'conjuring', 'protection', 'curse'] as const;
const AI_PERSONALITIES = ['aggressive', 'balanced', 'economic'] as const;
const AI_DIFFICULTIES = ['easy', 'normal', 'hard'] as const;

/** Thrown by buildGameState / loaders; `problems` lists every issue found. */
export class ScenarioDataError extends Error {
  readonly problems: string[];
  constructor(context: string, problems: string[]) {
    super(`${context}: ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`);
    this.name = 'ScenarioDataError';
    this.problems = problems;
  }
}

// ---------------------------------------------------------------------------
// Small guards
// ---------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */
type Loose = any;

const isObj = (v: unknown): v is Record<string, Loose> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isPct = (v: unknown): boolean => isNum(v) && v >= 0 && v <= 100;
const isRelation = (v: unknown): v is Relation => v === -2 || v === -1 || v === 0 || v === 1 || v === 2;
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);
const HEX_ID_RE = /^\d+,\d+$/;

function parseId(id: unknown): { col: number; row: number } | null {
  if (typeof id !== 'string' || !HEX_ID_RE.test(id)) return null;
  const [c, r] = id.split(',');
  return { col: Number(c), row: Number(r) };
}

/** Terrain lookup built from the map rows (null if the map itself is broken). */
interface TerrainGrid {
  width: number;
  height: number;
  at(id: HexId): Terrain | undefined;
}

function buildTerrainGrid(map: Loose, problems: string[]): TerrainGrid | null {
  if (!isObj(map)) {
    problems.push('map.json: not an object');
    return null;
  }
  const { width, height, terrain } = map;
  if (!isInt(width) || width <= 0 || !isInt(height) || height <= 0) {
    problems.push(`map.json: width/height must be positive integers (got ${String(width)}x${String(height)})`);
    return null;
  }
  if (!Array.isArray(terrain)) {
    problems.push('map.json: "terrain" must be an array of strings');
    return null;
  }
  const legend: Record<string, Loose> = isObj(map.legend) ? map.legend : DEFAULT_TERRAIN_LEGEND;
  for (const [ch, t] of Object.entries(legend)) {
    if (ch.length !== 1) problems.push(`map.json legend: key "${ch}" must be a single character`);
    if (!oneOf(TERRAINS, t)) problems.push(`map.json legend: "${ch}" maps to unknown terrain "${String(t)}"`);
  }
  if (terrain.length !== height) problems.push(`map.json: terrain has ${terrain.length} rows, expected height=${height}`);
  const cells: Record<HexId, Terrain> = {};
  terrain.forEach((rowStr: unknown, row: number) => {
    if (typeof rowStr !== 'string') {
      problems.push(`map.json: terrain row ${row} is not a string`);
      return;
    }
    if (rowStr.length !== width) problems.push(`map.json: terrain row ${row} has ${rowStr.length} chars, expected width=${width}`);
    for (let col = 0; col < Math.min(width, rowStr.length); col++) {
      const ch = rowStr[col] as string;
      const t = legend[ch];
      if (!oneOf(TERRAINS, t)) {
        problems.push(`map.json: unknown terrain char "${ch}" at hex ${col},${row}`);
        continue;
      }
      cells[hexId(col, row)] = t;
    }
  });
  return { width, height, at: (id) => cells[id] };
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

/** Required numeric params per effect type, plus extra checks. */
const EFFECT_PARAMS: Record<EffectType, string[]> = {
  rankBonus: ['amount'],
  combatBonus: ['amount'],
  defenseBonus: ['amount'],
  stealthBonus: ['amount'],
  challengeBonus: ['amount'],
  heal: ['amount'],
  scry: ['range'],
  revealProduction: ['range'],
  revealHidden: ['range'],
  teleport: ['range'],
  curse: ['damage'],
  loyaltyChange: ['amount'],
  moraleChange: ['amount'],
  protection: ['amount'],
  grantSpell: [],
  locateArtifact: [],
  combatPoints: ['min', 'max'],
  battleMorale: ['min', 'max'],
  battleTactic: [],
  conjure: ['perRank'],
  lore: [],
  spellAccess: [],
  scrying: ['radius'],
  openSeas: [],
  hidePc: [],
  victory: [],
};

function validateRankRequirement(r: Loose, where: string, p: string[], required: boolean): void {
  if (r === undefined && !required) return;
  if (!isObj(r) || !oneOf(RANK_KINDS, r.kind) || !isPct(r.min)) p.push(`${where}: must be {kind: ${RANK_KINDS.join('|')}, min: 0..100}`);
}

/** Validate an `effects` array (spells and artifacts). Exported for tests/tools. */
export function validateEffects(effects: Loose, where: string, spellIds: ReadonlySet<string>, p: string[]): void {
  if (!Array.isArray(effects) || effects.length === 0) {
    p.push(`${where}: effects must be a non-empty array`);
    return;
  }
  effects.forEach((e: Loose, i: number) => {
    const w = `${where} effects[${i}]`;
    if (!isObj(e) || !oneOf(EFFECT_TYPES, e.type)) {
      p.push(`${w}: unknown effect type "${String(e?.type)}" (allowed: ${EFFECT_TYPES.join('|')})`);
      return;
    }
    for (const k of EFFECT_PARAMS[e.type]) if (!isNum(e[k])) p.push(`${w}: ${e.type}.${k} must be a number`);
    if ((e.type === 'scry' || e.type === 'revealHidden' || e.type === 'revealProduction' || e.type === 'teleport') && isNum(e.range) && (!isInt(e.range) || e.range < 0)) {
      p.push(`${w}: ${e.type}.range must be an integer >= 0`);
    }
    if ((e.type === 'heal' || e.type === 'protection') && isNum(e.amount) && e.amount < 0) p.push(`${w}: ${e.type}.amount must be >= 0`);
    if (e.type === 'curse' && isNum(e.damage) && e.damage < 0) p.push(`${w}: curse.damage must be >= 0`);
    if (e.type === 'rankBonus' && !oneOf(RANK_KINDS, e.rank)) p.push(`${w}: rankBonus.rank must be ${RANK_KINDS.join('|')}`);
    if (e.type === 'scry' && !oneOf(SCRY_TARGETS, e.target)) p.push(`${w}: scry.target must be ${SCRY_TARGETS.join('|')}`);
    if (e.type === 'grantSpell' && !spellIds.has(e.spellId)) p.push(`${w}: grantSpell.spellId "${String(e.spellId)}" is not in spells.json`);
  });
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * The catalogs a scenario sees: the shared ones plus the scenario's own optional
 * `artifacts.json` (appended; ids must not clash with shared artifact ids).
 */
export function scenarioCatalogs(bundle: ScenarioBundle, catalogs: Catalogs): Catalogs {
  // Imported campaigns bring their own artifacts and spell names; spell mechanics always
  // come from the shared rulebook catalog (data/spells.json, keyed by spell number).
  if (bundle.magic) {
    return { names: { spells: { ...catalogs.names?.spells } }, spells: catalogs.spells, artifacts: bundle.artifacts ?? { artifacts: [] } };
  }
  const extra = (bundle as Loose)?.artifacts?.artifacts;
  if (!Array.isArray(extra) || extra.length === 0) return catalogs;
  return { ...catalogs, artifacts: { artifacts: [...catalogs.artifacts.artifacts, ...(extra as ArtifactDef[])] } };
}

/**
 * Validate one scenario bundle against the shared catalogs and rules.
 * Returns a list of human-readable problems (empty = valid). Never throws.
 */
export function validateScenarioBundle(bundle: ScenarioBundle, sharedCatalogs: Catalogs, rules: RulesConfig): string[] {
  const p: string[] = [];
  const b = bundle as Loose;
  const scen = b?.scenario;
  if (!isObj(scen)) return ['scenario.json: not an object'];
  const sid = isStr(scen.id) ? scen.id : '?';
  const S = `scenario.json(${sid})`;
  if (b.artifacts !== undefined && !(isObj(b.artifacts) && Array.isArray(b.artifacts.artifacts))) {
    p.push(`artifacts.json(${sid}): must be {"artifacts": [...]}`);
  }
  const catalogs = scenarioCatalogs(bundle, sharedCatalogs);

  // --- catalogs ---------------------------------------------------------
  const spellIds = new Set<string>();
  const spellList: Loose[] = Array.isArray((catalogs as Loose)?.spells?.spells) ? (catalogs as Loose).spells.spells : [];
  if (spellList.length === 0) p.push('spells.json: "spells" must be a non-empty array');
  for (const sp of spellList) if (isStr(sp?.id)) spellIds.add(sp.id);
  const seenSpells = new Set<string>();
  for (const sp of spellList) {
    const where = `spells.json spell "${String(sp?.id)}"`;
    if (!isStr(sp?.id)) { p.push(`spells.json: spell without id`); continue; }
    if (seenSpells.has(sp.id)) p.push(`${where}: duplicate id`);
    seenSpells.add(sp.id);
    if (!oneOf(SPELL_SCHOOLS, sp.school)) p.push(`${where}: school must be one of ${SPELL_SCHOOLS.join('|')}`);
    validateRankRequirement(sp.requiredRank, `${where} requiredRank`, p, true);
    if (sp.cost !== undefined) {
      if (!isObj(sp.cost)) p.push(`${where}: cost must be {gold?, health?}`);
      else for (const [k, v] of Object.entries(sp.cost)) {
        if (k !== 'gold' && k !== 'health') p.push(`${where}: cost has unknown key "${k}"`);
        else if (!isNum(v) || v < 0) p.push(`${where}: cost.${k} must be a number >= 0`);
      }
    }
    if (sp.successBase !== undefined && !isPct(sp.successBase)) p.push(`${where}: successBase must be 0..100`);
    if (sp.learnable !== undefined && typeof sp.learnable !== 'boolean') p.push(`${where}: learnable must be true/false`);
    validateEffects(sp.effects, where, spellIds, p);
  }
  const artifactIds = new Set<string>();
  const artList: Loose[] = Array.isArray((catalogs as Loose)?.artifacts?.artifacts) ? (catalogs as Loose).artifacts.artifacts : [];
  if (artList.length === 0) p.push('artifacts.json: "artifacts" must be a non-empty array');
  for (const a of artList) {
    const where = `artifacts.json artifact "${String(a?.id)}"`;
    if (!isStr(a?.id)) { p.push('artifacts.json: artifact without id'); continue; }
    if (artifactIds.has(a.id)) p.push(`${where}: duplicate id`);
    artifactIds.add(a.id);
    if (!oneOf(ALLIANCES, a.alignment)) p.push(`${where}: alignment must be ${ALLIANCE_LIST}`);
    if (a.usableBy !== undefined && (!Array.isArray(a.usableBy) || a.usableBy.length === 0 || !a.usableBy.every((x: unknown) => oneOf(ALLIANCES, x)))) {
      p.push(`${where}: usableBy must be a non-empty array of ${ALLIANCE_LIST}`);
    }
    if (a.requiredRank !== undefined) validateRankRequirement(a.requiredRank, `${where} requiredRank`, p, true);
    validateEffects(a.effects, where, spellIds, p);
  }

  // --- scenario & nations ----------------------------------------------
  if (!isStr(scen.id)) p.push(`${S}: missing id`);
  if (typeof scen.description !== 'string') p.push(`${S}: missing description`);
  if (!isInt(scen.startTurn) || scen.startTurn < 0) p.push(`${S}: startTurn must be a non-negative integer`);
  const nations: Loose[] = Array.isArray(scen.nations) ? scen.nations : [];
  if (nations.length === 0) p.push(`${S}: "nations" must be a non-empty array`);
  const nationById = new Map<string, Loose>();
  for (const n of nations) {
    if (!isStr(n?.id)) { p.push(`${S}: nation without id`); continue; }
    const where = `${S} nation "${n.id}"`;
    if (nationById.has(n.id)) p.push(`${where}: duplicate id`);
    nationById.set(n.id, n);
    if (!isStr(n.short) || n.short.length > 4) p.push(`${where}: short must be 1-4 chars`);
    if (!isStr(n.color)) p.push(`${where}: missing color`);
    if (!oneOf(ALLIANCES, n.alliance)) p.push(`${where}: alliance must be ${ALLIANCE_LIST}`);
    if (typeof n.playable !== 'boolean') p.push(`${where}: playable must be true/false`);
    if (!isNum(n.gold) || n.gold < 0) p.push(`${where}: gold must be a number >= 0`);
    for (const r of RESOURCE_KINDS) {
      if (!isNum(n.resources?.[r]) || n.resources[r] < 0) p.push(`${where}: resources.${r} must be a number >= 0`);
    }
    if (n.taxRate !== undefined && !isPct(n.taxRate)) p.push(`${where}: taxRate must be 0..100`);
    if (n.committedAlliance !== undefined) {
      if (n.alliance !== 'neutral') p.push(`${where}: committedAlliance is only allowed for neutral nations`);
      if (n.committedAlliance !== 'free' && n.committedAlliance !== 'dark') p.push(`${where}: committedAlliance must be free|dark`);
    }
    if (n.ai !== undefined && (!oneOf(AI_PERSONALITIES, n.ai?.personality) || !oneOf(AI_DIFFICULTIES, n.ai?.difficulty))) {
      p.push(`${where}: ai must be {personality: ${AI_PERSONALITIES.join('|')}, difficulty: ${AI_DIFFICULTIES.join('|')}}`);
    }
  }
  for (const n of nations) {
    if (!isObj(n?.relations)) continue;
    for (const [other, rel] of Object.entries(n.relations)) {
      if (!nationById.has(other)) p.push(`${S} nation "${n.id}": relations refers to unknown nation "${other}"`);
      if (other === n.id) p.push(`${S} nation "${n.id}": relation with itself`);
      if (!isRelation(rel)) p.push(`${S} nation "${n.id}": relation with "${other}" must be -2..2`);
    }
  }
  if (nations.length > 0 && !nations.some((n) => n?.playable === true)) p.push(`${S}: no nation is playable`);

  // --- map ---------------------------------------------------------------
  const map = b.map as Loose;
  const grid = buildTerrainGrid(map, p);
  const M = `map.json(${sid})`;
  const terrainAt = (id: unknown): Terrain | undefined => (grid && typeof id === 'string' ? grid.at(id) : undefined);
  /** Returns a problem suffix if `id` is not a valid in-bounds hex, else null. */
  const badHex = (id: unknown): string | null => {
    const o = parseId(id);
    if (!o) return `invalid hex id "${String(id)}" (expected "col,row")`;
    if (grid && !inBounds(o, grid.width, grid.height)) return `hex ${String(id)} is off the map (${grid.width}x${grid.height})`;
    return null;
  };
  const isLand = (id: unknown): boolean => {
    const t = terrainAt(id);
    return t !== undefined && !isWater(t);
  };

  const banks = new Set<HexId>();
  if (grid && isObj(map)) {
    const edges: Loose[] = Array.isArray(map.edges) ? map.edges : [];
    if (!Array.isArray(map.edges)) p.push(`${M}: "edges" must be an array (may be empty)`);
    edges.forEach((e, i) => {
      const where = `${M} edges[${i}]`;
      const bh = badHex(e?.hex);
      if (bh) { p.push(`${where}: ${bh}`); return; }
      if (!isInt(e.edge) || e.edge < 0 || e.edge > 5) { p.push(`${where}: edge must be 0..5`); return; }
      const nb = neighborOffset(parseId(e.hex)!, e.edge as HexEdge);
      if (!inBounds(nb, grid.width, grid.height)) p.push(`${where}: edge ${e.edge} of ${e.hex} leads off the map`);
      if (!Array.isArray(e.features) || e.features.length === 0) { p.push(`${where}: features must be a non-empty array`); return; }
      if (e.features.includes('river')) {
        banks.add(e.hex);
        banks.add(hexId(nb.col, nb.row));
      }
      for (const f of e.features) if (!oneOf(EDGE_FEATURES, f)) p.push(`${where}: unknown edge feature "${String(f)}"`);
      if ((e.features.includes('bridge') || e.features.includes('ford')) && !e.features.includes('river')) {
        p.push(`${where}: bridge/ford requires "river" on the same edge`);
      }
    });
    for (const [i, f] of (Array.isArray(map.flags) ? map.flags : []).entries()) {
      const bh = badHex(f?.hex);
      if (bh) p.push(`${M} flags[${i}]: ${bh}`);
      if (!Array.isArray(f?.flags)) p.push(`${M} flags[${i}]: flags must be an array`);
      else for (const fl of f.flags) if (!oneOf(HEX_FLAGS, fl)) p.push(`${M} flags[${i}]: unknown flag "${String(fl)}"`);
    }
  }

  // --- population centers -------------------------------------------------
  const pcs: Loose[] = Array.isArray(map?.pcs) ? map.pcs : [];
  if (!Array.isArray(map?.pcs)) p.push(`${M}: "pcs" must be an array`);
  const pcIds = new Set<string>();
  const pcHex = new Map<string, string>();
  const capitals = new Map<string, string[]>();
  for (const pc of pcs) {
    if (!isStr(pc?.id)) { p.push(`${M}: population center without id`); continue; }
    const where = `${M} pc "${pc.id}"`;
    if (pcIds.has(pc.id)) p.push(`${where}: duplicate id`);
    pcIds.add(pc.id);
    const bh = badHex(pc.hex);
    if (bh) p.push(`${where}: ${bh}`);
    else {
      if (!isLand(pc.hex)) p.push(`${where}: placed on sea hex ${pc.hex}`);
      const other = pcHex.get(pc.hex);
      if (other) p.push(`${where}: hex ${pc.hex} already holds pc "${other}" (max one per hex)`);
      pcHex.set(pc.hex, pc.id);
    }
    if (pc.nationId !== null && !nationById.has(pc.nationId)) p.push(`${where}: unknown nationId "${String(pc.nationId)}" (use null for independent)`);
    if (!oneOf(PC_SIZES, pc.size)) p.push(`${where}: size must be one of ${PC_SIZES.join('|')}`);
    if (!oneOf(FORTIFICATIONS, pc.fortification)) p.push(`${where}: fortification must be one of ${FORTIFICATIONS.join('|')}`);
    if (pc.loyalty !== undefined && !isPct(pc.loyalty)) p.push(`${where}: loyalty must be 0..100`);
    if (pc.docks !== undefined && !oneOf(DOCKS, pc.docks)) p.push(`${where}: docks must be none|port|harbor`);
    if (pc.docks !== undefined && pc.docks !== 'none' && !bh && grid) {
      const o = parseId(pc.hex)!;
      const coastal = ([0, 1, 2, 3, 4, 5] as HexEdge[]).some((e) => {
        const n = neighborOffset(o, e);
        return isWater(terrainAt(hexId(n.col, n.row)));
      });
      if (!coastal && !banks.has(pc.hex)) p.push(`${where}: has docks but no adjacent sea hex`);
    }
    if (pc.capital === true) {
      if (pc.nationId === null) p.push(`${where}: an independent pc cannot be a capital`);
      else capitals.set(pc.nationId, [...(capitals.get(pc.nationId) ?? []), pc.id]);
    }
    if (pc.production !== undefined) {
      if (!isObj(pc.production)) p.push(`${where}: production must be an object`);
      else for (const [k, v] of Object.entries(pc.production)) {
        if (!oneOf(RESOURCE_KINDS, k)) p.push(`${where}: production has unknown resource "${k}"`);
        if (!isNum(v)) p.push(`${where}: production.${k} must be a number`);
      }
    }
  }
  for (const id of nationById.keys()) {
    const caps = capitals.get(id) ?? [];
    if (caps.length === 0) p.push(`${S} nation "${id}": has no capital (mark one of its pcs with "capital": true)`);
    if (caps.length > 1) p.push(`${S} nation "${id}": has ${caps.length} capitals (${caps.join(', ')}), expected exactly 1`);
  }

  // --- characters -----------------------------------------------------------
  const C = `characters.json(${sid})`;
  const chars: Loose[] = Array.isArray(b.characters?.characters) ? b.characters.characters : [];
  if (!Array.isArray(b.characters?.characters)) p.push(`${C}: "characters" must be an array`);
  const charById = new Map<string, Loose>();
  const artifactHolder = new Map<string, string>();
  const charCount = new Map<string, number>();
  for (const c of chars) {
    if (!isStr(c?.id)) { p.push(`${C}: character without id`); continue; }
    const where = `${C} character "${c.id}"`;
    if (charById.has(c.id)) p.push(`${where}: duplicate id`);
    charById.set(c.id, c);
    if (!nationById.has(c.nationId)) p.push(`${where}: unknown nationId "${String(c.nationId)}"`);
    else charCount.set(c.nationId, (charCount.get(c.nationId) ?? 0) + 1);
    const bh = badHex(c.hex);
    if (bh) p.push(`${where}: ${bh}`);
    else if (!isLand(c.hex)) p.push(`${where}: placed on sea hex ${c.hex}`);
    if (!isObj(c.ranks)) p.push(`${where}: ranks must be {command, agent, emissary, mage}`);
    else for (const k of RANK_KINDS) if (!isPct(c.ranks[k])) p.push(`${where}: ranks.${k} must be 0..100`);
    if (isObj(c.ranks) && RANK_KINDS.every((k) => c.ranks[k] === 0)) p.push(`${where}: has no rank above 0`);
    if (c.health !== undefined && !isPct(c.health)) p.push(`${where}: health must be 0..100`);
    if (c.stealth !== undefined && !isNum(c.stealth)) p.push(`${where}: stealth must be a number`);
    if (c.challenge !== undefined && !isNum(c.challenge)) p.push(`${where}: challenge must be a number`);
    if (c.status !== undefined && !oneOf(CHAR_STATUSES, c.status)) p.push(`${where}: status must be ${CHAR_STATUSES.join('|')}`);
    if (c.champion !== undefined && typeof c.champion !== 'boolean') p.push(`${where}: champion must be true/false`);
    if (c.status === 'captive') {
      if (!nationById.has(c.captorNationId)) p.push(`${where}: captive needs captorNationId naming a known nation`);
      else if (c.captorNationId === c.nationId) p.push(`${where}: cannot be held captive by its own nation`);
    } else if (c.captorNationId !== undefined) p.push(`${where}: captorNationId is only allowed with status "captive"`);
    for (const a of Array.isArray(c.artifacts) ? c.artifacts : []) {
      if (!artifactIds.has(a)) p.push(`${where}: artifact "${String(a)}" is not in artifacts.json`);
      const prev = artifactHolder.get(a);
      if (prev) p.push(`${where}: artifact "${a}" is already held by "${prev}"`);
      artifactHolder.set(a, c.id);
    }
    if (c.artifacts !== undefined && !Array.isArray(c.artifacts)) p.push(`${where}: artifacts must be an array`);
    for (const s of Array.isArray(c.spells) ? c.spells : []) {
      const spell = spellList.find((x) => x?.id === s);
      if (!spell) p.push(`${where}: spell "${String(s)}" is not in spells.json`);
      else {
        const req = spell.requiredRank;
        if (isObj(c.ranks) && isObj(req) && oneOf(RANK_KINDS, req.kind) && isNum(req.min) && c.ranks[req.kind] < req.min) {
          p.push(`${where}: knows spell "${s}" (needs ${req.kind} ${req.min}) but ${req.kind} rank is ${String(c.ranks[req.kind])}`);
        }
      }
    }
    if (c.spells !== undefined && !Array.isArray(c.spells)) p.push(`${where}: spells must be an array`);
  }
  const limit = characterLimitForTurn(rules, isInt(scen.startTurn) ? scen.startTurn : 1);
  for (const id of nationById.keys()) {
    const n = charCount.get(id) ?? 0;
    if (n === 0) p.push(`${S} nation "${id}": has no starting characters`);
    if (n > limit) p.push(`${S} nation "${id}": ${n} characters exceeds the character limit of ${limit} at turn ${String(scen.startTurn)} (limits.characterLimitByTurn)`);
  }

  // --- artifact placements ------------------------------------------------
  if (scen.artifactPlacements !== undefined) {
    if (!isObj(scen.artifactPlacements)) p.push(`${S}: artifactPlacements must be an object {artifactId: hexId}`);
    else for (const [a, h] of Object.entries(scen.artifactPlacements)) {
      if (!artifactIds.has(a)) p.push(`${S} artifactPlacements: unknown artifact "${a}"`);
      if (artifactHolder.has(a)) p.push(`${S} artifactPlacements: artifact "${a}" is also held by character "${artifactHolder.get(a)}"`);
      const bh = badHex(h);
      if (bh) p.push(`${S} artifactPlacements["${a}"]: ${bh}`);
      else if (!isLand(h)) p.push(`${S} artifactPlacements["${a}"]: sea hex ${String(h)}`);
    }
  }

  // --- armies ---------------------------------------------------------------
  const A = `armies.json(${sid})`;
  const armies: Loose[] = Array.isArray(b.armies?.armies) ? b.armies.armies : [];
  if (!Array.isArray(b.armies?.armies)) p.push(`${A}: "armies" must be an array`);
  const armyIds = new Set<string>();
  const commanderOf = new Map<string, string>();
  for (const a of armies) {
    if (!isStr(a?.id)) { p.push(`${A}: army without id`); continue; }
    const where = `${A} army "${a.id}"`;
    if (armyIds.has(a.id)) p.push(`${where}: duplicate id`);
    armyIds.add(a.id);
    if (!nationById.has(a.nationId)) p.push(`${where}: unknown nationId "${String(a.nationId)}"`);
    const bh = badHex(a.hex);
    const hasShips = isObj(a.navy) && (a.navy.transports ?? 0) > 0;
    if (bh) p.push(`${where}: ${bh}`);
    else if (!isLand(a.hex) && !hasShips) p.push(`${where}: on sea hex ${a.hex} without transports`);
    const cmd = charById.get(a.commanderId);
    if (!cmd) p.push(`${where}: commanderId "${String(a.commanderId)}" is not a character`);
    else {
      if (cmd.nationId !== a.nationId) p.push(`${where}: commander "${cmd.id}" belongs to "${cmd.nationId}", not "${a.nationId}"`);
      if (cmd.hex !== a.hex) p.push(`${where}: commander "${cmd.id}" is at ${cmd.hex}, army is at ${a.hex}`);
      if (isObj(cmd.ranks) && !(cmd.ranks.command > 0)) p.push(`${where}: commander "${cmd.id}" has command rank 0`);
      const prev = commanderOf.get(cmd.id);
      if (prev) p.push(`${where}: commander "${cmd.id}" already commands army "${prev}"`);
      commanderOf.set(cmd.id, a.id);
    }
    if (!isObj(a.troops)) p.push(`${where}: troops must be an object`);
    else {
      let total = 0;
      for (const [t, st] of Object.entries(a.troops as Record<string, Loose>)) {
        if (!oneOf(TROOP_TYPES, t)) { p.push(`${where}: unknown troop type "${t}"`); continue; }
        if (!isInt(st?.count) || st.count < 0) p.push(`${where}: troops.${t}.count must be an integer >= 0`);
        else total += st.count;
        for (const k of ['training', 'weapons', 'armor']) if (!isPct(st?.[k])) p.push(`${where}: troops.${t}.${k} must be 0..100`);
      }
      if (total === 0) p.push(`${where}: has no troops`);
    }
    if (a.morale !== undefined && !isPct(a.morale)) p.push(`${where}: morale must be 0..100`);
    if (a.food !== undefined && (!isNum(a.food) || a.food < 0)) p.push(`${where}: food must be >= 0`);
    if (a.navy !== undefined && (!isObj(a.navy) || !isInt(a.navy.warships) || !isInt(a.navy.transports))) {
      p.push(`${where}: navy must be {warships: int, transports: int}`);
    }
  }

  // --- victory conditions -------------------------------------------------
  const victory: Loose[] = Array.isArray(scen.victory) ? scen.victory : [];
  if (!Array.isArray(scen.victory)) p.push(`${S}: "victory" must be an array`);
  victory.forEach((v, i) => {
    const where = `${S} victory[${i}]`;
    switch (v?.kind) {
      case 'eliminate_alliance':
        if (!oneOf(ALLIANCES, v.alliance)) p.push(`${where}: alliance must be ${ALLIANCE_LIST}`);
        break;
      case 'victory_points':
        if (!isNum(v.points) || v.points <= 0) p.push(`${where}: points must be > 0`);
        break;
      case 'hold_pcs':
        if (!Array.isArray(v.pcIds) || v.pcIds.length === 0) p.push(`${where}: pcIds must be a non-empty array`);
        else for (const id of v.pcIds) if (!pcIds.has(id)) p.push(`${where}: unknown pc "${String(id)}"`);
        if (!isInt(v.turns) || v.turns <= 0) p.push(`${where}: turns must be a positive integer`);
        break;
      case 'turn_limit':
        if (!isInt(v.turn) || (isInt(scen.startTurn) && v.turn <= scen.startTurn)) p.push(`${where}: turn must be an integer after startTurn`);
        break;
      default:
        p.push(`${where}: unknown kind "${String(v?.kind)}"`);
    }
  });

  // --- individual nation goals (optional) ---------------------------------
  for (const n of nations) {
    if (n?.goals === undefined) continue;
    const where = `${S} nation "${String(n.id)}" goals`;
    if (!Array.isArray(n.goals)) { p.push(`${where}: must be an array`); continue; }
    (n.goals as Loose[]).forEach((g, i) => {
      const w = `${where}[${i}]`;
      if (!isNum(g?.points) || g.points <= 0) p.push(`${w}: points must be > 0`);
      switch (g?.kind) {
        case 'hold_pcs':
          if (!Array.isArray(g.pcIds) || g.pcIds.length === 0) p.push(`${w}: pcIds must be a non-empty array`);
          else for (const id of g.pcIds) if (!pcIds.has(id)) p.push(`${w}: unknown pc "${String(id)}"`);
          if (g.perTurn !== undefined && typeof g.perTurn !== 'boolean') p.push(`${w}: perTurn must be true/false`);
          break;
        case 'eliminate_nation':
          if (!nationById.has(g.nationId) || g.nationId === n.id) p.push(`${w}: nationId must name another nation`);
          break;
        case 'own_pcs':
          if (!isInt(g.count) || g.count <= 0) p.push(`${w}: count must be a positive integer`);
          break;
        default:
          p.push(`${w}: unknown kind "${String(g?.kind)}" (hold_pcs|eliminate_nation|own_pcs)`);
      }
    });
  }

  // --- names (display names only; unknown keys are errors, missing names are warnings) ---
  const idSets: Record<string, Set<string>> = {
    nations: new Set(nationById.keys()),
    characters: new Set(charById.keys()),
    pcs: pcIds,
    armies: armyIds,
    artifacts: artifactIds,
    spells: spellIds,
  };
  const checkNames = (file: string, names: Loose, sections: string[], allowGame = false): void => {
    if (names === undefined) return;
    if (!isObj(names)) { p.push(`${file}: not an object`); return; }
    if (names.scenario !== undefined && typeof names.scenario !== 'string') p.push(`${file}: "scenario" must be a string`);
    for (const [section, entries] of Object.entries(names)) {
      if (section === 'scenario') continue;
      if (section === 'troops') {
        if (!isObj(entries)) { p.push(`${file}: "troops" must be {nationId: {troopType: name}}`); continue; }
        for (const [nid, t] of Object.entries(entries)) {
          if (!idSets.nations?.has(nid)) p.push(`${file} troops: "${nid}" does not match any nation id`);
          if (!isObj(t)) { p.push(`${file} troops["${nid}"]: must be {troopType: name}`); continue; }
          for (const [tt, nm] of Object.entries(t)) {
            if (!(TROOP_TYPES as readonly string[]).includes(tt)) p.push(`${file} troops["${nid}"]: unknown troop type "${tt}"`);
            if (typeof nm !== 'string') p.push(`${file} troops["${nid}"].${tt}: name must be a string`);
          }
        }
        continue;
      }
      if (section === 'game') {
        if (!allowGame) p.push(`${file}: "game" is only allowed in data/names.json`);
        else if (!isObj(entries) || (entries.title !== undefined && typeof entries.title !== 'string')) p.push(`${file}: "game" must be {"title": string}`);
        continue;
      }
      if (section !== 'hexes' && !sections.includes(section)) { p.push(`${file}: unknown section "${section}"`); continue; }
      if (!isObj(entries)) { p.push(`${file}: "${section}" must be an object {id: name}`); continue; }
      for (const [id, name] of Object.entries(entries)) {
        if (typeof name !== 'string') p.push(`${file} ${section}["${id}"]: name must be a string`);
        if (section === 'hexes') {
          const bh = badHex(id);
          if (bh) p.push(`${file} hexes: ${bh}`);
        } else if (!idSets[section]?.has(id)) p.push(`${file} ${section}: "${id}" does not match any ${section.replace(/s$/, '')} id`);
      }
    }
  };
  checkNames('data/names.json', (catalogs as Loose)?.names, ['artifacts', 'spells'], true);
  checkNames(`names.json(${sid})`, b.names, Object.keys(idSets));

  return p;
}

/**
 * Entities without a display name in either names file (they will show their id).
 * Not an error: the owner fills names in later.
 */
export function missingNameWarnings(bundle: ScenarioBundle, sharedCatalogs: Catalogs): string[] {
  const catalogs = scenarioCatalogs(bundle, sharedCatalogs);
  const n = mergedNames(bundle, catalogs);
  const w: string[] = [];
  const sid = bundle.scenario.id;
  const check = (section: keyof Omit<NamesFile, 'scenario' | 'hexes' | 'game' | 'troops'>, ids: string[]): void => {
    for (const id of ids) if (!n[section]?.[id]) w.push(`names.json(${sid}): no ${section} name for "${id}" (showing the id)`);
  };
  if (!n.scenario) w.push(`names.json(${sid}): no scenario title`);
  check('nations', bundle.scenario.nations.map((x) => x.id));
  check('characters', bundle.characters.characters.map((x) => x.id));
  check('pcs', bundle.map.pcs.map((x) => x.id));
  check('armies', bundle.armies.armies.filter((x) => !n.troops?.[x.nationId]).map((x) => x.id));
  check('artifacts', catalogs.artifacts.artifacts.map((x) => x.id));
  check('spells', catalogs.spells.spells.map((x) => x.id));
  return w;
}

/** Shared names overlaid by the scenario's names (scenario entries win). */
export function mergedNames(bundle: ScenarioBundle, catalogs: Catalogs): NamesFile {
  const s = bundle.names ?? {};
  const c = catalogs.names ?? {};
  const merged: NamesFile = {
    nations: { ...c.nations, ...s.nations },
    characters: { ...c.characters, ...s.characters },
    pcs: { ...c.pcs, ...s.pcs },
    armies: { ...c.armies, ...s.armies },
    artifacts: { ...c.artifacts, ...s.artifacts },
    spells: { ...c.spells, ...Object.fromEntries((bundle.magic?.reference ?? []).map((r) => [r.id, r.name])), ...s.spells },
    hexes: { ...c.hexes, ...s.hexes },
    troops: { ...c.troops, ...s.troops },
  };
  const title = s.scenario ?? c.scenario;
  if (title !== undefined) merged.scenario = title;
  return merged;
}

// ---------------------------------------------------------------------------
// Building the GameState
// ---------------------------------------------------------------------------

function defaultRelation(a: Alliance, b: Alliance, rules: RulesConfig): Relation {
  const r = rules.setup.relations;
  if (a === 'neutral' && b === 'neutral') return r.neutralToNeutral;
  if (a === 'neutral' || b === 'neutral') return r.withNeutral;
  return a === b ? r.sameAlliance : r.opposingAlliance;
}

/** Expand map.json into the Hex records used by GameState. Assumes valid data. */
export function buildHexes(bundle: ScenarioBundle): Record<HexId, Hex> {
  const map = bundle.map;
  const legend = map.legend ?? DEFAULT_TERRAIN_LEGEND;
  const hexes: Record<HexId, Hex> = {};
  for (let row = 0; row < map.height; row++) {
    const line = map.terrain[row] as string;
    for (let col = 0; col < map.width; col++) {
      const id = hexId(col, row);
      hexes[id] = { id, col, row, terrain: legend[line[col] as string] as Terrain, edges: {}, flags: [] };
    }
  }
  const addEdge = (hex: Hex | undefined, edge: HexEdge, features: EdgeFeature[]): void => {
    if (!hex) return;
    const list = hex.edges[edge] ?? [];
    for (const f of features) if (!list.includes(f)) list.push(f);
    hex.edges[edge] = list;
  };
  for (const e of map.edges) {
    const h = hexes[e.hex];
    if (!h) continue;
    addEdge(h, e.edge, e.features);
    const nb = neighborOffset(h, e.edge);
    addEdge(hexes[hexId(nb.col, nb.row)], oppositeEdge(e.edge), e.features);
  }
  for (const f of map.flags ?? []) {
    const h = hexes[f.hex];
    if (h) for (const fl of f.flags) if (!h.flags.includes(fl)) h.flags.push(fl);
  }
  for (const [id, label] of Object.entries(bundle.names?.hexes ?? {})) {
    const h = hexes[id];
    if (h && label) h.label = label;
  }
  for (const pc of map.pcs) {
    const h = hexes[pc.hex];
    if (h) h.pcId = pc.id;
  }
  return hexes;
}

/**
 * Validate and build a fresh GameState. Throws ScenarioDataError listing all
 * problems if the data is invalid or the player nation is not playable.
 */
export function buildGameState(
  bundle: ScenarioBundle,
  sharedCatalogs: Catalogs,
  rules: RulesConfig,
  playerNationId: NationId,
  seed: number,
): GameState {
  const scen = bundle.scenario;
  const problems = validateScenarioBundle(bundle, sharedCatalogs, rules);
  const catalogs = scenarioCatalogs(bundle, sharedCatalogs);
  const player = Array.isArray(scen?.nations) ? scen.nations.find((n) => n.id === playerNationId) : undefined;
  if (!player) problems.push(`player nation "${playerNationId}" is not a nation of scenario "${String(scen?.id)}"`);
  else if (!player.playable) problems.push(`nation "${playerNationId}" is not playable in scenario "${scen.id}"`);
  if (problems.length > 0) throw new ScenarioDataError(`Scenario "${String(scen?.id)}" data is invalid`, problems);

  const setup = rules.setup;
  const hexes = buildHexes(bundle);
  const names = mergedNames(bundle, catalogs);
  const nameOf = (section: keyof Omit<NamesFile, 'scenario' | 'game' | 'troops'>, id: string): string => names[section]?.[id] || id;

  const pcs: Record<string, PopulationCenter> = {};
  for (const d of bundle.map.pcs) {
    const pc: PopulationCenter = {
      id: d.id,
      name: nameOf('pcs', d.id),
      hex: d.hex,
      nationId: d.nationId,
      size: d.size,
      fortification: d.fortification,
      loyalty: d.loyalty ?? setup.pcLoyalty,
      docks: d.docks ?? 'none',
      hidden: d.hidden ?? false,
      capital: d.capital ?? false,
    };
    if (d.production) pc.production = { ...d.production };
    pcs[d.id] = pc;
  }

  const nations: Record<string, Nation> = {};
  for (const d of scen.nations) {
    const relations: Record<NationId, Relation> = {};
    for (const o of scen.nations) {
      if (o.id !== d.id) relations[o.id] = d.relations?.[o.id] ?? defaultRelation(d.alliance, o.alliance, rules);
    }
    const n: Nation = {
      id: d.id,
      name: nameOf('nations', d.id),
      short: d.short,
      color: d.color,
      alliance: d.alliance,
      isPlayer: d.id === playerNationId,
      gold: d.gold,
      resources: { ...d.resources },
      taxRate: d.taxRate ?? rules.production.defaultTaxRate,
      relations,
      victoryPoints: setup.victoryPoints,
      eliminated: false,
    };
    if (d.committedAlliance) n.committedAlliance = d.committedAlliance;
    if (d.ai) n.ai = { ...d.ai };
    if (d.goals?.length) n.goals = JSON.parse(JSON.stringify(d.goals)) as NonNullable<Nation['goals']>;
    if (d.mapRange) n.mapRange = JSON.parse(JSON.stringify(d.mapRange)) as NonNullable<Nation['mapRange']>;
    const troopNames = names.troops?.[d.id];
    if (troopNames && Object.keys(troopNames).length) n.troopNames = { ...troopNames };
    nations[d.id] = n;
  }

  const characters: Record<string, Character> = {};
  for (const d of bundle.characters.characters) {
    const ch: Character = {
      id: d.id,
      name: nameOf('characters', d.id),
      nationId: d.nationId,
      hex: d.hex,
      ranks: { ...d.ranks },
      health: d.health ?? setup.characterHealth,
      stealth: d.stealth ?? setup.characterStealth,
      challenge: d.challenge ?? setup.characterChallenge,
      artifacts: [...(d.artifacts ?? [])],
      spells: [...(d.spells ?? [])],
      status: d.status ?? 'active',
      champion: d.champion ?? false,
      createdTurn: scen.startTurn,
    };
    if (d.captorNationId) ch.captorNationId = d.captorNationId;
    characters[d.id] = ch;
  }

  const armies: Record<string, Army> = {};
  for (const d of bundle.armies.armies) {
    const troops: Army['troops'] = {};
    for (const [t, st] of Object.entries(d.troops)) troops[t as keyof Army['troops']] = { ...st };
    const a: Army = {
      id: d.id,
      name: nameOf('armies', d.id),
      nationId: d.nationId,
      commanderId: d.commanderId,
      hex: d.hex,
      troops,
      morale: d.morale ?? setup.armyMorale,
      food: d.food ?? setup.armyFood,
    };
    if (d.navy) a.navy = { ...d.navy };
    // rations for the first turns, sized to the starting troops
    if (d.food === undefined) a.food = Math.max(a.food, Math.min(armyFoodNeed(a, rules) * setup.armyFoodTurns, armyFoodCapacity(a, rules)));
    armies[d.id] = a;
    const cmd = characters[d.commanderId];
    if (cmd) cmd.armyId = d.id;
  }

  const spells: Record<string, Spell> = {};
  for (const s of catalogs.spells.spells) {
    spells[s.id] = {
      id: s.id,
      name: nameOf('spells', s.id),
      school: s.school,
      requiredRank: { ...s.requiredRank },
      cost: { gold: s.cost?.gold ?? 0, health: s.cost?.health ?? 0 },
      successBase: s.successBase ?? setup.spellSuccessBase,
      learnable: s.learnable ?? true,
      effects: JSON.parse(JSON.stringify(s.effects)) as Spell['effects'],
    };
    if (s.category) spells[s.id]!.category = s.category;
    if (s.list) spells[s.id]!.list = s.list;
    if (s.difficulty) spells[s.id]!.difficulty = s.difficulty;
    if (s.number !== undefined) spells[s.id]!.number = s.number;
    if (s.lost) spells[s.id]!.lost = true;
    if (s.alignment) spells[s.id]!.alignment = s.alignment;
  }
  applySpellReference(spells, bundle.magic?.reference ?? []);
  // Mages without a listed spell book start with random easy spells (one per rank step, distinct categories).
  const spellRng = createRng(seedFrom(seed ^ 0x5bd1e995));
  for (const c of Object.values(characters)) {
    if (c.ranks.mage > 0 && c.spells.length === 0) c.spells = pickStartingSpells(spells, c.ranks.mage, spellRng, rules, {
      side: nations[c.nationId]?.alliance,
      lostSpells: scenarioAbilities(scen.id, c.nationId).flatMap((a) => (a.kind === 'lostSpell' ? [a.spell] : [])),
    });
  }
  const artifacts: Record<string, Artifact> = {};
  for (const a of catalogs.artifacts.artifacts) {
    const art: Artifact = {
      id: a.id,
      name: nameOf('artifacts', a.id),
      alignment: a.alignment,
      effects: normalizeArtifactEffects(a, spells),
      location: { kind: 'unknown' },
    };
    if (a.usableBy) art.usableBy = [...a.usableBy];
    if (a.requiredRank) art.requiredRank = { ...a.requiredRank };
    if (typeof a.locatePercentPerMageRank === 'number') art.locatePercentPerMageRank = a.locatePercentPerMageRank;
    artifacts[a.id] = art;
  }
  for (const [aid, hex] of Object.entries(scen.artifactPlacements ?? {})) {
    const art = artifacts[aid];
    if (art) art.location = { kind: 'hex', hex };
  }
  // Starting artifacts go to a character of the nation who can use them when their bearer cannot:
  // a skill bonus needs that skill above 0, spell lists need a mage, and only one weapon is used at a time.
  type Eff = Artifact['effects'][number];
  const weapon = (aid: string): number => Math.max(0, ...(artifacts[aid]?.effects ?? []).map((e) => (e.type === 'combatBonus' ? e.amount : 0)));
  const usesEffect = (t: Character, e: Eff, aid: string, held: readonly string[]): boolean => {
    if (e.type === 'rankBonus') return t.ranks[e.rank] > 0;
    if (e.type === 'spellAccess' || e.type === 'grantSpell') return t.ranks.mage > 0;
    if (e.type === 'combatBonus') return !held.some((x) => x !== aid && weapon(x) >= e.amount);
    return true;
  };
  const idle = (t: Character, aid: string, held: readonly string[]): boolean => {
    const effects = artifacts[aid]?.effects ?? [];
    return effects.length > 0 && !effects.some((e) => usesEffect(t, e, aid, held));
  };
  const chars = Object.values(characters).sort((x, y) => (x.id < y.id ? -1 : 1));
  // repeat: a handed-over weapon can make the receiver's old one the spare
  for (let pass = 0, moved = true; moved && pass < 6; pass++) {
  moved = false;
  for (const c of chars) {
    // weakest first, so a bearer of two weapons keeps the stronger one
    for (const aid of [...c.artifacts].sort((x, y) => weapon(x) - weapon(y))) {
      if (!idle(c, aid, c.artifacts)) continue;
      const fit = (t: Character): number => (artifacts[aid]!.effects).reduce((n, e) =>
        n + (usesEffect(t, e, aid, [...t.artifacts, aid]) ? (e.type === 'rankBonus' ? t.ranks[e.rank] : e.type === 'combatBonus' ? t.ranks.command + 1 : t.ranks.mage) : 0), 0);
      const to = chars.filter((t) => t.id !== c.id && t.nationId === c.nationId && t.artifacts.length < rules.magic.maxArtifactsPerCharacter && !idle(t, aid, [...t.artifacts, aid]))
        .sort((x, y) => Number(y.hex === c.hex) - Number(x.hex === c.hex) || fit(y) - fit(x) || (x.id < y.id ? -1 : 1))[0];
      if (!to) continue;
      c.artifacts = c.artifacts.filter((x) => x !== aid);
      to.artifacts.push(aid);
      moved = true;
    }
  }
  }
  for (const c of Object.values(characters)) {
    for (const aid of c.artifacts) {
      const art = artifacts[aid];
      if (art) art.location = { kind: 'character', characterId: c.id };
    }
  }

  const intel: GameState['intel'] = {};
  for (const id of Object.keys(nations)) intel[id] = {};

  const rngState = seedFrom(seed);
  const state: GameState = {
    version: SAVE_VERSION,
    scenarioId: scen.id,
    scenario: {
      id: scen.id,
      name: names.scenario || scen.id,
      description: scen.description,
      startTurn: scen.startTurn,
      width: bundle.map.width,
      height: bundle.map.height,
      victory: JSON.parse(JSON.stringify(scen.victory)) as GameState['scenario']['victory'],
    },
    turn: scen.startTurn,
    seed: rngState,
    rngState,
    hexes,
    pcs,
    nations,
    characters,
    armies,
    artifacts,
    spells,
    playerNationId,
    pendingOrders: [],
    intel,
    history: [],
    nextId: 1,
    market: initialMarket(rules),
  };
  ensurePcStores(state, rules);
  placeStartingArtifacts(state, createRng(seedFrom(seed ^ 0x1b873593)), rules);
  ensureSpellRanks(state, createRng(seedFrom(seed ^ 0x27d4eb2f)), rules);
  refreshArmyNames(state);
  assignAbilities(state);
  assignLeaders(state);
  assignKnownSites(state, rules);
  recordMapOwners(state);
  recordHomes(state);
  assignIndividualConditions(state, createRng(seedFrom(seed ^ 0x2c1b3c6d)), rules);
  refreshVictoryPoints(state, rules);
  return state;
}

/** Fill missing spell category/list/difficulty from a scenario's spell reference table. */
export function applySpellReference(spells: Record<string, Spell>, reference: readonly SpellReference[]): void {
  for (const ref of reference) {
    const s = spells[ref.id];
    if (!s) continue;
    const category = SPELL_ORDER_CATEGORY[ref.order];
    if (!s.category && category) s.category = category;
    if (!s.list && ref.list) s.list = ref.list;
    const difficulty = DIFFICULTY_CODES[ref.difficulty];
    if (!s.difficulty && difficulty) s.difficulty = difficulty;
  }
}

/** Spell reference order number -> casting category. */
const SPELL_ORDER_CATEGORY: Record<string, SpellCategory> = { '120': 'healing', '225': 'combat', '330': 'conjuring', '825': 'movement', '940': 'lore' };
const DIFFICULTY_CODES: Record<string, SpellDifficulty> = { E: 'easy', A: 'average', H: 'hard' };
