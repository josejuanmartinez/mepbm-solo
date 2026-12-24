/**
 * Combat orders (phase 7) and the combat / post-combat phase handlers.
 * The math and engagement logic live in ../combat.ts.
 *
 * Orders (given by an army's commander unless noted):
 *   set_tactic {tactic}                 (priority -10) standing tactic of the army (persists).
 *   defend {tactic?}                    defend stance: +defendBonusPercent when attacked.
 *   attack_army {nationId?, tactic?}    attack that nation's armies in the hex, or every hostile army.
 *   attack_pc {tactic?}                 255 Capture PC: assault the PC in the hex (also fights its owner's
 *                                       armies there); on success it drops one size and passes to the nation
 *                                       with the most troops among the attackers.
 *   destroy_pc {tactic?}                250 Destroy PC: the same assault; on success the PC is reduced to ruins.
 *   (attack_pc {mode: 'raze'} is kept as an alias of destroy_pc for old saves.)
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
import { armyCharacters, commandedArmy } from '../army';
import { effectiveRank } from '../effects';
import { RULES } from '../rules';
import { isWater, RANK_KINDS, type Character, type GameState, type PopulationCenter, type RulesConfig } from '../types';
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
  SCRATCH_PC_FALLS,
  type CombatIntent,
  type PcFall,
  type VisibilityCache,
  mutualAllies,
  attackPairs,
} from '../combat';
import { hexLabel } from '../hex';
import { areHostile, relationToward } from '../movement';
import { fightNavalBattle, landForBattle } from '../combat';
import { isNavalCapable } from '../army';
import { armyTroopCount, isCharacterFree, nationName, pcAt } from '../state';
import { TACTICS, type Army, type CombatView, type CombatViewFate, type Order, type OrderParamSpec, type Tactic } from '../types';
import { nationSide } from '../odds';
import { SCRATCH_ORDERS, type EngineModule, type OrderDefinition, type OrderExecContext, type OrderValidationContext, type TurnContext } from './registry';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const tacticParam = (optional: boolean): OrderParamSpec => ({ name: 'tactic', type: 'enum', values: TACTICS, label: 'Tactic', ...(optional ? { optional: true } : {}) });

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

const defend: OrderDefinition = {
  code: 'defend',
  phase: 'combat',
  name: 'Defend',
  description: 'Automatic. The army takes a defensive stance this turn. It gets a defence bonus if attacked. It protects a friendly population centre in the hex. The tactic chosen is the one it fights with when attacked.',
  params: [tacticParam(true)],
  validate(ctx) {
    return needCommander(ctx).errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const i = intentFor(ctx, army);
    i.defend = true;
    setTacticParam(i, order);
    return { success: true, text: `${army.name} stands on the defensive at ${hexLabel(army.hex)}${i.tactic ? ` (${i.tactic.replace(/_/g, ' ')} tactic)` : ''}.`, armyId: army.id, hexes: [army.hex] };
  },
};

const SIDES = ['ne', 'e', 'se', 'sw', 'w', 'nw'] as const;

/**
 * Stand and Defend (rulebook 840). The army guards a hex side and its two neighbours: enemy armies
 * leaving this hex through them (whether they started here or are passing through) are always
 * stopped. The rulebook's only chance case is evasive movement, which this engine does not have.
 * An army rules.movement.overrunRatio times larger destroys the standing army in passing.
 * Resolved in orders/movement.ts.
 */
const standAndDefend: OrderDefinition = {
  code: 'stand_and_defend',
  phase: 'combat',
  name: 'Stand and Defend',
  description: 'Automatic. The army stays put and guards a hex side and its two neighbours. Enemy armies trying to leave this hex through those sides are stopped, whether they started here or are passing through. Beware: a much larger army overruns yours and destroys it in passing.',
  params: [{ name: 'side', type: 'enum', values: [...SIDES], label: 'Guarded side' }],
  validate(ctx) {
    const { army, errors } = needCommander(ctx);
    if (army && isWater(ctx.state.hexes[army.hex]?.terrain)) errors.push('a navy cannot stand and defend');
    return errors;
  },
  execute(ctx, order) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const d = Math.max(0, SIDES.indexOf(str(order.params.side) as (typeof SIDES)[number]));
    const i = intentFor(ctx, army);
    i.defend = true;
    i.stand = { sides: [(d + 5) % 6, d, (d + 1) % 6] };
    if (army.food <= 0) army.morale = Math.max(0, army.morale - ctx.rng.int(1, 3));
    return { success: true, text: `${army.name} stands and defends the ${SIDES[(d + 5) % 6]}, ${SIDES[d]} and ${SIDES[(d + 1) % 6]} sides of ${hexLabel(army.hex)} against enemies leaving through them.`, armyId: army.id, hexes: [army.hex] };
  },
};

