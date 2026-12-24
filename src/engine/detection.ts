import { effectiveRank, effectiveStealth } from './effects';
import { hexLabel } from './hex';
import { clampChance } from './odds';
import type { TurnContext } from './orders/registry';
import { scopeNations } from './state';
import { PC_SIZES, type Character, type GameState, type NationId, type PopulationCenter } from './types';

// Solo balance values. Rulebook pp. 37, 56, 326 give factors, not percentages.
export function detectionChance(ctx: Pick<TurnContext, 'state' | 'rules' | 'scratch'>, target: Character, pc: PopulationCenter | undefined, scoutRank?: number): number {
  const { state, rules: { agent } } = ctx;
  const size = pc ? PC_SIZES.indexOf(pc.size) : -1;
  const skill = effectiveRank(state, target, 'agent');
  const concealment = .5 * skill + effectiveStealth(state, target)
    + (target.status === 'hidden' ? agent.hiddenBonus : 0);
  const activity = ctx.scratch['acted.' + target.id] ? 12 : 0;
  // Smaller settlements make asking around easier. Larger ones have more watchers.
  let base: number;
  if (scoutRank !== undefined) {
    base = 55 + .5 * scoutRank + (pc ? 20 - 4 * size : 0);
  } else {
    if (!pc) return 0;
    const fame = Object.values(target.ranks).reduce((sum, rank) => sum + rank, 0);
    base = 5 + size * 7 + pc.loyalty * .3 + Math.min(25, fame * .15);
  }
  return clampChance(base + activity - concealment, agent.minChance, agent.maxChance);
}

export function rememberCharacter(state: GameState, viewer: NationId, c: Pick<Character, 'id' | 'name' | 'nationId' | 'hex'>, source: 'scout' | 'settlement' | 'magic', near = 0) {
  const known = ((state.characterSightings ??= {})[viewer] ??= {});
  // A vague vision never replaces an exact report of the same turn.
  if (near && known[c.id]?.turn === state.turn && !known[c.id]!.near) return;
  known[c.id] = { id: c.id, name: c.name, nationId: c.nationId, hex: c.hex, turn: state.turn, source, ...(near ? { near } : {}) };
}

export function settlementSightings(ctx: TurnContext) {
  const { state } = ctx;
  const sites = new Map(Object.values(state.pcs).map(pc => [pc.hex, pc]));
  for (const id of Object.keys(state.characters).sort()) {
    const c = state.characters[id]!;
    if (c.status !== 'active' && c.status !== 'hidden') continue;
    const pc = sites.get(c.hex);
    if (!pc?.nationId || pc.nationId === c.nationId || state.nations[pc.nationId]?.eliminated) continue;
    if (c.armyId && state.armies[c.armyId]?.commanderId === id) {
      // An army at the gates is no secret: the settlement names its commander, to its nation and to every ally.
      const allies = scopeNations(state, pc.nationId, 'allegiance');
      if (allies.includes(c.nationId)) continue;
      for (const viewer of allies) {
        rememberCharacter(state, viewer, c, 'settlement');
        ctx.report(viewer, { category: 'intel', pcId: pc.id, hexes: [pc.hex],
          text: `${pc.name} (${hexLabel(pc.hex)}) reports an army of ${state.nations[c.nationId]!.name} there, led by ${c.name}.`,
          data: { intel: true, sighting: true } });
      }
      continue;
    }
    if (!ctx.rng.chance(detectionChance(ctx, c, pc))) continue;
    rememberCharacter(state, pc.nationId, c, 'settlement');
    ctx.report(pc.nationId, { category: 'intel', pcId: pc.id, hexes: [pc.hex],
      text: pc.name + ' (' + hexLabel(pc.hex) + ') spotted ' + c.name + ' of ' + state.nations[c.nationId]!.name + '.',
      data: { intel: true, sighting: true } });
  }
}
