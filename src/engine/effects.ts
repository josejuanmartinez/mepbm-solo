/**
 * The F2 effect schema in action.
 *
 * Passive effects: artifacts a character holds count only if the holder's nation
 * may use them (`usableBy` against the nation's alliance, or its committed side
 * for neutrals) and the holder meets `requiredRank` (base ranks, without bonuses).
 * Spell buffs (`Character.buffs`) count while `state.turn <= untilTurn`.
 *
 * Active effects (spells): `validateEffectTarget` checks a cast's target for one
 * effect, `executeEffect` applies it. Every effect type is handled generically:
 *   rankBonus, combatBonus, defenseBonus, stealthBonus, challengeBonus, protection
 *                  -> temporary buff on the target character (own; default the caster)
 *                     for rules.magic.buffDuration turns
 *   heal           -> +amount health to an own character (default the caster)
 *   curse          -> -damage health to a foreign character (may kill)
 *   scry           -> hex/pc/character within `range`: intel snapshot + report; nation: overview
 *   revealHidden   -> intel snapshots incl. hidden PCs/characters within `range`
 *                     (rules.magic.revealExposes: revealed foreign characters lose hidden status)
 *   teleport       -> caster moves to a land hex within `range`
 *   loyaltyChange  -> target PC loyalty +/- amount
 *   moraleChange   -> target army morale +/- amount
 *   grantSpell     -> target own character learns the spell
 *   locateArtifact -> report where an artifact is
 * Character/PC/army targets must be within rules.magic.targetRange of the caster.
 */
import { pcProduction } from './economy';
import { RESOURCE_KINDS, isWater } from './types';
import { killCharacter } from './combat';
import { distanceIds, hexLabel, neighborIds } from './hex';
import { addTroops } from './army';
import { addStores } from './stores';
import { creditKill } from './ivc';
import { artifactPower, learnSpell } from './arcana';
import { SCRATCH_ORDERS } from './orders/registry';
import { rememberCharacter } from './detection';
import { approxTroops, describeSnapshot, recordArea, recordIntel, snapshotHex } from './intel';
import type { TurnContext } from './orders/registry';
import { armyTroopCount, capitalOf, nationName, pcAt } from './state';
import type { Army, Artifact, Character, Effect, EffectType, GameState, HexId, LoreKind, NationId, RankKind, RulesConfig, Spell, SpellDifficulty, SpellId } from './types';
import type { Rng } from './rng';
import { spellCategory } from './orders/registry';
import { artifactUsable } from './arcana';

/** Effect types applied as temporary buffs when cast. */
export const BUFF_EFFECT_TYPES: readonly EffectType[] = ['rankBonus', 'combatBonus', 'defenseBonus', 'stealthBonus', 'challengeBonus', 'protection'];

/** Effects of all usable artifacts the character holds, plus active spell buffs. */
/** Can this character draw on the artifact's powers at all (alignment, required rank)? */
function artifactWorks(state: GameState, c: Character, id: string): boolean {
  const a = state.artifacts[id];
  // rulebook: an aligned artifact only works for characters of nations of that allegiance
  return !!a && artifactUsable(state, a, c.nationId) && !(a.requiredRank && (c.ranks[a.requiredRank.kind] ?? 0) < a.requiredRank.min);
}

/** Combat bonus of a carried artifact (0 if it is no weapon). */
export function weaponPower(state: GameState, id: string): number {
  return Math.max(0, ...(state.artifacts[id]?.effects ?? []).map((e) => (e.type === 'combatBonus' ? e.amount : 0)));
}

/** The weapon a character fights with: the chosen one while carried and usable, else the strongest usable. */
export function wieldedWeapon(state: GameState, c: Character): string | undefined {
  const weapons = c.artifacts.filter((id) => weaponPower(state, id) > 0 && artifactWorks(state, c, id));
  if (c.weaponId && weapons.includes(c.weaponId)) return c.weaponId;
  return weapons.sort((x, y) => weaponPower(state, y) - weaponPower(state, x) || (x < y ? -1 : 1))[0];
}

export function characterEffects(state: GameState, c: Character): Effect[] {
  const out: Effect[] = [];
  const weapon = wieldedWeapon(state, c);
  for (const id of c.artifacts) {
    const a = state.artifacts[id];
    if (!a || !artifactWorks(state, c, id)) continue;
    // rulebook: only one combat artifact is in use at a time; the others' combat bonus sleeps
    out.push(...(id === weapon ? a.effects : a.effects.filter((e) => e.type !== 'combatBonus')));
  }
  for (const b of c.buffs ?? []) if (b.untilTurn >= state.turn) out.push(...b.effects);
  return out;
}

/** Sum of `amount` over effects of one type (combatBonus, defenseBonus, challengeBonus, ...). */
export function sumEffect(effects: readonly Effect[], type: EffectType): number {
  let n = 0;
  for (const e of effects) if (e.type === type && 'amount' in e) n += e.amount;
  return n;
}

/** Rank including artifact/buff rankBonus effects. */
export function effectiveRank(state: GameState, c: Character, kind: RankKind): number {
  let r = c.ranks[kind] ?? 0;
  // rulebook: an artifact cannot raise a skill rank of 0
  if (r <= 0) return 0;
  for (const e of characterEffects(state, c)) if (e.type === 'rankBonus' && e.rank === kind) r += e.amount;
  return r;
}

