/**
 * Agent orders (phase 3 "agent"). Numbers: rules.agent (DATA_SCHEMA.md).
 *
 * Odds: chance = base + effective agent rank * rankFactor + effective stealth * stealthFactor
 *       (+ hiddenBonus while hidden) - difficulty, clamped to [minChance, maxChance]; against a
 *       character, reduced by its protection percent. On failure the agent is caught with the
 *       action's caughtPercent: killed with caughtKillPercent, else taken captive by the victim
 *       (killed if there is none). An uncaught failure is noticed by the victim with detectPercent.
 *       Theft and sabotage are first contested by Guard Location guards (rules.agent.guard).
 *
 *   guard {}                         (605, priority -100) guard the PC here and its bridges this turn.
 *   scout_hex {}                     inspect the current hex.
 *   scout_area {}                    snapshots of every hex within scoutArea.range (no hidden things).
 *   recon_area {}                    (925) the same with command rank instead of agent rank; trains nothing.
 *   scout_character {}               search here for foreign characters.
 *   scout_pc {}                      current hex: loyalty, docks, garrison (+ detailed snapshot).
 *   steal_gold {pcId}                at a foreign PC: steal goldPercent of the owner's treasury (cap by size).
 *   sabotage_fortification {pcId}    at a foreign PC: fortification -1.
 *   sabotage_bridge {hexId}          destroy the bridge on the edge to an adjacent hex.
 *   assassinate {characterId}        kill a foreign character in the same hex.
 *   kidnap {characterId}             take a foreign character in the same hex captive (moved to our capital
 *                                    if captivesToCapital). Captives keep counting toward their own
 *                                    nation's character limit.
 *   rescue {characterId}             free an own captive held in the agent's hex.
 * Hostile actions (steal, sabotage, assassinate, kidnap) need our relation toward the victim <= maxTargetRelation.
 * PC difficulty = loyalty * pcLoyaltyFactor + fortificationDifficulty; character difficulty = target's
 * effective agent rank * targetAgentFactor (+ fortification of its own PC there).
 */
import { isWater, type IntelSnapshot } from '../types';
import { captureCharacter, killCharacter, mutualAllies } from '../combat';
import { effectiveRank, effectiveStealth, protectionOf } from '../effects';
import { edgeBetween, hexLabel, parseHexId } from '../hex';
import { abilityAgentRank } from '../abilities';
import { setBridge } from './bridges';
import { creditKill } from '../ivc';
import { freeCaptive, imprisonAtCapital, kidnapLimitErrors, takeHostage } from '../hostages';
import { detectionChance, rememberCharacter } from '../detection';
import { describeSnapshot, recordArea, recordIntel, snapshotHex } from '../intel';
import { relationToward } from '../movement';
import { actionChance, applyProtection, nationSide } from '../odds';
import { RULES } from '../rules';
import { nationName, pcAt } from '../state';
import { FORTIFICATIONS, type AgentAction, type Character, type GameState, type HexId, type NationId, type PopulationCenter, type RulesConfig } from '../types';
import type { EngineModule, OrderDefinition, OrderExecContext, OrderResult, OrderValidationContext, TurnContext } from './registry';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const A = RULES.agent;
const rank = (min: number) => ({ kind: 'agent' as const, min });

export const SCRATCH_GUARDS = 'agent.guards';

export interface GuardPost {
  nationId: NationId;
  characterId: string;
}

function guardsAt(ctx: TurnContext, hex: HexId): GuardPost[] {
  return ((ctx.scratch[SCRATCH_GUARDS] as Record<HexId, GuardPost[]> | undefined) ?? {})[hex] ?? [];
}

/** Guards in the hex that oppose the issuer: the victim's own or its mutual allies (or, without a victim, nations hostile to the issuer). */
function opposingGuards(ctx: OrderExecContext, hex: HexId, victim: NationId | null): Character[] {
  const out: Character[] = [];
  for (const g of guardsAt(ctx, hex)) {
    const c = ctx.state.characters[g.characterId];
    if (!c || (c.status !== 'active' && c.status !== 'hidden') || c.hex !== hex || g.nationId === ctx.nationId) continue;
    const opposes = victim ? g.nationId === victim || mutualAllies(ctx.state, g.nationId, victim, ctx.rules) : relationToward(ctx.state, g.nationId, ctx.nationId) <= ctx.rules.agent.maxTargetRelation;
    if (opposes) out.push(c);
  }
  return out;
}

const SCRATCH_WATCH = 'agent.guardedCharacters';

/** Guard Character guards standing beside `t` who are not on the issuer's own side of the attempt. */
function guardsOf(ctx: OrderExecContext, t: Character): Character[] {
  const posts = ((ctx.scratch[SCRATCH_WATCH] as Record<string, GuardPost[]> | undefined) ?? {})[t.id] ?? [];
  return posts.flatMap((g) => {
    const c = ctx.state.characters[g.characterId];
    return c && (c.status === 'active' || c.status === 'hidden') && c.hex === t.hex && g.nationId !== ctx.nationId ? [c] : [];
  });
}

