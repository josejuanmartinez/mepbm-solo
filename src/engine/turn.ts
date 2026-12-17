/**
 * Turn resolution: resolveTurn(state, ordersByNation) -> { state, reports }.
 *
 * Pure: the input state is deep-cloned and never mutated; all randomness comes
 * from the RNG stored in the state, so the same state + orders always give the
 * same result.
 *
 * Pipeline:
 *   0. Structural checks per nation (known code, own character, per-character
 *      order limit, duplicate codes). Rejected orders are reported and dropped.
 *   1. For each phase in PHASES order:
 *        - 'before' phase handlers (by priority, then id)
 *        - the phase's orders: canonical order (nation id, then submission order),
 *          RNG-shuffled, then stably sorted by definition priority. Each order is
 *          fully re-validated right before it executes (earlier orders/phases may
 *          have changed things); its gold cost is charged on success.
 *        - 'after' phase handlers
 *   2. Turn increments, pendingOrders cleared, RNG state saved, the player's
 *      report appended to history.
 *
 * Phases without orders or handlers are no-ops; later features plug in via
 * EngineModules (see orders/registry.ts, orders/index.ts).
 */
import { getDefaultRegistry } from './orders';
import { SCRATCH_ACTORS, SCRATCH_XP, type OrderRegistry, type ReportInput, type TurnContext } from './orders/registry';
import { checkOrderSet, validateOrder } from './orders/validate';
import { createRng } from './rng';
import { RULES } from './rules';
import { PHASES, type GameState, type NationId, type Order, type OrdersByNation, type RankKind, type RulesConfig, type TurnReport } from './types';

export interface ResolveOptions {
  rules?: RulesConfig;
  registry?: OrderRegistry;
}

export interface TurnResult {
  state: GameState;
  /** One report per nation (eliminated nations included only if something was reported to them). */
  reports: Record<NationId, TurnReport>;
}

interface Queued {
  nationId: NationId;
  order: Order;
}

/** Deep clone of a JSON-serialisable GameState. */
export function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

export function resolveTurn(input: GameState, ordersByNation: OrdersByNation, opts: ResolveOptions = {}): TurnResult {
  const state = cloneState(input);
  const rules = opts.rules ?? RULES;
  const registry = opts.registry ?? getDefaultRegistry();
  const rng = createRng(state.rngState);
  const turn = state.turn;
  const nationIds = Object.keys(state.nations).sort();

  const reports: Record<NationId, TurnReport> = {};
  for (const id of nationIds) reports[id] = { turn, nationId: id, entries: [] };

  const ctx: TurnContext = {
    state,
    rules,
    rng,
    registry,
    turn,
    phase: PHASES[0],
    scratch: {},
    report(nationId, entry: ReportInput) {
      const r = reports[nationId];
      if (!r) return;
      r.entries.push({ ...entry, phase: entry.phase ?? ctx.phase });
    },
  };

  // 0. structural checks
  const accepted: Queued[] = [];
  const orders = structuredClone(ordersByNation ?? {});
  for (const nationId of Object.keys(orders).sort()) {
    const nation = state.nations[nationId];
    const list = orders[nationId];
    if (!nation || nation.eliminated || !Array.isArray(list)) continue;
    const checks = checkOrderSet(state, nationId, list, { rules, registry });
    for (const c of checks) {
      if (c.errors.length === 0 && c.def) {
        accepted.push({ nationId, order: { ...c.order, code: c.def.code, params: c.order.params ?? {} } });
      } else {
        ctx.report(nationId, {
          category: 'order',
          phase: c.def?.phase ?? 'admin',
          text: `Order "${String(c.order?.code)}" rejected: ${c.errors.join('; ')}.`,
          ...(c.order?.characterId ? { characterId: c.order.characterId } : {}),
          orderCode: String(c.order?.code),
          success: false,
        });
      }
    }
  }

  const actors: Record<string, number> = {};
  for (const q of accepted) actors[q.order.characterId] = (actors[q.order.characterId] ?? 0) + 1;
  ctx.scratch[SCRATCH_ACTORS] = actors;
  ctx.scratch[SCRATCH_XP] = {};

  // 1. phases
  for (const phase of PHASES) {
    ctx.phase = phase;
    for (const h of registry.phaseHandlers(phase, 'before')) h.run(ctx);
    const queue = accepted.filter((q) => registry.get(q.order.code)!.phase === phase);
    const shuffled = rng.shuffle(queue);
    const prio = (q: Queued): number => registry.get(q.order.code)!.priority ?? 0;
    shuffled.sort((a, b) => prio(a) - prio(b)); // Array.prototype.sort is stable
    for (const q of shuffled) executeOrder(ctx, q);
    for (const h of registry.phaseHandlers(phase, 'after')) h.run(ctx);
  }

  // 2. finish
  state.rngState = rng.state;
  state.turn = turn + 1;
  state.pendingOrders = [];
  const playerReport = reports[state.playerNationId];
  if (playerReport) state.history.push(structuredClone(playerReport));
  for (const id of Object.keys(reports)) {
    if (state.nations[id]?.eliminated && reports[id]!.entries.length === 0) delete reports[id];
  }
  return { state, reports };
}

function executeOrder(ctx: TurnContext, q: Queued): void {
  const { state, rules, registry } = ctx;
  const def = registry.get(q.order.code)!;
  const name = registry.displayName(def);
  const ch = state.characters[q.order.characterId];
  const base = { category: 'order' as const, orderCode: def.code, characterId: q.order.characterId };
  const errors = validateOrder(state, q.nationId, q.order, { rules, registry, turn: ctx });
  if (errors.length > 0 || !ch) {
    ctx.report(q.nationId, {
      ...base,
      text: `${ch?.name ?? q.order.characterId}: ${name} failed — ${errors.join('; ')}.`,
      ...(ch ? { hexes: [ch.hex] } : {}),
      success: false,
    });
    return;
  }
  const costGold = registry.costGold(def, rules);
  const result = def.execute({ ...ctx, nationId: q.nationId, character: ch, costGold }, q.order);
  if (result.success && result.charge !== false && costGold > 0) {
    const nation = state.nations[q.nationId]!;
    nation.gold -= costGold;
  }
  if (result.success) {
    const kind = result.experience !== undefined ? result.experience : def.experience !== undefined ? def.experience : registry.requiredRank(def)?.kind;
    if (kind) {
      const xp = ctx.scratch[SCRATCH_XP] as Record<string, Partial<Record<RankKind, number>>>;
      const e = (xp[ch.id] ??= {});
      e[kind] = (e[kind] ?? 0) + 1;
    }
  }
  const entry: ReportInput = {
    ...base,
    text: `${ch.name}: ${name} — ${result.text}`,
    hexes: result.hexes ?? [ch.hex],
    success: result.success,
  };
  if (result.pcId) entry.pcId = result.pcId;
  if (result.armyId) entry.armyId = result.armyId;
  if (result.data) entry.data = result.data;
  ctx.report(q.nationId, entry);
}

/**
 * End-turn flow for the app: the player's pending orders plus bot orders are
 * resolved together. Bot orders for the player nation are ignored.
 */
export function endTurn(state: GameState, botOrders: OrdersByNation = {}, opts: ResolveOptions = {}): TurnResult {
  const all: OrdersByNation = { ...botOrders, [state.playerNationId]: state.pendingOrders };
  return resolveTurn(state, all, opts);
}
