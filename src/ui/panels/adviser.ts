import type { GameUi } from '../context';
import { Tour,type TourHost } from '../tutorial/tutorial';
import { tutorialSteps } from '../tutorial/steps';
import { h } from './dom';
import './adviser.css';

/** The map stays clear until the player explicitly requests the full tutorial. */
export class Adviser {
  readonly root=h('aside','adviser');
  private readonly bubble=h('div','advice-bubble');
  private readonly resize:ResizeObserver;
  private tour?:Tour;
  constructor(host:HTMLElement,private ui:GameUi,private actions:Pick<TourHost,'openTab'|'showPanel'|'alliedPlans'|'letter'>){
    this.root.hidden=true;
    this.root.append(this.bubble);
    host.append(this.root);
    this.root.addEventListener('keydown',e=>{
      if(this.tour?.key(e)) e.preventDefault();
      e.stopPropagation();
    });
    this.root.addEventListener('wheel',e=>e.stopPropagation(),{passive:true});
    this.resize=new ResizeObserver(()=>{
      this.root.style.setProperty('--advice-wide',Math.max(175,Math.min(440,host.clientWidth-140))+'px');
      this.root.style.setProperty('--advice-height',Math.max(90,host.clientHeight-112)+'px');
    });
    this.resize.observe(host);
  }
  startTour(){
    this.tour?.end(false);
    this.root.hidden=false;
    this.root.classList.add('touring');
    this.tour=new Tour({
      ...this.actions,ui:this.ui,scope:this.root.ownerDocument.body,
      rerender:()=>this.tour?.render(this.bubble),
      ended:()=>{delete this.tour;this.root.hidden=true;this.root.classList.remove('touring');},
    },tutorialSteps(this.ui.state,this.ui.rules));
    this.tour.render(this.bubble);
  }
  destroy(){
    this.tour?.end(false);
    this.resize.disconnect();
    this.root.remove();
  }
}