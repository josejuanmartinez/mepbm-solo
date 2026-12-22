import { describe, expect, it } from 'vitest';
import { newGame } from './helpers/fixtureData';
import { nationIncome, nationUpkeep, pcProduction, taxLoyaltyDelta } from '../src/engine/economy';
import { buyCost, initialMarket, priceForStock, sellProceeds, updateMarket } from '../src/engine/market';
import { createRegistry } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { resolveTurn } from '../src/engine/turn';
import { syncNationResources } from '../src/engine/stores';
import { pcAt } from '../src/engine/state';

/** Store `v` of a resource at the PC where a character stands. */
function stockAt(s: GameState, characterId: string, k: 'timber' | 'rare', v: number): void {
  const pc = pcAt(s, s.characters[characterId]!.hex)!;
  pc.stores = { ...pc.stores, [k]: v };
  syncNationResources(s);
}
import type { GameState, PopulationCenter, RulesConfig } from '../src/engine/types';

const fresh = (): GameState => newGame('scenario-a', 'n01', 5);
const registry = createRegistry();

describe('production & upkeep math', () => {
  it('mines give gold in mountains and hills whatever the size or tax rate, but not under siege', () => {
    const s = fresh();
    for (const terrain of ['mountains', 'hills', 'plains'] as const) {
      const hex = Object.values(s.hexes)[0]!;
      hex.terrain = terrain;
      const camp: PopulationCenter = {
        id: 'pcM', name: 'M', hex: hex.id, nationId: 'n01', size: 'camp', fortification: 'none',
        loyalty: 50, docks: 'none', hidden: false, capital: false,
      };
      const p = pcProduction(s, camp, 0, RULES), big = pcProduction(s, { ...camp, size: 'city' }, 60, RULES);
      expect(p.gold).toBe(p.mined);
      expect(big.mined).toBe(p.mined);
      expect(p.mined > 0).toBe(terrain !== 'plains');
      expect(pcProduction(s, { ...camp, siegedTurn: s.turn }, 0, RULES).gold).toBe(0);
    }
  });

  it('a bigger settlement makes fewer goods (camp 100% to city 20%)', () => {
    const s = fresh();
    const hex = Object.values(s.hexes).find((h) => h.terrain === 'plains')!;
    const food = (['camp', 'village', 'town', 'major_town', 'city'] as const).map((size) => pcProduction(s, {
      id: 'pcG', name: 'G', hex: hex.id, nationId: 'n01', size, fortification: 'none', loyalty: 50, docks: 'none', hidden: false, capital: false,
    }, 40, RULES).resources.food);
    food.forEach((n, i) => expect(Math.abs(n - food[0]! * (1 - i * 0.2))).toBeLessThanOrEqual(1));
  });

  it('pcProduction applies size, tax rate and terrain modifiers', () => {
    const s = fresh();
    const hex = Object.values(s.hexes).find((h) => h.terrain === 'plains')!;
    const pc: PopulationCenter = {
      id: 'pcT', name: 'T', hex: hex.id, nationId: 'n01', size: 'city', fortification: 'none',
      loyalty: 50, docks: 'none', hidden: false, capital: false, production: { ore: 2 },
    };
    const p = pcProduction(s, pc, 40, RULES);
    expect(p.gold).toBe(Math.round((RULES.production.goldBySize.city * 40) / 100));
    expect(p.resources.food).toBe(Math.round(RULES.production.resources.food! * RULES.production.percentBySize.city / 100 * RULES.production.terrainModifiers.plains!.food!));
    expect(p.resources.ore).toBe(Math.round(RULES.production.resources.ore! * RULES.production.percentBySize.city / 100 * 2));
  });

  it('nationUpkeep sums characters, troops, ships and fortifications', () => {
    const s = fresh();
    s.characters = {};
    s.armies = {};
    for (const pc of Object.values(s.pcs)) pc.nationId = null;
    const pc = Object.values(s.pcs)[0]!;
    pc.nationId = 'n01';
    pc.fortification = 'castle';
    s.characters.cA = { id: 'cA', name: 'A', nationId: 'n01', hex: pc.hex, ranks: { command: 10, agent: 0, emissary: 0, mage: 0 }, health: 100, stealth: 0, challenge: 0, artifacts: [], spells: [], status: 'active', champion: false, createdTurn: 1 };
    s.characters.cB = { ...s.characters.cA, id: 'cB', status: 'captive' };
    s.armies.aA = {
      id: 'aA', name: 'a', nationId: 'n01', commanderId: 'cA', hex: pc.hex, morale: 50, food: 0,
      troops: { heavyInf: { count: 100, training: 50, weapons: 50, armor: 50 }, levies: { count: 200, training: 0, weapons: 0, armor: 0 } },
      navy: { warships: 2, transports: 1 },
    };
    const u = nationUpkeep(s, 'n01', RULES);
    const e = RULES.economy;
    const t = RULES.troops.upkeep;
    expect(u.characters).toBe(Object.values(s.characters).filter((c) => c.nationId === 'n01' && c.status !== 'dead' && c.createdTurn <= s.turn)
      .reduce((n, c) => n + (c.ranks.command + c.ranks.agent + c.ranks.emissary + c.ranks.mage) * e.characterUpkeepPerSkillPoint, 0));
    expect(u.armies).toBe(100 * t.heavyInf.gold + 200 * t.levies.gold);
    expect(u.navy).toBe(2 * e.navyUpkeep.warships + e.navyUpkeep.transports);
    expect(u.fortifications).toBe(e.fortificationUpkeep.castle);
    expect(u.gold).toBe(u.characters + u.armies + u.navy + u.fortifications + u.docks);
  });

  it('a turn applies income minus upkeep and reports a summary', () => {
    const s = fresh();
    const inc = nationIncome(s, 'n01', RULES);
    const up = nationUpkeep(s, 'n01', RULES);
    const { state, reports } = resolveTurn(s, {}, { rules: RULES, registry });
    expect(state.nations.n01!.gold).toBe(s.nations.n01!.gold + inc.gold - up.gold);
    const armyFood = reports.n01!.entries.find((e) => e.data?.armyFoodFromStock !== undefined)!;
    expect(state.nations.n01!.resources.food).toBe(s.nations.n01!.resources.food + inc.resources.food - Number(armyFood.data!.armyFoodFromStock));
    const summary = reports.n01!.entries.find((e) => e.category === 'economy' && e.data?.incomeGold !== undefined)!;
    expect(summary.data).toMatchObject({ incomeGold: inc.gold, upkeepGold: up.gold, gold: state.nations.n01!.gold });
    expect(summary.phase).toBe('economy');
  });

  it('tax above default lowers loyalty, below raises it', () => {
    expect(taxLoyaltyDelta(80, RULES)).toBe(-8);
    expect(taxLoyaltyDelta(RULES.production.defaultTaxRate, RULES)).toBe(0);
    expect(taxLoyaltyDelta(20, RULES)).toBe(4);
    const s = fresh();
    s.nations.n01!.taxRate = 80;
    const pc = Object.values(s.pcs).find((p) => p.nationId === 'n01')!;
    pc.loyalty = 50;
    const out = resolveTurn(s, {}, { rules: RULES, registry }).state;
    expect(out.pcs[pc.id]!.loyalty).toBe(42);
  });
});

