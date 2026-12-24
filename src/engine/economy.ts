/**
 * Economy: production, taxes, upkeep, starvation/insolvency, market orders.
 * All numbers come from rules.json (production, troops.upkeep, economy, market).
 *
 * Economy phase pipeline (phase "economy"):
 *   1. market_buy / market_sell orders (RNG-shuffled; buying is limited by market stock)
 *   2. handler "economy.upkeep" (after, priority 0): per nation — tax loyalty drift,
 *      PC production + taxes, gold upkeep, insolvency consequences, summary report
 *      (army food/starvation is the "command.supply" handler, priority 10, orders/command.ts)
 *   3. handler "economy.market" (after, priority 100): market stock reversion + new prices
 */
import { marketFactor } from './abilities';
import { armyTroopCount, capitalOf, pcAt } from './state';
import { areHostile } from './movement';
import { nationSide } from './odds';
import { addStores, ensurePcStores, missingStores, receivingPc, syncNationResources, takeStores, leftAfterSales } from './stores';
import { buyCost, sellProceeds, updateMarket } from './market';
import { armyFoodCapacity } from './army';
import type { EngineModule, OrderDefinition, OrderExecContext, TurnContext } from './orders/registry';
import {
  PHASES,
  RESOURCE_KINDS,
  TROOP_TYPES,
  type Phase,
  type Army,
  type Character,
  type GameState,
  type Nation,
  type NationId,
  type Order,
  type PopulationCenter,
  type ResourceKind,
  type Resources,
  type RulesConfig,
  resourceName,
} from './types';

const emptyResources = (): Resources => ({ food: 0, timber: 0, ore: 0, mounts: 0, leather: 0, rare: 0 });
const clampPct = (v: number): number => Math.max(0, Math.min(100, v));

import { armyUpkeepFactor, darkBenefits, fortUpkeepFactor } from './balance';
import { collapseNation } from './victory';
import { climateAt } from './calendar';

/** Gold (taxes + mine), the mined part of it, and the goods one PC yields per turn at a given tax rate. */
export function pcProduction(state: GameState, pc: PopulationCenter, taxRate: number, rules: RulesConfig): { gold: number; mined: number; resources: Resources } {
  const terrain = state.hexes[pc.hex]?.terrain;
  const mods = terrain ? rules.production.terrainModifiers[terrain] ?? {} : {};
  const climate = climateAt(state, state.hexes[pc.hex]!);
  const base = rules.production.resources, share = rules.production.percentBySize[pc.size] / 100;
  const resources = emptyResources();
  // Under siege this turn (Siege 260 or an assault): no tax revenue, no products.
  if (pc.siegedTurn === state.turn) return { gold: 0, mined: 0, resources };
  for (const k of RESOURCE_KINDS) {
    resources[k] = Math.round((base[k] ?? 0) * share * (mods[k] ?? 1) * (pc.production?.[k] ?? 1) * (k === 'ore' || k === 'rare' ? climate.mineral : climate.organic) / 100);
  }
  const mined = Math.round(((terrain && rules.production.goldMine[terrain]) || 0) * climate.mineral / 100);
  return { gold: Math.round((rules.production.goldBySize[pc.size] * taxRate) / 100) + mined, mined, resources };
}

export interface NationIncome {
  /** Taxes and mines together. */
  gold: number;
  /** The part of `gold` that comes from mines. */
  mined: number;
  resources: Resources;
}

/** Total production of a nation's PCs (ids sorted for determinism). */
export function nationIncome(state: GameState, nationId: NationId, rules: RulesConfig): NationIncome {
  const nation = state.nations[nationId];
  const out: NationIncome = { gold: 0, mined: 0, resources: emptyResources() };
  if (!nation) return out;
  for (const pc of ownedPcs(state, nationId)) {
    const p = pcProduction(state, pc, nation.taxRate, rules);
    out.gold += p.gold;
    out.mined += p.mined;
    for (const k of RESOURCE_KINDS) out.resources[k] += p.resources[k];
  }
  return out;
}

/** Gold a character costs per turn: rules.economy.characterUpkeepPerSkillPoint per point of base skill. */
const spendCache = new WeakMap<GameState, Map<NationId, { sig: string; net: number }>>();

/**
 * Gold the nation may commit to orders: the treasury plus next turn's expected net income
 * (when rules allow it). Once the economy phase has run, income is already in the treasury.
 */
