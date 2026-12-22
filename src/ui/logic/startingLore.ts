/** What every nation knows from the start: who began with which artifact. True for as long as it has not changed hands. */
import { SCENARIOS } from '../../engine/data';
import { nationName } from '../../engine/state';
import type { ArtifactId, GameState, NationId } from '../../engine/types';

const cache = new Map<string, Map<ArtifactId, NationId>>();
function firstOwners(scenarioId: string): Map<ArtifactId, NationId> {
  let m = cache.get(scenarioId);
  if (!m) {
    m = new Map((SCENARIOS[scenarioId]?.characters.characters ?? []).flatMap((c) => (c.artifacts ?? []).map((a): [ArtifactId, NationId] => [a, c.nationId])));
    cache.set(scenarioId, m);
  }
  return m;
}

/** Where an artifact is, as far as the player may know: with us, still with its first nation, or unknown. */
export function artifactWhereabouts(state: GameState, id: ArtifactId, me = state.playerNationId): string {
  const holder = Object.values(state.characters).find((c) => c.status !== 'dead' && c.artifacts.includes(id));
  if (holder?.nationId === me) return `Carried by ${holder.name}, one of yours`;
  const first = firstOwners(state.scenarioId).get(id);
  if (!first) return 'No nation began with it; whereabouts unknown';
  return holder?.nationId === first ? `Held by ${nationName(state, first)} since the start` : `Began with ${nationName(state, first)}; whereabouts now unknown`;
}
