/**
 * Neutral allegiance offers (rules.allegiance). Instead of diplomacy by conversation,
 * an uncommitted AI neutral now and then asks one side (either one) for a price to
 * join it: always a quiet, non-capital major town or city of a nation of that side
 * (whose owner holds another such PC), sometimes also gold, a resource and/or an
 * artifact the side holds. Demands are sized so that paying never empties a treasury.
 * Every nation that must give something approves or refuses: bots decide at once
 * (aiApproves), the player answers in the UI (offer.approvals[player]); unanswered
 * counts as a refusal. If all approve, the goods change hands and the neutral commits
 * to that side for good (commitNation).
 *
 * A neutral player proposes its own price with the `propose_allegiance` order.
 *
 *   allegiance.threats (ranks/after 2)  PCs near a hostile army get lastThreatTurn = turn
 *   allegiance.resolve (ranks/after 3)  offers due this turn are settled
 *   allegiance.offers  (ranks/after 4)  AI neutrals may make new offers (resolved next turn)
 */
import { distanceIds, hexLabel } from './hex';
import { nationSide } from './odds';
import { commitNation } from './orders/ranks';
import type { EngineModule, OrderDefinition, TurnContext } from './orders/registry';
import type { Rng } from './rng';
import { changePcOwner, armyTroopCount, isCharacterFree, nationName } from './state';
import { addStores, ownPcs, storeOf, syncNationResources } from './stores';
import {
  RESOURCE_KINDS,
  type AllegianceOffer,
  type CommittedAlliance,
  type GameState,
  type NationId,
  type OfferDemand,
  type PopulationCenter,
  type ResourceKind,
  type RulesConfig,
} from './types';

const SIDES: CommittedAlliance[] = ['free', 'dark'];
const sorted = (state: GameState): NationId[] => Object.keys(state.nations).sort();

/** Nations of a side able to give things (not eliminated). */
function sideMembers(state: GameState, side: CommittedAlliance): NationId[] {
  return sorted(state).filter((id) => !state.nations[id]!.eliminated && nationSide(state, id) === side);
}

function hostile(state: GameState, a: NationId, b: NationId): boolean {
  if (a === b) return false;
  const sa = nationSide(state, a);
  const sb = nationSide(state, b);
  if (sa && sb) return sa !== sb;
  return (state.nations[a]?.relations[b] ?? 0) < 0 || (state.nations[b]?.relations[a] ?? 0) < 0;
}

/** Mark PCs that have a hostile army within threatRadius (allegiance.threats). */
export function trackThreats(state: GameState, turn: number, rules: RulesConfig): void {
  const r = rules.allegiance.threatRadius;
  const armies = Object.values(state.armies);
  for (const pc of Object.values(state.pcs)) {
    if (!pc.nationId) continue;
    if (armies.some((a) => hostile(state, pc.nationId!, a.nationId) && distanceIds(a.hex, pc.hex) <= r)) pc.lastThreatTurn = turn;
  }
}

/** Can this PC be demanded from its owner for `side`? */
export function demandablePc(state: GameState, pc: PopulationCenter, side: CommittedAlliance, rules: RulesConfig, turn = state.turn): boolean {
  const al = rules.allegiance;
  if (!pc.nationId || pc.capital || !al.pcSizes.includes(pc.size)) return false;
  if (nationSide(state, pc.nationId) !== side || state.nations[pc.nationId]?.eliminated) return false;
  if (pc.lastThreatTurn !== undefined && turn - pc.lastThreatTurn < al.quietTurns) return false;
  const big = ownPcs(state, pc.nationId).filter((p) => al.pcSizes.includes(p.size));
  return big.length >= 2;
}

function nationPower(state: GameState, id: NationId, rules: RulesConfig): number {
  let v = 0;
  for (const pc of ownPcs(state, id)) v += rules.victory.pcValue[pc.size] + (pc.capital ? rules.victory.capitalValue : 0);
  for (const a of Object.values(state.armies)) if (a.nationId === id) v += armyTroopCount(a) / 1000;
  return v;
}

function artifactHolder(state: GameState, artifactId: string): NationId | null {
  for (const c of Object.values(state.characters)) if (isCharacterFree(c) && c.artifacts.includes(artifactId)) return c.nationId;
  return null;
}

