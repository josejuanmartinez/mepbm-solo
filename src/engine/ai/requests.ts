/**
 * Letters between the player and allied bot nations (pure, deterministic).
 *
 * Player -> ally (answerLetter): "march your army here", "move your company here",
 * "join my company here with a character of this class". The ally answers at once:
 * it agrees only if it has someone free and near enough (this turn for armies and
 * companies, rules.letters.maxTravelTurns for a joining envoy), if the idea is sound
 * (an army does not walk into a stronger enemy: rules.letters.safetyRatio), and if a
 * willingness roll passes (lower when the unit is busy with an attack or guarding home).
 * An accepted letter carries the replacement orders for that ally character; the UI
 * applies them to the ally's planned orders (applyLetters) and the map shows the old
 * and new routes. Joining a company needs both nations friendly toward each other
 * (rules.companies), like the Join Company order itself.
 *
 * Ally -> player (allyCalls): when an ally's attack this turn is in doubt and a player
 * army can reach the place in time, or an ally's company works near a player character
 * of the same calling, the ally asks for help. Only those cases: no call when the
 * player could not make a difference.
 */
import { armyBaseStrength, activeCommander } from '../combat';
import { commandedArmy } from '../army';
import { hexLabel } from '../hex';
import { characterRoute, planArmyMove, areHostile } from '../movement';
import { companyAllowed, companyMembers } from '../orders/movement';
import { createRng, seedFromString } from '../rng';
import { armyTroopCount, capitalOf, isCharacterFree, nationName, pcAt } from '../state';
import { goldRouteBlock, nationIncome, nationUpkeep, pcUnderSiege, unavoidableShortfall } from '../economy';
import { warEffort } from './support';
import { nationSide } from '../odds';
import { buyoutPlan } from '../market';
import { ordersAllowed, RULES } from '../rules';
import { knownSpells } from '../effects';
import { isWater, RESOURCE_KINDS, type AllyLetter, type Army, type Character, type CompanyClass, type GameState, type HexId, type LetterKind, type NationId, type Order, type OrdersByNation, type RankKind, type RulesConfig } from '../types';