export function spendableGold(state: GameState, nationId: NationId, rules: RulesConfig, phase?: Phase): number {
  const n = state.nations[nationId];
  if (!n) return 0;
  if (!rules.economy.spendExpectedIncome || (phase && PHASES.indexOf(phase) >= PHASES.indexOf('economy'))) return n.gold;
  let pcs = 0, armies = 0, chars = 0;
  for (const pc of Object.values(state.pcs)) if (pc.nationId === nationId) pcs++;
  for (const a of Object.values(state.armies)) if (a.nationId === nationId) armies += armyTroopCount(a);
  for (const c of Object.values(state.characters)) if (c.nationId === nationId && c.status !== 'dead') chars++;
  const sig = `${state.turn}|${n.taxRate}|${pcs}|${armies}|${chars}`;
  const cache = spendCache.get(state) ?? new Map();
  spendCache.set(state, cache);
  let hit = cache.get(nationId);
  if (hit?.sig !== sig) {
    hit = { sig, net: nationIncome(state, nationId, rules).gold - nationUpkeep(state, nationId, rules).gold };
    cache.set(nationId, hit);
  }
  return n.gold + Math.max(0, hit.net);
}

/** "costs X gold, treasury has Y (+Z expected)" when `cost` exceeds what can be spent, else null. */
export function goldShort(state: GameState, nationId: NationId, cost: number, rules: RulesConfig, phase?: Phase): string | null {
  const spend = spendableGold(state, nationId, rules, phase);
  if (cost <= spend) return null;
  const gold = state.nations[nationId]?.gold ?? 0;
  return `costs ${cost} gold, treasury has ${gold}${spend > gold ? ` (+${spend - gold} expected)` : ''}`;
}

export function characterUpkeep(c: Character, rules: RulesConfig): number {
  const r = c.ranks;
  return (r.command + r.agent + r.emissary + r.mage) * rules.economy.characterUpkeepPerSkillPoint;
}

/** A bankrupt nation's turn: nothing is paid or earned; loyalty and morale drain away. */
function runCollapse(ctx: TurnContext, nationId: NationId): void {
  const { state, rules } = ctx;
  const k = rules.economy.collapse;
  for (const pc of ownedPcs(state, nationId)) pc.loyalty = clampPct(pc.loyalty - k.pcLoyaltyLoss);
  let deserted = 0;
  for (const a of ownedArmies(state, nationId)) {
    a.morale = clampPct(a.morale - k.armyMoraleLoss);
    deserted += desert(a, a.morale <= 0 ? 100 : k.desertionPercent);
  }
  ctx.report(nationId, { category: 'economy', text: `Bankrupt: PC loyalty -${k.pcLoyaltyLoss}, army morale -${k.armyMoraleLoss}, ${deserted} troops deserted.`, data: { bankrupt: true, deserted } });
}

export interface NationUpkeep {
  gold: number;
  characters: number;
  docks: number;
  armies: number;
  navy: number;
  fortifications: number;
}

/**
 * Per-turn gold upkeep: characters (active/hidden, already in play — not those
 * named this turn), troops, ships, PC fortifications. Troop FOOD is not part of
 * it: armies eat carried food / stores at own PCs (orders/command.ts runArmySupply).
 */
export function nationUpkeep(state: GameState, nationId: NationId, rules: RulesConfig): NationUpkeep {
  const u: NationUpkeep = { gold: 0, characters: 0, docks: 0, armies: 0, navy: 0, fortifications: 0 };
  for (const c of Object.values(state.characters)) {
    // Hostages are still paid for by their own nation (rulebook).
    if (c.nationId === nationId && c.status !== 'dead' && c.createdTurn <= state.turn) u.characters += characterUpkeep(c, rules);
  }
  for (const a of ownedArmies(state, nationId)) {
    for (const t of TROOP_TYPES) {
      const n = a.troops[t]?.count ?? 0;
      u.armies += n * rules.troops.upkeep[t].gold;
    }
    if (a.navy) u.navy += a.navy.warships * rules.economy.navyUpkeep.warships + a.navy.transports * rules.economy.navyUpkeep.transports;
  }
  for (const pc of ownedPcs(state, nationId)) {
    u.fortifications += rules.economy.fortificationUpkeep[pc.fortification];
    u.docks += rules.economy.docksUpkeep[pc.docks] ?? 0;
  }
  u.armies = Math.round(u.armies * armyUpkeepFactor(state, nationId, rules));
  u.fortifications = Math.round(u.fortifications * fortUpkeepFactor(state, nationId, rules));
  for (const ships of Object.values(state.anchoredShips?.[nationId] ?? {})) {
    u.navy += ships.warships * rules.economy.navyUpkeep.warships + ships.transports * rules.economy.navyUpkeep.transports;
  }
  u.gold = u.characters + u.armies + u.navy + u.fortifications + u.docks;
  return u;
}

