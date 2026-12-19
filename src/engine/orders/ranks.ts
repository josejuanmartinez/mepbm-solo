/**
 * Phase 10 "ranks": experience, neutral commitment, character cleanup.
 * (Healing is the F6 handler "combat.heal" in orders/combat.ts, refined there.)
 *
 *   ranks.experience  (before, 10)  every successful order (turn.ts records it in scratch
 *                     SCRATCH_XP) raises the order's experience rank (OrderDefinition.experience,
 *                     OrderResult.experience, default the requiredRank kind) by
 *                     rules.characters.xpPerSuccess[kind], capped at characters.maxRank.
 *   ranks.commitment  (after, 0)    uncommitted neutrals gain pressure from relations each turn:
 *                     per side, relationWeight * sum over that side's nations of the average of
 *                     both relations (neutral->n, n->neutral); totals never go below 0. A side
 *                     with >= commitThreshold and >= commitMargin more than the other wins: the
 *                     nation sets committedAlliance, relations are reset to setup.relations
 *                     (sameAlliance with the side, opposingAlliance with the other), all nations are told.
 *   ranks.cleanup     (after, 50)   dead characters drop artifacts, lose army/captor links and buffs;
 *                     captives of eliminated nations go free; expired spell buffs are removed.
 */
import { refreshArmyNames } from '../army';
import { detachCharacter } from '../combat';
import { freeCaptive } from '../hostages';
import { hexLabel } from '../hex';
import { nationSide } from '../odds';
import { isCharacterFree, nationName } from '../state';
import { RANK_KINDS, type CommittedAlliance, type RankKind } from '../types';
import { SCRATCH_XP, type EngineModule, type TurnContext } from './registry';
import type { TurnReport } from '../types';

export function applyExperience(ctx: TurnContext): void {
  const xp = (ctx.scratch[SCRATCH_XP] as Record<string, Partial<Record<RankKind, number>>> | undefined) ?? {};
  const { state, rules } = ctx;
  for (const id of Object.keys(xp).sort()) {
    const c = state.characters[id];
    if (!c || c.status === 'dead') continue;
    const gains: string[] = [];
    const data: Record<string, number> = {};
    for (const k of RANK_KINDS) {
      const n = xp[id]![k] ?? 0;
      if (n <= 0) continue;
      const before = c.ranks[k];
      c.ranks[k] = Math.min(rules.characters.maxRank, before + n * rules.characters.xpPerSuccess[k]);
      if (c.ranks[k] > before) {
        gains.push(`${k} ${before} -> ${c.ranks[k]}`);
        data[k] = c.ranks[k] - before;
      }
    }
    if (gains.length === 0) continue;
    // Fold the rank gain into the character's last successful order of the turn: one row, not two.
    const reports = ctx.scratch['turn.reports'] as Record<string, TurnReport> | undefined;
    const entries = reports?.[c.nationId]?.entries ?? [];
    const host = [...entries].reverse().find((e) => e.characterId === c.id && e.category === 'order' && e.success);
    if (host) {
      host.text = host.text.replace(/\.?\s*$/, '') + `. Rank up: ${gains.join(', ')}.`;
      host.data = { ...(host.data ?? {}), experience: true, ...data };
    } else ctx.report(c.nationId, { category: 'event', text: `${c.name} gains experience: ${gains.join(', ')}.`, characterId: c.id, hexes: [c.hex], data: { experience: true, ...data } });
  }
}

const SIDES: CommittedAlliance[] = ['free', 'dark'];

