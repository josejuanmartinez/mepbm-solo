/**
 * Order validation: param schema checks, character/rank checks, per-character
 * order limits. Used by the UI (before submitting) and by turn.ts (at turn start
 * for limits, and again right before each order executes, since earlier phases
 * may have changed the state).
 */
import { abilityWaivesRank } from '../abilities';
import { goldShort } from '../economy';
import { ordersAllowed } from '../rules';
import type { GameState, NationId, Order, OrderParamSpec, OrderParamValue, RulesConfig } from '../types';
import { ORDER_TYPE_LABELS, orderTypeOf, type OrderDefinition, type OrderRegistry, type TurnContext } from './registry';

export interface ValidateOptions {
  rules: RulesConfig;
  registry: OrderRegistry;
  /** Present while resolving a turn. */
  turn?: TurnContext;
}

const ownerCheck = (spec: OrderParamSpec, owner: NationId | null | undefined, nationId: NationId, label: string): string | null => {
  if (spec.owner === 'own' && owner !== nationId) return `${label} must be your own`;
  if (spec.owner === 'other' && owner === nationId) return `${label} must not be your own`;
  return null;
};

/** Validate `params` against a param schema. Returns errors (empty = ok). */
export function validateParams(
  state: GameState,
  nationId: NationId,
  specs: readonly OrderParamSpec[],
  params: Record<string, OrderParamValue> | undefined,
): string[] {
  const errors: string[] = [];
  const p = params ?? {};
  const known = new Set(specs.map((s) => s.name));
  for (const k of Object.keys(p)) if (!known.has(k)) errors.push(`unknown parameter "${k}"`);
  for (const spec of specs) {
    const label = spec.label ?? spec.name;
    const v = p[spec.name];
    if (v === undefined || v === null || v === '') {
      if (!spec.optional) errors.push(`${label} is required`);
      continue;
    }
    const err = (m: string): void => {
      errors.push(`${label} ${m}`);
    };
    switch (spec.type) {
      case 'number': {
        if (typeof v !== 'number' || !Number.isFinite(v)) { err('must be a number'); break; }
        if (spec.integer && !Number.isInteger(v)) err('must be a whole number');
        if (spec.min !== undefined && v < spec.min) err(`must be at least ${spec.min}`);
        if (spec.max !== undefined && v > spec.max) err(`must be at most ${spec.max}`);
        break;
      }
      case 'boolean':
        if (typeof v !== 'boolean') err('must be true or false');
        break;
      case 'string':
        if (typeof v !== 'string') err('must be text');
        break;
      case 'enum':
        if (typeof v !== 'string' || !(spec.values ?? []).includes(v)) err(`must be one of: ${(spec.values ?? []).join(', ')}`);
        break;
      case 'hexPath': {
        if (!Array.isArray(v) || v.length === 0 || !v.every((x) => typeof x === 'string')) { err('must be a non-empty list of hex ids'); break; }
        const bad = (v as string[]).find((x) => !(x in state.hexes));
        if (bad !== undefined) err(`hex "${bad}" does not exist`);
        if (spec.max !== undefined && v.length > spec.max) err(`may list at most ${spec.max} hexes`);
        break;
      }
      default: {
        if (typeof v !== 'string') { err('must be an id'); break; }
        let owner: NationId | null | undefined;
        let exists = true;
        switch (spec.type) {
          case 'hexId': exists = v in state.hexes; break;
          case 'characterId': exists = v in state.characters; owner = state.characters[v]?.nationId; break;
          case 'pcId': exists = v in state.pcs; owner = state.pcs[v]?.nationId; break;
          case 'armyId': exists = v in state.armies; owner = state.armies[v]?.nationId; break;
          case 'nationId': exists = v in state.nations; owner = v; break;
          case 'artifactId': exists = v in state.artifacts; break;
          case 'spellId': exists = v in state.spells; break;
        }
        if (!exists) { err(spec.type === 'pcId' ? 'is gone: it was destroyed earlier this turn' : `"${v}" does not exist`); break; }
        const o = ownerCheck(spec, owner, nationId, label);
        if (o) errors.push(o);
      }
    }
  }
  return errors;
}

/**
 * Full validation of one order for `nationId` against the current state:
 * code, character (own, active/hidden), rank, params, gold cost, order-specific checks.
 */
