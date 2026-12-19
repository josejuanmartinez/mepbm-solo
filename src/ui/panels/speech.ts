/** Speech bubble "from" a nation: its leader's portrait, nation name (with shield) and a line. */
import { nationLeader } from '../../engine/leaders';
import type { GameState, NationId } from '../../engine/types';
import { shieldSvg } from '../heraldry';
import { h } from './dom';
import { portrait } from './portraits';

export function speechBubble(state: GameState, nationId: NationId, text: string | Node, color?: string): HTMLElement {
  const n = state.nations[nationId];
  const leader = nationLeader(state, nationId);
  const shield = h('span', 'speech-shield');
  shield.innerHTML = shieldSvg(n?.color ?? '#999', nationId, state.scenarioId);
  const bubble = h(
    'div',
    'speech-bubble',
    leader ? portrait(leader, state.scenarioId, false) : shield,
    h('div', 'speech-body', h('div', 'speech-who', leader ? shield : null, h('b', '', leader?.name ?? n?.name ?? nationId), h('span', 'speech-nation', n?.name ?? nationId)), h('div', 'speech-text', text)),
  );
  if (color ?? n?.color) bubble.style.setProperty('--livery', color ?? n!.color);
  return bubble;
}
