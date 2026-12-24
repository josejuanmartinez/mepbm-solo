import { allianceText, TROOP_LABELS } from './nation';
import { ARTIFACT_GROUPS, artifactGroup, type ArtifactGroup } from './effectText';
import { artifactLeadText } from './startingLore';
/**
 * Pure order-editor helpers (no DOM): which orders a character may pick, the
 * candidate values for entity parameters, route previews for movement orders,
 * pending-order bookkeeping and the turn-sheet summary. Unit-tested in
 * tests/ui/orders.test.ts.
 */
import { armyAtMarch, commandedArmy, disbandsArmy, prospectiveArmy, troopTypesPresent, willLeadCompany } from '../../engine/army';
import { abilityWaivesRank } from '../../engine/abilities';
import { artifactLocation, knownSpells, spellDifficulty, spellPrerequisite } from '../../engine/effects';
import { researchBlocks } from '../../engine/arcana';
import { relationChangeBlock } from '../../engine/orders/admin';
import { distanceIds, hexLabel } from '../../engine/hex';
import { navyStepCost, armyStepCost, relationToward, characterRoute, characterStepCost, findRoute, planArmyMove, planRoute, type StepCost } from '../../engine/movement';
import { validateOrders } from '../../engine/orders/validate';
import { type OrderRegistry } from '../../engine/orders';
import { ordersAllowed, RULES } from '../../engine/rules';
import { inControl } from '../../engine/hostages';
import { armyTroopCount, mapOwnerName, isArmyVisible, isCharacterVisible, isPcVisible, nationName, type HexSet } from '../../engine/state';
import { nationSide } from '../../engine/odds';
import { encounterReplyText } from '../../engine/encounters';
import { goldRouteBlock, isTradeEnemy } from '../../engine/economy';
import { SCENARIOS } from '../../engine/data';
import type {
  Character,
  CharacterId,
  GameState,
  HexId,
  NationId,
  Order,
  OrderInfo,
  OrderParamSpec,
  OrderParamValue,
  Phase,
  RulesConfig,
  Spell,
} from '../../engine/types';
import { PHASES } from '../../engine/types';

// ---------------------------------------------------------------------------
// Order catalogue for a character
// ---------------------------------------------------------------------------

export const PHASE_CATEGORY: Record<Phase, string> = {
  admin: 'Administration',
  emissary: 'Emissary',
  agent: 'Agent',
  mage: 'Magic',
  recruitment: 'Army administration',
  movement: 'Movement',
  combat: 'Combat',
  postCombat: 'Post-combat',
  economy: 'Economy',
  ranks: 'Ranks',
};

export interface OrderChoice {
  info: OrderInfo;
  /** Why the character cannot issue it (undefined = available). */
  unavailable?: string;
}

export interface OrderGroup {
  phase: Phase;
  label: string;
  orders: OrderChoice[];
}

/** Can the character act at all this turn? */
export function canAct(c: Character): boolean {
  return c.status === 'active' || c.status === 'hidden';
}

/** Rank/champion availability of an order for a character (no param checks). */
export function orderAvailability(c: Character, info: OrderInfo, registry: OrderRegistry, state?: GameState, rules?: RulesConfig): string | undefined {
  if (!canAct(c)) return `${c.name} cannot act (${c.status})`;
  const def = registry.get(info.code);
  if (info.code === 'use_hiding_artifact' && !c.artifacts.includes('ja041')) return 'requires the Mantle of Doriath';
  if (def?.championOnly && !c.champion) return 'champions only';
  const rr = info.requiredRank;
  // A nation's ability may let any of its characters do it (scouting, uncovering secrets).
  const waived = !!rr && !!state && !!rules && abilityWaivesRank(state, c.nationId, info.code, rr.kind, c.ranks[rr.kind] ?? 0, rules);
  if (rr && !waived && (c.ranks[rr.kind] ?? 0) < rr.min) return `needs ${rr.kind} ${rr.min}`;
  return undefined;
}

/**
 * Orders grouped by phase category (phase order). With `includeUnavailable`
 * the rank-blocked ones are kept with a reason, otherwise dropped.
 */
