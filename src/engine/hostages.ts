/**
 * Hostages (rulebook: Characters, Hostage; orders 363, 625-660). Numbers: rules.hostages.
 *
 * A captive (status "captive", captorNationId) is either held by a character (heldById: the
 * hostage travels with them, at most hostages.maxPerCharacter each) or imprisoned in a
 * population centre (prisonPcId). Captives cannot be given orders and try to escape every
 * turn (agent rank and stealth against the holder's agent rank). A holder who dies or is
 * taken captive loses their hostages, who walk free.
 *
 *   transfer_hostages {characterId, hostageId, hostageId2?, hostageId3?}  363  hand hostages to a character here
 *   release_hostage {characterId}        625  agent: free a hostage we hold / imprisoned here
 *   interrogate_hostage {characterId}    635  agent, average: learn about the hostage
 *   take_custody {characterId}           640  agent: take a hostage from another of our characters / our prison here
 *   imprison_hostage {characterId}       645  agent: lock a hostage we hold in our PC here
 *   execute_hostage {characterId}        650  agent: kill a hostage in our control here (no kill credit)
 *   demand_ransom {characterId, amount}  655  agent: set the ransom (stays until changed or paid)
 *   offer_ransom {characterId, amount, release}  660  command, at our capital: pay a demand
 *                                         (offers resolved together in random order; the first that meets it wins)
 */
import { killCharacter } from './combat';
import { effectiveRank, effectiveStealth } from './effects';
import { hexLabel, neighborIds } from './hex';
import { actionChance } from './odds';
import type { EngineModule, OrderDefinition, OrderExecContext, OrderValidationContext, TurnContext } from './orders/registry';
import { RULES } from './rules';
import { capitalOf, isCharacterFree, nationName, pcAt } from './state';
import { isWater, type Character, type GameState, type NationId, type OrderParamSpec, type PopulationCenter, type RulesConfig } from './types';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : 0);
const agentSkill = { kind: 'agent' as const, min: 1 };
const hostageParam = (name = 'characterId', optional = false): OrderParamSpec => ({ name, type: 'characterId', owner: 'other', label: 'Hostage', ...(optional ? { optional: true } : {}) });

export const SCRATCH_RANSOM_OFFERS = 'hostages.offers';

interface RansomOffer {
  nationId: NationId;
  characterId: string;
  hostageId: string;
  amount: number;
  release: boolean;
}

/** Hostages held by a character. */
export function hostagesOf(state: GameState, holderId: string): Character[] {
  return Object.values(state.characters).filter((c) => c.status === 'captive' && c.heldById === holderId);
}

/** Captives in the whole game. */
export function hostageCount(state: GameState): number {
  return Object.values(state.characters).filter((c) => c.status === 'captive').length;
}

/** Can this character take one more hostage (own limit and the game-wide limit)? */
export function canHoldHostage(state: GameState, holder: Character, rules: RulesConfig): boolean {
  return hostagesOf(state, holder.id).length < rules.hostages.maxPerCharacter;
}

/** A captive walks free where they are. */
export function freeCaptive(c: Character): void {
  c.status = 'active';
  delete c.captorNationId;
  delete c.heldById;
  delete c.prisonPcId;
}

/** Imprison a captive in a population centre (moved there). */
export function imprison(c: Character, pc: PopulationCenter): void {
  c.prisonPcId = pc.id;
  delete c.heldById;
  c.hex = pc.hex;
}

/** Hand a captive to a holder (the captor nation becomes the holder's). */
export function holdBy(c: Character, holder: Character): void {
  c.heldById = holder.id;
  c.captorNationId = holder.nationId;
  delete c.prisonPcId;
  c.hex = holder.hex;
}

/** Imprison a captive at the captor's capital (agents caught, full holders); if there is none, it stays where it is. */
export function imprisonAtCapital(state: GameState, c: Character, captor: NationId): void {
  const cap = capitalOf(state, captor);
  if (cap) imprison(c, cap);
}