/** Extra gold for bot nations by difficulty (rules.ai.difficulty[d].incomeBonusPercent); 0 for the player. */
export function botIncomeBonus(nation: Nation, gold: number, rules: RulesConfig): number {
  if (nation.isPlayer || !nation.ai) return 0;
  const pct = rules.ai?.difficulty?.[nation.ai.difficulty]?.incomeBonusPercent ?? 0;
  return Math.round((gold * pct) / 100);
}

/** Loyalty change per turn caused by the tax rate (negative above the default rate). */
export function taxLoyaltyDelta(taxRate: number, rules: RulesConfig): number {
  return Math.round(((rules.production.defaultTaxRate - taxRate) / rules.economy.taxLoyaltyStep) * rules.production.loyaltyPerTaxStep);
}

export function ownedPcs(state: GameState, nationId: NationId): PopulationCenter[] {
  return Object.keys(state.pcs)
    .sort()
    .map((id) => state.pcs[id]!)
    .filter((pc) => pc.nationId === nationId);
}

function ownedArmies(state: GameState, nationId: NationId): Army[] {
  return Object.keys(state.armies)
    .sort()
    .map((id) => state.armies[id]!)
    .filter((a) => a.nationId === nationId);
}

/** Remove `pct` percent (floored per stack) of an army's troops; returns units lost. */
export function desert(army: Army, pct: number): number {
  let lost = 0;
  for (const t of TROOP_TYPES) {
    const st = army.troops[t];
    if (!st) continue;
    const n = Math.floor((st.count * pct) / 100);
    st.count -= n;
    lost += n;
    if (st.count <= 0) delete army.troops[t];
  }
  return lost;
}

/** Economy step for one nation (mutates ctx.state, writes the nation's report entries). */
export function runNationEconomy(ctx: TurnContext, nationId: NationId): void {
  const { state, rules } = ctx;
  const nation = state.nations[nationId]!;
  const pcs = ownedPcs(state, nationId);
  if (nation.collapsedTurn !== undefined) return runCollapse(ctx, nationId);
  // Balanced Dark Servants lose less loyalty to taxes.
  const taxPain = darkBenefits(state, nationId) ? rules.economy.balancedDarkTaxLoyaltyFactorPercent / 100 : 1;
  const raw = taxLoyaltyDelta(nation.taxRate, rules);
  const delta = raw < 0 ? Math.round(raw * taxPain) : raw;
  if (delta !== 0) for (const pc of pcs) pc.loyalty = clampPct(pc.loyalty + delta);

  const income = nationIncome(state, nationId, rules);
  income.gold += botIncomeBonus(nation, income.gold, rules);
  nation.gold += income.gold;
  // Each PC stores what it produces.
  for (const pc of pcs) addStores(state, pc, pcProduction(state, pc, nation.taxRate, rules).resources);

  const upkeep = nationUpkeep(state, nationId, rules);
  nation.gold -= upkeep.gold;

  const e = rules.economy;
  const armies = ownedArmies(state, nationId);
  // Rulebook H-2: a shortfall forces the tax rate up and the extra tax is collected at once; each
  // raise costs loyalty like a voluntary one. Forced above 100% the nation is eliminated.
  if (nation.gold < 0 && e.forcedTaxRise) {
    const perPoint = pcs.reduce((n, pc) => n + (pc.siegedTurn === state.turn ? 0 : rules.production.goldBySize[pc.size]), 0) / 100;
    const deficit = -nation.gold;
    const raise = perPoint > 0 ? Math.ceil(deficit / perPoint) : Infinity;
    const old = nation.taxRate;
    if (old + raise > 100) {
      nation.taxRate = 100;
      nation.gold = 0;
      collapseNation(ctx, nationId, `bankrupt, ${deficit} gold short of its upkeep even at 100% tax`);
      return;
    }
    nation.taxRate = old + raise;
    nation.gold = Math.max(0, nation.gold + Math.ceil(raise * perPoint));
    const loss = Math.round((raise / e.taxLoyaltyStep) * rules.production.loyaltyPerTaxStep * e.forcedTaxLoyaltyFactor * taxPain);
    for (const pc of pcs) pc.loyalty = clampPct(pc.loyalty - loss);
    ctx.report(nationId, {
      category: 'economy',
      text: `Treasury short ${deficit} gold: tax rate forced up from ${old}% to ${nation.taxRate}% to pay upkeep (PC loyalty -${loss}).`,
      hexes: pcs.map((p) => p.hex),
      data: { insolvent: true, deficit, forcedTaxFrom: old, forcedTaxTo: nation.taxRate },
    });
  }
  if (nation.gold < 0) {
    const deficit = -nation.gold;
    nation.gold = 0;
    let lost = 0;
    for (const pc of pcs) pc.loyalty = clampPct(pc.loyalty - e.insolvencyLoyaltyLoss);
    for (const a of armies) {
      lost += desert(a, e.insolvencyDesertionPercent);
      a.morale = clampPct(a.morale - e.insolvencyMoraleLoss);
    }
    ctx.report(nationId, {
      category: 'economy',
      text: `Treasury could not pay upkeep (short ${deficit} gold): PC loyalty -${e.insolvencyLoyaltyLoss}, ${lost} troops deserted.`,
      hexes: [...pcs.map((p) => p.hex), ...armies.map((a) => a.hex)],
      data: { insolvent: true, deficit, deserted: lost },
    });
  }
  const data: Record<string, number> = {
    incomeGold: income.gold,
    upkeepGold: upkeep.gold,
    upkeepCharacters: upkeep.characters,
    upkeepArmies: upkeep.armies,
    upkeepNavy: upkeep.navy,
    upkeepFortifications: upkeep.fortifications,
    taxRate: nation.taxRate,
    loyaltyDelta: delta,
    gold: nation.gold,
  };
  for (const k of RESOURCE_KINDS) {
    data[`income_${k}`] = income.resources[k];
    data[`stock_${k}`] = nation.resources[k];
  }
  const res = RESOURCE_KINDS.filter((k) => income.resources[k] > 0).map((k) => `${income.resources[k]} ${resourceName(k)}`);
  ctx.report(nationId, {
    category: 'economy',
    text:
      `Income ${income.gold} gold${res.length ? `, ${res.join(', ')}` : ''} from ${pcs.length} PCs at ${nation.taxRate}% tax. ` +
      `Upkeep ${upkeep.gold} gold. Treasury ${nation.gold} gold.`,
    data,
  });
}

