/** The encounter games: rune pairs (riddle), glints (site), prints (trail), three blows (guardian). */
import type { Game } from './arena';
import { h } from '../panels/dom';
import { chime, sfx } from '../sound';
import { motion } from '../logic/motion';
import { runeArt } from './runes';
import { backdrop, burst, troupe } from './actors';
import type { Character, GameState } from '../../engine/types';

/** Wrong answers a score reveals. */
export const hintsFor = (score: number, most: number): number => Math.min(most, Math.floor(score * most + .001));
const hintLine = (n: number, what: string) => (n ? `${n} ${what}${n > 1 ? 's' : ''} ruled out` : 'No hint this time. You can still answer.');

const PAIRS = 4, SLIPS = 5;
export function pairsGame(most: number): Game {
  return {
    title: 'The Lock of Pairs', glyph: 'book',
    how: ['The vault door has eight stones. Turn two at a time.', `Match the runes in pairs. After ${SLIPS} misses the lock jams.`, 'Two pairs rule out one wrong answer, all four rule out two.'],
    prize: `Rules out up to ${most} wrong answers`,
    reward: (s) => hintLine(hintsFor(s, most), 'wrong answer'),
    async play(st) {
      const deck = st.shuffle([0, 0, 1, 1, 2, 2, 3, 3]), wall = h('div', 'mg-pairs');
      st.el.append(wall);
      let turn: ((i: number) => void) | null = null;
      const tiles = deck.map((rune, i) => {
        const b = h('button', 'mg-tile no-sfx', runeArt(rune + 2, ['#ffe08a', '#8fe3d0', '#ff9f86', '#c9a8ff'][rune], 7));
        b.type = 'button';
        b.setAttribute('aria-label', `Stone ${i + 1}`);
        b.addEventListener('click', () => { if (!b.classList.contains('up')) turn?.(i); });
        return b;
      });
      wall.append(...tiles);
      wall.closest('.mg')?.addEventListener('keydown', (e) => { const n = Number((e as KeyboardEvent).key); if (n >= 1 && n <= 8) tiles[n - 1]!.click(); });
      tiles[0]!.focus({ preventScroll: true });
      let found = 0, slips = 0;
      const one = async () => { const i = await new Promise<number>((r) => { turn = r; }); turn = null; tiles[i]!.classList.add('up'); chime(deck[i]!); return i; };
      while (found < PAIRS && slips < SLIPS) {
        st.say(`Turn two stones. Pairs ${found} of ${PAIRS}, misses ${slips} of ${SLIPS}.`);
        const a = await one(), b = await one();
        if (deck[a] === deck[b]) { found++; tiles[a]!.classList.add('held'); tiles[b]!.classList.add('held'); await st.wait(350); }
        else { slips++; await st.wait(950); tiles[a]!.classList.remove('up'); tiles[b]!.classList.remove('up'); }
      }
      st.say(found === PAIRS ? 'Stone grinds on stone. The door hums.' : 'Clunk. The lock jams.', found === PAIRS ? 'good' : 'bad');
      await st.wait(900);
      return { score: found / PAIRS, line: found === PAIRS ? 'All four pairs. The door whispers what the answer is not.' : found >= 2 ? 'Half the lock gives way, grudgingly.' : 'The door remains a door.' };
    },
  };
}

const GLINTS = 6;
export function glintGame(image: string, most: number): Game {
  return {
    title: 'A Closer Look', glyph: 'eye',
    how: [`${GLINTS} glints flicker up around the place, one at a time.`, 'Click each one before it fades (or press Space in time).', 'Half of them show one bad choice, nearly all show two.'],
    prize: `Shows up to ${most} choices that end badly`,
    reward: (s) => hintLine(hintsFor(s, most), 'bad choice'),
    async play(st) {
      const pic = h('img', ''), view = h('div', 'mg-glints', pic);
      pic.src = image; pic.alt = '';
      st.el.append(view);
      let hits = 0;
      const rounds: (boolean | null)[] = Array.from({ length: GLINTS }, () => null);
      st.tally(rounds);
      st.say('Keep your eyes open...');
      for (let i = 0; i < GLINTS; i++) {
        await st.wait(500 + st.rand() * 1000);
        const g = h('button', 'mg-glint no-sfx');
        g.type = 'button';
        g.setAttribute('aria-label', 'Glint');
        g.style.left = 8 + st.rand() * 84 + '%'; g.style.top = 12 + st.rand() * 74 + '%';
        const life = motion.matches ? 4000 : 1500 - i * 90;
        g.style.animationDuration = life + 'ms';
        view.append(g);
        g.focus({ preventScroll: true });
        const hit = await Promise.race([new Promise<boolean>((r) => g.addEventListener('click', () => r(true))), st.wait(life).then(() => false)]);
        g.remove();
        if (hit) { hits++; chime(i); }
        rounds[i] = hit;
        st.tally(rounds);
        st.say(hit ? st.pick(['Fresh scratches.', 'A bone. Not an old one.', 'Something shiny. And sticky.', 'A warning, carved badly.']) : 'Gone.', hit ? 'good' : '');
      }
      await st.wait(700);
      const score = Math.min(1, hits / (GLINTS - 1));
      return { score, line: score >= 1 ? 'You miss nothing. You would make a dreadful houseguest.' : score >= .5 ? 'You notice what most would have trodden on.' : 'Lovely view, though.' };
    },
  };
}