describe('insolvency and starvation', () => {
  const armyCount = (s: GameState): number =>
    Object.values(s.armies).filter((a) => a.nationId === 'n01').reduce((n, a) => n + Object.values(a.troops).reduce((m, t) => m + (t?.count ?? 0), 0), 0);

  it('forced tax rise (rulebook H-2): a shortfall raises the tax rate and is collected at once', () => {
    const s = fresh();
    const n = s.nations.n01!;
    n.gold = 0;
    n.taxRate = 20;
    const { state, reports } = resolveTurn(s, {}, { registry });
    const r = reports.n01!.entries.find((e) => e.data?.forcedTaxTo !== undefined);
    expect(r).toBeTruthy();
    expect(state.nations.n01!.taxRate).toBe(r!.data!.forcedTaxTo);
    expect(state.nations.n01!.taxRate).toBeGreaterThan(20);
    expect(state.nations.n01!.gold).toBeGreaterThanOrEqual(0);
  });

  it('bankrupt above 100% tax: the nation falls, gives no orders, and decays', () => {
    const rules: RulesConfig = { ...RULES, economy: { ...RULES.economy, characterUpkeepPerSkillPoint: 10_000_000 } };
    const s = fresh();
    const pc = Object.values(s.pcs).find((p) => p.nationId === 'n01')!;
    pc.loyalty = 50;
    const t1 = resolveTurn(s, {}, { rules, registry });
    expect(t1.state.nations.n01!.collapsedTurn).toBe(s.turn);
    expect(t1.state.nations.n01!.eliminated).toBe(false);
    const army = Object.values(t1.state.armies).find((a) => a.nationId === 'n01')!;
    const morale = army.morale;
    const t2 = resolveTurn(t1.state, {}, { rules, registry });
    expect(t2.state.pcs[pc.id]!.loyalty).toBeLessThan(t1.state.pcs[pc.id]!.loyalty);
    expect(t2.state.armies[army.id]!.morale).toBeLessThan(morale);
    expect(t2.reports.n01!.entries.some((e) => e.data?.bankrupt === true)).toBe(true);
  });

  it('unpaid upkeep without the forced rise: treasury floors at 0, loyalty drops, troops desert', () => {
    const rules: RulesConfig = { ...RULES, economy: { ...RULES.economy, forcedTaxRise: false, characterUpkeepPerSkillPoint: 10_000_000 } };
    const s = fresh();
    const pc = Object.values(s.pcs).find((p) => p.nationId === 'n01')!;
    pc.loyalty = 50;
    const before = armyCount(s);
    expect(before).toBeGreaterThan(0);
    const { state, reports } = resolveTurn(s, {}, { rules, registry });
    expect(state.nations.n01!.gold).toBe(0);
    expect(state.pcs[pc.id]!.loyalty).toBe(50 - rules.economy.insolvencyLoyaltyLoss);
    expect(armyCount(state)).toBeLessThan(before);
    expect(reports.n01!.entries.some((e) => e.data?.insolvent === true)).toBe(true);
  });

  it('food shortage: carried food and stores run out, armies starve and desert', () => {
    const up = RULES.troops.upkeep;
    const hungry = Object.fromEntries(Object.entries(up).map(([k, v]) => [k, { ...v, food: v.food * 100_000 }])) as RulesConfig['troops']['upkeep'];
    const rules: RulesConfig = { ...RULES, troops: { ...RULES.troops, upkeep: hungry } };
    const s = fresh();
    const army = Object.values(s.armies).find((a) => a.nationId === 'n01')!;
    const { state, reports } = resolveTurn(s, {}, { rules, registry });
    expect(state.armies[army.id]!.food).toBe(0);
    expect(state.nations.n01!.resources.food).toBeGreaterThanOrEqual(0);
    expect(state.armies[army.id]!.morale).toBe(Math.max(0, army.morale - rules.economy.starvationMoraleLoss));
    expect(armyCount(state)).toBeLessThan(armyCount(s));
    expect(reports.n01!.entries.some((e) => e.data?.starving === true)).toBe(true);
  });
});

