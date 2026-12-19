import { describe, expect, it } from 'vitest';
import { newGame } from '../helpers/fixtureData';
import { SAVE_VERSION } from '../../src/engine/worldData';
import {
  AUTOSAVE_SLOT,
  deleteSlot,
  exportFileName,
  listSlots,
  parseSave,
  readSlot,
  SAVE_FILE_VERSION,
  SAVE_FORMAT,
  SAVE_KEY_PREFIX,
  serializeSave,
  slotLabel,
  writeSlot,
  type KeyValueStore,
} from '../../src/ui/logic/save';

function memStore(limit = Number.POSITIVE_INFINITY): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      if (v.length > limit) {
        const e = new Error('quota');
        e.name = 'QuotaExceededError';
        throw e;
      }
      data.set(k, v);
    },
    removeItem: (k) => void data.delete(k),
  };
}

const game = () => newGame('scenario-a', 'n01', 7);

describe('save serialization', () => {
  it('migrates obsolete hiding, remote scouting and forced-march orders', () => {
    const s = game();
    s.characters.c0101!.status = 'hidden';
    s.pendingOrders = [
      { characterId: 'c0101', code: 'reveal_character', params: {} },
      { characterId: 'c0101', code: 'scout_hex', params: { hexId: '3,2' } },
      { characterId: 'c0102', code: 'move_army', params: { forcedMarch: true, path: ['3,4'] } },
    ];
    const loaded = parseSave(serializeSave(s)).state;
    expect(loaded.characters.c0101!.status).toBe('active');
    expect(loaded.pendingOrders).toEqual([
      { characterId: 'c0101', code: 'scout_hex', params: {} },
      { characterId: 'c0102', code: 'force_march', params: { path: ['3,4'] } },
    ]);
  });

  it('round-trips a game state with a versioned envelope', () => {
    const s = game();
    s.pendingOrders = [{ characterId: 'x', code: 'guard', params: {} }];
    const text = serializeSave(s, new Date('2026-01-02T03:04:05Z'), 'hard');
    const raw = JSON.parse(text);
    expect(raw.format).toBe(SAVE_FORMAT);
    expect(raw.saveVersion).toBe(SAVE_FILE_VERSION);
    expect(raw.meta).toMatchObject({ scenarioId: 'scenario-a', nationId: 'n01', turn: s.turn, difficulty: 'hard' });
    const f = parseSave(text);
    expect(f.state).toEqual(s);
    expect(f.savedAt).toBe('2026-01-02T03:04:05.000Z');
  });

  it('rejects junk, foreign files, newer versions and damaged states', () => {
    expect(() => parseSave('nope')).toThrow(/JSON/);
    expect(() => parseSave('{"a":1}')).toThrow(/not a save file/);
    const good = JSON.parse(serializeSave(game()));
    expect(() => parseSave(JSON.stringify({ ...good, saveVersion: SAVE_FILE_VERSION + 1 }))).toThrow(/version/);
    expect(() => parseSave(JSON.stringify({ ...good, state: { ...good.state, version: SAVE_VERSION + 1 } }))).toThrow(/newer/);
    const { hexes: _h, ...noHexes } = good.state;
    expect(() => parseSave(JSON.stringify({ ...good, state: noHexes }))).toThrow(/hexes/);
  });
});

describe('save slots', () => {
  it('writes, lists, reads and deletes slots', () => {
    const store = memStore();
    const s = game();
    expect(writeSlot(store, AUTOSAVE_SLOT, s).ok).toBe(true);
    const slots = listSlots(store, [AUTOSAVE_SLOT, 'slot1']);
    expect(slots[0]!.meta?.nationId).toBe('n01');
    expect(slots[1]).toEqual({ slot: 'slot1' });
    expect(readSlot(store, AUTOSAVE_SLOT)!.state.turn).toBe(s.turn);
    expect(readSlot(store, 'slot1')).toBeNull();
    store.setItem(SAVE_KEY_PREFIX + 'slot2', '{bad');
    expect(listSlots(store, ['slot2'])[0]!.error).toBeTruthy();
    deleteSlot(store, AUTOSAVE_SLOT);
    expect(readSlot(store, AUTOSAVE_SLOT)).toBeNull();
    expect(slotLabel('autosave')).toBe('Autosave');
    expect(slotLabel('slot2')).toBe('Slot 2');
    expect(exportFileName(s)).toBe(`mepbm-scenario-a-n01-turn-${s.turn}.json`);
  });

  it('drops old report history on quota errors, then reports failure', () => {
    const s = game();
    const bigEntry = { category: 'event' as const, phase: 'admin' as const, text: 'x'.repeat(20000) };
    s.history = Array.from({ length: 16 }, (_, i) => ({ turn: i + 1, nationId: 'n01', entries: [bigEntry] }));
    const base = serializeSave({ ...s, history: [] }).length;
    const store = memStore(base + 5 * 20100);
    const r = writeSlot(store, 'slot1', s);
    expect(r.ok).toBe(true);
    expect(r.trimmedHistory).toBeGreaterThan(0);
    const saved = readSlot(store, 'slot1')!;
    expect(saved.state.history.length).toBeLessThanOrEqual(4);
    expect(saved.state.history[saved.state.history.length - 1]!.turn).toBe(16);

    const tiny = memStore(10);
    const r2 = writeSlot(tiny, 'slot1', s);
    expect(r2.ok).toBe(false);
    expect(r2.error).toMatch(/full/);
  });
});
