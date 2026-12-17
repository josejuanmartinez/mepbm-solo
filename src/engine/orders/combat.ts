/**
 * Combat orders (phase 7) and the combat / post-combat phase handlers.
 * The math and engagement logic live in ../combat.ts.
 *
 * Orders (given by an army's commander unless noted):
 *   set_tactic {tactic}                 (priority -10) standing tactic of the army (persists).
 *   defend {tactic?}                    defend stance: +defendBonusPercent when attacked.
 *   attack_army {nationId?, tactic?}    attack that nation's armies in the hex, or every hostile army.
 *   attack_pc {mode?, tactic?}          assault the PC in the hex (also fights its owner's armies there);
 *                                       mode "capture" (default) or "raze".
 *   challenge {characterId}             (any character, priority 10) duel an enemy character in the same hex.
 * Attack/defend orders only record intents (scratch combat.intents); the handler
 * "combat.resolve" (combat, after) fights all battles, then all PC assaults.
 * Phase 8: "combat.pcFalls" (before) applies captures/razing and capital loss,
 * "combat.artifacts" (after) drops the artifacts of dead characters in their hex.
 * Phase "ranks": "combat.heal" (before) heals free characters (resting/acting/at own PC, see healCharacters).
 *
 * Hex presence (enemy armies, the PC, the duel opponent) is checked only while the turn
 * resolves, since armies and characters usually move into position in phase 6.
 */
import { commandedArmy } from '../army';
import {
  assaultPc,
  dropDeadCharactersArtifacts,
  fightBattle,
  formBattles,
  hasAttack,
  primeVisibility,
  reportDuelObservers,
  resolveDuel,
  resolvePcFalls,
  SCRATCH_COMBAT_INTENTS,
  type CombatIntent,
  type VisibilityCache,
} from '../combat';
import { hexLabel } from '../hex';
import { areHostile, relationToward } from '../movement';
import { armyTroopCount, isCharacterFree, nationName, pcAt } from '../state';
import { TACTICS, type Army, type Order, type OrderParamSpec, type Tactic } from '../types';
import { SCRATCH_ACTORS, type EngineModule, type OrderDefinition, type OrderExecContext, type OrderValidationContext, type TurnContext } from './registry';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const tacticParam = (optional: boolean): OrderParamSpec => ({ name: 'tactic', type: 'enum', values: TACTICS, label: 'Tactic', ...(optional ? { optional: true } : {}) });
const PC_MODES = ['capture', 'raze'] as const;

function intentsOf(ctx: TurnContext): Record<string, CombatIntent> {
  const m = (ctx.scratch[SCRATCH_COMBAT_INTENTS] as Record<string, CombatIntent> | undefined) ?? {};
  ctx.scratch[SCRATCH_COMBAT_INTENTS] = m;
  return m;
}

function intentFor(ctx: TurnContext, army: Army): CombatIntent {
  const m = intentsOf(ctx);
  return (m[army.id] ??= { armyId: army.id, nationId: army.nationId, attackAll: false, attackNations: [], defend: false });
}

function setTacticParam(intent: CombatIntent, order: Order): void {
  const t = str(order.params.tactic);
  if (t) intent.tactic = t as Tactic;
}

function needCommander(ctx: OrderValidationContext): { army?: Army; errors: string[] } {
  const army = commandedArmy(ctx.state, ctx.character);
  if (!army) return { errors: [`${ctx.character.name} does not command an army`] };
  if (armyTroopCount(army) <= 0) return { army, errors: [`${army.name} has no troops`] };
  return { army, errors: [] };
}

const setTactic: OrderDefinition = {
  code: 'set_tactic',
  phase: 'combat',
  priority: -10,
  name: 'Set Tactics',
  description: 'Set the standing battle tactic of the commanded army (charge, standard, hold, ambush, surround, hit_and_run). It applies from this turn on.',
  params: [tacticParam(false)],
  validate(ctx) {
    return needCommander(ctx).errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    army.tactic = str(order.params.tactic) as Tactic;
    return { success: true, text: `${army.name} will fight with tactic "${army.tactic}".`, armyId: army.id };
  },
};

const defend: OrderDefinition = {
  code: 'defend',
  phase: 'combat',
  name: 'Defend',
  description: 'The commanded army takes a defensive stance this turn (defence bonus if attacked; protects a friendly PC in the hex).',
  params: [tacticParam(true)],
  validate(ctx) {
    return needCommander(ctx).errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const i = intentFor(ctx, army);
    i.defend = true;
    setTacticParam(i, order);
    return { success: true, text: `${army.name} stands on the defensive at ${hexLabel(army.hex)}.`, armyId: army.id, hexes: [army.hex] };
  },
};