export function ordersForCharacter(
  c: Character,
  registry: OrderRegistry,
  rules: RulesConfig,
  includeUnavailable = false,
  state?: GameState,
): OrderGroup[] {
  const groups = new Map<Phase, OrderGroup>();

  for (const info of registry.list(rules)) {
    let unavailable = orderAvailability(c, info, registry, state, rules);
    if (!unavailable && state) {
      const pc = state.pcs[state.hexes[c.hex]?.pcId ?? ''];
      const commands = !!commandedArmy(state, c);
      // Command taken over or hired this turn (army administration runs before movement).
      const willCommand = !!prospectiveArmy(state, c);
      if (['upgrade_relations', 'downgrade_relations', 'set_tax'].includes(info.code) &&
          (!pc?.capital || pc.nationId !== c.nationId)) unavailable = 'requires your capital';
      if (['market_buy', 'market_sell', 'name_character'].includes(info.code) && pc?.nationId !== c.nationId) unavailable = 'requires your settlement';
      if (info.code === 'nation_sell' && !(pc?.nationId === c.nationId && pc.capital)) unavailable = 'requires your capital';
      if (['join_army', 'leave_army', 'create_army'].includes(info.code) && commands) unavailable = 'already commands an army';
      // Resolve command after pending hires, disbands and handovers.
      if (info.code === 'move_character' && willCommand) unavailable = 'use Move Army or transfer command first';
      if (isArmyMove(info.code) && !willCommand) unavailable = commands ? (disbandsArmy(state, c) ? 'the army is disbanded this turn: use Move Character' : 'hands over command this turn') : 'requires an army commander';
      if (info.code === 'disband_army' && !commands) unavailable = 'requires an army commander';
      if (['attack_army', 'attack_pc', 'destroy_pc', 'defend'].includes(info.code) && !commands) unavailable = 'requires an army commander';
      if (info.code === 'attack_army' && commands) {
        // Only with an army to fight: one in the hex now, unless the army marches elsewhere first.
        const army = commandedArmy(state, c)!;
        const marches = state.pendingOrders.some((o) => o.characterId === c.id && isArmyMove(o.code));
        const foes = Object.values(state.armies).some((a) => a.hex === army.hex && a.nationId !== army.nationId && armyTroopCount(a) > 0 &&
          relationToward(state, army.nationId, a.nationId) <= RULES.combat.attackMaxRelation);
        if (!marches && !foes) unavailable = 'no enemy army at this hex';
      }
      if (info.code === 'transfer_command' && !commands && c.companyLeaderId !== c.id)
        unavailable = 'requires an army or company commander';
      const company = willLeadCompany(state, c);
      if (info.code === 'move_company' && !company) unavailable = 'requires a company commander';
      if (info.code === 'move_character' && company) unavailable = 'use Move Company';
      if (info.code === 'leave_army' && !c.armyId) unavailable = 'not travelling with an army';
      if (info.code === 'guard' && (!pc || (pc.hidden && pc.nationId !== c.nationId))) unavailable = 'requires a visible population centre';
      if (info.code === 'cast_spell' && !knownSpells(state, c).length) unavailable = 'no known spells';
    }
    if (unavailable && !includeUnavailable) continue;
    const g = groups.get(info.phase) ?? { phase: info.phase, label: PHASE_CATEGORY[info.phase], orders: [] };
    groups.set(info.phase, g);
    g.orders.push(unavailable ? { info, unavailable } : { info });
  }
  const phaseOrder = Object.keys(PHASE_CATEGORY) as Phase[];
  const result = [...groups.values()].sort((a, b) => phaseOrder.indexOf(a.phase) - phaseOrder.indexOf(b.phase));
  for (const group of result) {
    const number = ({ info }: OrderChoice) => info.numericCode ?? (Number.parseInt(info.name, 10) || Infinity);
    group.orders.sort((a, b) => number(a) - number(b));
  }
  return result;
}

// ---------------------------------------------------------------------------
// Parameter candidates
// ---------------------------------------------------------------------------

export interface Candidate {
  value: string;
  label: string;
  /** Why this choice cannot be used now (shown greyed out under "Show all"). */
  unavailable?: string;
  /** Nesting under a prerequisite (spell lists: easy 0, average 1, hard 2). */
  depth?: number;
  /** Tree group (spell list) the depth nests within. */
  group?: string;
  /** Shown for structure only (e.g. an already known parent spell); never pickable. */
  context?: string;
  /** Hex to centre on when previewing this candidate. */
  hex?: HexId;
  /** Section heading (spell family); a header row is drawn where it changes. */
  heading?: string;
  /** People and armies: the bare name, their nation (as last known) and where they are, for the pill. */
  name?: string;
  nationId?: NationId;
  note?: string;
}

/** Spell families shown as sections in spell lists, in display order, by spell list. */
const SPELL_FAMILIES: [family: string, lists: string[]][] = [
  ['Healing', ['Healing Mastery', 'Healing Ways']],
  ['Protection', ['Barrier Mastery', 'Resistance Mastery']],
  ['Army combat', ['Fire Mastery', 'Word Mastery', 'Wind Mastery', 'Dark Summons']],
  ['Movement', ['Movement Mastery', 'Return Mastery', 'Teleport Mastery']],
  ['Scrying', ['Perceptions', 'Scrying', 'Hidden Visions']],
  ['Lore', ['Divinations', 'Artifact Lore']],
  ['Curses', ['Spirit Mastery']],
  ['Conjuring', ['Conjuring Ways']],
];

export function spellFamily(s: Spell): { family: string; rank: number } {
  const list = s.list ?? s.school;
  const i = SPELL_FAMILIES.findIndex(([, lists]) => lists.includes(list));
  return i < 0 ? { family: 'Other', rank: SPELL_FAMILIES.length } : { family: SPELL_FAMILIES[i]![0], rank: i };
}

export interface CandidateContext {
  state: GameState;
  nationId: NationId;
  character: Character;
  /** Hexes the nation currently sees (fog of war). */
  visible: HexSet;
  orderCode: string;
  /** Rules in play (defaults to the standard set). */
  rules?: RulesConfig;
}