// ---------------------------------------------------------------------------
// Market orders
// ---------------------------------------------------------------------------

const resourceParam = { name: 'resource', type: 'enum', values: RESOURCE_KINDS, label: 'Resource' } as const;
const amountParam = { name: 'amount', type: 'number', integer: true, min: 1, label: 'Amount' } as const;
const res = (v: unknown): ResourceKind => v as ResourceKind;
const amt = (v: unknown): number => (typeof v === 'number' ? v : 0);

/** Where food goes for a character with an army: its baggage (rulebook 310/315, the default for food bought) or the stores. */
export const FOOD_TO = ['army', 'pc'] as const;
const foodToParam = { name: 'foodTo', type: 'enum', values: FOOD_TO, optional: true, label: 'Food goes to' } as const;

/** The army that would take food delivered at `hex` through this character: its own, standing there. */
export function foodArmy(state: GameState, c: Character, hex = c.hex): Army | undefined {
  const army = c.armyId ? state.armies[c.armyId] : undefined;
  return army && army.hex === hex ? army : undefined;
}

/** Put delivered food in the baggage as far as it fits; returns how much was loaded. */
function loadFood(ctx: OrderExecContext, army: Army | undefined, qty: number): number {
  if (!army) return 0;
  const n = Math.max(0, Math.min(qty, armyFoodCapacity(army, ctx.rules) - army.food));
  army.food += n;
  return n;
}
const loadBoughtFood = (ctx: OrderExecContext, order: Order, qty: number): number =>
  order.params.resource === 'food' && order.params.foodTo !== 'pc' ? loadFood(ctx, foodArmy(ctx.state, ctx.character), qty) : 0;
const foodSplit = (ctx: OrderExecContext, loaded: number, qty: number, store?: PopulationCenter): string =>
  loaded ? `, ${loaded < qty ? `${loaded} ` : ''}loaded by the army of ${ctx.state.characters[foodArmy(ctx.state, ctx.character)!.commanderId]?.name ?? 'ours'}${loaded < qty && store ? ` and the rest stored at ${store.name}` : ''}` : '';

