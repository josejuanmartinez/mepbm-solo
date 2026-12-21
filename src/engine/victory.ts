/**
 * Phase 10 "ranks" (after): nation elimination, victory points and victory checks.
 * All numbers come from rules.victory; the conditions come from scenario.json
 * `victory` (GameState.scenario.victory) and nations[].goals.
 *
 *   victory.elimination (after, 40)  a non-eliminated nation is eliminated when every
 *                     enabled rules.victory.elimination condition holds (default: no PCs
 *                     and no armies). Its characters die (artifacts dropped where they
 *                     stand), leftover armies are disbanded, leftover PCs become
 *                     independent, captives it held go free (ranks.cleanup, prio 50).
 *                     Every nation is told.
 *   victory.points (after, 60)       per turn (and at game start), recalculated, not
 *                     cumulative: every category in rules.victory.categories with weight > 0
 *                     is measured for each surviving nation and ranked (ties share the better
 *                     rank, value 0 scores nothing); rank r earns rankPoints[r-1] * weight VP.
 *                     Goal and individual-condition points, once earned, are kept on top.
 *   victory.check (after, 70)        scenario conditions, in data order; the first one met
 *                     ends the game (state.gameOver). Neutrals count with the side they
 *                     committed to; uncommitted neutrals belong to no side.
 *       eliminate_alliance X  every nation of side X is eliminated, or side X "collapsed"
 *                     (rules.victory.allianceCollapse: its share of nation-owned PCs <
 *                     pcsPercent, or capitals held < capitalsPercent of its nations).
 *                     Winner: the other side (for X = neutral: the side with more VP).
 *       victory_points N      a surviving nation has >= N VP: it wins (with its side).
 *       hold_pcs ids T        one side owns every listed PC for T consecutive turns.
 *       turn_limit T          turn T was resolved: the side with more VP wins (draw if equal).
 *     Afterwards, if rules.victory.endOnPlayerElimination and the player's nation is
 *     eliminated, the game ends in defeat. Every nation gets a "game over" report entry.
 */
import { killCharacter } from './combat';
import { ivcPoints, ivcText, updateIndividualConditions } from './ivc';
import { nationSide } from './odds';
import { SCRATCH_ORDERS, type EngineModule, type OrderDefinition, type TurnContext } from './orders/registry';
import { hexLabel, parseHexLabel } from './hex';
import { ordersAllowed } from './rules';
import { changePcOwner, armyTroopCount, isCharacterFree, nationName } from './state';
import {
  RANK_KINDS,
  VP_CATEGORIES,
  type CommittedAlliance,
  type GameOver,
  type GameState,
  type NationId,
  type NationRanking,
  type RulesConfig,
  type VictoryPointLog,
  type VpCategory,
} from './types';

const SIDES: CommittedAlliance[] = ['free', 'dark'];
const other = (s: CommittedAlliance): CommittedAlliance => (s === 'free' ? 'dark' : 'free');

const sortedIds = (state: GameState): NationId[] => Object.keys(state.nations).sort();

// ---------------------------------------------------------------------------
// Elimination
// ---------------------------------------------------------------------------

export interface NationAssets {
  pcs: number;
  armies: number;
  characters: number;
}

export function nationAssets(state: GameState, nationId: NationId): NationAssets {
  const out: NationAssets = { pcs: 0, armies: 0, characters: 0 };
  for (const pc of Object.values(state.pcs)) if (pc.nationId === nationId) out.pcs++;
  for (const a of Object.values(state.armies)) if (a.nationId === nationId) out.armies++;
  for (const c of Object.values(state.characters)) if (c.nationId === nationId && isCharacterFree(c)) out.characters++;
  return out;
}

/** Does this nation meet the elimination criteria of rules.victory.elimination? */
export function shouldEliminate(state: GameState, nationId: NationId, rules: RulesConfig): boolean {
  const e = rules.victory.elimination;
  if (!e.whenNoPcs && !e.whenNoArmies && !e.whenNoCharacters) return false;
  const a = nationAssets(state, nationId);
  if (e.whenNoPcs && a.pcs > 0) return false;
  if (e.whenNoArmies && a.armies > 0) return false;
  if (e.whenNoCharacters && a.characters > 0) return false;
  return true;
}

