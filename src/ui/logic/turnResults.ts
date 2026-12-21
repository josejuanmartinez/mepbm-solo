/**
 * Pure view-model for the turn results: short floating labels per hex (rising text on
 * the map) and widget cards (battles, scouting, orders, economy, victory conditions)
 * so the player does not need the written dispatches.
 */
import { hexLabel } from '../../engine/hex';
import type { OrderRegistry } from '../../engine/orders/registry';
import { mapOwnerName, nationName } from '../../engine/state';
import {
  RESOURCE_KINDS,
  type CharacterId,
  type GameState,
  type HexId,
  type IntelSnapshot,
  type NationId,
  type RankKind,
  type ReportEntry,
  type ResourceKind,
  type RulesConfig,
  type TurnReport,
} from '../../engine/types';

export type Tone = 'good' | 'bad' | 'info' | 'gold';

export interface Floater {
  hex: HexId;
  text: string;
  tone: Tone;
}

export interface BattleCard {
  kind: 'battle';
  hex: HexId;
  title: string;
  won: boolean;
  /** Assault on a PC (vs field battle). */
  assault: boolean;
  ownStrength?: number;
  enemyStrength?: number;
  ownLosses: number;
  enemyLosses?: number;
  notes: string[];
  text: string;
}

export interface DuelFighter {
  id: string;
  name: string;
  value: number;
  damage: number;
  killed: boolean;
  nation: string;
}

export interface DuelCard {
  kind: 'duel';
  hex: HexId;
  won: boolean;
  /** We issued the challenge. */
  challenger: boolean;
  self: DuelFighter;
  foe: DuelFighter;
  text: string;
}

export interface ScoutCard {
  kind: 'scout';
  hex: HexId;
  title: string;
  by?: string;
  pc?: { name: string; nation: string; size: string; fort: string; loyalty?: number };
  /** troops null = size unknown. */
  armies: { nation: string; troops: number | null }[];
  characters: { nation: string; name: string }[];
  /** For area scouting: number of hexes covered. */
  hexes: number;
}

export interface OrderCard {
  kind: 'order';
  hex?: HexId;
  characterId?: CharacterId;
  who: string;
  order: string;
  rank?: RankKind;
  success: boolean;
  text: string;
}

export interface EconomyCard {
  kind: 'economy';
  gold: { before: number; after: number };
  resources: { kind: ResourceKind; before: number; after: number }[];
}

export interface IvcCard {
  kind: 'ivc';
  met: boolean;
  text: string;
}

export interface EventCard {
  kind: 'event';
  hex?: HexId;
  title: string;
  text: string;
  tone: Tone;
}

export type ResultCard = BattleCard | DuelCard | ScoutCard | OrderCard | EconomyCard | IvcCard | EventCard;

const PHASE_RANK: Partial<Record<string, RankKind>> = { agent: 'agent', emissary: 'emissary', magic: 'mage', recruitment: 'command', command: 'command', combat: 'command' };

const SCOUT = /^(scout_|scry|reveal|locate)/;

function orderLabel(registry: OrderRegistry, code: string | undefined, rules: RulesConfig): string {
  if (!code) return 'Order';
  return registry.info(code, rules)?.name ?? code.replace(/_/g, ' ');
}

