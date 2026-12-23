import { expect, it } from 'vitest';
import { newGame } from '../../src/engine/data';
import { distanceIds } from '../../src/engine/hex';
import { getDefaultRegistry } from '../../src/engine/orders';
import { RULES } from '../../src/engine/rules';
import { couldDo } from '../../src/ui/logic/councilTasks';
import { families } from '../../src/ui/logic/orderFamilies';
import { previewRoute } from '../../src/ui/logic/orders';
import { OrderEffects } from '../../src/ui/map/OrderEffects';
import { printsAlong, trailShift } from '../../src/ui/map/trail';

it('every ordered move keeps its trail, and moves from one hex do not cover each other', () => {
  const s = newGame('2950', 'n04', 42);
  for (const c of Object.values(s.characters).filter((x) => x.nationId === 'n04' && !Object.values(s.armies).some((a) => a.commanderId === x.id))) {
    const order = Object.keys(s.hexes).filter((h) => distanceIds(h, c.hex) === 3)
      .map((destination) => ({ characterId: c.id, code: 'move_character', params: { destination } }))
      .find((o) => { const r = previewRoute(s, c, o, RULES); return r && !r.error && !r.outOfPoints; });
    if (order) s.pendingOrders.push(order);
  }
  const fx = new OrderEffects();
  fx.sync(s, RULES);
  expect(s.pendingOrders.length).toBeGreaterThan(2);
  expect(fx.trails.map((t) => t.characterId)).toEqual(s.pendingOrders.map((o) => o.characterId));
  s.pendingOrders.pop();
  fx.sync(s, RULES);
  expect(fx.trails).toHaveLength(s.pendingOrders.length);
  expect(new Set(Array.from({ length: 12 }, (_, i) => JSON.stringify(trailShift(i)))).size).toBe(12);
});

it('prints alternate feet and stay on the route', () => {
  const prints = printsAlong([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }], .2);
  expect(prints.length).toBeGreaterThan(6);
  expect(prints.every((p, i) => p.x > 0 && p.x < 20 && p.side === (i % 2 ? -1 : 1) && Math.abs(p.dy) < 1e-9)).toBe(true);
});

it('council suggestions read as a sentence', () => {
  expect(couldDo('Beorn', 'prentice_magery', 'Study Magic')).toBe('Beorn could study magic');
  const registry = getDefaultRegistry();
  const spare = families.flatMap((f) => Object.keys(f.modes)).filter((c) => registry.info(c, RULES) && couldDo('X', c, '?').includes('?'));
  // Only orders the Council never suggests may lack a phrase.
  expect(spare.filter((c) => /recruit|train|scout|influence|spell|market|guard|steal|attack|move_|improve|fortify|camp|find|sabotage|pick_up_food|name_|set_tax|relations/.test(c))).toEqual([]);
});
