/**
 * Passive artifact effects (the F2 effect schema) as they apply to a character.
 * An artifact's effects count only if the holder's nation may use it (`usableBy`
 * against the nation's alliance, or its committed side for neutrals) and the
 * holder meets its `requiredRank` (base ranks, without bonuses).
 */
import type { Character, Effect, EffectType, GameState, RankKind } from './types';

/** Effects of all usable artifacts the character holds. */
export function characterEffects(state: GameState, c: Character): Effect[] {
  const nation = state.nations[c.nationId];
  const out: Effect[] = [];
  for (const id of c.artifacts) {
    const a = state.artifacts[id];
    if (!a) continue;
    if (a.usableBy && nation) {
      const ok = a.usableBy.includes(nation.alliance) || (nation.committedAlliance !== undefined && a.usableBy.includes(nation.committedAlliance));
      if (!ok) continue;
    }
    if (a.requiredRank && (c.ranks[a.requiredRank.kind] ?? 0) < a.requiredRank.min) continue;
    out.push(...a.effects);
  }
  return out;
}

/** Sum of `amount` over effects of one type (combatBonus, defenseBonus, challengeBonus, ...). */
export function sumEffect(effects: readonly Effect[], type: EffectType): number {
  let n = 0;
  for (const e of effects) if (e.type === type && 'amount' in e) n += e.amount;
  return n;
}

/** Rank including artifact rankBonus effects. */
export function effectiveRank(state: GameState, c: Character, kind: RankKind): number {
  let r = c.ranks[kind] ?? 0;
  for (const e of characterEffects(state, c)) if (e.type === 'rankBonus' && e.rank === kind) r += e.amount;
  return r;
}
