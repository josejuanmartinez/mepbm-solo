import type { GameState } from '../../engine/types';
import { capitalOf } from '../../engine/state';
import { drawSprite, pcArchitecture, pcSprite, rand } from '../map/sprites';
import { calendar } from '../../engine/calendar';
import { h } from '../panels/dom';
import { motion } from '../logic/motion';
import './turnCard.css';

/** A seeded mountain pass with the current capital on the nearer ridge. */
function dawn(state: GameState, land: string) {
  const canvas = h('canvas','tc-ridges');
  canvas.width = 480;
  canvas.height = 140;
  canvas.setAttribute('aria-hidden','true');
  const ctx = canvas.getContext('2d')!;
  const random = rand(state.turn*113+state.playerNationId.split('').reduce((n,c)=>n*31+c.charCodeAt(0),0));
  // Thin, sunlit shelves of cloud behind the peaks.
  for (let i=0;i<24;i++) {
    const x = random()*500-20, y = 4+random()*42;
    for (let j=0;j<4;j++) {
      ctx.fillStyle = j===3 ? '#ffdb9777' : '#fca77b38';
      ctx.fillRect(Math.floor(x+random()*19),Math.floor(y+j),Math.floor(6+random()*52),1);
    }
  }
  for (const [layer,color] of [land+'aa','#322b43bd','#171728'].entries()) {
    ctx.fillStyle = color;
    let noise = 0;
    for (let x=0;x<480;x++) {
      noise = noise*.92+random()*4-2;
      const y = Math.round(68+layer*21-Math.abs(x-240)*.19+noise+7*Math.sin(x/22+layer));
      ctx.fillRect(x,y,1,140-y);
      if (layer===0) {
        ctx.fillStyle = '#ffdbab68';
        ctx.fillRect(x,y,1,Math.max(1,Math.floor(7-noise*.7-4*Math.sin(x/22))));
        ctx.fillStyle = color;
      }
      if (layer===2 && random()<.24) {
        const height = 4+Math.floor(random()*15);
        for (let j=0;j<height;j++) {
          const w = Math.floor(j/5);
          ctx.fillRect(x-w,y-height+j,w*2+1,1);
        }
      }
    }
  }
  const cap = capitalOf(state,state.playerNationId);
  const nation = state.nations[state.playerNationId];
  if (cap && nation) {
    ctx.imageSmoothingEnabled=false;
    const style = pcArchitecture(state.scenarioId,nation.id);
    ctx.fillStyle = '#171728';
    for (let x=22;x<143;x++) {
      const y = 82 + Math.floor(Math.max(0,Math.abs(x-85)-33)*.6+random()*3);
      ctx.fillRect(x,y,1,140-y);
    }
    drawSprite(ctx,pcSprite(cap.size,cap.fortification,nation.color,false,34,style),85,61,44);
  }
  return canvas;
}

/** Sky and land colours of each season for the new-turn card. */
const SKY: Record<string, [string, string, string]> = {
  Spring: ['#2b3f6e', '#f0a35c', '#3f6a33'],
  Summer: ['#24508a', '#ffd06a', '#5d7f2e'],
  Autumn: ['#3a2c55', '#ef7f3c', '#7a5426'],
  Winter: ['#1d2a44', '#c9d7f0', '#d9e2ea'],
};

/**
 * The cinematic opening of a new turn: letterbox bars close in, the sun rises over the season's
 * land and "Turn N" with the season and year is stamped on. Click, a key or ~2.8 s ends it.
 */
export function playTurnCard(host: HTMLElement, state: GameState): Promise<void> {
  const { season, year } = calendar(state);
  const [sky, sun, land] = SKY[season] ?? SKY.Spring!;
  const card = h('div', 'turn-card',
    h('div', 'tc-sky'), h('div','tc-stars'), h('div', 'tc-sun'), dawn(state,land),
    h('div','tc-flight', ...[0,1,2,3,4].map(() => h('i'))),
    h('div', 'tc-bar top'), h('div', 'tc-bar bottom'),
    h('div', 'tc-text', h('small', '', capitalOf(state,state.playerNationId)?.name ?? 'A new dawn'), h('strong', '', 'Turn ' + state.turn), h('span', '', season + ' ' + year)));
  card.style.setProperty('--sky', sky);
  card.style.setProperty('--sun', sun);
  card.setAttribute('role', 'status');
  card.setAttribute('aria-label', 'Turn ' + state.turn + ', ' + season + ' ' + year);
  if (motion.matches) card.classList.add('still');
  host.append(card);
  return new Promise((resolve) => {
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      window.removeEventListener('keydown', end, true);
      card.classList.add('leaving');
      setTimeout(() => { card.remove(); resolve(); }, 350);
    };
    card.addEventListener('pointerdown', end);
    window.addEventListener('keydown', end, true);
    setTimeout(end, motion.matches ? 1400 : 2800);
  });
}
