/**
 * Allied intentions (pure, no DOM): what the bot nations of the player's side
 * plan this turn, shown while the player writes orders. Their routes are drawn
 * on the map and each hex they act on gets a letter:
 *   H  help: an allied army comes to / fights at a hex where we stand or act
 *   M  an allied army will be here next turn
 *   A  an allied army attacks here
 *   S  an allied agent acts here (scouting, theft, sabotage, assassination...)
 *   E  an allied emissary acts here
 *   W  an allied mage works a spell here
 *   C  an allied character will be here next turn
 */
import { commandedArmy } from '../../engine/army';
import { distanceIds, hexLabel } from '../../engine/hex';
import { nationSide } from '../../engine/odds';
import { mapOwner, nationName } from '../../engine/state';
import { TERRAIN_LABELS } from '../map/theme';
import { characterRoute, planArmyMove } from '../../engine/movement';
import type { OrderRegistry } from '../../engine/orders';
import { PHASES, type GameState, type HexId, type NationId, type Order, type OrdersByNation, type RulesConfig } from '../../engine/types';

export interface AllyRoute {
  nationId: NationId;
  path: HexId[];
  color: string;
  army: boolean;
  /** Who moves, exactly where to and why (ghost hint text). */
  text: string;
  characterId?: string;
  /** Who moves, and the rest of the sentence ("to X to threaten it"), to merge coordinated moves. */
  mover?: string;
  goal?: string;
  /** The same, in pieces for the plan list: where it ends this turn, why, and the farther goal if it stops short. */
  place?: string;
  purpose?: string;
  onward?: string;
  /** Set when this move answers one of the player's letters: the reply and the route planned before it. */
  reply?: string;
  previous?: HexId[];
}

export interface AllyMark {
  letter: 'H' | 'M' | 'A' | 'S' | 'E' | 'W' | 'C';
  nationId: NationId;
  color: string;
  text: string;
  /** Touches a hex where the player stands or acts (only these are drawn as letters on the map). */
  affectsPlayer: boolean;
  /** Who acts here: an army (by its commander) or a lone character. */
  mover?: 'army' | 'character';
  characterId?: string;
  armyId?: string;
  /** For moves: false when this is the ordered goal but it will not be reached this turn. */
  arrives?: boolean;
  /** For moves that stop short: the ordered destination. */
  destination?: HexId;
}

export interface AllyPlans {
  routes: AllyRoute[];
  marks: Record<HexId, AllyMark[]>;
}

