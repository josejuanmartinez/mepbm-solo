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
import { isWater } from './types';
import { anchored, transportsNeeded, armyFoodNeed, armyLandPoints, fedToClimb, isNavalCapable, troopTypesPresent } from './army';
import { edgeBetween, findPath, hexId, hexLabel, line, parseHexId } from './hex';
import { armyTroopCount, pcAt } from './state';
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

/** Rulebook E: armies of nations not tolerant/friendly (either way) stop a moving army. */
export function blocksMovement(state: GameState, a: NationId, b: NationId, rules: RulesConfig): boolean {
  if (a === b) return false;
  const max = rules.movement.blockRelationMax;
  return relationToward(state, a, b) <= max || relationToward(state, b, a) <= max;
}

/**
 * Hostile armies (with troops) sharing this army's hex. An army that starts the turn
 * engaged cannot march off: in the rulebook combat (orders 2xx) resolves before
 * movement (8xx), so it must stand and fight first.
 */
export function engagingArmies(state: GameState, army: Pick<Army, 'id' | 'nationId' | 'hex'>, rules: RulesConfig): string[] {
  return Object.values(state.armies)
    .filter((o) => o.id !== army.id && o.hex === army.hex && areHostile(state, army.nationId, o.nationId, rules) &&
      Object.values(o.troops).some((t) => (t?.count ?? 0) > 0))
    .map((o) => o.id)
    .sort();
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
  if (f.includes('major_river') && !f.includes('bridge') && !f.includes('ford')) return null;
  if (a.terrain === 'mountains' && b.terrain === 'mountains' && !f.includes('road') && !f.includes('ford')) return null;
  if (f.includes('road')) cost *= rules.movement.roadMultiplier;
  if (f.includes('river') && !f.includes('bridge') && !f.includes('ford')) cost += rules.movement.riverCrossingCost;
  return cost;
}

export function characterStepCost(state: GameState, from: HexId, to: HexId, rules: RulesConfig): number | null {
  if (!state.hexes[from] || !state.hexes[to] || edgeBetween(parseHexId(from), parseHexId(to)) === null) return null;
  return rules.movement.characterCost[state.hexes[to]!.terrain] ?? null;
}

/** Order 810 measures hex distance between land endpoints. Intermediate terrain is irrelevant. */
export function characterRoute(state: GameState, start: HexId, goal: HexId): HexId[] | null {
  if (!state.hexes[start] || !state.hexes[goal] || isSea(state, start) || isSea(state, goal)) return null;
  return line(parseHexId(start), parseHexId(goal)).slice(1).map(h => hexId(h.col, h.row));
}

const isSea = (state: GameState, h: HexId): boolean => isWater(state.hexes[h]?.terrain);

// Rulebook E-11, pp. 74-75. Columns are infantry on roads, mounted off road,
// and mounted on roads. Mixed armies use the infantry column.
const travel: Record<string, [number, number, number]> = {
  coast: [2, 2, 1], plains: [2, 2, 1], hills: [3, 3, 1], forest: [3, 5, 2],
  desert: [2, 2, 1], swamp: [3, 5, 2], mountains: [6, 12, 3],
};

function armyLandCost(state: GameState, army: Army, from: HexId, to: HexId, rules: RulesConfig): number | null {
  const a = state.hexes[from], b = state.hexes[to];
  if (!a || !b) return null;
  const side = edgeBetween(a, b);
  if (side === null) return null;
  const f = edgeFeatures(a, side);
  const road = f.includes('road');
  const crossing = f.includes('bridge') || f.includes('ford');
  if (f.includes('major_river') && !crossing) return null;
  if (a.terrain === 'mountains' && b.terrain === 'mountains' && !road && !f.includes('ford')) return null;
  if (b.terrain === 'mountains' && crossing && !road) return null;
  const types = troopTypesPresent(army);
  const mounted = types.length > 0 && types.every(t => rules.movement.cavalryTroopTypes.includes(t));
  const row = travel[b.terrain];
  let cost = rules.movement.armyCost[b.terrain];
  if (cost == null) return null;
  if (row && (road || mounted)) cost = row[mounted ? (road ? 2 : 1) : 0];
  if (crossing) cost += mounted && !road && b.terrain === 'forest' ? 2 : 1;
  else if (f.includes('river')) cost += mounted && road && (b.terrain === 'forest' || b.terrain === 'swamp') ? 3 : rules.movement.riverCrossingCost;
  // Rulebook E: without food a mountain with no road costs 16, more than any army has. A climb takes a
  // full turn's rations; coming down needs none.
  const fed = b.terrain === 'mountains' && !road ? fedToClimb(army, rules) : army.food > 0;
  return fed ? cost : Math.ceil(cost * 4 / 3);
}

