/**
 * Mage orders and artifact handling (phase 4 "mage"). Numbers: rules.magic (DATA_SCHEMA.md).
 *
 *   cast_spell {spellId, ...target}
 *       The caster must know the spell (learned, or granted by a usable artifact). Chance =
 *       casting proficiency of that spell (set when learned, +castGain on every success and
 *       +castGainFailure on a failure: practice raises the spell's level, floor(rank/levelStep)+1)
 *       + artifact mage bonus + castEase[difficulty], clamped to [minChance, maxChance]; curses
 *       are reduced by the target's protection. Two spells a turn at most, of different
 *       categories; the second costs secondSpellHealth (random, e.g. 1-5) health.
 *   research_spell {spellId}  (705) at an own PC: pays research.costGold from the treasury even on
 *       failure. Chance = base + (effective mage - difficultyRank[difficulty]) * rankFactor.
 *       Hierarchy: average needs an easy/average spell of the same list, hard an average/hard one.
 *       Lost lists need access (nation ability or artifact); some lists are one side only.
 *   find_artifact {artifactId?}  (900) search the hex for a secreted or lying artifact. Chance =
 *       find.base + mage * rankFactor (+namedBonus, +droppedBonus) - terrainPenalty - power / powerDivisor.
 *       A guarded artifact (riddle / spirit) opens an encounter instead (encounters.ts).
 *   use_scrying_artifact {artifactId, hexId}  (935) intel on a hex and those around it.
 *   pick_up_artifact / transfer_artifact / drop_artifact / use_hiding_artifact.
 * Artifacts' passive effects apply automatically (effects.ts characterEffects); at most
 * rules.magic.maxArtifactsPerCharacter per character.
 */
import { featBonus } from '../minigames';
import { artifactPower, artifactUsable, learnSpell, researchBlocks, spellRank } from '../arcana';
import { goldShort } from '../economy';
import { characterEffects, effectiveRank, executeEffect, knownSpells, protectionOf, spellDifficulty, spellPrerequisite, validateEffectTarget, type EffectTarget } from '../effects';
import { openArtifactVault } from '../encounters';
import { distanceIds, hexLabel } from '../hex';
import { recordArea } from '../intel';
import { applyProtection, clampChance } from '../odds';
import { pcAt } from '../state';
import { RULES } from '../rules';
import { ALLIANCES, RESOURCE_KINDS } from '../types';
import type { Artifact, Character, Order, OrderParamSpec, Spell } from '../types';
import { spellCategory, type EngineModule, type OrderDefinition, type OrderExecContext, type OrderResult, type OrderValidationContext } from './registry';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const M = RULES.magic;

/** Spells cast this turn per character (scratch). */
export const SCRATCH_CASTS = 'magic.casts';

const TARGET_PARAMS: OrderParamSpec[] = [
  { name: 'material', type: 'enum', values: [...RESOURCE_KINDS, 'gold'], optional: true, label: 'Find production of' },
  { name: 'characterId', type: 'characterId', optional: true, label: 'Target character' },
  { name: 'pcId', type: 'pcId', optional: true, label: 'Target population center' },
  { name: 'armyId', type: 'armyId', optional: true, label: 'Target army' },
  { name: 'hexId', type: 'hexId', optional: true, label: 'Target hex' },
  { name: 'nationId', type: 'nationId', optional: true, label: 'Target nation' },
  { name: 'artifactId', type: 'artifactId', optional: true, label: 'Target artifact' },
  { name: 'alliance', type: 'enum', values: [...ALLIANCES], optional: true, label: 'Target allegiance' },
  { name: 'amount', type: 'number', optional: true, label: 'Amount' },
];

function targetOf(order: Order): EffectTarget {
  const t: EffectTarget = {};
  for (const k of ['characterId', 'pcId', 'armyId', 'hexId', 'nationId', 'artifactId', 'material', 'alliance'] as const) {
    const v = str(order.params[k]);
    if (v) t[k] = v;
  }
  const n = Number(order.params.amount);
  if (Number.isFinite(n) && n > 0) t.amount = n;
  return t;
}