/** Uncommitted neutral (no side chosen yet). */
const unaligned = (state: GameState, id: string | null): boolean => !!id && state.nations[id]?.alliance === 'neutral' && !state.nations[id]?.committedAlliance;

/** Neutrals never strike a Free People or Dark Servant nation first; other neutrals are fair game. */
export function neutralFirstStrike(state: GameState, attacker: string, target: string | null): string | null {
  if (!target || !unaligned(state, attacker) || nationSide(state, target) === null) return null;
  if (state.nations[attacker]?.provokedBy?.includes(target)) return null;
  return `as a neutral we do not strike ${nationName(state, target)} first; only if they attack us`;
}

/**
 * Record an attack. A Free People or Dark Servant nation that attacks an uncommitted neutral
 * drives it to the opposite side at once.
 */
function recordAggression(ctx: OrderExecContext, target: string | null): void {
  if (!target || target === ctx.nationId) return;
  const t = ctx.state.nations[target];
  if (!t) return;
  const by = (t.provokedBy ??= []);
  if (!by.includes(ctx.nationId)) by.push(ctx.nationId);
  const side = nationSide(ctx.state, ctx.nationId);
  if (side && unaligned(ctx.state, target)) {
    const other = side === 'free' ? 'dark' : 'free';
    t.committedAlliance = other;
    const text = `${t.name}, attacked by ${nationName(ctx.state, ctx.nationId)}, abandons neutrality and joins the ${other === 'free' ? 'Free Peoples' : 'Dark Servants'}.`;
    for (const id of [target, ctx.nationId]) ctx.report(id, { category: 'diplomacy', text, data: { committed: other, nationId: target } });
  }
}

/** Armies the given army could attack in its hex (one nation's, or every hostile one when `target` is ''). */
export function attackArmyTargets(ctx: Pick<OrderValidationContext, 'state' | 'rules'>, army: Army, target: string): Army[] {
  const { state, rules } = ctx;
  return Object.values(state.armies).filter(
    (a) =>
      a.hex === army.hex &&
      a.nationId !== army.nationId &&
      (isNavalCapable(army,rules) || !isNavalCapable(a,rules)) &&
      !neutralFirstStrike(state, army.nationId, a.nationId) &&
      armyTroopCount(a) > 0 &&
      (target ? a.nationId === target : areHostile(state, army.nationId, a.nationId, rules)),
  );
}

