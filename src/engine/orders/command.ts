/**
 * Army administration (phase 5 "recruitment") and army supply (phase "economy").
 *
 * Orders are given by the army's commander (the character's commanded army),
 * except create_army. Costs come from rules.troops.cost / rules.command and are
 * paid from the nation treasury and resource stock inside execute (no fixed
 * order gold cost). Recruiting is capped per PC per turn by
 * troops.recruitsBySize, whatever the troop type (all recruit and hire orders at that PC together).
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
  troopArmyName,
  SCRATCH_DISBANDED,
} from '../army';
import { desert, goldShort, pcUnderSiege, spendableGold } from '../economy';
import { ability, costPercent, hasAbility, recruitTrainingFloor } from '../abilities';
import { addStores, availableStores, leftAfterSales, missingStores, takeStores } from '../stores';
import { hexLabel } from '../hex';
import { RULES } from '../rules';
import { armyTroopCount, pcAt, isCharacterFree } from '../state';
import {
  PC_SIZES,
  RESOURCE_KINDS,
  TROOP_TYPES,
  type Army,
  type GameState,
  type NationId,
  type Order,
  type PopulationCenter,
  type Resources,
  type RulesConfig,
  type TroopType,
  resourceName,
  isWater,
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

/** What the nation lacks to pay `cost` at `hex` (gold from the treasury, resources from the PC stores there; empty = affordable). */
export function missingFor(state: GameState, nationId: NationId, cost: Cost, hex: string, rules: RulesConfig, planning = false): string[] {
  const n = state.nations[nationId]!;
  const out: string[] = [];
  if (cost.gold > 0 && goldShort(state, nationId, cost.gold, rules)) out.push(`${cost.gold} gold (treasury ${n.gold})`);
  const { gold: _gold, ...goods } = cost;
  // While orders are being written, goods already ordered from the caravans here count as available:
  // Purchase from Caravans (315) resolves before recruiting, hiring and building.
  if (planning) {
    for (const o of state.pendingOrders) {
      const c = state.characters[o.characterId];
      if (o.code !== 'market_buy' || !c || c.nationId !== nationId || c.hex !== hex) continue;
      const k = o.params.resource as keyof Resources;
      if (goods[k]) goods[k] = Math.max(0, goods[k]! - (typeof o.params.amount === 'number' ? o.params.amount : 0));
    }
  }
  const pc = planning ? pcAt(state, hex) : undefined;
  if (pc?.nationId === nationId) for (const k of RESOURCE_KINDS) {
    const need = goods[k] ?? 0, { left, sellers } = leftAfterSales(state, pc, k);
    if (!need || !sellers.length || need <= left) continue;
    out.push(`${need} ${k} (${left} left at ${pc.name} after your sales)`);
    delete goods[k];
  }
  out.push(...missingStores(state, nationId, hex, goods, rules));
  return out;
}

function pay(state: GameState, nationId: NationId, cost: Cost, hex: string, rules: RulesConfig): void {
  state.nations[nationId]!.gold -= cost.gold;
  const { gold: _gold, ...goods } = cost;
  takeStores(state, nationId, hex, goods, rules);
}

