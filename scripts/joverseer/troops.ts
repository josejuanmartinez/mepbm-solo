/**
 * Troop names from a local Joverseer copy (metadata/info/troopTypeDescriptions.csv,
 * "Scenario;Nation;Troop Type;Description", slots 1-6). Licensed content: written
 * only into the git-ignored imported scenario's names.json ("troops").
 */
import { TROOP_TYPES, type NamesFile, type TroopType } from '../../src/engine/types';

/** Joverseer game type -> scenario code used in the CSV. */
const CSV_SCENARIO: Record<string, string> = { '1650': 'PBM', '2950': 'WTR', '1000': 'FAS', KS: 'KS' };
/** CSV slot 1..6 -> our troop types (same order). */
const SLOT_TYPES: readonly TroopType[] = TROOP_TYPES;

export function parseTroopNames(csv: string, gameType: string): NonNullable<NamesFile['troops']> {
  const code = CSV_SCENARIO[gameType];
  const out: NonNullable<NamesFile['troops']> = {};
  if (!code) return out;
  for (const line of csv.split(/\r?\n/)) {
    const [scen, nation, slot, desc] = line.split(';');
    if (scen !== code || !desc) continue;
    const no = Number(nation), k = Number(slot);
    const type = SLOT_TYPES[k - 1];
    if (!Number.isInteger(no) || !type) continue;
    const nid = `n${String(no).padStart(2, '0')}`;
    (out[nid] ??= {})[type] = desc.replace(/\bw\//g, 'with ').replace(/\s+/g, ' ').trim();
  }
  return out;
}

/** Add troop names for the bundle's nations; armies then take their names in-game (largest troop type). */
export function importTroopNames(names: NamesFile, csv: string, gameType: string, nationIds: readonly string[]): number {
  const all = parseTroopNames(csv, gameType);
  const troops = Object.fromEntries(nationIds.filter((id) => all[id]).map((id) => [id, all[id]!]));
  if (Object.keys(troops).length) names.troops = troops;
  return Object.keys(troops).length;
}
