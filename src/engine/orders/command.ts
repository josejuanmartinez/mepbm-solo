/**
 * Army administration (phase 5 "recruitment") and army supply (phase "economy").
 *
 * Orders are given by the army's commander (the character's commanded army),
 * except create_army. Costs come from rules.troops.cost / rules.command and are
 * paid from the nation treasury and resource stock inside execute (no fixed
 * order gold cost). Recruiting is capped per PC per turn by
 * troops.maxRecruitBySize (all recruit orders at that PC together).
 *
 * Phase order: create_army / transfer_command (-20/-10), recruit / train / equip /
 * build_ships / food (0), transfer_troops / disband_troops (10). After the phase,
 * "command.cleanup" removes armies left with no troops and no ships.
 *
 * Supply ("command.supply", economy after-handler, priority 10 — after income):
 * each army eats troops.upkeep[type].food per unit. An army standing at an own PC
 * eats from the nation's food stock first; the rest (or all, away from own PCs)
 * comes from the food it carries. Shortfall = starvation (economy.starvation*
 * desertion and morale loss for that army). A fully fed army regains
 * command.fedMoraleGain morale up to command.fedMoraleCap.
 */
import {
  addTroops,
  armyCharacters,
  armyFoodCapacity,
  armyFoodNeed,
  commandedArmy,
  nextArmyIdentity,
  removeTroops,
} from '../army';
import { desert } from '../economy';
import { hexLabel } from '../hex';
import { armyTroopCount, pcAt } from '../state';
import {
  PC_SIZES,
  RESOURCE_KINDS,
  TROOP_TYPES,
  type Army,
  type GameState,
  type NationId,
  type PopulationCenter,
  type Resources,
  type RulesConfig,
  type TroopType,
} from '../types';
import type { EngineModule, OrderDefinition, OrderValidationContext, TurnContext } from './registry';

const num = (v: unknown): number => (typeof v === 'number' ? v : NaN);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const troopParam = { name: 'troopType', type: 'enum', values: TROOP_TYPES, label: 'Troop type' } as const;
const countParam = { name: 'count', type: 'number', integer: true, min: 1, label: 'Count' } as const;

type Cost = { gold: number } & Partial<Resources>;

/** Multiply a per-unit cost. */
export function scaleCost(unit: Cost, n: number): Cost {
  const out: Cost = { gold: unit.gold * n };
  for (const k of RESOURCE_KINDS) if (unit[k]) out[k] = unit[k]! * n;
  return out;
}

/** What the nation lacks to pay `cost` (empty = affordable). */
export function missingFor(state: GameState, nationId: NationId, cost: Cost): string[] {
  const n = state.nations[nationId]!;
  const out: string[] = [];
  if (cost.gold > n.gold) out.push(`${cost.gold} gold (treasury ${n.gold})`);
  for (const k of RESOURCE_KINDS) if ((cost[k] ?? 0) > n.resources[k]) out.push(`${cost[k]} ${k} (stock ${n.resources[k]})`);
  return out;
}

function pay(state: GameState, nationId: NationId, cost: Cost): void {
  const n = state.nations[nationId]!;
  n.gold -= cost.gold;
  for (const k of RESOURCE_KINDS) n.resources[k] -= cost[k] ?? 0;
}

export function costText(cost: Cost): string {
  return [`${cost.gold} gold`, ...RESOURCE_KINDS.filter((k) => cost[k]).map((k) => `${cost[k]} ${k}`)].join(', ');
}

/** Own PC in the character's hex, if any. */
function ownPcHere(state: GameState, nationId: NationId, hex: string): PopulationCenter | undefined {
  const pc = pcAt(state, hex);
  return pc && pc.nationId === nationId ? pc : undefined;
}

/** Common checks: the character commands an army (optionally at an own PC). */
function needArmy(ctx: OrderValidationContext, atOwnPc: boolean): { army?: Army; pc?: PopulationCenter; errors: string[] } {
  const army = commandedArmy(ctx.state, ctx.character);
  if (!army) return { errors: [`${ctx.character.name} does not command an army`] };
  if (!atOwnPc) return { army, errors: [] };
  const pc = ownPcHere(ctx.state, ctx.nationId, army.hex);
  if (!pc) return { army, errors: [`${army.name} is not at an own population center`] };
  return { army, pc, errors: [] };
}

