import { describe, expect, it } from 'vitest';
import { addArmy, addCharacter, addPc, setRelation, smallWorld, stack } from './helpers/world';
import { allyCalls, answerLetter } from '../src/engine/ai/requests';
import { warEffort } from '../src/engine/ai/support';
import { generateNationOrders } from '../src/engine/ai';
import { previewCourt } from '../src/engine/diplomacy';
import { goldRouteBlock } from '../src/engine/economy';
import { getDefaultRegistry, validateOrder } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { endTurn } from '../src/engine/turn';
import type { GameState, Order, RulesConfig } from '../src/engine/types';
import { encounterReplyText } from '../src/engine/encounters';
import { describeParams, paramCandidates } from '../src/ui/logic/orders';
import { artifactMarks, artifactWhereabouts } from '../src/ui/logic/startingLore';
import { callStatus, trackCalls, type CallLog, type LetterHost } from '../src/ui/panels/letters';

const registry = getDefaultRegistry(), opts = { rules: RULES, registry };
/** n01 and n02 on one side, n11 on the other, each with a capital and someone in it. */
function world(): GameState {
  const s = smallWorld();
  for (const [n, hex] of [['n01', '2,2'], ['n02', '7,7'], ['n11', '9,0']] as const) {
    addPc(s, hex, n).capital = true;
    addCharacter(s, 'at-' + n, n, hex);
    s.nations[n]!.gold = 20000;
  }
  s.nations.n01!.alliance = s.nations.n02!.alliance = 'free';
  s.nations.n11!.alliance = 'dark';
  setRelation(s, 'n01', 'n02', 2);
  for (const n of ['n01', 'n02']) setRelation(s, n, 'n11', -2);
  return s;
}
const capital = (s: GameState, n: string) => Object.values(s.pcs).find((p) => p.nationId === n && p.capital)!;
const send = (s: GameState, to: string, resource = 'gold', amount = 2000): Order =>
  ({ characterId: 'at-n01', code: 'caravan_transport', params: { fromPcId: capital(s, 'n01').id, pcId: capital(s, to).id, resource, amount } });
const errs = (s: GameState, o: Order) => validateOrder(s, 'n01', o, opts).join(' ');

