/** War effort: how much an ally is fighting, so that richer nations know whom to back with gold (pure). */
import { goldRouteBlock, nationIncome, nationUpkeep } from '../economy';
import { distanceIds } from '../hex';
import { areHostile } from '../movement';
import { nationSide } from '../odds';
import { armyTroopCount, capitalOf, isCharacterFree } from '../state';
import type { GameState, NationId, RulesConfig } from '../types';

/** Troops of a nation standing within reach of a hostile army or settlement (rules.ai.support.enemyRange hexes). */
export function warEffort(state: GameState, nationId: NationId, rules: RulesConfig): number {
  const hostile = (id: NationId | null): boolean => !!id && id !== nationId && areHostile(state, nationId, id, rules);
  const targets = [
    ...Object.values(state.armies).filter((a) => armyTroopCount(a) > 0 && hostile(a.nationId)).map((a) => a.hex),
    ...Object.values(state.pcs).filter((p) => hostile(p.nationId)).map((p) => p.hex),
  ];
  return Object.values(state.armies)
    .filter((a) => a.nationId === nationId && targets.some((hex) => distanceIds(a.hex, hex) <= rules.ai.support.enemyRange))
    .reduce((n, a) => n + armyTroopCount(a), 0);
}

export interface Gift { from: NationId; to: NationId; amount: number }

/**
 * Who sends gold to whom this turn among the nations of one side. Every bot works out the same plan from the
 * same facts and carries out only its own line, so ten allies never answer one plea ten times over.
 * First those who cannot pay the coming turns get what they lack (plus a small cushion) from the richest, then
 * one rich nation backs the poorer ally that fights the most. `self` = the nation asking: the player gives only
 * when the AI plays for them.
 */
export function aidPlan(state: GameState, side: 'free' | 'dark', rules: RulesConfig, self: NationId): Gift[] {
  const { aid, support, reserveTurns, minReserveGold } = rules.ai;
  const members = Object.keys(state.nations).sort().filter((id) => {
    const n = state.nations[id]!;
    return !n.eliminated && n.collapsedTurn === undefined && nationSide(state, id) === side && !!capitalOf(state, id);
  });
  const net = new Map(members.map((id) => [id, nationIncome(state, id, rules).gold - nationUpkeep(state, id, rules).gold]));
  const gold = (id: NationId): number => state.nations[id]!.gold;
  const need = new Map(members.map((id) => [id, -(gold(id) + net.get(id)! * aid.coverTurns)]));
  const donors = members
    .filter((id) => (id !== state.playerNationId || id === self) && need.get(id)! <= 0 &&
      Object.values(state.characters).some((c) => c.nationId === id && c.hex === capitalOf(state, id)!.hex && isCharacterFree(c)))
    .map((id) => ({ id, spare: gold(id) - minReserveGold - 2 * Math.max(0, -net.get(id)!) * reserveTurns }))
    .filter((d) => d.spare >= aid.minGift)
    .sort((a, b) => b.spare - a.spare || (a.id < b.id ? -1 : 1));
  const gifts: Gift[] = [];
  const take = (to: NationId, wanted: number, share: number, ok: (from: NationId) => boolean = () => true): boolean => {
    const i = donors.findIndex((d) => d.id !== to && ok(d.id) && (d.spare * share) / 100 >= aid.minGift && !goldRouteBlock(state, d.id, to, rules));
    if (i < 0) return false;
    const [d] = donors.splice(i, 1);
    gifts.push({ from: d!.id, to, amount: Math.floor(Math.min(Math.max(wanted, aid.minGift), (d!.spare * share) / 100)) });
    return true;
  };
  for (const id of members.filter((m) => need.get(m)! > 0).sort((a, b) => need.get(b)! - need.get(a)! || (a < b ? -1 : 1))) {
    let left = need.get(id)! + aid.cushion;
    while (left > 0 && take(id, left, aid.maxSharePercent)) left -= gifts.at(-1)!.amount;
  }
  const helped = new Set(gifts.map((g) => g.to));
  const fighters = members.filter((id) => !helped.has(id)).map((id) => ({ id, effort: warEffort(state, id, rules) }))
    .filter((f) => f.effort >= support.minTroops).sort((a, b) => b.effort - a.effort || (a.id < b.id ? -1 : 1));
  for (const f of fighters) {
    if (take(f.id, support.maxGift, support.sharePercent, (from) => gold(f.id) * 100 <= gold(from) * support.maxWealthPercent)) break;
  }
  return gifts;
}
