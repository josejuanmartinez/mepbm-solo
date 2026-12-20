import type { GameState, Order, RulesConfig } from '../../engine/types';
import type { OrderRegistry } from '../../engine/orders';
import { canPlan, headroom } from './counsel';
import { sortCharacterOrders } from './orders';
import { expectedGold } from './orderPicker';

export const roles:Record<string,string> = {
  Scout:'scout_area', Watchman:'guard', Instructor:'train_troops', Scholar:'prentice_magery',
};
export function repeatable(order:Order) {
  return [...Object.values(roles),'influence_up','defend','scout_hex','scout_character','recruit'].includes(order.code)
    || (order.code==='cast_spell' && order.params.practice===true);
}

export function repeating(state:GameState,order:Order) {
  const plan=state.routines?.[order.characterId];
  return plan?.role==='Repeat' && plan.orders.some(o=>o.code===order.code && JSON.stringify(o.params)===JSON.stringify(order.params));
}

export function setRepeat(state:GameState,order:Order,on:boolean) {
  const id=order.characterId;
  const plans=state.routines??={};
  if (on && !repeatable(order)) return;
  const plan=plans[id];
  if (!on && plan?.role!=='Repeat') return;
  const orders=plan?.role==='Repeat'?plan.orders.filter(o=>o.code!==order.code):[];
  if(on) orders.push(structuredClone(order));
  if(orders.length) plans[id]={role:'Repeat',orders};
  else delete plans[id];
  if(state.interruptedOrders) delete state.interruptedOrders[id];
}

export function prepareRoutines(state:GameState, rules:RulesConfig, registry:OrderRegistry) {
  const stopped:string[]=[];
  delete state.interruptedOrders;
  if (!state.routines || state.gameOver) return stopped;
  for (const [id,plan] of Object.entries(state.routines)) {
    let draft=state.pendingOrders;
    const valid=plan.orders.length && plan.orders.every(order=>{
      const before={...state,pendingOrders:draft};
      if (order.code==='influence_up' && (state.pcs[String(order.params.pcId)]?.loyalty??100)>=100) return false;
      if (order.characterId!==id || !repeatable(order) || !canPlan(before,rules,registry,order)) return false;
      draft=sortCharacterOrders([...draft,structuredClone(order)],id,registry);
      const after={...state,pendingOrders:draft};
      return expectedGold(after,rules,registry).gold>=expectedGold(before,rules,registry).gold || headroom(after,rules,registry)>=0;
    });
    if (valid) state.pendingOrders=draft;
    else {
      stopped.push(state.characters[id]?.name ?? id);
      (state.interruptedOrders??={})[id]=plan.orders.map(o=>o.code);
      delete state.routines[id];
    }
  }
  return stopped;
}