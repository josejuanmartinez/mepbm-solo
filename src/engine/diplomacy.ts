/**
 * Courting neutrals (house rule, user request): a Free Peoples or Dark Servants nation writes to an
 * uncommitted neutral and sends gifts (gold, resources, a non-capital population center). The gifts are
 * handed over at once whatever the neutral decides; their gold value adds commitment pressure toward the
 * sender's side (rules.letters.court), feeding the commitment check in orders/ranks.ts.
 */
import { goldRouteBlock, isTradeEnemy } from './economy';
import { sellPrice } from './market';
import { nationSide } from './odds';
import { capitalOf, changePcOwner } from './state';
import { addStores, takeStores } from './stores';
import { hexLabel } from './hex';
import { RESOURCE_KINDS, type AllyLetter, type CommittedAlliance, type CourtOffer, type GameState, type NationId, type ResourceKind, type RulesConfig } from './types';

export interface CourtPreview {
  /** Why the letter cannot be sent (empty when it can). */
  blocked: string;
  /** Gold value of the promise. */
  value: number;
  /** Pressure points the promise adds toward our side. */
  gain: number;
  /** Conviction toward our side / the other side (percent of the commit threshold), before and after. */
  before: number;
  after: number;
  rival: number;
  side: CommittedAlliance | null;
}

const pct = (v: number, threshold: number): number => Math.min(100, Math.round((v / Math.max(1, threshold)) * 100));

/** Neutral nations the player can court this turn. */
export function courtableNeutrals(state: GameState): NationId[] {
  return Object.values(state.nations)
    .filter((n) => n.id !== state.playerNationId && n.alliance === 'neutral' && !n.committedAlliance && !n.eliminated && n.collapsedTurn === undefined)
    .map((n) => n.id).sort();
}

export function courtLettersLeft(state: GameState, to: NationId, rules: RulesConfig): number {
  const sent = (state.letters ?? []).filter((l) => l.turn === state.turn && l.to === to && l.kind === 'court').length;
  return Math.max(0, rules.letters.court.perNeutralPerTurn - sent);
}

/** Our population centers that can be given away (never the capital). */
export function giftablePcs(state: GameState, from: NationId): string[] {
  const capital = capitalOf(state, from);
  return Object.values(state.pcs).filter((pc) => pc.nationId === from && pc.id !== capital?.id)
    .sort((a, b) => a.name.localeCompare(b.name)).map((pc) => pc.id);
}

/** Gold value of the gifts. */
export function offerValue(state: GameState, offer: CourtOffer, rules: RulesConfig): number {
  let value = Math.max(0, Math.floor(offer.gold));
  for (const r of RESOURCE_KINDS) value += Math.max(0, Math.floor(offer.resources[r] ?? 0)) * sellPrice(rules, state.market, r);
  const pc = offer.pcId ? state.pcs[offer.pcId] : undefined;
  if (pc) value += rules.letters.court.pcValueBySize[pc.size];
  return value;
}

/** What a court letter with these gifts would do (pure). */
export function previewCourt(state: GameState, from: NationId, to: NationId, offer: CourtOffer, rules: RulesConfig): CourtPreview {
  const k = rules.letters.court;
  const threshold = rules.emissary.diplomacy.commitThreshold;
  const side = nationSide(state, from);
  const n = state.nations[to];
  const me = state.nations[from];
  const c = n?.commitment ?? {};
  const other: CommittedAlliance = side === 'free' ? 'dark' : 'free';
  const ours = side ? (c[side] ?? 0) : 0;
  const theirs = side ? (c[other] ?? 0) : 0;
  const value = offerValue(state, offer, rules);
  const base = { value, before: pct(ours, threshold), rival: pct(theirs, threshold), side };
  const pc = offer.pcId ? state.pcs[offer.pcId] : undefined;
  const blocked =
    !side ? 'Only the Free Peoples or the Dark Servants can court a neutral.'
      : !n || n.alliance !== 'neutral' || n.committedAlliance ? 'They have already chosen a side.'
        : courtLettersLeft(state, to, rules) <= 0 ? 'One letter per neutral each turn.'
          : !me || offer.gold > me.gold ? 'Our treasury cannot cover that gift.'
            : isTradeEnemy(state, from, to, rules) ? 'They are our enemy: we do not trade with them.'
            : offer.gold > 0 && goldRouteBlock(state, from, to, rules) ? goldRouteBlock(state, from, to, rules)
            : RESOURCE_KINDS.some((r) => (offer.resources[r] ?? 0) > (me.resources[r] ?? 0)) ? 'Our stores do not hold that much.'
              : offer.pcId && (!pc || !giftablePcs(state, from).includes(pc.id)) ? 'That population center cannot be given.'
                : value < k.minOffer ? `A gift under ${k.minOffer} gold in value would insult them.` : '';
  if (blocked) return { ...base, blocked, gain: 0, after: base.before };
  const lean = Math.max(0, theirs - ours);
  const gain = Math.max(0, Math.floor(Math.min(k.maxGainPerLetter, value / k.goldPerPoint) * Math.max(0, 100 - lean * k.leanPenaltyPercent) / 100));
  return { ...base, blocked: '', gain, after: pct(ours + gain, threshold) };
}