const scratchNum = (ctx: TurnContext | undefined, key: string): number => (ctx?.scratch[key] as number | undefined) ?? 0;
const RECRUITED = (pcId: string): string => `command.recruited.${pcId}`;
const SHIPS = (pcId: string): string => `command.ships.${pcId}`;

// ---------------------------------------------------------------------------
// create / command
// ---------------------------------------------------------------------------

const createArmy: OrderDefinition = {
  code: 'create_army',
  phase: 'recruitment',
  priority: -20,
  name: 'Create Army',
  description: 'The character forms a new (empty) army at an own population center and commands it. Recruit troops or transfer them in afterwards; empty armies are dissolved at the end of the phase.',
  params: [],
  validate({ state, rules, nationId, character }) {
    const errors: string[] = [];
    const min = rules.command.minCommandRank;
    if (character.ranks.command < min) errors.push(`${character.name} needs command rank ${min}`);
    const own = commandedArmy(state, character);
    if (own) errors.push(`${character.name} already commands ${own.name}`);
    const pc = ownPcHere(state, nationId, character.hex);
    if (!pc) errors.push(`${character.name} is not at an own population center`);
    else if (PC_SIZES.indexOf(pc.size) < PC_SIZES.indexOf(rules.command.createArmyMinPcSize)) {
      errors.push(`${pc.name} is too small (needs ${rules.command.createArmyMinPcSize} or larger)`);
    }
    return errors;
  },
  execute(ctx) {
    const { id, name } = nextArmyIdentity(ctx.state, ctx.nationId);
    const c = ctx.character;
    ctx.state.armies[id] = { id, name, nationId: ctx.nationId, commanderId: c.id, hex: c.hex, troops: {}, morale: ctx.rules.setup.armyMorale, food: 0 };
    c.armyId = id;
    return { success: true, text: `${name} is formed at ${hexLabel(c.hex)}.`, armyId: id, data: { newArmyId: id } };
  },
};

const transferCommand: OrderDefinition = {
  code: 'transfer_command',
  phase: 'recruitment',
  priority: -10,
  name: 'Transfer Command',
  description: 'Hand command of the army to another own character in the same hex. The old commander stays with the army.',
  params: [{ name: 'characterId', type: 'characterId', owner: 'own', label: 'New commander' }],
  validate(ctx, order) {
    const { army, errors } = needArmy(ctx, false);
    if (!army) return errors;
    const t = ctx.state.characters[str(order.params.characterId)];
    if (!t) return errors;
    if (t.id === ctx.character.id) errors.push('choose another character');
    if (t.hex !== army.hex) errors.push(`${t.name} is not with ${army.name}`);
    if (t.status !== 'active' && t.status !== 'hidden') errors.push(`${t.name} cannot take command (${t.status})`);
    if (t.ranks.command < ctx.rules.command.minCommandRank) errors.push(`${t.name} needs command rank ${ctx.rules.command.minCommandRank}`);
    const other = commandedArmy(ctx.state, t);
    if (other) errors.push(`${t.name} already commands ${other.name}`);
    return errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const t = ctx.state.characters[str(order.params.characterId)]!;
    army.commanderId = t.id;
    t.armyId = army.id;
    return { success: true, text: `${t.name} takes command of ${army.name}.`, armyId: army.id };
  },
};

// ---------------------------------------------------------------------------
// recruit / train / equip / ships
// ---------------------------------------------------------------------------

export function recruitCost(rules: RulesConfig, type: TroopType, count: number): Cost {
  return scaleCost(rules.troops.cost[type], count);
}

