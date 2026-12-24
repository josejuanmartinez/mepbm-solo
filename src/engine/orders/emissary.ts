/**
 * Emissary orders (phase 2 "emissary"). Numbers: rules.emissary (DATA_SCHEMA.md).
 *
 * Odds: chance = base + effective emissary rank * rankFactor (+ bonus) - difficulty,
 * clamped to [minChance, maxChance] (see ../odds.ts).
 *
 *   influence_pc {pcId}            520 own PC (automatic): loyalty +ownLoyalty, emissary rank +ownXp.
 *                                  525 other's PC (average): difficulty loyalty*loyaltyFactor + size + fort
 *                                  - owner's relation toward us * relationFactor; fails while armies whose
 *                                  nation dislikes/hates us are present. Success: loyalty -otherLoyalty,
 *                                  emissary rank +otherXp; at loyalty <= takeoverLoyalty the PC may change
 *                                  hands (takeoverPercent; never a capital).
 *   create_camp {name}             found a camp on an empty land hex (cost camp.cost, charged on success);
 *                                  at most camp.maxNew per nation, plus one per settlement lost (founding.ts).
 *   improve_pc {pcId}              own PC grows one size (cost improve.cost[size], paid on success).
 *   fortify_pc {pcId}              own PC fortification +1 up to fortify.maxBySize (cost fortify.cost[level]).
 *   dismantle_fortification {pcId} own PC fortification -1.
 *   recruit_character {characterId} a foreign character in the same hex changes sides (hard; protection
 *                                  reduces the chance; the character limit applies).
 * Owners/victims are told about failed attempts with rules.emissary.detectPercent chance.
 */
import { fortResources } from '../balance';
import { goldShort } from '../economy';
import { missingStores, takeStores } from '../stores';
import { detachCharacter } from '../combat';
import { relationToward } from '../movement';
import { costPercent } from '../abilities';
import { effectiveRank, protectionOf } from '../effects';
import { campNames, campNameTaken, foundingRoom } from '../founding';
import { distanceIds, hexLabel } from '../hex';
import { actionChance, applyProtection } from '../odds';
import { characterLimitForTurn, RULES } from '../rules';
import { changePcOwner, armyTroopCount, nationName } from '../state';
import {
  FORTIFICATIONS,
  PC_SIZES,
  RANK_KINDS,
  type ActionOdds,
  type Character,
  type GameState,
  type NationId,
  type PopulationCenter,
  resourceName,
} from '../types';
import { countedCharacters } from './admin';
import type { EngineModule, OrderDefinition, OrderExecContext, OrderResult, OrderValidationContext } from './registry';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const E = RULES.emissary;
const rank = (min: number) => ({ kind: 'emissary' as const, min });

function chance(ctx: OrderExecContext, odds: ActionOdds, difficulty: number, bonus = 0, skill: 'emissary' | 'command' = 'emissary'): number {
  const r = ctx.rules.emissary;
  return actionChance(odds.base, effectiveRank(ctx.state, ctx.character, skill), r.rankFactor, difficulty, r.minChance, r.maxChance, bonus);
}

/** The PC param must exist, be known to us and be where the emissary stands. */
function atPc(ctx: OrderValidationContext, pcId: string): { pc?: PopulationCenter; errors: string[] } {
  const pc = ctx.state.pcs[pcId];
  if (!pc) return { errors: [] };
  if (pc.hidden && pc.nationId !== ctx.nationId) return { errors: [`${pcId} is unknown`] };
  if (ctx.character.hex !== pc.hex) return { pc, errors: [`${ctx.character.name} must be at ${pc.name} (${hexLabel(pc.hex)})`] };
  return { pc, errors: [] };
}

function pcDifficulty(ctx: OrderExecContext | OrderValidationContext, pc: PopulationCenter): number {
  const e = ctx.rules.emissary;
  return e.sizeDifficulty[pc.size] + e.fortificationDifficulty[pc.fortification];
}

