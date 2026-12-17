/**
 * Mage orders and artifact handling (phase 4 "mage"). Numbers: rules.magic (DATA_SCHEMA.md).
 *
 *   cast_spell {spellId, characterId?, pcId?, armyId?, hexId?, nationId?, artifactId?}
 *       The caster must know the spell (learned, or granted by a usable artifact) and have the
 *       spell's requiredRank (effective rank, artifact bonuses count). Gold and health costs are
 *       paid on every attempt. Chance = successBase + (rank - required) * rankFactor, clamped
 *       to [minChance, maxChance]; curses are reduced by the target's protection. On success every
 *       effect is applied by effects.ts executeEffect (targets validated by validateEffectTarget).
 *       Experience goes to the spell's rank kind.
 *   research_spell {spellId}   learn a learnable spell whose requiredRank the character meets.
 *       Chance = research.base + (rank - required) * research.rankFactor (+ sameSchoolBonus when the
 *       character already knows a spell of that school = research category). Costs research.costGold on success.
 *   locate_artifact {artifactId}  chance locate.base + mage * locate.rankFactor; reports where it is.
 *   pick_up_artifact {artifactId}        take an artifact lying in the character's hex.
 *   transfer_artifact {artifactId, characterId}  give a carried artifact to an own character in the same hex.
 *   drop_artifact {artifactId}           leave a carried artifact in the hex.
 * Artifacts' passive effects apply automatically (effects.ts characterEffects); at most
 * rules.magic.maxArtifactsPerCharacter per character.
 */
import { artifactLocation, effectiveRank, executeEffect, knownSpells, protectionOf, validateEffectTarget, type EffectTarget } from '../effects';
import { hexLabel } from '../hex';
import { actionChance, applyProtection, clampChance } from '../odds';
import { RULES } from '../rules';
import type { Order, OrderParamSpec, Spell } from '../types';
import type { EngineModule, OrderDefinition, OrderResult, OrderValidationContext } from './registry';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const M = RULES.magic;

const TARGET_PARAMS: OrderParamSpec[] = [
  { name: 'characterId', type: 'characterId', optional: true, label: 'Target character' },
  { name: 'pcId', type: 'pcId', optional: true, label: 'Target population center' },
  { name: 'armyId', type: 'armyId', optional: true, label: 'Target army' },
  { name: 'hexId', type: 'hexId', optional: true, label: 'Target hex' },
  { name: 'nationId', type: 'nationId', optional: true, label: 'Target nation' },
  { name: 'artifactId', type: 'artifactId', optional: true, label: 'Target artifact' },
];

function targetOf(order: Order): EffectTarget {
  const t: EffectTarget = {};
  for (const k of ['characterId', 'pcId', 'armyId', 'hexId', 'nationId', 'artifactId'] as const) {
    const v = str(order.params[k]);
    if (v) t[k] = v;
  }
  return t;
}

/** Cast chance of a spell for a character (before target protection). */
export function castChance(ctx: Pick<OrderValidationContext, 'state' | 'rules' | 'character'>, spell: Spell): number {
  const m = ctx.rules.magic;
  const r = effectiveRank(ctx.state, ctx.character, spell.requiredRank.kind);
  return clampChance(spell.successBase + (r - spell.requiredRank.min) * m.rankFactor, m.minChance, m.maxChance);
}

const castSpell: OrderDefinition = {
  code: 'cast_spell',
  phase: 'mage',
  name: 'Cast Spell',
  description: 'Cast a known spell. Give the target the spell needs (character, population center, army, hex, nation or artifact). Gold and health costs are paid even if the spell fails.',
  params: [{ name: 'spellId', type: 'spellId', label: 'Spell' }, ...TARGET_PARAMS],
  allowDuplicate: true,
  validate(ctx, order) {
    const spell = ctx.state.spells[str(order.params.spellId)];
    if (!spell) return [];
    const c = ctx.character;
    const errors: string[] = [];
    if (!knownSpells(ctx.state, c).includes(spell.id)) errors.push(`${c.name} does not know ${spell.name}`);
    const r = effectiveRank(ctx.state, c, spell.requiredRank.kind);
    if (r < spell.requiredRank.min) errors.push(`${spell.name} needs ${spell.requiredRank.kind} rank ${spell.requiredRank.min} (has ${r})`);
    if (ctx.state.nations[ctx.nationId]!.gold < spell.cost.gold) errors.push(`costs ${spell.cost.gold} gold`);
    if (spell.cost.health > 0 && c.health <= spell.cost.health) errors.push(`${c.name} is too weak (needs more than ${spell.cost.health} health)`);
    if (errors.length > 0) return errors;
    const t = targetOf(order);
    for (const e of spell.effects) errors.push(...validateEffectTarget(ctx.state, ctx.rules, c, e, t));
    return [...new Set(errors)];
  },
  execute(ctx, order): OrderResult {
    const spell = ctx.state.spells[str(order.params.spellId)]!;
    const c = ctx.character;
    const t = targetOf(order);
    ctx.state.nations[ctx.nationId]!.gold -= spell.cost.gold;
    c.health -= spell.cost.health;
    let p = castChance(ctx, spell);
    const victim = t.characterId ? ctx.state.characters[t.characterId] : undefined;
    if (victim && spell.effects.some((e) => e.type === 'curse')) p = applyProtection(p, protectionOf(ctx.state, victim));
    const paid = `${spell.cost.gold ? ` ${spell.cost.gold} gold` : ''}${spell.cost.health ? ` ${spell.cost.health} health` : ''}`;
    if (!ctx.rng.chance(p)) {
      return { success: false, text: `${spell.name} failed (chance ${p}%${paid ? `, paid${paid}` : ''}).`, charge: false, data: { chance: p, spellId: spell.id } };
    }
    const outcomes = spell.effects.map((e) => executeEffect(ctx, c, e, t, spell.id));
    return {
      success: true,
      text: `${spell.name}: ${outcomes.map((o) => o.text).join('; ')} (chance ${p}%).`,
      hexes: [...new Set([c.hex, ...outcomes.flatMap((o) => o.hexes)])],
      charge: false,
      experience: spell.requiredRank.kind,
      data: { chance: p, spellId: spell.id },
    };
  },
};