/** Errors that make a demand impossible right now (empty = can be paid). */
export function demandProblems(state: GameState, d: OfferDemand, side: CommittedAlliance, rules: RulesConfig): string[] {
  const n = state.nations[d.from];
  if (!n || n.eliminated) return ['the giver is gone'];
  switch (d.kind) {
    case 'pc': {
      const pc = state.pcs[d.pcId];
      if (!pc || pc.nationId !== d.from) return [`${pc?.name ?? d.pcId} no longer belongs to ${n.name}`];
      return demandablePc(state, pc, side, rules) ? [] : [`${pc.name} cannot be given now`];
    }
    case 'gold':
      return n.gold - d.amount >= rules.allegiance.gold.reserve ? [] : [`${n.name} cannot spare ${d.amount} gold`];
    case 'resource': {
      const have = ownPcs(state, d.from).reduce((s, p) => s + storeOf(p, d.resource), 0);
      return have >= d.amount ? [] : [`${n.name} has only ${have} ${d.resource}`];
    }
    case 'artifact':
      return artifactHolder(state, d.artifactId) === d.from ? [] : [`${n.name} no longer holds ${state.artifacts[d.artifactId]?.name ?? d.artifactId}`];
  }
}

/** Share (0..1) of the giver's assets a demand costs. */
function demandShare(state: GameState, d: OfferDemand, rules: RulesConfig): number {
  const n = state.nations[d.from]!;
  switch (d.kind) {
    case 'pc': {
      const pc = state.pcs[d.pcId];
      const total = ownPcs(state, d.from).reduce((s, p) => s + rules.victory.pcValue[p.size], 0);
      return pc && total > 0 ? rules.victory.pcValue[pc.size] / total : 1;
    }
    case 'gold':
      return n.gold > 0 ? d.amount / n.gold : 1;
    case 'resource': {
      const have = ownPcs(state, d.from).reduce((s, p) => s + storeOf(p, d.resource), 0);
      return have > 0 ? d.amount / have : 1;
    }
    case 'artifact':
      return rules.allegiance.ai.artifactShare;
  }
}

/** Chance (percent) that bot `nationId` approves its part of an offer; 0 when it cannot pay. */
export function approvalChance(state: GameState, offer: AllegianceOffer, nationId: NationId, rules: RulesConfig): number {
  const mine = offer.demands.filter((d) => d.from === nationId);
  if (mine.some((d) => demandProblems(state, d, offer.side, rules).length)) return 0;
  const ai = rules.allegiance.ai;
  const ratio = Math.min(1, nationPower(state, offer.neutralId, rules) / Math.max(1, nationPower(state, nationId, rules)));
  const share = mine.reduce((s, d) => s + demandShare(state, d, rules), 0);
  const p = ai.base + ai.powerWeight * ratio - ai.costWeight * share;
  return Math.round(Math.max(ai.minChance, Math.min(ai.maxChance, p)));
}

function pickWeighted<T>(rng: Rng, items: readonly T[], w: (t: T) => number): T | undefined {
  const total = items.reduce((s, t) => s + Math.max(0, w(t)), 0);
  if (total <= 0) return undefined;
  let r = rng.next() * total;
  for (const t of items) if ((r -= Math.max(0, w(t))) < 0) return t;
  return items[items.length - 1];
}

/** Build demands for a neutral asking `side` (undefined when no PC can be demanded: no offer). */
export function buildDemands(state: GameState, side: CommittedAlliance, rng: Rng, rules: RulesConfig, avoid: ReadonlySet<string> = new Set()): OfferDemand[] | undefined {
  const al = rules.allegiance;
  const members = sideMembers(state, side);
  const pcs = Object.values(state.pcs)
    .filter((p) => p.nationId && members.includes(p.nationId) && demandablePc(state, p, side, rules))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!pcs.length) return undefined;
  // Variety: ask for a PC no recent offer asked for, when there is one.
  const fresh = pcs.filter((p) => !avoid.has(p.id));
  const pc = rng.pick(fresh.length ? fresh : pcs);
  const out: OfferDemand[] = [{ kind: 'pc', pcId: pc.id, from: pc.nationId! }];
  const extras = rng.shuffle(['gold', 'resource', 'artifact'] as const);
  for (const kind of extras) {
    if (out.length - 1 >= al.maxExtras || !rng.chance(al.extraChance)) continue;
    if (kind === 'gold') {
      const payer = [...members].sort((a, b) => state.nations[b]!.gold - state.nations[a]!.gold)[0];
      if (!payer) continue;
      const gold = state.nations[payer]!.gold;
      const amount = Math.min(Math.round((gold * rng.int(al.gold.minPercent, al.gold.maxPercent)) / 100 / 100) * 100, gold - al.gold.reserve);
      if (amount >= al.gold.min) out.push({ kind: 'gold', amount, from: payer });
    } else if (kind === 'resource') {
      const res = rng.pick(al.resource.kinds) as ResourceKind;
      const stock = (id: NationId): number => ownPcs(state, id).reduce((s, p) => s + storeOf(p, res), 0);
      const payer = [...members].sort((a, b) => stock(b) - stock(a))[0];
      if (!payer) continue;
      const amount = Math.round((stock(payer) * rng.int(al.resource.minPercent, al.resource.maxPercent)) / 100 / 10) * 10;
      if (amount >= al.resource.min) out.push({ kind: 'resource', resource: res, amount, from: payer });
    } else {
      const held: { id: string; from: NationId }[] = [];
      for (const c of Object.values(state.characters)) if (isCharacterFree(c) && members.includes(c.nationId)) for (const a of c.artifacts) held.push({ id: a, from: c.nationId });
      held.sort((a, b) => a.id.localeCompare(b.id));
      if (held.length) {
        const a = rng.pick(held);
        out.push({ kind: 'artifact', artifactId: a.id, from: a.from });
      }
    }
  }
  return out;
}

