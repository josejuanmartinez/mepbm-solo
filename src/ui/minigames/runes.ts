/** Rune Weaving: stones light up in order; touch them in the same order. */
import type { Game } from './arena';
import { h } from '../panels/dom';
import { chime } from '../sound';

/** Strokes of six runes on a 5x7 grid. */
export const RUNES = [
  ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'], ['..#..', '.###.', '#.#.#', '..#..', '..#..', '..#..', '..#..'],
  ['#....', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#....'], ['#...#', '.#.#.', '..#..', '..#..', '..#..', '.#.#.', '#...#'],
  ['###..', '#..#.', '#...#', '#..#.', '###..', '#....', '#....'], ['..#..', '.#.#.', '#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  ['#..#.', '#..#.', '####.', '#..#.', '#..##', '#..#.', '#....'], ['..#..', '..##.', '..#.#', '..##.', '..#..', '..#..', '.###.'],
] as const;

export function runeArt(i: number, color = '#ffe9a8', px = 4): HTMLCanvasElement {
  const c = h('canvas', 'mg-rune'), ctx = c.getContext('2d') as CanvasRenderingContext2D | null;
  c.width = 5; c.height = 7; c.style.width = 5 * px + 'px'; c.style.height = 7 * px + 'px';
  if (ctx) { ctx.fillStyle = color; RUNES[i % RUNES.length]!.forEach((row, y) => [...row].forEach((p, x) => { if (p === '#') ctx.fillRect(x, y, 1, 1); })); }
  return c;
}
const HUES = [8, 45, 120, 175, 225, 285], NAMES = ['red', 'gold', 'green', 'teal', 'blue', 'violet'];

export function runeGame(spell: string, difficulty: 'easy' | 'average' | 'hard', percent: number): Game {
  const first = { easy: 3, average: 4, hard: 5 }[difficulty];
  return {
    title: 'Rune Weaving', glyph: 'mage',
    how: ['The stones light up one after another. Remember the order.', 'Then touch them in the same order (keys 1-6 also work).', `Three weaves of ${first}, ${first + 1} and ${first + 2} runes. ${spell} is ${difficulty === 'easy' ? 'an easy' : difficulty === 'average' ? 'an average' : 'a hard'} spell.`],
    prize: `Up to +${percent}% chance to learn ${spell}`,
    reward: (s) => (Math.round(percent * s) ? `+${Math.round(percent * s)}% chance to learn ${spell}` : 'No bonus. The research goes ahead as usual.'),
    async play(st) {
      const ring = h('div', 'mg-runes');
      st.el.append(ring);
      let touched: ((i: number) => void) | null = null;
      const stones = HUES.map((hue, i) => {
        const b = h('button', 'mg-stone no-sfx', runeArt(i, `hsl(${hue} 90% 78%)`, 6), h('kbd', '', String(i + 1)));
        b.type = 'button'; b.style.setProperty('--h', String(hue)); b.setAttribute('aria-label', `${NAMES[i]} rune`);
        b.addEventListener('click', () => touched?.(i));
        return b;
      });
      ring.append(...stones);
      ring.closest('.mg')?.addEventListener('keydown', (e) => { const n = Number((e as KeyboardEvent).key); if (n >= 1 && n <= 6) touched?.(n - 1); });
      const flash = async (i: number, ms: number) => { stones[i]!.classList.add('lit'); chime(i); await st.wait(ms); stones[i]!.classList.remove('lit'); };
      const rounds: (boolean | null)[] = [null, null, null];
      for (let r = 0; r < 3; r++) {
        st.tally(rounds);
        const song: number[] = [];
        while (song.length < first + r) { const i = Math.floor(st.rand() * 6); if (i !== song.at(-1)) song.push(i); }
        st.say('Watch the stones...');
        ring.classList.add('watch');
        await st.wait(900);
        for (const i of song) { await flash(i, 430); await st.wait(130); }
        ring.classList.remove('watch');
        st.say('Your turn.');
        stones[0]!.focus({ preventScroll: true });
        let ok = true;
        for (let n = 0; n < song.length && ok; n++) {
          const i = await new Promise<number>((done) => { touched = done; });
          touched = null;
          ok = i === song[n];
          void flash(i, 160);
          if (ok) st.say('Your turn. ' + '\u25c6'.repeat(n + 1) + '\u25c7'.repeat(song.length - n - 1));
          else { stones[song[n]!]!.classList.add('missed'); setTimeout(() => stones[song[n]!]!.classList.remove('missed'), 1300); }
        }
        rounds[r] = ok;
        st.tally(rounds);
        st.say(ok ? st.pick(['The runes hum in tune.', 'Sparks! The good kind.', 'The weave holds.']) : st.pick(['The weave unravels. Your sleeve is smoking slightly.', 'Wrong rune. Somewhere, a frog appears.', 'A soft pop, and a smell of burnt toast.']), ok ? 'good' : 'bad');
        await st.wait(1500);
      }
      const wins = rounds.filter(Boolean).length;
      return { score: wins / 3, line: ['The frog is keeping you company, at least.', 'One weave holds. It is a start.', 'Two good weaves. The candles burn blue.', 'A perfect weave! The books applaud, which is unsettling.'][wins]! };
    },
  };
}
