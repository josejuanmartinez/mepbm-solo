import { expect, it } from 'vitest';
import { listScenarios, newGame, playableNations } from '../../src/engine/data';
import { RULES } from '../../src/engine/rules';
import { visibleHexes } from '../../src/engine/state';
import { getDefaultRegistry } from '../../src/engine/orders';
import { planOrder } from '../../src/ui/logic/deeds';
import { canPlan } from '../../src/ui/logic/counsel';
import { nextTask, tierTasks } from '../../src/ui/logic/councilTasks';
import type { GameUi } from '../../src/ui/context';

const registry = getDefaultRegistry();
const year = listScenarios()[0]!.id;
const nation = playableNations(year)[0]!.id;
function setup() {
  const state = newGame(year, nation, 42);
  const visible = visibleHexes(state, nation);
  const ui = { state, rules: RULES, registry, visible: () => visible } as GameUi;
  return { state, ui, plan: (codes: string[], extra?: Record<string, string>) => planOrder(ui, codes, extra) };
}

it('a level 2+ council never shows the basic order steps and every task it offers can be planned', () => {
  const { state, plan } = setup();
  for (const level of [2, 3, 4, 5, 6, 9]) {
    const { task } = nextTask(state, level, plan);
    if (!task) continue;
    expect(task.id.startsWith('step:')).toBe(false);
    expect(task.tier).toBeLessThanOrEqual(Math.max(2, Math.min(6, level)));
    if (!task.action) expect(canPlan(state, RULES, registry, task.order!)).toBe(true);
  }
});

it('a drafted order completes its task and the next one moves on', () => {
  const { state, plan } = setup();
  const first = nextTask(state, 2, plan).task!;
  expect(first).toBeTruthy();
  state.pendingOrders.push(first.order!);
  const after = nextTask(state, 2, plan);
  expect(after.finished).toContain(first.id);
  expect(after.task?.id).not.toBe(first.id);
});

it('higher tiers ask for longer-term orders', () => {
  const { state, plan } = setup();
  const tactics = tierTasks(state, 2, plan).map((t) => t.id);
  const building = tierTasks(state, 3, plan).map((t) => t.id);
  expect(tactics.every((id) => id.startsWith('t2:'))).toBe(true);
  expect(building.every((id) => id.startsWith('t3:'))).toBe(true);
});

it('intrigue and war tiers carry their own task ids', () => {
  const { state, plan } = setup();
  expect(tierTasks(state, 4, plan).every((t) => t.id.startsWith('t4:'))).toBe(true);
  expect(tierTasks(state, 5, plan).every((t) => t.id.startsWith('t5:'))).toBe(true);
});
