import { describe, expect, it } from 'vitest';
import { newGame } from './helpers/fixtureData';
import { createRegistry } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { resolveTurn } from '../src/engine/turn';
import type { RulesConfig } from '../src/engine/types';

const reg = createRegistry();

describe('neutral allegiance offers', () => {
  it('at most one neutral makes an offer per turn, and repeat offers ask for different PCs', () => {
    const rules: RulesConfig = { ...RULES, allegiance: { ...RULES.allegiance, offerChance: 100, minTurns: 0, cooldown: 1 } };
    let s = newGame('scenario-a', 'n01', 7, rules);
    const neutrals = Object.values(s.nations).filter((n) => n.alliance === 'neutral' && n.id !== s.playerNationId);
    expect(neutrals.length).toBeGreaterThan(1);
    for (let i = 0; i < 4; i++) {
      const turn = s.turn;
      s = resolveTurn(s, {}, { rules, registry: reg }).state;
      const made = (s.allegianceOffers ?? []).filter((o) => o.turn === turn);
      expect(made.length).toBeLessThanOrEqual(rules.allegiance.maxOffersPerTurn);
    }
    expect((s.allegianceOffers ?? []).length).toBeGreaterThan(1);
    const pending = (s.allegianceOffers ?? []).filter((o) => o.status === 'pending');
    const pcs = pending.flatMap((o) => o.demands.filter((d) => d.kind === 'pc').map((d) => (d as { pcId: string }).pcId));
    expect(new Set(pcs).size).toBe(pcs.length);
  });
});
