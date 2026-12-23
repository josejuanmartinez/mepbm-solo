/**
 * Movement phase (phase 6): characters and armies.
 *
 * Order of events inside the phase:
 *   1. join_army / leave_army (priority -20)
 *   2. move_character (priority 0): characters are never blocked, so they move at once.
 *   3. move_army (priority 0): validated and *planned* only (terrain-only route cut at the
 *      army's movement points); the plan is stored in ctx.scratch.
 *   4. handler "movement.resolve" (after): all planned army moves resolve SIMULTANEOUSLY.
 *
 * Simultaneous resolution (fair & deterministic): every planned step gets a time
 * = (points spent on arrival) / (the army's allowance), i.e. each army spreads its
 * moves over the whole turn. All steps of all armies are processed in time order;
 * ties go by an RNG shuffle of the movers. When an army enters a hex holding a
 * hostile army (movement.hostileRelationMax) it halts there, and the armies it met
 * are pinned too (if they were moving, they stop where they stand). An army entering
 * a fortified PC whose owner's relation toward it is below fortPassageMinRelation
 * also halts. Afterwards armies' characters follow them, owners get movement
 * reports, both sides of an encounter get intel, and other nations that can see a
 * moved army's final hex get a sighting entry.
 */
import { darkBenefits } from '../balance';
import { RULES } from '../rules';
import { hasAbility } from '../abilities';
import { isWater } from '../types';
import { armyAtMarch, isNavalCapable, anchored, shiftShips, transportsNeeded, armyCharacters, armyFoodNeed, commandedArmy, disbandsArmy, estimateTroops, prospectiveArmy, willLeadCompany, SCRATCH_DISBANDED } from '../army';
import { detachCharacter } from '../combat';
import { edgeBetween, hexLabel, parseHexId } from '../hex';
import { characterEffects, effectiveRank } from '../effects';
import { canAnchor, evasionChance, blocksMovement, characterRoute, fortificationStops, planArmyMove, relationToward } from '../movement';
import { killCharacter, SCRATCH_COMBAT_INTENTS, type CombatIntent } from '../combat';
import { nationSide } from '../odds';
import { armyTroopCount, isCharacterFree, isArmyVisible, visibleHexes } from '../state';
import type { Character, GameState, HexId, NationId, Order, RulesConfig } from '../types';
import type { EngineModule, OrderDefinition, OrderValidationContext, TurnContext } from './registry';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strList = (v: unknown): string[] | undefined => (Array.isArray(v) ? (v as unknown[]).filter((x): x is string => typeof x === 'string') : undefined);
const labels = (hexes: readonly HexId[]): string => hexes.map(hexLabel).join(' > ');

export const SCRATCH_INTENTS = 'movement.intents';

/** A planned army move waiting for simultaneous resolution. */
export interface MoveIntent {
  armyId: string;
  nationId: NationId;
  characterId: string;
  start: HexId;
  steps: { hex: HexId; cost: number }[];
  allowance: number;
  outOfPoints: boolean;
  hungry?: string;
  forced: boolean;
  naval?: boolean;
  evasive?: boolean;
  /** Final hex of the full requested route. */
  goal: HexId;
}

// ---------------------------------------------------------------------------
// join / leave
// ---------------------------------------------------------------------------

const joinArmy: OrderDefinition = {
  code: 'join_army',
  phase: 'movement',
  priority: -20,
  name: 'Join Army',
  description: 'Automatic. Join one of our armies in the same hex and travel with it.',
  params: [{ name: 'armyId', type: 'armyId', owner: 'own', label: 'Army' }],
  validate({ state, character }, order) {
    const army = state.armies[str(order.params.armyId)];
    if (!army) return [];
    const errors: string[] = [];
    if (army.hex !== character.hex) errors.push(`${army.name} is not in ${character.name}'s hex`);
    if (character.companyLeaderId) errors.push('Leave or disband your company first');
    if (character.armyId === army.id) errors.push(`${character.name} is already with ${army.name}`);
    const own = commandedArmy(state, character);
    if (own) errors.push(`${character.name} commands ${own.name}; transfer command first`);
    return errors;
  },
  execute(ctx, order) {
    const army = ctx.state.armies[str(order.params.armyId)]!;
    ctx.character.armyId = army.id;
    return { success: true, text: `joins ${army.name}.`, armyId: army.id, hexes: [army.hex] };
  },
};

const leaveArmy: OrderDefinition = {
  code: 'leave_army',
  phase: 'movement',
  priority: -20,
  name: 'Leave Army',
  description: 'Automatic. Leave the army the character travels with. Commanders must hand over command first.',
  params: [],
  validate({ state, character }) {
    if (!character.armyId || !state.armies[character.armyId]) return [`${character.name} is not with an army`];
    if (commandedArmy(state, character)) return [`${character.name} commands the army; transfer command first`];
    if (isWater(state.hexes[character.hex]?.terrain)) return ['cannot leave an army at sea'];
    return [];
  },
  execute(ctx) {
    const army = ctx.state.armies[ctx.character.armyId!]!;
    delete ctx.character.armyId;
    return { success: true, text: `leaves ${army.name}.`, armyId: army.id };
  },
};

