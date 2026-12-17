/**
 * Economy: production, taxes, upkeep, starvation/insolvency, market orders.
 * All numbers come from rules.json (production, troops.upkeep, economy, market).
 *
 * Economy phase pipeline (phase "economy"):
 *   1. market_buy / market_sell orders (RNG-shuffled; buying is limited by market stock)
 *   2. handler "economy.upkeep" (after, priority 0): per nation — tax loyalty drift,
 *      PC production + taxes, upkeep, insolvency/starvation consequences, summary report
 *   3. handler "economy.market" (after, priority 100): market stock reversion + new prices
 */
import { buyCost, sellProceeds, updateMarket } from './market';
import type { EngineModule, OrderDefinition, TurnContext } from './orders/registry';
import {
  RESOURCE_KINDS,
  TROOP_TYPES,
  type Army,
  type GameState,
  type NationId,
  type PopulationCenter,
  type ResourceKind,
  type Resources,
  type RulesConfig,
} from './types';

const emptyResources = (): Resources => ({ food: 0, timber: 0, ore: 0, mounts: 0, leather: 0, rare: 0 });
const clampPct = (v: number): number => Math.max(0, Math.min(100, v));

/** Gold and resources one PC yields per turn at a given tax rate. */
export function pcProduction(state: GameState, pc: PopulationCenter, taxRate: number, rules: RulesConfig): { gold: number; resources: Resources } {
  const terrain = state.hexes[pc.hex]?.terrain;
  const mods = terrain ? rules.production.terrainModifiers[terrain] ?? {} : {};
  const base = rules.production.resourcesBySize[pc.size];
  const resources = emptyResources();
  for (const k of RESOURCE_KINDS) {
    resources[k] = Math.round((base[k] ?? 0) * (mods[k] ?? 1) * (pc.production?.[k] ?? 1));
  }
  return { gold: Math.round((rules.production.goldBySize[pc.size] * taxRate) / 100), resources };
}

export interface NationIncome {
  gold: number;
  resources: Resources;
}

/** Total production of a nation's PCs (ids sorted for determinism). */
export function nationIncome(state: GameState, nationId: NationId, rules: RulesConfig): NationIncome {
  const nation = state.nations[nationId];
  const out: NationIncome = { gold: 0, resources: emptyResources() };
  if (!nation) return out;
  for (const pc of ownedPcs(state, nationId)) {
    const p = pcProduction(state, pc, nation.taxRate, rules);
    out.gold += p.gold;
    for (const k of RESOURCE_KINDS) out.resources[k] += p.resources[k];
  }
  return out;
}

export interface NationUpkeep {
  gold: number;
  food: number;
  characters: number;
  armies: number;
  navy: number;
  fortifications: number;
}

/**
 * Per-turn upkeep: characters (active/hidden, already in play — not those named
 * this turn), troops (gold+food), ships, PC fortifications.
 */
export function nationUpkeep(state: GameState, nationId: NationId, rules: RulesConfig): NationUpkeep {
  const u: NationUpkeep = { gold: 0, food: 0, characters: 0, armies: 0, navy: 0, fortifications: 0 };
  for (const c of Object.values(state.characters)) {
    if (c.nationId === nationId && (c.status === 'active' || c.status === 'hidden') && c.createdTurn <= state.turn) {
      u.characters += rules.economy.characterUpkeep;
    }
  }
  for (const a of ownedArmies(state, nationId)) {
    for (const t of TROOP_TYPES) {
      const n = a.troops[t]?.count ?? 0;
      u.armies += n * rules.troops.upkeep[t].gold;
      u.food += n * rules.troops.upkeep[t].food;
    }
    if (a.navy) u.navy += a.navy.warships * rules.economy.navyUpkeep.warships + a.navy.transports * rules.economy.navyUpkeep.transports;
  }
  for (const pc of ownedPcs(state, nationId)) u.fortifications += rules.economy.fortificationUpkeep[pc.fortification];
  u.gold = u.characters + u.armies + u.navy + u.fortifications;
  return u;
}

/** Loyalty change per turn caused by the tax rate (negative above the default rate). */
export function taxLoyaltyDelta(taxRate: number, rules: RulesConfig): number {
  return Math.round(((rules.production.defaultTaxRate - taxRate) / rules.economy.taxLoyaltyStep) * rules.production.loyaltyPerTaxStep);
}