const marketBuy: OrderDefinition = {
  code: 'market_buy',
  // Rulebook 31x/32x run before recruiting (400s) and Hire Army (770): goods bought here can be used this turn.
  phase: 'admin',
  priority: 50,
  name: 'Buy at Market',
  description: 'Automatic. Buy a resource from the caravans at the posted price. Market stock limits the amount. Food bought by a character with an army goes to that army, as much as it can carry, or to the stores here if you say so.',
  allowDuplicate: true,
  params: [resourceParam, amountParam, foodToParam],
  validate({ state, nationId, character, rules, turn }, order) {
    if (pcAt(state, character.hex)?.nationId !== nationId) return ['Caravan trade requires a population centre of your nation here.'];
    const k = res(order.params.resource);
    const cost = Math.ceil(buyCost(state.market, k, amt(order.params.amount)) * marketFactor(state, nationId, 'buy'));
    const short = goldShort(state, nationId, cost, rules, turn?.phase);
    return short ? [short] : [];
  },
  execute(ctx, order) {
    const k = res(order.params.resource);
    const m = ctx.state.market;
    const qty = Math.min(amt(order.params.amount), m.stock[k]);
    if (qty <= 0) return { success: false, text: `The market has no ${resourceName(k)} left.` };
    const cost = Math.ceil(buyCost(m, k, qty) * marketFactor(ctx.state, ctx.nationId, 'buy'));
    const nation = ctx.state.nations[ctx.nationId]!;
    nation.gold -= cost;
    const store = receivingPc(ctx.state, ctx.nationId, ctx.character.hex);
    const loaded = loadBoughtFood(ctx, order, qty);
    if (store && qty > loaded) addStores(ctx.state, store, { [k]: qty - loaded });
    m.stock[k] -= qty;
    const partial = qty < amt(order.params.amount) ? ` (only ${qty} available)` : '';
    return { success: true, text: `Bought ${qty} ${resourceName(k)} for ${cost} gold${partial}${foodSplit(ctx, loaded, qty, store)}.`, data: { resource: k, amount: qty, gold: cost } };
  },
};

/** A PC is under siege while an army of a hostile nation with troops stands in its hex, or when it was besieged/assaulted this turn. An army of its own side never besieges it, however cold their relations. */
export function pcUnderSiege(state: GameState, pc: PopulationCenter, rules: RulesConfig): boolean {
  if (!pc.nationId) return false;
  if (pc.siegedTurn === state.turn) return true;
  const side = nationSide(state, pc.nationId);
  return Object.values(state.armies).some((a) => a.hex === pc.hex && a.nationId !== pc.nationId && armyTroopCount(a) > 0 &&
    (!side || nationSide(state, a.nationId) !== side) && areHostile(state, a.nationId, pc.nationId!, rules));
}

const soldOut = (k: ResourceKind, left: number, where: string, sellers: string[]): string =>
  `${left > 0 ? `Only ${left}` : 'No'} ${resourceName(k)} left to sell at ${where}: ${sellers.join(' and ')} already ${sellers.length > 1 ? 'sell' : 'sells'} the rest.`;

const marketSell: OrderDefinition = {
  code: 'market_sell',
  // Rulebook 31x/32x run before recruiting (400s) and Hire Army (770): goods bought here can be used this turn.
  phase: 'admin',
  priority: 50,
  name: 'Sell at Market',
  description: 'Automatic. Sell one product from this population centre\'s stores to the caravans at the market price. Not while the PC is under siege.',
  allowDuplicate: true,
  params: [resourceParam, amountParam],
  validate({ state, rules, nationId, character, turn }, order) {
    const here = pcAt(state, character.hex);
    if (here?.nationId !== nationId) return ['Caravan trade requires a population centre of your nation here.'];
    if (pcUnderSiege(state, here, rules)) return [`${here.name} is under siege.`];
    const k = res(order.params.resource);
    if (!turn) {
      const { left, sellers } = leftAfterSales(state, here, k, order);
      if (sellers.length && amt(order.params.amount) > left) return [soldOut(k, left, here.name, sellers)];
    }
    const miss = missingStores(state, nationId, character.hex, { [k]: amt(order.params.amount) }, rules);
    return miss.length ? [`not enough: ${miss.join(', ')}`] : [];
  },
  execute(ctx, order) {
    const k = res(order.params.resource);
    const qty = amt(order.params.amount);
    const m = ctx.state.market;
    const gold = Math.floor(sellProceeds(ctx.rules, m, k, qty) * marketFactor(ctx.state, ctx.nationId, 'sell'));
    const nation = ctx.state.nations[ctx.nationId]!;
    takeStores(ctx.state, ctx.nationId, ctx.character.hex, { [k]: qty }, ctx.rules);
    nation.gold += gold;
    m.stock[k] += qty;
    return { success: true, text: `Sold ${qty} ${resourceName(k)} for ${gold} gold.`, data: { resource: k, amount: qty, gold } };
  },
};

/**
 * Gold a nation would still lack at the end of this turn after selling every good it may sell
 * (PCs under siege cannot) and taxing at the highest rate. 0 = it can get through on its own.
 */
export function unavoidableShortfall(state: GameState, nationId: NationId, rules: RulesConfig): number {
  const nation = state.nations[nationId];
  if (!nation) return 0;
  const open = ownedPcs(state, nationId).filter((pc) => !pcUnderSiege(state, pc, rules));
  const sales = RESOURCE_KINDS.reduce((sum, k) => sum + Math.floor(
    sellProceeds(rules, state.market, k, open.reduce((n, pc) => n + (pc.stores?.[k] ?? 0), 0)) * marketFactor(state, nationId, 'sell')), 0);
  const income = ownedPcs(state, nationId).reduce((sum, pc) => sum + pcProduction(state, pc, rules.economy.maxTaxRate, rules).gold, 0);
  return Math.max(0, nationUpkeep(state, nationId, rules).gold - nation.gold - sales - income - botIncomeBonus(nation, income, rules));
}