/** Our own first, then nation by nation, each list by name; the nation is the heading when there are several. */
function byNation(state: GameState, me: NationId, list: Candidate[]): Candidate[] {
  const several = new Set(list.map((c) => c.nationId)).size > 1;
  const title = (c: Candidate): string => (c.nationId ? nationName(state, c.nationId) : '');
  return list.map((c) => (several && c.nationId ? { ...c, heading: title(c) } : c))
    .sort((a, b) => Number(b.nationId === me) - Number(a.nationId === me) || title(a).localeCompare(title(b)) || a.label.localeCompare(b.label));
}

/**
 * Targets of spells that seek out or read a person: enemies and neutrals only, never our own side.
 * Every nation knows who served the others at the start; people hired later appear once sighted.
 */
export function rivalCandidates(state: GameState, me: NationId, known: Candidate[]): Candidate[] {
  const side = nationSide(state, me);
  const rival = (id: NationId): boolean => id !== me && !state.nations[id]?.eliminated && (side === null || nationSide(state, id) !== side);
  const out = known.filter((c) => c.nationId && rival(c.nationId));
  for (const first of SCENARIOS[state.scenarioId]?.characters.characters ?? []) {
    const c = state.characters[first.id];
    if (!c || c.status === 'dead' || !rival(first.nationId) || out.some((x) => x.value === c.id)) continue;
    out.push({ value: c.id, label: c.name, name: c.name, nationId: first.nationId });
  }
  return byNation(state, me, out);
}

const dist = (a: HexId, b: HexId): number => {
  try {
    return distanceIds(a, b);
  } catch {
    return 9999;
  }
};

const byDistanceThenLabel =
  (from: HexId) =>
  (a: Candidate, b: Candidate): number =>
    dist(from, a.hex ?? from) - dist(from, b.hex ?? from) || a.label.localeCompare(b.label);

const humanize = (s: string): string => s.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (x) => x.toUpperCase());

/** Display label for an enum value. */
export const EDGE_WORDS: Record<string, string> = { NE: 'North-east', E: 'East', SE: 'South-east', SW: 'South-west', W: 'West', NW: 'North-west' };

export function enumLabel(value: string): string {
  const troop = TROOP_LABELS[value as keyof typeof TROOP_LABELS];
  return troop ?? EDGE_WORDS[value.toUpperCase()] ?? (value === 'rare' ? 'Mithril' : humanize(value));
}

const STATUS_NOTE: Record<Character['status'], string> = { active: '', hidden: ', hidden', captive: ', captive', dead: ', dead' };

/** Orders that act on troops the commander already has: only the types in the army are offered. */
const OWN_TROOP_ORDERS = new Set(['train_troops', 'equip_troops', 'transfer_troops', 'disband_troops']);

/**
 * Sensible dropdown values for an entity parameter (characterId, pcId, armyId,
 * nationId, artifactId, spellId) and for enums. Only what the ordering nation
 * may know is offered (fog of war); nearest first where it matters.
 * Returns null for types that use another input (hexId, hexPath, number, string, boolean).
 */
