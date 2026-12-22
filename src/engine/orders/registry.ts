/**
 * Order registry & turn-plugin framework.
 *
 * Later features plug into the turn engine by writing an `EngineModule`:
 *
 *   export const movementModule: EngineModule = {
 *     id: 'movement',
 *     orders: [ { code: 'move_character', phase: 'movement', params: [...], validate, execute } ],
 *     phaseHandlers: [ { id: 'movement.supply', phase: 'movement', stage: 'after', run(ctx) {...} } ],
 *   };
 *
 * and adding it to BUILTIN_MODULES in orders/index.ts. Nothing in turn.ts changes.
 *
 * Function-bearing interfaces live here (not in types.ts) because they never go
 * into GameState; their JSON-safe parts (OrderParamSpec, OrderInfo, ...) are in types.ts.
 */
import type { Rng } from '../rng';
import { PHASES, SPELL_CATEGORIES } from '../types';
import type {
  Character,
  GameState,
  NationId,
  Order,
  OrderInfo,
  OrderOverride,
  OrderParamSpec,
  OrdersFile,
  OrderType,
  Phase,
  RankKind,
  RankRequirement,
  ReportEntry,
  RulesConfig,
} from '../types';

/** Scratch key: characterId -> number of accepted orders this turn (written by turn.ts). */
export const SCRATCH_ACTORS = 'turn.actors';
/** Accepted orders of the turn: characterId -> order codes (Perceive Mission, spell 424). */
export const SCRATCH_ORDERS = 'turn.orders';
/** Scratch key: OrderGain[] of the turn (written by turn.ts, read in phase "ranks"). */
export const SCRATCH_XP = 'ranks.xp';
/** One successful order's skill gain (scratch SCRATCH_XP holds the turn's list), with the report row that shows it. */
export interface OrderGain { characterId: string; kind: RankKind; range: [number, number]; row?: ReportEntry }

/** Report entry as handed to ctx.report (phase defaults to the current phase). */
export type ReportInput = Omit<ReportEntry, 'phase'> & { phase?: Phase };

/** Shared mutable context for one turn resolution. */
export interface TurnContext {
  /** Working copy of the state (already cloned; mutate freely). */
  state: GameState;
  rules: RulesConfig;
  /** Turn RNG; its state is written back to `state.rngState` at the end. */
  rng: Rng;
  registry: OrderRegistry;
  /** The turn being resolved (state.turn before the increment). */
  turn: number;
  /** Phase currently running. */
  phase: Phase;
  /** Add an entry to one nation's report. Only report what that nation may know. */
  report(nationId: NationId, entry: ReportInput): void;
  /** Per-turn scratch space shared by handlers (JSON-safe values recommended). Namespaced keys, e.g. "admin.named.n01". */
  scratch: Record<string, unknown>;
}

/** Context given to order validate(); usable both at UI time and during resolution. */
export interface OrderValidationContext {
  state: GameState;
  rules: RulesConfig;
  nationId: NationId;
  /** The ordering character (existence/ownership/status already checked). */
  character: Character;
  /** Turn context while resolving; undefined when validating in the UI. */
  turn?: TurnContext;
}

/** Context given to execute(). */
export interface OrderExecContext extends TurnContext {
  nationId: NationId;
  character: Character;
  /** Resolved gold cost of this order (charged by the framework on success). */
  costGold: number;
}

export interface OrderResult {
  success: boolean;
  /** Report text for the ordering nation. */
  text: string;
  hexes?: string[];
  pcId?: string;
  armyId?: string;
  data?: ReportEntry['data'];
  /** Combat viewer account (challenges). */
  combat?: ReportEntry['combat'];
  /** Set false to skip charging the order's gold cost even on success. */
  charge?: boolean;
  /** Rank gain [min, max] instead of rules.characters.orderXp for this order. */
  xp?: [number, number];
}

