/**
 * Typed access to data/rules.json. The JSON is imported statically (bundled by
 * Vite, read natively by Vitest). Use `validateRules` for user-supplied rule sets.
 */
import rulesJson from '../../data/rules.json';
import { PC_SIZES, RANK_KINDS, TERRAINS, TROOP_TYPES, type RulesConfig } from './types';

/** Throws an Error listing every missing/invalid key. Returns the input typed. */
export function validateRules(raw: unknown): RulesConfig {
  const errors: string[] = [];
  const r = raw as Record<string, any>;
  const need = (path: string, ok: boolean): void => {
    if (!ok) errors.push(path);
  };
  const isNum = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v);
  const obj = (v: unknown): boolean => typeof v === 'object' && v !== null;

  need('version', typeof r?.version === 'string');
  for (const section of ['movement', 'production', 'troops', 'combat', 'limits', 'characters', 'visibility']) {
    need(section, obj(r?.[section]));
  }
  if (errors.length === 0) {
    for (const t of TERRAINS) {
      const c = r.movement.characterCost?.[t];
      const a = r.movement.armyCost?.[t];
      need(`movement.characterCost.${t}`, c === null || isNum(c));
      need(`movement.armyCost.${t}`, a === null || isNum(a));
    }
    for (const k of ['characterPoints', 'armyPoints', 'cavalryArmyPoints', 'roadMultiplier', 'riverCrossingCost', 'navalPoints']) {
      need(`movement.${k}`, isNum(r.movement[k]));
    }
    for (const s of PC_SIZES) {
      need(`production.goldBySize.${s}`, isNum(r.production.goldBySize?.[s]));
      need(`production.resourcesBySize.${s}`, obj(r.production.resourcesBySize?.[s]));
      need(`troops.maxRecruitBySize.${s}`, isNum(r.troops.maxRecruitBySize?.[s]));
      need(`visibility.pcSight.${s}`, isNum(r.visibility.pcSight?.[s]));
    }
    for (const t of TROOP_TYPES) {
      need(`troops.cost.${t}.gold`, isNum(r.troops.cost?.[t]?.gold));
      need(`troops.upkeep.${t}`, isNum(r.troops.upkeep?.[t]?.gold) && isNum(r.troops.upkeep?.[t]?.food));
      need(`combat.attack.${t}`, isNum(r.combat.attack?.[t]));
      need(`combat.defense.${t}`, isNum(r.combat.defense?.[t]));
    }
    for (const k of RANK_KINDS) need(`characters.xpPerSuccess.${k}`, isNum(r.characters.xpPerSuccess?.[k]));
    for (const k of ['maxCharactersPerNation', 'ordersPerCharacter', 'maxNewCharactersPerTurn']) {
      need(`limits.${k}`, isNum(r.limits[k]));
    }
  }
  if (errors.length > 0) throw new Error(`Invalid rules config; bad/missing: ${errors.join(', ')}`);
  return raw as RulesConfig;
}

/** Default rule set shipped in data/rules.json. Treat as read-only. */
export const RULES: Readonly<RulesConfig> = validateRules(rulesJson);