export interface AttemptSpec {
  /** The skill used (default agent; Recon Area works with command). */
  skill?: 'agent' | 'command';
  /** Order code (nation abilities may raise the effective rank). */
  code?: string;
  action: AgentAction;
  /** Nation that suffers the action (null: none, e.g. scouting empty land). */
  victim: NationId | null;
  hex: HexId;
  difficulty: number;
  /** Target character (its protection applies). */
  target?: Character;
  /** "steal gold from X" — used in victim/caught reports. */
  what: string;
  /** Guard Character guards of `target` contest the attempt (assassination, kidnapping, artifact theft, rescue). */
  watched?: boolean;
  /** Theft / sabotage: hexes whose Guard Location guards contest the attempt. */
  guarded?: HexId[];
}

export interface AttemptResult {
  success: boolean;
  chance: number;
  caught?: 'killed' | 'captured';
  captor?: NationId;
  detected?: boolean;
  /** Name of the guard who thwarted the attempt. */
  thwartedBy?: string;
}

/** Chance of an agent action (exported for UI previews and tests). */
export function agentChance(ctx: OrderExecContext, spec: Omit<AttemptSpec, 'what'>): number {
  const r = ctx.rules.agent;
  const c = ctx.character;
  const bonus = effectiveStealth(ctx.state, c) * r.stealthFactor + (c.status === 'hidden' ? r.hiddenBonus : 0);
  const rank = abilityAgentRank(ctx.state, ctx.nationId, spec.code, effectiveRank(ctx.state, c, spec.skill ?? 'agent'), ctx.rules);
  const p = actionChance(spec.action.base, rank, r.rankFactor, spec.difficulty, r.minChance, r.maxChance, bonus);
  return spec.target ? applyProtection(p, protectionOf(ctx.state, spec.target)) : p;
}

/** Roll an agent action, handling capture/death of the agent and detection reports. */
export function attempt(ctx: OrderExecContext, spec: AttemptSpec): AttemptResult {
  const r = ctx.rules.agent;
  const chance = agentChance(ctx, spec);
  const agent = ctx.character;
  const from = nationName(ctx.state, ctx.nationId);
  for (const hex of spec.guarded ?? []) {
    for (const g of opposingGuards(ctx, hex, spec.victim)) {
      const out = contestGuard(ctx, g, spec, chance);
      if (out) return out;
    }
  }
  for (const g of spec.watched && spec.target ? guardsOf(ctx, spec.target) : []) {
    const out = contestGuard(ctx, g, spec, chance);
    if (out) return out;
  }
  if (ctx.rng.chance(chance)) return { success: true, chance };
  const caughtPct = spec.action.caughtPercent;
  if (caughtPct > 0 && ctx.rng.chance(caughtPct)) {
    const captor = spec.victim;
    const kill = !captor || ctx.rng.chance(r.caughtKillPercent);
    if (kill) killCharacter(ctx.state, agent, ctx.rules);
    else {
      captureCharacter(ctx.state, agent, captor, ctx.rules);
      moveToCapital(ctx, agent, captor);
    }
    const fate = kill ? 'was executed' : 'was taken prisoner';
    const told = new Set<NationId>(captor ? [captor] : []);
    for (const n of told) {
      ctx.report(n, { category: 'intel', text: `${agent.name}, an agent of ${from}, was caught attempting to ${spec.what} at ${hexLabel(spec.hex)} and ${fate}.`, hexes: [spec.hex], characterId: agent.id, data: { agentCaught: true, killed: kill } });
    }
    return { success: false, chance, caught: kill ? 'killed' : 'captured', ...(captor ? { captor } : {}) };
  }
  if (spec.victim && spec.victim !== ctx.nationId && ctx.rng.chance(r.detectPercent)) {
    ctx.report(spec.victim, { category: 'intel', text: `An agent was seen attempting to ${spec.what} at ${hexLabel(spec.hex)}, but escaped.`, hexes: [spec.hex], data: { agentDetected: true } });
    return { success: false, chance, detected: true };
  }
  return { success: false, chance };
}

function gainAgentRank(ctx: TurnContext, c: Character): number {
  const g = ctx.rules.agent.guard;
  const before = c.ranks.agent;
  c.ranks.agent = Math.min(ctx.rules.characters.maxRank, before + ctx.rng.int(g.xpMin, g.xpMax));
  return c.ranks.agent - before;
}

function injure(c: Character, amount: number): void {
  c.health = Math.max(1, c.health - amount);
}

/**
 * Guard Location contest against a theft / sabotage attempt (rulebook 605). Returns the
 * attempt result if the guard thwarted it, or undefined to let the attempt go on.
 */
