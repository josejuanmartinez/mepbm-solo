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
 *        - the phase's orders, sorted by definition priority, then order number
 *          (lowest first), then nation number, then submission order. Each order is
 *          fully re-validated right before it executes (earlier orders/phases may
 *          have changed things); its gold cost is charged on success.
 *        - 'after' phase handlers
 *   2. Turn increments, pendingOrders cleared, RNG state saved, the player's
 *      report appended to history.
 *
 * Phases without orders or handlers are no-ops; later features plug in via
 * EngineModules (see orders/registry.ts, orders/index.ts).
 */
import { calendar } from './calendar';
import { pcProduction } from './economy';
import { RESOURCE_KINDS } from './types';
import { getDefaultRegistry } from './orders';
import { SCRATCH_ACTORS, SCRATCH_ORDERS, SCRATCH_XP, type OrderGain, type OrderRegistry, type ReportInput, type TurnContext } from './orders/registry';
import { checkOrderSet, validateOrder } from './orders/validate';
import { createRng } from './rng';
import { RULES } from './rules';
import { PHASES, type GameState, type NationId, type Order, type OrdersByNation, type RulesConfig, type TurnReport } from './types';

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
    if (!nation || nation.eliminated || nation.collapsedTurn !== undefined || !Array.isArray(list)) continue;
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
  const byCharacter: Record<string, string[]> = {};
  for (const q of accepted) (byCharacter[q.order.characterId] ??= []).push(q.order.code);
  ctx.scratch[SCRATCH_ORDERS] = byCharacter;
  ctx.scratch[SCRATCH_XP] = [];
  ctx.scratch['turn.reports'] = reports;

  // 1. phases
  for (const phase of PHASES) {
    ctx.phase = phase;
    for (const h of registry.phaseHandlers(phase, 'before')) h.run(ctx);
    // `accepted` is already in nation-number then submission order; the sort is stable.
    const queue = accepted.filter((q) => registry.get(q.order.code)!.phase === phase);
    const prio = (q: Queued): number => registry.get(q.order.code)!.priority ?? 0;
    const seq = (q: Queued): number => registry.sequence(registry.get(q.order.code)!);
    const lead = (q: Queued): number => {
      const c = state.characters[q.order.characterId];
      return (c && registry.get(q.order.code)!.precedence?.(c)) ?? 0;
    };
    queue.sort((a, b) => prio(a) - prio(b) || seq(a) - seq(b) || lead(b) - lead(a));
    for (const q of queue) executeOrder(ctx, q);
    for (const h of registry.phaseHandlers(phase, 'after')) h.run(ctx);
  }

  // 2. finish
  state.rngState = rng.state;
  state.turn = turn + 1;
  state.lastOrders = structuredClone(orders[state.playerNationId] ?? []);
  state.pendingOrders = [];
  delete state.feats;
  const playerReport = reports[state.playerNationId];
  if (playerReport && calendar(state).season !== calendar({ ...state, turn }).season) {
    // Compare the same holdings without siege interruptions, isolating climate alone.
    const prior = { ...state, turn };
    const differences = new Map<string, number>([...RESOURCE_KINDS, 'gold'].map(k => [k, 0]));
    for (const pc of Object.values(state.pcs)) {
      if (pc.nationId !== state.playerNationId) continue;
      const site = { ...pc, siegedTurn: 0 };
      const a = pcProduction(prior, site, 0, rules);
      const b = pcProduction(state, site, 0, rules);
      for (const k of RESOURCE_KINDS) differences.set(k, differences.get(k)! + b.resources[k] - a.resources[k]);
      differences.set('gold', differences.get('gold')! + b.mined - a.mined);
    }
    const change = [...differences].filter(([,n]) => n).map(([k,n]) => (n>0?'+':'')+n+' '+k);
    const { season, year } = calendar(state);
    playerReport.entries.push({ category: 'economy', phase: 'ranks', data: { newSeason: season, year },
      text: season + ' ' + year + '. Seasonal change in production per turn across your current settlements, excluding sieges: ' + (change.join(', ') || 'no change') + '.' });
  }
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
  ctx.scratch['acted.' + ch.id] = true;
  const result = def.execute({ ...ctx, nationId: q.nationId, character: ch, costGold }, q.order);
  if (result.success && result.charge !== false && costGold > 0) {
    const nation = state.nations[q.nationId]!;
    nation.gold -= costGold;
  }
  let gain: OrderGain | null = null;
  if (result.success) {
    const kind = registry.requiredRank(def)?.kind;
    const range = result.xp ?? rules.characters.orderXp[def.code];
    if (kind && range) gain = { characterId: ch.id, kind, range };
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
  if (result.combat) entry.combat = result.combat;
  ctx.report(q.nationId, entry);
  if (gain) {
    // Remember the row just written: the gain is shown on the order that earned it.
    const row = (ctx.scratch['turn.reports'] as Record<string, TurnReport>)[q.nationId]?.entries.at(-1);
    (ctx.scratch[SCRATCH_XP] as OrderGain[]).push({ ...gain, ...(row ? { row } : {}) });
  }
}

/**
 * End-turn flow for the app: the player's pending orders plus bot orders are
 * resolved together. Bot orders for the player nation are ignored.
 */
export function endTurn(state: GameState, botOrders: OrdersByNation = {}, opts: ResolveOptions = {}): TurnResult {
  const all: OrdersByNation = { ...botOrders, [state.playerNationId]: state.pendingOrders };
  return resolveTurn(state, all, opts);
}
