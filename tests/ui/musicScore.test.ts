import { describe, expect, it } from 'vitest';
import { composePhrase, degreeToMidi, midiToFreq, MOODS, PHRASE_BEATS, type MusicMood } from '../../src/ui/logic/musicScore';

describe('procedural music score', () => {
  it('maps scale degrees across octaves', () => {
    const m = MOODS.title;
    expect(degreeToMidi(m, 0)).toBe(m.root);
    expect(degreeToMidi(m, 7)).toBe(m.root + 12);
    expect(degreeToMidi(m, -1)).toBe(m.root - 12 + m.mode[6]!);
    expect(midiToFreq(69)).toBeCloseTo(440);
  });

  it('is deterministic per seed and phrase, and varies between phrases', () => {
    const a = composePhrase(MOODS.game, 3, 42);
    expect(composePhrase(MOODS.game, 3, 42)).toEqual(a);
    expect(composePhrase(MOODS.game, 4, 42)).not.toEqual(a);
  });

  it('keeps every note in the phrase, in the mode, and ends the lead on the tonic', () => {
    for (const mood of Object.keys(MOODS) as MusicMood[]) {
      const def = MOODS[mood];
      for (let p = 0; p < 6; p++) {
        const ev = composePhrase(def, p, 1234 + p);
        expect(ev.length, mood).toBeGreaterThan(20);
        for (const e of ev) {
          expect(e.t).toBeGreaterThanOrEqual(0);
          expect(e.t).toBeLessThan(PHRASE_BEATS);
          expect(e.vel).toBeGreaterThan(0);
          expect(e.vel).toBeLessThanOrEqual(1);
          if (e.voice === 'drum') continue;
          const pc = (((e.midi - def.root) % 12) + 12) % 12;
          expect(def.mode, `${mood} ${e.voice} ${e.midi}`).toContain(pc);
        }
        const lead = ev.filter((e) => e.voice === 'lead');
        const last = lead[lead.length - 1]!;
        expect((((last.midi - def.root) % 12) + 12) % 12).toBe(0);
        expect(ev.some((e) => e.voice === 'drum')).toBe(def.drum);
      }
    }
  });
});
