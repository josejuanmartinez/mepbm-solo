/** Hot and Cold: dig a small field of hexes, warmer means nearer. */
import type { Game } from './arena';
import { h } from '../panels/dom';
import { sfx } from '../sound';

const COLS = 7, ROWS = 5, TRIES = 5;
const HEAT = [['Here!', '#ffe27a'], ['Burning', '#ff6b3a'], ['Hot', '#f0a03c'], ['Warm', '#c9b46a'], ['Cool', '#6fa6b8'], ['Cold', '#5673b8']] as const;
const JUNK = ['One old boot. Left foot.', 'A very surprised mole.', 'A spoon. Somebody will have missed it.', 'A worm, who takes it personally.', 'Half a pie. Best not.', 'Another hole. Somebody dug here before you.'];
const cube = (c: number, r: number) => { const q = c - (r - (r & 1)) / 2; return [q, r, -q - r] as const; };
export const gap = (a: number, b: number): number => {
  const x = cube(a % COLS, Math.floor(a / COLS)), y = cube(b % COLS, Math.floor(b / COLS));
  return Math.max(...x.map((v, i) => Math.abs(v - y[i]!)));
};

export function digGame(mage: number, percent: number): Game {
  const nudges = mage >= 60 ? 2 : mage >= 30 ? 1 : 0;
  return {
    title: 'Hot and Cold', glyph: 'chest',
    how: [`Something tugs at your staff from under one of these hexes. You have ${TRIES} digs.`, 'Each hole tells you how near you are: cold, cool, warm, hot, burning.', ...(nudges ? [`Mage rank ${mage}: your first ${nudges > 1 ? 'two digs also show' : 'dig also shows'} the direction.`] : [])],
    prize: `Up to +${percent}% chance to find an artifact here, if there is one`,
    reward: (s) => (Math.round(percent * s) ? `+${Math.round(percent * s)}% on this turn's search` : 'No bonus. The search goes ahead as usual.'),
    async play(st) {
      const goal = Math.floor(st.rand() * COLS * ROWS), field = h('div', 'mg-dig'), junk = st.shuffle(JUNK);
      st.el.append(field);
      let dig: ((i: number) => void) | null = null;
      const cells = Array.from({ length: COLS * ROWS }, (_, i) => {
        const b = h('button', 'mg-hex no-sfx', h('i', ''), h('span', ''));
        b.type = 'button';
        b.setAttribute('aria-label', `Row ${Math.floor(i / COLS) + 1}, hex ${(i % COLS) + 1}`);
        b.style.setProperty('--shade', String((i * 7) % 5));
        b.addEventListener('click', () => { if (!b.classList.contains('dug')) dig?.(i); });
        b.addEventListener('keydown', (e) => {
          const to = { ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i - COLS, ArrowDown: i + COLS }[e.key];
          if (to !== undefined) { e.preventDefault(); cells[to]?.focus(); }
        });
        return b;
      });
      for (let r = 0; r < ROWS; r++) field.append(h('div', 'mg-row' + (r % 2 ? ' odd' : ''), ...cells.slice(r * COLS, (r + 1) * COLS)));
      st.say('Pick a hex to dig.');
      cells[Math.floor((COLS * ROWS) / 2)]!.focus({ preventScroll: true });
      let best = 9;
      const left: (boolean | null)[] = Array.from({ length: TRIES }, () => null);
      st.tally(left);
      for (let n = 0; n < TRIES; n++) {
        const at = await new Promise<number>((r) => { dig = r; });
        dig = null;
        const d = gap(at, goal), [word, color] = HEAT[Math.min(d, HEAT.length - 1)]!, cell = cells[at]!;
        best = Math.min(best, d);
        cell.classList.add('dug');
        cell.style.setProperty('--heat', color);
        cell.lastElementChild!.textContent = word;
        if (d === 0) {
          cell.classList.add('found');
          left[n] = true;
          st.tally(left);
          sfx('done');
          st.say('The earth hums. This is the place.', 'good');
          await st.wait(1700);
          return { score: 1 - n * .05, line: n ? `Found it in ${n + 1} digs. You know just where to look.` : 'First try! People will say you cheated.' };
        }
        left[n] = false;
        st.tally(left);
        sfx('seal');
        const dc = (goal % COLS) + (Math.floor(goal / COLS) & 1) / 2 - (at % COLS) - (Math.floor(at / COLS) & 1) / 2, dr = Math.floor(goal / COLS) - Math.floor(at / COLS);
        const way = [dr < 0 ? 'north' : dr > 0 ? 'south' : '', dc < 0 ? 'west' : dc > 0 ? 'east' : ''].filter(Boolean).join('-');
        st.say(`${word}. ${junk[n]}` + (n < nudges ? ` Your staff leans ${way}.` : ''), d <= 2 ? 'good' : '');
      }
      cells[goal]!.classList.add('missed');
      await st.wait(1700);
      return best <= 1 ? { score: .5, line: 'So close! You were digging right beside it.' } : { score: best === 2 ? .25 : 0, line: 'Five fine holes, and a very cross farmer.' };
    },
  };
}