/** Army step cost including sea movement for armies with enough transports. */
export function armyStepCost(state: GameState, army: Army, from: HexId, to: HexId, rules: RulesConfig): number | null {
  const fromSea = isSea(state, from);
  const toSea = isSea(state, to);
  if (!fromSea && !toSea) return armyLandCost(state, army, from, to, rules);
  if (!state.hexes[to] || edgeBetween(parseHexId(from), parseHexId(to)) === null) return null;
  if (!isNavalCapable(army, rules)) return null;
  const sailing = rules.movement.navalPoints * (army.food > 0 ? 1 : 2);
  if (fromSea && toSea) return sailing;
  if (!fromSea && toSea) return canUseDocks(state, from, army.nationId, rules) ? sailing : null;
  // disembark
  const terrain = state.hexes[to]!.terrain;
  const landCost = rules.movement.armyCost[terrain];
  if (landCost === null || landCost === undefined) return null;
  if (canUseDocks(state, to, army.nationId, rules)) return sailing;
  if (rules.movement.coastLanding && terrain === 'coast') return sailing;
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
 * route enters sea, otherwise its land points; forced land marches use forcedMarchPoints.
 */
export function armyAllowance(state: GameState, army: Army, route: readonly HexId[], forced: boolean, rules: RulesConfig): number {
  const naval = isSea(state, army.hex) || route.some((h) => isSea(state, h));
  const base = naval ? rules.movement.navyPoints : armyLandPoints(army, rules);
  return forced && !naval ? rules.movement.forcedMarchPoints : base;
}

export function riverBank(state: GameState, hex: HexId): boolean {
  return Object.values(state.hexes[hex]?.edges ?? {}).some(features => features?.includes('major_river'));
}

export function canAnchor(state: GameState, hex: HexId): boolean {
  const docks = pcAt(state, hex)?.docks;
  return state.hexes[hex]?.terrain === 'coast' || !!docks && docks !== 'none';
}

export function navyStepCost(state: GameState, army: Army, from: HexId, to: HexId, rules: RulesConfig): number | null {
  if (!state.hexes[to] || edgeBetween(parseHexId(from), parseHexId(to)) === null) return null;
  const water = (h: HexId) => isSea(state,h) || riverBank(state,h);
  if (!(water(from) || canAnchor(state,from)) || !(water(to) || canAnchor(state,to))) return null;
  if (!water(from) && !water(to)) return null;
  return rules.movement.navalPoints * (army.food > 0 ? 1 : 2);
}

export interface ArmyMoveRequest {
  naval?: boolean;
  destination?: HexId;
  path?: readonly HexId[];
  forced: boolean;
  evasive?: boolean;
}

export interface ArmyMovePlan extends RoutePlan {
  allowance: number;
  /** The full requested/found route (start excluded). */
  route: HexId[];
  /** Why the army halts below a mountain: too little food for the climb. */
  hungry?: string;
}

/** Plan an army move (path or destination). Returns an error string if impossible. */
// Rulebook E (p. 73) gives the factors but no table. Solo estimate:
// one percentage point per command rank, halved at 4,000 troops.
export function evasionChance(command: number, army: Army): number {
  return Math.max(1, Math.min(95, Math.round(command / (1 + armyTroopCount(army) / 4000))));
}

export function planArmyMove(state: GameState, army: Army, req: ArmyMoveRequest, rules: RulesConfig): ArmyMovePlan | string {
  if (req.naval) {
    const need = transportsNeeded(army,rules);
    if ((army.navy?.transports ?? 0) + anchored(state,army).transports < need) return 'Need ' + need + ' transports to sail';
  }
  const cost: StepCost = (a, b) => {
    if (req.naval && a !== army.hex && !isSea(state,a) && !riverBank(state,a)) return null;
    const step = (req.naval ? navyStepCost : armyStepCost)(state, army, a, b, rules);
    return step === null || !req.evasive ? step : step * 2;
  };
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
  // Legacy Move Army sea routes must obey the same landfall rule as 830.
  if (!req.naval && (isSea(state,army.hex) || route.some(h => isSea(state,h)))) {
    const voyage = [army.hex,...route];
    if (voyage.slice(1,-1).some(h => !isSea(state,h))) return 'Sail from shore and end movement at landfall';
  }
  const allowance = req.naval ? rules.movement.navyPoints : armyAllowance(state, army, route, req.forced, rules);
  if (req.forced && (req.naval || isSea(state, army.hex) || route.some(h => isSea(state, h)))) return 'Force March Army requires a land route.';
  const plan = planRoute(army.hex, route, cost, allowance);
  if (typeof plan === 'string') return plan;
  // The next step would be affordable with rations: say so.
  const at = plan.steps.length, from = at ? route[at - 1]! : army.hex, up = route[at];
  if (plan.outOfPoints && up && !req.naval && state.hexes[up]?.terrain === 'mountains' && !fedToClimb(army, rules)) {
    const need = Math.max(1, armyFoodNeed(army, rules));
    const step = armyStepCost(state, { ...army, food: need }, from, up, rules);
    if (step !== null && (plan.steps[at - 1]?.cost ?? 0) + step * (req.evasive ? 2 : 1) <= allowance) {
      return { ...plan, allowance, route, hungry: `needs ${need} food to climb the mountain at ${hexLabel(up)} (carries ${army.food})` };
    }
  }
  return { ...plan, allowance, route };
}
