import {button,h} from './dom';
import {icon} from '../icons';
import {councilLevel} from '../logic/councilLevel';
import {layoutRect,layoutViewport} from '../fitScreen';

/**
 * The Council: one small popup on the map, always there, that can be minimized.
 * Top: the animated council chamber (the speaker is whoever the next suggestion is for).
 * Then this turn's to-do list, basic to advanced (suggestions only; follow them or not).
 * Then the live "Show me how" steps, then the realm's order progress (who still needs orders).
 */
/** How long the map shows the minimized Council before it opens by itself, in ms. */
const OPEN_DELAY = 2500;
/** A slow frame (the first map drawing) counts for no more than this, so the delay is really seen. */
const FRAME_CAP = 50;

export class CouncilDock {
  readonly root=h('aside','council-dock');
  private readonly fold:HTMLButtonElement;
  private readonly title=h('span','dock-title','Council');
  private readonly bar=h('span','dock-xp-fill');
  private readonly xp=h('div','dock-xp',this.bar);
  private shownLevel=0;
  private readonly scene=h('button','dock-scene');
  private readonly todo=h('ol','dock-todo');
  /** Items just completed play their exit here, outside the list that re-renders. */
  private readonly cleared=h('ol','dock-todo dock-cleared');
  private readonly guide=h('div','dock-guide');
  private readonly realm=h('section','dock-realm');
  private readonly stage=h('div','dock-stage');
  /** Set by the game: reset the Council level (asks first). */
  onReset:()=>void=()=>{};

  constructor(host:HTMLElement, visit:()=>void){
    this.scene.type='button';
    this.scene.onclick=visit;
    this.scene.title='Open the Council Room: victory objectives';
    this.scene.setAttribute('aria-label',this.scene.title);
    this.fold=button('','dock-fold',()=>this.setCompact(!this.root.classList.contains('compact')));
    const reset=button(icon('eraser'),'dock-reset',()=>this.onReset(),'Reset the Council to level 1');
    reset.setAttribute('aria-label','Reset the Council to level 1');
    this.root.setAttribute('aria-label','Council');
    this.root.append(h('header','dock-head',this.title,reset,this.fold),this.xp,this.stage);
    this.stage.append(this.scene,this.cleared,this.todo,this.guide,this.realm);
    for(const event of ['pointerdown','wheel','click','dblclick','contextmenu'])this.root.addEventListener(event,e=>e.stopPropagation());
    host.append(this.root);
    let compact=false;
    try { compact=localStorage.getItem('mepbm.council')==='min'; } catch { /* session only */ }
    this.setCompact(compact);
  }

  private spot:HTMLElement|null=null;
  private dismissSpot=()=>this.beacon(false);

  get compact(){ return this.root.classList.contains('compact'); }

  /** Start minimized; `beacon` opens it a moment after the map is in view. */
  prepareIntro(){ this.renderCompact(true); }

  /** Open the Council a moment after the map is in view, spotlit for two seconds unless `spotlight` is off. */
  beacon(on:boolean, spotlight=true){
    this.root.removeEventListener('pointerdown',this.dismissSpot,true);
    this.spot?.remove();
    this.spot=null;
    this.root.classList.remove('beaconed');
    if(!on)return;
    const shade=h('div','dock-shade');
    const hint=h('div','dock-help',h('div','',h('strong','','NEED HELP?'),
      h('span','','The council can guide you step-by-step!')));
    const spot=h('div','dock-spotlight');
    this.spot=spot;
    document.body.append(spot);
    shade.addEventListener('pointerdown',this.dismissSpot);
    this.root.addEventListener('pointerdown',this.dismissSpot,true);
    let remaining=2000, last:number|undefined, waited=0;
    // Follow the Council if it moves or resizes; the hole is cut with an even-odd clip path.
    const place=()=>{
      if(this.spot!==spot)return;
      const now=performance.now();
      if(document.hidden || !spot.getClientRects().length){
        last=undefined;
        waited=0;
        requestAnimationFrame(place);
        return;
      }
      if(!this.root.classList.contains('beaconed')){
        // Let the player see the minimized panel before drawing attention to it.
        if(last!==undefined)waited+=Math.min(now-last,FRAME_CAP);
        last=now;
        if(waited<OPEN_DELAY){
          requestAnimationFrame(place);
          return;
        }
        this.renderCompact(false);
        if(!spotlight)return this.beacon(false);
        this.root.classList.add('beaconed');
        spot.append(shade,hint);
      }
      if(last!==undefined)remaining-=now-last;
      if(remaining<=0)return this.beacon(false);
      last=now;
      const r=layoutRect(this.root), v=layoutViewport(), pad=6;
      const l=r.left-pad, t=r.top-pad, rr=r.right+pad, b=r.bottom+pad;
      hint.style.left=`${rr+12}px`;
      hint.style.top=`${t+24}px`;
      shade.style.clipPath=`path(evenodd, "M0 0H${v.width}V${v.height}H0Z M${l} ${t}H${rr}V${b}H${l}Z")`;
      requestAnimationFrame(place);
    };
    place();
  }

