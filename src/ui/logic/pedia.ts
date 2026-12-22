/** Facts for the Pedia, all read from the rules, so they stay right when the rules change. Pure. */
import type { OrderRegistry } from '../../engine/orders/registry';
import { RANK_KINDS, TERRAINS, TROOP_TYPES, type GameState, type NationAbility, type RankKind, type ResourceKind, type RulesConfig, type Terrain, type TroopType } from '../../engine/types';
import { families, type OrderFamily } from './orderFamilies';

/** The order whose little scene suits an ability: [section, order code]. */
export function abilityScene(kind: NationAbility['kind']): [string, string] {
  switch (kind) {
    case 'newStealth': case 'scoutDouble': case 'scoutBonus': case 'scoutMinRank': return ['Agents', 'scout_area'];
    case 'agentStrikeBonus': return ['Agents', 'assassinate'];
    case 'newChallenge': return ['Military', 'challenge'];
    case 'nameRank': return ['Administration', 'name_character'];
    case 'uncoverSecrets': return ['Administration', 'uncover_secrets'];
    case 'marketTrade': return ['Economy', 'market_buy'];
    case 'recruitTraining': return ['Military', 'train_troops'];
    case 'shipTimber': return ['Military', 'build_ships'];
    case 'fortTimber': return ['Settlements', 'fortify_pc'];
    case 'forceMarchNoLoss': case 'forceMarchHardy': return ['Movement', 'force_march'];
    case 'stormProof': return ['Movement', 'move_navy'];
    case 'foodlessHardy': return ['Military', 'pick_up_food'];
    case 'freeArmies': case 'armyMorale': return ['Military', 'create_army'];
    case 'lostSpell': return ['Magic', 'research_spell'];
  }
}

export type ClassKey = RankKind | 'anyone';
export const CLASS_KEYS: readonly ClassKey[] = [...RANK_KINDS, 'anyone'];

/** Order families by the skill they need, in the order menu's order. Modes that are switched off are left out. */
export function familiesByClass(registry: OrderRegistry, rules: RulesConfig): Record<ClassKey, OrderFamily[]> {
  const out: Record<ClassKey, OrderFamily[]> = { command: [], agent: [], emissary: [], mage: [], anyone: [] };
  for (const f of families) {
    const codes = Object.keys(f.modes).filter((c) => registry.info(c, rules));
    if (!codes.length) continue;
    // A family belongs to the skill most of its forms need.
    const tally = new Map<ClassKey, number>();
    for (const c of codes) { const i = registry.info(c, rules)!, k = i.requiredRank?.kind ?? (RANK_KINDS.find((r) => r === i.type) ?? 'anyone'); tally.set(k, (tally.get(k) ?? 0) + 1); }
    out[[...tally].sort((a, b) => b[1] - a[1])[0]![0]].push({ ...f, modes: Object.fromEntries(codes.map((c) => [c, f.modes[c]!])) });
  }
  return out;
}

