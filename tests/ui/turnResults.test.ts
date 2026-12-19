import { describe, expect, it } from 'vitest';
import { createRegistry } from '../../src/engine/orders';
import { RULES } from '../../src/engine/rules';
import type { TurnReport } from '../../src/engine/types';
import { turnFloaters, turnResultCards } from '../../src/ui/logic/turnResults';
import { addCharacter, smallWorld } from '../helpers/world';

const reg = createRegistry();

describe('turn results', () => {
  it('builds floaters and battle / order / economy cards from the report', () => {
    const before = smallWorld();
    before.playerNationId = 'n01';
    addCharacter(before, 'a1', 'n01', '1,1');
    const after = structuredClone(before);
    after.nations.n01!.gold += 50;
    const report: TurnReport = {
      turn: before.turn,
      nationId: 'n01',
      entries: [
        { category: 'combat', phase: 'combat', text: 'Battle', hexes: ['2,2'], data: { battle: true, hex: '2,2', won: true, ownStrength: 900, enemyStrengthApprox: 300, ownLosses: 10, enemyLossesApprox: 100 } },
        { category: 'order', phase: 'agent', text: 'a1: stole gold.', hexes: ['1,1'], characterId: 'a1', orderCode: 'steal_gold', success: true },
        { category: 'movement', phase: 'movement', text: 'moved', hexes: ['1,1'], data: { path: ['0,0', '1,1'] } },
      ],
    };
    const floaters = turnFloaters(report, reg, RULES);
    expect(floaters.map((f) => f.text)).toEqual(['Victory!', expect.stringContaining('Steal')]);
    expect(floaters[1]!.tone).toBe('gold');
    const cards = turnResultCards(before, after, report, reg, RULES);
    expect(cards.map((c) => c.kind)).toEqual(['battle', 'order', 'economy']);
    const order = cards[1]!;
    expect(order.kind === 'order' && order.rank).toBe('agent');
  });
});

import { expectedGold } from '../../src/ui/logic/orderPicker';
import { economyForecast } from '../../src/ui/logic/nation';

describe('expected gold', () => {
  it('is gold + net income minus pending order costs', () => {
    const s = smallWorld();
    s.playerNationId = 'n01';
    addCharacter(s, 'a1', 'n01', '1,1');
    const base = s.nations.n01!.gold + economyForecast(s, 'n01', RULES).net;
    expect(expectedGold(s, RULES, reg).gold).toBe(base);
    s.pendingOrders = [{ characterId: 'a1', code: 'create_camp', params: { name: 'Camp' } }];
    expect(expectedGold(s, RULES, reg).gold).toBe(base - RULES.emissary.camp.cost);
  });
});