const recruit: OrderDefinition = {
  code: 'recruit',
  phase: 'recruitment',
  experience: 'command',
  name: 'Recruit Troops',
  description: 'Raise troops of one type at the own population center where the commanded army stands. Costs gold and resources per unit (rules troops.cost); the PC size caps recruits per turn.',
  allowDuplicate: true,
  params: [troopParam, countParam],
  validate(ctx, order) {
    const { pc, errors } = needArmy(ctx, true);
    if (!pc) return errors;
    const type = str(order.params.troopType) as TroopType;
    const count = num(order.params.count);
    const cap = ctx.rules.troops.maxRecruitBySize[pc.size];
    const left = cap - scratchNum(ctx.turn, RECRUITED(pc.id));
    if (count > left) errors.push(`${pc.name} can raise only ${Math.max(0, left)} more troops this turn (${pc.size} limit ${cap})`);
    const miss = missingFor(ctx.state, ctx.nationId, recruitCost(ctx.rules, type, count));
    if (miss.length) errors.push(`not enough: ${miss.join(', ')}`);
    return errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const pc = pcAt(ctx.state, army.hex)!;
    const type = str(order.params.troopType) as TroopType;
    const count = num(order.params.count);
    const cost = recruitCost(ctx.rules, type, count);
    pay(ctx.state, ctx.nationId, cost);
    addTroops(army, type, count, ctx.rules.command.recruitStats[type]);
    ctx.scratch[RECRUITED(pc.id)] = scratchNum(ctx, RECRUITED(pc.id)) + count;
    return {
      success: true,
      text: `${count} ${type} recruited at ${pc.name} into ${army.name} for ${costText(cost)}.`,
      armyId: army.id,
      pcId: pc.id,
      data: { troopType: type, count, gold: cost.gold },
    };
  },
};

function stacksFor(army: Army, typeParam: unknown): TroopType[] {
  const t = str(typeParam);
  return t ? (army.troops[t as TroopType] ? [t as TroopType] : []) : TROOP_TYPES.filter((x) => army.troops[x]);
}

function trainCost(army: Army, types: TroopType[], rules: RulesConfig): number {
  return types.reduce((g, t) => g + (army.troops[t]!.training < rules.command.trainMax ? army.troops[t]!.count * rules.command.trainCostGold : 0), 0);
}

const trainTroops: OrderDefinition = {
  code: 'train_troops',
  phase: 'recruitment',
  experience: 'command',
  name: 'Train Troops',
  description: 'Drill the army: training of one troop type (or all) rises by command.trainGain up to command.trainMax. Costs gold per unit trained.',
  params: [{ ...troopParam, optional: true }],
  validate(ctx, order) {
    const { army, errors } = needArmy(ctx, false);
    if (!army) return errors;
    const types = stacksFor(army, order.params.troopType).filter((t) => army.troops[t]!.training < ctx.rules.command.trainMax);
    if (types.length === 0) return [`no ${str(order.params.troopType) || 'troops'} in ${army.name} can be trained further`];
    const gold = trainCost(army, types, ctx.rules);
    if (gold > ctx.state.nations[ctx.nationId]!.gold) errors.push(`training costs ${gold} gold`);
    return errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const { trainGain, trainMax } = ctx.rules.command;
    const types = stacksFor(army, order.params.troopType).filter((t) => army.troops[t]!.training < trainMax);
    const gold = trainCost(army, types, ctx.rules);
    ctx.state.nations[ctx.nationId]!.gold -= gold;
    for (const t of types) army.troops[t]!.training = Math.min(trainMax, army.troops[t]!.training + trainGain);
    return { success: true, text: `${army.name} drills ${types.join(', ')} (+${trainGain} training) for ${gold} gold.`, armyId: army.id, data: { gold } };
  },
};

const ITEMS = ['weapons', 'armor'] as const;

function equipCost(army: Army, type: TroopType, item: 'weapons' | 'armor', rules: RulesConfig): Cost {
  return scaleCost(rules.command.equipCost[item], army.troops[type]?.count ?? 0);
}