/** Stealth including stealthBonus effects. */
export function effectiveStealth(state: GameState, c: Character): number {
  return c.stealth + sumEffect(characterEffects(state, c), 'stealthBonus');
}

/** Protection percent (0..100) against hostile agent actions and curses. */
export function protectionOf(state: GameState, c: Character): number {
  return Math.max(0, Math.min(100, sumEffect(characterEffects(state, c), 'protection')));
}

/** Spells the character can cast: learned ones plus those granted by usable artifacts. */
export function knownSpells(state: GameState, c: Character): SpellId[] {
  const out = new Set(c.spells);
  for (const e of characterEffects(state, c)) if (e.type === 'grantSpell') out.add(e.spellId);
  return [...out].filter((id) => state.spells[id]).sort();
}

const DIFFICULTY_ORDER: SpellDifficulty[] = ['easy', 'average', 'hard'];

/** Research difficulty of a spell (explicit, else from its required rank). */
export function spellDifficulty(spell: Spell): SpellDifficulty {
  if (spell.difficulty) return spell.difficulty;
  const min = spell.requiredRank.min;
  return min <= 15 ? 'easy' : min <= 30 ? 'average' : 'hard';
}

/**
 * Research prerequisite (spell hierarchy): an average spell needs a known easy or
 * average spell of the same list, a hard one an average or hard spell. Lists
 * without playable spells of the lower step need nothing. Returns an error or null.
 */
export function spellPrerequisite(state: GameState, known: readonly SpellId[], spell: Spell): string | null {
  const level = DIFFICULTY_ORDER.indexOf(spellDifficulty(spell));
  if (!spell.list || level <= 0) return null;
  const list = Object.values(state.spells).filter((s) => s.list === spell.list && s.id !== spell.id);
  const needed = list.filter((s) => DIFFICULTY_ORDER.indexOf(spellDifficulty(s)) >= level - 1 && DIFFICULTY_ORDER.indexOf(spellDifficulty(s)) <= level);
  if (!list.some((s) => DIFFICULTY_ORDER.indexOf(spellDifficulty(s)) === level - 1)) return null;
  if (needed.some((s) => known.includes(s.id))) return null;
  const names = needed.sort((a, b) => DIFFICULTY_ORDER.indexOf(spellDifficulty(a)) - DIFFICULTY_ORDER.indexOf(spellDifficulty(b)) || a.name.localeCompare(b.name)).map((s) => s.name);
  return `learn one of these first: ${names.join(', ')}`;
}

/**
 * Spells a new mage starts with: one per `rules.magic.startingSpellRankStep` mage
 * rank, each from a different category, chosen at random among learnable easy
 * spells (the bottom of each list's hierarchy) the rank allows. Lost spells only when the nation's
 * abilities open them, and never a spell of the other allegiance.
 */
export function pickStartingSpells(spells: Record<SpellId, Spell>, mageRank: number, rng: Rng, rules: RulesConfig, nation: { side?: string | null; lostSpells?: readonly number[] } = {}): SpellId[] {
  const count = Math.floor(mageRank / Math.max(1, rules.magic.startingSpellRankStep));
  if (count <= 0) return [];
  const byCategory = new Map<string, Spell[]>();
  for (const s of Object.values(spells).sort((a, b) => a.id.localeCompare(b.id))) {
    if (!s.learnable || s.requiredRank.kind !== 'mage' || s.requiredRank.min > mageRank || spellDifficulty(s) !== 'easy') continue;
    if (s.lost && !(s.number !== undefined && nation.lostSpells?.includes(s.number))) continue;
    if (s.alignment && s.alignment !== nation.side) continue;
    const cat = spellCategory(s);
    byCategory.set(cat, [...(byCategory.get(cat) ?? []), s]);
  }
  const cats = rng.shuffle([...byCategory.keys()].sort());
  return cats.slice(0, count).map((cat) => rng.pick(byCategory.get(cat)!).id);
}

/** Where an artifact is, as report text (plus the hex if known). `radius` > 0 blurs the hex. */
export function artifactLocation(state: GameState, a: Artifact, radius = 0, rng?: Rng): { text: string; hex?: HexId } {
  const loc = a.location;
  let hex: HexId | undefined;
  let held = '';
  if (loc.kind === 'character') {
    const h = state.characters[loc.characterId];
    if (h) {
      hex = h.hex;
      held = radius > 0 ? ', carried by a character' : `, held by ${h.name} (${nationName(state, h.nationId)})`;
    }
  } else if (loc.kind === 'hex') {
    hex = loc.hex;
    held = a.hidden ? ', secreted and not held' : ', lying unheld';
  }
  if (!hex) return { text: `${a.name} cannot be found anywhere` };
  if (radius > 0 && rng) {
    const near = [hex, ...neighborIds(hex).filter((h) => state.hexes[h])];
    const shown = rng.pick(near);
    return { text: `${a.name} is within ${radius} hex of ${hexLabel(shown)}${held}`, hex: shown };
  }
  return { text: `${a.name} is at ${hexLabel(hex)}${held}`, hex };
}

