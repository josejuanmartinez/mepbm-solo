import type { GameState } from '../../engine/types';
import { capitalOf } from '../../engine/state';
import { calendar } from '../../engine/calendar';
import { nationBadge } from '../heraldry';
import { h } from '../panels/dom';
import { motion } from '../logic/motion';
import { pcArchitecture } from '../map/sprites';
import { applyMotif } from '../theme/motifs';
import { paintTurn } from './cinematic';
import './turnCard.css';

function chapter(host:HTMLElement,state:GameState,dawn:boolean) {
  const {season,year}=calendar(state);
  const nation=state.nations[state.playerNationId]!;
  const place=capitalOf(state,nation.id)?.name ?? nation.name;
  const canvas=h('canvas','tc-pass');
  canvas.setAttribute('aria-hidden','true');
  const paint=paintTurn(canvas,state,dawn);
  const length=dawn?2400:1700;
  const title='Turn '+state.turn;
  const card=h('div','turn-card '+(dawn?'tc-dawn':'turn-resolving'),
    canvas,h('div','tc-inscription',
      dawn?h('small','',place):h('div','tc-wax',nationBadge(nation.color,nation.id,state.scenarioId)),
      h('strong','',dawn?title:'Orders sealed'),
      h('div','tc-knot','\u2726'),
      h('span','',dawn?season+' of '+year:nation.name+'  \u00b7  '+title)));
  card.style.setProperty('--livery',nation.color);
  applyMotif(card,nation.id,state.scenarioId,pcArchitecture(state.scenarioId,nation.id));
  card.setAttribute('role','status');
  const still=motion.matches;
  if(still) card.classList.add('still');
  host.append(card);
  const start=performance.now();
  let frame=0,last=-100;
  const tick=(now:number)=>{
    if(!card.isConnected) return;
    if(now-last>=50) {
      if(still) paint(1,1);
      else paint((now-start)/1000,(now-start)/length);
      last=now;
    }
    if(!still) frame=requestAnimationFrame(tick);
  };
  tick(start);
  let timer=0;
  let finish:()=>void;
  const ready=new Promise<void>(resolve=>{
    finish=()=>{
      window.clearTimeout(timer);
      window.removeEventListener('keydown',skip,true);
      card.removeEventListener('pointerdown',skip);
      resolve();
    };
    function skip(e:Event) {
      if(e instanceof KeyboardEvent && e.repeat) return;
      e.stopPropagation();
      e.preventDefault();
      finish();
    }
    card.addEventListener('pointerdown',skip);
    window.addEventListener('keydown',skip,true);
    timer=window.setTimeout(finish,still?(dawn?1400:450):length);
  });
  let closing: Promise<void> | undefined;
  async function close() {
    finish();
    if (!still && !motion.matches && card.isConnected) {
      // A skip during the entrance should fade from the current opacity.
      const opacity = getComputedStyle(card).opacity;
      const fade = card.animate([{ opacity }, { opacity: '0' }],
        { duration: 270, easing: 'ease-in-out', fill: 'forwards' });
      await fade.finished.catch(() => {});
    }
    cancelAnimationFrame(frame);
    card.remove();
  }
  return {ready, hide: () => closing ??= close()};
}

export function showTurnResolution(state:GameState) {
  return chapter(document.body,state,false);
}

export async function playTurnCard(host:HTMLElement,state:GameState):Promise<void> {
  const scene=chapter(host,state,true);
  await scene.ready;
  await scene.hide();
}
