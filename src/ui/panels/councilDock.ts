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

  /** Beginning of a game: ring the popup and point at it ("Start here") until the player uses it. */
  private spot:HTMLElement|null=null;
  /**
   * "Start here": dims the whole screen except the Council, with a note beside it, until the
   * player clicks "Got it", clicks the dimmed screen, or uses the Council.
   */
  beacon(on:boolean){
    this.spot?.remove();
    this.spot=null;
    this.root.classList.toggle('beaconed',on);
    if(!on)return;
    if(this.root.classList.contains('compact'))this.setCompact(false);
    const shade=h('div','dock-shade');
    const tag=h('div','dock-beacon',h('strong','','Help needed?'),h('span','','Your Council suggests what to do, turn by turn, to steer your nation.'),
      h('span','dock-beacon-hint','Experienced player instead? Close the Council with ',h('b','','X'),' and it stays out of your way.'),
      button('Got it','btn primary dock-beacon-ok',()=>this.beacon(false)));
    tag.setAttribute('role','note');
    const spot=h('div','dock-spotlight',shade,tag);
    this.spot=spot;
    document.body.append(spot);
    shade.addEventListener('pointerdown',()=>this.beacon(false));
    const off=()=>{this.beacon(false);this.root.removeEventListener('pointerdown',off,true);};
    this.root.addEventListener('pointerdown',off,true);
    // Follow the Council if it moves or resizes; the hole is cut with an even-odd clip path.
    const place=()=>{
      if(this.spot!==spot)return;
      const r=layoutRect(this.root), v=layoutViewport(), pad=6;
      const l=r.left-pad, t=r.top-pad, rr=r.right+pad, b=r.bottom+pad;
      shade.style.clipPath=`path(evenodd, "M0 0H${v.width}V${v.height}H0Z M${l} ${t}H${rr}V${b}H${l}Z")`;
      tag.style.left=`${rr+14}px`;
      tag.style.top=`${t+40}px`;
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
    this.beacon(false);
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
    this.root.classList.toggle('compact',compact);
    this.fold.replaceChildren(compact?'Show':icon('close'));
    this.fold.title=compact?'Show the Council':'Close the Council';
    this.fold.setAttribute('aria-label',this.fold.title);
    this.fold.setAttribute('aria-expanded',String(!compact));
    try { localStorage.setItem('mepbm.council',compact?'min':'open'); } catch { /* session only */ }
  }
}
