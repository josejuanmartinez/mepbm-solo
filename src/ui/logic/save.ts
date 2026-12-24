/**
 * Save games (pure, no DOM): JSON serialisation with a versioned envelope,
 * parsing/validation of loaded files, and slot storage over a minimal
 * Storage-like interface (localStorage in the app, a Map in tests).
 *
 * Envelope: { format: "mepbm-save", saveVersion, savedAt, meta, state }.
 * `saveVersion` is the envelope version (SAVE_FILE_VERSION); `state.version`
 * is the GameState schema version (SAVE_VERSION in worldData.ts). Older
 * state versions would be migrated in `migrateState` (none exist yet).
 */
import { RULES } from '../../engine/rules';
import { SCENARIOS } from '../../engine/data';
import { SAVE_VERSION } from '../../engine/worldData';
import type { GameState } from '../../engine/types';
import { applySpellReference } from '../../engine/worldData';
import { recordHomes } from '../../engine/founding';
import { ensurePcStores } from '../../engine/stores';
import { assignIndividualConditions } from '../../engine/ivc';
import { assignAbilities } from '../../engine/abilities';
import { assignLeaders } from '../../engine/leaders';
import { assignKnownSites } from '../../engine/intel';
import { refreshArmyNames } from '../../engine/army';
import { pickStartingSpells } from '../../engine/effects';
import { createRng, seedFrom } from '../../engine/rng';
import { ensureSpellRanks, normalizeArtifactEffects } from '../../engine/arcana';
import { newGame } from '../../engine/data';

/**
 * Saves from before the rulebook spell lists and placed artifacts: take the spell catalog,
 * artifact powers and secreted artifact hiding places from a fresh world of the same seed.
 * Known spells that no longer exist are dropped (mages then get a fresh starting book).
 */
function migrateMagic(state: GameState): void {
  let fresh: GameState;
  try {
    fresh = newGame(state.scenarioId, state.playerNationId, state.seed ?? 0);
  } catch {
    return;
  }
  state.spells = fresh.spells;
  for (const c of Object.values(state.characters)) {
    c.spells = (c.spells ?? []).filter((s) => state.spells[s]);
    delete c.spellRanks;
    if (c.spells.length === 0 && c.ranks.mage > 0) c.spells = [...(fresh.characters[c.id]?.spells ?? [])];
  }
  for (const [id, a] of Object.entries(state.artifacts ?? {})) {
    const f = fresh.artifacts[id];
    if (!f) continue;
    a.effects = f.effects;
    if (a.location.kind === 'unknown' && f.hidden && f.location.kind === 'hex') {
      a.location = { ...f.location };
      a.hidden = true;
      if (f.guard) a.guard = f.guard;
    }
  }
}

export const SAVE_FORMAT = 'mepbm-save';
export const SAVE_FILE_VERSION = 1;
export const SAVE_KEY_PREFIX = 'mepbm.save.';
export const AUTOSAVE_SLOT = 'autosave';
export const MANUAL_SLOTS = ['slot1', 'slot2', 'slot3'] as const;

export interface SaveMeta {
  scenarioId: string;
  scenarioName: string;
  nationId: string;
  nationName: string;
  turn: number;
  /** Optional UI settings stored with the game (e.g. bot difficulty). */
  difficulty?: string;
}

export interface SaveFile {
  format: typeof SAVE_FORMAT;
  saveVersion: number;
  savedAt: string;
  meta: SaveMeta;
  state: GameState;
}

/** Minimal Storage subset (window.localStorage satisfies it). */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function saveMeta(state: GameState, difficulty?: string): SaveMeta {
  const m: SaveMeta = {
    scenarioId: state.scenarioId,
    scenarioName: state.scenario.name,
    nationId: state.playerNationId,
    nationName: state.nations[state.playerNationId]?.name ?? state.playerNationId,
    turn: state.turn,
  };
  if (difficulty) m.difficulty = difficulty;
  return m;
}

export function serializeSave(state: GameState, savedAt: Date = new Date(), difficulty?: string): string {
  const file: SaveFile = { format: SAVE_FORMAT, saveVersion: SAVE_FILE_VERSION, savedAt: savedAt.toISOString(), meta: saveMeta(state, difficulty), state };
  return JSON.stringify(file);
}

