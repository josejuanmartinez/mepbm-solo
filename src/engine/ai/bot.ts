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
 */
import { armyFoodNeed, commandedArmy, troopTypesPresent } from '../army';
import { activeCommander, armyBaseStrength, commandMultiplier, moraleMultiplier, pcDefenseStrength } from '../combat';
import { effectiveRank, effectiveStealth, knownSpells, protectionOf } from '../effects';
import { nationIncome, nationUpkeep } from '../economy';
import { distanceIds } from '../hex';
import { buyCost } from '../market';
import { relationToward } from '../movement';
import { actionChance, applyProtection, clampChance, nationSide } from '../odds';
import { countedCharacters } from '../orders/admin';
import type { OrderRegistry } from '../orders/registry';
import { validateOrder } from '../orders/validate';
import { createRng, seedFromString, type Rng } from '../rng';
import { characterLimitForTurn, ordersAllowed } from '../rules';
import { armyTroopCount, capitalOf, isCharacterFree, pcAt } from '../state';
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

const SIZE_VALUE: Record<PopulationCenter['size'], number> = { camp: 1, village: 2, town: 3, major_town: 4, city: 5 };
/** Recruiting preference (first affordable type wins). */
const RECRUIT_ORDER: TroopType[] = ['heavyInf', 'archers', 'lightInf', 'lightCav', 'heavyCav', 'levies'];

