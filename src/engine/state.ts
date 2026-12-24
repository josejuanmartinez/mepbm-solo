/**
 * GameState helpers: lookups, per-hex indexes and visibility (fog of war).
 * Pure: no DOM. Sight ranges come from rules.visibility (data/rules.json).
 */
import { nationSide } from './odds';
import { hexesInRange, hexId, inBounds, parseHexId } from './hex';
import { RULES } from './rules';
import type {
  Army,
  Character,
  GameState,
  HexId,
  MapRange,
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
 * Hexes of a turn-map area (Joverseer NationMapRange.containsHex): the XX/YY
 * rectangle, where the last column only includes odd YY rows, plus extra hexes.
 */
export function mapRangeHexes(state: GameState, range: MapRange): HexId[] {
  const { width, height } = state.scenario;
  const out: HexId[] = [];
  const add = (xx: number, yy: number): void => {
    if (inBounds({ col: xx - 1, row: yy - 1 }, width, height)) out.push(hexId(xx - 1, yy - 1));
  };
  for (let xx = range.x1; xx <= range.x2; xx++) {
    for (let yy = range.y1; yy <= range.y2; yy++) if (xx < range.x2 || yy % 2 === 1) add(xx, yy);
  }
  for (const [xx, yy] of range.extra ?? []) add(xx, yy);
  return [...new Set(out)];
}

/** Map filters, as in Joverseer: one nation's view, or the union over its allegiance. */
export type VisibilityScope = 'nation' | 'allegiance';

/** Nations whose view is combined for `nationId` under a scope (allegiance: same committed side, never for uncommitted neutrals). */
export function scopeNations(state: GameState, nationId: NationId, scope: VisibilityScope = 'nation'): NationId[] {
  const me = state.nations[nationId];
  if (!me || scope === 'nation') return [nationId];
  const side = me.committedAlliance ?? me.alliance;
  if (side === 'neutral') return [nationId];
  return Object.values(state.nations)
    .filter((n) => n.id === nationId || (!n.eliminated && (n.committedAlliance ?? n.alliance) === side))
    .map((n) => n.id)
    .sort();
}

/**
 * Hexes currently visible to a nation: its turn-map area (Nation.mapRange) plus
 * every in-bounds hex within sight range of one of its PCs (range by size), free
 * characters or armies. With scope 'allegiance' the views of all nations of
 * the same side are combined (Joverseer's allegiance map filter).
 */
/**
 * Hexes a nation sees. With rules.visibility.sharedByAlliance the default scope is the
 * whole committed alliance (allies' sight and turn maps are shared); pass 'nation' for
 * the nation's own sight only.
 */
export function visibleHexes(state: GameState, nationId: NationId, rules: RulesConfig = RULES, scope: VisibilityScope = rules.visibility.sharedByAlliance ? 'allegiance' : 'nation'): HexSet {
  const { width, height } = state.scenario;
  const out: HexSet = {};
  for (const id of scopeNations(state, nationId, scope)) {
    const range = state.nations[id]?.mapRange;
    if (range) for (const h of mapRangeHexes(state, range)) out[h] = true;
    for (const [hex, r] of sightSources(state, id, rules)) {
      for (const o of hexesInRange(parseHexId(hex), Math.max(0, r))) {
        if (inBounds(o, width, height)) out[hexId(o.col, o.row)] = true;
      }
    }
  }
  return out;
}

/** Can `viewer` see this PC? Owners always; others if the hex is visible and the PC is not hidden. */
export function isPcVisible(pc: PopulationCenter, viewer: NationId, visible: HexSet): boolean {
  if (pc.nationId === viewer) return true;
  return !pc.hidden && visible[pc.hex] === true;
}

/** A hidden PC shown to `viewer` all the same: allies who share their sight share these places too. Entering or supplying them stays the owner's. */
export function isAllyHiddenPc(state: GameState, pc: PopulationCenter, viewer: NationId, rules: RulesConfig = RULES): boolean {
  return pc.hidden && !!pc.nationId && pc.nationId !== viewer && rules.visibility.sharedByAlliance &&
    scopeNations(state, viewer, 'allegiance').includes(pc.nationId);
}

/** Is this PC hidden from `viewer` (neither its own nor an ally's)? */
export function isPcSecret(state: GameState, pc: PopulationCenter, viewer: NationId, rules: RulesConfig = RULES): boolean {
  return pc.hidden && pc.nationId !== viewer && !isAllyHiddenPc(state, pc, viewer, rules);
}

/**
 * Can `viewer` see this character? Own always (unless dead). Characters of other nations,
 * allies included, are never seen just by sharing sight of a hex (rulebook: they must be
 * scouted, spotted by a settlement or revealed by magic. Dated reports live in characterSightings).
 * The one exception is the commander of an army standing in a visible hex: armies are
 * reported with their commander. Pass `state` to allow that exception.
 */
export function isCharacterVisible(c: Character, viewer: NationId, visible: HexSet, state?: GameState): boolean {
  if (c.status === 'dead') return false;
  // Foreign characters, army commanders included, are known only through scouting (intel).
  // Sworn allies tell each other where their people are.
  void visible;
  if (c.nationId === viewer) return true;
  const side = state ? nationSide(state, viewer) : null;
  return side !== null && nationSide(state!, c.nationId) === side;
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

/**
 * Every nation knows who holds every starting population centre, hidden ones included, until it
 * changes hands. (Whether a hidden one is drawn on the map is a separate matter: isPcVisible.)
 */
export function recordMapOwners(state: GameState): void {
  const owners: NonNullable<GameState['mapOwners']> = {};
  for (const pc of Object.values(state.pcs)) {
    owners[pc.id] = pc.nationId;
  }
  state.mapOwners = owners;
}

/** `given`: handed over freely (a gift), so it is no loss that a new settlement may replace. */
export function changePcOwner(state: GameState, pc: PopulationCenter, owner: NationId | null, given = false): void {
  if (pc.nationId === owner) return;
  const prev = pc.nationId;
  const giver = given && prev ? state.nations[prev] : undefined;
  if (giver) {
    if (pc.foundedBy === prev) giver.campsGiven = (giver.campsGiven ?? 0) + 1;
    else if (giver.homePcs) giver.homePcs = giver.homePcs.filter((id) => id !== pc.id);
  }
  pc.nationId = owner;
  if (!state.mapOwners) return;
  // The player learns the new owner when the PC was theirs or an ally's, or an ally/the player
  // took it (allied dispatches tell). Otherwise the owner is forgotten until seen again.
  const me = state.playerNationId;
  const side = nationSide(state, me);
  const friendly = (id: NationId | null): boolean => id !== null && (id === me || (side !== null && nationSide(state, id) === side));
  if (friendly(prev) || friendly(owner)) state.mapOwners[pc.id] = owner;
  else delete state.mapOwners[pc.id];
}

export function mapOwner(state: GameState, pc: Pick<PopulationCenter, 'id' | 'nationId'>, viewer = state.playerNationId) {
  if (viewer !== state.playerNationId) return undefined;
  const now = state.pcs[pc.id]?.nationId;
  // Our own and our allies' holdings are always known (allied dispatches tell).
  const side = nationSide(state, viewer);
  if (now && (now === viewer || (side !== null && nationSide(state, now) === side))) return now;
  const owner = state.mapOwners?.[pc.id];
  // `pc` may be an old sighting with its former owner: only what we were told since counts.
  return owner !== undefined && now === owner ? owner : undefined;
}

export function mapOwnerName(state: GameState, pc: Pick<PopulationCenter, 'id' | 'nationId'>) {
  const owner = mapOwner(state, pc);
  return owner === undefined ? 'Unknown owner' : nationName(state, owner);
}
