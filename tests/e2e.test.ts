/**
 * End-to-end smoke test of a whole campaign through the same calls the UI makes:
 * newGame -> player orders (a move and a recruit) + bot orders via endTurn ->
 * 10 turns -> save serialisation round trip -> forced victory detection.
 */
import { describe, expect, it } from 'vitest';
import { generateBotOrders } from '../src/engine/ai';
import { checkInvariants } from '../src/engine/ai/simulation';
import { newGame } from './helpers/fixtureData';
import { neighborIds } from '../src/engine/hex';
import { getDefaultRegistry, validateOrder } from '../src/engine/orders';
import { RULES } from '../src/engine/rules';
import { isCharacterFree, pcAt } from '../src/engine/state';
import { endTurn } from '../src/engine/turn';
import { TROOP_TYPES, type GameState, type Order } from '../src/engine/types';
import { parseSave, serializeSave } from '../src/ui/logic/save';

const registry = getDefaultRegistry();
const ok = (s: GameState, o: Order): boolean => validateOrder(s, s.playerNationId, o, { rules: RULES, registry }).length === 0;

/** A valid recruit order (army commander at an own PC) and a valid one-hex move for another character. */
function playerOrders(s: GameState): { recruit: Order | null; move: Order | null } {
  const me = s.playerNationId;
  let recruit: Order | null = null;
  for (const a of Object.values(s.armies).filter((x) => x.nationId === me)) {
    if (pcAt(s, a.hex)?.nationId !== me) continue;
    for (const troopType of TROOP_TYPES) {
      const o: Order = { characterId: a.commanderId, code: 'recruit', params: { troopType, count: 20 } };
      if (ok(s, o)) {
        recruit = o;
        break;
      }
    }
    if (recruit) break;
  }
  let move: Order | null = null;
  const commanders = new Set(Object.values(s.armies).map((a) => a.commanderId));
  for (const c of Object.values(s.characters).filter((x) => x.nationId === me && isCharacterFree(x) && !commanders.has(x.id))) {
    for (const hex of neighborIds(c.hex).filter((x) => s.hexes[x])) {
      const o: Order = { characterId: c.id, code: 'move_character', params: { destination: hex } };
      if (ok(s, o)) {
        move = o;
        break;
      }
    }
    if (move) break;
  }
  return { recruit, move };
}

describe('e2e campaign smoke test', () => {
  it('plays 10 turns with player + bot orders, round-trips the save and detects a forced victory', () => {
    let s = newGame('scenario-a', 'n01', 4242);
    const startTurn = s.turn;

    // turn 1: the player recruits and moves
    const { recruit, move } = playerOrders(s);
    expect(recruit).not.toBeNull();
    expect(move).not.toBeNull();
    s.pendingOrders = [recruit!, move!];
    const goldBefore = s.nations.n01!.gold;
    const first = endTurn(s, generateBotOrders(s), { rules: RULES, registry });
    const entries = first.reports.n01!.entries;
    expect(entries.find((e) => e.orderCode === 'recruit')?.success).toBe(true);
    expect(entries.find((e) => e.orderCode === 'move_character')?.success).toBe(true);
    expect(first.state.characters[move!.characterId]!.hex).toBe(move!.params.destination);
    expect(first.state.nations.n01!.gold).not.toBe(goldBefore);
    expect(first.state.history).toHaveLength(1);
    s = first.state;

    // 9 more turns: whatever valid orders the player has (bots play the rest)
    for (let i = 1; i < 10; i++) {
      const p = playerOrders(s);
      s.pendingOrders = [p.recruit, p.move].filter((o): o is Order => !!o);
      const res = endTurn(s, generateBotOrders(s), { rules: RULES, registry });
      expect(checkInvariants(res.state)).toEqual([]);
      expect(res.state.turn).toBe(s.turn + 1);
      expect(res.state.pendingOrders).toEqual([]);
      s = res.state;
    }
    expect(s.turn).toBe(startTurn + 10);
    expect(s.history).toHaveLength(10);
    expect(s.nations.n01!.victoryPoints).toBeGreaterThanOrEqual(0);
    expect(Object.values(s.nations).some((n) => n.victoryPoints > 0)).toBe(true);
    expect(Object.keys(s.intel.n01 ?? {}).length).toBeGreaterThan(0); // sightings recorded

    // save round trip
    const text = serializeSave(s, new Date('2026-12-17T00:00:00Z'), 'normal');
    const loaded = parseSave(text);
    expect(loaded.state).toEqual(s);
    expect(loaded.meta).toMatchObject({ scenarioId: 'scenario-a', nationId: 'n01', turn: s.turn, difficulty: 'normal' });

    // forced victory: the dark alliance is wiped out this turn
    const forced = structuredClone(loaded.state);
    forced.scenario.victory = [{ kind: 'eliminate_alliance', alliance: 'dark' }, ...forced.scenario.victory];
    for (const pc of Object.values(forced.pcs)) if (pc.nationId && forced.nations[pc.nationId]!.alliance === 'dark') pc.nationId = null;
    for (const [id, a] of Object.entries(forced.armies)) if (forced.nations[a.nationId]!.alliance === 'dark') delete forced.armies[id];
    for (const c of Object.values(forced.characters)) if (forced.nations[c.nationId]!.alliance === 'dark' && c.armyId && !forced.armies[c.armyId]) delete c.armyId;
    forced.pendingOrders = [];
    // A surviving emissary could otherwise found a new camp before elimination.
    const finalOrders = generateBotOrders(forced);
    for (const n of Object.values(forced.nations)) if (n.alliance === 'dark') delete finalOrders[n.id];
    const end = endTurn(forced, finalOrders, { rules: RULES, registry });
    const go = end.state.gameOver;
    expect(go).toMatchObject({ winner: 'free', alliance: 'free', playerOutcome: 'victory', turn: forced.turn });
    expect(go!.rankings).toHaveLength(Object.keys(forced.nations).length);
    expect(Object.values(end.state.nations).filter((n) => n.alliance === 'dark').every((n) => n.eliminated)).toBe(true);
    expect(end.state.history.at(-1)!.entries.some((e) => e.data?.gameOver)).toBe(true);
    // the finished game survives a save round trip too
    expect(parseSave(serializeSave(end.state)).state.gameOver).toEqual(go);
  }, 20000); // a full 10-turn campaign with 25 bots; slow under parallel test load
});
