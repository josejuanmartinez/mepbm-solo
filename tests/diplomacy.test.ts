import { listScenarios, newGame, playableNations } from '../src/engine/data';
import { describe, expect, it } from 'vitest';
import { giftablePcs, previewCourt, sendCourt } from '../src/engine/diplomacy';
import { RULES } from '../src/engine/rules';
import { troopArmyName } from '../src/engine/army';
import { addArmy, addPc, smallWorld } from './helpers/world';

function makeTestState() {
  const s = smallWorld();
  s.playerNationId = 'n01';
  s.nations.n01!.alliance = 'free';
  s.nations.n02!.alliance = 'neutral';
  delete s.nations.n02!.committedAlliance;
  s.nations.n02!.commitment = {};
  addPc(s, '0,0', 'n01', 'city').capital = true;
  addPc(s, '9,9', 'n02', 'city').capital = true;
  addArmy(s, 'a1', 'n01', '0,0', {});
  return s;
}

describe('courting neutrals', () => {
  it('gifts (gold and a non-capital PC) are handed over at once and add commitment pressure', () => {
    const state = makeTestState();
    const neutral = state.nations.n02!;
    const me = state.nations[state.playerNationId]!;
    me.gold = 10000;
    const town = addPc(state, '3,3', 'n01', 'town');
    expect(giftablePcs(state, me.id)).toEqual([town.id]); // never the capital
    const offer = { gold: 4000, resources: {}, pcId: town.id };
    const p = previewCourt(state, me.id, neutral.id, offer, RULES);
    expect(p.blocked).toBe('');
    expect(p.value).toBe(4000 + RULES.letters.court.pcValueBySize.town);
    const before = neutral.gold;
    const l = sendCourt(state, neutral.id, offer, RULES);
    (state.letters ??= []).push(l);
    expect(l.accepted).toBe(true);
    expect(me.gold).toBe(6000);
    expect(neutral.gold).toBe(before + 4000);
    expect(town.nationId).toBe('n02');
    expect(neutral.commitment?.free).toBeGreaterThanOrEqual(p.gain);
    expect(previewCourt(state, me.id, neutral.id, { gold: 4000, resources: {} }, RULES).blocked).toMatch(/one letter/i);
  });

  it('scorns gifts below the minimum offer', () => {
    const state = makeTestState();
    const neutral = state.nations.n02!;
    expect(previewCourt(state, state.playerNationId, neutral.id, { gold: 10, resources: {} }, RULES).blocked).toMatch(/insult/);
  });
});

describe('army names', () => {
  it('names the main troop type and lists the rest', () => {
    const state = makeTestState();
    const a = Object.values(state.armies)[0]!;
    state.nations[a.nationId]!.troopNames = { heavyCav: 'Knights', archers: 'Bowmen' };
    a.troops = { heavyCav: { count: 300, training: 50, weapons: 10, armor: 10 }, archers: { count: 100, training: 50, weapons: 10, armor: 10 }, levies: { count: 50, training: 50, weapons: 10, armor: 10 } } as typeof a.troops;
    expect(troopArmyName(state, a)).toBe('Knights. Bowmen & levies');
  });

  it('never shows a raw data id', () => {
    for (const { id } of listScenarios()) {
      const state = newGame(id, playableNations(id)[0]!.id, 1);
      for (const a of Object.values(state.armies)) expect(a.name).not.toMatch(/^army/);
    }
    // Khand's levies have no name of their own in the 2950 data.
    expect(newGame('2950', 'n22', 1).armies['army222']!.name).toMatch(/ levies$/);
  });
});
