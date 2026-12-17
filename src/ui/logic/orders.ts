/**
 * Pure order-editor helpers (no DOM): which orders a character may pick, the
 * candidate values for entity parameters, route previews for movement orders,
 * pending-order bookkeeping and the turn-sheet summary. Unit-tested in
 * tests/ui/orders.test.ts.
 */
import { commandedArmy } from '../../engine/army';
import { artifactLocation, knownSpells } from '../../engine/effects';
import { distanceIds, hexLabel } from '../../engine/hex';
import { armyStepCost, characterStepCost, findRoute, planArmyMove, planRoute, type StepCost } from '../../engine/movement';
import { validateOrder, type OrderRegistry } from '../../engine/orders';
import { ordersAllowed } from '../../engine/rules';
import { isArmyVisible, isCharacterVisible, isPcVisible, nationName, type HexSet } from '../../engine/state';
import type {
  Character,
  CharacterId,
  GameState,
  HexId,
  NationId,
  Order,
  OrderInfo,
  OrderParamSpec,
  OrderParamValue,
  Phase,
  RulesConfig,
} from '../../engine/types';

// ---------------------------------------------------------------------------
// Order catalogue for a character
// ---------------------------------------------------------------------------

export const PHASE_CATEGORY: Record<Phase, string> = {
  admin: 'Administration',
  emissary: 'Emissary',
  agent: 'Agent',
  mage: 'Magic',
  recruitment: 'Army administration',
  movement: 'Movement',
  combat: 'Combat',
  postCombat: 'Post-combat',
  economy: 'Economy',
  ranks: 'Ranks',
};

export interface OrderChoice {
  info: OrderInfo;
  /** Why the character cannot issue it (undefined = available). */
  unavailable?: string;
}

export interface OrderGroup {
  phase: Phase;
  label: string;
  orders: OrderChoice[];
}

/** Can the character act at all this turn? */
export function canAct(c: Character): boolean {
  return c.status === 'active' || c.status === 'hidden';
}

/** Rank/champion availability of an order for a character (no param checks). */
export function orderAvailability(c: Character, info: OrderInfo, registry: OrderRegistry): string | undefined {
  if (!canAct(c)) return `${c.name} cannot act (${c.status})`;
  const def = registry.get(info.code);
  if (def?.championOnly && !c.champion) return 'champions only';
  const rr = info.requiredRank;
  if (rr && (c.ranks[rr.kind] ?? 0) < rr.min) return `needs ${rr.kind} ${rr.min}`;
  return undefined;
}

/**
 * Orders grouped by phase category (phase order). With `includeUnavailable`
 * the rank-blocked ones are kept with a reason, otherwise dropped.
 */
export function ordersForCharacter(
  c: Character,
  registry: OrderRegistry,
  rules: RulesConfig,
  includeUnavailable = false,
): OrderGroup[] {
  const groups = new Map<Phase, OrderGroup>();
  for (const info of registry.list(rules)) {
    const unavailable = orderAvailability(c, info, registry);
    if (unavailable && !includeUnavailable) continue;
    const g = groups.get(info.phase) ?? { phase: info.phase, label: PHASE_CATEGORY[info.phase], orders: [] };
    groups.set(info.phase, g);
    g.orders.push(unavailable ? { info, unavailable } : { info });
  }
  const phaseOrder = Object.keys(PHASE_CATEGORY) as Phase[];
  return [...groups.values()].sort((a, b) => phaseOrder.indexOf(a.phase) - phaseOrder.indexOf(b.phase));
}

// ---------------------------------------------------------------------------
// Parameter candidates
// ---------------------------------------------------------------------------

export interface Candidate {
  value: string;
  label: string;
  /** Hex to centre on when previewing this candidate. */
  hex?: HexId;
}

export interface CandidateContext {
  state: GameState;
  nationId: NationId;
  character: Character;
  /** Hexes the nation currently sees (fog of war). */
  visible: HexSet;
  orderCode: string;
}

const dist = (a: HexId, b: HexId): number => {
  try {
    return distanceIds(a, b);
  } catch {
    return 9999;
  }
};

