import { expect,it } from 'vitest';
import { getDefaultRegistry } from '../../src/engine/orders';
import { RULES } from '../../src/engine/rules';
import { prepareRoutines,repeatable,repeating,setRepeat } from '../../src/ui/logic/routines';
import { projectedEconomy } from '../../src/ui/logic/orderPicker';
import { smallWorld,addCharacter,addPc } from '../helpers/world';

function fixture(){
  const state=smallWorld();
  const c=addCharacter(state,'spy',state.playerNationId,'0,0');
  c.ranks.agent=80;
  state.routines={spy:{role:'Scout',orders:[{characterId:c.id,code:'scout_area',params:{}}]}};
  return state;
}
it('restores a separate editable draft from a saved routine',()=>{
  const state=fixture();
  expect(prepareRoutines(state,RULES,getDefaultRegistry())).toEqual([]);
  expect(state.pendingOrders[0]?.code).toBe('scout_area');
  state.pendingOrders[0]!.params.test=1;
  expect(state.routines!.spy!.orders[0]!.params).toEqual({});
});
it('stops unavailable routines without partially drafting a batch',()=>{
  const state=fixture();
  state.routines!.spy!.orders.push({characterId:'spy',code:'set_tax',params:{rate:80}});
  expect(prepareRoutines(state,RULES,getDefaultRegistry())).toHaveLength(1);
  expect(state.pendingOrders).toEqual([]);
  expect(state.routines).toEqual({});
});
it('respects manual cancellation, character death and the end of the game',()=>{
  const s=fixture();
  s.gameOver={turn:1,winner:'draw',reason:'test'};
  const run=()=>prepareRoutines(s,RULES,getDefaultRegistry());
  run();
  expect(s.pendingOrders).toEqual([]);
  delete s.gameOver;
  s.characters.spy!.status='dead';
  expect(run()).toHaveLength(1);
  expect(run()).toEqual([]);
  expect(s.pendingOrders).toEqual([]);
});
it('only repeats practice for spellcasting',()=>{
  expect(repeatable({characterId:'spy',code:'cast_spell',params:{practice:true}})).toBe(true);
  expect(repeatable({characterId:'spy',code:'cast_spell',params:{}})).toBe(false);
});
it('forecasts the draft tax rate without changing the treasury or the national rate',()=>{
  const s=fixture();
  const id=s.playerNationId;
  addPc(s,'0,0',id).capital=true;
  const original=s.nations[id]!.taxRate;
  s.pendingOrders=[{code:'set_tax',characterId:'spy',params:{rate:65}}];
  expect(projectedEconomy(s,RULES,getDefaultRegistry()).nations[id]!.taxRate).toBe(65);
  expect(s.nations[id]!.taxRate).toBe(original);
  s.pendingOrders[0]!.params.rate=999;
  expect(projectedEconomy(s,RULES,getDefaultRegistry())).toBe(s);
});

it('repeats only the selected card and respects cancellation',()=>{
  const s=fixture();
  const o=s.routines!.spy!.orders[0]!;
  setRepeat(s,o,true);
  expect(repeating(s,o)).toBe(true);
  setRepeat(s,o,false);
  prepareRoutines(s,RULES,getDefaultRegistry());
  expect(s.pendingOrders).toEqual([]);
});
