/**
 * Admin-phase orders: tax rate, gold transfers, naming/retiring characters,
 * relations. All numbers come from rules.json; display metadata is overridable
 * via data/orders.json.
 */
import { effectiveRank, pickStartingSpells } from '../effects';
import { hasAbility, nameRankMax } from '../abilities';
import { pcAt, capitalOf } from '../state';
import { goldShort } from '../economy';
import { actionChance, nationSide } from '../odds';
import { abilityLostSpells, learnSpell } from '../arcana';
import { characterLimitForTurn, RULES } from '../rules';
import { PC_SIZES, RANK_KINDS, type Character, type CharacterId, type GameState, type NationId, type Order, type RankKind, type Relation, type RulesConfig } from '../types';
import type { EngineModule, OrderDefinition, OrderValidationContext } from './registry';
import { commanders } from '../victory';

const num = (v: unknown): number => (typeof v === 'number' ? v : NaN);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Characters that count toward a nation's limit: every non-dead one, captives (hostages) included. */
export function countedCharacters(state: GameState, nationId: NationId): number {
  return Object.values(state.characters).filter((c) => c.nationId === nationId && c.status !== 'dead').length;
}

/**
 * Next character id + placeholder name for a nation, following the data
 * convention `c<NN><KK>` / "Character NN-KK" (NN = nation number from "nNN").
 * Numbers are monotonic per nation (GameState.characterSeq, falling back to the
 * highest existing KK), so ids of retired/dead characters are never reused.
 * Pure: call reserveCharacterIdentity to also advance the counter.
 */
export function nextCharacterIdentity(state: GameState, nationId: NationId): { id: CharacterId; name: string; k: number } {
  const m = /^n(\d+)$/.exec(nationId);
  const nn = m ? m[1]! : nationId;
  const prefix = m ? `c${nn}` : `c${nationId}-`;
  let max = state.characterSeq?.[nationId] ?? 0;
  for (const id of Object.keys(state.characters)) {
    if (!id.startsWith(prefix)) continue;
    const rest = id.slice(prefix.length);
    if (/^\d+$/.test(rest)) max = Math.max(max, Number(rest));
  }
  for (let k = max + 1; ; k++) {
    const kk = String(k).padStart(2, '0');
    const id = `${prefix}${kk}`;
    if (!(id in state.characters)) return { id, name: `Character ${nn}-${kk}`, k };
  }
}

/** nextCharacterIdentity + record the number in GameState.characterSeq. */
export function reserveCharacterIdentity(state: GameState, nationId: NationId): { id: CharacterId; name: string } {
  const r = nextCharacterIdentity(state, nationId);
  (state.characterSeq ??= {})[nationId] = r.k;
  return { id: r.id, name: r.name };
}

const SCRATCH_NAMED = (nationId: NationId): string => `admin.named.${nationId}`;

const setTax: OrderDefinition = {
  code: 'set_tax',
  phase: 'admin',
  name: 'Change Tax Rate',
  requiredRank: { kind: 'command', min: 1 },
  description: 'Automatic. Set the nation\'s tax rate (percent). Higher taxes raise more gold. They also lower loyalty in every population centre each turn.',
  params: [{ name: 'rate', type: 'number', integer: true, min: 1, max: 100, label: 'Tax rate %' }],
  validate({ state, nationId, character, rules }, order) {
    if (capitalOf(state, nationId)?.hex !== character.hex) return ['Change Tax Rate requires the national capital.'];
    const r = num(order.params.rate);
    const { minTaxRate, maxTaxRate } = rules.economy;
    return r < minTaxRate || r > maxTaxRate ? [`tax rate must be ${minTaxRate}..${maxTaxRate}`] : [];
  },
  execute(ctx, order) {
    const nation = ctx.state.nations[ctx.nationId]!;
    const old = nation.taxRate;
    nation.taxRate = num(order.params.rate);
    return { success: true, text: `Tax rate changed from ${old}% to ${nation.taxRate}%.`, data: { from: old, to: nation.taxRate } };
  },
};


/** Unspent points go to command, or to the issuer's best class when the issuer has no command rank. */
const spareClass = (c: Character): RankKind => c.ranks.command > 0 ? 'command' : [...RANK_KINDS].sort((a, b) => c.ranks[b] - c.ranks[a])[0]!;

/**
 * The ranks a Name New Character order gives. `own`: nothing asked for exceeds the namer's own ranks, so it
 * is the cheaper kind any character may give anywhere; unspent points then never lift a rank above the namer's.
 */