const attackArmy: OrderDefinition = {
  code: 'attack_army',
  phase: 'combat',
  name: 'Attack Army',
  description: 'Automatic. The army attacks a nation\'s armies in its hex, or every hostile army there if no nation is given. Allies in the hex join the battle.',
  params: [{ name: 'nationId', type: 'nationId', owner: 'other', optional: true, label: 'Nation' }, tacticParam(true)],
  validate(ctx, order) {
    const { army, errors } = needCommander(ctx);
    if (!army) return errors;
    const target = str(order.params.nationId);
    const first = neutralFirstStrike(ctx.state, ctx.nationId, target || null);
    if (first) errors.push(first);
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
    const foes = attackArmyTargets(ctx, army, target);
    for (const id of new Set(foes.map((a) => a.nationId))) recordAggression(ctx, id);
    const n = foes.length;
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
  name: 'Capture Population Center',
  description:
    'Automatic. The army assaults the population centre in its hex, fighting the owner\'s armies there first. A strong enough assault that leaves no garrison captures it. The PC drops one size and passes to the attacking nation with the most troops there.',
  // One PC per hex, so no target to pick; razing is Destroy Population Center (250).
  params: [tacticParam(true)],
  validate(ctx) {
    return validatePcAssault(ctx);
  },
  execute(ctx, order) {
    return executePcAssault(ctx, order, (str(order.params.mode) || 'capture') as 'capture' | 'raze');
  },
};

const destroyPc: OrderDefinition = {
  code: 'destroy_pc',
  phase: 'combat',
  name: 'Destroy Population Center',
  description:
    'Automatic. The army assaults the population centre in its hex, fighting the owner\'s armies there first. A strong enough assault that leaves no garrison reduces it to ruins. The PC is gone for everyone.',
  params: [tacticParam(true)],
  validate(ctx) {
    return validatePcAssault(ctx);
  },
  execute(ctx, order) {
    return executePcAssault(ctx, order, 'raze');
  },
};

function validatePcAssault(ctx: OrderValidationContext): string[] {
  {
    // Checked at planning time too: combat comes before movement, so the army fights where it stands now.
    const { army, errors } = needCommander(ctx);
    if (!army) return errors;
    const pc = pcAt(ctx.state, army.hex);
    if (!pc || (pc.hidden && pc.nationId !== ctx.nationId)) return [...errors, `there is no population center at ${hexLabel(army.hex)}`];
    if (pc.nationId === ctx.nationId) return [...errors, `${pc.name} is our own`];
    const ally = allyPcError(ctx, pc);
    if (ally) return [...errors, ally];
    const first = neutralFirstStrike(ctx.state, ctx.nationId, pc.nationId);
    if (first) return [...errors, first];
    if (pc.nationId !== null && relationToward(ctx.state, ctx.nationId, pc.nationId) > ctx.rules.combat.attackMaxRelation) {
      errors.push(`relations with ${nationName(ctx.state, pc.nationId)} are too friendly to attack`);
    }
    return errors;
  }
}

function executePcAssault(ctx: OrderExecContext, order: Order, mode: 'capture' | 'raze') {
  const army = commandedArmy(ctx.state, ctx.character)!;
  const pc = pcAt(ctx.state, army.hex)!;
  const i = intentFor(ctx, army);
  recordAggression(ctx, pc.nationId);
  i.pc = { pcId: pc.id, mode };
  setTacticParam(i, order);
  const aim = mode === 'raze' ? 'destroy' : 'capture';
  return { success: true, text: `${army.name} prepares to ${aim} ${pc.name} at ${hexLabel(pc.hex)} (see the assault report).`, armyId: army.id, pcId: pc.id, hexes: [pc.hex] };
}

/** Characters that already fought a duel this turn: one each (rulebook G-1). */
const SCRATCH_DUELLED = 'combat.duelled';

const refuseChallenges: OrderDefinition = {
  code: 'refuse_challenges',
  phase: 'combat',
  priority: 9,
  name: 'Refuse All Personal Challenges',
  description: `Automatic. Turn down every challenge to a duel this turn. Without this order a character fights whoever challenges them, to the death. If an army commander turns one down, the army loses ${RULES.combat.challenge.moraleMin}-${RULES.combat.challenge.moraleMax} morale. Ignored if the character also issues a challenge.`,
  params: [],
  execute(ctx) {
    const issues = submittedOrders(ctx, ctx.character.id).includes('challenge');
    return issues
      ? { success: false, text: 'a challenger cannot also refuse challenges.' }
      : { success: true, text: 'will accept no challenge this turn.' };
  },
};

function submittedOrders(ctx: TurnContext, id: string): string[] {
  return (ctx.scratch[SCRATCH_ORDERS] as Record<string, string[]> | undefined)?.[id] ?? [];
}

/** Morale of the armies two duellists command: `down` loses heart, `up` gains it. Returns the report text. */
function duelMorale(ctx: OrderExecContext, up: Character, upArmy: Army | null | undefined, downArmy: Army | null | undefined): string {
  const d = ctx.rules.combat.challenge;
  let text = '';
  if (downArmy && ctx.state.armies[downArmy.id]) {
    const n = Math.min(downArmy.morale, ctx.rng.int(d.moraleMin, d.moraleMax));
    downArmy.morale -= n;
    text += ` ${downArmy.name} loses ${n} morale.`;
  }
  if (upArmy && up.status !== 'dead') {
    const n = Math.min(100 - upArmy.morale, ctx.rng.int(d.moraleMin, d.moraleMax));
    upArmy.morale += n;
    text += ` ${upArmy.name} gains ${n} morale.`;
  }
  return text;
}

const challenge: OrderDefinition = {
  code: 'challenge',
  phase: 'combat',
  priority: 10,
  name: 'Challenge',
  description: `Automatic. Challenge an enemy character in the same hex to a duel to the death. The loser dies; the winner gains ${RULES.combat.challenge.rankGainMin}-${RULES.combat.challenge.rankGainMax} rank points. Only a character with an army may challenge an army commander. Each character fights one duel a turn, and the target may have refused all challenges. When an army commander loses, their army loses morale, or routs if nobody can take command.`,
  precedence: (c) => Math.max(...RANK_KINDS.map((k) => c.ranks[k])),
  params: [{ name: 'characterId', type: 'characterId', owner: 'other', label: 'Opponent' }],
  validate(ctx, order) {
    const t = ctx.state.characters[str(order.params.characterId)];
    if (!t) return [];
    const errors: string[] = [];
    if (t.status !== 'active') errors.push(`${t.name} cannot be challenged`);
    if (relationToward(ctx.state, ctx.nationId, t.nationId) > ctx.rules.combat.attackMaxRelation) errors.push(`relations with ${nationName(ctx.state, t.nationId)} are too friendly`);
    if (commandedArmy(ctx.state, t) && !ctx.character.armyId) errors.push(`${t.name} commands an army: only a character with an army may challenge them`);
    if (ctx.turn && t.hex !== ctx.character.hex) errors.push(`${t.name} is not at ${hexLabel(ctx.character.hex)}`);
    return errors;
  },
  execute(ctx, order) {
    const a = ctx.character;
    const b = ctx.state.characters[str(order.params.characterId)]!;
    const hex = a.hex;
    const duelled = (ctx.scratch[SCRATCH_DUELLED] ??= {}) as Record<string, true>;
    const spent = [a, b].find((c) => duelled[c.id]);
    if (spent) return { success: false, text: `${spent.name} already fought a duel this turn.`, hexes: [hex] };
    const armyA = commandedArmy(ctx.state, a), armyB = commandedArmy(ctx.state, b);
    const theirs = submittedOrders(ctx, b.id);
    if (theirs.includes('refuse_challenges') && !theirs.includes('challenge')) {
      const mood = armyB ? duelMorale(ctx, a, armyA, armyB) : '';
      ctx.report(b.nationId, { category: 'combat', text: `${b.name} refused the challenge of ${a.name} (${nationName(ctx.state, a.nationId)}) at ${hexLabel(hex)}.${mood}`, hexes: [hex], characterId: b.id, data: { challengeRefused: true } });
      return { success: false, text: `${b.name} refused the challenge.${mood}`, hexes: [hex] };
    }
    duelled[a.id] = duelled[b.id] = true;
    const healthBefore: [number, number] = [a.health, b.health];
    const artsBefore = [a, b].map((c) => c.artifacts.map((id) => ctx.state.artifacts[id]?.name ?? id));
    const r = resolveDuel(ctx.state, a, b, ctx.rng, ctx.rules);
    const winner = ctx.state.characters[r.winnerId]!;
    const duelFate = (c: typeof a, i: 0 | 1): CombatViewFate => {
      const killed = c.id === r.winnerId ? r.winnerKilled : r.loserKilled;
      const dmg = c.id === r.winnerId ? r.winnerDamage : r.loserDamage;
      const v: CombatViewFate = { characterId: c.id, name: c.name, nationId: c.nationId, side: i, kind: killed ? 'killed' : dmg > 0 ? 'wounded' : 'unhurt', health: c.health };
      if (dmg > 0 && !killed) v.damage = dmg;
      if (killed && artsBefore[i]!.length) { v.artifacts = artsBefore[i]!; v.artifactsTo = 'hex'; }
      return v;
    };
    const view: CombatView = {
      kind: 'challenge', hex, terrain: ctx.state.hexes[hex]!.terrain,
      sides: [{ nations: [a.nationId], armies: [] }, { nations: [b.nationId], armies: [] }],
      rounds: [], winner: r.winnerId === a.id ? 0 : 1,
      fates: [duelFate(a, 0), duelFate(b, 1)],
      duel: { values: [Math.round(r.values[a.id] ?? 0), Math.round(r.values[b.id] ?? 0)], health: [[healthBefore[0], a.health], [healthBefore[1], b.health]] },
    };
    const loser = ctx.state.characters[r.loserId]!;
    const fate = (killed: boolean, dmg: number): string => (killed ? 'is slain' : dmg > 0 ? `is wounded (-${dmg} health)` : 'is unhurt');
    let after = '';
    if (!r.winnerKilled) {
      const d = ctx.rules.combat.challenge;
      // The skill that carried the duel: the highest rank.
      const k = [...RANK_KINDS].sort((x, y) => winner.ranks[y] - winner.ranks[x])[0]!;
      const gain = Math.min(ctx.rules.characters.maxRank - winner.ranks[k], ctx.rng.int(d.rankGainMin, d.rankGainMax));
      winner.ranks[k] += gain;
      if (gain > 0) after += ` ${winner.name} gains ${gain} ${k} ranks.`;
    }
    const [upArmy, downArmy] = winner.id === a.id ? [armyA, armyB] : [armyB, armyA];
    if (downArmy && loser.status === 'dead' && downArmy.commanderId === loser.id) {
      for (const c of armyCharacters(ctx.state, downArmy.id)) delete c.armyId;
      delete ctx.state.armies[downArmy.id];
      after += ` ${downArmy.name} has nobody left to lead it and routs.`;
    }
    after += duelMorale(ctx, winner, upArmy, downArmy);
    const text =
      `Duel at ${hexLabel(hex)}: ${a.name} (${nationName(ctx.state, a.nationId)}) against ${b.name} (${nationName(ctx.state, b.nationId)}). ` +
      `${winner.name} wins; ${loser.name} ${fate(r.loserKilled, r.loserDamage)}` +
      `${r.winnerDamage > 0 || r.winnerKilled ? `; ${winner.name} ${fate(r.winnerKilled, r.winnerDamage)}` : ''}.${after}`;
    // Duel card data from one side's point of view (turn results widget).
    const side = (me: typeof a, foe: typeof a) => {
      const meWon = r.winnerId === me.id;
      return {
        duel: true,
        won: meWon,
        selfId: me.id,
        selfName: me.name,
        foeId: foe.id,
        foeName: foe.name,
        foeNation: foe.nationId,
        ownValue: Math.round(r.values[me.id] ?? 0),
        opponentValue: Math.round(r.values[foe.id] ?? 0),
        ownDamage: meWon ? r.winnerDamage : r.loserDamage,
        opponentDamage: meWon ? r.loserDamage : r.winnerDamage,
        selfKilled: meWon ? r.winnerKilled : r.loserKilled,
        opponentKilled: meWon ? r.loserKilled : r.winnerKilled,
        challenger: me.id === a.id,
      };
    };
    ctx.report(b.nationId, { category: 'combat', text, hexes: [hex], characterId: b.id, combat: view, data: { ...side(b, a), killed: r.winnerId === b.id ? r.winnerKilled : r.loserKilled } });
    reportDuelObservers(ctx, hex, [a.nationId, b.nationId], `${a.name} (${nationName(ctx.state, a.nationId)}) fought a duel with ${b.name} (${nationName(ctx.state, b.nationId)}) at ${hexLabel(hex)}; ${winner.name} won.`);
    return {
      success: r.winnerId === a.id,
      text,
      hexes: [hex],
      combat: view,
      data: side(a, b),
    };
  },
};

// ---------------------------------------------------------------------------
// Threaten (498) and Siege (260)
// ---------------------------------------------------------------------------

/** Troops of the nation's armies in the hex (other armies of the same nation help). */
function ownTroopsIn(state: GameState, nationId: string, hex: string): number {
  return Object.values(state.armies).filter((a) => a.nationId === nationId && a.hex === hex).reduce((n, a) => n + armyTroopCount(a), 0);
}

/** Visible enemy PC in the commander's hex (our relation toward its owner is disliked or hated). */
/** A PC of our own alliance (both committed to the same side) is never a target. */
function allyPcError(ctx: OrderValidationContext, pc: PopulationCenter): string | null {
  if (!pc.nationId || pc.nationId === ctx.nationId) return null;
  const mine = nationSide(ctx.state, ctx.nationId);
  return mine && nationSide(ctx.state, pc.nationId) === mine ? `${pc.name} belongs to our ally ${nationName(ctx.state, pc.nationId)}` : null;
}

function enemyPcHere(ctx: OrderValidationContext, army: Army): { pc?: PopulationCenter; errors: string[] } {
  const pc = pcAt(ctx.state, army.hex);
  if (!pc || (pc.hidden && pc.nationId !== ctx.nationId)) return { errors: [`there is no population centre at ${hexLabel(army.hex)}`] };
  if (pc.nationId === ctx.nationId) return { pc, errors: [`${pc.name} is our own`] };
  if (pc.nationId === null) return { pc, errors: [`${pc.name} belongs to no nation`] };
  const ally = allyPcError(ctx, pc);
  if (ally) return { pc, errors: [ally] };
  const first = neutralFirstStrike(ctx.state, ctx.nationId, pc.nationId);
  if (first) return { pc, errors: [first] };
  if (relationToward(ctx.state, ctx.nationId, pc.nationId) > -1) return { pc, errors: [`${nationName(ctx.state, pc.nationId)} is not disliked or hated by us`] };
  return { pc, errors: [] };
}

/** Rank gain for a character (capped at characters.maxRank). */
function gainRank(ctx: OrderExecContext, c: Character, kind: 'command', range: [number, number]): number {
  const gain = ctx.rng.int(range[0], range[1]);
  c.ranks[kind] = Math.min(ctx.rules.characters.maxRank, c.ranks[kind] + gain);
  return gain;
}

/** Threaten chance (498): command, army size against the PC's threaten force, loyalty, fortification. */
export function threatenChance(state: GameState, army: Army, pc: PopulationCenter, commander: Character, rules: RulesConfig): number {
  const t = rules.threaten;
  const troops = ownTroopsIn(state, army.nationId, army.hex);
  const raw = t.base + effectiveRank(state, commander, 'command') * t.rankFactor + t.troopFactor * (troops / t.force[pc.size] - 1) -
    pc.loyalty * t.loyaltyFactor - t.fortification[pc.fortification];
  return Math.round(Math.max(t.minChance, Math.min(t.maxChance, raw)));
}

/** Siege chance (260): command, army size, fortification and defending armies of the owner. */
export function siegeChance(state: GameState, army: Army, pc: PopulationCenter, commander: Character, rules: RulesConfig): number {
  const g = rules.siege;
  const troops = Math.max(1, ownTroopsIn(state, army.nationId, army.hex));
  const defenders = pc.nationId ? ownTroopsIn(state, pc.nationId, pc.hex) : 0;
  const raw = g.base + effectiveRank(state, commander, 'command') * g.rankFactor + g.troopFactor * Math.min(g.troopCap, troops / rules.threaten.force[pc.size]) -
    g.fortification[pc.fortification] - g.defenderFactor * (defenders / troops);
  return Math.round(Math.max(g.minChance, Math.min(g.maxChance, raw)));
}

const threaten: OrderDefinition = {
  code: 'threaten_pc',
  phase: 'combat',
  priority: -5,
  requiredRank: { kind: 'command', min: RULES.threaten.minRank },
  name: 'Threaten Population Centre',
  description: `Hard. Demand the surrender of a disliked or hated nation's population centre here, without a fight. Fails if any army here is hostile to us, or we to it. Success by command rank, loyalty, fortifications and the troops of all our armies here against the force needed. Force needed: camp ${RULES.threaten.force.camp}, village ${RULES.threaten.force.village}, town ${RULES.threaten.force.town}, major town ${RULES.threaten.force.major_town}, city ${RULES.threaten.force.city}. Gains ${RULES.threaten.xp[0]}-${RULES.threaten.xp[1]} command.`,
  params: [],
  validate(ctx) {
    const { army, errors } = needCommander(ctx);
    if (!army) return errors;
    if (isWater(ctx.state.hexes[army.hex]?.terrain)) return [...errors, `${army.name} is at sea`];
    const here = enemyPcHere(ctx, army);
    errors.push(...here.errors);
    const foes = Object.values(ctx.state.armies).filter((a) => a.hex === army.hex && a.nationId !== ctx.nationId && armyTroopCount(a) > 0 && areHostile(ctx.state, ctx.nationId, a.nationId, ctx.rules));
    if (foes.length) errors.push(`hostile armies stand at ${hexLabel(army.hex)}`);
    return errors;
  },
  execute(ctx) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const pc = pcAt(ctx.state, army.hex)!;
    const owner = pc.nationId!;
    recordAggression(ctx, owner);
    const p = threatenChance(ctx.state, army, pc, ctx.character, ctx.rules);
    if (!ctx.rng.chance(p)) {
      ctx.report(owner, { category: 'combat', text: `${pc.name} at ${hexLabel(pc.hex)} refused to yield to the threats of an army of ${nationName(ctx.state, ctx.nationId)}.`, hexes: [pc.hex], pcId: pc.id, data: { threatened: true, held: true } });
      return { success: false, text: `${pc.name} refuses to yield to ${army.name} (chance ${p}%).`, armyId: army.id, pcId: pc.id, hexes: [pc.hex], data: { chance: p, threaten: true, captured: null } };
    }
    const gain = gainRank(ctx, ctx.character, 'command', ctx.rules.threaten.xp);
    const falls = (ctx.scratch[SCRATCH_PC_FALLS] as PcFall[] | undefined) ?? [];
    ctx.scratch[SCRATCH_PC_FALLS] = falls;
    if (!falls.some((f) => f.pcId === pc.id)) falls.push({ pcId: pc.id, nationId: ctx.nationId, armyId: army.id, mode: 'capture' });
    return { success: true, text: `${pc.name} yields to ${army.name} without a fight (chance ${p}%, command +${gain}).`, armyId: army.id, pcId: pc.id, hexes: [pc.hex], data: { chance: p, threaten: true, captured: pc.id } };
  },
};

