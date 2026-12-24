import { commandedArmy } from '../../engine/army';
import { validateEffectTarget } from '../../engine/effects';
import { campNames } from '../../engine/founding';
import { neighborIds } from '../../engine/hex';
import { pcAt } from '../../engine/state';
import { buyCost, sellProceeds } from '../../engine/market';
import { marketFactor } from '../../engine/abilities';
import { fortResources } from '../../engine/balance';
import { economyForecast } from './nation';
import { validateOrder, type OrderRegistry } from '../../engine/orders';
import { nameCost } from '../../engine/orders/admin';
import { spellCategory } from '../../engine/orders/registry';
import { leftAfterSales } from '../../engine/stores';
import { RANK_KINDS, RESOURCE_KINDS } from '../../engine/types';
import { equipCost, recruitCost, hireCost, scaleCost } from '../../engine/orders/command';
import { FORTIFICATIONS, type GameState, type Order, type OrderInfo, type ResourceKind, type RulesConfig, type TroopType } from '../../engine/types';
import { isMovementOrder, paramCandidates, type CandidateContext } from './orders';

type Params = Order['params'];
export type Price = Partial<Record<ResourceKind | 'gold' | 'health', number>>;

export function priceFor(ctx: CandidateContext, rules: RulesConfig, info: OrderInfo, p: Params): Price {
  const { state, character: c } = ctx;
  const army = commandedArmy(state, c);
  const pc = state.pcs[String(p.pcId ?? state.hexes[c.hex]?.pcId)];
  const type = p.troopType as TroopType;
  const amount = Number(p.amount ?? 1);
  const count = Number(p.count ?? 1);
  const resource = p.resource as ResourceKind;
  switch (info.code) {
    case 'recruit': if (rules.troops.cost[type]) return recruitCost(state, rules, type, count); break;
    case 'create_army': if (rules.troops.cost[type]) return hireCost(state, rules, type, count); return { gold: rules.command.hireArmy.gold };
    case 'build_ships':
      if (p.kind === 'warships' || p.kind === 'transports') return scaleCost(rules.command.shipCost[p.kind], count);
      break;
    case 'equip_troops':
      if (army && type && (p.item === 'armor' || p.item === 'weapons')) return equipCost(army, type, p.item, rules);
      break;
    case 'train_troops': return {}; // manoeuvres are free
    case 'market_buy': if (resource) return { gold: buyCost(state.market, resource, amount) }; break;
    case 'market_sell': if (resource) return { [resource]: amount }; break;
    case 'pick_up_food': case 'drop_food': return { food: amount };
    case 'caravan_transport':
      if (p.resource === 'gold') return { gold: amount + Math.ceil((amount * rules.economy.transport.feePercent) / 100) };
      break;
    case 'respond_encounter': return p.response === 'offer' ? { gold: rules.encounters.dragonOfferGold } : {};
    case 'name_character': return { gold: nameCost(state, c, p, rules) };
    case 'cast_spell': return state.spells[String(p.spellId)]?.cost ?? {};
    case 'improve_pc':
      if (pc?.nationId === c.nationId) return { gold: rules.emissary.improve.cost[pc.size] };
      break;
    case 'fortify_pc': {
      if (pc?.nationId !== c.nationId) break;
      const next = FORTIFICATIONS[FORTIFICATIONS.indexOf(pc.fortification) + 1];
      if (next) return { gold: rules.emissary.fortify.cost[next], ...fortResources(state, rules, next) };
    }
  }
  return { gold: info.costGold };
}

/** Names other characters' Create Camp orders of this turn already use. */
export const orderedCampNames = (state: GameState, characterId: string): string[] =>
  state.pendingOrders.filter((o) => o.code === 'create_camp' && o.characterId !== characterId).map((o) => String(o.params.name));