/** Is the hostage in this nation's control at the hex (held by one of its characters or in its prison there)? */
export function inControl(state: GameState, nationId: NationId, c: Character, hex: string): boolean {
  if (c.status !== 'captive' || c.captorNationId !== nationId || c.hex !== hex) return false;
  if (c.heldById) return state.characters[c.heldById]?.nationId === nationId;
  return !!c.prisonPcId && state.pcs[c.prisonPcId]?.nationId === nationId;
}

/** Hostages travel with their holder; holders who are gone lose them; prisons that changed hands free them. */
export function syncHostages(ctx: TurnContext): void {
  const { state } = ctx;
  for (const id of Object.keys(state.characters).sort()) {
    const c = state.characters[id]!;
    if (c.status !== 'captive') continue;
    if (c.heldById) {
      const h = state.characters[c.heldById];
      if (!h || !isCharacterFree(h)) {
        freeCaptive(c);
        ctx.report(c.nationId, { category: 'event', text: `${c.name} slipped away from captivity at ${hexLabel(c.hex)} when the captor was lost.`, hexes: [c.hex], characterId: c.id, data: { escaped: true } });
        continue;
      }
      c.hex = h.hex;
    } else if (c.prisonPcId) {
      const pc = state.pcs[c.prisonPcId];
      if (!pc || pc.nationId !== c.captorNationId) {
        freeCaptive(c);
        ctx.report(c.nationId, { category: 'event', text: `${c.name} was freed when the prison at ${hexLabel(c.hex)} changed hands.`, hexes: [c.hex], characterId: c.id, data: { escaped: true } });
        continue;
      }
      c.hex = pc.hex;
    }
  }
  if (state.ransoms) {
    for (const id of Object.keys(state.ransoms)) {
      const c = state.characters[id];
      if (!c || c.status !== 'captive' || c.captorNationId !== state.ransoms[id]!.nationId) delete state.ransoms[id];
    }
  }
}

/** Escape chance of a captive this turn. */
export function escapeChance(state: GameState, c: Character, rules: RulesConfig): number {
  const e = rules.hostages.escape;
  const holder = c.heldById ? state.characters[c.heldById] : undefined;
  const guard = holder ? effectiveRank(state, holder, 'agent') * e.holderFactor : 0;
  return actionChance(e.base, effectiveRank(state, c, 'agent'), e.rankFactor, guard, e.minChance, e.maxChance, effectiveStealth(state, c) * e.stealthFactor);
}

/** Ranks phase: every captive tries to escape. */
export function hostageEscapes(ctx: TurnContext): void {
  const { state, rules } = ctx;
  for (const id of Object.keys(state.characters).sort()) {
    const c = state.characters[id]!;
    if (c.status !== 'captive' || !c.captorNationId) continue;
    if (!ctx.rng.chance(escapeChance(state, c, rules))) continue;
    const captor = c.captorNationId;
    freeCaptive(c);
    ctx.report(c.nationId, { category: 'event', text: `${c.name} escaped from captivity and is at ${hexLabel(c.hex)}.`, hexes: [c.hex], characterId: c.id, data: { escaped: true } });
    ctx.report(captor, { category: 'event', text: `Our hostage ${c.name} (${nationName(state, c.nationId)}) escaped at ${hexLabel(c.hex)}.`, hexes: [c.hex], characterId: c.id, data: { escaped: true } });
  }
}

/** A hostage in our control in the character's hex (validation helper). */
function controlledHostage(ctx: OrderValidationContext, id: string, opts: { heldByMe?: boolean } = {}): { t?: Character; errors: string[] } {
  const t = ctx.state.characters[id];
  if (!t) return { errors: [] };
  if (t.status !== 'captive') return { t, errors: [`${t.name} is not a hostage`] };
  if (opts.heldByMe && t.heldById !== ctx.character.id) return { t, errors: [`${ctx.character.name} does not hold ${t.name}`] };
  if (!inControl(ctx.state, ctx.nationId, t, ctx.character.hex)) return { t, errors: [`${t.name} is not held by us at ${hexLabel(ctx.character.hex)}`] };
  return { t, errors: [] };
}

