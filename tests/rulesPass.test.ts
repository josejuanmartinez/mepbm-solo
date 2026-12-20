import { describe, expect, it } from 'vitest';
import { prospectiveArmy } from '../src/engine/army';
import { pickStartingSpells, spellPrerequisite } from '../src/engine/effects';
import { assignIndividualConditions, creditKill, ivcPoints, ivcStatus, rollIndividualConditions } from '../src/engine/ivc';
import { createRegistry } from '../src/engine/orders';
import { recruitableAt } from '../src/engine/orders/command';
import { createRng } from '../src/engine/rng';
import { RULES } from '../src/engine/rules';
import { mapRangeHexes, visibleHexes } from '../src/engine/state';
import { ensurePcStores, storeOf, takeStores } from '../src/engine/stores';
import type { GameState, Spell } from '../src/engine/types';
import { declareGameOver } from '../src/engine/victory';
import { isLocalTarget, sortCharacterOrders } from '../src/ui/logic/orders';
import { addArmy, addCharacter, addPc, smallWorld, stack } from './helpers/world';

const reg = createRegistry();

describe('recruitment points', () => {
  it('caps recruits by PC size and troop cost (a camp can raise troops)', () => {
    const s = smallWorld();
    const camp = addPc(s, '0,0', 'n01', 'camp');
    const p = RULES.troops.recruitPointsBySize.camp;
    expect(recruitableAt(RULES, camp, 'heavyInf')).toBe(Math.floor(p / RULES.troops.recruitPoints.heavyInf));
    expect(recruitableAt(RULES, camp, 'levies')).toBeGreaterThan(0);
    expect(recruitableAt(RULES, camp, 'levies', p)).toBe(0);
  });
});

describe('order numbers', () => {
  it('sorts a character’s orders by order number, keeping others in place', () => {
    const pending = [
      { characterId: 'a', code: 'move_character', params: {} },
      { characterId: 'b', code: 'scout_area', params: {} },
      { characterId: 'a', code: 'set_tax', params: {} },
    ];
    const sorted = sortCharacterOrders(pending, 'a', reg);
    expect(sorted.filter((o) => o.characterId === 'a').map((o) => o.code)).toEqual(['set_tax', 'move_character']);
    expect(sorted[0]!.characterId).toBe('b');
  });

  it('treats PC and same-hex person targets as local, spells as distant', () => {
    expect(isLocalTarget('steal_gold', { type: 'pcId' })).toBe(true);
    expect(isLocalTarget('cast_spell', { type: 'pcId' })).toBe(false);
    expect(isLocalTarget('transfer_command', { type: 'characterId' })).toBe(true);
    expect(isLocalTarget('scout_character', { type: 'characterId' })).toBe(false);
  });
});

describe('starting spells', () => {
  const spell = (id: string, category: Spell['category'], difficulty: Spell['difficulty'], list = 'L1'): Spell =>
    ({ id, name: id, description: '', requiredRank: { kind: 'mage', min: 0 }, learnable: true, category, difficulty, list, effects: [] }) as unknown as Spell;

  it('gives one easy spell per rank step, each from a different category', () => {
    const spells = { a: spell('a', 'lore', 'easy'), b: spell('b', 'lore', 'easy'), c: spell('c', 'healing', 'easy'), d: spell('d', 'combat', 'average') };
    const picked = pickStartingSpells(spells, 25, createRng(7), RULES);
    expect(picked).toHaveLength(2);
    expect(new Set(picked.map((id) => spells[id as 'a']!.category)).size).toBe(2);
    expect(picked).not.toContain('d');
  });

  it('requires a lower spell of the same list before an average one', () => {
    const s = smallWorld();
    s.spells = { e: spell('e', 'lore', 'easy'), m: spell('m', 'lore', 'average') };
    expect(spellPrerequisite(s, [], s.spells.m!)).toMatch(/learn one of these first/);
    expect(spellPrerequisite(s, ['e'], s.spells.m!)).toBeNull();
  });
});

describe('turn-map visibility', () => {
  it('includes the nation’s map range (last column only on odd rows)', () => {
    const s = smallWorld();
    const hexes = mapRangeHexes(s, { x1: 1, y1: 1, x2: 2, y2: 2 });
    expect(hexes).toContain('1,0'); // XX 02, YY 01 (odd)
    expect(hexes).not.toContain('1,1'); // XX 02, YY 02 (even)
    s.nations.n01!.mapRange = { x1: 5, y1: 5, x2: 6, y2: 6 };
    expect(visibleHexes(s, 'n01')['4,4']).toBe(true);
  });
});