/** Remove a nation from play (see file header). Reports to every nation. */
export function eliminateNation(ctx: TurnContext, nationId: NationId): void {
  const { state, rules } = ctx;
  const n = state.nations[nationId];
  if (!n || n.eliminated) return;
  n.eliminated = true;
  n.eliminatedTurn = ctx.turn;
  for (const id of Object.keys(state.characters).sort()) {
    const c = state.characters[id]!;
    if (c.nationId !== nationId || c.status === 'dead') continue;
    killCharacter(state, c, rules);
    delete c.captorNationId;
  }
  for (const id of Object.keys(state.armies).sort()) {
    if (state.armies[id]!.nationId === nationId) delete state.armies[id];
  }
  for (const pc of Object.values(state.pcs)) {
    if (pc.nationId !== nationId) continue;
    changePcOwner(state, pc, null);
    pc.capital = false;
  }
  for (const id of sortedIds(state)) {
    ctx.report(id, {
      category: 'event',
      text: id === nationId ? `${n.name} has been eliminated. Its last holdings are lost.` : `${n.name} has been eliminated.`,
      data: { eliminated: true, nationId },
    });
  }
}

/** Characters who can still lead armies (command rank, not dead or held hostage). */
export function commanders(state: GameState, nationId: NationId): number {
  return Object.values(state.characters).filter((c) => c.nationId === nationId && c.ranks.command > 0 && (c.status === 'active' || c.status === 'hidden')).length;
}

/**
 * A nation falls out of play without being wiped from the map (Nation.collapsedTurn): it gives
 * no more orders; its characters stay where they are; economy.ts drains its armies and PCs.
 */
export function collapseNation(ctx: TurnContext, nationId: NationId, reason: string): void {
  const n = ctx.state.nations[nationId];
  if (!n || n.eliminated || n.collapsedTurn !== undefined) return;
  n.collapsedTurn = ctx.turn;
  n.collapseReason = reason;
  for (const id of sortedIds(ctx.state)) {
    ctx.report(id, {
      category: 'event',
      text: id === nationId
        ? `${n.name} has fallen: ${reason}. No more orders are obeyed; its hosts melt away and its towns look for new masters.`
        : `${n.name} has fallen (${reason}). Its population centres will drift to whoever courts them.`,
      data: { collapsed: true, nationId },
    });
  }
}

/** End of turn: a nation with no commander left, or no major town or city, falls. */
export function resolveCollapses(ctx: TurnContext): void {
  for (const id of sortedIds(ctx.state)) {
    const n = ctx.state.nations[id]!;
    if (n.eliminated || n.collapsedTurn !== undefined) continue;
    // Only what a nation once had can be lost (sandbox worlds and empty nations never fall this way).
    const hasCommander = commanders(ctx.state, id) > 0;
    const hasMajor = Object.values(ctx.state.pcs).some((p) => p.nationId === id && (p.size === 'major_town' || p.size === 'city'));
    if (hasCommander) n.hadCommander = true;
    if (hasMajor) n.hadMajorPc = true;
    if (n.hadCommander && !hasCommander) collapseNation(ctx, id, 'no commander is left to lead it');
    else if (n.hadMajorPc && !hasMajor) collapseNation(ctx, id, 'it holds no major town or city');
  }
}

export function resolveEliminations(ctx: TurnContext): void {
  for (const id of sortedIds(ctx.state)) {
    const n = ctx.state.nations[id]!;
    if (!n.eliminated && shouldEliminate(ctx.state, id, ctx.rules)) eliminateNation(ctx, id);
  }
}

// ---------------------------------------------------------------------------
// Victory points
// ---------------------------------------------------------------------------

