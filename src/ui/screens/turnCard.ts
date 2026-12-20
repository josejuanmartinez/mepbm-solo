import type { GameState } from '../../engine/types';
import { calendar } from '../../engine/calendar';
import { h } from '../panels/dom';
import { motion } from '../logic/motion';
import './turnCard.css';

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
    h('div', 'tc-sky'), h('div', 'tc-sun'), h('div', 'tc-hills'), h('div', 'tc-land'),
    h('div', 'tc-bar top'), h('div', 'tc-bar bottom'),
    h('div', 'tc-text', h('small', '', 'A new dawn'), h('strong', '', 'Turn ' + state.turn), h('span', '', season + ' ' + year)));
  card.style.setProperty('--sky', sky);
  card.style.setProperty('--sun', sun);
  card.style.setProperty('--land', land);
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