describe('PC stores', () => {
  it('splits nation stores over PCs and spends locally first', () => {
    const s = smallWorld();
    const a = addPc(s, '0,0', 'n01', 'city');
    a.capital = true;
    const b = addPc(s, '5,5', 'n01', 'village');
    delete a.stores;
    delete b.stores;
    ensurePcStores(s, RULES);
    expect(storeOf(a, 'food') + storeOf(b, 'food')).toBe(5000);
    const before = storeOf(b, 'food');
    takeStores(s, 'n01', '5,5', { food: 1 }, RULES);
    expect(storeOf(b, 'food')).toBe(before - 1);
  });
});

describe('commanders and moves', () => {
  it('a character receiving command this turn plans with the army', () => {
    const s = smallWorld();
    const army = addArmy(s, 'A', 'n01', '0,0', { heavyInf: stack(100) });
    const heir = addCharacter(s, 'h', 'n01', '0,0');
    s.pendingOrders = [{ characterId: army.commanderId, code: 'transfer_command', params: { characterId: 'h' } }];
    expect(prospectiveArmy(s, heir)?.id).toBe('A');
    expect(prospectiveArmy(s, s.characters[army.commanderId]!)).toBeUndefined();
  });
});

describe('individual victory conditions', () => {
  function world(): GameState {
    const s = smallWorld(9);
    addPc(s, '0,0', 'n01', 'city').capital = true;
    addPc(s, '5,5', 'n11', 'town').capital = true;
    addPc(s, '6,6', 'n11', 'major_town');
    addCharacter(s, 'p1', 'n01', '0,0');
    addCharacter(s, 'e1', 'n11', '5,5', 80);
    for (const n of Object.values(s.nations)) delete n.ivcs;
    return s;
  }

  it('rolls five alignment-weighted conditions with enemy targets', () => {
    const s = world();
    assignIndividualConditions(s, createRng(3), RULES);
    const ivcs = s.nations.n01!.ivcs!;
    expect(ivcs).toHaveLength(RULES.victory.individual.count);
    for (const c of ivcs) {
      if (c.kind === 'hold_pc') expect(['5,5', '6,6']).toContain(c.target);
      if (c.kind === 'character_dead') expect(c.target).toBe('e1');
    }
    // deterministic
    const again = world();
    assignIndividualConditions(again, createRng(3), RULES);
    expect(again.nations.n01!.ivcs).toEqual(ivcs);
  });

  it('dark nations favour killing characters', () => {
    const s = world();
    let dark = 0;
    let free = 0;
    for (let seed = 1; seed <= 40; seed++) {
      dark += rollIndividualConditions(s, 'n11', createRng(seed), RULES).filter((c) => c.kind === 'kill_characters').length;
      free += rollIndividualConditions(s, 'n01', createRng(seed), RULES).filter((c) => c.kind === 'kill_characters').length;
    }
    expect(dark).toBeGreaterThan(free);
  });

  it('tracks progress and scores met conditions only at game end', () => {
    const s = world();
    s.nations.n01!.ivcs = [
      { kind: 'hold_pc', target: '5,5', targetName: 'X' },
      { kind: 'kill_characters', count: 1 },
      { kind: 'character_dead', target: 'e1', targetName: 'E' },
    ];
    expect(ivcStatus(s, 'n01', s.nations.n01!.ivcs[0]!).met).toBe(false);
    s.pcs['pc-5,5']!.nationId = 'n01';
    creditKill(s, 'n01', s.characters.e1!);
    s.characters.e1!.status = 'dead';
    const pts = RULES.victory.individual.points;
    expect(ivcPoints(s, 'n01', RULES)).toBe(3 * pts);
    const vp = s.nations.n01!.victoryPoints;
    declareGameOver(s, { turn: s.turn, winner: 'draw', reason: 'test' }, RULES);
    expect(s.nations.n01!.victoryPoints).toBe(vp + 3 * pts);
    expect(s.nations.n01!.vp?.total.ivc).toBe(3 * pts);
  });
});

import { buildDemands, demandablePc, makeOffer, settleOffer, trackThreats } from '../src/engine/allegiance';
import { abilityAgentRank, marketFactor, nameRankMax } from '../src/engine/abilities';
import { assignLeaders, nationLeader } from '../src/engine/leaders';
import type { TurnContext } from '../src/engine/orders/registry';