describe('an assault won by an army that then breaks up', () => {
  it('still takes the settlement', () => {
    let seen = 0;
    for (let men = 100; men <= 400; men += 10) {
      const s = smallWorld(4);
      addPc(s, '0,0', 'n01').capital = true; addPc(s, '9,9', 'n11').capital = true;
      const pc = addPc(s, '2,2', 'n11', 'village', 'none');
      setRelation(s, 'n01', 'n11', -2);
      const army = addArmy(s, 'x', 'n01', '2,2', { heavyInf: stack(men) });
      army.dragon = { name: 'Scatha', throughTurn: s.turn + 3 };
      s.pendingOrders = [{ characterId: army.commanderId, code: 'attack_pc', params: {} }];
      const r = endTurn(s), view = r.reports.n01!.entries.find((e) => e.combat?.pc)?.combat;
      if (!view?.pc?.success || r.state.armies.x) continue;
      seen++;
      expect(view.pc.falls).toBe(true);
      expect(r.state.pcs[pc.id]!.nationId).toBe('n01');
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('gold and caravans', () => {
  it('gold goes from capital to capital, and not at all when either is besieged', () => {
    const s = world();
    expect(errs(s, send(s, 'n02'))).toBe('');
    for (const [seat, id] of [['7,7', 'n02'], ['2,2', 'n01']] as const) {
      const siege = structuredClone(s);
      addArmy(siege, 'foe', 'n11', seat, { heavyInf: stack(300) });
      expect(errs(siege, send(siege, 'n02')), id).toMatch(/under siege/);
      expect(goldRouteBlock(siege, 'n02', 'n01', RULES)).toMatch(/under siege/);
      expect(answerLetter(siege, [], { to: 'n02', kind: 'send_gold', hex: '2,2', amount: 1000 }, RULES)).toMatchObject({ accepted: false, reply: expect.stringMatching(/under siege/) });
    }
  });

  it('nothing is traded with an enemy, and enemies are not offered', () => {
    const s = world();
    capital(s, 'n01').stores = { timber: 900 };
    for (const k of ['gold', 'timber']) expect(errs(s, send(s, 'n11', k, 500))).toMatch(/enemy/);
    const visible = Object.fromEntries(Object.keys(s.hexes).map((h) => [h, true as const]));
    const list = paramCandidates({ state: s, nationId: 'n01', character: s.characters['at-n01']!, visible, orderCode: 'caravan_transport' } as never, { name: 'pcId', type: 'pcId' })!;
    expect(list.map((c) => c.value)).toContain(capital(s, 'n02').id);
    expect(list.map((c) => c.value)).not.toContain(capital(s, 'n11').id);
  });

  it('a siege also stops court gifts of gold', () => {
    const s = world();
    s.nations.n02!.alliance = 'neutral';
    expect(previewCourt(s, 'n01', 'n02', { gold: 5000, resources: {} }, RULES).blocked).toBe('');
    addArmy(s, 'foe', 'n11', '2,2', { heavyInf: stack(300) });
    expect(previewCourt(s, 'n01', 'n02', { gold: 5000, resources: {} }, RULES).blocked).toMatch(/under siege/);
  });
});

describe('the rich back those who fight', () => {
  const war = () => {
    const s = world();
    addArmy(s, 'host', 'n02', '8,1', { heavyInf: stack(900) }); // beside the enemy capital
    s.nations.n02!.gold = 30000; // far from ruin, yet poorer than n01
    s.nations.n01!.gold = 60000;
    return s;
  };
  it('measures troops before the enemy', () => {
    const s = war();
    expect(warEffort(s, 'n02', RULES)).toBe(900);
    s.armies.host!.hex = '0,9';
    expect(warEffort(s, 'n02', RULES)).toBe(0);
  });
  it('a rich bot sends gold to the poorer ally at war, and not to one at peace', () => {
    const gift = (s: GameState) => generateNationOrders(s, 'n01', { rules: RULES, registry }).find((o) => o.code === 'caravan_transport' && o.params.resource === 'gold');
    const s = war();
    s.playerNationId = 'n02';
    const o = gift(s)!;
    expect(o.params.pcId).toBe(capital(s, 'n02').id);
    expect(errs(s, o)).toBe('');
    s.armies.host!.hex = '0,9';
    expect(gift(s)).toBeUndefined();
  });
  it('a fighting ally asks a rich player; the request stays when put aside', () => {
    const s = war(), rules = structuredClone(RULES) as RulesConfig;
    s.playerNationId = 'n01';
    rules.letters.aid.chance = 100;
    const call = allyCalls(s, {}, ['n02'], rules).find((c) => c.kind === 'aid')!;
    expect(call.text).toMatch(/before the enemy/);
    expect(errs(s, call.orders[0]!)).toBe('');
    const host = { state: s, rules, allies: () => ['n02'], allyOrders: () => ({}) } as unknown as LetterHost, log: CallLog = new Map();
    trackCalls(host, log);
    const entry = [...log.values()].find((e) => e.call.kind === 'aid')!;
    entry.declined = true;
    trackCalls(host, log);
    expect(log.size).toBe(1);
    expect(callStatus(s, entry)).toBe('declined');
    s.pendingOrders = entry.call.orders;
    trackCalls(host, log); // no new plea while a caravan is ordered, yet the old one is kept
    expect(callStatus(s, entry)).toBe('answered');
  });
});

describe('where artifacts are', () => {
  it('a located artifact is marked for one turn and its hex remembered', () => {
    const s = world();
    s.artifacts.r = { id: 'r', name: 'Red Ring', alignment: 'neutral', effects: [], location: { kind: 'hex', hex: '4,4' }, hidden: true };
    s.nations.n01!.artifactLeads = { r: { hex: '4,4', turn: s.turn - 1, exact: false } };
    expect(artifactMarks(s, 'n01')).toEqual({ '4,4': [{ artifactId: 'r', name: 'Red Ring', exact: false }] });
    expect(artifactWhereabouts(s, 'r', 'n01')).toMatch(/within 1 hex of \d{4} on turn/);
    s.turn++;
    expect(artifactMarks(s, 'n01')).toEqual({});
    expect(artifactWhereabouts(s, 'r', 'n01')).toMatch(/within 1 hex/);
  });
  it('the list groups by power and never gives away a hidden one', () => {
    const s = world(), me = s.characters['at-n01']!;
    const add = (id: string, name: string, rank: 'agent' | 'mage', hidden = false) => { s.artifacts[id] = { id, name, alignment: 'neutral', effects: [{ type: 'rankBonus', rank, amount: 10 }], location: { kind: 'hex', hex: '2,2' }, ...(hidden ? { hidden } : {}) }; };
    s.artifacts = {};
    add('a', 'Zed', 'agent'); add('b', 'Alf', 'mage', true); add('c', 'Bow', 'agent');
    const list = paramCandidates({ state: s, nationId: 'n01', character: me, visible: {}, orderCode: 'find_artifact' } as never, { name: 'artifactId', type: 'artifactId' })!;
    expect(list.map((c) => [c.heading, c.label])).toEqual([['Agent', 'Bow (lying here)'], ['Agent', 'Zed (lying here)'], ['Mage', 'Alf']]);
  });
});

describe('a dragon offer', () => {
  it('is spelled out in the order, needs the gold, and the report says it was paid', () => {
    const s = world(), army = addArmy(s, 'x', 'n01', '3,3', { heavyInf: stack(500) });
    s.encounters = { n01: { hex: '2,2', characterId: 'at-n01', stage: 'dragon', index: 0 } };
    const o: Order = { characterId: 'at-n01', code: 'respond_encounter', params: { response: 'offer', armyId: 'x' } };
    const text = encounterReplyText(s, s.encounters.n01, o.params, RULES);
    expect(text).toMatch(new RegExp(`^Offer ${RULES.encounters.dragonOfferGold} gold to .+, to fly with the army of ${s.characters[army.commanderId]!.name}$`));
    expect(describeParams(s, registry.info('respond_encounter', RULES), o.params)).toBe(text);
    expect(errs(s, o)).toBe('');
    s.pendingOrders = [o];
    const said = endTurn(s).reports.n01!.entries.map((e) => e.text).join('\n');
    expect(said).toContain(text);
    expect(said).toMatch(new RegExp(`took our ${RULES.encounters.dragonOfferGold} gold`));
    s.nations.n01!.gold = 500;
    expect(errs(s, o)).toMatch(/treasury has 500/);
  });
});
