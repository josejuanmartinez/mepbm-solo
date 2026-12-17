/**
 * Emissary orders (phase 2 "emissary"). Numbers: rules.emissary (DATA_SCHEMA.md).
 *
 * Odds: chance = base + effective emissary rank * rankFactor (+ bonus) - difficulty,
 * clamped to [minChance, maxChance] (see ../odds.ts).
 *
 *   influence_pc {pcId}            at the PC. Own: +ownBonus, loyalty rises. Foreign/independent:
 *                                  difficulty loyalty*loyaltyFactor + size + fortification, loyalty falls.
 *                                  Change = gainBase + rank * gainPerRank.
 *   take_pc {pcId}                 at a foreign/independent PC with loyalty <= take.maxLoyalty (no capital
 *                                  unless allowCapital; the owner's armies there block if garrisonBlocks).
 *   create_camp {}                 found a camp on an empty land hex (cost camp.cost, charged on success).
 *   improve_pc {pcId}              own PC grows one size (cost improve.cost[size], paid on success).
 *   fortify_pc {pcId}              own PC fortification +1 up to fortify.maxBySize (cost fortify.cost[level]).
 *   dismantle_fortification {pcId} own PC fortification -1.
 *   recruit_character {characterId} a foreign character in the same hex changes sides (hard; protection
 *                                  reduces the chance; the character limit applies).
 *   diplomacy {nationId}           at a PC of an uncommitted neutral nation: pushes its commitment toward
 *                                  the emissary's side (gainBase + rank * gainPerRank). The commitment itself
 *                                  is checked in phase "ranks" (orders/ranks.ts).
 * Owners/victims are told about failed attempts with rules.emissary.detectPercent chance.
 */
import { detachCharacter } from '../combat';
import { effectiveRank, protectionOf } from '../effects';
import { distanceIds, hexLabel } from '../hex';
import { actionChance, applyProtection, nationSide } from '../odds';
import { characterLimitForTurn, RULES } from '../rules';
import { armyTroopCount, nationName, pcAt } from '../state';
import {
  FORTIFICATIONS,
  PC_SIZES,
  RANK_KINDS,
  type ActionOdds,
  type Character,
  type PopulationCenter,
} from '../types';
import { countedCharacters } from './admin';
import type { EngineModule, OrderDefinition, OrderExecContext, OrderResult, OrderValidationContext } from './registry';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const E = RULES.emissary;
const rank = (min: number) => ({ kind: 'emissary' as const, min });