function offerWorld(): GameState {
  const s = smallWorld(11);
  addPc(s, '0,0', 'n01', 'city').capital = true;
  addPc(s, '2,2', 'n01', 'major_town');
  addPc(s, '3,3', 'n01', 'city');
  addPc(s, '8,8', 'n21', 'town').capital = true;
  addCharacter(s, 'neu', 'n21', '8,8');
  s.nations.n21!.alliance = 'neutral';
  delete s.nations.n21!.committedAlliance;
  return s;
}

function fakeCtx(s: GameState): TurnContext {
  const reports: unknown[] = [];
  return { state: s, rules: RULES, turn: s.turn, rng: createRng(1), scratch: {}, report: (_n: string, e: unknown) => reports.push(e) } as unknown as TurnContext;
}

describe('neutral allegiance offers', () => {
  it('only asks for quiet, non-capital major towns or cities whose owner holds another', () => {
    const s = offerWorld();
    expect(demandablePc(s, s.pcs['pc-0,0']!, 'free', RULES)).toBe(false); // capital
    expect(demandablePc(s, s.pcs['pc-2,2']!, 'free', RULES)).toBe(true);
    addArmy(s, 'D', 'n11', '2,3', { heavyInf: stack(100) });
    trackThreats(s, s.turn, RULES);
    expect(demandablePc(s, s.pcs['pc-2,2']!, 'free', RULES)).toBe(false); // threatened
    expect(buildDemands(s, 'dark', createRng(2), RULES)).toBeUndefined(); // dark side holds nothing to give
  });

  it('commits the neutral when every giver approves, and hands over the PC', () => {
    const s = offerWorld();
    s.playerNationId = 'n01';
    const offer = makeOffer(s, 'n21', 'free', [{ kind: 'pc', pcId: 'pc-2,2', from: 'n01' }], s.turn, s.turn, createRng(3), RULES);
    expect(offer.approvals.n01).toBeNull();
    offer.approvals.n01 = true;
    settleOffer(fakeCtx(s), offer);
    expect(offer.status).toBe('accepted');
    expect(s.nations.n21!.committedAlliance).toBe('free');
    expect(s.pcs['pc-2,2']!.nationId).toBe('n21');
  });

  it('an unanswered offer is refused', () => {
    const s = offerWorld();
    s.playerNationId = 'n01';
    const offer = makeOffer(s, 'n21', 'free', [{ kind: 'pc', pcId: 'pc-2,2', from: 'n01' }], s.turn, s.turn, createRng(3), RULES);
    settleOffer(fakeCtx(s), offer);
    expect(offer.status).toBe('rejected');
    expect(s.nations.n21!.committedAlliance).toBeUndefined();
  });
});

describe('nation abilities and leaders', () => {
  it('applies scouting, naming and market abilities', () => {
    const s = smallWorld();
    s.nations.n01!.abilities = [{ kind: 'scoutDouble' }, { kind: 'nameRank', rank: 'agent', max: 40 }, { kind: 'marketTrade', percent: 20 }];
    expect(abilityAgentRank(s, 'n01', 'scout_area', 20, RULES)).toBe(40);
    expect(abilityAgentRank(s, 'n01', 'steal_gold', 20, RULES)).toBe(20);
    expect(nameRankMax(s, 'n01', 'agent', 30)).toBe(40);
    expect(nameRankMax(s, 'n01', 'mage', 30)).toBe(30);
    expect(marketFactor(s, 'n01', 'buy')).toBeCloseTo(0.8);
  });

  it('picks the strongest character as leader and replaces a dead one', () => {
    const s = smallWorld();
    addCharacter(s, 'weak', 'n01', '0,0', 10);
    addCharacter(s, 'strong', 'n01', '0,0', 90);
    for (const n of Object.values(s.nations)) delete n.leaderId;
    assignLeaders(s);
    expect(s.nations.n01!.leaderId).toBe('strong');
    s.characters.strong!.status = 'dead';
    expect(nationLeader(s, 'n01')?.id).toBe('weak');
  });
});

import { placeText } from '../src/ui/logic/allyPlans';