// Probe only values offered by the editor. A bad default (e.g. no cavalry)
// must not prevent picking an order that works for a different troop type.
export function probeOrder(ctx: CandidateContext, rules: RulesConfig, registry: OrderRegistry, info: OrderInfo, defaults: Params, spent: ReadonlySet<string> = new Set()): { reason?: string; params: Params } {
  const { state, character, nationId, orderCode: code } = ctx;
  if (isMovementOrder(code)) return { params: defaults };
  if (code === 'market_sell' && !Number(defaults.amount)) {
    const here = pcAt(state, character.hex);
    if (here?.nationId === nationId) {
      const sellers = [...new Set(RESOURCE_KINDS.flatMap((k) => leftAfterSales(state, here, k).sellers))];
      return { params: defaults, reason: sellers.length ? `Nothing left to sell here: ${sellers.join(' and ')} already ${sellers.length > 1 ? 'sell' : 'sells'} it` : 'Nothing stored here to sell' };
    }
  }
  const choices: [string, (string | undefined)[]][] = [];
  for (const spec of info.params) {
    if (spec.optional && !(code === 'train_troops' && spec.name === 'troopType')) continue;
    // Two spells a turn, of different kinds: leave out the kinds already cast.
    const open = (id: string) => code !== 'cast_spell' || spec.name !== 'spellId' || !state.spells[id] || !spent.has(spellCategory(state.spells[id]!));
    const found = spec.type === 'hexId' ? neighborIds(character.hex).filter(id => state.hexes[id])
      : paramCandidates(ctx, spec)?.filter(c => !c.context).map(c => c.value);
    if (!found) continue;
    const values = found.filter(open);
    if (found.length && !values.length) return { params: defaults, reason: 'A second spell must be of another kind (healing, combat, conjuring, movement or lore)' };
    if (!values.length) {
      const reason = ({ pick_up_artifact: 'No artifact lying here', transfer_artifact: 'No artifact to give or no recipient',
        drop_artifact: 'No artifact carried', sabotage_bridge: 'No adjacent bridge' } as Record<string, string>)[code];
      return { params: defaults, reason: reason ?? 'No eligible target for ' + (spec.label ?? spec.name) };
    }
    // Try the default value first (e.g. the best troop type to recruit).
    const def = defaults[spec.name];
    const ordered = typeof def === 'string' && values.includes(def) ? [def, ...values.filter((v) => v !== def)] : values;
    choices.push([spec.name, spec.optional ? [undefined, ...ordered] : ordered]);
  }
  const params = { ...defaults };
  if (code === 'name_character') params.rank = [...RANK_KINDS].sort((a, b) => character.ranks[b] - character.ranks[a])[0]!;
  if (code === 'create_camp') params.name = campNames(state, nationId, orderedCampNames(state, character.id))[0]!;
  let reason: string | undefined;
  function valid(i: number): boolean {
    const choice = choices[i];
    if (choice) {
      const [name, values] = choice;
      return values.some(value => {
        if (value === undefined) delete params[name];
        else params[name] = value;
        return valid(i + 1);
      });
    }
    const errors = validateOrder(state, nationId, { code, characterId: character.id, params }, { rules, registry });
    // Spell targets are optional fields in the form and depend on the chosen spell.
    const error = code === 'cast_spell' ? spellBlock(ctx, rules, info, params, errors) : errors[0];
    // Never name the nation of somebody the player may not know is here.
    reason ??= error && /are too friendly$/.test(error) ? 'No enemy character known here' : error;
    return !error;
  }
  if (!valid(0)) {
    // No spell has a target now: any known one can still be practised.
    if (code === 'cast_spell') for (const id of character.spells) {
      const spell = state.spells[id], practice = { spellId: id, practice: true };
      if (spell && !spent.has(spellCategory(spell)) && !validateOrder(state, nationId, { code, characterId: character.id, params: practice }, { rules, registry }).length) return { params: practice };
    }
    return { params: defaults, reason: reason ?? 'No valid target' };
  }
  const suggested = { ...defaults };
  if (code === 'create_camp') suggested.name = params.name!;
  for (const [name] of choices) {
    if (params[name] !== undefined && (name in defaults || name === 'troopType' || name === 'spellId' || name === 'pcId')) suggested[name] = params[name]!;
  }
  return { params: suggested };
}

function spellBlock(ctx: CandidateContext, rules: RulesConfig, info: OrderInfo, params: Params, errors: string[]) {
  const { state, character } = ctx;
  const spell = state.spells[String(params.spellId)];
  if (!spell || !errors.length) return errors[0];
  const hardError = errors.find(e => !e.endsWith('is required'));
  if (hardError) return hardError;
  // Each effect that needs a target must have at least one valid candidate in some target field.
  const fields = info.params.filter(p => p.optional && p.type !== 'boolean');
  for (const effect of spell.effects) {
    if (!validateEffectTarget(state, rules, character, effect, {}).length) continue;
    const ok = fields.some(spec => {
      const ids = spec.type === 'hexId' ? Object.keys(state.hexes) : paramCandidates(ctx, spec)?.filter(c => !c.context).map(c => c.value);
      return ids?.some(id => !validateEffectTarget(state, rules, character, effect, { [spec.name]: id }).length);
    });
    if (!ok) return validateEffectTarget(state, rules, character, effect, {}).find(e => !e.endsWith('is required'))
      ?? 'No valid target in range for ' + spell.name;
  }
  return undefined;
}