// ---------------------------------------------------------------------------
// move_character
// ---------------------------------------------------------------------------

function planCharacter(state: GameState, c: Character, order: Order, rules: RulesConfig): { route: HexId[]; cost: number } | string {
  const allowance = rules.movement.characterPoints;
  const dest = str(order.params.destination);
  if (!dest) return 'Choose a destination';
  if (dest === c.hex) return `${c.name} is already there`;
  const found = characterRoute(state, c.hex, dest);
  if (!found || found.length > allowance) return `${hexLabel(dest)} is out of range (${allowance} movement points) or unreachable`;
  return { route: found, cost: found.length };
}

const moveCharacter: OrderDefinition = {
  code: 'move_character',
  phase: 'movement',
  name: 'Move Character',
  description: `Automatic. Move up to ${RULES.movement.characterPoints} hexes to a land hex; terrain does not matter. The character leaves any army or company. A company commander moves with the company. An army commander can order this to flee: it only works if the army is gone after this turn\u2019s battle.`,
  params: [{ name: 'destination', type: 'hexId', label: 'Destination' }],
  validate({ state, rules, character, turn }: OrderValidationContext, order) {
    const leader = leadsCompany(state,character,turn);
    if (order.code === 'move_company') {
      if (!leader) return ['Requires a company commander'];
      if (turn && !followers(state, character).length) return ['No one joined the company'];
    } else {
      if (leader) return ['Use Move Company'];
      // A commander may order it to flee: it only happens if the army is gone after the battle.
      const army = commandedArmy(state,character);
      if (turn && army) return [`still commands ${army.name}: the army survived, so its commander stays`];
      if (!turn && !army && prospectiveArmy(state,character)) return ['Use Move Army or transfer command first'];
    }
    if (isWater(state.hexes[character.hex]?.terrain)) return [`${character.name} is at sea`];
    const plan = planCharacter(state, character, order, rules);
    return typeof plan === 'string' ? [plan] : [];
  },
  execute(ctx, order) {
    const c = ctx.character;
    const plan = planCharacter(ctx.state, c, order, ctx.rules);
    if (typeof plan === 'string') return { success: false, text: plan };
    const from = c.hex;
    const party = order.code === 'move_company' ? followers(ctx.state, c) : [];
    let left = '';
    if (!party.length && c.companyLeaderId) {
      delete c.companyLeaderId;
      left = ' (left the company)';
    }
    if (c.armyId) {
      const army = ctx.state.armies[c.armyId];
      detachCharacter(ctx.state,c,ctx.rules);
      left = ' (left ' + (army?.name ?? 'the army') + ')';
    }
    c.hex = plan.route[plan.route.length - 1]!;
    for (const member of party) member.hex = c.hex;
    if (party.length) left = ' with ' + party.map(m => m.name).join(', ');
    return {
      success: true,
      text: `moved ${labels([from, ...plan.route])} (${plan.cost} movement points)${left}.`,
      hexes: [from, ...plan.route],
      data: { path: [from, ...plan.route], cost: plan.cost, ...(party.length ? { companyIds: [c.id, ...party.map(m => m.id)] } : {}) },
    };
  },
};

// ---------------------------------------------------------------------------
// move_army
// ---------------------------------------------------------------------------

function armyRequest(order: Order): { destination?: HexId; path?: HexId[]; naval: boolean; forced: boolean; evasive: boolean } {
  const path = strList(order.params.path);
  const dest = str(order.params.destination);
  return { naval: order.code === 'move_navy', ...(path ? { path } : {}), ...(dest ? { destination: dest } : {}), evasive: order.params.evasive === true, forced: order.code === 'force_march' || order.params.forcedMarch === true };
}

/** A commander whose army is disbanded this turn (planned, or done in the recruitment phase). */
function alone(state: GameState, character: Character, scratch?: Record<string, unknown>): boolean {
  if (scratch) return ((scratch[SCRATCH_DISBANDED] as string[] | undefined) ?? []).includes(character.id) && !character.armyId;
  return disbandsArmy(state, character);
}
/** The same journey as a Move Character order (to the path's end or the destination). */
function asCharacterMove(order: Order): Order {
  const path = strList(order.params.path);
  return { ...order, code: 'move_character', params: { destination: path?.at(-1) ?? str(order.params.destination) } };
}

