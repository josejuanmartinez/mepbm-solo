/**
 * Bots-only simulation helpers (used by tests/simulation.test.ts and
 * scripts/simulate.ts for balance tuning). Pure: no I/O.
 *
 *   runSimulation(state, turns, opts)  every non-eliminated nation (the player's
 *       too) gets bot orders each turn; resolves `turns` turns; returns the final
 *       state plus one TurnSummary per turn.
 *   checkInvariants(state)              structural sanity checks (empty = ok).
 *   nationEconomy(state, nationId)      income/upkeep snapshot of one nation.
 */
import { nationIncome, nationUpkeep } from '../economy';
import { RULES } from '../rules';
import { armyTroopCount, isCharacterFree } from '../state';
import { resolveTurn } from '../turn';
import { TROOP_TYPES, type GameState, type NationId, type OrdersByNation, type RulesConfig, type TurnReport } from '../types';
import { generateNationOrders } from './index';

export interface NationEconomy {
  nationId: NationId;
  gold: number;
  income: number;
  upkeep: number;
  food: number;
  pcs: number;
  characters: number;
  troops: number;
  armies: number;
}

export function nationEconomy(state: GameState, nationId: NationId, rules: RulesConfig = RULES): NationEconomy {
  const n = state.nations[nationId]!;
  return {
    nationId,
    gold: n.gold,
    income: nationIncome(state, nationId, rules).gold,
    upkeep: nationUpkeep(state, nationId, rules).gold,
    food: n.resources.food,
    pcs: Object.values(state.pcs).filter((p) => p.nationId === nationId).length,
    characters: Object.values(state.characters).filter((c) => c.nationId === nationId && isCharacterFree(c)).length,
    troops: Object.values(state.armies)
      .filter((a) => a.nationId === nationId)
      .reduce((s, a) => s + armyTroopCount(a), 0),
    armies: Object.values(state.armies).filter((a) => a.nationId === nationId).length,
  };
}

export interface TurnSummary {
  /** Turn that was resolved. */
  turn: number;
  orders: number;
  ordersFailed: number;
  battles: number;
  assaults: number;
  pcsChangedHands: number;
  charactersNamed: number;
  charactersDied: number;
  insolventNations: number;
  committedNeutrals: number;
  /** Per alliance side: PCs owned / total troops. */
  sides: Record<'free' | 'dark' | 'neutral', { pcs: number; troops: number; gold: number }>;
  /** Wall time of the whole turn (bot orders + resolution) and of the bot orders alone. */
  ms: number;
  botMs: number;
}

/** Structural invariants of a game state; returns problems (empty = ok). */
export function checkInvariants(state: GameState): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  const dup = (kind: string, id: string): void => {
    const key = `${kind}:${id}`;
    if (ids.has(key)) out.push(`duplicate ${kind} id ${id}`);
    ids.add(key);
  };
  for (const [id, c] of Object.entries(state.characters)) {
    dup('character', id);
    if (c.id !== id) out.push(`character key ${id} != id ${c.id}`);
    if (!state.hexes[c.hex]) out.push(`character ${id} on invalid hex ${c.hex}`);
    if (!state.nations[c.nationId]) out.push(`character ${id} of unknown nation ${c.nationId}`);
    if (c.health < 0 || c.health > 100 || !Number.isFinite(c.health)) out.push(`character ${id} health ${c.health}`);
    if (c.armyId && c.status !== 'dead' && !state.armies[c.armyId]) out.push(`character ${id} in missing army ${c.armyId}`);
    if (c.armyId && state.armies[c.armyId] && state.armies[c.armyId]!.hex !== c.hex) out.push(`character ${id} not at its army's hex`);
  }
  for (const [id, a] of Object.entries(state.armies)) {
    dup('army', id);
    if (a.id !== id) out.push(`army key ${id} != id ${a.id}`);
    if (!state.hexes[a.hex]) out.push(`army ${id} on invalid hex ${a.hex}`);
    if (!state.nations[a.nationId]) out.push(`army ${id} of unknown nation ${a.nationId}`);
    for (const t of TROOP_TYPES) {
      const st = a.troops[t];
      if (st && (st.count < 0 || !Number.isFinite(st.count))) out.push(`army ${id} has ${st.count} ${t}`);
    }
    if (a.food < 0 || !Number.isFinite(a.food)) out.push(`army ${id} food ${a.food}`);
    if (a.morale < 0 || a.morale > 100) out.push(`army ${id} morale ${a.morale}`);
  }
  for (const [id, pc] of Object.entries(state.pcs)) {
    dup('pc', id);
    if (!state.hexes[pc.hex]) out.push(`pc ${id} on invalid hex ${pc.hex}`);
    else if (state.hexes[pc.hex]!.pcId !== id) out.push(`hex ${pc.hex} does not point at pc ${id}`);
    if (pc.nationId !== null && !state.nations[pc.nationId]) out.push(`pc ${id} owned by unknown nation ${pc.nationId}`);
    if (pc.loyalty < 0 || pc.loyalty > 100) out.push(`pc ${id} loyalty ${pc.loyalty}`);
  }
  for (const h of Object.values(state.hexes)) if (h.pcId && !state.pcs[h.pcId]) out.push(`hex ${h.id} points at missing pc ${h.pcId}`);
  for (const n of Object.values(state.nations)) {
    if (!Number.isFinite(n.gold) || n.gold < 0) out.push(`nation ${n.id} gold ${n.gold}`);
    for (const [k, v] of Object.entries(n.resources)) if (!Number.isFinite(v) || v < 0) out.push(`nation ${n.id} ${k} ${v}`);
  }
  for (const [id, art] of Object.entries(state.artifacts)) {
    const loc = art.location;
    if (loc.kind === 'character') {
      const holder = state.characters[loc.characterId];
      if (!holder) out.push(`artifact ${id} held by missing character ${loc.characterId}`);
      else if (!holder.artifacts.includes(id)) out.push(`artifact ${id} not in holder ${holder.id}'s list`);
    } else if (loc.kind === 'hex' && !state.hexes[loc.hex]) out.push(`artifact ${id} on invalid hex ${loc.hex}`);
  }
  return out;
}

