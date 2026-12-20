import type { GameUi } from '../context';
import { motion } from '../logic/motion';
import { icon } from '../icons';
import { sortCharacterOrders } from '../logic/orders';
import { canPlan, counsel, type Counsel } from '../logic/counsel';
import type { SummaryRow } from '../logic/orders';
import { characterSprite, idlePose, unitLook } from '../map/sprites';
import { button, h } from './dom';
import { adviceText } from './adviceText';
import { appendValues } from './resultLine';
import { Tour, markTourSeen, tourSeen } from '../tutorial/tutorial';
import { tutorialSteps, type TourTab } from '../tutorial/steps';
import './adviser.css';

type Mode = 'Character' | 'Realm';
const roles: Record<string,string> = {
  elf:'Elven sage', dwarf:'Dwarven elder', orc:'Orc captain', woodsman:'Pathfinder',
  guard:'Steward', northman:'Northman', rider:'Marshal', ranger:'Ranger', highlander:'Chieftain',
  wizard:'Wizard', corsair:'Navigator', desert:'Caravan master', east:'War captain', shade:'Herald',
};
interface Actions {
  expenses(): void;
  choose(): void;
  fix(code: string): void;
  review(): void;
  encounter(): void;
  openTab(tab: TourTab): void;
  showPanel(side: 'left' | 'bottom'): void;
  alliedPlans(open: boolean): void;
  letter(hex: string | null): void;
}

export class Adviser {
  readonly root = h('aside','adviser');
  private readonly bubble = h('div','advice-bubble');
  private readonly portrait = h('canvas');
  private readonly toggle: HTMLButtonElement;
  private readonly key: string;
  private readonly resize: ResizeObserver;
  private readonly timer: number;
  private readonly role: string;
  private mode: Mode = 'Character';
  private open = true;
  private rows: SummaryRow[] = [];
  private hex: string | null = null;
  private signature = '';
  private queued?: Counsel;
  private tour?: Tour;

  constructor(host: HTMLElement, private ui: GameUi, private actions: Actions) {
    const {state} = ui;
    const id = state.playerNationId;
    const nation = state.nations[id]!;
    const look = unitLook(id,state.scenarioId);
    this.role = roles[look] ?? 'Counsellor';
    this.key = 'mepbm.adviser.v1';
    try {
      const saved = localStorage.getItem(this.key);
      if (saved) {
        const [mode,status] = saved.split('/');
        if (mode === 'Character' || mode === 'Realm') this.mode = mode;
        this.open = status !== 'quiet';

      }
    } catch { /* Local storage may be unavailable. */ }
    this.root.setAttribute('aria-label',nation.name + ' adviser');
    this.root.style.setProperty('--livery',nation.color);
    this.portrait.width = 24;
    this.portrait.height = 32;
    this.portrait.setAttribute('aria-hidden','true');
    this.toggle = button(this.portrait,'advice-portrait',() => this.setOpen(!this.open));
    this.toggle.append(h('span','advice-badge',icon('help','sm')));
    this.root.append(this.bubble,this.toggle);
    host.append(this.root);
    this.root.addEventListener('keydown',e => {
      if (this.tour?.key(e)) { e.preventDefault(); e.stopPropagation(); return; }
      if (e.key === 'Escape') { e.preventDefault(); this.setOpen(false); }
      e.stopPropagation();
    });
    this.root.addEventListener('wheel',e => e.stopPropagation(),{passive:true});
    const ctx = this.portrait.getContext('2d')!;
    let last = '';
    const draw = () => {
      if (document.hidden || this.root.hidden) return;
      const pose = motion.matches ? 'rest' : idlePose(Math.floor(performance.now()/230),id);
      if (pose === last) return;
      last = pose;
      ctx.clearRect(0,0,24,32);
      ctx.drawImage(characterSprite(nation.color,look,pose).canvas,0,0);
    };
    draw();
    this.timer = window.setInterval(draw,230);
    this.resize = new ResizeObserver(() => {
      const narrow = host.clientWidth < 670;
      this.root.classList.toggle('compact-adviser',narrow || host.clientHeight < 410);
      this.root.style.setProperty('--advice-width', Math.max(175, Math.min(300,host.clientWidth-24))+'px');
      // The tour explains with tables and lists: it takes more room when the map has it.
      this.root.style.setProperty('--advice-wide', Math.max(175, Math.min(440,host.clientWidth-260))+'px');
      this.root.style.setProperty('--advice-height', Math.max(90,host.clientHeight-112)+'px');
    });
    this.resize.observe(host);
  }

  destroy() {
    this.tour?.end(false);
    clearInterval(this.timer);
    this.resize.disconnect();
    this.root.remove();
  }

  update(rows: SummaryRow[], hex: string | null) {
    this.rows = rows;
    this.hex = hex;
    const {state} = this.ui;
    const selected = this.ui.selectedCharacterId();
    const signature = JSON.stringify([state.turn,selected,hex,state.pendingOrders]);
    if (signature === this.signature) return;
    delete this.queued;
    this.signature = signature;
    this.render();
  }

