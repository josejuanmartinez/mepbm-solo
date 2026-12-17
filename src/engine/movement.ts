/**
 * Pure movement math: step costs (terrain, roads, rivers, bridges/fords, sea),
 * hostility & passage rules, route planning. Used by the movement orders
 * (orders/movement.ts) and by the UI/AI to preview routes.
 *
 * Step cost into hex `to` across edge `e` of `from` (land):
 *   cost = costTable[to.terrain]            (null = impassable, e.g. sea)
 *   if the edge has a road:  cost *= movement.roadMultiplier
 *   if the edge has a river without bridge/ford: cost += movement.riverCrossingCost
 * Armies with enough transports (army.ts isNavalCapable) may also move by sea:
 *   embark (land -> sea) only from a hex whose PC has docks usable by the nation,
 *   sea -> sea costs movement.navalPoints, disembark (sea -> land) onto a usable
 *   dock PC or, if movement.coastLanding, any `coast` hex (cost = land terrain cost).
 */
import { armyLandPoints, isNavalCapable } from './army';
import { edgeBetween, findPath, hexId, parseHexId } from './hex';
import { pcAt } from './state';
import type { Army, EdgeFeature, GameState, Hex, HexEdge, HexId, NationId, RulesConfig, TerrainCostTable } from './types';

/** Relation of nation `a` toward `b` (same nation = 2, unknown = 0). */
export function relationToward(state: GameState, a: NationId, b: NationId): number {
  if (a === b) return 2;
  return state.nations[a]?.relations[b] ?? 0;
}

/** Hostile if either side's relation toward the other is <= movement.hostileRelationMax. */
export function areHostile(state: GameState, a: NationId, b: NationId, rules: RulesConfig): boolean {
  if (a === b) return false;
  const max = rules.movement.hostileRelationMax;
  return relationToward(state, a, b) <= max || relationToward(state, b, a) <= max;
}

/** Can `nationId` use the docks in this hex (own PC, or owner relation toward it >= dockAccessMinRelation)? */
export function canUseDocks(state: GameState, hex: HexId, nationId: NationId, rules: RulesConfig): boolean {
  const pc = pcAt(state, hex);
  if (!pc || pc.docks === 'none') return false;
  if (pc.nationId === nationId) return true;
  if (pc.nationId === null) return false;
  return relationToward(state, pc.nationId, nationId) >= rules.movement.dockAccessMinRelation;
}

/** Does a fortified PC in this hex stop a moving army of `nationId`? */
export function fortificationStops(state: GameState, hex: HexId, nationId: NationId, rules: RulesConfig): boolean {
  const pc = pcAt(state, hex);
  if (!pc || pc.fortification === 'none' || pc.nationId === nationId || pc.nationId === null) return false;
  return relationToward(state, pc.nationId, nationId) < rules.movement.fortPassageMinRelation;
}

export function edgeFeatures(hex: Hex, edge: HexEdge): EdgeFeature[] {
  return hex.edges[edge] ?? [];
}

/** Land step cost with a terrain cost table; null if impassable or not adjacent. */
export function landStepCost(state: GameState, from: HexId, to: HexId, table: TerrainCostTable, rules: RulesConfig): number | null {
  const a = state.hexes[from];
  const b = state.hexes[to];
  if (!a || !b) return null;
  const edge = edgeBetween(parseHexId(from), parseHexId(to));
  if (edge === null) return null;
  const base = table[b.terrain];
  if (base === null || base === undefined) return null;
  const f = edgeFeatures(a, edge);
  let cost = base;
  if (f.includes('road')) cost *= rules.movement.roadMultiplier;
  if (f.includes('river') && !f.includes('bridge') && !f.includes('ford')) cost += rules.movement.riverCrossingCost;
  return cost;
}

export function characterStepCost(state: GameState, from: HexId, to: HexId, rules: RulesConfig): number | null {
  return landStepCost(state, from, to, rules.movement.characterCost, rules);
}

const isSea = (state: GameState, h: HexId): boolean => state.hexes[h]?.terrain === 'sea';