  /** Where the step-by-step order guide lives. */
  get guideHost(){return this.guide;}

  /** The animated council chamber at the top. */
  setScene(canvas:HTMLCanvasElement){
    this.scene.replaceChildren(canvas);
  }

  /** The to-do items, basic to advanced. */
  setTodo(items:HTMLElement[]){
    this.todo.replaceChildren(...items);
    this.todo.hidden=!items.length;
  }

  /** Play the "done" exit on a completed item: it turns green, flashes and folds away. */
  celebrate(item:HTMLElement){
    if(!this.compact)this.beacon(false);
    const ghost=item.cloneNode(true) as HTMLElement;
    ghost.querySelectorAll('button').forEach(b=>b.remove());
    ghost.classList.add('done','todo-cleared');
    ghost.removeAttribute('title');
    const mark=ghost.querySelector('.todo-mark');
    if(mark)mark.textContent='\u2714';
    this.cleared.append(ghost);
    this.stage.scrollTo({top:0});
    ghost.addEventListener('animationend',e=>{ if(e.animationName==='todo-clear')ghost.remove(); });
    setTimeout(()=>ghost.remove(),2500);
  }

  /** "Council · Level X" and the bar to the next level; a new level plays a burst over the chamber. */
  setXp(xp:number){
    const {level,into,need}=councilLevel(xp);
    this.title.textContent='Council / Level '+level;
    this.bar.style.width=Math.round(100*into/need)+'%';
    this.xp.title=into+' / '+need+' suggestions to level '+(level+1);
    const up=this.shownLevel>0 && level>this.shownLevel;
    this.shownLevel=level;
    if(!up)return false;
    this.root.classList.remove('leveled');
    void this.root.offsetWidth;
    this.root.classList.add('leveled');
    const burst=h('div','dock-levelup',h('small','','Council'),h('strong','','Level '+level));
    this.root.append(burst);
    setTimeout(()=>{burst.remove();this.root.classList.remove('leveled');},2600);
    return true;
  }

  /** After a reset: the next setXp draws the new level without a level-up burst. */
  resetLevel(){
    this.shownLevel=0;
  }

  /** The realm's order progress, shown below the to-do list. */
  setRealm(content:HTMLElement){
    if(content.parentElement!==this.realm)this.realm.replaceChildren(content);
  }

  show(){
    this.root.hidden=false;
    this.setCompact(false);
  }

  toggle(){
    this.setCompact(!this.root.classList.contains('compact'));
  }

  setCompact(compact:boolean){
    this.renderCompact(compact);
    try { localStorage.setItem('mepbm.council',compact?'min':'open'); } catch { /* session only */ }
  }

  private renderCompact(compact:boolean){
    this.root.classList.toggle('compact',compact);
    this.fold.replaceChildren(compact?'Show':icon('close'));
    this.fold.title=compact?'Show the Council':'Close the Council';
    this.fold.setAttribute('aria-label',this.fold.title);
    this.fold.setAttribute('aria-expanded',String(!compact));
  }
}