describe('ally hint destinations', () => {
  it('names the PC, its owner and the hex, or the enemy army there', () => {
    const s = smallWorld(5);
    const pc = addPc(s, '2,2', 'n01', 'town');
    expect(placeText(s, '2,2', 'n02')).toBe(`your town ${pc.name} (0303)`);
    addArmy(s, 'foe', 'n10', '4,4', { heavyInf: 100 } as never);
    s.nations.n10!.alliance = 'dark';
    s.nations.n02!.alliance = 'free';
    expect(placeText(s, '4,4', 'n02')).toMatch(/^the enemy army .+ of .+ \(0505\)$/);
    expect(placeText(s, '6,6', 'n02')).toMatch(/ at 0707$/);
  });
});

import { familyOutcomes, orderOutcomes } from '../src/ui/logic/outcomes';
import { taxLoyaltyDelta } from '../src/engine/economy';

describe('order outcome hints', () => {
  it('shows the experience range and loyalty change', () => {
    const s = smallWorld(5);
    const c = addCharacter(s, 'em', 'n01', '1,1');
    c.ranks.emissary = 50;
    const info = reg.info('influence_pc', RULES)!;
    const outs = orderOutcomes(s, c, info, RULES, reg);
    // influence teaches 1-10 emissary ranks on success (rules.emissary.influence.otherXp)
    expect(outs[0]).toMatchObject({ icon: 'emissary' });
    expect(outs[0]!.text).toMatch(/^\+\d+–\+\d+$/);
    expect(outs[1]!.icon).toBe('loyalty');
    c.ranks.emissary = RULES.characters.maxRank;
    expect(orderOutcomes(s, c, info, RULES, reg).some((o) => o.icon === 'emissary')).toBe(false);
  });

  it('grouped orders show one pill per kind, gains and losses together', () => {
    const s = smallWorld(5);
    const c = addCharacter(s, 'cm', 'n01', '1,1');
    const fam = (...codes: string[]) => familyOutcomes(s, c, codes.map((k) => reg.info(k, RULES)!), RULES, reg);
    const one = (outs: ReturnType<typeof fam>, icon: string) => {
      const list = outs.filter((o) => o.icon === icon);
      expect(list).toHaveLength(1);
      return list[0]!;
    };
    const lo = taxLoyaltyDelta(RULES.economy.maxTaxRate, RULES);
    const hi = taxLoyaltyDelta(RULES.economy.minTaxRate, RULES);
    expect(one(fam('set_tax'), 'loyalty')).toMatchObject({ text: `\u2212${-lo} to +${hi}`, tone: 'mixed' });
    expect(one(fam('upgrade_relations', 'downgrade_relations'), 'flag')).toMatchObject({ text: '\u00b11', tone: 'mixed' });
    expect(one(fam('market_buy', 'market_sell', 'nation_sell'), 'gold').text).toBe('\u00b1');
    expect(one(fam('market_buy', 'market_sell'), 'chest').text).toBe('\u00b1goods');
    expect(one(fam('recruit', 'disband_troops', 'transfer_troops'), 'army').text).toBe('\u00b1troops');
    expect(one(fam('upgrade_relations'), 'flag').tone).toBe('gain');
  });
});

import { assignKnownSites } from '../src/engine/intel';

describe('dark servants map knowledge', () => {
  it('know the hexes of foreign capitals and major towns, hidden ones too', () => {
    const s = smallWorld(5);
    for (const n of Object.values(s.nations)) n.alliance = 'free';
    s.nations.n10!.alliance = 'dark';
    const cap = addPc(s, '2,2', 'n01', 'town');
    cap.capital = true;
    cap.hidden = true;
    addPc(s, '4,4', 'n02', 'major_town');
    addPc(s, '6,6', 'n02', 'village');
    addPc(s, '7,7', 'n10', 'major_town');
    assignKnownSites(s, RULES);
    expect(s.nations.n10!.knownSites).toEqual(['2,2', '4,4']);
    expect(s.nations.n01!.knownSites).toBeUndefined();
  });
});

import { knownArmySize, recordSightings } from '../src/engine/intel';
import { refreshArmyNames } from '../src/engine/army';

