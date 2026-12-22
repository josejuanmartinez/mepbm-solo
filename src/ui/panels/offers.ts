/**
 * Allegiance offers (engine/allegiance.ts) for the player: a popup at turn start
 * for offers made to our side (or by us), listing what is asked, who must approve
 * and their answers; the player answers Yes / No when one of the givers.
 */
import { approvalChance, demandText } from '../../engine/allegiance';
import { nationSide } from '../../engine/odds';
import { nationName } from '../../engine/state';
import type { AllegianceOffer, GameState, RulesConfig } from '../../engine/types';
import { icon } from '../icons';
import { openModal } from '../modal';
import { h } from './dom';
import { artifactTip } from './magicCard';
import { speechBubble } from './speech';

const SIDE: Record<string, string> = { free: 'Free People', dark: 'Dark Servants' };

/** Pending offers the player should see (to our side, or our own). */
export function visibleOffers(state: GameState): AllegianceOffer[] {
  const me = state.playerNationId;
  const side = nationSide(state, me);
  return (state.allegianceOffers ?? []).filter((o) => o.status === 'pending' && (o.neutralId === me || o.side === side));
}

/** Offers waiting for the player's answer. */
export function offersAwaitingPlayer(state: GameState): AllegianceOffer[] {
  return visibleOffers(state).filter((o) => o.approvals[state.playerNationId] === null);
}

/** What is asked; an artifact shows its card on hover. */
function demandLabel(state: GameState, d: AllegianceOffer['demands'][number]): HTMLElement {
  const el = h('span', '', demandText(state, d)), a = d.kind === 'artifact' ? state.artifacts[d.artifactId] : undefined;
  if (a) artifactTip(el, state, a);
  return el;
}

export function offerView(state: GameState, offer: AllegianceOffer, rules: RulesConfig, onChange: () => void): HTMLElement {
  const me = state.playerNationId;
  const ask = h('ul', 'offer-demands glyph-list', ...offer.demands.map((d) => h('li', '', icon(d.kind === 'pc' ? 'tower' : d.kind === 'gold' ? 'gold' : d.kind === 'artifact' ? 'chest' : d.resource), demandLabel(state, d))));
  const rows = h('div', 'offer-approvals');
  const render = (): void => {
    rows.replaceChildren();
    for (const [id, v] of Object.entries(offer.approvals)) {
      const mine = id === me;
      const status = v === true ? h('span', 'pos', icon('check', 'sm'), ' Yes') : v === false ? h('span', 'neg', icon('fail', 'sm'), ' No') : h('span', 'muted', mine ? 'Awaiting your answer' : 'Undecided');
      const row = h('div', 'offer-approval', h('b', '', nationName(state, id) + (mine ? ' (you)' : '')), status);
      if (mine) {
        const yes = h('button', `btn small${v === true ? ' primary' : ''}`, 'Approve');
        const no = h('button', `btn small${v === false ? ' danger' : ''}`, 'Refuse');
        yes.type = no.type = 'button';
        yes.onclick = () => { offer.approvals[me] = true; render(); onChange(); };
        no.onclick = () => { offer.approvals[me] = false; render(); onChange(); };
        row.append(h('span', 'offer-btns', yes, no));
      } else if (v === null) row.append(h('small', 'muted', ` (likely ${approvalChance(state, offer, id, rules)}%)`));
      rows.append(row);
    }
  };
  render();
  const line = offer.neutralId === me
    ? `We have offered to join the ${SIDE[offer.side]}.`
    : `We will join the ${SIDE[offer.side]}, if you pay our price.`;
  return h(
    'div',
    'offer-view',
    speechBubble(state, offer.neutralId, line),
    h('h4', '', 'They ask for'),
    ask,
    h('h4', '', 'Who must approve'),
    rows,
    h('p', 'muted small', `All givers must approve before turn ${offer.resolveTurn} ends; no answer counts as a refusal. If all agree, ${nationName(state, offer.neutralId)} joins the ${SIDE[offer.side]} for good.`),
  );
}

/** Pop up offers awaiting the player (once per offer per session). */
export function promptOffers(state: GameState, rules: RulesConfig, shown: Set<string>, onChange: () => void): void {
  const list = offersAwaitingPlayer(state).filter((o) => !shown.has(o.id));
  if (!list.length) return;
  for (const o of list) shown.add(o.id);
  const body = h('div', 'offers', ...list.map((o) => offerView(state, o, rules, onChange)));
  openModal(list.length === 1 ? 'A neutral asks a price' : 'Neutrals ask a price', body, [{ label: 'Decide later', primary: true }], { wide: list.length > 1, glyph: 'emissary' });
}