const siege: OrderDefinition = {
  code: 'siege_pc',
  phase: 'combat',
  priority: -4,
  requiredRank: { kind: 'command', min: RULES.siege.minRank },
  name: 'Siege Population Centre',
  description: 'Average. Besiege an enemy population centre here without fighting its defenders, who make it harder. A besieged centre produces nothing, cannot trade and eats its food stores. Once they run out, its loyalty falls. Success by command rank, our troops here, fortifications and defenders. Every commander with the army gains 1-5 command.',
  params: [],
  validate(ctx) {
    const { army, errors } = needCommander(ctx);
    if (!army) return errors;
    if (isNavalCapable(army,ctx.rules)) errors.push('Anchor ships before laying siege');
    return [...errors, ...enemyPcHere(ctx, army).errors];
  },
  execute(ctx) {
    const army = commandedArmy(ctx.state, ctx.character)!;
    const pc = pcAt(ctx.state, army.hex)!;
    recordAggression(ctx, pc.nationId);
    const p = siegeChance(ctx.state, army, pc, ctx.character, ctx.rules);
    if (!ctx.rng.chance(p)) return { success: false, text: `${army.name} failed to close the siege lines around ${pc.name} (chance ${p}%).`, armyId: army.id, pcId: pc.id, hexes: [pc.hex], data: { chance: p, siege: true } };
    pc.siegedTurn = ctx.turn;
    const gains = armyCharacters(ctx.state, army.id).filter((c) => c.ranks.command > 0 && isCharacterFree(c))
      .map((c) => `${c.name} +${gainRank(ctx, c, 'command', ctx.rules.siege.xp)}`);
    if (pc.nationId) ctx.report(pc.nationId, { category: 'combat', text: `${pc.name} at ${hexLabel(pc.hex)} is besieged by an army of ${nationName(ctx.state, ctx.nationId)}: no production, no caravans, the stores feed the people.`, hexes: [pc.hex], pcId: pc.id, data: { sieged: true } });
    return { success: true, text: `${army.name} besieges ${pc.name} (chance ${p}%; command ${gains.join(', ')}).`, armyId: army.id, pcId: pc.id, hexes: [pc.hex], data: { chance: p, siege: true } };
  },
};

