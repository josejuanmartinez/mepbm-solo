import { describe, expect, it } from 'vitest';
import profiles from '../../data/nation-profiles.json';
import abilities from '../../data/nation-abilities.json';
import type { NationAbility } from '../../src/engine/types';
import { splitStory } from '../../src/ui/logic/nationStory';
import { abilityBrief } from '../../src/ui/panels/abilityCard';

describe('nation story', () => {
  it('keeps every word of every profile and leads with a whole sentence', () => {
    for (const year of Object.values(profiles as unknown as Record<string, Record<string, string>>)) {
      for (const text of Object.values(year)) {
        const { lead, rest } = splitStory(text);
        expect(`${lead} ${rest}`.replace(/\s+/g, ' ').trim()).toBe(text.replace(/\s+/g, ' ').trim());
        expect(lead).toMatch(/[.!?]["”’]?$/);
        expect(rest.length).toBeGreaterThan(0);
      }
    }
  });
  it('does not stop at an abbreviation', () => {
    const lead = 'The people of this land live under the shadow of Mt. Doom and fear it.';
    expect(splitStory(`${lead} They endure.`)).toEqual({ lead, rest: 'They endure.' });
  });
});

it('every scenario ability has a short label', () => {
  for (const [year, table] of Object.entries(abilities as unknown as Record<string, Record<string, NationAbility[]>>)) {
    for (const list of Object.values(table)) {
      if (!Array.isArray(list)) continue;
      for (const a of list) for (const part of abilityBrief(a, year)) { expect(part).toMatch(/\S/); expect(part).not.toContain(' list)'); }
    }
  }
});
