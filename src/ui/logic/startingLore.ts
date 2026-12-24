/** What every nation knows from the start: who began with which artifact. True for as long as it has not changed hands. */
import { SCENARIOS } from '../../engine/data';
import { nationName } from '../../engine/state';
import { encounterTitle } from '../../engine/encounters';
import { hexLabel } from '../../engine/hex';
import type { ArtifactId, GameState, HexId, NationId } from '../../engine/types';

const cache = new Map<string, Map<ArtifactId, NationId>>();
function firstOwners(scenarioId: string): Map<ArtifactId, NationId> {
  let m = cache.get(scenarioId);
  if (!m) {
    m = new Map((SCENARIOS[scenarioId]?.characters.characters ?? []).flatMap((c) => (c.artifacts ?? []).map((a): [ArtifactId, NationId] => [a, c.nationId])));
    cache.set(scenarioId, m);
  }
  return m;
}

/** Where our own seers or searchers last placed an artifact ('' = never). */
export function artifactLeadText(state: GameState, id: ArtifactId, me = state.playerNationId): string {
  const lead = state.nations[me]?.artifactLeads?.[id];
  return lead ? `${lead.exact ? 'at' : 'within 1 hex of'} ${hexLabel(lead.hex)} on turn ${lead.turn}` : '';
}

export interface ArtifactMark { artifactId: ArtifactId; name: string; exact: boolean }
/** Hexes where artifacts were located or found last turn: marked on the map for this one turn. */
export function artifactMarks(state: GameState, me = state.playerNationId): Record<HexId, ArtifactMark[]> {
  const last = state.turn - 1, out: Record<HexId, ArtifactMark[]> = {};
  const add = (hex: HexId, id: ArtifactId, exact: boolean): void => {
    const a = state.artifacts[id], list = (out[hex] ??= []);
    if (a && !list.some((m) => m.artifactId === id)) list.push({ artifactId: id, name: a.name, exact });
  };
  for (const [id, lead] of Object.entries(state.nations[me]?.artifactLeads ?? {})) if (lead.turn === last) add(lead.hex, id, lead.exact);
  for (const rep of state.history) if (rep.turn === last && rep.nationId === me) for (const e of rep.entries) {
    if (e.orderCode === 'find_artifact' && e.success && e.data?.artifactId && e.hexes?.[0]) add(e.hexes[0], String(e.data.artifactId), true);
  }
  return out;
}

export type MarkKind = 'encounter' | 'artifact' | 'character';
export interface HexMark { kind: MarkKind; id: string; name: string; exact: boolean; text: string }
/** Colour, seal and glyph of each kind of mark on the map. */
export const MARK_LOOK = {
  encounter: { color: '#ffcf4a', ground: '#7a1f18', glyph: 'encounter' },
  artifact: { color: '#50e0d0', ground: '#0f4a4a', glyph: 'chest' },
  character: { color: '#ff9a52', ground: '#4a2412', glyph: 'eye' },
} as const;
/** Everything worth a mark on the map this turn: the encounter waiting for a reply, artifacts located or found, and people revealed by magic. */
export function hexMarks(state: GameState, me = state.playerNationId): Record<HexId, HexMark[]> {
  const out: Record<HexId, HexMark[]> = {}, last = state.turn - 1;
  const add = (hex: HexId, m: HexMark): void => { (out[hex] ??= []).push(m); };
  const place = (exact: boolean): string => (exact ? 'is here' : 'is within 1 hex');
  const event = state.encounters?.[me];
  if (event && !state.gameOver) add(event.hex, { kind: 'encounter', id: event.stage, name: encounterTitle(event), exact: true, text: `Encounter: ${encounterTitle(event)}` });
  for (const [hex, list] of Object.entries(artifactMarks(state, me))) for (const a of list) add(hex, { kind: 'artifact', id: a.artifactId, name: a.name, exact: a.exact, text: `${a.name} ${place(a.exact)} (seen last turn)` });
  for (const c of Object.values(state.characterSightings?.[me] ?? {})) if (c.source === 'magic' && c.turn === last) add(c.hex, { kind: 'character', id: c.id, name: c.name, exact: !c.near, text: `${c.name} ${c.near ? 'was within 1 hex' : 'was here'} last turn (revealed by magic)` });
  return out;
}

/** Where an artifact is, as far as the player may know: with us, still with its first nation, or unknown. */
export function artifactWhereabouts(state: GameState, id: ArtifactId, me = state.playerNationId): string {
  const holder = Object.values(state.characters).find((c) => c.status !== 'dead' && c.artifacts.includes(id));
  if (holder?.nationId === me) return `Carried by ${holder.name}, one of yours`;
  const lead = artifactLeadText(state, id, me);
  if (lead) return 'Seen ' + lead;
  const first = firstOwners(state.scenarioId).get(id);
  if (!first) return 'No nation began with it; whereabouts unknown';
  return holder?.nationId === first ? `Held by ${nationName(state, first)} since the start` : `Began with ${nationName(state, first)}; whereabouts now unknown`;
}