const moveArmy: OrderDefinition = {
  code: 'move_army',
  phase: 'movement',
  name: 'Move Army',
  description:
    'Automatic. Move the army along a path or toward a destination, as far as its movement points allow. It halts on meeting a hostile army or a hostile fortified population centre. Force March gives more movement points.',
  params: [
    { name: 'destination', type: 'hexId', optional: true, label: 'Destination' },
    { name: 'path', type: 'hexPath', optional: true, label: 'Path' },
    { name: 'evasive', type: 'boolean', optional: true, label: 'Move evasively' },
    { name: 'forcedMarch', type: 'boolean', optional: true, label: 'Forced march' },
  ],
  validate(ctx, order) {
    const { state, rules, character, turn } = ctx;
    // The army is disbanded (or emptied) before movement: the commander travels alone.
    if (order.code !== 'move_navy' && alone(state, character, turn?.scratch)) return moveCharacter.validate!(ctx, asCharacterMove(order));
    // Planning (UI): an army the character takes over or hires earlier this turn counts.
    const army = turn ? commandedArmy(state, character) : prospectiveArmy(state, character);
    if (!army) return [`${character.name} does not command an army`];
    const req = armyRequest(order);
    if ((req.path ? 1 : 0) + (req.destination ? 1 : 0) !== 1) return ['give either a destination or a path'];
    const intents = (turn?.scratch[SCRATCH_INTENTS] as MoveIntent[] | undefined) ?? [];
    if (intents.some((i) => i.armyId === army.id)) return [`${army.name} already has movement orders`];
    const plan = planArmyMove(state, turn ? army : armyAtMarch(state, character, army), req, rules);
    if (typeof plan === 'string') return [plan];
    if (plan.steps.length === 0 && plan.hungry) return [`${army.name} ${plan.hungry}`];
    if (plan.steps.length === 0) return [`${army.name} lacks the movement points for the first step`];
    return [];
  },
  execute(ctx, order) {
    if (alone(ctx.state, ctx.character, ctx.scratch)) return moveCharacter.execute(ctx, asCharacterMove(order));
    const army = commandedArmy(ctx.state, ctx.character)!;
    const held = (ctx.scratch['combat.held'] as Record<string, string> | undefined)?.[army.id];
    if (held) return { success: false, text: `${army.name} stays at ${hexLabel(held)} to support the attack there.`, armyId: army.id, hexes: [held] };
    const req = armyRequest(order);
    const plan = planArmyMove(ctx.state, army, req, ctx.rules);
    if (typeof plan === 'string') return { success: false, text: plan };
    const intents = (ctx.scratch[SCRATCH_INTENTS] as MoveIntent[] | undefined) ?? [];
    const naval = req.naval || isWater(ctx.state.hexes[army.hex]?.terrain) || plan.steps.some(s => isWater(ctx.state.hexes[s.hex]?.terrain));
    if (req.naval) {
      const missing = transportsNeeded(army,ctx.rules) - (army.navy?.transports ?? 0);
      if (missing > 0) shiftShips(ctx.state,army,0,-missing);
    }
    intents.push({
      naval,
      armyId: army.id,
      nationId: ctx.nationId,
      characterId: ctx.character.id,
      start: army.hex,
      steps: plan.steps,
      allowance: plan.allowance,
      outOfPoints: plan.outOfPoints, ...(plan.hungry ? { hungry: plan.hungry } : {}),
      forced: req.forced, evasive: req.evasive,
      goal: plan.route[plan.route.length - 1]!,
    });
    ctx.scratch[SCRATCH_INTENTS] = intents;
    return {
      success: true,
      text: `${army.name} sets out toward ${hexLabel(plan.route[plan.route.length - 1]!)}${req.forced ? ' by forced march' : ''} (see movement results).`,
      armyId: army.id,
      hexes: [army.hex, ...plan.steps.map((s) => s.hex)],
    };
  },
};

// ---------------------------------------------------------------------------
// simultaneous resolution
// ---------------------------------------------------------------------------

type HaltReason = {kind:'weather'; hex:HexId; pirates:boolean} | { kind: 'engaged'; hex: HexId; others: string[] } | { kind: 'enemy'; hex: HexId; others: string[] } | { kind: 'pinned'; hex: HexId; by: string } | { kind: 'fort'; hex: HexId; pcId: string };

