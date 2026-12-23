/**
 * Heuristic bot for one nation: builds that nation's orders for the coming turn.
 *
 * Determinism: the bot reads the state only (never mutates it) and draws its
 * random choices from a private RNG seeded from (state.rngState, state.turn,
 * nationId). The game's own rngState is NOT advanced, so generating bot orders
 * never changes how the turn itself resolves for the same orders.
 *
 * Every order goes through the engine's validateOrder (same registry/rules the
 * turn uses) before it is kept, and the bot tracks per-character order slots
 * (2, champions 3), duplicate codes, and a running gold/resource budget so the
 * set it returns is valid against the current state. Orders can still fail at
 * resolution when other nations' orders change things first (that is normal play).
 *
 * Plan per turn (numbers from rules.ai, see docs/DATA_SCHEMA.md "ai"):
 *   1. economy: reserve gold (deficit * reserveTurns + minReserveGold), food
 *      purchases for foodReserveTurns of rations, tax rate, relations, naming a
 *      new character when affordable (class chosen by rules.ai.roleMix).
 *   2. military: per army — fight/defend/retreat against enemies in its hex,
 *      assault PCs it stands on, strike targets (enemy/independent PCs, weaker
 *      enemy armies) within strikeRangeTurns, else garrison duty (recruit, train,
 *      defend threatened PCs); create new armies; disband troops when broke.
 *   3. characters by best rank: emissaries (loyalty, improve, camps, take /
 *      influence PCs, diplomacy toward uncommitted neutrals), agents (assassinate,
 *      steal, sabotage, scout, guard), mages (artifacts, spells, research, locate).
 *   4. leftover slots carry admin tasks (tax, relations, market).
 * Uncommitted neutrals play defensively (no offensives, no hostile actions).
 * Fog of war: with rules.ai.omniscient = true the bot reads the whole
 * state; with false it only targets enemy armies/characters in hexes it sees now
 * and PCs it sees or knows from its intel snapshots (sightings, scouting).
 */
import { isWater, type ResourceKind } from '../types';
import { isNavalCapable, armyFoodNeed, commandedArmy, troopTypesPresent } from '../army';
import { activeCommander, armyBaseStrength, duelValue, commandMultiplier, moraleMultiplier, pcDefenseStrength } from '../combat';
import { effectiveRank, effectiveStealth, knownSpells, protectionOf, spellPrerequisite } from '../effects';
import { artifactPower, artifactUsable, researchBlocks } from '../arcana';
import { castChance, researchChance } from '../orders/magic';
import { armyUpkeepFactor, troopUnitCost } from '../balance';
import { recruitableAt } from '../orders/command';
import { threatenChance } from '../orders/combat';
import { bridgeCost, edgeFeatures } from '../orders/bridges';
import { availableStores } from '../stores';
import { orderTypeOf } from '../orders/registry';
import { characterUpkeep, nationIncome, nationUpkeep } from '../economy';
import { distanceIds, hexId, neighborIds, neighbors, parseHexId } from '../hex';
import { knownArmySize } from '../intel';
import { buyCost, buyoutPlan } from '../market';
import { canAnchor, planArmyMove, relationToward } from '../movement';
import { actionChance, applyProtection, nationSide } from '../odds';
import { countedCharacters, nameCost } from '../orders/admin';
import type { OrderRegistry } from '../orders/registry';
import { validateOrder } from '../orders/validate';
import { createRng, seedFromString, type Rng } from '../rng';
import { characterLimitForTurn, ordersAllowed } from '../rules';
import { armyTroopCount, capitalOf, isCharacterFree, pcAt, visibleHexes, type HexSet } from '../state';
import {
  FORTIFICATIONS,
  PC_SIZES,
  RANK_KINDS,
  RESOURCE_KINDS,
  TACTICS,
  TROOP_TYPES,
  type AiDifficultyRules,
  type Army,
  type Character,
  type CommittedAlliance,
  type GameState,
  type HexId,
  type Nation,
  type NationId,
  type Order,
  type OrderPurpose,
  type OrderParamValue,
  type PopulationCenter,
  type RankKind,
  type Relation,
  type Resources,
  type RulesConfig,
  type Spell,
  type Tactic,
  type Terrain,
  type TroopType,
} from '../types';
import { costTo, cutRoute, flood, moveGraph, routeTo, type Flood, type MoveGraph } from './graph';

type Cost = { gold: number } & Partial<Resources>;
/** Where an emissary heads; claim `company:<hex>` marks a foreign PC worth working on together. */
type EmissaryTarget = { hex: HexId; score: number; claim?: string };

const SIZE_VALUE: Record<PopulationCenter['size'], number> = { camp: 1, village: 2, town: 3, major_town: 4, city: 5 };
/** Recruiting preference (first affordable type wins). */
const RECRUIT_ORDER: TroopType[] = ['heavyInf', 'archers', 'lightInf', 'lightCav', 'heavyCav', 'levies'];

interface Slot {
  n: number;
  codes: Set<string>;
  /** Order types used (one per type except misc). */
  types: Set<string>;
}

interface AdminTask {
  code: string;
  params: Record<string, OrderParamValue>;
  cost: Cost;
}

export class NationBot {
  readonly orders: Order[] = [];
  private readonly rng: Rng;
  private readonly g: MoveGraph;
  private readonly nation: Nation;
  private readonly side: CommittedAlliance | null;
  private readonly d: AiDifficultyRules;
  private readonly strategic: boolean;
  private readonly scouts: HexId[] = [];
  private readonly objectives: PopulationCenter[];
  private readonly attackRatio: number;
  private readonly recruitShare: number;
  private gold: number;
  private readonly res: Resources;
  private readonly income: number;
  private readonly upkeep: number;
  private readonly reserve: number;
  private addedUpkeep = 0;
  private readonly slots = new Map<string, Slot>();
  private readonly chars: Character[];
  private readonly ownPcs: PopulationCenter[];
  private readonly armies: Army[];
  private readonly claimed = new Set<string>();
  private readonly floods = new Map<string, Flood>();
  private readonly recruitedAt = new Map<string, number>();
  private readonly adminTasks: AdminTask[] = [];
  /** Characters whose plan is settled (commanders etc.). */
  private readonly busy = new Set<string>();
  private byHex: Record<HexId, Army[]> | undefined;
  private enemies: Army[] | undefined;
  /** Hexes this nation sees now; null when rules.ai.omniscient (the bot reads the whole state). */
  private readonly sight: HexSet | null;

  constructor(
    private readonly state: GameState,
    private readonly nationId: NationId,
    private readonly rules: RulesConfig,
    private readonly registry: OrderRegistry,
  ) {
    this.nation = state.nations[nationId]!;
    this.rng = createRng(seedFromString(`${state.rngState}|${state.turn}|${nationId}`));
    this.g = moveGraph(state, rules);
    this.side = nationSide(state, nationId);
    const ai = rules.ai;
    this.strategic = this.nation.ai?.difficulty !== 'easy';
    this.d = ai.difficulty[this.nation.ai?.difficulty ?? 'normal'] ?? ai.difficulty.normal;
    const p = ai.personality[this.nation.ai?.personality ?? 'balanced'] ?? ai.personality.balanced;
    // Never pick a fight the battle dice can turn against us.
    this.attackRatio = Math.max(ai.safetyRatio, this.d.attackRatio * p.attackRatioFactor);
    this.recruitShare = p.recruitSharePercent;
    this.gold = this.nation.gold;
    this.res = { ...this.nation.resources };
    this.income = nationIncome(state, nationId, rules).gold;
    this.upkeep = nationUpkeep(state, nationId, rules).gold;
    this.reserve = Math.max(0, this.upkeep - this.income) * ai.reserveTurns + ai.minReserveGold;
    this.chars = Object.keys(state.characters)
      .sort()
      .map((id) => state.characters[id]!)
      .filter((c) => c.nationId === nationId && isCharacterFree(c) && c.createdTurn <= state.turn && (!isWater(state.hexes[c.hex]?.terrain) || !!commandedArmy(state,c)));
    this.ownPcs = Object.keys(state.pcs)
      .sort()
      .map((id) => state.pcs[id]!)
      .filter((p) => p.nationId === nationId);
    this.armies = Object.keys(state.armies)
      .sort()
      .map((id) => state.armies[id]!)
      .filter((a) => a.nationId === nationId);
    this.sight = ai.omniscient ? null : visibleHexes(state, nationId, rules);
    this.objectives = [...this.ownPcs];
    for (const pc of Object.values(state.pcs)) {
      if (pc.nationId === nationId || pc.hidden || !this.sees(pc.hex)) continue;
      this.objectives.push(this.estimate(pc));
    }
    for (const snap of Object.values(state.intel[nationId] ?? {})) {
      if (!snap.pc || this.sees(snap.hex) || snap.pc.hidden || snap.pc.nationId === nationId) continue;
      this.objectives.push({ ...snap.pc, hex:snap.hex, capital:snap.pc.capital ?? false,
        hidden:false, docks:'none', loyalty:snap.pc.surveyedTurn ? snap.pc.loyalty ?? 60 : 60 });
    }
  }

  private estimate(pc: PopulationCenter): PopulationCenter {
    if (!this.sight || pc.nationId === this.nationId) return pc;
    const known = this.state.intel[this.nationId]?.[pc.hex]?.pc;
    const loyalty = known?.id === pc.id && known.nationId === pc.nationId && known.surveyedTurn ? known.loyalty ?? 60 : 60;
    return { ...pc, loyalty };
  }

  /** Fog of war (rules.ai.omniscient = false): can the bot see this hex right now? */
  private sees(hex: HexId): boolean {
    return !this.sight || this.sight[hex] === true;
  }

  /** Fog of war: a foreign PC is known when visible now or recorded in this nation's intel. */
  private knowsPc(pc: PopulationCenter): boolean {
    if (!this.sight || pc.nationId === this.nationId) return true;
    return (this.sight[pc.hex] === true && !pc.hidden) || this.state.intel[this.nationId]?.[pc.hex]?.pc?.id === pc.id;
  }

  // -------------------------------------------------------------------------
  // plumbing
  // -------------------------------------------------------------------------

  private slot(c: Character): Slot {
    let s = this.slots.get(c.id);
    if (!s) {
      s = { n: 0, codes: new Set(), types: new Set() };
      this.slots.set(c.id, s);
    }
    return s;
  }

  private slotsLeft(c: Character): number {
    return ordersAllowed(this.rules, c) - this.slot(c).n;
  }

  private affordable(cost: Cost, discretionary: boolean): boolean {
    const floor = discretionary ? this.reserve : 0;
    if (cost.gold > 0 && this.gold - cost.gold < floor) return false;
    for (const k of RESOURCE_KINDS) if ((cost[k] ?? 0) > this.res[k]) return false;
    return true;
  }

  /**
   * Add an order if the character has a free slot, the budget allows it and the
   * engine validates it. `cost` = gold/resources this order will spend (beyond the
   * registry gold cost, which is added automatically). `discretionary` spending must
   * keep the reserve. skipValidate is only for orders that depend on an earlier
   * order of the same turn (recruit right after create_army); the caller checks them.
   */
  add(c: Character, code: string, params: Record<string, OrderParamValue>, cost: Cost = { gold: 0 }, opts: { discretionary?: boolean; skipValidate?: boolean; why?: OrderPurpose } = {}): boolean {
    const def = this.registry.get(code);
    if (!def || this.registry.isDisabled(def)) return false;
    const s = this.slot(c);
    if (s.n >= ordersAllowed(this.rules, c)) return false;
    if (s.codes.has(code) && !def.allowDuplicate) return false;
    const type = orderTypeOf(this.state, this.registry, { code, params });
    if (type !== 'misc' && s.types.has(type)) return false;
    // Resources come from the stores of the PC where the order is given.
    if ((code === 'pick_up_food' || code === 'market_sell') && typeof params.amount === 'number') {
      const k = code === 'pick_up_food' ? 'food' : (params.resource as ResourceKind);
      const local = availableStores(this.state, this.nationId, c.hex, k, this.rules);
      if (local <= 0) return false;
      if (params.amount > local) {
        cost = { ...cost, [k]: local };
        params = { ...params, amount: local };
      }
    }
    const total: Cost = { ...cost, gold: cost.gold + this.registry.costGold(def, this.rules) };
    if (!this.affordable(total, opts.discretionary ?? true)) return false;
    const order: Order = { characterId: c.id, code, params, ...(opts.why ? { why: opts.why } : {}) };
    if (!opts.skipValidate && validateOrder(this.state, this.nationId, order, { rules: this.rules, registry: this.registry }).length > 0) return false;
    this.orders.push(order);
    s.n++;
    s.codes.add(code);
    s.types.add(type);
    this.gold -= total.gold;
    for (const k of RESOURCE_KINDS) this.res[k] -= total[k] ?? 0;
    return true;
  }

  private optional(): boolean {
    return this.rng.chance(this.d.optionalOrderPercent);
  }

  private spendable(): number {
    return this.gold - this.reserve;
  }

