import {expect,it} from 'vitest';
import {listScenarios,newGame,playableNations} from '../../src/engine/data';
import {RULES} from '../../src/engine/rules';
import {visibleHexes} from '../../src/engine/state';
import {getDefaultRegistry} from '../../src/engine/orders';
import {planning,roster} from '../../src/ui/logic/deeds';
import {canPlan} from '../../src/ui/logic/counsel';
import {ordersSummary} from '../../src/ui/logic/orders';
import type {GameUi} from '../../src/ui/context';

const registry=getDefaultRegistry();
const starts=listScenarios().flatMap(year=>playableNations(year.id).map(n=>[year.id,n.id] as const));
it('includes every playable starting position',()=>expect(starts).toHaveLength(50));
for(const [year,id] of starts) it(year+' / '+id+' offers legal guidance to the whole nation',()=>{
  const state=newGame(year,id,42);
  const visible=visibleHexes(state,id);
  const ui={state,rules:RULES,registry,visible:()=>visible} as GameUi;
  for(let turn=1;turn<=5;turn++) {
    state.turn=turn;
    const {progress,realm,tasks}=planning(ui);
    expect(progress.slots).toBeGreaterThan(0);
    expect(progress.idle).toBe(progress.total);
    expect(progress.missing).toBe(progress.slots);
    for(const o of [...tasks,...realm.flatMap(t=>t.order??[])]) {
      expect(state.characters[o.characterId]?.nationId).toBe(id);
      expect(canPlan(state,RULES,registry,o)).toBe(true);
    }
    expect(state.pendingOrders).toEqual([]);
  }
});
it('does not equate one order each with completing a court',()=>{
  const s=newGame('2950','n01',42);
  const rows=ordersSummary(s,registry,RULES);
  for(const row of rows.slice(0,2))s.pendingOrders.push({characterId:row.character.id,code:'scout_area',params:{}});
  const partial=ordersSummary(s,registry,RULES);
  expect(roster(partial).complete).toBe(false);
});