export function resolveArmyMovement(ctx: TurnContext): void {
  const { state, rules } = ctx;
  const intents = (ctx.scratch[SCRATCH_INTENTS] as MoveIntent[] | undefined) ?? [];
  if (intents.length === 0) return;
  const movers = ctx.rng.shuffle(intents.filter((i) => state.armies[i.armyId]));
  const chances = new Map<string, number>();
  const slips = new Map<string, HexId[]>();
  for (const m of movers) {
    const c = state.characters[m.characterId];
    if (m.evasive && c) chances.set(m.armyId, evasionChance(effectiveRank(state,c,'command'),state.armies[m.armyId]!));
  }
  const avoids = (id: string) => chances.has(id) && ctx.rng.chance(chances.get(id)!);
  const pos: Record<string, HexId> = {};
  for (const a of Object.values(state.armies)) pos[a.id] = a.hex;
  const taken: Record<string, HexId[]> = {};
  const halted: Record<string, HaltReason> = {};
  const moverIdx: Record<string, number> = {};
  movers.forEach((m, i) => {
    moverIdx[m.armyId] = i;
    taken[m.armyId] = [];
  });

  // forced march costs (paid up front)
  for (const m of movers) {
    const a = state.armies[m.armyId]!;
    const supplied = a.food > 0 || darkBenefits(state,a.nationId);
    if (!m.forced && supplied) continue;
    const maxLoss = rules.movement.forcedMarchMoraleLoss;
    let loss = maxLoss > 0 ? (!m.forced || supplied ? ctx.rng.int(1, maxLoss) : ctx.rng.int(maxLoss, 2 * maxLoss)) : 0;
    // nation abilities (abilities.ts)
    const hardy = rules.abilities.hardyLoss;
    const noLoss = hasAbility(state, a.nationId, 'forceMarchNoLoss');
    if (m.forced && supplied && noLoss) loss = 0;
    else if (m.forced && (noLoss || hasAbility(state, a.nationId, 'forceMarchHardy'))) loss = ctx.rng.int(...(supplied ? hardy.supplied : hardy.unsupplied));
    else if (!m.forced && !supplied && hasAbility(state, a.nationId, 'foodlessHardy')) loss = ctx.rng.int(...hardy.supplied);
    a.morale = Math.max(0, a.morale - loss);
    if (!m.forced) continue;
    const extra = Math.ceil((armyFoodNeed(a, rules) * rules.movement.forcedMarchFoodPercent) / 100);
    a.food = Math.max(0, a.food - extra);
  }

  // Rulebook E: an army starting beside a hostile army marches off freely; only that army's Stand and
  // Defend (840) stops it, and only through the guarded hex sides (standCheck below).
  const combatIntents = (ctx.scratch[SCRATCH_COMBAT_INTENTS] as Record<string, CombatIntent> | undefined) ?? {};
  const overruns: { by: string; hex: HexId; victims: { id: string; name: string; nationId: NationId; troops: number; dead: string[] }[] }[] = [];
  const forced: Record<string, { hex: HexId; others: string[] }[]> = {};

  const events: { i: number; j: number; t: number }[] = [];
  movers.forEach((m, i) => m.steps.forEach((s, j) => events.push({ i, j, t: s.cost / m.allowance })));
  events.sort((a, b) => a.t - b.t || a.i - b.i || a.j - b.j);
  const armyIds = Object.keys(state.armies).sort();

  // Stand and Defend (840): armies guarding hex sides against passing enemies.
  const standers = Object.values(combatIntents).filter((i) => i.stand && state.armies[i.armyId]);
  /** A stander that stops this step (from -> to), or overrun by the mover; null when none. */
  const standCheck = (m: (typeof movers)[number], from: HexId, to: HexId): { blocked: string | null } => {
    for (const i of standers) {
      const sa = state.armies[i.armyId];
      if (!sa || pos[i.armyId] !== sa.hex || armyTroopCount(sa) <= 0 || !blocksMovement(state, m.nationId, sa.nationId, rules)) continue;
      const s = parseHexId(sa.hex);
      const sideTo = (h: HexId): number | null => (h === sa.hex ? null : edgeBetween(s, parseHexId(h)));
      const guarded = (e: number | null): boolean => e !== null && i.stand!.sides.includes(e);
      if (from !== sa.hex || !guarded(sideTo(to))) continue;
      const mine = armyTroopCount(state.armies[m.armyId]!);
      if (mine >= armyTroopCount(sa) * rules.movement.overrunRatio) {
        const dead = armyCharacters(state, sa.id).map((c) => { killCharacter(state, c, rules); return c.name; });
        overruns.push({ by: m.armyId, hex: sa.hex, victims: [{ id: sa.id, name: sa.name, nationId: sa.nationId, troops: armyTroopCount(sa), dead }] });
        delete state.armies[sa.id];
        delete pos[sa.id];
        continue;
      }
      // Order 840 always pins a smaller force that started here. A passing
      // army already rolled to evade this garrison on entering the hex.
      if (m.start !== from && slips.get(m.armyId)?.includes(from)) continue;
      return { blocked: sa.id };
    }
    return { blocked: null };
  };

  for (const ev of events) {
    const m = movers[ev.i]!;
    if (halted[m.armyId]) continue;
    const hex = m.steps[ev.j]!.hex;
    const from = ev.j === 0 ? m.start : m.steps[ev.j - 1]!.hex;
    if (m.naval && state.hexes[hex]?.terrain === 'sea' && ctx.rng.int(1,100) <= rules.movement.seaRiskPercent) {
      const fleet = state.armies[m.armyId]!;
      const pirates = ctx.rng.int(0,1) === 1;
      const calm = !pirates && (hasAbility(state, fleet.nationId, 'stormProof') || Object.values(state.characters).some((c) =>
        (c.id === fleet.commanderId || c.armyId === fleet.id) && characterEffects(state, c).some((e) => e.type === 'openSeas')));
      if (pirates) fleet.food = Math.floor(fleet.food / 2);
      else if (!calm) fleet.morale = Math.max(0, fleet.morale - rules.movement.forcedMarchMoraleLoss);
      if (!calm) {
        halted[m.armyId] = {kind:'weather', hex:from, pirates};
        continue;
      }
    }
    const stood = standers.length ? standCheck(m, from, hex) : { blocked: null };
    if (stood.blocked) {
      halted[m.armyId] = { kind: 'pinned', hex: from, by: stood.blocked };
      continue;
    }
    pos[m.armyId] = hex;
    taken[m.armyId]!.push(hex);
    const hostile = armyIds.filter((id) => id !== m.armyId && state.armies[id] && pos[id] === hex && armyTroopCount(state.armies[id]!) > 0 &&
      (!m.naval || isNavalCapable(state.armies[id]!,rules)) &&
      blocksMovement(state, m.nationId, state.armies[id]!.nationId, rules));
    const last = ev.j === m.steps.length - 1;
    if (hostile.length > 0 && !last) {
      // Rulebook E: a much larger army forces its way past, or overruns the blockers outright.
      const strength = (id: string) => {
        const a = state.armies[id]!;
        return m.naval && a.navy ? a.navy.warships + a.navy.transports : armyTroopCount(a);
      };
      const mine = strength(m.armyId);
      const theirs = hostile.reduce((sum, id) => sum + strength(id), 0);
      if (mine >= theirs * rules.movement.overrunRatio) {
        const victims = hostile.map((id) => {
          const v = state.armies[id]!;
          const dead = armyCharacters(state, id).map((c) => { killCharacter(state, c, rules); return c.name; });
          const out = { id, name: v.name, nationId: v.nationId, troops: armyTroopCount(v), dead };
          delete state.armies[id];
          delete pos[id];
          if (moverIdx[id] !== undefined) halted[id] = { kind: 'pinned', hex, by: m.armyId };
          return out;
        });
        overruns.push({ by: m.armyId, hex, victims });
        continue;
      }
      if (mine >= theirs * rules.movement.forcePastRatio) {
        (forced[m.armyId] ??= []).push({ hex, others: hostile });
        continue;
      }
    }
    const fortified = !m.naval && fortificationStops(state, hex, m.nationId, rules);
    if (!last && (hostile.length || fortified) && avoids(m.armyId)) {
      slips.set(m.armyId, [...(slips.get(m.armyId) ?? []), hex]);
      continue;
    }
    if (hostile.length > 0) {
      halted[m.armyId] = { kind: 'enemy', hex, others: hostile };
      for (const id of hostile) if (moverIdx[id] !== undefined && !halted[id]) halted[id] = { kind: 'pinned', hex, by: m.armyId };
      continue;
    }
    if (fortified) halted[m.armyId] = { kind: 'fort', hex, pcId: state.hexes[hex]!.pcId! };
  }

  for (const o of overruns) {
    const by = state.armies[o.by]!;
    for (const v of o.victims) ctx.report(v.nationId, {
      category: 'combat',
      text: `${v.name} was overrun at ${hexLabel(o.hex)} by a far larger army of ${state.nations[by.nationId]?.name ?? by.nationId} (~${estimateTroops(by, rules)} troops): all ${v.troops} troops were lost${v.dead.length ? ' and ' + v.dead.join(', ') + ' slain' : ''}.`,
      hexes: [o.hex],
      success: false,
      data: { overrun: true, otherNationId: by.nationId },
    });
  }
  // overrun armies are gone; the rest take their places and characters follow their armies
  movers.splice(0, movers.length, ...movers.filter((m) => state.armies[m.armyId]));
  for (const m of movers) {
    const a = state.armies[m.armyId]!;
    if (!m.naval && a.navy && taken[m.armyId]!.length) shiftShips(state,a,a.navy.warships,a.navy.transports);
    a.hex = pos[m.armyId]!;
    for (const c of armyCharacters(state, a.id)) c.hex = a.hex;
  }

  // reports
  const nationName = (id: NationId): string => state.nations[id]?.name ?? id;
  for (const m of movers) {
    const a = state.armies[m.armyId]!;
    const path = [m.start, ...taken[m.armyId]!];
    const h = halted[m.armyId];
    let why: string;
    if (h?.kind === 'weather') {
      why = h.pirates ? 'pirates halted the fleet and stole half its food' : 'a storm halted the fleet and lowered morale';
    } else if (h?.kind === 'engaged') {
      why = `could not march off: engaged by ${h.others.map((id) => `an army of ${nationName(state.armies[id]!.nationId)}`).join(', ')} at ${hexLabel(h.hex)}`;
    } else if (h?.kind === 'enemy') {
      const others = h.others.map((id) => state.armies[id]).filter((o): o is NonNullable<typeof o> => !!o);
      why = `halted at ${hexLabel(h.hex)} on meeting ${others.map((o) => `an army of ${nationName(o.nationId)} (~${estimateTroops(o, rules)} troops)`).join(', ')}`;
      for (const o of others) {
        ctx.report(o.nationId, {
          category: 'intel',
          text: `An army of ${nationName(a.nationId)} (~${estimateTroops(a, rules)} troops) entered ${hexLabel(h.hex)} and confronts ${o.name}.`,
          hexes: [h.hex],
          armyId: o.id,
          data: { encounter: true, otherNationId: a.nationId, approxTroops: estimateTroops(a, rules) },
        });
      }
    } else if (h?.kind === 'pinned') {
      const by = state.armies[h.by]!;
      why = `stopped at ${hexLabel(h.hex)}: engaged by an army of ${nationName(by.nationId)} (~${estimateTroops(by, rules)} troops)`;
    } else if (h?.kind === 'fort') {
      const pc = state.pcs[h.pcId]!;
      why = `halted at ${hexLabel(h.hex)} before the fortifications of ${pc.name} (${nationName(pc.nationId ?? '')})`;
    } else if (m.hungry) {
      why = `halted at ${hexLabel(a.hex)}: ${m.hungry}`;
    } else if (m.outOfPoints) {
      why = `out of movement points at ${hexLabel(a.hex)} (goal ${hexLabel(m.goal)})`;
    } else {
      why = `arrived at ${hexLabel(a.hex)}`;
    }
    const pushed = (forced[m.armyId] ?? []).map((f) => `forced its way past ${f.others.map((id) => state.armies[id] ? `an army of ${nationName(state.armies[id]!.nationId)}` : 'an army').join(', ')} at ${hexLabel(f.hex)}`);
    const crushed = overruns.filter((o) => o.by === m.armyId).map((o) => `overran ${o.victims.map((v) => `${v.name} of ${nationName(v.nationId)} (${v.troops} troops${v.dead.length ? '; ' + v.dead.join(', ') + ' slain' : ''})`).join(', ')} at ${hexLabel(o.hex)}`);
    if (slips.has(m.armyId)) pushed.push('evaded opposition at ' + labels(slips.get(m.armyId)!));
    if (pushed.length || crushed.length) why = [...crushed, ...pushed, why].join('; ');
    ctx.report(m.nationId, {
      category: 'movement',
      text: `${a.name}: ${path.length > 1 ? `${m.naval ? 'sailed' : 'marched'} ${labels(path)}` : 'did not move'}${m.forced ? ' (forced march)' : ''}; ${why}.`,
      hexes: path,
      armyId: a.id,
      characterId: m.characterId,
      data: { path, stopped: h ? h.kind : m.outOfPoints ? 'points' : 'arrived', forced: m.forced, ...(m.evasive ? { evasive: true, evaded: slips.get(m.armyId) ?? [] } : {}) },
    });
  }

  // sightings: other nations that can see where a moved army ended up
  const moved = movers.map((m) => state.armies[m.armyId]!).filter((a) => taken[a.id]!.length > 0);
  if (moved.length === 0) return;
  const encountered = new Set<string>();
  for (const m of movers) {
    const h = halted[m.armyId];
    if (h?.kind === 'enemy') for (const id of h.others) if (state.armies[id]) encountered.add(`${state.armies[id]!.nationId}|${m.armyId}`);
  }
  for (const nationId of Object.keys(state.nations).sort()) {
    if (state.nations[nationId]!.eliminated) continue;
    const visible = visibleHexes(state, nationId, rules);
    for (const a of moved) {
      if (a.nationId === nationId || encountered.has(`${nationId}|${a.id}`) || !isArmyVisible(a, nationId, visible)) continue;
      if (avoids(a.id)) continue;
      ctx.report(nationId, {
        category: 'intel',
        text: `An army of ${nationName(a.nationId)} (~${estimateTroops(a, rules)} troops) was sighted at ${hexLabel(a.hex)}.`,
        hexes: [a.hex],
        data: { sighting: true, otherNationId: a.nationId, approxTroops: estimateTroops(a, rules) },
      });
    }
  }
}