  private charFlood(c: Character): Flood {
    let f = this.floods.get(c.id);
    if (!f) {
      f = flood(this.g, c.hex, 'character', this.rules.movement.characterPoints * this.rules.ai.characterRangeTurns);
      this.floods.set(c.id, f);
    }
    return f;
  }

  private armyFlood(a: Army): Flood {
    let f = this.floods.get(a.id);
    if (!f) {
      f = flood(this.g, a.hex, 'army', this.armyPoints(a) * this.rules.ai.strikeRangeTurns);
      this.floods.set(a.id, f);
    }
    return f;
  }

  private armyPoints(a: Army): number {
    const m = this.rules.movement;
    const types = troopTypesPresent(a);
    if (types.some((t) => m.slowTroopTypes.includes(t))) return m.slowArmyPoints;
    if (types.length > 0 && types.every((t) => m.cavalryTroopTypes.includes(t))) return m.cavalryArmyPoints;
    return m.armyPoints;
  }

  /** Move a (non-commanding) character toward a hex as far as it gets this turn. */
  private moveCharacterToward(c: Character, hex: HexId, why?: OrderPurpose): boolean {
    if (hex === c.hex) return false;
    const f = this.charFlood(c);
    let route = routeTo(this.g, f, hex);
    if (!route) {
      // out of flood range: head for the reachable hex closest to the goal
      const best = this.closestReachable(f, hex);
      if (!best) return false;
      route = routeTo(this.g, f, best);
      if (!route) return false;
    }
    const path = cutRoute(this.g, f, route, this.rules.movement.characterPoints);
    if (path.length === 0) return false;
    return this.add(c, 'move_character', { destination: path[path.length-1]! }, { gold: 0 }, why ? { why } : {});
  }

  private closestReachable(f: Flood, goal: HexId): HexId | null {
    let best: HexId | null = null;
    let bd = Infinity;
    for (let i = 0; i < f.dist.length; i++) {
      if (!Number.isFinite(f.dist[i]!)) continue;
      const id = this.g.ids[i]!;
      const d = distanceIds(id, goal);
      if (d < bd) {
        bd = d;
        best = id;
      }
    }
    return best && best !== this.g.ids[f.start] ? best : null;
  }

  private moveArmyToward(cmd: Character, a: Army, hex: HexId): boolean {
    if (hex === a.hex) return false;
    const f = this.armyFlood(a);
    let route = routeTo(this.g, f, hex);
    if (!route) {
      const best = this.closestReachable(f, hex);
      if (!best) return false;
      route = routeTo(this.g, f, best);
      if (!route) return false;
    }
    let plan = planArmyMove(this.state, a, { path: route, forced: false }, this.rules);
    // Too hungry for a mountain: go round it.
    if (typeof plan !== 'string' && plan.hungry) plan = planArmyMove(this.state, a, { destination: route.at(-1)!, forced: false }, this.rules);
    if (typeof plan === 'string' || !plan.steps.length) return false;
    return this.add(cmd, 'move_army', { path: plan.steps.map(step => step.hex) });
  }

  // -------------------------------------------------------------------------
  // relations & strength
  // -------------------------------------------------------------------------

  /** Nations we fight: committed to the other side and not friendly. */
  isEnemy(other: NationId | null): boolean {
    if (!other || other === this.nationId || !this.side) return false;
    const s = nationSide(this.state, other);
    return s !== null && s !== this.side && relationToward(this.state, this.nationId, other) <= this.rules.combat.attackMaxRelation;
  }

  private terrainAt(hex: HexId): Terrain {
    return this.state.hexes[hex]?.terrain ?? 'plains';
  }

  private commandRank(a: Army): number {
    const c = activeCommander(this.state, a);
    return c ? c.ranks.command : 0;
  }

  /** Fog of war: an enemy army's strength is scaled to the size we know (or guess), not its real size. */
  private perceived(a: Army): number {
    if (!this.sight || a.nationId === this.nationId || this.isFriend(a.nationId)) return 1;
    const real = armyTroopCount(a);
    if (real <= 0) return 1;
    const known = knownArmySize(this.state, this.nationId, a, this.rules);
    return (known?.troops ?? this.rules.ai.unknownArmyTroops) / real;
  }

  attackPower(a: Army, terrain: Terrain): number {
    return this.perceived(a) * armyBaseStrength(a, 'attack', terrain, this.rules) * moraleMultiplier(a.morale, this.rules) * commandMultiplier(this.commandRank(a), this.rules) + (a.dragon ? this.rules.encounters.dragonStrength : 0);
  }

  defensePower(a: Army, hex: HexId): number {
    const cb = this.rules.combat;
    const terrain = this.terrainAt(hex);
    const pc = pcAt(this.state, hex);
    // Rulebook: an own PC's fortifications add constitution (soaking damage) to its defenders.
    const fort = pc && pc.nationId === a.nationId ? Math.max(0, FORTIFICATIONS.indexOf(pc.fortification)) * cb.fortificationConstitutionPerLevel : 0;
    return (
      this.perceived(a) *
      armyBaseStrength(a, 'defend', terrain, this.rules) *
      moraleMultiplier(a.morale, this.rules) *
      commandMultiplier(this.commandRank(a), this.rules) +
      fort +
      (a.dragon ? this.rules.encounters.dragonStrength : 0)
    );
  }

  private armiesAt(hex: HexId): Army[] {
    if (!this.byHex) {
      this.byHex = {};
      for (const id of Object.keys(this.state.armies).sort()) {
        const a = this.state.armies[id]!;
        if (armyTroopCount(a) > 0) (this.byHex[a.hex] ??= []).push(a);
      }
    }
    return this.byHex[hex] ?? [];
  }

  /** Enemy armies with troops (computed once per bot). */
  private enemyArmies(): Army[] {
    this.enemies ??= Object.keys(this.state.armies)
      .sort()
      .map((id) => this.state.armies[id]!)
      .filter((a) => armyTroopCount(a) > 0 && this.isEnemy(a.nationId) && this.sees(a.hex));
    return this.enemies;
  }

  private enemyArmiesAt(hex: HexId): Army[] {
    return this.sees(hex) ? this.armiesAt(hex).filter((x) => this.isEnemy(x.nationId)) : [];
  }

  /** Enemy armies there or next to it, or enemy characters seen there: no place to gather a company. */
  private dangerous(hex: HexId): boolean {
    if ([hex, ...neighborIds(hex)].some((x) => this.enemyArmiesAt(x).length > 0)) return true;
    return Object.values(this.state.characters).some((t) => t.hex === hex && t.status === 'active' && this.isEnemy(t.nationId) && this.sees(hex) && this.knownCharacter(t));
  }

  /** Defence an assault on this PC meets: the PC itself plus its owner's/allied armies there. */
  private pcDefense(pc: PopulationCenter): number {
    const cb = this.rules.combat;
    const ours = this.bestTactic(this.terrainAt(pc.hex), cb.pcTactic);
    const theirMult = 1 + (cb.tactics.matrix[cb.pcTactic]?.[ours] ?? 0) / 100;
    const ourMult = Math.max(0.1, 1 + (cb.tactics.matrix[ours]?.[cb.pcTactic] ?? 0) / 100);
    let d = (pcDefenseStrength(this.estimate(pc), this.rules) * theirMult) / ourMult;
    if (pc.nationId && this.sees(pc.hex)) {
      for (const a of this.armiesAt(pc.hex)) if (!this.isFriend(a.nationId)) d += this.defensePower(a, pc.hex);
    } else d += this.assumedGarrison(pc);
    return d;
  }

  /**
   * Fog of war: a PC we cannot see may hide a garrison. Use the last army intel for the hex,
   * else assume rules.ai.unseenGarrisonPercent of an unknown army by PC size, defending
   * behind its fortifications.
   */
  private assumedGarrison(pc: PopulationCenter): number {
    if (!pc.nationId || !this.sight) return 0;
    const ai = this.rules.ai;
    const snap = this.state.intel[this.nationId]?.[pc.hex];
    const troops = snap?.armies
      ? snap.armies.filter((a) => !this.isFriend(a.nationId)).reduce((s, a) => s + (a.approxTroops ?? ai.unknownArmyTroops), 0)
      : (ai.unknownArmyTroops * ai.unseenGarrisonPercent[pc.size]) / 100;
    if (troops <= 0) return 0;
    const cb = this.rules.combat;
    const st = this.rules.command.recruitStats.heavyInf;
    const assumed: Army = { id: 'assumed', name: '', nationId: pc.nationId, commanderId: '', hex: pc.hex, troops: { heavyInf: { count: troops, ...st } }, morale: 50, food: 0 };
    const terrain = this.terrainAt(pc.hex);
    return armyBaseStrength(assumed, 'defend', terrain, this.rules) * moraleMultiplier(50, this.rules) +
      Math.max(0, FORTIFICATIONS.indexOf(pc.fortification)) * cb.fortificationConstitutionPerLevel;
  }

  private isFriend(other: NationId): boolean {
    return other === this.nationId || relationToward(this.state, this.nationId, other) >= this.rules.combat.allyMinRelation;
  }

  /** Strength of enemy armies within `radius` hexes of a hex. */
  private threatNear(hex: HexId, radius: number): number {
    let s = 0;
    for (const a of this.enemyArmies()) {
      if (distanceIds(a.hex, hex) <= radius) s += this.attackPower(a, this.terrainAt(hex));
    }
    return s;
  }

  /** Best tactic against an expected enemy tactic, among tactics usable in the terrain. */
  private bestTactic(terrain: Terrain, enemy: Tactic): Tactic {
    const cb = this.rules.combat;
    let best: Tactic = cb.tactics.default;
    let bv = -Infinity;
    for (const t of TACTICS) {
      const allowed = cb.tactics.terrain[t];
      if (allowed && !allowed.includes(terrain)) continue;
      const v = (cb.tactics.matrix[t]?.[enemy] ?? 0) - (cb.tactics.casualtyModifier[t] ?? 0) / 10;
      if (v > bv) {
        bv = v;
        best = t;
      }
    }
    return best;
  }

  private expectedTactic(enemies: Army[]): Tactic {
    const def = this.rules.combat.tactics.default;
    if (!this.d.readEnemyTactics) return def;
    const big = [...enemies].sort((a, b) => armyTroopCount(b) - armyTroopCount(a))[0];
    return big?.tactic ?? def;
  }

  // -------------------------------------------------------------------------
  // the plan
  // -------------------------------------------------------------------------

  plan(): Order[] {
    if (this.nation.eliminated) return [];
    this.planFood();
    this.planRetire();
    this.planAid();
    this.planNaming();
    this.planArmies();
    this.planBridges();
    if (this.strategic) {
      this.planTax();
      this.planSelling();
      this.flushAdmin();
    }
    this.planCharacters();
    this.planWalls();
    this.planHostages();
    this.planArtifactHandover();
    if (this.strategic) {
      // A second skill can fill an unused slot after the primary assignment.
      for (const c of this.chars) {
        if (this.slotsLeft(c)<=0 || this.busy.has(c.id)) continue;
        const home = pcAt(this.state,c.hex)?.nationId === this.nationId;
        if (home && c.ranks.mage > 0) this.add(c,'prentice_magery',{});
        if (this.slotsLeft(c)>0 && c.ranks.emissary>=30 && this.optional()) this.add(c,'uncover_secrets',{});
        if (this.slotsLeft(c)>0 && c.ranks.agent>0) {
          if (home && this.threatNear(c.hex,2)>0) this.add(c,'guard',{});
          else this.add(c,'scout_area',{});
        } else if (this.slotsLeft(c)>0 && c.ranks.command>0 && !home) this.add(c,'recon_area',{});
      }
    }
    if (!this.strategic) {
      this.planTax();
      this.planSelling();
    }
    this.planRelations();
    this.planBuying();
    this.flushAdmin();
    return this.orders;
  }

  /**
   * Last resort (rulebook economy): when even the highest emergency tax plus disbanding every
   * troop cannot pay the upkeep over the reserve horizon, retire the costliest characters that
   * lead no army (never the nation's leader or champions), keeping rules.ai.minCharactersKept.
   */
  private planRetire(): void {
    const perPoint = this.ownPcs.reduce((s, p) => s + this.rules.production.goldBySize[p.size], 0) / 100;
    const up = nationUpkeep(this.state, this.nationId, this.rules);
    const best = this.income + Math.max(0, 100 - this.nation.taxRate) * perPoint;
    let gap = up.gold - up.armies - best - this.gold / Math.max(1, this.rules.ai.reserveTurns);
    if (gap <= 0) return;
    const leader = this.nation.leaderId;
    const pool = this.chars
      .filter((c) => c.id !== leader && !c.champion && c.status === 'active' && !(c.armyId && this.state.armies[c.armyId]?.commanderId === c.id))
      .sort((a, b) => characterUpkeep(b, this.rules) - characterUpkeep(a, this.rules) || (a.id < b.id ? -1 : 1));
    let left = this.chars.length;
    for (const c of pool) {
      if (gap <= 0 || left <= this.rules.ai.minCharactersKept) return;
      if (this.slotsLeft(c) <= 0 || !this.add(c, 'retire_character', {}, { gold: 0 }, { discretionary: false })) continue;
      this.busy.add(c.id);
      gap -= characterUpkeep(c, this.rules);
      left--;
    }
  }