export function paramCandidates(ctx: CandidateContext, spec: OrderParamSpec): Candidate[] | null {
  const { state, nationId, character: me, visible } = ctx;
  const owner = spec.owner ?? 'any';
  const okOwner = (o: NationId | null | undefined): boolean => (owner === 'own' ? o === nationId : owner === 'other' ? o !== nationId : true);
  switch (spec.type) {
    case 'enum': {
      let values: readonly string[] = spec.values ?? [];
      const army = spec.name === 'troopType' && OWN_TROOP_ORDERS.has(ctx.orderCode) ? commandedArmy(state, me) : null;
      if (army) {
        const present: readonly string[] = troopTypesPresent(army);
        values = values.filter((v) => present.includes(v));
      }
      return values.map((v) => ({ value: v, label: enumLabel(v) }));
    }
    case 'characterId': {
      const out: Candidate[] = [];
      // Hostage orders: the captives we control here (transfer: only those this character holds).
      if (HOSTAGE_ORDERS.has(ctx.orderCode) && spec.label === 'Hostage') {
        for (const c of Object.values(state.characters)) {
          if (c.status !== 'captive' || !inControl(state, nationId, c, me.hex)) continue;
          if (ctx.orderCode === 'transfer_hostages' && c.heldById !== me.id) continue;
          out.push({ value: c.id, label: `${c.name} — ${nationName(state, c.nationId)} (${c.heldById ? 'held by ' + (state.characters[c.heldById]?.name ?? '?') : 'imprisoned'})`, hex: c.hex });
        }
        return out;
      }
      if (ctx.orderCode === 'offer_ransom') {
        for (const [id, d] of Object.entries(state.ransoms ?? {})) {
          const c = state.characters[id];
          if (!c || d.nationId === nationId) continue;
          out.push({ value: id, label: `${c.name} — ${nationName(state, c.nationId)} (ransom ${d.amount} gold, asked by ${nationName(state, d.nationId)})` });
        }
        return out;
      }
      const local = isLocalTarget(ctx.orderCode, spec);
      for (const c of Object.values(state.characters)) {
        if (local && c.hex !== me.hex) continue;
        if (ctx.orderCode === 'join_company' && (c.hex !== me.hex || !willLeadCompany(state,c))) continue;
        if (ctx.orderCode === 'transfer_command') {
          if (c.hex !== me.hex || !c.ranks.command || !canAct(c)) continue;
          if (me.companyLeaderId === me.id ? c.armyId || (c.companyLeaderId && c.companyLeaderId !== c.id && c.companyLeaderId !== me.id)
            : commandedArmy(state,c) || c.companyLeaderId === c.id) continue;
        }
        if (c.id === me.id || c.status === 'dead' || !okOwner(c.nationId)) continue;
        const own = c.nationId === nationId;
        const guards = ctx.orderCode === 'guard_character';
        if (!own && !isCharacterVisible(c, nationId, visible, state) && !(guards && c.captorNationId === nationId)) continue;
        out.push({ value: c.id, label: `${c.name} (${hexLabel(c.hex)}${STATUS_NOTE[c.status]})`, hex: c.hex, name: c.name, nationId: c.nationId, note: hexLabel(c.hex) + STATUS_NOTE[c.status] });
      }
      // Use the reported location, never the character's current hidden position.
      if (owner !== 'own') {
        for (const k of Object.values(state.characterSightings?.[nationId] ?? {})) {
          if (!okOwner(k.nationId) || out.some(x => x.value === k.id)) continue;
          if (ctx.orderCode === 'guard_character' || (local && (k.hex !== me.hex || k.turn < state.turn - 1))) continue;
          out.push({ value: k.id, label: `${k.name} (last seen ${hexLabel(k.hex)}, turn ${k.turn})`, hex: k.hex, name: k.name, nationId: k.nationId, note: `${hexLabel(k.hex)}, turn ${k.turn}` });
        }
      }
      // Intel-only sightings (not currently visible).
      if (owner !== 'own' && !local) {
        for (const snap of Object.values(state.intel[nationId] ?? {})) {
          for (const k of snap.characters ?? []) {
            if (k.id === me.id || k.nationId === nationId || out.some((x) => x.value === k.id) || !state.characters[k.id]) continue;
            out.push({ value: k.id, label: `${k.name} (last seen ${hexLabel(snap.hex)}, turn ${snap.turn})`, hex: snap.hex, name: k.name, nationId: k.nationId, note: `${hexLabel(snap.hex)}, turn ${snap.turn}` });
          }
        }
      }
      return byNation(state, nationId, out);
    }
    case 'pcId': {
      const out: Candidate[] = [];
      const local = isLocalTarget(ctx.orderCode, spec);
      for (const pc of Object.values(state.pcs)) {
        if (!okOwner(pc.nationId)) continue;
        if (local && pc.hex !== me.hex) continue;
        const own = pc.nationId === nationId;
        // Caravans never go to an enemy.
        if (ctx.orderCode === 'caravan_transport' && !own && (!pc.nationId || isTradeEnemy(state, nationId, pc.nationId, RULES))) continue;
        const snap = state.intel[nationId]?.[pc.hex]?.pc;
        if (!own && !isPcVisible(pc, nationId, visible) && snap?.id !== pc.id) continue;
        const who = own ? '' : ` — ${mapOwnerName(state, pc)}`;
        out.push({ value: pc.id, label: `${pc.name} (${hexLabel(pc.hex)})${who}`, hex: pc.hex, heading: own ? nationName(state, nationId) : mapOwnerName(state, pc) });
      }
      // Our own first, then by nation, each list by name.
      const mine = nationName(state, nationId);
      return out.sort((a, b) => Number(b.heading === mine) - Number(a.heading === mine) || a.heading!.localeCompare(b.heading!) || a.label.localeCompare(b.label));
    }
    case 'armyId': {
      const out: Candidate[] = [];
      const mine = commandedArmy(state, me);
      const local = isLocalTarget(ctx.orderCode, spec);
      for (const a of Object.values(state.armies)) {
        if (!okOwner(a.nationId)) continue;
        if (local && a.hex !== me.hex) continue;
        if (ctx.orderCode === 'transfer_troops' && a.id === mine?.id) continue;
        const own = a.nationId === nationId;
        if (!own && !isArmyVisible(a, nationId, visible)) continue;
        out.push({ value: a.id, label: `${a.name} (${hexLabel(a.hex)})`, hex: a.hex, name: a.name, nationId: a.nationId, note: hexLabel(a.hex) });
      }
      return out.sort(byDistanceThenLabel(me.hex));
    }
    case 'nationId': {
      // Attack Army: the foreign armies at this hex, one choice per nation, the strongest first.
      if (ctx.orderCode === 'attack_army') {
        const here = Object.values(state.armies)
          .filter((a) => a.hex === me.hex && a.nationId !== ctx.nationId && armyTroopCount(a) > 0 && isArmyVisible(a, ctx.nationId, ctx.visible))
          .sort((a, b) => armyTroopCount(b) - armyTroopCount(a));
        const seen = new Set<string>();
        const out: Candidate[] = [];
        for (const a of here) {
          if (seen.has(a.nationId)) continue;
          seen.add(a.nationId);
          // Allies and friends cannot be attacked: leave them out of the list.
          if (relationToward(state, ctx.nationId, a.nationId) > RULES.combat.attackMaxRelation) continue;
          out.push({ value: a.nationId, label: `${a.name} (${nationName(state, a.nationId)})`, hex: a.hex });
        }
        return out;
      }
      const out: Candidate[] = [];
      for (const n of Object.values(state.nations)) {
        if (n.eliminated || !okOwner(n.id)) continue;
        const side = allianceText(n);
        const delta = ctx.orderCode === 'upgrade_relations' ? 1 : ctx.orderCode === 'downgrade_relations' ? -1 : 0;
        const why = delta ? relationChangeBlock(state, ctx.nationId, n.id, delta) : null;
        out.push({ value: n.id, label: `${n.name} (${side})`, ...(why ? { unavailable: why } : {}) });
      }
      return out.sort((a, b) => a.value.localeCompare(b.value));
    }
    case 'artifactId': {
      const out: { c: Candidate; group: ArtifactGroup }[] = [];
      for (const a of Object.values(state.artifacts)) {
        const loc = a.location;
        let rank = 3;
        let where = '';
        if (loc.kind === 'character' && loc.characterId === me.id) {
          rank = 0;
          where = 'carried';
        } else if (loc.kind === 'character' && state.characters[loc.characterId]?.nationId === nationId) {
          rank = 1;
          where = `held by ${state.characters[loc.characterId]!.name}`;
        } else if (loc.kind === 'hex' && loc.hex === me.hex && !a.hidden) {
          rank = 1;
          where = 'lying here';
        } else where = artifactLeadText(state, a.id, nationId);
        if (ctx.orderCode === 'use_hiding_artifact' && (rank !== 0 || a.id !== 'ja041')) continue;
        if (ctx.orderCode === 'pick_up_artifact' && (loc.kind !== 'hex' || loc.hex !== me.hex)) continue;
        if ((ctx.orderCode === 'drop_artifact' || ctx.orderCode === 'transfer_artifact') && rank !== 0) continue;
        const group = artifactGroup(a);
        out.push({ c: { value: a.id, label: where ? `${a.name} (${where})` : a.name, name: a.name, heading: group }, group });
      }
      // By kind of power, then by name.
      return out.sort((x, y) => ARTIFACT_GROUPS.indexOf(x.group) - ARTIFACT_GROUPS.indexOf(y.group) || x.c.name!.localeCompare(y.c.name!)).map((x) => x.c);
    }
    case 'spellId': {
      const known = new Set(knownSpells(state, me));
      if (ctx.orderCode === 'cast_spell') {
        return Object.values(state.spells).filter((s) => known.has(s.id))
          .map((s) => ({ s, f: spellFamily(s) }))
          .sort((a, b) => a.f.rank - b.f.rank || a.s.name.localeCompare(b.s.name))
          .map(({ s, f }) => ({ value: s.id, heading: f.family, label: `${s.name}${s.cost.gold ? ` (${s.cost.gold} gold)` : ''}` }));
      }
      // Research: a tree per spell list (easy, then average, then hard). Known spells stay in as greyed
      // parents so every indented spell sits under its own list; others carry why they are locked.
      const order = ['easy', 'average', 'hard'];
      const listOf = (s: Spell): string => s.list ?? s.school;
      const learnable = Object.values(state.spells).filter((s) => s.learnable || s.lost || known.has(s.id));
      const minDepth: Record<string, number> = {};
      for (const s of learnable) {
        const d = order.indexOf(spellDifficulty(s));
        minDepth[listOf(s)] = Math.min(minDepth[listOf(s)] ?? 9, d);
      }
      const lists = new Set(learnable.filter((s) => !known.has(s.id)).map(listOf));
      return learnable.filter((s) => lists.has(listOf(s)))
        .map((s) => {
          const depth = order.indexOf(spellDifficulty(s)) - (minDepth[listOf(s)] ?? 0);
          if (known.has(s.id)) {
            return { s, depth, c: { value: s.id, label: `${s.name} (${spellDifficulty(s)}) \u2014 known`, depth, group: listOf(s), context: 'Already known' } };
          }
          const rank = me.ranks[s.requiredRank.kind] ?? 0;
          const why = [
            ...(rank < s.requiredRank.min ? [`needs ${s.requiredRank.kind} rank ${s.requiredRank.min} (has ${rank})`] : []),
            ...researchBlocks(state, me, s),
            ...[spellPrerequisite(state, [...known], s)].filter((x): x is string => !!x),
          ];
          return { s, depth, c: { value: s.id, label: `${s.name} (${spellDifficulty(s)}, ${s.requiredRank.kind} ${s.requiredRank.min})`, depth, group: listOf(s), ...(why.length ? { unavailable: why.join('; ') } : {}) } };
        })
        .sort((a, b) => spellFamily(a.s).rank - spellFamily(b.s).rank || (a.s.list ?? a.s.school).localeCompare(b.s.list ?? b.s.school) || a.depth - b.depth || a.s.name.localeCompare(b.s.name))
        .map((x) => ({ ...x.c, heading: spellFamily(x.s).family }));
    }
    default:
      return null;
  }
}

