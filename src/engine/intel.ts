/**
 * Intel snapshots (fog-of-war memory): what a nation learned about a hex by
 * scouting or magic. Stored in GameState.intel[nationId][hexId]; the map renders
 * them as faded last-known information (see ui/map/renderer.ts knownPcAt).
 */
import { hexesInRange, hexId, inBounds, parseHexId } from './hex';
import { armyTroopCount, pcAt } from './state';
import type { GameState, HexId, IntelSnapshot, NationId, RulesConfig } from './types';

export interface SnapshotOptions {
  /** Include hidden PCs and hidden characters. */
  includeHidden: boolean;
  /** Include PC loyalty/docks/capital details. */
  details: boolean;
  source: NonNullable<IntelSnapshot['source']>;
}

/** Round a troop count the way foreign army sizes are reported. */
export function approxTroops(n: number, rules: RulesConfig): number {
  const r = rules.visibility.armyEstimateRounding;
  return Math.max(r, Math.round(n / r) * r);
}

/** Build a snapshot of one hex as seen by `viewer` now. */
export function snapshotHex(state: GameState, hex: HexId, viewer: NationId, rules: RulesConfig, opts: SnapshotOptions): IntelSnapshot {
  const h = state.hexes[hex];
  const snap: IntelSnapshot = { turn: state.turn, hex, source: opts.source };
  if (h) snap.terrain = h.terrain;
  const pc = pcAt(state, hex);
  if (pc && (!pc.hidden || opts.includeHidden || pc.nationId === viewer)) {
    snap.pc = { id: pc.id, name: pc.name, nationId: pc.nationId, size: pc.size, fortification: pc.fortification };
    if (pc.hidden) snap.pc.hidden = true;
    if (opts.details) {
      snap.pc.loyalty = pc.loyalty;
      snap.pc.capital = pc.capital;
      snap.pc.docks = pc.docks;
    }
  }
  const armies = Object.values(state.armies)
    .filter((a) => a.hex === hex)
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((a) => ({ id: a.id, nationId: a.nationId, approxTroops: a.nationId === viewer ? armyTroopCount(a) : approxTroops(armyTroopCount(a), rules) }));
  if (armies.length > 0) snap.armies = armies;
  const chars = Object.values(state.characters)
    .filter((c) => c.hex === hex && (c.status === 'active' || (c.status === 'hidden' && (opts.includeHidden || c.nationId === viewer))))
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((c) => ({ id: c.id, nationId: c.nationId, name: c.name, ...(c.status === 'hidden' ? { hidden: true } : {}) }));
  if (chars.length > 0) snap.characters = chars;
  return snap;
}

/**
 * Store a snapshot for a nation (replaces the older one for that hex). A
 * previously learned hidden PC is kept when the new look could not see it and it
 * is still there.
 */
export function recordIntel(state: GameState, nationId: NationId, snap: IntelSnapshot): void {
  const map = (state.intel[nationId] ??= {});
  const old = map[snap.hex];
  if (!snap.pc && old?.pc && pcAt(state, snap.hex)?.id === old.pc.id) snap.pc = old.pc;
  // a coarser look in the same turn keeps details learned earlier that turn
  else if (snap.pc && old?.pc?.id === snap.pc.id && old.turn === snap.turn) snap.pc = { ...old.pc, ...snap.pc };
  map[snap.hex] = snap;
}

/** Snapshot and record every in-bounds hex within `range` of `center`. Returns the hex ids. */
export function recordArea(state: GameState, nationId: NationId, center: HexId, range: number, rules: RulesConfig, opts: SnapshotOptions): HexId[] {
  const { width, height } = state.scenario;
  const out: HexId[] = [];
  for (const o of hexesInRange(parseHexId(center), Math.max(0, range))) {
    if (!inBounds(o, width, height)) continue;
    const id = hexId(o.col, o.row);
    if (!state.hexes[id]) continue;
    recordIntel(state, nationId, snapshotHex(state, id, nationId, rules, opts));
    out.push(id);
  }
  return out;
}

/** Short text summary of a snapshot for reports. */
export function describeSnapshot(state: GameState, snap: IntelSnapshot): string {
  const parts: string[] = [];
  if (snap.pc) {
    const owner = snap.pc.nationId ? (state.nations[snap.pc.nationId]?.name ?? snap.pc.nationId) : 'Independent';
    const extra = snap.pc.loyalty !== undefined ? `, loyalty ${snap.pc.loyalty}` : '';
    parts.push(`${snap.pc.name} (${snap.pc.size}, ${snap.pc.fortification}, ${owner}${extra}${snap.pc.hidden ? ', hidden' : ''})`);
  }
  for (const a of snap.armies ?? []) parts.push(`army of ${state.nations[a.nationId]?.name ?? a.nationId} (~${a.approxTroops} troops)`);
  const chars = snap.characters ?? [];
  if (chars.length > 0) parts.push(`characters: ${chars.map((c) => `${c.name} (${state.nations[c.nationId]?.name ?? c.nationId}${c.hidden ? ', hidden' : ''})`).join(', ')}`);
  return parts.length > 0 ? parts.join('; ') : 'nothing of note';
}