/** Spell granted by a carried artifact (no proficiency needed beyond the holder's mage rank). */
function grantedOnly(ctx: Pick<OrderValidationContext, 'state' | 'character'>, spell: Spell): boolean {
  return !ctx.character.spells.includes(spell.id) && characterEffects(ctx.state, ctx.character).some((e) => e.type === 'grantSpell' && e.spellId === spell.id);
}

/** Cast chance of a spell for a character (before target protection). */
export function castChance(ctx: Pick<OrderValidationContext, 'state' | 'rules' | 'character'>, spell: Spell): number {
  const m = ctx.rules.magic;
  const c = ctx.character;
  const bonus = effectiveRank(ctx.state, c, 'mage') - Math.max(0, c.ranks.mage);
  const base = grantedOnly(ctx, spell) ? Math.max(1, c.ranks.mage) : spellRank(c, spell.id);
  return clampChance(base + Math.max(0, bonus) + m.castEase[spellDifficulty(spell)], m.minChance, m.maxChance);
}

interface CastRecord { category: string; difficulty: ReturnType<typeof spellDifficulty> }

function castsOf(ctx: OrderExecContext, c: Character): CastRecord[] {
  const all = (ctx.scratch[SCRATCH_CASTS] ??= {}) as Record<string, CastRecord[]>;
  return (all[c.id] ??= []);
}

const castSpell: OrderDefinition = {
  code: 'cast_spell',
  phase: 'mage',
  name: 'Cast Spell',
  description: 'Varies. Cast a known spell at the target it needs, or practise it with no target to raise its proficiency. At most two spells a turn, of different kinds. The second one costs health.',
  params: [{ name: 'spellId', type: 'spellId', label: 'Spell' }, { name: 'practice', type: 'boolean', optional: true, label: 'Practice only (no target)' }, ...TARGET_PARAMS],
  allowDuplicate: true,
  validate(ctx, order) {
    const spell = ctx.state.spells[str(order.params.spellId)];
    if (!spell) return [];
    const c = ctx.character;
    const errors: string[] = [];
    if (!knownSpells(ctx.state, c).includes(spell.id)) errors.push(`${c.name} does not know ${spell.name}`);
    else if (!grantedOnly(ctx, spell) && c.ranks.mage <= 0 && effectiveRank(ctx.state, c, 'mage') <= 0) errors.push(`${c.name} has no mage rank`);
    const short = spell.cost.gold > 0 ? goldShort(ctx.state, ctx.nationId, spell.cost.gold, ctx.rules, ctx.turn?.phase) : null;
    if (short) errors.push(short);
    if (errors.length > 0) return errors;
    if (order.params.practice === true) return errors; // practising needs no target
    const t = targetOf(order);
    for (const e of spell.effects) errors.push(...validateEffectTarget(ctx.state, ctx.rules, c, e, t));
    return [...new Set(errors)];
  },
  execute(ctx, order): OrderResult {
    const spell = ctx.state.spells[str(order.params.spellId)]!;
    const c = ctx.character;
    const m = ctx.rules.magic;
    const t = targetOf(order);
    const done = castsOf(ctx, c);
    const category = spellCategory(spell);
    const difficulty = spellDifficulty(spell);
    if (done.length >= 2) return { success: false, text: `${spell.name} not cast: a mage can cast only two spells a turn.`, charge: false };
    if (done.some((d) => d.category === category)) return { success: false, text: `${spell.name} not cast: a ${category} spell was already cast this turn.`, charge: false };
    let healthCost = spell.cost.health;
    if (done.length === 1) healthCost += ctx.rng.int(m.secondSpellHealth[0], m.secondSpellHealth[1]);
    if (healthCost > 0 && c.health <= healthCost) return { success: false, text: `${spell.name} not cast: ${c.name} is too weak (needs more than ${healthCost} health).`, charge: false };
    done.push({ category, difficulty });
    ctx.state.nations[ctx.nationId]!.gold -= spell.cost.gold;
    c.health -= healthCost;
    let p = castChance(ctx, spell);
    const victim = t.characterId ? ctx.state.characters[t.characterId] : undefined;
    if (victim && spell.effects.some((e) => e.type === 'curse')) p = applyProtection(p, protectionOf(ctx.state, victim));
    const paid = `${spell.cost.gold ? ` ${spell.cost.gold} gold` : ''}${healthCost ? ` ${healthCost} health` : ''}`;
    const practise = (gain: [number, number]): void => {
      if (!c.spells.includes(spell.id)) return;
      const ranks = (c.spellRanks ??= {});
      ranks[spell.id] = Math.min(100, spellRank(c, spell.id) + ctx.rng.int(gain[0], gain[1]));
    };
    if (!ctx.rng.chance(p)) {
      practise(m.castGainFailure);
      return { success: false, text: `${spell.name} failed (chance ${p}%${paid ? `, paid${paid}` : ''}).`, charge: false, data: { chance: p, spellId: spell.id } };
    }
    practise(m.castGain);
    if (order.params.practice === true) {
      return { success: true, text: `practised ${spell.name}: proficiency now ${spellRank(c, spell.id)} (chance ${p}%${healthCost ? `, ${healthCost} health` : ''}).`, charge: false, experience: 'mage', data: { chance: p, spellId: spell.id, practice: true } };
    }
    const outcomes = spell.effects.map((e) => executeEffect(ctx, c, e, t, spell.id));
    return {
      success: true,
      text: `${spell.name}: ${outcomes.map((o) => o.text).join('; ')} (chance ${p}%${healthCost ? `, ${healthCost} health` : ''}).`,
      hexes: [...new Set([c.hex, ...outcomes.flatMap((o) => o.hexes)])],
      charge: false,
      experience: 'mage',
      data: { chance: p, spellId: spell.id },
    };
  },
};