function attackArmyTargets(ctx: OrderExecContext | OrderValidationContext, army: Army, target: string): Army[] {
  const { state, rules } = ctx;
  return Object.values(state.armies).filter(
    (a) =>
      a.hex === army.hex &&
      a.nationId !== army.nationId &&
      armyTroopCount(a) > 0 &&
      (target ? a.nationId === target : areHostile(state, army.nationId, a.nationId, rules)),
  );
}

const attackArmy: OrderDefinition = {
  code: 'attack_army',
  phase: 'combat',
  experience: 'command',
  name: 'Attack Army',
  description: "The commanded army attacks the armies of a nation in its hex, or every hostile army there if no nation is given. Allies in the hex join the battle.",
  params: [{ name: 'nationId', type: 'nationId', owner: 'other', optional: true, label: 'Nation' }, tacticParam(true)],
  validate(ctx, order) {
    const { army, errors } = needCommander(ctx);
    if (!army) return errors;
    const target = str(order.params.nationId);
    if (target && relationToward(ctx.state, ctx.nationId, target) > ctx.rules.combat.attackMaxRelation) {
      errors.push(`relations with ${nationName(ctx.state, target)} are too friendly to attack (set relations to ${ctx.rules.combat.attackMaxRelation} or lower)`);
    }
    if (ctx.turn && errors.length === 0 && attackArmyTargets(ctx, army, target).length === 0) {
      errors.push(`no ${target ? `army of ${nationName(ctx.state, target)}` : 'hostile army'} at ${hexLabel(army.hex)}`);
    }
    return errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const target = str(order.params.nationId);
    const i = intentFor(ctx, army);
    if (target) {
      if (!i.attackNations.includes(target)) i.attackNations.push(target);
    } else i.attackAll = true;
    setTacticParam(i, order);
    const n = attackArmyTargets(ctx, army, target).length;
    return {
      success: true,
      text: `${army.name} attacks ${target ? `the armies of ${nationName(ctx.state, target)}` : 'all hostile armies'} at ${hexLabel(army.hex)} (${n} enemy arm${n === 1 ? 'y' : 'ies'}; see the battle report).`,
      armyId: army.id,
      hexes: [army.hex],
    };
  },
};

const attackPc: OrderDefinition = {
  code: 'attack_pc',
  phase: 'combat',
  experience: 'command',
  name: 'Attack Population Center',
  description:
    "The commanded army assaults the population center in its hex (fighting the owner's armies there first). A strong enough assault with no garrison left takes the PC (mode capture) or sacks it (mode raze: size -1, a camp is destroyed).",
  params: [{ name: 'mode', type: 'enum', values: PC_MODES, optional: true, label: 'Mode' }, tacticParam(true)],
  validate(ctx) {
    const { army, errors } = needCommander(ctx);
    if (!army || !ctx.turn) return errors;
    const pc = pcAt(ctx.state, army.hex);
    if (!pc) return [...errors, `there is no population center at ${hexLabel(army.hex)}`];
    if (pc.nationId === ctx.nationId) return [...errors, `${pc.name} is our own`];
    if (pc.nationId !== null && relationToward(ctx.state, ctx.nationId, pc.nationId) > ctx.rules.combat.attackMaxRelation) {
      errors.push(`relations with ${nationName(ctx.state, pc.nationId)} are too friendly to attack`);
    }
    return errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const pc = pcAt(ctx.state, army.hex)!;
    const i = intentFor(ctx, army);
    i.pc = { pcId: pc.id, mode: (str(order.params.mode) || 'capture') as 'capture' | 'raze' };
    setTacticParam(i, order);
    return { success: true, text: `${army.name} prepares to assault ${pc.name} at ${hexLabel(pc.hex)} (see the assault report).`, armyId: army.id, pcId: pc.id, hexes: [pc.hex] };
  },
};