describe('market', () => {
  it('prices follow stock and are clamped', () => {
    const m = initialMarket(RULES);
    expect(m.prices.food).toBe(RULES.market.basePrice.food);
    expect(priceForStock(RULES, 'ore', RULES.market.targetStock.ore * 2)).toBeLessThan(RULES.market.basePrice.ore);
    expect(priceForStock(RULES, 'ore', RULES.market.targetStock.ore / 2)).toBeGreaterThan(RULES.market.basePrice.ore);
    const M = RULES.market;
    const clampP = (v: number) => Math.min(M.maxPrice, Math.max(M.minPrice, Math.round(v)));
    expect(priceForStock(RULES, 'ore', 0)).toBe(clampP(M.basePrice.ore * M.maxPriceFactor));
    expect(priceForStock(RULES, 'ore', 1e12)).toBe(clampP(M.basePrice.ore * M.minPriceFactor));
    for (const k of ['food', 'timber', 'ore', 'mounts', 'leather', 'rare'] as const) {
      expect(Number.isInteger(m.prices[k])).toBe(true);
      expect(m.prices[k]).toBeGreaterThanOrEqual(1);
      expect(m.prices[k]).toBeLessThanOrEqual(50);
    }
    expect(buyCost(m, 'ore', 10)).toBe(Math.ceil(10 * m.prices.ore));
    expect(sellProceeds(RULES, m, 'ore', 10)).toBe(10 * Math.max(1, Math.round((m.prices.ore * (100 - RULES.market.sellSpreadPercent)) / 100)));
  });

  it('stock reverts toward target over turns', () => {
    const m = initialMarket(RULES);
    m.stock.food = 0;
    updateMarket(RULES, m);
    const first = m.stock.food;
    expect(first).toBe(Math.round((RULES.market.targetStock.food * RULES.market.stockReversionPercent) / 100));
    updateMarket(RULES, m);
    expect(m.stock.food).toBeGreaterThan(first);
  });

  it('buy orders raise the price, sell orders lower it', () => {
    const s = fresh();
    s.nations.n01!.gold = 1_000_000;
    stockAt(s, 'c0201', 'timber', 3000);
    const price0 = s.market.prices;
    const base = resolveTurn(s, {}, { rules: RULES, registry }).state.market.prices;
    const traded = resolveTurn(
      s,
      {
        n01: [{ characterId: 'c0101', code: 'market_buy', params: { resource: 'ore', amount: 2000 } }],
        n02: [{ characterId: 'c0201', code: 'market_sell', params: { resource: 'timber', amount: 3000 } }],
      },
      { rules: RULES, registry },
    );
    const st = traded.state;
    expect(st.market.prices.ore).toBeGreaterThan(base.ore);
    expect(st.market.prices.timber).toBeLessThan(base.timber);
    expect(pcAt(st, st.characters.c0201!.hex)!.stores!.timber ?? 0).toBeLessThan(3000);
    const buy = traded.reports.n01!.entries.find((e) => e.orderCode === 'market_buy')!;
    expect(buy).toMatchObject({ success: true });
    expect(buy.data).toMatchObject({ amount: 2000, gold: Math.ceil(2000 * price0.ore) });
    // every nation sees the (public) price list
    expect(traded.reports.n05!.entries.some((e) => e.data?.price_ore === st.market.prices.ore)).toBe(true);
  });

  it('contested stock: buyers get what is left, in shuffled order', () => {
    const s = fresh();
    s.market.stock.rare = 10;
    for (const id of ['n01', 'n02']) s.nations[id]!.gold = 1_000_000;
    const r = resolveTurn(
      s,
      {
        n01: [{ characterId: 'c0101', code: 'market_buy', params: { resource: 'rare', amount: 8 } }],
        n02: [{ characterId: 'c0201', code: 'market_buy', params: { resource: 'rare', amount: 8 } }],
      },
      { rules: RULES, registry },
    );
    const got = (n: string): number => Number(r.reports[n]!.entries.find((e) => e.orderCode === 'market_buy')!.data?.amount ?? 0);
    expect(got('n01') + got('n02')).toBe(10);
    expect([got('n01'), got('n02')].sort()).toEqual([2, 8]);
  });

  it('cannot sell more than owned', () => {
    const s = fresh();
    stockAt(s, 'c0101', 'rare', 1);
    const r = resolveTurn(s, { n01: [{ characterId: 'c0101', code: 'market_sell', params: { resource: 'rare', amount: 5 } }] }, { rules: RULES, registry });
    expect(r.reports.n01!.entries.find((e) => e.orderCode === 'market_sell')).toMatchObject({ success: false });
    expect(r.state.nations.n01!.resources.rare).toBeGreaterThanOrEqual(1);
  });
});
