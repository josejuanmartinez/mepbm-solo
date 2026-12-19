/**
 * Individual victory conditions (IVCs): five randomised, alignment-sensitive goals per
 * nation (rules.victory.individual). Assigned at setup; re-evaluated every turn
 * (victory.ivc, ranks/after 65) so the player can track them; each one still met when
 * the game ends adds `points` VP (declareGameOver -> scoreIndividualConditions).
 */
import { distanceIds } from './hex';
import { nationSide } from './odds';
import type { Rng } from './rng';
import { isCharacterFree } from './state';
import { storeOf, ownPcs } from './stores';
import {
  IVC_KINDS,
  RANK_KINDS,
  type Character,
  type GameState,
  type IndividualVictoryCondition,
  type IvcKind,
  type NationId,
  type RulesConfig,
} from './types';

/** Artifacts carried by the nation's free characters. */
export function nationArtifactCount(state: GameState, nationId: NationId): number {
  let n = 0;
  for (const c of Object.values(state.characters)) if (c.nationId === nationId && isCharacterFree(c)) n += c.artifacts.length;
  return n;
}

/** Rare goods in the nation's PC stores. */
export function nationRareStock(state: GameState, nationId: NationId): number {
  let n = 0;
  for (const pc of ownPcs(state, nationId)) n += storeOf(pc, 'rare');
  return n;
}

/** Is `other` a rival of `nationId` (enemy side; for uncommitted neutrals any other nation)? */
function isRival(state: GameState, nationId: NationId, other: NationId | null | undefined): boolean {
  if (!other || other === nationId) return false;
  const mine = nationSide(state, nationId);
  const theirs = nationSide(state, other);
  return mine ? theirs !== mine : true;
}

function weightedPick<T>(rng: Rng, items: readonly T[], weight: (t: T) => number): T | undefined {
  const total = items.reduce((s, t) => s + Math.max(0, weight(t)), 0);
  if (total <= 0) return undefined;
  let roll = rng.next() * total;
  for (const t of items) {
    roll -= Math.max(0, weight(t));
    if (roll < 0) return t;
  }
  return items[items.length - 1];
}

const rankSum = (c: Character): number => RANK_KINDS.reduce((s, k) => s + c.ranks[k], 0);

/** Pick a target for a targeted kind (undefined when none is available). */
function pickTarget(state: GameState, nationId: NationId, kind: IvcKind, rng: Rng, rules: RulesConfig, taken: Set<string>): IndividualVictoryCondition | undefined {
  const iv = rules.victory.individual;
  const home = Object.values(state.pcs).find((p) => p.nationId === nationId && p.capital) ?? ownPcs(state, nationId)[0];
  switch (kind) {
    case 'hold_pc': {
      const big = (s: string): boolean => s === 'town' || s === 'major_town' || s === 'city';
      const list = Object.values(state.pcs)
        .filter((p) => p.nationId !== nationId && big(p.size) && !taken.has(p.hex) && (p.nationId ? isRival(state, nationId, p.nationId) : true))
        .sort((a, b) => (home ? distanceIds(home.hex, a.hex) - distanceIds(home.hex, b.hex) : 0) || a.id.localeCompare(b.id))
        .slice(0, iv.pcCandidates);
      if (!list.length) return undefined;
      const pc = rng.pick(list);
      return { kind, target: pc.hex, targetName: pc.name };
    }
    case 'hold_artifact': {
      const held = new Set<string>();
      for (const c of Object.values(state.characters)) if (c.nationId === nationId) for (const a of c.artifacts) held.add(a);
      const list = Object.keys(state.artifacts).sort().filter((a) => !held.has(a) && !taken.has(a));
      if (!list.length) return undefined;
      const id = rng.pick(list);
      return { kind, target: id, targetName: state.artifacts[id]?.name ?? id };
    }
    case 'character_dead': {
      const list = Object.values(state.characters)
        .filter((c) => c.status !== 'dead' && !taken.has(c.id) && isRival(state, nationId, c.nationId))
        .sort((a, b) => rankSum(b) - rankSum(a) || a.id.localeCompare(b.id))
        .slice(0, iv.characterCandidates);
      if (!list.length) return undefined;
      const c = rng.pick(list);
      return { kind, target: c.id, targetName: c.name };
    }
    case 'kill_characters':
      return { kind, count: iv.kills };
    case 'gain_artifacts':
      return { kind, count: iv.artifactGain };
    default:
      return { kind };
  }
}

