/**
 * Combat engine (phase 7 "combat" and phase 8 "postCombat"). Pure logic on a
 * TurnContext; the orders and phase handlers that drive it are in orders/combat.ts.
 *
 * Army strength (one army, one battle):
 *   base     = sum over stacks: count * attack|defense[type]
 *              * qf(training, trainingWeight) * qf(weapons|armor, weaponsWeight|armorWeight)
 *              * (1 + terrainModifiers[type][terrain] / 100)          qf(v, w) = 1 + w * (v - 50) / 100
 *   total    = base * morale (1 + moraleFactor * (morale - 50) / 100)
 *                   * command (1 + commandFactor * commander's command rank / 100)
 *                   * artifacts (1 + sum of combatBonus (attackers) | defenseBonus (defenders) of the army's characters / 100)
 *                   * defenders only: terrainDefense, fortificationDefensePercent (at an own/allied PC), defendBonusPercent (defend order)
 *                   * tactics matrix[own tactic][enemy side's main tactic]
 *                   * random factor randomMinPercent..randomMaxPercent
 * Role: an army with an attack order fights with `attack` values, every other army with `defense`.
 *
 * Battles: in each hex, attack orders define who attacks whom. The first attacker and its
 * target seed two sides; nations attacked by / attacking a side join the other side, and
 * nations mutually allied (>= allyMinRelation) with a side that are hostile to the other side
 * join it. All armies of those nations in the hex fight. The stronger side wins (ties: the
 * defending side). Casualty percent: loser = loserCasualties * ratio, winner = winnerCasualties
 * / ratio (ratio = winner / loser strength), clamped to [minCasualties, maxCasualties], modified
 * by each army's tactic; ratio >= annihilationRatio wipes out the losers. Losers lose morale and
 * rout below routMorale: they retreat to an adjacent hex free of hostile armies (own PC first,
 * then hexes with own/allied armies) or are destroyed. Characters with the armies risk wounds,
 * death and (losers) capture.
 *
 * PC assaults (attack_pc) follow the battles: surviving attackers in the hex against the PC's
 * defence (pcSizeDefense + fortification, scaled by loyalty) plus its garrison (the owner's and
 * mutually allied armies still there). A successful assault knocks fortifications down; if it
 * beats the defence by pcCaptureRatio and no garrison is left, the PC falls in phase 8
 * (captured, or razed with mode "raze").
 */
import { armyCharacters } from './army';
import { characterEffects, effectiveRank, sumEffect } from './effects';
import { hexLabel, neighborIds } from './hex';
import { areHostile, armyStepCost, fortificationStops, relationToward } from './movement';
import type { ReportInput, TurnContext } from './orders/registry';
import type { Rng } from './rng';
import { armyTroopCount, isCharacterFree, nationName, pcAt, visibleHexes, type HexSet } from './state';
import {
  FORTIFICATIONS,
  PC_SIZES,
  TROOP_TYPES,
  type Army,
  type ArmyId,
  type Character,
  type Fortification,
  type GameState,
  type HexId,
  type NationId,
  type PopulationCenter,
  type RulesConfig,
  type Tactic,
  type Terrain,
  type TroopStack,
  type TroopType,
} from './types';

export type Role = 'attack' | 'defend';

/** One army's combat orders for the turn (scratch `combat.intents`, keyed by army id). */
export interface CombatIntent {
  armyId: ArmyId;
  nationId: NationId;
  /** attack_army without a nation: every hostile army in the hex. */
  attackAll: boolean;
  attackNations: NationId[];
  pc?: { pcId: string; mode: 'capture' | 'raze' };
  defend: boolean;
  tactic?: Tactic;
}

export const SCRATCH_COMBAT_INTENTS = 'combat.intents';
export const SCRATCH_PC_FALLS = 'combat.pcFalls';

/** A PC that fell in phase 7, resolved in phase 8. */
export interface PcFall {
  pcId: string;
  nationId: NationId;
  armyId: ArmyId;
  mode: 'capture' | 'raze';
}

export function hasAttack(i: CombatIntent | undefined): boolean {
  return !!i && (i.attackAll || i.attackNations.length > 0 || !!i.pc);
}

// ---------------------------------------------------------------------------
// strength math (pure)
// ---------------------------------------------------------------------------

export function qualityFactor(value: number, weight: number): number {
  return Math.max(0, 1 + (weight * (value - 50)) / 100);
}

/** Strength of one troop stack before army-level multipliers. */
export function stackStrength(type: TroopType, stack: TroopStack, role: Role, terrain: Terrain, rules: RulesConfig): number {
  const c = rules.combat;
  const base = role === 'attack' ? c.attack[type] : c.defense[type];
  const gear = role === 'attack' ? qualityFactor(stack.weapons, c.weaponsWeight) : qualityFactor(stack.armor, c.armorWeight);
  const terr = 1 + (c.terrainModifiers[type]?.[terrain] ?? 0) / 100;
  return Math.max(0, stack.count * base * qualityFactor(stack.training, c.trainingWeight) * gear * terr);
}

export function armyBaseStrength(army: Army, role: Role, terrain: Terrain, rules: RulesConfig): number {
  let s = 0;
  for (const t of TROOP_TYPES) {
    const st = army.troops[t];
    if (st && st.count > 0) s += stackStrength(t, st, role, terrain, rules);
  }
  return s;
}

export function moraleMultiplier(morale: number, rules: RulesConfig): number {
  return Math.max(0, 1 + (rules.combat.moraleFactor * (morale - 50)) / 100);
}

export function commandMultiplier(rank: number, rules: RulesConfig): number {
  return Math.max(0, 1 + (rules.combat.commandFactor * rank) / 100);
}

export function tacticMultiplier(own: Tactic, enemy: Tactic, rules: RulesConfig): number {
  return Math.max(0, 1 + (rules.combat.tactics.matrix[own]?.[enemy] ?? 0) / 100);
}