export function namedRanks(state: GameState, c: Character, params: Order['params'], rules: RulesConfig): { ranks: Record<RankKind, number>; own: boolean } {
  const base = rules.characters.newCharacterRank;
  const cap = (k: RankKind): number => nameRankMax(state, c.nationId, k, base);
  const ranks = { command: 0, agent: 0, emissary: 0, mage: 0 };
  if (typeof params.rank === 'string' && params.rank) {
    const k = params.rank as RankKind, own = c.ranks[k] > 0;
    ranks[k] = own ? Math.min(cap(k), c.ranks[k]) : cap(k);
    return { ranks, own };
  }
  for (const k of RANK_KINDS) ranks[k] = Number(params[k] ?? 0);
  const own = RANK_KINDS.every((k) => ranks[k] <= c.ranks[k]);
  const extra = RANK_KINDS.reduce((s, k) => s + Math.max(0, ranks[k] - base), 0);
  const left = Math.max(0, base + extra - RANK_KINDS.reduce((s, k) => s + ranks[k], 0));
  const spare = spareClass(c);
  ranks[spare] = Math.max(ranks[spare], Math.min(own ? Math.min(cap(spare), c.ranks[spare]) : cap(spare), ranks[spare] + left));
  return { ranks, own };
}

export function nameCost(state: GameState, c: Character, params: Order['params'], rules: RulesConfig): number {
  return namedRanks(state, c, params, rules).own ? rules.characters.nameOwnClassCost : rules.characters.nameCost;
}

/** The most points this character may give a new one in class `k` where they stand. */
export function nameRankLimit(state: GameState, c: Character, k: RankKind, rules: RulesConfig): number {
  const cap = nameRankMax(state, c.nationId, k, rules.characters.newCharacterRank);
  const here = pcAt(state, c.hex);
  return c.ranks.command > 0 && here?.capital && here.nationId === c.nationId ? cap : Math.min(cap, c.ranks[k]);
}

function nameValidate({ state, rules, nationId, character, turn }: OrderValidationContext, pcId: string, params: Order['params']): string[] {
  const errors: string[] = [];
  const pc = state.pcs[pcId];
  if (!pc) return errors; // param check reports it
  const { own } = namedRanks(state, character, params, rules);
  if (!own && character.ranks.command <= 0) errors.push(`${character.name} may only name characters of their own classes, up to their own rank`);
  else if (!own && !pc.capital) errors.push(`${character.name} may name other classes or higher ranks than their own only at the national capital`);
  if (character.hex !== pc.hex) errors.push(`${character.name} must be at ${pc.name}`);
  if (!own && PC_SIZES.indexOf(pc.size) < PC_SIZES.indexOf(rules.characters.nameMinPcSize)) {
    errors.push(`${pc.name} is too small (needs ${rules.characters.nameMinPcSize} or larger)`);
  }
  const short = goldShort(state, nationId, nameCost(state, character, params, rules), rules, turn?.phase);
  if (short) errors.push(short);
  const named = (turn?.scratch[SCRATCH_NAMED(nationId)] as number | undefined) ?? 0;
  if (named >= rules.limits.maxNewCharactersPerTurn) errors.push(`only ${rules.limits.maxNewCharactersPerTurn} new character(s) per turn`);
  const limit = characterLimitForTurn(rules, state.turn);
  if (countedCharacters(state, nationId) >= limit) errors.push(`character limit reached (${limit}, hostages included)`);
  return errors;
}