/** Tell a nation about a failed attempt, with detectPercent chance. */
function maybeDetect(ctx: OrderExecContext, victim: string | null, text: string, hex: string): boolean {
  if (!victim || victim === ctx.nationId) return false;
  if (!ctx.rng.chance(ctx.rules.emissary.detectPercent)) return false;
  ctx.report(victim, { category: 'diplomacy', text, hexes: [hex], data: { detected: true, by: ctx.nationId } });
  return true;
}

const pcParam = (owner?: 'own') => ({ name: 'pcId', type: 'pcId' as const, label: 'Population center', ...(owner ? { owner } : {}) });

const span = (ctx: OrderExecContext, r: readonly [number, number]): number => ctx.rng.int(r[0], r[1]);

function gainEmissaryRank(ctx: OrderExecContext, r: readonly [number, number]): number {
  const c = ctx.character;
  const before = c.ranks.emissary;
  c.ranks.emissary = Math.min(ctx.rules.characters.maxRank, before + span(ctx, r));
  return c.ranks.emissary - before;
}

/** Armies (or navies) here whose nation dislikes or hates `nationId` (they stop 525). */
function hostileArmiesHere(ctx: OrderExecContext, hex: string): boolean {
  return Object.values(ctx.state.armies).some((a) => a.hex === hex && a.nationId !== ctx.nationId &&
    (armyTroopCount(a) > 0 || !!a.navy) && relationToward(ctx.state, a.nationId, ctx.nationId) <= -1);
}