function contestGuard(ctx: OrderExecContext, guard: Character, spec: AttemptSpec, chance: number): AttemptResult | undefined {
  const r = ctx.rules.agent;
  const gr = r.guard;
  const thief = ctx.character;
  const g = effectiveRank(ctx.state, guard, 'agent') * gr.rankMultiplier;
  const t = Math.max(1, abilityAgentRank(ctx.state, ctx.nationId, spec.code, effectiveRank(ctx.state, thief, 'agent'), ctx.rules));
  const p = Math.max(r.minChance, Math.min(r.maxChance, Math.round((100 * g) / (g + t)) + gr.thwartBonus));
  const where = hexLabel(spec.hex);
  const from = nationName(ctx.state, ctx.nationId);
  if (ctx.rng.chance(p)) {
    const xp = gainAgentRank(ctx, guard);
    let fate: string;
    let caught: AttemptResult['caught'];
    if (ctx.rng.chance(gr.thiefKillPercent)) {
      killCharacter(ctx.state, thief, ctx.rules);
      fate = 'was killed';
      caught = 'killed';
    } else if (ctx.rng.chance(gr.thiefCapturePercent)) {
      captureCharacter(ctx.state, thief, guard.nationId, ctx.rules, guard);
      moveToCapital(ctx, thief, guard.nationId);
      fate = 'was taken prisoner';
      caught = 'captured';
    } else {
      injure(thief, gr.injury);
      fate = 'escaped wounded';
    }
    ctx.report(guard.nationId, { category: 'intel', text: `${guard.name} thwarted ${thief.name} of ${from} trying to ${spec.what} at ${where}; the agent ${fate}. ${guard.name} gains ${xp} agent rank.`, hexes: [spec.hex], characterId: guard.id, data: { guardThwart: true, agentXp: xp } });
    if (spec.victim && spec.victim !== guard.nationId) ctx.report(spec.victim, { category: 'intel', text: `A guard of ${nationName(ctx.state, guard.nationId)} stopped an agent of ${from} at ${where}.`, hexes: [spec.hex] });
    return { success: false, chance, ...(caught ? { caught, captor: guard.nationId } : {}), thwartedBy: guard.name };
  }
  let hurt = '';
  if (ctx.rng.chance(gr.guardKillPercent)) {
    killCharacter(ctx.state, guard, ctx.rules);
    hurt = ' and was killed';
  } else if (ctx.rng.chance(gr.guardInjurePercent)) {
    injure(guard, gr.injury);
    hurt = ' and was wounded';
  }
  ctx.report(guard.nationId, { category: 'intel', text: `${guard.name} failed to stop an agent at ${where}${hurt}.`, hexes: [spec.hex], characterId: guard.id, data: { guardFailed: true } });
  return undefined;
}

/** Move a captive to the captor's capital (rules.agent.captivesToCapital). */
function moveToCapital(ctx: TurnContext, c: Character, captor: NationId): void {
  if (!ctx.rules.agent.captivesToCapital) return;
  imprisonAtCapital(ctx.state, c, captor);
}

/** Order result for a failed attempt. */
function failed(ctx: TurnContext, res: AttemptResult, what: string, hexes: HexId[]): OrderResult {
  const tail = (res.thwartedBy ? ` Thwarted by the guard ${res.thwartedBy}.` : '') +
    (res.caught === 'killed' ? ' The agent was caught and executed.' : res.caught === 'captured' ? ` The agent was caught and is held by ${nationName(ctx.state, res.captor ?? null)}.` : '');
  return { success: false, text: `failed to ${what} (chance ${res.chance}%).${tail}`, hexes, data: { chance: res.chance, caught: res.caught ?? null } };
}

const tooFriendly = (ctx: OrderValidationContext, victim: NationId | null): string[] =>
  victim && victim !== ctx.nationId && relationToward(ctx.state, ctx.nationId, victim) > ctx.rules.agent.maxTargetRelation
    ? [`relations with ${nationName(ctx.state, victim)} are too friendly`]
    : [];

function pcDifficulty(ctx: OrderExecContext, pc: PopulationCenter): number {
  return pc.loyalty * ctx.rules.agent.pcLoyaltyFactor + ctx.rules.agent.fortificationDifficulty[pc.fortification];
}

function characterDifficulty(ctx: OrderExecContext, t: Character): number {
  const pc = pcAt(ctx.state, t.hex);
  const fort = pc && pc.nationId === t.nationId ? ctx.rules.agent.fortificationDifficulty[pc.fortification] : 0;
  return effectiveRank(ctx.state, t, 'agent') * ctx.rules.agent.targetAgentFactor + fort;
}

/** Foreign PC in the agent's hex. */
function foreignPcHere(ctx: OrderValidationContext, pcId: string, allowFriendly = false): { pc?: PopulationCenter; errors: string[] } {
  const pc = ctx.state.pcs[pcId];
  if (!pc) return { errors: [] };
  if (pc.hidden && pc.nationId !== ctx.nationId) return { errors: [`${pcId} is unknown`] };
  const errors: string[] = [];
  if (pc.nationId === ctx.nationId) errors.push(`${pc.name} is our own`);
  if (pc.hex !== ctx.character.hex) errors.push(`${ctx.character.name} must be at ${pc.name} (${hexLabel(pc.hex)})`);
  if (!allowFriendly) errors.push(...tooFriendly(ctx, pc.nationId));
  return { pc, errors };
}

/** Foreign active character in the agent's hex. */
function foreignCharacterHere(ctx: OrderValidationContext, id: string, allowFriendly = false): string[] {
  const t = ctx.state.characters[id];
  if (!t) return [];
  if (t.status !== 'active') return [`${t.name} cannot be found`];
  const errors = allowFriendly ? [] : tooFriendly(ctx, t.nationId);
  if (t.hex !== ctx.character.hex) errors.push(`${t.name} is not at ${hexLabel(ctx.character.hex)}`);
  return errors;
}

const characterParam = (owner: 'own' | 'other') => ({ name: 'characterId', type: 'characterId' as const, owner, label: 'Character' });

