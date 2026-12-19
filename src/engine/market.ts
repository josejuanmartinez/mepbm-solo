/**
 * Shared resource market (pure math). All nations buy from / sell to one market
 * whose stock and prices live in `GameState.market`.
 *
 * Model (all numbers in rules.json "market"):
 *  - Prices are posted at the end of a turn and stay fixed while the next turn's
 *    orders resolve. Buying is limited by the market stock (orders resolve in
 *    RNG-shuffled order, so contested stock is allocated fairly).
 *  - After trading, stock drifts `stockReversionPercent` toward `targetStock`
 *    and prices are re-posted: price = basePrice * (targetStock / stock)^elasticity,
 *    clamped to [minPriceFactor, maxPriceFactor] * basePrice, rounded to whole gold within
 *    [minPrice, maxPrice]; the sell price is a whole number too (never below minPrice).
 *    Net selling (supply up) lowers prices, net buying raises them.
 */
import { RESOURCE_KINDS, type GameState, type MarketState, type NationId, type Resources, type ResourceKind, type RulesConfig } from './types';


/** Price formula for one resource given its stock. */
export function priceForStock(rules: RulesConfig, kind: ResourceKind, stock: number): number {
  const m = rules.market;
  const base = m.basePrice[kind];
  const raw = base * Math.pow(m.targetStock[kind] / Math.max(1, stock), m.elasticity);
  const p = Math.round(Math.min(base * m.maxPriceFactor, Math.max(base * m.minPriceFactor, raw)));
  return Math.min(m.maxPrice, Math.max(m.minPrice, p));
}

/** Market at game start. */
export function initialMarket(rules: RulesConfig): MarketState {
  const stock = {} as Resources;
  const prices = {} as Resources;
  for (const k of RESOURCE_KINDS) {
    stock[k] = Math.round((rules.market.targetStock[k] * rules.market.initialStockPercent) / 100);
    prices[k] = priceForStock(rules, k, stock[k]);
  }
  return { stock, prices };
}

/** Gold paid to buy `amount` units at the posted price. */
export function buyCost(market: MarketState, kind: ResourceKind, amount: number): number {
  return Math.ceil(amount * market.prices[kind]);
}

/** Whole-gold price the caravans pay per unit: the posted price minus the spread. */
export function sellPrice(rules: RulesConfig, market: MarketState, kind: ResourceKind): number {
  return Math.max(rules.market.minPrice, Math.round((Math.round(market.prices[kind]) * (100 - rules.market.sellSpreadPercent)) / 100));
}

/** Gold received for selling `amount` units at the sell price. */
export function sellProceeds(rules: RulesConfig, market: MarketState, kind: ResourceKind, amount: number): number {
  return Math.floor(amount * sellPrice(rules, market, kind));
}

/** End-of-turn update: stock reverts toward target, then prices are re-posted. Mutates `market`. */
export function updateMarket(rules: RulesConfig, market: MarketState): void {
  const buyout: Partial<Record<ResourceKind, true>> = {};
  for (const k of RESOURCE_KINDS) {
    // caravans emptied by this turn's buying: next turn's price rockets
    if (market.stock[k] <= 0) buyout[k] = true;
    const target = rules.market.targetStock[k];
    market.stock[k] = Math.max(0, Math.round(market.stock[k] + ((target - market.stock[k]) * rules.market.stockReversionPercent) / 100));
    market.prices[k] = priceForStock(rules, k, market.stock[k]) * (buyout[k] ? rules.market.buyoutFactor : 1);
  }
  if (Object.keys(buyout).length) market.buyout = buyout; else delete market.buyout;
}

/** An allied buyout this turn: one cheap good, the whole stock split among the side's nations. */
export interface BuyoutPlan { resource: ResourceKind; participants: NationId[]; share: number; cost: number }

/**
 * Deterministic from the state, so every ally (and the letter to the player) agrees on the plan.
 * Runs every ai.buyout.everyTurns turns per side, on a good at or below its base price that the
 * side's pooled budget can clear.
 */
export function buyoutPlan(state: GameState, side: 'free' | 'dark', rules: RulesConfig): BuyoutPlan | null {
  const b = rules.ai.buyout;
  if ((state.turn + (side === 'dark' ? Math.ceil(b.everyTurns / 2) : 0)) % b.everyTurns !== 0) return null;
  const m = state.market;
  const participants = Object.values(state.nations)
    .filter((n) => !n.eliminated && n.collapsedTurn === undefined && ((n.alliance === side) || (n.alliance === 'neutral' && n.committedAlliance === side)) &&
      Object.values(state.pcs).some((p) => p.nationId === n.id))
    .map((n) => n.id).sort();
  if (participants.length < b.minParticipants) return null;
  const budget = participants.reduce((s, id) => s + Math.max(0, state.nations[id]!.gold), 0) * b.budgetPercent / 100;
  const options = RESOURCE_KINDS
    .filter((k) => k !== 'food' && !m.buyout?.[k] && m.stock[k] > 0 && m.prices[k] <= rules.market.basePrice[k])
    .map((k) => ({ k, cost: buyCost(m, k, m.stock[k]) }))
    .filter((o) => o.cost <= budget)
    .sort((x, y) => y.cost - x.cost || (x.k < y.k ? -1 : 1));
  const pick = options[0];
  if (!pick) return null;
  const share = Math.ceil(m.stock[pick.k] / participants.length);
  return { resource: pick.k, participants, share, cost: buyCost(m, pick.k, share) };
}