  /**
   * Allied aid (rulebook 948, gold treasury to treasury): a nation with gold to spare sends some to
   * the ally of its side (the player included) closest to bankruptcy. One gift a turn.
   */
  private planAid(): void {
    if (!this.side) return;
    const aid = this.rules.ai.aid;
    const capital = capitalOf(this.state, this.nationId);
    if (!capital) return;
    const ownNet = this.income - this.upkeep - this.addedUpkeep;
    const spare = this.gold - this.reserve - Math.max(0, -ownNet) * this.rules.ai.reserveTurns;
    if (spare < aid.minGift) return;
    let worst: { id: NationId; need: number } | null = null;
    for (const id of Object.keys(this.state.nations).sort()) {
      const n = this.state.nations[id]!;
      if (id === this.nationId || n.eliminated || n.collapsedTurn !== undefined || nationSide(this.state, id) !== this.side || !capitalOf(this.state, id)) continue;
      const net = nationIncome(this.state, id, this.rules).gold - nationUpkeep(this.state, id, this.rules).gold;
      const need = -(n.gold + net * this.rules.ai.reserveTurns);
      if (need > 0 && (!worst || need > worst.need)) worst = { id, need };
    }
    if (!worst) return;
    const amount = Math.floor(Math.min(worst.need, (spare * aid.maxSharePercent) / 100));
    if (amount < aid.minGift) return;
    const sender = this.chars.find((c) => c.hex === capital.hex && isCharacterFree(c) && this.slotsLeft(c) > 0);
    const dest = capitalOf(this.state, worst.id)!;
    if (sender && this.add(sender, 'caravan_transport', { fromPcId: capital.id, pcId: dest.id, resource: 'gold', amount }, { gold: amount })) return;
  }

  /** Hostages: ask a ransom for those we hold; pay for our own when the treasury allows. */
  /** An artifact whose rank bonus the bearer cannot use goes to a character here who can. */
  private planArtifactHandover(): void {
    for (const c of this.chars) {
      for (const id of c.artifacts) {
        const a = this.state.artifacts[id];
        const bonus = a?.effects.find((e) => e.type === 'rankBonus');
        if (!a || !bonus || bonus.type !== 'rankBonus' || c.ranks[bonus.rank] > 0 || this.slotsLeft(c) <= 0) continue;
        const to = this.chars.filter((t) => t.id !== c.id && t.hex === c.hex && t.ranks[bonus.rank] > 0 && t.artifacts.length < this.rules.magic.maxArtifactsPerCharacter)
          .sort((x, y) => y.ranks[bonus.rank] - x.ranks[bonus.rank])[0];
        if (to && this.add(c, 'transfer_artifact', { artifactId: a.id, characterId: to.id })) break;
      }
    }
  }

  private planHostages(): void {
    const h = this.rules.hostages;
    const ransoms = this.state.ransoms ?? {};
    for (const t of Object.values(this.state.characters).sort((a, b) => a.id.localeCompare(b.id))) {
      if (t.status !== 'captive') continue;
      if (t.captorNationId === this.nationId && ransoms[t.id]?.nationId !== this.nationId) {
        const holder = t.heldById ? this.state.characters[t.heldById] : this.chars.find((c) => c.hex === t.hex && c.ranks.agent > 0);
        if (!holder || holder.nationId !== this.nationId || this.slotsLeft(holder) <= 0) continue;
        const amount = h.ai.demandBase + Math.round((t.ranks.command + t.ranks.agent + t.ranks.emissary + t.ranks.mage) * h.ai.demandPerRank);
        this.add(holder, 'demand_ransom', { characterId: t.id, amount });
      } else if (t.nationId === this.nationId && ransoms[t.id] && ransoms[t.id]!.nationId !== this.nationId) {
        const amount = ransoms[t.id]!.amount;
        if (this.gold - amount < h.ai.payReserve) continue;
        const cap = capitalOf(this.state, this.nationId);
        const payer = cap && this.chars.find((c) => c.hex === cap.hex && c.ranks.command > 0 && this.slotsLeft(c) > 0);
        if (payer && this.add(payer, 'offer_ransom', { characterId: t.id, amount })) this.gold -= amount;
      }
    }
  }

  /** Total food the armies eat per turn. */
  private foodNeed(): number {
    return this.armies.reduce((s, a) => s + armyFoodNeed(a, this.rules), 0);
  }

  private planFood(): void {
    const income = nationIncome(this.state, this.nationId, this.rules).resources.food;
    const need = this.foodNeed();
    const turns = this.rules.ai.foodReserveTurns;
    const projected = this.res.food + (income - need) * turns;
    if (projected >= 0) return;
    let amount = Math.ceil(-projected);
    amount = Math.min(amount, this.state.market.stock.food);
    while (amount > 0) {
      const cost = buyCost(this.state.market, 'food', amount);
      if (cost <= this.gold) {
        this.adminTasks.push({ code: 'market_buy', params: { resource: 'food', amount }, cost: { gold: cost } });
        this.gold -= cost; // held until the task is placed (flushAdmin)
        return;
      }
      amount = Math.floor(amount / 2);
    }
  }

  private planTax(): void {
    const t = this.rules.ai.tax;
    if (this.ownPcs.length === 0) return;
    const avg = this.ownPcs.reduce((s, p) => s + p.loyalty, 0) / this.ownPcs.length;
    const net = this.income - this.upkeep - this.addedUpkeep;
    let rate = this.nation.taxRate;
    // Rulebook economy: a shortfall the treasury cannot ride out is met with taxes, loyalty or not
    // (otherwise the forced rise in the economy phase does it anyway, and above 100% the nation falls).
    const perPoint = this.ownPcs.reduce((s, p) => s + this.rules.production.goldBySize[p.size], 0) / 100;
    if (net < 0 && this.gold + net * this.rules.ai.reserveTurns < 0 && perPoint > 0) {
      const need = this.nation.taxRate + Math.ceil(-net / perPoint);
      rate = Math.min(t.emergencyMax, Math.max(rate, need));
      if (rate !== this.nation.taxRate) this.adminTasks.unshift({ code: 'set_tax', params: { rate }, cost: { gold: 0 } });
      return;
    }
    if (avg < t.lowLoyalty) rate -= t.step;
    else if ((net < 0 || this.gold < this.reserve) && avg >= t.highLoyalty) rate += t.step;
    else if (net > this.income / 2 && rate > this.rules.production.defaultTaxRate) rate -= t.step;
    const lo = Math.max(t.min, this.rules.economy.minTaxRate);
    const hi = Math.min(t.max, this.rules.economy.maxTaxRate);
    rate = Math.max(lo, Math.min(hi, rate));
    if (rate !== this.nation.taxRate) this.adminTasks.unshift({ code: 'set_tax', params: { rate }, cost: { gold: 0 } });
  }

  private planRelations(): void {
    if (!this.side) return; // uncommitted neutrals keep their relations
    const rel = this.rules.setup.relations;
    let fixes = 0;
    for (const id of Object.keys(this.state.nations).sort()) {
      if (id === this.nationId || this.state.nations[id]!.eliminated) continue;
      const s = nationSide(this.state, id);
      // Same side: answer friendship in kind (friendly allies may share companies), never sour it.
      const friendly = s === this.side && relationToward(this.state, id, this.nationId) >= this.rules.companies.minRelation;
      const want: Relation = s === null ? 1 : s === this.side ? (friendly ? this.rules.companies.minRelation as Relation : Math.max(rel.sameAlliance, relationToward(this.state, this.nationId, id)) as Relation) : rel.opposingAlliance;
      if (relationToward(this.state, this.nationId, id) === want) continue;
      const code = relationToward(this.state, this.nationId, id) < want ? 'upgrade_relations' : 'downgrade_relations';
      this.adminTasks.push({ code, params: { nationId: id }, cost: { gold: 0 } });
      if (++fixes >= 3) break;
    }
  }

  /** Sell resource surplus when gold runs below the reserve. */
  private planSelling(): void {
    const keep = this.rules.ai.resourceKeep;
    // food beyond ~10 reserves' worth is always sold (it only rots in the stores)
    const foodSurplus = this.res.food - Math.max(keep * 10, this.foodNeed() * this.rules.ai.foodReserveTurns * 3);
    if (foodSurplus > keep) {
      this.adminTasks.push({ code: 'market_sell', params: { resource: 'food', amount: foodSurplus }, cost: { gold: 0, food: foodSurplus } });
      this.res.food -= foodSurplus;
    }
    if (this.gold >= this.reserve && (!this.strategic || this.gold >= this.upkeep)) return;
    const broke = this.income - this.upkeep < 0;
    let sold = 0;
    for (const k of RESOURCE_KINDS) {
      if (k === 'food') continue;
      const surplus = this.res[k] - keep;
      if (surplus <= 0) continue;
      // proceeds arrive in the economy phase, after all other spending: not added to the budget
      this.adminTasks.push({ code: 'market_sell', params: { resource: k, amount: surplus }, cost: { gold: 0, [k]: surplus } });
      this.res[k] -= surplus;
      if (++sold >= 2 && !broke) break;
    }
  }

  /** Rich nations restock the war materials recruiting needs (delivered in the economy phase). */
  private planBuying(): void {
    const keep = this.rules.ai.resourceKeep;
    // Allied buyout: take our share of the caravans' whole stock now, sell it dear next turn.
    const side = nationSide(this.state, this.nationId);
    const plan = side ? buyoutPlan(this.state, side, this.rules) : null;
    if (plan?.participants.includes(this.nationId) && this.gold >= plan.cost) {
      this.adminTasks.push({ code: 'market_buy', params: { resource: plan.resource, amount: plan.share }, cost: { gold: plan.cost } });
      this.gold -= plan.cost;
    }
    // After a buyout the price rockets: sell what we hold above the keep.
    for (const k of RESOURCE_KINDS) {
      const surplus = this.res[k] - keep;
      if (!this.state.market.buyout?.[k] || surplus <= 0) continue;
      this.adminTasks.push({ code: 'market_sell', params: { resource: k, amount: surplus }, cost: { gold: 0, [k]: surplus } });
      this.res[k] -= surplus;
    }
    for (const k of ['ore', 'timber', 'leather', 'mounts'] as const) {
      if (k === plan?.resource || this.state.market.buyout?.[k]) continue;
      if (this.res[k] >= keep * 2 || this.spendable() < 5000) continue;
      const amount = Math.min(keep * 2 - this.res[k], Math.floor(this.state.market.stock[k] / 4));
      if (amount <= 0) continue;
      const cost = buyCost(this.state.market, k, amount);
      if (cost > this.spendable() / 4) continue;
      this.adminTasks.push({ code: 'market_buy', params: { resource: k, amount }, cost: { gold: cost } });
      this.gold -= cost;
    }
  }

  /** Give admin tasks to characters with free slots (any character can issue them). */
  private flushAdmin(): void {
    for (const task of this.adminTasks.splice(0)) {
      // budget for these was already held/adjusted when planned: release it, add() charges again
      this.gold += task.cost.gold;
      for (const k of RESOURCE_KINDS) this.res[k] += task.cost[k] ?? 0;
      const ordered = [...this.chars].sort((a, b) => this.slotsLeft(b) - this.slotsLeft(a) || (a.id < b.id ? -1 : 1));
      for (const c of ordered) {
        if (this.slotsLeft(c) <= 0) continue;
        const resCost: Cost = { gold: task.code === 'market_buy' ? task.cost.gold : 0 };
        for (const k of RESOURCE_KINDS) if (task.cost[k]) resCost[k] = task.cost[k];
        if (this.add(c, task.code, task.params, resCost, { discretionary: false })) break;
      }
    }
  }

  // -------------------------------------------------------------------------
  // characters: naming
  // -------------------------------------------------------------------------

  private roleOf(c: Character): RankKind {
    if (commandedArmy(this.state, c)) return 'command';
    let best: RankKind = 'command';
    let bv = -1;
    for (const k of RANK_KINDS) {
      if (c.ranks[k] > bv) {
        bv = c.ranks[k];
        best = k;
      }
    }
    return best;
  }

