/**
 * Starting nation abilities (data/nation-abilities.json, keyed by campaign year and
 * nation id; magnitudes in rules.abilities). Assigned at setup (Nation.abilities)
 * and consulted by the orders they change:
 *   scoutDouble / scoutBonus / scoutMinRank  agent rank for rules.abilities.scoutOrders
 *                                            (scoutMinRank also lifts the rank requirement)
 *   agentStrikeBonus                         agent rank for rules.abilities.strikeOrders
 *   uncoverSecrets                           any character issues rules.abilities.secretOrders at least at this emissary rank
 *   stormProof                               storms never halt the nation's fleets
 *   newStealth / newChallenge                bonus chance for named characters
 *   nameRank                                 name_character may put up to `max` in that rank
 *   marketTrade                              buy cheaper / sell dearer by `percent`
 *   recruitTraining                          minimum training of new recruits
 *   shipTimber / fortTimber                  ship timber / fortification cost percent
 *   forceMarchNoLoss / forceMarchHardy / foodlessHardy / armyMorale  army morale
 */
import abilityData from '../../data/nation-abilities.json';
import { SCENARIOS } from './data';
import type { GameState, NationAbility, NationAbilityKind, NationId, RankKind, RulesConfig, TroopType } from './types';

type AbilityTable = Record<string, Record<NationId, NationAbility[]>>;
const TABLE = abilityData as unknown as AbilityTable;

/** Campaign year of a scenario id ("1650" -> "1650"). */
export function scenarioYear(scenarioId: string): string | undefined {
  return /(\d{4})$/.exec(scenarioId)?.[1];
}

/** Abilities listed for a nation of a scenario (copy). */
export function scenarioAbilities(scenarioId: string, nationId: NationId): NationAbility[] {
  const year = scenarioYear(scenarioId);
  const list = year ? TABLE[year]?.[nationId] : undefined;
  return list ? (JSON.parse(JSON.stringify(list)) as NationAbility[]) : [];
}

/** Give every nation without abilities its scenario abilities. */
export function assignAbilities(state: GameState): void {
  for (const n of Object.values(state.nations)) {
    if (n.abilities) continue;
    const list = scenarioAbilities(state.scenarioId, n.id);
    if (list.length) n.abilities = list;
  }
}

export function abilitiesOf(state: GameState, nationId: NationId): NationAbility[] {
  return state.nations[nationId]?.abilities ?? [];
}

export function ability<K extends NationAbilityKind>(state: GameState, nationId: NationId, kind: K): Extract<NationAbility, { kind: K }> | undefined {
  return abilitiesOf(state, nationId).find((a) => a.kind === kind) as Extract<NationAbility, { kind: K }> | undefined;
}

export const hasAbility = (state: GameState, nationId: NationId, kind: NationAbilityKind): boolean => !!ability(state, nationId, kind);

/** Agent rank an order works with, after scouting / strike abilities. */
export function abilityAgentRank(state: GameState, nationId: NationId, code: string | undefined, rank: number, rules: RulesConfig): number {
  if (!code) return rank;
  let r = rank;
  if (rules.abilities.scoutOrders.includes(code)) {
    if (hasAbility(state, nationId, 'scoutDouble')) r *= 2;
    r += ability(state, nationId, 'scoutBonus')?.amount ?? 0;
    const min = ability(state, nationId, 'scoutMinRank');
    if (min && rank <= 0) r = Math.max(r, min.rank);
  }
  if (rules.abilities.strikeOrders.includes(code)) r += ability(state, nationId, 'agentStrikeBonus')?.amount ?? 0;
  return r;
}

/** Does an ability waive the rank requirement of an order for a character without that rank? */
export function abilityWaivesRank(state: GameState, nationId: NationId, code: string, kind: RankKind, has: number, rules: RulesConfig): boolean {
  if (kind === 'emissary' && rules.abilities.secretOrders.includes(code)) return has < (ability(state, nationId, 'uncoverSecrets')?.rank ?? 0);
  return (kind === 'agent' || kind === 'command') && has <= 0 && rules.abilities.scoutOrders.includes(code) && hasAbility(state, nationId, 'scoutMinRank');
}