const challenge: OrderDefinition = {
  code: 'challenge',
  phase: 'combat',
  priority: 10,
  name: 'Challenge',
  description: 'The character challenges an enemy character in the same hex to single combat. Duel value: challenge, challenge/combat artifact bonuses, command and agent rank, scaled by health. The loser is wounded or killed.',
  params: [{ name: 'characterId', type: 'characterId', owner: 'other', label: 'Opponent' }],
  validate(ctx, order) {
    const t = ctx.state.characters[str(order.params.characterId)];
    if (!t) return [];
    const errors: string[] = [];
    if (t.status !== 'active') errors.push(`${t.name} cannot be challenged`);
    if (relationToward(ctx.state, ctx.nationId, t.nationId) > ctx.rules.combat.attackMaxRelation) errors.push(`relations with ${nationName(ctx.state, t.nationId)} are too friendly`);
    if (ctx.turn && t.hex !== ctx.character.hex) errors.push(`${t.name} is not at ${hexLabel(ctx.character.hex)}`);
    return errors;
  },
  execute(ctx, order) {
    const a = ctx.character;
    const b = ctx.state.characters[str(order.params.characterId)]!;
    const hex = a.hex;
    const r = resolveDuel(ctx.state, a, b, ctx.rng, ctx.rules);
    const winner = ctx.state.characters[r.winnerId]!;
    const loser = ctx.state.characters[r.loserId]!;
    const fate = (killed: boolean, dmg: number): string => (killed ? 'is slain' : dmg > 0 ? `is wounded (-${dmg} health)` : 'is unhurt');
    const text =
      `Duel at ${hexLabel(hex)}: ${a.name} (${nationName(ctx.state, a.nationId)}) against ${b.name} (${nationName(ctx.state, b.nationId)}). ` +
      `${winner.name} wins; ${loser.name} ${fate(r.loserKilled, r.loserDamage)}` +
      `${r.winnerDamage > 0 || r.winnerKilled ? `; ${winner.name} ${fate(r.winnerKilled, r.winnerDamage)}` : ''}.`;
    ctx.report(b.nationId, { category: 'combat', text, hexes: [hex], characterId: b.id, data: { duel: true, won: r.winnerId === b.id, killed: r.winnerId === b.id ? r.winnerKilled : r.loserKilled } });
    reportDuelObservers(ctx, hex, [a.nationId, b.nationId], `${a.name} (${nationName(ctx.state, a.nationId)}) fought a duel with ${b.name} (${nationName(ctx.state, b.nationId)}) at ${hexLabel(hex)}; ${winner.name} won.`);
    return {
      success: r.winnerId === a.id,
      text,
      hexes: [hex],
      data: { duel: true, won: r.winnerId === a.id, opponentKilled: r.winnerId === a.id && r.loserKilled, ownValue: Math.round(r.values[a.id] ?? 0), opponentValue: Math.round(r.values[b.id] ?? 0) },
    };
  },
};

/** Phase 7 after-handler: every battle, then every PC assault. */
export function resolveCombat(ctx: TurnContext): void {
  const { state, rules } = ctx;
  const intents = (ctx.scratch[SCRATCH_COMBAT_INTENTS] as Record<string, CombatIntent> | undefined) ?? {};
  const attackers = Object.values(intents).filter((i) => hasAttack(i) && state.armies[i.armyId]);
  if (attackers.length === 0) return;
  const cache: VisibilityCache = {};
  primeVisibility(ctx, cache);
  const hexes = [...new Set(attackers.map((i) => state.armies[i.armyId]!.hex))].sort();
  for (const hex of hexes) {
    for (const plan of formBattles(state, hex, intents, rules)) fightBattle(ctx, plan, intents, cache);
  }
  const pcIds = [...new Set(attackers.filter((i) => i.pc).map((i) => i.pc!.pcId))].sort();
  for (const id of pcIds) {
    const pc = state.pcs[id];
    if (pc) assaultPc(ctx, pc, intents, cache);
  }
}

/**
 * Ranks phase: free characters heal (max 100). Resting (no orders this turn,
 * per scratch SCRATCH_ACTORS from turn.ts) gives characters.healPerTurn, acting
 * healPerTurnActive; at a PC of their own nation they get healAtOwnPcBonus more.
 * Captives and the dead do not heal.
 */
export function healCharacters(ctx: TurnContext): void {
  const ch = ctx.rules.characters;
  const actors = (ctx.scratch?.[SCRATCH_ACTORS] as Record<string, number> | undefined) ?? {};
  for (const c of Object.values(ctx.state.characters)) {
    if (!isCharacterFree(c) || c.health >= 100) continue;
    const pc = pcAt(ctx.state, c.hex);
    const amount = ((actors[c.id] ?? 0) > 0 ? ch.healPerTurnActive : ch.healPerTurn) + (pc && pc.nationId === c.nationId ? ch.healAtOwnPcBonus : 0);
    c.health = Math.min(100, c.health + amount);
  }
}

export const combatModule: EngineModule = {
  id: 'combat',
  orders: [setTactic, defend, attackArmy, attackPc, challenge],
  phaseHandlers: [
    { id: 'combat.resolve', phase: 'combat', stage: 'after', priority: 0, run: resolveCombat },
    { id: 'combat.pcFalls', phase: 'postCombat', stage: 'before', priority: 0, run: resolvePcFalls },
    { id: 'combat.artifacts', phase: 'postCombat', stage: 'after', priority: 100, run: dropDeadCharactersArtifacts },
    { id: 'combat.heal', phase: 'ranks', stage: 'before', priority: 0, run: healCharacters },
  ],
};