const byDistanceThenLabel =
  (from: HexId) =>
  (a: Candidate, b: Candidate): number =>
    dist(from, a.hex ?? from) - dist(from, b.hex ?? from) || a.label.localeCompare(b.label);

const humanize = (s: string): string => s.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (x) => x.toUpperCase());

/** Display label for an enum value. */
export function enumLabel(value: string): string {
  return humanize(value);
}

const STATUS_NOTE: Record<Character['status'], string> = { active: '', hidden: ', hidden', captive: ', captive', dead: ', dead' };

/**
 * Sensible dropdown values for an entity parameter (characterId, pcId, armyId,
 * nationId, artifactId, spellId) and for enums. Only what the ordering nation
 * may know is offered (fog of war); nearest first where it matters.
 * Returns null for types that use another input (hexId, hexPath, number, string, boolean).
 */
export function paramCandidates(ctx: CandidateContext, spec: OrderParamSpec): Candidate[] | null {
  const { state, nationId, character: me, visible } = ctx;
  const owner = spec.owner ?? 'any';
  const okOwner = (o: NationId | null | undefined): boolean => (owner === 'own' ? o === nationId : owner === 'other' ? o !== nationId : true);
  switch (spec.type) {
    case 'enum':
      return (spec.values ?? []).map((v) => ({ value: v, label: enumLabel(v) }));
    case 'characterId': {
      const out: Candidate[] = [];
      for (const c of Object.values(state.characters)) {
        if (c.id === me.id || c.status === 'dead' || !okOwner(c.nationId)) continue;
        const own = c.nationId === nationId;
        if (!own && !isCharacterVisible(c, nationId, visible)) continue;
        const who = own ? '' : ` — ${nationName(state, c.nationId)}`;
        out.push({ value: c.id, label: `${c.name} (${hexLabel(c.hex)}${STATUS_NOTE[c.status]})${who}`, hex: c.hex });
      }
      // Intel-only sightings (not currently visible).
      if (owner !== 'own') {
        for (const snap of Object.values(state.intel[nationId] ?? {})) {
          for (const k of snap.characters ?? []) {
            if (k.id === me.id || k.nationId === nationId || out.some((x) => x.value === k.id) || !state.characters[k.id]) continue;
            out.push({ value: k.id, label: `${k.name} (last seen ${hexLabel(snap.hex)}, turn ${snap.turn}) — ${nationName(state, k.nationId)}`, hex: snap.hex });
          }
        }
      }
      return out.sort(byDistanceThenLabel(me.hex));
    }
    case 'pcId': {
      const out: Candidate[] = [];
      for (const pc of Object.values(state.pcs)) {
        if (!okOwner(pc.nationId)) continue;
        const own = pc.nationId === nationId;
        const snap = state.intel[nationId]?.[pc.hex]?.pc;
        if (!own && !isPcVisible(pc, nationId, visible) && snap?.id !== pc.id) continue;
        const who = own ? '' : ` — ${nationName(state, pc.nationId)}`;
        out.push({ value: pc.id, label: `${pc.name} (${hexLabel(pc.hex)})${who}`, hex: pc.hex });
      }
      return out.sort(byDistanceThenLabel(me.hex));
    }
    case 'armyId': {
      const out: Candidate[] = [];
      const mine = commandedArmy(state, me);
      for (const a of Object.values(state.armies)) {
        if (!okOwner(a.nationId)) continue;
        if (ctx.orderCode === 'transfer_troops' && a.id === mine?.id) continue;
        const own = a.nationId === nationId;
        if (!own && !isArmyVisible(a, nationId, visible)) continue;
        const who = own ? '' : ` — ${nationName(state, a.nationId)}`;
        out.push({ value: a.id, label: `${a.name} (${hexLabel(a.hex)})${who}`, hex: a.hex });
      }
      return out.sort(byDistanceThenLabel(me.hex));
    }
    case 'nationId': {
      const out: Candidate[] = [];
      for (const n of Object.values(state.nations)) {
        if (n.eliminated || !okOwner(n.id)) continue;
        if (ctx.orderCode === 'diplomacy' && (n.alliance !== 'neutral' || n.committedAlliance)) continue;
        const side = n.alliance === 'neutral' && n.committedAlliance ? `neutral → ${n.committedAlliance}` : n.alliance;
        out.push({ value: n.id, label: `${n.name} (${side})` });
      }
      return out.sort((a, b) => a.value.localeCompare(b.value));
    }
    case 'artifactId': {
      const out: { c: Candidate; rank: number }[] = [];
      for (const a of Object.values(state.artifacts)) {
        const loc = a.location;
        let rank = 3;
        let where = '';
        if (loc.kind === 'character' && loc.characterId === me.id) {
          rank = 0;
          where = 'carried';
        } else if (loc.kind === 'character' && state.characters[loc.characterId]?.nationId === nationId) {
          rank = 1;
          where = `held by ${state.characters[loc.characterId]!.name}`;
        } else if (loc.kind === 'hex' && loc.hex === me.hex) {
          rank = 1;
          where = 'lying here';
        }
        if (ctx.orderCode === 'pick_up_artifact' && rank !== 1) continue;
        if ((ctx.orderCode === 'drop_artifact' || ctx.orderCode === 'transfer_artifact') && rank !== 0) continue;
        if (ctx.orderCode === 'locate_artifact' && rank === 0) continue;
        out.push({ c: { value: a.id, label: where ? `${a.name} (${where})` : a.name }, rank });
      }
      return out.sort((x, y) => x.rank - y.rank || x.c.label.localeCompare(y.c.label)).map((x) => x.c);
    }
    case 'spellId': {
      const known = new Set(knownSpells(state, me));
      let spells = Object.values(state.spells);
      if (ctx.orderCode === 'cast_spell') spells = spells.filter((s) => known.has(s.id));
      else if (ctx.orderCode === 'research_spell') spells = spells.filter((s) => s.learnable && !known.has(s.id));
      return spells
        .map((s) => ({ value: s.id, label: `${s.name} (${s.school}, ${s.requiredRank.kind} ${s.requiredRank.min}${s.cost.gold ? `, ${s.cost.gold} gold` : ''})` }))
        .sort((a, b) => a.label.localeCompare(b.label));
    }
    default:
      return null;
  }
}

