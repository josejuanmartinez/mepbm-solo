/**
 * Pure view-model helpers for the Nation / Characters / Armies tabs.
 */
import { darkBenefits } from '../../engine/balance';
import { armyFoodNeed } from '../../engine/army';
import { nationIncome, nationUpkeep, pcProduction, taxLoyaltyDelta } from '../../engine/economy';
import { hexLabel } from '../../engine/hex';
import { characterLimitForTurn, RULES } from '../../engine/rules';
import { armyTroopCount } from '../../engine/state';
import { RESOURCE_KINDS, TROOP_TYPES, type Alliance, type Army, type Character, type GameState, type NationId, type PopulationCenter, type ResourceKind, type RulesConfig } from '../../engine/types';

export const ALLIANCE_LABELS: Record<Alliance, string> = { free: 'Free People', dark: 'Dark Servants', neutral: 'Neutral' };

export function showMapCharacter(c: Character, viewer: NationId): boolean {
  return c.nationId === viewer && c.status !== 'dead';
}

export function hasWarships(army?: Pick<Army, 'navy'>): boolean {
  return (army?.navy?.warships ?? 0) > 0;
}

export function armySide(state: GameState, nationId: NationId): Alliance {
  const n = state.nations[nationId];
  return n?.committedAlliance ?? n?.alliance ?? 'neutral';
}

export const RELATION_LABELS: Record<number, string> = { [-2]: 'Hated', [-1]: 'Disliked', 0: 'Neutral', 1: 'Tolerant', 2: 'Friendly' };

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
  /** The part of the income that comes from gold mines. */
  mined: number;
  upkeep: number;
  /** Upkeep by item (rulebook H-2). */
  upkeepParts: Record<'characters' | 'troops' | 'ships' | 'fortifications' | 'docks', number>;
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
    mined: inc.mined,
    upkeep: up.gold,
    upkeepParts: { characters: up.characters, troops: up.armies, ships: up.navy, fortifications: up.fortifications, docks: up.docks },
    net: inc.gold - up.gold,
    resourcesIncome: { ...inc.resources },
    loyaltyDelta: n ? (() => {
      const d = taxLoyaltyDelta(n.taxRate, rules);
      return d < 0 && darkBenefits(state, nationId) ? Math.round((d * rules.economy.balancedDarkTaxLoyaltyFactorPercent) / 100) : d;
    })() : 0,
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

/** Tooltip for a troop type: attack (strength) and defence (constitution) per troop, best and worst tactics. */
export function troopTitle(t: (typeof TROOP_TYPES)[number], rules: RulesConfig = RULES): string {
  const c = rules.combat.troops[t], tac = rules.combat.troopTactics[t];
  const name = (x: string): string => x.replace(/_/g, ' ');
  return `${TROOP_LABELS[t]}: attack ${c.strength}, defence ${c.constitution} per troop. Best tactic ${name(tac.best)}, worst ${name(tac.worst)}.`;
}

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

/** One own PC's stores and expected change next turn (production minus food eaten by armies there). */
export interface PcStoreRow {
  pc: PopulationCenter;
  stores: Record<ResourceKind, number>;
  /** Expected change per resource next turn (+production, -army rations eaten there). */
  change: Record<ResourceKind, number>;
}

/** Stores of every own PC (capital first, then by name). */
export function storesByPc(state: GameState, nationId: NationId, rules: RulesConfig): PcStoreRow[] {
  const nation = state.nations[nationId];
  const rows: PcStoreRow[] = [];
  for (const pc of Object.values(state.pcs)) {
    if (pc.nationId !== nationId) continue;
    const prod = pcProduction(state, pc, nation?.taxRate ?? 0, rules).resources;
    const stores = {} as Record<ResourceKind, number>;
    const change = {} as Record<ResourceKind, number>;
    for (const k of RESOURCE_KINDS) {
      stores[k] = pc.stores?.[k] ?? 0;
      change[k] = prod[k];
    }
    for (const a of Object.values(state.armies)) if (a.nationId === nationId && a.hex === pc.hex) change.food -= armyFoodNeed(a, rules);
    rows.push({ pc, stores, change });
  }
  return rows.sort((a, b) => Number(b.pc.capital) - Number(a.pc.capital) || a.pc.name.localeCompare(b.pc.name));
}