/** Emissary rank Uncover Secrets works with: any character of a nation with the ability counts as at least its rank. */
export function abilitySecretsRank(state: GameState, nationId: NationId, rank: number): number {
  return Math.max(rank, ability(state, nationId, 'uncoverSecrets')?.rank ?? 0);
}

/** Highest starting value name_character may put in a rank. */
export function nameRankMax(state: GameState, nationId: NationId, rank: RankKind, base: number): number {
  const a = abilitiesOf(state, nationId).find((x) => x.kind === 'nameRank' && x.rank === rank) as Extract<NationAbility, { kind: 'nameRank' }> | undefined;
  return a ? Math.max(base, a.max) : base;
}

/** Market multiplier: buying (<1) or selling (>1). */
export function marketFactor(state: GameState, nationId: NationId, side: 'buy' | 'sell'): number {
  const p = ability(state, nationId, 'marketTrade')?.percent ?? 0;
  return side === 'buy' ? 1 - p / 100 : 1 + p / 100;
}

/** Minimum training of new recruits of a troop type. */
export function recruitTrainingFloor(state: GameState, nationId: NationId, type: TroopType): number {
  let best = 0;
  for (const a of abilitiesOf(state, nationId)) if (a.kind === 'recruitTraining' && (!a.troop || a.troop === type)) best = Math.max(best, a.training);
  return best;
}

export function costPercent(state: GameState, nationId: NationId, kind: 'shipTimber' | 'fortTimber'): number {
  return ability(state, nationId, kind)?.percent ?? 100;
}

/** Plain-language description (original wording, no names). */
/** A lost spell's name and list from the scenario's spell reference ("Teleport (Teleport Mastery)"). */
function lostSpellName(n: number, scenarioId?: string): string {
  const ref = scenarioId ? SCENARIOS[scenarioId as keyof typeof SCENARIOS]?.magic?.reference.find((s) => s.id === `js${n}`) : undefined;
  if (!ref) return `spell ${n}`;
  const list = (ref as { list?: string }).list;
  return list ? `${ref.name} (${list} list)` : ref.name;
}

export function abilityText(a: NationAbility, scenarioId?: string): string {
  switch (a.kind) {
    case 'newStealth':
      return 'New characters are more likely to start with a stealth bonus.';
    case 'newChallenge':
      return 'New characters may start with a challenge bonus.';
    case 'scoutDouble':
      return 'Scouting orders work at double the character’s skill rank.';
    case 'scoutBonus':
      return `Scouting orders work at +${a.amount} skill rank.`;
    case 'scoutMinRank':
      return `Any character may scout as if at rank ${a.rank} (if lacking the skill).`;
    case 'agentStrikeBonus':
      return `Assassinations and kidnappings work at +${a.amount} agent rank.`;
    case 'nameRank':
      return `New characters may start with up to ${a.max} ${a.rank} rank.`;
    case 'marketTrade':
      return `Buys from the market ${a.percent}% cheaper and sells ${a.percent}% dearer.`;
    case 'recruitTraining':
      return `New ${a.troop ? troopLabel(a.troop) : ''}recruits start with training ${a.training}.`;
    case 'shipTimber':
      return `Ships cost ${a.percent}% of the usual timber.`;
    case 'fortTimber':
      return `Fortifications cost ${a.percent}% of the usual price.`;
    case 'forceMarchNoLoss':
      return 'Armies force-march without losing morale.';
    case 'forceMarchHardy':
      return 'Armies lose little morale when force-marching.';
    case 'foodlessHardy':
      return 'Armies without food keep their morale.';
    case 'freeArmies':
      return 'Armies are formed at no cost.';
    case 'armyMorale':
      return `New armies start with morale ${a.morale}.`;
    case 'uncoverSecrets':
      return `Any character can uncover secrets as if at emissary rank ${a.rank} (or better, if they are).`;
    case 'stormProof':
      return 'Fleets never suffer from storms at sea (pirates can still stop them).';
    case 'lostSpell':
      return `Mages may research the lost spell ${lostSpellName(a.spell, scenarioId)}.`;
  }
}

function troopLabel(t: TroopType): string {
  return { heavyCav: 'heavy cavalry ', lightCav: 'light cavalry ', heavyInf: 'heavy infantry ', lightInf: 'light infantry ', archers: 'archer ', levies: 'men-at-arms ' }[t];
}
