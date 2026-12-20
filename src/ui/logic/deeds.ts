import type { Order } from '../../engine/types';
import type { GameUi } from '../context';
import { canAct,orderProgress,ordersSummary,type SummaryRow } from './orders';
import { canPlan,counsel } from './counsel';
import { probeOrder } from './orderPicker';

/** One theme per opening turn for the Council's to-do list (basic to advanced). */
export const chapters=['Organize the realm','Develop your characters','Strengthen your nation','Gather intelligence','Choose your strategy'];
export function roster(rows:SummaryRow[]) {
  const active=rows.filter(r=>canAct(r.character));
  const progress=orderProgress(rows);
  const slots=active.reduce((n,r)=>n+r.slots,0);
  const idle=active.filter(r=>!r.orders.length).length;
  return {...progress,active,slots,idle,used:slots-progress.missing};
}

export function planning(ui:GameUi) {
  const {state,rules,registry}=ui;
  const rows=ordersSummary(state,registry,rules);
  const progress=roster(rows);
  const id=state.playerNationId;
  const realm=state.gameOver?[]:counsel(state,rules,registry,rows,null,null,true);
  const lessons=[
    ['train_troops','guard','scout_area','prentice_magery'],
    ['research_spell','prentice_magery','guard','scout_character'],
    ['train_troops','recruit','fortify_pc','pick_up_food'],
    ['scout_area','scout_hex','scout_character','guard'],
    ['find_artifact','research_spell','train_troops','scout_area']
  ][Math.min(4,state.turn-1)]!;
  const candidates=new Map<string,Order>();
  if(!state.gameOver) {
    for(const tip of realm) if(tip.order) candidates.set(tip.order.code,tip.order);
    const visible=ui.visible();
    const assigned=new Set<string>();
    for(const code of lessons) {
      if(candidates.has(code)||state.pendingOrders.some(o=>o.code===code)) continue;
      const info=registry.info(code,rules);
      if(!info) continue;
      const rank=info.requiredRank?.kind;
      const score=(r:SummaryRow)=>(assigned.has(r.character.id)?-101:0)+(rank?r.character.ranks[rank]:0);
      for(const row of [...progress.active].sort((a,b)=>score(b)-score(a))) {
        if(row.orders.length>=row.slots) continue;
        const character=row.character;
        const probe=probeOrder({state,nationId:id,character,visible,orderCode:code,rules},rules,registry,info,{});
        const order={characterId:character.id,code,params:probe.params};
        if(probe.reason || !canPlan(state,rules,registry,order))continue;
        candidates.set(code,order);
        assigned.add(character.id);
        break;
      }
    }
  }
  const tasks=lessons.flatMap(code=>candidates.get(code)??[]);
  return {progress,realm,tasks};
}
/** An order one of the player's characters can give now for any of `codes` (in that preference), or null.
 *  Characters with free slots and the highest rank for the order are tried first. `extra` presets params. */
export function planOrder(ui:GameUi,codes:string[],extra:Record<string,string>={}):Order|null {
  const {state,rules,registry}=ui;
  const rows=ordersSummary(state,registry,rules).filter(r=>canAct(r.character)&&r.orders.length<r.slots);
  const visible=ui.visible();
  for(const code of codes) {
    if(state.pendingOrders.some(o=>o.code===code))continue;
    const info=registry.info(code,rules);
    if(!info)continue;
    const rank=info.requiredRank?.kind;
    for(const row of [...rows].sort((a,b)=>(rank?b.character.ranks[rank]-a.character.ranks[rank]:0))) {
      const character=row.character;
      const probe=probeOrder({state,nationId:state.playerNationId,character,visible,orderCode:code,rules},rules,registry,info,{...extra});
      const order={characterId:character.id,code,params:{...probe.params,...extra}};
      if(probe.reason||!canPlan(state,rules,registry,order))continue;
      return order;
    }
  }
  return null;
}
