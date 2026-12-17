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
import { armyCharacters, armyFoodNeed, commandedArmy, estimateTroops } from '../army';
import { hexLabel } from '../hex';
import { areHostile, characterStepCost, findRoute, fortificationStops, planArmyMove, planRoute, type StepCost } from '../movement';
import { isArmyVisible, visibleHexes } from '../state';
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
  forced: boolean;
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
  description: 'The character joins an own army in the same hex and travels with it.',
  params: [{ name: 'armyId', type: 'armyId', owner: 'own', label: 'Army' }],
  validate({ state, character }, order) {
    const army = state.armies[str(order.params.armyId)];
    if (!army) return [];
    const errors: string[] = [];
    if (army.hex !== character.hex) errors.push(`${army.name} is not in ${character.name}'s hex`);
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
  description: 'The character leaves the army it travels with (commanders must transfer command first).',
  params: [],
  validate({ state, character }) {
    if (!character.armyId || !state.armies[character.armyId]) return [`${character.name} is not with an army`];
    if (commandedArmy(state, character)) return [`${character.name} commands the army; transfer command first`];
    if (state.hexes[character.hex]?.terrain === 'sea') return ['cannot leave an army at sea'];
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
  const cost: StepCost = (a, b) => characterStepCost(state, a, b, rules);
  const allowance = rules.movement.characterPoints;
  const path = strList(order.params.path);
  const dest = str(order.params.destination);
  if ((path ? 1 : 0) + (dest ? 1 : 0) !== 1) return 'give either a destination or a path';
  if (path) {
    const plan = planRoute(c.hex, path, cost, allowance);
    if (typeof plan === 'string') return plan;
    if (plan.outOfPoints) return `the route costs ${plan.fullCost} movement points, ${c.name} has ${allowance}`;
    return { route: plan.steps.map((s) => s.hex), cost: plan.fullCost };
  }
  if (dest === c.hex) return `${c.name} is already there`;
  const found = findRoute(state, c.hex, dest, cost, allowance);
  if (!found) return `${hexLabel(dest)} is out of range (${allowance} movement points) or unreachable`;
  return { route: found.hexes, cost: found.cost };
}

const moveCharacter: OrderDefinition = {
  code: 'move_character',
  phase: 'movement',
  name: 'Move Character',
  description: 'Move the character to a hex within its movement range, by destination (shortest route) or by an explicit path. A non-commander travelling with an army leaves it.',
  params: [
    { name: 'destination', type: 'hexId', optional: true, label: 'Destination' },
    { name: 'path', type: 'hexPath', optional: true, label: 'Path' },
  ],
  validate({ state, rules, character }: OrderValidationContext, order) {
    const army = commandedArmy(state, character);
    if (army) return [`${character.name} commands ${army.name}; use move_army`];
    if (state.hexes[character.hex]?.terrain === 'sea') return [`${character.name} is at sea`];
    const plan = planCharacter(state, character, order, rules);
    return typeof plan === 'string' ? [plan] : [];
  },
  execute(ctx, order) {
    const c = ctx.character;
    const plan = planCharacter(ctx.state, c, order, ctx.rules);
    if (typeof plan === 'string') return { success: false, text: plan };
    const from = c.hex;
    let left = '';
    if (c.armyId) {
      left = ` (left ${ctx.state.armies[c.armyId]?.name ?? c.armyId})`;
      delete c.armyId;
    }
    c.hex = plan.route[plan.route.length - 1]!;
    return {
      success: true,
      text: `moved ${labels([from, ...plan.route])} (${plan.cost} movement points)${left}.`,
      hexes: [from, ...plan.route],
      data: { path: [from, ...plan.route], cost: plan.cost },
    };
  },
};

// ---------------------------------------------------------------------------
// move_army
// ---------------------------------------------------------------------------

function armyRequest(order: Order): { destination?: HexId; path?: HexId[]; forced: boolean } {
  const path = strList(order.params.path);
  const dest = str(order.params.destination);
  return { ...(path ? { path } : {}), ...(dest ? { destination: dest } : {}), forced: order.params.forcedMarch === true };
}

const moveArmy: OrderDefinition = {
  code: 'move_army',
  phase: 'movement',
  name: 'Move Army',
  description:
    'The commander moves the army along a path or toward a destination (engine route) as far as its movement points allow. ' +
    'Armies halt on meeting a hostile army or a hostile fortified PC. Forced march: more points, costs morale and food.',
  params: [
    { name: 'destination', type: 'hexId', optional: true, label: 'Destination' },
    { name: 'path', type: 'hexPath', optional: true, label: 'Path' },
    { name: 'forcedMarch', type: 'boolean', optional: true, label: 'Forced march' },
  ],
  validate({ state, rules, character, turn }, order) {
    const army = commandedArmy(state, character);
    if (!army) return [`${character.name} does not command an army`];
    const req = armyRequest(order);
    if ((req.path ? 1 : 0) + (req.destination ? 1 : 0) !== 1) return ['give either a destination or a path'];
    const intents = (turn?.scratch[SCRATCH_INTENTS] as MoveIntent[] | undefined) ?? [];
    if (intents.some((i) => i.armyId === army.id)) return [`${army.name} already has movement orders`];
    const plan = planArmyMove(state, army, req, rules);
    if (typeof plan === 'string') return [plan];
    if (plan.steps.length === 0) return [`${army.name} lacks the movement points for the first step`];
    return [];
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const req = armyRequest(order);
    const plan = planArmyMove(ctx.state, army, req, ctx.rules);
    if (typeof plan === 'string') return { success: false, text: plan };
    const intents = (ctx.scratch[SCRATCH_INTENTS] as MoveIntent[] | undefined) ?? [];
    intents.push({
      armyId: army.id,
      nationId: ctx.nationId,
      characterId: ctx.character.id,
      start: army.hex,
      steps: plan.steps,
      allowance: plan.allowance,
      outOfPoints: plan.outOfPoints,
      forced: req.forced,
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

type HaltReason = { kind: 'enemy'; hex: HexId; others: string[] } | { kind: 'pinned'; hex: HexId; by: string } | { kind: 'fort'; hex: HexId; pcId: string };

export function resolveArmyMovement(ctx: TurnContext): void {
  const { state, rules } = ctx;
  const intents = (ctx.scratch[SCRATCH_INTENTS] as MoveIntent[] | undefined) ?? [];
  if (intents.length === 0) return;
  const movers = ctx.rng.shuffle(intents.filter((i) => state.armies[i.armyId]));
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
    if (!m.forced) continue;
    const a = state.armies[m.armyId]!;
    a.morale = Math.max(0, a.morale - rules.movement.forcedMarchMoraleLoss);
    const extra = Math.ceil((armyFoodNeed(a, rules) * rules.movement.forcedMarchFoodPercent) / 100);
    a.food = Math.max(0, a.food - extra);
  }

  const events: { i: number; j: number; t: number }[] = [];
  movers.forEach((m, i) => m.steps.forEach((s, j) => events.push({ i, j, t: s.cost / m.allowance })));
  events.sort((a, b) => a.t - b.t || a.i - b.i || a.j - b.j);
  const armyIds = Object.keys(state.armies).sort();

  for (const ev of events) {
    const m = movers[ev.i]!;
    if (halted[m.armyId]) continue;
    const hex = m.steps[ev.j]!.hex;
    pos[m.armyId] = hex;
    taken[m.armyId]!.push(hex);
    const hostile = armyIds.filter((id) => id !== m.armyId && pos[id] === hex && areHostile(state, m.nationId, state.armies[id]!.nationId, rules));
    if (hostile.length > 0) {
      halted[m.armyId] = { kind: 'enemy', hex, others: hostile };
      for (const id of hostile) if (moverIdx[id] !== undefined && !halted[id]) halted[id] = { kind: 'pinned', hex, by: m.armyId };
      continue;
    }
    if (fortificationStops(state, hex, m.nationId, rules)) halted[m.armyId] = { kind: 'fort', hex, pcId: state.hexes[hex]!.pcId! };
  }

  // apply positions; characters follow their armies
  for (const m of movers) {
    const a = state.armies[m.armyId]!;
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
    if (h?.kind === 'enemy') {
      const others = h.others.map((id) => state.armies[id]!);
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
    } else if (m.outOfPoints) {
      why = `out of movement points at ${hexLabel(a.hex)} (goal ${hexLabel(m.goal)})`;
    } else {
      why = `arrived at ${hexLabel(a.hex)}`;
    }
    ctx.report(m.nationId, {
      category: 'movement',
      text: `${a.name}: ${path.length > 1 ? `marched ${labels(path)}` : 'did not move'}${m.forced ? ' (forced march)' : ''}; ${why}.`,
      hexes: path,
      armyId: a.id,
      characterId: m.characterId,
      data: { path, stopped: h ? h.kind : m.outOfPoints ? 'points' : 'arrived', forced: m.forced },
    });
  }

  // sightings: other nations that can see where a moved army ended up
  const moved = movers.map((m) => state.armies[m.armyId]!).filter((a) => taken[a.id]!.length > 0);
  if (moved.length === 0) return;
  const encountered = new Set<string>();
  for (const m of movers) {
    const h = halted[m.armyId];
    if (h?.kind === 'enemy') for (const id of h.others) encountered.add(`${state.armies[id]!.nationId}|${m.armyId}`);
  }
  for (const nationId of Object.keys(state.nations).sort()) {
    if (state.nations[nationId]!.eliminated) continue;
    const visible = visibleHexes(state, nationId, rules);
    for (const a of moved) {
      if (a.nationId === nationId || encountered.has(`${nationId}|${a.id}`) || !isArmyVisible(a, nationId, visible)) continue;
      ctx.report(nationId, {
        category: 'intel',
        text: `An army of ${nationName(a.nationId)} (~${estimateTroops(a, rules)} troops) was sighted at ${hexLabel(a.hex)}.`,
        hexes: [a.hex],
        data: { sighting: true, otherNationId: a.nationId, approxTroops: estimateTroops(a, rules) },
      });
    }
  }
}

export const movementModule: EngineModule = {
  id: 'movement',
  orders: [joinArmy, leaveArmy, moveCharacter, moveArmy],
  phaseHandlers: [{ id: 'movement.resolve', phase: 'movement', stage: 'after', priority: 0, run: resolveArmyMovement }],
};
