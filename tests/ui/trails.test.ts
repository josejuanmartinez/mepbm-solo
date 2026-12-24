import { expect, it } from 'vitest';
import { newGame } from '../../src/engine/data';
import { distanceIds } from '../../src/engine/hex';
import { getDefaultRegistry } from '../../src/engine/orders';
import { RULES } from '../../src/engine/rules';
import { couldDo } from '../../src/ui/logic/councilTasks';
import { families } from '../../src/ui/logic/orderFamilies';
import { previewRoute } from '../../src/ui/logic/orders';
import { OrderEffects } from '../../src/ui/map/OrderEffects';
import { heading, sweep, trailShift } from '../../src/ui/map/trail';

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

it('the ribbon starts and ends at the hexes, stays continuous and rounds the bends', () => {
  const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 15, y: 9 }, { x: 25, y: 9 }];
  expect(sweep(pts, 0)).toEqual(pts[0]);
  expect(sweep(pts, 3)).toEqual(pts[3]);
  let last = sweep(pts, 0), turn = heading(pts, .1);
  for (let t = .02; t <= 3; t += .02) {
    const p = sweep(pts, t), d = heading(pts, Math.min(2.9, Math.max(.1, t)));
    expect(Math.hypot(p.x - last.x, p.y - last.y)).toBeLessThan(.3);
    expect(d.x * turn.x + d.y * turn.y).toBeGreaterThan(.95); // never a sharp corner
    last = p; turn = d;
  }
});

it('council suggestions read as a sentence', () => {
  expect(couldDo('Beorn', 'prentice_magery', 'Study Magic')).toBe('Beorn could study magic');
  const registry = getDefaultRegistry();
  const spare = families.flatMap((f) => Object.keys(f.modes)).filter((c) => registry.info(c, RULES) && couldDo('X', c, '?').includes('?'));
  // Only orders the Council never suggests may lack a phrase.
  expect(spare.filter((c) => /recruit|train|scout|influence|spell|market|guard|steal|attack|move_|improve|fortify|camp|find|sabotage|pick_up_food|name_|set_tax|relations/.test(c))).toEqual([]);
});