/** Create an offer; bots answer at once, the player's answer stays null. */
export function makeOffer(state: GameState, neutralId: NationId, side: CommittedAlliance, demands: OfferDemand[], turn: number, resolveTurn: number, rng: Rng, rules: RulesConfig, proposed = false): AllegianceOffer {
  const approvals: Record<NationId, boolean | null> = {};
  const offer: AllegianceOffer = { id: `offer-${neutralId}-${turn}-${side}`, neutralId, side, turn, resolveTurn, demands, approvals, status: 'pending' };
  if (proposed) offer.proposed = true;
  for (const from of [...new Set(demands.map((d) => d.from))].sort()) {
    approvals[from] = from === state.playerNationId ? null : rng.chance(approvalChance(state, offer, from, rules));
  }
  (state.allegianceOffers ??= []).push(offer);
  state.nations[neutralId]!.lastOfferTurn = turn;
  return offer;
}

/** Plain text of one demand. */
export function demandText(state: GameState, d: OfferDemand): string {
  const who = nationName(state, d.from);
  switch (d.kind) {
    case 'pc': {
      const pc = state.pcs[d.pcId];
      return `${pc?.name ?? d.pcId}${pc ? ` (${pc.size.replace('_', ' ')}, ${hexLabel(pc.hex)})` : ''} from ${who}`;
    }
    case 'gold':
      return `${d.amount} gold from ${who}`;
    case 'resource':
      return `${d.amount} ${d.resource} from ${who}`;
    case 'artifact':
      return `the artifact ${state.artifacts[d.artifactId]?.name ?? d.artifactId} from ${who}`;
  }
}

/** Move the demanded goods to the neutral. */
function transfer(state: GameState, d: OfferDemand, neutralId: NationId): void {
  const neutral = state.nations[neutralId]!;
  const home = ownPcs(state, neutralId).find((p) => p.capital) ?? ownPcs(state, neutralId)[0];
  switch (d.kind) {
    case 'pc': {
      const pc = state.pcs[d.pcId]!;
      changePcOwner(state, pc, neutralId, true);
      pc.capital = false;
      return;
    }
    case 'gold':
      state.nations[d.from]!.gold -= d.amount;
      neutral.gold += d.amount;
      return;
    case 'resource': {
      let left = d.amount;
      for (const pc of ownPcs(state, d.from).sort((a, b) => storeOf(b, d.resource) - storeOf(a, d.resource))) {
        const take = Math.min(left, storeOf(pc, d.resource));
        if (take <= 0) continue;
        pc.stores = { ...(pc.stores ?? {}), [d.resource]: storeOf(pc, d.resource) - take };
        left -= take;
        if (left <= 0) break;
      }
      if (home) addStores(state, home, { [d.resource]: d.amount - left });
      syncNationResources(state);
      return;
    }
    case 'artifact': {
      const holder = Object.values(state.characters).find((c) => isCharacterFree(c) && c.artifacts.includes(d.artifactId));
      const receiver =
        Object.values(state.characters).find((c) => c.nationId === neutralId && isCharacterFree(c) && home && c.hex === home.hex) ??
        Object.values(state.characters).find((c) => c.nationId === neutralId && isCharacterFree(c));
      if (!holder || !receiver) return;
      holder.artifacts = holder.artifacts.filter((a) => a !== d.artifactId);
      receiver.artifacts.push(d.artifactId);
      const art = state.artifacts[d.artifactId];
      if (art) art.location = { kind: 'character', characterId: receiver.id };
      return;
    }
  }
}

