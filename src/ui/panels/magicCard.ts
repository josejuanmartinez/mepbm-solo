/** Hover card of a spell or an artifact: its living picture on the left, what it does on the right. */
import { spellLevel, spellRank } from '../../engine/arcana';
import type { Artifact, Character, Effect, GameState, RulesConfig, Spell } from '../../engine/types';
import { icon, RANK_ICONS, type IconName } from '../icons';
import { artifactKnown, effectHint, effectText } from '../logic/effectText';
import { relicLook, type Model } from '../logic/relicLook';
import { cardTip } from '../tooltip';
import { h } from './dom';
import { artifactArt, spellArt } from './magicArt';
import { appendValues } from './resultLine';

export interface Note { text: string; tone?: 'good' | 'bad' }
type Notes = (Note | null | undefined | false)[];

export function effectGlyph(e: Effect): IconName {
  switch (e.type) {
    case 'rankBonus': return RANK_ICONS[e.rank];
    case 'combatBonus': case 'battleTactic': return 'swords';
    case 'defenseBonus': case 'protection': return 'shield';
    case 'combatPoints': return e.side === 'defense' ? 'shield' : 'swords';
    case 'stealthBonus': return 'stealth';
    case 'challengeBonus': return 'challenge';
    case 'grantSpell': return 'mage';
    case 'spellAccess': case 'lore': return 'book';
    case 'openSeas': return 'anchor';
    case 'hidePc': return 'stealth';
    case 'victory': return 'crown';
    case 'heal': return 'heart';
    case 'curse': return 'skull';
    case 'scry': case 'scrying': return 'palantir';
    case 'revealProduction': case 'revealHidden': return 'eye';
    case 'teleport': return 'boot';
    case 'loyaltyChange': return 'loyalty';
    case 'moraleChange': case 'battleMorale': return 'flag';
    case 'locateArtifact': return 'artifact';
    case 'conjure': return 'mounts';
    default: return 'mage';
  }
}

const MODEL_NAMES: Partial<Record<Model, string>> = { broken: 'broken sword', orb: 'seeing stone', plate: 'armour', trident: 'trident', tablets: 'stone tablets' };
const SIDES = { neutral: 'no alignment', free: 'Free Peoples', dark: 'Dark Servants' } as const;
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function card(cls: string, art: HTMLCanvasElement, name: string, kind: string, effects: [IconName, string][], notes: Notes): HTMLElement {
  const text = (tag: 'div' | 'span', c: string, value: string) => { const el = h(tag, c); appendValues(el, value, false, true); return el; };
  return h('div', 'magic-card ' + cls, h('div', 'mc-art', art), h('div', 'mc-body',
    h('div', 'mc-name', name), h('div', 'mc-kind', kind),
    h('ul', 'mc-effects', ...(effects.length ? effects.map(([g, t]) => h('li', '', icon(g), h('span', '', t))) : [h('li', '', icon('help'), h('span', '', 'No known power'))])),
    ...notes.map((n) => n && text('div', 'mc-note ' + (n.tone ?? ''), n.text))));
}
const plain = (name: string, kind: string, effects: [IconName, string][], notes: Notes) =>
  [`${name} (${kind})`, ...effects.map(([, t]) => t), ...notes.flatMap((n) => (n ? [n.text] : []))].join('\n');

function artifactParts(state: GameState, a: Artifact, notes: Notes) {
  const { model } = relicLook(a), kind = sentence(MODEL_NAMES[model] ?? model) + ', ' + SIDES[a.alignment];
  // Exact figures only for what we carry or have researched; otherwise just the kind of power.
  const known = artifactKnown(state, a);
  const effects = a.effects.filter((e) => !('amount' in e) || e.amount !== 0).map((e): [IconName, string] => [effectGlyph(e), sentence((known ? effectText : effectHint)(state, e))]);
  const all: Notes = [
    a.usableBy?.length ? { text: `Usable only by ${a.usableBy.map((u) => (u === 'neutral' ? 'neutrals' : SIDES[u])).join(' and ')}.` } : null,
    a.requiredRank ? { text: known ? `Holder needs ${a.requiredRank.kind} ${a.requiredRank.min}.` : `Holder needs ${a.requiredRank.kind} rank.` } : null, ...notes,
    known || !effects.length ? null : { text: 'Cast Research Artifact to learn more.' }];
  return { text: plain(a.name, kind, effects, all), build: () => card('artifact', artifactArt(a), a.name, kind, effects, all) };
}
export function artifactTip(el: HTMLElement, state: GameState, a: Artifact, notes: Notes = []): void {
  const { text, build } = artifactParts(state, a, notes);
  cardTip(el, text, build);
}
/** The card itself, for pages that show it outright. */
export const artifactCard = (state: GameState, a: Artifact, notes: Notes = []): HTMLElement => artifactParts(state, a, notes).build();

function spellParts(state: GameState, s: Spell, caster: Character | undefined, rules: RulesConfig | undefined, notes: Notes) {
  const kind = [s.list ?? sentence(s.school), s.difficulty].filter(Boolean).join(', ');
  const effects = s.effects.map((e): [IconName, string] => [effectGlyph(e), sentence(effectText(state, e))]);
  const cost = [s.cost?.gold ? `${s.cost.gold} gold` : '', s.cost?.health ? `${s.cost.health} health` : ''].filter(Boolean).join(' and ');
  const all: Notes = [
    caster && rules && caster.spells.includes(s.id) ? { text: `Level ${spellLevel(caster, s.id, rules)}, proficiency ${spellRank(caster, s.id)}%`, tone: 'good' } : null,
    cost ? { text: `Costs ${cost}` } : null, ...notes];
  return { text: plain(s.name, kind, effects, all), build: () => card('spell', spellArt(s), s.name, kind, effects, all) };
}
/** With a caster who knows the spell, the card also tells their level and proficiency. */
export function spellTip(el: HTMLElement, state: GameState, s: Spell, caster?: Character, rules?: RulesConfig, notes: Notes = []): void {
  const { text, build } = spellParts(state, s, caster, rules, notes);
  cardTip(el, text, build);
}
export const spellCard = (state: GameState, s: Spell): HTMLElement => spellParts(state, s, undefined, undefined, []).build();

/** A name with its card, for lists. */
export function artifactChip(state: GameState, a: Artifact): HTMLElement {
  const el = h('span', 'spell-chip artifact-chip', icon('chest', 'sm'), a.name); artifactTip(el, state, a); return el;
}
export function spellChip(state: GameState, s: Spell, caster?: Character, rules?: RulesConfig): HTMLElement {
  const el = h('span', 'spell-chip', icon('mage', 'sm'), s.name); spellTip(el, state, s, caster, rules); return el;
}