const influencePc: OrderDefinition = {
  code: 'influence_pc',
  phase: 'emissary',
  name: 'Influence Population Center',
  // Superseded by Influence Up / Influence Down (same effects); kept so old saves still run.
  hidden: true,
  description: 'Raise loyalty at our population centre, or lower it at another nation\'s. At our PC (automatic): loyalty +1-10 and emissary rank +1-5. At another PC (average): loyalty 5-15 lower and emissary rank +1-10 on success. At loyalty 15 or less that PC may come over to us. Fails while armies of a nation that dislikes or hates us are here.',
  requiredRank: rank(E.influence.minRank),
  params: [pcParam()],
  validate(ctx, order) {
    return atPc(ctx, str(order.params.pcId)).errors;
  },
  execute(ctx, order): OrderResult {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    const e = ctx.rules.emissary.influence;
    const before = pc.loyalty;
    if (pc.nationId === ctx.nationId) {
      pc.loyalty = Math.min(e.maxLoyalty, pc.loyalty + span(ctx, e.ownLoyalty));
      const xp = gainEmissaryRank(ctx, e.ownXp);
      return { success: true, text: `loyalty of ${pc.name} ${before} -> ${pc.loyalty}; emissary rank +${xp}.`, pcId: pc.id, hexes: [pc.hex], data: { from: before, to: pc.loyalty, emissaryXp: xp } };
    }
    if (hostileArmiesHere(ctx, pc.hex)) return { success: false, text: `hostile armies at ${pc.name} prevent any approach to its people.`, pcId: pc.id, hexes: [pc.hex] };
    // A fallen nation's PC at loyalty 0 belongs to whoever courts it, allies included, capital too.
    if (pc.nationId && ctx.state.nations[pc.nationId]?.collapsedTurn !== undefined && pc.loyalty <= 0) {
      const prev = pc.nationId;
      pc.capital = false;
      changePcOwner(ctx.state, pc, ctx.nationId);
      pc.hidden = false;
      const xp = gainEmissaryRank(ctx, e.otherXp);
      ctx.report(prev, { category: 'diplomacy', text: `${pc.name} (${hexLabel(pc.hex)}) has gone over to ${nationName(ctx.state, ctx.nationId)}.`, hexes: [pc.hex], pcId: pc.id, data: { pcLost: true } });
      return { success: true, text: `${pc.name} has no master left to obey and comes over to us. Emissary rank +${xp}.`, pcId: pc.id, hexes: [pc.hex], data: { previousOwner: prev, emissaryXp: xp, takeover: true } };
    }
    const relation = pc.nationId ? relationToward(ctx.state, pc.nationId, ctx.nationId) : 0;
    const p = chance(ctx, e, pc.loyalty * e.loyaltyFactor + pcDifficulty(ctx, pc) - relation * e.relationFactor);
    if (!ctx.rng.chance(p)) {
      maybeDetect(ctx, pc.nationId, `An emissary of ${nationName(ctx.state, ctx.nationId)} was seen stirring unrest in ${pc.name} (${hexLabel(pc.hex)}).`, pc.hex);
      return { success: false, text: `failed to sway the people of ${pc.name} (chance ${p}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: p } };
    }
    pc.loyalty = Math.max(0, pc.loyalty - span(ctx, e.otherLoyalty));
    const xp = gainEmissaryRank(ctx, e.otherXp);
    const prev = pc.nationId;
    if (prev) ctx.report(prev, { category: 'diplomacy', text: `Unrest in ${pc.name} (${hexLabel(pc.hex)}): loyalty fell from ${before} to ${pc.loyalty}.`, hexes: [pc.hex], pcId: pc.id });
    if (pc.loyalty <= e.takeoverLoyalty && !pc.capital && ctx.rng.chance(e.takeoverPercent)) {
      changePcOwner(ctx.state, pc, ctx.nationId);
      pc.hidden = false;
      if (prev) ctx.report(prev, { category: 'diplomacy', text: `${pc.name} (${hexLabel(pc.hex)}) has gone over to ${nationName(ctx.state, ctx.nationId)}.`, hexes: [pc.hex], pcId: pc.id, data: { pcLost: true } });
      return { success: true, text: `loyalty of ${pc.name} ${before} -> ${pc.loyalty}; the population centre comes over to us! Emissary rank +${xp} (chance ${p}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: p, from: before, to: pc.loyalty, previousOwner: prev, emissaryXp: xp, takeover: true } };
    }
    return { success: true, text: `loyalty of ${pc.name} ${before} -> ${pc.loyalty}; emissary rank +${xp} (chance ${p}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: p, from: before, to: pc.loyalty, emissaryXp: xp } };
  },
};

/**
 * 520 / 525 as separate orders. Influence Up may target a PC that is not ours yet when the order
 * is given (it may fall to us before the emissary phase); it only works if the PC is ours by then.
 * Influence Down is for other nations' and free PCs; it does nothing once the PC is ours.
 */
const influenceUp: OrderDefinition = {
  ...influencePc,
  code: 'influence_up',
  hidden: false,
  name: 'Influence Up',
  description: 'Automatic. Raise loyalty at our population centre here: loyalty +1-10 and emissary rank +1-5. You may order it at a PC that is not yet ours if you expect to take it earlier this turn. It fails if the PC is not ours when the emissary acts.',
  execute(ctx, order): OrderResult {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    if (pc.nationId !== ctx.nationId) return { success: false, text: `${pc.name} is not ours, so its loyalty cannot be raised.`, pcId: pc.id, hexes: [pc.hex] };
    return influencePc.execute(ctx, order);
  },
};

const influenceDown: OrderDefinition = {
  ...influencePc,
  code: 'influence_down',
  hidden: false,
  name: 'Influence Down',
  description: 'Average. Lower loyalty at another nation\'s or a free population centre here: loyalty 5-15 lower and emissary rank +1-10 on success. At loyalty 15 or less the PC may come over to us. Fails while armies of a nation that dislikes or hates us are here.',
  validate(ctx, order) {
    const r = atPc(ctx, str(order.params.pcId));
    if (r.pc && r.pc.nationId === ctx.nationId) r.errors.push(`${r.pc.name} is already ours: use Influence Up`);
    return r.errors;
  },
  execute(ctx, order): OrderResult {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    if (pc.nationId === ctx.nationId) return { success: false, text: `${pc.name} is already ours; there is nobody to turn against its master.`, pcId: pc.id, hexes: [pc.hex] };
    return influencePc.execute(ctx, order);
  },
};

const createCamp: OrderDefinition = {
  code: 'create_camp',
  phase: 'emissary',
  name: 'Create Camp',
  description: 'Easy. Found a camp on unoccupied land here. An army hostile to your nation blocks it. ' +
    `Each nation may found ${E.camp.maxNew} new settlements, plus one for each of its own it has lost.`,
  requiredRank: rank(E.camp.minRank),
  cost: (rules) => rules.emissary.camp.cost,
  params: [{ name: 'name', type: 'string', label: 'Camp name (up to 17 letters)' }],
  validate({ state, rules, character, nationId, turn }, order) {
    const c = rules.emissary.camp;
    const hex = state.hexes[character.hex];
    if (!hex) return ['invalid hex'];
    const errors: string[] = [];
    if (!/^\p{Lu}\p{L}{0,16}$/u.test(str(order.params.name))) errors.push('Use up to 17 letters beginning with a capital.');
    // While the turn resolves, a name taken by another camp this same turn is replaced instead (execute).
    else if (!turn && campNameTaken(state, str(order.params.name))) errors.push(`A settlement named ${str(order.params.name)} already exists.`);
    const room = foundingRoom(state, nationId, rules);
    if (!room.left) errors.push(`Our nation has founded all the new settlements it may (${room.limit}).`);
    if (Object.values(state.armies).some(a => a.hex === hex.id && (state.nations[a.nationId]?.relations[nationId] ?? 0) < 0)) {
      errors.push('A hostile army prevents founding a camp here.');
    }
    if (!c.terrains.includes(hex.terrain)) errors.push(`a camp cannot be built on ${hex.terrain}`);
    if (hex.pcId) errors.push(`there is already a population center at ${hexLabel(hex.id)}`);
    else if (Object.values(state.pcs).some((p) => distanceIds(p.hex, hex.id) <= c.minPcDistance)) errors.push(`another population center is within ${c.minPcDistance} hex(es)`);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const c = ctx.rules.emissary.camp;
    const hex = ctx.state.hexes[ctx.character.hex]!;
    const p = chance(ctx, c, 0);
    if (!ctx.rng.chance(p)) return { success: false, text: `failed to found a camp at ${hexLabel(hex.id)} (chance ${p}%).`, data: { chance: p } };
    const label = hexLabel(hex.id);
    let id = `pc${label}`;
    for (let i = 2; ctx.state.pcs[id]; i++) id = `pc${label}-${i}`;
    const wanted = str(order.params.name);
    const pc: PopulationCenter = {
      id, name: campNameTaken(ctx.state, wanted) ? campNames(ctx.state, ctx.nationId)[0]! : wanted, foundedBy: ctx.nationId, hex: hex.id, nationId: ctx.nationId, size: 'camp', fortification: 'none',
      loyalty: c.loyalty, docks: 'none', hidden: false, capital: false,
    };
    ctx.state.pcs[id] = pc;
    hex.pcId = id;
    return { success: true, text: `founded ${pc.name} at ${label} (chance ${p}%).`, pcId: id, hexes: [hex.id], data: { chance: p, newPcId: id } };
  },
};

function ownPcCheck(ctx: OrderValidationContext, pcId: string, minLoyalty: number): { pc?: PopulationCenter; errors: string[] } {
  const r = atPc(ctx, pcId);
  if (r.pc && r.pc.loyalty < minLoyalty) r.errors.push(`${r.pc.name} loyalty ${r.pc.loyalty} is below ${minLoyalty}`);
  return r;
}

const improvePc: OrderDefinition = {
  code: 'improve_pc',
  phase: 'emissary',
  name: 'Improve Population Center',
  description: 'Average. Grow our population centre here by one size: camp, village, town, major town, city. Costs gold on success.',
  requiredRank: rank(E.improve.minRank),
  params: [pcParam('own')],
  validate(ctx, order) {
    const im = ctx.rules.emissary.improve;
    const { pc, errors } = ownPcCheck(ctx, str(order.params.pcId), im.minLoyalty);
    if (!pc) return errors;
    const idx = PC_SIZES.indexOf(pc.size);
    if (idx >= PC_SIZES.length - 1) errors.push(`${pc.name} cannot grow any larger`);
    const cost = im.cost[pc.size];
    const poor = goldShort(ctx.state, ctx.nationId, cost, ctx.rules, ctx.turn?.phase);
    if (poor) errors.push(poor);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    const im = ctx.rules.emissary.improve;
    const p = chance(ctx, im, ctx.rules.emissary.sizeDifficulty[pc.size]);
    if (!ctx.rng.chance(p)) return { success: false, text: `work on ${pc.name} made no progress (chance ${p}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: p } };
    const cost = im.cost[pc.size];
    const from = pc.size;
    ctx.state.nations[ctx.nationId]!.gold -= cost;
    pc.size = PC_SIZES[PC_SIZES.indexOf(pc.size) + 1]!;
    return { success: true, text: `${pc.name} grows from ${from} to ${pc.size} (${cost} gold, chance ${p}%).`, pcId: pc.id, hexes: [pc.hex], charge: false, data: { chance: p, from, to: pc.size, cost } };
  },
};

