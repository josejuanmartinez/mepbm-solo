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
import { SAVE_VERSION } from '../../engine/worldData';
import type { GameState } from '../../engine/types';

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
export function migrateState(state: GameState): GameState {
  if (typeof state.version !== 'number') throw new SaveError('save has no state version');
  if (state.version > SAVE_VERSION) throw new SaveError(`save is from a newer version of the game (state v${state.version}, this game reads v${SAVE_VERSION})`);
  // No older versions exist yet; future migrations go here, step by step.
  state.pendingOrders ??= [];
  state.history ??= [];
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

/** File name for an exported save, e.g. "mepbm-scenario-a-n01-turn-3.json". */
export function exportFileName(state: GameState): string {
  const safe = (s: string): string => s.replace(/[^a-zA-Z0-9_-]+/g, '-');
  return `mepbm-${safe(state.scenarioId)}-${safe(state.playerNationId)}-turn-${state.turn}.json`;
}
