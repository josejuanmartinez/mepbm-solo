/**
 * Intel snapshots (fog-of-war memory): what a nation learned about a hex by
 * scouting or magic. Stored in GameState.intel[nationId][hexId]; the map renders
 * them as faded last-known information (see ui/map/renderer.ts knownPcAt).
 */
import { rememberCharacter, settlementSightings } from './detection';
import { pcProduction } from './economy';
import { hexesInRange, hexId, inBounds, parseHexId } from './hex';
import type { EngineModule, TurnContext } from './orders/registry';
import { mapOwnerName, armyTroopCount, pcAt, visibleHexes, type HexSet } from './state';
import { nationSide } from './odds';
import type { Army, Character, GameState, HexId, IntelSnapshot, NationId, RulesConfig } from './types';

export interface SnapshotOptions {
  /** Include hidden PCs and hidden characters. */
  includeHidden: boolean;
  /** Include PC loyalty/docks/capital details. */
  details: boolean;
  production?: boolean;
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
    if (opts.source !== 'sight' && (opts.production || opts.details)) {
      snap.pc.output = { turn: state.turn, resources: pcProduction(state, pc, 0, rules).resources };
    }
    if (opts.source !== 'sight' && opts.details) {
      snap.pc.surveyedTurn = state.turn;
      snap.pc.loyalty = pc.loyalty;
      snap.pc.capital = pc.capital;
      snap.pc.docks = pc.docks;
    }
  }
  const armies = Object.values(state.armies)
    .filter((a) => a.hex === hex)
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((a) => {
      const entry: { id: string; nationId: NationId; approxTroops?: number } = { id: a.id, nationId: a.nationId };
      // Passive sight does not tell the size of another alignment's army.
      if (a.nationId === viewer) entry.approxTroops = armyTroopCount(a);
      else if (opts.source !== 'sight' || sameSide(state, viewer, a.nationId)) entry.approxTroops = approxTroops(armyTroopCount(a), rules);
      return entry;
    });
  if (armies.length > 0) snap.armies = armies;
  // Terrain, area and PC surveys cannot bypass the character scouting contest.
  if (opts.source === 'scout') return snap;
  const chars = Object.values(state.characters)
    // Sighting an army does not reveal who leads it: foreign characters (commanders too) must be scouted.
    .filter(c => opts.source !== 'sight' || c.nationId === viewer || sameSide(state, viewer, c.nationId))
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
  for (const a of snap.armies ?? []) {
    if (a.nationId !== nationId && a.approxTroops !== undefined) ((state.armySizes ??= {})[nationId] ??= {})[a.id] = { troops: a.approxTroops, turn: snap.turn };
  }
  if (snap.source === 'magic') {
    for (const c of snap.characters ?? []) {
      if (c.nationId !== nationId) rememberCharacter(state, nationId, { ...c, hex: snap.hex }, 'magic');
    }
  }
  const old = map[snap.hex];
  if (!snap.pc && old?.pc && pcAt(state, snap.hex)?.id === old.pc.id) snap.pc = old.pc;
  // Each observation has its own date. Passive sight can update ownership,
  // but must never copy current private figures into a prior survey.
  else if (snap.pc && old?.pc?.id === snap.pc.id && old.pc.nationId === snap.pc.nationId) {
    if (!snap.pc.output && old.pc.output) snap.pc.output = old.pc.output;
    if (!snap.pc.surveyedTurn && old.pc.surveyedTurn) {
      const { surveyedTurn, loyalty, docks, capital } = old.pc;
      Object.assign(snap.pc, { surveyedTurn, loyalty, docks, capital });
    }
  }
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

/**
 * Record what a nation currently sees as 'sight' snapshots: every visible hex with
 * a foreign or independent PC, or a foreign army. A
 * visible hex whose older snapshot shows things that are gone is refreshed (or the
 * entry dropped when nothing foreign is left). Snapshots made this turn by scouting
 * or magic are kept (they hold more detail). Returns the number of hexes recorded.
 */
export function recordSightings(state: GameState, nationId: NationId, rules: RulesConfig, visible: HexSet = visibleHexes(state, nationId, rules)): number {
  const map = (state.intel[nationId] ??= {});
  const foreign = new Set<HexId>();
  for (const pc of Object.values(state.pcs)) if (pc.nationId !== nationId && !pc.hidden && visible[pc.hex]) foreign.add(pc.hex);
  for (const a of Object.values(state.armies)) if (a.nationId !== nationId && visible[a.hex]) foreign.add(a.hex);

  let n = 0;
  const opts: SnapshotOptions = { includeHidden: false, details: false, source: 'sight' };
  for (const hex of [...foreign].sort()) {
    const old = map[hex];
    if (old && old.turn === state.turn && old.source !== 'sight') continue;
    recordIntel(state, nationId, snapshotHex(state, hex, nationId, rules, opts));
    n++;
  }
  // stale entries in visible hexes where nothing foreign is left
  for (const hex of Object.keys(map)) {
    if (!visible[hex] || foreign.has(hex)) continue;
    const old = map[hex]!;
    if (old.turn === state.turn && old.source !== 'sight') continue;
    const fresh = snapshotHex(state, hex, nationId, rules, opts);
    recordIntel(state, nationId, fresh);
    const kept = map[hex]!;
    const foreignPc = kept.pc && kept.pc.nationId !== nationId;
    if (!foreignPc && !(kept.armies ?? []).some((a) => a.nationId !== nationId) && !(kept.characters ?? []).some((c) => c.nationId !== nationId)) delete map[hex];
  }
  return n;
}