/** Measured value of one VP category for a nation (higher is better). */
export function categoryValue(state: GameState, nationId: NationId, cat: VpCategory, rules: RulesConfig): number {
  switch (cat) {
    case 'pcs': {
      let v = 0;
      for (const pc of Object.values(state.pcs)) {
        if (pc.nationId === nationId) v += rules.victory.pcValue[pc.size] + (pc.capital ? rules.victory.capitalValue : 0);
      }
      return v;
    }
    case 'economy': // rulebook "Wealth": the nation's gold reserves
      return Math.max(0, state.nations[nationId]?.gold ?? 0);
    case 'military': {
      let v = 0;
      for (const a of Object.values(state.armies)) if (a.nationId === nationId) v += armyTroopCount(a);
      return v;
    }
    case 'characters': {
      let v = 0;
      for (const c of Object.values(state.characters)) {
        if (c.nationId !== nationId || !isCharacterFree(c)) continue;
        for (const k of RANK_KINDS) v += c.ranks[k];
      }
      return v;
    }
    case 'artifacts': {
      let v = 0;
      for (const c of Object.values(state.characters)) if (c.nationId === nationId && isCharacterFree(c)) v += c.artifacts.length;
      return v;
    }
  }
}

/** Competition ranking (1 = best; equal values share a rank). Value 0 gets no rank. */
export function rankValues(values: Record<NationId, number>): Record<NationId, number> {
  const out: Record<NationId, number> = {};
  const list = Object.values(values);
  for (const [id, v] of Object.entries(values)) {
    if (v <= 0) continue;
    out[id] = 1 + list.filter((x) => x > v).length;
  }
  return out;
}

/**
 * Area-of-play points (rulebook "Victory Points"): every area is ranked among all nations
 * each turn and rank r earns rankPoints[r-1] * weight. Recalculated, never cumulative.
 */
export function areaPoints(state: GameState, rules: RulesConfig): Record<NationId, Pick<VictoryPointLog, 'last' | 'rank' | 'value'>> {
  const vr = rules.victory;
  const alive = sortedIds(state).filter((id) => !state.nations[id]!.eliminated);
  const out: Record<NationId, Pick<VictoryPointLog, 'last' | 'rank' | 'value'>> = {};
  for (const id of alive) out[id] = { last: {}, rank: {}, value: {} };
  for (const cat of VP_CATEGORIES) {
    const weight = vr.categories[cat] ?? 0;
    if (weight <= 0) continue;
    const values: Record<NationId, number> = {};
    for (const id of alive) values[id] = categoryValue(state, id, cat, rules);
    const ranks = rankValues(values);
    for (const id of alive) {
      out[id]!.value[cat] = values[id]!;
      const r = ranks[id];
      if (r === undefined) continue;
      out[id]!.rank[cat] = r;
      const pts = Math.round((vr.rankPoints[r - 1] ?? 0) * weight);
      if (pts > 0) out[id]!.last[cat] = pts;
    }
  }
  return out;
}

const sumLog = (o: VictoryPointLog['total']): number => Object.values(o).reduce<number>((a, b) => a + (b ?? 0), 0);

/** Set every nation's victory points to this turn's area points plus goal/condition points already earned (also used at game start). */
export function refreshVictoryPoints(state: GameState, rules: RulesConfig, turn = state.turn): void {
  const areas = areaPoints(state, rules);
  for (const [id, a] of Object.entries(areas)) {
    const n = state.nations[id]!;
    const prev = n.vp?.total ?? {};
    const total: VictoryPointLog['total'] = { ...a.last };
    if (prev.goals) total.goals = prev.goals;
    if (prev.ivc) total.ivc = prev.ivc;
    n.vp = { turn, last: { ...a.last }, total, rank: a.rank, value: a.value };
    n.victoryPoints = sumLog(total);
  }
}