/** Research chance of a spell (exported for UI previews and the AI). */
export function researchChance(ctx: Pick<OrderValidationContext, 'state' | 'rules' | 'character'>, spell: Spell): number {
  const m = ctx.rules.magic;
  const r = effectiveRank(ctx.state, ctx.character, 'mage') - m.research.difficultyRank[spellDifficulty(spell)];
  return clampChance(m.research.base + r * m.research.rankFactor + featBonus(ctx.state, ctx.rules, 'research', ctx.character.id, spell.id), m.minChance, m.maxChance);
}

const researchSpell: OrderDefinition = {
  code: 'research_spell',
  phase: 'mage',
  name: 'Research Spell',
  description: 'Varies. Research a new spell at one of our population centres. The gold is spent even when the research comes to nothing. Average spells need an easy or average spell of the same list first; hard ones an average or hard one. Lost lists need an ability or artifact.',
  requiredRank: { kind: 'mage', min: M.research.minRank },
  cost: (rules) => rules.magic.research.costGold, // rulebook 705: 1000 gold, paid even on failure
  params: [{ name: 'spellId', type: 'spellId', label: 'Spell' }],
  validate({ state, rules, character, nationId, turn }, order) {
    const spell = state.spells[str(order.params.spellId)];
    if (!spell) return [];
    const errors: string[] = [];
    if (pcAt(state, character.hex)?.nationId !== nationId) errors.push(`${character.name} must be at one of our population centers`);
    const short = goldShort(state, nationId, rules.magic.research.costGold, rules, turn?.phase);
    if (short) errors.push(short);
    if (character.spells.includes(spell.id)) errors.push(`${character.name} already knows ${spell.name}`);
    else if (character.spells.length >= rules.magic.maxKnownSpells) errors.push(`${character.name} already knows ${rules.magic.maxKnownSpells} spells`);
    if (!spell.learnable && !spell.lost) errors.push(`${spell.name} cannot be learned by research`);
    errors.push(...researchBlocks(state, character, spell, rules));
    const prereq = spellPrerequisite(state, knownSpells(state, character), spell);
    if (prereq) errors.push(prereq);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const spell = ctx.state.spells[str(order.params.spellId)]!;
    const c = ctx.character;
    const cost = ctx.rules.magic.research.costGold;
    ctx.state.nations[ctx.nationId]!.gold -= cost;
    const p = researchChance(ctx, spell);
    if (!ctx.rng.chance(p)) return { success: false, text: `research into ${spell.name} failed (chance ${p}%, ${cost} gold spent).`, charge: false, data: { chance: p } };
    const prof = learnSpell(c, spell.id, ctx.rng, ctx.rules);
    return { success: true, text: `learned ${spell.name} (${spell.list ?? spell.school}, proficiency ${prof}; chance ${p}%).`, charge: false, experience: 'mage', data: { chance: p, spellId: spell.id } };
  },
};

