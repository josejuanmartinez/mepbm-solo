import { describe, expect, it } from 'vitest';
import { newGame } from './helpers/fixtureData';
import { createRegistry, OrderRegistry, validateOrder, validateOrders, type EngineModule } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { endTurn, resolveTurn } from '../src/engine/turn';
import type { GameState, Order, OrdersByNation } from '../src/engine/types';

const fresh = (seed = 7): GameState => newGame('scenario-a', 'n01', seed);
const opts = { rules: RULES, registry: createRegistry() };

describe('resolveTurn basics', () => {
  it('does not mutate the input, increments turn, clears pending orders, appends history', () => {
    const s = fresh();
    s.pendingOrders = [{ characterId: 'c0101', code: 'set_tax', params: { rate: 50 } }];
    const before = JSON.stringify(s);
    const { state, reports } = resolveTurn(s, {});
    expect(JSON.stringify(s)).toBe(before);
    expect(state.turn).toBe(s.turn + 1);
    expect(state.pendingOrders).toEqual([]);
    expect(state.history).toHaveLength(1);
    expect(state.history[0]!.nationId).toBe('n01');
    expect(Object.keys(reports)).toHaveLength(25);
  });

  it('is deterministic: same seed + orders -> identical result', () => {
    const s0 = fresh();
    const cap = Object.values(s0.pcs).find((p) => p.nationId === 'n01' && p.capital)!.id;
    const dest = (n: string) => Object.values(s0.pcs).find((p) => p.nationId === n && p.capital)!.id;
    const orders: OrdersByNation = {
      n01: [
        { characterId: 'c0101', code: 'caravan_transport', params: { fromPcId: cap, pcId: dest('n02'), resource: 'gold', amount: 4000 } },
        { characterId: 'c0102', code: 'caravan_transport', params: { fromPcId: cap, pcId: dest('n03'), resource: 'gold', amount: 4000 } },
        { characterId: 'c0103', code: 'caravan_transport', params: { fromPcId: cap, pcId: dest('n04'), resource: 'gold', amount: 4000 } },
        { characterId: 'c0104', code: 'market_buy', params: { resource: 'ore', amount: 50 } },
      ],
      n02: [{ characterId: 'c0201', code: 'market_sell', params: { resource: 'food', amount: 500 } }],
    };
    const a = resolveTurn(fresh(), orders, opts);
    const b = resolveTurn(fresh(), orders, opts);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    // conflicting transfers (12000 + fees > treasury) -> some fail, which ones depends on the seed
    const fails = a.reports.n01!.entries.filter((e) => e.orderCode === 'caravan_transport' && e.success === false);
    expect(fails.length).toBeGreaterThan(0);
  });

  it('runs several turns with no orders without errors', () => {
    let s = fresh();
    const start = s.turn;
    for (let i = 0; i < 5; i++) s = resolveTurn(s, {}).state;
    expect(s.turn).toBe(start + 5);
    expect(s.history).toHaveLength(5);
    for (const n of Object.values(s.nations)) {
      expect(n.gold).toBeGreaterThanOrEqual(0);
      for (const v of Object.values(n.resources)) expect(v).toBeGreaterThanOrEqual(0);
    }
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });

  it('endTurn uses the player pending orders', () => {
    const s = fresh();
    s.pendingOrders = [{ characterId: 'c0101', code: 'set_tax', params: { rate: 55 } }];
    expect(endTurn(s).state.nations.n01!.taxRate).toBe(55);
  });
});