const guard: OrderDefinition = {
  code: 'guard',
  phase: 'agent',
  priority: -100,
  name: 'Guard Location',
  validate({ state, character, nationId }) {
    const pc = pcAt(state, character.hex);
    return pc && (!pc.hidden || pc.nationId === nationId) ? [] : ['Guard Location requires a visible population centre here.'];
  },
  description: 'Automatic. Guard the population centre here, and the bridges on its hex sides, against theft and sabotage this turn. Agent rank +1-5 when ordered, and again for each thwarted attempt. A guard holds off agents of up to about twice its rank. Thwarted agents may be killed, captured or wounded. A guard who fails may be wounded or killed.',
  requiredRank: rank(A.guard.minRank),
  params: [],
  execute(ctx): OrderResult {
    const m = (ctx.scratch[SCRATCH_GUARDS] as Record<HexId, GuardPost[]> | undefined) ?? {};
    ctx.scratch[SCRATCH_GUARDS] = m;
    (m[ctx.character.hex] ??= []).push({ nationId: ctx.nationId, characterId: ctx.character.id });
    const xp = gainAgentRank(ctx, ctx.character);
    return { success: true, text: `stands guard at ${hexLabel(ctx.character.hex)} (agent rank +${xp}).`, data: { agentXp: xp } };
  },
};

const guardCharacter: OrderDefinition = {
  code: 'guard_character',
  phase: 'agent',
  priority: -100,
  name: 'Guard Character',
  description: 'Automatic. Guard another character in this hex against assassination, kidnapping and artifact theft this turn. Agent rank +1-5 when ordered, and again for each thwarted attempt. A guard holds off agents of up to about twice its rank. Guard a hostage of ours to stop a rescue. A guard who fails may be wounded or killed.',
  requiredRank: rank(A.guard.minRank),
  params: [{ name: 'characterId', type: 'characterId', label: 'Character to guard' }],
  validate(ctx, order) {
    const t = ctx.state.characters[str(order.params.characterId)];
    if (!t) return [];
    const c = ctx.character;
    if (t.id === c.id) return [`${c.name} cannot guard themselves`];
    if (t.status === 'dead') return [`${t.name} is dead`];
    if (t.status === 'captive' && t.captorNationId !== ctx.nationId) return [`${t.name} is a captive of another nation`];
    return t.hex !== c.hex ? [`${t.name} is not at ${hexLabel(c.hex)}`] : [];
  },
  execute(ctx, order): OrderResult {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    const m = (ctx.scratch[SCRATCH_WATCH] ??= {}) as Record<string, GuardPost[]>;
    (m[t.id] ??= []).push({ nationId: ctx.nationId, characterId: ctx.character.id });
    const xp = gainAgentRank(ctx, ctx.character);
    return { success: true, text: `guards ${t.name} (agent rank +${xp}).`, data: { agentXp: xp } };
  },
};

function scoutLand({ state, character }: OrderValidationContext): string[] {
  return isWater(state.hexes[character.hex]?.terrain) ? ['Scouting requires a character on land.'] : [];
}

// Keep the observation with the order. Later sightings may overwrite the intel map.
function scoutedForces(viewer: string, snaps: IntelSnapshot[]) {
  const armies = snaps.flatMap(s => s.armies ?? []).filter(a => a.nationId !== viewer);
  return {
    spottedArmies: armies.map(a => a.nationId),
    estimatedTroops: armies.every(a => a.approxTroops !== undefined)
      ? armies.reduce((sum,a) => sum + a.approxTroops!, 0) : null,
  };
}

const scoutHex: OrderDefinition = {
  code: 'scout_hex',
  phase: 'postCombat',
  name: 'Scout Hex',
  description: 'Easy. Learn what this hex holds: the settlement\'s details, its production and the armies here. Characters stay unseen.',
  requiredRank: rank(A.scoutHex.minRank),
  params: [],
  validate: scoutLand,
  execute(ctx): OrderResult {
    const hex = ctx.character.hex;
    const victim = pcAt(ctx.state, hex)?.nationId ?? null;
    const res = attempt(ctx, { code: 'scout_hex', action: ctx.rules.agent.scoutHex, victim: victim === ctx.nationId ? null : victim, hex, difficulty: 0, what: `scout ${hexLabel(hex)}` });
    if (!res.success) return failed(ctx, res, `scout ${hexLabel(hex)}`, [hex]);
    const snap = snapshotHex(ctx.state, hex, ctx.nationId, ctx.rules, { includeHidden: true, details: true, production: true, source: 'scout' });
    recordIntel(ctx.state, ctx.nationId, snap);
    ctx.report(ctx.nationId, { category: 'intel', text: `Scouting report for ${hexLabel(hex)}: ${describeSnapshot(ctx.state, snap)}.`, hexes: [hex], data: { intel: true } });
    return { success: true, text: `scouted ${hexLabel(hex)} (chance ${res.chance}%).`, hexes: [hex], data: { chance: res.chance, ...scoutedForces(ctx.nationId, [snap]) } };
  },
};