function ownedPcs(state: GameState, nationId: NationId): PopulationCenter[] {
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
  const delta = taxLoyaltyDelta(nation.taxRate, rules);
  if (delta !== 0) for (const pc of pcs) pc.loyalty = clampPct(pc.loyalty + delta);

  const income = nationIncome(state, nationId, rules);
  nation.gold += income.gold;
  for (const k of RESOURCE_KINDS) nation.resources[k] += income.resources[k];

  const upkeep = nationUpkeep(state, nationId, rules);
  nation.gold -= upkeep.gold;
  nation.resources.food -= upkeep.food;

  const e = rules.economy;
  const armies = ownedArmies(state, nationId);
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
  if (nation.resources.food < 0) {
    const shortfall = -nation.resources.food;
    nation.resources.food = 0;
    let lost = 0;
    for (const pc of pcs) pc.loyalty = clampPct(pc.loyalty - e.starvationLoyaltyLoss);
    for (const a of armies) {
      lost += desert(a, e.starvationDesertionPercent);
      a.morale = clampPct(a.morale - e.starvationMoraleLoss);
    }
    ctx.report(nationId, {
      category: 'economy',
      text: `Food stores ran out (short ${shortfall} food): troops starve, ${lost} deserted; PC loyalty -${e.starvationLoyaltyLoss}.`,
      hexes: armies.map((a) => a.hex),
      data: { starving: true, shortfall, deserted: lost },
    });
  }

  const data: Record<string, number> = {
    incomeGold: income.gold,
    upkeepGold: upkeep.gold,
    upkeepFood: upkeep.food,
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
  const res = RESOURCE_KINDS.filter((k) => income.resources[k] > 0).map((k) => `${income.resources[k]} ${k}`);
  ctx.report(nationId, {
    category: 'economy',
    text:
      `Income ${income.gold} gold${res.length ? `, ${res.join(', ')}` : ''} from ${pcs.length} PCs at ${nation.taxRate}% tax. ` +
      `Upkeep ${upkeep.gold} gold, ${upkeep.food} food. Treasury ${nation.gold} gold.`,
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

const marketBuy: OrderDefinition = {
  code: 'market_buy',
  phase: 'economy',
  name: 'Buy at Market',
  description: 'Buy a resource from the shared market at the posted price (limited by market stock).',
  allowDuplicate: true,
  params: [resourceParam, amountParam],
  validate({ state, nationId }, order) {
    const k = res(order.params.resource);
    const cost = buyCost(state.market, k, amt(order.params.amount));
    const gold = state.nations[nationId]!.gold;
    return cost > gold ? [`costs ${cost} gold, treasury has ${gold}`] : [];
  },
  execute(ctx, order) {
    const k = res(order.params.resource);
    const m = ctx.state.market;
    const qty = Math.min(amt(order.params.amount), m.stock[k]);
    if (qty <= 0) return { success: false, text: `The market has no ${k} left.` };
    const cost = buyCost(m, k, qty);
    const nation = ctx.state.nations[ctx.nationId]!;
    nation.gold -= cost;
    nation.resources[k] += qty;
    m.stock[k] -= qty;
    const partial = qty < amt(order.params.amount) ? ` (only ${qty} available)` : '';
    return { success: true, text: `Bought ${qty} ${k} for ${cost} gold${partial}.`, data: { resource: k, amount: qty, gold: cost } };
  },
};

const marketSell: OrderDefinition = {
  code: 'market_sell',
  phase: 'economy',
  name: 'Sell at Market',
  description: 'Sell a resource to the shared market at the posted price minus the spread.',
  allowDuplicate: true,
  params: [resourceParam, amountParam],
  validate({ state, nationId }, order) {
    const k = res(order.params.resource);
    const have = state.nations[nationId]!.resources[k] ?? 0;
    return amt(order.params.amount) > have ? [`only ${have} ${k} in stock`] : [];
  },
  execute(ctx, order) {
    const k = res(order.params.resource);
    const qty = amt(order.params.amount);
    const m = ctx.state.market;
    const gold = sellProceeds(ctx.rules, m, k, qty);
    const nation = ctx.state.nations[ctx.nationId]!;
    nation.resources[k] -= qty;
    nation.gold += gold;
    m.stock[k] += qty;
    return { success: true, text: `Sold ${qty} ${k} for ${gold} gold.`, data: { resource: k, amount: qty, gold } };
  },
};

const activeNations = (state: GameState): NationId[] =>
  Object.keys(state.nations)
    .sort()
    .filter((id) => !state.nations[id]!.eliminated);

export const economyModule: EngineModule = {
  id: 'economy',
  orders: [marketBuy, marketSell],
  phaseHandlers: [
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
        updateMarket(ctx.rules, ctx.state.market);
        const prices = ctx.state.market.prices;
        const data: Record<string, number> = {};
        for (const k of RESOURCE_KINDS) data[`price_${k}`] = prices[k];
        const text = `Market prices next turn (gold/unit): ${RESOURCE_KINDS.map((k) => `${k} ${prices[k].toFixed(2)}`).join(', ')}.`;
        for (const id of activeNations(ctx.state)) ctx.report(id, { category: 'economy', text, data: { ...data } });
      },
    },
  ],
};