/** A very short label for a floater (first clause of the text, trimmed). */
function shortText(e: ReportEntry, registry: OrderRegistry, rules: RulesConfig): string {
  if (e.data?.battle) return e.data.won ? 'Victory!' : 'Defeat';
  if (e.data?.assault) return e.data.falls ? 'PC falls!' : e.data.won ? 'Assault holds' : 'Assault lost';
  if (e.data?.pcFall) return 'PC falls!';
  if (e.data?.duel) return e.data.observed ? 'Duel' : e.data.won ? 'Duel won!' : 'Duel lost';
  if (e.data?.assassinated) return 'Assassinated!';
  if (e.data?.encounter) return 'Encounter';
  if (e.orderCode) {
    const name = orderLabel(registry, e.orderCode, rules);
    return e.success === false ? `${name} failed` : name;
  }
  const first = e.text.split(/[.:(]/)[0]?.trim() ?? e.text;
  return first.length > 28 ? first.slice(0, 27) + '…' : first;
}

function toneOf(e: ReportEntry): Tone {
  if (e.data?.battle || e.data?.assault) return e.data.won ? 'good' : 'bad';
  if (e.data?.pcFall || e.data?.assassinated) return 'bad';
  if (e.success === false) return 'bad';
  if (e.success === true) return /gold|tax|sell|steal/i.test(e.orderCode ?? '') ? 'gold' : 'good';
  return 'info';
}

const ignorable = (e: ReportEntry): boolean =>
  !!(e.data?.path || e.data?.sighting || e.data?.victoryPoints !== undefined || e.data?.gameOver);

/** Rising labels for the player's report, at most `perHex` per hex. */
export function turnFloaters(report: TurnReport | undefined, registry: OrderRegistry, rules: RulesConfig, perHex = 3): Floater[] {
  const out: Floater[] = [];
  const count: Record<HexId, number> = {};
  for (const e of report?.entries ?? []) {
    const hex = e.hexes?.[0];
    if (!hex || ignorable(e)) continue;
    const n = (count[hex] = (count[hex] ?? 0) + 1);
    if (n > perHex) continue;
    out.push({ hex, text: shortText(e, registry, rules), tone: toneOf(e) });
  }
  return out;
}

function snapCard(state: GameState, snap: IntelSnapshot, title: string, by?: string): ScoutCard {
  const card: ScoutCard = { kind: 'scout', hex: snap.hex, title, armies: [], characters: [], hexes: 1 };
  if (by) card.by = by;
  if (snap.pc) {
    card.pc = { name: snap.pc.name, nation: mapOwnerName(state, snap.pc), size: snap.pc.size.replace('_', ' '), fort: snap.pc.fortification };
    if (snap.pc.loyalty !== undefined) card.pc.loyalty = snap.pc.loyalty;
  }
  for (const a of snap.armies ?? []) card.armies.push({ nation: nationName(state, a.nationId), troops: a.approxTroops ?? null });
  for (const c of snap.characters ?? []) card.characters.push({ nation: nationName(state, c.nationId), name: c.name });
  return card;
}

/** Widget cards for the turn just resolved (`before` -> `after`, player's report). */
export function turnResultCards(before: GameState, after: GameState, report: TurnReport | undefined, registry: OrderRegistry, rules: RulesConfig): ResultCard[] {
  const me: NationId = after.playerNationId;
  const intel = after.intel[me] ?? {};
  const battles: ResultCard[] = [];
  const scouts: ResultCard[] = [];
  const orders: ResultCard[] = [];
  const events: ResultCard[] = [];
  const ivcs: ResultCard[] = [];
  for (const e of report?.entries ?? []) {
    const hex = e.hexes?.[0];
    if (e.data?.battle || e.data?.assault) {
      const d = e.data;
      const card: BattleCard = {
        kind: 'battle',
        hex: (typeof d.hex === 'string' ? d.hex : hex) ?? '',
        title: d.assault ? `Assault at ${hexLabel(String(d.hex ?? hex))}` : `Battle at ${hexLabel(String(d.hex ?? hex))}`,
        won: !!d.won,
        assault: !!d.assault,
        ownLosses: Number(d.ownLosses ?? 0),
        notes: [],
        text: e.text,
      };
      if (typeof d.ownStrength === 'number') card.ownStrength = d.ownStrength;
      if (typeof d.enemyStrengthApprox === 'number') card.enemyStrength = d.enemyStrengthApprox;
      if (typeof d.enemyLossesApprox === 'number') card.enemyLosses = d.enemyLossesApprox;
      if (Array.isArray(d.routed) && d.routed.length) card.notes.push(`${d.routed.length} of our armies routed`);
      if (Array.isArray(d.destroyed) && d.destroyed.length) card.notes.push(`${d.destroyed.length} of our armies destroyed`);
      if (Array.isArray(d.tactics) && d.tactics.length) card.notes.push(`Tactic: ${d.tactics.map(String).join(', ').replace(/_/g, ' ')}`);
      if (d.falls) card.notes.push('The population centre fell');
      if (typeof d.fortBefore === 'string' && d.fortBefore !== d.fortAfter) card.notes.push(`Fortifications ${d.fortBefore} → ${String(d.fortAfter)}`);
      battles.push(card);
      continue;
    }
    if (e.data?.duel && typeof e.data.selfName === 'string') {
      const d = e.data;
      const meNation = nationName(after, me);
      battles.push({
        kind: 'duel',
        hex: hex ?? '',
        won: !!d.won,
        challenger: !!d.challenger,
        self: { id: String(d.selfId), name: String(d.selfName), value: Number(d.ownValue ?? 0), damage: Number(d.ownDamage ?? 0), killed: !!d.selfKilled, nation: meNation },
        foe: { id: String(d.foeId), name: String(d.foeName), value: Number(d.opponentValue ?? 0), damage: Number(d.opponentDamage ?? 0), killed: !!d.opponentKilled, nation: nationName(after, String(d.foeNation ?? '')) },
        text: e.text,
      });
      continue;
    }
    if (e.data?.ivc) {
      ivcs.push({ kind: 'ivc', met: !!e.data.met, text: e.text });
      continue;
    }
    if (e.data?.battle === undefined && e.category === 'combat' && hex) {
      events.push({ kind: 'event', hex, title: e.data?.naval ? 'Naval battle' : e.data?.duel ? 'Duel' : e.data?.pcFall ? 'Population centre' : 'Combat', text: e.text, tone: toneOf(e) });
      continue;
    }
    const who = e.characterId ? (after.characters[e.characterId]?.name ?? before.characters[e.characterId]?.name ?? '') : '';
    if (e.orderCode && e.success !== undefined) {
      if (e.success && SCOUT.test(e.orderCode)) {
        const hexes = (e.hexes ?? []).filter((x) => intel[x]);
        const title = orderLabel(registry, e.orderCode, rules);
        if (hexes.length === 1) scouts.push(snapCard(after, intel[hexes[0]!]!, title, who));
        else if (hexes.length > 1) {
          const card: ScoutCard = { kind: 'scout', hex: hex ?? hexes[0]!, title, armies: [], characters: [], hexes: hexes.length };
          if (who) card.by = who;
          for (const x of hexes) {
            const s = snapCard(after, intel[x]!, title);
            card.armies.push(...s.armies);
            card.characters.push(...s.characters);
          }
          scouts.push(card);
        }
      }
      const def = registry.get(e.orderCode);
      const card: OrderCard = { kind: 'order', who, order: orderLabel(registry, e.orderCode, rules), success: e.success, text: e.text };
      if (hex) card.hex = hex;
      if (e.characterId) card.characterId = e.characterId;
      const rank = def ? PHASE_RANK[def.phase] : undefined;
      if (rank) card.rank = rank;
      orders.push(card);
      continue;
    }
    if (ignorable(e)) continue;
    if (e.category === 'event' || e.category === 'intel' || e.data?.encounter) {
      const card: EventCard = { kind: 'event', title: e.category === 'intel' ? 'Intelligence' : e.data?.encounter ? 'Encounter' : 'Event', text: e.text, tone: toneOf(e) };
      if (hex) card.hex = hex;
      events.push(card);
    }
  }
  const nb = before.nations[me];
  const na = after.nations[me];
  const econ: ResultCard[] = [];
  if (nb && na) {
    econ.push({
      kind: 'economy',
      gold: { before: nb.gold, after: na.gold },
      resources: RESOURCE_KINDS.map((k) => ({ kind: k, before: nb.resources[k] ?? 0, after: na.resources[k] ?? 0 })).filter((r) => r.before !== r.after),
    });
  }
  return [...battles, ...ivcs, ...scouts, ...events, ...orders, ...econ];
}