/** Fortification price after the fortTimber ability. */
function fortCost(state: GameState, nationId: NationId, base: number): number {
  return Math.ceil((base * costPercent(state, nationId, 'fortTimber')) / 100);
}

const fortifyPc: OrderDefinition = {
  code: 'fortify_pc',
  phase: 'emissary',
  name: 'Upgrade Fortification',
  description: 'Average. A commander raises our population centre\'s fortification by one level. Its size sets the highest level. Costs gold on success. Under the simplified army economy it also costs timber and ore, and forts have no upkeep.',
  requiredRank: { kind: 'command', min: E.fortify.minRank },
  params: [pcParam('own')],
  validate(ctx, order) {
    const f = ctx.rules.emissary.fortify;
    const { pc, errors } = ownPcCheck(ctx, str(order.params.pcId), f.minLoyalty);
    if (!pc) return errors;
    const next = FORTIFICATIONS[FORTIFICATIONS.indexOf(pc.fortification) + 1];
    if (!next || FORTIFICATIONS.indexOf(next) > FORTIFICATIONS.indexOf(f.maxBySize[pc.size])) errors.push(`a ${pc.size} cannot be fortified beyond ${pc.fortification}`);
    else {
      const poor = goldShort(ctx.state, ctx.nationId, fortCost(ctx.state, ctx.nationId, f.cost[next]), ctx.rules, ctx.turn?.phase);
      if (poor) errors.push(poor);
      const short = missingStores(ctx.state, ctx.nationId, pc.hex, fortResources(ctx.state, ctx.rules, next), ctx.rules);
      if (short.length) errors.push(`not enough: ${short.join(', ')}`);
    }
    return errors;
  },
  execute(ctx, order): OrderResult {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    const f = ctx.rules.emissary.fortify;
    const next = FORTIFICATIONS[FORTIFICATIONS.indexOf(pc.fortification) + 1]!;
    const p = chance(ctx, f, ctx.rules.emissary.fortificationDifficulty[next], 0, 'command');
    if (!ctx.rng.chance(p)) return { success: false, text: `building at ${pc.name} made no progress (chance ${p}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: p } };
    const from = pc.fortification;
    const gold = fortCost(ctx.state, ctx.nationId, f.cost[next]);
    const res = fortResources(ctx.state, ctx.rules, next);
    const short = takeStores(ctx.state, ctx.nationId, pc.hex, res, ctx.rules);
    if (Object.keys(short).length) return { success: false, text: `building at ${pc.name} stopped: the stores ran short.`, pcId: pc.id, hexes: [pc.hex] };
    ctx.state.nations[ctx.nationId]!.gold -= gold;
    pc.fortification = next;
    const paid = Object.entries(res).filter(([, v]) => v).map(([k, v]) => `${v} ${resourceName(k)}`);
    return { success: true, text: `${pc.name} fortification ${from} -> ${next} (${[`${gold} gold`, ...paid].join(', ')}, chance ${p}%).`, pcId: pc.id, hexes: [pc.hex], charge: false, data: { chance: p, from, to: next } };
  },
};

const dismantleFortification: OrderDefinition = {
  code: 'dismantle_fortification',
  phase: 'emissary',
  name: 'Downgrade Fortification',
  description: 'Lower our population centre\'s fortification by one level. Saves its upkeep.',
  requiredRank: { kind: 'command', min: E.dismantle.minRank },
  params: [pcParam('own')],
  validate(ctx, order) {
    const { pc, errors } = atPc(ctx, str(order.params.pcId));
    if (pc && pc.fortification === 'none') errors.push(`${pc.name} has no fortification`);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    const p = chance(ctx, ctx.rules.emissary.dismantle, 0, 0, 'command');
    if (!ctx.rng.chance(p)) return { success: false, text: `failed to pull down the walls of ${pc.name} (chance ${p}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: p } };
    const from = pc.fortification;
    pc.fortification = FORTIFICATIONS[FORTIFICATIONS.indexOf(pc.fortification) - 1]!;
    return { success: true, text: `${pc.name} fortification ${from} -> ${pc.fortification}.`, pcId: pc.id, hexes: [pc.hex], data: { chance: p, from, to: pc.fortification } };
  },
};