const equipTroops: OrderDefinition = {
  code: 'equip_troops',
  phase: 'recruitment',
  name: 'Equip Troops',
  description: 'Improve weapons or armor of one troop type by command.equipGain (cap command.equipMax). The army must be at an own population center; costs gold and resources per unit.',
  allowDuplicate: true,
  params: [troopParam, { name: 'item', type: 'enum', values: ITEMS, label: 'Item' }],
  validate(ctx, order) {
    const { army, errors } = needArmy(ctx, true);
    if (!army || errors.length) return errors;
    const type = str(order.params.troopType) as TroopType;
    const item = str(order.params.item) as 'weapons' | 'armor';
    const st = army.troops[type];
    if (!st) return [`${army.name} has no ${type}`];
    if (st[item] >= ctx.rules.command.equipMax) return [`${type} ${item} already at maximum`];
    const miss = missingFor(ctx.state, ctx.nationId, equipCost(army, type, item, ctx.rules));
    return miss.length ? [`not enough: ${miss.join(', ')}`] : [];
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const type = str(order.params.troopType) as TroopType;
    const item = str(order.params.item) as 'weapons' | 'armor';
    const cost = equipCost(army, type, item, ctx.rules);
    pay(ctx.state, ctx.nationId, cost);
    const st = army.troops[type]!;
    st[item] = Math.min(ctx.rules.command.equipMax, st[item] + ctx.rules.command.equipGain);
    return { success: true, text: `${type} of ${army.name} improve ${item} to ${st[item]} for ${costText(cost)}.`, armyId: army.id, data: { gold: cost.gold } };
  },
};

const SHIP_KINDS = ['warships', 'transports'] as const;

const buildShips: OrderDefinition = {
  code: 'build_ships',
  phase: 'recruitment',
  name: 'Build Ships',
  description: 'Build warships or transports for the army at an own population center with docks (cost in command.shipCost, per-turn cap by docks).',
  allowDuplicate: true,
  params: [{ name: 'kind', type: 'enum', values: SHIP_KINDS, label: 'Ship type' }, countParam],
  validate(ctx, order) {
    const { pc, errors } = needArmy(ctx, true);
    if (!pc) return errors;
    const cap = ctx.rules.command.maxShipsByDocks[pc.docks];
    const left = cap - scratchNum(ctx.turn, SHIPS(pc.id));
    const count = num(order.params.count);
    if (cap <= 0) errors.push(`${pc.name} has no docks`);
    else if (count > left) errors.push(`${pc.name} can build only ${Math.max(0, left)} more ships this turn`);
    const kind = str(order.params.kind) as 'warships' | 'transports';
    const miss = missingFor(ctx.state, ctx.nationId, scaleCost(ctx.rules.command.shipCost[kind], count));
    if (miss.length) errors.push(`not enough: ${miss.join(', ')}`);
    return errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const pc = pcAt(ctx.state, army.hex)!;
    const kind = str(order.params.kind) as 'warships' | 'transports';
    const count = num(order.params.count);
    const cost = scaleCost(ctx.rules.command.shipCost[kind], count);
    pay(ctx.state, ctx.nationId, cost);
    army.navy ??= { warships: 0, transports: 0 };
    army.navy[kind] += count;
    ctx.scratch[SHIPS(pc.id)] = scratchNum(ctx, SHIPS(pc.id)) + count;
    return { success: true, text: `${count} ${kind} built at ${pc.name} for ${army.name} (${costText(cost)}).`, armyId: army.id, pcId: pc.id };
  },
};

// ---------------------------------------------------------------------------
// transfer / disband
// ---------------------------------------------------------------------------