/** Chance of finding artifact `a` in the character's hex (900). */
export function findChance(ctx: Pick<OrderValidationContext, 'state' | 'rules' | 'character' | 'nationId'>, a: Artifact, named: boolean): number {
  const f = ctx.rules.magic.find;
  const c = ctx.character;
  const terrain = ctx.state.hexes[c.hex]?.terrain;
  const v = f.base + effectiveRank(ctx.state, c, 'mage') * f.rankFactor + (named ? f.namedBonus : 0) +
    (a.droppedBy === ctx.nationId ? f.droppedBonus : 0) - (terrain ? f.terrainPenalty[terrain] ?? 0 : 0) - artifactPower(a) / f.powerDivisor +
    featBonus(ctx.state, ctx.rules, 'find', c.id);
  return clampChance(v, ctx.rules.magic.minChance, ctx.rules.magic.maxChance);
}

/** Artifacts lying (secreted or dropped) in a hex, ids sorted. */
export function artifactsLyingAt(state: OrderValidationContext['state'], hex: string): Artifact[] {
  return Object.values(state.artifacts).filter((a) => a.location.kind === 'hex' && a.location.hex === hex).sort((x, y) => (x.id < y.id ? -1 : 1));
}

function canCarryMore(ctx: Pick<OrderValidationContext, 'state' | 'rules'>, holderId: string): string[] {
  const h = ctx.state.characters[holderId]!;
  return h.artifacts.length >= ctx.rules.magic.maxArtifactsPerCharacter ? [`${h.name} cannot carry more than ${ctx.rules.magic.maxArtifactsPerCharacter} artifacts`] : [];
}

/** Put an artifact into a character's pack (or leave it in the hex when the pack is full). */
export function takeArtifact(c: Character, a: Artifact, maxCarried: number): boolean {
  delete a.hidden;
  delete a.guard;
  delete a.droppedBy;
  if (c.artifacts.length >= maxCarried) {
    a.location = { kind: 'hex', hex: c.hex };
    return false;
  }
  c.artifacts.push(a.id);
  a.location = { kind: 'character', characterId: c.id };
  return true;
}

const findArtifact: OrderDefinition = {
  code: 'find_artifact',
  phase: 'mage',
  name: 'Find Artifact',
  description: 'Hard. Search this hex for an artifact. Naming one you know is here makes it easier. Mage rank helps. Rough terrain and powerful artifacts are harder. Guarded artifacts bring a riddle or a spirit to face.',
  requiredRank: { kind: 'mage', min: 1 },
  params: [{ name: 'artifactId', type: 'artifactId', optional: true, label: 'Artifact (if known)' }],
  validate(ctx) {
    return canCarryMore(ctx, ctx.character.id);
  },
  execute(ctx, order): OrderResult {
    const c = ctx.character;
    const wanted = str(order.params.artifactId);
    const here = artifactsLyingAt(ctx.state, c.hex);
    const named = wanted ? here.find((a) => a.id === wanted) : undefined;
    const pool = named ? [named] : wanted ? [] : here;
    if (pool.length === 0) return { success: false, text: `found no artifact at ${hexLabel(c.hex)}.` };
    const best = pool.map((a) => ({ a, p: findChance(ctx, a, !!named) })).sort((x, y) => y.p - x.p)[0]!;
    if (!ctx.rng.chance(best.p)) return { success: false, text: `searched ${hexLabel(c.hex)} but found nothing (chance ${best.p}%).`, data: { chance: best.p } };
    const a = best.a;
    if (a.guard) {
      const text = openArtifactVault(ctx, c, a);
      return { success: true, text: `${text} (chance ${best.p}%).`, data: { chance: best.p, artifactId: a.id } };
    }
    const carried = takeArtifact(c, a, ctx.rules.magic.maxArtifactsPerCharacter);
    return { success: true, text: `found ${a.name}${carried ? '' : ' but cannot carry it; it lies here'} (chance ${best.p}%).`, data: { chance: best.p, artifactId: a.id } };
  },
};