export interface TroopFacts {
  attack: number; defence: number; upkeep: { gold: number; food: number } | null; cost: [ResourceKind | 'gold', number][];
  best: string; worst: string; good: Terrain[]; poor: Terrain[]; start: { training: number; weapons: number; armor: number }; pros: string[]; cons: string[];
}
const words = (s: string) => s.replace(/_/g, ' ');
export function troopFacts(t: TroopType, rules: RulesConfig, simplified: boolean): TroopFacts {
  const c = rules.combat.troops, me = c[t], ground = rules.combat.troopTerrain[t], tac = rules.combat.troopTactics[t], keep = rules.troops.upkeep[t];
  const rank = (get: (x: TroopType) => number, dir = 1) => TROOP_TYPES.filter((x) => (get(x) - get(t)) * dir > 0).length;
  const good = TERRAINS.filter((x) => ground[x] === 'good'), poor = TERRAINS.filter((x) => ground[x] === 'poor');
  const pros: string[] = [], cons: string[] = [];
  if (rank((x) => c[x].strength) === 0) pros.push('Hits hardest of all troops'); else if (rank((x) => c[x].strength) === 1) pros.push('Hits hard');
  if (rank((x) => c[x].constitution) === 0) pros.push('Toughest of all troops'); else if (rank((x) => c[x].constitution) === 1) pros.push('Hard to kill');
  if (rank((x) => c[x].strength, -1) === 0) cons.push('Weakest attack'); else if (rank((x) => c[x].strength, -1) === 1) cons.push('Light blows');
  if (rank((x) => c[x].constitution, -1) <= 1 && me.constitution <= 2) cons.push('Falls quickly');
  if (me.strength > me.constitution) pros.push('Hits far above its weight');
  const cost = Object.entries((simplified ? rules.troops.simplifiedCost : rules.troops.cost)[t]).filter(([, n]) => n) as TroopFacts['cost'];
  if (!simplified) {
    if (rank((x) => rules.troops.upkeep[x].gold) === 0) cons.push('Dearest to keep'); else if (rank((x) => rules.troops.upkeep[x].gold, -1) === 0) pros.push('Cheapest to keep');
    if (!keep.food) pros.push('Needs no food');
  }
  if (cost.some(([k]) => k === 'mounts')) cons.push('Needs mounts and leather');
  if (!poor.length) pros.push('No bad ground'); else if (poor.length > 2) cons.push(`Poor on ${poor.length} kinds of ground`);
  if (good.length > 3) pros.push(`Good on ${good.length} kinds of ground`);
  return { attack: me.strength, defence: me.constitution, upkeep: simplified ? null : { gold: keep.gold, food: keep.food }, cost, best: words(tac.best), worst: words(tac.worst), good, poor, start: rules.command.recruitStats[t], pros, cons };
}

/** Enemy tactics each tactic is stronger and weaker against, with the size of the swing. The table is not symmetric. */
export function tacticFacts(rules: RulesConfig): { name: string; strong: string[]; weak: string[]; swing: number }[] {
  const m = rules.combat.tactics.matrix as Record<string, Record<string, number>>;
  return Object.entries(m).map(([name, row]) => ({ name: words(name), strong: Object.keys(row).filter((k) => row[k]! > 0).map(words), weak: Object.keys(row).filter((k) => row[k]! < 0).map(words),
    swing: Math.max(...Object.values(row).map(Math.abs)) }));
}

/** What a product is for, most common use first. */
export function resourceUses(k: ResourceKind | 'gold', rules: RulesConfig, state: Pick<GameState, 'armyEconomy'>): string[] {
  const simple = !!state.armyEconomy?.simplified, c = rules.command, n = (x: number) => x.toLocaleString('en-US');
  const troops = simple ? rules.troops.simplifiedCost : rules.troops.cost;
  const NAMES: Record<TroopType, string> = { heavyCav: 'heavy cavalry', lightCav: 'light cavalry', heavyInf: 'heavy infantry', lightInf: 'light infantry', archers: 'archers', levies: 'levies' };
  const raise = TROOP_TYPES.filter((t) => (troops[t] as Partial<Record<string, number>>)[k]).map((t) => `${NAMES[t]} (${(troops[t] as Partial<Record<string, number>>)[k]} each)`);
  const out: string[] = [];
  if (k === 'gold') out.push('Pays characters, fortifications and fleets every turn' + (simple ? '' : ', and the wages of the army'), 'Pays for new characters, bigger settlements, walls and spell research', 'Buys anything the caravans carry');
  if (k === 'food') { out.push('Feeds armies on the march. Hungry armies lose morale', `Each soldier can carry ${c.foodCarryPerTroop}`); }
  if (raise.length && k !== 'gold') out.push('Raises ' + raise.join(', '));
  if (k === 'timber') out.push(`Ships: ${c.shipCost.warships.timber} for a warship, ${c.shipCost.transports.timber} for a transport`, `Bridges: ${n(c.bridges.minorTimber)} over a minor river, ${n(c.bridges.majorTimber)} over a major one`, 'Fortifications');
  if (k === 'ore') out.push('Better weapons and armour');
  if (k === 'leather') out.push('Better armour');
  if (k === 'rare') out.push('Tiny amounts sell for a fortune', 'A hoard can count toward victory points');
  return out;
}
/** Ground that yields more of a product than the usual. */
export const richGround = (k: ResourceKind, rules: RulesConfig): [Terrain, number][] =>
  TERRAINS.map((t): [Terrain, number] => [t, rules.production.terrainModifiers[t]?.[k] ?? 1]).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]);