/** Army step cost including sea movement for armies with enough transports. */
export function armyStepCost(state: GameState, army: Army, from: HexId, to: HexId, rules: RulesConfig): number | null {
  const fromSea = isSea(state, from);
  const toSea = isSea(state, to);
  if (!fromSea && !toSea) return landStepCost(state, from, to, rules.movement.armyCost, rules);
  if (!state.hexes[to] || edgeBetween(parseHexId(from), parseHexId(to)) === null) return null;
  if (!isNavalCapable(army, rules)) return null;
  if (fromSea && toSea) return rules.movement.navalPoints;
  if (!fromSea && toSea) return canUseDocks(state, from, army.nationId, rules) ? rules.movement.navalPoints : null;
  // disembark
  const terrain = state.hexes[to]!.terrain;
  const landCost = rules.movement.armyCost[terrain];
  if (landCost === null || landCost === undefined) return null;
  if (canUseDocks(state, to, army.nationId, rules)) return landCost;
  if (rules.movement.coastLanding && terrain === 'coast') return landCost;
  return null;
}

export type StepCost = (from: HexId, to: HexId) => number | null;

export interface PlannedStep {
  hex: HexId;
  /** Cumulative movement points spent on arrival. */
  cost: number;
}

export interface RoutePlan {
  /** Steps that fit the allowance (start hex excluded). */
  steps: PlannedStep[];
  /** True if the route was cut short because points ran out. */
  outOfPoints: boolean;
  /** Full route cost (all requested steps). */
  fullCost: number;
}

/**
 * Check a requested route (start excluded; a leading start hex is ignored) and cut
 * it at the allowance. Returns an error string for non-adjacent/impassable steps.
 */
export function planRoute(start: HexId, path: readonly HexId[], stepCost: StepCost, allowance: number): RoutePlan | string {
  const hexes = path[0] === start ? path.slice(1) : [...path];
  if (hexes.length === 0) return 'the route is empty';
  const steps: PlannedStep[] = [];
  let prev = start;
  let total = 0;
  let outOfPoints = false;
  for (const h of hexes) {
    const c = stepCost(prev, h);
    if (c === null) {
      const adjacent = edgeBetween(parseHexId(prev), parseHexId(h)) !== null;
      return adjacent ? `cannot move from ${prev} into ${h}` : `${h} is not adjacent to ${prev}`;
    }
    total += c;
    if (!outOfPoints && total <= allowance + 1e-9) steps.push({ hex: h, cost: total });
    else outOfPoints = true;
    prev = h;
  }
  return { steps, outOfPoints, fullCost: total };
}

/** Cheapest route (hex ids, start excluded) or null if unreachable. */
export function findRoute(state: GameState, start: HexId, goal: HexId, stepCost: StepCost, maxCost?: number): { hexes: HexId[]; cost: number } | null {
  const res = findPath(parseHexId(start), parseHexId(goal), {
    cost: (a, b) => stepCost(hexId(a.col, a.row), hexId(b.col, b.row)),
    bounds: { width: state.scenario.width, height: state.scenario.height },
    ...(maxCost !== undefined ? { maxCost } : {}),
  });
  if (!res) return null;
  return { hexes: res.path.slice(1).map((o) => hexId(o.col, o.row)), cost: res.cost };
}

/**
 * Movement points of an army for a route: navyPoints if it starts at sea or the
 * route enters sea, otherwise its land points; forced march adds forcedMarchPercent.
 */
export function armyAllowance(state: GameState, army: Army, route: readonly HexId[], forced: boolean, rules: RulesConfig): number {
  const naval = isSea(state, army.hex) || route.some((h) => isSea(state, h));
  const base = naval ? rules.movement.navyPoints : armyLandPoints(army, rules);
  return forced ? base * (1 + rules.movement.forcedMarchPercent / 100) : base;
}

export interface ArmyMoveRequest {
  destination?: HexId;
  path?: readonly HexId[];
  forced: boolean;
}

export interface ArmyMovePlan extends RoutePlan {
  allowance: number;
  /** The full requested/found route (start excluded). */
  route: HexId[];
}

/** Plan an army move (path or destination). Returns an error string if impossible. */
export function planArmyMove(state: GameState, army: Army, req: ArmyMoveRequest, rules: RulesConfig): ArmyMovePlan | string {
  const cost: StepCost = (a, b) => armyStepCost(state, army, a, b, rules);
  let route: HexId[];
  if (req.path && req.path.length > 0) {
    route = req.path[0] === army.hex ? req.path.slice(1) : [...req.path];
  } else if (req.destination) {
    if (req.destination === army.hex) return 'the army is already there';
    const found = findRoute(state, army.hex, req.destination, cost);
    if (!found) return `no route to ${req.destination}`;
    route = found.hexes;
  } else {
    return 'give a destination or a path';
  }
  const allowance = armyAllowance(state, army, route, req.forced, rules);
  const plan = planRoute(army.hex, route, cost, allowance);
  if (typeof plan === 'string') return plan;
  return { ...plan, allowance, route };
}
