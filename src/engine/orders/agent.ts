/**
 * Agent orders (phase 3 "agent"). Numbers: rules.agent (DATA_SCHEMA.md).
 *
 * Odds: chance = base + effective agent rank * rankFactor + effective stealth * stealthFactor
 *       (+ hiddenBonus while hidden) - difficulty - enemy guards (guardFactor * each guard's
 *       agent rank), clamped to [minChance, maxChance]; against a character, reduced by its
 *       protection percent. On failure the agent is caught with the action's caughtPercent
 *       (+ guardCaughtBonus if guarded): killed with caughtKillPercent, else taken captive by the
 *       victim/guarding nation (killed if there is none). An uncaught failure is noticed by the
 *       victim with detectPercent chance.
 *
 *   guard {}                         (priority -100) counter-agent watch over the agent's hex this turn.
 *   hide {}                          the character becomes hidden (invisible to others; not in an army).
 *   scout_hex {hexId}                within scoutHex.range: intel snapshot incl. hidden PCs/characters.
 *   scout_area {}                    snapshots of every hex within scoutArea.range (no hidden things).
 *   scout_character {characterId}    within range: ranks, health, artifacts, spells (+ snapshot).
 *   scout_pc {pcId}                  within range: loyalty, docks, garrison (+ detailed snapshot).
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
import { captureCharacter, killCharacter, mutualAllies } from '../combat';
import { effectiveRank, effectiveStealth, protectionOf } from '../effects';
import { distanceIds, edgeBetween, hexLabel, oppositeEdge, parseHexId } from '../hex';
import { describeSnapshot, recordArea, recordIntel, snapshotHex } from '../intel';
import { relationToward } from '../movement';
import { actionChance, applyProtection } from '../odds';
import { RULES } from '../rules';
import { capitalOf, nationName, pcAt } from '../state';
import { FORTIFICATIONS, type AgentAction, type Character, type HexId, type NationId, type PopulationCenter } from '../types';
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

export interface AttemptSpec {
  action: AgentAction;
  /** Nation that suffers the action (null: none, e.g. scouting empty land). */
  victim: NationId | null;
  hex: HexId;
  difficulty: number;
  /** Target character (its protection applies). */
  target?: Character;
  /** "steal gold from X" — used in victim/caught reports. */
  what: string;
}

export interface AttemptResult {
  success: boolean;
  chance: number;
  caught?: 'killed' | 'captured';
  captor?: NationId;
  detected?: boolean;
}

/** Chance of an agent action (exported for UI previews and tests). */
export function agentChance(ctx: OrderExecContext, spec: Omit<AttemptSpec, 'what'>): number {
  const r = ctx.rules.agent;
  const c = ctx.character;
  const guardPenalty = opposingGuards(ctx, spec.hex, spec.victim).reduce((s, g) => s + effectiveRank(ctx.state, g, 'agent') * r.guardFactor, 0);
  const bonus = effectiveStealth(ctx.state, c) * r.stealthFactor + (c.status === 'hidden' ? r.hiddenBonus : 0);
  const p = actionChance(spec.action.base, effectiveRank(ctx.state, c, 'agent'), r.rankFactor, spec.difficulty + guardPenalty, r.minChance, r.maxChance, bonus);
  return spec.target ? applyProtection(p, protectionOf(ctx.state, spec.target)) : p;
}