/** Held by the character, or in a prison of the nation here (625/635/655). */
function heldOrImprisonedHere(ctx: OrderValidationContext, id: string): string[] {
  const { t, errors } = controlledHostage(ctx, id);
  if (!t || errors.length) return errors;
  if (t.heldById && t.heldById !== ctx.character.id) return [`${t.name} is held by ${ctx.state.characters[t.heldById]?.name}; take custody first`];
  return [];
}

const transferHostages: OrderDefinition = {
  code: 'transfer_hostages',
  phase: 'agent',
  name: 'Transfer Hostages',
  description: 'Automatic. Hand up to three hostages you hold to another character here, who can hold three at most. The receiver\'s nation becomes the captor.',
  params: [
    { name: 'targetId', type: 'characterId', owner: 'any', label: 'Receiver' },
    hostageParam(), hostageParam('hostageId2', true), hostageParam('hostageId3', true),
  ],
  validate(ctx, order) {
    const r = ctx.state.characters[str(order.params.targetId)];
    if (!r) return [];
    const errors: string[] = [];
    if (r.id === ctx.character.id || !isCharacterFree(r) || r.hex !== ctx.character.hex) errors.push('The receiver must be a free character here');
    const ids = [order.params.characterId, order.params.hostageId2, order.params.hostageId3].map(str).filter(Boolean);
    for (const id of ids) {
      const t = ctx.state.characters[id];
      if (t && t.heldById !== ctx.character.id) errors.push(`${ctx.character.name} does not hold ${t.name}`);
    }
    if (hostagesOf(ctx.state, r.id).length + ids.length > ctx.rules.hostages.maxPerCharacter) errors.push(`${r.name} cannot hold so many hostages`);
    return errors;
  },
  execute(ctx, order) {
    const r = ctx.state.characters[str(order.params.targetId)]!;
    const moved: string[] = [];
    for (const id of [order.params.characterId, order.params.hostageId2, order.params.hostageId3].map(str).filter(Boolean)) {
      const t = ctx.state.characters[id];
      if (!t || t.heldById !== ctx.character.id) continue;
      holdBy(t, r);
      moved.push(t.name);
    }
    if (r.nationId !== ctx.nationId) ctx.report(r.nationId, { category: 'event', text: `${r.name} received the hostages ${moved.join(', ')} from ${ctx.character.name}.`, hexes: [r.hex], characterId: r.id });
    return { success: true, text: `handed ${moved.join(', ')} to ${r.name}.`, hexes: [r.hex] };
  },
};

const releaseHostage: OrderDefinition = {
  code: 'release_hostage',
  phase: 'agent',
  requiredRank: agentSkill,
  experience: null,
  name: 'Release Hostage',
  description: 'Automatic. Free a hostage you hold, or one imprisoned in our population centre here. They are set loose here or in an adjacent hex.',
  params: [hostageParam()],
  validate(ctx, order) {
    return heldOrImprisonedHere(ctx, str(order.params.characterId));
  },
  execute(ctx, order) {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    freeCaptive(t);
    const land = neighborIds(t.hex).filter((h) => ctx.state.hexes[h] && !isWater(ctx.state.hexes[h]!.terrain)).sort();
    if (land.length && ctx.rng.chance(50)) t.hex = ctx.rng.pick(land);
    ctx.report(t.nationId, { category: 'event', text: `${t.name} was released by ${nationName(ctx.state, ctx.nationId)} at ${hexLabel(t.hex)}.`, hexes: [t.hex], characterId: t.id, data: { released: true } });
    return { success: true, text: `released ${t.name} at ${hexLabel(t.hex)}.`, hexes: [t.hex] };
  },
};