const nameCharacter: OrderDefinition = {
  code: 'name_character',
  phase: 'admin',
  name: 'Name New Character',
  description: `Automatic. Name a new character. Any character may name one of their own classes, up to their own rank, at any of our population centres, for ${RULES.characters.nameOwnClassCost} gold. At the capital a commander may also name other classes or higher ranks, for ${RULES.characters.nameCost} gold. Share ${RULES.characters.newCharacterRank} rank points among command, agent, emissary and mage, in steps of 10. Unspent points go to command, or to the namer's best class.`,
  params: [
    { name: 'pcId', type: 'pcId', owner: 'own', label: 'Population center' },
    { name: 'name', type: 'string', optional: true, label: 'Name (5-17 letters) *' },
    { name: 'gender', type: 'enum', optional: true, values: ['m', 'f'], label: 'Gender *' },
    // Up to 30 points; a nameRank ability lets one rank start at up to its `max` (validated below).
    ...RANK_KINDS.map(name => ({ name, type: 'number' as const, integer: true, min: 0, max: 40, optional: true })),
    // Existing saves and the AI can still request a single skill.
    { name: 'rank', type: 'enum', optional: true, values: RANK_KINDS, label: 'Class' },
  ],
  validate(ctx, order) {
    const errors = nameValidate(ctx, str(order.params.pcId), order.params);
    if (!RANK_KINDS.some((k) => ctx.character.ranks[k] > 0)) errors.push(`${ctx.character.name} has no class to teach`);
    const name = str(order.params.name);
    if (!order.params.rank && !/^\p{Lu}\p{L}{4,16}$/u.test(name)) errors.push('Use 5-17 letters beginning with a capital.');
    if (order.params.rank && RANK_KINDS.some(k => order.params[k] !== undefined)) errors.push('Choose either a single class or individual ranks.');
    if (!order.params.rank && !order.params.gender) errors.push('Choose a gender.');
    if (name && Object.values(ctx.state.characters).some(c => c.name.slice(0, 5).toLowerCase() === name.slice(0, 5).toLowerCase())) errors.push('The first five letters must be unique.');
    const values = RANK_KINDS.map(k => Number(order.params[k] ?? 0));
    const base = ctx.rules.characters.newCharacterRank;
    // a nameRank ability raises one rank's cap; the extra above the base does not count against the 30 points
    const extra = RANK_KINDS.reduce((s, k, i) => s + Math.max(0, Math.min(values[i]!, nameRankMax(ctx.state, ctx.nationId, k, base)) - base), 0);
    RANK_KINDS.forEach((k, i) => {
      const max = nameRankMax(ctx.state, ctx.nationId, k, base);
      if (values[i]! > max) errors.push(`${k} can start at most at ${max}`);
    });
    if (values.some(n => n % 10 !== 0) || values.reduce((a, b) => a + b, 0) - extra > 30) errors.push('Allocate up to 30 points in steps of 10.');
    return errors;
  },
  execute(ctx, order) {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    const rank = str(order.params.rank) as RankKind;
    const { id, name: fallback } = reserveCharacterIdentity(ctx.state, ctx.nationId);
    const name = str(order.params.name) || fallback;
    const { ranks } = namedRanks(ctx.state, ctx.character, order.params, ctx.rules);
    const price = nameCost(ctx.state, ctx.character, order.params, ctx.rules);
    ctx.state.nations[ctx.nationId]!.gold -= price;
    const ab = ctx.rules.abilities;
    const stealthBonus = hasAbility(ctx.state, ctx.nationId, 'newStealth') && ctx.rng.chance(ab.stealthChance) ? ab.stealthBonus : 0;
    const challengeBonus = hasAbility(ctx.state, ctx.nationId, 'newChallenge') && ctx.rng.chance(ab.challengeChance) ? ab.challengeBonus : 0;
    const spells = pickStartingSpells(ctx.state.spells, ranks.mage, ctx.rng, ctx.rules, { side: nationSide(ctx.state, ctx.nationId), lostSpells: abilityLostSpells(ctx.state, ctx.nationId) });
    const c: Character = {
      id,
      name,
      nationId: ctx.nationId,
      hex: pc.hex,
      ranks,
      health: ctx.rules.setup.characterHealth,
      stealth: ctx.rules.setup.characterStealth + stealthBonus,
      challenge: ctx.rules.setup.characterChallenge + challengeBonus,
      artifacts: [],
      spells,
      ...(order.params.gender ? { gender: order.params.gender as 'm' | 'f' } : {}),
      status: 'active',
      champion: false,
      createdTurn: ctx.turn + 1,
    };
    for (const s of spells) learnSpell(c, s, ctx.rng, ctx.rules); // each with its casting rank
    ctx.state.characters[id] = c;
    const key = SCRATCH_NAMED(ctx.nationId);
    ctx.scratch[key] = ((ctx.scratch[key] as number | undefined) ?? 0) + 1;
    return {
      success: true,
      text: `${name} joins at ${pc.name} for ${price} gold.`,
      charge: false,
      hexes: [pc.hex],
      pcId: pc.id,
      data: { newCharacterId: id, rank },
    };
  },
};

const pass: OrderDefinition = {
  code: 'pass',
  phase: 'admin',
  name: 'Pass',
  description: 'Automatic. Do nothing with this order slot. The character counts as ready.',
  allowDuplicate: true,
  params: [],
  execute: () => ({ success: true, text: 'bides their time.' }),
};

const retireCharacter: OrderDefinition = {
  code: 'retire_character',
  phase: 'admin',
  name: 'Retire Character',
  description: 'Automatic. The character leaves play for good. Carried artifacts are left lying in the hex.',
  params: [],
  validate({ state, character }) {
    const army = character.armyId ? state.armies[character.armyId] : undefined;
    if (army && army.commanderId === character.id) return [`${character.name} commands ${army.name}; transfer command first`];
    if (character.ranks.command > 0 && commanders(state, character.nationId) <= 1) return [`${character.name} is the nation's last commander: without one the nation falls`];
    return [];
  },
  execute(ctx) {
    const c = ctx.character;
    for (const aid of c.artifacts) {
      const art = ctx.state.artifacts[aid];
      if (art) art.location = { kind: 'hex', hex: c.hex };
    }
    // remember the highest number in use so the retired id is never issued again
    const seq = (ctx.state.characterSeq ??= {});
    seq[c.nationId] = Math.max(seq[c.nationId] ?? 0, nextCharacterIdentity(ctx.state, c.nationId).k - 1);
    delete ctx.state.characters[c.id];
    return { success: true, text: `${c.name} retires.`, hexes: [c.hex], data: { retiredCharacterId: c.id } };
  },
};