function tell(ctx: TurnContext, offer: AllegianceOffer, text: string, extra: Record<string, string | number | boolean> = {}): void {
  const to = new Set<NationId>([offer.neutralId, ...sideMembers(ctx.state, offer.side)]);
  for (const id of [...to].sort()) ctx.report(id, { category: 'diplomacy', text, data: { allegianceOffer: offer.id, ...extra } });
}

/** Settle one offer now. */
export function settleOffer(ctx: TurnContext, offer: AllegianceOffer): void {
  const { state, rules } = ctx;
  const neutral = state.nations[offer.neutralId];
  const who = nationName(state, offer.neutralId);
  if (!neutral || neutral.eliminated || neutral.committedAlliance) {
    offer.status = 'rejected';
    offer.reason = `${who} can no longer change allegiance`;
  } else {
    const problems = offer.demands.flatMap((d) => demandProblems(state, d, offer.side, rules));
    const refused = Object.entries(offer.approvals).filter(([, v]) => v !== true).map(([id]) => nationName(state, id));
    if (problems.length) {
      offer.status = 'rejected';
      offer.reason = problems.join('; ');
    } else if (refused.length) {
      offer.status = 'rejected';
      offer.reason = `refused by ${refused.join(', ')}`;
    } else {
      for (const d of offer.demands) transfer(state, d, offer.neutralId);
      offer.status = 'accepted';
      commitNation(ctx, offer.neutralId, offer.side);
    }
  }
  const sideName = offer.side === 'free' ? 'Free People' : 'Dark Servants';
  tell(
    ctx,
    offer,
    offer.status === 'accepted'
      ? `${who} joins the ${sideName}: ${offer.demands.map((d) => demandText(state, d)).join(', ')} handed over.`
      : `${who} will not join the ${sideName} (${offer.reason}).`,
    { accepted: offer.status === 'accepted' },
  );
}

export function resolveOffers(ctx: TurnContext): void {
  for (const offer of ctx.state.allegianceOffers ?? []) if (offer.status === 'pending' && offer.resolveTurn <= ctx.turn) settleOffer(ctx, offer);
}

export function generateOffers(ctx: TurnContext): void {
  const { state, rules } = ctx;
  const al = rules.allegiance;
  if (ctx.turn - state.scenario.startTurn < al.minTurns) return;
  // PCs (and extras) asked for by recent offers, so new offers ask for something else.
  const recent = (state.allegianceOffers ?? []).filter((o) => o.status === 'pending' || ctx.turn - o.turn < al.cooldown);
  const avoid = new Set<string>(recent.flatMap((o) => o.demands.map((d) => d.kind === 'pc' ? d.pcId : d.kind === 'artifact' ? d.artifactId : '')).filter(Boolean));
  let made = 0;
  // Start from a different neutral each turn so the same one is not always first in line.
  const ids = ctx.rng.shuffle(sorted(state));
  for (const id of ids) {
    if (made >= al.maxOffersPerTurn) break;
    const n = state.nations[id]!;
    if (n.alliance !== 'neutral' || n.committedAlliance || n.eliminated || id === state.playerNationId) continue;
    if (n.lastOfferTurn !== undefined && ctx.turn - n.lastOfferTurn < al.cooldown) continue;
    if ((state.allegianceOffers ?? []).some((o) => o.neutralId === id && o.status === 'pending')) continue;
    if (!ctx.rng.chance(al.offerChance)) continue;
    const side = pickWeighted(ctx.rng, SIDES, (s) => (n.commitment?.[s] ?? 0) + 10);
    if (!side) continue;
    const demands = buildDemands(state, side, ctx.rng, rules, avoid);
    if (!demands) continue;
    const offer = makeOffer(state, id, side, demands, ctx.turn, ctx.turn + 1, ctx.rng, rules);
    made++;
    tell(ctx, offer, `${n.name} offers to join the ${side === 'free' ? 'Free People' : 'Dark Servants'} in exchange for ${demands.map((d) => demandText(state, d)).join(', ')}. Every giver must approve before next turn ends.`, { offer: true });
  }
}