const researchSpell: OrderDefinition = {
  code: 'research_spell',
  phase: 'mage',
  name: 'Research Spell',
  description: 'Study to learn a new spell (it must be learnable and the character must have its required rank). Knowing a spell of the same school helps.',
  requiredRank: { kind: 'mage', min: M.research.minRank },
  cost: (rules) => rules.magic.research.costGold,
  params: [{ name: 'spellId', type: 'spellId', label: 'Spell' }],
  validate({ state, character }, order) {
    const spell = state.spells[str(order.params.spellId)];
    if (!spell) return [];
    const errors: string[] = [];
    if (!spell.learnable) errors.push(`${spell.name} cannot be learned by research`);
    if (character.spells.includes(spell.id)) errors.push(`${character.name} already knows ${spell.name}`);
    const r = effectiveRank(state, character, spell.requiredRank.kind);
    if (r < spell.requiredRank.min) errors.push(`${spell.name} needs ${spell.requiredRank.kind} rank ${spell.requiredRank.min} (has ${r})`);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const spell = ctx.state.spells[str(order.params.spellId)]!;
    const c = ctx.character;
    const m = ctx.rules.magic;
    const sameSchool = c.spells.some((s) => ctx.state.spells[s]?.school === spell.school);
    const r = effectiveRank(ctx.state, c, spell.requiredRank.kind) - spell.requiredRank.min;
    const p = actionChance(m.research.base, r, m.research.rankFactor, 0, m.minChance, m.maxChance, sameSchool ? m.research.sameSchoolBonus : 0);
    if (!ctx.rng.chance(p)) return { success: false, text: `research into ${spell.name} (${spell.school}) made no progress (chance ${p}%).`, data: { chance: p } };
    c.spells.push(spell.id);
    return { success: true, text: `learned ${spell.name} (${spell.school}; chance ${p}%).`, experience: spell.requiredRank.kind, data: { chance: p, spellId: spell.id } };
  },
};

const locateArtifact: OrderDefinition = {
  code: 'locate_artifact',
  phase: 'mage',
  name: 'Locate Artifact',
  description: 'Use divination to find where an artifact is.',
  requiredRank: { kind: 'mage', min: M.locate.minRank },
  params: [{ name: 'artifactId', type: 'artifactId', label: 'Artifact' }],
  execute(ctx, order): OrderResult {
    const a = ctx.state.artifacts[str(order.params.artifactId)]!;
    const m = ctx.rules.magic;
    const p = actionChance(m.locate.base, effectiveRank(ctx.state, ctx.character, 'mage'), m.locate.rankFactor, 0, m.minChance, m.maxChance);
    if (!ctx.rng.chance(p)) return { success: false, text: `the visions of ${a.name} stayed clouded (chance ${p}%).`, data: { chance: p } };
    const loc = artifactLocation(ctx.state, a);
    return { success: true, text: `${loc.text} (chance ${p}%).`, hexes: loc.hex ? [loc.hex] : [ctx.character.hex], data: { chance: p, artifactId: a.id, hex: loc.hex ?? null } };
  },
};

function canCarryMore(ctx: OrderValidationContext, holderId: string): string[] {
  const h = ctx.state.characters[holderId]!;
  return h.artifacts.length >= ctx.rules.magic.maxArtifactsPerCharacter ? [`${h.name} cannot carry more than ${ctx.rules.magic.maxArtifactsPerCharacter} artifacts`] : [];
}

const pickUpArtifact: OrderDefinition = {
  code: 'pick_up_artifact',
  phase: 'mage',
  priority: -10,
  name: 'Pick Up Artifact',
  description: 'Take an artifact lying in the character\'s hex.',
  experience: null,
  params: [{ name: 'artifactId', type: 'artifactId', label: 'Artifact' }],
  validate(ctx, order) {
    const a = ctx.state.artifacts[str(order.params.artifactId)];
    if (!a) return [];
    if (a.location.kind !== 'hex' || a.location.hex !== ctx.character.hex) return [`${a.name} is not lying at ${hexLabel(ctx.character.hex)}`];
    return canCarryMore(ctx, ctx.character.id);
  },
  execute(ctx, order): OrderResult {
    const a = ctx.state.artifacts[str(order.params.artifactId)]!;
    a.location = { kind: 'character', characterId: ctx.character.id };
    ctx.character.artifacts.push(a.id);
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
  description: 'Give a carried artifact to another of our characters in the same hex.',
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
  description: 'Leave a carried artifact in the current hex.',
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
    return { success: true, text: `left ${a.name} at ${hexLabel(ctx.character.hex)}.`, data: { artifactId: a.id } };
  },
};

export const magicModule: EngineModule = {
  id: 'magic',
  orders: [castSpell, researchSpell, locateArtifact, pickUpArtifact, transferArtifact, dropArtifact],
};