/** Scout Area (910, agent rank) and Recon Area (925, command rank): the same survey. */
const surveyArea = (code: 'scout_area' | 'recon_area', key: 'scoutArea' | 'reconArea', skill: 'agent' | 'command', more: Pick<OrderDefinition, 'name' | 'description'>): OrderDefinition => ({
  code,
  phase: 'postCombat',
  ...more,
  requiredRank: { kind: skill, min: A[key].minRank },
  validate: scoutLand,
  params: [],
  execute(ctx): OrderResult {
    const hex = ctx.character.hex;
    const action = ctx.rules.agent[key];
    const res = attempt(ctx, { code, skill, action, victim: null, hex, difficulty: 0, what: `scout the area around ${hexLabel(hex)}` });
    if (!res.success) return failed(ctx, res, `scout the area around ${hexLabel(hex)}`, [hex]);
    const hexes = recordArea(ctx.state, ctx.nationId, hex, action.range, ctx.rules, { includeHidden: false, details: false, source: 'scout' });
    const lines = hexes
      .map((h) => ({ h, snap: ctx.state.intel[ctx.nationId]![h]! }))
      .filter((x) => x.snap.pc || x.snap.armies)
      .map((x) => `${hexLabel(x.h)}: ${describeSnapshot(ctx.state, x.snap)}`);
    ctx.report(ctx.nationId, { category: 'intel', text: `Area scouting around ${hexLabel(hex)}: ${lines.length ? lines.join(' | ') : 'nothing of note'}.`, hexes, data: { intel: true } });
    return { success: true, text: `scouted ${hexes.length} hexes around ${hexLabel(hex)} (chance ${res.chance}%).`, hexes, data: { chance: res.chance, ...scoutedForces(ctx.nationId, hexes.map(h => ctx.state.intel[ctx.nationId]![h]!)) } };
  },
});
const scoutArea = surveyArea('scout_area', 'scoutArea', 'agent', { name: 'Scout Area', description: 'Automatic. Scout every hex around the agent. Hidden things are not found.' });
const reconArea = surveyArea('recon_area', 'reconArea', 'command', { name: 'Recon Area', description: 'Easy. A commander surveys this hex and every hex around it, with or without an army. Hidden things are not found.' });

const scoutCharacter: OrderDefinition = {
  code: 'scout_character',
  phase: 'postCombat',
  name: 'Scout for Characters',
  description: 'Average. Search this hex for foreign characters. Each one may evade detection with agent rank and stealth. Smaller settlements help the scout most.',
  requiredRank: rank(A.scoutCharacter.minRank),
  params: [],
  validate: scoutLand,
  execute(ctx): OrderResult {
    const hex = ctx.character.hex;
    const res = attempt(ctx, { code: 'scout_character', action: ctx.rules.agent.scoutCharacter, victim: null, hex, difficulty: 0, what: 'scout for characters' });
    if (!res.success) return failed(ctx, res, 'scout for characters', [hex]);
    const rank = abilityAgentRank(ctx.state, ctx.nationId, 'scout_character', effectiveRank(ctx.state, ctx.character, 'agent'), ctx.rules);
    const pc = pcAt(ctx.state, hex);
    const found = Object.values(ctx.state.characters)
      .filter(c => c.hex === hex && c.nationId !== ctx.nationId && (c.status === 'active' || c.status === 'hidden'))
      .sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
      .filter(c => ctx.rng.chance(detectionChance(ctx, c, pc, rank)));
    for (const c of found) rememberCharacter(ctx.state, ctx.nationId, c, 'scout');
    const names = found.map(c => `${c.name} (${nationName(ctx.state, c.nationId)})`);
    const text = `Characters at ${hexLabel(hex)}: ${names.join(', ') || 'none found'}.`;
    ctx.report(ctx.nationId, { category: 'intel', text, hexes: [hex], data: { intel: true } });
    return { success: true, text, hexes: [hex], data: { spottedIds: found.map(c => c.id) } };
  },
};