/** Order for a neutral player: name the price for joining a side (resolved this turn). */
const proposeAllegiance: OrderDefinition = {
  code: 'propose_allegiance',
  phase: 'admin',
  name: 'Propose Allegiance',
  orderType: 'misc',
  description:
    'Neutral nations only: offer to join a side for a price. Ask for one of its quiet major towns or cities that is not a capital, and optionally gold, a resource and an artifact it holds. Every giving nation must approve. Then you join that side for good.',
  params: [
    { name: 'side', type: 'enum', values: ['free', 'dark'], label: 'Side' },
    { name: 'pcId', type: 'pcId', owner: 'other', label: 'Major town or city' },
    { name: 'gold', type: 'number', integer: true, min: 0, optional: true, label: 'Gold' },
    { name: 'resource', type: 'enum', values: RESOURCE_KINDS, optional: true, label: 'Resource' },
    { name: 'amount', type: 'number', integer: true, min: 0, optional: true, label: 'Resource amount' },
    { name: 'artifactId', type: 'artifactId', optional: true, label: 'Artifact' },
  ],
  validate(ctx, order) {
    const errors: string[] = [];
    const n = ctx.state.nations[ctx.nationId]!;
    if (n.alliance !== 'neutral' || n.committedAlliance) errors.push('Only an uncommitted neutral nation can propose allegiance');
    if ((ctx.state.allegianceOffers ?? []).some((o) => o.neutralId === ctx.nationId && o.status === 'pending')) errors.push('An offer of ours is still pending');
    const res = proposalDemands(ctx.state, order.params as Record<string, unknown>, ctx.rules);
    errors.push(...res.errors);
    return errors;
  },
  execute(ctx, order) {
    const side = String(order.params.side) as CommittedAlliance;
    const { demands } = proposalDemands(ctx.state, order.params as Record<string, unknown>, ctx.rules);
    const offer = makeOffer(ctx.state, ctx.nationId, side, demands, ctx.turn, ctx.turn, ctx.rng, ctx.rules, true);
    settleOffer(ctx, offer);
    return { success: offer.status === 'accepted', text: offer.status === 'accepted' ? `we join the ${side} side.` : `our proposal failed (${offer.reason}).`, charge: false };
  },
};

/** Demands from a propose_allegiance order (payers chosen like AI offers). */
export function proposalDemands(state: GameState, p: Record<string, unknown>, rules: RulesConfig): { demands: OfferDemand[]; errors: string[] } {
  const errors: string[] = [];
  const side = p.side === 'free' || p.side === 'dark' ? p.side : null;
  if (!side) return { demands: [], errors: ['Choose a side'] };
  const demands: OfferDemand[] = [];
  const pc = state.pcs[String(p.pcId ?? '')];
  if (!pc || !pc.nationId) errors.push('Choose a major town or city of that side');
  else if (!demandablePc(state, pc, side, rules)) errors.push(`${pc.name} cannot be asked for (it must be a non-capital ${rules.allegiance.pcSizes.join(' or ').replace('_', ' ')} of that side, quiet for ${rules.allegiance.quietTurns} turns, and its owner must hold another)`);
  else demands.push({ kind: 'pc', pcId: pc.id, from: pc.nationId });
  const members = sideMembers(state, side);
  const gold = Number(p.gold ?? 0);
  if (gold > 0) {
    const payer = [...members].sort((a, b) => state.nations[b]!.gold - state.nations[a]!.gold)[0];
    if (!payer) errors.push('Nobody on that side can pay gold');
    else demands.push({ kind: 'gold', amount: gold, from: payer });
  }
  const amount = Number(p.amount ?? 0);
  if (p.resource && amount > 0) {
    const res = p.resource as ResourceKind;
    const stock = (id: NationId): number => ownPcs(state, id).reduce((s, x) => s + storeOf(x, res), 0);
    const payer = [...members].sort((a, b) => stock(b) - stock(a))[0];
    if (payer) demands.push({ kind: 'resource', resource: res, amount, from: payer });
  }
  if (p.artifactId) {
    const holder = artifactHolder(state, String(p.artifactId));
    if (!holder || !members.includes(holder)) errors.push('That artifact is not held by that side');
    else demands.push({ kind: 'artifact', artifactId: String(p.artifactId), from: holder });
  }
  for (const d of demands) if (d.kind !== 'pc') errors.push(...demandProblems(state, d, side, rules));
  return { demands, errors };
}

export const allegianceModule: EngineModule = {
  id: 'allegiance',
  orders: [proposeAllegiance],
  phaseHandlers: [
    { id: 'allegiance.threats', phase: 'ranks', stage: 'after', priority: 2, run: (ctx) => trackThreats(ctx.state, ctx.turn, ctx.rules) },
    { id: 'allegiance.resolve', phase: 'ranks', stage: 'after', priority: 3, run: resolveOffers },
    { id: 'allegiance.offers', phase: 'ranks', stage: 'after', priority: 4, run: generateOffers },
  ],
};