/** The tactic actually used: terrain-restricted tactics fall back to the default. */
export function effectiveTactic(tactic: Tactic, terrain: Terrain, rules: RulesConfig): Tactic {
  const allowed = rules.combat.tactics.terrain[tactic];
  return allowed && !allowed.includes(terrain) ? rules.combat.tactics.default : tactic;
}

/** The army's commander if present and able to lead. */
export function activeCommander(state: GameState, army: Army): Character | undefined {
  const c = state.characters[army.commanderId];
  return c && c.armyId === army.id && isCharacterFree(c) ? c : undefined;
}

export interface StrengthInput {
  role: Role;
  terrain: Terrain;
  tactic: Tactic;
  enemyTactic: Tactic;
  /** Army has a defend order. */
  defendStance: boolean;
  /** Fortification of an own/allied PC the army defends (defenders only). */
  fortification: Fortification | null;
}

export interface StrengthBreakdown {
  base: number;
  morale: number;
  command: number;
  artifacts: number;
  terrain: number;
  fortification: number;
  stance: number;
  tactic: number;
  /** Product of all of the above (no random factor). */
  total: number;
}

export function armyStrength(state: GameState, army: Army, input: StrengthInput, rules: RulesConfig): StrengthBreakdown {
  const c = rules.combat;
  const base = armyBaseStrength(army, input.role, input.terrain, rules);
  const cmdr = activeCommander(state, army);
  const command = commandMultiplier(cmdr ? effectiveRank(state, cmdr, 'command') : 0, rules);
  let bonus = 0;
  for (const ch of armyCharacters(state, army.id)) {
    if (!isCharacterFree(ch)) continue;
    bonus += sumEffect(characterEffects(state, ch), input.role === 'attack' ? 'combatBonus' : 'defenseBonus');
  }
  const artifacts = Math.max(0, 1 + bonus / 100);
  const defending = input.role === 'defend';
  const terrain = defending ? 1 + (c.terrainDefense[input.terrain] ?? 0) / 100 : 1;
  const fortification = defending && input.fortification ? 1 + c.fortificationDefensePercent[input.fortification] / 100 : 1;
  const stance = defending && input.defendStance ? 1 + c.defendBonusPercent / 100 : 1;
  const morale = moraleMultiplier(army.morale, rules);
  const tactic = tacticMultiplier(input.tactic, input.enemyTactic, rules);
  const total = base * morale * command * artifacts * terrain * fortification * stance * tactic;
  return { base, morale, command, artifacts, terrain, fortification, stance, tactic, total };
}

/** Defence value of a PC on its own (no garrison). */
export function pcDefenseStrength(pc: PopulationCenter, rules: RulesConfig): number {
  const c = rules.combat;
  const raw = c.pcSizeDefense[pc.size] + c.fortification[pc.fortification];
  return Math.max(0, raw * (1 + (c.pcLoyaltyFactor * (pc.loyalty - 50)) / 100));
}