/** Randomise `count` conditions for one nation, weighted by its alliance. */
export function rollIndividualConditions(state: GameState, nationId: NationId, rng: Rng, rules: RulesConfig): IndividualVictoryCondition[] {
  const iv = rules.victory.individual;
  const n = state.nations[nationId];
  if (!n || iv.count <= 0) return [];
  const weights = iv.weights[n.alliance];
  const out: IndividualVictoryCondition[] = [];
  const used = new Set<IvcKind>();
  const blocked = new Set<IvcKind>();
  const taken = new Set<string>();
  while (out.length < iv.count) {
    const kinds = IVC_KINDS.filter((k) => !blocked.has(k) && (!used.has(k) || iv.repeatable.includes(k)));
    const kind = weightedPick(rng, kinds, (k) => weights[k]);
    if (!kind) break;
    const cond = pickTarget(state, nationId, kind, rng, rules, taken);
    if (!cond) {
      blocked.add(kind); // no target left
      continue;
    }
    used.add(kind);
    if (cond.target) taken.add(cond.target);
    out.push(cond);
  }
  return out;
}

/** Give every nation without conditions its IVCs and record the artifact baseline. */
export function assignIndividualConditions(state: GameState, rng: Rng, rules: RulesConfig): void {
  for (const id of Object.keys(state.nations).sort()) {
    const n = state.nations[id]!;
    if (n.ivcs) continue;
    n.ivcs = rollIndividualConditions(state, id, rng, rules);
    n.ivcArtifactsStart = nationArtifactCount(state, id);
    n.ivcKills ??= 0;
  }
  updateIndividualConditions(state);
}

export interface IvcStatus {
  met: boolean;
  /** Short progress text, e.g. "3 / 10". */
  progress: string;
}

/** Per-nation totals used by the hoard / gain conditions (computed once per evaluation pass). */
export interface IvcTotals {
  rare: Record<NationId, number>;
  artifacts: Record<NationId, number>;
}

export function ivcTotals(state: GameState): IvcTotals {
  const rare: Record<NationId, number> = {};
  const artifacts: Record<NationId, number> = {};
  for (const id of Object.keys(state.nations)) {
    rare[id] = 0;
    artifacts[id] = 0;
  }
  for (const pc of Object.values(state.pcs)) if (pc.nationId && rare[pc.nationId] !== undefined) rare[pc.nationId] = rare[pc.nationId]! + storeOf(pc, 'rare');
  for (const c of Object.values(state.characters)) if (isCharacterFree(c) && artifacts[c.nationId] !== undefined) artifacts[c.nationId] = artifacts[c.nationId]! + c.artifacts.length;
  return { rare, artifacts };
}