/** Orders whose character/army target must stand in the ordering character's hex. */
const HOSTAGE_ORDERS = new Set(['transfer_hostages', 'release_hostage', 'interrogate_hostage', 'take_custody', 'imprison_hostage', 'execute_hostage', 'demand_ransom']);

const LOCAL_TARGET_ORDERS = new Set(['transfer_hostages', ...HOSTAGE_ORDERS,
  'assassinate', 'kidnap', 'rescue', 'challenge', 'guard_character', 'steal_artifact', 'recruit_character', 'transfer_artifact', 'transfer_command',
  'join_company', 'join_army', 'transfer_troops',
]);

/**
 * Is this parameter a target in the character's own hex? Every population-centre
 * order acts on the PC where the character stands (only spells reach farther),
 * and person/army orders like Transfer Command or Assassinate need the target present.
 * The editor fills a local PC automatically instead of offering a list.
 */
/** Orders whose PC parameters may name a population centre anywhere. */
const DISTANT_PC_ORDERS = new Set(['cast_spell', 'propose_allegiance', 'nation_transport', 'caravan_transport']);

export function isLocalTarget(code: string, spec: Pick<OrderParamSpec, 'type'>): boolean {
  if (spec.type === 'pcId') return !DISTANT_PC_ORDERS.has(code);
  if (spec.type === 'characterId' || spec.type === 'armyId') return LOCAL_TARGET_ORDERS.has(code);
  return false;
}