const scoutPc: OrderDefinition = {
  code: 'scout_pc',
  phase: 'postCombat',
  name: 'Scout Population Center',
  description: 'Easy. Learn this population centre\'s production, loyalty and docks. Works on a suspected hidden settlement too.',
  requiredRank: rank(A.scoutPc.minRank),
  params: [],
  validate: scoutLand,
  execute(ctx): OrderResult {
    const pc = pcAt(ctx.state, ctx.character.hex);
    if (!pc) return { success: false, text: 'No population centre found here.' };
    const victim = pc.nationId === ctx.nationId ? null : pc.nationId;
    const what = `scout ${pc.name}`;
    const res = attempt(ctx, { code: 'scout_pc', action: ctx.rules.agent.scoutPc, victim, hex: pc.hex, difficulty: pcDifficulty(ctx, pc), what });
    if (!res.success) return failed(ctx, res, what, [pc.hex]);
    const snap = snapshotHex(ctx.state, pc.hex, ctx.nationId, ctx.rules, { includeHidden: true, details: true, source: 'scout' });
    recordIntel(ctx.state, ctx.nationId, snap);
    ctx.report(ctx.nationId, {
      category: 'intel',
      text: `Agent report on ${pc.name} (${hexLabel(pc.hex)}): ${describeSnapshot(ctx.state, snap)}; docks ${pc.docks}${pc.capital ? ', capital' : ''}.`,
      hexes: [pc.hex],
      pcId: pc.id,
      data: { intel: true },
    });
    return { success: true, text: `scouted ${pc.name} (chance ${res.chance}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: res.chance, ...scoutedForces(ctx.nationId, [snap]) } };
  },
};

/** Both nations sworn to the same alliance. */
const sameSide = (state: GameState, a: NationId, b: NationId): boolean => nationSide(state, a) !== null && nationSide(state, a) === nationSide(state, b);

/**
 * Last turn through which `thief` has promised `victim` (an ally) not to steal its gold, or null:
 * an AI victim asks at once (state.theftBans), the player by a Stop Stealing letter.
 */
export function theftBanUntil(state: GameState, thief: NationId, victim: NationId, rules: RulesConfig = RULES): number | null {
  let until = -Infinity;
  for (const b of state.theftBans ?? []) if (b.thief === thief && b.victim === victim) until = Math.max(until, b.until);
  if (victim === state.playerNationId) {
    for (const l of state.letters ?? []) {
      if (l.kind === 'stop_theft' && l.accepted && l.to === thief) until = Math.max(until, l.turn + rules.agent.steal.allyStopTurns - 1);
    }
  }
  return until >= state.turn ? until : null;
}

const stealGold: OrderDefinition = {
  code: 'steal_gold',
  phase: 'agent',
  name: 'Steal Gold',
  description: 'Hard. Steal part of the owner\'s treasury at a foreign population centre here. The PC\'s size limits the take. Stealing from an enemy teaches the agent more. Stealing from an ally is far less risky, but robs a friend.',
  requiredRank: rank(A.steal.minRank),
  params: [{ name: 'pcId', type: 'pcId', owner: 'other', label: 'Population center' }],
  validate(ctx, order) {
    const { pc, errors } = foreignPcHere(ctx, str(order.params.pcId), true);
    if (pc && pc.nationId === null) errors.push(`${pc.name} has no treasury`);
    if (pc?.nationId && pc.nationId !== ctx.nationId && sameSide(ctx.state, pc.nationId, ctx.nationId)) {
      const until = theftBanUntil(ctx.state, ctx.nationId, pc.nationId, ctx.rules);
      if (until !== null) errors.push(`${nationName(ctx.state, pc.nationId)} asked us to stop stealing from them (until turn ${until})`);
    }
    return errors;
  },
  execute(ctx, order): OrderResult {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    const owner = ctx.state.nations[pc.nationId!]!;
    const what = `steal gold at ${pc.name}`;
    const s0 = ctx.rules.agent.steal;
    const allied = sameSide(ctx.state, owner.id, ctx.nationId);
    const action = allied ? { ...s0, caughtPercent: s0.alliedCaughtPercent } : s0;
    const res = attempt(ctx, { action, victim: owner.id, hex: pc.hex, difficulty: pcDifficulty(ctx, pc), what, guarded: [pc.hex] });
    if (!res.success) return failed(ctx, res, what, [pc.hex]);
    const s = ctx.rules.agent.steal;
    const amount = Math.max(0, Math.min(Math.floor((owner.gold * s.goldPercent) / 100), s.maxGoldBySize[pc.size]));
    owner.gold -= amount;
    ctx.state.nations[ctx.nationId]!.gold += amount;
    if (!allied) ctx.report(owner.id, { category: 'intel', text: `Thieves stole ${amount} gold from our treasury at ${pc.name} (${hexLabel(pc.hex)}).`, hexes: [pc.hex], pcId: pc.id, data: { goldStolen: amount } });
    else {
      // Allies know each other's agents: the victim knows who robbed it and may ask them to stop.
      const thief = nationName(ctx.state, ctx.nationId);
      const turns = s.allyStopTurns;
      if (owner.id === ctx.state.playerNationId) {
        ctx.report(owner.id, { category: 'intel', text: `Agents of our ally ${thief} stole ${amount} gold from our treasury at ${pc.name} (${hexLabel(pc.hex)}). A Stop Stealing letter keeps their hands off our gold for ${turns} turns.`, hexes: [pc.hex], pcId: pc.id, data: { goldStolen: amount, thiefNationId: ctx.nationId } });
      } else {
        // An AI ally objects at once.
        const until = ctx.state.turn + turns;
        (ctx.state.theftBans ??= []).push({ thief: ctx.nationId, victim: owner.id, until });
        ctx.report(owner.id, { category: 'intel', text: `Agents of our ally ${thief} stole ${amount} gold from our treasury at ${pc.name} (${hexLabel(pc.hex)}). We asked them to stop.`, hexes: [pc.hex], pcId: pc.id, data: { goldStolen: amount, thiefNationId: ctx.nationId } });
        ctx.report(ctx.nationId, { category: 'diplomacy' as never, text: `${owner.name} found our hand in their treasury at ${pc.name} and asks us to stop: no stealing from them for ${turns} turns (until turn ${until}).`, hexes: [pc.hex], pcId: pc.id, data: { theftBan: owner.id } });
      }
    }
    return { success: true, text: `stole ${amount} gold at ${pc.name}${allied ? ' (from an ally)' : ''} (chance ${res.chance}%).`, pcId: pc.id, hexes: [pc.hex], ...(allied ? { xp: s.alliedXp } : {}), data: { chance: res.chance, gold: amount } };
  },
};

const sabotageFortification: OrderDefinition = {
  code: 'sabotage_fortification',
  phase: 'agent',
  name: 'Sabotage Fortification',
  description: 'Hard. Damage the fortifications of a foreign population centre here by one level.',
  requiredRank: rank(A.sabotageFortification.minRank),
  params: [{ name: 'pcId', type: 'pcId', owner: 'other', label: 'Population center' }],
  validate(ctx, order) {
    const { pc, errors } = foreignPcHere(ctx, str(order.params.pcId));
    if (pc && pc.fortification === 'none') errors.push(`${pc.name} has no fortification`);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    const what = `sabotage the walls of ${pc.name}`;
    const res = attempt(ctx, { action: ctx.rules.agent.sabotageFortification, victim: pc.nationId, hex: pc.hex, difficulty: pcDifficulty(ctx, pc), what, guarded: [pc.hex] });
    if (!res.success) return failed(ctx, res, what, [pc.hex]);
    const from = pc.fortification;
    pc.fortification = FORTIFICATIONS[FORTIFICATIONS.indexOf(from) - 1]!;
    if (pc.nationId) ctx.report(pc.nationId, { category: 'intel', text: `Saboteurs damaged the fortifications of ${pc.name} (${hexLabel(pc.hex)}): ${from} -> ${pc.fortification}.`, hexes: [pc.hex], pcId: pc.id, data: { sabotage: true } });
    return { success: true, text: `fortification of ${pc.name} ${from} -> ${pc.fortification} (chance ${res.chance}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: res.chance } };
  },
};

