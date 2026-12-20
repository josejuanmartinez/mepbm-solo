import type { Order, RankKind } from '../../engine/types';
import type { GameUi } from '../context';
import { canPlan, counsel } from '../logic/counsel';
import { familyByCode } from '../logic/orderFamilies';
import { formatParamValue, orderProgress, ordersSummary, sortCharacterOrders } from '../logic/orders';
import { button, h } from './dom';

/** A short, opt-in walkthrough of the real order editor. It writes an order only when the player clicks Add. */
export class OrderGuide {
  private readonly popup=h('aside','order-guide');
  private active: {id:string; turn:number; requested?:Order; kind?:RankKind} | null=null;
  private target:HTMLElement | null=null;
  suggestion:Order | undefined;

  constructor(private ui:GameUi, host:HTMLElement, private review:()=>void) {
    this.popup.hidden=true;
    this.popup.setAttribute('aria-label','Council guidance');
    this.popup.setAttribute('aria-live','polite');
    for(const event of ['pointerdown','wheel','click']) this.popup.addEventListener(event,e=>e.stopPropagation());
    host.append(this.popup);
  }

  /** `kind`: with no requested order, prefer advice of this skill (the checklist's "orders to a commander"). */
  start(id:string,requested?:Order,kind?:RankKind) {
    this.stop();
    this.active={id,turn:this.ui.state.turn,...(requested?{requested}:{}),...(kind?{kind}:{})};
    this.ui.selectCharacter(id,true);
    this.popup.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true});
  }

  stop() {
    this.target?.classList.remove('guided-slot');
    this.target=null;
    this.active=null;
    this.suggestion=undefined;
    this.popup.hidden=true;
    this.popup.replaceChildren();
  }

  update(id:string|null,forms:HTMLElement) {
    const session=this.active;
    if(!session)return;
    const {state,rules,registry}=this.ui;
    if(id!==session.id || state.turn!==session.turn || state.gameOver)return this.stop();
    const rows=ordersSummary(state,registry,rules);
    const row=rows.find(r=>r.character.id===id);
    if(!row)return this.stop();
    const invalid=row.orders.findIndex(o=>o.errors.length);
    const index=invalid>=0?invalid:row.orders.length;
    const remaining=row.slots-row.orders.length;
    const focused=invalid>=0 || remaining>0;
    this.target=focused?forms.children[index] as HTMLElement:null;
    this.target?.classList.add('guided-slot');
    document.querySelectorAll('.quick-order.guided-slot').forEach(b=>b.classList.remove('guided-slot'));
    const done=button('Dismiss','guide-dismiss',()=>this.stop(),'Close guidance without changing orders');
    const footer=h('div','guide-actions');
    const title=h('strong','',row.character.name+' / '+row.orders.length+' of '+row.slots+' orders');
    const copy=h('p','');
    this.suggestion=undefined;
    let ring:HTMLElement|null=null;
    if(invalid>=0) {
      copy.textContent='Check slot '+(index+1)+'. '+row.orders[index]!.errors[0];
      footer.append(button('Check order','btn',()=>this.target?.scrollIntoView({block:'nearest'})));
    } else if(remaining>0) {
      const proposed=session.requested;
      const advice=counsel(state,rules,registry,rows,id,row.character.hex,false).filter(t=>t.action==='plan' && t.order?.characterId===id);
      const ofKind=session.kind?advice.find(t=>t.order && registry.info(t.order.code,rules)?.requiredRank?.kind===session.kind):undefined;
      const suggestion=proposed && canPlan(state,rules,registry,proposed)?proposed:(ofKind ?? advice[0])?.order;
      const family=suggestion && familyByCode.get(suggestion.code);
      if(family && suggestion)this.suggestion=suggestion;
      const name=family && suggestion?family.name+(Object.keys(family.modes).length>1?' / '+family.modes[suggestion.code]:''):'';
      // The shortcut button for the suggested order, ringed like the slot.
      const key=family?document.querySelector<HTMLButtonElement>('.quick-orders .quick-order[data-family="'+family.name+'"]'):null;
      key?.classList.add('guided-slot');
      ring=key;
      copy.textContent=(index?'Keep planning for '+row.character.name+'. ':'')+
        (name?'Click '+family!.name+' in the order buttons'+(Object.keys(family!.modes).length>1?', then pick '+family!.modes[suggestion!.code]:'')+'.':'Click any order button of a different type.');
      if(suggestion && name) {
        const why=advice.find(t=>t.order?.code===suggestion.code)?.body;
        if(why)copy.append(' '+why);
        const params=registry.info(suggestion.code,rules)?.params.filter(p=>suggestion.params[p.name]!==undefined)
          .map(p=>p.label+' '+formatParamValue(state,p,suggestion.params[p.name]!)).join(' / ');
        if(params)copy.append(' Suggested settings: '+params+'.');
      }
      if(suggestion && name) footer.append(button('Add '+family!.name,'btn primary',()=>{
        // The player's click: add exactly the suggested order (form and settings).
        this.ui.setPendingOrders(sortCharacterOrders([...this.ui.state.pendingOrders,suggestion],id,registry));
      }));
      else if(key) footer.append(button('Show button','btn primary',()=>key.scrollIntoView({block:'nearest'})));
    } else {
      const next=orderProgress(rows).unfinished.find(other=>other!==id);
      copy.textContent='All slots filled. Check the draft settings. Orders take effect when you seal the turn.';
      footer.append(next?button('Plan for '+state.characters[next]!.name,'btn primary',()=>this.start(next)):
        button('Review orders','btn primary',()=>{this.stop();this.review();}));
    }
    footer.append(done);
    this.popup.replaceChildren(title,copy,footer);
    this.popup.hidden=false;
    (ring ?? this.target)?.scrollIntoView({block:'nearest'});
  }
}