const transferTroops: OrderDefinition = {
  code: 'transfer_troops',
  phase: 'recruitment',
  priority: 10,
  name: 'Transfer Troops',
  description: 'Move troops of one type from the commanded army to another own army in the same hex.',
  allowDuplicate: true,
  params: [{ name: 'armyId', type: 'armyId', owner: 'own', label: 'Receiving army' }, troopParam, countParam],
  validate(ctx, order) {
    const { army, errors } = needArmy(ctx, false);
    if (!army) return errors;
    const target = ctx.state.armies[str(order.params.armyId)];
    if (!target) return errors;
    if (target.id === army.id) errors.push('choose another army');
    if (target.hex !== army.hex) errors.push(`${target.name} is not in the same hex`);
    const type = str(order.params.troopType) as TroopType;
    const have = army.troops[type]?.count ?? 0;
    if (num(order.params.count) > have) errors.push(`${army.name} has only ${have} ${type}`);
    return errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const target = ctx.state.armies[str(order.params.armyId)]!;
    const type = str(order.params.troopType) as TroopType;
    const moved = removeTroops(army, type, num(order.params.count));
    addTroops(target, type, moved.count, moved);
    return { success: true, text: `${moved.count} ${type} transferred from ${army.name} to ${target.name}.`, armyId: army.id, data: { to: target.id, count: moved.count } };
  },
};

const disbandTroops: OrderDefinition = {
  code: 'disband_troops',
  phase: 'recruitment',
  priority: 10,
  name: 'Disband Troops',
  description: 'Dismiss troops of one type from the commanded army. An army left with no troops and no ships is dissolved.',
  allowDuplicate: true,
  params: [troopParam, countParam],
  validate(ctx, order) {
    const { army, errors } = needArmy(ctx, false);
    if (!army) return errors;
    const type = str(order.params.troopType) as TroopType;
    const have = army.troops[type]?.count ?? 0;
    if (num(order.params.count) > have) errors.push(`${army.name} has only ${have} ${type}`);
    return errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const type = str(order.params.troopType) as TroopType;
    const gone = removeTroops(army, type, num(order.params.count));
    return { success: true, text: `${gone.count} ${type} of ${army.name} disbanded.`, armyId: army.id, data: { count: gone.count } };
  },
};

// ---------------------------------------------------------------------------
// food
// ---------------------------------------------------------------------------

const amountParam = { name: 'amount', type: 'number', integer: true, min: 1, label: 'Food' } as const;

const pickUpFood: OrderDefinition = {
  code: 'pick_up_food',
  phase: 'recruitment',
  name: 'Pick Up Food',
  description: 'Load food from the nation stock into the army at an own population center (capacity: command.foodCarryPerTroop per troop).',
  params: [amountParam],
  validate(ctx, order) {
    const { army, errors } = needArmy(ctx, true);
    if (!army || errors.length) return errors;
    const amt = num(order.params.amount);
    const stock = ctx.state.nations[ctx.nationId]!.resources.food;
    if (amt > stock) errors.push(`only ${stock} food in stock`);
    const room = armyFoodCapacity(army, ctx.rules) - army.food;
    if (amt > room) errors.push(`${army.name} can carry only ${Math.max(0, room)} more food`);
    return errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const amt = num(order.params.amount);
    ctx.state.nations[ctx.nationId]!.resources.food -= amt;
    army.food += amt;
    return { success: true, text: `${army.name} loads ${amt} food (now carries ${army.food}).`, armyId: army.id, data: { amount: amt, carried: army.food } };
  },
};

const dropFood: OrderDefinition = {
  code: 'drop_food',
  phase: 'recruitment',
  name: 'Drop Food',
  description: 'Unload carried food into the nation stock at an own population center.',
  params: [amountParam],
  validate(ctx, order) {
    const { army, errors } = needArmy(ctx, true);
    if (!army || errors.length) return errors;
    return num(order.params.amount) > army.food ? [`${army.name} carries only ${army.food} food`] : [];
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const amt = num(order.params.amount);
    army.food -= amt;
    ctx.state.nations[ctx.nationId]!.resources.food += amt;
    return { success: true, text: `${army.name} unloads ${amt} food (now carries ${army.food}).`, armyId: army.id, data: { amount: amt, carried: army.food } };
  },
};

// ---------------------------------------------------------------------------
// handlers
// ---------------------------------------------------------------------------