/** Order number of a pending order (lower numbers run first and are listed first). */
export function orderSequence(registry: OrderRegistry, code: string): number {
  const def = registry.get(code);
  return def ? registry.sequence(def) : Infinity;
}

/** Where an order falls in the turn, as the engine runs it (turn.ts): phase, then priority, then order number. */
export function compareOrderTiming(registry: OrderRegistry, a: string, b: string): number {
  const da = registry.get(a), db = registry.get(b);
  if (!da || !db) return (da ? 0 : 1) - (db ? 0 : 1);
  return PHASES.indexOf(da.phase) - PHASES.indexOf(db.phase) || (da.priority ?? 0) - (db.priority ?? 0) ||
    registry.sequence(da) - registry.sequence(db);
}

/** A character's pending orders re-sorted by when they resolve (stable); other characters untouched. */
export function sortCharacterOrders(pending: readonly Order[], characterId: CharacterId, registry: OrderRegistry): Order[] {
  const mine = characterOrders(pending, characterId)
    .map((o, i) => ({ o, i }))
    .sort((a, b) => compareOrderTiming(registry, a.o.code, b.o.code) || a.i - b.i)
    .map((x) => x.o);
  return [...pending.filter((o) => o.characterId !== characterId), ...mine];
}

/** Short where-is text for an artifact the nation holds (for lists). */
export function ownArtifactText(state: GameState, artifactId: string): string {
  const a = state.artifacts[artifactId];
  return a ? artifactLocation(state, a).text : artifactId;
}

// ---------------------------------------------------------------------------
// Movement preview
// ---------------------------------------------------------------------------

export interface RoutePreview {
  /** Start hex followed by every hex of the route (whole requested route). */
  route: HexId[];
  /** Hexes reachable this turn (start excluded). */
  reachable: HexId[];
  /** Cumulative MP for each reachable hex. */
  costs: number[];
  /** Movement points of the whole route and of the part that fits. */
  fullCost: number;
  usedCost: number;
  allowance: number;
  outOfPoints: boolean;
  /** Set when only a lack of food keeps the army from a mountain. */
  hungry?: string;
  error?: string;
}

const strList = (v: OrderParamValue | undefined): string[] | undefined =>
  Array.isArray(v) ? (v as unknown[]).filter((x): x is string => typeof x === 'string') : undefined;

/** Is this order a route-type movement order this preview understands? */
export function isMovementOrder(code: string): boolean {
  return code === 'move_character' || code === 'move_company' || isArmyMove(code);
}

export function isArmyMove(code: string): boolean {
  return code === 'move_navy' || code === 'move_army' || code === 'force_march';
}

/**
 * Route preview for move_character / move_army from the current order params
 * (destination -> engine's cheapest route; path -> as given). Null if the order
 * has no route yet.
 */
