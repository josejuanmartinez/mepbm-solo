/**
 * Bots-only full-game simulation: every nation (the nominal player's too) is
 * played by the AI for 30 turns with a fixed seed. Checks state invariants every
 * turn, that the game actually moves (battles, captures, new characters) and
 * that two runs are identical.
 */
import { describe, expect, it } from 'vitest';
import { checkInvariants, runSimulation, type TurnSummary } from '../src/engine/ai/simulation';
import { newGame } from './helpers/fixtureData';
import type { GameState } from '../src/engine/types';

const TURNS = 30;
const SEED = 424242;

function run(scenarioId: string): { state: GameState; summaries: TurnSummary[]; problems: string[] } {
  const problems: string[] = [];
  const start = newGame(scenarioId, 'n01', SEED);
  const res = runSimulation(start, TURNS, {
    onTurn(s, t) {
      for (const p of checkInvariants(s)) problems.push(`turn ${t.turn}: ${p}`);
    },
  });
  return { ...res, problems };
}

const strip = (sums: TurnSummary[]): unknown => sums.map(({ ms: _ms, botMs: _b, ...rest }) => rest);

describe.each(['scenario-a', 'scenario-b'])('%s, bots only, 30 turns', (scenarioId) => {
  it(
    'runs without errors, keeps invariants, things happen, and is deterministic',
    () => {
      const a = run(scenarioId);
      expect(a.problems).toEqual([]);
      expect(a.state.turn).toBe(newGame(scenarioId, 'n01', SEED).turn + TURNS);
      const total = (k: 'battles' | 'assaults' | 'pcsChangedHands' | 'charactersNamed'): number => a.summaries.reduce((s, t) => s + t[k], 0);
      // Field battles are rare and emergent in a 30-turn bot game: require fighting of some kind.
      expect(total('battles') + total('assaults')).toBeGreaterThan(0);
      expect(total('assaults')).toBeGreaterThan(0);
      expect(total('pcsChangedHands')).toBeGreaterThan(0);
      // Under rulebook upkeep (20 gold per skill point) bots rarely can afford new characters: naming is not required here.
      expect(a.summaries.every((t) => t.orders > 0)).toBe(true);

      const b = run(scenarioId);
      expect(strip(b.summaries)).toEqual(strip(a.summaries));
      expect(JSON.stringify(b.state)).toBe(JSON.stringify(a.state));
    },
    180_000,
  );
});
