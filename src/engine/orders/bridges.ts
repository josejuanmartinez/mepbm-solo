/**
 * Bridge orders (recruitment phase, before movement). Numbers: rules.command.bridges.
 *
 *   destroy_bridge {hexId}  (475) tear down the bridge toward an adjacent hex. The character must
 *                           stand at one of our population centers or command an army.
 *   build_bridge {hexId}    (490) at one of our population centers, bridge the river toward an
 *                           adjacent hex: minor river minorTimber + minorGold, major river
 *                           majorTimber + majorGold (and a road on that edge if majorNeedsRoad).
 */
import { commandedArmy } from '../army';
import { goldShort } from '../economy';
import { edgeBetween, hexLabel, oppositeEdge, parseHexId } from '../hex';
import { missingStores, takeStores } from '../stores';
import { pcAt } from '../state';
import type { EdgeFeature, GameState, HexId } from '../types';
import type { EngineModule, OrderDefinition, OrderResult } from './registry';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Features on the edge between two adjacent hexes (null: not adjacent). */
export function edgeFeatures(state: GameState, from: HexId, to: HexId): EdgeFeature[] | null {
  const e = edgeBetween(parseHexId(from), parseHexId(to));
  if (e === null) return null;
  return state.hexes[from]?.edges[e] ?? [];
}

/** Key of a bridge edge in GameState.bridgeRuins. */
export const bridgeKey = (a: HexId, b: HexId): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function setBridge(state: GameState, from: HexId, to: HexId, present: boolean): void {
  const key = bridgeKey(from, to);
  const ruins = (state.bridgeRuins ?? []).filter((k) => k !== key);
  if (!present) ruins.push(key);
  if (ruins.length) state.bridgeRuins = ruins.sort();
  else delete state.bridgeRuins;
  const e = edgeBetween(parseHexId(from), parseHexId(to))!;
  for (const [h, edge] of [[from, e], [to, oppositeEdge(e)]] as const) {
    const hex = state.hexes[h];
    if (!hex) continue;
    const list: EdgeFeature[] = (hex.edges[edge] ?? []).filter((f) => f !== 'bridge');
    if (present) list.push('bridge');
    if (list.length > 0) hex.edges[edge] = list;
    else delete hex.edges[edge];
  }
}

/** Timber and gold to bridge this edge, or an error. */
export function bridgeCost(state: GameState, from: HexId, to: HexId, rules: { command: { bridges: { minorTimber: number; minorGold: number; majorTimber: number; majorGold: number; majorNeedsRoad: boolean } } }): { timber: number; gold: number } | string {
  const f = edgeFeatures(state, from, to);
  if (f === null) return `${hexLabel(to)} is not adjacent`;
  if (f.includes('bridge')) return `there is already a bridge toward ${hexLabel(to)}`;
  const b = rules.command.bridges;
  if (f.includes('major_river')) {
    if (b.majorNeedsRoad && !f.includes('road')) return `a bridge over the great river needs a road toward ${hexLabel(to)}`;
    return { timber: b.majorTimber, gold: b.majorGold };
  }
  if (f.includes('river')) return { timber: b.minorTimber, gold: b.minorGold };
  return `there is no river toward ${hexLabel(to)}`;
}

const destroyBridge: OrderDefinition = {
  code: 'destroy_bridge',
  phase: 'recruitment',
  name: 'Destroy Bridge',
  description: 'Tear down the bridge toward an adjacent hex. Needs one of our population centres here, or an army we command. A strong defence against armies coming across the river.',
  requiredRank: { kind: 'command', min: 1 },
  experience: null,
  params: [{ name: 'hexId', type: 'hexId', label: 'Across to hex' }],
  validate({ state, character, nationId }, order) {
    const to = str(order.params.hexId);
    if (!state.hexes[to]) return [];
    const errors: string[] = [];
    if (pcAt(state, character.hex)?.nationId !== nationId && !commandedArmy(state, character)) errors.push(`${character.name} must be at one of our population centers or command an army`);
    const f = edgeFeatures(state, character.hex, to);
    if (f === null) errors.push(`${hexLabel(to)} is not adjacent`);
    else if (!f.includes('bridge')) errors.push(`there is no bridge toward ${hexLabel(to)}`);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const from = ctx.character.hex;
    const to = str(order.params.hexId);
    if (!edgeFeatures(ctx.state, from, to)?.includes('bridge')) return { success: false, text: `found no bridge toward ${hexLabel(to)}.` };
    setBridge(ctx.state, from, to, false);
    return { success: true, text: `destroyed the bridge between ${hexLabel(from)} and ${hexLabel(to)}.`, hexes: [from, to] };
  },
};

const buildBridge: OrderDefinition = {
  code: 'build_bridge',
  phase: 'recruitment',
  name: 'Build Bridge',
  description: 'Bridge the river toward an adjacent hex from one of our population centres. Costs timber from local stores plus gold. A bridge over a great river needs a road.',
  requiredRank: { kind: 'command', min: 1 },
  experience: null,
  params: [{ name: 'hexId', type: 'hexId', label: 'Across to hex' }],
  validate({ state, rules, character, nationId, turn }, order) {
    const to = str(order.params.hexId);
    if (!state.hexes[to]) return [];
    const errors: string[] = [];
    if (pcAt(state, character.hex)?.nationId !== nationId) errors.push(`${character.name} must be at one of our population centers`);
    const cost = bridgeCost(state, character.hex, to, rules);
    if (typeof cost === 'string') return [...errors, cost];
    const poor = goldShort(state, nationId, cost.gold, rules, turn?.phase);
    if (poor) errors.push(poor);
    const missing = missingStores(state, nationId, character.hex, { timber: cost.timber }, rules);
    if (missing.length) errors.push(`needs ${missing.join(', ')}`);
    return errors;
  },
  execute(ctx, order): OrderResult {
    const from = ctx.character.hex;
    const to = str(order.params.hexId);
    const cost = bridgeCost(ctx.state, from, to, ctx.rules);
    if (typeof cost === 'string') return { success: false, text: `${cost}.` };
    const nation = ctx.state.nations[ctx.nationId]!;
    if (goldShort(ctx.state, ctx.nationId, cost.gold, ctx.rules, ctx.phase) || missingStores(ctx.state, ctx.nationId, from, { timber: cost.timber }, ctx.rules).length) return { success: false, text: 'could not pay for the bridge.' };
    nation.gold -= cost.gold;
    takeStores(ctx.state, ctx.nationId, from, { timber: cost.timber }, ctx.rules);
    setBridge(ctx.state, from, to, true);
    return { success: true, text: `built a bridge between ${hexLabel(from)} and ${hexLabel(to)} (${cost.timber} timber, ${cost.gold} gold).`, hexes: [from, to], charge: false };
  },
};

export const bridgeModule: EngineModule = { id: 'bridges', orders: [destroyBridge, buildBridge] };
