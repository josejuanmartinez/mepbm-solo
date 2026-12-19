import { describe, expect, it } from 'vitest';
import { allyPlans } from '../../src/ui/logic/allyPlans';
import { getDefaultRegistry } from '../../src/engine/orders';
import { RULES } from '../../src/engine/rules';
import { addArmy, smallWorld, stack } from '../helpers/world';

describe('ally plans', () => {
  it('marks where an allied army stops this turn and, faded, the goal it cannot reach yet', () => {
    const s = smallWorld(3, 24);
    s.nations.n02!.alliance = s.nations.n01!.alliance;
    delete s.nations.n02!.committedAlliance;
    const army = addArmy(s, 'b', 'n02', '0,0', { heavyInf: stack(100) });
    const orders = { n02: [{ characterId: army.commanderId, code: 'move_army', params: { destination: '23,0' } }] };
    const plans = allyPlans(s, orders, RULES, getDefaultRegistry());
    const route = plans.routes[0]!;
    const end = route.path[route.path.length - 1]!;
    expect(end).not.toBe('23,0');
    expect(route.text).toContain('this turn, on the way to');
    const stop = plans.marks[end]!.find((m) => m.nationId === 'n02')!;
    expect(stop).toMatchObject({ mover: 'army', armyId: army.id, arrives: true, destination: '23,0' });
    expect(plans.marks['23,0']![0]).toMatchObject({ mover: 'army', arrives: false });
  });
});
