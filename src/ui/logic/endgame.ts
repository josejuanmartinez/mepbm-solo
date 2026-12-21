import type { IconName } from '../icons';
/**
 * Pure view-model helpers for the end screen and the Nation tab's victory table.
 */
import { nationRankings, oneRingInPlay, sideVictoryPoints } from '../../engine/victory';
import { RULES } from '../../engine/rules';
import { VP_CATEGORIES, type GameOver, type GameState, type NationRanking, type RulesConfig, type VpKey } from '../../engine/types';

export const VP_LABELS: Record<VpKey, string> = {
  pcs: 'Population centres',
  economy: 'Economy',
  military: 'Military',
  characters: 'Characters',
  artifacts: 'Artifacts',
  goals: 'Goals',
  ivc: 'Victory conditions (game end)',
};

export interface VpRow {
  key: VpKey;
  label: string;
  /** Last turn's rank (undefined = unranked) and measured value. */
  rank?: number;
  value?: number;
  last: number;
  total: number;
}

/** Rows for the Nation tab's victory points table (only categories in play). */
export function victoryRows(state: GameState, nationId: string, rules: RulesConfig): VpRow[] {
  const vp = state.nations[nationId]?.vp;
  const rows: VpRow[] = [];
  for (const k of VP_CATEGORIES) {
    if ((rules.victory.categories[k] ?? 0) <= 0) continue;
    const r: VpRow = { key: k, label: VP_LABELS[k], last: vp?.last[k] ?? 0, total: vp?.total[k] ?? 0 };
    if (vp?.rank[k] !== undefined) r.rank = vp.rank[k];
    if (vp?.value[k] !== undefined) r.value = vp.value[k];
    rows.push(r);
  }
  if (state.nations[nationId]?.goals?.length || vp?.total.goals) rows.push({ key: 'goals', label: VP_LABELS.goals, last: vp?.last.goals ?? 0, total: vp?.total.goals ?? 0 });
  return rows;
}

/** Plain-language description of the scenario's victory conditions. */
export function victoryConditionTexts(state: GameState, rules: RulesConfig = RULES): string[] {
  const ring = oneRingInPlay(state, rules)
    ? [`Either alliance wins at once if one of its characters carries the One Ring to Mount Doom (${rules.victory.oneRing.hex}) and disposes of it there with the Dispose of the Ring order: the Free People cast it into the fire, the Dark Servants give it to their Master`]
    : [];
  return [...ring, ...state.scenario.victory.map((v, index) => {
    switch (v.kind) {
      case 'eliminate_alliance':
        return v.alliance === 'neutral' ? 'Every neutral nation is eliminated' : `The ${v.alliance === 'free' ? 'Dark Servants' : 'Free People'} alliance wins if the ${v.alliance === 'free' ? 'Free People' : 'Dark Servants'} alliance is destroyed or collapses`;
      case 'victory_points':
        return `A nation reaches ${v.points} victory points`;
      case 'hold_pcs': {
        const progress = state.victoryProgress?.['hold_pcs:' + index];
        const held = progress ? ' (' + (progress.side === 'free' ? 'Free People' : 'Dark Servants') + ' ' + progress.turns + '/' + v.turns + ')' : '';
        return `One side holds ${v.pcIds.map((p) => state.pcs[p]?.name ?? p).join(', ')} for ${v.turns} turns` + held;
      }
      case 'turn_limit':
        return `After turn ${v.turn} the side with more victory points wins`;
    }
  })];
}