export interface OrderDefinition {
  /** String id used in Order.code. */
  code: string;
  /** Owner-mappable numeric order number (usually set via data/orders.json). */
  numericCode?: number;
  /** Within one priority, orders of characters with a higher value run first (challenges: the highest rank). */
  precedence?: (character: Character) => number;
  phase: Phase;
  /** Order type (one per type and character per turn, misc excepted). Default misc; data/orders.json may override. */
  orderType?: OrderType;
  /** Lower runs first within the phase; equal priorities run by order number, then nation, then submission. Default 0. */
  priority?: number;
  /** Rank the ordering character needs. */
  requiredRank?: RankRequirement;
  /** Still executes (old saves, bots, tests) but is not offered in order lists. */
  hidden?: boolean;
  /** Only champions may issue it. */
  championOnly?: boolean;
  /** Allow the same character to issue this code more than once per turn. Default false. */
  allowDuplicate?: boolean;
  params: OrderParamSpec[];
  /** Default display metadata (overridable by data/orders.json). */
  name: string;
  description: string;
  /** Description that depends on the game's settings (e.g. the army economy); falls back to `description`. */
  describe?(state: GameState, rules: RulesConfig): string;
  /** Default gold cost (overridable). */
  cost?: (rules: RulesConfig) => number;
  /** Extra checks beyond the param schema. Return human-readable errors (empty = ok). */
  validate?(ctx: OrderValidationContext, order: Order): string[];
  execute(ctx: OrderExecContext, order: Order): OrderResult;
}

export interface PhaseHandler {
  id: string;
  phase: Phase;
  /** 'before' runs ahead of the phase's orders, 'after' behind them. */
  stage: 'before' | 'after';
  /** Lower first; ties by id. Default 0. */
  priority?: number;
  run(ctx: TurnContext): void;
}

export interface EngineModule {
  id: string;
  orders?: OrderDefinition[];
  phaseHandlers?: PhaseHandler[];
}

export class OrderRegistry {
  private readonly defs = new Map<string, OrderDefinition>();
  private readonly handlers: PhaseHandler[] = [];
  private overrides: Record<string, OrderOverride> = {};
  private readonly modules: string[] = [];

  /** Register a module's orders and phase handlers. Throws on duplicate codes/ids. */
  use(module: EngineModule): this {
    if (this.modules.includes(module.id)) throw new Error(`module "${module.id}" already registered`);
    this.modules.push(module.id);
    for (const d of module.orders ?? []) this.registerOrder(d);
    for (const h of module.phaseHandlers ?? []) this.registerPhaseHandler(h);
    return this;
  }

  registerOrder(def: OrderDefinition): this {
    if (this.defs.has(def.code)) throw new Error(`order "${def.code}" already registered`);
    this.defs.set(def.code, def);
    return this;
  }

  registerPhaseHandler(h: PhaseHandler): this {
    if (this.handlers.some((x) => x.id === h.id)) throw new Error(`phase handler "${h.id}" already registered`);
    this.handlers.push(h);
    return this;
  }

  /** Apply data/orders.json overrides (merged over earlier ones). Unknown codes are returned as warnings. */
  applyOverrides(file: OrdersFile | undefined): string[] {
    const warnings: string[] = [];
    for (const [code, o] of Object.entries(file?.orders ?? {})) {
      if (!this.defs.has(code)) warnings.push(`orders.json: unknown order code "${code}"`);
      this.overrides[code] = { ...this.overrides[code], ...o };
    }
    return warnings;
  }

  /** Look up by string code, or by numeric code (number or numeric string). */
  get(code: string | number): OrderDefinition | undefined {
    if (typeof code === 'string') {
      const d = this.defs.get(code);
      if (d) return d;
      if (!/^\d+$/.test(code)) return undefined;
    }
    const n = Number(code);
    for (const d of this.defs.values()) if (this.numericCode(d) === n) return d;
    return undefined;
  }

  codes(): string[] {
    return [...this.defs.keys()];
  }

  override(code: string): OrderOverride {
    return this.overrides[code] ?? {};
  }

  numericCode(def: OrderDefinition): number | undefined {
    return this.overrides[def.code]?.numericCode ?? def.numericCode;
  }

  costGold(def: OrderDefinition, rules: RulesConfig): number {
    return this.overrides[def.code]?.cost?.gold ?? def.cost?.(rules) ?? 0;
  }

