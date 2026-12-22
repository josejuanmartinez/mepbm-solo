/** Save/load dialog, autosave, export/import of save files (DOM side of logic/save.ts). */
import type { GameState } from '../engine/types';
import { playableNations } from '../engine/data';
import { nationBadge } from './heraldry';
import { icon } from './icons';
import { confirmDialog, openModal, toast, type ModalHandle } from './modal';
import { h } from './panels/dom';
import {
  AUTOSAVE_SLOT,
  deleteSlot,
  exportFileName,
  listSlots,
  MANUAL_SLOTS,
  parseSave,
  readSlot,
  serializeSave,
  slotLabel,
  writeSlot,
  type KeyValueStore,
  type SaveFile,
  type SaveMeta,
  type SlotInfo,
} from './logic/save';

/** localStorage, or an in-memory fallback when it is unavailable (private mode, file://). */
export function getStore(): KeyValueStore {
  try {
    const s = window.localStorage;
    const probe = '__mepbm_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return memoryStore;
  }
}

const mem = new Map<string, string>();
const memoryStore: KeyValueStore = {
  getItem: (k) => mem.get(k) ?? null,
  setItem: (k, v) => void mem.set(k, v),
  removeItem: (k) => void mem.delete(k),
};

export function autosave(state: GameState, difficulty?: string): void {
  const r = writeSlot(getStore(), AUTOSAVE_SLOT, state, difficulty ? { difficulty } : {});
  if (!r.ok) toast(`Autosave failed: ${r.error}`, 'error', 6000);
  else if (r.trimmedHistory) toast(`Autosaved (dropped ${r.trimmedHistory} old reports to fit storage)`, 'info');
}

export function downloadSave(state: GameState, difficulty?: string): void {
  const blob = new Blob([serializeSave(state, new Date(), difficulty)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = h('a');
  a.href = url;
  a.download = exportFileName(state);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Ask the user for a save file; resolves null on cancel, shows an error toast on bad files. */
export function importSaveFile(): Promise<SaveFile | null> {
  return new Promise((resolve) => {
    const input = h('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      f.text().then(
        (text) => {
          try {
            resolve(parseSave(text));
          } catch (e) {
            toast(`Cannot load file: ${e instanceof Error ? e.message : String(e)}`, 'error', 6000);
            resolve(null);
          }
        },
        () => {
          toast('Cannot read file', 'error');
          resolve(null);
        },
      );
    });
    input.click();
  });
}

function formatTime(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString();
}

export function slotDescription(s: SlotInfo): string {
  if (s.error) return s.error;
  if (!s.meta) return 'empty';
  return `${s.meta.scenarioName} · ${s.meta.nationName} · turn ${s.meta.turn}`;
}

/** Saves of a scenario that no longer ships still get a (plain) badge. */
function badgeColor(meta: SaveMeta): string {
  try {
    return playableNations(meta.scenarioId).find((n) => n.id === meta.nationId)?.color ?? '#7a6640';
  } catch {
    return '#7a6640';
  }
}

export interface SaveMenuOptions {
  /** Current game (omit on the title screen: load only). */
  state?: GameState;
  difficulty?: string;
  onLoad(file: SaveFile): void;
}

/** The save/load dialog. */
export function openSaveMenu(o: SaveMenuOptions): ModalHandle {
  const list = h('div', 'slot-list');
  const store = getStore();
  let modal: ModalHandle | null = null;
  const load = (slot: string): void => {
    try {
      const f = readSlot(store, slot);
      if (!f) return;
      modal?.close();
      o.onLoad(f);
    } catch (e) {
      toast(`Cannot load: ${e instanceof Error ? e.message : String(e)}`, 'error', 6000);
    }
  };
  const render = (): void => {
    list.replaceChildren();
    for (const s of listSlots(store, [AUTOSAVE_SLOT, ...MANUAL_SLOTS])) {
      const row = h('div', `slot-row${s.meta ? '' : ' vacant'}`, s.meta ? nationBadge(badgeColor(s.meta), s.meta.nationId, s.meta.scenarioId) : icon(s.slot === AUTOSAVE_SLOT ? 'hourglass' : 'scroll'), h('div', 'slot-name', slotLabel(s.slot)), h('div', 'slot-desc', slotDescription(s), h('div', 'muted small', formatTime(s.savedAt))));
      const actions = h('div', 'slot-actions');
      if (o.state && s.slot !== AUTOSAVE_SLOT) {
        actions.append(
          btn('Save here', async () => {
            if (s.meta && !(await confirmDialog('Overwrite save?', `${slotLabel(s.slot)} holds ${slotDescription(s)}.`, 'Overwrite'))) return;
            const r = writeSlot(store, s.slot, o.state!, o.difficulty ? { difficulty: o.difficulty } : {});
            if (r.ok) toast(`Saved to ${slotLabel(s.slot)}${r.trimmedHistory ? ` (dropped ${r.trimmedHistory} old reports)` : ''}`, 'ok');
            else toast(r.error ?? 'Save failed', 'error', 6000);
            render();
          }),
        );
      }
      if (s.meta) actions.append(btn('Load', () => load(s.slot), true));
      if (s.meta || s.error) {
        actions.append(
          btn('Delete', async () => {
            if (!(await confirmDialog('Delete save?', `Delete ${slotLabel(s.slot)}?`, 'Delete'))) return;
            deleteSlot(store, s.slot);
            render();
          }),
        );
      }
      row.append(actions);
      list.append(row);
    }
  };
  render();
  const fileRow = h('div', 'slot-file-row');
  if (o.state) fileRow.append(btn('Export to file', () => downloadSave(o.state!, o.difficulty)));
  fileRow.append(
    btn('Import from file…', async () => {
      const f = await importSaveFile();
      if (f) {
        modal?.close();
        o.onLoad(f);
      }
    }),
  );
  modal = openModal(o.state ? 'Save / load game' : 'Load game', h('div', '', list, fileRow), [{ label: 'Close' }], { wide: true, glyph: 'chest' });
  return modal;
}

function btn(label: string, onClick: () => void, primary = false): HTMLButtonElement {
  const b = h('button', `btn small${primary ? ' primary' : ''}`, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}