/** Rulebook relation levels, -2..2: hated, disliked, neutral, tolerant, friendly. */
const RELATION_LABELS = ['hated', 'disliked', 'neutral', 'tolerant', 'friendly'] as const;
export const relationLabel = (r: Relation): string => RELATION_LABELS[r + 2]!;

/** Allegiance a nation belongs to for relation limits (committed side, else its own). */
const allegiance = (state: GameState, id: NationId): string => {
  const n = state.nations[id];
  return n ? n.committedAlliance ?? n.alliance : '';
};

/**
 * Why `nationId` may not move its relation to `target` by `delta` (null when it may).
 * Neutrals (uncommitted, on either side) may be set to any level; otherwise allies may only be
 * warmed to and opponents only cooled towards. Shared with the UI's nation list.
 */
export function relationChangeBlock(state: GameState, nationId: NationId, target: NationId, delta: -1 | 1): string | null {
  const t = state.nations[target];
  if (!t) return null;
  const next = (state.nations[nationId]?.relations[target] ?? 0) + delta;
  if (next > 2) return `We are already friendly towards ${t.name}.`;
  if (next < -2) return `We already hate ${t.name}.`;
  const mine = allegiance(state, nationId);
  const theirs = allegiance(state, target);
  if (mine === 'neutral' || theirs === 'neutral') return null;
  if (mine === theirs && delta < 0) return `${t.name} is our ally: relations with allies cannot be worsened.`;
  if (mine !== theirs && delta > 0) return `${t.name} serves the other side: relations with opponents cannot be improved.`;
  return null;
}

/**
 * 180 Upgrade / 185 Downgrade Relations (command, easy): from the capital, one level up or
 * down; success by command rank (rules.command.relations). Allies can only be upgraded, the
 * opposing allegiance only downgraded; with an uncommitted neutral (either side) anything goes.
 */
function adjustRelations(delta: -1 | 1): OrderDefinition {
  return {
    code: delta > 0 ? 'upgrade_relations' : 'downgrade_relations',
    name: delta > 0 ? 'Upgrade Relations' : 'Downgrade Relations',
    phase: 'admin',
    requiredRank: { kind: 'command', min: RULES.command.relations.minRank },
    description: delta > 0
      ? 'Easy. From your capital, improve your relation with another nation by one level. Levels run hated, disliked, neutral, tolerant, friendly. Not toward the opposing alliance; toward neutrals any level. Success by command rank.'
      : 'Easy. From your capital, worsen your relation with another nation by one level. Levels run friendly, tolerant, neutral, disliked, hated. Not toward your allies; toward neutrals any level. Success by command rank.',
    params: [{ name: 'nationId', type: 'nationId', owner: 'other', label: 'Nation' }],
    validate({ state, nationId, character }, order) {
      if (capitalOf(state, nationId)?.hex !== character.hex) return ['The character must be at the national capital.'];
      const target = str(order.params.nationId);
      const t = state.nations[target];
      if (!t) return [];
      const why = relationChangeBlock(state, nationId, target, delta);
      return why ? [why] : [];
    },
    execute(ctx, order) {
      const target = ctx.state.nations[str(order.params.nationId)]!;
      const relations = ctx.state.nations[ctx.nationId]!.relations;
      const r = ctx.rules.command.relations;
      const p = actionChance(r.base, effectiveRank(ctx.state, ctx.character, 'command'), r.rankFactor, 0, r.minChance, r.maxChance);
      const from = (relations[target.id] ?? 0) as Relation;
      if (!ctx.rng.chance(p)) return { success: false, text: `relations toward ${target.name} stay ${relationLabel(from)} (chance ${p}%).`, data: { chance: p, nationId: target.id, relation: from } };
      const next = (from + delta) as Relation;
      relations[target.id] = next;
      return { success: true, text: `Relations toward ${target.name}: ${relationLabel(from)} -> ${relationLabel(next)} (chance ${p}%).`, data: { chance: p, nationId: target.id, relation: next } };
    },
  };
}

export const adminModule: EngineModule = {
  id: 'admin',
  orders: [adjustRelations(1), adjustRelations(-1), setTax, nameCharacter, retireCharacter, pass],
};