export class SaveError extends Error {}

/** Bring an older GameState up to SAVE_VERSION (throws if impossible). */
import { recordMapOwners } from '../../engine/state';
import { livery } from '../../engine/livery';
export function migrateState(state: GameState): GameState {
  if (typeof state.version !== 'number') throw new SaveError('save has no state version');
  if (state.version > SAVE_VERSION) throw new SaveError(`save is from a newer version of the game (state v${state.version}, this game reads v${SAVE_VERSION})`);
  // campaigns were once called "joverseer-1650" / "joverseer-2950"
  const legacy = /^joverseer-(1650|2950)$/.exec(state.scenarioId)?.[1];
  if (legacy) state.scenarioId = legacy;
  // Older imported worlds stored both kinds of water as sea. Only restore
  // shallow water on matching map cells, preserving land and all game progress.
  const map = SCENARIOS[state.scenarioId]?.map;
  if (/^(1650|2950)$/.test(state.scenarioId)) {
    for (const n of Object.values(state.nations)) n.color = livery(n);
    const survey = SCENARIOS[state.scenarioId]?.magic?.spells.find(s => s.id === 'js416');
    if (survey && state.spells && !state.spells.js416) state.spells.js416 = {
      ...structuredClone(survey), name: 'Reveal Production', cost: {gold:0,health:0},
      learnable:true, successBase: RULES.setup.spellSuccessBase,
    };
  }
  if (map && map.width === state.scenario.width && map.height === state.scenario.height) {
    for (const hex of Object.values(state.hexes)) {
      if (hex.terrain === 'sea' && map.terrain[hex.row]?.[hex.col] === '=') hex.terrain = 'coastalWaters';
    }
    for (const intel of Object.values(state.intel ?? {})) {
      for (const snap of Object.values(intel)) {
        if (snap.terrain === 'sea' && state.hexes[snap.hex]?.terrain === 'coastalWaters') snap.terrain = 'coastalWaters';
      }
    }
  }
  state.pendingOrders ??= [];
  state.pendingOrders = state.pendingOrders.filter(o => !['hide', 'reveal_character'].includes(o.code));
  for (const order of state.pendingOrders) {
    // Capture lost its mode: razing is the separate Destroy Population Center order.
    if (order.code === 'attack_pc' && 'mode' in order.params) {
      if (order.params.mode === 'raze') order.code = 'destroy_pc';
      delete order.params.mode;
    }
    if (order.code === 'move_character' && Array.isArray(order.params.path)) {
      const last = order.params.path.at(-1);
      if (typeof last === 'string') order.params.destination = last;
      delete order.params.path;
    }
    if (order.code === 'move_army' && order.params.forcedMarch === true) order.code = 'force_march';
    if (order.code === 'force_march') delete order.params.forcedMarch;
    if (['scout_hex', 'scout_character', 'scout_pc'].includes(order.code)) order.params = {};
  }
  for (const c of Object.values(state.characters)) {
    if (c.status === 'hidden') c.status = 'active';
  }
  // Later additions: turn-map areas, spell categories/lists, starting spell books, per-PC stores.
  const bundle = SCENARIOS[state.scenarioId];
  for (const d of bundle?.scenario.nations ?? []) {
    const n = state.nations[d.id];
    if (n && d.mapRange && !n.mapRange) n.mapRange = structuredClone(d.mapRange);
  }
  if (state.spells && Object.keys(state.spells).length && !Object.values(state.spells).some((s) => s.number !== undefined)) migrateMagic(state);
  if (state.spells) {
    applySpellReference(state.spells, bundle?.magic?.reference ?? []);
    const rng = createRng(seedFrom((state.seed ?? 0) ^ 0x5bd1e995));
    // Saves from before starting spell books: nobody knows any spell yet.
    const noBooks = !Object.values(state.characters).some((c) => (c.spells ?? []).length);
    if (noBooks) for (const c of Object.values(state.characters)) {
      if (c.ranks.mage > 0 && (c.spells ?? []).length === 0 && c.status !== 'dead') c.spells = pickStartingSpells(state.spells, c.ranks.mage, rng, RULES, { side: state.nations[c.nationId]?.alliance });
    }
  }
  // Artifact powers once dropped at import (open seas, hiding, victory).
  for (const a of Object.values(state.artifacts ?? {})) if (!a.effects.length) {
    const def = bundle?.artifacts?.artifacts.find((d) => d.id === a.id);
    if (def) a.effects = normalizeArtifactEffects(def, state.spells ?? {});
  }
  ensureSpellRanks(state, createRng(seedFrom((state.seed ?? 0) ^ 0x27d4eb2f)), RULES);
  ensurePcStores(state, RULES);
  assignAbilities(state);
  assignLeaders(state);
  if (!Object.values(state.nations).some((n) => n.knownSites)) assignKnownSites(state, RULES);
  const troopNames = SCENARIOS[state.scenarioId]?.names?.troops;
  if (troopNames) for (const n of Object.values(state.nations)) if (!n.troopNames && troopNames[n.id]) n.troopNames = { ...troopNames[n.id] };
  // Old saves spelled troop names "w/ lances"; now "with lances".
  for (const n of Object.values(state.nations)) {
    if (n.troopNames) n.troopNames = Object.fromEntries(Object.entries(n.troopNames).map(([t, v]) => [t, (v ?? '').replace(/\bw\//g, 'with ').replace(/\s+/g, ' ').trim()]));
  }
  refreshArmyNames(state);
  if (!Object.values(state.nations).some((n) => n.ivcs)) assignIndividualConditions(state, createRng(seedFrom(state.seed ^ 0x2c1b3c6d)), RULES);
  state.history ??= [];
  // Opening relations always leave one step of room (never start allied or hated).
  if (state.turn === state.scenario.startTurn) {
    for (const n of Object.values(state.nations)) {
      for (const [o, v] of Object.entries(n.relations)) if (v === 2 || v === -2) n.relations[o] = v > 0 ? 1 : -1;
    }
  }
  // Saves from before the founding limit: settlements that are not the scenario's were founded by whoever holds them.
  if (map && !Object.values(state.nations).some((n) => n.homePcs)) {
    recordHomes(state, map.pcs);
    const start = new Set(map.pcs.map((p) => p.id));
    for (const pc of Object.values(state.pcs)) if (!start.has(pc.id) && pc.nationId) pc.foundedBy ??= pc.nationId;
  }
  // Legacy saves lack a reliable transfer history after the opening turn.
  if (!state.mapOwners && state.turn === state.scenario.startTurn) recordMapOwners(state);
  // Saves from before hidden starting settlements were common knowledge: those still in their first hands.
  if (state.mapOwners) for (const p of map?.pcs ?? []) {
    const pc = state.pcs[p.id];
    if (p.hidden && pc && !(p.id in state.mapOwners) && pc.nationId === (p.nationId ?? null)) state.mapOwners[p.id] = pc.nationId;
  }
  return state;
}

const REQUIRED_STATE_KEYS = ['scenarioId', 'scenario', 'turn', 'hexes', 'pcs', 'nations', 'characters', 'armies', 'playerNationId'] as const;

/** Parse and validate a save file's text. Throws SaveError with a readable message. */
export function parseSave(text: string): SaveFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SaveError('not a valid JSON file');
  }
  if (!raw || typeof raw !== 'object') throw new SaveError('not a save file');
  const f = raw as Partial<SaveFile>;
  if (f.format !== SAVE_FORMAT) throw new SaveError('not a save file of this game');
  if (typeof f.saveVersion !== 'number' || f.saveVersion > SAVE_FILE_VERSION) throw new SaveError(`unsupported save file version ${String(f.saveVersion)}`);
  const s = f.state as Partial<GameState> | undefined;
  if (!s || typeof s !== 'object') throw new SaveError('save file has no game state');
  for (const k of REQUIRED_STATE_KEYS) if (s[k] === undefined) throw new SaveError(`save file is damaged (missing "${k}")`);
  if (!s.nations?.[s.playerNationId!]) throw new SaveError('save file is damaged (unknown player nation)');
  const state = migrateState(s as GameState);
  const meta = f.meta && typeof f.meta === 'object' ? f.meta : saveMeta(state);
  return { format: SAVE_FORMAT, saveVersion: SAVE_FILE_VERSION, savedAt: typeof f.savedAt === 'string' ? f.savedAt : '', meta, state };
}

export interface WriteResult {
  ok: boolean;
  error?: string;
  /** Turns of report history dropped to fit the storage quota. */
  trimmedHistory?: number;
}

export function isQuotaError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const x = e as { name?: string; code?: number };
  return x.name === 'QuotaExceededError' || x.name === 'NS_ERROR_DOM_QUOTA_REACHED' || x.code === 22 || x.code === 1014;
}

/**
 * Write a save into a slot. On a quota error it retries with older report
 * history dropped (keeping the newest `minHistory`, default 3), then gives up
 * with a readable error. Never throws.
 */
export function writeSlot(store: KeyValueStore, slot: string, state: GameState, opts: { now?: Date; difficulty?: string; minHistory?: number } = {}): WriteResult {
  const key = SAVE_KEY_PREFIX + slot;
  const attempt = (s: GameState): unknown => {
    try {
      store.setItem(key, serializeSave(s, opts.now, opts.difficulty));
      return null;
    } catch (e) {
      return e ?? new Error('write failed');
    }
  };
  let err = attempt(state);
  if (!err) return { ok: true };
  if (!isQuotaError(err)) return { ok: false, error: `could not save: ${err instanceof Error ? err.message : String(err)}` };
  const keep = opts.minHistory ?? 3;
  const sizes: number[] = [];
  for (let n = state.history.length; n > keep; ) {
    n = Math.max(keep, Math.floor(n / 2));
    sizes.push(n);
  }
  for (const n of sizes) {
    err = attempt({ ...state, history: n > 0 ? state.history.slice(-n) : [] });
    if (!err) return { ok: true, trimmedHistory: state.history.length - n };
    if (!isQuotaError(err)) break;
  }
  return { ok: false, error: 'browser storage is full — delete a save slot or export the game to a file' };
}

export interface SlotInfo {
  slot: string;
  meta?: SaveMeta;
  savedAt?: string;
  /** Present when the slot holds something unreadable. */
  error?: string;
}

/** Read a slot; null if empty. Throws SaveError if the content is unreadable. */
export function readSlot(store: KeyValueStore, slot: string): SaveFile | null {
  const text = store.getItem(SAVE_KEY_PREFIX + slot);
  if (text === null) return null;
  return parseSave(text);
}

/** Summary of the given slots (for load menus); reads only the envelope. */
export function listSlots(store: KeyValueStore, slots: readonly string[] = [AUTOSAVE_SLOT, ...MANUAL_SLOTS]): SlotInfo[] {
  return slots.map((slot) => {
    const text = store.getItem(SAVE_KEY_PREFIX + slot);
    if (text === null) return { slot };
    try {
      const raw = JSON.parse(text) as Partial<SaveFile>;
      if (raw.format !== SAVE_FORMAT || !raw.meta) return { slot, error: 'unreadable save' };
      return { slot, meta: raw.meta, savedAt: raw.savedAt ?? '' };
    } catch {
      return { slot, error: 'unreadable save' };
    }
  });
}

export function deleteSlot(store: KeyValueStore, slot: string): void {
  store.removeItem(SAVE_KEY_PREFIX + slot);
}

export function slotLabel(slot: string): string {
  if (slot === AUTOSAVE_SLOT) return 'Autosave';
  const m = /^slot(\d+)$/.exec(slot);
  return m ? `Slot ${m[1]}` : slot;
}

/** File name for an exported save, e.g. "mepbm-1650-n01-turn-3.json". */
export function exportFileName(state: GameState): string {
  const safe = (s: string): string => s.replace(/[^a-zA-Z0-9_-]+/g, '-');
  return `mepbm-${safe(state.scenarioId)}-${safe(state.playerNationId)}-turn-${state.turn}.json`;
}