const bestRank = (c: Character): number => Math.max(...RANK_KINDS.map((k) => c.ranks[k]));

const recruitCharacter: OrderDefinition = {
  code: 'recruit_character',
  phase: 'emissary',
  name: 'Recruit Character',
  description: 'Average. Try to turn a foreign character in the same hex to our side. Very hard against experienced or protected characters.',
  requiredRank: rank(E.recruit.minRank),
  params: [{ name: 'characterId', type: 'characterId', owner: 'other', label: 'Character' }],
  validate(ctx, order) {
    const t = ctx.state.characters[str(order.params.characterId)];
    if (!t) return [];
    const errors: string[] = [];
    if (t.status !== 'active') errors.push(`${t.name} cannot be approached`);
    else if (t.hex !== ctx.character.hex) errors.push(`${t.name} is not at ${hexLabel(ctx.character.hex)}`);
    const limit = characterLimitForTurn(ctx.rules, ctx.state.turn);
    if (countedCharacters(ctx.state, ctx.nationId) >= limit) errors.push(`character limit reached (${limit}, hostages included)`);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    const r = ctx.rules.emissary.recruit;
    const p = applyProtection(chance(ctx, r, bestRank(t) * r.targetRankFactor), protectionOf(ctx.state, t));
    const prev = t.nationId;
    if (!ctx.rng.chance(p)) {
      maybeDetect(ctx, prev, `An emissary of ${nationName(ctx.state, ctx.nationId)} tried to turn ${t.name} at ${hexLabel(t.hex)}.`, t.hex);
      return { success: false, text: `${t.name} refused our offer (chance ${p}%).`, hexes: [t.hex], data: { chance: p } };
    }
    detachCharacter(ctx.state, t, ctx.rules);
    t.nationId = ctx.nationId;
    ctx.report(prev, { category: 'diplomacy', text: `${t.name} has defected to ${nationName(ctx.state, ctx.nationId)} at ${hexLabel(t.hex)}.`, hexes: [t.hex], data: { defected: t.id } });
    return { success: true, text: `${t.name} (formerly of ${nationName(ctx.state, prev)}) joins us (chance ${p}%).`, hexes: [t.hex], data: { chance: p, recruitedCharacterId: t.id } };
  },
};

export const emissaryModule: EngineModule = {
  id: 'emissary',
  orders: [influencePc, influenceUp, influenceDown, createCamp, improvePc, fortifyPc, dismantleFortification, recruitCharacter],
};