/** Possible targets of a cast (all optional; which are needed depends on the effects). */
export interface EffectTarget {
  material?: string;
  characterId?: string;
  pcId?: string;
  armyId?: string;
  hexId?: string;
  nationId?: string;
  artifactId?: string;
  alliance?: string;
  amount?: number;
}

const isOwnTargetType = (t: EffectType): boolean => BUFF_EFFECT_TYPES.includes(t) || t === 'grantSpell';
const COMBAT_TYPES: readonly EffectType[] = ['combatPoints', 'battleMorale', 'battleTactic'];

/** Does the character lead an army or a company (cannot use movement magic)? */
function leadsForce(state: GameState, c: Character): string | null {
  const army = c.armyId ? state.armies[c.armyId] : undefined;
  if (army && army.commanderId === c.id) return `${c.name} commands ${army.name}`;
  if (c.companyLeaderId === c.id && Object.values(state.characters).some((o) => o.id !== c.id && o.companyLeaderId === c.id)) return `${c.name} leads a company`;
  return null;
}

/** The commander's army (current) for divinations. */
function commandedArmyOf(state: GameState, characterId: string | undefined): Army | undefined {
  const c = characterId ? state.characters[characterId] : undefined;
  if (!c) return undefined;
  return Object.values(state.armies).find((a) => a.commanderId === c.id);
}

/** Errors for casting `effect` at `t` (empty = ok). */
export function validateEffectTarget(state: GameState, rules: RulesConfig, caster: Character, effect: Effect, t: EffectTarget): string[] {
  const range = rules.magic.targetRange;
  const far = (hex: HexId, max: number): boolean => distanceIds(caster.hex, hex) > max;
  const needChar = (): Character | string => {
    const c = t.characterId ? state.characters[t.characterId] : undefined;
    if (!c) return 'a target character is required';
    if (c.status === 'dead') return `${c.name} is dead`;
    return c;
  };
  if (isOwnTargetType(effect.type)) {
    const target = state.characters[t.characterId ?? caster.id];
    if (!target) return [`no such character`];
    if (target.nationId !== caster.nationId) return [`${target.name} is not our character`];
    if (target.status === 'dead' || target.status === 'captive') return [`${target.name} cannot be reached`];
    if (far(target.hex, range)) return [`${target.name} is more than ${range} hexes away`];
    return [];
  }
  if (COMBAT_TYPES.includes(effect.type)) {
    return caster.armyId && state.armies[caster.armyId] ? [] : [`${caster.name} must be with an army to cast a combat spell`];
  }
  switch (effect.type) {
    case 'heal': {
      const target = state.characters[t.characterId ?? caster.id];
      if (!target || target.status === 'dead') return ['a living target character is required'];
      return target.hex === caster.hex ? [] : [`${target.name} is not at ${hexLabel(caster.hex)}`];
    }
    case 'curse': {
      const target = needChar();
      if (typeof target === 'string') return [target];
      if (target.nationId === caster.nationId) return [`${target.name} is our own character`];
      if (target.status !== 'active') return [`${target.name} cannot be targeted`];
      const reach = effect.range ?? 0;
      return far(target.hex, reach) ? [reach === 0 ? `${target.name} is not at ${hexLabel(caster.hex)}` : `${target.name} is more than ${reach} hex away`] : [];
    }
    case 'scry': {
      if (effect.target === 'nation') return t.nationId && state.nations[t.nationId] ? [] : ['a target nation is required'];
      if (effect.target === 'hex' || effect.target === 'area') {
        if (!t.hexId || !state.hexes[t.hexId]) return ['a target hex is required'];
        return far(t.hexId, effect.range) ? [`${hexLabel(t.hexId)} is more than ${effect.range} hexes away`] : [];
      }
      if (effect.target === 'pc') {
        const hex = t.pcId ? state.pcs[t.pcId]?.hex : t.hexId;
        if (!hex || !state.hexes[hex]) return ['a target population center or hex is required'];
        return far(hex, effect.range) ? [`${hexLabel(hex)} is more than ${effect.range} hexes away`] : [];
      }
      const c = needChar();
      if (typeof c === 'string') return [c];
      return effect.range > 0 && far(c.hex, effect.range) ? [`${c.name} is more than ${effect.range} hexes away`] : [];
    }
    case 'revealProduction':
      return [...RESOURCE_KINDS, 'gold'].includes(t.material ?? '') ? [] : ['a material is required'];
    case 'revealHidden':
      return [];
    case 'teleport': {
      const lead = leadsForce(state, caster);
      if (lead) return [`${lead} and cannot use movement magic`];
      if (isWater(state.hexes[caster.hex]!.terrain)) return ['movement magic cannot be cast from a water hex'];
      const to = effect.to ?? 'any';
      if (to === 'capital') return capitalOf(state, caster.nationId) ? [] : ['our nation has no capital'];
      if (!t.hexId || !state.hexes[t.hexId]) return ['a destination hex is required'];
      const d = distanceIds(caster.hex, t.hexId);
      if (d === 0) return ['the destination is the current hex'];
      const dest = state.hexes[t.hexId]!;
      if (isWater(dest.terrain) || rules.movement.characterCost[dest.terrain] === null) return [`cannot travel by magic onto ${dest.terrain}`];
      if (to === 'any') return effect.range > 0 && d > effect.range ? [`${hexLabel(t.hexId)} is more than ${effect.range} hexes away`] : [];
      const pc = pcAt(state, t.hexId);
      if (!pc || pc.nationId !== caster.nationId) return [`${hexLabel(t.hexId)} has no population center of ours`];
      if (to === 'majorTown' && pc.size !== 'major_town' && pc.size !== 'city') return [`${pc.name} is not a major town or city`];
      return [];
    }
    case 'loyaltyChange': {
      const pc = t.pcId ? state.pcs[t.pcId] : pcAt(state, caster.hex);
      if (!pc) return ['a target population center is required'];
      if (pc.hidden && pc.nationId !== caster.nationId) return [`${pc.name} cannot be found`];
      return far(pc.hex, range) ? [`${pc.name} is more than ${range} hexes away`] : [];
    }
    case 'moraleChange': {
      const a = t.armyId ? state.armies[t.armyId] : undefined;
      if (!a) return ['a target army is required'];
      return far(a.hex, range) ? [`${a.name} is more than ${range} hexes away`] : [];
    }
    case 'locateArtifact':
      return t.artifactId && state.artifacts[t.artifactId] ? [] : ['a target artifact is required'];
    case 'conjure': {
      const army = caster.armyId ? state.armies[caster.armyId] : undefined;
      const pc = pcAt(state, caster.hex);
      const ownPc = pc && pc.nationId === caster.nationId;
      if (caster.ranks.mage <= 0) return [`${caster.name} has no mage rank to conjure with`];
      if (effect.what === 'mounts') return ownPc ? [] : ['conjuring mounts needs a population center of ours here'];
      if (effect.what === 'food') return army || ownPc ? [] : ['conjuring food needs an army or a population center of ours'];
      return army ? [] : [`${caster.name} must be with an army to conjure troops`];
    }
    case 'lore':
      return validateLore(state, caster, effect.lore, t, effect.range ?? 0);
    default:
      return [];
  }
}

