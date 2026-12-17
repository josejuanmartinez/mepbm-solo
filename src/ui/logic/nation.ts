/**
 * Pure view-model helpers for the Nation / Characters / Armies tabs.
 */
import { armyFoodNeed } from '../../engine/army';
import { nationIncome, nationUpkeep, taxLoyaltyDelta } from '../../engine/economy';
import { hexLabel } from '../../engine/hex';
import { characterLimitForTurn } from '../../engine/rules';
import { armyTroopCount } from '../../engine/state';
import { TROOP_TYPES, type Alliance, type Army, type Character, type GameState, type NationId, type RulesConfig } from '../../engine/types';

export const ALLIANCE_LABELS: Record<Alliance, string> = { free: 'Free', dark: 'Dark', neutral: 'Neutral' };

export const RELATION_LABELS: Record<number, string> = { [-2]: 'Hated', [-1]: 'Disliked', 0: 'Neutral', 1: 'Friendly', 2: 'Allied' };

export function allianceText(n: { alliance: Alliance; committedAlliance?: Alliance }): string {
  if (n.alliance === 'neutral' && n.committedAlliance) return `Neutral → ${ALLIANCE_LABELS[n.committedAlliance]}`;
  return ALLIANCE_LABELS[n.alliance];
}

export interface RelationRow {
  nationId: NationId;
  name: string;
  color: string;
  alliance: string;
  /** Our relation toward them, and theirs toward us. */
  ours: number;
  theirs: number;
  eliminated: boolean;
}

export function relationRows(state: GameState, nationId: NationId): RelationRow[] {
  const me = state.nations[nationId];
  if (!me) return [];
  return Object.values(state.nations)
    .filter((n) => n.id !== nationId)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((n) => ({
      nationId: n.id,
      name: n.name,
      color: n.color,
      alliance: allianceText(n),
      ours: me.relations[n.id] ?? 0,
      theirs: n.relations[nationId] ?? 0,
      eliminated: n.eliminated,
    }));
}

export interface EconomyForecast {
  income: number;
  upkeep: number;
  net: number;
  resourcesIncome: Record<string, number>;
  loyaltyDelta: number;
  armyFoodNeed: number;
  characterCount: number;
  characterLimit: number;
}

export function economyForecast(state: GameState, nationId: NationId, rules: RulesConfig): EconomyForecast {
  const n = state.nations[nationId];
  const inc = nationIncome(state, nationId, rules);
  const up = nationUpkeep(state, nationId, rules);
  const chars = Object.values(state.characters).filter((c) => c.nationId === nationId && c.status !== 'dead').length;
  let food = 0;
  for (const a of Object.values(state.armies)) if (a.nationId === nationId) food += armyFoodNeed(a, rules);
  return {
    income: inc.gold,
    upkeep: up.gold,
    net: inc.gold - up.gold,
    resourcesIncome: { ...inc.resources },
    loyaltyDelta: n ? taxLoyaltyDelta(n.taxRate, rules) : 0,
    armyFoodNeed: food,
    characterCount: chars,
    characterLimit: characterLimitForTurn(rules, state.turn),
  };
}

/** Victory points summed per alliance (neutrals count for their committed side when set). */
export function victoryByAlliance(state: GameState): Record<Alliance, number> {
  const out: Record<Alliance, number> = { free: 0, dark: 0, neutral: 0 };
  for (const n of Object.values(state.nations)) out[n.committedAlliance ?? n.alliance] += n.victoryPoints;
  return out;
}

/** "C60 A10 E0 M30" — only non-zero ranks (or "—"). */
export function rankText(c: Character): string {
  const parts: string[] = [];
  if (c.ranks.command) parts.push(`C${c.ranks.command}`);
  if (c.ranks.agent) parts.push(`A${c.ranks.agent}`);
  if (c.ranks.emissary) parts.push(`E${c.ranks.emissary}`);
  if (c.ranks.mage) parts.push(`M${c.ranks.mage}`);
  return parts.join(' ') || '—';
}

export const TROOP_LABELS: Record<(typeof TROOP_TYPES)[number], string> = {
  heavyCav: 'Heavy cavalry',
  lightCav: 'Light cavalry',
  heavyInf: 'Heavy infantry',
  lightInf: 'Light infantry',
  archers: 'Archers',
  levies: 'Levies',
};

export const TROOP_SHORT: Record<(typeof TROOP_TYPES)[number], string> = {
  heavyCav: 'HC',
  lightCav: 'LC',
  heavyInf: 'HI',
  lightInf: 'LI',
  archers: 'AR',
  levies: 'LV',
};

/** "HC 200 · LI 500" */
export function troopSummary(a: Army): string {
  const parts = TROOP_TYPES.filter((t) => (a.troops[t]?.count ?? 0) > 0).map((t) => `${TROOP_SHORT[t]} ${a.troops[t]!.count}`);
  return parts.join(' · ') || 'no troops';
}

export function armyLine(state: GameState, a: Army, rules: RulesConfig): { total: number; troops: string; commander: string; where: string; foodTurns: number | null } {
  const need = armyFoodNeed(a, rules);
  return {
    total: armyTroopCount(a),
    troops: troopSummary(a),
    commander: state.characters[a.commanderId]?.name ?? '—',
    where: hexLabel(a.hex),
    foodTurns: need > 0 ? Math.floor(a.food / need) : null,
  };
}