  /** The guided tour: the adviser narrates while the camera and highlights move. */
  startTour() {
    this.tour?.end(false);
    delete this.queued;
    this.open = true;
    this.root.classList.add('touring');
    this.tour = new Tour({
      ui: this.ui,
      scope: this.root.ownerDocument.body,
      openTab: tab => this.actions.openTab(tab),
      showPanel: side => this.actions.showPanel(side),
      alliedPlans: open => this.actions.alliedPlans(open),
      letter: hex => this.actions.letter(hex),
      rerender: () => this.render(),
      ended: () => { delete this.tour; this.root.classList.remove('touring'); this.render(); },
    }, tutorialSteps(this.ui.state,this.ui.rules));
    this.render();
  }

  private remember() {
    try { localStorage.setItem(this.key,this.mode + (this.open ? '/open' : '/quiet')); } catch { /* Session only */ }
  }

  private setOpen(open: boolean) {
    delete this.queued;
    this.open = open;
    this.remember();
    this.render();
    if (!open) this.toggle.focus({preventScroll:true});
  }

  private switchMode(mode: Mode) {
    this.mode = mode;
    delete this.queued;
    this.remember();
    this.render();
    this.bubble.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true});
  }

  private render() {
    const {state,rules} = this.ui;
    this.bubble.hidden = !this.open;
    this.toggle.setAttribute('aria-expanded',String(this.open));
    this.toggle.title = (this.open ? 'Quiet mode' : 'Ask for advice') + ' · ' + this.role;
    this.toggle.setAttribute('aria-label',this.toggle.title);
    if (!this.open) return;
    if (this.tour) { this.tour.render(this.bubble); return; }
    const close = button('×','advice-close',()=>this.setOpen(false),'Quiet mode until you click the portrait');
    close.setAttribute('aria-label','Quiet mode');
    const tabs = h('div','advice-tabs');
    this.bubble.replaceChildren(tabs);
    this.bubble.scrollTop = 0;
    // Until the tour question is answered, it is the only thing the adviser says: no tabs, no advice.
    if (!tourSeen() && state.turn === 1) {
      tabs.append(h('span','advice-tools',close));
      const skip = button('Skip','btn small',()=>{ markTourSeen('dismissed'); this.render(); });
      this.bubble.append(h('div','advice-offer',h('p','',icon('help','sm'),' New here? I can show you how everything works.'),
        button('Show me','btn small',()=>this.startTour()),skip));
      return;
    }
    const selected = state.characters[this.ui.selectedCharacterId() ?? ''];
    for (const mode of ['Character','Realm'] as const) {
      const glyph = {Character:'figure',Realm:'tower'} as const;
      const item = button(icon(glyph[mode]),'',()=>this.switchMode(mode));
      const label = mode==='Character' ? 'About '+(selected?.name ?? 'your characters') : mode;
      item.append(label);
      item.setAttribute('aria-label',label);
      item.setAttribute('aria-pressed',String(mode === this.mode));
      tabs.append(item);
    }
    const tour = button(icon('scroll','sm'),'advice-tour',()=>this.startTour(),'Guided tour of the game');
    tour.setAttribute('aria-label','Guided tour');
    tabs.append(h('span','advice-tools',tour,close));
    const tips = counsel(state,rules,this.ui.registry,this.rows,this.ui.selectedCharacterId(),this.hex,this.mode === 'Realm');
    const queued = this.queued?.order;
    if (queued) {
      const undo = button('Undo','advice-undo',()=>{
        this.ui.setPendingOrders(state.pendingOrders.filter(o=>o!==queued));
      });
      this.bubble.append(h('div','advice-confirm',icon('check','sm'),this.queued!.button+' added',undo));
    }
    if (!tips.length && !queued) this.bubble.append(h('p','',icon('check','sm'),' No urgent realm issues.'));
    for (const tip of tips) {
      const action = button(icon(tip.action==='plan'?'plus':['show','focus','select'].includes(tip.action)?'eye':'quill','sm'),'advice-action',()=>{
        switch (tip.action) {
          case 'focus': this.ui.selectCharacter(tip.target!,true); break;
          case 'select': this.mode = 'Character'; this.remember(); this.ui.selectCharacter(tip.target!,true); break;
          case 'show': this.ui.showHex(tip.target!,true); break;
          case 'fix': this.actions.fix(tip.target!); break;
          case 'plan': {
            const order = tip.order!;
            if (this.ui.selectedCharacterId() !== order.characterId || !canPlan(state,rules,this.ui.registry,order)) return;
            this.ui.map.cancelPick();
            this.ui.setPendingOrders(sortCharacterOrders([...state.pendingOrders,order],order.characterId,this.ui.registry));
            this.queued = tip;
            this.render();
            break;
          }
          default: this.actions[tip.action]();
        }
      });
      appendValues(action,tip.button);
      if (tip.action==='plan') action.setAttribute('aria-label','Add order '+tip.button);
      const reason = adviceText('p','',tip.body,rules);
      const row = h('div','advice-copy',icon(tip.glyph),h('div','',reason,action));
      row.title = tip.title;
      this.bubble.append(row);
    }
  }
}