function validateLore(state: GameState, caster: Character, kind: LoreKind, t: EffectTarget, range: number): string[] {
  const char = t.characterId ? state.characters[t.characterId] : undefined;
  switch (kind) {
    case 'perceiveAllegiance':
    case 'divineAllegianceForces':
      return ['free', 'dark', 'neutral'].includes(t.alliance ?? '') ? [] : ['an allegiance is required'];
    case 'perceiveRelations':
    case 'perceiveSecrets':
    case 'divineNationForces':
      return t.nationId && state.nations[t.nationId] ? [] : ['a target nation is required'];
    case 'perceiveNationality':
    case 'perceivePower':
    case 'revealCharacter':
      return char && char.status !== 'dead' ? [] : ['a target character is required'];
    case 'perceiveMission':
      return char && char.status === 'active' ? [] : ['an active target character is required'];
    case 'divineArmy':
      return commandedArmyOf(state, t.characterId) ? [] : ['the target must command an army'];
    case 'divineCharacters': {
      const army = commandedArmyOf(state, t.characterId);
      if (!army) return ['the target must command an army'];
      return range > 0 && distanceIds(caster.hex, army.hex) > range ? [`that army is more than ${range} hexes away`] : [];
    }
    case 'researchArtifact':
      return t.artifactId && state.artifacts[t.artifactId] ? [] : ['a target artifact is required'];
    case 'revealPc':
      return t.hexId && state.hexes[t.hexId] ? [] : ['a target hex is required'];
  }
}

/** Cast Spell parameters an effect reads (the order editor shows only these). */
export function effectTargetParams(effect: Effect): string[] {
  if (isOwnTargetType(effect.type)) return ['characterId'];
  if (COMBAT_TYPES.includes(effect.type)) return [];
  switch (effect.type) {
    case 'heal': case 'curse': return ['characterId'];
    case 'scry': return effect.target === 'nation' ? ['nationId'] : effect.target === 'hex' ? ['hexId'] : ['pcId'];
    case 'revealProduction': return ['material'];
    case 'teleport': return ['hexId'];
    case 'loyaltyChange': return ['pcId'];
    case 'moraleChange': return ['armyId'];
    case 'locateArtifact': return ['artifactId'];
    case 'conjure': return []; // always the most the caster can conjure (mage rank x perRank)
    case 'lore':
      switch (effect.lore) {
        case 'perceiveAllegiance': case 'divineAllegianceForces': return ['alliance'];
        case 'perceiveRelations': case 'perceiveSecrets': case 'divineNationForces': return ['nationId'];
        case 'researchArtifact': return ['artifactId'];
        case 'revealPc': return ['hexId'];
        default: return ['characterId'];
      }
    default: return [];
  }
}

export interface EffectOutcome {
  text: string;
  hexes: HexId[];
}

/** Characters' skill as a rank title (Perceive Power shows titles, not numbers). */
function rankTitle(v: number): string {
  return v <= 0 ? 'none' : v < 20 ? 'novice' : v < 40 ? 'apprentice' : v < 60 ? 'journeyman' : v < 80 ? 'master' : 'grand master';
}

