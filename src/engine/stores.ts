/**
 * Per-PC resource stores. Resources (food, timber, ore, ...) are kept at the
 * population centre that produced or received them (`PopulationCenter.stores`);
 * `Nation.resources` is only the cached sum over the nation's PCs (kept in step
 * by every helper here and re-synced by the economy handlers, e.g. after PCs
 * change hands). Gold stays nation-wide.
 *
 * Spending (`takeStores`) uses the stores of the PC where the action happens.
 * With rules.economy.localStores false, a shortfall there is made up from the
 * nation's other PCs, nearest first.
 */
import { pcProduction } from './economy';
import { distanceIds } from './hex';
import { capitalOf, pcAt } from './state';
import { RESOURCE_KINDS, type GameState, type HexId, type NationId, type Order, type PopulationCenter, type ResourceKind, type Resources, type RulesConfig } from './types';

type Amounts = Partial<Record<ResourceKind, number>>;

/** The nation's PCs, ids sorted. */
export function ownPcs(state: GameState, nationId: NationId): PopulationCenter[] {
  return Object.keys(state.pcs).sort().map((id) => state.pcs[id]!).filter((pc) => pc.nationId === nationId);
}

/** Amount of one resource stored at a PC. */
export function storeOf(pc: PopulationCenter | undefined, k: ResourceKind): number {
  return pc?.stores?.[k] ?? 0;
}

/** Recompute every nation's resources from its PCs' stores (nations without PCs hold nothing). */
export function syncNationResources(state: GameState): void {
  for (const n of Object.values(state.nations)) {
    const sum: Resources = { food: 0, timber: 0, ore: 0, mounts: 0, leather: 0, rare: 0 };
    for (const pc of ownPcs(state, n.id)) for (const k of RESOURCE_KINDS) sum[k] += storeOf(pc, k);
    n.resources = sum;
  }
}

/**
 * Give PCs their initial stores: for nations whose PCs have none yet, split the
 * nation's resources among its PCs in proportion to what each PC produces
 * (the capital, else the first PC, takes what nobody produces and rounding
 * remainders). Idempotent; used by new games and save migration.
 */
export function ensurePcStores(state: GameState, rules: RulesConfig): void {
  for (const n of Object.values(state.nations)) {
    const pcs = ownPcs(state, n.id);
    if (!pcs.length || pcs.some((pc) => pc.stores)) continue;
    const home = capitalOf(state, n.id) ?? pcs[0]!;
    const output = pcs.map((pc) => pcProduction(state, pc, 0, rules).resources);
    for (const pc of pcs) pc.stores = {};
    for (const k of RESOURCE_KINDS) {
      const total = Math.max(0, Math.floor(n.resources[k] ?? 0));
      const weight = output.reduce((s, o) => s + o[k], 0);
      let given = 0;
      if (weight > 0) {
        pcs.forEach((pc, i) => {
          const share = Math.floor((total * output[i]![k]) / weight);
          if (share > 0) pc.stores![k] = share;
          given += share;
        });
      }
      if (total - given > 0) home.stores![k] = (home.stores![k] ?? 0) + total - given;
    }
  }
  syncNationResources(state);
}

/** The PC that receives goods for a nation at `hex`: an own PC there, else the capital, else the first own PC. */
export function receivingPc(state: GameState, nationId: NationId, hex: HexId | null): PopulationCenter | undefined {
  const here = hex ? pcAt(state, hex) : undefined;
  if (here?.nationId === nationId) return here;
  return capitalOf(state, nationId) ?? ownPcs(state, nationId)[0];
}

/** Add resources to a PC's stores (and the owner's cached total). */
export function addStores(state: GameState, pc: PopulationCenter, amounts: Amounts): void {
  pc.stores ??= {};
  const nation = pc.nationId ? state.nations[pc.nationId] : undefined;
  for (const k of RESOURCE_KINDS) {
    const q = amounts[k] ?? 0;
    if (!q) continue;
    pc.stores[k] = Math.max(0, (pc.stores[k] ?? 0) + q);
    if (nation) nation.resources[k] = Math.max(0, nation.resources[k] + q);
  }
}

/** PCs that may supply goods for an action at `hex`: the local own PC first, then (shared stores) the others nearest first. */
function suppliers(state: GameState, nationId: NationId, hex: HexId, rules: RulesConfig): PopulationCenter[] {
  const here = pcAt(state, hex);
  const local = here?.nationId === nationId ? [here] : [];
  if (rules.economy.localStores) return local;
  const others = ownPcs(state, nationId).filter((pc) => pc !== here)
    .sort((a, b) => distanceIds(hex, a.hex) - distanceIds(hex, b.hex) || a.id.localeCompare(b.id));
  return [...local, ...others];
}

/**
 * While orders are being written: what is left of a product at a PC after the sales the player has
 * already ordered (those listed before `order`, or all of them). Sales run before every other use of
 * the stores. Also says who sells it, for messages.
 */
export function leftAfterSales(state: GameState, pc: PopulationCenter, k: ResourceKind, order?: Order): { left: number; sellers: string[] } {
  let left = storeOf(pc, k);
  const sellers: string[] = [];
  for (const o of state.pendingOrders) {
    if (o === order) break;
    const c = state.characters[o.characterId];
    if (!c || c.nationId !== pc.nationId || o.params.resource !== k) continue;
    const sold = o.code === 'nation_sell' ? Math.floor((left * Math.min(100, Number(o.params.percent ?? 0))) / 100)
      : o.code === 'market_sell' && c.hex === pc.hex ? Math.min(left, Number(o.params.amount ?? 0)) : 0;
    if (sold <= 0) continue;
    left -= sold;
    sellers.push(c.name);
  }
  return { left, sellers };
}

/** How much of a resource the nation can spend at `hex`. */
export function availableStores(state: GameState, nationId: NationId, hex: HexId, k: ResourceKind, rules: RulesConfig): number {
  return suppliers(state, nationId, hex, rules).reduce((s, pc) => s + storeOf(pc, k), 0);
}

/** Resources missing to pay `amounts` at `hex` (empty = affordable), as text. */
export function missingStores(state: GameState, nationId: NationId, hex: HexId, amounts: Amounts, rules: RulesConfig): string[] {
  const out: string[] = [];
  const where = rules.economy.localStores ? (pcAt(state, hex)?.name ?? 'here') : 'your stores';
  for (const k of RESOURCE_KINDS) {
    const need = amounts[k] ?? 0;
    if (!need) continue;
    const have = availableStores(state, nationId, hex, k, rules);
    if (need > have) out.push(`${need} ${k} (${have} at ${where})`);
  }
  return out;
}

/** Take resources for an action at `hex` (local PC first). Returns what could not be taken (empty if all paid). */
export function takeStores(state: GameState, nationId: NationId, hex: HexId, amounts: Amounts, rules: RulesConfig): Amounts {
  const short: Amounts = {};
  const nation = state.nations[nationId];
  for (const k of RESOURCE_KINDS) {
    let rest = Math.max(0, amounts[k] ?? 0);
    for (const pc of suppliers(state, nationId, hex, rules)) {
      if (rest <= 0) break;
      const take = Math.min(rest, storeOf(pc, k));
      if (take <= 0) continue;
      pc.stores![k] = storeOf(pc, k) - take;
      if (nation) nation.resources[k] = Math.max(0, nation.resources[k] - take);
      rest -= take;
    }
    if (rest > 0) short[k] = rest;
  }
  return short;
}
