import { describe, expect, it } from 'vitest';
import { diceFor, rankGains, withoutRankUp } from '../../src/ui/logic/rankGains';

describe('skill gains rolled as dice', () => {
  it('reads every wording the engine uses', () => {
    const of = (text: string) => rankGains({ text });
    expect(of('Studied magic and gained 3 mage ranks.')).toEqual([{ rank: 'mage', gain: 3 }]);
    expect(of('A: Influence \u2014 loyalty of Bree 40 -> 45; emissary rank +4 (chance 60%).')).toEqual([{ rank: 'emissary', gain: 4 }]);
    expect(of('A: Guard Location \u2014 stands guard at 1010 (agent rank +2).')).toEqual([{ rank: 'agent', gain: 2 }]);
    expect(of('Ann thwarted Bob of X trying to steal at 1010; the agent escaped. Ann gains 5 agent rank.')).toEqual([{ rank: 'agent', gain: 5 }]);
    expect(of('A: Scout \u2014 nothing found. Rank up: agent 30 -> 33, mage 12 -> 15.')).toEqual([
      { rank: 'agent', gain: 3, from: 30, to: 33 }, { rank: 'mage', gain: 3, from: 12, to: 15 }]);
    expect(of('Elfhild gains experience: mage 41 -> 44.')).toEqual([{ rank: 'mage', gain: 3, from: 41, to: 44 }]);
    expect(of('A: Army Manoeuvres \u2014 Rohan horsemen on manoeuvres: heavyCav +4, archers +2 training; Elfhelm +3 command, Eomer +7 command.')).toEqual([
      { rank: 'command', gain: 3, who: 'Elfhelm' }, { rank: 'command', gain: 7, who: 'Eomer' }]);
    expect(of('A: Siege \u2014 Host besieges Bree (chance 60%; command Elfhelm +3, Eomer +2).')).toEqual([
      { rank: 'command', gain: 3, who: 'Elfhelm' }, { rank: 'command', gain: 2, who: 'Eomer' }]);
    // The order's own gain and the turn's experience are one roll.
    expect(of('Maben: Prentice Magery \u2014 Studied magic and gained 5 mage ranks. Rank up: mage 55 -> 58.')).toEqual([{ rank: 'mage', gain: 8, from: 50, to: 58 }]);
    expect(of('100 archers recruited at Bree.')).toEqual([]);
  });

  it('drops the replaced words and adds the dice up', () => {
    expect(withoutRankUp('nothing found. Rank up: agent 30 \u2192 33, mage 12 \u2192 15.')).toBe('nothing found.');
    expect(withoutRankUp('+4 Mage ranks')).toBe('');
    expect(withoutRankUp('loyalty of Bree 40 -> 45; emissary rank +4 (chance 60%).')).toBe('loyalty of Bree 40 -> 45 (chance 60%).');
    expect(withoutRankUp('stands guard at 1010 (agent rank +2).')).toBe('stands guard at 1010.');
    expect(withoutRankUp('Bree comes over to us. Emissary rank +4.')).toBe('Bree comes over to us.');
    expect(withoutRankUp('Host on manoeuvres: archers +2 training; Elfhelm +3 command, Eomer +7 command.')).toBe('Host on manoeuvres: archers +2 training.');
    for (let n = 1; n <= 12; n++) {
      const d = diceFor(n);
      expect(d.reduce((a, b) => a + b, 0)).toBe(n);
      expect(d.every((x) => x >= 1 && x <= 6)).toBe(true);
    }
  });
});
