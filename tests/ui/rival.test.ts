import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/engine/rng';
import { lineOf } from '../../src/ui/minigames/battle';
import { stack } from '../helpers/world';
import { bestAnswers, clash, margin, MOVE_BEATS, MOVES, rivalMove, rivalTell, rivalCall, CALL_BEATS, CALLS, type Move, type Call } from '../../src/ui/minigames/rival';

const dice = (seed: number) => { const r = createRng(seed); return () => r.next(); };

describe('hidden-choice games', () => {
  it('every choice wins and loses equally often', () => {
    for (const a of MOVES) expect(MOVES.map((b) => clash(MOVE_BEATS, a, b)).sort()).toEqual([-1, -1, 0, 1, 1]);
    for (const a of CALLS) expect(CALLS.map((b) => clash(CALL_BEATS, a, b)).sort()).toEqual([-1, 0, 1]);
  });

  /** Share of duels won and mean score over many duels with a way of choosing. */
  const duels = (choose: (tell: [Move, Move], rand: () => number) => Move) => {
    let wins = 0, losses = 0;
    for (let seed = 1; seed <= 2000; seed++) {
      const rand = dice(seed), past: Move[] = [];
      let won = 0, lost = 0;
      for (let i = 0; i < 7 && won < 3 && lost < 3; i++) {
        const theirs = rivalMove(past, .4, rand), mine = choose(rivalTell(theirs, .65, rand), rand), out = clash(MOVE_BEATS, mine, theirs);
        past.push(mine);
        if (out > 0) won++; else if (out < 0) lost++;
      }
      if (margin(won, lost, 3) > 0) wins++; else losses++;
    }
    return wins / (wins + losses);
  };
  it('a duel can be lost: guessing loses about half, reading the rival helps, nothing is certain', () => {
    const guess = duels((_, rand) => MOVES[Math.floor(rand() * 5)]!), stubborn = duels(() => 'high');
    const read = duels(([x, y], rand) => { const best = bestAnswers(MOVE_BEATS, MOVES, { [x]: 1, [y]: 1 }); return best[Math.floor(rand() * best.length)]!; });
    expect(guess).toBeGreaterThan(.3); expect(guess).toBeLessThan(.55);
    expect(stubborn).toBeLessThan(guess - .1);
    expect(read).toBeGreaterThan(guess + .1); expect(read).toBeLessThan(.9);
  });

  it('a captain only makes calls that are left', () => {
    const rand = dice(9), left: Call[] = ['hold', 'hold', 'push'];
    for (let i = 0; i < 200; i++) expect(left).toContain(rivalCall(left, ['lure'], .5, rand));
  });

  it('the battle line shows only troops the army has, in their shares', () => {
    expect(new Set(lineOf({ troops: { heavyInf: stack(800) } }))).toEqual(new Set(['heavyInf']));
    expect(lineOf({ troops: { heavyInf: stack(600), archers: stack(400) } })).toEqual(['heavyInf', 'heavyInf', 'heavyInf', 'archers', 'archers']);
    expect(new Set(lineOf({ troops: { lightCav: stack(300) } }))).toEqual(new Set(['lightCav']));
  });
});