const sabotageBridge: OrderDefinition = {
  code: 'sabotage_bridge',
  phase: 'agent',
  name: 'Sabotage Bridge',
  description: 'Hard. Destroy the bridge between the agent\'s hex and an adjacent hex.',
  requiredRank: rank(A.sabotageBridge.minRank),
  params: [{ name: 'hexId', type: 'hexId', label: 'Across to hex' }],
  validate({ state, character }, order) {
    const to = str(order.params.hexId);
    if (!state.hexes[to]) return [];
    const e = edgeBetween(parseHexId(character.hex), parseHexId(to));
    if (e === null) return [`${hexLabel(to)} is not adjacent`];
    return state.hexes[character.hex]!.edges[e]?.includes('bridge') ? [] : [`there is no bridge toward ${hexLabel(to)}`];
  },
  execute(ctx, order): OrderResult {
    const from = ctx.character.hex;
    const to = str(order.params.hexId);
    const owner = pcAt(ctx.state, from)?.nationId ?? pcAt(ctx.state, to)?.nationId ?? null;
    const victim = owner === ctx.nationId ? null : owner;
    const what = `destroy the bridge between ${hexLabel(from)} and ${hexLabel(to)}`;
    const res = attempt(ctx, { action: ctx.rules.agent.sabotageBridge, victim, hex: from, difficulty: 0, what, guarded: [from, to] });
    if (!res.success) return failed(ctx, res, what, [from, to]);
    setBridge(ctx.state, from, to, false);
    if (victim) ctx.report(victim, { category: 'intel', text: `Saboteurs destroyed the bridge between ${hexLabel(from)} and ${hexLabel(to)}.`, hexes: [from, to], data: { sabotage: true } });
    return { success: true, text: `destroyed the bridge between ${hexLabel(from)} and ${hexLabel(to)} (chance ${res.chance}%).`, hexes: [from, to], data: { chance: res.chance } };
  },
};

const assassinate: OrderDefinition = {
  code: 'assassinate',
  phase: 'agent',
  name: 'Assassinate',
  description: 'Hard. Try to kill a foreign character in the same hex. Experienced agents and protected characters are harder targets.',
  requiredRank: rank(A.assassinate.minRank),
  params: [characterParam('other')],
  validate(ctx, order) {
    return foreignCharacterHere(ctx, str(order.params.characterId));
  },
  execute(ctx, order): OrderResult {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    const what = `assassinate ${t.name}`;
    const res = attempt(ctx, { code: 'assassinate', action: ctx.rules.agent.assassinate, victim: t.nationId, hex: t.hex, difficulty: characterDifficulty(ctx, t), target: t, watched: true, what });
    if (!res.success) return failed(ctx, res, what, [t.hex]);
    killCharacter(ctx.state, t, ctx.rules);
    creditKill(ctx.state, ctx.nationId, t);
    ctx.report(t.nationId, { category: 'intel', text: `${t.name} was assassinated at ${hexLabel(t.hex)}.`, hexes: [t.hex], characterId: t.id, data: { assassinated: true } });
    return { success: true, text: `${t.name} (${nationName(ctx.state, t.nationId)}) is dead (chance ${res.chance}%).`, hexes: [t.hex], data: { chance: res.chance, killed: t.id } };
  },
};