interface Print { toes: number; long: number; wide: number; nails: number }
function printArt(p: Print, px = 4): HTMLCanvasElement {
  const c = h('canvas', 'mg-print'), ctx = c.getContext('2d')!;
  c.width = 18; c.height = 24; c.style.width = 18 * px + 'px'; c.style.height = 24 * px + 'px';
  ctx.fillStyle = '#2a190e';
  const w = p.wide, x = Math.floor((18 - w) / 2);
  ctx.fillRect(x, 6, w, p.long - 5); ctx.fillRect(x + 1, p.long + 1, w - 2, 2); ctx.fillRect(x + 1, 5, w - 2, 1);
  for (let i = 0; i < p.toes; i++) ctx.fillRect(Math.round(x + (i * (w - 2)) / Math.max(1, p.toes - 1)), 1 + (i === 0 || i === p.toes - 1 ? 1 : 0), 2, 3);
  ctx.fillStyle = '#c69a62';
  for (let i = 0; i < p.nails; i++) ctx.fillRect(x + 2 + (i % 2) * (w - 5), 8 + Math.floor(i / 2) * 3, 1, 1);
  return c;
}
export function trailGame(): Game {
  return {
    title: 'Follow the Prints', glyph: 'boot',
    how: ['Remember the print at the start of the trail.', 'The path forks three times, and other creatures have been about. Follow the same print.', 'Two right turns, and you see where the trail ends.'],
    prize: 'Learn today what waits at the end of the trail',
    reward: (s) => (s > .6 ? 'You see where the trail leads' : 'The trail goes cold. Investigate to find out next turn.'),
    async play(st) {
      const own: Print = { toes: st.pick([3, 4, 5]), long: st.pick([16, 18]), wide: st.pick([8, 10]), nails: st.pick([2, 4, 6]) };
      const board = h('div', 'mg-trail');
      st.el.append(board);
      board.append(printArt(own, 6));
      st.say('This is the one you want. Take a good look.');
      await st.wait(3200);
      const rounds: (boolean | null)[] = [null, null, null];
      for (let r = 0; r < 3; r++) {
        st.tally(rounds);
        board.replaceChildren(h('span', 'mg-fork', ['A stream crosses the path.', 'The trail splits round a fallen oak.', 'Mud, and a great many feet.'][r]!));
        // Later forks differ by smaller things.
        const twist: ((p: Print) => Print)[] = [(p) => ({ ...p, toes: p.toes === 5 ? 3 : p.toes + 1 }), (p) => ({ ...p, wide: p.wide === 8 ? 10 : 8, long: p.long === 16 ? 18 : 16 }), (p) => ({ ...p, nails: p.nails === 6 ? 2 : p.nails + 2 })];
        const fakes = r === 0 ? [twist[0]!(twist[1]!(own)), twist[0]!(twist[0]!(own))] : r === 1 ? [twist[0]!(own), twist[1]!(own)] : [twist[2]!(own), twist[2]!(twist[2]!(own))];
        const options = st.shuffle([own, ...fakes]);
        st.say('Which way?');
        const pick = await st.ask(options.map((p, i) => ({ label: ['Left', 'Ahead', 'Right'][i]!, art: printArt(p, 3) })), 14), ok = options[pick] === own;
        rounds[r] = ok;
        st.tally(rounds);
        sfx(ok ? 'done' : 'error');
        st.say(ok ? 'The same foot. Onwards.' : 'You follow it for a while, and meet a badger. You backtrack.', ok ? 'good' : 'bad');
        await st.wait(1500);
      }
      const n = rounds.filter(Boolean).length;
      return { score: n / 3, line: n >= 2 ? 'Through the leaves, you see it.' : 'You are now following your own footprints.' };
    },
  };
}