function followers(state: GameState, c: Character) {
  return Object.values(state.characters).filter(m => m.id !== c.id && m.companyLeaderId === c.id &&
    m.hex === c.hex && !m.armyId && isCharacterFree(m));
}

/** Members of a company, the commander included. */
export function companyMembers(state: GameState, leaderId: string): Character[] {
  return Object.values(state.characters).filter((m) => m.companyLeaderId === leaderId && isCharacterFree(m));
}

/**
 * May `member` travel in the company of `leader`? Same nation, or nations of the same
 * allegiance (committed neutrals count) whose relations toward each other are both at
 * least rules.companies.minRelation (friendly = allied).
 */
export function companyAllowed(state: GameState, member: Character, leader: Character, rules: RulesConfig): boolean {
  if (member.nationId === leader.nationId) return true;
  const side = nationSide(state, member.nationId);
  if (!side || side !== nationSide(state, leader.nationId)) return false;
  const min = rules.companies.minRelation;
  return relationToward(state, member.nationId, leader.nationId) >= min && relationToward(state, leader.nationId, member.nationId) >= min;
}

function dissolve(state: GameState, id: string) {
  for (const c of Object.values(state.characters)) if (c.companyLeaderId === id) delete c.companyLeaderId;
}

/** The commander is gone: the member with the highest command rank takes over (rulebook), else the company breaks up. */
function succeed(ctx: TurnContext, leaderId: string): void {
  const { state, report } = ctx;
  const members = Object.values(state.characters).filter((m) => m.companyLeaderId === leaderId && m.id !== leaderId && isCharacterFree(m) && !m.armyId);
  const old = state.characters[leaderId];
  if (old) delete old.companyLeaderId;
  const next = members.filter((m) => m.ranks.command > 0).sort((a, b) => b.ranks.command - a.ranks.command || a.id.localeCompare(b.id))[0];
  const stay = next ? members.filter((m) => m.hex === next.hex) : [];
  if (!next || stay.length < 2) {
    for (const m of members) delete m.companyLeaderId;
    return;
  }
  for (const m of members) {
    if (m.hex === next.hex) m.companyLeaderId = next.id;
    else delete m.companyLeaderId;
  }
  for (const n of new Set(stay.map((m) => m.nationId))) {
    report(n, { category: 'movement', characterId: next.id, hexes: [next.hex], text: `${next.name} takes command of the company${old ? ` of ${old.name}` : ''}.` });
  }
}