function sideOf(state: GameState, nationId: NationId): string {
  const n = state.nations[nationId];
  return n ? n.committedAlliance ?? n.alliance : 'neutral';
}

/** Describe an artifact's powers (Research Artifact, 412). */
export function describeArtifact(a: Artifact): string {
  const parts = a.effects.map((e) => {
    switch (e.type) {
      case 'rankBonus': return `${e.rank} +${e.amount}`;
      case 'combatBonus': return `combat +${e.amount}`;
      case 'defenseBonus': return `defence +${e.amount}`;
      case 'stealthBonus': return `stealth +${e.amount}`;
      case 'challengeBonus': return `challenge +${e.amount}`;
      case 'spellAccess': return `access to ${e.list ?? e.spellId} spells`;
      case 'scrying': return 'scrying';
      case 'grantSpell': return `casts spell ${e.spellId}`;
      case 'protection': return `protection ${e.amount}%`;
      default: return e.type;
    }
  });
  return `${a.name} (${a.alignment === 'neutral' ? 'no alignment' : a.alignment}): ${parts.join(', ') || 'no known power'}`;
}

/**
 * Apply one effect of a successful cast (target already validated). Reports to
 * victims are sent through ctx.report; the returned text is for the caster.
 */
export function executeEffect(ctx: TurnContext, caster: Character, effect: Effect, t: EffectTarget, spellId?: SpellId): EffectOutcome {
  const { state, rules, rng } = ctx;
  const own = state.characters[t.characterId ?? caster.id];
  if (BUFF_EFFECT_TYPES.includes(effect.type) && own) {
    const until = ctx.turn + Math.max(1, rules.magic.buffDuration) - 1;
    (own.buffs ??= []).push({ effects: [effect], untilTurn: until, ...(spellId ? { spellId } : {}) });
    const what = effect.type === 'rankBonus' ? `${effect.rank} rank +${effect.amount}` : `${effect.type} ${'amount' in effect ? effect.amount : ''}`.trim();
    return { text: `${own.name} gains ${what} until turn ${until}`, hexes: [own.hex] };
  }
  switch (effect.type) {
    case 'combatPoints':
    case 'battleMorale': {
      // rolled now, used by the caster's army in this turn's combat (combat.ts armySpellEffects)
      const v = rng.int(effect.min, effect.max);
      const fixed: Effect = { ...effect, min: v, max: v };
      (caster.buffs ??= []).push({ effects: [fixed], untilTurn: ctx.turn, ...(spellId ? { spellId } : {}) });
      const army = state.armies[caster.armyId!]!;
      const what = effect.type === 'combatPoints'
        ? effect.side === 'offense' ? `adds ${v} damage points to ${army.name}` : `will absorb ${v} damage points for ${army.name}`
        : effect.target === 'enemy' ? `will cost enemy armies here ${v} morale` : `will raise the morale of our armies here by ${v} for the battle`;
      return { text: `${caster.name} ${what} if it fights this turn`, hexes: [caster.hex] };
    }
    case 'battleTactic': {
      (caster.buffs ??= []).push({ effects: [effect], untilTurn: ctx.turn, ...(spellId ? { spellId } : {}) });
      return { text: `enemy armies at ${hexLabel(caster.hex)} will be forced to fight with ${effect.tactic} tactics this turn`, hexes: [caster.hex] };
    }
    case 'heal': {
      const c = own!;
      const before = c.health;
      c.health = Math.min(100, c.health + effect.amount);
      return { text: `${c.name} is healed (${before} -> ${c.health} health)`, hexes: [c.hex] };
    }
    case 'grantSpell': {
      const c = own!;
      const sp = state.spells[effect.spellId];
      if (!c.spells.includes(effect.spellId)) learnSpell(c, effect.spellId, rng, rules);
      return { text: `${c.name} learns ${sp?.name ?? effect.spellId}`, hexes: [c.hex] };
    }
    case 'curse': {
      const c = state.characters[t.characterId!]!;
      const damage = effect.rankDivisor ? Math.floor(caster.ranks.mage / effect.rankDivisor) : effect.damage;
      c.health = Math.max(0, c.health - damage);
      const died = c.health <= 0;
      if (died) killCharacter(state, c, rules);
      ctx.report(c.nationId, {
        category: 'magic',
        text: died ? `${c.name} was slain by a curse at ${hexLabel(c.hex)}.` : `${c.name} was struck by a curse at ${hexLabel(c.hex)} (-${damage} health).`,
        hexes: [c.hex],
        characterId: c.id,
        data: { cursed: true, killed: died },
      });
      if (died) creditKill(state, caster.nationId, c);
      return { text: died ? `${c.name} (${nationName(state, c.nationId)}) is slain by the curse` : `${c.name} (${nationName(state, c.nationId)}) loses ${damage} health (now ${c.health})`, hexes: [c.hex] };
    }
    case 'scry': {
      if (effect.target === 'nation') {
        const n = state.nations[t.nationId!]!;
        const pcs = Object.values(state.pcs).filter((p) => p.nationId === n.id);
        const chars = Object.values(state.characters).filter((c) => c.nationId === n.id && c.status !== 'dead');
        const armies = Object.values(state.armies).filter((a) => a.nationId === n.id);
        const cap = pcs.find((p) => p.capital);
        if (cap) recordIntel(state, caster.nationId, snapshotHex(state, cap.hex, caster.nationId, rules, { includeHidden: false, details: false, source: 'magic' }));
        return {
          text: `${n.name}: ${n.gold} gold, ${pcs.length} population centers, ${chars.length} characters, ${armies.length} armies${cap ? `, capital ${cap.name} at ${hexLabel(cap.hex)}` : ''}`,
          hexes: cap ? [cap.hex] : [],
        };
      }
      if (effect.target === 'character') {
        const c = state.characters[t.characterId!]!;
        const arts = c.artifacts.map((a) => state.artifacts[a]?.name ?? a);
        const spells = c.spells.map((s) => state.spells[s]?.name ?? s);
        return {
          text: `${c.name} (${nationName(state, c.nationId)}): command ${rankTitle(c.ranks.command)}, agent ${rankTitle(c.ranks.agent)}, emissary ${rankTitle(c.ranks.emissary)}, mage ${rankTitle(c.ranks.mage)}` +
            `; artifacts: ${arts.length ? arts.join(', ') : 'none'}; spells: ${spells.length ? spells.join(', ') : 'none'}`,
          hexes: [],
        };
      }
      if (effect.target === 'area') {
        const hexes = recordArea(state, caster.nationId, t.hexId!, 1, rules, { includeHidden: false, details: false, source: 'magic' });
        return { text: `vision of the area around ${hexLabel(t.hexId!)} (${hexes.length} hexes)`, hexes };
      }
      const hex = effect.target === 'pc' ? (t.pcId ? state.pcs[t.pcId]!.hex : t.hexId!) : t.hexId!;
      const snap = snapshotHex(state, hex, caster.nationId, rules, { includeHidden: false, details: effect.target === 'pc', production: true, source: 'magic' });
      recordIntel(state, caster.nationId, snap);
      return { text: `vision of ${hexLabel(hex)}: ${describeSnapshot(state, snap)}`, hexes: [hex] };
    }
    case 'revealProduction': {
      const material = RESOURCE_KINDS.find(k => k === t.material);
      const sites = Object.values(state.pcs).filter(pc =>
        distanceIds(pc.hex, caster.hex) <= effect.range &&
        (material ? pcProduction(state, pc, 0, rules).resources[material] : pcProduction(state, pc, 0, rules).mined) > 0);
      const hexes = ctx.rng.shuffle(sites).slice(0, 5).map(pc => pc.hex);
      return { text: hexes.length ? t.material + ' located at ' + hexes.map(hexLabel).join(', ') :
        'No nearby sources of ' + t.material + ' found.', hexes };
    }
    case 'revealHidden': {
      const hexes = recordArea(state, caster.nationId, caster.hex, effect.range, rules, { includeHidden: true, details: false, source: 'magic' });
      const set = new Set(hexes);
      const pcs = Object.values(state.pcs).filter((p) => p.hidden && p.nationId !== caster.nationId && set.has(p.hex));
      const chars = Object.values(state.characters).filter((c) => c.status === 'hidden' && c.nationId !== caster.nationId && set.has(c.hex));
      if (rules.magic.revealExposes) {
        for (const c of chars) {
          c.status = 'active';
          ctx.report(c.nationId, { category: 'magic', text: `${c.name} was exposed by magic at ${hexLabel(c.hex)} and is no longer hidden.`, hexes: [c.hex], characterId: c.id });
        }
      }
      const found = [...pcs.map((p) => `${p.name} at ${hexLabel(p.hex)}`), ...chars.map((c) => `${c.name} (${nationName(state, c.nationId)}) at ${hexLabel(c.hex)}`)];
      return { text: found.length ? `revealed: ${found.join(', ')}` : 'nothing hidden was found', hexes: [...pcs.map((p) => p.hex), ...chars.map((c) => c.hex)] };
    }
    case 'teleport': {
      const from = caster.hex;
      const dest = (effect.to ?? 'any') === 'capital' ? capitalOf(state, caster.nationId)!.hex : t.hexId!;
      if (caster.armyId) delete caster.armyId;
      caster.hex = dest;
      return { text: `${caster.name} vanishes from ${hexLabel(from)} and appears at ${hexLabel(dest)}`, hexes: [from, dest] };
    }
    case 'loyaltyChange': {
      const pc = t.pcId ? state.pcs[t.pcId]! : pcAt(state, caster.hex)!;
      const before = pc.loyalty;
      pc.loyalty = Math.max(0, Math.min(100, pc.loyalty + effect.amount));
      if (pc.nationId && pc.nationId !== caster.nationId) {
        ctx.report(pc.nationId, { category: 'magic', text: `Magic was worked on ${pc.name} at ${hexLabel(pc.hex)} (loyalty ${before} -> ${pc.loyalty}).`, hexes: [pc.hex], pcId: pc.id });
      }
      if (pc.nationId !== caster.nationId) return { text: 'loyalty changed at ' + pc.name, hexes: [pc.hex] };
      return { text: `loyalty of ${pc.name} ${before} -> ${pc.loyalty}`, hexes: [pc.hex] };
    }
    case 'moraleChange': {
      const a = state.armies[t.armyId!]!;
      const before = a.morale;
      a.morale = Math.max(0, Math.min(100, a.morale + effect.amount));
      if (a.nationId !== caster.nationId) {
        ctx.report(a.nationId, { category: 'magic', text: `Magic was worked on ${a.name} at ${hexLabel(a.hex)} (morale ${before} -> ${a.morale}).`, hexes: [a.hex], armyId: a.id });
      }
      return { text: `morale of ${a.nationId === caster.nationId ? a.name : `the army of ${nationName(state, a.nationId)} (~${approxTroops(armyTroopCount(a), rules)} troops)`} ${before} -> ${a.morale}`, hexes: [a.hex] };
    }
    case 'locateArtifact': {
      const art = state.artifacts[t.artifactId!]!;
      const p = locateChance(caster, art, rules);
      if (!rng.chance(p)) return { text: `the visions of ${art.name} stay clouded (chance ${Math.round(p * 100) / 100}%)`, hexes: [] };
      const loc = artifactLocation(state, art, effect.radius ?? 0, rng);
      const nation = state.nations[caster.nationId];
      if (nation && loc.hex) (nation.artifactLeads ??= {})[t.artifactId!] = { hex: loc.hex, turn: ctx.turn, exact: !(effect.radius ?? 0) };
      return { text: loc.text, hexes: loc.hex ? [loc.hex] : [] };
    }
    case 'conjure': {
      const max = Math.max(0, caster.ranks.mage) * effect.perRank;
      const want = t.amount && t.amount > 0 ? Math.min(t.amount, max) : max;
      const army = caster.armyId ? state.armies[caster.armyId] : undefined;
      const pc = pcAt(state, caster.hex);
      if (effect.what === 'troops' && army) {
        const ct = rules.magic.conjuredTroops;
        addTroops(army, ct.type, want, { training: ct.training, weapons: ct.weapons, armor: ct.armor });
        return { text: `${want} men-at-arms answer the summons and join ${army.name}`, hexes: [caster.hex] };
      }
      if (effect.what === 'food' && army) {
        army.food += want;
        return { text: `${want} food conjured for ${army.name}`, hexes: [caster.hex] };
      }
      if (pc) {
        addStores(state, pc, { [effect.what === 'mounts' ? 'mounts' : 'food']: want });
        return { text: `${want} ${effect.what} conjured into the stores of ${pc.name}`, hexes: [caster.hex] };
      }
      return { text: 'the conjuring found nothing to hold it', hexes: [] };
    }
    case 'lore':
      return castLore(ctx, caster, effect.lore, t, effect.radius ?? 0, effect.range ?? 0);
    default:
      return { text: `${effect.type} has no effect here`, hexes: [] };
  }
}