/**
 * Economy phase (before production): every PC under siege this turn eats siege.food[size]
 * from its food stores; without enough food it loses siege.starvationLoyaltyLoss loyalty.
 */
export function feedSiegedPcs(ctx: TurnContext): void {
  const g = ctx.rules.siege;
  for (const id of Object.keys(ctx.state.pcs).sort()) {
    const pc = ctx.state.pcs[id]!;
    if (pc.siegedTurn !== ctx.turn || !pc.nationId) continue;
    const stores = (pc.stores ??= {});
    const need = g.food[pc.size];
    const have = stores.food ?? 0;
    stores.food = Math.max(0, have - need);
    if (have >= need) {
      ctx.report(pc.nationId, { category: 'economy', text: `Besieged ${pc.name} ate ${need} food from its stores (${stores.food} left).`, hexes: [pc.hex], pcId: pc.id, data: { siegeFood: need } });
    } else {
      pc.loyalty = Math.max(0, pc.loyalty - g.starvationLoyaltyLoss);
      ctx.report(pc.nationId, { category: 'economy', text: `Besieged ${pc.name} has run out of food: loyalty -${g.starvationLoyaltyLoss} (now ${pc.loyalty}).`, hexes: [pc.hex], pcId: pc.id, data: { siegeStarving: true } });
    }
  }
}