  private planNaming(): void {
    const ch = this.rules.characters;
    const limit = characterLimitForTurn(this.rules, this.state.turn);
    if (countedCharacters(this.state, this.nationId) >= limit) return;
    if (this.spendable() < ch.nameOwnClassCost * 1.5) return;
    const net = this.income - this.upkeep;
    if (net - (this.rules.economy.characterUpkeepPerSkillPoint * this.rules.characters.newCharacterRank) < (this.income * this.rules.ai.minNetIncomePercent) / 100) return;
    if (!this.optional()) return;
    const minSize = PC_SIZES.indexOf(ch.nameMinPcSize);
    const namers = this.chars.filter((c) => {
      const pc = pcAt(this.state, c.hex);
      return pc?.capital && c.ranks.command > 0 && pc.nationId === this.nationId && PC_SIZES.indexOf(pc.size) >= minSize;
    });
    // class with the largest shortfall against the wanted mix
    const counts: Record<RankKind, number> = { command: 0, agent: 0, emissary: 0, mage: 0 };
    for (const c of this.chars) counts[this.roleOf(c)]++;
    const mix = this.rules.ai.roleMix;
    const totalMix = RANK_KINDS.reduce((s, k) => s + mix[k], 0) || 1;
    const n = this.chars.length + 1;
    let pick: RankKind = 'command';
    let gap = -Infinity;
    for (const k of RANK_KINDS) {
      const g = (mix[k] / totalMix) * n - counts[k];
      if (g > gap) {
        gap = g;
        pick = k;
      }
    }
    // One of the same class names them for less, at any of our settlements; else a commander at the capital.
    const free = (a: Character, b: Character): number => this.slotsLeft(b) - this.slotsLeft(a) || (a.id < b.id ? -1 : 1);
    const peers = this.chars.filter((c) => c.ranks[pick] > 0 && this.slotsLeft(c) > 0 && pcAt(this.state, c.hex)?.nationId === this.nationId);
    // The new character cannot outrank a peer: the best teacher first.
    const level = (c: Character): number => Math.min(ch.newCharacterRank, c.ranks[pick]);
    const namer = peers.sort((a, b) => level(b) - level(a) || free(a, b))[0] ?? (this.spendable() >= ch.nameCost * 1.5 ? namers.sort(free)[0] : undefined);
    if (!namer) return;
    const pc = pcAt(this.state, namer.hex)!;
    if (this.add(namer, 'name_character', { pcId: pc.id, rank: pick }, { gold: nameCost(this.state, namer, { rank: pick }, this.rules) })) this.addedUpkeep += (this.rules.economy.characterUpkeepPerSkillPoint * this.rules.characters.newCharacterRank);
  }

  // -------------------------------------------------------------------------
  // military
  // -------------------------------------------------------------------------

  private planArmies(): void {
    const capital = capitalOf(this.state, this.nationId);
    const led = this.armies
      .map((a) => ({ a, cmd: activeCommander(this.state, a) }))
      .filter((x): x is { a: Army; cmd: Character } => !!x.cmd && this.chars.includes(x.cmd) && armyTroopCount(x.a) > 0);
    for (const x of led) this.busy.add(x.cmd.id);

    this.planDisband(led);

    // garrison: the army closest to the capital when there are several (or under threat)
    let garrisonId: string | null = null;
    if (capital && led.length > 0) {
      const threat = this.threatNear(capital.hex, 3);
      if (led.length >= 2 || threat > 0 || !this.side) {
        const byDist = [...led].sort((p, q) => distanceIds(p.a.hex, capital.hex) - distanceIds(q.a.hex, capital.hex) || (p.a.id < q.a.id ? -1 : 1));
        // Keep a mobile reserve without parking the strongest field army at home.
        const near = byDist.filter(x => distanceIds(x.a.hex,capital.hex) <= 2);
        if (this.strategic && near.length > 1) {
          near.sort((p,q) => this.defensePower(p.a,capital.hex) - this.defensePower(q.a,capital.hex));
          garrisonId = (near.find(x => this.defensePower(x.a,capital.hex) >= threat) ?? near.at(-1))!.a.id;
        } else if (!this.strategic || !this.side || threat || near.length) garrisonId = byDist[0]!.a.id;
      }
    }
    let strikes = 0;
    const order = [...led].sort((p, q) => this.attackPower(q.a, 'plains') - this.attackPower(p.a, 'plains') || (p.a.id < q.a.id ? -1 : 1));
    const committed = new Set<string>();
    if (this.strategic && this.side) {
      // Only commit a joint assault if every supporting army can arrive and attack now.
      const targets = this.objectives.filter(p => p.nationId && this.isEnemy(p.nationId))
        .sort((a,b) => Number(b.capital)-Number(a.capital) || SIZE_VALUE[b.size]-SIZE_VALUE[a.size]);
      for (const pc of targets) {
        const terrain = this.terrainAt(pc.hex);
        const required = this.pcDefense(pc) * this.rules.combat.pcCaptureRatio * this.assaultMargin();
        const group: {a:Army; cmd:Character; path:HexId[]}[] = [];
        let strength = 0;
        for (const {a,cmd} of order) {
          if (committed.has(a.id) || a.id === garrisonId || this.slotsLeft(cmd)<2 || a.hex===pc.hex ||
              this.enemyArmiesAt(a.hex).length || distanceIds(a.hex,pc.hex)>this.armyPoints(a)) continue;
          const path = routeTo(this.g,this.armyFlood(a),pc.hex);
          if (!path || path.slice(0,-1).some(h => this.enemyArmiesAt(h).length)) continue;
          const plan = planArmyMove(this.state,a,{path,forced:false},this.rules);
          if (typeof plan === 'string' || plan.outOfPoints) continue;
          group.push({a,cmd,path});
          strength += this.attackPower(a,terrain);
          if (strength >= required) break;
        }
        if (strength < required || group.length < 2 || strikes + group.length > this.d.maxStrikeArmies) continue;
        for (const {a,cmd,path} of group) {
          // Combat comes before movement (rulebook X-10): march now, assault next turn.
          this.add(cmd,'move_army',{path});
          committed.add(a.id);
          strikes++;
        }
        this.claimed.add('army:'+pc.hex);
      }
    }
    for (const { a, cmd } of order) {
      if (committed.has(a.id)) continue;
      if (this.fightHere(a, cmd)) continue;
      if (isNavalCapable(a,this.rules)) {
        const offshore = isWater(this.state.hexes[a.hex]?.terrain);
        const targets = this.objectives.filter(p => p.hex !== a.hex && p.nationId && this.isEnemy(p.nationId) && canAnchor(this.state,p.hex))
          .sort((x,y) => distanceIds(a.hex,x.hex)-distanceIds(a.hex,y.hex));
        if (offshore) targets.push(...this.ownPcs.filter(p => p.docks !== 'none'));
        const sailed = targets.some(p => {
          const plan = planArmyMove(this.state,a,{destination:p.hex,naval:true,forced:false},this.rules);
          return typeof plan !== 'string' && plan.steps.length > 0 && this.add(cmd,'move_navy',{path:plan.steps.map(s => s.hex)});
        });
        if (sailed || offshore) continue;
      }
      // Small 2950 hosts can raid exposed camps. Strength checks still apply to every target.
      const threshold = this.rules.ai.minStrikeTroops * (this.strategic ? 0.5 : 1);
      const mayStrike = !!this.side && a.id !== garrisonId && strikes < this.d.maxStrikeArmies &&
        this.slotsLeft(cmd) >= 2 && armyTroopCount(a) >= threshold;
      if (mayStrike && this.strike(a, cmd)) {
        strikes++;
        continue;
      }
      this.garrison(a, cmd, capital, a.id === garrisonId);
    }
    this.planNewArmies(led.length);
  }

  /** Armies about to be wiped out -> where their characters flee to. */
  private readonly doomed = new Map<string, HexId>();

  /** Enemies in the army's hex or a PC to assault here. Returns true if the army's turn is planned. */
  private fightHere(a: Army, cmd: Character): boolean {
    const terrain = this.terrainAt(a.hex);
    const enemies = this.enemyArmiesAt(a.hex);
    const pc = pcAt(this.state, a.hex);
    const pcHostile = !!pc && !pc.hidden && pc.nationId !== this.nationId && (pc.nationId === null ? !!this.side : this.isEnemy(pc.nationId));
    if (enemies.length > 0) {
      const own = this.strategic ? this.armiesAt(a.hex).filter(x=>x.nationId===this.nationId && activeCommander(this.state,x))
        .reduce((sum,x)=>sum+this.attackPower(x,terrain),0) : this.attackPower(a, terrain);
      const theirs = enemies.reduce((s, e) => s + this.defensePower(e, a.hex), 0);
      if (own >= theirs * this.attackRatio) {
        const tactic = this.bestTactic(terrain, this.expectedTactic(enemies));
        this.add(cmd, 'attack_army', { tactic });
        if (pcHostile && own >= (theirs + this.pcDefense(pc!)) * this.attackRatio) this.add(cmd, 'attack_pc', { tactic: this.bestTactic(terrain, this.rules.combat.pcTactic) });
        return true;
      }
      if (own < theirs * this.rules.ai.retreatRatio) {
        const home = this.nearestOwnPc(a.hex, a.hex);
        const helped = this.armiesAt(a.hex).some((x) => x.nationId !== this.nationId && !this.isEnemy(x.nationId));
        if (home && !helped && own < theirs * this.rules.ai.fleeRatio) {
          // Almost certainly lost: stand, and let whoever outlives the army get away.
          this.doomed.set(a.id, home.hex);
          this.add(cmd, 'defend', { tactic: this.bestTactic(terrain, 'charge') });
          this.moveCharacterToward(cmd, home.hex, 'home');
          return true;
        }
        if (home && this.moveArmyToward(cmd, a, home.hex)) return true;
      }
      this.add(cmd, 'defend', { tactic: this.bestTactic(terrain, 'charge') });
      return true;
    }
    if (pcHostile && pc) {
      // Threaten first when the odds are good: the town is taken without losses (498).
      const enemyNation = pc.nationId !== null && relationToward(this.state, this.nationId, pc.nationId) <= -1;
      if (enemyNation && threatenChance(this.state, a, pc, cmd, this.rules) >= this.rules.ai.threatenMinChance && this.add(cmd, 'threaten_pc', {})) return true;
      const own = this.strategic ? this.armiesAt(a.hex).filter(x=>x.nationId===this.nationId && activeCommander(this.state,x))
        .reduce((sum,x)=>sum+this.attackPower(x,terrain),0) : this.attackPower(a, terrain);
      if (own >= this.pcDefense(pc) * this.rules.combat.pcCaptureRatio * this.assaultMargin()) {
        this.add(cmd, 'attack_pc', { tactic: this.bestTactic(terrain, this.rules.combat.pcTactic) });
        return true;
      }
      // Too strong to storm: lay siege to starve it (260).
      if (enemyNation && this.add(cmd, 'siege_pc', {})) return true;
    }
    return false;
  }

  private assaultMargin(): number {
    return Math.max(this.rules.ai.safetyRatio, this.attackRatio * 0.85);
  }