export function orderName(info: OrderInfo): string {
  const name = info.name.replace(/^\d+(?:\s*[-/]\s*\d+)*\s*-\s*/, '');
  return name;
}

/**
 * Treasury expected after next turn: current gold + forecast income - upkeep,
 * minus the gold the pending orders cost, plus market sales (estimates; orders
 * may still fail).
 */
/** One order's effect on the treasury (+ income, - spending), for the gold popover. */
export interface GoldLine { label: string; gold: number }

/** Use the planned rate in player forecasts. Spending checks still use the current treasury. */
export function projectedEconomy(state:GameState,rules:RulesConfig,registry:OrderRegistry) {
  const id=state.playerNationId;
  const nation=state.nations[id]!;
  const tax=state.pendingOrders.find(o=>o.code==='set_tax' && !validateOrder(state,id,o,{rules,registry}).length);
  if (!tax) return state;
  return {...state,nations:{...state.nations,[id]:{...nation,taxRate:Number(tax.params.rate)}}};
}

export function expectedGold(state: GameState, rules: RulesConfig, registry: OrderRegistry): { gold: number; orders: number; net: number; lines: GoldLine[] } {
  const me = state.playerNationId;
  const n = state.nations[me];
  if (!n) return { gold: 0, orders: 0, net: 0, lines: [] };
  const f = economyForecast(state, me, rules);
  let orders = 0;
  const lines: GoldLine[] = [];
  const note = (_o: Order, c: { name: string }, delta: number, what: string): void => { if (delta) lines.push({ label: `${c.name}: ${what}`, gold: delta }); };
  // Sells are replayed in order on copies of the stores and the market: a second sale of the same
  // product finds the stores already emptied by the first, and every sale lowers the price.
  const stores: Record<string, Partial<Record<ResourceKind, number>>> = {};
  const storeOf = (pcId: string) => (stores[pcId] ??= { ...(state.pcs[pcId]?.stores ?? {}) });
  const market = { ...state.market, stock: { ...state.market.stock } };
  const sell = (k: ResourceKind, qty: number): number => {
    const g = Math.floor(sellProceeds(rules, market, k, qty) * marketFactor(state, me, 'sell'));
    market.stock[k] += qty;
    return g;
  };
  for (const o of state.pendingOrders) {
    const c = state.characters[o.characterId];
    const info = registry.info(o.code, rules);
    if (!c || !info) continue;
    if (o.code === 'nation_sell') {
      const k = o.params.resource as ResourceKind;
      const pct = Math.max(0, Math.min(100, Number(o.params.percent ?? 0)));
      let qty = 0;
      if (k) for (const p of Object.values(state.pcs)) {
        if (p.nationId !== me) continue;
        const st = storeOf(p.id);
        const n = Math.floor(((st[k] ?? 0) * pct) / 100);
        st[k] = (st[k] ?? 0) - n;
        qty += n;
      }
      if (k && qty > 0) {
        const g = sell(k, qty);
        orders -= g;
        note(o, c, g, `${info.name} (${qty} ${k})`);
      } else if (k) note(o, c, 0, '');
      continue;
    }
    if (o.code === 'market_sell') {
      const k = o.params.resource as ResourceKind;
      const pc = pcAt(state, c.hex);
      if (k && pc) {
        const st = storeOf(pc.id);
        const qty = Math.max(0, Math.min(Number(o.params.amount ?? 0), st[k] ?? 0));
        st[k] = (st[k] ?? 0) - qty;
        const g = qty > 0 ? sell(k, qty) : 0;
        orders -= g;
        note(o, c, g, `${info.name} (${qty} ${k})`);
      }
      continue;
    }
    const price = priceFor({ state, nationId: me, character: c, visible: {}, orderCode: o.code }, rules, info, o.params);
    const g = price.gold ?? 0;
    const spent = o.code === 'market_buy' ? Math.ceil(g * marketFactor(state, me, 'buy')) : g;
    orders += spent;
    note(o, c, -spent, info.name);
  }
  return { gold: n.gold + f.net - orders, orders, net: f.net, lines };
}
