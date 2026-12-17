/**
 * Small shared helpers for character-action odds (emissary, agent, mage orders).
 * All numbers come from rules.json; these just combine them.
 */
import type { CommittedAlliance, GameState, NationId } from './types';

/** Round and clamp a success chance to [min, max] percent. */
export function clampChance(v: number, min: number, max: number): number {
  return Math.round(Math.max(min, Math.min(max, v)));
}

/** chance = base + rank * rankFactor + bonus - difficulty, clamped. */
export function actionChance(base: number, rank: number, rankFactor: number, difficulty: number, min: number, max: number, bonus = 0): number {
  return clampChance(base + rank * rankFactor + bonus - difficulty, min, max);
}

/** Reduce a chance by a protection percent (0..100). */
export function applyProtection(chance: number, protection: number): number {
  return Math.round((chance * (100 - Math.max(0, Math.min(100, protection)))) / 100);
}

/** The side a nation fights for: its alliance, or a neutral's committed side; null for uncommitted neutrals. */
export function nationSide(state: GameState, nationId: NationId): CommittedAlliance | null {
  const n = state.nations[nationId];
  if (!n) return null;
  if (n.alliance === 'free' || n.alliance === 'dark') return n.alliance;
  return n.committedAlliance ?? null;
}
