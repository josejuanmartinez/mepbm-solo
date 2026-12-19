/**
 * Nation leaders: the character who speaks for a nation (hint bubbles, offers).
 * data/nation-leaders.json overrides by campaign year; otherwise champions first,
 * then the highest ranks + challenge. A dead or captive leader is replaced by the
 * next best free character when asked (nationLeader).
 */
import leaderData from '../../data/nation-leaders.json';
import { scenarioYear } from './abilities';
import { isCharacterFree } from './state';
import { RANK_KINDS, type Character, type GameState, type NationId } from './types';

const OVERRIDES = leaderData as unknown as Record<string, Record<NationId, string>>;

type LeaderCandidate = Pick<Character, 'id' | 'nationId' | 'ranks'> & { champion?: boolean; challenge?: number; status?: Character['status'] };

const weight = (c: LeaderCandidate): number => (c.champion ? 10000 : 0) + RANK_KINDS.reduce((s, k) => s + c.ranks[k], 0) + (c.challenge ?? 0);

function best(state: GameState, nationId: NationId): Character | undefined {
  return Object.values(state.characters)
    .filter((c) => c.nationId === nationId && isCharacterFree(c))
    .sort((a, b) => weight(b) - weight(a) || a.id.localeCompare(b.id))[0];
}

/** Leader of a nation among scenario characters (before a game exists): override, else the strongest. */
export function pickLeaderId(chars: readonly LeaderCandidate[], nationId: NationId, scenarioId: string): string | undefined {
  const year = scenarioYear(scenarioId);
  const own = chars.filter((c) => c.nationId === nationId && (c.status ?? 'active') !== 'dead');
  const o = year ? OVERRIDES[year]?.[nationId] : undefined;
  if (o && own.some((c) => c.id === o)) return o;
  return [...own].sort((a, b) => weight(b) - weight(a) || a.id.localeCompare(b.id))[0]?.id;
}

/** Set Nation.leaderId for every nation without one. */
export function assignLeaders(state: GameState): void {
  const year = scenarioYear(state.scenarioId);
  for (const n of Object.values(state.nations)) {
    if (n.leaderId && state.characters[n.leaderId]) continue;
    const o = year ? OVERRIDES[year]?.[n.id] : undefined;
    const id = o && state.characters[o]?.nationId === n.id ? o : best(state, n.id)?.id;
    if (id) n.leaderId = id;
  }
}

/** The nation's current speaker: its leader while free, else the best free character. */
export function nationLeader(state: GameState, nationId: NationId): Character | undefined {
  const id = state.nations[nationId]?.leaderId;
  const c = id ? state.characters[id] : undefined;
  return c && isCharacterFree(c) && c.nationId === nationId ? c : best(state, nationId);
}