export function previewRoute(state: GameState, c: Character, order: Order, rules: RulesConfig): RoutePreview | null {
  const path = strList(order.params.path);
  const dest = typeof order.params.destination === 'string' && order.params.destination ? order.params.destination : undefined;
  if (!path?.length && !dest) return null;
  if (isArmyMove(order.code) && !disbandsArmy(state, c)) {
    const army = prospectiveArmy(state, c);
    if (!army) return { route: [c.hex], reachable: [], costs: [], fullCost: 0, usedCost: 0, allowance: 0, outOfPoints: false, error: `${c.name} does not command an army` };
    const plan = planArmyMove(state, armyAtMarch(state, c, army), { naval: order.code === 'move_navy', ...(path?.length ? { path } : {}), ...(dest && !path?.length ? { destination: dest } : {}), evasive: order.params.evasive === true, forced: order.code === 'force_march' || order.params.forcedMarch === true }, rules);
    if (typeof plan === 'string') return { route: [army.hex, ...(path ?? (dest ? [dest] : []))], reachable: [], costs: [], fullCost: 0, usedCost: 0, allowance: 0, outOfPoints: false, error: plan };
    return {
      route: [army.hex, ...plan.route],
      reachable: plan.steps.map((s) => s.hex),
      costs: plan.steps.map((s) => s.cost),
      fullCost: plan.fullCost,
      usedCost: plan.steps[plan.steps.length - 1]?.cost ?? 0,
      allowance: plan.allowance,
      outOfPoints: plan.outOfPoints,
      ...(plan.hungry ? { hungry: plan.hungry } : {}),
    };
  }
  const allowance = rules.movement.characterPoints;
  const cost: StepCost = (a, b) => characterStepCost(state, a, b, rules);
  let route: HexId[];
  if (path?.length) {
    route = path[0] === c.hex ? path.slice(1) : path;
  } else {
    if (dest === c.hex) return { route: [c.hex], reachable: [], costs: [], fullCost: 0, usedCost: 0, allowance, outOfPoints: false, error: 'already there' };
    const found = characterRoute(state, c.hex, dest!);
    if (!found) return { route: [c.hex, dest!], reachable: [], costs: [], fullCost: 0, usedCost: 0, allowance, outOfPoints: false, error: `no route to ${hexLabel(dest!)}` };
    route = found;
  }
  const plan = planRoute(c.hex, route, path?.length ? cost : () => 1, allowance);
  if (typeof plan === 'string') return { route: [c.hex, ...route], reachable: [], costs: [], fullCost: 0, usedCost: 0, allowance, outOfPoints: false, error: plan };
  return {
    route: [c.hex, ...route],
    reachable: plan.steps.map((s) => s.hex),
    costs: plan.steps.map((s) => s.cost),
    fullCost: plan.fullCost,
    usedCost: plan.steps[plan.steps.length - 1]?.cost ?? 0,
    allowance,
    outOfPoints: plan.outOfPoints,
  };
}

/**
 * Append a clicked hex to a path being built: adjacent hexes are appended as
 * is; farther ones are joined by the cheapest route (character or army costs).
 */
export function extendPath(state: GameState, c: Character, code: string, path: HexId[], hex: HexId, rules: RulesConfig): HexId[] {
  const start = path[path.length - 1] ?? c.hex;
  if (hex === start) return path;
  const now = isArmyMove(code) ? prospectiveArmy(state, c) : undefined;
  const army = now && armyAtMarch(state, c, now);
  const cost: StepCost = army ? (a, b) => (code === 'move_navy' ? navyStepCost : armyStepCost)(state, army, a, b, rules) : (a, b) => characterStepCost(state, a, b, rules);
  if (dist(start, hex) === 1) return [...path, hex];
  const found = findRoute(state, start, hex, cost);
  return found ? [...path, ...found.hexes] : [...path, hex];
}

// ---------------------------------------------------------------------------
// Pending orders
// ---------------------------------------------------------------------------

/** Number of order slots of a character (2, champions 3). */
export function orderSlots(rules: RulesConfig, c: Character): number {
  return ordersAllowed(rules, c);
}

/** The character's pending orders in slot order (index into the slot array; missing = empty). */
export function characterOrders(pending: readonly Order[], characterId: CharacterId): Order[] {
  return pending.filter((o) => o.characterId === characterId);
}

/**
 * Replace (or with `order` null, clear) slot `slot` of a character; other
 * characters' orders keep their positions. Returns a new array.
 */
export function setCharacterOrder(pending: readonly Order[], characterId: CharacterId, slot: number, order: Order | null): Order[] {
  const mine = characterOrders(pending, characterId);
  const next = [...mine];
  if (order) {
    if (slot < next.length) next[slot] = order;
    else next.push(order);
  } else if (slot < next.length) {
    next.splice(slot, 1);
  }
  const others = pending.filter((o) => o.characterId !== characterId);
  return [...others, ...next];
}

