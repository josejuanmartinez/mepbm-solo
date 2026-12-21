import { describe, expect, it } from 'vitest';
import { newGame } from '../src/engine/data';
import { parseHexLabel } from '../src/engine/hex';
import { RULES } from '../src/engine/rules';
import { resolveTurn } from '../src/engine/turn';
import type { GameState, Order } from '../src/engine/types';
import { nationSide } from '../src/engine/odds';
import { checkOrderSet } from '../src/engine/orders/validate';
import { createRegistry } from '../src/engine/orders';

/** A Free People character alone at Mount Doom, carrying the One Ring. */
function atDoom(): { state: GameState; id: string } {
  const state = newGame('1650', 'n01', 7);
  const cfg = RULES.victory.oneRing;
  const c = Object.values(state.characters).find((x) => nationSide(state, x.nationId) === 'free' && x.status !== 'dead')!;
  if (c.armyId) {
    const army = state.armies[c.armyId];
    if (army?.commanderId === c.id) delete state.armies[c.armyId];
    delete c.armyId;
  }
  delete c.companyLeaderId;
  c.hex = parseHexLabel(cfg.hex);
  for (const ch of Object.values(state.characters)) ch.artifacts = ch.artifacts.filter((a) => a !== cfg.artifactId);
  c.artifacts.push(cfg.artifactId);
  state.artifacts[cfg.artifactId]!.location = { kind: 'character', characterId: c.id };
  return { state, id: c.id };
}

describe('990 One Ring', () => {
  it('ends the war for the alliance of the character who disposes of it', () => {
    const { state, id } = atDoom();
    const c = state.characters[id]!;
    const orders: Order[] = [{ characterId: id, code: 'one_ring', params: {} }, { characterId: id, code: 'one_ring', params: {} }];
    const { state: next } = resolveTurn(state, { [c.nationId]: orders });
    expect(next.gameOver?.condition).toBe('one_ring');
    expect(next.gameOver?.winner).toBe('free');
  });

  it('does nothing unless every order slot is 990', () => {
    const { state, id } = atDoom();
    const c = state.characters[id]!;
    const { state: next } = resolveTurn(state, { [c.nationId]: [{ characterId: id, code: 'one_ring', params: {} }] });
    expect(next.gameOver?.condition).not.toBe('one_ring');
    expect(next.ringDisposed).toBeUndefined();
  });

  it('is rejected away from Mount Doom', () => {
    const { state, id } = atDoom();
    const c = state.characters[id]!;
    c.hex = '0,0';
    const orders: Order[] = [{ characterId: id, code: 'one_ring', params: {} }, { characterId: id, code: 'one_ring', params: {} }];
    const { state: next } = resolveTurn(state, { [c.nationId]: orders });
    expect(next.ringDisposed).toBeUndefined();
  });
});


describe('group orders exclude each other', () => {
  it('rejects Join Army after Hire Army for the same character', () => {
    const state = newGame('1650', 'n01', 7);
    const c = Object.values(state.characters).find((x) => x.nationId === 'n01')!;
    const checks = checkOrderSet(state, 'n01', [
      { characterId: c.id, code: 'create_army', params: {} },
      { characterId: c.id, code: 'join_army', params: {} },
    ], { rules: RULES, registry: createRegistry() });
    expect(checks[0]!.errors).toEqual([]);
    expect(checks[1]!.errors.join()).toMatch(/exclude each other/);
  });
});
