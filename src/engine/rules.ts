/**
 * Typed access to data/rules.json. The JSON is imported statically (bundled by
 * Vite, read natively by Vitest). Use `validateRules` for user-supplied rule sets.
 */
import rulesJson from '../../data/rules.json';
import { AI_DIFFICULTIES, AI_PERSONALITIES, FORTIFICATIONS, PC_SIZES, RANK_KINDS, RESOURCE_KINDS, TACTICS, TERRAINS, TROOP_TYPES, type RulesConfig } from './types';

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
  for (const section of ['movement', 'production', 'troops', 'command', 'combat', 'limits', 'characters', 'visibility', 'setup', 'economy', 'market', 'emissary', 'agent', 'magic', 'ai']) {
    need(section, obj(r?.[section]));
  }
  if (errors.length === 0) {
    for (const t of TERRAINS) {
      const c = r.movement.characterCost?.[t];
      const a = r.movement.armyCost?.[t];
      need(`movement.characterCost.${t}`, c === null || isNum(c));
      need(`movement.armyCost.${t}`, a === null || isNum(a));
    }
    for (const k of [
      'characterPoints', 'armyPoints', 'cavalryArmyPoints', 'roadMultiplier', 'riverCrossingCost', 'navalPoints', 'slowArmyPoints',
      'forcedMarchPercent', 'forcedMarchMoraleLoss', 'forcedMarchFoodPercent', 'hostileRelationMax', 'fortPassageMinRelation',
      'dockAccessMinRelation', 'navyPoints', 'transportCapacity',
    ]) {
      need(`movement.${k}`, isNum(r.movement[k]));
    }
    need('movement.navalPoints', isNum(r.movement.navalPoints) && r.movement.navalPoints > 0);
    const troopList = (v: unknown): boolean => Array.isArray(v) && v.every((t) => (TROOP_TYPES as readonly unknown[]).includes(t));
    need('movement.cavalryTroopTypes', troopList(r.movement.cavalryTroopTypes));
    need('movement.slowTroopTypes', troopList(r.movement.slowTroopTypes));
    need('movement.coastLanding', typeof r.movement.coastLanding === 'boolean');
    const c = r.command;
    for (const k of ['minCommandRank', 'trainGain', 'trainMax', 'trainCostGold', 'equipGain', 'equipMax', 'foodCarryPerTroop', 'fedMoraleGain', 'fedMoraleCap']) {
      need(`command.${k}`, isNum(c[k]));
    }
    need('command.createArmyMinPcSize', (PC_SIZES as readonly unknown[]).includes(c.createArmyMinPcSize));
    for (const t of TROOP_TYPES) {
      const st = c.recruitStats?.[t];
      need(`command.recruitStats.${t}`, isNum(st?.training) && isNum(st?.weapons) && isNum(st?.armor));
    }
    for (const k of ['weapons', 'armor']) need(`command.equipCost.${k}.gold`, isNum(c.equipCost?.[k]?.gold));
    for (const k of ['warships', 'transports']) need(`command.shipCost.${k}.gold`, isNum(c.shipCost?.[k]?.gold));
    for (const k of ['none', 'port', 'harbor']) need(`command.maxShipsByDocks.${k}`, isNum(c.maxShipsByDocks?.[k]));
    need('visibility.armyEstimateRounding', isNum(r.visibility.armyEstimateRounding) && r.visibility.armyEstimateRounding > 0);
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
    const cb = r.combat;
    for (const k of [
      'trainingWeight', 'weaponsWeight', 'armorWeight', 'pcLoyaltyFactor', 'moraleFactor', 'commandFactor', 'defendBonusPercent',
      'randomMinPercent', 'randomMaxPercent', 'loserCasualties', 'winnerCasualties', 'minCasualties', 'maxCasualties', 'annihilationRatio',
      'moraleLossLoser', 'moraleGainWinner', 'routMorale', 'commanderRisk', 'winnerCharacterRisk', 'destroyedCharacterRisk',
      'characterKillPercent', 'characterCapturePercent', 'woundMin', 'woundMax', 'attackMaxRelation', 'allyMinRelation', 'pcCaptureRatio',
      'pcFortDamage', 'capturedLoyalty', 'razeLoyaltyLoss', 'capitalLossGoldPercent', 'capitalLossLoyalty',
    ]) {
      need(`combat.${k}`, isNum(cb[k]));
    }
    need('combat.randomMaxPercent', isNum(cb.randomMaxPercent) && cb.randomMaxPercent >= cb.randomMinPercent && cb.randomMinPercent > 0);
    need('combat.woundMax', isNum(cb.woundMax) && cb.woundMax >= cb.woundMin);
    need('combat.terrainModifiers', obj(cb.terrainModifiers));
    need('combat.terrainDefense', obj(cb.terrainDefense));
    for (const f of FORTIFICATIONS) {
      need(`combat.fortification.${f}`, isNum(cb.fortification?.[f]));
      need(`combat.fortificationDefensePercent.${f}`, isNum(cb.fortificationDefensePercent?.[f]));
    }
    for (const s of PC_SIZES) need(`combat.pcSizeDefense.${s}`, isNum(cb.pcSizeDefense?.[s]));
    const isTactic = (v: unknown): boolean => (TACTICS as readonly unknown[]).includes(v);
    need('combat.pcTactic', isTactic(cb.pcTactic));
    need('combat.tactics.default', isTactic(cb.tactics?.default));
    for (const a of TACTICS) {
      need(`combat.tactics.casualtyModifier.${a}`, isNum(cb.tactics?.casualtyModifier?.[a]));
      for (const b of TACTICS) need(`combat.tactics.matrix.${a}.${b}`, isNum(cb.tactics?.matrix?.[a]?.[b]));
    }
    need('combat.tactics.terrain', obj(cb.tactics?.terrain));
    const ch = cb.challenge;
    for (const k of [
      'commandWeight', 'agentWeight', 'combatBonusWeight', 'healthWeight', 'randomMinPercent', 'randomMaxPercent', 'killRatio', 'killPercent',
      'woundMin', 'woundMax', 'winnerWoundMin', 'winnerWoundMax',
    ]) {
      need(`combat.challenge.${k}`, isNum(ch?.[k]));
    }
    for (const k of RANK_KINDS) need(`characters.xpPerSuccess.${k}`, isNum(r.characters.xpPerSuccess?.[k]));
    for (const k of ['maxCharactersPerNation', 'ordersPerCharacter', 'championOrdersPerCharacter', 'maxNewCharactersPerTurn']) {
      need(`limits.${k}`, isNum(r.limits[k]));
    }
    const sched = r.limits.characterLimitByTurn;
    need(
      'limits.characterLimitByTurn',
      Array.isArray(sched) &&
        sched.length > 0 &&
        sched.every((e: any, i: number) => isNum(e?.fromTurn) && isNum(e?.max) && (i === 0 || e.fromTurn > sched[i - 1].fromTurn)),
    );
    const isRel = (v: unknown): boolean => v === -2 || v === -1 || v === 0 || v === 1 || v === 2;
    for (const k of ['sameAlliance', 'opposingAlliance', 'withNeutral', 'neutralToNeutral']) {
      need(`setup.relations.${k}`, isRel(r.setup.relations?.[k]));
    }
    for (const k of ['characterHealth', 'characterStealth', 'characterChallenge', 'pcLoyalty', 'armyMorale', 'armyFood', 'victoryPoints', 'spellSuccessBase']) {
      need(`setup.${k}`, isNum(r.setup[k]));
    }
    need('characters.newCharacterRank', isNum(r.characters.newCharacterRank));
    need('characters.nameMinPcSize', (PC_SIZES as readonly unknown[]).includes(r.characters.nameMinPcSize));
    need('characters.nameCost', isNum(r.characters.nameCost));
    const e = r.economy;
    for (const k of [
      'minTaxRate', 'maxTaxRate', 'taxLoyaltyStep', 'characterUpkeep', 'insolvencyLoyaltyLoss', 'insolvencyDesertionPercent',
      'insolvencyMoraleLoss', 'starvationLoyaltyLoss', 'starvationDesertionPercent', 'starvationMoraleLoss',
    ]) {
      need(`economy.${k}`, isNum(e[k]));
    }
    need('economy.taxLoyaltyStep', isNum(e.taxLoyaltyStep) && e.taxLoyaltyStep > 0);
    for (const f of FORTIFICATIONS) need(`economy.fortificationUpkeep.${f}`, isNum(e.fortificationUpkeep?.[f]));
    need('economy.navyUpkeep', isNum(e.navyUpkeep?.warships) && isNum(e.navyUpkeep?.transports));
    const m = r.market;
    for (const k of RESOURCE_KINDS) {
      need(`market.basePrice.${k}`, isNum(m.basePrice?.[k]) && m.basePrice[k] > 0);
      need(`market.targetStock.${k}`, isNum(m.targetStock?.[k]) && m.targetStock[k] > 0);
    }
    for (const k of ['initialStockPercent', 'elasticity', 'stockReversionPercent', 'sellSpreadPercent', 'minPriceFactor', 'maxPriceFactor']) {
      need(`market.${k}`, isNum(m[k]));
    }
    need('market.maxPriceFactor', isNum(m.maxPriceFactor) && m.maxPriceFactor >= m.minPriceFactor && m.minPriceFactor > 0);
    for (const k of ['healPerTurnActive', 'healAtOwnPcBonus', 'healPerTurn', 'maxRank']) need(`characters.${k}`, isNum(r.characters[k]));
    const nums = (path: string, o: any, keys: readonly string[]): void => {
      for (const k of keys) need(`${path}.${k}`, isNum(o?.[k]));
    };
    const bools = (path: string, o: any, keys: readonly string[]): void => {
      for (const k of keys) need(`${path}.${k}`, typeof o?.[k] === 'boolean');
    };
    const table = (path: string, o: any, keys: readonly string[]): void => nums(path, o, keys);
    const odds = ['minRank', 'base'];
    const em = r.emissary;
    nums('emissary', em, ['rankFactor', 'minChance', 'maxChance', 'detectPercent']);
    table('emissary.sizeDifficulty', em.sizeDifficulty, PC_SIZES);
    table('emissary.fortificationDifficulty', em.fortificationDifficulty, FORTIFICATIONS);
    nums('emissary.influence', em.influence, [...odds, 'ownBonus', 'loyaltyFactor', 'gainBase', 'gainPerRank', 'maxLoyalty']);
    nums('emissary.take', em.take, [...odds, 'maxLoyalty', 'loyaltyFactor', 'newLoyalty']);
    bools('emissary.take', em.take, ['allowCapital', 'garrisonBlocks']);
    nums('emissary.camp', em.camp, [...odds, 'cost', 'loyalty', 'minPcDistance']);
    need('emissary.camp.terrains', Array.isArray(em.camp?.terrains) && em.camp.terrains.every((t: unknown) => (TERRAINS as readonly unknown[]).includes(t)));
    nums('emissary.improve', em.improve, [...odds, 'minLoyalty']);
    table('emissary.improve.cost', em.improve?.cost, PC_SIZES);
    nums('emissary.fortify', em.fortify, [...odds, 'minLoyalty']);
    table('emissary.fortify.cost', em.fortify?.cost, FORTIFICATIONS);
    for (const s of PC_SIZES) need(`emissary.fortify.maxBySize.${s}`, (FORTIFICATIONS as readonly unknown[]).includes(em.fortify?.maxBySize?.[s]));
    nums('emissary.dismantle', em.dismantle, odds);
    nums('emissary.recruit', em.recruit, [...odds, 'targetRankFactor']);
    nums('emissary.diplomacy', em.diplomacy, [...odds, 'gainBase', 'gainPerRank', 'relationWeight', 'commitThreshold', 'commitMargin']);
    const ag = r.agent;
    nums('agent', ag, [
      'rankFactor', 'stealthFactor', 'hiddenBonus', 'minChance', 'maxChance', 'maxTargetRelation', 'targetAgentFactor', 'pcLoyaltyFactor',
      'guardFactor', 'guardCaughtBonus', 'caughtKillPercent', 'detectPercent',
    ]);
    bools('agent', ag, ['captivesToCapital']);
    table('agent.fortificationDifficulty', ag.fortificationDifficulty, FORTIFICATIONS);
    const agentAction = [...odds, 'caughtPercent'];
    for (const k of ['scoutHex', 'scoutArea', 'scoutCharacter', 'scoutPc']) nums(`agent.${k}`, ag[k], [...agentAction, 'range']);
    for (const k of ['sabotageFortification', 'sabotageBridge', 'assassinate', 'kidnap', 'rescue', 'hide']) nums(`agent.${k}`, ag[k], agentAction);
    nums('agent.steal', ag.steal, [...agentAction, 'goldPercent']);
    table('agent.steal.maxGoldBySize', ag.steal?.maxGoldBySize, PC_SIZES);
    nums('agent.guard', ag.guard, ['minRank']);
    const mg = r.magic;
    nums('magic', mg, ['rankFactor', 'minChance', 'maxChance', 'targetRange', 'buffDuration', 'maxArtifactsPerCharacter']);
    bools('magic', mg, ['revealExposes']);
    nums('magic.research', mg.research, [...odds, 'rankFactor', 'sameSchoolBonus', 'costGold']);
    nums('magic.locate', mg.locate, [...odds, 'rankFactor']);
    const ai = r.ai;
    for (const d of AI_DIFFICULTIES) {
      nums(`ai.difficulty.${d}`, ai.difficulty?.[d], ['incomeBonusPercent', 'attackRatio', 'optionalOrderPercent', 'maxStrikeArmies']);
      bools(`ai.difficulty.${d}`, ai.difficulty?.[d], ['readEnemyTactics']);
    }
    for (const p of AI_PERSONALITIES) nums(`ai.personality.${p}`, ai.personality?.[p], ['attackRatioFactor', 'recruitSharePercent']);
    nums('ai', ai, [
      'reserveTurns', 'minReserveGold', 'minNetIncomePercent', 'retreatRatio', 'strikeRangeTurns', 'characterRangeTurns', 'minStrikeTroops',
      'armyTargetTroops', 'foodReserveTurns', 'resourceKeep', 'lowLoyalty', 'agentMinChance', 'emissaryMinChance', 'spellMinChance',
    ]);
    nums('ai.tax', ai.tax, ['min', 'max', 'step', 'lowLoyalty', 'highLoyalty']);
    table('ai.roleMix', ai.roleMix, RANK_KINDS);
  }
  if (errors.length > 0) throw new Error(`Invalid rules config; bad/missing: ${errors.join(', ')}`);
  return raw as RulesConfig;
}

/**
 * Character limit for a nation on a given turn (schedule entry with the greatest
 * fromTurn <= turn, capped by maxCharactersPerNation). Captives count toward it.
 */
export function characterLimitForTurn(rules: RulesConfig, turn: number): number {
  const sched = rules.limits.characterLimitByTurn;
  let max = sched[0]?.max ?? rules.limits.maxCharactersPerNation;
  for (const e of sched) if (e.fromTurn <= turn) max = e.max;
  return Math.min(max, rules.limits.maxCharactersPerNation);
}

/** Orders per turn allowed for a character (champions get more). */
export function ordersAllowed(rules: RulesConfig, character: { champion: boolean }): number {
  return character.champion ? rules.limits.championOrdersPerCharacter : rules.limits.ordersPerCharacter;
}

/** Default rule set shipped in data/rules.json. Treat as read-only. */
export const RULES: Readonly<RulesConfig> = validateRules(rulesJson);