export interface SimulationOptions {
  rules?: RulesConfig;
  /** Called after every turn (e.g. to check invariants or print). */
  onTurn?(state: GameState, summary: TurnSummary, reports: Record<NationId, TurnReport>): void;
  /** Wall clock for TurnSummary.ms (pass performance.now / Date.now); default 0. */
  now?(): number;
}

/** Orders for every non-eliminated nation, the player's included. */
export function allNationOrders(state: GameState, rules: RulesConfig = RULES): OrdersByNation {
  const out: OrdersByNation = {};
  for (const id of Object.keys(state.nations).sort()) {
    if (state.nations[id]!.eliminated) continue;
    out[id] = generateNationOrders(state, id, { rules });
  }
  return out;
}

function sideOf(state: GameState, nationId: NationId | null): 'free' | 'dark' | 'neutral' {
  if (!nationId) return 'neutral';
  const n = state.nations[nationId];
  if (!n) return 'neutral';
  return n.alliance === 'neutral' ? n.committedAlliance ?? 'neutral' : n.alliance;
}

export function summarize(before: GameState, after: GameState, reports: Record<NationId, TurnReport>, orders: number, ms: number): TurnSummary {
  const battles = new Set<string>();
  const assaults = new Set<string>();
  let failed = 0;
  let insolvent = 0;
  for (const r of Object.values(reports)) {
    for (const e of r.entries) {
      if (e.category === 'combat' && e.data?.battle && !e.data.observed) battles.add(String(e.data.hex ?? e.hexes?.[0]));
      if (e.category === 'combat' && e.data?.assault && !e.data.observed) assaults.add(String(e.pcId ?? e.hexes?.[0]));
      if (e.category === 'order' && e.success === false) failed++;
      if (e.data?.insolvent) insolvent++;
    }
  }
  let changed = 0;
  for (const [id, pc] of Object.entries(after.pcs)) if (before.pcs[id] && before.pcs[id]!.nationId !== pc.nationId) changed++;
  const named = Object.keys(after.characters).filter((id) => !before.characters[id]).length;
  const died = Object.values(after.characters).filter((c) => c.status === 'dead' && before.characters[c.id]?.status !== 'dead').length;
  const sides: TurnSummary['sides'] = { free: { pcs: 0, troops: 0, gold: 0 }, dark: { pcs: 0, troops: 0, gold: 0 }, neutral: { pcs: 0, troops: 0, gold: 0 } };
  for (const pc of Object.values(after.pcs)) if (pc.nationId) sides[sideOf(after, pc.nationId)].pcs++;
  for (const a of Object.values(after.armies)) sides[sideOf(after, a.nationId)].troops += armyTroopCount(a);
  for (const n of Object.values(after.nations)) sides[sideOf(after, n.id)].gold += n.gold;
  const committed = Object.values(after.nations).filter((n) => n.alliance === 'neutral' && n.committedAlliance).length;
  return {
    turn: before.turn,
    orders,
    ordersFailed: failed,
    battles: battles.size,
    assaults: assaults.size,
    pcsChangedHands: changed,
    charactersNamed: named,
    charactersDied: died,
    insolventNations: insolvent,
    committedNeutrals: committed,
    sides,
    ms,
    botMs: 0,
  };
}

/** Resolve `turns` turns with bot orders for every nation. */
export function runSimulation(start: GameState, turns: number, opts: SimulationOptions = {}): { state: GameState; summaries: TurnSummary[] } {
  const rules = opts.rules ?? RULES;
  const now = opts.now ?? (() => 0);
  let state = start;
  const summaries: TurnSummary[] = [];
  for (let i = 0; i < turns; i++) {
    const t0 = now();
    const orders = allNationOrders(state, rules);
    const botMs = now() - t0;
    const count = Object.values(orders).reduce((s, l) => s + l.length, 0);
    const { state: next, reports } = resolveTurn(state, orders, { rules });
    const summary = summarize(state, next, reports, count, now() - t0);
    summary.botMs = botMs;
    summaries.push(summary);
    opts.onTurn?.(next, summary, reports);
    state = next;
  }
  return { state, summaries };
}