/** Plain list of the gifts ("2000 gold, 300 timber, Buhr Ovaisa"). */
export function offerText(state: GameState, offer: CourtOffer): string {
  const parts: string[] = [];
  if (offer.gold > 0) parts.push(`${Math.floor(offer.gold)} gold`);
  for (const r of RESOURCE_KINDS) if ((offer.resources[r] ?? 0) > 0) parts.push(`${Math.floor(offer.resources[r]!)} ${r}`);
  const pc = offer.pcId ? state.pcs[offer.pcId] : undefined;
  if (pc) parts.push(`${pc.name} (${hexLabel(pc.hex)})`);
  return parts.join(', ');
}

/** Send the court letter: the gifts are handed over at once (resources from the capital's stores) and add pressure. */
export function sendCourt(state: GameState, to: NationId, offer: CourtOffer, rules: RulesConfig): AllyLetter {
  const from = state.playerNationId;
  const p = previewCourt(state, from, to, offer, rules);
  const id = (state.letters?.length ?? 0) + 1;
  const capital = capitalOf(state, from);
  const theirs = capitalOf(state, to);
  const clean: CourtOffer = { gold: Math.max(0, Math.floor(offer.gold)), resources: Object.fromEntries(RESOURCE_KINDS.map((r) => [r, Math.max(0, Math.floor(offer.resources[r] ?? 0))]).filter(([, v]) => (v as number) > 0)), ...(offer.pcId ? { pcId: offer.pcId } : {}) };
  const letter: AllyLetter = { id, turn: state.turn, to, kind: 'court', hex: theirs?.hex ?? capital?.hex ?? '0,0', accepted: false, reply: '', offer: clean, convinced: p.before };
  if (p.blocked || !p.side) return { ...letter, reply: p.blocked };
  const me = state.nations[from]!;
  const n = state.nations[to]!;
  me.gold -= clean.gold;
  n.gold += clean.gold;
  if (capital && Object.keys(clean.resources).length) {
    const short = takeStores(state, from, capital.hex, clean.resources, rules) as Partial<Record<ResourceKind, number>>;
    const given = Object.fromEntries(Object.entries(clean.resources).map(([r, v]) => [r, (v ?? 0) - (short[r as ResourceKind] ?? 0)]));
    if (theirs) addStores(state, theirs, given);
  }
  const pc = clean.pcId ? state.pcs[clean.pcId] : undefined;
  if (pc) changePcOwner(state, pc, to, true);
  const c = (n.commitment ??= {});
  c[p.side] = (c[p.side] ?? 0) + p.gain;
  const mood = p.after >= 100 ? 'Our council is all but won over.' : p.after >= 60 ? 'Our council warms to your cause.' : p.after >= 30 ? 'Our council listens, though it is not yet persuaded.' : 'Our council accepts the gift, and little more.';
  return { ...letter, accepted: true, convinced: p.after, reply: `${n.name} thanks you for ${offerText(state, clean)} (worth ${p.value} gold). ${mood}` };
}
