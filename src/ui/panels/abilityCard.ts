/** A nation ability as a tile: glyph, what it touches, how much. The full rule is the tooltip. */
import { abilityText } from '../../engine/abilities';
import type { NationAbility } from '../../engine/types';
import { TROOP_LABELS } from '../logic/nation';
import { abilityIcon, icon } from '../icons';
import { h } from './dom';

const RANK_PLURAL: Record<string, string> = { command: 'commanders', agent: 'agents', emissary: 'emissaries', mage: 'mages' };

/** [what it touches, how much] */
export function abilityBrief(a: NationAbility, scenarioId?: string): [string, string] {
  switch (a.kind) {
    case 'newStealth': return ['New characters', 'stealth more likely'];
    case 'newChallenge': return ['New characters', 'challenge bonus'];
    case 'scoutDouble': return ['Scouting', 'rank x2'];
    case 'scoutBonus': return ['Scouting', `rank +${a.amount}`];
    case 'scoutMinRank': return ['Anyone can scout', `at rank ${a.rank}`];
    case 'agentStrikeBonus': return ['Assassinate, kidnap', `rank +${a.amount}`];
    case 'nameRank': return [`New ${RANK_PLURAL[a.rank] ?? a.rank}`, `up to rank ${a.max}`];
    case 'marketTrade': return ['Market', `${a.percent}% better prices`];
    case 'recruitTraining': return [a.troop ? `New ${TROOP_LABELS[a.troop].toLowerCase()}` : 'New recruits', `training ${a.training}`];
    case 'shipTimber': return ['Ship timber', `${a.percent}% of cost`];
    case 'fortTimber': return ['Fortifications', `${a.percent}% of cost`];
    case 'forceMarchNoLoss': return ['Forced march', 'no morale loss'];
    case 'forceMarchHardy': return ['Forced march', 'little morale loss'];
    case 'foodlessHardy': return ['Without food', 'morale holds'];
    case 'freeArmies': return ['New armies', 'free'];
    case 'armyMorale': return ['New armies', `morale ${a.morale}`];
    case 'uncoverSecrets': return ['Anyone uncovers secrets', `at rank ${a.rank}`];
    case 'stormProof': return ['Storms at sea', 'no effect on fleets'];
    case 'lostSpell': return ['Lost spell', (/lost spell (.*)\.$/.exec(abilityText(a, scenarioId))?.[1] ?? '').replace(/ \([^()]* list\)$/, '')];
  }
}

export function abilityCard(a: NationAbility, scenarioId?: string): HTMLElement {
  const [what, much] = abilityBrief(a, scenarioId);
  const el = h('div', 'realm-tile ability',
    h('span', 'tile-glyph', icon(abilityIcon(a))),
    h('span', 'tile-text', h('span', 'tile-what', what), h('b', 'tile-much', much)));
  el.title = `${what}\n${abilityText(a, scenarioId)}`;
  return el;
}