/** Roll an agent action, handling capture/death of the agent and detection reports. */
export function attempt(ctx: OrderExecContext, spec: AttemptSpec): AttemptResult {
  const r = ctx.rules.agent;
  const chance = agentChance(ctx, spec);
  if (ctx.rng.chance(chance)) return { success: true, chance };
  const guards = opposingGuards(ctx, spec.hex, spec.victim);
  const caughtPct = spec.action.caughtPercent + (guards.length > 0 ? r.guardCaughtBonus : 0);
  const agent = ctx.character;
  const from = nationName(ctx.state, ctx.nationId);
  if (caughtPct > 0 && ctx.rng.chance(caughtPct)) {
    const captor = spec.victim ?? guards[0]?.nationId ?? null;
    const kill = !captor || ctx.rng.chance(r.caughtKillPercent);
    if (kill) killCharacter(ctx.state, agent, ctx.rules);
    else {
      captureCharacter(ctx.state, agent, captor, ctx.rules);
      moveToCapital(ctx, agent, captor);
    }
    const fate = kill ? 'was executed' : 'was taken prisoner';
    const told = new Set<NationId>([...(captor ? [captor] : []), ...guards.map((g) => g.nationId)]);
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

/** Move a captive to the captor's capital (rules.agent.captivesToCapital). */
function moveToCapital(ctx: TurnContext, c: Character, captor: NationId): void {
  if (!ctx.rules.agent.captivesToCapital) return;
  const cap = capitalOf(ctx.state, captor);
  if (cap) c.hex = cap.hex;
}

/** Order result for a failed attempt. */
function failed(ctx: TurnContext, res: AttemptResult, what: string, hexes: HexId[]): OrderResult {
  const tail =
    res.caught === 'killed' ? ' The agent was caught and executed.' : res.caught === 'captured' ? ` The agent was caught and is held by ${nationName(ctx.state, res.captor ?? null)}.` : '';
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
function foreignPcHere(ctx: OrderValidationContext, pcId: string): { pc?: PopulationCenter; errors: string[] } {
  const pc = ctx.state.pcs[pcId];
  if (!pc) return { errors: [] };
  if (pc.hidden && pc.nationId !== ctx.nationId) return { errors: [`${pcId} is unknown`] };
  const errors: string[] = [];
  if (pc.nationId === ctx.nationId) errors.push(`${pc.name} is our own`);
  if (pc.hex !== ctx.character.hex) errors.push(`${ctx.character.name} must be at ${pc.name} (${hexLabel(pc.hex)})`);
  errors.push(...tooFriendly(ctx, pc.nationId));
  return { pc, errors };
}

/** Foreign active character in the agent's hex. */
function foreignCharacterHere(ctx: OrderValidationContext, id: string): string[] {
  const t = ctx.state.characters[id];
  if (!t) return [];
  if (t.status !== 'active') return [`${t.name} cannot be found`];
  const errors = tooFriendly(ctx, t.nationId);
  if (t.hex !== ctx.character.hex) errors.push(`${t.name} is not at ${hexLabel(ctx.character.hex)}`);
  return errors;
}

const characterParam = (owner: 'own' | 'other') => ({ name: 'characterId', type: 'characterId' as const, owner, label: 'Character' });

const guard: OrderDefinition = {
  code: 'guard',
  phase: 'agent',
  priority: -100,
  name: 'Guard',
  description: "Counter-agent watch: enemy agent actions in this hex (against us or our allies) are harder this turn and more likely to be caught.",
  requiredRank: rank(A.guard.minRank),
  experience: null,
  params: [],
  execute(ctx): OrderResult {
    const m = (ctx.scratch[SCRATCH_GUARDS] as Record<HexId, GuardPost[]> | undefined) ?? {};
    ctx.scratch[SCRATCH_GUARDS] = m;
    (m[ctx.character.hex] ??= []).push({ nationId: ctx.nationId, characterId: ctx.character.id });
    return { success: true, text: `stands guard at ${hexLabel(ctx.character.hex)}.` };
  },
};

const hide: OrderDefinition = {
  code: 'hide',
  phase: 'agent',
  name: 'Go Into Hiding',
  description: 'The character goes into hiding: other nations cannot see or target it (scouting may still find it). Use "reveal_character" to come out.',
  requiredRank: rank(A.hide.minRank),
  params: [],
  validate({ character }) {
    const errors: string[] = [];
    if (character.status === 'hidden') errors.push(`${character.name} is already hidden`);
    if (character.armyId) errors.push(`${character.name} must leave the army first`);
    return errors;
  },
  execute(ctx): OrderResult {
    const res = attempt(ctx, { action: ctx.rules.agent.hide, victim: null, hex: ctx.character.hex, difficulty: 0, what: 'go into hiding' });
    if (!res.success) return failed(ctx, res, 'go into hiding', [ctx.character.hex]);
    ctx.character.status = 'hidden';
    return { success: true, text: `goes into hiding at ${hexLabel(ctx.character.hex)} (chance ${res.chance}%).`, data: { chance: res.chance } };
  },
};

const revealCharacter: OrderDefinition = {
  code: 'reveal_character',
  phase: 'admin',
  name: 'Come Out of Hiding',
  description: 'A hidden character becomes visible again.',
  experience: null,
  params: [],
  validate({ character }) {
    return character.status === 'hidden' ? [] : [`${character.name} is not hidden`];
  },
  execute(ctx): OrderResult {
    ctx.character.status = 'active';
    return { success: true, text: `comes out of hiding at ${hexLabel(ctx.character.hex)}.` };
  },
};

const scoutHex: OrderDefinition = {
  code: 'scout_hex',
  phase: 'agent',
  name: 'Scout Hex',
  description: 'Scout one hex within range: population center, armies and characters there, including hidden ones.',
  requiredRank: rank(A.scoutHex.minRank),
  params: [{ name: 'hexId', type: 'hexId', label: 'Hex' }],
  validate({ rules, character }, order) {
    const h = str(order.params.hexId);
    return h && distanceIds(character.hex, h) > rules.agent.scoutHex.range ? [`${hexLabel(h)} is more than ${rules.agent.scoutHex.range} hexes away`] : [];
  },
  execute(ctx, order): OrderResult {
    const hex = str(order.params.hexId);
    const victim = pcAt(ctx.state, hex)?.nationId ?? null;
    const res = attempt(ctx, { action: ctx.rules.agent.scoutHex, victim: victim === ctx.nationId ? null : victim, hex, difficulty: 0, what: `scout ${hexLabel(hex)}` });
    if (!res.success) return failed(ctx, res, `scout ${hexLabel(hex)}`, [hex]);
    const snap = snapshotHex(ctx.state, hex, ctx.nationId, ctx.rules, { includeHidden: true, details: false, source: 'scout' });
    recordIntel(ctx.state, ctx.nationId, snap);
    ctx.report(ctx.nationId, { category: 'intel', text: `Scouting report for ${hexLabel(hex)}: ${describeSnapshot(ctx.state, snap)}.`, hexes: [hex], data: { intel: true } });
    return { success: true, text: `scouted ${hexLabel(hex)} (chance ${res.chance}%).`, hexes: [hex], data: { chance: res.chance } };
  },
};

const scoutArea: OrderDefinition = {
  code: 'scout_area',
  phase: 'agent',
  name: 'Scout Area',
  description: 'Scout every hex around the agent (hidden things are not found).',
  requiredRank: rank(A.scoutArea.minRank),
  params: [],
  execute(ctx): OrderResult {
    const hex = ctx.character.hex;
    const res = attempt(ctx, { action: ctx.rules.agent.scoutArea, victim: null, hex, difficulty: 0, what: `scout the area around ${hexLabel(hex)}` });
    if (!res.success) return failed(ctx, res, `scout the area around ${hexLabel(hex)}`, [hex]);
    const hexes = recordArea(ctx.state, ctx.nationId, hex, ctx.rules.agent.scoutArea.range, ctx.rules, { includeHidden: false, details: false, source: 'scout' });
    const lines = hexes
      .map((h) => ({ h, snap: ctx.state.intel[ctx.nationId]![h]! }))
      .filter((x) => x.snap.pc || x.snap.armies || x.snap.characters?.some((c) => c.nationId !== ctx.nationId))
      .map((x) => `${hexLabel(x.h)}: ${describeSnapshot(ctx.state, x.snap)}`);
    ctx.report(ctx.nationId, { category: 'intel', text: `Area scouting around ${hexLabel(hex)}: ${lines.length ? lines.join(' | ') : 'nothing of note'}.`, hexes, data: { intel: true } });
    return { success: true, text: `scouted ${hexes.length} hexes around ${hexLabel(hex)} (chance ${res.chance}%).`, hexes, data: { chance: res.chance } };
  },
};

const scoutCharacter: OrderDefinition = {
  code: 'scout_character',
  phase: 'agent',
  name: 'Scout Character',
  description: 'Spy on a foreign character within range: ranks, health, artifacts and spells.',
  requiredRank: rank(A.scoutCharacter.minRank),
  params: [characterParam('other')],
  validate({ state, rules, character }, order) {
    const t = state.characters[str(order.params.characterId)];
    if (!t) return [];
    if (t.status !== 'active') return [`${t.name} cannot be found`];
    return distanceIds(character.hex, t.hex) > rules.agent.scoutCharacter.range ? [`${t.name} is more than ${rules.agent.scoutCharacter.range} hexes away`] : [];
  },
  execute(ctx, order): OrderResult {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    const what = `spy on ${t.name}`;
    const res = attempt(ctx, { action: ctx.rules.agent.scoutCharacter, victim: t.nationId, hex: t.hex, difficulty: characterDifficulty(ctx, t), target: t, what });
    if (!res.success) return failed(ctx, res, what, [t.hex]);
    recordIntel(ctx.state, ctx.nationId, snapshotHex(ctx.state, t.hex, ctx.nationId, ctx.rules, { includeHidden: false, details: false, source: 'scout' }));
    const arts = t.artifacts.map((a) => ctx.state.artifacts[a]?.name ?? a);
    const spells = t.spells.map((s) => ctx.state.spells[s]?.name ?? s);
    const army = t.armyId ? ctx.state.armies[t.armyId] : undefined;
    const text =
      `${t.name} (${nationName(ctx.state, t.nationId)}) at ${hexLabel(t.hex)}: command ${t.ranks.command}, agent ${t.ranks.agent}, emissary ${t.ranks.emissary}, mage ${t.ranks.mage}, ` +
      `health ${t.health}${t.champion ? ', champion' : ''}${army ? `, with ${army.name}` : ''}; artifacts: ${arts.join(', ') || 'none'}; spells: ${spells.join(', ') || 'none'}.`;
    ctx.report(ctx.nationId, { category: 'intel', text: `Agent report: ${text}`, hexes: [t.hex], characterId: t.id, data: { intel: true } });
    return { success: true, text: `spied on ${t.name} (chance ${res.chance}%).`, hexes: [t.hex], data: { chance: res.chance } };
  },
};

const scoutPc: OrderDefinition = {
  code: 'scout_pc',
  phase: 'agent',
  name: 'Scout Population Center',
  description: 'Scout a population center within range: loyalty, defences and garrison.',
  requiredRank: rank(A.scoutPc.minRank),
  params: [{ name: 'pcId', type: 'pcId', label: 'Population center' }],
  validate({ state, rules, character, nationId }, order) {
    const pc = state.pcs[str(order.params.pcId)];
    if (!pc) return [];
    if (pc.hidden && pc.nationId !== nationId) return [`${pc.id} is unknown`];
    return distanceIds(character.hex, pc.hex) > rules.agent.scoutPc.range ? [`${pc.name} is more than ${rules.agent.scoutPc.range} hexes away`] : [];
  },
  execute(ctx, order): OrderResult {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    const victim = pc.nationId === ctx.nationId ? null : pc.nationId;
    const what = `scout ${pc.name}`;
    const res = attempt(ctx, { action: ctx.rules.agent.scoutPc, victim, hex: pc.hex, difficulty: pcDifficulty(ctx, pc), what });
    if (!res.success) return failed(ctx, res, what, [pc.hex]);
    const snap = snapshotHex(ctx.state, pc.hex, ctx.nationId, ctx.rules, { includeHidden: false, details: true, source: 'scout' });
    recordIntel(ctx.state, ctx.nationId, snap);
    ctx.report(ctx.nationId, {
      category: 'intel',
      text: `Agent report on ${pc.name} (${hexLabel(pc.hex)}): ${describeSnapshot(ctx.state, snap)}; docks ${pc.docks}${pc.capital ? ', capital' : ''}.`,
      hexes: [pc.hex],
      pcId: pc.id,
      data: { intel: true },
    });
    return { success: true, text: `scouted ${pc.name} (chance ${res.chance}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: res.chance } };
  },
};

const stealGold: OrderDefinition = {
  code: 'steal_gold',
  phase: 'agent',
  name: 'Steal Gold',
  description: "At a foreign population center: steal part of its owner's treasury (limited by the PC's size).",
  requiredRank: rank(A.steal.minRank),
  params: [{ name: 'pcId', type: 'pcId', owner: 'other', label: 'Population center' }],
  validate(ctx, order) {
    const { pc, errors } = foreignPcHere(ctx, str(order.params.pcId));
    if (pc && pc.nationId === null) errors.push(`${pc.name} has no treasury`);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    const owner = ctx.state.nations[pc.nationId!]!;
    const what = `steal gold at ${pc.name}`;
    const res = attempt(ctx, { action: ctx.rules.agent.steal, victim: owner.id, hex: pc.hex, difficulty: pcDifficulty(ctx, pc), what });
    if (!res.success) return failed(ctx, res, what, [pc.hex]);
    const s = ctx.rules.agent.steal;
    const amount = Math.max(0, Math.min(Math.floor((owner.gold * s.goldPercent) / 100), s.maxGoldBySize[pc.size]));
    owner.gold -= amount;
    ctx.state.nations[ctx.nationId]!.gold += amount;
    ctx.report(owner.id, { category: 'intel', text: `Thieves stole ${amount} gold from our treasury at ${pc.name} (${hexLabel(pc.hex)}).`, hexes: [pc.hex], pcId: pc.id, data: { goldStolen: amount } });
    return { success: true, text: `stole ${amount} gold at ${pc.name} (chance ${res.chance}%).`, pcId: pc.id, hexes: [pc.hex], data: { chance: res.chance, gold: amount } };
  },
};

const sabotageFortification: OrderDefinition = {
  code: 'sabotage_fortification',
  phase: 'agent',
  name: 'Sabotage Fortification',
  description: 'At a foreign population center: damage its fortifications (one level).',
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
    const res = attempt(ctx, { action: ctx.rules.agent.sabotageFortification, victim: pc.nationId, hex: pc.hex, difficulty: pcDifficulty(ctx, pc), what });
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
  description: 'Destroy the bridge between the agent\'s hex and an adjacent hex.',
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
    const res = attempt(ctx, { action: ctx.rules.agent.sabotageBridge, victim, hex: from, difficulty: 0, what });
    if (!res.success) return failed(ctx, res, what, [from, to]);
    const e = edgeBetween(parseHexId(from), parseHexId(to))!;
    for (const [h, edge] of [[from, e], [to, oppositeEdge(e)]] as const) {
      const hex = ctx.state.hexes[h]!;
      const list = (hex.edges[edge] ?? []).filter((f) => f !== 'bridge');
      if (list.length > 0) hex.edges[edge] = list;
      else delete hex.edges[edge];
    }
    if (victim) ctx.report(victim, { category: 'intel', text: `Saboteurs destroyed the bridge between ${hexLabel(from)} and ${hexLabel(to)}.`, hexes: [from, to], data: { sabotage: true } });
    return { success: true, text: `destroyed the bridge between ${hexLabel(from)} and ${hexLabel(to)} (chance ${res.chance}%).`, hexes: [from, to], data: { chance: res.chance } };
  },
};

const assassinate: OrderDefinition = {
  code: 'assassinate',
  phase: 'agent',
  name: 'Assassinate',
  description: 'Try to kill a foreign character in the same hex. Experienced agents and protected characters are hard targets.',
  requiredRank: rank(A.assassinate.minRank),
  params: [characterParam('other')],
  validate(ctx, order) {
    return foreignCharacterHere(ctx, str(order.params.characterId));
  },
  execute(ctx, order): OrderResult {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    const what = `assassinate ${t.name}`;
    const res = attempt(ctx, { action: ctx.rules.agent.assassinate, victim: t.nationId, hex: t.hex, difficulty: characterDifficulty(ctx, t), target: t, what });
    if (!res.success) return failed(ctx, res, what, [t.hex]);
    killCharacter(ctx.state, t, ctx.rules);
    ctx.report(t.nationId, { category: 'intel', text: `${t.name} was assassinated at ${hexLabel(t.hex)}.`, hexes: [t.hex], characterId: t.id, data: { assassinated: true } });
    return { success: true, text: `${t.name} (${nationName(ctx.state, t.nationId)}) is dead (chance ${res.chance}%).`, hexes: [t.hex], data: { chance: res.chance, killed: t.id } };
  },
};

const kidnap: OrderDefinition = {
  code: 'kidnap',
  phase: 'agent',
  name: 'Kidnap',
  description: 'Take a foreign character in the same hex captive (held as a hostage at our capital). Hostages still count toward their own nation\'s character limit.',
  requiredRank: rank(A.kidnap.minRank),
  params: [characterParam('other')],
  validate(ctx, order) {
    return foreignCharacterHere(ctx, str(order.params.characterId));
  },
  execute(ctx, order): OrderResult {
    const t = ctx.state.characters[str(order.params.characterId)]!;
    const what = `kidnap ${t.name}`;
    const hex = t.hex;
    const res = attempt(ctx, { action: ctx.rules.agent.kidnap, victim: t.nationId, hex, difficulty: characterDifficulty(ctx, t), target: t, what });
    if (!res.success) return failed(ctx, res, what, [hex]);
    captureCharacter(ctx.state, t, ctx.nationId, ctx.rules);
    moveToCapital(ctx, t, ctx.nationId);
    ctx.report(t.nationId, { category: 'intel', text: `${t.name} was kidnapped at ${hexLabel(hex)} by agents of ${nationName(ctx.state, ctx.nationId)}.`, hexes: [hex], characterId: t.id, data: { kidnapped: true } });
    return { success: true, text: `${t.name} (${nationName(ctx.state, t.nationId)}) is our captive, held at ${hexLabel(t.hex)} (chance ${res.chance}%).`, hexes: [hex, t.hex], data: { chance: res.chance, captive: t.id } };
  },
};

const rescue: OrderDefinition = {
  code: 'rescue',
  phase: 'agent',
  name: 'Rescue Captive',
  description: 'Free one of our characters held captive in the agent\'s hex.',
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
    const res = attempt(ctx, { action: ctx.rules.agent.rescue, victim: captor, hex: t.hex, difficulty, what });
    if (!res.success) return failed(ctx, res, what, [t.hex]);
    t.status = 'active';
    delete t.captorNationId;
    ctx.report(captor, { category: 'intel', text: `Our captive ${t.name} was freed by agents of ${nationName(ctx.state, ctx.nationId)} at ${hexLabel(t.hex)}.`, hexes: [t.hex], characterId: t.id, data: { rescued: true } });
    return { success: true, text: `${t.name} is free (chance ${res.chance}%).`, hexes: [t.hex], data: { chance: res.chance, rescued: t.id } };
  },
};

export const agentModule: EngineModule = {
  id: 'agent',
  orders: [guard, hide, revealCharacter, scoutHex, scoutArea, scoutCharacter, scoutPc, stealGold, sabotageFortification, sabotageBridge, assassinate, kidnap, rescue],
};