describe('order validation', () => {
  const s = fresh();
  it('rejects unknown codes, foreign characters and bad params', () => {
    expect(validateOrder(s, 'n01', { characterId: 'c0101', code: 'nope', params: {} }, opts)[0]).toMatch(/unknown order/);
    expect(validateOrder(s, 'n01', { characterId: 'c0201', code: 'set_tax', params: { rate: 10 } }, opts)[0]).toMatch(/not your character/);
    expect(validateOrder(s, 'n01', { characterId: 'c0101', code: 'set_tax', params: {} }, opts).join()).toMatch(/required/);
    expect(validateOrder(s, 'n01', { characterId: 'c0101', code: 'set_tax', params: { rate: 150 } }, opts).join()).toMatch(/at most 100/);
    expect(validateOrder(s, 'n01', { characterId: 'c0101', code: 'set_tax', params: { rate: 1.5 } }, opts).join()).toMatch(/whole number/);
    expect(validateOrder(s, 'n01', { characterId: 'c0101', code: 'set_tax', params: { rate: 10, x: 1 } }, opts).join()).toMatch(/unknown parameter/);
    expect(validateOrder(s, 'n01', { characterId: 'c0101', code: 'upgrade_relations', params: { nationId: 'n01' } }, opts).join()).toMatch(/must not be your own/);
    expect(validateOrder(s, 'n01', { characterId: 'c0101', code: 'upgrade_relations', params: { nationId: 'zz' } }, opts).join()).toMatch(/does not exist/);
    expect(validateOrder(s, 'n01', { characterId: 'c0101', code: 'market_buy', params: { resource: 'gems', amount: 5 } }, opts).join()).toMatch(/one of/);
    expect(validateOrder(s, 'n01', { characterId: 'c0101', code: 'set_tax', params: { rate: 30 } }, opts)).toEqual([]);
  });

  it('enforces orders per character (2, champions 3) and no duplicate codes', () => {
    const champ = Object.values(s.characters).find((c) => c.nationId === 'n01' && c.champion)!;
    const normal = Object.values(s.characters).find((c) => c.nationId === 'n01' && !c.champion)!;
    const mk = (characterId: string, code: string, params: Order['params']): Order => ({ characterId, code, params });
    const rel = (id: string, _n: string): Order => mk(id, 'market_buy', { resource: 'food', amount: 1 });
    const res = validateOrders(s, 'n01', [rel(normal.id, 'n02'), rel(normal.id, 'n03'), rel(normal.id, 'n04')], opts);
    expect(res.map((r) => r.errors.length)).toEqual([0, 0, 1]);
    expect(res[2]!.errors[0]).toMatch(/only 2 orders/);
    const res2 = validateOrders(s, 'n01', [rel(champ.id, 'n02'), rel(champ.id, 'n03'), rel(champ.id, 'n04'), rel(champ.id, 'n05')], opts);
    expect(res2.map((r) => r.errors.length)).toEqual([0, 0, 0, 1]);
    const dup = validateOrders(s, 'n01', [mk(normal.id, 'set_tax', { rate: 30 }), mk(normal.id, 'set_tax', { rate: 35 })], opts);
    expect(dup[1]!.errors[0]).toMatch(/already issues/);
  });

  it('rejects over-limit orders during resolution with a report entry', () => {
    const { reports, state } = resolveTurn(s, {
      n01: [
        { characterId: 'c0102', code: 'set_tax', params: { rate: 20 } },
        { characterId: 'c0102', code: 'set_relation', params: { nationId: 'n11', relation: -1 } },
        { characterId: 'c0102', code: 'set_relation', params: { nationId: 'n12', relation: -1 } },
      ],
    }, opts);
    expect(state.nations.n01!.relations.n12).toBe(s.nations.n01!.relations.n12);
    expect(reports.n01!.entries.some((e) => e.success === false && /rejected/.test(e.text))).toBe(true);
  });

  it('dead or captive characters cannot act', () => {
    const t = fresh();
    t.characters.c0102!.status = 'dead';
    expect(validateOrder(t, 'n01', { characterId: 'c0102', code: 'set_tax', params: { rate: 30 } }, opts)[0]).toMatch(/cannot act/);
  });

  it('data overrides: numeric code, name, cost, rank requirement, disabled', () => {
    const reg = createRegistry({
      orders: {
        set_tax: { numericCode: 830, name: 'Taxes', cost: { gold: 99999999 } },
        upgrade_relations: { requiredRank: { kind: 'mage', min: 90 } },
        market_sell: { disabled: true },
      },
    });
    expect(reg.get(830)?.code).toBe('set_tax');
    expect(reg.get('830')?.code).toBe('set_tax');
    const info = reg.info('set_tax', RULES)!;
    expect(info).toMatchObject({ numericCode: 830, name: 'Taxes', costGold: 99999999, phase: 'admin' });
    const o = { rules: RULES, registry: reg };
    expect(validateOrder(s, 'n01', { characterId: 'c0101', code: '830', params: { rate: 30 } }, o).join()).toMatch(/costs 99999999 gold/);
    expect(validateOrder(s, 'n01', { characterId: 'c0101', code: 'upgrade_relations', params: { nationId: 'n02' } }, o).join()).toMatch(/needs mage rank 90/);
    expect(validateOrder(s, 'n01', { characterId: 'c0101', code: 'market_sell', params: { resource: 'food', amount: 1 } }, o).join()).toMatch(/disabled/);
    expect(reg.list(RULES).some((i) => i.code === 'market_sell')).toBe(false);
  });
});

describe('plugin mechanism', () => {
  it('runs module orders and phase handlers in phase order with priorities', () => {
    const log: string[] = [];
    const mod: EngineModule = {
      id: 'test',
      orders: [
        {
          code: 'test_move',
          phase: 'movement',
          name: 'Test',
          description: '',
          params: [{ name: 'hex', type: 'hexId' }],
          execute(ctx, order) {
            log.push(`order:${ctx.phase}`);
            ctx.character.hex = order.params.hex as string;
            return { success: true, text: 'moved', hexes: [ctx.character.hex] };
          },
        },
      ],
      phaseHandlers: [
        { id: 'b', phase: 'movement', stage: 'after', priority: 5, run: () => log.push('after5') },
        { id: 'a', phase: 'movement', stage: 'after', priority: 1, run: () => log.push('after1') },
        { id: 'c', phase: 'movement', stage: 'before', run: (ctx) => log.push(`before:${ctx.phase}`) },
        { id: 'd', phase: 'agent', stage: 'before', run: () => log.push('agent') },
      ],
    };
    const reg = new OrderRegistry().use(mod);
    expect(() => reg.use(mod)).toThrow(/already registered/);
    const { state, reports } = resolveTurn(fresh(), { n01: [{ characterId: 'c0101', code: 'test_move', params: { hex: '0,0' } }] }, { rules: RULES, registry: reg });
    expect(log).toEqual(['agent', 'before:movement', 'order:movement', 'after1', 'after5']);
    expect(state.characters.c0101!.hex).toBe('0,0');
    const e = reports.n01!.entries.find((x) => x.orderCode === 'test_move')!;
    expect(e).toMatchObject({ success: true, phase: 'movement', category: 'order', hexes: ['0,0'] });
  });
});
