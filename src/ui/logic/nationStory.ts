/** A nation's history (data/nation-profiles.json) split for reading: an opening line, then the rest. */
import profiles from '../../../data/nation-profiles.json';
import { scenarioYear } from '../../engine/abilities';
import type { NationId } from '../../engine/types';

export interface NationStory {
  /** The first sentence. */
  lead: string;
  /** Everything after it, word for word ('' when the text is one sentence). */
  rest: string;
}

/** Splits after the first sentence long enough to stand alone (skips "Mt. Doom", "J. R." and the like). */
export function splitStory(text: string): NationStory {
  const all = text.trim();
  for (const m of all.matchAll(/[.!?]["”’]?\s+(?=[A-ZÀ-Þ"“‘])/g)) {
    const end = m.index + m[0].trimEnd().length;
    const word = /(\S+)$/.exec(all.slice(0, m.index))?.[1] ?? '';
    if (end < 40 || /^(?:[A-Z]|Mt|St|Mr|Dr|c|ca)$/.test(word)) continue;
    return { lead: all.slice(0, end), rest: all.slice(end).trim() };
  }
  return { lead: all, rest: '' };
}

export function nationStory(scenarioId: string, id: NationId): NationStory | null {
  const year = scenarioYear(scenarioId);
  const text = year ? (profiles as unknown as Record<string, Record<NationId, string>>)[year]?.[id] : undefined;
  return text ? splitStory(text) : null;
}