/** Lore spells (order 940): information only. */
function castLore(ctx: TurnContext, caster: Character, kind: LoreKind, t: EffectTarget, radius: number, range: number): EffectOutcome {
  const { state, rules, rng } = ctx;
  const me = caster.nationId;
  const blur = (hex: HexId): HexId => (radius > 0 ? rng.pick([hex, ...neighborIds(hex).filter((h) => state.hexes[h])]) : hex);
  switch (kind) {
    case 'perceiveAllegiance': {
      const list = Object.values(state.nations).filter((n) => !n.eliminated && sideOf(state, n.id) === t.alliance).map((n) => n.name);
      return { text: `nations of the ${t.alliance} allegiance: ${list.join(', ') || 'none'}`, hexes: [] };
    }
    case 'perceiveRelations': {
      const n = state.nations[t.nationId!]!;
      const r = n.relations[me] ?? 0;
      const label = { [-2]: 'hated', [-1]: 'disliked', 0: 'neutral', 1: 'tolerant', 2: 'friendly' }[r] ?? String(r);
      return { text: `${n.name} regards us as ${label}`, hexes: [] };
    }
    case 'perceiveNationality': {
      const c = state.characters[t.characterId!]!;
      return { text: `${c.name} serves ${nationName(state, c.nationId)}`, hexes: [] };
    }
    case 'perceivePower': {
      const c = state.characters[t.characterId!]!;
      return { text: `${c.name}: command ${rankTitle(c.ranks.command)}, agent ${rankTitle(c.ranks.agent)}, emissary ${rankTitle(c.ranks.emissary)}, mage ${rankTitle(c.ranks.mage)}`, hexes: [] };
    }
    case 'perceiveMission': {
      const c = state.characters[t.characterId!]!;
      const codes = ((ctx.scratch[SCRATCH_ORDERS] as Record<string, string[]> | undefined) ?? {})[c.id] ?? [];
      const names = codes.map((code) => ctx.registry.get(code)?.name ?? code);
      return { text: `${c.name}'s orders this turn: ${names.join(', ') || 'none'}`, hexes: [] };
    }
    case 'perceiveSecrets': {
      const n = state.nations[t.nationId!]!;
      const cap = capitalOf(state, n.id);
      if (cap) recordIntel(state, me, snapshotHex(state, cap.hex, me, rules, { includeHidden: true, details: false, source: 'magic' }));
      const goals = (n.ivcs ?? []).map((g) => g.kind.replace(/_/g, ' '));
      return {
        text: `${n.name}: ${n.eliminated ? 'eliminated' : 'active'}${cap ? `, capital ${cap.name} at ${hexLabel(cap.hex)}` : ', no capital'}${goals.length ? `; victory conditions: ${goals.join(', ')}` : ''}`,
        hexes: cap ? [cap.hex] : [],
      };
    }
    case 'divineArmy': {
      const army = commandedArmyOf(state, t.characterId)!;
      const hex = blur(army.hex), leader = state.characters[army.commanderId];
      if (leader && leader.nationId !== me) rememberCharacter(state, me, { ...leader, hex }, 'magic', radius);
      if (radius === 0) recordIntel(state, me, snapshotHex(state, hex, me, rules, { includeHidden: false, details: false, source: 'magic' }));
      return { text: radius > 0 ? `${army.name} is within ${radius} hex of ${hexLabel(hex)}` : `${army.name} is at ${hexLabel(hex)}`, hexes: [hex] };
    }
    case 'divineAllegianceForces': {
      const n = Object.values(state.armies).filter((a) => sideOf(state, a.nationId) === t.alliance && a.nationId !== me && distanceIds(a.hex, caster.hex) <= range).length;
      return { text: n ? `${n} ${t.alliance} force(s) stand within ${range} hexes` : `no ${t.alliance} forces within ${range} hexes`, hexes: [] };
    }
    case 'divineCharacters': {
      const army = commandedArmyOf(state, t.characterId)!;
      const with_ = Object.values(state.characters).filter((c) => c.armyId === army.id && c.status !== 'dead').map((c) => c.name);
      return { text: `travelling with ${army.name}: ${with_.join(', ') || 'nobody'}`, hexes: [] };
    }
    case 'divineNationForces': {
      const list = Object.values(state.armies).filter((a) => a.nationId === t.nationId && distanceIds(a.hex, caster.hex) <= range);
      for (const a of list) {
        const leader = state.characters[a.commanderId];
        if (leader && a.nationId !== me) rememberCharacter(state, me, leader, 'magic');
        recordIntel(state, me, snapshotHex(state, a.hex, me, rules, { includeHidden: false, details: false, source: 'magic' }));
      }
      return {
        text: list.length ? `forces of ${nationName(state, t.nationId!)} within ${range} hexes: ${list.map((a) => `${state.characters[a.commanderId]?.name ?? 'an army'} at ${hexLabel(a.hex)}`).join(', ')}` : `no forces of ${nationName(state, t.nationId!)} within ${range} hexes`,
        hexes: list.map((a) => a.hex),
      };
    }
    case 'researchArtifact': {
      const a = state.artifacts[t.artifactId!]!;
      if (!(a.researchedBy ??= []).includes(me)) a.researchedBy.push(me);
      return { text: describeArtifact(a), hexes: [] };
    }
    case 'revealCharacter': {
      const c = state.characters[t.characterId!]!;
      const hex = blur(c.hex);
      if (c.nationId !== me) rememberCharacter(state, me, { ...c, hex }, 'magic', radius);
      return { text: radius > 0 ? `${c.name} is within ${radius} hex of ${hexLabel(hex)}` : `${c.name} is at ${hexLabel(hex)}`, hexes: [hex] };
    }
    case 'revealPc': {
      const pc = pcAt(state, t.hexId!);
      if (!pc || !pc.hidden) return { text: `no hidden population center at ${hexLabel(t.hexId!)}`, hexes: [t.hexId!] };
      let lifted = false;
      if (caster.hex === pc.hex && rng.chance(Math.min(rules.magic.maxChance, caster.ranks.mage))) {
        pc.hidden = false;
        lifted = true;
        if (pc.nationId) ctx.report(pc.nationId, { category: 'magic', text: `The enchantment hiding ${pc.name} at ${hexLabel(pc.hex)} was lifted.`, hexes: [pc.hex], pcId: pc.id });
      }
      recordIntel(state, me, snapshotHex(state, pc.hex, me, rules, { includeHidden: true, details: false, source: 'magic' }));
      return { text: `a hidden population center lies at ${hexLabel(pc.hex)}${lifted ? '; its concealment is lifted' : ''}`, hexes: [pc.hex] };
    }
  }
}

/**
 * Chance to locate an artifact: the more powerful the artifact, the harder it is to find
 * (rules.magic.locate). Artifacts with locatePercentPerMageRank (the master ring) instead give
 * that percent per point of mage rank: 0.03% x 100 = 3%.
 */
export function locateChance(caster: Character, art: Artifact, rules: RulesConfig): number {
  const mage = Math.max(0, caster.ranks.mage);
  if (art.locatePercentPerMageRank !== undefined) return art.locatePercentPerMageRank * mage;
  const L = rules.magic.locate;
  return Math.max(L.minChance, Math.min(L.maxChance, Math.round(L.base + mage * L.rankFactor - artifactPower(art) * L.powerPenalty)));
}
