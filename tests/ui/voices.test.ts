import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { newGame } from '../../src/engine/data';
import { VOICE_LINES, VOICE_QUOTES, quoteSlug, voiceBank } from '../../src/ui/voices';

describe('selection voices', () => {
  it('uses the right voice for named characters and new recruits', () => {
    const s = newGame('2950', 'n01', 42);
    const voice = (id: string) => voiceBank(s.characters[id]!, s.scenarioId);
    expect(voice('c1204')).toBe('nazgul');     // Khamul
    expect(voice('c1105')).toBe('orc');      // Bolg
    expect(voice('c0903')).toBe('elfmaid');    // Galadriel
    expect(voice('c0305')).toBe('lady');       // Eowyn
    expect(voice('c0804')).toBe('dwarf');      // Gimli
    expect(voice('c1003')).toBe('elflord');    // Elrond
    expect(voice('c2407')).toBe('saruman');
    expect(voiceBank({...s.characters.c0101!, name: 'Nobody', gender: 'f'}, s.scenarioId)).toBe('lady');
  });

  it('has a local clip for every short line of every voice used in either campaign', () => {
    const voices = new Set<string>();
    for (const id of ['1650','2950'] as const) {
      for (const c of Object.values(newGame(id,'n01',42).characters)) voices.add(voiceBank(c,id));
    }
    for (const voice of voices) {
      const lines = VOICE_LINES[voice as keyof typeof VOICE_LINES];
      expect(lines.length).toBeGreaterThan(0);
      lines.forEach((_, i) => expect(existsSync(`public/voices/${voice}-${i}.mp3`)).toBe(true));
    }
  });

  it('gives every named character a short quote with a clip, and every quote names a real character', () => {
    const names = new Set<string>();
    for (const id of ['1650','2950'] as const) {
      for (const c of Object.values(newGame(id,'n01',42).characters)) names.add(c.name);
    }
    for (const name of names) expect(VOICE_QUOTES[name], name).toBeDefined();
    for (const [name, q] of Object.entries(VOICE_QUOTES)) {
      expect(names.has(name), name).toBe(true);
      expect(q.voice in VOICE_LINES, name).toBe(true);
      expect(q.text.split(/\s+/).length, name).toBeLessThanOrEqual(7);
      expect(q.text, name).not.toMatch(/;/);
      expect(existsSync(`public/voices/q/${quoteSlug(name)}.mp3`), name).toBe(true);
    }
  });
});
