/**
 * An individual victory condition as a glyph and a sentence whose targets are pills; hovering a
 * pill tells what the target is (artifact powers, town, character) and its current state: who owns the town, who carries the artifact, whether the
 * character lives, progress so far. Only what the player may know: foreign holders of artifacts stay unknown.
 */
import { ivcStatus, ivcText } from '../../engine/ivc';
import { nationName } from '../../engine/state';
import { hexLabel } from '../../engine/hex';
import { RANK_KINDS, type GameState, type IndividualVictoryCondition, type NationId } from '../../engine/types';
import { effectText } from '../logic/effectText';
import { PC_SIZE_LABELS } from '../map/theme';
import { icon, type IconName } from '../icons';
import { h } from './dom';

/** What an artifact is and does: alignment, who can use it, its powers. */
function artifactInfo(state: GameState, id: string | undefined): string {
  const a = id ? state.artifacts[id] : undefined;
  if (!a) return '';
  const side = a.alignment === 'neutral' ? 'no alignment' : a.alignment === 'free' ? 'Free Peoples' : 'Dark Servants';
  const users = a.usableBy?.length ? `\nUsable only by ${a.usableBy.map((u) => u === 'free' ? 'Free Peoples' : u === 'dark' ? 'Dark Servants' : 'neutrals').join(' and ')}` : '';
  const rank = a.requiredRank ? `\nHolder needs ${a.requiredRank.kind} ${a.requiredRank.min}` : '';
  return `${a.name} (artifact, ${side})\n${a.effects.map((e) => effectText(state, e)).join('; ') || 'no known power'}${users}${rank}`;
}

/** A target pill: what it is (artifact powers, town, character) and its current state, on hover. */
function pill(glyph: IconName, text: string, title: string): HTMLElement {
  const el = h('span', 'ivc-pill', icon(glyph, 'sm'), text);
  el.title = title;
  return el;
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
        // Owners of hidden foreign towns are not common knowledge.
        const owner = !pc ? 'no town there' : pc.hidden && pc.nationId !== me ? 'owner unknown' : who(pc.nationId);
        const facts = pc ? [PC_SIZE_LABELS[pc.size], pc.fortification !== 'none' ? pc.fortification : null, pc.capital ? 'capital' : null].filter(Boolean).join(', ') : '';
        const loyalty = pc && pc.nationId === me ? `\nLoyalty ${pc.loyalty}` : '';
        return ['town', 'Hold ', pill('town', name, `${name}${facts ? ' (' + facts + ')' : ''}\nHex ${c.target ? hexLabel(c.target) : '?'}\nOwner: ${owner}${loyalty}\nHeld at game end to count.`)];
      }
      case 'hoard_rare':
        return ['rare', 'Most ', pill('rare', 'mithril', `Mithril (rare metal): mined in mountains and bought from the caravans; it arms the best troops.\nYour stores: ${s.progress}`), ' in your stores of any nation'];
      case 'hoard_artifacts':
        return ['chest', 'Most ', pill('chest', 'artifacts', `Artifacts held by your characters, compared with every other nation.\nYou hold: ${s.progress}`), ' of any nation'];
      case 'hold_artifact':
        return ['chest', 'Own ', pill('chest', name, `${artifactInfo(state, c.target) || name}\n${s.met ? 'Held by your nation: ' + s.progress : 'Not held by your nation; whereabouts unknown'}`)];
      case 'character_dead': {
        const ch = c.target ? state.characters[c.target] : undefined;
        const nation = ch ? (ch.nationId === me ? 'your nation' : nationName(state, ch.nationId)) : 'unknown nation';
        const ranks = ch ? RANK_KINDS.filter((k) => ch.ranks[k] > 0).map((k) => `${k} ${ch.ranks[k]}`).join(', ') : '';
        return ['skull', pill('figure', name, `${name} (${nation})${ranks ? '\n' + ranks : ''}\n${s.met ? 'Dead' : 'Alive'}. Killed by anyone (challenge, assassination, battle) counts.`), ' must be dead'];
      }
    }
  })();
  const line = h('span', 'ivc-line', h('span', '', ...parts));
  line.title = ivcText(c);
  return line;
}