  requiredRank(def: OrderDefinition): RankRequirement | undefined {
    const o = this.overrides[def.code];
    if (o && o.requiredRank !== undefined) return o.requiredRank ?? undefined;
    return def.requiredRank;
  }

  isDisabled(def: OrderDefinition): boolean {
    return this.overrides[def.code]?.disabled === true;
  }

  orderType(def: OrderDefinition): OrderType {
    return this.overrides[def.code]?.type ?? def.orderType ?? 'misc';
  }

  /** Order number used for sorting (numeric code, else the leading number of the name, else after numbered orders by phase). */
  sequence(def: OrderDefinition): number {
    const n = this.numericCode(def) ?? Number.parseInt(this.displayName(def), 10);
    return Number.isFinite(n) ? n : 1000 + PHASES.indexOf(def.phase);
  }

  displayName(def: OrderDefinition): string {
    return this.overrides[def.code]?.name ?? def.name;
  }

  /** The order's description for this game (settings-dependent when the order defines `describe`). */
  describe(code: string, state: GameState, rules: RulesConfig): string | undefined {
    const d = this.get(code);
    if (!d) return undefined;
    return d.describe?.(state, rules) ?? this.override(d.code).description ?? d.description;
  }

  /** Resolved JSON-safe metadata (for UI order lists / editors). */
  info(code: string, rules: RulesConfig): OrderInfo | undefined {
    const d = this.get(code);
    if (!d) return undefined;
    const o = this.override(d.code);
    const info: OrderInfo = {
      code: d.code,
      name: o.name ?? d.name,
      description: o.description ?? d.description,
      phase: d.phase,
      type: this.orderType(d),
      sequence: this.sequence(d),
      costGold: this.costGold(d, rules),
      params: d.params.map((p) => ({ ...p })),
    };
    const num = this.numericCode(d);
    if (num !== undefined) info.numericCode = num;
    const rr = this.requiredRank(d);
    if (rr) info.requiredRank = { ...rr };
    return info;
  }

  /** All enabled, offered orders' metadata, in registration order. */
  list(rules: RulesConfig): OrderInfo[] {
    return [...this.defs.values()].filter((d) => !this.isDisabled(d) && !d.hidden).map((d) => this.info(d.code, rules)!);
  }

  /** Handlers of a phase/stage, sorted by priority then id. */
  phaseHandlers(phase: Phase, stage: PhaseHandler['stage']): PhaseHandler[] {
    return this.handlers
      .filter((h) => h.phase === phase && h.stage === stage)
      .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
}

/**
 * Type of a concrete order: the definition's type, or for spell casts the
 * category of the chosen spell (healing/combat/conjuring/movement/lore).
 */
export function orderTypeOf(state: GameState, registry: OrderRegistry, order: Pick<Order, 'code' | 'params'>): OrderType {
  const def = registry.get(order.code);
  if (!def) return 'misc';
  if (def.code === 'cast_spell') {
    const spell = state.spells[String(order.params?.spellId ?? '')];
    return spell ? spellCategory(spell) : 'misc';
  }
  return registry.orderType(def);
}

/** A spell's casting category (explicit, else derived from its first effect). */
export function spellCategory(spell: { category?: string; effects: { type: string }[] }): (typeof SPELL_CATEGORIES)[number] {
  if (spell.category && (SPELL_CATEGORIES as readonly string[]).includes(spell.category)) return spell.category as (typeof SPELL_CATEGORIES)[number];
  const t = spell.effects[0]?.type;
  if (t === 'heal') return 'healing';
  if (t === 'teleport') return 'movement';
  if (t === 'moraleChange' || t === 'curse') return 'combat';
  if (t === 'scry' || t === 'revealHidden' || t === 'revealProduction' || t === 'locateArtifact') return 'lore';
  return 'conjuring';
}

/** Human label of an order type. */
export const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  command: 'command', agent: 'agent', emissary: 'emissary', mage: 'mage', movement: 'movement',
  healing: 'healing spell', combat: 'combat spell', conjuring: 'conjuring spell', lore: 'lore spell', misc: 'miscellaneous',
};
