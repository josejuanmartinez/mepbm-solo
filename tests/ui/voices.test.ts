import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { newGame } from '../../src/engine/data';
import { voiceBank } from '../../src/ui/voices';

describe('selection voices', () => {
  it('uses the right voice for named characters and new recruits', () => {
    const s = newGame('2950', 'n01', 42);
    const voice = (id: string) => voiceBank(s.characters[id]!, s.scenarioId);
    expect(voice('c1204')).toBe('shadow');
    expect(voice('c1201')).toBe('orc');
    expect(voice('c0903')).toBe('starlight');
    expect(voice('c0305')).toBe('lady');
    expect(voice('c0804')).toBe('dwarf');
    expect(voiceBank({...s.characters.c0103!,gender:'f'},s.scenarioId)).toBe('lady');
  });

  it('has four local clips for each voice used in either campaign', () => {
    const voices = new Set<string>();
    for (const id of ['1650','2950'] as const) {
      for (const c of Object.values(newGame(id,'n01',42).characters)) voices.add(voiceBank(c,id));
    }
    expect(voices.size).toBe(8);
    for (const voice of voices) for (let i=0; i<4; i++) {
      expect(existsSync('public/voices/' + voice + '-' + i + '.mp3')).toBe(true);
    }
  });
});