function cleanCompanies(ctx: TurnContext) {
  const { state, report } = ctx;
  for (const c of Object.values(state.characters)) {
    if (c.companyLeaderId !== c.id) continue;
    if (!isCharacterFree(c) || c.armyId) succeed(ctx, c.id);
  }
  for (const c of Object.values(state.characters)) {
    if (!c.companyLeaderId) continue;
    const leader = state.characters[c.companyLeaderId];
    if (!leader || leader.companyLeaderId !== leader.id || leader.armyId || !isCharacterFree(leader) ||
        leader.hex !== c.hex || !isCharacterFree(c) || c.armyId) {
      delete c.companyLeaderId;
    } else if (leader === c && !followers(state,c).length) {
      dissolve(state,c.id);
      report(c.nationId,{category:'movement',characterId:c.id,text:c.name + ' has no companions. The company disbanded.'});
    }
  }
}

/** Will the commander have a company this turn (formed already, or forming in the player's pending orders)? */
function leadsCompany(state: GameState, l: Character, turn: unknown): boolean {
  return turn ? l.companyLeaderId === l.id : willLeadCompany(state,l);
}

const companies: OrderDefinition[] = [
  { code:'create_company', phase:'movement', priority:-16, name:'Create Company', params:[],
    description:'Automatic. Form a company on land. Another character here must give Join Company this turn. Members move with the commander\'s Move Company, so both of their orders stay free for other work.',
    validate({state,character:c}) {
      return c.ranks.command && !c.armyId && !c.companyLeaderId && !isWater(state.hexes[c.hex]?.terrain) ? [] :
        ['Requires an unattached character with Command on land'];
    },
    execute({character:c,scratch}) {
      c.companyLeaderId=c.id;
      // Successful joins fill the founding roster before movement begins.
      const companyIds = [c.id];
      scratch['founders.' + c.id] = companyIds;
      return {success:true,data:{companyIds},text:'raised a company and called for companions.'};
    } },
  { code:'join_company', phase:'movement', priority:-15, name:'Join Company',
    description:`Automatic. Travel with a company commander in this hex: one of yours, or an ally's (same alliance, both friendly toward each other). At most ${RULES.companies.maxMembers} characters per company.`,
    params:[{name:'characterId',type:'characterId',owner:'any',label:'Company commander'}],
    validate({state,rules,character:c,turn},order) {
      const l = state.characters[str(order.params.characterId)];
      if (c.armyId || c.companyLeaderId) return ['Already travelling with an army or company'];
      if (!l || l === c || l.hex !== c.hex || l.armyId || !isCharacterFree(l) || !l.ranks.command) return ['Choose a local commander'];
      if (!leadsCompany(state, l, turn)) return ['The commander must issue Create Company first'];
      if (!companyAllowed(state, c, l, rules)) return [`${nationNameOf(state, l.nationId)} is not an ally: both nations must be friendly toward each other and of the same allegiance`];
      if (companyMembers(state, l.id).length >= rules.companies.maxMembers) return [`The company of ${l.name} is full (${rules.companies.maxMembers} characters)`];
      return [];
    },
    execute({character:c,state,report,scratch},order) {
      const l = state.characters[str(order.params.characterId)]!;
      c.companyLeaderId=l.id;
      (scratch['founders.' + l.id] as string[] | undefined)?.push(c.id);
      const companyIds = [l.id, ...followers(state,l).filter(m => m.id !== c.id).map(m => m.id), c.id];
      if (l.nationId !== c.nationId) report(l.nationId, { category: 'movement', characterId: l.id, hexes: [l.hex], text: `${c.name} of ${nationNameOf(state, c.nationId)} joined the company of ${l.name}.` });
      return {success:true,data:{companyIds},text:'joined the company of ' + l.name + (l.nationId !== c.nationId ? ` (${nationNameOf(state, l.nationId)})` : '') + '.'};
    } },
  { code:'leave_company', phase:'movement', priority:-22, name:'Leave Company', params:[],
    description:'Automatic. Leave your company and stay in this hex.',
    validate({character:c}) {return c.companyLeaderId && c.companyLeaderId !== c.id ? [] : ['Requires a company member'];},
    execute({character:c,state}) {
      const companyIds = companyMembers(state,c.companyLeaderId!).map(m => m.id);
      delete c.companyLeaderId;
      return {success:true,data:{companyIds},text:'left the company.'};
    } },
  { code:'disband_company', phase:'movement', priority:-23, name:'Disband Company', params:[],
    description:'Automatic. Release everyone in your company.',
    validate({character:c}) {return c.companyLeaderId === c.id ? [] : ['Requires a company commander'];},
    execute({state,character:c}) {
      const companyIds = companyMembers(state,c.id).map(m => m.id);
      dissolve(state,c.id);
      return {success:true,data:{companyIds},text:'disbanded the company.'};
    } },
  { ...moveCharacter, code:'move_company', priority:1, name:'Move Company',
    description:`Automatic. Take your companions, allied ones too, to a land hex up to ${RULES.movement.characterPoints} hexes away.` },
];