const percentParam = { name: 'percent', type: 'number', integer: true, min: 1, max: 100, label: 'Percent of stores' } as const;

const nationSell: OrderDefinition = {
  code: 'nation_sell',
  // Rulebook 31x/32x run before recruiting (400s) and Hire Army (770): goods bought here can be used this turn.
  phase: 'admin',
  priority: 50,
  allowDuplicate: true,
  name: 'Nation Sell to Caravans',
  description: 'Automatic. From the capital, every one of our population centres not under siege sells this percentage of its stores of one product at the market price.',
  params: [resourceParam, percentParam],
  validate({ state, nationId, character, turn }, order) {
    const here = pcAt(state, character.hex);
    if (here?.nationId !== nationId || !here.capital) return ['Must be given at your own capital.'];
    if (turn) return [];
    const k = res(order.params.resource);
    const after = ownedPcs(state, nationId).map((pc) => leftAfterSales(state, pc, k, order));
    const sellers = [...new Set(after.flatMap((x) => x.sellers))];
    return sellers.length && after.every((x) => x.left <= 0) ? [soldOut(k, 0, 'your population centres', sellers)] : [];
  },
  execute(ctx, order) {
    const k = res(order.params.resource);
    const pct = Math.max(1, Math.min(100, amt(order.params.percent)));
    let qty = 0;
    let pcs = 0;
    for (const pc of Object.values(ctx.state.pcs).filter((p) => p.nationId === ctx.nationId).sort((a, b) => (a.id < b.id ? -1 : 1))) {
      if (pcUnderSiege(ctx.state, pc, ctx.rules)) continue;
      const n = Math.floor(((pc.stores?.[k] ?? 0) * pct) / 100);
      if (n <= 0) continue;
      pc.stores![k] = (pc.stores![k] ?? 0) - n;
      qty += n;
      pcs++;
    }
    if (qty <= 0) return { success: false, text: `No ${resourceName(k)} to sell.` };
    const m = ctx.state.market;
    const gold = Math.floor(sellProceeds(ctx.rules, m, k, qty) * marketFactor(ctx.state, ctx.nationId, 'sell'));
    ctx.state.nations[ctx.nationId]!.gold += gold;
    m.stock[k] += qty;
    syncNationResources(ctx.state);
    return { success: true, text: `Sold ${qty} ${resourceName(k)} (${pct}% from ${pcs} population centres) for ${gold} gold.`, data: { resource: k, amount: qty, gold } };
  },
};

// ---------------------------------------------------------------------------
// Transports (947 Nation Transport, 948 Transport by Caravans)
// ---------------------------------------------------------------------------

/** Units moved and units lost to the fee when `qty` leaves a store holding `stock`: the fee is taken extra if available, otherwise out of the amount. */
export function withFee(qty: number, stock: number, feePercent: number): { taken: number; delivered: number; fee: number } {
  const fee = Math.ceil((qty * feePercent) / 100);
  return stock >= qty + fee ? { taken: qty + fee, delivered: qty, fee } : { taken: qty, delivered: qty - fee, fee };
}

const atOwnCapital = (state: GameState, nationId: NationId, hex: string | null): boolean => {
  const here = hex ? pcAt(state, hex) : undefined;
  return here?.nationId === nationId && here.capital;
};

