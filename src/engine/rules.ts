/**
 * Typed access to data/rules.json. The JSON is imported statically (bundled by
 * Vite, read natively by Vitest). Use `validateRules` for user-supplied rule sets.
 */
import rulesJson from '../../data/rules.json';
import { AI_DIFFICULTIES, AI_PERSONALITIES, FORTIFICATIONS, IVC_KINDS, PC_SIZES, RANK_KINDS, RESOURCE_KINDS, TACTICS, TERRAINS, TROOP_TYPES, VP_CATEGORIES, type RulesConfig } from './types';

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
  for (const section of ['movement', 'production', 'troops', 'command', 'combat', 'limits', 'characters', 'visibility', 'setup', 'economy', 'market', 'emissary', 'agent', 'magic', 'ai', 'victory', 'encounters', 'minigames', 'abilities', 'allegiance']) {
    need(section, obj(r?.[section]));
  }
  if (errors.length === 0) {
    for (const key of ['characterChance','armyChance','dragonChance','riddleChance','guardChance','botSolveChance','dragonTurns','dragonStrength','injury','treasure','morale','food','sight',
      'dragonMeekChance','dragonOfferChance','dragonOfferGold','dragonFightChance','guardianBase','guardianFactor','killChance','bonusRank']) {
      const value = r.encounters[key];
      need('encounters.' + key, Number.isInteger(value) && value >= (key === 'dragonTurns' ? 1 : 0) && (!key.endsWith('Chance') || value <= 100));
    }
    for (const key of ['battle', 'duel', 'research', 'find', 'guardian', 'dragon', 'hints'])
      need('minigames.' + key, Number.isInteger(r.minigames[key]) && r.minigames[key] >= 0 && r.minigames[key] <= 100);
    for (const t of TERRAINS) {
      const c = r.movement.characterCost?.[t];
      const a = r.movement.armyCost?.[t];
      need(`movement.characterCost.${t}`, c === null || isNum(c));
      need(`movement.armyCost.${t}`, a === null || isNum(a));
    }
    for (const k of [
      'characterPoints', 'armyPoints', 'cavalryArmyPoints', 'roadMultiplier', 'riverCrossingCost', 'navalPoints', 'slowArmyPoints',
      'forcedMarchPoints', 'forcedMarchMoraleLoss', 'forcedMarchFoodPercent', 'hostileRelationMax', 'blockRelationMax', 'forcePastRatio', 'overrunRatio', 'fortPassageMinRelation',
      'dockAccessMinRelation', 'navyPoints', 'transportCapacity', 'cavalryCapacity', 'seaRiskPercent', 'shipConstitution',
    ]) {
      need(`movement.${k}`, isNum(r.movement[k]));
    }
    need('movement.navalPoints', isNum(r.movement.navalPoints) && r.movement.navalPoints > 0);
    for (const k of ['transportCapacity','cavalryCapacity','shipConstitution']) need('movement.'+k, Number(r.movement[k]) > 0);
    need('movement.warshipPower', !!r.movement.warshipPower && Object.values(r.movement.warshipPower).every(row =>
      Array.isArray(row) && row.length === 25 && row.every(n => isNum(n) && n > 0)));
    const troopList = (v: unknown): boolean => Array.isArray(v) && v.every((t) => (TROOP_TYPES as readonly unknown[]).includes(t));
    need('movement.cavalryTroopTypes', troopList(r.movement.cavalryTroopTypes));
    need('movement.slowTroopTypes', troopList(r.movement.slowTroopTypes));
    need('movement.coastLanding', typeof r.movement.coastLanding === 'boolean');
    const c = r.command;
    for (const k of ['troops', 'army', 'rankTroops', 'rankArmy'] as const) need(`command.manoeuvres.${k}`, Array.isArray(c.manoeuvres?.[k]) && c.manoeuvres[k].length === 2 && c.manoeuvres[k].every(isNum));
    for (const k of ['minCommandRank', 'trainMax', 'equipGain', 'equipMax', 'foodCarryPerTroop', 'fedMoraleGain', 'fedMoraleCap']) {
      need(`command.${k}`, isNum(c[k]));
    }
    for (const k of ['minRank', 'base', 'rankFactor', 'minChance', 'maxChance']) need(`command.relations.${k}`, isNum(c.relations?.[k]));
    need('command.createArmyMinPcSize', (PC_SIZES as readonly unknown[]).includes(c.createArmyMinPcSize));
    need('command.hireArmy', isNum(c.hireArmy?.minTroops) && c.hireArmy.minTroops >= 1 && isNum(c.hireArmy?.gold) && c.hireArmy.gold >= 0);
    for (const t of TROOP_TYPES) {
      const st = c.recruitStats?.[t];
      need(`command.recruitStats.${t}`, isNum(st?.training) && isNum(st?.weapons) && isNum(st?.armor));
    }
    for (const k of ['weapons', 'armor']) need(`command.equipCost.${k}.gold`, isNum(c.equipCost?.[k]?.gold));
    for (const k of ['warships', 'transports']) need(`command.shipCost.${k}.gold`, isNum(c.shipCost?.[k]?.gold));
    for (const k of ['none', 'port', 'harbor']) need(`command.maxShipsByDocks.${k}`, isNum(c.maxShipsByDocks?.[k]));
    for (const k of ['minorTimber', 'minorGold', 'majorTimber', 'majorGold']) need(`command.bridges.${k}`, isNum(c.bridges?.[k]));
    need('command.bridges.majorNeedsRoad', typeof c.bridges?.majorNeedsRoad === 'boolean');
    need('visibility.armyEstimateRounding', isNum(r.visibility.armyEstimateRounding) && r.visibility.armyEstimateRounding > 0);
    need('visibility.sharedByAlliance', typeof r.visibility.sharedByAlliance === 'boolean');
    need('production.resources', obj(r.production.resources));
    need('production.goldMine', obj(r.production.goldMine) && Object.values(r.production.goldMine).every((v) => isNum(v) && Number(v) >= 0));
    for (const s of PC_SIZES) {
      need(`production.goldBySize.${s}`, isNum(r.production.goldBySize?.[s]));
      need(`production.percentBySize.${s}`, isNum(r.production.percentBySize?.[s]));
      need(`troops.recruitsBySize.${s}`, isNum(r.troops.recruitsBySize?.[s]));
      need(`visibility.pcSight.${s}`, isNum(r.visibility.pcSight?.[s]));
    }
    for (const t of TROOP_TYPES) {
      need(`troops.cost.${t}.gold`, isNum(r.troops.cost?.[t]?.gold));
      need(`troops.simplifiedCost.${t}.gold`, isNum(r.troops.simplifiedCost?.[t]?.gold));
      need(`troops.upkeep.${t}`, isNum(r.troops.upkeep?.[t]?.gold) && isNum(r.troops.upkeep?.[t]?.food));
    }
    const cb = r.combat;
    for (const k of [
      'pcLoyaltyFactor', 'randomMinPercent', 'randomMaxPercent', 'maxRounds', 'nationModifierDefault', 'fortificationConstitutionPerLevel',
      'razeMoraleGain', 'minArmyTroops', 'shieldFloorPercent', 'assaultFailKillPercent', 'winnerCharacterRisk', 'woundMin', 'woundMax',
      'attackMaxRelation', 'allyMinRelation', 'pcCaptureRatio', 'pcFortDamage', 'capturedLoyalty', 'razeLoyaltyLoss',
      'capitalLossGoldPercent', 'capitalLossLoyalty',
    ]) {
      need(`combat.${k}`, isNum(cb[k]));
    }
    need('combat.randomMaxPercent', isNum(cb.randomMaxPercent) && cb.randomMaxPercent >= cb.randomMinPercent && cb.randomMinPercent > 0);
    need('combat.woundMax', isNum(cb.woundMax) && cb.woundMax >= cb.woundMin);
    const isTactic = (v: unknown): boolean => (TACTICS as readonly unknown[]).includes(v);
    for (const t of TROOP_TYPES) {
      need(`combat.troops.${t}`, isNum(cb.troops?.[t]?.strength) && isNum(cb.troops?.[t]?.constitution) && cb.troops[t].constitution > 0);
      need(`combat.troopTerrain.${t}`, obj(cb.troopTerrain?.[t]));
      need(`combat.troopTactics.${t}`, isTactic(cb.troopTactics?.[t]?.best) && isTactic(cb.troopTactics?.[t]?.worst));
    }
    for (const k of ['good', 'average', 'poor']) need(`combat.terrainPerformance.${k}`, isNum(cb.terrainPerformance?.[k]));
    for (const k of ['best', 'worst', 'other']) need(`combat.tacticPerformance.${k}`, isNum(cb.tacticPerformance?.[k]));
    for (const k of ['-2', '-1', '0', '1', '2']) need(`combat.relationEffect.${k}`, isNum(cb.relationEffect?.[k]));
    for (const k of ['capturePercent', 'killPercent', 'woundPercent']) need(`combat.loserFate.${k}`, isNum(cb.loserFate?.[k]));
    for (const f of FORTIFICATIONS) need(`combat.fortification.${f}`, isNum(cb.fortification?.[f]));
    for (const s of PC_SIZES) need(`combat.pcSizeDefense.${s}`, isNum(cb.pcSizeDefense?.[s]));
    need('combat.pcTactic', isTactic(cb.pcTactic));
    need('combat.tactics.default', isTactic(cb.tactics?.default));
    for (const a of TACTICS) {
      need(`combat.tactics.casualtyModifier.${a}`, isNum(cb.tactics?.casualtyModifier?.[a]));
      for (const b of TACTICS) need(`combat.tactics.matrix.${a}.${b}`, isNum(cb.tactics?.matrix?.[a]?.[b]));
    }
    need('combat.tactics.terrain', obj(cb.tactics?.terrain));
    const ch = cb.challenge;
    for (const k of [
      'commandWeight', 'agentWeight', 'healthWeight', 'randomMinPercent', 'randomMaxPercent', 'killRatio', 'killPercent',
      'woundMin', 'woundMax', 'winnerWoundMin', 'winnerWoundMax', 'moraleMin', 'moraleMax', 'rankGainMin', 'rankGainMax',
    ]) {
      need(`combat.challenge.${k}`, isNum(ch?.[k]));
    }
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
    for (const k of ['characterHealth', 'characterStealth', 'characterChallenge', 'pcLoyalty', 'armyMorale', 'armyFood', 'armyFoodTurns', 'victoryPoints', 'spellSuccessBase']) {
      need(`setup.${k}`, isNum(r.setup[k]));
    }
    need('characters.newCharacterRank', isNum(r.characters.newCharacterRank));
    need('characters.nameMinPcSize', (PC_SIZES as readonly unknown[]).includes(r.characters.nameMinPcSize));
    need('characters.nameCost', isNum(r.characters.nameCost));
    need('characters.nameOwnClassCost', isNum(r.characters.nameOwnClassCost));
    const e = r.economy;
    for (const k of [
      'minTaxRate', 'maxTaxRate', 'taxLoyaltyStep', 'characterUpkeepPerSkillPoint', 'insolvencyLoyaltyLoss', 'insolvencyDesertionPercent',
      'insolvencyMoraleLoss', 'starvationLoyaltyLoss', 'starvationDesertionPercent', 'balancedDarkStarvationFactorPercent', 'starvationMoraleLoss',
    ]) {
      need(`economy.${k}`, isNum(e[k]));
    }
    need('economy.localStores', typeof e.localStores === 'boolean');
    need('economy.transport', isNum(e.transport?.feePercent) && e.transport.feePercent >= 0 && e.transport.feePercent < 100 && isNum(e.transport?.hiddenGoldMin));
    need('economy.taxLoyaltyStep', isNum(e.taxLoyaltyStep) && e.taxLoyaltyStep > 0);
    for (const f of FORTIFICATIONS) need(`economy.fortificationUpkeep.${f}`, isNum(e.fortificationUpkeep?.[f]));
    need('economy.forcedTaxRise', typeof e.forcedTaxRise === 'boolean');
    need('economy.spendExpectedIncome', typeof e.spendExpectedIncome === 'boolean');
    need('economy.forcedTaxLoyaltyFactor', isNum(e.forcedTaxLoyaltyFactor));
    need('economy.collapse', ['pcLoyaltyLoss', 'armyMoraleLoss', 'desertionPercent'].every((k) => isNum((e.collapse as Record<string, unknown> | undefined)?.[k])));
    need('economy.balancedDarkTaxLoyaltyFactorPercent', isNum(e.balancedDarkTaxLoyaltyFactorPercent));
    need('economy.docksUpkeep', ['none', 'port', 'harbor'].every((k) => isNum((e.docksUpkeep as Record<string, unknown> | undefined)?.[k])));
    need('economy.navyUpkeep', isNum(e.navyUpkeep?.warships) && isNum(e.navyUpkeep?.transports));
    const m = r.market;
    for (const k of RESOURCE_KINDS) {
      need(`market.basePrice.${k}`, isNum(m.basePrice?.[k]) && m.basePrice[k] > 0);
      need(`market.targetStock.${k}`, isNum(m.targetStock?.[k]) && m.targetStock[k] > 0);
    }
    for (const k of ['initialStockPercent', 'elasticity', 'stockReversionPercent', 'sellSpreadPercent', 'minPriceFactor', 'maxPriceFactor', 'minPrice', 'maxPrice']) {
      need(`market.${k}`, isNum(m[k]));
    }
    need('market.maxPriceFactor', isNum(m.maxPriceFactor) && m.maxPriceFactor >= m.minPriceFactor && m.minPriceFactor > 0);
    need('characters.maxRank', isNum(r.characters.maxRank));
    const nums = (path: string, o: any, keys: readonly string[]): void => {
      for (const k of keys) need(`${path}.${k}`, isNum(o?.[k]));
    };
    const bools = (path: string, o: any, keys: readonly string[]): void => {
      for (const k of keys) need(`${path}.${k}`, typeof o?.[k] === 'boolean');
    };
    const table = (path: string, o: any, keys: readonly string[]): void => nums(path, o, keys);
    const range = (v: unknown): boolean => Array.isArray(v) && v.length === 2 && v.every(isNum) && v[0] <= v[1];
    const odds = ['minRank', 'base'];
    const em = r.emissary;
    nums('emissary', em, ['rankFactor', 'minChance', 'maxChance', 'detectPercent']);
    table('emissary.sizeDifficulty', em.sizeDifficulty, PC_SIZES);
    table('emissary.fortificationDifficulty', em.fortificationDifficulty, FORTIFICATIONS);
    nums('emissary.influence', em.influence, [...odds, 'loyaltyFactor', 'relationFactor', 'maxLoyalty', 'takeoverLoyalty', 'takeoverPercent']);
    for (const k of ['ownLoyalty', 'ownXp', 'otherLoyalty', 'otherXp']) {
      const v = em.influence?.[k];
      need(`emissary.influence.${k}`, Array.isArray(v) && v.length === 2 && v.every(isNum) && v[0] <= v[1]);
    }
    nums('emissary.camp', em.camp, [...odds, 'cost', 'loyalty', 'minPcDistance', 'maxNew']);
    need('emissary.camp.terrains', Array.isArray(em.camp?.terrains) && em.camp.terrains.every((t: unknown) => (TERRAINS as readonly unknown[]).includes(t)));
    nums('emissary.improve', em.improve, [...odds, 'minLoyalty']);
    table('emissary.improve.cost', em.improve?.cost, PC_SIZES);
    nums('emissary.fortify', em.fortify, [...odds, 'minLoyalty']);
    table('emissary.fortify.cost', em.fortify?.cost, FORTIFICATIONS);
    need('emissary.fortify.simplifiedResources', FORTIFICATIONS.every((f) => typeof em.fortify?.simplifiedResources?.[f] === 'object'));
    for (const s of PC_SIZES) need(`emissary.fortify.maxBySize.${s}`, (FORTIFICATIONS as readonly unknown[]).includes(em.fortify?.maxBySize?.[s]));
    nums('emissary.dismantle', em.dismantle, odds);
    nums('emissary.recruit', em.recruit, [...odds, 'targetRankFactor']);
    nums('emissary.diplomacy', em.diplomacy, [...odds, 'gainBase', 'gainPerRank', 'relationWeight', 'commitThreshold', 'commitMargin', 'historyTurns']);
    const ag = r.agent;
    nums('agent', ag, [
      'rankFactor', 'stealthFactor', 'hiddenBonus', 'minChance', 'maxChance', 'maxTargetRelation', 'targetAgentFactor', 'pcLoyaltyFactor',
      'caughtKillPercent', 'detectPercent',
    ]);
    bools('agent', ag, ['captivesToCapital']);
    table('agent.fortificationDifficulty', ag.fortificationDifficulty, FORTIFICATIONS);
    const agentAction = [...odds, 'caughtPercent'];
    for (const k of ['scoutHex', 'scoutArea', 'reconArea', 'scoutCharacter', 'scoutPc']) nums(`agent.${k}`, ag[k], [...agentAction, 'range']);
    for (const k of ['sabotageFortification', 'sabotageBridge', 'assassinate', 'kidnap', 'rescue']) nums(`agent.${k}`, ag[k], agentAction);
    nums('agent.steal', ag.steal, [...agentAction, 'goldPercent', 'alliedCaughtPercent', 'allyStopTurns']);
    need('agent.steal.alliedXp', range(ag.steal?.alliedXp));
    nums('agent.stealArtifact', ag.stealArtifact, agentAction);
    table('agent.steal.maxGoldBySize', ag.steal?.maxGoldBySize, PC_SIZES);
    nums('agent.guard', ag.guard, ['minRank', 'xpMin', 'xpMax', 'rankMultiplier', 'thwartBonus', 'thiefKillPercent', 'thiefCapturePercent', 'injury', 'guardKillPercent', 'guardInjurePercent']);
    const mg = r.magic;
    nums('magic', mg, ['rankFactor', 'minChance', 'maxChance', 'targetRange', 'buffDuration', 'maxArtifactsPerCharacter', 'startingSpellRankStep', 'maxKnownSpells', 'learnSpread', 'challengeDivisor']);
    bools('magic', mg, ['revealExposes']);
    nums('magic.research', mg.research, [...odds, 'rankFactor', 'costGold']);
    nums('magic.research.difficultyRank', mg.research?.difficultyRank, ['easy', 'average', 'hard']);
    nums('magic.castEase', mg.castEase, ['easy', 'average', 'hard']);
    need('magic.secondSpellHealth', range(mg.secondSpellHealth));
    need('magic.castGain', range(mg.castGain));
    need('magic.castGainFailure', range(mg.castGainFailure));
    need('magic.levelStep', isNum(mg.levelStep) && mg.levelStep > 0);
    nums('magic.researchArtifact', mg.researchArtifact, ['perRank', 'min', 'max']);
    nums('magic.conjuredTroops', mg.conjuredTroops, ['training', 'weapons', 'armor']);
    nums('magic.find', mg.find, ['base', 'rankFactor', 'namedBonus', 'droppedBonus', 'powerDivisor']);
    nums('magic.scrying', mg.scrying, ['radius']);
    need('magic.find.terrainPenalty', obj(mg.find?.terrainPenalty));
    nums('magic.hide', mg.hide, ['riddlePercent', 'spiritPercent']);
    need('magic.hide.terrainWeight', obj(mg.hide?.terrainWeight));
    nums('magic.locate', mg.locate, [...odds, 'rankFactor', 'powerPenalty', 'minChance', 'maxChance']);
    const ai = r.ai;
    for (const d of AI_DIFFICULTIES) {
      nums(`ai.difficulty.${d}`, ai.difficulty?.[d], ['incomeBonusPercent', 'attackRatio', 'optionalOrderPercent', 'maxStrikeArmies']);
      bools(`ai.difficulty.${d}`, ai.difficulty?.[d], ['readEnemyTactics']);
    }
    for (const p of AI_PERSONALITIES) nums(`ai.personality.${p}`, ai.personality?.[p], ['attackRatioFactor', 'recruitSharePercent']);
    nums('ai', ai, [
      'reserveTurns', 'minReserveGold', 'minNetIncomePercent', 'minCharactersKept', 'retreatRatio', 'fleeRatio', 'strikeRangeTurns', 'characterRangeTurns', 'minStrikeTroops',
      'armyTargetTroops', 'foodReserveTurns', 'resourceKeep', 'lowLoyalty', 'agentMinChance', 'emissaryMinChance', 'spellMinChance', 'unknownArmyTroops',
      'safetyRatio', 'bridgeThreatRadius', 'emissaryCompany', 'companyRallyTurns', 'curseCompany', 'artifactLeadTurns', 'threatenMinChance',
    ]);
    table('ai.unseenGarrisonPercent', ai.unseenGarrisonPercent, PC_SIZES);
    table('ai.influenceRankBySize', ai.influenceRankBySize, PC_SIZES);
    nums('letters.aid', r.letters.aid, ['chance', 'minGold', 'minGoods', 'maxSharePercent']);
    nums('ai.duels', ai.duels, ['challengeRatio', 'refuseRatio']);
    nums('ai.aid', ai.aid, ['minGift', 'maxSharePercent', 'coverTurns', 'cushion']);
    nums('ai.support', ai.support, ['minTroops', 'enemyRange', 'maxWealthPercent', 'sharePercent', 'maxGift']);
    nums('ai.buyout', ai.buyout, ['everyTurns', 'budgetPercent', 'minParticipants']);
    nums('ai.tax', ai.tax, ['min', 'max', 'emergencyMax', 'step', 'lowLoyalty', 'highLoyalty']);
    table('ai.roleMix', ai.roleMix, RANK_KINDS);
    bools('ai', ai, ['omniscient']);
    const sc = ai.scouting;
    nums('ai.scouting', sc, ['maxScouts', 'minRange', 'maxRange', 'borderWeight', 'enemyBorderWeight', 'siteWeight', 'siteStaleTurns', 'siteRangeTurns']);
    need('ai.scouting.knownSites.alliances', Array.isArray(sc?.knownSites?.alliances));
    need('ai.scouting.knownSites.sizes', Array.isArray(sc?.knownSites?.sizes) && sc.knownSites.sizes.every((x: unknown) => (PC_SIZES as readonly unknown[]).includes(x)));
    need('ai.scouting.knownSites.capitals', typeof sc?.knownSites?.capitals === 'boolean');
    const v = r.victory;
    bools('victory.elimination', v.elimination, ['whenNoPcs', 'whenNoArmies', 'whenNoCharacters']);
    need('victory.elimination', !!v.elimination && (v.elimination.whenNoPcs || v.elimination.whenNoArmies || v.elimination.whenNoCharacters));
    bools('victory', v, ['endOnPlayerElimination']);
    need('victory.oneRing', !!v.oneRing && typeof v.oneRing.artifactId === 'string' && /^\d{4,}$/.test(v.oneRing.hex) && Array.isArray(v.oneRing.scenarios));
    nums('victory.allianceCollapse', v.allianceCollapse, ['pcsPercent', 'capitalsPercent']);
    need('victory.rankPoints', Array.isArray(v.rankPoints) && v.rankPoints.every((x: unknown) => isNum(x)));
    table('victory.categories', v.categories, VP_CATEGORIES);
    table('victory.pcValue', v.pcValue, PC_SIZES);
    nums('victory', v, ['capitalValue']);
    const al = r.allegiance;
    nums('allegiance', al, ['offerChance', 'minTurns', 'cooldown', 'maxOffersPerTurn', 'quietTurns', 'threatRadius', 'extraChance', 'maxExtras']);
    nums('allegiance.gold', al?.gold, ['minPercent', 'maxPercent', 'reserve', 'min']);
    nums('allegiance.resource', al?.resource, ['minPercent', 'maxPercent', 'min']);
    nums('allegiance.ai', al?.ai, ['base', 'powerWeight', 'costWeight', 'minChance', 'maxChance', 'artifactShare']);
    need('allegiance.pcSizes', Array.isArray(al?.pcSizes) && al.pcSizes.every((x: unknown) => (PC_SIZES as readonly unknown[]).includes(x)));
    need('allegiance.resource.kinds', Array.isArray(al?.resource?.kinds) && al.resource.kinds.every((x: unknown) => (RESOURCE_KINDS as readonly unknown[]).includes(x)));
    const ab = r.abilities;
    nums('abilities', ab, ['stealthChance', 'stealthBonus', 'challengeChance', 'challengeBonus']);
    need('abilities.scoutOrders', Array.isArray(ab?.scoutOrders) && Array.isArray(ab?.strikeOrders) && Array.isArray(ab?.secretOrders));
    need('abilities.hardyLoss', [ab?.hardyLoss?.supplied, ab?.hardyLoss?.unsupplied].every((x: unknown) => Array.isArray(x) && x.length === 2 && x.every(isNum)));
    need('characters.healRange', range(r.characters.healRange));
    need('characters.orderXp', !!r.characters.orderXp && Object.values(r.characters.orderXp).every(range));
    for (const k of ['moraleGainWinner', 'commandGainWinner', 'trainingGainWinner', 'spoilsFoodPercent'] as const) need(`combat.${k}`, range(r.combat[k]));
    nums('companies', r.companies, ['minRelation', 'maxMembers']);
    const hs = r.hostages;
    nums('hostages', hs, ['maxPerCharacter', 'maxTotal']);
    nums('hostages.escape', hs?.escape, ['base', 'rankFactor', 'stealthFactor', 'holderFactor', 'minChance', 'maxChance']);
    nums('hostages.interrogate', hs?.interrogate, ['minRank', 'base', 'rankFactor', 'targetFactor']);
    nums('hostages.ai', hs?.ai, ['demandBase', 'demandPerRank', 'payReserve']);
    const ru = r.rumours;
    nums('rumours', ru, ['publicChance', 'publicMax', 'falsePercent', 'falseShift']);
    nums('rumours.uncover', ru?.uncover, ['minRank', 'base', 'rankFactor', 'secretsPerRank', 'focusBase', 'focusRankFactor']);
    need('rumours.secretPcSizes', Array.isArray(ru?.secretPcSizes) && ru.secretPcSizes.every((x: unknown) => (PC_SIZES as readonly unknown[]).includes(x)));
    const sg = r.siege;
    nums('siege', sg, ['minRank', 'base', 'rankFactor', 'troopFactor', 'troopCap', 'defenderFactor', 'minChance', 'maxChance', 'starvationLoyaltyLoss']);
    table('siege.fortification', sg?.fortification, FORTIFICATIONS);
    table('siege.food', sg?.food, PC_SIZES);
    need('siege.xp', range(sg?.xp));
    const th = r.threaten;
    nums('threaten', th, ['minRank', 'base', 'rankFactor', 'troopFactor', 'loyaltyFactor', 'minChance', 'maxChance']);
    table('threaten.force', th?.force, PC_SIZES);
    table('threaten.fortification', th?.fortification, FORTIFICATIONS);
    need('threaten.xp', range(th?.xp));
    nums('letters', r.letters, ['perAllyPerTurn', 'safetyRatio', 'maxTravelTurns', 'willingness', 'busyPenalty']);
    nums('letters.court', r.letters?.court, ['perNeutralPerTurn', 'minOffer', 'goldPerPoint', 'maxGainPerLetter', 'leanPenaltyPercent']);
    nums('letters.court.pcValueBySize', r.letters?.court?.pcValueBySize, ['camp', 'village', 'town', 'major_town', 'city']);
    const iv = v.individual;
    nums('victory.individual', iv, ['count', 'points', 'kills', 'artifactGain', 'pcCandidates', 'characterCandidates']);
    need('victory.individual.repeatable', Array.isArray(iv?.repeatable) && iv.repeatable.every((k: unknown) => (IVC_KINDS as readonly unknown[]).includes(k)));
    for (const a of ['free', 'dark', 'neutral']) table(`victory.individual.weights.${a}`, iv?.weights?.[a as 'free'], IVC_KINDS);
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