/** Recalculate this turn's area points, then add goal points. */
export function awardVictoryPoints(ctx: TurnContext): void {
  const { state, rules } = ctx;
  const alive = sortedIds(state).filter((id) => !state.nations[id]!.eliminated);
  const before: Record<NationId, number> = {};
  for (const id of alive) before[id] = state.nations[id]!.victoryPoints;
  refreshVictoryPoints(state, rules, ctx.turn);
  const logs: Record<NationId, VictoryPointLog> = {};
  for (const id of alive) logs[id] = state.nations[id]!.vp!;
  const add = (id: NationId, key: keyof VictoryPointLog['total'], pts: number): void => {
    if (pts <= 0) return;
    const log = logs[id]!;
    log.last[key] = (log.last[key] ?? 0) + pts;
    log.total[key] = (log.total[key] ?? 0) + pts;
    state.nations[id]!.victoryPoints += pts;
  };
  // individual goals
  for (const id of alive) {
    const n = state.nations[id]!;
    (n.goals ?? []).forEach((g, i) => {
      const done = n.goalsDone ?? [];
      switch (g.kind) {
        case 'hold_pcs': {
          const held = g.pcIds.every((p) => state.pcs[p]?.nationId === id);
          if (!held) return;
          if (g.perTurn) add(id, 'goals', g.points);
          else if (!done.includes(i)) {
            n.goalsDone = [...done, i];
            add(id, 'goals', g.points);
            ctx.report(id, { category: 'event', text: `Goal achieved: holding ${g.pcIds.map((p) => state.pcs[p]?.name ?? p).join(', ')} (+${g.points} VP).`, data: { goal: i } });
          }
          return;
        }
        case 'eliminate_nation':
          if (done.includes(i) || !state.nations[g.nationId]?.eliminated) return;
          n.goalsDone = [...done, i];
          add(id, 'goals', g.points);
          ctx.report(id, { category: 'event', text: `Goal achieved: ${nationName(state, g.nationId)} is no more (+${g.points} VP).`, data: { goal: i } });
          return;
        case 'own_pcs': {
          if (done.includes(i)) return;
          const count = Object.values(state.pcs).filter((p) => p.nationId === id).length;
          if (count < g.count) return;
          n.goalsDone = [...done, i];
          add(id, 'goals', g.points);
          ctx.report(id, { category: 'event', text: `Goal achieved: ${g.count} population centres held (+${g.points} VP).`, data: { goal: i } });
          return;
        }
      }
    });
    n.vp = logs[id]!;
    const gained = n.victoryPoints - (before[id] ?? 0);
    const sign = gained > 0 ? `+${gained}` : String(gained);
    ctx.report(id, { category: 'event', text: `Victory points: ${n.victoryPoints} (${sign} since last turn).`, data: { victoryPoints: n.victoryPoints, gained } });
  }
}

// ---------------------------------------------------------------------------
// Victory conditions
// ---------------------------------------------------------------------------

/** Victory points summed per side (eliminated nations' points still count). */
export function sideVictoryPoints(state: GameState): Record<CommittedAlliance, number> {
  const out: Record<CommittedAlliance, number> = { free: 0, dark: 0 };
  for (const id of sortedIds(state)) {
    const s = nationSide(state, id);
    if (s) out[s] += state.nations[id]!.victoryPoints;
  }
  return out;
}

/** Nations ranked best first: survivors by VP, then eliminated ones. */
export function nationRankings(state: GameState): NationRanking[] {
  return sortedIds(state)
    .map((id) => {
      const n = state.nations[id]!;
      const a = nationAssets(state, id);
      let troops = 0;
      for (const x of Object.values(state.armies)) if (x.nationId === id) troops += armyTroopCount(x);
      return { nationId: id, victoryPoints: n.victoryPoints, side: nationSide(state, id), eliminated: n.eliminated, pcs: a.pcs, troops, characters: a.characters };
    })
    .sort((a, b) => Number(a.eliminated) - Number(b.eliminated) || b.victoryPoints - a.victoryPoints || a.nationId.localeCompare(b.nationId));
}

/** Members of an alliance for eliminate_alliance: free/dark by side (committed neutrals included); neutral by original alliance. */
function allianceMembers(state: GameState, alliance: string): NationId[] {
  return sortedIds(state).filter((id) => (alliance === 'neutral' ? state.nations[id]!.alliance === 'neutral' : nationSide(state, id) === alliance));
}

