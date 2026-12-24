/**
 * The rules of the two hidden-choice games and the mind across the field (pure, no DOM): both sides choose
 * at the same time, so neither ever sees the other's choice first.
 */

/** What blade work does to what: each move beats two and loses to two. */
export const MOVES = ['high', 'low', 'thrust', 'block', 'parry'] as const;
export type Move = (typeof MOVES)[number];
export const MOVE_BEATS: Record<Move, readonly [Move, Move]> = {
  high: ['low', 'thrust'], low: ['block', 'parry'], thrust: ['low', 'block'], block: ['high', 'parry'], parry: ['high', 'thrust'],
};
export const MOVE_LABEL: Record<Move, string> = { high: 'High cut', low: 'Low cut', thrust: 'Thrust', block: 'Block', parry: 'Parry' };

/** What any host can do, whatever troops it has. */
export const CALLS = ['push', 'lure', 'hold'] as const;
export type Call = (typeof CALLS)[number];
/** A push catches a line falling back, a lure draws a holding line out, a holding line stops a push. */
export const CALL_BEATS: Record<Call, readonly [Call]> = { push: ['lure'], lure: ['hold'], hold: ['push'] };

/** 1 = `a` beats `b`, -1 = `b` beats `a`, 0 = neither. */
export const clash = <T extends string>(beats: Record<T, readonly T[]>, a: T, b: T): 1 | 0 | -1 => (beats[a].includes(b) ? 1 : beats[b].includes(a) ? -1 : 0);

const pickOf = <T>(items: readonly T[], rand: () => number): T => items[Math.min(items.length - 1, Math.floor(rand() * items.length))]!;

/** The choices that do best against how often each of the other side's moves is expected. */
export function bestAnswers<T extends string>(beats: Record<T, readonly T[]>, mine: readonly T[], expected: Partial<Record<T, number>>): T[] {
  const worth = (m: T): number => (Object.entries(expected) as [T, number][]).reduce((n, [x, w]) => n + clash(beats, m, x) * w, 0);
  const top = Math.max(...mine.map(worth));
  return mine.filter((m) => worth(m) === top);
}

const count = <T extends string>(items: readonly T[]): Partial<Record<T, number>> => {
  const out: Partial<Record<T, number>> = {};
  for (const x of items) out[x] = (out[x] ?? 0) + 1;
  return out;
};

/** The rival's next move: with chance `wit` it plays against the habits shown so far, otherwise anything goes. */
export function rivalMove(past: readonly Move[], wit: number, rand: () => number): Move {
  const reads = past.length > 0 && rand() < wit;
  return pickOf(reads ? bestAnswers(MOVE_BEATS, MOVES, count(past)) : MOVES, rand);
}

/** What the rival's bearing suggests: two moves, one of them the real one with chance `truth`. */
export function rivalTell(real: Move, truth: number, rand: () => number): [Move, Move] {
  const others = MOVES.filter((m) => m !== real), a = pickOf(others, rand);
  const b = rand() < truth ? real : pickOf(others.filter((m) => m !== a), rand);
  return MOVES.indexOf(a) < MOVES.indexOf(b) ? [a, b] : [b, a];
}

/** What their captain calls, knowing (like us) what both sides have left. */
export function rivalCall(left: readonly Call[], ours: readonly Call[], wit: number, rand: () => number): Call {
  return pickOf(rand() < wit ? bestAnswers(CALL_BEATS, [...new Set(left)], count(ours)) : left, rand);
}

/** Rounds ahead at the end, as a share of `full`; a lost or level match earns nothing. */
export const margin = (won: number, lost: number, full: number): number => Math.max(0, Math.min(1, (won - lost) / full));
