import { theftBanUntil } from '../src/engine/orders/agent';
import { describe, expect, it } from 'vitest';
import { getDefaultRegistry } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { resolveTurn } from '../src/engine/turn';
import { answerLetter } from '../src/engine/ai/requests';
import { generateNationOrders } from '../src/engine/ai';
import { characterUpkeep, nationUpkeep } from '../src/engine/economy';
import type { GameState, Order } from '../src/engine/types';
import { addArmy, addCharacter, addPc, setRelation, smallWorld, stack } from './helpers/world';

const registry = getDefaultRegistry();
const run = (s: GameState, orders: Record<string, Order[]> = {}) => resolveTurn(s, orders, { registry });

function world() {
  const s = smallWorld();
  s.playerNationId = 'n01';
  const cap = addPc(s, '0,0', 'n01', 'major_town');
  cap.capital = true;
  addPc(s, '3,3', 'n01', 'town');
  const ally = addPc(s, '9,9', 'n02', 'city');
  ally.capital = true;
  addCharacter(s, 'c0101', 'n01', '0,0', 30);
  addCharacter(s, 'c0201', 'n02', '9,9', 30);
  for (const n of Object.values(s.nations)) n.gold = 100_000;
  return { s, cap, ally };
}

describe('rulebook upkeep (H-2)', () => {
  it('charges 20 gold per skill point, troop rates, forts and docks', () => {
    const { s, cap } = world();
    cap.fortification = 'castle';
    cap.docks = 'harbor';
    addArmy(s, 'a', 'n01', '0,0', { heavyCav: stack(100), levies: stack(100) });
    const u = nationUpkeep(s, 'n01', RULES);
    expect(characterUpkeep(s.characters.c0101!, RULES)).toBe(30 * 20);
    expect(u.armies).toBe(100 * 6 + 100 * 1);
    expect(u.fortifications).toBe(1500);
    expect(u.docks).toBe(500);
  });
});

describe('nations falling out of play', () => {
  it('falls with no major town or city, keeps its characters, and stops obeying orders', () => {
    const { s, cap } = world();
    run(s); // the nation is established with a major town
    s.nations.n01!.hadMajorPc = true;
    s.nations.n01!.hadCommander = true;
    cap.size = 'town';
    const r = run(s);
    expect(r.state.nations.n01!.collapsedTurn).toBe(s.turn);
    expect(r.state.nations.n01!.collapseReason).toMatch(/major town or city/);
    expect(r.state.characters.c0101!.status).toBe('active');
    const r2 = run(r.state, { n01: [{ characterId: 'c0101', code: 'move_character', params: { destination: '1,0' } }] });
    expect(r2.state.characters.c0101!.hex).toBe('0,0');
  });

  it('falls when no commander is left; the last commander cannot retire', () => {
    const { s } = world();
    const r = run(s, { n01: [{ characterId: 'c0101', code: 'retire_character', params: {} }] });
    expect(r.state.characters.c0101).toBeTruthy();
    s.nations.n01!.hadCommander = true;
    s.characters.c0101!.ranks.command = 0;
    s.characters.c0101!.ranks.emissary = 30;
    expect(run(s).state.nations.n01!.collapseReason).toMatch(/no commander/);
  });

  it("a fallen nation's PC at loyalty 0 goes to any emissary, allies included", () => {
    const { s } = world();
    const town = Object.values(s.pcs).find((p) => p.hex === '3,3')!;
    s.nations.n01!.collapsedTurn = s.turn - 1;
    town.loyalty = 0;
    const e = addCharacter(s, 'c0202', 'n02', '3,3', 0);
    e.ranks.emissary = 60;
    setRelation(s, 'n01', 'n02', 2);
    const r = run(s, { n02: [{ characterId: 'c0202', code: 'influence_pc', params: { pcId: town.id } }] });
    expect(r.state.pcs[town.id]!.nationId).toBe('n02');
  });
});

describe('balanced Dark Servants and allied gold', () => {
  it('dark PCs lose 25% less loyalty to taxes when balanced', () => {
    const { s } = world();
    const dark = addPc(s, '5,5', 'n11', 'major_town');
    dark.capital = true;
    dark.loyalty = 60;
    addCharacter(s, 'c1101', 'n11', '5,5', 30);
    s.nations.n11!.taxRate = 90;
    const plain = run(structuredClone(s)).state.pcs[dark.id]!.loyalty;
    s.balancedDarkServants = true;
    const balanced = run(s).state.pcs[dark.id]!.loyalty;
    expect(60 - balanced).toBeLessThan(60 - plain);
  });

  it('an ally answers a gold letter with a caravan from its capital', () => {
    const { s } = world();
    const reply = answerLetter(s, [], { to: 'n02', kind: 'send_gold', hex: '0,0', amount: 5000 }, RULES);
    expect(reply.accepted).toBe(true);
    expect(reply.orders?.[0]).toMatchObject({ code: 'caravan_transport', params: { resource: 'gold', amount: 5000 } });
    s.nations.n02!.gold = 0;
    expect(answerLetter(s, [], { to: 'n02', kind: 'send_gold', hex: '0,0', amount: 5000 }, RULES).accepted).toBe(false);
  });

  it('a Stop Stealing letter binds a sworn ally for allyStopTurns turns', () => {
    const { s } = world();
    const reply = answerLetter(s, [], { to: 'n02', kind: 'stop_theft', hex: '0,0' }, RULES);
    expect(reply.accepted).toBe(true);
    expect(theftBanUntil(s, 'n02', 'n01', RULES)).toBeNull();
    s.letters = [reply];
    const until = s.turn + RULES.agent.steal.allyStopTurns - 1;
    expect(theftBanUntil(s, 'n02', 'n01', RULES)).toBe(until);
    s.turn = until + 1;
    expect(theftBanUntil(s, 'n02', 'n01', RULES)).toBeNull();
    expect(answerLetter(s, [], { to: 'n11', kind: 'stop_theft', hex: '0,0' }, RULES).accepted).toBe(false);
  });

  it('a rich bot sends gold to an ally of its side near bankruptcy', () => {
    const { s } = world();
    s.nations.n01!.gold = 0;
    s.nations.n01!.isPlayer = false;
    s.characters.c0101!.ranks.agent = 90; // a costly court
    s.nations.n01!.taxRate = 1; // and next to no income
    const orders = generateNationOrders(s, 'n02');
    expect(orders.some((o) => o.code === 'caravan_transport' && o.params.resource === 'gold')).toBe(true);
  });
});
