/**
 * Minigames the player may play once the orders are sealed, before the turn resolves (encounters: while replying). The interface plays them and stores the result (0-1) in
 * `state.feats`; the engine only adds a small bonus from it (`rules.minigames`). No result, no bonus: skipping
 * or losing never costs anything, and bots do not play. Results last for one turn.
 */
import type { Encounter, GameState, RulesConfig } from './types';

/** Kinds whose result changes the odds of an order. */
export type FeatKind = 'battle' | 'duel' | 'research' | 'find' | 'guardian';
/** Kinds whose result only helps the player choose (hints, dragon signs seen). */
export type HintKind = 'riddle' | 'site' | 'trail' | 'signs';

/** `who` = the character playing; `target` = opponent or spell when the bonus belongs to just that one. */
export const featKey = (kind: FeatKind | HintKind, who: string, target = ''): string => [kind, who, target].join('|');

export const featOf = (state: Pick<GameState, 'feats'>, key: string): number | undefined => state.feats?.[key];

/** Percentage points (or percent of strength) earned: the kind's maximum times the share won. */
export function featBonus(state: Pick<GameState, 'feats'>, rules: RulesConfig, kind: FeatKind, who: string, target = ''): number {
  const share = Math.max(0, Math.min(1, state.feats?.[featKey(kind, who, target)] ?? 0));
  return Math.round(rules.minigames[kind] * share);
}

export const DRAGON_MOODS = ['proud', 'greedy', 'sleepy'] as const;
export type DragonMood = (typeof DRAGON_MOODS)[number];
/** The reply each mood is open to. */
export const MOOD_REPLY: Record<DragonMood, NonNullable<Encounter['response']>> = { proud: 'recruit', greedy: 'offer', sleepy: 'fight' };

/** A dragon's mood: fixed for the encounter, read from its signs, never told outright. */
export function dragonMood(e: Pick<Encounter, 'hex' | 'index'>): DragonMood {
  let n = 7;
  for (const ch of `${e.hex}#${e.index}`) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return DRAGON_MOODS[n % DRAGON_MOODS.length]!;
}

/** Bonus chance when the reply suits the dragon's mood. */
export const moodBonus = (e: Encounter, response: Encounter['response'], rules: RulesConfig): number =>
  response && MOOD_REPLY[dragonMood(e)] === response ? rules.minigames.dragon : 0;
