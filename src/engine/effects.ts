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
import { killCharacter } from './combat';
import { distanceIds, hexLabel } from './hex';
import { approxTroops, describeSnapshot, recordArea, recordIntel, snapshotHex } from './intel';
import type { TurnContext } from './orders/registry';
import { armyTroopCount, nationName, pcAt } from './state';
import type { Artifact, Character, Effect, EffectType, GameState, HexId, RankKind, RulesConfig, SpellId } from './types';

/** Effect types applied as temporary buffs when cast. */
export const BUFF_EFFECT_TYPES: readonly EffectType[] = ['rankBonus', 'combatBonus', 'defenseBonus', 'stealthBonus', 'challengeBonus', 'protection'];

/** Effects of all usable artifacts the character holds, plus active spell buffs. */
export function characterEffects(state: GameState, c: Character): Effect[] {
  const nation = state.nations[c.nationId];
  const out: Effect[] = [];
  for (const id of c.artifacts) {
    const a = state.artifacts[id];
    if (!a) continue;
    if (a.usableBy && nation) {
      const ok = a.usableBy.includes(nation.alliance) || (nation.committedAlliance !== undefined && a.usableBy.includes(nation.committedAlliance));
      if (!ok) continue;
    }
    if (a.requiredRank && (c.ranks[a.requiredRank.kind] ?? 0) < a.requiredRank.min) continue;
    out.push(...a.effects);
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

/** Where an artifact is, as report text (plus the hex if known). */
export function artifactLocation(state: GameState, a: Artifact): { text: string; hex?: HexId } {
  const loc = a.location;
  if (loc.kind === 'character') {
    const h = state.characters[loc.characterId];
    if (h) return { text: `${a.name} is held by ${h.name} (${nationName(state, h.nationId)}) at ${hexLabel(h.hex)}`, hex: h.hex };
  }
  if (loc.kind === 'hex') return { text: `${a.name} lies at ${hexLabel(loc.hex)}`, hex: loc.hex };
  return { text: `${a.name} cannot be found anywhere` };
}

/** Possible targets of a cast (all optional; which are needed depends on the effects). */
export interface EffectTarget {
  characterId?: string;
  pcId?: string;
  armyId?: string;
  hexId?: string;
  nationId?: string;
  artifactId?: string;
}

const isOwnTargetType = (t: EffectType): boolean => BUFF_EFFECT_TYPES.includes(t) || t === 'heal' || t === 'grantSpell';

/** Errors for casting `effect` at `t` (empty = ok). */
export function validateEffectTarget(state: GameState, rules: RulesConfig, caster: Character, effect: Effect, t: EffectTarget): string[] {
  const range = rules.magic.targetRange;
  const far = (hex: HexId, max: number): boolean => distanceIds(caster.hex, hex) > max;
  if (isOwnTargetType(effect.type)) {
    const target = state.characters[t.characterId ?? caster.id];
    if (!target) return [`no such character`];
    if (target.nationId !== caster.nationId) return [`${target.name} is not our character`];
    if (target.status === 'dead' || target.status === 'captive') return [`${target.name} cannot be reached`];
    if (far(target.hex, range)) return [`${target.name} is more than ${range} hexes away`];
    return [];
  }
  switch (effect.type) {
    case 'curse': {
      const target = t.characterId ? state.characters[t.characterId] : undefined;
      if (!target) return ['a target character is required'];
      if (target.nationId === caster.nationId) return [`${target.name} is our own character`];
      if (target.status !== 'active') return [`${target.name} cannot be targeted`];
      return far(target.hex, range) ? [`${target.name} is more than ${range} hexes away`] : [];
    }
    case 'scry': {
      if (effect.target === 'nation') return t.nationId && state.nations[t.nationId] ? [] : ['a target nation is required'];
      if (effect.target === 'hex') {
        if (!t.hexId || !state.hexes[t.hexId]) return ['a target hex is required'];
        return far(t.hexId, effect.range) ? [`${hexLabel(t.hexId)} is more than ${effect.range} hexes away`] : [];
      }
      if (effect.target === 'pc') {
        const pc = t.pcId ? state.pcs[t.pcId] : undefined;
        if (!pc) return ['a target population center is required'];
        if (pc.hidden && pc.nationId !== caster.nationId) return [`${pc.name} cannot be found`];
        return far(pc.hex, effect.range) ? [`${pc.name} is more than ${effect.range} hexes away`] : [];
      }
      const c = t.characterId ? state.characters[t.characterId] : undefined;
      if (!c) return ['a target character is required'];
      if (c.status === 'dead' || (c.status === 'hidden' && c.nationId !== caster.nationId)) return [`${c.name} cannot be found`];
      return far(c.hex, effect.range) ? [`${c.name} is more than ${effect.range} hexes away`] : [];
    }
    case 'revealHidden':
      return [];
    case 'teleport': {
      if (!t.hexId || !state.hexes[t.hexId]) return ['a destination hex is required'];
      const d = distanceIds(caster.hex, t.hexId);
      if (d === 0) return ['the destination is the current hex'];
      if (d > effect.range) return [`${hexLabel(t.hexId)} is more than ${effect.range} hexes away`];
      if (rules.movement.characterCost[state.hexes[t.hexId]!.terrain] === null) return [`cannot teleport onto ${state.hexes[t.hexId]!.terrain}`];
      const army = caster.armyId ? state.armies[caster.armyId] : undefined;
      if (army && army.commanderId === caster.id) return [`${caster.name} commands ${army.name} and cannot leave it`];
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
    default:
      return [];
  }
}

export interface EffectOutcome {
  text: string;
  hexes: HexId[];
}

/**
 * Apply one effect of a successful cast (target already validated). Reports to
 * victims are sent through ctx.report; the returned text is for the caster.
 */
export function executeEffect(ctx: TurnContext, caster: Character, effect: Effect, t: EffectTarget, spellId?: SpellId): EffectOutcome {
  const { state, rules } = ctx;
  const own = state.characters[t.characterId ?? caster.id];
  if (BUFF_EFFECT_TYPES.includes(effect.type) && own) {
    const until = ctx.turn + Math.max(1, rules.magic.buffDuration) - 1;
    (own.buffs ??= []).push({ effects: [effect], untilTurn: until, ...(spellId ? { spellId } : {}) });
    const what = effect.type === 'rankBonus' ? `${effect.rank} rank +${effect.amount}` : `${effect.type} ${'amount' in effect ? effect.amount : ''}`.trim();
    return { text: `${own.name} gains ${what} until turn ${until}`, hexes: [own.hex] };
  }
  switch (effect.type) {
    case 'heal': {
      const c = own!;
      const before = c.health;
      c.health = Math.min(100, c.health + effect.amount);
      return { text: `${c.name} is healed (${before} -> ${c.health} health)`, hexes: [c.hex] };
    }
    case 'grantSpell': {
      const c = own!;
      const sp = state.spells[effect.spellId];
      if (!c.spells.includes(effect.spellId)) c.spells.push(effect.spellId);
      return { text: `${c.name} learns ${sp?.name ?? effect.spellId}`, hexes: [c.hex] };
    }
    case 'curse': {
      const c = state.characters[t.characterId!]!;
      c.health = Math.max(0, c.health - effect.damage);
      const died = c.health <= 0;
      if (died) killCharacter(state, c, rules);
      ctx.report(c.nationId, {
        category: 'magic',
        text: died ? `${c.name} was slain by a curse at ${hexLabel(c.hex)}.` : `${c.name} was struck by a curse at ${hexLabel(c.hex)} (-${effect.damage} health).`,
        hexes: [c.hex],
        characterId: c.id,
        data: { cursed: true, killed: died },
      });
      return { text: died ? `${c.name} is slain by the curse` : `${c.name} loses ${effect.damage} health (now ${c.health})`, hexes: [c.hex] };
    }
    case 'scry': {
      if (effect.target === 'nation') {
        const n = state.nations[t.nationId!]!;
        const pcs = Object.values(state.pcs).filter((p) => p.nationId === n.id);
        const chars = Object.values(state.characters).filter((c) => c.nationId === n.id && c.status !== 'dead');
        const armies = Object.values(state.armies).filter((a) => a.nationId === n.id);
        const cap = pcs.find((p) => p.capital);
        if (cap) recordIntel(state, caster.nationId, snapshotHex(state, cap.hex, caster.nationId, rules, { includeHidden: false, details: true, source: 'magic' }));
        return {
          text: `${n.name}: ${n.gold} gold, ${pcs.length} population centers, ${chars.length} characters, ${armies.length} armies${cap ? `, capital ${cap.name} at ${hexLabel(cap.hex)}` : ''}`,
          hexes: cap ? [cap.hex] : [],
        };
      }
      if (effect.target === 'character') {
        const c = state.characters[t.characterId!]!;
        const snap = snapshotHex(state, c.hex, caster.nationId, rules, { includeHidden: false, details: false, source: 'magic' });
        recordIntel(state, caster.nationId, snap);
        const arts = c.artifacts.map((a) => state.artifacts[a]?.name ?? a);
        return {
          text: `${c.name} (${nationName(state, c.nationId)}) is at ${hexLabel(c.hex)}: command ${c.ranks.command}, agent ${c.ranks.agent}, emissary ${c.ranks.emissary}, mage ${c.ranks.mage}, health ${c.health}${c.status === 'captive' ? ', held captive' : ''}${arts.length ? `, carries ${arts.join(', ')}` : ''}`,
          hexes: [c.hex],
        };
      }
      const hex = effect.target === 'pc' ? state.pcs[t.pcId!]!.hex : t.hexId!;
      const snap = snapshotHex(state, hex, caster.nationId, rules, { includeHidden: false, details: effect.target === 'pc', source: 'magic' });
      recordIntel(state, caster.nationId, snap);
      return { text: `vision of ${hexLabel(hex)}: ${describeSnapshot(state, snap)}`, hexes: [hex] };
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
      if (caster.armyId) delete caster.armyId;
      caster.hex = t.hexId!;
      return { text: `${caster.name} vanishes from ${hexLabel(from)} and appears at ${hexLabel(caster.hex)}`, hexes: [from, caster.hex] };
    }
    case 'loyaltyChange': {
      const pc = t.pcId ? state.pcs[t.pcId]! : pcAt(state, caster.hex)!;
      const before = pc.loyalty;
      pc.loyalty = Math.max(0, Math.min(100, pc.loyalty + effect.amount));
      if (pc.nationId && pc.nationId !== caster.nationId) {
        ctx.report(pc.nationId, { category: 'magic', text: `Magic was worked on ${pc.name} at ${hexLabel(pc.hex)} (loyalty ${before} -> ${pc.loyalty}).`, hexes: [pc.hex], pcId: pc.id });
      }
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
      const loc = artifactLocation(state, state.artifacts[t.artifactId!]!);
      return { text: loc.text, hexes: loc.hex ? [loc.hex] : [] };
    }
    default:
      return { text: `${effect.type} has no effect here`, hexes: [] };
  }
}