const nationNameOf = (state: GameState, id: NationId): string => state.nations[id]?.name ?? id;

const forceMarch: OrderDefinition = {
  ...moveArmy,
  code: 'force_march',
  name: 'Force March Army',
  description: `Automatic. Move a land army with ${RULES.movement.forcedMarchPoints} movement points instead of ${RULES.movement.armyPoints}. It loses 1-5 morale, or 5-10 without food.`,
  params: moveArmy.params.filter(p => p.name !== 'forcedMarch'),
};

const moveNavy: OrderDefinition = {
  ...moveArmy, code:'move_navy', name:'Move Navy',
  description:`Automatic. Sail up to ${RULES.movement.navyPoints} movement points. Missing transports anchored here are collected. Open sea risks storms and piracy. The navy stops on reaching shore.`,
  params: moveArmy.params!.filter(p => p.name !== 'forcedMarch'),
};

function shipOrder(pickup: boolean): OrderDefinition {
  return {
    description: pickup ? 'Automatic. Collect your ships anchored here.' : 'Automatic. Leave ships anchored here for another army to collect. Anchored ships still cost upkeep.',
    code: pickup ? 'pick_up_ships' : 'anchor_ships',
    name: pickup ? 'Pick Up Ships' : 'Anchor Ships',
    phase:'movement', priority: pickup ? -8 : -9,
    params:['warships','transports'].map(name => ({name,type:'number',integer:true,min:0,optional:true,label:name})),
    validate({state,character},order) {
      const army = commandedArmy(state,character);
      if (!army) return ['Requires an army commander'];
      if (!pickup && !canAnchor(state,army.hex)) return ['Anchor at a shore, port or harbor'];
      const source = pickup ? anchored(state,army) : army.navy;
      const w = Number(order.params.warships ?? 0), t = Number(order.params.transports ?? 0);
      if (!w && !t) return ['Specify ships to move'];
      return !source || w > source.warships || t > source.transports ? ['Not enough ships here'] : [];
    },
    execute({state,character},order) {
      const army = commandedArmy(state,character)!;
      const w = Number(order.params.warships ?? 0), t = Number(order.params.transports ?? 0);
      shiftShips(state,army,pickup ? -w : w,pickup ? -t : t);
      return {success:true,armyId:army.id,text:army.name + (pickup ? ' picked up ' : ' anchored ') + w + ' warships and ' + t + ' transports.'};
    }
  };
}

export const movementModule: EngineModule = {
  id: 'movement',
  orders: [...companies, joinArmy, leaveArmy, moveCharacter, moveArmy, forceMarch, moveNavy, shipOrder(false), shipOrder(true)],
  phaseHandlers: [{id:'companies.cleanup',phase:'ranks',stage:'after',priority:55,run:cleanCompanies},
    { id: 'movement.resolve', phase: 'movement', stage: 'after', priority: 0, run: resolveArmyMovement }],
};