function chance(ctx: OrderExecContext, odds: ActionOdds, difficulty: number, bonus = 0): number {
  const r = ctx.rules.emissary;
  return actionChance(odds.base, effectiveRank(ctx.state, ctx.character, 'emissary'), r.rankFactor, difficulty, r.minChance, r.maxChance, bonus);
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

const influencePc: OrderDefinition = {
  code: 'influence_pc',
  phase: 'emissary',
  name: 'Influence Population Center',
  description: 'At a population center: raise the loyalty of an own PC, or lower the loyalty of a foreign/independent one (harder against loyal, large, fortified PCs).',
  requiredRank: rank(E.influence.minRank),
  params: [pcParam()],
  validate(ctx, order) {
    return atPc(ctx, str(order.params.pcId)).errors;
  },
  execute(ctx, order): OrderResult {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    const e = ctx.rules.emissary;
    const own = pc.nationId === ctx.nationId;
    const p = own ? chance(ctx, e.influence, 0, e.influence.ownBonus) : chance(ctx, e.influence, pc.loyalty * e.influence.loyaltyFactor + pcDifficulty(ctx, pc));
    const amount = Math.round(e.influence.gainBase + effectiveRank(ctx.state, ctx.character, 'emissary') * e.influence.gainPerRank);
    const before = pc.loyalty;
    if (!ctx.rng.chance(p)) {
      if (!own) maybeDetect(ctx, pc.nationId, `An emissary of ${nationName(ctx.state, ctx.nationId)} was seen stirring unrest in ${pc.name} (${hexLabel(pc.hex)}).`, pc.hex);
      return { success: false, text: `failed to sway the people of ${pc.name} (chance ${p}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: p } };
    }
    pc.loyalty = own ? Math.min(e.influence.maxLoyalty, pc.loyalty + amount) : Math.max(0, pc.loyalty - amount);
    if (!own && pc.nationId) {
      ctx.report(pc.nationId, { category: 'diplomacy', text: `Unrest in ${pc.name} (${hexLabel(pc.hex)}): loyalty fell from ${before} to ${pc.loyalty}.`, hexes: [pc.hex], pcId: pc.id });
    }
    return { success: true, text: `loyalty of ${pc.name} ${before} -> ${pc.loyalty} (chance ${p}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: p, from: before, to: pc.loyalty } };
  },
};

function garrisoned(ctx: OrderValidationContext | OrderExecContext, pc: PopulationCenter): boolean {
  return pc.nationId !== null && Object.values(ctx.state.armies).some((a) => a.hex === pc.hex && a.nationId === pc.nationId && armyTroopCount(a) > 0);
}

const takePc: OrderDefinition = {
  code: 'take_pc',
  phase: 'emissary',
  name: 'Induce Population Center to Join',
  description: 'At a foreign or independent population center with low loyalty: try to make it join our nation.',
  requiredRank: rank(E.take.minRank),
  params: [pcParam()],
  validate(ctx, order) {
    const { pc, errors } = atPc(ctx, str(order.params.pcId));
    if (!pc) return errors;
    const t = ctx.rules.emissary.take;
    if (pc.nationId === ctx.nationId) errors.push(`${pc.name} is already ours`);
    if (pc.loyalty > t.maxLoyalty) errors.push(`${pc.name} is too loyal (${pc.loyalty}, must be ${t.maxLoyalty} or less)`);
    if (pc.capital && !t.allowCapital) errors.push(`${pc.name} is a capital`);
    if (t.garrisonBlocks && garrisoned(ctx, pc)) errors.push(`${pc.name} is garrisoned by its owner`);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    const t = ctx.rules.emissary.take;
    const p = chance(ctx, t, pc.loyalty * t.loyaltyFactor + pcDifficulty(ctx, pc));
    const prev = pc.nationId;
    if (!ctx.rng.chance(p)) {
      maybeDetect(ctx, prev, `An emissary of ${nationName(ctx.state, ctx.nationId)} tried to win ${pc.name} (${hexLabel(pc.hex)}) over.`, pc.hex);
      return { success: false, text: `${pc.name} refused to join us (chance ${p}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: p } };
    }
    pc.nationId = ctx.nationId;
    pc.loyalty = t.newLoyalty;
    pc.hidden = false;
    pc.capital = false;
    if (prev) ctx.report(prev, { category: 'diplomacy', text: `${pc.name} (${hexLabel(pc.hex)}) has gone over to ${nationName(ctx.state, ctx.nationId)}.`, hexes: [pc.hex], pcId: pc.id, data: { pcLost: true } });
    return { success: true, text: `${pc.name} joins our nation (chance ${p}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: p, previousOwner: prev } };
  },
};

const createCamp: OrderDefinition = {
  code: 'create_camp',
  phase: 'emissary',
  name: 'Create Camp',
  description: 'Found a new camp (smallest population center) in the current hex. Needs suitable land and no population center nearby.',
  requiredRank: rank(E.camp.minRank),
  cost: (rules) => rules.emissary.camp.cost,
  params: [],
  validate({ state, rules, character }) {
    const c = rules.emissary.camp;
    const hex = state.hexes[character.hex];
    if (!hex) return ['invalid hex'];
    const errors: string[] = [];
    if (!c.terrains.includes(hex.terrain)) errors.push(`a camp cannot be built on ${hex.terrain}`);
    if (hex.pcId) errors.push(`there is already a population center at ${hexLabel(hex.id)}`);
    else if (Object.values(state.pcs).some((p) => distanceIds(p.hex, hex.id) <= c.minPcDistance)) errors.push(`another population center is within ${c.minPcDistance} hex(es)`);
    return errors;
  },
  execute(ctx): OrderResult {
    const c = ctx.rules.emissary.camp;
    const hex = ctx.state.hexes[ctx.character.hex]!;
    const p = chance(ctx, c, 0);
    if (!ctx.rng.chance(p)) return { success: false, text: `failed to found a camp at ${hexLabel(hex.id)} (chance ${p}%).`, data: { chance: p } };
    const label = hexLabel(hex.id);
    let id = `pc${label}`;
    for (let i = 2; ctx.state.pcs[id]; i++) id = `pc${label}-${i}`;
    const pc: PopulationCenter = {
      id, name: `Camp ${label}`, hex: hex.id, nationId: ctx.nationId, size: 'camp', fortification: 'none',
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
  description: 'Grow an own population center by one size (camp > village > town > major town > city). Costs gold on success.',
  requiredRank: rank(E.improve.minRank),
  params: [pcParam('own')],
  validate(ctx, order) {
    const im = ctx.rules.emissary.improve;
    const { pc, errors } = ownPcCheck(ctx, str(order.params.pcId), im.minLoyalty);
    if (!pc) return errors;
    const idx = PC_SIZES.indexOf(pc.size);
    if (idx >= PC_SIZES.length - 1) errors.push(`${pc.name} cannot grow any larger`);
    const cost = im.cost[pc.size];
    if (ctx.state.nations[ctx.nationId]!.gold < cost) errors.push(`costs ${cost} gold`);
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

const fortifyPc: OrderDefinition = {
  code: 'fortify_pc',
  phase: 'emissary',
  name: 'Upgrade Fortification',
  description: 'Raise the fortification of an own population center by one level (limit depends on its size). Costs gold on success.',
  requiredRank: rank(E.fortify.minRank),
  params: [pcParam('own')],
  validate(ctx, order) {
    const f = ctx.rules.emissary.fortify;
    const { pc, errors } = ownPcCheck(ctx, str(order.params.pcId), f.minLoyalty);
    if (!pc) return errors;
    const next = FORTIFICATIONS[FORTIFICATIONS.indexOf(pc.fortification) + 1];
    if (!next || FORTIFICATIONS.indexOf(next) > FORTIFICATIONS.indexOf(f.maxBySize[pc.size])) errors.push(`a ${pc.size} cannot be fortified beyond ${pc.fortification}`);
    else if (ctx.state.nations[ctx.nationId]!.gold < f.cost[next]) errors.push(`costs ${f.cost[next]} gold`);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    const f = ctx.rules.emissary.fortify;
    const next = FORTIFICATIONS[FORTIFICATIONS.indexOf(pc.fortification) + 1]!;
    const p = chance(ctx, f, ctx.rules.emissary.fortificationDifficulty[next]);
    if (!ctx.rng.chance(p)) return { success: false, text: `building at ${pc.name} made no progress (chance ${p}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: p } };
    const from = pc.fortification;
    ctx.state.nations[ctx.nationId]!.gold -= f.cost[next];
    pc.fortification = next;
    return { success: true, text: `${pc.name} fortification ${from} -> ${next} (${f.cost[next]} gold, chance ${p}%).`, pcId: pc.id, hexes: [pc.hex], charge: false, data: { chance: p, from, to: next } };
  },
};

const dismantleFortification: OrderDefinition = {
  code: 'dismantle_fortification',
  phase: 'emissary',
  name: 'Downgrade Fortification',
  description: 'Lower the fortification of an own population center by one level (saves upkeep).',
  requiredRank: rank(E.dismantle.minRank),
  params: [pcParam('own')],
  validate(ctx, order) {
    const { pc, errors } = atPc(ctx, str(order.params.pcId));
    if (pc && pc.fortification === 'none') errors.push(`${pc.name} has no fortification`);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    const p = chance(ctx, ctx.rules.emissary.dismantle, 0);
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
  description: 'Try to turn a foreign character in the same hex to our side. Very hard against experienced or protected characters.',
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

const diplomacy: OrderDefinition = {
  code: 'diplomacy',
  phase: 'emissary',
  name: 'Diplomacy',
  description: 'At a population center of an uncommitted neutral nation: court it for our side. Enough pressure makes it commit to the free or dark alliance.',
  requiredRank: rank(E.diplomacy.minRank),
  params: [{ name: 'nationId', type: 'nationId', owner: 'other', label: 'Neutral nation' }],
  validate(ctx, order) {
    const n = ctx.state.nations[str(order.params.nationId)];
    if (!n) return [];
    const errors: string[] = [];
    if (n.alliance !== 'neutral' || n.committedAlliance) errors.push(`${n.name} is not an uncommitted neutral`);
    if (!nationSide(ctx.state, ctx.nationId)) errors.push('an uncommitted nation cannot court others');
    if (pcAt(ctx.state, ctx.character.hex)?.nationId !== n.id) errors.push(`${ctx.character.name} must be at a population center of ${n.name}`);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const n = ctx.state.nations[str(order.params.nationId)]!;
    const d = ctx.rules.emissary.diplomacy;
    const side = nationSide(ctx.state, ctx.nationId)!;
    const p = chance(ctx, d, 0);
    if (!ctx.rng.chance(p)) return { success: false, text: `the court of ${n.name} was unmoved (chance ${p}%).`, data: { chance: p } };
    const gain = Math.round(d.gainBase + effectiveRank(ctx.state, ctx.character, 'emissary') * d.gainPerRank);
    const c = (n.commitment ??= {});
    c[side] = (c[side] ?? 0) + gain;
    ctx.report(n.id, { category: 'diplomacy', text: `Envoys of ${nationName(ctx.state, ctx.nationId)} urged us to join the ${side} alliance (+${gain}, now ${c[side]}).`, data: { side, gain } });
    return { success: true, text: `${n.name} leans toward the ${side} alliance (+${gain}, now ${c[side]} of ${d.commitThreshold}; chance ${p}%).`, data: { chance: p, side, gain, total: c[side]! } };
  },
};

export const emissaryModule: EngineModule = {
  id: 'emissary',
  orders: [influencePc, takePc, createCamp, improvePc, fortifyPc, dismantleFortification, recruitCharacter, diplomacy],
};