const interrogate: OrderDefinition = {
  code: 'interrogate_hostage',
  phase: 'agent',
  requiredRank: { kind: 'agent', min: RULES.hostages.interrogate.minRank },
  name: 'Interrogate Hostage',
  description: 'Average. Question a hostage you hold, or one in our prison here, about ranks, health, artifacts and spells. Success by agent rank.',
  params: [hostageParam()],
  validate(ctx, order) {
    return heldOrImprisonedHere(ctx, str(order.params.characterId));
  },
  execute(ctx, order) {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    const r = ctx.rules.hostages.interrogate;
    const p = actionChance(r.base, effectiveRank(ctx.state, ctx.character, 'agent'), r.rankFactor, effectiveRank(ctx.state, t, 'agent') * r.targetFactor, ctx.rules.agent.minChance, ctx.rules.agent.maxChance);
    if (!ctx.rng.chance(p)) return { success: false, text: `${t.name} revealed nothing (chance ${p}%).`, data: { chance: p, interrogated: null } };
    const ranks = `command ${t.ranks.command}, agent ${t.ranks.agent}, emissary ${t.ranks.emissary}, mage ${t.ranks.mage}`;
    const arts = t.artifacts.map((a) => ctx.state.artifacts[a]?.name ?? a);
    const spells = t.spells.map((s) => ctx.state.spells[s]?.name ?? s);
    return {
      success: true,
      text: `${t.name} of ${nationName(ctx.state, t.nationId)} talked (chance ${p}%): ${ranks}; health ${t.health}` +
        `${arts.length ? `; artifacts: ${arts.join(', ')}` : '; no artifacts'}${spells.length ? `; spells: ${spells.join(', ')}` : ''}.`,
      data: { chance: p, interrogated: t.id },
    };
  },
};

const takeCustody: OrderDefinition = {
  code: 'take_custody',
  phase: 'agent',
  requiredRank: agentSkill,
  experience: null,
  name: 'Take Custody of Hostage',
  description: 'Automatic. Take charge of a hostage here from another of our characters or from our prison.',
  params: [hostageParam()],
  validate(ctx, order) {
    const { t, errors } = controlledHostage(ctx, str(order.params.characterId));
    if (!t || errors.length) return errors;
    if (t.heldById === ctx.character.id) return [`${ctx.character.name} already holds ${t.name}`];
    if (!canHoldHostage(ctx.state, ctx.character, ctx.rules)) return [`${ctx.character.name} cannot hold more hostages`];
    return [];
  },
  execute(ctx, order) {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    holdBy(t, ctx.character);
    return { success: true, text: `took custody of ${t.name}.` };
  },
};

const imprisonHostage: OrderDefinition = {
  code: 'imprison_hostage',
  phase: 'agent',
  requiredRank: agentSkill,
  experience: null,
  name: 'Imprison Hostage',
  description: 'Automatic. Lock a hostage you hold in our population centre here.',
  params: [hostageParam()],
  validate(ctx, order) {
    const { errors } = controlledHostage(ctx, str(order.params.characterId), { heldByMe: true });
    const pc = pcAt(ctx.state, ctx.character.hex);
    if (pc?.nationId !== ctx.nationId) errors.push('There is no population centre of ours here');
    return errors;
  },
  execute(ctx, order) {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    const pc = pcAt(ctx.state, ctx.character.hex)!;
    imprison(t, pc);
    return { success: true, text: `imprisoned ${t.name} in ${pc.name}.`, pcId: pc.id };
  },
};

const executeHostage: OrderDefinition = {
  code: 'execute_hostage',
  phase: 'agent',
  requiredRank: agentSkill,
  experience: null,
  name: 'Execute Hostage',
  description: 'Automatic. Kill a hostage under our control here. It does not count as a kill for victory conditions.',
  params: [hostageParam()],
  validate(ctx, order) {
    return controlledHostage(ctx, str(order.params.characterId)).errors;
  },
  execute(ctx, order) {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    const hex = t.hex;
    killCharacter(ctx.state, t, ctx.rules);
    delete t.heldById;
    delete t.prisonPcId;
    delete t.captorNationId;
    ctx.report(t.nationId, { category: 'event', text: `${t.name} was executed in captivity by ${nationName(ctx.state, ctx.nationId)}.`, hexes: [hex], characterId: t.id, data: { executed: true } });
    return { success: true, text: `${t.name} was executed.`, hexes: [hex], data: { killed: t.id } };
  },
};