/** Phase 7 after-handler: every battle, then every PC assault. */
export function resolveCombat(ctx: TurnContext): void {
  const { state, rules } = ctx;
  const intents = (ctx.scratch[SCRATCH_COMBAT_INTENTS] as Record<string, CombatIntent> | undefined) ?? {};
  const attackers = Object.values(intents).filter((i) => hasAttack(i) && state.armies[i.armyId]);
  if (attackers.length === 0) return;
  rallySupporters(ctx, intents, attackers);
  const cache: VisibilityCache = {};
  primeVisibility(ctx, cache);
  const hexes = [...new Set(attackers.map((i) => state.armies[i.armyId]!.hex))].sort();
  for (const hex of hexes) {
    const plans = formBattles(state,hex,intents,rules);
    for (const plan of plans) fightNavalBattle(ctx,plan,intents);
    for (const i of attackers) {
      const a = state.armies[i.armyId];
      if (!a || a.hex !== hex || !a.navy) continue;
      const landTarget = Object.values(state.armies).some(b => b.hex === hex && !isNavalCapable(b,rules)
        && (i.attackNations.includes(b.nationId) || i.attackAll && areHostile(state,a.nationId,b.nationId,rules)));
      if (i.pc || landTarget) landForBattle(state,a);
    }
    for (const plan of plans) fightBattle(ctx,plan,intents,cache);
  }
  const pcIds = [...new Set(attackers.filter((i) => i.pc).map((i) => i.pc!.pcId))].sort();
  for (const id of pcIds) {
    const pc = state.pcs[id];
    if (!pc) continue;
    assaultPc(ctx, pc, intents, cache);
    // An assaulted centre suffers a siege that turn, whether or not it fell.
    if (state.pcs[id]) state.pcs[id]!.siegedTurn = ctx.turn;
  }
}