interface Slot {
  n: number;
  codes: Set<string>;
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
    this.d = ai.difficulty[this.nation.ai?.difficulty ?? 'normal'] ?? ai.difficulty.normal;
    const p = ai.personality[this.nation.ai?.personality ?? 'balanced'] ?? ai.personality.balanced;
    this.attackRatio = this.d.attackRatio * p.attackRatioFactor;
    this.recruitShare = p.recruitSharePercent;
    this.gold = this.nation.gold;
    this.res = { ...this.nation.resources };
    this.income = nationIncome(state, nationId, rules).gold;
    this.upkeep = nationUpkeep(state, nationId, rules).gold;
    this.reserve = Math.max(0, this.upkeep - this.income) * ai.reserveTurns + ai.minReserveGold;
    this.chars = Object.keys(state.characters)
      .sort()
      .map((id) => state.characters[id]!)
      .filter((c) => c.nationId === nationId && isCharacterFree(c) && c.createdTurn <= state.turn && state.hexes[c.hex]?.terrain !== 'sea');
    this.ownPcs = Object.keys(state.pcs)
      .sort()
      .map((id) => state.pcs[id]!)
      .filter((p) => p.nationId === nationId);
    this.armies = Object.keys(state.armies)
      .sort()
      .map((id) => state.armies[id]!)
      .filter((a) => a.nationId === nationId);
  }

  // -------------------------------------------------------------------------
  // plumbing
  // -------------------------------------------------------------------------

  private slot(c: Character): Slot {
    let s = this.slots.get(c.id);
    if (!s) {
      s = { n: 0, codes: new Set() };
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
  add(c: Character, code: string, params: Record<string, OrderParamValue>, cost: Cost = { gold: 0 }, opts: { discretionary?: boolean; skipValidate?: boolean } = {}): boolean {
    const def = this.registry.get(code);
    if (!def || this.registry.isDisabled(def)) return false;
    const s = this.slot(c);
    if (s.n >= ordersAllowed(this.rules, c)) return false;
    if (s.codes.has(code) && !def.allowDuplicate) return false;
    const total: Cost = { ...cost, gold: cost.gold + this.registry.costGold(def, this.rules) };
    if (!this.affordable(total, opts.discretionary ?? true)) return false;
    const order: Order = { characterId: c.id, code, params };
    if (!opts.skipValidate && validateOrder(this.state, this.nationId, order, { rules: this.rules, registry: this.registry }).length > 0) return false;
    this.orders.push(order);
    s.n++;
    s.codes.add(code);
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
  private moveCharacterToward(c: Character, hex: HexId): boolean {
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
    return this.add(c, 'move_character', { path });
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
    const path = cutRoute(this.g, f, route, this.armyPoints(a));
    if (path.length === 0) return false;
    return this.add(cmd, 'move_army', { path });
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

  attackPower(a: Army, terrain: Terrain): number {
    return armyBaseStrength(a, 'attack', terrain, this.rules) * moraleMultiplier(a.morale, this.rules) * commandMultiplier(this.commandRank(a), this.rules);
  }

  defensePower(a: Army, hex: HexId): number {
    const cb = this.rules.combat;
    const terrain = this.terrainAt(hex);
    const pc = pcAt(this.state, hex);
    const fort = pc && pc.nationId === a.nationId ? 1 + cb.fortificationDefensePercent[pc.fortification] / 100 : 1;
    return (
      armyBaseStrength(a, 'defend', terrain, this.rules) *
      moraleMultiplier(a.morale, this.rules) *
      commandMultiplier(this.commandRank(a), this.rules) *
      (1 + (cb.terrainDefense[terrain] ?? 0) / 100) *
      fort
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
      .filter((a) => armyTroopCount(a) > 0 && this.isEnemy(a.nationId));
    return this.enemies;
  }

  private enemyArmiesAt(hex: HexId): Army[] {
    return this.armiesAt(hex).filter((x) => this.isEnemy(x.nationId));
  }

  /** Defence an assault on this PC meets: the PC itself plus its owner's/allied armies there. */
  private pcDefense(pc: PopulationCenter): number {
    const cb = this.rules.combat;
    const ours = this.bestTactic(this.terrainAt(pc.hex), cb.pcTactic);
    const theirMult = 1 + (cb.tactics.matrix[cb.pcTactic]?.[ours] ?? 0) / 100;
    const ourMult = Math.max(0.1, 1 + (cb.tactics.matrix[ours]?.[cb.pcTactic] ?? 0) / 100);
    let d = (pcDefenseStrength(pc, this.rules) * theirMult) / ourMult;
    if (pc.nationId) {
      for (const a of this.armiesAt(pc.hex)) if (!this.isFriend(a.nationId)) d += this.defensePower(a, pc.hex);
    }
    return d;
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
    this.planNaming();
    this.planArmies();
    this.planCharacters();
    this.planTax();
    this.planRelations();
    this.planSelling();
    this.planBuying();
    this.flushAdmin();
    return this.orders;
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
      const want: Relation = s === null ? 1 : s === this.side ? rel.sameAlliance : rel.opposingAlliance;
      if (relationToward(this.state, this.nationId, id) === want) continue;
      this.adminTasks.push({ code: 'set_relation', params: { nationId: id, relation: want }, cost: { gold: 0 } });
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
    if (this.gold >= this.reserve) return;
    let sold = 0;
    for (const k of RESOURCE_KINDS) {
      if (k === 'food') continue;
      const surplus = this.res[k] - keep;
      if (surplus <= 0) continue;
      // proceeds arrive in the economy phase, after all other spending: not added to the budget
      this.adminTasks.push({ code: 'market_sell', params: { resource: k, amount: surplus }, cost: { gold: 0, [k]: surplus } });
      this.res[k] -= surplus;
      if (++sold >= 2) break;
    }
  }

  /** Rich nations restock the war materials recruiting needs (delivered in the economy phase). */
  private planBuying(): void {
    const keep = this.rules.ai.resourceKeep;
    for (const k of ['ore', 'timber', 'leather', 'mounts'] as const) {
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
    for (const task of this.adminTasks) {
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
    if (this.spendable() < ch.nameCost * 1.5) return;
    const net = this.income - this.upkeep;
    if (net - this.rules.economy.characterUpkeep < (this.income * this.rules.ai.minNetIncomePercent) / 100) return;
    if (!this.optional()) return;
    const minSize = PC_SIZES.indexOf(ch.nameMinPcSize);
    const namers = this.chars.filter((c) => {
      const pc = pcAt(this.state, c.hex);
      return pc && pc.nationId === this.nationId && PC_SIZES.indexOf(pc.size) >= minSize;
    });
    if (namers.length === 0) return;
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
    const namer = namers.sort((a, b) => this.slotsLeft(b) - this.slotsLeft(a) || (a.id < b.id ? -1 : 1))[0]!;
    const pc = pcAt(this.state, namer.hex)!;
    if (this.add(namer, 'name_character', { pcId: pc.id, rank: pick })) this.addedUpkeep += this.rules.economy.characterUpkeep;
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
        garrisonId = byDist[0]!.a.id;
      }
    }
    let strikes = 0;
    const order = [...led].sort((p, q) => this.attackPower(q.a, 'plains') - this.attackPower(p.a, 'plains') || (p.a.id < q.a.id ? -1 : 1));
    for (const { a, cmd } of order) {
      if (this.fightHere(a, cmd)) continue;
      const mayStrike = !!this.side && a.id !== garrisonId && strikes < this.d.maxStrikeArmies && armyTroopCount(a) >= this.rules.ai.minStrikeTroops;
      if (mayStrike && this.strike(a, cmd)) {
        strikes++;
        continue;
      }
      this.garrison(a, cmd, capital, a.id === garrisonId);
    }
    this.planNewArmies(led.length);
  }

  /** Enemies in the army's hex or a PC to assault here. Returns true if the army's turn is planned. */
  private fightHere(a: Army, cmd: Character): boolean {
    const terrain = this.terrainAt(a.hex);
    const enemies = this.enemyArmiesAt(a.hex);
    const pc = pcAt(this.state, a.hex);
    const pcHostile = !!pc && pc.nationId !== this.nationId && (pc.nationId === null ? !!this.side : this.isEnemy(pc.nationId));
    if (enemies.length > 0) {
      const own = this.attackPower(a, terrain);
      const theirs = enemies.reduce((s, e) => s + this.defensePower(e, a.hex), 0);
      if (own >= theirs * this.attackRatio) {
        const tactic = this.bestTactic(terrain, this.expectedTactic(enemies));
        this.add(cmd, 'attack_army', { tactic });
        if (pcHostile && own >= (theirs + this.pcDefense(pc!)) * this.attackRatio) this.add(cmd, 'attack_pc', { mode: 'capture', tactic: this.bestTactic(terrain, this.rules.combat.pcTactic) });
        return true;
      }
      if (own < theirs * this.rules.ai.retreatRatio) {
        const home = this.nearestOwnPc(a.hex, a.hex);
        if (home && this.moveArmyToward(cmd, a, home.hex)) return true;
      }
      this.add(cmd, 'defend', { tactic: this.bestTactic(terrain, 'charge') });
      return true;
    }
    if (pcHostile && pc) {
      const own = this.attackPower(a, terrain);
      if (own >= this.pcDefense(pc) * this.rules.combat.pcCaptureRatio * this.assaultMargin()) {
        this.add(cmd, 'attack_pc', { mode: 'capture', tactic: this.bestTactic(terrain, this.rules.combat.pcTactic) });
        return true;
      }
    }
    return false;
  }

  private assaultMargin(): number {
    return Math.max(1, this.attackRatio * 0.85);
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
    for (const pc of Object.values(this.state.pcs)) {
      if (pc.nationId === this.nationId) continue;
      if (pc.nationId === null ? false : !this.isEnemy(pc.nationId)) continue;
      if (pc.hidden) continue;
      const cost = costTo(this.g, f, pc.hex);
      if (!Number.isFinite(cost)) continue;
      const claims = this.claimed.has(`army:${pc.hex}`) ? 1 : 0;
      const need = this.pcDefense(pc) * this.rules.combat.pcCaptureRatio * this.assaultMargin();
      const near = this.threatNear(pc.hex, 1) * 0.5;
      if (own(this.terrainAt(pc.hex)) < need + near * this.attackRatio) continue;
      const turns = Math.ceil(cost / points);
      const value = SIZE_VALUE[pc.size] + (pc.capital ? 3 : 0) + (pc.nationId === null ? 0.5 : 1);
      const score = value / (1 + turns) - claims;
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
      const score = (1 + armyTroopCount(e) / 400) / (1 + turns);
      if (!best || score > best.score || (score === best.score && e.hex < best.hex)) {
        best = { hex: e.hex, score, kind: 'army', tactic: this.bestTactic(this.terrainAt(e.hex), this.expectedTactic([e])) };
      }
    }
    if (!best) return false;
    const need = armyFoodNeed(a, this.rules);
    const turns = Math.max(1, Math.ceil(costTo(this.g, f, best.hex) / points));
    const home = pcAt(this.state, a.hex);
    const atHome = !!home && home.nationId === this.nationId;
    if (!atHome && a.food < need) {
      // out of food in the field: go home instead
      const back = this.nearestOwnPc(a.hex);
      return back ? this.moveArmyToward(cmd, a, back.hex) : false;
    }
    if (!this.moveArmyToward(cmd, a, best.hex)) return false;
    this.claimed.add(`army:${best.hex}`);
    // arriving this turn: attack on arrival (presence is only checked at resolution, so it validates now)
    if (costTo(this.g, f, best.hex) <= points) {
      if (best.kind === 'pc') this.add(cmd, 'attack_pc', { mode: 'capture', tactic: best.tactic });
      else this.add(cmd, 'attack_army', { tactic: best.tactic });
    }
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
    // post: the most threatened own PC nearby, else the capital (garrison army), else stay at / return to an own PC
    let post: PopulationCenter | undefined;
    let worst = 0;
    for (const p of this.ownPcs) {
      if (distanceIds(p.hex, a.hex) > 8) continue;
      const t = this.threatNear(p.hex, 2);
      if (t > worst) {
        worst = t;
        post = p;
      }
    }
    if (!post) post = isGarrison ? capital : atOwnPc ? here : this.nearestOwnPc(a.hex);
    if (atOwnPc) this.recruit(a, cmd, here!);
    if (post && post.hex !== a.hex) {
      this.moveArmyToward(cmd, a, post.hex);
      return;
    }
    if (atOwnPc && this.threatNear(a.hex, 2) > 0) this.add(cmd, 'defend', { tactic: 'hold' });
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
  private recruitInto(cmd: Character, pc: PopulationCenter, max: number, min: number, skipValidate: boolean): boolean {
    const cap = this.rules.troops.maxRecruitBySize[pc.size] - (this.recruitedAt.get(pc.id) ?? 0);
    if (cap <= 0) return false;
    const budget = Math.floor((this.spendable() * this.recruitShare) / 100);
    if (budget <= 0) return false;
    const upkeepRoom = this.upkeepRoom();
    const foodIncome = nationIncome(this.state, this.nationId, this.rules).resources.food;
    const foodRoom = foodIncome - this.foodNeed() + this.res.food / 10;
    for (const type of RECRUIT_ORDER) {
      const unit = this.rules.troops.cost[type];
      const up = this.rules.troops.upkeep[type];
      let n = Math.min(cap, max, Math.floor(budget / Math.max(1, unit.gold)));
      for (const k of RESOURCE_KINDS) if (unit[k]) n = Math.min(n, Math.floor(this.res[k] / unit[k]!));
      if (up.gold > 0) n = Math.min(n, Math.floor(upkeepRoom / up.gold));
      if (up.food > 0) n = Math.min(n, Math.floor(foodRoom / up.food));
      n = Math.floor(n / 10) * 10;
      if (n < min) continue;
      const cost: Cost = { gold: unit.gold * n };
      for (const k of RESOURCE_KINDS) if (unit[k]) cost[k] = unit[k]! * n;
      if (this.add(cmd, 'recruit', { troopType: type, count: n }, cost, { skipValidate })) {
        this.recruitedAt.set(pc.id, (this.recruitedAt.get(pc.id) ?? 0) + n);
        this.addedUpkeep += up.gold * n;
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
    let gold = 0;
    for (const t of TROOP_TYPES) {
      const st = a.troops[t];
      if (st && st.training < max) gold += st.count * this.rules.command.trainCostGold;
    }
    if (gold <= 0 || gold > this.spendable() / 3) return;
    this.add(cmd, 'train_troops', {}, { gold });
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
      if (this.slotsLeft(c) < 2 || this.spendable() < 3000) continue;
      // create_army runs before recruit in the phase; recruit can't validate yet (no army now)
      if (!this.add(c, 'create_army', {})) continue;
      if (this.recruitInto(c, pc, 400, 100, true)) {
        this.busy.add(c.id);
        existing++;
      } else {
        // could not recruit: drop the create_army again (an empty army would just dissolve)
        this.orders.pop();
        const s = this.slot(c);
        s.n--;
        s.codes.delete('create_army');
      }
    }
  }

  /** When the treasury cannot carry the upkeep: disband troops to close the gap. */
  private planDisband(led: { a: Army; cmd: Character }[]): void {
    const deficit = this.upkeep - this.income - this.gold;
    if (deficit <= 0 || led.length === 0) return;
    let gap = deficit;
    const armies = [...led].sort((p, q) => armyTroopCount(q.a) - armyTroopCount(p.a));
    for (const { a, cmd } of armies) {
      for (const t of ['levies', 'lightInf', 'archers', 'lightCav', 'heavyInf', 'heavyCav'] as TroopType[]) {
        if (gap <= 0) return;
        const st = a.troops[t];
        const up = this.rules.troops.upkeep[t].gold;
        if (!st || up <= 0) continue;
        const n = Math.min(st.count, Math.ceil(gap / up));
        if (n > 0 && this.add(cmd, 'disband_troops', { troopType: t, count: n }, { gold: 0 }, { discretionary: false })) gap -= n * up;
      }
    }
  }

  // -------------------------------------------------------------------------
  // characters
  // -------------------------------------------------------------------------

  private planCharacters(): void {
    for (const c of this.chars) {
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
      if (art.location.kind === 'hex' && art.location.hex === c.hex && !this.claimed.has(`artifact:${id}`)) {
        if (this.add(c, 'pick_up_artifact', { artifactId: id })) {
          this.claimed.add(`artifact:${id}`);
          return;
        }
      }
    }
  }

  /** Characters without a job go to (or stay at) the capital. */
  private idle(c: Character): void {
    const cap = capitalOf(this.state, this.nationId);
    if (cap && c.hex !== cap.hex && !c.armyId) this.moveCharacterToward(c, cap.hex);
  }

  private emissaryChance(c: Character, odds: { base: number }, difficulty: number, bonus = 0): number {
    const e = this.rules.emissary;
    return actionChance(odds.base, effectiveRank(this.state, c, 'emissary'), e.rankFactor, difficulty, e.minChance, e.maxChance, bonus);
  }

  private pcDiff(pc: PopulationCenter): number {
    const e = this.rules.emissary;
    return e.sizeDifficulty[pc.size] + e.fortificationDifficulty[pc.fortification];
  }

  /** Emissary action in the current hex; returns true if the emissary should stay to repeat it. */
  private emissaryAct(c: Character): boolean {
    const e = this.rules.emissary;
    const ai = this.rules.ai;
    const rank = c.ranks.emissary;
    const pc = pcAt(this.state, c.hex);
    if (pc && pc.nationId === this.nationId) {
      if (pc.loyalty < ai.lowLoyalty && rank >= e.influence.minRank) return this.add(c, 'influence_pc', { pcId: pc.id }) && pc.loyalty + 10 < ai.lowLoyalty;
      const nextSize = PC_SIZES[PC_SIZES.indexOf(pc.size) + 1];
      const cost = e.improve.cost[pc.size];
      if (nextSize && rank >= e.improve.minRank && pc.loyalty >= e.improve.minLoyalty && this.spendable() >= cost * 1.5 && this.optional()) {
        if (this.add(c, 'improve_pc', { pcId: pc.id }, { gold: cost })) return false;
      }
      const next = FORTIFICATIONS[FORTIFICATIONS.indexOf(pc.fortification) + 1];
      if (next && (pc.capital || this.threatNear(pc.hex, 3) > 0) && rank >= e.fortify.minRank && this.spendable() >= e.fortify.cost[next] * 2 && this.optional()) {
        if (this.add(c, 'fortify_pc', { pcId: pc.id }, { gold: e.fortify.cost[next] })) return false;
      }
      return false;
    }
    if (pc && !pc.hidden) {
      const owner = pc.nationId;
      if (owner && this.side && !nationSide(this.state, owner) && rank >= e.diplomacy.minRank) {
        return this.add(c, 'diplomacy', { nationId: owner });
      }
      if (owner === null || this.isEnemy(owner)) {
        const garrisoned = owner !== null && Object.values(this.state.armies).some((x) => x.hex === pc.hex && x.nationId === owner && armyTroopCount(x) > 0);
        if (pc.loyalty <= e.take.maxLoyalty && rank >= e.take.minRank && !(pc.capital && !e.take.allowCapital) && !(garrisoned && e.take.garrisonBlocks)) {
          const p = this.emissaryChance(c, e.take, pc.loyalty * e.take.loyaltyFactor + this.pcDiff(pc));
          if (p >= ai.emissaryMinChance && this.add(c, 'take_pc', { pcId: pc.id })) return true;
        }
        if (rank >= e.influence.minRank && !pc.capital) {
          const p = this.emissaryChance(c, e.influence, pc.loyalty * e.influence.loyaltyFactor + this.pcDiff(pc));
          if (p >= ai.emissaryMinChance && this.add(c, 'influence_pc', { pcId: pc.id })) return true;
        }
      }
      return false;
    }
    if (!pc && rank >= e.camp.minRank && this.spendable() >= e.camp.cost * 2 && this.optional()) {
      if (this.add(c, 'create_camp', {}, { gold: 0 })) return false;
    }
    return false;
  }

  private emissary(c: Character): void {
    const stay = this.emissaryAct(c);
    if (stay || this.slotsLeft(c) <= 0) return;
    const e = this.rules.emissary;
    const ai = this.rules.ai;
    const f = this.charFlood(c);
    const pts = this.rules.movement.characterPoints;
    let best: { hex: HexId; score: number; claim?: string } | null = null;
    const consider = (hex: HexId, value: number, claim?: string): void => {
      if (this.claimed.has(`emissary:${hex}`) || (claim && this.claimed.has(claim))) return;
      const cost = costTo(this.g, f, hex);
      if (!Number.isFinite(cost)) return;
      const score = value / (1 + Math.ceil(cost / pts));
      if (!best || score > best.score || (score === best.score && hex < best.hex)) best = { hex, score, ...(claim ? { claim } : {}) };
    };
    for (const pc of Object.values(this.state.pcs)) {
      if (pc.hex === c.hex) continue;
      if (pc.nationId === this.nationId) {
        if (pc.loyalty < ai.lowLoyalty) consider(pc.hex, 3 + (ai.lowLoyalty - pc.loyalty) / 10);
        else if (pc.size !== 'city' && c.ranks.emissary >= e.improve.minRank && this.spendable() >= e.improve.cost[pc.size] * 1.5) consider(pc.hex, 1);
        continue;
      }
      if (pc.hidden) continue;
      const owner = pc.nationId;
      // one envoy per neutral court at a time
      if (owner && this.side && !nationSide(this.state, owner) && c.ranks.emissary >= e.diplomacy.minRank) consider(pc.hex, 3, `diplomacy:${owner}`);
      else if (owner === null && this.side) consider(pc.hex, 2 + SIZE_VALUE[pc.size] / 2 + (pc.loyalty <= e.take.maxLoyalty ? 1 : 0));
      else if (owner && this.isEnemy(owner) && !pc.capital && pc.loyalty <= 60) consider(pc.hex, 1.5 + SIZE_VALUE[pc.size] / 3);
    }
    if (!best && this.spendable() >= e.camp.cost * 2 && c.ranks.emissary >= e.camp.minRank) {
      const site = this.campSite(f);
      if (site) best = { hex: site, score: 1 };
    }
    if (best) {
      const target: { hex: HexId; score: number; claim?: string } = best;
      this.claimed.add(`emissary:${target.hex}`);
      if (target.claim) this.claimed.add(target.claim);
      this.moveCharacterToward(c, target.hex);
    } else this.idle(c);
  }

  /** Nearest empty hex near own land where a camp could be founded. */
  private campSite(f: Flood): HexId | null {
    const camp = this.rules.emissary.camp;
    let best: HexId | null = null;
    let bc = Infinity;
    const pcsHexes = Object.values(this.state.pcs).map((p) => p.hex);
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

  private agent(c: Character): void {
    const r = this.rules.agent;
    const min = this.rules.ai.agentMinChance;
    const rank = c.ranks.agent;
    let stay = false;
    if (this.side) {
      // assassinate the most valuable enemy character here
      if (rank >= r.assassinate.minRank) {
        const targets = Object.values(this.state.characters)
          .filter((t) => t.hex === c.hex && t.status === 'active' && this.isEnemy(t.nationId))
          .sort((a, b) => Math.max(...RANK_KINDS.map((k) => b.ranks[k])) - Math.max(...RANK_KINDS.map((k) => a.ranks[k])) || (a.id < b.id ? -1 : 1));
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
        const diff = pc.loyalty * r.pcLoyaltyFactor + r.fortificationDifficulty[pc.fortification];
        if (rank >= r.steal.minRank && this.state.nations[pc.nationId]!.gold > 1000 && this.agentChance(c, r.steal, diff) >= min) stay = this.add(c, 'steal_gold', { pcId: pc.id });
        if (!stay && pc.fortification !== 'none' && rank >= r.sabotageFortification.minRank && this.agentChance(c, r.sabotageFortification, diff) >= min) {
          stay = this.add(c, 'sabotage_fortification', { pcId: pc.id });
        }
        if (!stay && rank >= r.scoutPc.minRank && this.agentChance(c, r.scoutPc, diff) >= min && this.optional()) this.add(c, 'scout_pc', { pcId: pc.id });
      }
    }
    const cap = capitalOf(this.state, this.nationId);
    if (cap && c.hex === cap.hex && rank >= r.guard.minRank) {
      const lurking = Object.values(this.state.characters).some((t) => t.nationId !== this.nationId && isCharacterFree(t) && distanceIds(t.hex, cap.hex) <= 3 && !this.isFriend(t.nationId));
      if (lurking || !this.side) {
        this.add(c, 'guard', {});
        return;
      }
    }
    if (stay || this.slotsLeft(c) <= 0) return;
    if (!this.side) {
      if (cap) this.moveCharacterToward(c, cap.hex);
      return;
    }
    // go where enemy PCs (best: rich capitals) or armies are
    const f = this.charFlood(c);
    const pts = this.rules.movement.characterPoints;
    let best: { hex: HexId; score: number } | null = null;
    for (const pc of Object.values(this.state.pcs)) {
      if (!pc.nationId || pc.hidden || !this.isEnemy(pc.nationId) || this.claimed.has(`agent:${pc.hex}`)) continue;
      const cost = costTo(this.g, f, pc.hex);
      if (!Number.isFinite(cost)) continue;
      const score = (1 + SIZE_VALUE[pc.size] / 2 + (pc.capital ? 2 : 0)) / (1 + Math.ceil(cost / pts));
      if (!best || score > best.score || (score === best.score && pc.hex < best.hex)) best = { hex: pc.hex, score };
    }
    if (best) {
      const target: { hex: HexId; score: number } = best;
      this.claimed.add(`agent:${target.hex}`);
      if (!this.moveCharacterToward(c, target.hex) && rank >= r.scoutArea.minRank && this.optional()) this.add(c, 'scout_area', {});
    } else if (rank >= r.scoutArea.minRank && this.optional()) this.add(c, 'scout_area', {});
  }

  private mage(c: Character): void {
    this.castSpell(c);
    const m = this.rules.magic;
    if (this.slotsLeft(c) > 0 && c.ranks.mage >= m.research.minRank && this.spendable() >= m.research.costGold * 2 && this.optional()) {
      const learnable = Object.keys(this.state.spells)
        .sort()
        .map((id) => this.state.spells[id]!)
        .filter((s) => s.learnable && !c.spells.includes(s.id) && effectiveRank(this.state, c, s.requiredRank.kind) >= s.requiredRank.min);
      if (learnable.length > 0) this.add(c, 'research_spell', { spellId: this.rng.pick(learnable).id });
    }
    if (this.slotsLeft(c) <= 0) return;
    // fetch artifacts lying around
    const f = this.charFlood(c);
    let best: { hex: HexId; cost: number; id: string } | null = null;
    for (const id of Object.keys(this.state.artifacts).sort()) {
      const art = this.state.artifacts[id]!;
      if (art.location.kind !== 'hex' || this.claimed.has(`artifact:${id}`)) continue;
      const cost = costTo(this.g, f, art.location.hex);
      if (Number.isFinite(cost) && (!best || cost < best.cost)) best = { hex: art.location.hex, cost, id };
    }
    if (best && c.artifacts.length < m.maxArtifactsPerCharacter) {
      this.claimed.add(`artifact:${best.id}`);
      if (this.moveCharacterToward(c, best.hex)) return;
    }
    if (c.ranks.mage >= m.locate.minRank && this.optional() && this.rng.chance(30)) {
      const unknown = Object.keys(this.state.artifacts)
        .sort()
        .filter((id) => {
          const loc = this.state.artifacts[id]!.location;
          return loc.kind !== 'character' || this.state.characters[loc.characterId]?.nationId !== this.nationId;
        });
      if (unknown.length > 0 && this.add(c, 'locate_artifact', { artifactId: this.rng.pick(unknown) })) return;
    }
    this.idle(c);
  }

  /** Cast the most useful known spell, if any has a worthwhile target and chance. */
  private castSpell(c: Character): void {
    const range = this.rules.magic.targetRange;
    const m = this.rules.magic;
    for (const id of knownSpells(this.state, c).sort()) {
      const spell: Spell | undefined = this.state.spells[id];
      if (!spell) continue;
      if (effectiveRank(this.state, c, spell.requiredRank.kind) < spell.requiredRank.min) continue;
      if (spell.cost.health > 0 && c.health <= spell.cost.health + 30) continue;
      const r = effectiveRank(this.state, c, spell.requiredRank.kind);
      const chance = clampChance(spell.successBase + (r - spell.requiredRank.min) * m.rankFactor, m.minChance, m.maxChance);
      if (chance < this.rules.ai.spellMinChance) continue;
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
          const t = Object.values(this.state.pcs)
            .filter((p) => near(p.hex) && (e.amount > 0 ? p.nationId === this.nationId && p.loyalty < this.rules.ai.lowLoyalty : !!p.nationId && !p.hidden && this.isEnemy(p.nationId)))
            .sort((a, b) => a.loyalty - b.loyalty || (a.id < b.id ? -1 : 1))[0];
          if (t) return { pcId: t.id };
          break;
        }
        case 'moraleChange': {
          const t = Object.values(this.state.armies)
            .filter((a) => near(a.hex) && (e.amount < 0 ? this.isEnemy(a.nationId) : a.nationId === this.nationId && a.morale < 60))
            .sort((a, b) => armyTroopCount(b) - armyTroopCount(a) || (a.id < b.id ? -1 : 1))[0];
          if (t) return { armyId: t.id };
          break;
        }
        case 'curse': {
          const t = Object.values(this.state.characters)
            .filter((x) => x.status === 'active' && this.isEnemy(x.nationId) && near(x.hex))
            .sort((a, b) => b.ranks.command + b.ranks.mage - (a.ranks.command + a.ranks.mage) || (a.id < b.id ? -1 : 1))[0];
          if (t) return { characterId: t.id };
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
