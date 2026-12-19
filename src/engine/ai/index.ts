/**
 * Bot nations' order generation (hook used by the UI's end-turn flow).
 *
 * generateBotOrders(state) returns orders for every nation that is neither the
 * player's nor eliminated. It is pure (the state is only read) and deterministic:
 * each bot draws from a private RNG derived from (state.rngState, state.turn,
 * nationId), so the game's rngState is NOT advanced. See ai/bot.ts for the plan.
 */
import { getDefaultRegistry } from '../orders';
import type { OrderRegistry } from '../orders/registry';
import { RULES } from '../rules';
import type { GameState, NationId, Order, OrdersByNation, RulesConfig } from '../types';
import { NationBot } from './bot';

export interface BotOptions {
  rules?: RulesConfig;
  registry?: OrderRegistry;
}

/** Orders the bot AI would give for one nation this turn (works for any nation, the player's too). */
export function generateNationOrders(state: GameState, nationId: NationId, opts: BotOptions = {}): Order[] {
  const nation = state.nations[nationId];
  if (!nation || nation.eliminated || nation.collapsedTurn !== undefined) return [];
  return new NationBot(state, nationId, opts.rules ?? RULES, opts.registry ?? getDefaultRegistry()).plan();
}

export function generateBotOrders(state: GameState, opts: BotOptions = {}): OrdersByNation {
  const out: OrdersByNation = {};
  for (const id of Object.keys(state.nations).sort()) {
    const n = state.nations[id]!;
    if (id === state.playerNationId || n.isPlayer || n.eliminated) continue;
    out[id] = generateNationOrders(state, id, opts);
  }
  return out;
}