const nationTransport: OrderDefinition = {
  code: 'nation_transport',
  phase: 'economy',
  name: 'Nation Transport',
  description: 'Automatic. From the capital, every other population centre of ours not under siege sends this percentage of its stores of one product to the destination. A fee is added if we can pay it, otherwise it comes out of the amount. Not gold.',
  allowDuplicate: true,
  params: [{ name: 'pcId', type: 'pcId', owner: 'own', label: 'Destination' }, resourceParam, percentParam, foodToParam],
  validate({ state, rules, nationId, character }, order) {
    if (!atOwnCapital(state, nationId, character.hex)) return ['Must be given at your own capital.'];
    const dest = state.pcs[String(order.params.pcId)];
    if (dest && pcUnderSiege(state, dest, rules)) return [`${dest.name} is under siege.`];
    return [];
  },
  execute(ctx, order) {
    const dest = ctx.state.pcs[String(order.params.pcId)]!;
    const k = res(order.params.resource);
    const pct = Math.max(1, Math.min(100, amt(order.params.percent)));
    const feePct = ctx.rules.economy.transport.feePercent;
    let delivered = 0;
    let fees = 0;
    let pcs = 0;
    for (const pc of Object.values(ctx.state.pcs).filter((p) => p.nationId === ctx.nationId && p.id !== dest.id).sort((a, b) => (a.id < b.id ? -1 : 1))) {
      if (pcUnderSiege(ctx.state, pc, ctx.rules)) continue;
      const stock = pc.stores?.[k] ?? 0;
      const qty = Math.floor((stock * pct) / 100);
      if (qty <= 0) continue;
      const m = withFee(qty, stock, feePct);
      pc.stores![k] = stock - m.taken;
      delivered += m.delivered;
      fees += m.fee;
      pcs++;
    }
    if (delivered <= 0) return { success: false, text: `No ${resourceName(k)} could be sent to ${dest.name}.` };
    const loaded = k === 'food' && order.params.foodTo === 'army' ? loadFood(ctx, foodArmy(ctx.state, ctx.character, dest.hex), delivered) : 0;
    addStores(ctx.state, dest, { [k]: delivered - loaded });
    syncNationResources(ctx.state);
    return { success: true, text: `${delivered} ${resourceName(k)} from ${pcs} population centres arrived at ${dest.name} (fee ${fees})${foodSplit(ctx, loaded, delivered, dest)}.`, hexes: [dest.hex], data: { resource: k, amount: delivered, fee: fees } };
  },
};

/** Nations we never trade with: sworn to the other side, or hostile either way. */
export function isTradeEnemy(state: GameState, a: NationId, b: NationId, rules: RulesConfig): boolean {
  if (a === b) return false;
  const ours = nationSide(state, a), theirs = nationSide(state, b);
  return (!!ours && !!theirs && ours !== theirs) || areHostile(state, a, b, rules);
}

/** Why no gold can pass between two nations now ('' = it can): it travels capital to capital, and neither may be under siege. */
export function goldRouteBlock(state: GameState, from: NationId, to: NationId, rules: RulesConfig): string {
  if (isTradeEnemy(state, from, to, rules)) return `${state.nations[to]?.name ?? 'That nation'} is our enemy: we do not trade with them.`;
  for (const id of [from, to]) {
    const cap = capitalOf(state, id);
    const name = state.nations[id]?.name ?? 'That nation';
    if (!cap) return `${name} has no capital: gold travels from capital to capital.`;
    if (pcUnderSiege(state, cap, rules)) return `${cap.name}, capital of ${name}, is under siege: no gold can leave or reach it.`;
  }
  return '';
}

