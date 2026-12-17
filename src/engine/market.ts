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
 *    clamped to [minPriceFactor, maxPriceFactor] * basePrice, rounded to 0.01.
 *    Net selling (supply up) lowers prices, net buying raises them.
 */
import { RESOURCE_KINDS, type MarketState, type Resources, type ResourceKind, type RulesConfig } from './types';

const round2 = (v: number): number => Math.round(v * 100) / 100;

/** Price formula for one resource given its stock. */
export function priceForStock(rules: RulesConfig, kind: ResourceKind, stock: number): number {
  const m = rules.market;
  const base = m.basePrice[kind];
  const raw = base * Math.pow(m.targetStock[kind] / Math.max(1, stock), m.elasticity);
  return round2(Math.min(base * m.maxPriceFactor, Math.max(base * m.minPriceFactor, raw)));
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

/** Gold received for selling `amount` units at the posted price minus the spread. */
export function sellProceeds(rules: RulesConfig, market: MarketState, kind: ResourceKind, amount: number): number {
  return Math.floor((amount * market.prices[kind] * (100 - rules.market.sellSpreadPercent)) / 100);
}

/** End-of-turn update: stock reverts toward target, then prices are re-posted. Mutates `market`. */
export function updateMarket(rules: RulesConfig, market: MarketState): void {
  for (const k of RESOURCE_KINDS) {
    const target = rules.market.targetStock[k];
    market.stock[k] = Math.max(0, Math.round(market.stock[k] + ((target - market.stock[k]) * rules.market.stockReversionPercent) / 100));
    market.prices[k] = priceForStock(rules, k, market.stock[k]);
  }
}