/** Short where-is text for an artifact the nation holds (for lists). */
export function ownArtifactText(state: GameState, artifactId: string): string {
  const a = state.artifacts[artifactId];
  return a ? artifactLocation(state, a).text : artifactId;
}

// ---------------------------------------------------------------------------
// Movement preview
// ---------------------------------------------------------------------------

export interface RoutePreview {
  /** Start hex followed by every hex of the route (whole requested route). */
  route: HexId[];
  /** Hexes reachable this turn (start excluded). */
  reachable: HexId[];
  /** Movement points of the whole route and of the part that fits. */
  fullCost: number;
  usedCost: number;
  allowance: number;
  outOfPoints: boolean;
  error?: string;
}

const strList = (v: OrderParamValue | undefined): string[] | undefined =>
  Array.isArray(v) ? (v as unknown[]).filter((x): x is string => typeof x === 'string') : undefined;

/** Is this order a route-type movement order this preview understands? */
export function isMovementOrder(code: string): boolean {
  return code === 'move_character' || code === 'move_army';
}

/**
 * Route preview for move_character / move_army from the current order params
 * (destination -> engine's cheapest route; path -> as given). Null if the order
 * has no route yet.
 */
export function previewRoute(state: GameState, c: Character, order: Order, rules: RulesConfig): RoutePreview | null {
  const path = strList(order.params.path);
  const dest = typeof order.params.destination === 'string' && order.params.destination ? order.params.destination : undefined;
  if (!path?.length && !dest) return null;
  if (order.code === 'move_army') {
    const army = commandedArmy(state, c);
    if (!army) return { route: [c.hex], reachable: [], fullCost: 0, usedCost: 0, allowance: 0, outOfPoints: false, error: `${c.name} does not command an army` };
    const plan = planArmyMove(state, army, { ...(path?.length ? { path } : {}), ...(dest && !path?.length ? { destination: dest } : {}), forced: order.params.forcedMarch === true }, rules);
    if (typeof plan === 'string') return { route: [army.hex, ...(path ?? (dest ? [dest] : []))], reachable: [], fullCost: 0, usedCost: 0, allowance: 0, outOfPoints: false, error: plan };
    return {
      route: [army.hex, ...plan.route],
      reachable: plan.steps.map((s) => s.hex),
      fullCost: plan.fullCost,
      usedCost: plan.steps[plan.steps.length - 1]?.cost ?? 0,
      allowance: plan.allowance,
      outOfPoints: plan.outOfPoints,
    };
  }
  const allowance = rules.movement.characterPoints;
  const cost: StepCost = (a, b) => characterStepCost(state, a, b, rules);
  let route: HexId[];
  if (path?.length) {
    route = path[0] === c.hex ? path.slice(1) : path;
  } else {
    if (dest === c.hex) return { route: [c.hex], reachable: [], fullCost: 0, usedCost: 0, allowance, outOfPoints: false, error: 'already there' };
    const found = findRoute(state, c.hex, dest!, cost);
    if (!found) return { route: [c.hex, dest!], reachable: [], fullCost: 0, usedCost: 0, allowance, outOfPoints: false, error: `no route to ${hexLabel(dest!)}` };
    route = found.hexes;
  }
  const plan = planRoute(c.hex, route, cost, allowance);
  if (typeof plan === 'string') return { route: [c.hex, ...route], reachable: [], fullCost: 0, usedCost: 0, allowance, outOfPoints: false, error: plan };
  return {
    route: [c.hex, ...route],
    reachable: plan.steps.map((s) => s.hex),
    fullCost: plan.fullCost,
    usedCost: plan.steps[plan.steps.length - 1]?.cost ?? 0,
    allowance,
    outOfPoints: plan.outOfPoints,
  };
}

