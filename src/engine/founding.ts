/**
 * Founding new population centres: how many a nation may still found, and what they are called.
 *
 * House rule: a nation may found `rules.emissary.camp.maxNew` settlements, plus one for every
 * settlement of its own that it has lost. A founded settlement that is lost frees its place;
 * one given away as a gift does not, and is no loss either (`changePcOwner(..., given)`).
 */
import type { GameState, NationId, RulesConfig } from './types';
import { RULES } from './rules';
import campNamesJson from '../../data/camp-names.json';

const CAMP_NAMES = campNamesJson as unknown as Record<string, Record<string, string[]>>;

export interface FoundingRoom {
  /** Settlements founded that still count against the limit. */
  founded: number;
  /** Starting settlements lost to others or destroyed. */
  lost: number;
  limit: number;
  left: number;
}

export function foundingRoom(state: GameState, nationId: NationId, rules: RulesConfig = RULES): FoundingRoom {
  const n = state.nations[nationId];
  const held = Object.values(state.pcs).filter((p) => p.nationId === nationId);
  const founded = held.filter((p) => p.foundedBy === nationId).length + (n?.campsGiven ?? 0);
  // A camp founded on the ruins of a lost home may carry the old id: it does not undo the loss.
  const homes = new Set(held.filter((p) => !p.foundedBy).map((p) => p.id));
  const lost = (n?.homePcs ?? []).filter((id) => !homes.has(id)).length;
  const limit = rules.emissary.camp.maxNew + lost;
  return { founded, lost, limit, left: Math.max(0, limit - founded) };
}

/** Remember every nation's starting settlements (new game, or an old save given its scenario's list). */
export function recordHomes(state: GameState, start: readonly { id: string; nationId?: NationId | null }[] = Object.values(state.pcs)): void {
  for (const n of Object.values(state.nations)) n.homePcs = start.filter((p) => p.nationId === n.id).map((p) => p.id);
}

const same = (a: string, b: string): boolean => a.toLocaleLowerCase('en') === b.toLocaleLowerCase('en');

export function campNameTaken(state: GameState, name: string): boolean {
  return Object.values(state.pcs).some((p) => same(p.name, name));
}

const namesOf = (state: GameState, nationId: NationId): string[] =>
  CAMP_NAMES[state.scenarioId]?.[nationId] ?? CAMP_NAMES.shared?.[nationId] ?? [];

/**
 * Names for new settlements that no settlement bears yet, `avoid` (names already ordered) left out. Never empty:
 * the nation's own, then those of nations of its alliance, then any, and only then numbered ones.
 */
export function campNames(state: GameState, nationId: NationId, avoid: readonly string[] = []): string[] {
  const free = (name: string): boolean => !campNameTaken(state, name) && !avoid.some((a) => same(a, name));
  const nations = Object.values(state.nations);
  const side = state.nations[nationId]?.alliance;
  const own = namesOf(state, nationId);
  const every = nations.flatMap((n) => namesOf(state, n.id));
  for (const pool of [own, nations.filter((n) => n.alliance === side).flatMap((n) => namesOf(state, n.id)), every]) {
    const names = pool.filter(free);
    if (names.length) return names;
  }
  // "DaleII", "DaleIII" (the rulebook allows letters only).
  for (let numeral = 'II'; ; numeral += 'I') {
    const names = (own.length ? own : every).map((name) => name + numeral).filter(free);
    if (names.length) return names;
  }
}
