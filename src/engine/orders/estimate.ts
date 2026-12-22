/**
 * Odds of one order for the order editor. The order is dry-run on copies of the state with a
 * scripted RNG: every chance() roll is explored on both branches (up to a cap), each leaf weighted
 * by the odds asked for. Gives the chance of success and the risk to the acting character.
 */
import { createRng, type Rng } from '../rng';
import type { Army, GameState, NationId, Order, OrderEstimate, RulesConfig, Tactic } from '../types';
import { commandedArmy } from '../army';
import { estimateAssaultChance } from '../combat';
import { SCRATCH_ACTORS, SCRATCH_ORDERS, SCRATCH_XP, type OrderRegistry, type TurnContext } from './registry';
import { validateOrder } from './validate';

const MAX_RUNS = 16;

export function estimateOrder(state: GameState, nationId: NationId, order: Order,
  opts: { rules: RulesConfig; registry: OrderRegistry; siblings?: readonly Order[]; knownArmy?: (a: Army) => boolean }): OrderEstimate | null {
  const { rules, registry } = opts;
  const def = registry.get(order.code);
  const ch0 = state.characters[order.characterId];
  if (!def || !ch0) return null;
  if (validateOrder(state, nationId, order, { rules, registry }).length) return null;
  // Capture / Destroy: the battle is fought after all orders, so replay the assault itself.
  if (order.code === 'attack_pc' || order.code === 'destroy_pc') {
    const army = commandedArmy(state, ch0);
    if (!army) return null;
    const tactic = typeof order.params?.tactic === 'string' ? order.params.tactic as Tactic : undefined;
    const chance = estimateAssaultChance(state, army, order.code === 'destroy_pc' ? 'raze' : 'capture', tactic, rules, opts.knownArmy ?? (() => true));
    return chance === null ? null : { chance, death: 0, capture: 0, wound: 0 };
  }
  const mine = opts.siblings?.filter((o) => o.characterId === order.characterId) ?? [order];

  const run = (script: readonly boolean[]) => {
    const copy = structuredClone(state);
    const ch = copy.characters[order.characterId]!;
    const asked: number[] = [];
    const rng: Rng = {
      ...createRng(state.rngState),
      next: () => 0.5,
      int: (min, max) => Math.round((min + max) / 2),
      chance(pct) {
        const p = Math.max(0, Math.min(100, pct));
        const i = asked.push(p) - 1;
        return i < script.length ? script[i]! : p > 0;
      },
      d100: () => 50,
      pick: (items) => { if (!items.length) throw new Error('empty'); return items[0]!; },
      shuffle: (items) => items.slice(),
    };
    const ctx: TurnContext = {
      state: copy, rules, rng, registry, turn: copy.turn, phase: def.phase,
      scratch: { [SCRATCH_ACTORS]: { [ch.id]: Math.max(1, mine.length) }, [SCRATCH_ORDERS]: { [ch.id]: mine.map((o) => o.code) }, [SCRATCH_XP]: [] },
      report: () => {},
    };
    let success = false;
    try {
      success = def.execute({ ...ctx, nationId, character: ch, costGold: registry.costGold(def, rules) }, { ...order, params: order.params ?? {} }).success;
    } catch { /* treat as a failed branch */ }
    // Probability of this leaf: scripted calls as forced, later ones took their likely branch (p > 0).
    let weight = 1;
    asked.forEach((p, i) => { const yes = i < script.length ? script[i]! : p > 0; weight *= (yes ? p : 100 - p) / 100; });
    return { asked, weight, success, dead: ch.status === 'dead', captive: ch.status === 'captive', wounded: ch.status === 'active' && ch.health < ch0.health };
  };

  const out = { success: 0, death: 0, capture: 0, wound: 0 };
  let rolled = false, runs = 0;
  const queue: boolean[][] = [[]];
  while (queue.length && runs < MAX_RUNS) {
    const script = queue.shift()!;
    const leaf = run(script);
    runs++;
    if (leaf.asked.length) rolled = true;
    if (leaf.success) out.success += leaf.weight;
    if (leaf.dead) out.death += leaf.weight;
    else if (leaf.captive) out.capture += leaf.weight;
    else if (leaf.wounded) out.wound += leaf.weight;
    // Branch off every roll this run decided by default (skipping certain ones).
    for (let j = script.length; j < leaf.asked.length; j++) {
      const p = leaf.asked[j]!;
      if (p <= 0 || p >= 100) continue;
      queue.push([...script, ...leaf.asked.slice(script.length, j).map((q) => q > 0), false]);
    }
  }
  const pct = (v: number) => Math.round(v * 100);
  return { chance: rolled ? pct(out.success) : null, death: pct(out.death), capture: pct(out.capture), wound: pct(out.wound) };
}

/** Just the chance of success (null when the order rolls no dice or is invalid). */
export function estimateOrderChance(state: GameState, nationId: NationId, order: Order, opts: { rules: RulesConfig; registry: OrderRegistry; siblings?: readonly Order[] }): number | null {
  return estimateOrder(state, nationId, order, opts)?.chance ?? null;
}
