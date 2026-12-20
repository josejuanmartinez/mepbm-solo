/**
 * An individual victory condition as a glyph and a sentence whose targets are pills; hovering a
 * pill tells the current state: who owns the town, who carries the artifact, whether the
 * character lives, progress so far. Only what the player may know: foreign holders of artifacts stay unknown.
 */
import { ivcStatus, ivcText } from '../../engine/ivc';
import { nationName } from '../../engine/state';
import type { GameState, IndividualVictoryCondition, NationId } from '../../engine/types';
import { icon, type IconName } from '../icons';
import { h } from './dom';

/** A target pill: the state (owner, holder, progress) shows on hover only. */
function pill(glyph: IconName, text: string, title: string): HTMLElement {
  const el = h('span', 'ivc-pill', icon(glyph, 'sm'), text);
  el.title = title;
  return el;
}

export function ivcLine(state: GameState, me: NationId, c: IndividualVictoryCondition): HTMLElement {
  const name = c.targetName ?? c.target ?? '?';
  const s = ivcStatus(state, me, c);
  const who = (id: NationId | null | undefined): string => !id ? 'free' : id === me ? 'yours' : nationName(state, id);
  const [glyph, ...parts]: [IconName, ...(string | HTMLElement)[]] = (() => {
    switch (c.kind) {
      case 'kill_characters':
        return ['skull', 'Kill ', pill('figure', String(c.count ?? '?'), `Foreign characters killed by your nation: ${s.progress}`), ' foreign characters (challenges or assassinations)'];
      case 'gain_artifacts':
        return ['chest', 'Gain ', pill('chest', '+' + (c.count ?? '?'), `Artifacts gained since the start: ${s.progress}`), ' artifacts over your start'];
      case 'hold_pc': {
        const pc = Object.values(state.pcs).find((p) => p.hex === c.target);
        // Owners of hidden foreign towns are not common knowledge.
        const owner = !pc ? 'no town there' : pc.hidden && pc.nationId !== me ? 'owner unknown' : who(pc.nationId);
        return ['town', 'Hold ', pill('town', name, `${name}: ${owner}`)];
      }
      case 'hoard_rare':
        return ['rare', 'Most ', pill('rare', 'mithril', `Mithril in your stores: ${s.progress}`), ' in your stores of any nation'];
      case 'hoard_artifacts':
        return ['chest', 'Most ', pill('chest', 'artifacts', `Artifacts held: ${s.progress}`), ' of any nation'];
      case 'hold_artifact':
        return ['chest', 'Own ', pill('chest', name, s.met ? `${name}: ${s.progress}` : `${name}: not held by your nation; whereabouts unknown`)];
      case 'character_dead': {
        const ch = c.target ? state.characters[c.target] : undefined;
        const info = s.met ? 'dead' : `alive${ch ? ', ' + who(ch.nationId) : ''}`;
        return ['skull', pill('figure', name, `${name}: ${info}`), ' must be dead'];
      }
    }
  })();
  const line = h('span', 'ivc-line', icon(glyph, 'ivc-glyph'), h('span', '', ...parts));
  line.title = ivcText(c);
  return line;
}