/** Nations of the player's side (committed neutrals count; an uncommitted neutral player has no allies). */
export function allyNations(state: GameState): NationId[] {
  const me = state.nations[state.playerNationId];
  const side = me?.committedAlliance ?? me?.alliance;
  if (!me || side === 'neutral') return [];
  return Object.values(state.nations)
    .filter((n) => n.id !== me.id && !n.eliminated && (n.committedAlliance ?? n.alliance) === side)
    .map((n) => n.id)
    .sort();
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Where an order acts (its target, else where the character stands). */
export function orderTargetHex(state: GameState, order: Order): HexId | undefined {
  const c = state.characters[order.characterId];
  const p = order.params;
  const pc = state.pcs[str(p.pcId)];
  if (pc) return pc.hex;
  const t = state.characters[str(p.characterId)];
  if (t && order.code !== 'transfer_command') return t.hex;
  const a = state.armies[str(p.armyId)];
  if (a) return a.hex;
  if (str(p.hexId) && state.hexes[str(p.hexId)]) return str(p.hexId);
  return c?.hex;
}

/** Final hexes of a character's movement this turn (from its orders), for marches and attacks after moving. */
function routeOf(state: GameState, order: Order, rules: RulesConfig): { path: HexId[]; army: boolean; target: HexId } | null {
  const c = state.characters[order.characterId];
  if (!c) return null;
  const dest = str(order.params.destination);
  const path = Array.isArray(order.params.path) ? (order.params.path as unknown[]).filter((x): x is string => typeof x === 'string') : undefined;
  if (order.code === 'move_navy' || order.code === 'move_army' || order.code === 'force_march') {
    const army = commandedArmy(state, c);
    if (!army) return null;
    const plan = planArmyMove(state, army, { naval:order.code === 'move_navy', ...(path?.length ? { path } : {}), ...(dest && !path?.length ? { destination: dest } : {}), evasive: order.params.evasive === true, forced: order.code === 'force_march' }, rules);
    if (typeof plan === 'string' || !plan.steps.length) return null;
    const reached = plan.steps[plan.steps.length - 1]!.hex;
    return { path: [army.hex, ...plan.steps.map((s) => s.hex)], army: true, target: path?.length ? path[path.length - 1]! : dest || reached };
  }
  if (order.code === 'move_character' || order.code === 'move_company') {
    const route = dest ? characterRoute(state, c.hex, dest) : null;
    return route?.length ? { path: [c.hex, ...route.slice(0, rules.movement.characterPoints)], army: false, target: dest } : null;
  }
  return null;
}

const AGENT = new Set(['steal_gold', 'sabotage_fortification', 'sabotage_bridge', 'assassinate', 'kidnap', 'rescue', 'scout_hex', 'scout_area', 'scout_character', 'scout_pc', 'guard']);
const EMISSARY = new Set(['influence_pc', 'influence_up', 'influence_down', 'create_camp', 'improve_pc', 'fortify_pc', 'recruit_character']);

/** Hexes the player is present at or acts on this turn (own PCs, armies, characters, pending order targets). */
export function playerFootprint(state: GameState, rules: RulesConfig): Set<HexId> {
  const me = state.playerNationId;
  const out = new Set<HexId>();
  for (const pc of Object.values(state.pcs)) if (pc.nationId === me) out.add(pc.hex);
  for (const a of Object.values(state.armies)) if (a.nationId === me) out.add(a.hex);
  for (const c of Object.values(state.characters)) if (c.nationId === me && c.status !== 'dead') out.add(c.hex);
  for (const o of state.pendingOrders) {
    const r = routeOf(state, o, rules);
    if (r) out.add(r.path[r.path.length - 1]!);
    const t = orderTargetHex(state, o);
    if (t) out.add(t);
  }
  return out;
}

/** Exact description of a destination: PC (whose), hostile or friendly armies there, or terrain. */
export function placeText(state: GameState, hex: HexId, nationId: NationId): string {
  const h = state.hexes[hex];
  const at = hexLabel(hex);
  const me = state.playerNationId;
  const pc = h?.pcId ? state.pcs[h.pcId] : undefined;
  const mySide = nationSide(state, nationId);
  const foe = Object.values(state.armies).find((a) => a.hex === hex && a.nationId !== nationId && nationSide(state, a.nationId) !== mySide);
  if (pc && !(pc.hidden && pc.nationId !== me)) {
    if (pc.nationId !== me && mapOwner(state, pc) === undefined) return pc.name + ' (' + at + ', Unknown owner)';
    const owner = pc.nationId === me ? 'your' : pc.nationId === nationId ? 'their own' : pc.nationId ? `${nationName(state, pc.nationId)}'s` : 'the independent';
    return `${owner} ${pc.size.replace('_', ' ')} ${pc.name} (${at})`;
  }
  if (foe) return `the enemy army ${foe.name} of ${nationName(state, foe.nationId)} (${at})`;
  const mine = Object.values(state.armies).find((a) => a.hex === hex && a.nationId === me);
  if (mine) return `your army ${mine.name} (${at})`;
  return `${h ? TERRAIN_LABELS[h.terrain].toLowerCase() : 'open land'} at ${at}`;
}

/** Why a character moves: its other orders this turn, else what waits at the destination. */
function objectiveText(state: GameState, list: readonly Order[], o: Order, end: HexId, registry: OrderRegistry, rules: RulesConfig): string {
  // Only orders resolved after movement happen at the destination; earlier ones (agent, emissary,
  // mage, recruitment) are carried out where the character stands before it sets off.
  const afterMove = (x: Order): boolean => PHASES.indexOf(registry.get(x.code)?.phase ?? 'admin') > PHASES.indexOf('movement');
  const others = list.filter((x) => x.characterId === o.characterId && x !== o && afterMove(x));
  const me = state.playerNationId;
  const pc = state.hexes[end]?.pcId ? state.pcs[state.hexes[end]!.pcId!] : undefined;
  for (const x of others) {
    if (x.code === 'attack_pc') return pc ? `to capture ${pc.name}` : 'to assault the settlement there';
    if (x.code === 'destroy_pc') return pc ? `to destroy ${pc.name}` : 'to destroy the settlement there';
    if (x.code === 'attack_army') {
      const target = state.armies[str(x.params.armyId)];
      return target ? `to attack ${target.name} (${nationName(state, target.nationId)})` : 'to give battle';
    }
  }
  for (const x of others) {
    if (x.code === 'defend') return 'to hold the position';
    if (x.code === 'threaten_pc') return pc ? `to make ${pc.name} yield` : 'to threaten the settlement';
    if (x.code === 'siege_pc') return pc ? `to besiege ${pc.name}` : 'to lay siege';
    {
      const name = registry.info(x.code, rules)?.name.replace(/^[\d\s/-]+- /, '') ?? x.code;
      return `to ${name.toLowerCase()}`;
    }
  }
  // The bot says why it moves a lone character: use that rather than guess from the destination.
  if (o.why) {
    const where = pc ? pc.name : 'there';
    const why: Record<NonNullable<Order['why']>, string> = {
      scout: 'to scout the land around it', home: 'to return home', emissary: pc ? `to work on ${where}'s loyalty` : 'to found or improve a settlement',
      agent: pc ? `to strike at ${where} (spying, theft or sabotage)` : 'to strike there', curse: 'to curse an enemy character there',
      artifact: 'to recover an artifact', company: 'to join a company there',
    };
    // A company on the march (Move Company) heads for the PC it will work on, not to a rally point.
    if (o.why === 'company' && o.code === 'move_company') return pc ? `to work on ${where}'s loyalty as a company` : 'to march on together as a company';
    return why[o.why];
  }
  if (pc?.nationId === me) return 'to support you';
  if (Object.values(state.armies).some((a) => a.hex === end && a.nationId === me)) return 'to join your army';
  if (pc && pc.nationId === state.characters[o.characterId]?.nationId) return 'to reinforce it';
  const side = nationSide(state, state.characters[o.characterId]?.nationId ?? '');
  // Only armies can threaten or confront; a lone character just goes there (its orders, if any, were matched above).
  const army = o.code === 'move_navy' || o.code === 'move_army' || o.code === 'force_march';
  // A lone character: say what its best skill can do there; a plain commander can do nothing to it.
  const ch = state.characters[o.characterId];
  const best = ch ? (['agent', 'emissary', 'mage', 'command'] as const).reduce((b, k) => (ch.ranks[k] > ch.ranks[b] ? k : b), 'command') : 'command';
  if (pc?.nationId && nationSide(state, pc.nationId) !== side) {
    if (army) return 'to bear down on it';
    return { agent: 'to spy on it', emissary: 'to sway its people', mage: 'to work magic there', command: 'to take position' }[best];
  }
  if (Object.values(state.armies).some((a) => a.hex === end && nationSide(state, a.nationId) !== side)) {
    if (army) return 'to confront it';
    return best === 'agent' ? 'to shadow it' : 'to take position';
  }
  return 'to take position';
}

/** Routes and per-hex marks of the allies' planned orders. */
export function allyPlans(state: GameState, orders: OrdersByNation, rules: RulesConfig, registry: OrderRegistry): AllyPlans {
  const routes: AllyRoute[] = [];
  const marks: Record<HexId, AllyMark[]> = {};
  const mine = playerFootprint(state, rules);
  for (const nationId of allyNations(state)) {
    const nation = state.nations[nationId]!;
    const list = orders[nationId] ?? [];
    const ends = new Map<string, HexId>();
    const mark = (hex: HexId | undefined, letter: AllyMark['letter'], text: string, extra: Partial<AllyMark> = {}): void => {
      if (!hex) return;
      const help = mine.has(hex) && (letter === 'M' || letter === 'A') && extra.arrives !== false;
      const m: AllyMark = { letter: help ? 'H' : letter, nationId, color: nation.color, text: `${nation.name}: ${text}`, affectsPlayer: mine.has(hex), ...extra };
      const at = (marks[hex] ??= []);
      if (!at.some((x) => x.letter === m.letter && x.nationId === nationId && x.text === m.text)) at.push(m);
    };
    for (const o of list) {
      const r = routeOf(state, o, rules);
      if (!r) continue;
      const end = r.path[r.path.length - 1]!;
      const c = state.characters[o.characterId];
      const army = c ? commandedArmy(state, c) : undefined;
      const mover = r.army ? (army?.name ?? 'Our army') : (c?.name ?? 'Our envoy');
      const shortOf = r.target !== end && state.hexes[r.target] ? r.target : undefined;
      const place = placeText(state, end, nationId);
      const purpose = objectiveText(state, list, o, shortOf ?? end, registry, rules);
      const onward = shortOf ? `${placeText(state, shortOf, nationId)} ${purpose}` : undefined;
      const goal = onward ? `as far as ${place} this turn, on the way to ${onward}` : `to ${place} ${purpose}`;
      const text = `${mover} ${r.army ? 'marches' : 'travels'} ${goal}.`;
      routes.push({ nationId, path: r.path, color: nation.color, army: r.army, text, characterId: o.characterId, mover, goal, place, ...(onward ? { onward } : { purpose }) });
      ends.set(o.characterId, end);
      const who = r.army ? (army?.name ?? 'an army') : (c?.name ?? 'a character');
      const base: Partial<AllyMark> = { mover: r.army ? 'army' : 'character', characterId: o.characterId, ...(army && r.army ? { armyId: army.id } : {}) };
      const short = r.target !== end && !!state.hexes[r.target];
      mark(end, r.army ? 'M' : 'C', short ? `${who} will be here next turn (on the way to ${hexLabel(r.target)})` : `${who} will be here next turn`,
        { ...base, arrives: true, ...(short ? { destination: r.target } : {}) });
      if (short) mark(r.target, r.army ? 'M' : 'C', `${who} is heading here (next turn only as far as ${hexLabel(end)})`, { ...base, arrives: false });
    }
    for (const o of list) {
      const c = state.characters[o.characterId];
      const name = registry.info(o.code, rules)?.name.replace(/^[\d\s/-]+- /, '') ?? o.code;
      const who = c?.name ?? 'someone';
      const by: Partial<AllyMark> = { mover: c && commandedArmy(state, c) && (o.code === 'attack_army' || o.code === 'attack_pc' || o.code === 'destroy_pc') ? 'army' : 'character', characterId: o.characterId };
      if (o.code === 'attack_army' || o.code === 'attack_pc' || o.code === 'destroy_pc') mark(ends.get(o.characterId) ?? c?.hex, 'A', `${who}: ${name}`, by);
      else if (AGENT.has(o.code)) mark(orderTargetHex(state, o), 'S', `${who}: ${name}`, by);
      else if (EMISSARY.has(o.code)) mark(orderTargetHex(state, o), 'E', `${who}: ${name}`, by);
      else if (o.code === 'cast_spell') mark(orderTargetHex(state, o), 'W', `${who}: ${state.spells[str(o.params.spellId)]?.name ?? 'a spell'}`, by);
    }
  }
  return { routes, marks };
}

/**
 * One text for a coordinated group: moves with the same goal are merged
 * ("Gildor (Noldo Elves), Feamire (Sinda Elves) and Legolas (Silvan Elves) travel to X to threaten it.").
 */
export function groupHintText(_state: GameState, group: readonly AllyRoute[]): string {
  const goals: string[] = [];
  for (const r of group) {
    const g = r.goal ?? r.text;
    if (!goals.includes(g)) goals.push(g);
  }
  const marching = group.every((r) => r.army);
  const many = new Set(group.map((r) => r.characterId ?? r.text)).size > 1;
  const subject = many ? 'We' : 'I';
  const verb = marching ? 'march' : 'travel';
  return goals.map((g, i) => (group[0]!.goal ? (i === 0 ? `${subject} ${verb} ${g}.` : `Others go ${g}.`) : g)).join(' ');
}

/**
 * Routes grouped for ghost hints: routes whose ends are within one hex of each other
 * form one coordinated move. Coordinated (multi-nation) groups first, then by size.
 */
export function allyHintGroups(routes: readonly AllyRoute[]): AllyRoute[][] {
  const groups: AllyRoute[][] = [];
  for (const r of routes) {
    const end = r.path[r.path.length - 1]!;
    const g = groups.find((x) => x.some((y) => distanceIds(y.path[y.path.length - 1]!, end) <= 1));
    if (g) g.push(r);
    else groups.push([r]);
  }
  const nations = (g: AllyRoute[]): number => new Set(g.map((r) => r.nationId)).size;
  return groups.sort((a, b) => nations(b) - nations(a) || b.length - a.length);
}