export function resolveCommitments(ctx: TurnContext): void {
  const { state, rules } = ctx;
  const d = rules.emissary.diplomacy;
  const ids = Object.keys(state.nations).sort();
  for (const id of ids) {
    const n = state.nations[id]!;
    if (n.alliance !== 'neutral' || n.committedAlliance || n.eliminated) continue;
    const c = (n.commitment ??= {});
    for (const side of SIDES) {
      let push = 0;
      for (const other of ids) {
        if (other === id || state.nations[other]!.eliminated || nationSide(state, other) !== side) continue;
        push += ((n.relations[other] ?? 0) + (state.nations[other]!.relations[id] ?? 0)) / 2;
      }
      c[side] = Math.max(0, Math.round((c[side] ?? 0) + push * d.relationWeight));
    }
    const [a, b] = SIDES as [CommittedAlliance, CommittedAlliance];
    const va = c[a] ?? 0;
    const vb = c[b] ?? 0;
    const hist = (n.commitmentHistory ??= []);
    hist.push({ turn: ctx.turn, free: c.free ?? 0, dark: c.dark ?? 0 });
    if (hist.length > rules.emissary.diplomacy.historyTurns) hist.splice(0, hist.length - rules.emissary.diplomacy.historyTurns);
    const winner = va >= d.commitThreshold && va - vb >= d.commitMargin ? a : vb >= d.commitThreshold && vb - va >= d.commitMargin ? b : null;
    if (!winner) continue;
    commitNation(ctx, id, winner);
  }
}

/** A neutral nation commits to a side: relations reset by setup.relations, everyone is told. */
export function commitNation(ctx: TurnContext, nationId: string, side: CommittedAlliance): void {
  const { state, rules } = ctx;
  const n = state.nations[nationId]!;
  n.committedAlliance = side;
  const rel = rules.setup.relations;
  for (const other of Object.values(state.nations)) {
    if (other.id === n.id) continue;
    const s = nationSide(state, other.id);
    if (!s) continue;
    const r = s === side ? rel.sameAlliance : rel.opposingAlliance;
    n.relations[other.id] = r;
    other.relations[n.id] = r;
  }
  for (const other of Object.keys(state.nations).sort()) {
    if (state.nations[other]!.eliminated) continue;
    ctx.report(other, { category: 'diplomacy', text: `${nationName(state, n.id)} has committed to the ${side} alliance.`, data: { commitment: true, nationId: n.id, side } });
  }
}

export function cleanupCharacters(ctx: TurnContext): void {
  const { state, rules } = ctx;
  for (const id of Object.keys(state.characters).sort()) {
    const c = state.characters[id]!;
    if (c.status === 'dead') {
      const dropped = c.artifacts.filter((a) => state.artifacts[a]);
      for (const a of dropped) state.artifacts[a]!.location = { kind: 'hex', hex: c.hex };
      c.artifacts = [];
      if (dropped.length > 0) {
        ctx.report(c.nationId, { category: 'event', text: `The artifacts of the fallen ${c.name} were left at ${hexLabel(c.hex)}.`, hexes: [c.hex], characterId: c.id, data: { artifactsDropped: dropped } });
      }
      if (c.armyId) detachCharacter(state, c, rules);
      delete c.captorNationId;
      delete c.buffs;
      continue;
    }
    if (c.status === 'captive' && c.captorNationId && (!state.nations[c.captorNationId] || state.nations[c.captorNationId]!.eliminated)) {
      freeCaptive(c);
      ctx.report(c.nationId, { category: 'event', text: `${c.name} was released from captivity.`, hexes: [c.hex], characterId: c.id });
    }
    if (c.buffs) {
      c.buffs = c.buffs.filter((b) => b.untilTurn > ctx.turn);
      if (c.buffs.length === 0) delete c.buffs;
    }
    if (!isCharacterFree(c) && c.armyId) detachCharacter(state, c, rules);
  }
}

export const ranksModule: EngineModule = {
  id: 'ranks',
  phaseHandlers: [
    { id: 'ranks.experience', phase: 'ranks', stage: 'before', priority: 10, run: applyExperience },
    { id: 'ranks.commitment', phase: 'ranks', stage: 'after', priority: 0, run: resolveCommitments },
    { id: 'ranks.cleanup', phase: 'ranks', stage: 'after', priority: 50, run: cleanupCharacters },
    { id: 'ranks.armyNames', phase: 'ranks', stage: 'after', priority: 55, run: (ctx) => refreshArmyNames(ctx.state) },
  ],
};
