/**
 * Bot nations' order generation (hook used by the UI's end-turn flow).
 *
 * F8 stub: bots submit no orders yet. F9 replaces this with the heuristic AI;
 * the signature must stay: pure, deterministic, never includes the player nation.
 */
import type { GameState, OrdersByNation } from '../types';

export function generateBotOrders(_state: GameState): OrdersByNation {
  return {};
}
