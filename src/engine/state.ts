/**
 * GameState helpers: lookups, per-hex indexes and visibility (fog of war).
 * Pure: no DOM. Sight ranges come from rules.visibility (data/rules.json).
 */
import { hexesInRange, hexId, inBounds, parseHexId } from './hex';
import { RULES } from './rules';
import type {
  Army,
  Character,
  GameState,
  HexId,
  NationId,
  PopulationCenter,
  RulesConfig,
} from './types';

/** Set of hex ids, JSON-safe. */
export type HexSet = Record<HexId, true>;

/** Characters that can act/see for their nation (not dead, not held captive). */
export function isCharacterFree(c: Character): boolean {
  return c.status === 'active' || c.status === 'hidden';
}

/** Index: hexId -> characters standing there (any status except dead). */
export function charactersByHex(state: GameState): Record<HexId, Character[]> {
  const out: Record<HexId, Character[]> = {};
  for (const c of Object.values(state.characters)) {
    if (c.status === 'dead') continue;
    (out[c.hex] ??= []).push(c);
  }
  return out;
}

/** Index: hexId -> armies there. */
export function armiesByHex(state: GameState): Record<HexId, Army[]> {
  const out: Record<HexId, Army[]> = {};
  for (const a of Object.values(state.armies)) (out[a.hex] ??= []).push(a);
  return out;
}

/** The PC in a hex, if any. */
export function pcAt(state: GameState, hex: HexId): PopulationCenter | undefined {
  const id = state.hexes[hex]?.pcId;
  return id ? state.pcs[id] : undefined;
}

/** A nation's capital PC (first flagged capital it owns), if any. */
export function capitalOf(state: GameState, nationId: NationId): PopulationCenter | undefined {
  return Object.values(state.pcs).find((p) => p.capital && p.nationId === nationId);
}

/** Display name of a nation (resolved from names.json at newGame), or a fallback for null owners. */
export function nationName(state: GameState, nationId: NationId | null): string {
  if (nationId === null) return 'Independent';
  return state.nations[nationId]?.name ?? nationId;
}

/** Sight sources of a nation: [hexId, range][] from own PCs, free characters and armies. */
export function sightSources(state: GameState, nationId: NationId, rules: RulesConfig = RULES): [HexId, number][] {
  const v = rules.visibility;
  const out: [HexId, number][] = [];
  for (const pc of Object.values(state.pcs)) {
    if (pc.nationId === nationId) out.push([pc.hex, v.pcSight[pc.size]]);
  }
  for (const c of Object.values(state.characters)) {
    if (c.nationId === nationId && isCharacterFree(c)) out.push([c.hex, v.characterSight]);
  }
  for (const a of Object.values(state.armies)) {
    if (a.nationId === nationId) out.push([a.hex, v.armySight]);
  }
  return out;
}

/**
 * Hexes currently visible to a nation: every in-bounds hex within sight range of
 * one of its PCs (range by size), free characters or armies.
 */
export function visibleHexes(state: GameState, nationId: NationId, rules: RulesConfig = RULES): HexSet {
  const { width, height } = state.scenario;
  const out: HexSet = {};
  for (const [hex, range] of sightSources(state, nationId, rules)) {
    for (const o of hexesInRange(parseHexId(hex), Math.max(0, range))) {
      if (inBounds(o, width, height)) out[hexId(o.col, o.row)] = true;
    }
  }
  return out;
}

/** Can `viewer` see this PC? Owners always; others if the hex is visible and the PC is not hidden. */
export function isPcVisible(pc: PopulationCenter, viewer: NationId, visible: HexSet): boolean {
  if (pc.nationId === viewer) return true;
  return !pc.hidden && visible[pc.hex] === true;
}

/** Can `viewer` see this character? Own always (unless dead); others only active ones in visible hexes. */
export function isCharacterVisible(c: Character, viewer: NationId, visible: HexSet): boolean {
  if (c.status === 'dead') return false;
  if (c.nationId === viewer) return true;
  return c.status === 'active' && visible[c.hex] === true;
}

/** Can `viewer` see this army? Own always; others if the hex is visible. */
export function isArmyVisible(a: Army, viewer: NationId, visible: HexSet): boolean {
  return a.nationId === viewer || visible[a.hex] === true;
}

/** Total troop count of an army. */
export function armyTroopCount(a: Army): number {
  let n = 0;
  for (const s of Object.values(a.troops)) n += s?.count ?? 0;
  return n;
}