/** Why an alliance counts as defeated (null = still standing). */
export function allianceDefeat(state: GameState, alliance: string, rules: RulesConfig): string | null {
  const members = allianceMembers(state, alliance);
  if (members.length === 0) return null;
  if (members.every((id) => state.nations[id]!.eliminated)) return 'eliminated';
  if (alliance === 'neutral') return null;
  const c = rules.victory.allianceCollapse;
  let owned = 0;
  let ours = 0;
  let capitals = 0;
  for (const pc of Object.values(state.pcs)) {
    if (!pc.nationId) continue;
    owned++;
    if (members.includes(pc.nationId)) {
      ours++;
      if (pc.capital) capitals++;
    }
  }
  if (c.pcsPercent > 0 && owned > 0 && (ours * 100) / owned < c.pcsPercent) return 'collapse_pcs';
  if (c.capitalsPercent > 0 && (capitals * 100) / members.length < c.capitalsPercent) return 'collapse_capitals';
  return null;
}

function leadingSide(state: GameState): CommittedAlliance | 'draw' {
  const vp = sideVictoryPoints(state);
  return vp.free === vp.dark ? 'draw' : vp.free > vp.dark ? 'free' : 'dark';
}

const SIDE_LABEL: Record<CommittedAlliance, string> = { free: 'Free People', dark: 'Dark Servants' };

/** Fill in rankings / player outcome and store the result. */
export function declareGameOver(state: GameState, partial: Omit<GameOver, 'rankings' | 'playerOutcome' | 'topNationId'>, rules?: RulesConfig): GameOver {
  if (rules) scoreIndividualConditions(state, rules);
  const rankings = nationRankings(state);
  const player = state.playerNationId;
  const pSide = nationSide(state, player);
  let playerOutcome: GameOver['playerOutcome'];
  // A fallen nation (eliminated or bankrupt) has lost, whatever its alliance's standing.
  if (partial.condition === 'player_eliminated' || state.nations[player]?.eliminated || state.nations[player]?.collapsedTurn !== undefined) playerOutcome = 'defeat';
  else if (partial.winner === player) playerOutcome = 'victory';
  else if (partial.alliance && partial.alliance !== 'draw' && pSide) playerOutcome = partial.alliance === pSide ? 'victory' : 'defeat';
  else if (partial.winner !== 'draw' && state.nations[partial.winner]) playerOutcome = 'defeat';
  else playerOutcome = 'draw';
  const go: GameOver = { ...partial, rankings, playerOutcome };
  const top = rankings[0];
  if (top) go.topNationId = top.nationId;
  state.gameOver = go;
  return go;
}

type PartialGameOver = Omit<GameOver, 'rankings' | 'playerOutcome' | 'topNationId'>;

/** Evaluate the scenario's victory conditions; returns the game-over record when the game ends. */
export function evaluateVictory(state: GameState, rules: RulesConfig, turn: number): GameOver | null {
  if (state.gameOver) return state.gameOver;
  let result: PartialGameOver | null = null;
  const ring = state.ringDisposed;
  if (ring) {
    const who = state.characters[ring.characterId]?.name ?? 'A character';
    result = {
      turn, winner: ring.side, alliance: ring.side, condition: 'one_ring',
      reason: ring.side === 'free'
        ? `${who} of ${nationName(state, ring.nationId)} cast the One Ring into the fire of Mount Doom. The Free People are victorious.`
        : `${who} of ${nationName(state, ring.nationId)} gave the One Ring to its Master at Mount Doom. The Dark Servants are victorious.`,
    };
  }
  if (!result) for (const [i, v] of state.scenario.victory.entries()) {
    result = conditionMet(state, rules, turn, v, i);
    if (result) break;
  }
  const me = state.nations[state.playerNationId];
  if (!result && rules.victory.endOnPlayerElimination && (me?.eliminated || me?.collapsedTurn !== undefined)) {
    const lead = leadingSide(state);
    result = { turn, winner: lead, alliance: lead, condition: 'player_eliminated',
      reason: me?.eliminated ? `${nationName(state, state.playerNationId)} has been eliminated.` : `${nationName(state, state.playerNationId)} has fallen: ${me?.collapseReason ?? 'its treasury could not pay its upkeep'}.` };
  }
  return result ? declareGameOver(state, result, rules) : null;
}