/** Drop params that are empty strings/arrays or undefined (the validator treats them as missing anyway). */
export function cleanParams(params: Record<string, OrderParamValue | undefined>): Record<string, OrderParamValue> {
  const out: Record<string, OrderParamValue> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (typeof v === 'number' && !Number.isFinite(v)) continue;
    out[k] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Orders summary (turn sheet)
// ---------------------------------------------------------------------------

export interface SummaryOrder {
  order: Order;
  name: string;
  /** Param values rendered for display. */
  details: string;
  errors: string[];
}

export interface SummaryRow {
  character: Character;
  slots: number;
  orders: SummaryOrder[];
  warnings: string[];
}

/** Transport by Caravans: gold moves only between capitals, so other places drop out and blocked ones say why. */
export function goldTargets(state: GameState, nationId: NationId, param: string, cands: Candidate[]): Candidate[] {
  return cands.filter((x) => state.pcs[x.value]?.capital && (param === 'fromPcId') === (state.pcs[x.value]!.nationId === nationId))
    .map((x) => {
      const why = param === 'fromPcId' ? '' : goldRouteBlock(state, nationId, state.pcs[x.value]!.nationId!, RULES);
      return why ? { ...x, unavailable: why } : x;
    });
}

/** Render one param value as player-facing text (names, hex labels). */
export function formatParamValue(state: GameState, spec: OrderParamSpec | undefined, v: OrderParamValue): string {
  if (Array.isArray(v)) return (v as unknown[]).map((x) => (typeof x === 'string' && state.hexes[x] ? hexLabel(x) : String(x))).join(' > ');
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'number') return String(v);
  if (v === null) return '';
  switch (spec?.type) {
    case 'hexId': return state.hexes[v] ? hexLabel(v) : v;
    case 'characterId': return state.characters[v]?.name ?? v;
    case 'pcId': return state.pcs[v] ? `${state.pcs[v]!.name} (${hexLabel(state.pcs[v]!.hex)})` : v;
    case 'armyId': return state.armies[v]?.name ?? v;
    case 'nationId': return nationName(state, v);
    case 'artifactId': return state.artifacts[v]?.name ?? v;
    case 'spellId': return state.spells[v]?.name ?? v;
    case 'enum': return enumLabel(v);
    default: return v;
  }
}

export function describeParams(state: GameState, info: OrderInfo | undefined, params: Record<string, OrderParamValue>): string {
  if (info?.code === 'respond_encounter') return encounterReplyText(state, state.encounters?.[state.playerNationId], params, RULES);
  return Object.entries(params)
    .map(([k, v]) => {
      const spec = info?.params.find((p) => p.name === k);
      return `${spec?.label ?? k}: ${formatParamValue(state, spec, v)}`;
    })
    .join(', ');
}

/**
 * The player's turn sheet: every own character that can act, its orders with
 * validation errors, and warnings (no orders, unused slots, captive...).
 */
export function ordersSummary(state: GameState, registry: OrderRegistry, rules: RulesConfig): SummaryRow[] {
  const nationId = state.playerNationId;
  const rows: SummaryRow[] = [];
  const chars = Object.values(state.characters)
    .filter((c) => c.nationId === nationId && c.status !== 'dead')
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const c of chars) {
    const slots = orderSlots(rules, c);
    const mine = characterOrders(state.pendingOrders, c.id);
    const orders: SummaryOrder[] = validateOrders(state, nationId, mine, { rules, registry }).map(({ order: o, errors }) => {
      const info = registry.info(o.code, rules);
      return { order: o, name: info?.name ?? o.code, details: describeParams(state, info, o.params), errors };
    });
    const warnings: string[] = [];
    if (!canAct(c)) warnings.push(`${c.status} — cannot act`);
    else if (mine.length === 0) warnings.push('no orders');
    else if (mine.length < slots) warnings.push(`${slots - mine.length} unused order slot${slots - mine.length > 1 ? 's' : ''}`);
    if (mine.length > slots) warnings.push(`too many orders (${mine.length}/${slots})`);
    const codes = mine.map((o) => isArmyMove(o.code) ? 'move_army' : o.code);
    const dup = codes.find((x, i) => codes.indexOf(x) !== i);
    if (dup && !registry.get(dup)?.allowDuplicate) warnings.push(`order "${dup}" given twice`);
    rows.push({ character: c, slots, orders, warnings });
  }
  return rows;
}

export function orderProgress(rows: SummaryRow[]) {
  const active = rows.filter(r => canAct(r.character));
  const missing = active.reduce((sum, r) => sum + Math.max(0, r.slots - r.orders.length), 0);
  const invalid = rows.reduce((sum, r) => sum + r.orders.filter(o => o.errors.length).length, 0);
  const unfinished = active.filter(r => r.orders.length !== r.slots || r.orders.some(o => o.errors.length));
  return {
    missing, invalid, unfinished: unfinished.map(r => r.character.id),
    total: active.length, ready: active.length - unfinished.length,
    complete: active.length > 0 && !missing && !invalid,
  };
}

/** Characters (ids) that can act but have no orders, in id order. */
export function charactersWithoutOrders(state: GameState): CharacterId[] {
  const withOrders = new Set(state.pendingOrders.map((o) => o.characterId));
  return Object.values(state.characters)
    .filter((c) => c.nationId === state.playerNationId && canAct(c) && !withOrders.has(c.id))
    .map((c) => c.id)
    .sort();
}

/** Next character id after `current` (wrapping) from a list; null if the list is empty. */
export function nextInCycle(ids: readonly string[], current: string | null): string | null {
  if (ids.length === 0) return null;
  if (!current) return ids[0]!;
  const after = ids.find((id) => id > current);
  return after ?? ids[0]!;
}