const demandRansom: OrderDefinition = {
  code: 'demand_ransom',
  phase: 'agent',
  priority: -1,
  requiredRank: agentSkill,
  experience: null,
  name: 'Demand Ransom for Hostage',
  description: 'Automatic. Set the gold wanted for a hostage you hold or one in our prison here. The hostage\'s nation is told. The demand stands until changed or paid.',
  params: [hostageParam(), { name: 'amount', type: 'number', min: 1, integer: true, label: 'Gold' }],
  validate(ctx, order) {
    const errors = heldOrImprisonedHere(ctx, str(order.params.characterId));
    if (num(order.params.amount) <= 0) errors.push('The ransom must be more than 0 gold');
    return errors;
  },
  execute(ctx, order) {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    const amount = num(order.params.amount);
    (ctx.state.ransoms ??= {})[t.id] = { nationId: ctx.nationId, amount, turn: ctx.turn };
    ctx.report(t.nationId, { category: 'diplomacy', text: `${nationName(ctx.state, ctx.nationId)} demands ${amount} gold ransom for ${t.name}. Pay with Offer Ransom (660) at our capital.`, characterId: t.id, data: { ransomDemand: amount, hostageId: t.id, captor: ctx.nationId } });
    return { success: true, text: `demands ${amount} gold for ${t.name} (${nationName(ctx.state, t.nationId)}).`, data: { ransomDemand: amount, hostageId: t.id } };
  },
};

const offerRansom: OrderDefinition = {
  code: 'offer_ransom',
  phase: 'agent',
  priority: 5,
  requiredRank: { kind: 'command', min: 1 },
  experience: null,
  name: 'Offer Ransom for Hostage',
  description: 'Automatic. At our capital, pay at least the gold demanded for a hostage. Our own characters are freed. Another nation\'s become our hostage, or go free with Release Hostage.',
  params: [
    { name: 'characterId', type: 'characterId', owner: 'any', label: 'Hostage' },
    { name: 'amount', type: 'number', min: 1, integer: true, label: 'Gold' },
    { name: 'release', type: 'boolean', optional: true, label: 'Release (others\' characters)' },
  ],
  validate(ctx, order) {
    const errors: string[] = [];
    if (capitalOf(ctx.state, ctx.nationId)?.hex !== ctx.character.hex) errors.push('The character must be at our capital');
    const t = ctx.state.characters[str(order.params.characterId)];
    const amount = num(order.params.amount);
    if (amount > (ctx.state.nations[ctx.nationId]?.gold ?? 0)) errors.push('Not enough gold');
    if (!t) return errors;
    const demand = ctx.state.ransoms?.[t.id];
    if (t.status !== 'captive' || !demand) errors.push(`No ransom has been demanded for ${t.name}`);
    else if (demand.nationId === ctx.nationId) errors.push(`${t.name} is already our hostage`);
    else if (amount < demand.amount) errors.push(`${nationName(ctx.state, demand.nationId)} asks ${demand.amount} gold`);
    return errors;
  },
  execute(ctx, order) {
    const list = (ctx.scratch[SCRATCH_RANSOM_OFFERS] as RansomOffer[] | undefined) ?? [];
    ctx.scratch[SCRATCH_RANSOM_OFFERS] = list;
    const t = ctx.state.characters[str(order.params.characterId)]!;
    list.push({ nationId: ctx.nationId, characterId: ctx.character.id, hostageId: t.id, amount: num(order.params.amount), release: order.params.release === true });
    return { success: true, text: `offers ${num(order.params.amount)} gold for ${t.name}.`, charge: false };
  },
};