/**
 * Handler "intel.sight" (ranks, after, 90): end-of-turn sightings for the player's
 * nation, and for every surviving nation when rules.ai.omniscient is false (bots
 * then plan from them).
 */
export function recordTurnSightings(ctx: TurnContext): void {
  settlementSightings(ctx);
  const { state, rules } = ctx;
  for (const id of Object.keys(state.nations).sort()) {
    const n = state.nations[id]!;
    if (n.eliminated) continue;
    if (id !== state.playerNationId && rules.ai.omniscient) continue;
    recordSightings(state, id, rules);
  }
}

export const intelModule: EngineModule = {
  id: 'intel',
  phaseHandlers: [{ id: 'intel.sight', phase: 'ranks', stage: 'after', priority: 90, run: recordTurnSightings }],
};

/**
 * Map knowledge at setup (rules.ai.scouting.knownSites): nations of the listed
 * alliances know the hexes of foreign capitals and PCs of the listed sizes, hidden
 * ones included. Only the location is known; the PC's state comes from looking.
 */
export function assignKnownSites(state: GameState, rules: RulesConfig): void {
  const k = rules.ai.scouting.knownSites;
  for (const id of Object.keys(state.nations).sort()) {
    const n = state.nations[id]!;
    if (!k.alliances.includes(n.alliance)) continue;
    n.knownSites = Object.values(state.pcs)
      .filter((pc) => pc.nationId !== id && ((k.capitals && pc.capital) || k.sizes.includes(pc.size)))
      .map((pc) => pc.hex)
      .sort();
  }
}

function sameSide(state: GameState, a: NationId, b: NationId): boolean {
  const sa = nationSide(state, a);
  return sa !== null && sa === nationSide(state, b);
}

/** A nation learns an army's size (battle, scouting): kept as an approximate count with the turn. */
/**
 * The commander of an army as `viewer` knows it: own and same-side armies always; others only if
 * our intel of that hex (a scouting report) names the commander there, or it stands at a population centre of ours or of an ally.
 */
export function knownCommander(state: GameState, viewer: NationId, army: Army): Character | undefined {
  const c = state.characters[army.commanderId];
  if (!c) return undefined;
  if (army.nationId === viewer || sameSide(state, viewer, army.nationId)) return c;
  const host = pcAt(state, army.hex)?.nationId;
  if (host && (host === viewer || sameSide(state, viewer, host))) return c;
  const snap = state.intel[viewer]?.[army.hex];
  return snap?.characters?.some((x) => x.id === c.id) ? c : undefined;
}

export function noteArmySize(state: GameState, viewer: NationId, army: Army, rules: RulesConfig): void {
  if (army.nationId === viewer) return;
  ((state.armySizes ??= {})[viewer] ??= {})[army.id] = { troops: approxTroops(armyTroopCount(army), rules), turn: state.turn };
}

/**
 * What `viewer` knows of an army's size: exact for its own, approximate and current for
 * its own alignment, else the last learned size (with its turn) or null = unknown.
 */
export function knownArmySize(state: GameState, viewer: NationId, army: Army, rules: RulesConfig): { troops: number; turn: number; exact: boolean } | null {
  if (army.nationId === viewer) return { troops: armyTroopCount(army), turn: state.turn, exact: true };
  if (sameSide(state, viewer, army.nationId)) return { troops: approxTroops(armyTroopCount(army), rules), turn: state.turn, exact: false };
  const k = state.armySizes?.[viewer]?.[army.id];
  return k ? { ...k, exact: false } : null;
}

/** Short text summary of a snapshot for reports. */
export function describeSnapshot(state: GameState, snap: IntelSnapshot): string {
  const parts: string[] = [];
  if (snap.pc) {
    const owner = mapOwnerName(state, snap.pc);
    const extra = snap.pc.surveyedTurn ? `, loyalty ${snap.pc.loyalty} on turn ${snap.pc.surveyedTurn}` : '';
    if (snap.pc.output) parts.push('Production on turn ' + snap.pc.output.turn + ' (' +
      Object.entries(snap.pc.output.resources).map(([k,v]) => k + ' ' + v).join(', ') + ')');
    // Words, not data keys: "major town", and no "none" when there is no fortification.
    const size = snap.pc.size.replace(/_/g, ' ');
    const fort = snap.pc.fortification && snap.pc.fortification !== 'none' ? `, ${snap.pc.fortification}` : '';
    parts.push(`${snap.pc.name} (${size}${fort}, ${owner}${extra}${snap.pc.hidden ? ', hidden' : ''})`);
  }
  for (const a of snap.armies ?? []) parts.push(`army of ${state.nations[a.nationId]?.name ?? a.nationId} (~${a.approxTroops} troops)`);
  const chars = snap.characters ?? [];
  if (chars.length > 0) parts.push(`characters: ${chars.map((c) => `${c.name} (${state.nations[c.nationId]?.name ?? c.nationId}${c.hidden ? ', hidden' : ''})`).join(', ')}`);
  return parts.length > 0 ? parts.join('; ') : 'nothing of note';
}