/** Armies that must stay this turn to support an attack in their hex (armyId -> hex). */
export const SCRATCH_HELD = 'combat.held';

/**
 * No one abandons an ally to their fate: when an army attacks, every army of the same alignment
 * (or a mutual ally) in that hex that gave no attack order of its own joins the same attack, and
 * stays there this turn (its movement orders are cancelled).
 */
function rallySupporters(ctx: TurnContext, intents: Record<string, CombatIntent>, attackers: CombatIntent[]): void {
  const { state, rules } = ctx;
  const held = ((ctx.scratch[SCRATCH_HELD] as Record<string, string> | undefined) ??= {});
  ctx.scratch[SCRATCH_HELD] = held;
  const friends = (a: string, b: string): boolean => a === b || mutualAllies(state, a, b, rules) || (nationSide(state, a) !== null && nationSide(state, a) === nationSide(state, b));
  for (const lead of [...attackers].sort((x, y) => (x.armyId < y.armyId ? -1 : 1))) {
    const army = state.armies[lead.armyId]!;
    // Only a real fight holds anyone: a standing attack order with nobody to attack does not.
    const pcHere = lead.pc && state.pcs[lead.pc.pcId]?.hex === army.hex && state.pcs[lead.pc.pcId]?.nationId !== army.nationId;
    if (!pcHere && !attackPairs(state, army.hex, intents, rules).some(([x]) => x === army.nationId)) continue;
    held[army.id] = army.hex;
    for (const other of Object.values(state.armies).sort((x, y) => (x.id < y.id ? -1 : 1))) {
      if (other.id === army.id || other.hex !== army.hex || armyTroopCount(other) <= 0 || hasAttack(intents[other.id])) continue;
      if (!friends(other.nationId, army.nationId)) continue;
      const pcOwner = lead.pc ? state.pcs[lead.pc.pcId]?.nationId ?? null : null;
      if (lead.pc && pcOwner !== null && relationToward(state, other.nationId, pcOwner) > rules.combat.attackMaxRelation) continue;
      const own = intents[other.id];
      intents[other.id] = {
        armyId: other.id, nationId: other.nationId, attackAll: lead.attackAll, attackNations: [...lead.attackNations],
        ...(lead.pc ? { pc: { ...lead.pc } } : {}), defend: own?.defend ?? false, ...(own?.tactic ? { tactic: own.tactic } : {}),
      };
      held[other.id] = other.hex;
      if (other.nationId !== army.nationId) {
        ctx.report(other.nationId, { category: 'combat', text: `${other.name} joins the attack of ${nationName(state, army.nationId)} at ${hexLabel(army.hex)} and stays to support it this turn.`, armyId: other.id, hexes: [army.hex], data: { supports: army.id } });
      }
    }
  }
}

