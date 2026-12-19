import { nationSide } from './odds';
import type { Fortification, GameState, NationId, Resources, RulesConfig, TroopType } from './types';
import { RULES } from './rules';

export function darkBenefits(state: GameState, id: NationId): boolean {
  return !!state.balancedDarkServants && nationSide(state,id) === 'dark';
}

/**
 * Multiplier on a nation's troop gold upkeep: 0 in the simplified army economy; otherwise the
 * difficulty discount (rules.troops.upkeepDiscountPercent) and the balanced Dark Servants' 25% off.
 */
export function armyUpkeepFactor(state: GameState, id: NationId, rules: RulesConfig = RULES): number {
  const eco = state.armyEconomy;
  if (eco?.simplified) return 0;
  const d = eco ? rules.troops.upkeepDiscountPercent[eco.difficulty] : undefined;
  const off = d ? (id === state.playerNationId ? d.player : d.others) : 0;
  return (darkBenefits(state,id) ? 0.75 : 1) * (100 - off) / 100;
}

/** Fortification upkeep multiplier: none under the simplified army economy, else the difficulty discount. */
export function fortUpkeepFactor(state: GameState, id: NationId, rules: RulesConfig = RULES): number {
  const eco = state.armyEconomy;
  if (eco?.simplified) return 0;
  const d = eco ? rules.troops.upkeepDiscountPercent[eco.difficulty] : undefined;
  const off = d ? (id === state.playerNationId ? d.player : d.others) : 0;
  return (100 - off) / 100;
}

/** Resources (besides gold) to build a fortification level: only under the simplified army economy. */
export function fortResources(state: GameState, rules: RulesConfig, level: Fortification): Partial<Resources> {
  return state.armyEconomy?.simplified ? rules.emissary.fortify.simplifiedResources[level] : {};
}

/** What one troop of a type costs to raise under the game's army economy. */
export function troopUnitCost(state: GameState, rules: RulesConfig, type: TroopType): { gold: number } & Partial<Resources> {
  return state.armyEconomy?.simplified ? rules.troops.simplifiedCost[type] : rules.troops.cost[type];
}

// Apply once after constructing a fresh world. Save files already contain the extra troops.
export function balanceDarkServants(state: GameState): void {
  if (state.balancedDarkServants) return;
  state.balancedDarkServants = true;
  for (const army of Object.values(state.armies)) {
    if (!darkBenefits(state,army.nationId)) continue;
    for (const stack of Object.values(army.troops)) if (stack) stack.count = Math.round(stack.count * 1.25);
  }
}