const useScryingArtifact: OrderDefinition = {
  code: 'use_scrying_artifact',
  phase: 'mage',
  name: 'Use Scrying Artifact',
  description: 'Automatic. Use a carried scrying artifact to see a hex and the hexes around it.',
  experience: null,
  params: [
    { name: 'artifactId', type: 'artifactId', label: 'Scrying artifact' },
    { name: 'hexId', type: 'hexId', label: 'Hex to scry' },
  ],
  validate(ctx, order) {
    const a = ctx.state.artifacts[str(order.params.artifactId)];
    if (!a) return [];
    const errors = ownArtifactCheck(ctx, a.id);
    if (!a.effects.some((e) => e.type === 'scrying')) errors.push(`${a.name} is not a scrying artifact`);
    else if (!artifactUsable(ctx.state, a, ctx.nationId)) errors.push(`${a.name} will not serve our allegiance`);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const hex = str(order.params.hexId);
    const a = ctx.state.artifacts[str(order.params.artifactId)]!;
    const seen = recordArea(ctx.state, ctx.nationId, hex, ctx.rules.magic.scrying.radius, ctx.rules, { source: 'magic', details: true, includeHidden: false });
    return { success: true, text: `scried ${hexLabel(hex)} and its surroundings with ${a.name} (${seen.length} hexes, see Intel; ${distanceIds(ctx.character.hex, hex)} hexes away).`, hexes: seen };
  },
};

const pickUpArtifact: OrderDefinition = {
  code: 'pick_up_artifact',
  phase: 'mage',
  priority: -10,
  name: 'Pick Up Artifact',
  description: 'Take an artifact lying openly in the character\'s hex. Hidden ones need Find Artifact.',
  experience: null,
  params: [{ name: 'artifactId', type: 'artifactId', label: 'Artifact' }],
  validate(ctx, order) {
    const a = ctx.state.artifacts[str(order.params.artifactId)];
    if (!a) return [];
    if (a.location.kind !== 'hex' || a.location.hex !== ctx.character.hex || a.hidden) return [`${a.name} is not lying at ${hexLabel(ctx.character.hex)}`];
    return canCarryMore(ctx, ctx.character.id);
  },
  execute(ctx, order): OrderResult {
    const a = ctx.state.artifacts[str(order.params.artifactId)]!;
    takeArtifact(ctx.character, a, ctx.rules.magic.maxArtifactsPerCharacter);
    return { success: true, text: `picked up ${a.name}.`, data: { artifactId: a.id } };
  },
};

const ownArtifactCheck = (ctx: OrderValidationContext, id: string): string[] => {
  const a = ctx.state.artifacts[id];
  if (!a) return [];
  return ctx.character.artifacts.includes(id) ? [] : [`${ctx.character.name} does not carry ${a.name}`];
};

const transferArtifact: OrderDefinition = {
  code: 'transfer_artifact',
  phase: 'mage',
  priority: -5,
  name: 'Transfer Artifact',
  description: 'Automatic. Give a carried artifact to another of our characters in the same hex.',
  experience: null,
  allowDuplicate: true,
  params: [
    { name: 'artifactId', type: 'artifactId', label: 'Artifact' },
    { name: 'characterId', type: 'characterId', owner: 'own', label: 'Recipient' },
  ],
  validate(ctx, order) {
    const errors = ownArtifactCheck(ctx, str(order.params.artifactId));
    const to = ctx.state.characters[str(order.params.characterId)];
    if (!to) return errors;
    if (to.id === ctx.character.id) errors.push('cannot give an artifact to oneself');
    else if (to.status !== 'active' && to.status !== 'hidden') errors.push(`${to.name} cannot receive it`);
    else if (to.hex !== ctx.character.hex) errors.push(`${to.name} is not at ${hexLabel(ctx.character.hex)}`);
    else errors.push(...canCarryMore(ctx, to.id));
    return errors;
  },
  execute(ctx, order): OrderResult {
    const a = ctx.state.artifacts[str(order.params.artifactId)]!;
    const to = ctx.state.characters[str(order.params.characterId)]!;
    ctx.character.artifacts = ctx.character.artifacts.filter((x) => x !== a.id);
    to.artifacts.push(a.id);
    a.location = { kind: 'character', characterId: to.id };
    return { success: true, text: `gave ${a.name} to ${to.name}.`, data: { artifactId: a.id, to: to.id } };
  },
};