/** Evaluate one condition now. */
export function ivcStatus(state: GameState, nationId: NationId, cond: IndividualVictoryCondition, totals: IvcTotals = ivcTotals(state)): IvcStatus {
  const n = state.nations[nationId];
  switch (cond.kind) {
    case 'kill_characters': {
      const k = n?.ivcKills ?? 0;
      return { met: k >= (cond.count ?? 0), progress: `${k} / ${cond.count ?? 0} killed` };
    }
    case 'gain_artifacts': {
      const gained = (totals.artifacts[nationId] ?? 0) - (n?.ivcArtifactsStart ?? 0);
      return { met: gained >= (cond.count ?? 0), progress: `${Math.max(0, gained)} / ${cond.count ?? 0} gained` };
    }
    case 'hold_pc': {
      const pc = Object.values(state.pcs).find((p) => p.hex === cond.target);
      const ours = pc?.nationId === nationId;
      return { met: ours, progress: ours ? 'held' : pc ? 'not held' : 'no PC there' };
    }
    case 'hoard_rare': {
      const mine = totals.rare[nationId] ?? 0;
      let best = 0;
      for (const id of Object.keys(state.nations)) if (id !== nationId && !state.nations[id]!.eliminated) best = Math.max(best, totals.rare[id] ?? 0);
      return { met: mine > best, progress: `${mine} vs best rival ${best}` };
    }
    case 'hoard_artifacts': {
      const mine = totals.artifacts[nationId] ?? 0;
      let best = 0;
      for (const id of Object.keys(state.nations)) if (id !== nationId) best = Math.max(best, totals.artifacts[id] ?? 0);
      return { met: mine > best, progress: `${mine} vs best rival ${best}` };
    }
    case 'hold_artifact': {
      const holder = Object.values(state.characters).find((c) => isCharacterFree(c) && c.artifacts.includes(cond.target ?? ''));
      const ours = holder?.nationId === nationId;
      return { met: ours, progress: ours ? `carried by ${holder!.name}` : 'not held' };
    }
    case 'character_dead': {
      const c = cond.target ? state.characters[cond.target] : undefined;
      const dead = !c || c.status === 'dead';
      return { met: dead, progress: dead ? 'dead' : 'alive' };
    }
  }
}

/** Refresh `met` on every condition; returns the conditions whose state changed, per nation. */
export function updateIndividualConditions(state: GameState): Record<NationId, { cond: IndividualVictoryCondition; met: boolean }[]> {
  const changes: Record<NationId, { cond: IndividualVictoryCondition; met: boolean }[]> = {};
  const totals = ivcTotals(state);
  for (const id of Object.keys(state.nations).sort()) {
    const n = state.nations[id]!;
    for (const cond of n.ivcs ?? []) {
      const met = !n.eliminated && ivcStatus(state, id, cond, totals).met;
      if (cond.met !== undefined && cond.met !== met) (changes[id] ??= []).push({ cond, met });
      cond.met = met;
    }
  }
  return changes;
}

/** VP a nation would score from its IVCs if the game ended now. */
export function ivcPoints(state: GameState, nationId: NationId, rules: RulesConfig): number {
  const n = state.nations[nationId];
  if (!n || n.eliminated) return 0;
  const totals = ivcTotals(state);
  return (n.ivcs ?? []).filter((c) => ivcStatus(state, nationId, c, totals).met).length * rules.victory.individual.points;
}

/** Plain-language description of a condition. */
export function ivcText(cond: IndividualVictoryCondition): string {
  const name = cond.targetName ?? cond.target ?? '?';
  switch (cond.kind) {
    case 'kill_characters':
      return `Termination: kill ${cond.count} foreign characters (challenges or assassinations)`;
    case 'gain_artifacts':
      return `Acquisition: hold ${cond.count} artifacts more than at the start`;
    case 'hold_pc':
      return `Hold ${name}`;
    case 'hoard_rare':
      return 'Hoard mithril: more in your PC stores than any other nation';
    case 'hoard_artifacts':
      return 'Hoard artifacts: more than any other nation';
    case 'hold_artifact':
      return `Own the artifact ${name}`;
    case 'character_dead':
      return `${name} must be dead`;
  }
}

/** Credit `killer` with killing `victim` (only foreign characters count). */
export function creditKill(state: GameState, killer: NationId | null | undefined, victim: Character): void {
  if (!killer || killer === victim.nationId) return;
  const n = state.nations[killer];
  if (n) n.ivcKills = (n.ivcKills ?? 0) + 1;
}
