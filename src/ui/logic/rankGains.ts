/** Skill gained in a result, read from its text, so the dispatch can roll it as dice. Pure. */
import { RANK_KINDS, type RankKind } from '../../engine/types';
import type { ResultSource } from './resultLine';

export interface RankGain { rank: RankKind; gain: number; from?: number; to?: number; /** When several people gain. */ who?: string }

const KIND = `(${RANK_KINDS.join('|')})`;

export function rankGains(e: Pick<ResultSource, 'text'>): RankGain[] {
  const out: RankGain[] = [], text = e.text;
  const put = (rank: string, gain: number, more: Partial<RankGain> = {}) => { if (gain > 0) out.push({ rank: rank.toLowerCase() as RankKind, gain, ...more }); };
  // "gained 3 mage ranks", "emissary rank +4", "gains 3 agent rank".
  for (const m of text.matchAll(new RegExp(`\\bgain(?:ed|s) (\\d+) ${KIND} ranks?\\b`, 'gi'))) put(m[2]!, Number(m[1]));
  for (const m of text.matchAll(new RegExp(`\\b${KIND} rank \\+(\\d+)`, 'gi'))) put(m[1]!, Number(m[2]));
  // Manoeuvres: "Elfhelm +3 command"; a siege: "command Elfhelm +3, Eomer +2)".
  for (const m of text.matchAll(new RegExp(`(?:^|[;,] |training; )([^;,+]+?) \\+(\\d+) ${KIND}\\b(?! rank)`, 'gi'))) put(m[3]!, Number(m[2]), { who: m[1]!.trim() });
  const siege = /; command ([^)]+)\)/.exec(text);
  if (siege) for (const m of siege[1]!.matchAll(/([^,+]+?) \+(\d+)/g)) put('command', Number(m[2]), { who: m[1]!.trim() });
  // Experience: "Rank up: agent 30 -> 33, mage 12 -> 15." or "gains experience: ...".
  const xp = /(?:Rank up|gains experience): (.+)$/s.exec(text);
  if (xp) for (const m of xp[1]!.matchAll(new RegExp(`${KIND} (\\d+) (?:->|\\u2192) (\\d+)`, 'gi'))) put(m[1]!, Number(m[3]) - Number(m[2]), { from: Number(m[2]), to: Number(m[3]) });
  // Several gains of one skill by one person are one roll: e.g. an order that trains twice (or older saved reports).
  const actor = /^([^:\n]+): /.exec(text)?.[1];
  const merged: RankGain[] = [];
  for (const g of out) {
    const same = merged.find((m) => m.rank === g.rank && (m.who === g.who || (!g.who && m.who === actor)));
    if (!same) { merged.push(g); continue; }
    same.gain += g.gain;
    if (g.to !== undefined) { same.to = g.to; same.from = g.to - same.gain; }
  }
  return merged;
}

const TAIL = /\s*Rank up: (?:\w+ \d+ (?:->|\u2192) \d+(?:, )?)+\.?/;
const OWN = new RegExp(`^\\+\\d+ ${KIND} ranks?$|[;.]? ?\\(?\\b${KIND} rank \\+\\d+\\)?(?= \\(|[.;]|$)`, 'gi');
const PEOPLE = new RegExp(`(?:[;,] [^;,+]+? \\+\\d+ ${KIND}\\b(?! rank))+`, 'gi');

/** The text without the gains that the dice replace, so the words do not give the roll away. */
export const withoutRankUp = (detail: string): string => detail.replace(TAIL, '').replace(OWN, '').replace(PEOPLE, '').trim();

/** Faces of the fewest dice that add up to the gain (a die shows 1-6). */
export function diceFor(gain: number): number[] {
  const n = Math.max(1, Math.ceil(gain / 6));
  return Array.from({ length: n }, (_, i) => Math.floor(gain / n) + (i < gain % n ? 1 : 0));
}