const dropArtifact: OrderDefinition = {
  code: 'drop_artifact',
  phase: 'mage',
  name: 'Drop Artifact',
  description: 'Automatic. Hide a carried artifact in this hex. Recovering it takes Find Artifact, which is easy for the nation that hid it.',
  experience: null,
  allowDuplicate: true,
  params: [{ name: 'artifactId', type: 'artifactId', label: 'Artifact' }],
  validate(ctx, order) {
    return ownArtifactCheck(ctx, str(order.params.artifactId));
  },
  execute(ctx, order): OrderResult {
    const a = ctx.state.artifacts[str(order.params.artifactId)]!;
    ctx.character.artifacts = ctx.character.artifacts.filter((x) => x !== a.id);
    a.location = { kind: 'hex', hex: ctx.character.hex };
    a.hidden = true;
    a.droppedBy = ctx.nationId;
    delete a.guard;
    return { success: true, text: `left ${a.name} at ${hexLabel(ctx.character.hex)}.`, data: { artifactId: a.id } };
  },
};

const useHidingArtifact: OrderDefinition = {
  code: 'use_hiding_artifact',
  phase: 'postCombat',
  name: 'Use Hiding Artifact',
  description: 'Automatic. Use the Mantle of Doriath to hide the population centre here. The one it hid before becomes visible again.',
  params: [{ name: 'artifactId', type: 'artifactId', label: 'Hiding artifact' }],
  experience: null,
  validate(ctx, order) {
    const id = str(order.params.artifactId);
    const artifact = ctx.state.artifacts[id];
    if (!artifact || id !== 'ja041') return ['Requires the Mantle of Doriath (41).'];
    const errors = ownArtifactCheck(ctx, id);
    const nation = ctx.state.nations[ctx.nationId]!;
    if (artifact.alignment !== (nation.committedAlliance ?? nation.alliance)) errors.push('The Mantle requires matching allegiance.');
    const pc = pcAt(ctx.state, ctx.character.hex);
    if (!pc || (pc.hidden && pc.nationId !== ctx.nationId)) errors.push('No visible population centre here.');
    else if (pc.hidden) errors.push('This population centre is already hidden.');
    return errors;
  },
  execute(ctx) {
    const mantle = ctx.state.artifacts.ja041!;
    const pc = pcAt(ctx.state, ctx.character.hex)!;
    const previous = mantle.hiddenPcId && ctx.state.pcs[mantle.hiddenPcId];
    if (previous) previous.hidden = false;
    pc.hidden = true;
    mantle.hiddenPcId = pc.id;
    return { success: true, text: `hid ${pc.name} with the Mantle of Doriath.`, hexes: [pc.hex] };
  },
};

const prentice: OrderDefinition = {
  code: 'prentice_magery', phase: 'mage', name: 'Prentice Magery',
  description: 'Automatic. Study at one of your settlements to gain 1-5 mage rank.',
  requiredRank: { kind: 'mage', min: 1 }, params: [], experience: null,
  validate({ state, character, nationId, rules }) {
    if (pcAt(state,character.hex)?.nationId !== nationId) return ['Requires a settlement of your nation'];
    return character.ranks.mage >= rules.characters.maxRank ? ['Mage rank is already at maximum'] : [];
  },
  execute({ character, rules, rng }) {
    const gain = Math.min(rules.characters.maxRank - character.ranks.mage, rng.int(1,5));
    character.ranks.mage += gain;
    return { success: true, text: 'Studied magic and gained ' + gain + ' mage ranks.' };
  },
};

export const magicModule: EngineModule = {
  id: 'magic',
  orders: [prentice, castSpell, researchSpell, findArtifact, useScryingArtifact, pickUpArtifact, transferArtifact, dropArtifact, useHidingArtifact],
};
