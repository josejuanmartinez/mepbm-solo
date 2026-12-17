/**
 * Admin-phase orders: tax rate, gold transfers, naming/retiring characters,
 * relations. All numbers come from rules.json; display metadata is overridable
 * via data/orders.json.
 */
import { characterLimitForTurn } from '../rules';
import { PC_SIZES, RANK_KINDS, type Character, type CharacterId, type GameState, type NationId, type RankKind, type Relation, type RulesConfig } from '../types';
import type { EngineModule, OrderDefinition, OrderValidationContext } from './registry';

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
  name: 'Set Tax Rate',
  description: 'Change the nation tax rate (percent). Higher taxes raise gold but lower PC loyalty each turn.',
  params: [{ name: 'rate', type: 'number', integer: true, min: 0, max: 100, label: 'Tax rate %' }],
  validate({ rules }, order) {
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

const transferGold: OrderDefinition = {
  code: 'transfer_gold',
  phase: 'admin',
  name: 'Transfer Gold',
  description: 'Send gold from the treasury to another nation.',
  allowDuplicate: true,
  params: [
    { name: 'nationId', type: 'nationId', owner: 'other', label: 'Recipient' },
    { name: 'amount', type: 'number', integer: true, min: 1, label: 'Gold' },
  ],
  validate({ state, nationId }, order) {
    const errors: string[] = [];
    const target = state.nations[str(order.params.nationId)];
    if (target?.eliminated) errors.push(`${target.name} is eliminated`);
    const gold = state.nations[nationId]!.gold;
    if (num(order.params.amount) > gold) errors.push(`only ${gold} gold in the treasury`);
    return errors;
  },
  execute(ctx, order) {
    const from = ctx.state.nations[ctx.nationId]!;
    const to = ctx.state.nations[str(order.params.nationId)]!;
    const amount = num(order.params.amount);
    from.gold -= amount;
    to.gold += amount;
    ctx.report(to.id, {
      category: 'economy',
      text: `Received ${amount} gold from ${from.name}.`,
      data: { from: from.id, amount },
    });
    return { success: true, text: `Sent ${amount} gold to ${to.name}.`, data: { to: to.id, amount } };
  },
};

function nameValidate({ state, rules, nationId, character, turn }: OrderValidationContext, pcId: string): string[] {
  const errors: string[] = [];
  const pc = state.pcs[pcId];
  if (!pc) return errors; // param check reports it
  if (character.hex !== pc.hex) errors.push(`${character.name} must be at ${pc.name}`);
  if (PC_SIZES.indexOf(pc.size) < PC_SIZES.indexOf(rules.characters.nameMinPcSize)) {
    errors.push(`${pc.name} is too small (needs ${rules.characters.nameMinPcSize} or larger)`);
  }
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
  description: 'Recruit a new character at an own population center. The new character enters play next turn.',
  cost: (rules: RulesConfig) => rules.characters.nameCost,
  params: [
    { name: 'pcId', type: 'pcId', owner: 'own', label: 'Population center' },
    { name: 'rank', type: 'enum', values: RANK_KINDS, label: 'Class' },
  ],
  validate(ctx, order) {
    return nameValidate(ctx, str(order.params.pcId));
  },
  execute(ctx, order) {
    const pc = ctx.state.pcs[str(order.params.pcId)]!;
    const rank = str(order.params.rank) as RankKind;
    const { id, name } = reserveCharacterIdentity(ctx.state, ctx.nationId);
    const ranks = { command: 0, agent: 0, emissary: 0, mage: 0 };
    ranks[rank] = ctx.rules.characters.newCharacterRank;
    const c: Character = {
      id,
      name,
      nationId: ctx.nationId,
      hex: pc.hex,
      ranks,
      health: ctx.rules.setup.characterHealth,
      stealth: ctx.rules.setup.characterStealth,
      challenge: ctx.rules.setup.characterChallenge,
      artifacts: [],
      spells: [],
      status: 'active',
      champion: false,
      createdTurn: ctx.turn + 1,
    };
    ctx.state.characters[id] = c;
    const key = SCRATCH_NAMED(ctx.nationId);
    ctx.scratch[key] = ((ctx.scratch[key] as number | undefined) ?? 0) + 1;
    return {
      success: true,
      text: `${name} (${rank}) joins at ${pc.name}.`,
      hexes: [pc.hex],
      pcId: pc.id,
      data: { newCharacterId: id, rank },
    };
  },
};

const retireCharacter: OrderDefinition = {
  code: 'retire_character',
  phase: 'admin',
  name: 'Retire Character',
  description: 'The character leaves play permanently. Carried artifacts are left in the hex.',
  params: [],
  validate({ state, character }) {
    const army = character.armyId ? state.armies[character.armyId] : undefined;
    return army && army.commanderId === character.id ? [`${character.name} commands ${army.name}; transfer command first`] : [];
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

const RELATION_LABELS = ['hated', 'disliked', 'neutral', 'friendly', 'allied'] as const;
export const relationLabel = (r: Relation): string => RELATION_LABELS[r + 2]!;

const setRelation: OrderDefinition = {
  code: 'set_relation',
  phase: 'admin',
  name: 'Set Relations',
  description: 'Set the attitude toward another nation (-2 hated, -1 disliked, 0 neutral, 1 friendly, 2 allied).',
  allowDuplicate: true,
  params: [
    { name: 'nationId', type: 'nationId', owner: 'other', label: 'Nation' },
    { name: 'relation', type: 'number', integer: true, min: -2, max: 2, label: 'Relation' },
  ],
  execute(ctx, order) {
    const nation = ctx.state.nations[ctx.nationId]!;
    const target = ctx.state.nations[str(order.params.nationId)]!;
    const rel = num(order.params.relation) as Relation;
    nation.relations[target.id] = rel;
    return { success: true, text: `Relations toward ${target.name} set to ${relationLabel(rel)}.`, data: { nationId: target.id, relation: rel } };
  },
};

export const adminModule: EngineModule = {
  id: 'admin',
  orders: [setTax, transferGold, nameCharacter, retireCharacter, setRelation],
};