/**
 * Append a clicked hex to a path being built: adjacent hexes are appended as
 * is; farther ones are joined by the cheapest route (character or army costs).
 */
export function extendPath(state: GameState, c: Character, code: string, path: HexId[], hex: HexId, rules: RulesConfig): HexId[] {
  const start = path[path.length - 1] ?? c.hex;
  if (hex === start) return path;
  const army = code === 'move_army' ? commandedArmy(state, c) : undefined;
  const cost: StepCost = army ? (a, b) => armyStepCost(state, army, a, b, rules) : (a, b) => characterStepCost(state, a, b, rules);
  if (dist(start, hex) === 1) return [...path, hex];
  const found = findRoute(state, start, hex, cost);
  return found ? [...path, ...found.hexes] : [...path, hex];
}

// ---------------------------------------------------------------------------
// Pending orders
// ---------------------------------------------------------------------------

/** Number of order slots of a character (2, champions 3). */
export function orderSlots(rules: RulesConfig, c: Character): number {
  return ordersAllowed(rules, c);
}

/** The character's pending orders in slot order (index into the slot array; missing = empty). */
export function characterOrders(pending: readonly Order[], characterId: CharacterId): Order[] {
  return pending.filter((o) => o.characterId === characterId);
}

/**
 * Replace (or with `order` null, clear) slot `slot` of a character; other
 * characters' orders keep their positions. Returns a new array.
 */
export function setCharacterOrder(pending: readonly Order[], characterId: CharacterId, slot: number, order: Order | null): Order[] {
  const mine = characterOrders(pending, characterId);
  const next = [...mine];
  if (order) {
    if (slot < next.length) next[slot] = order;
    else next.push(order);
  } else if (slot < next.length) {
    next.splice(slot, 1);
  }
  const others = pending.filter((o) => o.characterId !== characterId);
  return [...others, ...next];
}

