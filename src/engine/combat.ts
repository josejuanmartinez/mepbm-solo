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
import { featBonus } from './minigames';
import { armyFoodCapacity, isNavalCapable, shiftShips, transportsNeeded, armyCharacters } from './army';
import { characterEffects, effectiveRank, sumEffect } from './effects';
import { hexLabel } from './hex';
import { creditKill } from './ivc';
import { noteArmySize } from './intel';
import { canAnchor, areHostile, relationToward } from './movement';
import type { ReportInput, TurnContext } from './orders/registry';
import { canHoldHostage, holdBy, hostageCount } from './hostages';
import { createRng, type Rng } from './rng';
import { changePcOwner, armyTroopCount, isCharacterFree, nationName, pcAt, visibleHexes, type HexSet } from './state';
import {
  FORTIFICATIONS,
  PC_SIZES,
  TROOP_TYPES,
  type Army,
  type ArmyId,
  type Character,
  type CombatSpoils,
  type CombatView,
  type CombatViewArmy,
  type CombatViewFate,
  type Effect,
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
  /** Stand and Defend (840): hex sides guarded against passing enemies (chosen side and its two neighbours). */
  stand?: { sides: number[] };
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
// strength math (pure) - rulebook G-2 "Army vs Army Combat Equation"
// ---------------------------------------------------------------------------

/** Inputs to the per-troop-type modifier (rulebook: eight figures averaged, applied as a percent). */
export interface ModifierInput {
  terrain: Terrain;
  /** null in population-centre combat, where tactics do not apply (figure 100). */
  tactic: Tactic | null;
  /** Natural command rank of the army's leader (artifacts raise the odds of orders, not effects). */
  command: number;
  morale: number;
}

/** Troop Terrain Performance figure (60..100). */
export function terrainFigure(type: TroopType, terrain: Terrain, rules: RulesConfig): number {
  const c = rules.combat;
  return c.terrainPerformance[c.troopTerrain[type]?.[terrain] ?? 'average'];
}

/** Troop Tactic Modifier figure (90..115); 100 when tactics do not apply. */
export function tacticFigure(type: TroopType, tactic: Tactic | null, rules: RulesConfig): number {
  const c = rules.combat;
  if (!tactic) return c.tacticPerformance.other;
  const pref = c.troopTactics[type];
  return pref?.best === tactic ? c.tacticPerformance.best : pref?.worst === tactic ? c.tacticPerformance.worst : c.tacticPerformance.other;
}

/** Percent applied to a troop type's base strength: the average of the eight rulebook figures. */
export function troopModifier(type: TroopType, stack: TroopStack, m: ModifierInput, rules: RulesConfig): number {
  const n = rules.combat.nationModifierDefault;
  return (stack.training + stack.weapons + terrainFigure(type, m.terrain, rules) + tacticFigure(type, m.tactic, rules) + m.command + n + n + m.morale) / 8;
}

/** Strength of one troop stack: troops x strength x modifier%. */
export function stackStrength(type: TroopType, stack: TroopStack, m: ModifierInput, rules: RulesConfig): number {
  return Math.max(0, (stack.count * rules.combat.troops[type].strength * troopModifier(type, stack, m, rules)) / 100);
}

/** Constitution of one troop: base constitution raised by the armour value as a percent. */
export function troopConstitution(type: TroopType, stack: TroopStack, rules: RulesConfig): number {
  return rules.combat.troops[type].constitution * (1 + stack.armor / 100);
}

export function armyConstitution(army: Army, rules: RulesConfig): number {
  let s = 0;
  for (const t of TROOP_TYPES) {
    const st = army.troops[t];
    if (st && st.count > 0) s += st.count * troopConstitution(t, st, rules);
  }
  return s;
}

/** Sum of the eight figures for an average army (morale 50, no commander): used to scale estimates. */
function neutralFigures(rules: RulesConfig): number {
  const c = rules.combat;
  return 50 + 50 + c.terrainPerformance.average + c.tacticPerformance.other + 2 * c.nationModifierDefault + 50;
}

/** Troop strength with no commander, morale 50 and no tactic (quick estimate for AI and odds). */
export function armyBaseStrength(army: Army, _role: Role, terrain: Terrain, rules: RulesConfig): number {
  let s = 0;
  for (const t of TROOP_TYPES) {
    const st = army.troops[t];
    if (st && st.count > 0) s += stackStrength(t, st, { terrain, tactic: null, command: 0, morale: 50 }, rules);
  }
  return s;
}

/** Scale of armyBaseStrength for another morale (the figures are additive, so this is exact). */
export function moraleMultiplier(morale: number, rules: RulesConfig): number {
  return Math.max(0, 1 + (morale - 50) / neutralFigures(rules));
}

/** Scale of armyBaseStrength for a commander's command rank. */
export function commandMultiplier(rank: number, rules: RulesConfig): number {
  return Math.max(0, 1 + rank / neutralFigures(rules));
}

/** Tactic vs Tactic: about +/-10%. */
export function tacticMultiplier(own: Tactic, enemy: Tactic, rules: RulesConfig): number {
  return Math.max(0, 1 + (rules.combat.tactics.matrix[own]?.[enemy] ?? 0) / 100);
}

/** Effect of Relations on Combat: the less friendly the army's nation toward the enemy, the stronger it fights. */
export function relationMultiplier(state: GameState, own: NationId, enemy: NationId | null, rules: RulesConfig): number {
  if (!enemy) return 1;
  return Math.max(0, 1 + (rules.combat.relationEffect[String(relationToward(state, own, enemy))] ?? 0) / 100);
}

/** The tactic actually used: terrain-restricted tactics fall back to the default; unknown (old saves) too. */
export function effectiveTactic(tactic: Tactic, terrain: Terrain, rules: RulesConfig): Tactic {
  if (!rules.combat.tactics.matrix[tactic]) return rules.combat.tactics.default;
  const allowed = rules.combat.tactics.terrain[tactic];
  return allowed && !allowed.includes(terrain) ? rules.combat.tactics.default : tactic;
}

/** The army's commander if present and able to lead. */
export function activeCommander(state: GameState, army: Army): Character | undefined {
  const c = state.characters[army.commanderId];
  return c && c.armyId === army.id && isCharacterFree(c) ? c : undefined;
}

export interface StrengthInput {
  terrain: Terrain;
  /** null in PC combat. */
  tactic: Tactic | null;
  enemyTactic: Tactic | null;
  /** Nation fought (for the relations effect); null for an unowned PC. */
  enemyNation: NationId | null;
  /** Temporary morale bonus for this combat (Fanaticism, spell 248). */
  moraleBonus?: number;
}

export interface StrengthBreakdown {
  /** Troops x strength x modifier, summed over troop types. */
  base: number;
  /** Natural command rank used. */
  command: number;
  morale: number;
  /** Flat points: best combat artifact of each character with the army. */
  artifacts: number;
  /** Flat points: offensive combat spells cast this turn by characters with the army. */
  spells: number;
  /** Flat points: a dragon serving with the army. */
  dragon: number;
  /** Damage points absorbed for this army: defensive spells and defensive items. */
  shield: number;
  tactic: number;
  relation: number;
  /** (base + flat points) x tactic x relations (no random factor). */
  total: number;
}

const COMBAT_SPELL_TYPES = new Set(['combatPoints', 'battleMorale', 'battleTactic']);

/** Combat spell effects active this turn on the characters with an army (cast earlier in the turn). */
export function armySpellEffects(state: GameState, army: Army): Effect[] {
  const out: Effect[] = [];
  for (const ch of armyCharacters(state, army.id)) {
    if (!isCharacterFree(ch)) continue;
    for (const b of ch.buffs ?? []) if (b.untilTurn >= state.turn) for (const e of b.effects) if (COMBAT_SPELL_TYPES.has(e.type)) out.push(e);
  }
  return out;
}

/** Best value of a battle-morale spell of one kind among a set of armies (castings are not cumulative). */
export function bestBattleMorale(state: GameState, armies: readonly Army[], target: 'enemy' | 'own'): number {
  let best = 0;
  for (const a of armies) for (const e of armySpellEffects(state, a)) if (e.type === 'battleMorale' && e.target === target) best = Math.max(best, e.min);
  return best;
}

/** A tactic forced on the enemies of these armies (Summon Storms, spell 246), if any. */
export function forcedEnemyTactic(state: GameState, armies: readonly Army[]): Tactic | undefined {
  for (const a of armies) for (const e of armySpellEffects(state, a)) if (e.type === 'battleTactic') return e.tactic;
  return undefined;
}

export function armyStrength(state: GameState, army: Army, input: StrengthInput, rules: RulesConfig): StrengthBreakdown {
  const cmdr = activeCommander(state, army);
  const command = cmdr ? cmdr.ranks.command : 0;
  const morale = Math.min(100, army.morale + (input.moraleBonus ?? 0));
  const m: ModifierInput = { terrain: input.terrain, tactic: input.tactic, command, morale };
  let base = 0;
  for (const t of TROOP_TYPES) {
    const st = army.troops[t];
    if (st && st.count > 0) base += stackStrength(t, st, m, rules);
  }
  let artifacts = 0;
  let shield = 0;
  for (const ch of armyCharacters(state, army.id)) {
    if (!isCharacterFree(ch)) continue;
    const eff = characterEffects(state, ch);
    artifacts += bestCombatArtifact(eff);
    shield += sumEffect(eff, 'defenseBonus');
  }
  let spells = 0;
  for (const e of armySpellEffects(state, army)) {
    if (e.type !== 'combatPoints') continue;
    if (e.side === 'offense') spells += e.min;
    else shield += e.min;
  }
  const dragon = army.dragon && army.dragon.throughTurn >= state.turn ? rules.encounters.dragonStrength : 0;
  const tactic = input.tactic && input.enemyTactic ? tacticMultiplier(input.tactic, input.enemyTactic, rules) : 1;
  const relation = relationMultiplier(state, army.nationId, input.enemyNation, rules);
  const total = (base + artifacts + spells + dragon) * tactic * relation;
  return { base, command, morale, artifacts, spells, dragon, shield, tactic, relation, total };
}

/** Combat points of the best usable combat artifact among a character's effects (rulebook: one weapon in use). */
export function bestCombatArtifact(effects: readonly Effect[]): number {
  let best = 0;
  for (const e of effects) if (e.type === 'combatBonus' && e.amount > best) best = e.amount;
  return best;
}

/** Damage left after a shield absorbs points (never below shieldFloorPercent of the original). */
export function absorb(damage: number, shield: number, rules: RulesConfig): number {
  return Math.max((damage * rules.combat.shieldFloorPercent) / 100, damage - shield);
}

/** Constitution added by the fortifications of the army's own nation's PC in its hex (200 per level). */
export function fortificationConstitution(state: GameState, army: Army, rules: RulesConfig): number {
  const pc = pcAt(state, army.hex);
  if (!pc || pc.nationId !== army.nationId) return 0;
  return Math.max(0, FORTIFICATIONS.indexOf(pc.fortification)) * rules.combat.fortificationConstitutionPerLevel;
}

/** Defensive value of a PC: (size + fortifications) raised by its loyalty as a percent. */
export function pcDefenseStrength(pc: PopulationCenter, rules: RulesConfig): number {
  const c = rules.combat;
  const raw = c.pcSizeDefense[pc.size] + c.fortification[pc.fortification];
  return Math.max(0, raw * (1 + (c.pcLoyaltyFactor * pc.loyalty) / 100));
}

export function randomFactor(rng: Rng, rules: RulesConfig): number {
  const { randomMinPercent: lo, randomMaxPercent: hi } = rules.combat;
  return lo === hi ? lo / 100 : rng.int(lo, hi) / 100;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * Inflict damage on an army: a pool (fortifications, defensive magic) soaks it first; the rest
 * takes the same share of every troop type's constitution (rulebook step 4). Returns troops lost.
 */
export function applyDamage(army: Army, damage: number, pool: { left: number }, rules: RulesConfig): number {
  let d = Math.max(0, damage);
  const soaked = Math.min(pool.left, d);
  pool.left -= soaked;
  d -= soaked;
  const total = armyConstitution(army, rules);
  if (d <= 0 || total <= 0) return 0;
  const keep = clamp(1 - d / total, 0, 1);
  let lost = 0;
  for (const t of TROOP_TYPES) {
    const st = army.troops[t];
    if (!st) continue;
    const left = Math.floor(st.count * keep + 1e-9);
    lost += st.count - left;
    st.count = left;
    if (st.count <= 0) delete army.troops[t];
  }
  return lost;
}

/** Remove every troop of an army (disbanding). Returns troops lost. */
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

export function captureCharacter(state: GameState, c: Character, captor: NationId, rules: RulesConfig, taker?: Character): string[] {
  c.status = 'captive';
  c.captorNationId = captor;
  detachCharacter(state, c, rules);
  return taker ? seizeArtifacts(state, c, taker, rules) : [];
}

/**
 * Rulebook (Artifacts): artifacts are gained when a character captures one who holds them.
 * The taker carries up to the limit; the rest are left in the hex. Returns the names seized.
 */
export function seizeArtifacts(state: GameState, from: Character, taker: Character, rules: RulesConfig): string[] {
  const got: string[] = [];
  for (const id of [...from.artifacts]) {
    const a = state.artifacts[id];
    if (!a) continue;
    from.artifacts = from.artifacts.filter((x) => x !== id);
    if (taker.artifacts.length < rules.magic.maxArtifactsPerCharacter) {
      taker.artifacts.push(id);
      a.location = { kind: 'character', characterId: taker.id };
      got.push(a.name);
    } else a.location = { kind: 'hex', hex: from.hex };
  }
  return got;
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

/** Wound a character by woundMin..woundMax (or `damage`); returns the fate. */
function wound(state: GameState, c: Character, rng: Rng, rules: RulesConfig, damage = rng.int(rules.combat.woundMin, rules.combat.woundMax)): CharacterFate {
  const died = woundCharacter(state, c, damage, rules);
  return { characterId: c.id, nationId: c.nationId, kind: died ? 'killed' : 'wounded', damage };
}

/**
 * Rulebook G-2: characters on the losing side may escape unscathed, be captured, wounded or killed;
 * characters with the winning army may be wounded or killed, but the victorious army commander always survives.
 * A capture needs a free captor on the winning side who can still hold a hostage; otherwise the character escapes.
 */
export function rollCharacterFate(
  state: GameState, c: Character, won: boolean, rng: Rng, rules: RulesConfig,
  opts: { commander?: boolean; captor?: Character } = {},
): CharacterFate | null {
  const cb = rules.combat;
  if (won) {
    if (opts.commander || !rng.chance(cb.winnerCharacterRisk)) return null;
    return wound(state, c, rng, rules);
  }
  const f = cb.loserFate;
  const roll = rng.int(1, 100);
  if (roll <= f.capturePercent) {
    const captor = opts.captor;
    if (captor && isCharacterFree(captor) && canHoldHostage(state, captor, rules) && hostageCount(state) < rules.hostages.maxTotal) {
      captureCharacter(state, c, captor.nationId, rules, captor);
      holdBy(c, captor);
      return { characterId: c.id, nationId: c.nationId, kind: 'captured', captor: captor.nationId };
    }
    return null;
  }
  if (roll <= f.capturePercent + f.killPercent) {
    killCharacter(state, c, rules);
    return { characterId: c.id, nationId: c.nationId, kind: 'killed' };
  }
  if (roll <= f.capturePercent + f.killPercent + f.woundPercent) return wound(state, c, rng, rules);
  return null;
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
// engagement: rounds of damage until one side is gone (shared by battles and PC assaults)
// ---------------------------------------------------------------------------

interface Fighter {
  army: Army;
  side: 0 | 1;
  role: Role;
  /** null for PC combat. */
  tactic: Tactic | null;
  rand: number;
  /** Fortification constitution and defensive magic, soaked before troops. */
  pool: { left: number };
  moraleBonus: number;
  before: Partial<Record<TroopType, number>>;
  troopsBefore: number;
  /** First-round strength dealt and constitution held. */
  strength: number;
  constitution: number;
  lost: number;
  lossPct: number;
  outcome: 'held' | 'destroyed' | 'disbanded';
  /** Characters with the army when the fight began (fates are rolled for them). */
  characters: Character[];
  battleSpells: Map<string, string[]>;
  commanderId: string;
  spoils?: CombatSpoils;
}

const troopCounts = (army: Army): Partial<Record<TroopType, number>> => {
  const out: Partial<Record<TroopType, number>> = {};
  for (const t of TROOP_TYPES) if (army.troops[t]?.count) out[t] = army.troops[t]!.count;
  return out;
};

function makeFighter(state: GameState, army: Army, side: 0 | 1, role: Role, tactic: Tactic | null, moraleBonus: number, rng: Rng, rules: RulesConfig): Fighter {
  let shield = 0;
  const characters = armyCharacters(state, army.id).filter(isCharacterFree);
  const battleSpells = new Map<string, string[]>();
  for (const ch of characters) {
    shield += sumEffect(characterEffects(state, ch), 'defenseBonus');
    const casts = (ch.buffs ?? []).filter(b => b.untilTurn >= state.turn && b.effects.some(e => COMBAT_SPELL_TYPES.has(e.type)));
    if (casts.length) battleSpells.set(ch.id, [...new Set(casts.map(b => (b.spellId && state.spells[b.spellId]?.name) || 'Combat magic'))]);
  }
  for (const e of armySpellEffects(state, army)) if (e.type === 'combatPoints' && e.side !== 'offense') shield += e.min;
  return {
    army, side, role, tactic, rand: randomFactor(rng, rules) * (1 + featBonus(state, rules, 'battle', army.commanderId) / 100), moraleBonus,
    pool: { left: fortificationConstitution(state, army, rules) + shield },
    before: troopCounts(army), troopsBefore: armyTroopCount(army),
    strength: 0, constitution: armyConstitution(army, rules) + fortificationConstitution(state, army, rules) + shield,
    lost: 0, lossPct: 0, outcome: 'held',
    characters, battleSpells,
    commanderId: army.commanderId,
  };
}

type Round = { strength: [number, number]; constitution: [number, number] };

/**
 * Rulebook G-2 steps 1-4, repeated: each army's strength (computed separately against each
 * opposing army for tactics and relations) is dealt as damage, divided between the opposing
 * armies in proportion to their constitution, until one side has no troops left.
 */
function fightRounds(state: GameState, fighters: Fighter[], terrain: Terrain, rules: RulesConfig): Round[] {
  const rounds: Round[] = [];
  const alive = (side: 0 | 1) => fighters.filter((f) => f.side === side && armyTroopCount(f.army) > 0);
  const con = (f: Fighter) => armyConstitution(f.army, rules) + f.pool.left;
  for (let r = 0; r < rules.combat.maxRounds; r++) {
    const sides = [alive(0), alive(1)] as const;
    if (!sides[0].length || !sides[1].length) break;
    const round: Round = { strength: [0, 0], constitution: [sides[0].reduce((s, f) => s + con(f), 0), sides[1].reduce((s, f) => s + con(f), 0)] };
    const damage = new Map<Fighter, number>();
    for (const side of [0, 1] as const) {
      const enemies = sides[side === 0 ? 1 : 0];
      const enemyCon = enemies.reduce((s, e) => s + con(e), 0);
      for (const f of sides[side]) {
        let dealt = 0;
        for (const e of enemies) {
          const share = enemyCon > 0 ? con(e) / enemyCon : 1 / enemies.length;
          const s = armyStrength(state, f.army, { terrain, tactic: f.tactic, enemyTactic: e.tactic, enemyNation: e.army.nationId, moraleBonus: f.moraleBonus }, rules).total * f.rand * share;
          damage.set(e, (damage.get(e) ?? 0) + s);
          dealt += s;
        }
        if (r === 0) f.strength = dealt;
        round.strength[side] += dealt;
      }
    }
    for (const [f, d] of damage) f.lost += applyDamage(f.army, d, f.pool, rules);
    rounds.push(round);
  }
  return rounds;
}

/** The side that still has troops; if both or neither do, the one with more constitution left (ties: defenders). */
function winnerOf(fighters: Fighter[], rules: RulesConfig): 0 | 1 {
  const left = [0, 1].map((s) => fighters.filter((f) => f.side === s).reduce((n, f) => n + armyConstitution(f.army, rules), 0));
  return left[0]! > left[1]! ? 0 : 1;
}

/** Morale, disbanding (< minArmyTroops), destroyed armies and character fates after an engagement. */
function settle(ctx: TurnContext, fighters: Fighter[], winner: 0 | 1, opts: { failedAssault?: boolean } = {}): CombatViewFate[] {
  const { state, rules, rng } = ctx;
  const cb = rules.combat;
  for (const f of fighters) {
    const left = armyTroopCount(f.army);
    if (left > 0 && left < cb.minArmyTroops) {
      f.lost += applyCasualties(f.army, 100);
      f.outcome = 'disbanded';
    } else if (left <= 0) f.outcome = 'destroyed';
    f.lossPct = f.troopsBefore > 0 ? Math.round((100 * f.lost) / f.troopsBefore) : 0;
  }
  // Captors: the commanders of the winning side's surviving armies, strongest first.
  const captors = fighters
    .filter((f) => f.side === winner && f.outcome === 'held')
    .sort((a, b) => armyTroopCount(b.army) - armyTroopCount(a.army) || (a.army.id < b.army.id ? -1 : 1))
    .map((f) => state.characters[f.army.commanderId])
    .filter((c): c is Character => !!c && isCharacterFree(c));
  const fates: CombatViewFate[] = [];
  for (const f of fighters) {
    const won = f.side === winner;
    for (const c of f.characters) {
      if (!isCharacterFree(c)) continue;
      const artifacts = c.artifacts.map((a) => state.artifacts[a]?.name ?? a);
      let fate: CharacterFate | null;
      if (opts.failedAssault && f.side === 0) {
        // Rulebook: if an assault fails, the leader and characters with the army may be killed.
        fate = rng.chance(cb.assaultFailKillPercent)
          ? (killCharacter(state, c, rules), { characterId: c.id, nationId: c.nationId, kind: 'killed' as const })
          : f.lossPct > 0 ? wound(state, c, rng, rules, Math.max(cb.woundMin, Math.round(f.lossPct / 3))) : null;
      } else if (won && f.outcome === 'held') {
        fate = rollCharacterFate(state, c, true, rng, rules, { commander: c.id === f.commanderId });
      } else if (won) {
        fate = null; // a winning army that disbands leaves its characters standing in the hex
      } else {
        const captor = captors.find((k) => canHoldHostage(state, k, rules));
        fate = rollCharacterFate(state, c, false, rng, rules, captor ? { captor } : {});
      }
      const kind: CombatViewFate['kind'] = fate ? fate.kind : won ? 'unhurt' : 'escaped';
      const v: CombatViewFate = { characterId: c.id, name: c.name, nationId: c.nationId, side: f.side, kind, health: c.health };
      v.armyId = f.army.id;
      const casts = f.battleSpells.get(c.id);
      if (casts) v.battleSpells = casts;
      if (fate?.damage !== undefined) v.damage = fate.damage;
      if (kind === 'captured') {
        const by = c.heldById ? state.characters[c.heldById] : undefined;
        if (by) v.captorName = by.name;
        if (artifacts.length) { v.artifacts = artifacts; v.artifactsTo = 'captor'; }
      } else if (kind === 'killed' && artifacts.length) {
        v.artifacts = artifacts;
        v.artifactsTo = 'hex';
      }
      fates.push(v);
    }
  }
  takeSpoils(ctx, fighters, winner);
  for (const f of fighters) {
    if (f.outcome === 'held') continue;
    for (const c of Object.values(state.characters)) if (c.armyId === f.army.id) delete c.armyId;
    delete state.armies[f.army.id];
  }
  return fates;
}

/**
 * Combat rewards (rulebook G-5) for the winning side's surviving armies: morale, training of each
 * troop type, command rank for every commander there, and food from the destroyed armies' baggage.
 */
function takeSpoils(ctx: TurnContext, fighters: Fighter[], winner: 0 | 1): void {
  const { rules, rng } = ctx;
  const cb = rules.combat;
  const won = fighters.filter((f) => f.side === winner && f.outcome === 'held');
  if (!won.length) return;
  const roll = (r: readonly [number, number]): number => rng.int(r[0], r[1]);
  /** `value` raised by a roll, capped; returns the points really gained. */
  const raise = (value: number, max: number, r: readonly [number, number]): number => Math.max(0, Math.min(max - value, roll(r)));
  for (const f of won) {
    const s: CombatSpoils = { morale: raise(f.army.morale, 100, cb.moraleGainWinner), training: {}, food: 0, command: [] };
    f.army.morale += s.morale;
    for (const t of TROOP_TYPES) {
      const stack = f.army.troops[t];
      if (!stack || stack.count <= 0) continue;
      const gain = raise(stack.training, rules.command.trainMax, cb.trainingGainWinner);
      stack.training += gain;
      if (gain > 0) s.training[t] = gain;
    }
    for (const c of f.characters) {
      if (!isCharacterFree(c) || c.ranks.command <= 0) continue;
      const gain = raise(c.ranks.command, rules.characters.maxRank, cb.commandGainWinner);
      c.ranks.command += gain;
      if (gain > 0) s.command.push({ name: c.name, gain });
    }
    f.spoils = s;
  }
  const lost = fighters.filter((f) => f.side !== winner && f.outcome !== 'held').reduce((n, f) => n + f.army.food, 0);
  let food = lost > 0 ? Math.floor((lost * roll(cb.spoilsFoodPercent)) / 100) : 0;
  // The largest army loads first, each up to what it can carry.
  for (const f of [...won].sort((a, b) => armyTroopCount(b.army) - armyTroopCount(a.army) || (a.army.id < b.army.id ? -1 : 1))) {
    const take = Math.min(food, Math.max(0, armyFoodCapacity(f.army, rules) - f.army.food));
    f.army.food += take;
    f.spoils!.food = take;
    food -= take;
  }
}

/** Combat rewards of the viewer's own armies. */
function gainLine(fighters: Fighter[], viewer: NationId): string {
  return fighters.filter((f) => f.army.nationId === viewer && f.spoils).map((f) => {
    const s = f.spoils!;
    const drill = Object.values(s.training);
    const goods = [
      ...(s.food ? [`${s.food} food taken`] : []),
      ...(s.morale ? [`morale +${s.morale}`] : []),
      ...(drill.length ? [`training +${Math.min(...drill)}${Math.max(...drill) > Math.min(...drill) ? `-${Math.max(...drill)}` : ''}`] : []),
      ...s.command.map((c) => `${c.name} +${c.gain} command`),
    ];
    return goods.length ? ` Spoils of ${f.army.name}; ${goods.join(', ')}.` : '';
  }).join('');
}

function fateText(state: GameState, v: CombatViewFate): string | null {
  const who = `${v.name} (${nationName(state, v.nationId)})`;
  switch (v.kind) {
    case 'killed': return `${who} was killed${v.artifacts?.length ? `; ${v.artifacts.join(', ')} fell to the ground` : ''}`;
    case 'wounded': return `${who} was wounded (-${v.damage} health, ${v.health} left)`;
    case 'captured': return `${who} was taken hostage${v.captorName ? ` by ${v.captorName}` : ''}${v.artifacts?.length ? `, who took ${v.artifacts.join(', ')}` : ''}`;
    default: return null;
  }
}

function viewArmy(state: GameState, f: Fighter): CombatViewArmy {
  const cmd = state.characters[f.commanderId];
  return {
    armyId: f.army.id, nationId: f.army.nationId, name: f.army.name,
    ...(cmd ? { commanderId: cmd.id, commanderName: cmd.name } : {}),
    tactic: f.tactic, before: f.before, after: troopCounts(f.army),
    strength: Math.round(f.strength), constitution: Math.round(f.constitution), outcome: f.outcome,
    ...(f.spoils ? { spoils: f.spoils } : {}),
  };
}

function intendedTactic(army: Army, intent: CombatIntent | undefined, terrain: Terrain, rules: RulesConfig): Tactic {
  return effectiveTactic(intent?.tactic ?? army.tactic ?? rules.combat.tactics.default, terrain, rules);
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
  return `${who} (${troops}${f.tactic ? `, tactic ${f.tactic.replace(/_/g, ' ')}` : ''}${str})`;
}

function fighterResult(state: GameState, f: Fighter, viewer: NationId, rules: RulesConfig): string {
  const own = f.army.nationId === viewer;
  const who = own ? f.army.name : `the army of ${nationName(state, f.army.nationId)}`;
  const lost = own ? `lost ${f.lost} troops (${Math.round(f.lossPct)}%)` : `lost ~${roughly(f.lost, rules)} troops`;
  const tail = f.outcome === 'destroyed' ? ', was destroyed' : f.outcome === 'disbanded' ? `, disbanded (under ${rules.combat.minArmyTroops} troops)` : '';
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
  armies: { armyId: ArmyId; nationId: NationId; side: 0 | 1; lost: number; lossPct: number; outcome: Fighter['outcome'] }[];
  fates: CombatViewFate[];
  view: CombatView;
}

// Resolve both broadsides from the pre-battle fleets, screening all transports first.
export function fightNavalBattle(ctx: TurnContext, plan: BattlePlan, intents: Record<ArmyId, CombatIntent>): void {
  const {state,rules} = ctx;
  const m = rules.movement;
  const present = Object.values(state.armies).filter(a => a.hex === plan.hex).sort((a,b) => a.id.localeCompare(b.id));
  const sides = plan.sides.map(ids => present.filter(a => ids.includes(a.nationId) && isNavalCapable(a,rules)));
  if (!sides.every(side => side.length)) return;
  const tactic = (a: Army) => intents[a.id]?.tactic ?? rules.combat.tactics.default;
  const totals = sides.map((side,i) => {
    const enemy = sides[1-i]![0]!;
    let power = 0, shield = 0;
    for (const a of side) {
      const fleet = a.navy!;
      const rating = m.warshipPower[state.scenarioId]?.[Number(a.nationId.slice(1))-1] ?? m.shipConstitution;
      const stats = armyStrength(state,a,{terrain:state.hexes[a.hex]!.terrain,tactic:tactic(a),enemyTactic:tactic(enemy),enemyNation:enemy.nationId},rules);
      power += (fleet.warships*rating + fleet.transports + (stats.artifacts+stats.spells)/100)
        * (1+stats.command/100)*stats.tactic*stats.relation;
      shield += stats.shield/100;
    }
    return {power,shield};
  });
  const sunkBySide: number[] = [], drownedBySide: number[] = [];
  const losses = sides.map((side,i) => {
    let hits = Math.max(0,Math.floor((totals[1-i]!.power - totals[i]!.shield)/m.shipConstitution));
    const sunk = {warships:0,transports:0};
    for (const kind of ['warships','transports'] as const) for (const a of side) {
      const n = Math.min(hits,a.navy![kind]);
      a.navy![kind] -= n;
      sunk[kind] += n;
      hits -= n;
    }
    let drowned = 0;
    for (const a of side) {
      if (canAnchor(state,a.hex) || isNavalCapable(a,rules)) continue;
      const before = armyTroopCount(a);
      applyCasualties(a,100*(1-a.navy!.transports/transportsNeeded(a,rules)));
      while (armyTroopCount(a) && !isNavalCapable(a,rules)) {
        const stack = Object.values(a.troops).find(t => t.count > 0)!;
        stack.count--;
      }
      drowned += before - armyTroopCount(a);
      if (!armyTroopCount(a)) {
        for (const c of armyCharacters(state,a.id)) killCharacter(state,c,rules);
        delete state.armies[a.id];
      }
    }
    sunkBySide.push(sunk.warships, sunk.transports);
    drownedBySide.push(drowned);
    return sunk.warships + ' warships, ' + sunk.transports + ' transports, ' + drowned + ' troops lost';
  });
  sides.forEach((side,i) => {
    for (const id of new Set(side.map(a => a.nationId))) ctx.report(id,{category:'combat',hexes:[plan.hex],
      text:'Naval battle at ' + hexLabel(plan.hex) + '. Your side: ' + losses[i] + '. Enemy: ' + losses[1-i] + '.',data:{naval:true,losses, sunk:sunkBySide, drowned:drownedBySide, viewerSide:i,
        fleetNations:sides.map(group => group[0]!.nationId)}});
  });
}

export function landForBattle(state: GameState, army: Army): void {
  if (army.navy && canAnchor(state,army.hex)) shiftShips(state,army,army.navy.warships,army.navy.transports);
}

export function fightBattle(ctx: TurnContext, plan: BattlePlan, intents: Record<ArmyId, CombatIntent>, cache: VisibilityCache): BattleResult | null {
  const { state, rules, rng } = ctx;
  const hex = plan.hex;
  const terrain = state.hexes[hex]!.terrain;
  const sideOf = (n: NationId): 0 | 1 | undefined => (plan.sides[0].includes(n) ? 0 : plan.sides[1].includes(n) ? 1 : undefined);
  const armies = Object.values(state.armies)
    .filter((a) => a.hex === hex && armyTroopCount(a) > 0 && sideOf(a.nationId) !== undefined && !isNavalCapable(a,rules))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  if (!armies.some((a) => sideOf(a.nationId) === 0) || !armies.some((a) => sideOf(a.nationId) === 1)) return null;

  // combat spells cast this turn (best casting per side; morale loss is lasting, morale gain only for this combat)
  const bySide = [armies.filter((a) => sideOf(a.nationId) === 0), armies.filter((a) => sideOf(a.nationId) === 1)] as const;
  const fear = [bestBattleMorale(state, bySide[0], 'enemy'), bestBattleMorale(state, bySide[1], 'enemy')];
  const zeal = [bestBattleMorale(state, bySide[0], 'own'), bestBattleMorale(state, bySide[1], 'own')];
  const storms = [forcedEnemyTactic(state, bySide[0]), forcedEnemyTactic(state, bySide[1])];
  for (const a of armies) {
    const hit = fear[sideOf(a.nationId) === 0 ? 1 : 0]!;
    if (hit > 0) a.morale = Math.max(0, a.morale - hit);
  }
  const fighters = armies.map((a) => {
    const role: Role = hasAttack(intents[a.id]) ? 'attack' : 'defend';
    const side = sideOf(a.nationId)!;
    const tactic = storms[side === 0 ? 1 : 0] ?? intendedTactic(a, intents[a.id], terrain, rules);
    return makeFighter(state, a, side, role, tactic, zeal[side]!, rng, rules);
  });
  const rounds = fightRounds(state, fighters, terrain, rules);
  const winner = winnerOf(fighters, rules);
  const loser: 0 | 1 = winner === 0 ? 1 : 0;
  const fates = settle(ctx, fighters, winner);
  const strength: [number, number] = [rounds[0]?.strength[0] ?? 0, rounds[0]?.strength[1] ?? 0];
  const ratio = strength[loser] > 0 ? strength[winner] / strength[loser] : Infinity;
  const view: CombatView = {
    kind: 'battle', hex, terrain,
    sides: [
      { nations: plan.sides[0], armies: fighters.filter((f) => f.side === 0).map((f) => viewArmy(state, f)) },
      { nations: plan.sides[1], armies: fighters.filter((f) => f.side === 1).map((f) => viewArmy(state, f)) },
    ],
    rounds: rounds.map((r) => ({ strength: [Math.round(r.strength[0]), Math.round(r.strength[1])], constitution: [Math.round(r.constitution[0]), Math.round(r.constitution[1])] })),
    winner, fates,
  };

  // reports
  const participants = sortedIds(fighters.map((f) => f.army.nationId));
  for (const viewer of participants) for (const f of fighters) noteArmySize(state, viewer, f.army, rules);
  const fateLines = fates.map((v) => fateText(state, v)).filter((x): x is string => !!x);
  for (const viewer of participants) {
    const mySide = sideOf(viewer)!;
    const won = mySide === winner;
    const mine = fighters.filter((f) => f.side === mySide);
    const theirs = fighters.filter((f) => f.side !== mySide);
    const text =
      `Battle at ${hexLabel(hex)} (${terrain}): ${listNations(state, plan.sides[mySide])} against ${listNations(state, plan.sides[mySide === 0 ? 1 : 0])}. ` +
      `Our side: ${mine.map((f) => fighterLine(state, f, viewer, rules)).join('; ')}. ` +
      `Enemy: ${theirs.map((f) => fighterLine(state, f, viewer, rules)).join('; ')}. ` +
      `${won ? 'VICTORY' : 'DEFEAT'} after ${rounds.length} round${rounds.length === 1 ? '' : 's'}. ` +
      `${fighters.map((f) => fighterResult(state, f, viewer, rules)).join('; ')}.` +
      (fateLines.length ? ` ${fateLines.join('; ')}.` : '') +
      gainLine(fighters, viewer);
    const own = mine.filter((f) => f.army.nationId === viewer);
    ctx.report(viewer, {
      category: 'combat',
      text,
      hexes: [hex],
      ...(own[0] ? { armyId: own[0].army.id } : {}),
      combat: view,
      data: {
        battle: true,
        hex,
        won,
        side: mySide === 0 ? 'attacker' : 'defender',
        ownStrength: Math.round(own.reduce((s, f) => s + f.strength, 0)),
        ownLosses: own.reduce((s, f) => s + f.lost, 0),
        enemyLossesApprox: roughly(theirs.reduce((s, f) => s + f.lost, 0), rules),
        enemyStrengthApprox: roughly(Math.round(theirs.reduce((s, f) => s + f.strength, 0)), rules),
        destroyed: own.filter((f) => f.outcome !== 'held').map((f) => f.army.id),
        tactics: own.map((f) => f.tactic ?? ''),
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
    hex, sides: plan.sides, winner, strength, ratio,
    armies: fighters.map((f) => ({ armyId: f.army.id, nationId: f.army.nationId, side: f.side, lost: f.lost, lossPct: f.lossPct, outcome: f.outcome })),
    fates, view,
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
  view: CombatView;
}

/**
 * Rulebook G-3: the attackers first fight the owner's (and allied) armies in the hex; if any
 * attacking troops are left, the PC's defensive value is inflicted on them as damage, and the
 * assault succeeds if they still stand and their strength (before casualties) is at least that value.
 */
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

  const fearA = bestBattleMorale(state, attackers, 'enemy');
  const fearG = bestBattleMorale(state, garrison, 'enemy');
  for (const g of garrison) if (fearA > 0) g.morale = Math.max(0, g.morale - fearA);
  for (const a of attackers) if (fearG > 0) a.morale = Math.max(0, a.morale - fearG);
  const stormA = forcedEnemyTactic(state, attackers);
  const stormG = forcedEnemyTactic(state, garrison);
  const zealA = bestBattleMorale(state, attackers, 'own');
  const att = attackers.map((a) => makeFighter(state, a, 0, 'attack', stormG ?? intendedTactic(a, intents[a.id], terrain, rules), zealA, rng, rules));
  const gar = garrison.map((g) => makeFighter(state, g, 1, 'defend', stormA ?? intendedTactic(g, intents[g.id], terrain, rules), bestBattleMorale(state, garrison, 'own'), rng, rules));
  const fighters = [...att, ...gar];
  // 1) the garrison
  const rounds = gar.length ? fightRounds(state, fighters, terrain, rules) : [];
  const standing = att.filter((f) => armyTroopCount(f.army) > 0);
  // 2) the walls: strength before casualties against the defensive value, which is inflicted as damage
  const mainNation = standing.sort((a, b) => armyTroopCount(b.army) - armyTroopCount(a.army))[0]?.army.nationId ?? attackerNations[0]!;
  const defense = pcDefenseStrength(pc, rules) * relationMultiplier(state, owner ?? mainNation, owner ? mainNation : null, rules);
  let attack = 0;
  if (standing.length) {
    const strengths = standing.map((f) => armyStrength(state, f.army, { terrain, tactic: null, enemyTactic: null, enemyNation: owner, moraleBonus: f.moraleBonus }, rules).total * f.rand);
    attack = strengths.reduce((s, x) => s + x, 0);
    standing.forEach((f, i) => { if (!gar.length) f.strength = strengths[i]!; });
    const totalCon = standing.reduce((s, f) => s + armyConstitution(f.army, rules) + f.pool.left, 0);
    rounds.push({ strength: [attack, defense], constitution: [totalCon, defense] });
    for (const f of standing) {
      const share = totalCon > 0 ? (armyConstitution(f.army, rules) + f.pool.left) / totalCon : 1 / standing.length;
      f.lost += applyDamage(f.army, defense * share, f.pool, rules);
    }
  }
  const survivors = att.filter((f) => armyTroopCount(f.army) > 0);
  const success = survivors.length > 0 && attack >= defense * cb.pcCaptureRatio;
  const winner: 0 | 1 = success ? 0 : 1;
  // Rulebook G-3/255: who takes the place is settled before remnants under the minimum disband.
  const leader = survivors
    .map((f) => ({ id: f.army.id, nationId: f.army.nationId, troops: armyTroopCount(f.army), strength: f.strength }))
    .sort((a, b) => b.troops - a.troops || b.strength - a.strength || (a.id < b.id ? -1 : 1))[0];
  const fates = settle(ctx, fighters, winner, { failedAssault: !success });
  // Destroy Population Centre: an army that survives gains further morale, whether or not it succeeds.
  for (const f of att) if (f.outcome === 'held' && intents[f.army.id]?.pc?.mode === 'raze') {
    const gain = Math.min(100 - f.army.morale, cb.razeMoraleGain);
    f.army.morale += gain;
    if (f.spoils) f.spoils.morale += gain;
  }

  const fortBefore = pc.fortification;
  if (success && cb.pcFortDamage > 0 && pc.fortification !== 'none') {
    pc.fortification = FORTIFICATIONS[Math.max(0, FORTIFICATIONS.indexOf(pc.fortification) - cb.pcFortDamage)]!;
  }
  let falls: PcFall | null = null;
  const garrisonLeft = Object.values(state.armies).some((a) => a.hex === hex && owner !== null && mutualAllies(state, owner, a.nationId, rules) && !attackerNations.includes(a.nationId));
  // The garrison is beaten (or there was none): the PC suffers a siege this turn either way.
  if (!garrisonLeft && survivors.length > 0) pc.siegedTurn = ctx.turn;
  if (success && !garrisonLeft && leader) {
    // Rulebook 255: the PC passes to the nation whose army has the most troops at the end of the assault,
    // even when that army is then too small to stay together.
    falls = { pcId: pc.id, nationId: leader.nationId, armyId: leader.id, mode: intents[leader.id]?.pc?.mode ?? 'capture' };
  }
  if (falls) {
    const list = (ctx.scratch[SCRATCH_PC_FALLS] as PcFall[] | undefined) ?? [];
    list.push(falls);
    ctx.scratch[SCRATCH_PC_FALLS] = list;
  }
  const mode = falls?.mode ?? intents[attackers[0]!.id]?.pc?.mode ?? 'capture';
  const view: CombatView = {
    kind: 'assault', hex, terrain,
    sides: [
      { nations: attackerNations, armies: att.map((f) => viewArmy(state, f)) },
      { nations: owner ? sortedIds([owner, ...gar.map((f) => f.army.nationId)]) : [], armies: gar.map((f) => viewArmy(state, f)) },
    ],
    rounds: rounds.map((r) => ({ strength: [Math.round(r.strength[0]), Math.round(r.strength[1])], constitution: [Math.round(r.constitution[0]), Math.round(r.constitution[1])] })),
    winner, fates,
    pc: { id: pc.id, name: pc.name, size: pc.size, fortification: fortBefore, loyalty: pc.loyalty, ownerId: owner, defense: Math.round(defense), success, falls: falls !== null, mode },
  };

  const ownerName = nationName(state, owner);
  const participants = sortedIds([...fighters.map((f) => f.army.nationId), ...(owner ? [owner] : [])]);
  for (const viewer of participants) for (const f of fighters) noteArmySize(state, viewer, f.army, rules);
  const fateLines = fates.map((v) => fateText(state, v)).filter((x): x is string => !!x);
  for (const viewer of participants) {
    const attacking = attackerNations.includes(viewer);
    const mine = fighters.filter((f) => f.army.nationId === viewer);
    const text =
      `Assault on ${pc.name} (${ownerName}, ${pc.size}, ${fortBefore}) at ${hexLabel(hex)} by ${listNations(state, attackerNations)}. ` +
      `Attackers: ${att.map((f) => fighterLine(state, f, viewer, rules)).join('; ')}. ` +
      (gar.length ? `Garrison: ${gar.map((f) => fighterLine(state, f, viewer, rules)).join('; ')}. ` : 'No garrison. ') +
      `Defensive value ${Math.round(defense)} against strength ${Math.round(attack)}. ` +
      `${success ? 'The assault succeeded' : 'The assault was repulsed'}${fortBefore !== pc.fortification ? `; fortifications reduced to ${pc.fortification}` : ''}` +
      `${falls ? `; ${pc.name} falls to ${nationName(state, falls.nationId)}${falls.mode === 'raze' ? ' (to be destroyed)' : ''}` : ''}. ` +
      `${fighters.map((f) => fighterResult(state, f, viewer, rules)).join('; ')}.` +
      (fateLines.length ? ` ${fateLines.join('; ')}.` : '') +
      gainLine(fighters, viewer);
    ctx.report(viewer, {
      category: 'combat',
      text,
      hexes: [hex],
      pcId: pc.id,
      ...(mine[0] ? { armyId: mine[0].army.id } : {}),
      combat: view,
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
  return { pcId: pc.id, success, attack, defense, fortBefore, fortAfter: pc.fortification, falls, view };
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

/**
 * Apply a PC fall. Capture (rulebook 255): the PC drops one size (a camp stays a camp), changes
 * owner and its loyalty resets. Destroy (250, mode raze): the PC is reduced to ruins.
 * A fall is void when the PC already belongs to a nation the taker would not attack (an ally
 * took it first this turn).
 */
export function applyPcFall(state: GameState, fall: PcFall, rules: RulesConfig): PcFallResult | null {
  const pc = state.pcs[fall.pcId];
  if (!pc || pc.nationId === fall.nationId) return null;
  if (pc.nationId !== null && relationToward(state, fall.nationId, pc.nationId) > rules.combat.attackMaxRelation) return null;
  const prev = pc.nationId;
  const wasCapital = pc.capital;
  let destroyed = false;
  if (fall.mode === 'capture') {
    changePcOwner(state, pc, fall.nationId);
    pc.size = PC_SIZES[Math.max(0, PC_SIZES.indexOf(pc.size) - 1)]!;
    pc.loyalty = rules.combat.capturedLoyalty;
    pc.capital = false;
    pc.hidden = false;
  } else {
    destroyed = true;
    delete state.pcs[pc.id];
    const hex = state.hexes[pc.hex];
    if (hex) delete hex.pcId;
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
    const {size, fortification} = pc;
    const res = applyPcFall(state, fall, rules);
    if (!res) continue;
    const taker = nationName(state, fall.nationId);
    const what =
      res.mode === 'capture'
        ? `${name} at ${hexLabel(hex)} was captured by ${taker}${state.pcs[fall.pcId]!.size !== size ? ` (${size} -> ${state.pcs[fall.pcId]!.size})` : ''}`
        : `${name} at ${hexLabel(hex)} was destroyed by ${taker}; only ruins remain`;
    const base: ReportInput = { category: 'combat', text: '', hexes: [hex], data: { pcFall: true, size, fortification, mode: res.mode, destroyed: res.destroyed, taker: fall.nationId, previousOwner: res.previousOwner } };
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
    bestCombatArtifact(fx) / rules.magic.challengeDivisor +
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
  const va = duelValue(state, a, rules) * (1 + featBonus(state, rules, 'duel', a.id, b.id) / 100) * (rng.int(d.randomMinPercent, d.randomMaxPercent) / 100);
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
  if (loserKilled) creditKill(state, w.nationId, l);
  if (winnerKilled) creditKill(state, l.nationId, w);
  return { winnerId: w.id, loserId: l.id, values: { [a.id]: va, [b.id]: vb }, loserKilled, loserDamage, winnerDamage, winnerKilled };
}

/** Deliver a short summary of a duel to nations that can see the hex. */
export function reportDuelObservers(ctx: TurnContext, hex: HexId, exclude: NationId[], text: string): void {
  for (const viewer of observers(ctx, hex, exclude, {})) ctx.report(viewer, { category: 'combat', text, hexes: [hex], data: { duel: true, observed: true } });
}

/**
 * Odds (0-100) that `army` takes the PC in its hex this turn, as its nation sees things: enemy
 * armies it cannot see are left out (their size is unknown). The assault is replayed on copies
 * of the state with different dice.
 */
export function estimateAssaultChance(state: GameState, army: Army, mode: 'capture' | 'raze', tactic: Tactic | undefined,
  rules: RulesConfig, knownArmy: (a: Army) => boolean, runs = 24): number | null {
  const pc = pcAt(state, army.hex);
  if (!pc || pc.nationId === army.nationId) return null;
  let wins = 0;
  for (let i = 0; i < runs; i++) {
    const copy = structuredClone(state);
    for (const a of Object.values(copy.armies)) {
      if (a.hex === army.hex && a.nationId !== army.nationId && !knownArmy(state.armies[a.id]!)) delete copy.armies[a.id];
    }
    const rng = createRng(((state.rngState >>> 0) ^ Math.imul(i + 1, 2654435761)) >>> 0);
    const ctx = { state: copy, rules, rng, turn: copy.turn, phase: 'combat', scratch: {}, report: () => {} } as unknown as TurnContext;
    const intents: Record<ArmyId, CombatIntent> = {
      [army.id]: { armyId: army.id, nationId: army.nationId, attackAll: false, attackNations: [], pc: { pcId: pc.id, mode }, defend: false, ...(tactic ? { tactic } : {}) },
    };
    try {
      if (assaultPc(ctx, copy.pcs[pc.id]!, intents, {})?.success) wins++;
    } catch { /* count as a failed assault */ }
  }
  return Math.round((wins / runs) * 100);
}