const caravanTransport: OrderDefinition = {
  code: 'caravan_transport',
  phase: 'economy',
  name: 'Transport by Caravans',
  description: 'Automatic. Caravans carry an amount of one product from one of our population centres to any other, ours or another nation\'s, but never to an enemy. Give it at the capital or at the origin. Gold goes only from our capital to another nation\'s capital and must be ordered at our capital. Neither place may be under siege. Food sent to the place where an army of the character stands can go straight to that army. A fee is added if we can pay it, otherwise it comes out of the amount.',
  allowDuplicate: true,
  params: [
    { name: 'fromPcId', type: 'pcId', owner: 'own', label: 'Origin' },
    { name: 'pcId', type: 'pcId', label: 'Destination' },
    { name: 'resource', type: 'enum', values: ['gold', ...RESOURCE_KINDS], label: 'Product' },
    amountParam,
    foodToParam,
  ],
  validate({ state, rules, nationId, character }, order) {
    const from = state.pcs[String(order.params.fromPcId)];
    const dest = state.pcs[String(order.params.pcId)];
    if (!from || !dest) return [];
    if (from.id === dest.id) return ['Origin and destination must differ.'];
    const k = String(order.params.resource);
    const capital = atOwnCapital(state, nationId, character.hex);
    if (!capital && character.hex !== from.hex) return ['Must be given at your capital or at the origin population centre.'];
    if (!dest.nationId) return ['The destination belongs to no nation.'];
    if (isTradeEnemy(state, nationId, dest.nationId, rules)) return [`${state.nations[dest.nationId]?.name ?? 'That nation'} is our enemy: we do not trade with them.`];
    if (k === 'gold') {
      if (!capital) return ['Gold can only be sent from the capital.'];
      if (!from.capital || !dest.capital) return ['Gold travels only from capital to capital.'];
      const blocked = goldRouteBlock(state, nationId, dest.nationId, rules);
      if (blocked) return [blocked];
    }
    for (const pc of [from, dest]) if (pcUnderSiege(state, pc, rules)) return [`${pc.name} is under siege.`];
    const n = amt(order.params.amount);
    if (dest.hidden && dest.nationId !== nationId) {
      if (k !== 'gold') return [`${dest.name} is hidden: only gold can be sent there.`];
      if (n < rules.economy.transport.hiddenGoldMin) return [`${dest.name} is hidden: send at least ${rules.economy.transport.hiddenGoldMin} gold.`];
    }
    if (k === 'gold') return n > state.nations[nationId]!.gold ? [`the treasury has only ${state.nations[nationId]!.gold} gold`] : [];
    const have = from.stores?.[k as ResourceKind] ?? 0;
    return n > have ? [`${from.name} has only ${have} ${resourceName(k)}`] : [];
  },
  execute(ctx, order) {
    const from = ctx.state.pcs[String(order.params.fromPcId)]!;
    const dest = ctx.state.pcs[String(order.params.pcId)]!;
    const k = String(order.params.resource);
    const qty = amt(order.params.amount);
    const feePct = ctx.rules.economy.transport.feePercent;
    const to = dest.nationId!;
    const sender = ctx.state.nations[ctx.nationId]!;
    let m: { taken: number; delivered: number; fee: number };
    let loaded = 0;
    if (k === 'gold') {
      if (qty > sender.gold) return { success: false, text: `The treasury holds only ${sender.gold} gold.` };
      m = withFee(qty, sender.gold, feePct);
      sender.gold -= m.taken;
      ctx.state.nations[to]!.gold += m.delivered;
    } else {
      const r = k as ResourceKind;
      const stock = from.stores?.[r] ?? 0;
      if (qty > stock) return { success: false, text: `${from.name} holds only ${stock} ${r}.` };
      m = withFee(qty, stock, feePct);
      from.stores![r] = stock - m.taken;
      // The stores are the rule (948); the army takes it only when told to.
      if (r === 'food' && order.params.foodTo === 'army') loaded = loadFood(ctx, foodArmy(ctx.state, ctx.character, dest.hex), m.delivered);
      addStores(ctx.state, dest, { [r]: m.delivered - loaded });
      syncNationResources(ctx.state);
    }
    const where = k === 'gold' ? `the treasury of ${ctx.state.nations[to]!.name}` : `${dest.name}`;
    if (to !== ctx.nationId) {
      ctx.report(to, { category: 'economy', text: `Caravans from ${sender.name} delivered ${m.delivered} ${resourceName(k)} to ${k === 'gold' ? 'our treasury' : dest.name}.`, hexes: [dest.hex], data: { received: true, from: ctx.nationId, resource: k, amount: m.delivered } });
    }
    return { success: true, text: `Caravans delivered ${m.delivered} ${resourceName(k)} from ${from.name} to ${where} (fee ${m.fee})${foodSplit(ctx, loaded, m.delivered, dest)}.`, hexes: [from.hex, dest.hex], data: { resource: k, amount: m.delivered, fee: m.fee, nationId: to } };
  },
};

const activeNations = (state: GameState): NationId[] =>
  Object.keys(state.nations)
    .sort()
    .filter((id) => !state.nations[id]!.eliminated);

export const economyModule: EngineModule = {
  id: 'economy',
  orders: [marketBuy, marketSell, nationSell, nationTransport, caravanTransport],
  phaseHandlers: [
    {
      // PCs may have changed hands since the last economy phase: re-derive national totals from PC stores.
      id: 'economy.stores',
      phase: 'economy',
      stage: 'before',
      priority: -100,
      run(ctx) {
        ensurePcStores(ctx.state, ctx.rules);
        syncNationResources(ctx.state);
      },
    },
    {
      id: 'economy.stores.final',
      phase: 'ranks',
      stage: 'after',
      priority: 1000,
      run(ctx) {
        syncNationResources(ctx.state);
      },
    },
    {
      id: 'economy.upkeep',
      phase: 'economy',
      stage: 'after',
      priority: 0,
      run(ctx) {
        for (const id of activeNations(ctx.state)) runNationEconomy(ctx, id);
      },
    },
    {
      id: 'economy.market',
      phase: 'economy',
      stage: 'after',
      priority: 100,
      run(ctx) {
        ctx.state.market.previous = { ...ctx.state.market.prices };
        updateMarket(ctx.rules, ctx.state.market);
        const prices = ctx.state.market.prices;
        const data: Record<string, number> = {};
        for (const k of RESOURCE_KINDS) data[`price_${k}`] = prices[k];
        const text = `Market prices next turn (gold/unit): ${RESOURCE_KINDS.map((k) => `${resourceName(k)} ${prices[k].toFixed(2)}`).join(', ')}.`;
        for (const id of activeNations(ctx.state)) ctx.report(id, { category: 'economy', text, data: { ...data } });
      },
    },
  ],
};