/**
 * Ranks phase: every free, injured character recovers characters.healRange health
 * (random, e.g. 1-5) up to 100. Captives and the dead do not heal.
 */
export function healCharacters(ctx: TurnContext): void {
  const [min, max] = ctx.rules.characters.healRange;
  for (const id of Object.keys(ctx.state.characters).sort()) {
    const c = ctx.state.characters[id]!;
    if (!isCharacterFree(c) || c.health >= 100) continue;
    c.health = Math.min(100, c.health + ctx.rng.int(min, max));
  }
}

export const combatModule: EngineModule = {
  id: 'combat',
  orders: [defend, standAndDefend, attackArmy, attackPc, destroyPc, threaten, siege, refuseChallenges, challenge],
  phaseHandlers: [
    { id: 'combat.resolve', phase: 'combat', stage: 'after', priority: 0, run: resolveCombat },
    // PCs change hands right after the battles, before character orders and movement (rulebook X-10).
    { id: 'combat.pcFalls', phase: 'combat', stage: 'after', priority: 10, run: resolvePcFalls },
    { id: 'combat.artifacts', phase: 'postCombat', stage: 'after', priority: 100, run: dropDeadCharactersArtifacts },
    { id: 'combat.heal', phase: 'ranks', stage: 'before', priority: 0, run: healCharacters },
    { id: 'combat.siegeFood', phase: 'economy', stage: 'before', priority: -10, run: feedSiegedPcs },
  ],
};