/** Remove armies with no troops and no ships; their characters are released. */
export function dissolveEmptyArmies(ctx: TurnContext): void {
  const { state } = ctx;
  for (const id of Object.keys(state.armies).sort()) {
    const a = state.armies[id]!;
    if (armyTroopCount(a) > 0 || (a.navy && a.navy.warships + a.navy.transports > 0)) continue;
    for (const c of armyCharacters(state, id)) delete c.armyId;
    if (a.food > 0 && pcAt(state, a.hex)?.nationId === a.nationId) state.nations[a.nationId]!.resources.food += a.food;
    delete state.armies[id];
    ctx.report(a.nationId, { category: 'event', text: `${a.name} has no troops and is dissolved.`, hexes: [a.hex], armyId: id });
  }
}

export interface SupplyResult {
  need: number;
  fromStock: number;
  fromCarried: number;
  shortfall: number;
}

/** Feed one army (see module doc). Mutates army and nation stock. */
export function supplyArmy(state: GameState, army: Army, rules: RulesConfig): SupplyResult {
  const need = armyFoodNeed(army, rules);
  const nation = state.nations[army.nationId]!;
  let rest = need;
  let fromStock = 0;
  if (pcAt(state, army.hex)?.nationId === army.nationId) {
    fromStock = Math.max(0, Math.min(rest, nation.resources.food));
    nation.resources.food -= fromStock;
    rest -= fromStock;
  }
  const fromCarried = Math.max(0, Math.min(rest, army.food));
  army.food -= fromCarried;
  rest -= fromCarried;
  return { need, fromStock, fromCarried, shortfall: rest };
}

export function runArmySupply(ctx: TurnContext): void {
  const { state, rules } = ctx;
  const e = rules.economy;
  const totals: Record<NationId, { need: number; stock: number; carried: number }> = {};
  for (const id of Object.keys(state.armies).sort()) {
    const a = state.armies[id]!;
    if (state.nations[a.nationId]?.eliminated) continue;
    const r = supplyArmy(state, a, rules);
    const t = (totals[a.nationId] ??= { need: 0, stock: 0, carried: 0 });
    t.need += r.need;
    t.stock += r.fromStock;
    t.carried += r.fromCarried;
    if (r.shortfall > 0) {
      const lost = desert(a, e.starvationDesertionPercent);
      a.morale = Math.max(0, a.morale - e.starvationMoraleLoss);
      ctx.report(a.nationId, {
        category: 'economy',
        text: `${a.name} is starving at ${hexLabel(a.hex)} (short ${r.shortfall} food): ${lost} troops deserted, morale -${e.starvationMoraleLoss}.`,
        hexes: [a.hex],
        armyId: a.id,
        data: { starving: true, shortfall: r.shortfall, deserted: lost },
      });
    } else {
      const cap = rules.command.fedMoraleCap;
      if (a.morale < cap) a.morale = Math.min(cap, a.morale + rules.command.fedMoraleGain);
      const next = armyFoodNeed(a, rules);
      if (next > 0 && pcAt(state, a.hex)?.nationId !== a.nationId && a.food < next) {
        ctx.report(a.nationId, {
          category: 'economy',
          text: `${a.name} at ${hexLabel(a.hex)} carries ${a.food} food, less than one turn's ration (${next}).`,
          hexes: [a.hex],
          armyId: a.id,
          data: { lowFood: true, carried: a.food, need: next },
        });
      }
    }
  }
  for (const [nationId, t] of Object.entries(totals)) {
    ctx.report(nationId, {
      category: 'economy',
      text: `Armies ate ${t.stock + t.carried} of ${t.need} food needed (${t.stock} from stores at own PCs, ${t.carried} carried).`,
      data: { armyFoodNeed: t.need, armyFoodFromStock: t.stock, armyFoodCarried: t.carried },
    });
  }
}

export const commandModule: EngineModule = {
  id: 'command',
  orders: [createArmy, transferCommand, recruit, trainTroops, equipTroops, buildShips, transferTroops, disbandTroops, pickUpFood, dropFood],
  phaseHandlers: [
    { id: 'command.cleanup', phase: 'recruitment', stage: 'after', priority: 0, run: dissolveEmptyArmies },
    { id: 'command.supply', phase: 'economy', stage: 'after', priority: 10, run: runArmySupply },
  ],
};