/** Drop params that are empty strings/arrays or undefined (the validator treats them as missing anyway). */
export function cleanParams(params: Record<string, OrderParamValue | undefined>): Record<string, OrderParamValue> {
  const out: Record<string, OrderParamValue> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (typeof v === 'number' && !Number.isFinite(v)) continue;
    out[k] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Orders summary (turn sheet)
// ---------------------------------------------------------------------------

export interface SummaryOrder {
  order: Order;
  name: string;
  /** Param values rendered for display. */
  details: string;
  errors: string[];
}

export interface SummaryRow {
  character: Character;
  slots: number;
  orders: SummaryOrder[];
  warnings: string[];
}

/** Render one param value as player-facing text (names, hex labels). */
export function formatParamValue(state: GameState, spec: OrderParamSpec | undefined, v: OrderParamValue): string {
  if (Array.isArray(v)) return (v as unknown[]).map((x) => (typeof x === 'string' && state.hexes[x] ? hexLabel(x) : String(x))).join(' > ');
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'number') return String(v);
  if (v === null) return '';
  switch (spec?.type) {
    case 'hexId': return state.hexes[v] ? hexLabel(v) : v;
    case 'characterId': return state.characters[v]?.name ?? v;
    case 'pcId': return state.pcs[v] ? `${state.pcs[v]!.name} (${hexLabel(state.pcs[v]!.hex)})` : v;
    case 'armyId': return state.armies[v]?.name ?? v;
    case 'nationId': return nationName(state, v);
    case 'artifactId': return state.artifacts[v]?.name ?? v;
    case 'spellId': return state.spells[v]?.name ?? v;
    case 'enum': return enumLabel(v);
    default: return v;
  }
}

export function describeParams(state: GameState, info: OrderInfo | undefined, params: Record<string, OrderParamValue>): string {
  return Object.entries(params)
    .map(([k, v]) => {
      const spec = info?.params.find((p) => p.name === k);
      return `${spec?.label ?? k}: ${formatParamValue(state, spec, v)}`;
    })
    .join(', ');
}

/**
 * The player's turn sheet: every own character that can act, its orders with
 * validation errors, and warnings (no orders, unused slots, captive...).
 */
export function ordersSummary(state: GameState, registry: OrderRegistry, rules: RulesConfig): SummaryRow[] {
  const nationId = state.playerNationId;
  const rows: SummaryRow[] = [];
  const chars = Object.values(state.characters)
    .filter((c) => c.nationId === nationId && c.status !== 'dead')
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const c of chars) {
    const slots = orderSlots(rules, c);
    const mine = characterOrders(state.pendingOrders, c.id);
    const orders: SummaryOrder[] = mine.map((o) => {
      const info = registry.info(o.code, rules);
      return { order: o, name: info?.name ?? o.code, details: describeParams(state, info, o.params), errors: validateOrder(state, nationId, o, { rules, registry }) };
    });
    const warnings: string[] = [];
    if (!canAct(c)) warnings.push(`${c.status} — cannot act`);
    else if (mine.length === 0) warnings.push('no orders');
    else if (mine.length < slots) warnings.push(`${slots - mine.length} unused order slot${slots - mine.length > 1 ? 's' : ''}`);
    if (mine.length > slots) warnings.push(`too many orders (${mine.length}/${slots})`);
    const codes = mine.map((o) => o.code);
    const dup = codes.find((x, i) => codes.indexOf(x) !== i);
    if (dup && !registry.get(dup)?.allowDuplicate) warnings.push(`order "${dup}" given twice`);
    rows.push({ character: c, slots, orders, warnings });
  }
  return rows;
}

/** Characters (ids) that can act but have no orders, in id order. */
export function charactersWithoutOrders(state: GameState): CharacterId[] {
  const withOrders = new Set(state.pendingOrders.map((o) => o.characterId));
  return Object.values(state.characters)
    .filter((c) => c.nationId === state.playerNationId && canAct(c) && !withOrders.has(c.id))
    .map((c) => c.id)
    .sort();
}

/** Next character id after `current` (wrapping) from a list; null if the list is empty. */
export function nextInCycle(ids: readonly string[], current: string | null): string | null {
  if (ids.length === 0) return null;
  if (!current) return ids[0]!;
  const after = ids.find((id) => id > current);
  return after ?? ids[0]!;
}