export interface LetterRequest {
  to: NationId;
  kind: LetterKind;
  hex: HexId;
  /** join_company: the player's company commander. */
  leaderId?: string;
  charClass?: CompanyClass;
  /** send_gold: how much gold is asked for. */
  amount?: number;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const MOVES = new Set(['move_navy', 'move_army', 'force_march', 'move_character', 'move_company']);
const ATTACKS = new Set(['attack_pc', 'destroy_pc', 'attack_army', 'threaten_pc', 'siege_pc']);
const CLASS_NAMES: Record<CompanyClass, string> = { agent: 'agents', emissary: 'emissaries', mage: 'mages', command: 'captains' };

/** Letters the player may still send to this ally this turn. */
export function lettersLeft(state: GameState, to: NationId, rules: RulesConfig): number {
  const sent = (state.letters ?? []).filter((l) => l.turn === state.turn && l.to === to).length;
  return Math.max(0, rules.letters.perAllyPerTurn - sent);
}

/** Where an army's planned move this turn ends (from its commander's orders), else where it stands. */
function plannedPath(state: GameState, c: Character, orders: readonly Order[], rules: RulesConfig): HexId[] {
  const army = commandedArmy(state, c);
  for (const o of orders) {
    if (o.characterId !== c.id || !MOVES.has(o.code)) continue;
    if (army && (o.code === 'move_navy' || o.code === 'move_army' || o.code === 'force_march')) {
      const path = Array.isArray(o.params.path) ? (o.params.path as unknown[]).map(str).filter(Boolean) : undefined;
      const dest = str(o.params.destination);
      const plan = planArmyMove(state, army, { naval:o.code === 'move_navy', ...(path?.length ? { path } : {}), ...(dest && !path?.length ? { destination: dest } : {}), forced: o.code === 'force_march' }, rules);
      if (typeof plan !== 'string' && plan.steps.length) return [army.hex, ...plan.steps.map((s) => s.hex)];
    } else {
      const route = characterRoute(state, c.hex, str(o.params.destination));
      if (route?.length) return [c.hex, ...route.slice(0, rules.movement.characterPoints)];
    }
  }
  return [army?.hex ?? c.hex];
}

/** Rough field strength of armies (attack role) and of what defends a hex against a nation. */
function power(state: GameState, a: Army, rules: RulesConfig, role: 'attack' | 'defend', hex: HexId): number {
  const t = state.hexes[hex]?.terrain ?? 'plains';
  return armyBaseStrength(a, role, t, rules);
}

export function enemyPowerAt(state: GameState, nationId: NationId, hex: HexId, rules: RulesConfig): number {
  let p = 0;
  for (const a of Object.values(state.armies)) {
    if (a.hex === hex && armyTroopCount(a) > 0 && a.nationId !== nationId && areHostile(state, nationId, a.nationId, rules)) p += power(state, a, rules, 'defend', hex);
  }
  const pc = pcAt(state, hex);
  if (pc?.nationId && pc.nationId !== nationId && areHostile(state, nationId, pc.nationId, rules)) {
    const c = rules.combat;
    p += c.pcSizeDefense[pc.size] + c.fortification[pc.fortification];
  }
  return p;
}

/** Friendly armies (the player's included) that will stand at the hex: there now with no move away, or marching there. */
function friendlyPowerAt(state: GameState, side: NationId, hex: HexId, orders: OrdersByNation, rules: RulesConfig, skip?: string): number {
  let p = 0;
  for (const a of Object.values(state.armies)) {
    if (a.id === skip || armyTroopCount(a) <= 0 || areHostile(state, side, a.nationId, rules)) continue;
    const c = activeCommander(state, a);
    const list = a.nationId === state.playerNationId ? state.pendingOrders : orders[a.nationId] ?? [];
    const end = c ? plannedPath(state, c, list, rules).at(-1) : a.hex;
    if (end === hex) p += power(state, a, rules, 'attack', hex);
  }
  return p;
}

function seeded(state: GameState, key: string) {
  return createRng(seedFromString(`${state.rngState}|${state.turn}|${key}`));
}

const rankOf = (c: Character, k: RankKind): number => c.ranks[k];

/** Busy-ness of a character: attacking, or holding an own PC with enemies near. */
function busyness(state: GameState, c: Character, orders: readonly Order[]): number {
  let b = 0;
  if (orders.some((o) => o.characterId === c.id && ATTACKS.has(o.code))) b += 1;
  const pc = pcAt(state, c.hex);
  if (pc?.nationId === c.nationId && pc.capital) b += 0.5;
  return b;
}

/**
 * A letter to "anyone": every ally with letters left reads it, and the first one that
 * agrees answers (one letter is spent on that ally). If nobody agrees, the first refusal
 * comes back. Null when no ally has letters left.
 */
export function answerAnyone(state: GameState, ordersByNation: OrdersByNation, allies: readonly NationId[], req: Omit<LetterRequest, 'to'>, rules: RulesConfig): AllyLetter | null {
  let refusal: AllyLetter | null = null;
  for (const to of allies) {
    if (lettersLeft(state, to, rules) <= 0) continue;
    const ans = answerLetter(state, ordersByNation[to] ?? [], { ...req, to }, rules);
    if (ans.accepted) return ans;
    refusal ??= ans;
  }
  return refusal && { ...refusal, reply: `Every ally declined. ${nationName(state, refusal.to)} wrote: ${refusal.reply}` };
}

/**
 * The ally's answer to a player's letter (orders = the ally's planned orders this turn).
 * Deterministic for a given state, turn and letter number.
 */
export function answerLetter(state: GameState, orders: readonly Order[], req: LetterRequest, rules: RulesConfig): AllyLetter {
  const id = (state.letters?.length ?? 0) + 1;
  const base: AllyLetter = { id, turn: state.turn, to: req.to, kind: req.kind, hex: req.hex, accepted: false, reply: '', ...(req.leaderId ? { leaderId: req.leaderId } : {}), ...(req.charClass ? { charClass: req.charClass } : {}) };
  const ally = state.nations[req.to];
  const where = hexLabel(req.hex);
  const no = (reply: string): AllyLetter => ({ ...base, reply });
  if (!ally || ally.eliminated || ally.collapsedTurn !== undefined) return no('No answer came: the messenger found no court to receive him.');
  if (!state.hexes[req.hex] || isWater(state.hexes[req.hex]!.terrain)) return no(`Our scribes cannot find a road to ${where}; send us a place on land.`);
  const rng = seeded(state, `letter|${id}|${req.to}`);
  const willing = (busy: number): boolean => rng.chance(Math.max(5, rules.letters.willingness - busy * rules.letters.busyPenalty));
  const keepOthers = (c: Character): Order[] => orders.filter((o) => o.characterId === c.id && !MOVES.has(o.code) && !ATTACKS.has(o.code));
  const mine = state.playerNationId;

  if (req.kind === 'send_gold') {
    // Rulebook 948: gold goes treasury to treasury, sent by a character at the ally's capital.
    const mySide = nationSide(state, mine);
    if (mySide === null) return no('You are sworn to neither alliance, and our gold goes only to sworn allies.');
    if (nationSide(state, req.to) !== mySide) return no(`We are not sworn to the ${mySide === 'free' ? 'Free Peoples' : 'Dark Servants'}, and our gold goes only to sworn allies.`);
    const asked = Math.max(0, Math.floor(req.amount ?? 0));
    const from = capitalOf(state, req.to);
    const dest = capitalOf(state, mine);
    if (!from || !dest) return no('Our caravans have no capital to leave from, or you none to receive them.');
    const blocked = goldRouteBlock(state, req.to, mine, rules);
    if (blocked) return no(blocked);
    const net = nationIncome(state, req.to, rules).gold - nationUpkeep(state, req.to, rules).gold;
    const reserve = Math.max(0, -net) * rules.ai.reserveTurns + rules.ai.minReserveGold;
    const spare = Math.floor(((ally.gold - reserve) * rules.ai.aid.maxSharePercent) / 100);
    if (spare < rules.ai.aid.minGift) return no(`Our own coffers are near empty (${ally.gold} gold against ${nationUpkeep(state, req.to, rules).gold} upkeep a turn). We cannot spare gold now.`);
    const sender = Object.values(state.characters).filter((c) => c.nationId === req.to && c.hex === from.hex && isCharacterFree(c))
      .sort((a, b) => busyness(state, a, orders) - busyness(state, b, orders) || (a.id < b.id ? -1 : 1))[0];
    if (!sender) return no('No one of rank stands at our capital to sign for the caravans this turn.');
    if (!willing(busyness(state, sender, orders))) return no(`${sender.name} has the treasury's seal and other debts to settle first. Ask us next turn.`);
    const amount = Math.min(asked || spare, spare);
    const send: Order = { characterId: sender.id, code: 'caravan_transport', params: { fromPcId: from.id, pcId: dest.id, resource: 'gold', amount } };
    const newOrders = [send, ...orders.filter((o) => o.characterId === sender.id && o.code !== 'caravan_transport')].slice(0, 2);
    return {
      ...base, hex: dest.hex, amount, accepted: true, characterId: sender.id, orders: newOrders,
      reply: amount < asked
        ? `We cannot give all you ask, but ${sender.name} sends ${amount} gold by caravan to ${dest.name}. It arrives with this turn's accounts, less the carriers' tenth.`
        : `${sender.name} sends ${amount} gold by caravan to ${dest.name}. It arrives with this turn's accounts, less the carriers' tenth.`,
    };
  }

  if (req.kind === 'stop_theft') {
    // Sworn allies always agree; theftBanUntil (orders/agent.ts) reads the accepted letter.
    const side = nationSide(state, mine);
    if (side === null || nationSide(state, req.to) !== side) return no('We are sworn to different causes, and owe your treasury nothing.');
    const until = state.turn + rules.agent.steal.allyStopTurns - 1;
    return { ...base, accepted: true, reply: `You have our word: no agent of ours will touch your gold through turn ${until}.` };
  }

  if (req.kind === 'move_army') {
    const candidates = Object.values(state.armies)
      .filter((a) => a.nationId === req.to && armyTroopCount(a) > 0 && activeCommander(state, a))
      .map((a) => {
        const plan = a.hex === req.hex ? null : planArmyMove(state, a, { destination: req.hex, forced: false }, rules);
        const reach = a.hex === req.hex || (plan !== null && typeof plan !== 'string' && plan.steps.at(-1)?.hex === req.hex && !plan.outOfPoints);
        return { a, plan, reach };
      })
      .filter((x) => x.reach);
    if (!candidates.length) return no(`Alas, none of our hosts can reach ${where} before the moon turns. Ask us again when we stand nearer.`);
    const enemy = enemyPowerAt(state, req.to, req.hex, rules);
    const best = candidates
      .map((x) => ({ ...x, c: activeCommander(state, x.a)!, strength: power(state, x.a, rules, 'attack', req.hex) }))
      .sort((p, q) => busyness(state, p.c, orders) - busyness(state, q.c, orders) || q.strength - p.strength)[0]!;
    const together = best.strength + friendlyPowerAt(state, req.to, req.hex, { [req.to]: [...orders] }, rules, best.a.id);
    if (enemy > 0 && together < enemy * rules.letters.safetyRatio) {
      return no(`${best.a.name} would be cut to pieces at ${where}: the foe there is too strong for us, even with your help. Gather more spears and write again.`);
    }
    const busy = busyness(state, best.c, orders);
    if (!willing(busy)) return no(`${best.c.name} must hold to the task already set; ${best.a.name} cannot be spared this turn.`);
    const previousPath = plannedPath(state, best.c, orders, rules);
    const hostile = Object.values(state.armies).some((a) => a.hex === req.hex && armyTroopCount(a) > 0 && areHostile(state, req.to, a.nationId, rules));
    const move: Order[] = best.a.hex === req.hex ? [] : [{ characterId: best.c.id, code: 'move_army', params: { destination: req.hex } }];
    const stance: Order = hostile ? { characterId: best.c.id, code: 'attack_army', params: {} } : { characterId: best.c.id, code: 'defend', params: {} };
    const newOrders = [...move, stance, ...keepOthers(best.c)].slice(0, 2);
    const path = best.plan && typeof best.plan !== 'string' ? [best.a.hex, ...best.plan.steps.map((s) => s.hex)] : [best.a.hex];
    return {
      ...base, accepted: true, characterId: best.c.id, orders: newOrders, previousPath, path,
      reply: `At your word, ${best.c.name} turns ${best.a.name} toward ${where}${hostile ? ' and will fall upon the enemy there' : ' to stand with you'}. Do not leave us alone on that field.`,
    };
  }

  if (req.kind === 'move_company') {
    const leaders = Object.values(state.characters).filter((c) => c.nationId === req.to && c.companyLeaderId === c.id && isCharacterFree(c) && companyMembers(state, c.id).length > 1);
    const reach = leaders
      .map((c) => ({ c, route: c.hex === req.hex ? [] : characterRoute(state, c.hex, req.hex) }))
      .filter((x) => x.route && x.route.length <= rules.movement.characterPoints);
    if (!leaders.length) return no('We have no company on the road at present.');
    if (!reach.length) return no(`Our company is too far from ${where} to arrive this turn.`);
    const best = reach.sort((p, q) => busyness(state, p.c, orders) - busyness(state, q.c, orders) || p.route!.length - q.route!.length)[0]!;
    if (!willing(busyness(state, best.c, orders))) return no(`${best.c.name}'s company has business of its own this turn and must see it through.`);
    const previousPath = plannedPath(state, best.c, orders, rules);
    const newOrders: Order[] = [...(best.route!.length ? [{ characterId: best.c.id, code: 'move_company', params: { destination: req.hex } }] : []), ...keepOthers(best.c)].slice(0, 2);
    return {
      ...base, accepted: true, characterId: best.c.id, orders: newOrders, previousPath, path: [best.c.hex, ...best.route!],
      reply: `${best.c.name} gathers the company (${companyMembers(state, best.c.id).map((m) => m.name).join(', ')}) and sets out for ${where}.`,
    };
  }

  if (isTask(req.kind)) {
    const kind = req.kind, cls = TASK_CLASS[kind];
    const pc = pcAt(state, req.hex);
    if (kind === 'send_emissary' && !pc) return no(`There is no settlement at ${where} for an emissary to work in.`);
    const able = Object.values(state.characters)
      .filter((c) => c.nationId === req.to && isCharacterFree(c) && !c.armyId && !c.companyLeaderId && rankOf(c, cls) > 0 && (kind !== 'send_curse' || curseOf(state, c)))
      .map((c) => ({ c, route: c.hex === req.hex ? [] : characterRoute(state, c.hex, req.hex) }))
      .filter((x) => x.route && x.route.length <= rules.movement.characterPoints * rules.letters.maxTravelTurns);
    if (!able.length) return no(kind === 'send_curse' ? `None of our mages near ${where} knows a curse.` : `We have no ${CLASS_NAMES[cls]} free near ${where}.`);
    const best = able.sort((p, q) => busyness(state, p.c, orders) - busyness(state, q.c, orders) || rankOf(q.c, cls) - rankOf(p.c, cls) || p.route!.length - q.route!.length)[0]!;
    if (!willing(busyness(state, best.c, orders))) return no(`${best.c.name} is bound to other errands this turn.`);
    const turns = Math.ceil(best.route!.length / rules.movement.characterPoints);
    const list = taskOrders(state, best.c, kind, req.hex, rules);
    const what = { send_curse: 'lay a curse on the foe we find', send_agent: 'work in the shadows', send_emissary: 'speak with the people' }[kind];
    return {
      ...base, accepted: true, characterId: best.c.id, previousPath: plannedPath(state, best.c, orders, rules),
      path: [best.c.hex, ...best.route!.slice(0, rules.movement.characterPoints)], activeUntil: state.turn + turns,
      ...(list ? { orders: list } : {}),
      reply: turns ? `${best.c.name} sets out for ${where}${turns > 1 ? ` (${turns} turns on the road)` : ''} and will ${what} on arrival.`
        : list ? `${best.c.name} is already at ${where} and will ${what} this turn.` : `${best.c.name} is already at ${where} and will watch for a chance.`,
    };
  }

  // join_company
  const leader = req.leaderId ? state.characters[req.leaderId] : undefined;
  const cls = req.charClass ?? 'agent';
  if (!leader || leader.nationId !== mine || !isCharacterFree(leader)) return no('Whose company do you mean? Name your company commander.');
  const hex = leader.hex;
  const candidates = Object.values(state.characters)
    .filter((c) => c.nationId === req.to && isCharacterFree(c) && !c.armyId && !c.companyLeaderId && rankOf(c, cls) > 0)
    .map((c) => ({ c, route: c.hex === hex ? [] : characterRoute(state, c.hex, hex) }))
    .filter((x) => x.route && x.route.length <= rules.movement.characterPoints * rules.letters.maxTravelTurns);
  if (!candidates.some(() => true)) return no(`We have no ${CLASS_NAMES[cls]} free near ${hexLabel(hex)}.`);
  const best = candidates.sort((p, q) => rankOf(q.c, cls) - rankOf(p.c, cls) || p.route!.length - q.route!.length)[0]!;
  if (!companyAllowed(state, best.c, leader, rules)) {
    return no(`${best.c.name} would gladly ride with ${leader.name}, but our courts are not yet sworn friends. Raise our relations to friendly, and we shall do the same.`);
  }
  if (companyMembers(state, leader.id).length >= rules.companies.maxMembers) return no(`${leader.name}'s company is already full.`);
  if (!willing(busyness(state, best.c, orders))) return no(`${best.c.name} is bound to other errands this turn.`);
  const turns = Math.max(1, Math.ceil(best.route!.length / rules.movement.characterPoints));
  const previousPath = plannedPath(state, best.c, orders, rules);
  const step = best.route!.length ? [{ characterId: best.c.id, code: 'move_character', params: { destination: best.route![Math.min(best.route!.length, rules.movement.characterPoints) - 1]! } }] : [{ characterId: best.c.id, code: 'join_company', params: { characterId: leader.id } }];
  return {
    ...base, hex, accepted: true, characterId: best.c.id, orders: step, previousPath,
    path: [best.c.hex, ...best.route!.slice(0, rules.movement.characterPoints)], activeUntil: state.turn + turns,
    reply: best.route!.length
      ? `${best.c.name}, among our best ${CLASS_NAMES[cls]}, sets out for ${hexLabel(hex)} and will join ${leader.name}'s company on arrival${turns > 1 ? ` (${turns} turns on the road)` : ' next turn'}. Keep the company there.`
      : `${best.c.name} joins ${leader.name}'s company at once.`,
  };
}

const TASK_CLASS = { send_curse: 'mage', send_agent: 'agent', send_emissary: 'emissary' } as const;
type TaskKind = keyof typeof TASK_CLASS;
const isTask = (k: LetterKind): k is TaskKind => k in TASK_CLASS;

/** The strongest curse a character knows. */
function curseOf(state: GameState, c: Character): string | undefined {
  const known = knownSpells(state, c).filter((id) => state.spells[id]?.effects.some((e) => e.type === 'curse'));
  const power = (id: string): number => Math.max(...state.spells[id]!.effects.map((e) => (e.type === 'curse' ? e.rankDivisor ? 100 / e.rankDivisor : e.damage : 0)));
  return known.sort((a, b) => power(b) - power(a) || (a < b ? -1 : 1))[0];
}

/** What an ally's character does about a letter that sends it to `hex`: travel, then act there. */
function taskOrders(state: GameState, c: Character, kind: TaskKind, hex: HexId, rules: RulesConfig): Order[] | undefined {
  const order = (code: string, params: Order['params']): Order[] => [{ characterId: c.id, code, params }];
  if (c.hex !== hex) {
    const route = characterRoute(state, c.hex, hex);
    return route?.length ? order('move_character', { destination: route[Math.min(route.length, rules.movement.characterPoints) - 1]! }) : undefined;
  }
  const hostile = (id: NationId): boolean => areHostile(state, c.nationId, id, rules);
  const pc = pcAt(state, hex);
  if (kind === 'send_emissary') return pc && pc.nationId !== c.nationId && (!pc.nationId || hostile(pc.nationId)) ? order('influence_down', { pcId: pc.id }) : undefined;
  // Only people they or we saw here lately.
  const seen = (t: Character): boolean => [c.nationId, state.playerNationId].some((n) => {
    const s = state.characterSightings?.[n]?.[t.id];
    return !!s && s.hex === hex && s.turn >= state.turn - 1;
  });
  const total = (t: Character): number => t.ranks.command + t.ranks.agent + t.ranks.emissary + t.ranks.mage;
  const foe = Object.values(state.characters).filter((t) => t.hex === hex && t.status === 'active' && hostile(t.nationId) && seen(t))
    .sort((a, b) => total(b) - total(a) || (a.id < b.id ? -1 : 1))[0];
  if (kind === 'send_curse') {
    const spellId = curseOf(state, c);
    return foe && spellId ? order('cast_spell', { spellId, characterId: foe.id }) : undefined;
  }
  if (foe && c.ranks.agent >= rules.agent.assassinate.minRank) return order('assassinate', { characterId: foe.id });
  return pc?.nationId && !pc.hidden && hostile(pc.nationId) && c.ranks.agent >= rules.agent.steal.minRank ? order('steal_gold', { pcId: pc.id }) : undefined;
}

/** Accepted letters still in force this turn: their orders replace that ally character's planned orders. */
export function applyLetters(state: GameState, orders: OrdersByNation, rules: RulesConfig = RULES): OrdersByNation {
  const out: OrdersByNation = { ...orders };
  for (const l of state.letters ?? []) {
    if (!l.accepted || !l.characterId) continue;
    const c = state.characters[l.characterId];
    if (!c || !isCharacterFree(c) || c.nationId !== l.to) continue;
    let list: Order[] | undefined;
    if (l.turn === state.turn) list = l.orders;
    else if (l.kind === 'join_company' && l.leaderId && (l.activeUntil ?? 0) >= state.turn && c.companyLeaderId !== l.leaderId) {
      // Follow-up turns: travel on, then join.
      const leader = state.characters[l.leaderId];
      if (!leader || !isCharacterFree(leader)) continue;
      if (c.hex === leader.hex) list = [{ characterId: c.id, code: 'join_company', params: { characterId: leader.id } }];
      else list = [{ characterId: c.id, code: 'move_character', params: { destination: leader.hex } }];
    }
    else if (isTask(l.kind) && (l.activeUntil ?? 0) >= state.turn) list = taskOrders(state, c, l.kind, l.hex, rules);
    if (!list) continue;
    out[l.to] = [...(out[l.to] ?? []).filter((o) => o.characterId !== c.id), ...list];
  }
  // Gold we asked for by letter takes the place of what allies meant to send unasked.
  const asked = (state.letters ?? []).filter((l) => l.accepted && l.kind === 'send_gold' && l.turn === state.turn);
  let covered = asked.reduce((n, l) => n + (l.amount ?? 0), 0);
  const home = capitalOf(state, state.playerNationId)?.id;
  for (const id of covered > 0 ? Object.keys(out).sort() : []) {
    out[id] = out[id]!.filter((o) => {
      if (o.code !== 'caravan_transport' || o.params.resource !== 'gold' || o.params.pcId !== home || asked.some((l) => l.orders?.includes(o))) return true;
      const drop = covered > 0;
      covered -= Number(o.params.amount ?? 0);
      return !drop;
    });
  }
  return out;
}

/** An ally asks the player for help (ally -> player letter). */
export interface AllyCall {
  nationId: NationId;
  kind: 'army' | 'company' | 'buyout' | 'aid';
  hex: HexId;
  text: string;
  /** The ally character leading the effort. */
  allyCharacterId: string;
  /** The player's army commander / character who could help. */
  helperId: string;
  /** What the helper should do (orders the UI can set with one click). */
  orders: Order[];
}

/**
 * Calls for help from allies this turn: only where a player army or character nearby
 * really changes the outcome (an attack in doubt, a company of the same calling).
 */
export function allyCalls(state: GameState, orders: OrdersByNation, allies: readonly NationId[], rules: RulesConfig): AllyCall[] {
  const me = state.playerNationId;
  const calls: AllyCall[] = [];
  const pending = state.pendingOrders;
  const busy = new Set(pending.filter((o) => MOVES.has(o.code) || ATTACKS.has(o.code)).map((o) => o.characterId));
  const myArmies = Object.values(state.armies).filter((a) => a.nationId === me && armyTroopCount(a) > 0 && activeCommander(state, a));
  for (const nationId of allies) {
    const list = orders[nationId] ?? [];
    const ally = state.nations[nationId];
    if (!ally) continue;
    // Attacks in doubt.
    for (const o of list) {
      if (o.code !== 'attack_pc' && o.code !== 'attack_army') continue;
      const c = state.characters[o.characterId];
      if (!c) continue;
      const army = commandedArmy(state, c);
      if (!army) continue;
      const hex = plannedPath(state, c, list, rules).at(-1)!;
      const enemy = enemyPowerAt(state, nationId, hex, rules);
      if (enemy <= 0) continue;
      const ours = friendlyPowerAt(state, nationId, hex, orders, rules);
      if (ours >= enemy * rules.letters.safetyRatio * 1.5) continue; // sure enough without us
      const helpers = myArmies
        .filter((a) => !busy.has(activeCommander(state, a)!.id) && plannedPath(state, activeCommander(state, a)!, pending, rules).at(-1) !== hex)
        .map((a) => {
          const plan = a.hex === hex ? null : planArmyMove(state, a, { destination: hex, forced: false }, rules);
          const reach = a.hex === hex || (plan !== null && typeof plan !== 'string' && plan.steps.at(-1)?.hex === hex && !plan.outOfPoints);
          return { a, reach, p: power(state, a, rules, 'attack', hex) };
        })
        .filter((x) => x.reach)
        .sort((x, y) => y.p - x.p);
      const h = helpers[0];
      if (!h) continue;
      const decisive = ours < enemy * rules.letters.safetyRatio && ours + h.p >= enemy * rules.letters.safetyRatio;
      const cmd = activeCommander(state, h.a)!;
      const target = o.code === 'attack_pc' ? pcAt(state, hex)?.name ?? 'the walls' : 'the enemy host';
      const attack: Order = o.code === 'attack_pc' ? { characterId: cmd.id, code: 'attack_pc', params: {} } : { characterId: cmd.id, code: 'attack_army', params: {} };
      calls.push({
        nationId, kind: 'army', hex, allyCharacterId: c.id, helperId: cmd.id,
        orders: [...(h.a.hex === hex ? [] : [{ characterId: cmd.id, code: 'move_army', params: { destination: hex } }]), attack],
        text: decisive
          ? `${c.name} of ${ally.name} to ${cmd.name}: we strike at ${target} (${hexLabel(hex)}) this turn and we are too few alone. Bring ${h.a.name}; together we carry the day.`
          : `${c.name} of ${ally.name} to ${cmd.name}: we fall upon ${target} (${hexLabel(hex)}) this turn. ${h.a.name} could be of great help; will you ride with us?`,
      });
    }
    // Companies of one calling near a player character of the same calling.
    for (const lead of Object.values(state.characters)) {
      if (lead.nationId !== nationId || lead.companyLeaderId !== lead.id || !isCharacterFree(lead)) continue;
      const members = companyMembers(state, lead.id);
      if (members.length < 2 || members.length >= rules.companies.maxMembers) continue;
      const cls = (['agent', 'emissary', 'mage'] as const).map((k) => [k, members.filter((m) => m.ranks[k] >= 20).length] as const).sort((a, b) => b[1] - a[1])[0]!;
      if (cls[1] < 2) continue;
      const hex = plannedPath(state, lead, list, rules).at(-1)!;
      const helper = Object.values(state.characters)
        .filter((c) => c.nationId === me && isCharacterFree(c) && !c.armyId && !c.companyLeaderId && !busy.has(c.id) && c.ranks[cls[0]] >= 30 && companyAllowed(state, c, lead, rules))
        .map((c) => ({ c, route: c.hex === hex ? [] : characterRoute(state, c.hex, hex) }))
        .filter((x) => x.route && x.route.length <= rules.movement.characterPoints)
        .sort((a, b) => b.c.ranks[cls[0]] - a.c.ranks[cls[0]])[0];
      if (!helper) continue;
      calls.push({
        nationId, kind: 'company', hex, allyCharacterId: lead.id, helperId: helper.c.id,
        orders: helper.route!.length ? [{ characterId: helper.c.id, code: 'move_character', params: { destination: hex } }] : [{ characterId: helper.c.id, code: 'join_company', params: { characterId: lead.id } }],
        text: `${lead.name} of ${ally.name} to ${helper.c.name}: our company of ${CLASS_NAMES[cls[0]]} works near ${hexLabel(hex)}. A ${cls[0]} of your skill would make our work far surer. Will you join us${helper.route!.length ? ' there (join on arrival next turn)' : ''}?`,
      });
    }
  }
  const trade = buyoutCall(state, allies, rules);
  const aid = aidCall(state, allies, rules);
  return [...(trade ? [trade] : []), ...(aid ? [aid] : []), ...calls].slice(0, 3);
}

/** An ally short of gold or of one product asks for a share of what we have to spare. */
function aidCall(state: GameState, allies: readonly NationId[], rules: RulesConfig): AllyCall | null {
  const me = state.playerNationId, us = state.nations[me], side = nationSide(state, me);
  const home = capitalOf(state, me), a = rules.letters.aid, pending = state.pendingOrders;
  if (!us || !side || !home || pending.some((o) => o.code === 'caravan_transport')) return null;
  const helper = Object.values(state.characters)
    .filter((c) => c.nationId === me && isCharacterFree(c) && c.hex === home.hex && pending.filter((o) => o.characterId === c.id).length < ordersAllowed(rules, c))
    .sort((x, y) => pending.filter((o) => o.characterId === x.id).length - pending.filter((o) => o.characterId === y.id).length || (x.id < y.id ? -1 : 1))[0];
  if (!helper) return null;
  const net = (id: NationId): number => nationIncome(state, id, rules).gold - nationUpkeep(state, id, rules).gold;
  const share = (n: number, step: number): number => Math.floor((n * a.maxSharePercent) / 100 / step) * step;
  // A nation about to go under always writes, and before anyone short of mere goods.
  const needs = new Map(allies.map((id) => [id, unavoidableShortfall(state, id, rules)]));
  const efforts = new Map(allies.map((id) => [id, warEffort(state, id, rules)]));
  for (const id of [...allies].sort((x, y) => needs.get(y)! - needs.get(x)! || efforts.get(y)! - efforts.get(x)!)) {
    const need = needs.get(id)!;
    const ally = state.nations[id], dest = capitalOf(state, id);
    if (!ally || ally.eliminated || !dest || nationSide(state, id) !== side) continue;
    const goldOpen = !goldRouteBlock(state, me, id, rules);
    const writer = Object.values(state.characters).filter((c) => c.nationId === id && isCharacterFree(c))
      .sort((x, y) => y.ranks.emissary - x.ranks.emissary || (x.id < y.id ? -1 : 1))[0];
    if (!writer) continue;
    const call = (resource: string, amount: number, fromPcId: string, why: string): AllyCall => ({
      nationId: id, kind: 'aid', hex: dest.hex, allyCharacterId: writer.id, helperId: helper.id,
      orders: [{ characterId: helper.id, code: 'caravan_transport', params: { fromPcId, pcId: dest.id, resource, amount } }],
      text: `${writer.name} of ${ally.name}: ${why} Could you send ${amount} ${resource === 'rare' ? 'mithril' : resource} by caravan to ${dest.name}?`,
    });
    // A deficit is routine: they ask only when neither selling everything nor the highest taxes gets them through the turn.
    const gift = Math.min(Math.ceil(need / a.minGold) * a.minGold, share(us.gold + Math.min(0, net(me)) * rules.ai.reserveTurns, a.minGold));
    const sendable = (n: number): boolean => goldOpen && n >= Math.max(a.minGold, dest.hidden ? rules.economy.transport.hiddenGoldMin : 0);
    if (need > 0 && sendable(gift)) return call('gold', gift, home.id, 'even selling all our goods and raising taxes as high as they go, we cannot pay our upkeep this turn.');
    if (!seeded(state, `aid|${id}`).chance(a.chance)) continue;
    // Those who do the fighting ask the rich to pay for some of it.
    const { support } = rules.ai;
    const backing = share(us.gold - rules.ai.minReserveGold + Math.min(0, net(me)) * rules.ai.reserveTurns, a.minGold);
    if (efforts.get(id)! >= support.minTroops && ally.gold * 100 <= us.gold * support.maxWealthPercent && sendable(backing)) {
      return call('gold', backing, home.id, `${efforts.get(id)!} of our troops stand before the enemy, and war empties our treasury (${ally.gold} gold left) while yours is full.`);
    }
    if (dest.hidden || pcUnderSiege(state, dest, rules)) continue;
    for (const k of RESOURCE_KINDS) {
      if (k === 'rare' || (ally.resources[k] ?? 0) >= a.minGoods) continue;
      const store = Object.values(state.pcs).filter((p) => p.nationId === me && !pcUnderSiege(state, p, rules)).sort((x, y) => (y.stores?.[k] ?? 0) - (x.stores?.[k] ?? 0) || (x.id < y.id ? -1 : 1))[0];
      const goods = share(store?.stores?.[k] ?? 0, a.minGoods / 2);
      if (store && goods >= a.minGoods) return call(k, goods, store.id, `our stores of ${k} are all but bare.`);
    }
  }
  return null;
}

/** Allies plan a buyout this turn: they invite the player (same side only) to take an equal share. */
function buyoutCall(state: GameState, allies: readonly NationId[], rules: RulesConfig): AllyCall | null {
  const me = state.playerNationId;
  const side = nationSide(state, me);
  if (!side) return null;
  const plan = buyoutPlan(state, side, rules);
  if (!plan || !plan.participants.includes(me)) return null;
  const leadNation = plan.participants.find((id) => id !== me && allies.includes(id));
  if (!leadNation) return null;
  const ally = state.nations[leadNation]!;
  const writer = Object.values(state.characters).filter((c) => c.nationId === leadNation && isCharacterFree(c)).sort((a, b) => b.ranks.emissary - a.ranks.emissary || (a.id < b.id ? -1 : 1))[0];
  const capital = capitalOf(state, me)?.hex;
  const pending = state.pendingOrders;
  if (pending.some((o) => o.code === 'market_buy' && o.params.resource === plan.resource)) return null;
  const helper = Object.values(state.characters)
    .filter((c) => c.nationId === me && isCharacterFree(c) && pcAt(state, c.hex)?.nationId === me &&
      pending.filter((o) => o.characterId === c.id).length < ordersAllowed(rules, c))
    .sort((a, b) => Number(b.hex === capital) - Number(a.hex === capital) || (a.id < b.id ? -1 : 1))[0];
  if (!writer || !helper) return null;
  const name = { food: 'Food', timber: 'Timber', ore: 'Ore', mounts: 'Mounts', leather: 'Leather', rare: 'Mithril' }[plan.resource];
  return {
    nationId: leadNation, kind: 'buyout', hex: helper.hex, allyCharacterId: writer.id, helperId: helper.id,
    orders: [{ characterId: helper.id, code: 'market_buy', params: { resource: plan.resource, amount: plan.share } }],
    text: `${writer.name} of ${ally.name}: ${name} is cheap at the caravans. ${plan.participants.length} of our nations buy their whole stock this turn, ${plan.share} each (about ${plan.cost} gold). ` +
      `Once the caravans are empty the price will soar to ${rules.market.buyoutFactor} times: sell it back next turn. Will you take your share?`,
  };
}

/** For the UI: a short line about which nations an ally company holds. */
export function companyNations(state: GameState, leaderId: string): string {
  return [...new Set(companyMembers(state, leaderId).map((m) => nationName(state, m.nationId)))].join(', ');
}