/** Short, glyph-led summary of how the war is won (Council Room, Nation tab); the briefing keeps the full texts. */
export interface VictoryLine { glyph: IconName; text: string; detail?: string }
export function victoryConditionShort(state: GameState, rules: RulesConfig = RULES): VictoryLine[] {
  const side = (a: string) => (a === 'free' ? 'Free People' : 'Dark Servants');
  const ring: VictoryLine[] = oneRingInPlay(state, rules)
    ? [{ glyph: 'burningEye', text: `One Ring destroyed at Mount Doom (${rules.victory.oneRing.hex}): instant win`, detail: 'A lone Ring-bearer of either side disposes of it there with the Dispose of the Ring order.' }]
    : [];
  return [...ring, ...state.scenario.victory.map((v, index): VictoryLine => {
    switch (v.kind) {
      case 'eliminate_alliance':
        return v.alliance === 'neutral'
          ? { glyph: 'skull', text: 'Every neutral nation eliminated' }
          : { glyph: 'skull', text: `${side(v.alliance)} destroyed: ${side(v.alliance === 'free' ? 'dark' : 'free')} win`, detail: 'Eliminated or collapsed.' };
      case 'victory_points':
        return { glyph: 'crown', text: `First nation to ${v.points} VP` };
      case 'hold_pcs': {
        const progress = state.victoryProgress?.['hold_pcs:' + index];
        return { glyph: 'castle', text: `Hold ${v.pcIds.map((p) => state.pcs[p]?.name ?? p).join(', ')} for ${v.turns} turns` + (progress ? ` (${side(progress.side)} ${progress.turns}/${v.turns})` : '') };
      }
      case 'turn_limit':
        return { glyph: 'hourglass', text: `Turn ${v.turn}: most VP wins` };
    }
  })];
}

export interface CampaignStats {
  turnsPlayed: number;
  victoryPoints: number;
  battles: number;
  battlesWon: number;
  pcsTaken: number;
  pcsLost: number;
  charactersLost: number;
  charactersNamed: number;
  pcsHeld: number;
  troops: number;
}

/** Campaign summary for the player, from the state and the report history. */
export function campaignStats(state: GameState): CampaignStats {
  const me = state.playerNationId;
  const s: CampaignStats = { turnsPlayed: state.history.length, victoryPoints: state.nations[me]?.victoryPoints ?? 0, battles: 0, battlesWon: 0, pcsTaken: 0, pcsLost: 0, charactersLost: 0, charactersNamed: 0, pcsHeld: 0, troops: 0 };
  for (const r of state.history) {
    if (r.nationId !== me) continue;
    for (const e of r.entries) {
      const d = e.data;
      if (!d || d.observed) continue;
      if (e.category === 'combat' && d.battle) {
        s.battles++;
        if (d.won) s.battlesWon++;
      }
      if (e.category === 'combat' && d.pcFall) {
        if (d.capitalLost !== undefined) s.pcsLost++;
        else s.pcsTaken++;
      }
    }
  }
  for (const c of Object.values(state.characters)) {
    if (c.nationId !== me) continue;
    if (c.status === 'dead') s.charactersLost++;
    if (c.createdTurn > state.scenario.startTurn) s.charactersNamed++;
  }
  const mine = nationRankings(state).find((r) => r.nationId === me);
  s.pcsHeld = mine?.pcs ?? 0;
  s.troops = mine?.troops ?? 0;
  return s;
}

export interface EndSummary {
  outcome: NonNullable<GameOver['playerOutcome']>;
  headline: string;
  reason: string;
  sides: { free: number; dark: number };
  rankings: NationRanking[];
  playerRank: number;
  stats: CampaignStats;
}

const HEADLINES: Record<EndSummary['outcome'], string> = { victory: 'Victory', defeat: 'Defeat', draw: 'Stalemate' };

export function endSummary(state: GameState): EndSummary | null {
  const go = state.gameOver;
  if (!go) return null;
  const outcome = go.playerOutcome ?? 'draw';
  const rankings = go.rankings ?? nationRankings(state);
  return {
    outcome,
    headline: HEADLINES[outcome],
    reason: go.reason,
    sides: sideVictoryPoints(state),
    rankings,
    playerRank: rankings.findIndex((r) => r.nationId === state.playerNationId) + 1,
    stats: campaignStats(state),
  };
}