export function costText(cost: Cost): string {
  return [`${cost.gold} gold`, ...RESOURCE_KINDS.filter((k) => cost[k]).map((k) => `${cost[k]} ${resourceName(k)}`)].join(', ');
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

/** Commanders whose army was disbanded or dissolved this turn: their Move Army runs as a character move. */
function noteDisbanded(ctx: TurnContext, commanderId: string): void {
  ((ctx.scratch[SCRATCH_DISBANDED] as string[] | undefined) ?? (ctx.scratch[SCRATCH_DISBANDED] = [] as string[]) as string[]).push(commanderId);
}

/** 775: a character with command skill commanding or travelling with an army disbands it; the baggage train is lost. */
const disbandArmy: OrderDefinition = {
  code: 'disband_army',
  phase: 'recruitment',
  priority: 20,
  name: 'Disband Army',
  description: 'Automatic. Disband the army or navy this character commands, all its troops at once. Everything in its baggage train, food included, is lost. Not at sea. Its characters then move on their own.',
  params: [],
  validate({ state, character }) {
    const army = character.armyId ? state.armies[character.armyId] : undefined;
    if (!army) return [`${character.name} is not with an army`];
    if (army.commanderId !== character.id) return [`${character.name} does not command ${army.name}`];
    if (isWater(state.hexes[army.hex]?.terrain)) return [`${army.name} is at sea`];
    return [];
  },
  execute(ctx) {
    const army = ctx.state.armies[ctx.character.armyId ?? '']!;
    noteDisbanded(ctx, army.commanderId);
    for (const c of armyCharacters(ctx.state, army.id)) delete c.armyId;
    delete ctx.state.armies[army.id];
    return { success: true, text: `disbanded ${army.name}; its baggage train is lost.`, armyId: army.id, hexes: [army.hex] };
  },
};

const scratchNum = (ctx: TurnContext | undefined, key: string): number => (ctx?.scratch[key] as number | undefined) ?? 0;
/**
 * Troops already raised at a PC this turn. While orders are being written these are the ones the
 * player's earlier orders ask for there, so a second commander cannot exceed the PC's limit.
 */
function raisedAt(ctx: OrderValidationContext, pc: PopulationCenter, order: Order): number {
  if (ctx.turn) return scratchNum(ctx.turn, RECRUITED(pc.id));
  let n = 0;
  for (const o of ctx.state.pendingOrders) {
    if (o === order || (o.characterId === order.characterId && o.code === order.code && o.params.troopType === order.params.troopType && o.params.count === order.params.count)) break;
    const c = ctx.state.characters[o.characterId];
    const at = !c || c.nationId !== ctx.nationId ? undefined : o.code === 'recruit' ? commandedArmy(ctx.state, c)?.hex : o.code === 'create_army' ? c.hex : undefined;
    if (at === pc.hex) n += num(o.params.count);
  }
  return n;
}
const RECRUITED = (pcId: string): string => `command.recruited.${pcId}`;
const SHIPS = (pcId: string): string => `command.ships.${pcId}`;

// ---------------------------------------------------------------------------
// create / command
// ---------------------------------------------------------------------------

const createArmy: OrderDefinition = {
  code: 'create_army',
  phase: 'recruitment',
  priority: -20,
  name: 'Hire Army',
  description: `Automatic. Hire a new army of one troop type at one of our population centres not under siege; the character commands it. At least ${RULES.command.hireArmy.minTroops} troops. They cost what recruiting them would, plus a hiring fee of ${RULES.command.hireArmy.gold} gold. Food can be loaded from the PC's stores.`,
  params: [troopParam, { ...countParam, label: 'Troops' }, { name: 'food', type: 'number', integer: true, min: 0, optional: true, label: 'Food to take' }],
  validate(ctx, order) {
    const { state, rules, nationId, character } = ctx;
    const errors: string[] = [];
    const hire = rules.command.hireArmy;
    const min = rules.command.minCommandRank;
    if (character.companyLeaderId) errors.push('Leave the company before hiring an army');
    if (character.ranks.command < min) errors.push(`${character.name} needs command rank ${min}`);
    const own = commandedArmy(state, character);
    if (own) errors.push(`${character.name} already commands ${own.name}`);
    const pc = ownPcHere(state, nationId, character.hex);
    if (!pc) {
      errors.push(`${character.name} is not at an own population center`);
      return errors;
    }
    if (PC_SIZES.indexOf(pc.size) < PC_SIZES.indexOf(rules.command.createArmyMinPcSize)) {
      errors.push(`${pc.name} is too small (needs ${rules.command.createArmyMinPcSize} or larger)`);
    }
    if (pcUnderSiege(state, pc, rules)) errors.push(`${pc.name} is under siege`);
    const type = str(order.params.troopType) as TroopType;
    const count = num(order.params.count);
    if (!type) return errors;
    if (count < hire.minTroops) errors.push(`an army needs at least ${hire.minTroops} troops`);
    // The PC's recruits are shared by every army this turn; a later order takes what is left (rulebook 400s/770).
    const cap = recruitableAt(rules, pc);
    const left = recruitableAt(rules, pc, raisedAt(ctx, pc, order));
    if (count > cap) errors.push(`${pc.name} can raise only ${cap} troops a turn`);
    else if (count >= hire.minTroops && (left < hire.minTroops || (!ctx.turn && count > left))) errors.push(`${pc.name} has only ${left} recruits left this turn`);
    const miss = missingFor(state, nationId, hireCost(state, rules, type, Math.min(count, left)), pc.hex, rules, !ctx.turn);
    if (miss.length) errors.push(`not enough: ${miss.join(', ')}`);
    return errors;
  },
  execute(ctx, order) {
    const { state, rules, nationId } = ctx;
    const c = ctx.character;
    const pc = pcAt(state, c.hex)!;
    const type = str(order.params.troopType) as TroopType;
    const count = Math.min(num(order.params.count), recruitableAt(rules, pc, scratchNum(ctx, RECRUITED(pc.id))));
    const cost = hireCost(state, rules, type, count);
    pay(state, nationId, cost, pc.hex, rules);
    const { id, name } = nextArmyIdentity(state, nationId);
    const army: Army = { id, name, nationId, commanderId: c.id, hex: c.hex, troops: {}, morale: ability(state, nationId, 'armyMorale')?.morale ?? rules.setup.armyMorale, food: 0 };
    state.armies[id] = army;
    c.armyId = id;
    const stats = rules.command.recruitStats[type];
    const floor = recruitTrainingFloor(state, nationId, type);
    addTroops(army, type, count, floor > stats.training ? { ...stats, training: floor } : stats);
    ctx.scratch[RECRUITED(pc.id)] = scratchNum(ctx, RECRUITED(pc.id)) + count;
    const wantFood = Math.min(num(order.params.food), count * rules.command.foodCarryPerTroop, pc.stores?.food ?? 0);
    if (wantFood > 0 && pc.stores) {
      pc.stores.food = (pc.stores.food ?? 0) - wantFood;
      army.food = wantFood;
    }
    army.name = troopArmyName(state, army) ?? name;
    return {
      success: true,
      text: `${army.name}: ${count} ${type} hired at ${pc.name} (${hexLabel(c.hex)}) for ${costText(cost)}${wantFood > 0 ? `, carrying ${wantFood} food` : ''}.`,
      armyId: id,
      pcId: pc.id,
      data: { newArmyId: id, troopType: type, count, gold: cost.gold },
    };
  },
};

/** Hire Army price: the troops' recruit cost plus the hiring fee. */
export function hireCost(state: GameState, rules: RulesConfig, type: TroopType, count: number): Cost {
  const c = recruitCost(state, rules, type, count);
  return { ...c, gold: c.gold + rules.command.hireArmy.gold };
}

const transferCommand: OrderDefinition = {
  code: 'transfer_command',
  phase: 'recruitment',
  priority: -10,
  name: 'Transfer Command',
  description: 'Automatic. Give command of your army or company to another of your commanders here. You stay with the group unless you move separately.',
  params: [{ name: 'characterId', type: 'characterId', owner: 'own', label: 'New commander' }],
  validate(ctx, order) {
    const t = ctx.state.characters[str(order.params.characterId)];
    if (ctx.character.companyLeaderId === ctx.character.id) {
      if (!t || t.id === ctx.character.id || t.nationId !== ctx.nationId || t.hex !== ctx.character.hex ||
          !isCharacterFree(t) || t.ranks.command < ctx.rules.command.minCommandRank)
        return ['Choose another available commander of your nation here'];
      if (t.armyId) return ['The new company commander must not be with an army'];
      if (t.companyLeaderId && t.companyLeaderId !== ctx.character.id && t.companyLeaderId !== t.id)
        return ['Already travelling with another company'];
      const size = Object.values(ctx.state.characters).filter(m => isCharacterFree(m) &&
        (m.id === t.id || m.companyLeaderId === ctx.character.id || m.companyLeaderId === t.id)).length;
      return size > ctx.rules.companies.maxMembers ? ['The combined company would be too large'] : [];
    }
    const { army, errors } = needArmy(ctx, false);
    if (!army) return errors;
    if (!t) return errors;
    if (t.id === ctx.character.id) errors.push('choose another character');
    if (t.hex !== army.hex) errors.push(`${t.name} is not with ${army.name}`);
    if (t.status !== 'active' && t.status !== 'hidden') errors.push(`${t.name} cannot take command (${t.status})`);
    if (t.ranks.command < ctx.rules.command.minCommandRank) errors.push(`${t.name} needs command rank ${ctx.rules.command.minCommandRank}`);
    if (t.companyLeaderId === t.id) errors.push('A company commander cannot take army command');
    const other = commandedArmy(ctx.state, t);
    if (other) errors.push(`${t.name} already commands ${other.name}`);
    return errors;
  },
  execute(ctx, order) {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    if (ctx.character.companyLeaderId === ctx.character.id) {
      for (const m of Object.values(ctx.state.characters)) {
        if (m.companyLeaderId === ctx.character.id) m.companyLeaderId = t.id;
      }
      t.companyLeaderId = t.id;
      return {success:true, text:t.name + ' takes command of the company.'};
    }
    const army = commandedArmy(ctx.state, ctx.character)!;
    army.commanderId = t.id;
    t.armyId = army.id;
    return { success: true, text: `${t.name} takes command of ${army.name}.`, armyId: army.id };
  },
};

// ---------------------------------------------------------------------------
// recruit / train / equip / ships
// ---------------------------------------------------------------------------

/** Troops (of any type) a PC can still raise this turn, given those already raised there. */
export function recruitableAt(rules: RulesConfig, pc: PopulationCenter, raised = 0): number {
  return Math.max(0, rules.troops.recruitsBySize[pc.size] - raised);
}

/**
 * Most troops of a type the nation can raise at a PC now: the PC's recruits
 * left, the gold given (default the treasury) and the resources stored there.
 */
export function maxRecruit(state: GameState, nationId: NationId, pc: PopulationCenter, type: TroopType, rules: RulesConfig, gold = spendableGold(state, nationId, rules), raised = 0): number {
  let n = recruitableAt(rules, pc, raised);
  const unit = troopUnitCost(state, rules, type);
  if (unit.gold > 0) n = Math.min(n, Math.floor(Math.max(0, gold) / unit.gold));
  for (const k of RESOURCE_KINDS) {
    const per = unit[k];
    if (per) n = Math.min(n, Math.floor(availableStores(state, nationId, pc.hex, k, rules) / per));
  }
  return Math.max(0, n);
}

/** The largest recruit (heavier troop type on ties); null if none is affordable. */
export function bestRecruit(state: GameState, nationId: NationId, pc: PopulationCenter, rules: RulesConfig, gold?: number, raised = 0): { troopType: TroopType; count: number } | null {
  let best: { troopType: TroopType; count: number } | null = null;
  let score = 0;
  for (const t of TROOP_TYPES) {
    const count = maxRecruit(state, nationId, pc, t, rules, gold, raised);
    if (count > score) { score = count; best = { troopType: t, count }; }
  }
  return best;
}

const TROOP_WORDS: Record<TroopType, string> = { heavyCav: 'heavy cavalry', lightCav: 'light cavalry', heavyInf: 'heavy infantry', lightInf: 'light infantry', archers: 'archers', levies: 'levies' };

/** Recruit description for this game's army economy, with the actual per-troop costs and upkeep. */
export function recruitDescription(state: GameState, rules: RulesConfig): string {
  const price = (t: TroopType): string => {
    const c = troopUnitCost(state, rules, t);
    const parts = [c.gold ? `${c.gold} gold` : '', ...(['food', 'timber', 'ore', 'mounts', 'leather', 'rare'] as const).filter((k) => c[k]).map((k) => `${c[k]} ${resourceName(k)}`)].filter(Boolean);
    return `${TROOP_WORDS[t]} ${parts.length ? parts.join(' ') : 'free'}`;
  };
  const head = 'Automatic. Raise troops of one type at our population centre where the army stands.';
  if (state.armyEconomy?.simplified !== false) {
    return `${head} Each troop is paid once, with no upkeep afterwards. The PC's size caps recruits each turn.\n${TROOP_TYPES.map(price).join('\n')}`;
  }
  const f = armyUpkeepFactor(state, state.playerNationId, rules);
  const row = (t: TroopType): string => `${price(t)} then ${Math.round(rules.troops.upkeep[t].gold * f * 100) / 100} gold/turn`;
  return `${head} Raising costs the materials below. Every troop then costs gold upkeep each turn. The PC's size caps recruits each turn.\n${TROOP_TYPES.map(row).join('\n')}`;
}

export function recruitCost(state: GameState, rules: RulesConfig, type: TroopType, count: number): Cost {
  return scaleCost(troopUnitCost(state, rules, type), count);
}

const recruit: OrderDefinition = {
  code: 'recruit',
  phase: 'recruitment',
  name: 'Recruit Troops',
  description: 'Automatic. Raise troops of one type at our population centre where the army stands. The PC\'s size caps recruits each turn.',
  describe: (state, rules) => recruitDescription(state, rules),
  allowDuplicate: true,
  params: [troopParam, countParam],
  validate(ctx, order) {
    const { pc, errors } = needArmy(ctx, true);
    if (!pc) return errors;
    const type = str(order.params.troopType) as TroopType;
    const count = num(order.params.count);
    // The PC's recruits are shared by every army this turn; a later order takes what is left (rulebook 400s).
    const cap = recruitableAt(ctx.rules, pc);
    const left = recruitableAt(ctx.rules, pc, raisedAt(ctx, pc, order));
    if (count > cap) errors.push(`${pc.name} can raise only ${cap} troops a turn`);
    else if (count > 0 && left === 0) errors.push(`${pc.name} has no recruits left this turn`);
    else if (!ctx.turn && count > left) errors.push(`${pc.name} has only ${left} recruits left this turn`);
    const miss = missingFor(ctx.state, ctx.nationId, recruitCost(ctx.state, ctx.rules, type, Math.min(count, left)), pc.hex, ctx.rules, !ctx.turn);
    if (miss.length) errors.push(`not enough: ${miss.join(', ')}`);
    return errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const pc = pcAt(ctx.state, army.hex)!;
    const type = str(order.params.troopType) as TroopType;
    const count = Math.min(num(order.params.count), recruitableAt(ctx.rules, pc, scratchNum(ctx, RECRUITED(pc.id))));
    const cost = recruitCost(ctx.state, ctx.rules, type, count);
    pay(ctx.state, ctx.nationId, cost, army.hex, ctx.rules);
    const stats = ctx.rules.command.recruitStats[type];
    const floor = recruitTrainingFloor(ctx.state, ctx.nationId, type);
    addTroops(army, type, count, floor > stats.training ? { ...stats, training: floor } : stats);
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

export function stacksFor(army: Army, typeParam: unknown): TroopType[] {
  const t = str(typeParam);
  return t ? (army.troops[t as TroopType] ? [t as TroopType] : []) : TROOP_TYPES.filter((x) => army.troops[x]);
}

const trainTroops: OrderDefinition = {
  code: 'train_troops',
  phase: 'recruitment',
  name: 'Put Troops or Army on Manoeuvres',
  description: `Automatic. Drill the army; it costs nothing. With a troop type, that type trains +${RULES.command.manoeuvres.troops[0]}-${RULES.command.manoeuvres.troops[1]} (up to ${RULES.command.trainMax}) and the commander gains ${RULES.command.manoeuvres.rankTroops[0]}-${RULES.command.manoeuvres.rankTroops[1]} command. Without one, every troop type trains +${RULES.command.manoeuvres.army[0]}-${RULES.command.manoeuvres.army[1]}, and each commander with the army gains ${RULES.command.manoeuvres.rankArmy[0]}-${RULES.command.manoeuvres.rankArmy[1]} command.`,
  params: [{ ...troopParam, optional: true }],
  validate(ctx, order) {
    const { army, errors } = needArmy(ctx, false);
    if (!army) return errors;
    const types = stacksFor(army, order.params.troopType).filter((t) => army.troops[t]!.training < ctx.rules.command.trainMax);
    if (types.length === 0) errors.push(`no ${str(order.params.troopType) || 'troops'} in ${army.name} can be trained further`);
    return errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const { trainMax, manoeuvres: m } = ctx.rules.command;
    const one = typeof order.params.troopType === 'string' && order.params.troopType !== '';
    const types = stacksFor(army, order.params.troopType).filter((t) => army.troops[t]!.training < trainMax);
    const gained: string[] = [];
    for (const t of types) {
      const g = ctx.rng.int(...(one ? m.troops : m.army));
      army.troops[t]!.training = Math.min(trainMax, army.troops[t]!.training + g);
      gained.push(`${t} +${g}`);
    }
    // Command rank: the commander, and on army manoeuvres every other character with command skill in the army.
    const officers = one ? [ctx.character] : armyCharacters(ctx.state, army.id).filter((c) => c.id === ctx.character.id || c.ranks.command > 0);
    const ranks = officers.map((c) => {
      const g = ctx.rng.int(...(one ? m.rankTroops : m.rankArmy));
      c.ranks.command = Math.min(ctx.rules.characters.maxRank, c.ranks.command + g);
      return `${c.name} +${g} command`;
    });
    return { success: true, text: `${army.name} on manoeuvres: ${gained.join(', ')} training; ${ranks.join(', ')}.`, armyId: army.id };
  },
};

const ITEMS = ['weapons', 'armor'] as const;

export function equipCost(army: Army, type: TroopType, item: 'weapons' | 'armor', rules: RulesConfig): Cost {
  return scaleCost(rules.command.equipCost[item], army.troops[type]?.count ?? 0);
}

const equipTroops: OrderDefinition = {
  code: 'equip_troops',
  phase: 'recruitment',
  name: 'Equip Troops',
  description: `Automatic. Improve the weapons or armour of one troop type by ${RULES.command.equipGain}, up to ${RULES.command.equipMax}. The army must be at one of our population centres. Weapons cost ${RULES.command.equipCost.weapons.gold} gold and ${RULES.command.equipCost.weapons.ore ?? 0} ore per troop. Armour costs ${RULES.command.equipCost.armor.gold} gold, ${RULES.command.equipCost.armor.ore ?? 0} ore and ${RULES.command.equipCost.armor.leather ?? 0} leather per troop.`,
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
    const miss = missingFor(ctx.state, ctx.nationId, equipCost(army, type, item, ctx.rules), army.hex, ctx.rules, !ctx.turn);
    return miss.length ? [`not enough: ${miss.join(', ')}`] : [];
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const type = str(order.params.troopType) as TroopType;
    const item = str(order.params.item) as 'weapons' | 'armor';
    const cost = equipCost(army, type, item, ctx.rules);
    pay(ctx.state, ctx.nationId, cost, army.hex, ctx.rules);
    const st = army.troops[type]!;
    st[item] = Math.min(ctx.rules.command.equipMax, st[item] + ctx.rules.command.equipGain);
    return { success: true, text: `${type} of ${army.name} improve ${item} to ${st[item]} for ${costText(cost)}.`, armyId: army.id, data: { gold: cost.gold } };
  },
};

const SHIP_KINDS = ['warships', 'transports'] as const;

/** Ship cost for a nation (shipTimber ability scales the timber). */
export function shipCost(state: GameState, nationId: NationId, rules: RulesConfig, kind: 'warships' | 'transports', count: number): Cost {
  const cost = scaleCost(rules.command.shipCost[kind], count);
  const pct = costPercent(state, nationId, 'shipTimber');
  if (pct !== 100 && cost.timber) cost.timber = Math.ceil((cost.timber * pct) / 100);
  return cost;
}

const buildShips: OrderDefinition = {
  code: 'build_ships',
  phase: 'recruitment',
  name: 'Build Ships',
  description: `Automatic. Build warships or transports for the army at one of our population centres with docks. A warship costs ${RULES.command.shipCost.warships.gold} gold and ${RULES.command.shipCost.warships.timber ?? 0} timber. A transport costs ${RULES.command.shipCost.transports.gold} gold and ${RULES.command.shipCost.transports.timber ?? 0} timber. Docks cap the ships built each turn: a port ${RULES.command.maxShipsByDocks.port}, a harbour ${RULES.command.maxShipsByDocks.harbor}.`,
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
    const miss = missingFor(ctx.state, ctx.nationId, shipCost(ctx.state, ctx.nationId, ctx.rules, kind, count), pc.hex, ctx.rules, !ctx.turn);
    if (miss.length) errors.push(`not enough: ${miss.join(', ')}`);
    return errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const pc = pcAt(ctx.state, army.hex)!;
    const kind = str(order.params.kind) as 'warships' | 'transports';
    const count = num(order.params.count);
    const cost = shipCost(ctx.state, ctx.nationId, ctx.rules, kind, count);
    pay(ctx.state, ctx.nationId, cost, army.hex, ctx.rules);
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
  description: 'Automatic. Move troops of one type from this army to another of our armies in the same hex.',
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
  description: 'Automatic. Send home some troops of one type; the rest of the army stays. An army left with no troops and no ships is dissolved.',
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
  description: `Automatic. Load food from the stores of our population centre here into the army. Each troop carries up to ${RULES.command.foodCarryPerTroop} food.`,
  params: [amountParam],
  validate(ctx, order) {
    const { army, errors } = needArmy(ctx, true);
    if (!army || errors.length) return errors;
    const amt = num(order.params.amount);
    const stock = availableStores(ctx.state, ctx.nationId, army.hex, 'food', ctx.rules);
    if (amt > stock) errors.push(`only ${stock} food in stores here`);
    const room = armyFoodCapacity(army, ctx.rules) - army.food;
    if (amt > room) errors.push(`${army.name} can carry only ${Math.max(0, room)} more food`);
    return errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const amt = num(order.params.amount);
    takeStores(ctx.state, ctx.nationId, army.hex, { food: amt }, ctx.rules);
    army.food += amt;
    return { success: true, text: `${army.name} loads ${amt} food (now carries ${army.food}).`, armyId: army.id, data: { amount: amt, carried: army.food } };
  },
};

const dropFood: OrderDefinition = {
  code: 'drop_food',
  phase: 'recruitment',
  name: 'Drop Food',
  description: 'Automatic. Unload the army\'s food into the stores of our population centre here.',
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
    addStores(ctx.state, pcAt(ctx.state, army.hex)!, { food: amt });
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
    noteDisbanded(ctx, a.commanderId);
    for (const c of armyCharacters(state, id)) delete c.armyId;
    const home = pcAt(state, a.hex);
    if (a.food > 0 && home?.nationId === a.nationId) addStores(state, home, { food: a.food });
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
  let rest = need;
  let fromStock = 0;
  if (pcAt(state, army.hex)?.nationId === army.nationId) {
    fromStock = Math.max(0, Math.min(rest, availableStores(state, army.nationId, army.hex, 'food', rules)));
    takeStores(state, army.nationId, army.hex, { food: fromStock }, rules);
    rest -= fromStock;
  }
  const fromCarried = Math.max(0, Math.min(rest, army.food));
  army.food -= fromCarried;
  rest -= fromCarried;
  return { need, fromStock, fromCarried, shortfall: rest };
}

import { armyUpkeepFactor, darkBenefits, troopUnitCost } from '../balance';
export function runArmySupply(ctx: TurnContext): void {
  const { state, rules } = ctx;
  const e = rules.economy;
  const totals: Record<NationId, { need: number; stock: number; carried: number }> = {};
  for (const id of Object.keys(state.armies).sort()) {
    const a = state.armies[id]!;
    if (state.nations[a.nationId]?.eliminated) continue;
    const balanced = darkBenefits(state,a.nationId);
    const r = supplyArmy(state, a, rules);
    const t = (totals[a.nationId] ??= { need: 0, stock: 0, carried: 0 });
    t.need += r.need;
    t.stock += r.fromStock;
    t.carried += r.fromCarried;
    if (r.shortfall > 0) {
      const lost = desert(a, balanced ? (e.starvationDesertionPercent * e.balancedDarkStarvationFactorPercent) / 100 : e.starvationDesertionPercent);
      const hardy = hasAbility(state, a.nationId, 'foodlessHardy');
      if (!balanced && !hardy) a.morale = Math.max(0, a.morale - e.starvationMoraleLoss);
      ctx.report(a.nationId, {
        category: 'economy',
        text: `${a.name} is starving at ${hexLabel(a.hex)} (short ${r.shortfall} food): ${lost} troops deserted, ${balanced || hardy ? "morale held" : "morale -" + e.starvationMoraleLoss}.`,
        hexes: [a.hex],
        armyId: a.id,
        data: { starving: true, shortfall: r.shortfall, deserted: lost },
      });
    } else {
      const cap = balanced ? 100 : rules.command.fedMoraleCap;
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
  orders: [createArmy, transferCommand, recruit, trainTroops, equipTroops, buildShips, transferTroops, disbandTroops, disbandArmy, pickUpFood, dropFood],
  phaseHandlers: [
    { id: 'command.cleanup', phase: 'recruitment', stage: 'after', priority: 0, run: dissolveEmptyArmies },
    { id: 'command.supply', phase: 'economy', stage: 'after', priority: 10, run: runArmySupply },
  ],
};