const stealArtifact: OrderDefinition = {
  code: 'steal_artifact',
  phase: 'agent',
  name: 'Steal Artifact',
  description: 'Hard. Steal an artifact carried by a foreign character in the same hex. Name one, or one is taken at random. Teaches the agent a lot.',
  requiredRank: rank(A.stealArtifact.minRank),
  params: [characterParam('other'), { name: 'artifactId', type: 'artifactId', optional: true, label: 'Artifact (optional)' }],
  validate(ctx, order) {
    // Rulebook 685: any other nation's character, allies included.
    const errors = foreignCharacterHere(ctx, str(order.params.characterId), true);
    const t = ctx.state.characters[str(order.params.characterId)];
    if (ctx.character.artifacts.length >= ctx.rules.magic.maxArtifactsPerCharacter) errors.push(`${ctx.character.name} cannot carry more artifacts`);
    if (t && errors.length === 0 && t.artifacts.length === 0) errors.push(`${t.name} carries no artifact we know of`);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    const named = str(order.params.artifactId);
    const id = named && t.artifacts.includes(named) ? named : t.artifacts.length > 0 ? ctx.rng.pick([...t.artifacts].sort()) : undefined;
    if (!id) return { success: false, text: `${t.name} carries no artifact.` };
    const a = ctx.state.artifacts[id]!;
    const what = `steal an artifact from ${t.name}`;
    const res = attempt(ctx, { code: 'steal_artifact', action: ctx.rules.agent.stealArtifact, victim: t.nationId, hex: t.hex, difficulty: characterDifficulty(ctx, t), target: t, watched: true, what });
    if (!res.success) return failed(ctx, res, what, [t.hex]);
    t.artifacts = t.artifacts.filter((x) => x !== id);
    ctx.character.artifacts.push(id);
    a.location = { kind: 'character', characterId: ctx.character.id };
    ctx.report(t.nationId, { category: 'intel', text: `${a.name} was stolen from ${t.name} at ${hexLabel(t.hex)}.`, hexes: [t.hex], characterId: t.id, data: { artifactStolen: true } });
    return { success: true, text: `stole ${a.name} from ${t.name} (chance ${res.chance}%).`, hexes: [t.hex], data: { chance: res.chance, artifactId: id } };
  },
};

const kidnap: OrderDefinition = {
  code: 'kidnap',
  phase: 'agent',
  name: 'Kidnap',
  description: 'Hard. Take a foreign character in the same hex hostage. The agent holds up to three; more go to our capital\'s prison. Hostages can be interrogated, imprisoned, ransomed or executed. They try to escape every turn. They still count toward their own nation\'s character limit.',
  requiredRank: rank(A.kidnap.minRank),
  params: [characterParam('other')],
  validate(ctx, order) {
    return [...foreignCharacterHere(ctx, str(order.params.characterId)), ...kidnapLimitErrors(ctx)];
  },
  execute(ctx, order): OrderResult {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    const what = `kidnap ${t.name}`;
    const hex = t.hex;
    const res = attempt(ctx, { code: 'kidnap', action: ctx.rules.agent.kidnap, victim: t.nationId, hex, difficulty: characterDifficulty(ctx, t), target: t, watched: true, what });
    if (!res.success) return failed(ctx, res, what, [hex]);
    const seized = captureCharacter(ctx.state, t, ctx.nationId, ctx.rules, ctx.character);
    delete t.companyLeaderId;
    takeHostage(ctx, t);
    ctx.report(t.nationId, { category: 'intel', text: `${t.name} was kidnapped at ${hexLabel(hex)} by agents of ${nationName(ctx.state, ctx.nationId)}.`, hexes: [hex], characterId: t.id, data: { kidnapped: true } });
    return { success: true, text: `${t.name} (${nationName(ctx.state, t.nationId)}) is our hostage, ${t.heldById === ctx.character.id ? `held by ${ctx.character.name}` : `imprisoned at ${hexLabel(t.hex)}`}${seized.length ? `; we took ${seized.join(', ')}` : ''} (chance ${res.chance}%).`, hexes: [hex, t.hex], data: { chance: res.chance, captive: t.id } };
  },
};

const rescue: OrderDefinition = {
  code: 'rescue',
  phase: 'agent',
  name: 'Rescue Captive',
  description: 'Hard. Free one of our characters held captive in the agent\'s hex.',
  requiredRank: rank(A.rescue.minRank),
  params: [characterParam('own')],
  validate({ state, character }, order) {
    const t = state.characters[str(order.params.characterId)];
    if (!t) return [];
    if (t.status !== 'captive' || !t.captorNationId) return [`${t.name} is not a captive`];
    return t.hex !== character.hex ? [`${t.name} is not held at ${hexLabel(character.hex)}`] : [];
  },
  execute(ctx, order): OrderResult {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    const captor = t.captorNationId!;
    const pc = pcAt(ctx.state, t.hex);
    const difficulty = pc && pc.nationId === captor ? pcDifficulty(ctx, pc) : 0;
    const what = `free ${t.name}`;
    const res = attempt(ctx, { action: ctx.rules.agent.rescue, victim: captor, hex: t.hex, difficulty, target: t, watched: true, what });
    if (!res.success) return failed(ctx, res, what, [t.hex]);
    freeCaptive(t);
    delete ctx.state.ransoms?.[t.id];
    ctx.report(captor, { category: 'intel', text: `Our captive ${t.name} was freed by agents of ${nationName(ctx.state, ctx.nationId)} at ${hexLabel(t.hex)}.`, hexes: [t.hex], characterId: t.id, data: { rescued: true } });
    return { success: true, text: `${t.name} is free (chance ${res.chance}%).`, hexes: [t.hex], data: { chance: res.chance, rescued: t.id } };
  },
};

export const agentModule: EngineModule = {
  id: 'agent',
  orders: [guard, guardCharacter, scoutHex, scoutArea, reconArea, scoutCharacter, scoutPc, stealGold, sabotageFortification, sabotageBridge, assassinate, stealArtifact, kidnap, rescue],
};