export function guardianGame(state: GameState, hero: Character, percent: number): Game {
  return {
    title: 'Three Blows', glyph: 'swords',
    how: ['The spirit is only solid for a moment at a time.', 'Strike when the marker is inside the bright band (click, Space or Enter).', 'Three blows. The band shrinks each time.'],
    prize: `Up to +${percent}% chance to drive the spirit off`,
    reward: (s) => (Math.round(percent * s) ? `+${Math.round(percent * s)}% chance to drive it off` : 'No bonus. You can still face it.'),
    async play(st) {
      const W = 300, H = 120, { el, ctx } = st.canvas(W, H), G = 96, me = troupe(state, hero.nationId);
      st.el.append(el);
      let band = [.4, .3], at = 0, blow: { t0: number; hit: boolean } | null = null, clock = 0, began = 0, pace = 1500;
      st.loop((ms) => {
        clock = ms;
        backdrop(ctx, W, H, ['#0b1020', '#141d33', '#1f2f47', '#2a4456'], ['#26332f', '#1c2623', '#141b19'], 74);
        const t = blow ? Math.min(1, (ms - blow.t0) / 900) : 0, swing = blow ? Math.sin(t * Math.PI) : 0;
        me(ctx, { x: 92, y: G, k: 1.1, beat: blow ? 2 + t * 12 : ms / 100, motion: blow ? 'drill' : 'idle', dx: swing * 56 });
        // The spirit: a ragged sheet of cold light, solid while the marker is in the band.
        const solid = at >= band[0]! && at <= band[0]! + band[1]!, sx = 212 + (blow?.hit ? swing * 26 : 0), sy = 24 + Math.sin(ms / 420) * 4;
        for (let y = 0; y < 62; y += 2) { const w = 11 + y * .22 + Math.sin(ms / 160 + y * .3) * 3; ctx.fillStyle = `rgba(${blow?.hit ? '255,180,150' : '150,235,225'},${(solid || blow ? .85 : .35) * (1 - y / 90)})`; ctx.fillRect(Math.round(sx - w), Math.round(sy + y), Math.round(w * 2), 2); }
        ctx.fillStyle = '#07131a'; ctx.fillRect(sx - 7, Math.round(sy + 11), 4, blow?.hit ? 2 : 6); ctx.fillRect(sx + 3, Math.round(sy + 11), 4, blow?.hit ? 2 : 6);
        if (blow?.hit) burst(ctx, 200, 58, t * 1.4);
        if (!blow && began) { const p = ((ms - began) / pace) % 2; at = p > 1 ? 2 - p : p; }
        ctx.fillStyle = '#0a0808'; ctx.fillRect(28, 104, W - 56, 11);
        ctx.fillStyle = '#3a2c22'; ctx.fillRect(30, 106, W - 60, 7);
        ctx.fillStyle = solid ? '#ffe27a' : '#c9902e'; ctx.fillRect(30 + (W - 60) * band[0]!, 106, (W - 60) * band[1]!, 7);
        ctx.fillStyle = '#fff'; ctx.fillRect(Math.round(29 + (W - 60) * at), 102, 3, 15);
      });
      const rounds: (boolean | null)[] = [null, null, null];
      for (let r = 0; r < 3; r++) {
        st.tally(rounds);
        const wide = [.26, .19, .13][r]!;
        band = [.08 + st.rand() * (.84 - wide), wide]; pace = (motion.matches ? 2600 : 1450) - r * 170; began = clock;
        st.say(['Wait for it...', 'It is getting annoyed.', 'One more!'][r]!);
        await st.ask([{ label: 'Strike!', glyph: 'swords' }]);
        const hit = at >= band[0]! && at <= band[0]! + band[1]!;
        blow = { t0: clock, hit };
        rounds[r] = hit;
        st.tally(rounds);
        sfx(hit ? 'done' : 'error');
        st.say(hit ? st.pick(['It wails, mostly in surprise.', 'A solid hit on something that should not be solid.']) : 'Straight through. Your arm is very cold now.', hit ? 'good' : 'bad');
        await st.wait(1500);
        blow = null;
      }
      const n = rounds.filter(Boolean).length;
      return { score: n / 3, line: ['The spirit yawns.', 'It is slightly less sure of itself.', 'It keeps glancing at the exit.', 'It is hiding behind its own hoard.'][n]! };
    },
  };
}