export function randomFactor(rng: Rng, rules: RulesConfig): number {
  return rng.int(rules.combat.randomMinPercent, rules.combat.randomMaxPercent) / 100;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Casualty percents for the winning and the losing side. */
export function casualtyPercents(winnerStrength: number, loserStrength: number, rules: RulesConfig): { winner: number; loser: number; annihilated: boolean; ratio: number } {
  const c = rules.combat;
  const ratio = loserStrength > 0 ? winnerStrength / loserStrength : winnerStrength > 0 ? Infinity : 1;
  const annihilated = ratio >= c.annihilationRatio;
  const loser = annihilated ? 100 : clamp(c.loserCasualties * ratio, c.minCasualties, c.maxCasualties);
  const winner = clamp(c.winnerCasualties / ratio, c.minCasualties, c.maxCasualties);
  return { winner, loser, annihilated, ratio };
}

/** Remove `pct` percent of every stack (rounded). Returns troops lost. */
export function applyCasualties(army: Army, pct: number): number {
  let lost = 0;
  for (const t of TROOP_TYPES) {
    const st = army.troops[t];
    if (!st) continue;
    const n = Math.min(st.count, Math.round((st.count * clamp(pct, 0, 100)) / 100));
    st.count -= n;
    lost += n;
    if (st.count <= 0) delete army.troops[t];
  }
  return lost;
}

// ---------------------------------------------------------------------------
// characters
// ---------------------------------------------------------------------------

export function mutualAllies(state: GameState, a: NationId, b: NationId, rules: RulesConfig): boolean {
  if (a === b) return true;
  const min = rules.combat.allyMinRelation;
  return relationToward(state, a, b) >= min && relationToward(state, b, a) >= min;
}

/** Give command of the army to the best other free character with it (highest command rank). */
export function replaceCommander(state: GameState, army: Army, rules: RulesConfig): Character | undefined {
  const next = armyCharacters(state, army.id)
    .filter((c) => c.id !== army.commanderId && isCharacterFree(c) && c.ranks.command >= rules.command.minCommandRank)
    .sort((x, y) => y.ranks.command - x.ranks.command || (x.id < y.id ? -1 : 1))[0];
  if (next) army.commanderId = next.id;
  return next;
}

/** Detach a character from its army; a commander's army gets a new commander if possible. */
export function detachCharacter(state: GameState, c: Character, rules: RulesConfig): void {
  const army = c.armyId ? state.armies[c.armyId] : undefined;
  delete c.armyId;
  if (army && army.commanderId === c.id) replaceCommander(state, army, rules);
}

/** Character dies. Artifacts are dropped in phase 8 (see dropDeadCharactersArtifacts). */
export function killCharacter(state: GameState, c: Character, rules: RulesConfig): void {
  c.status = 'dead';
  c.health = 0;
  delete c.buffs;
  detachCharacter(state, c, rules);
}

export function captureCharacter(state: GameState, c: Character, captor: NationId, rules: RulesConfig): void {
  c.status = 'captive';
  c.captorNationId = captor;
  detachCharacter(state, c, rules);
}

/** Apply damage; returns true if the character died. */
export function woundCharacter(state: GameState, c: Character, damage: number, rules: RulesConfig): boolean {
  c.health = Math.max(0, c.health - damage);
  if (c.health <= 0) {
    killCharacter(state, c, rules);
    return true;
  }
  return false;
}

export interface CharacterFate {
  characterId: string;
  nationId: NationId;
  kind: 'wounded' | 'killed' | 'captured';
  damage?: number;
  captor?: NationId;
}

/** Roll the fate of one character who took part in a battle. */
export function rollCharacterFate(
  state: GameState,
  c: Character,
  risk: number,
  canCapture: boolean,
  captor: NationId | undefined,
  rng: Rng,
  rules: RulesConfig,
): CharacterFate | null {
  const cb = rules.combat;
  if (!rng.chance(risk)) return null;
  const roll = rng.d100();
  if (roll <= cb.characterKillPercent) {
    killCharacter(state, c, rules);
    return { characterId: c.id, nationId: c.nationId, kind: 'killed' };
  }
  if (canCapture && captor && roll <= cb.characterKillPercent + cb.characterCapturePercent) {
    captureCharacter(state, c, captor, rules);
    return { characterId: c.id, nationId: c.nationId, kind: 'captured', captor };
  }
  const damage = rng.int(cb.woundMin, cb.woundMax);
  const died = woundCharacter(state, c, damage, rules);
  return { characterId: c.id, nationId: c.nationId, kind: died ? 'killed' : 'wounded', damage };
}

// ---------------------------------------------------------------------------
// battle sides
// ---------------------------------------------------------------------------

export interface BattlePlan {
  hex: HexId;
  /** sides[0] = initiating side, sides[1] = its targets; nation ids sorted. */
  sides: [NationId[], NationId[]];
}

const sortedIds = (xs: Iterable<string>): string[] => [...new Set(xs)].sort();

/** Who attacks whom in a hex: sorted unique [attacker, target] nation pairs. */
export function attackPairs(state: GameState, hex: HexId, intents: Record<ArmyId, CombatIntent>, rules: RulesConfig): [NationId, NationId][] {
  const armies = Object.values(state.armies).filter((a) => a.hex === hex && armyTroopCount(a) > 0);
  const present = sortedIds(armies.map((a) => a.nationId));
  const keys = new Set<string>();
  for (const a of armies.sort((x, y) => (x.id < y.id ? -1 : 1))) {
    const i = intents[a.id];
    if (!hasAttack(i)) continue;
    const x = a.nationId;
    const targets = new Set<NationId>();
    if (i!.attackAll) for (const n of present) if (n !== x && areHostile(state, x, n, rules)) targets.add(n);
    for (const n of i!.attackNations) if (present.includes(n) && n !== x && relationToward(state, x, n) <= rules.combat.attackMaxRelation) targets.add(n);
    if (i!.pc) {
      const owner = state.pcs[i!.pc.pcId]?.nationId;
      if (owner && owner !== x && present.includes(owner)) targets.add(owner);
    }
    for (const t of targets) keys.add(`${x}|${t}`);
  }
  return [...keys].sort().map((k) => k.split('|') as [NationId, NationId]);
}

/** Split the nations in a hex into battles (usually one). */
export function formBattles(state: GameState, hex: HexId, intents: Record<ArmyId, CombatIntent>, rules: RulesConfig): BattlePlan[] {
  const pairs = attackPairs(state, hex, intents, rules);
  if (pairs.length === 0) return [];
  const present = sortedIds(Object.values(state.armies).filter((a) => a.hex === hex && armyTroopCount(a) > 0).map((a) => a.nationId));
  const used = new Set<NationId>();
  const plans: BattlePlan[] = [];
  for (const [x0, y0] of pairs) {
    if (used.has(x0) || used.has(y0)) continue;
    const side: Record<NationId, 0 | 1> = { [x0]: 0, [y0]: 1 };
    let changed = true;
    while (changed) {
      changed = false;
      for (const [a, b] of pairs) {
        if (used.has(a) || used.has(b)) continue;
        if (side[a] !== undefined && side[b] === undefined) {
          side[b] = side[a] === 0 ? 1 : 0;
          changed = true;
        } else if (side[b] !== undefined && side[a] === undefined) {
          side[a] = side[b] === 0 ? 1 : 0;
          changed = true;
        }
      }
      for (const n of present) {
        if (side[n] !== undefined || used.has(n)) continue;
        for (const s of [0, 1] as const) {
          const members = Object.keys(side).filter((m) => side[m] === s);
          const enemies = Object.keys(side).filter((m) => side[m] !== s);
          if (members.some((m) => mutualAllies(state, n, m, rules)) && enemies.some((e) => areHostile(state, n, e, rules))) {
            side[n] = s;
            changed = true;
            break;
          }
        }
      }
    }
    const nations = Object.keys(side);
    for (const n of nations) used.add(n);
    plans.push({ hex, sides: [nations.filter((n) => side[n] === 0).sort(), nations.filter((n) => side[n] === 1).sort()] });
  }
  return plans;
}

// ---------------------------------------------------------------------------
// engagement settlement (shared by battles and PC assaults)
// ---------------------------------------------------------------------------

interface Fighter {
  army: Army;
  side: 0 | 1;
  role: Role;
  tactic: Tactic;
  breakdown: StrengthBreakdown;
  strength: number;
  troopsBefore: number;
  lossPct: number;
  lost: number;
  outcome: 'held' | 'routed' | 'destroyed';
  retreatTo?: HexId;
}

/** Best adjacent hex for a routed army, or null if it has nowhere to go. */
export function retreatHex(state: GameState, army: Army, rng: Rng, rules: RulesConfig): HexId | null {
  let best: HexId[] = [];
  let bestScore = -1;
  for (const to of neighborIds(army.hex).filter((h) => h in state.hexes).sort()) {
    if (armyStepCost(state, army, army.hex, to, rules) === null) continue;
    const there = Object.values(state.armies).filter((a) => a.hex === to && a.id !== army.id);
    if (there.some((a) => areHostile(state, army.nationId, a.nationId, rules))) continue;
    if (fortificationStops(state, to, army.nationId, rules)) continue;
    let score = 1;
    if (there.some((a) => mutualAllies(state, army.nationId, a.nationId, rules))) score = 2;
    if (pcAt(state, to)?.nationId === army.nationId) score = 3;
    if (score > bestScore) {
      bestScore = score;
      best = [to];
    } else if (score === bestScore) best.push(to);
  }
  return best.length > 0 ? rng.pick(best) : null;
}

/** Characters whose fate was decided this engagement, with readable text. */
interface FateLine extends CharacterFate {
  text: string;
}

/**
 * Casualties, morale, rout/destruction and character risk for both sides. `winner` is
 * the winning side; `captor` gets captured characters of the losing side.
 */
function settle(ctx: TurnContext, fighters: Fighter[], winner: 0 | 1, cas: ReturnType<typeof casualtyPercents>, captor: NationId | undefined): FateLine[] {
  const { state, rules, rng } = ctx;
  const cb = rules.combat;
  for (const f of fighters) {
    const won = f.side === winner;
    const basePct = won ? cas.winner : cas.loser;
    f.lossPct = !won && cas.annihilated ? 100 : clamp(basePct * (1 + cb.tactics.casualtyModifier[f.tactic] / 100), 0, 100);
    f.lost = applyCasualties(f.army, f.lossPct);
    f.army.morale = won ? Math.min(100, f.army.morale + cb.moraleGainWinner) : Math.max(0, f.army.morale - cb.moraleLossLoser);
    if (armyTroopCount(f.army) <= 0) f.outcome = 'destroyed';
    else if (!won && f.army.morale < cb.routMorale) {
      const to = retreatHex(state, f.army, rng, rules);
      if (to) {
        f.outcome = 'routed';
        f.retreatTo = to;
      } else {
        f.outcome = 'destroyed';
        f.lost += applyCasualties(f.army, 100);
      }
    } else f.outcome = 'held';
  }
  const fates: FateLine[] = [];
  for (const f of fighters) {
    const won = f.side === winner;
    const risk = f.outcome === 'destroyed' ? cb.destroyedCharacterRisk : won ? cb.winnerCharacterRisk : cb.commanderRisk;
    for (const c of armyCharacters(state, f.army.id)) {
      if (!isCharacterFree(c)) continue;
      const fate = rollCharacterFate(state, c, risk, !won, captor, rng, rules);
      if (!fate) continue;
      const who = `${c.name} (${nationName(state, c.nationId)})`;
      const text =
        fate.kind === 'killed' ? `${who} was killed` : fate.kind === 'captured' ? `${who} was captured by ${nationName(state, fate.captor ?? null)}` : `${who} was wounded (-${fate.damage} health)`;
      fates.push({ ...fate, text });
    }
  }
  for (const f of fighters) {
    if (f.outcome === 'routed' && f.retreatTo) {
      f.army.hex = f.retreatTo;
      for (const c of armyCharacters(state, f.army.id)) c.hex = f.retreatTo;
    } else if (f.outcome === 'destroyed') {
      for (const c of armyCharacters(state, f.army.id)) delete c.armyId;
      for (const c of Object.values(state.characters)) if (c.armyId === f.army.id) delete c.armyId;
      delete state.armies[f.army.id];
    }
  }
  return fates;
}

function makeFighter(army: Army, side: 0 | 1, role: Role, tactic: Tactic, breakdown: StrengthBreakdown, rng: Rng, rules: RulesConfig): Fighter {
  return { army, side, role, tactic, breakdown, strength: breakdown.total * randomFactor(rng, rules), troopsBefore: armyTroopCount(army), lossPct: 0, lost: 0, outcome: 'held' };
}

/** Tactic of the side's strongest army (by base strength), or the default. */
function mainTactic(fs: { tactic: Tactic; base: number; id: string }[], rules: RulesConfig): Tactic {
  const best = [...fs].sort((a, b) => b.base - a.base || (a.id < b.id ? -1 : 1))[0];
  return best?.tactic ?? rules.combat.tactics.default;
}

function intendedTactic(army: Army, intent: CombatIntent | undefined, terrain: Terrain, rules: RulesConfig): Tactic {
  return effectiveTactic(intent?.tactic ?? army.tactic ?? rules.combat.tactics.default, terrain, rules);
}

/** Fortification an army defends behind: the hex PC if owned by its nation or a mutual ally. */
function friendlyFort(state: GameState, army: Army, rules: RulesConfig): Fortification | null {
  const pc = pcAt(state, army.hex);
  if (!pc || pc.fortification === 'none' || !pc.nationId) return null;
  return mutualAllies(state, pc.nationId, army.nationId, rules) ? pc.fortification : null;
}

/** Nation contributing most strength among fighters of a side. */
function leadNation(fighters: Fighter[], side: 0 | 1): NationId | undefined {
  const sum: Record<string, number> = {};
  for (const f of fighters) if (f.side === side) sum[f.army.nationId] = (sum[f.army.nationId] ?? 0) + f.strength;
  return Object.keys(sum).sort((a, b) => sum[b]! - sum[a]! || (a < b ? -1 : 1))[0];
}

// ---------------------------------------------------------------------------
// reports
// ---------------------------------------------------------------------------

/** Lazily computed visibility per nation (taken before the first engagement of the turn). */
export type VisibilityCache = Record<NationId, HexSet>;

/** Snapshot every nation's visibility (call before the first engagement, so losers still "saw" the fight). */
export function primeVisibility(ctx: TurnContext, cache: VisibilityCache): void {
  for (const id of Object.keys(ctx.state.nations).sort()) {
    if (!ctx.state.nations[id]!.eliminated) cache[id] ??= visibleHexes(ctx.state, id, ctx.rules);
  }
}

function observers(ctx: TurnContext, hex: HexId, exclude: readonly NationId[], cache: VisibilityCache): NationId[] {
  const out: NationId[] = [];
  for (const id of Object.keys(ctx.state.nations).sort()) {
    if (exclude.includes(id) || ctx.state.nations[id]!.eliminated) continue;
    cache[id] ??= visibleHexes(ctx.state, id, ctx.rules);
    if (cache[id]![hex]) out.push(id);
  }
  return out;
}

const roughly = (n: number, rules: RulesConfig): number => {
  const r = rules.visibility.armyEstimateRounding;
  return Math.round(n / r) * r;
};

const listNations = (state: GameState, ids: readonly NationId[]): string => ids.map((n) => nationName(state, n)).join(', ');

function fighterLine(state: GameState, f: Fighter, viewer: NationId, rules: RulesConfig): string {
  const own = f.army.nationId === viewer;
  const troops = own ? `${f.troopsBefore} troops` : `~${roughly(f.troopsBefore, rules) || rules.visibility.armyEstimateRounding} troops`;
  const who = own ? f.army.name : `an army of ${nationName(state, f.army.nationId)}`;
  const str = own ? `, strength ${Math.round(f.strength)}` : '';
  return `${who} (${troops}, ${f.role}s, tactic ${f.tactic}${str})`;
}

function fighterResult(state: GameState, f: Fighter, viewer: NationId, rules: RulesConfig): string {
  const own = f.army.nationId === viewer;
  const who = own ? f.army.name : `the army of ${nationName(state, f.army.nationId)}`;
  const lost = own ? `lost ${f.lost} troops (${Math.round(f.lossPct)}%)` : `lost ~${roughly(f.lost, rules)} troops`;
  const tail = f.outcome === 'routed' ? `, routed to ${hexLabel(f.retreatTo!)}` : f.outcome === 'destroyed' ? ', was destroyed' : '';
  return `${who} ${lost}${tail}`;
}

// ---------------------------------------------------------------------------
// army vs army
// ---------------------------------------------------------------------------

export interface BattleResult {
  hex: HexId;
  sides: [NationId[], NationId[]];
  winner: 0 | 1;
  strength: [number, number];
  ratio: number;
  armies: { armyId: ArmyId; nationId: NationId; side: 0 | 1; lost: number; lossPct: number; outcome: Fighter['outcome']; retreatTo?: HexId }[];
  fates: CharacterFate[];
}

export function fightBattle(ctx: TurnContext, plan: BattlePlan, intents: Record<ArmyId, CombatIntent>, cache: VisibilityCache): BattleResult | null {
  const { state, rules, rng } = ctx;
  const hex = plan.hex;
  const terrain = state.hexes[hex]!.terrain;
  const sideOf = (n: NationId): 0 | 1 | undefined => (plan.sides[0].includes(n) ? 0 : plan.sides[1].includes(n) ? 1 : undefined);
  const armies = Object.values(state.armies)
    .filter((a) => a.hex === hex && armyTroopCount(a) > 0 && sideOf(a.nationId) !== undefined)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  if (!armies.some((a) => sideOf(a.nationId) === 0) || !armies.some((a) => sideOf(a.nationId) === 1)) return null;

  const pre = armies.map((a) => {
    const role: Role = hasAttack(intents[a.id]) ? 'attack' : 'defend';
    return { a, side: sideOf(a.nationId)!, role, tactic: intendedTactic(a, intents[a.id], terrain, rules), base: armyBaseStrength(a, role, terrain, rules), id: a.id };
  });
  const main: [Tactic, Tactic] = [mainTactic(pre.filter((p) => p.side === 0), rules), mainTactic(pre.filter((p) => p.side === 1), rules)];
  const fighters = pre.map((p) => {
    const b = armyStrength(
      state,
      p.a,
      { role: p.role, terrain, tactic: p.tactic, enemyTactic: main[p.side === 0 ? 1 : 0], defendStance: intents[p.a.id]?.defend === true, fortification: p.role === 'defend' ? friendlyFort(state, p.a, rules) : null },
      rules,
    );
    return makeFighter(p.a, p.side, p.role, p.tactic, b, rng, rules);
  });
  const total: [number, number] = [0, 0];
  for (const f of fighters) total[f.side] += f.strength;
  const winner: 0 | 1 = total[0] > total[1] ? 0 : 1;
  const loser: 0 | 1 = winner === 0 ? 1 : 0;
  const cas = casualtyPercents(total[winner], total[loser], rules);
  const captor = leadNation(fighters, winner);
  const fates = settle(ctx, fighters, winner, cas, captor);

  // reports
  const participants = sortedIds(fighters.map((f) => f.army.nationId));
  const ratioText = Number.isFinite(cas.ratio) ? cas.ratio.toFixed(2) : 'overwhelming';
  for (const viewer of participants) {
    const mySide = sideOf(viewer)!;
    const won = mySide === winner;
    const mine = fighters.filter((f) => f.side === mySide);
    const theirs = fighters.filter((f) => f.side !== mySide);
    const text =
      `Battle at ${hexLabel(hex)} (${terrain}): ${listNations(state, plan.sides[mySide])} against ${listNations(state, plan.sides[mySide === 0 ? 1 : 0])}. ` +
      `Our side: ${mine.map((f) => fighterLine(state, f, viewer, rules)).join('; ')}. ` +
      `Enemy: ${theirs.map((f) => fighterLine(state, f, viewer, rules)).join('; ')}. ` +
      `${won ? 'VICTORY' : 'DEFEAT'} (strength ratio ${ratioText}${cas.annihilated ? ', the losers were annihilated' : ''}). ` +
      `${fighters.map((f) => fighterResult(state, f, viewer, rules)).join('; ')}.` +
      (fates.length ? ` ${fates.map((x) => x.text).join('; ')}.` : '');
    const own = mine.filter((f) => f.army.nationId === viewer);
    const ownArmy = own[0];
    ctx.report(viewer, {
      category: 'combat',
      text,
      hexes: [hex, ...sortedIds(fighters.filter((f) => f.retreatTo && f.army.nationId === viewer).map((f) => f.retreatTo!))],
      ...(ownArmy ? { armyId: ownArmy.army.id } : {}),
      data: {
        battle: true,
        hex,
        won,
        side: mySide === 0 ? 'attacker' : 'defender',
        ownStrength: Math.round(own.reduce((s, f) => s + f.strength, 0)),
        ownLosses: own.reduce((s, f) => s + f.lost, 0),
        enemyLossesApprox: roughly(theirs.reduce((s, f) => s + f.lost, 0), rules),
        routed: own.filter((f) => f.outcome === 'routed').map((f) => f.army.id),
        destroyed: own.filter((f) => f.outcome === 'destroyed').map((f) => f.army.id),
        tactics: own.map((f) => f.tactic),
      },
    });
  }
  for (const viewer of observers(ctx, hex, participants, cache)) {
    ctx.report(viewer, {
      category: 'combat',
      text: `A battle was fought at ${hexLabel(hex)} between ${listNations(state, plan.sides[0])} and ${listNations(state, plan.sides[1])}; ${listNations(state, plan.sides[winner])} prevailed.`,
      hexes: [hex],
      data: { battle: true, observed: true, hex },
    });
  }
  return {
    hex,
    sides: plan.sides,
    winner,
    strength: total,
    ratio: cas.ratio,
    armies: fighters.map((f) => ({
      armyId: f.army.id,
      nationId: f.army.nationId,
      side: f.side,
      lost: f.lost,
      lossPct: f.lossPct,
      outcome: f.outcome,
      ...(f.retreatTo ? { retreatTo: f.retreatTo } : {}),
    })),
    fates: fates.map((x) => {
      const f: CharacterFate = { characterId: x.characterId, nationId: x.nationId, kind: x.kind };
      if (x.damage !== undefined) f.damage = x.damage;
      if (x.captor !== undefined) f.captor = x.captor;
      return f;
    }),
  };
}

// ---------------------------------------------------------------------------
// army vs PC
// ---------------------------------------------------------------------------

export interface AssaultResult {
  pcId: string;
  success: boolean;
  attack: number;
  defense: number;
  fortBefore: Fortification;
  fortAfter: Fortification;
  falls: PcFall | null;
}

export function assaultPc(ctx: TurnContext, pc: PopulationCenter, intents: Record<ArmyId, CombatIntent>, cache: VisibilityCache): AssaultResult | null {
  const { state, rules, rng } = ctx;
  const cb = rules.combat;
  const hex = pc.hex;
  const terrain = state.hexes[hex]!.terrain;
  const owner = pc.nationId;
  const attackers = Object.values(state.armies)
    .filter((a) => {
      const i = intents[a.id];
      if (!i?.pc || i.pc.pcId !== pc.id || a.hex !== hex || armyTroopCount(a) <= 0 || a.nationId === owner) return false;
      return owner === null || relationToward(state, a.nationId, owner) <= cb.attackMaxRelation;
    })
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  if (attackers.length === 0) return null;
  const attackerNations = sortedIds(attackers.map((a) => a.nationId));
  const garrison = owner
    ? Object.values(state.armies)
        .filter((a) => a.hex === hex && armyTroopCount(a) > 0 && !attackerNations.includes(a.nationId) && mutualAllies(state, owner, a.nationId, rules))
        .sort((a, b) => (a.id < b.id ? -1 : 1))
    : [];

  const preA = attackers.map((a) => ({ a, tactic: intendedTactic(a, intents[a.id], terrain, rules), base: armyBaseStrength(a, 'attack', terrain, rules), id: a.id }));
  const attackersTactic = mainTactic(preA, rules);
  const fighters: Fighter[] = [];
  for (const p of preA) {
    const b = armyStrength(state, p.a, { role: 'attack', terrain, tactic: p.tactic, enemyTactic: cb.pcTactic, defendStance: false, fortification: null }, rules);
    fighters.push(makeFighter(p.a, 0, 'attack', p.tactic, b, rng, rules));
  }
  for (const g of garrison) {
    const tactic = intendedTactic(g, intents[g.id], terrain, rules);
    const b = armyStrength(state, g, { role: 'defend', terrain, tactic, enemyTactic: attackersTactic, defendStance: intents[g.id]?.defend === true, fortification: friendlyFort(state, g, rules) }, rules);
    fighters.push(makeFighter(g, 1, 'defend', tactic, b, rng, rules));
  }
  const pcStrength = pcDefenseStrength(pc, rules) * tacticMultiplier(cb.pcTactic, attackersTactic, rules) * randomFactor(rng, rules);
  const attack = fighters.filter((f) => f.side === 0).reduce((s, f) => s + f.strength, 0);
  const defense = pcStrength + fighters.filter((f) => f.side === 1).reduce((s, f) => s + f.strength, 0);
  const success = attack > defense;
  const winner: 0 | 1 = success ? 0 : 1;
  const cas = success ? casualtyPercents(attack, defense, rules) : casualtyPercents(defense, attack, rules);
  // The PC itself cannot be "annihilated"; garrison armies can.
  const captor = success ? leadNation(fighters, 0) : owner ?? undefined;
  const fates = settle(ctx, fighters, winner, cas, captor);

  const fortBefore = pc.fortification;
  if (success && pc.fortification !== 'none') {
    const idx = Math.max(0, FORTIFICATIONS.indexOf(pc.fortification) - cb.pcFortDamage);
    pc.fortification = FORTIFICATIONS[idx]!;
  }
  let falls: PcFall | null = null;
  const garrisonLeft = Object.values(state.armies).some((a) => a.hex === hex && owner !== null && mutualAllies(state, owner, a.nationId, rules) && !attackerNations.includes(a.nationId));
  if (success && attack >= defense * cb.pcCaptureRatio && !garrisonLeft) {
    const leader = fighters.filter((f) => f.side === 0 && state.armies[f.army.id]).sort((a, b) => b.strength - a.strength || (a.army.id < b.army.id ? -1 : 1))[0];
    if (leader) falls = { pcId: pc.id, nationId: leader.army.nationId, armyId: leader.army.id, mode: intents[leader.army.id]?.pc?.mode ?? 'capture' };
  }
  if (falls) {
    const list = (ctx.scratch[SCRATCH_PC_FALLS] as PcFall[] | undefined) ?? [];
    list.push(falls);
    ctx.scratch[SCRATCH_PC_FALLS] = list;
  }

  const ownerName = nationName(state, owner);
  const participants = sortedIds([...fighters.map((f) => f.army.nationId), ...(owner ? [owner] : [])]);
  for (const viewer of participants) {
    const attacking = attackerNations.includes(viewer);
    const mine = fighters.filter((f) => f.army.nationId === viewer);
    const text =
      `Assault on ${pc.name} (${ownerName}, ${pc.size}, ${fortBefore}) at ${hexLabel(hex)} by ${listNations(state, attackerNations)}. ` +
      `Attackers: ${fighters.filter((f) => f.side === 0).map((f) => fighterLine(state, f, viewer, rules)).join('; ')}. ` +
      (garrison.length ? `Garrison: ${fighters.filter((f) => f.side === 1).map((f) => fighterLine(state, f, viewer, rules)).join('; ')}. ` : 'No garrison. ') +
      `${success ? 'The assault succeeded' : 'The assault was repulsed'}${fortBefore !== pc.fortification ? `; fortifications reduced to ${pc.fortification}` : ''}` +
      `${falls ? `; ${pc.name} falls to ${nationName(state, falls.nationId)}${falls.mode === 'raze' ? ' (to be razed)' : ''}` : ''}. ` +
      `${fighters.map((f) => fighterResult(state, f, viewer, rules)).join('; ')}.` +
      (fates.length ? ` ${fates.map((x) => x.text).join('; ')}.` : '');
    ctx.report(viewer, {
      category: 'combat',
      text,
      hexes: [hex],
      pcId: pc.id,
      ...(mine[0] ? { armyId: mine[0].army.id } : {}),
      data: {
        assault: true,
        hex,
        won: attacking ? success : !success,
        attacker: attacking,
        ownLosses: mine.reduce((s, f) => s + f.lost, 0),
        fortBefore,
        fortAfter: pc.fortification,
        falls: falls !== null,
      },
    });
  }
  for (const viewer of observers(ctx, hex, participants, cache)) {
    ctx.report(viewer, {
      category: 'combat',
      text: `${listNations(state, attackerNations)} assaulted ${pc.name} (${ownerName}) at ${hexLabel(hex)}; the assault ${success ? 'succeeded' : 'failed'}.`,
      hexes: [hex],
      pcId: pc.id,
      data: { assault: true, observed: true, hex },
    });
  }
  return { pcId: pc.id, success, attack, defense, fortBefore, fortAfter: pc.fortification, falls };
}

// ---------------------------------------------------------------------------
// phase 8: PC capture / raze, capital loss, artifacts of the dead
// ---------------------------------------------------------------------------

/** Best remaining PC of a nation for a new capital (largest, then most loyal, then id). */
export function bestCapitalCandidate(state: GameState, nationId: NationId, exclude?: string): PopulationCenter | undefined {
  return Object.values(state.pcs)
    .filter((p) => p.nationId === nationId && p.id !== exclude)
    .sort((a, b) => PC_SIZES.indexOf(b.size) - PC_SIZES.indexOf(a.size) || b.loyalty - a.loyalty || (a.id < b.id ? -1 : 1))[0];
}

export interface CapitalLoss {
  goldLost: number;
  newCapitalId: string | null;
}

/** Consequences for a nation that lost its capital (the PC is already gone/taken). */
export function loseCapital(state: GameState, nationId: NationId, rules: RulesConfig): CapitalLoss {
  const n = state.nations[nationId];
  if (!n) return { goldLost: 0, newCapitalId: null };
  const goldLost = Math.max(0, Math.floor((n.gold * rules.combat.capitalLossGoldPercent) / 100));
  n.gold -= goldLost;
  for (const p of Object.values(state.pcs)) if (p.nationId === nationId) p.loyalty = Math.max(0, p.loyalty - rules.combat.capitalLossLoyalty);
  const next = bestCapitalCandidate(state, nationId);
  if (next) next.capital = true;
  return { goldLost, newCapitalId: next?.id ?? null };
}

export interface PcFallResult {
  pcId: string;
  mode: 'capture' | 'raze';
  previousOwner: NationId | null;
  destroyed: boolean;
  capitalLoss: CapitalLoss | null;
}

/** Apply a PC fall: capture (owner change, loyalty reset) or raze (size -1, camp destroyed). */
export function applyPcFall(state: GameState, fall: PcFall, rules: RulesConfig): PcFallResult | null {
  const pc = state.pcs[fall.pcId];
  if (!pc || pc.nationId === fall.nationId) return null;
  const prev = pc.nationId;
  const wasCapital = pc.capital;
  let destroyed = false;
  if (fall.mode === 'capture') {
    pc.nationId = fall.nationId;
    pc.loyalty = rules.combat.capturedLoyalty;
    pc.capital = false;
    pc.hidden = false;
  } else {
    const idx = PC_SIZES.indexOf(pc.size);
    if (idx <= 0) {
      destroyed = true;
      delete state.pcs[pc.id];
      const hex = state.hexes[pc.hex];
      if (hex) delete hex.pcId;
    } else {
      pc.size = PC_SIZES[idx - 1]!;
      pc.loyalty = Math.max(0, pc.loyalty - rules.combat.razeLoyaltyLoss);
    }
  }
  const capitalLost = wasCapital && prev !== null && (fall.mode === 'capture' || destroyed);
  const capitalLoss = capitalLost ? loseCapital(state, prev!, rules) : null;
  return { pcId: pc.id, mode: fall.mode, previousOwner: prev, destroyed, capitalLoss };
}

export function resolvePcFalls(ctx: TurnContext): void {
  const { state, rules } = ctx;
  const falls = (ctx.scratch[SCRATCH_PC_FALLS] as PcFall[] | undefined) ?? [];
  const cache: VisibilityCache = {};
  for (const fall of falls) {
    const pc = state.pcs[fall.pcId];
    if (!pc) continue;
    const name = pc.name;
    const hex = pc.hex;
    const size = pc.size;
    const res = applyPcFall(state, fall, rules);
    if (!res) continue;
    const taker = nationName(state, fall.nationId);
    const what =
      res.mode === 'capture' ? `${name} at ${hexLabel(hex)} was captured by ${taker}` : res.destroyed ? `${name} at ${hexLabel(hex)} was razed to the ground by ${taker}` : `${name} at ${hexLabel(hex)} was sacked by ${taker} (${size} -> ${state.pcs[fall.pcId]!.size})`;
    const base: ReportInput = { category: 'combat', text: '', hexes: [hex], data: { pcFall: true, mode: res.mode, destroyed: res.destroyed } };
    if (!res.destroyed) base.pcId = fall.pcId;
    ctx.report(fall.nationId, { ...base, text: `${what}.` });
    if (res.previousOwner) {
      let extra = '';
      if (res.capitalLoss) {
        const nc = res.capitalLoss.newCapitalId ? state.pcs[res.capitalLoss.newCapitalId] : undefined;
        extra =
          ` Our capital has fallen: ${res.capitalLoss.goldLost} gold lost, loyalty -${rules.combat.capitalLossLoyalty} in all our population centers` +
          (nc ? `; the capital moves to ${nc.name} at ${hexLabel(nc.hex)}.` : '; we have no population center left for a new capital.');
      }
      ctx.report(res.previousOwner, {
        ...base,
        text: `${what}.${extra}`,
        data: { ...base.data, capitalLost: res.capitalLoss !== null, goldLost: res.capitalLoss?.goldLost ?? 0, newCapitalId: res.capitalLoss?.newCapitalId ?? null },
      });
    }
    for (const viewer of observers(ctx, hex, [fall.nationId, ...(res.previousOwner ? [res.previousOwner] : [])], cache)) {
      ctx.report(viewer, { ...base, text: `${what}.`, data: { pcFall: true, observed: true } });
    }
  }
}

/** Dead characters drop their artifacts in their hex. */
export function dropDeadCharactersArtifacts(ctx: TurnContext): void {
  const { state } = ctx;
  for (const id of Object.keys(state.characters).sort()) {
    const c = state.characters[id]!;
    if (c.status !== 'dead' || c.artifacts.length === 0) continue;
    const dropped = c.artifacts.filter((a) => state.artifacts[a]);
    for (const a of dropped) state.artifacts[a]!.location = { kind: 'hex', hex: c.hex };
    c.artifacts = [];
    if (dropped.length === 0) continue;
    ctx.report(c.nationId, {
      category: 'event',
      text: `The artifacts of the fallen ${c.name} (${dropped.map((a) => state.artifacts[a]!.name).join(', ')}) were left at ${hexLabel(c.hex)}.`,
      hexes: [c.hex],
      characterId: c.id,
      data: { artifactsDropped: dropped },
    });
  }
}

// ---------------------------------------------------------------------------
// challenges (duels)
// ---------------------------------------------------------------------------

/** Duel value of a character before the random factor. */
export function duelValue(state: GameState, c: Character, rules: RulesConfig): number {
  const d = rules.combat.challenge;
  const fx = characterEffects(state, c);
  const raw =
    c.challenge +
    sumEffect(fx, 'challengeBonus') +
    sumEffect(fx, 'combatBonus') * d.combatBonusWeight +
    effectiveRank(state, c, 'command') * d.commandWeight +
    effectiveRank(state, c, 'agent') * d.agentWeight;
  return Math.max(0, raw * (1 - d.healthWeight + (d.healthWeight * c.health) / 100));
}

export interface DuelResult {
  winnerId: string;
  loserId: string;
  values: Record<string, number>;
  loserKilled: boolean;
  loserDamage: number;
  winnerDamage: number;
  winnerKilled: boolean;
}

/** Fight a duel between two characters (mutates both). Ties go to the defender `b`. */
export function resolveDuel(state: GameState, a: Character, b: Character, rng: Rng, rules: RulesConfig): DuelResult {
  const d = rules.combat.challenge;
  const va = duelValue(state, a, rules) * (rng.int(d.randomMinPercent, d.randomMaxPercent) / 100);
  const vb = duelValue(state, b, rules) * (rng.int(d.randomMinPercent, d.randomMaxPercent) / 100);
  const [w, l, vw, vl] = va > vb ? [a, b, va, vb] : [b, a, vb, va];
  let loserKilled = vw >= vl * d.killRatio || rng.chance(d.killPercent);
  let loserDamage = 0;
  if (loserKilled) {
    loserDamage = l.health;
    killCharacter(state, l, rules);
  } else {
    loserDamage = rng.int(d.woundMin, d.woundMax);
    loserKilled = woundCharacter(state, l, loserDamage, rules);
  }
  const winnerDamage = rng.int(d.winnerWoundMin, d.winnerWoundMax);
  const winnerKilled = woundCharacter(state, w, winnerDamage, rules);
  return { winnerId: w.id, loserId: l.id, values: { [a.id]: va, [b.id]: vb }, loserKilled, loserDamage, winnerDamage, winnerKilled };
}

/** Deliver a short summary of a duel to nations that can see the hex. */
export function reportDuelObservers(ctx: TurnContext, hex: HexId, exclude: NationId[], text: string): void {
  for (const viewer of observers(ctx, hex, exclude, {})) ctx.report(viewer, { category: 'combat', text, hexes: [hex], data: { duel: true, observed: true } });
}