function conditionMet(state: GameState, rules: RulesConfig, turn: number, v: GameState['scenario']['victory'][number], i: number): PartialGameOver | null {
  const progress = (state.victoryProgress ??= {});
  switch (v.kind) {
      case 'eliminate_alliance': {
        const why = allianceDefeat(state, v.alliance, rules);
        if (!why) return null;
        const winner = v.alliance === 'free' || v.alliance === 'dark' ? other(v.alliance) : leadingSide(state);
        const label = v.alliance === 'neutral' ? 'neutral' : SIDE_LABEL[v.alliance];
        const how = why === 'eliminated' ? 'has been destroyed' : why === 'collapse_pcs' ? 'holds almost no population centres' : 'has lost too many capitals';
        return {
          turn,
          winner,
          alliance: winner,
          condition: why === 'eliminated' ? 'eliminate_alliance' : 'alliance_collapse',
          reason: `The ${label} alliance ${how}.${winner === 'draw' ? ' Neither side leads.' : ` The ${SIDE_LABEL[winner]} alliance is victorious.`}`,
        };
      }
      case 'victory_points': {
        const best = nationRankings(state).find((r) => !r.eliminated);
        if (!best || best.victoryPoints < v.points) return null;
        return {
          turn,
          winner: best.nationId,
          alliance: best.side ?? 'draw',
          condition: 'victory_points',
          reason: `${nationName(state, best.nationId)} reached ${best.victoryPoints} of ${v.points} victory points.`,
        };
      }
      case 'hold_pcs': {
        const key = `hold_pcs:${i}`;
        const owners = v.pcIds.map((p) => {
          const o = state.pcs[p]?.nationId;
          return o ? nationSide(state, o) : null;
        });
        const side = owners[0];
        if (!side || !owners.every((s) => s === side)) {
          delete progress[key];
          return null;
        }
        const prev = progress[key];
        const turns = prev && prev.side === side ? prev.turns + 1 : 1;
        progress[key] = { side, turns };
        if (turns < v.turns) return null;
        return { turn, winner: side, alliance: side, condition: 'hold_pcs', reason: `The ${SIDE_LABEL[side]} alliance held the key population centres for ${turns} turns.` };
      }
      case 'turn_limit': {
        if (turn < v.turn) return null;
        const lead = leadingSide(state);
        const vp = sideVictoryPoints(state);
        return {
          turn,
          winner: lead,
          alliance: lead,
          condition: 'turn_limit',
          reason: `The war ended after turn ${v.turn}. Victory points: Free People ${vp.free}, Dark Servants ${vp.dark}.${lead === 'draw' ? ' The sides are even.' : ` The ${SIDE_LABEL[lead]} alliance prevails.`}`,
        };
      }
  }
  return null;
}

/** Game end: every individual victory condition still met adds its points (once). */
export function scoreIndividualConditions(state: GameState, rules: RulesConfig): void {
  updateIndividualConditions(state);
  for (const id of sortedIds(state)) {
    const n = state.nations[id]!;
    if (n.vp?.total.ivc !== undefined) continue;
    const pts = ivcPoints(state, id, rules);
    n.victoryPoints += pts;
    if (n.vp) {
      n.vp.total.ivc = pts;
      n.vp.last.ivc = pts;
    } else if (pts > 0) n.vp = { turn: state.turn, last: { ivc: pts }, total: { ivc: pts }, rank: {}, value: {} };
  }
}

/** Track individual victory conditions each turn and tell nations when one is met or lost. */
export function trackIndividualConditions(ctx: TurnContext): void {
  const pts = ctx.rules.victory.individual.points;
  for (const [id, list] of Object.entries(updateIndividualConditions(ctx.state))) {
    for (const { cond, met } of list) {
      ctx.report(id, {
        category: 'event',
        text: met ? `Victory condition met: ${ivcText(cond)} (worth ${pts} VP if still met when the war ends).` : `Victory condition no longer met: ${ivcText(cond)}.`,
        data: { ivc: cond.kind, met },
      });
    }
  }
}

