/**
 * An individual victory condition as a glyph and a sentence whose targets are pills; hovering a
 * pill tells what the target is (artifact powers, town, character) and its current state: who owns the town, who carries the artifact, whether the
 * character lives, progress so far. Only what the player may know: starting owners and holders, until they change.
 */
import { ivcStatus, ivcText } from '../../engine/ivc';
import { mapOwner, nationName } from '../../engine/state';
import { hexLabel } from '../../engine/hex';
import { type GameState, type IndividualVictoryCondition, type NationId } from '../../engine/types';
import { PC_SIZE_LABELS } from '../map/theme';
import { icon, type IconName } from '../icons';
import { artifactWhereabouts } from '../logic/startingLore';
import { h } from './dom';
import { artifactTip } from './magicCard';
import { characterTip, pcTip } from './placeCard';

/** A target pill: what it is (artifact powers, town, character) and its current state, on hover. */
function pill(glyph: IconName, text: string, title: string): HTMLElement {
  const el = h('span', 'ivc-pill', icon(glyph, 'sm'), text);
  el.title = title;
  return el;
}

/** The glyph of a kind of victory condition. */
export function ivcGlyph(c: IndividualVictoryCondition): IconName {
  switch (c.kind) {
    case 'kill_characters':
    case 'character_dead': return 'skull';
    case 'hold_pc': return 'town';
    case 'hoard_rare': return 'rare';
    default: return 'chest';
  }
}

export function ivcLine(state: GameState, me: NationId, c: IndividualVictoryCondition): HTMLElement {
  const name = c.targetName ?? c.target ?? '?';
  const s = ivcStatus(state, me, c);
  const who = (id: NationId | null | undefined): string => !id ? 'free' : id === me ? 'yours' : nationName(state, id);
  // The first item (the condition's glyph) is not drawn: the target pills carry their own.
  const [, ...parts]: [IconName, ...(string | HTMLElement)[]] = (() => {
    switch (c.kind) {
      case 'kill_characters':
        return ['skull', 'Kill ', pill('figure', String(c.count ?? '?'), `Foreign characters killed by your nation, in challenges or by assassination.\nSo far: ${s.progress}`), ' foreign characters (challenges or assassinations)'];
      case 'gain_artifacts':
        return ['chest', 'Gain ', pill('chest', '+' + (c.count ?? '?'), `Artifacts your characters hold beyond those held at the start (found, stolen, picked up or given).\nSo far: ${s.progress}`), ' artifacts over your start'];
      case 'hold_pc': {
        const pc = Object.values(state.pcs).find((p) => p.hex === c.target);
        // Starting owners are common knowledge until the town changes hands.
        const holder = pc && mapOwner(state, pc, me);
        const owner = !pc ? 'no town there' : holder === undefined ? 'unknown' : who(holder);
        const facts = pc ? [PC_SIZE_LABELS[pc.size], pc.fortification !== 'none' ? pc.fortification : null, pc.capital ? 'capital' : null].filter(Boolean).join(', ') : '';
        const loyalty = pc && pc.nationId === me ? `\nLoyalty ${pc.loyalty}` : '';
        const text = `${name}${facts ? ' (' + facts + ')' : ''}\nHex ${c.target ? hexLabel(c.target) : '?'}\nOwner: ${owner}${loyalty}\nHeld at game end to count.`;
        const el = pill('town', name, text);
        if (pc) pcTip(el, state, pc.hex, text, me, 'Held at game end to count.');
        return ['town', 'Hold ', el];
      }
      case 'hoard_rare':
        return ['rare', 'Most ', pill('rare', 'mithril', `Mithril (rare metal): mined in mountains and bought from the caravans; it arms the best troops.\nYour stores: ${s.progress}`), ' in your stores of any nation'];
      case 'hoard_artifacts':
        return ['chest', 'Most ', pill('chest', 'artifacts', `Artifacts held by your characters, compared with every other nation.\nYou hold: ${s.progress}`), ' of any nation'];
      case 'hold_artifact': {
        const held = artifactWhereabouts(state, c.target ?? '', me);
        const el = pill('chest', name, `${name}\n${held}`), a = state.artifacts[c.target ?? ''];
        if (a) artifactTip(el, state, a, [{ text: held, tone: s.met ? 'good' : undefined }]);
        return ['chest', 'Own ', el];
      }
      case 'character_dead': {
        const ch = c.target ? state.characters[c.target] : undefined;
        const nation = ch ? (ch.nationId === me ? 'your nation' : nationName(state, ch.nationId)) : 'unknown nation';
        const fate = `${s.met ? 'Dead' : 'Alive'}. Killed by anyone (challenge, assassination, battle) counts.`;
        const el = pill('figure', name, `${name} (${nation})\n${fate}`);
        if (ch) characterTip(el, state, ch, me, fate);
        return ['skull', el, ' must be dead'];
      }
    }
  })();
  const line = h('span', 'ivc-line', h('span', '', ...parts));
  line.title = ivcText(c);
  return line;
}