  private nearestOwnPc(from: HexId, exclude?: HexId): PopulationCenter | undefined {
    let best: PopulationCenter | undefined;
    let bd = Infinity;
    for (const p of this.ownPcs) {
      if (p.hex === exclude) continue;
      const d = distanceIds(from, p.hex);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  /** Pick an offensive target and march on it. */
  private strike(a: Army, cmd: Character): boolean {
    const f = this.armyFlood(a);
    const points = this.armyPoints(a);
    const own = (t: Terrain): number => this.attackPower(a, t);
    let best: { hex: HexId; score: number; kind: 'pc' | 'army'; tactic: Tactic } | null = null;
    // PCs
    for (const pc of this.objectives) {
      if (pc.nationId === this.nationId) continue;
      if (pc.nationId === null ? false : !this.isEnemy(pc.nationId)) continue;
      if (pc.hidden || !this.knowsPc(pc)) continue;
      const cost = costTo(this.g, f, pc.hex);
      if (!Number.isFinite(cost)) continue;
      const claims = this.claimed.has(`army:${pc.hex}`) ? 1 : 0;
      const need = this.pcDefense(pc) * this.rules.combat.pcCaptureRatio * this.assaultMargin();
      if (this.strategic && (claims || pc.hex === a.hex)) continue;
      const near = this.strategic ? this.enemyArmies().filter(e => distanceIds(e.hex,pc.hex)===1)
        .reduce((sum,e)=>sum+this.attackPower(e,this.terrainAt(pc.hex))*0.3,0) : this.threatNear(pc.hex,1)*0.5;
      if (own(this.terrainAt(pc.hex)) < need + near * this.attackRatio) continue;
      const turns = Math.ceil(cost / points);
      const value = SIZE_VALUE[pc.size] + (pc.capital ? 3 : 0) + (pc.nationId === null ? 0.5 : 1);
      const score = this.strategic ? (value + (pc.capital ? 5 : 0) + (turns===1 ? 2 : 0)) / (1 + turns) : value / (1 + turns) - claims;
      if (!best || score > best.score || (score === best.score && pc.hex < best.hex)) {
        best = { hex: pc.hex, score, kind: 'pc', tactic: this.bestTactic(this.terrainAt(pc.hex), this.rules.combat.pcTactic) };
      }
    }
    // weaker enemy armies in the field
    for (const e of this.enemyArmies()) {
      const cost = costTo(this.g, f, e.hex);
      if (!Number.isFinite(cost)) continue;
      const theirs = this.enemyArmiesAt(e.hex).reduce((s, x) => s + this.defensePower(x, e.hex), 0);
      if (own(this.terrainAt(e.hex)) < theirs * this.attackRatio) continue;
      const turns = Math.ceil(cost / points);
      if (this.strategic && this.claimed.has('army:'+e.hex)) continue;
      const emergency = this.strategic && this.ownPcs.some(p=>p.capital && distanceIds(e.hex,p.hex)<=2);
      const score = (1 + armyTroopCount(e) / 400) / (1 + turns) + (emergency ? 8 : 0);
      if (!best || score > best.score || (score === best.score && e.hex < best.hex)) {
        best = { hex: e.hex, score, kind: 'army', tactic: this.bestTactic(this.terrainAt(e.hex), this.expectedTactic([e])) };
      }
    }
    if (!best) return false;
    const need = armyFoodNeed(a, this.rules);
    const turns = Math.max(1, Math.ceil(costTo(this.g, f, best.hex) / points));
    const home = pcAt(this.state, a.hex);
    const atHome = !!home && home.nationId === this.nationId;
    if (!atHome && a.food < need && !(this.strategic && turns===1 && best.kind==='pc')) {
      // out of food in the field: go home instead
      const back = this.nearestOwnPc(a.hex);
      return back ? this.moveArmyToward(cmd, a, back.hex) : false;
    }
    if (this.strategic) {
      let plan = planArmyMove(this.state,a,{destination:best.hex,forced:false},this.rules);
      if (typeof plan === 'string' || !plan.steps.length) return false;
      // Spend morale only when the extra distance turns a march into a decisive attack.
      let forced = false;
      if (plan.outOfPoints && a.morale >= 45 && a.food >= need &&
          plan.fullCost <= this.rules.movement.forcedMarchPoints && best.score >= 2) {
        const push = planArmyMove(this.state,a,{destination:best.hex,forced:true},this.rules);
        if (typeof push !== 'string' && !push.outOfPoints) {
          plan = push;
          forced = true;
        }
      }
      const path = plan.steps.map(step=>step.hex);
      const block = path.slice(0,-1).find(h=>this.enemyArmiesAt(h).length);
      if (block) {
        const enemies=this.enemyArmiesAt(block);
        if (this.attackPower(a,this.terrainAt(block)) < enemies.reduce((sum,e)=>sum+this.defensePower(e,block),0)*this.attackRatio) return false;
        path.length=path.indexOf(block)+1;
        best={hex:block,kind:'army',score:best.score,tactic:this.bestTactic(this.terrainAt(block),this.expectedTactic(enemies))};
      }
      if (!this.add(cmd,forced ? 'force_march' : 'move_army',{path})) return false;
      this.claimed.add('army:'+best.hex);
      // Combat comes before movement (rulebook X-10): the attack is ordered once the army stands there.
      if (!block && plan.outOfPoints && atHome && a.food < need*(turns+1)) {
        const amount = Math.min(armyTroopCount(a)*this.rules.command.foodCarryPerTroop-a.food,need*(turns+1)-a.food,this.res.food);
        if (amount>0) this.add(cmd,'pick_up_food',{amount},{gold:0,food:amount},{discretionary:false});
      }
      if (atHome) this.recruit(a,cmd,home!);
      return true;
    }
    if (!this.moveArmyToward(cmd, a, best.hex)) return false;
    this.claimed.add(`army:${best.hex}`);
    if (atHome) {
      // supplies for the trip, then reinforcements (recruitment runs before movement)
      if (a.food < need * (turns + 2)) {
        const cap = armyTroopCount(a) * this.rules.command.foodCarryPerTroop - a.food;
        const amount = Math.min(cap, need * (turns + 3) - a.food, Math.max(0, this.res.food - need));
        if (amount > 0) this.add(cmd, 'pick_up_food', { amount }, { gold: 0, food: amount }, { discretionary: false });
      }
      this.recruit(a, cmd, home!);
    }
    return true;
  }

  /** Garrison duty: hold the most threatened PC (or the capital), recruit and drill at home. */
  private garrison(a: Army, cmd: Character, capital: PopulationCenter | undefined, isGarrison: boolean): void {
    const here = pcAt(this.state, a.hex);
    const atOwnPc = !!here && here.nationId === this.nationId;
    // Give field armies rations before the next march, even while recruiting.
    if (this.strategic && atOwnPc && this.slotsLeft(cmd)>1) {
      const need = armyFoodNeed(a,this.rules);
      const amount = Math.min(need*2-a.food, this.res.food-this.foodNeed(),
        armyTroopCount(a)*this.rules.command.foodCarryPerTroop-a.food);
      if (amount>0) this.add(cmd,'pick_up_food',{amount},{gold:0,food:amount},{discretionary:false});
    }
    // post: the most threatened own PC nearby, else the capital (garrison army), else stay at / return to an own PC
    let post: PopulationCenter | undefined;
    let worst = 0;
    for (const p of this.ownPcs) {
      if (distanceIds(p.hex, a.hex) > 8) continue;
      const t = this.threatNear(p.hex, 2);
      const score = this.strategic ? t * (p.capital ? 4 : 1 + SIZE_VALUE[p.size]/5) /
        (1 + distanceIds(p.hex,a.hex)/4) : t;
      if (score > worst) {
        worst = score;
        post = p;
      }
    }
    if (!post) post = isGarrison ? capital : atOwnPc ? here : this.nearestOwnPc(a.hex);
    if (atOwnPc) this.recruit(a, cmd, here!);
    if (post && post.hex !== a.hex) {
      this.moveArmyToward(cmd, a, post.hex);
      return;
    }
    if (atOwnPc && this.threatNear(a.hex, 2) > 0) this.add(cmd, 'defend', { tactic: 'standard' });
    else if (atOwnPc) this.train(a, cmd);
  }

  private recruit(a: Army, cmd: Character, pc: PopulationCenter): void {
    if (this.slotsLeft(cmd) <= 0) return;
    const troops = armyTroopCount(a);
    const target = this.rules.ai.armyTargetTroops;
    if (troops >= target) return;
    this.recruitInto(cmd, pc, target - troops, 30, false);
  }

  /**
   * Recruit up to `max` troops at `pc` (first affordable type of RECRUIT_ORDER),
   * limited by the PC's per-turn cap, the recruiting budget share, resources, the
   * gold upkeep room and the food balance. Returns true if an order was added.
   */
  /** Recruit into the commander's army, or (hire) hire a new army of one troop type (order 770). */
  private recruitInto(cmd: Character, pc: PopulationCenter, max: number, min: number, skipValidate: boolean, hire = false): boolean {
    const used = this.recruitedAt.get(pc.id) ?? 0;
    if (recruitableAt(this.rules, pc, used) <= 0) return false;
    const fee = hire ? this.rules.command.hireArmy.gold : 0;
    const budget = Math.floor((this.spendable() * this.recruitShare) / 100) - fee;
    if (budget <= 0) return false;
    const upkeepRoom = this.upkeepRoom();
    const foodIncome = nationIncome(this.state, this.nationId, this.rules).resources.food;
    const foodRoom = foodIncome - this.foodNeed() + this.res.food / 10;
    for (const type of RECRUIT_ORDER) {
      const unit = troopUnitCost(this.state, this.rules, type);
      const up = this.rules.troops.upkeep[type];
      const wage = up.gold * armyUpkeepFactor(this.state, this.nationId, this.rules);
      let n = Math.min(recruitableAt(this.rules, pc, used), max, Math.floor(budget / Math.max(1, unit.gold)));
      for (const k of RESOURCE_KINDS) if (unit[k]) n = Math.min(n, Math.floor(Math.min(this.res[k], availableStores(this.state, this.nationId, pc.hex, k, this.rules)) / unit[k]!));
      if (wage > 0) n = Math.min(n, Math.floor(upkeepRoom / wage));
      if (up.food > 0) n = Math.min(n, Math.floor(foodRoom / up.food));
      n = Math.floor(n / 10) * 10;
      if (n < min) continue;
      const cost: Cost = { gold: unit.gold * n + fee };
      for (const k of RESOURCE_KINDS) if (unit[k]) cost[k] = unit[k]! * n;
      if (this.add(cmd, hire ? 'create_army' : 'recruit', { troopType: type, count: n }, cost, { skipValidate })) {
        this.recruitedAt.set(pc.id, used + n);
        this.addedUpkeep += wage * n;
        return true;
      }
    }
    return false;
  }

  /**
   * Extra gold upkeep per turn the nation can take on: net income above the
   * minNetIncomePercent margin, plus what a treasury above the reserve could pay
   * for `reserveTurns * 4` turns (so hoarded gold is put to use).
   */
  private upkeepRoom(): number {
    const net = this.income - this.upkeep - this.addedUpkeep;
    const margin = (this.income * this.rules.ai.minNetIncomePercent) / 100;
    const hoard = Math.max(0, this.spendable()) / Math.max(1, this.rules.ai.reserveTurns * 4);
    return net - margin + hoard;
  }

  private train(a: Army, cmd: Character): void {
    if (this.slotsLeft(cmd) <= 0 || !this.optional()) return;
    const max = this.rules.command.trainMax;
    // Manoeuvres are free: drill whenever some troops can still improve.
    if (!TROOP_TYPES.some((t) => (a.troops[t]?.count ?? 0) > 0 && a.troops[t]!.training < max)) return;
    this.add(cmd, 'train_troops', {}, { gold: 0 });
  }

  /** New armies: commanders without an army at a big enough own PC. */
  private planNewArmies(existing: number): void {
    const rich = Math.floor(Math.max(0, this.spendable()) / 20000);
    const wanted = Math.min(6, Math.max(1, Math.ceil(this.ownPcs.length / 3)) + rich);
    if (existing >= wanted) return;
    const minSize = PC_SIZES.indexOf(this.rules.command.createArmyMinPcSize);
    for (const c of this.chars) {
      if (existing >= wanted) return;
      if (this.busy.has(c.id) || c.armyId || c.ranks.command < this.rules.command.minCommandRank) continue;
      if (this.roleOf(c) !== 'command') continue;
      const pc = pcAt(this.state, c.hex);
      if (!pc || pc.nationId !== this.nationId || PC_SIZES.indexOf(pc.size) < minSize) continue;
      if (this.slotsLeft(c) < 1 || this.spendable() < this.rules.command.hireArmy.gold + 1000) continue;
      // Hire Army (770) hires the troops itself.
      if (this.recruitInto(c, pc, 400, this.rules.command.hireArmy.minTroops, false, true)) {
        this.busy.add(c.id);
        existing++;
      }
    }
  }

  /** When the treasury cannot carry the upkeep: disband troops to close the gap. */
  private planDisband(led: { a: Army; cmd: Character }[]): void {
    const perPoint = this.ownPcs.reduce((s, p) => s + this.rules.production.goldBySize[p.size], 0) / 100;
    const taxRoom = Math.max(0, this.rules.ai.tax.emergencyMax - this.nation.taxRate) * perPoint;
    const deficit = this.upkeep - this.income - taxRoom - this.gold / Math.max(1, this.rules.ai.reserveTurns);
    if (deficit <= 0 || led.length === 0) return;
    let gap = deficit;
    const armies = [...led].sort((p, q) => armyTroopCount(q.a) - armyTroopCount(p.a));
    for (const { a, cmd } of armies) {
      for (const t of ['levies', 'lightInf', 'archers', 'lightCav', 'heavyInf', 'heavyCav'] as TroopType[]) {
        if (gap <= 0) return;
        const st = a.troops[t];
        const up = this.rules.troops.upkeep[t].gold * armyUpkeepFactor(this.state, this.nationId, this.rules);
        if (!st || up <= 0) continue;
        const n = Math.min(st.count, Math.ceil(gap / up));
        if (n > 0 && this.add(cmd, 'disband_troops', { troopType: t, count: n }, { gold: 0 }, { discretionary: false })) gap -= n * up;
      }
    }
  }

  // -------------------------------------------------------------------------
  // characters
  // -------------------------------------------------------------------------

  /**
   * Bridges (475 / 490). Defence: a PC of ours with a bridge toward stronger enemy armies
   * (within rules.ai.bridgeThreatRadius beyond it) tears the bridge down. Attack: a torn-down
   * bridge at one of our PCs is rebuilt when our armies there could push on to an enemy PC
   * across the river and nothing dangerous waits on the far bank.
   */
  private planBridges(): void {
    if (!this.side) return;
    const radius = this.rules.ai.bridgeThreatRadius;
    const builder = (hex: HexId): Character | undefined => this.chars
      .filter((c) => c.hex === hex && c.ranks.command > 0 && this.slotsLeft(c) > 0 && !this.slot(c).types.has('command') && isCharacterFree(c))
      .sort((a, b) => Number(!!commandedArmy(this.state, a)) - Number(!!commandedArmy(this.state, b)) || (a.id < b.id ? -1 : 1))[0];
    for (const pc of this.ownPcs) {
      const hex = this.state.hexes[pc.hex];
      if (!hex) continue;
      const ownDefense = pcDefenseStrength(pc, this.rules) +
        this.armiesAt(pc.hex).filter((a) => this.isFriend(a.nationId)).reduce((s, a) => s + this.defensePower(a, pc.hex), 0);
      for (const n of neighbors(parseHexId(pc.hex))) {
        const across = hexId(n.col, n.row);
        if (!edgeFeatures(this.state, pc.hex, across)?.includes('bridge')) continue;
        const threat = this.enemyArmies()
          .filter((a) => distanceIds(a.hex, across) <= radius && distanceIds(a.hex, pc.hex) > 0)
          .reduce((s, a) => s + this.attackPower(a, this.terrainAt(pc.hex)), 0);
        if (threat <= 0 || threat < ownDefense) continue;
        const c = builder(pc.hex);
        if (c && this.add(c, 'destroy_bridge', { hexId: across })) this.busy.add(c.id);
      }
    }
    for (const key of this.state.bridgeRuins ?? []) {
      const [a, b] = key.split('|') as [HexId, HexId];
      const pc = [a, b].map((h) => pcAt(this.state, h)).find((p) => p?.nationId === this.nationId);
      if (!pc) continue;
      const across = pc.hex === a ? b : a;
      const cost = bridgeCost(this.state, pc.hex, across, this.rules);
      if (typeof cost === 'string' || this.spendable() < cost.gold * 2) continue;
      if (availableStores(this.state, this.nationId, pc.hex, 'timber', this.rules) < cost.timber) continue;
      const ours = this.armiesAt(pc.hex).filter((x) => x.nationId === this.nationId).reduce((s, x) => s + this.attackPower(x, this.terrainAt(across)), 0);
      if (ours <= 0 || this.threatNear(across, 2) * this.attackRatio > ours) continue;
      const prize = this.objectives.some((p) => p.nationId && this.isEnemy(p.nationId) && this.knowsPc(p) && distanceIds(p.hex, across) <= radius + 1 &&
        ours >= this.pcDefense(p) * this.rules.combat.pcCaptureRatio * this.assaultMargin());
      if (!prize) continue;
      const c = builder(pc.hex);
      if (c && this.add(c, 'build_bridge', { hexId: across }, { gold: cost.gold })) this.busy.add(c.id);
    }
  }

  /** Duels: challenge a known enemy we should beat; refuse when a stronger one stands here. */
  private planDuels(): void {
    const { challengeRatio, refuseRatio } = this.rules.ai.duels;
    for (const c of this.chars) {
      if (this.slotsLeft(c) <= 0) continue;
      const mine = duelValue(this.state, c, this.rules);
      const foes = Object.values(this.state.characters)
        .filter((t) => t.hex === c.hex && t.status === 'active' && this.isEnemy(t.nationId) && this.sees(t.hex) && this.knownCharacter(t))
        .map((t) => ({ t, v: duelValue(this.state, t, this.rules) }))
        .sort((a, b) => b.v - a.v || (a.t.id < b.t.id ? -1 : 1));
      const prey = foes.find((f) => mine >= f.v * challengeRatio && !(commandedArmy(this.state, f.t) && !c.armyId));
      if (prey && !foes.some((f) => f.v * refuseRatio > mine) && this.add(c, 'challenge', { characterId: prey.t.id })) continue;
      if (foes.some((f) => f.v * refuseRatio > mine && !(commandedArmy(this.state, c) && !f.t.armyId))) this.add(c, 'refuse_challenges', {});
    }
  }

  private planCharacters(): void {
    this.planDuels();
    this.planCompanies();
    for (const c of this.chars) {
      const refuge = c.armyId ? this.doomed.get(c.armyId) : undefined;
      if (refuge && !commandedArmy(this.state, c) && this.moveCharacterToward(c, refuge, 'home')) continue;
      this.pickUpArtifact(c);
      if (this.busy.has(c.id) || commandedArmy(this.state, c)) continue;
      const role = this.roleOf(c);
      if (role === 'emissary') this.emissary(c);
      else if (role === 'agent') this.agent(c);
      else if (role === 'mage') this.mage(c);
      else if (c.ranks.emissary >= this.rules.emissary.influence.minRank) this.emissary(c);
      else this.idle(c);
    }
  }

  private pickUpArtifact(c: Character): void {
    if (c.artifacts.length >= this.rules.magic.maxArtifactsPerCharacter) return;
    for (const id of Object.keys(this.state.artifacts).sort()) {
      const art = this.state.artifacts[id]!;
      if (art.location.kind === 'hex' && art.location.hex === c.hex && !art.hidden && !this.claimed.has(`artifact:${id}`)) {
        if (this.add(c, 'pick_up_artifact', { artifactId: id })) {
          this.claimed.add(`artifact:${id}`);
          return;
        }
      }
    }
  }

  /**
   * Reveal the fog of war. Goals: unseen hexes on the edge of what we see (more so near
   * known enemies, i.e. the borders), roads, and known sites (map knowledge: capitals /
   * major towns whose hex we know) we have not looked at for a while. Never queries
   * unseen settlements or armies.
   */
  private explore(c: Character): boolean {
    const sc = this.rules.ai.scouting;
    if (!this.sight || !this.side || !this.strategic || c.armyId || this.scouts.length >= sc.maxScouts ||
        this.slotsLeft(c)===0 || !this.ownPcs.length) return false;
    const intel = this.state.intel[this.nationId] ?? {};
    const reach = this.rules.movement.characterPoints;
    const stale = (hex: HexId): boolean => { const s = intel[hex]; return !s || this.state.turn - s.turn >= sc.siteStaleTurns; };
    const sites = new Set((this.state.nations[this.nationId]?.knownSites ?? []).filter((h) => !this.sees(h) && stale(h)));
    // Arrived at a stale known site: look around it.
    if (sites.has(c.hex) && c.ranks.agent > 0 && this.add(c, 'scout_area', {})) { this.scouts.push(c.hex); return true; }
    const enemyHexes = [
      ...Object.values(intel).filter((s) => (s.pc?.nationId && this.isEnemy(s.pc.nationId)) || (s.armies ?? []).some((a) => this.isEnemy(a.nationId))).map((s) => s.hex),
      ...this.enemyArmies().map((a) => a.hex),
    ];
    let best = -Infinity;
    let goal: HexId | undefined;
    const origin=this.ownPcs[(this.state.turn + this.scouts.length) % this.ownPcs.length]!;
    for (const hex of Object.values(this.state.hexes)) {
      if (this.sees(hex.id) || isWater(hex.terrain)) continue;
      if (this.scouts.some(h=>distanceIds(h,hex.id)<4)) continue;
      const fromMe = distanceIds(c.hex, hex.id);
      let score: number;
      if (sites.has(hex.id)) {
        if (fromMe > reach * sc.siteRangeTurns) continue;
        score = sc.siteWeight - fromMe / reach;
      } else {
        if (intel[hex.id]?.pc) continue;
        const d=distanceIds(origin.hex,hex.id);
        if (d<sc.minRange || d>sc.maxRange || fromMe>reach) continue;
        const roads=Object.values(hex.edges).filter(e=>e?.includes('road')).length;
        score=roads*2 + (hex.terrain==='plains'?1:0) - Math.abs(d-5)*0.4;
        const edge = neighbors(parseHexId(hex.id)).some((n) => this.sees(hexId(n.col, n.row)));
        if (edge) {
          score += sc.borderWeight;
          if (enemyHexes.some((e) => distanceIds(e, hex.id) <= 3)) score += sc.enemyBorderWeight;
        }
      }
      score += this.rng.int(0,100)/100;
      if (score>best) { best=score; goal=hex.id; }
    }
    if (!goal) return false;
    const moved = distanceIds(c.hex, goal) <= reach ? this.add(c,'move_character',{destination:goal},{gold:0},{why:'scout'}) : this.moveCharacterToward(c, goal, 'scout');
    if (!moved) return false;
    this.scouts.push(goal);
    if (c.ranks.agent>0) this.add(c,'scout_area',{});
    return true;
  }

  /** Characters without a job scout or return to the capital. */
  private idle(c: Character): void {
    if (c.ranks.mage && this.strategic && pcAt(this.state,c.hex)?.nationId===this.nationId &&
        this.add(c,'prentice_magery',{})) return;
    if (this.explore(c)) return;
    const cap = capitalOf(this.state, this.nationId);
    if (cap && c.hex !== cap.hex && !c.armyId) this.moveCharacterToward(c, cap.hex, 'home');
  }

  private emissaryChance(c: Character, odds: { base: number }, difficulty: number, bonus = 0): number {
    const e = this.rules.emissary;
    return actionChance(odds.base, effectiveRank(this.state, c, 'emissary'), e.rankFactor, difficulty, e.minChance, e.maxChance, bonus);
  }

  private pcDiff(pc: PopulationCenter): number {
    const e = this.rules.emissary;
    return e.sizeDifficulty[pc.size] + e.fortificationDifficulty[pc.fortification];
  }

  /** Commanders at the capital or a threatened settlement raise its walls (494) when the treasury allows. */
  private planWalls(): void {
    const e = this.rules.emissary;
    for (const c of this.chars) {
      const pc = pcAt(this.state, c.hex);
      if (!pc || pc.nationId !== this.nationId || c.ranks.command < e.fortify.minRank || this.slotsLeft(c) <= 0) continue;
      const next = FORTIFICATIONS[FORTIFICATIONS.indexOf(pc.fortification) + 1];
      if (!next || !(pc.capital || this.threatNear(pc.hex, 3) > 0) || this.spendable() < e.fortify.cost[next] * 2 || !this.optional()) continue;
      this.add(c, 'fortify_pc', { pcId: pc.id }, { gold: e.fortify.cost[next] });
    }
  }

  /** Emissary action in the current hex; returns true if the emissary should stay to repeat it. */
  private emissaryAct(c: Character): boolean {
    const e = this.rules.emissary;
    const ai = this.rules.ai;
    const rank = c.ranks.emissary;
    const pc = pcAt(this.state, c.hex);
    if (pc && pc.nationId === this.nationId) {
      if (pc.loyalty < ai.lowLoyalty && rank >= e.influence.minRank) return this.add(c, 'influence_up', { pcId: pc.id }) && pc.loyalty + 10 < ai.lowLoyalty;
      const nextSize = PC_SIZES[PC_SIZES.indexOf(pc.size) + 1];
      const cost = e.improve.cost[pc.size];
      if (nextSize && rank >= e.improve.minRank && pc.loyalty >= e.improve.minLoyalty && this.spendable() >= cost * 1.5 && this.optional()) {
        if (this.add(c, 'improve_pc', { pcId: pc.id }, { gold: cost })) return false;
      }
      return false;
    }
    if (pc && !pc.hidden) {
      const owner = pc.nationId;
      const loyalty = this.estimate(pc).loyalty;
      // 525: wear the loyalty down; at 15 or less the PC may come over to us.
      // An opponent's army in the PC blocks any influence: leave it to our agents first.
      if ((owner === null || this.isEnemy(owner)) && !this.enemyArmiesAt(pc.hex).length) {
        if (rank >= e.influence.minRank && rank >= ai.influenceRankBySize[pc.size] && !pc.capital) {
          const rel = owner ? relationToward(this.state, owner, this.nationId) : 0;
          const p = this.emissaryChance(c, e.influence, loyalty * e.influence.loyaltyFactor + this.pcDiff(pc) - rel * e.influence.relationFactor);
          // in a company every attempt wears the loyalty down: accept lower odds each
          const company = this.chars.filter((o) => o.id !== c.id && o.hex === c.hex && this.roleOf(o) === 'emissary').length;
          if (p >= ai.emissaryMinChance / (1 + company) && this.add(c, 'influence_down', { pcId: pc.id })) return true;
        }
      }
      return false;
    }
    if (!pc && rank >= e.camp.minRank && this.spendable() >= e.camp.cost * 2 && this.optional()) {
      const founder = c.name.replace(/[^\p{L}]/gu, '').slice(0, 12) || 'West';
      const name = founder.charAt(0).toUpperCase() + founder.slice(1) + 'stead';
      if (this.add(c, 'create_camp', { name }, { gold: 0 })) return false;
    }
    return false;
  }

  private emissary(c: Character): void {
    const stay = this.emissaryAct(c);
    if (stay || this.slotsLeft(c) <= 0) return;
    const e = this.rules.emissary;
    let best = this.emissaryTarget(c);
    if (!best && this.spendable() >= e.camp.cost * 2 && c.ranks.emissary >= e.camp.minRank) {
      const site = this.campSite(this.charFlood(c));
      if (site) best = { hex: site, score: 1 };
    }
    if (best) {
      const target: EmissaryTarget = best;
      if (target.claim?.startsWith('company:')) this.joinCompany(target.claim);
      else {
        this.claimed.add(`emissary:${target.hex}`);
        if (target.claim) this.claimed.add(target.claim);
      }
      // Alone on the road: it works on the PC's loyalty (a real company is formed in planCompanies).
      this.moveCharacterToward(c, target.hex, 'emissary');
    } else this.idle(c);
  }

  /** The best PC for this emissary to work on (own PCs to steady, foreign ones to wear down), or null. */
  private emissaryTarget(c: Character): EmissaryTarget | null {
    const e = this.rules.emissary;
    const ai = this.rules.ai;
    const f = this.charFlood(c);
    const pts = this.rules.movement.characterPoints;
    let best: EmissaryTarget | null = null;
    const consider = (hex: HexId, value: number, claim?: string): void => {
      if (this.claimed.has(`emissary:${hex}`) || (claim && this.claimed.has(claim))) return;
      if (claim?.startsWith('company:') && (this.companyFull(claim, ai.emissaryCompany) || this.dangerous(hex))) return;
      const cost = costTo(this.g, f, hex);
      if (!Number.isFinite(cost)) return;
      const score = value / (1 + Math.ceil(cost / pts));
      if (!best || score > best.score || (score === best.score && hex < best.hex)) best = { hex, score, ...(claim ? { claim } : {}) };
    };
    for (const pc of this.objectives) {
      if (pc.hex === c.hex) continue;
      if (pc.nationId === this.nationId) {
        if (pc.loyalty < ai.lowLoyalty) consider(pc.hex, 3 + (ai.lowLoyalty - pc.loyalty) / 10);
        else if (pc.size !== 'city' && c.ranks.emissary >= e.improve.minRank && this.spendable() >= e.improve.cost[pc.size] * 1.5) consider(pc.hex, 1);
        continue;
      }
      if (pc.hidden || !this.knowsPc(pc)) continue;
      const owner = pc.nationId;
      const rank = effectiveRank(this.state, c, 'emissary');
      // small emissaries level up on small, unfortified PCs; armies of the owner block influence
      if (rank < ai.influenceRankBySize[pc.size] || this.enemyArmiesAt(pc.hex).length) continue;
      const growth = Math.min(1, rank / 100);
      const exposed = (pc.fortification === 'none' ? 1 : 0) + (pc.loyalty <= e.influence.takeoverLoyalty * 2 ? 1 : 0);
      const value = 1.5 + SIZE_VALUE[pc.size] * growth + exposed;
      if (owner === null && this.side) consider(pc.hex, value + 0.5, `company:${pc.hex}`);
      else if (owner && this.isEnemy(owner) && !pc.capital && this.estimate(pc).loyalty <= 60) consider(pc.hex, value, `company:${pc.hex}`);
    }
    return best;
  }

  /** May this character take part in an emissary company (as planCharacters would make it an emissary)? */
  private companyEmissary(c: Character): boolean {
    if (this.busy.has(c.id) || c.armyId || c.companyLeaderId || commandedArmy(this.state, c)) return false;
    if (this.slotsLeft(c) <= 0) return false;
    const role = this.roleOf(c);
    return role === 'emissary' || (role !== 'agent' && role !== 'mage' && c.ranks.emissary >= this.rules.emissary.influence.minRank);
  }

  /** A hex of ours where a company may gather: our own PC, no enemy army on or next to it, nor a known enemy character. */
  private safeRally(hex: HexId): boolean {
    return pcAt(this.state, hex)?.nationId === this.nationId && !this.dangerous(hex);
  }

  /**
   * Emissary companies (745-820): emissaries bound for the same foreign PC gather at a safe
   * PC of ours, form a company under one with Command, and travel together; they arrive on
   * the same turn and wear the loyalty down from the next emissary phase. Without a
   * commander or a safe rally point within rules.ai.companyRallyTurns they go separately
   * (emissary()). Companies already formed march on, work their PC, or disband when no
   * safe target is left.
   */
  private planCompanies(): void {
    const ai = this.rules.ai;
    const reach = this.rules.movement.characterPoints * ai.companyRallyTurns;
    // 1. Companies already formed.
    for (const lead of this.chars) {
      if (lead.companyLeaderId !== lead.id || this.busy.has(lead.id)) continue;
      const members = this.chars.filter((m) => m.id !== lead.id && m.companyLeaderId === lead.id && m.hex === lead.hex);
      if (!members.length) continue;
      const party = [lead, ...members];
      for (const m of party) this.busy.add(m.id);
      const pc = pcAt(this.state, lead.hex);
      // At a foreign PC and safe: everyone works on it (emissaries act before movement).
      let working = false;
      if (pc && pc.nationId !== this.nationId && !this.dangerous(lead.hex)) for (const m of party) if (this.emissaryAct(m)) working = true;
      if (working) continue;
      const target = this.emissaryTarget(lead);
      if (target?.claim?.startsWith('company:')) {
        for (let i = 0; i < party.length; i++) this.joinCompany(target.claim);
        const route = routeTo(this.g, this.charFlood(lead), target.hex) ?? (() => {
          const near = this.closestReachable(this.charFlood(lead), target.hex);
          return near ? routeTo(this.g, this.charFlood(lead), near) : null;
        })();
        const path = route ? cutRoute(this.g, this.charFlood(lead), route, this.rules.movement.characterPoints) : [];
        const dest = path[path.length - 1];
        if (dest && dest !== lead.hex && this.add(lead, 'move_company', { destination: dest }, { gold: 0 }, { skipValidate: true, why: 'company' })) continue;
      }
      // Nothing worth the march: release everyone to work alone.
      this.add(lead, 'disband_company', {}, { gold: 0 }, { skipValidate: true });
      for (const m of party) this.busy.delete(m.id);
    }
    // 2. New companies: group free emissaries by the PC each would pick.
    const groups = new Map<string, { target: EmissaryTarget; chars: Character[] }>();
    for (const c of this.chars) {
      if (!this.companyEmissary(c)) continue;
      const here = pcAt(this.state, c.hex);
      if (here && here.nationId !== this.nationId) continue; // already at work on a foreign PC
      const t = this.emissaryTarget(c);
      if (!t?.claim?.startsWith('company:')) continue;
      const g = groups.get(t.claim) ?? { target: t, chars: [] };
      g.chars.push(c);
      groups.set(t.claim, g);
    }
    for (const key of [...groups.keys()].sort()) {
      const { target, chars } = groups.get(key)!;
      if (chars.length < 2) continue;
      // The commander: the best Command rank standing at a safe PC of ours.
      const lead = chars
        .filter((c) => c.ranks.command > 0 && this.slotsLeft(c) >= 2 && this.safeRally(c.hex))
        .sort((a, b) => b.ranks.command - a.ranks.command || (a.id < b.id ? -1 : 1))[0];
      if (!lead) continue;
      const rally = lead.hex;
      const others = chars
        .filter((c) => c.id !== lead.id && (c.hex === rally || (routeTo(this.g, this.charFlood(c), rally)?.length ?? Infinity) <= reach))
        .slice(0, ai.emissaryCompany - 1);
      if (!others.length) continue;
      const party = [lead, ...others];
      for (const m of party) {
        this.busy.add(m.id);
        this.joinCompany(key);
      }
      const ready = others.filter((m) => m.hex === rally);
      if (ready.length) {
        // Form up and set out at once: create (-16) and join (-15) run before Move Company in the movement phase.
        this.add(lead, 'create_company', {}, { gold: 0 });
        for (const m of ready) {
          this.add(m, 'join_company', { characterId: lead.id }, { gold: 0 }, { skipValidate: true });
        }
        const f = this.charFlood(lead);
        const route = routeTo(this.g, f, target.hex);
        const path = route ? cutRoute(this.g, f, route, this.rules.movement.characterPoints) : [];
        const dest = path[path.length - 1];
        if (dest) this.add(lead, 'move_company', { destination: dest }, { gold: 0 }, { skipValidate: true, why: 'company' });
      } else this.emissaryAct(lead); // wait at the rally point, doing what can be done here
      for (const m of others) if (m.hex !== rally) this.moveCharacterToward(m, rally, 'company');
    }
  }


  private readonly companies = new Map<string, number>();
  private blocked: Set<HexId> | undefined;

  private companyFull(key: string, max: number): boolean {
    return (this.companies.get(key) ?? 0) >= max;
  }

  private joinCompany(key: string): void {
    this.companies.set(key, (this.companies.get(key) ?? 0) + 1);
  }

  /** Enemy PCs our emissaries could wear down if the opponent's army there were gone. */
  private blockedInfluence(): Set<HexId> {
    this.blocked ??= new Set(this.objectives
      .filter((p) => p.nationId && !p.capital && !p.hidden && this.isEnemy(p.nationId) && this.knowsPc(p) && this.enemyArmiesAt(p.hex).length > 0)
      .map((p) => p.hex));
    return this.blocked;
  }

  /** Nearest empty hex near own land where a camp could be founded. */
  private campSite(f: Flood): HexId | null {
    const camp = this.rules.emissary.camp;
    let best: HexId | null = null;
    let bc = Infinity;
    const pcsHexes = Object.values(this.state.pcs).filter((p) => this.knowsPc(p)).map((p) => p.hex);
    for (let i = 0; i < f.dist.length; i++) {
      const d = f.dist[i]!;
      if (!Number.isFinite(d) || d >= bc || d === 0) continue;
      const id = this.g.ids[i]!;
      const hex = this.state.hexes[id]!;
      if (hex.pcId || !camp.terrains.includes(hex.terrain) || this.claimed.has(`emissary:${id}`)) continue;
      if (pcsHexes.some((p) => distanceIds(p, id) <= camp.minPcDistance)) continue;
      const nearOwn = this.ownPcs.some((p) => distanceIds(p.hex, id) <= 3);
      if (!nearOwn) continue;
      best = id;
      bc = d;
    }
    return best;
  }

  private agentChance(c: Character, action: { base: number }, difficulty: number, target?: Character): number {
    const r = this.rules.agent;
    const bonus = effectiveStealth(this.state, c) * r.stealthFactor + (c.status === 'hidden' ? r.hiddenBonus : 0);
    const p = actionChance(action.base, effectiveRank(this.state, c, 'agent'), r.rankFactor, difficulty, r.minChance, r.maxChance, bonus);
    return target ? applyProtection(p, protectionOf(this.state, target)) : p;
  }

  private knownCharacter(c: Character): boolean {
    const seen = this.state.characterSightings?.[this.nationId]?.[c.id];
    if (!this.sight || (this.sight[c.hex] && commandedArmy(this.state, c))) return true;
    if (seen) return seen.hex === c.hex && seen.turn >= this.state.turn - 1;
    const snap = this.state.intel[this.nationId]?.[c.hex];
    return !!snap && snap.turn >= this.state.turn - 1 && !!snap.characters?.some(t => t.id === c.id);
  }

  private agent(c: Character): void {
    const r = this.rules.agent;
    const min = this.rules.ai.agentMinChance;
    const rank = c.ranks.agent;
    let stay = false;
    if (this.side) {
      // assassinate the most valuable enemy character here
      if (rank >= r.assassinate.minRank) {
        const targets = Object.values(this.state.characters)
          .filter((t) => t.hex === c.hex && t.status === 'active' && this.isEnemy(t.nationId) && this.knownCharacter(t))
          // army commanders first: killing them opens the PC to our emissaries
          .sort((a, b) => Number(!!commandedArmy(this.state, b)) - Number(!!commandedArmy(this.state, a)) ||
            Math.max(...RANK_KINDS.map((k) => b.ranks[k])) - Math.max(...RANK_KINDS.map((k) => a.ranks[k])) || (a.id < b.id ? -1 : 1));
        for (const t of targets) {
          const pc = pcAt(this.state, t.hex);
          const fort = pc && pc.nationId === t.nationId ? r.fortificationDifficulty[pc.fortification] : 0;
          if (this.agentChance(c, r.assassinate, effectiveRank(this.state, t, 'agent') * r.targetAgentFactor + fort, t) >= min) {
            if (this.add(c, 'assassinate', { characterId: t.id })) {
              stay = true;
              break;
            }
          }
        }
      }
      const pc = pcAt(this.state, c.hex);
      if (!stay && pc && pc.nationId && !pc.hidden && this.isEnemy(pc.nationId)) {
        const diff = this.estimate(pc).loyalty * r.pcLoyaltyFactor + r.fortificationDifficulty[pc.fortification];
        if (this.strategic && !this.state.intel[this.nationId]?.[pc.hex]?.pc?.surveyedTurn &&
            rank >= r.scoutPc.minRank) this.add(c,'scout_pc',{});
        if (rank >= r.steal.minRank && this.agentChance(c, r.steal, diff) >= min) stay = this.add(c, 'steal_gold', { pcId: pc.id });
        if (!stay && pc.fortification !== 'none' && rank >= r.sabotageFortification.minRank && this.agentChance(c, r.sabotageFortification, diff) >= min) {
          stay = this.add(c, 'sabotage_fortification', { pcId: pc.id });
        }
        if (!stay && rank >= r.scoutPc.minRank && this.agentChance(c, r.scoutPc, diff) >= min && this.optional()) this.add(c, 'scout_pc', {});
      }
      // Stealing from a PC of our own side is far less risky (and teaches less) but robs an
      // ally: only when our treasury is short, or for a green agent who cannot face the enemy yet.
      if (!stay && pc && pc.nationId && pc.nationId !== this.nationId && !pc.hidden && rank >= r.steal.minRank &&
          nationSide(this.state, pc.nationId) === this.side && (this.gold < this.reserve || rank < r.assassinate.minRank)) {
        const diff = this.estimate(pc).loyalty * r.pcLoyaltyFactor + r.fortificationDifficulty[pc.fortification];
        if (this.agentChance(c, r.steal, diff) >= min) stay = this.add(c, 'steal_gold', { pcId: pc.id });
      }
    }
    const cap = capitalOf(this.state, this.nationId);
    if (cap && c.hex === cap.hex && rank >= r.guard.minRank) {
      const lurking = Object.values(this.state.characters).some(
        (t) => t.nationId !== this.nationId && (this.sight ? t.status === 'active' && this.sees(t.hex) && this.knownCharacter(t) : isCharacterFree(t)) && distanceIds(t.hex, cap.hex) <= 3 && !this.isFriend(t.nationId),
      );
      if (lurking || !this.side) {
        this.add(c, 'guard', {});
        return;
      }
    }
    if (stay || this.slotsLeft(c) <= 0) return;
    if (!this.side) {
      if (cap) this.moveCharacterToward(c, cap.hex, 'home');
      return;
    }
    // go where enemy PCs (best: rich capitals) or armies are
    const f = this.charFlood(c);
    const pts = this.rules.movement.characterPoints;
    let best: { hex: HexId; score: number } | null = null;
    for (const pc of this.objectives) {
      if (!pc.nationId || pc.hidden || !this.isEnemy(pc.nationId) || !this.knowsPc(pc) || this.claimed.has(`agent:${pc.hex}`)) continue;
      const cost = costTo(this.g, f, pc.hex);
      if (!Number.isFinite(cost)) continue;
      // PCs our emissaries want but an enemy army blocks: go and remove its commander
      const opens = rank >= r.assassinate.minRank && this.blockedInfluence().has(pc.hex) ? 3 : 0;
      const score = (1 + SIZE_VALUE[pc.size] / 2 + (pc.capital ? 2 : 0) + opens) / (1 + Math.ceil(cost / pts));
      if (!best || score > best.score || (score === best.score && pc.hex < best.hex)) best = { hex: pc.hex, score };
    }
    if (best) {
      const target: { hex: HexId; score: number } = best;
      this.claimed.add(`agent:${target.hex}`);
      if (!this.moveCharacterToward(c, target.hex, 'agent') && rank >= r.scoutArea.minRank && this.optional()) this.add(c, 'scout_area', {});
    } else if (!this.explore(c) && rank >= r.scoutArea.minRank && this.optional()) this.add(c, 'scout_area', {});
  }

  /** How much the AI wants a spell (0 = not worth researching). */
  private spellValue(s: Spell): number {
    let v = 0;
    for (const e of s.effects) {
      if (e.type === 'curse') v = Math.max(v, 100);
      else if (e.type === 'locateArtifact') v = Math.max(v, 80);
      else if (e.type === 'lore' && e.lore === 'researchArtifact') v = Math.max(v, 60);
      else if (e.type === 'conjure') v = Math.max(v, 50);
      else if (e.type === 'heal') v = Math.max(v, 40);
      else if (e.type === 'combatPoints' || e.type === 'battleMorale') v = Math.max(v, 30);
      else if (e.type === 'scry' || e.type === 'teleport') v = Math.max(v, 20);
    }
    return v;
  }

  /** Value of an artifact to hunt: lost-list access and big class boosts first. */
  private artifactValue(id: string): number {
    const a = this.state.artifacts[id];
    if (!a || !artifactUsable(this.state, a, this.nationId)) return 0;
    return artifactPower(a) + (a.effects.some((e) => e.type === 'spellAccess') ? 60 : 0);
  }

  private mage(c: Character): void {
    const m = this.rules.magic;
    const ai = this.rules.ai;
    // a secreted artifact we have tracked down lies here: dig for it
    const lead = this.artifactLeadAt(c.hex);
    if (lead && this.slotsLeft(c) > 0 && c.artifacts.length < m.maxArtifactsPerCharacter && this.add(c, 'find_artifact', lead.exact ? { artifactId: lead.id } : {})) {
      this.claimed.add(`artifact:${lead.id}`);
      return;
    }
    this.castSpell(c);
    const home = pcAt(this.state, c.hex)?.nationId === this.nationId;
    if (this.slotsLeft(c) > 0 && home && c.ranks.mage >= m.research.minRank && this.spendable() >= m.research.costGold * 2 && this.optional() &&
        c.spells.length < m.maxKnownSpells) {
      const known = knownSpells(this.state, c);
      const options = Object.keys(this.state.spells).sort().map((id) => this.state.spells[id]!)
        .filter((s) => (s.learnable || s.lost) && !c.spells.includes(s.id) && this.spellValue(s) > 0 &&
          researchBlocks(this.state, c, s).length === 0 && !spellPrerequisite(this.state, known, s) &&
          researchChance({ state: this.state, rules: this.rules, character: c }, s) >= ai.spellMinChance)
        .sort((a, b) => this.spellValue(b) + (b.lost ? 30 : 0) - (this.spellValue(a) + (a.lost ? 30 : 0)) || (a.id < b.id ? -1 : 1));
      // green mages train first (Prentice Magery) unless a lost list is open to them
      const pick = options.find((s) => s.lost || c.ranks.mage >= m.research.difficultyRank.average);
      if (pick) this.add(c, 'research_spell', { spellId: pick.id }, { gold: m.research.costGold });
    }
    if (this.strategic && home && this.slotsLeft(c) > 0) this.add(c, 'prentice_magery', {});
    if (this.slotsLeft(c) <= 0) return;
    const f = this.charFlood(c);
    // curse company: mages with a curse join on the most valuable enemy character we see
    if (this.side && knownSpells(this.state, c).some((id) => this.state.spells[id]?.effects.some((e) => e.type === 'curse'))) {
      // Curses need the victim in the same hex: only chase someone who is likely to stay put (at one
      // of their own settlements) and close enough to reach next turn.
      const reach = this.rules.movement.characterPoints;
      const victim = Object.values(this.state.characters)
        .filter((t) => t.status === 'active' && this.isEnemy(t.nationId) && this.sees(t.hex) && this.knownCharacter(t) &&
          pcAt(this.state, t.hex)?.nationId === t.nationId && costTo(this.g, f, t.hex) <= reach &&
          !this.companyFull(`curse:${t.id}`, ai.curseCompany))
        .sort((a, b) => b.ranks.command + b.ranks.mage + b.ranks.agent - (a.ranks.command + a.ranks.mage + a.ranks.agent) || (a.id < b.id ? -1 : 1))[0];
      if (victim && victim.hex !== c.hex) {
        this.joinCompany(`curse:${victim.id}`);
        if (this.moveCharacterToward(c, victim.hex, 'curse')) return;
      }
    }
    // artifacts: lying in sight, or tracked down by our locate spells (best ones first)
    let best: { hex: HexId; score: number; id: string } | null = null;
    const leads = this.nation.artifactLeads ?? {};
    for (const id of Object.keys(this.state.artifacts).sort()) {
      const art = this.state.artifacts[id]!;
      if (this.claimed.has(`artifact:${id}`) || art.location.kind === 'character') continue;
      const lead = leads[id];
      const fresh = lead && this.state.turn - lead.turn <= ai.artifactLeadTurns ? lead.hex : null;
      const hex = art.location.kind === 'hex' && !art.hidden && this.sees(art.location.hex) ? art.location.hex : fresh;
      if (!hex) continue;
      const cost = costTo(this.g, f, hex);
      if (!Number.isFinite(cost)) continue;
      const score = (1 + this.artifactValue(id)) / (1 + Math.ceil(cost / this.rules.movement.characterPoints));
      if (!best || score > best.score) best = { hex, score, id };
    }
    if (best && c.artifacts.length < m.maxArtifactsPerCharacter) {
      this.claimed.add(`artifact:${best.id}`);
      if (best.hex === c.hex || this.moveCharacterToward(c, best.hex, 'artifact')) return;
    }
    this.idle(c);
  }

  /** A fresh artifact lead at this hex (not yet claimed this turn). */
  private artifactLeadAt(hex: HexId): { id: string; exact: boolean } | null {
    const leads = this.nation.artifactLeads ?? {};
    for (const id of Object.keys(leads).sort()) {
      const l = leads[id]!;
      const a = this.state.artifacts[id];
      if (!a || a.location.kind === 'character' || this.claimed.has(`artifact:${id}`)) continue;
      if (l.hex === hex && this.state.turn - l.turn <= this.rules.ai.artifactLeadTurns) return { id, exact: l.exact };
    }
    return null;
  }

  /** Cast the most useful known spell, if any has a worthwhile target and chance. */
  private castSpell(c: Character): void {
    const range = this.rules.magic.targetRange;
    const ctx = { state: this.state, rules: this.rules, character: c };
    const spells = knownSpells(this.state, c).map((id) => this.state.spells[id]).filter((s): s is Spell => !!s)
      .sort((a, b) => this.spellValue(b) - this.spellValue(a) || (a.id < b.id ? -1 : 1));
    for (const spell of spells) {
      if (spell.cost.health > 0 && c.health <= spell.cost.health + 30) continue;
      if (castChance(ctx, spell) < this.rules.ai.spellMinChance) continue;
      const params = this.spellTarget(c, spell, range);
      if (!params) continue;
      if (this.add(c, 'cast_spell', { spellId: spell.id, ...params }, { gold: spell.cost.gold })) return;
    }
  }

  private spellTarget(c: Character, spell: Spell, range: number): Record<string, OrderParamValue> | null {
    const near = (hex: HexId): boolean => distanceIds(c.hex, hex) <= range;
    for (const e of spell.effects) {
      switch (e.type) {
        case 'heal': {
          const t = Object.values(this.state.characters)
            .filter((x) => x.nationId === this.nationId && isCharacterFree(x) && x.health <= 100 - e.amount && near(x.hex))
            .sort((a, b) => a.health - b.health || (a.id < b.id ? -1 : 1))[0];
          if (t) return { characterId: t.id };
          break;
        }
        case 'loyaltyChange': {
          const t = this.objectives
            .filter((p) => near(p.hex) && (e.amount > 0 ? p.nationId === this.nationId && p.loyalty < this.rules.ai.lowLoyalty : !!p.nationId && !p.hidden && this.isEnemy(p.nationId)))
            .sort((a, b) => a.loyalty - b.loyalty || (a.id < b.id ? -1 : 1))[0];
          if (t) return { pcId: t.id };
          break;
        }
        case 'moraleChange': {
          const t = Object.values(this.state.armies)
            .filter((a) => near(a.hex) && (e.amount < 0 ? this.sees(a.hex) && this.isEnemy(a.nationId) : a.nationId === this.nationId && a.morale < 60))
            .sort((a, b) => armyTroopCount(b) - armyTroopCount(a) || (a.id < b.id ? -1 : 1))[0];
          if (t) return { armyId: t.id };
          break;
        }
        case 'curse': {
          const reach = e.range ?? 0;
          const t = Object.values(this.state.characters)
            .filter((x) => x.status === 'active' && this.isEnemy(x.nationId) && distanceIds(c.hex, x.hex) <= reach && this.sees(x.hex) && this.knownCharacter(x))
            .sort((a, b) => b.ranks.command + b.ranks.mage - (a.ranks.command + a.ranks.mage) || (a.id < b.id ? -1 : 1))[0];
          if (t) return { characterId: t.id };
          break;
        }
        case 'locateArtifact': {
          const leads = this.nation.artifactLeads ?? {};
          const id = Object.keys(this.state.artifacts).sort()
            .filter((x) => this.state.artifacts[x]!.location.kind !== 'character' && !this.claimed.has(`locate:${x}`) &&
              (!leads[x] || this.state.turn - leads[x]!.turn > this.rules.ai.artifactLeadTurns) && this.artifactValue(x) > 0)
            .sort((a, b) => this.artifactValue(b) - this.artifactValue(a))[0];
          if (id) {
            this.claimed.add(`locate:${id}`);
            return { artifactId: id };
          }
          break;
        }
        case 'combatPoints':
        case 'battleMorale': {
          if (c.armyId && this.threatNear(c.hex, 1) > 0) return {};
          break;
        }
        case 'conjure': {
          if (e.what === 'troops' && c.armyId) return {};
          if (e.what === 'food' && c.armyId && this.foodNeed() > this.res.food) return {};
          break;
        }
        case 'combatBonus':
        case 'defenseBonus': {
          const t = this.armies.find((a) => near(a.hex) && this.threatNear(a.hex, 1) > 0 && activeCommander(this.state, a));
          if (t) return { characterId: activeCommander(this.state, t)!.id };
          break;
        }
        default:
          break;
      }
    }
    return null;
  }
}

export function difficultyOf(state: GameState, nationId: NationId, rules: RulesConfig): AiDifficultyRules {
  const n = state.nations[nationId];
  return rules.ai.difficulty[n?.ai?.difficulty ?? 'normal'] ?? rules.ai.difficulty.normal;
}
