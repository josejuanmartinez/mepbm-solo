/**
 * Pure army helpers: troop bookkeeping, movement allowance, food, naval capacity,
 * new army identities. All numbers come from rules.json.
 */
import { armyTroopCount } from './state';
import { TROOP_TYPES, type Army, type Character, type GameState, type NationId, type RulesConfig, type TroopStack, type TroopType } from './types';

/** Troop types with a positive count, in TROOP_TYPES order. */
export function troopTypesPresent(army: Army): TroopType[] {
  return TROOP_TYPES.filter((t) => (army.troops[t]?.count ?? 0) > 0);
}

/** Land movement points per turn: slow types cap it, cavalry-only armies are faster. */
export function armyLandPoints(army: Army, rules: RulesConfig): number {
  const m = rules.movement;
  const types = troopTypesPresent(army);
  if (types.some((t) => m.slowTroopTypes.includes(t))) return m.slowArmyPoints;
  if (types.length > 0 && types.every((t) => m.cavalryTroopTypes.includes(t))) return m.cavalryArmyPoints;
  return m.armyPoints;
}

/** Food one turn of rations costs this army (troops.upkeep[type].food per unit). */
export function armyFoodNeed(army: Army, rules: RulesConfig): number {
  let n = 0;
  for (const t of TROOP_TYPES) n += (army.troops[t]?.count ?? 0) * rules.troops.upkeep[t].food;
  return n;
}

/** Max food the army can carry. */
export function armyFoodCapacity(army: Army, rules: RulesConfig): number {
  return armyTroopCount(army) * rules.command.foodCarryPerTroop;
}

/** Can the army travel by sea (transports enough for all troops)? */
export function isNavalCapable(army: Army, rules: RulesConfig): boolean {
  const transports = army.navy?.transports ?? 0;
  return transports > 0 && transports * rules.movement.transportCapacity >= armyTroopCount(army);
}

/** Add troops to a stack; quality values become the count-weighted average. */
export function addTroops(army: Army, type: TroopType, count: number, stats: Omit<TroopStack, 'count'>): void {
  if (count <= 0) return;
  const cur = army.troops[type];
  if (!cur || cur.count <= 0) {
    army.troops[type] = { count, training: stats.training, weapons: stats.weapons, armor: stats.armor };
    return;
  }
  const total = cur.count + count;
  const avg = (a: number, b: number): number => Math.round((a * cur.count + b * count) / total);
  army.troops[type] = {
    count: total,
    training: avg(cur.training, stats.training),
    weapons: avg(cur.weapons, stats.weapons),
    armor: avg(cur.armor, stats.armor),
  };
}

/** Remove up to `count` troops of a type; returns the removed stack (count may be lower). */
export function removeTroops(army: Army, type: TroopType, count: number): TroopStack {
  const cur = army.troops[type];
  const n = Math.max(0, Math.min(count, cur?.count ?? 0));
  const out: TroopStack = { count: n, training: cur?.training ?? 0, weapons: cur?.weapons ?? 0, armor: cur?.armor ?? 0 };
  if (cur) {
    cur.count -= n;
    if (cur.count <= 0) delete army.troops[type];
  }
  return out;
}

/** The army a character commands, if any. */
export function commandedArmy(state: GameState, c: Character): Army | undefined {
  const a = c.armyId ? state.armies[c.armyId] : undefined;
  return a && a.commanderId === c.id ? a : undefined;
}

/** Characters attached to an army (commander included), sorted by id. */
export function armyCharacters(state: GameState, armyId: string): Character[] {
  return Object.keys(state.characters)
    .sort()
    .map((id) => state.characters[id]!)
    .filter((c) => c.armyId === armyId && c.status !== 'dead');
}

/**
 * Next free army id + placeholder name for a nation, following the data
 * convention `army<NN><K>` / "Army NN-K" (NN = nation number from "nNN").
 */
export function nextArmyIdentity(state: GameState, nationId: NationId): { id: string; name: string } {
  const m = /^n(\d+)$/.exec(nationId);
  const nn = m ? m[1]! : nationId;
  const prefix = m ? `army${nn}` : `army${nationId}-`;
  for (let k = 1; ; k++) {
    const id = `${prefix}${k}`;
    if (!(id in state.armies)) return { id, name: `Army ${nn}-${k}` };
  }
}

/** Troop count rounded for foreign eyes (at least one rounding step). */
export function estimateTroops(army: Army, rules: RulesConfig): number {
  const r = rules.visibility.armyEstimateRounding;
  return Math.max(r, Math.round(armyTroopCount(army) / r) * r);
}