export function checkVictory(ctx: TurnContext): void {
  const { state } = ctx;
  if (state.gameOver) return;
  const go = evaluateVictory(state, ctx.rules, ctx.turn);
  if (!go) return;
  for (const id of sortedIds(state)) {
    ctx.report(id, { category: 'event', text: `The war is over. ${go.reason}`, data: { gameOver: true, winner: go.winner } });
  }
}

/** Whether order 990 exists in this scenario (rulebook: 1650 and 2950 only). */
export function oneRingInPlay(state: GameState, rules: RulesConfig): boolean {
  return rules.victory.oneRing.scenarios.includes(state.scenarioId) && !!state.artifacts[rules.victory.oneRing.artifactId];
}

/**
 * 990 One Ring (rulebook L-990, automatic): a character of a Free or Dark nation, not with an army
 * or company, carrying the One Ring at Mount Doom, gives this order in every one of its slots.
 * The Free People cast it into the fire, the Dark Servants give it to Sauron; either way the game
 * ends with victory for that alliance (checked by victory.check at the end of the turn).
 */
const oneRing: OrderDefinition = {
  code: 'one_ring',
  phase: 'ranks',
  name: 'One Ring',
  orderType: 'misc',
  allowDuplicate: true,
  description: 'Automatic. Dispose of the One Ring at Mount Doom and end the war. The Free People cast it into the fire; the Dark Servants give it to their Master. The character must carry the Ring, stand alone (no army or company) at Mount Doom and give this order in every order slot this turn. Not for neutral nations. Victory goes at once to the character\'s alliance.',
  params: [],
  validate({ state, rules, character }) {
    const cfg = rules.victory.oneRing;
    if (!oneRingInPlay(state, rules)) return ['The One Ring is not in this scenario.'];
    const errors: string[] = [];
    if (!nationSide(state, character.nationId)) errors.push('A neutral nation cannot dispose of the One Ring.');
    if (!character.artifacts.includes(cfg.artifactId)) errors.push(`${character.name} does not carry the One Ring.`);
    if (character.hex !== parseHexLabel(cfg.hex)) errors.push(`The One Ring can only be disposed of at Mount Doom (${cfg.hex}).`);
    if (character.armyId || character.companyLeaderId) errors.push(`${character.name} must be alone: not with an army or company.`);
    return errors;
  },
  execute(ctx) {
    const { state, rules, character: c } = ctx;
    if (state.ringDisposed) return { success: true, text: 'the One Ring is gone.', hexes: [c.hex] };
    const codes = ((ctx.scratch[SCRATCH_ORDERS] as Record<string, string[]> | undefined) ?? {})[c.id] ?? [];
    const slots = ordersAllowed(rules, c);
    if (codes.length < slots || codes.some((k) => k !== 'one_ring'))
      return { success: false, text: `hesitated at Mount Doom: every one of ${c.name}'s orders this turn must be One Ring (${slots}).`, hexes: [c.hex] };
    const side = nationSide(state, c.nationId)!;
    state.ringDisposed = { side, nationId: c.nationId, characterId: c.id, turn: ctx.turn };
    return { success: true, text: side === 'free' ? `cast the One Ring into the fire at ${hexLabel(c.hex)}.` : `gave the One Ring to its Master at ${hexLabel(c.hex)}.`, hexes: [c.hex] };
  },
};

export const victoryModule: EngineModule = {
  id: 'victory',
  orders: [oneRing],
  phaseHandlers: [
    { id: 'victory.elimination', phase: 'ranks', stage: 'after', priority: 40, run: resolveEliminations },
    { id: 'victory.collapse', phase: 'ranks', stage: 'after', priority: 41, run: resolveCollapses },
    { id: 'victory.points', phase: 'ranks', stage: 'after', priority: 60, run: awardVictoryPoints },
    { id: 'victory.ivc', phase: 'ranks', stage: 'after', priority: 65, run: trackIndividualConditions },
    { id: 'victory.check', phase: 'ranks', stage: 'after', priority: 70, run: checkVictory },
  ],
};

export { SIDES as VICTORY_SIDES };