/** Agent phase (after): ransom offers per hostage in random order; the first that meets the demand is paid. */
export function resolveRansoms(ctx: TurnContext): void {
  const { state } = ctx;
  const offers = (ctx.scratch[SCRATCH_RANSOM_OFFERS] as RansomOffer[] | undefined) ?? [];
  if (!offers.length) return;
  const byHostage = new Map<string, RansomOffer[]>();
  for (const o of offers) (byHostage.get(o.hostageId) ?? byHostage.set(o.hostageId, []).get(o.hostageId)!).push(o);
  for (const id of [...byHostage.keys()].sort()) {
    const t = state.characters[id];
    const demand = state.ransoms?.[id];
    if (!t || t.status !== 'captive' || !demand) continue;
    const list = ctx.rng.shuffle(byHostage.get(id)!);
    const win = list.find((o) => o.amount >= demand.amount && (state.nations[o.nationId]?.gold ?? 0) >= o.amount);
    for (const o of list) if (o !== win) ctx.report(o.nationId, { category: 'diplomacy', text: `Our ransom offer for ${t.name} was not taken.`, characterId: t.id });
    if (!win) continue;
    state.nations[win.nationId]!.gold -= win.amount;
    state.nations[demand.nationId]!.gold += win.amount;
    delete state.ransoms![id];
    const payer = nationName(state, win.nationId);
    if (win.nationId === t.nationId || win.release) {
      freeCaptive(t);
      ctx.report(t.nationId, { category: 'event', text: `${t.name} was ransomed by ${payer} and is free at ${hexLabel(t.hex)}.`, hexes: [t.hex], characterId: t.id, data: { ransomed: true } });
    } else {
      imprisonAtCapital(state, t, win.nationId);
      t.captorNationId = win.nationId;
      ctx.report(t.nationId, { category: 'event', text: `${t.name} was bought by ${payer} and is now their hostage.`, characterId: t.id, data: { ransomed: true } });
    }
    if (win.nationId !== t.nationId) ctx.report(win.nationId, { category: 'diplomacy', text: `We paid ${win.amount} gold for ${t.name}${win.release ? ', who goes free' : ', now held in our capital'}.`, characterId: t.id, data: { ransomPaid: win.amount } });
    ctx.report(demand.nationId, { category: 'diplomacy', text: `${payer} paid ${win.amount} gold ransom for ${t.name}.`, characterId: t.id, data: { ransomReceived: win.amount } });
  }
}

/** Validation for kidnapping: the game-wide hostage limit. */
export function kidnapLimitErrors(ctx: OrderValidationContext): string[] {
  return hostageCount(ctx.state) >= ctx.rules.hostages.maxTotal ? ['No more hostages can be taken in this game'] : [];
}

/** After a kidnap: the agent holds the hostage if they can, else it is imprisoned at our capital. */
export function takeHostage(ctx: OrderExecContext, t: Character): void {
  if (canHoldHostage(ctx.state, ctx.character, ctx.rules)) holdBy(t, ctx.character);
  else imprisonAtCapital(ctx.state, t, ctx.nationId);
}

export const hostageModule: EngineModule = {
  id: 'hostages',
  orders: [transferHostages, releaseHostage, interrogate, takeCustody, imprisonHostage, executeHostage, demandRansom, offerRansom],
  phaseHandlers: [
    { id: 'hostages.ransoms', phase: 'agent', stage: 'after', priority: 0, run: resolveRansoms },
    { id: 'hostages.syncAgent', phase: 'agent', stage: 'after', priority: 10, run: syncHostages },
    { id: 'hostages.syncMove', phase: 'movement', stage: 'after', priority: 50, run: syncHostages },
    { id: 'hostages.escape', phase: 'ranks', stage: 'before', priority: 5, run: hostageEscapes },
    { id: 'hostages.syncEnd', phase: 'ranks', stage: 'after', priority: 60, run: syncHostages },
  ],
};