describe('army fog and names', () => {
  it('hides the size of another alignment\'s army until learned', () => {
    const s = smallWorld(5);
    for (const n of Object.values(s.nations)) n.alliance = 'free';
    s.nations.n10!.alliance = 'dark';
    addCharacter(s, 'eye', 'n01', '3,3');
    const foe = addArmy(s, 'foe', 'n10', '3,4', { heavyInf: { count: 450, training: 10, weapons: 10, armor: 10 } } as never);
    recordSightings(s, 'n01', RULES);
    expect(s.intel.n01!['3,4']!.armies![0]!.approxTroops).toBeUndefined();
    expect(knownArmySize(s, 'n01', foe, RULES)).toBeNull();
    const ally = addArmy(s, 'ally', 'n02', '3,4', { heavyInf: { count: 300, training: 10, weapons: 10, armor: 10 } } as never);
    expect(knownArmySize(s, 'n01', ally, RULES)?.troops).toBeGreaterThan(0);
  });
  it('names armies after their largest troop type', () => {
    const s = smallWorld(5);
    s.nations.n01!.troopNames = { heavyInf: 'Iron footmen', archers: 'Hill bowmen' };
    const a = addArmy(s, 'x', 'n01', '2,2', { heavyInf: { count: 100, training: 0, weapons: 0, armor: 0 }, archers: { count: 300, training: 0, weapons: 0, armor: 0 } } as never);
    refreshArmyNames(s);
    expect(a.name).toBe('Hill bowmen, plus Iron footmen');
  });
});

import { bestRecruit, maxRecruit } from '../src/engine/orders/command';

describe('recruit defaults', () => {
  it('caps by PC points and local resources: recruiting costs no gold (rulebook 400-420)', () => {
    const s = smallWorld();
    const town = addPc(s, '0,0', 'n01', 'town');
    town.stores = { food: 0, timber: 0, ore: 0, mounts: 0, leather: 0, rare: 0 };
    s.nations.n01!.gold = 0;
    expect(maxRecruit(s, 'n01', town, 'heavyInf', RULES)).toBe(recruitableAt(RULES, town, 'heavyInf'));
    expect(maxRecruit(s, 'n01', town, 'heavyCav', RULES)).toBe(0);
    town.stores.mounts = 10;
    town.stores.leather = 15;
    expect(maxRecruit(s, 'n01', town, 'heavyCav', RULES)).toBe(7); // 2 leather each
    expect(bestRecruit(s, 'n01', town, RULES)).toBeTruthy();
  });
});

import { economyModule, pcUnderSiege } from '../src/engine/economy';


describe('caravan sales and shared sight', () => {
  it('Nation Sell to Caravans sells a share from every PC not under siege', () => {
    const s = smallWorld(4);
    const cap = addPc(s, '0,0', 'n01', 'city');
    cap.capital = true;
    const town = addPc(s, '4,4', 'n01', 'town');
    const besieged = addPc(s, '8,8', 'n01', 'town');
    for (const p of [cap, town, besieged]) p.stores = { food: 0, timber: 100, ore: 0, mounts: 0, leather: 0, rare: 0 };
    s.nations.n01!.relations.n10 = -2;
    s.nations.n10!.relations.n01 = -2;
    addArmy(s, 'siege', 'n10', '8,8', { heavyInf: stack(200) });
    expect(pcUnderSiege(s, besieged, RULES)).toBe(true);
    const c = addCharacter(s, 'seller', 'n01', '0,0');
    const sell = economyModule.orders!.find((o) => o.code === 'nation_sell')!;
    const ctx = { ...fakeCtx(s), nationId: 'n01', character: c, costGold: 0 } as never;
    const gold = s.nations.n01!.gold;
    const r = sell.execute(ctx, { characterId: c.id, code: 'nation_sell', params: { resource: 'timber', percent: 50 } });
    expect(r.success).toBe(true);
    expect([cap.stores!.timber, town.stores!.timber, besieged.stores!.timber]).toEqual([50, 50, 100]);
    expect(s.nations.n01!.gold).toBeGreaterThan(gold);
  });
  it('committed allies share sight', () => {
    const s = smallWorld(4);
    for (const n of Object.values(s.nations)) { n.alliance = 'free'; n.committedAlliance = 'free'; }
    addCharacter(s, 'far', 'n02', '9,9');
    expect(visibleHexes(s, 'n01', RULES)['9,9']).toBe(true);
    expect(visibleHexes(s, 'n01', RULES, 'nation')['9,9']).toBeUndefined();
  });
});

import { listScenarios as allScenarios, scenarioLeader } from '../src/engine/data';

describe('new-game leader', () => {
  it('every playable nation of the shipped scenarios has a leader from the scenario data', () => {
    for (const sc of allScenarios()) for (const n of sc.nations.filter((x) => x.playable)) {
      const lead = scenarioLeader(sc.id, n.id);
      if (lead) expect(lead.nationId).toBe(n.id);
    }
    const sc = allScenarios()[0]!;
    expect(scenarioLeader(sc.id, sc.nations[0]!.id)?.name).toBeTruthy();
  });
});