export function validateOrder(state: GameState, nationId: NationId, order: Order, opts: ValidateOptions): string[] {
  const nation = state.nations[nationId];
  if (!nation) return [`unknown nation "${nationId}"`];
  if (nation.eliminated) return ['nation is eliminated'];
  const def = opts.registry.get(order.code);
  if (!def) return [`unknown order "${order.code}"`];
  if (opts.registry.isDisabled(def)) return [`order "${def.code}" is disabled`];
  const ch = state.characters[order.characterId];
  if (!ch) return [`character "${order.characterId}" does not exist`];
  if (ch.nationId !== nationId) return [`${ch.name} is not your character`];
  if (ch.status !== 'active' && ch.status !== 'hidden') return [`${ch.name} cannot act (${ch.status})`];
  const errors: string[] = [];
  if (def.championOnly && !ch.champion) errors.push(`${ch.name} is not a champion`);
  const rr = opts.registry.requiredRank(def);
  if (rr && (ch.ranks[rr.kind] ?? 0) < rr.min && !abilityWaivesRank(state, nationId, def.code, rr.kind, ch.ranks[rr.kind] ?? 0, opts.rules)) errors.push(`${ch.name} needs ${rr.kind} rank ${rr.min} (has ${ch.ranks[rr.kind] ?? 0})`);
  errors.push(...validateParams(state, nationId, def.params, order.params));
  if (errors.length > 0) return errors;
  const cost = opts.registry.costGold(def, opts.rules);
  const short = cost > 0 ? goldShort(state, nationId, cost, opts.rules, opts.turn?.phase) : null;
  if (short) errors.push(short);
  if (def.validate) {
    const vctx = { state, rules: opts.rules, nationId, character: ch, ...(opts.turn ? { turn: opts.turn } : {}) };
    errors.push(...def.validate(vctx, order.code === def.code ? order : { ...order, code: def.code }));
  }
  return errors;
}

export interface OrderCheck {
  order: Order;
  def?: OrderDefinition;
  errors: string[];
}

/**
 * Validate a nation's whole order set: each order individually plus the
 * per-character limits (2 orders, champions 3; no duplicate codes unless allowed).
 * Result is parallel to `orders`.
 */
export function validateOrders(state: GameState, nationId: NationId, orders: readonly Order[], opts: ValidateOptions): OrderCheck[] {
  const limits = checkOrderSet(state, nationId, orders, opts);
  return limits.map((c) => {
    const own = validateOrder(state, nationId, c.order, opts);
    return { ...c, errors: [...own, ...c.errors.filter((e) => !own.includes(e))] };
  });
}

/**
 * Structural checks only (used at turn start, before any phase runs): known code,
 * the character exists and belongs to the nation, per-character order count and
 * duplicate codes. State-dependent checks are deferred to execution time.
 */
/**
 * Orders that put the character into a group (rulebook 770, 785, 745, 755): hiring an army or
 * creating a company makes it a commander, and joining requires not being one, so a character
 * gives at most one of them a turn.
 */
export const GROUP_ORDERS: readonly string[] = ['create_army', 'join_army', 'create_company', 'join_company'];
const GROUP_NAMES: Record<string, string> = { create_army: 'Hire Army', join_army: 'Join Army', create_company: 'Create Company', join_company: 'Join Company' };

export function checkOrderSet(state: GameState, nationId: NationId, orders: readonly Order[], opts: ValidateOptions): OrderCheck[] {
  const perChar = new Map<string, { count: number; codes: Set<string>; types: Set<string> }>();
  return orders.map((order) => {
    const errors: string[] = [];
    const def = opts.registry.get(order?.code);
    const ch = state.characters[order?.characterId];
    if (!def) errors.push(`unknown order "${String(order?.code)}"`);
    if (!ch) errors.push(`character "${String(order?.characterId)}" does not exist`);
    else if (ch.nationId !== nationId) errors.push(`${ch.name} is not your character`);
    if (errors.length === 0 && ch && def) {
      const e = perChar.get(ch.id) ?? { count: 0, codes: new Set<string>(), types: new Set<string>() };
      perChar.set(ch.id, e);
      const key = def.code === 'force_march' || def.code === 'move_navy' ? 'move_army' : def.code;
      const type = orderTypeOf(state, opts.registry, order);
      const max = ordersAllowed(opts.rules, ch);
      if (e.count >= max) errors.push(`${ch.name} may issue only ${max} orders per turn`);
      else if (e.codes.has(key) && !def.allowDuplicate) errors.push(`${ch.name} already issues "${def.code}" this turn`);
      else if (type !== 'misc' && e.types.has(type)) errors.push(`${ch.name} may issue only one ${ORDER_TYPE_LABELS[type]} order per turn`);
      else if (GROUP_ORDERS.includes(def.code) && [...e.codes].some((k) => k !== def.code && GROUP_ORDERS.includes(k))) {
        const other = [...e.codes].find((k) => GROUP_ORDERS.includes(k))!;
        errors.push(`${ch.name} already gives ${GROUP_NAMES[other]} this turn: Hire Army, Join Army, Create Company and Join Company exclude each other`);
      }
      else {
        e.count++;
        e.codes.add(key);
        e.types.add(type);
      }
    }
    return def ? { order, def, errors } : { order, errors };
  });
}
