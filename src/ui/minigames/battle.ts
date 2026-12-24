/**
 * Push, lure or hold: what any host can do, whatever troops it has. Both captains call at the same moment,
 * unseen. Each call can be made twice, so what is left on each side is the game. Our own troops are drawn
 * as they are; theirs as plain men of their nation, for nobody has told us more.
 */
import { TROOP_TYPES, type Army, type GameState, type TroopType } from '../../engine/types';
import type { Choice, Game, Round, Stage } from './arena';
import { backdrop, burst, troupe, type Actor } from './actors';
import { KIT } from '../panels/armyRoster';
import { clash, margin, rivalCall, CALL_BEATS, CALLS, type Call } from './rival';
import { icon, type IconName } from '../icons';
import { h } from '../panels/dom';
import { sfx } from '../sound';

/** How often each call can be made, the clashes before the day ends, and clashes ahead for the full prize. */
const EACH = 2, ROUNDS = 5, FULL = 3, SECONDS = 14;
/** How often their captain plays to what we have left instead of trusting to luck. */
const WIT = .5;
const LOOK: Record<Call, { label: string; glyph: IconName }> = { push: { label: 'Push', glyph: 'swords' }, lure: { label: 'Lure', glyph: 'stealth' }, hold: { label: 'Hold', glyph: 'shield' } };
const WON: Record<Call, string> = { push: 'push catches %s line falling back', lure: 'lure draws %s line out of its ranks', hold: 'line holds and breaks %s push' };
/** Men in a line, and the clear ground between two lines. */
const MEN = 5, FIELD = 132;
const mounted = (t: TroopType | null): boolean => t === 'heavyCav' || t === 'lightCav';
const ease = (v: number): number => { const c = Math.max(0, Math.min(1, v)); return c * c * (3 - 2 * c); };

/** Who stands in our line: the troops the army has, in their true shares. */
export function lineOf(army: Pick<Army, 'troops'>): TroopType[] {
  const have = TROOP_TYPES.map((t) => [t, army.troops[t]?.count ?? 0] as const).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const all = have.reduce((n, [, c]) => n + c, 0);
  if (!all) return ['heavyInf'];
  // The middle of each man's share of the host tells which troop he is.
  return Array.from({ length: MEN }, (_, i) => {
    let at = ((i + .5) / MEN) * all;
    return (have.find(([, c]) => (at -= c) < 0) ?? have[0]!)[0];
  });
}

/** How far a line has come forward at `t` (contact at .4), as a share of the field between them. */
function advance(call: Call, other: Call | null, t: number): number {
  if (call === 'push') return ease(t / .4) * (other === 'push' ? .42 : other ? .84 : .7);
  if (call === 'hold') return other === 'lure' ? ease((t - .16) / .24) * .46 : .04;
  // Come on, turn back, then strike whoever followed.
  return Math.sin(Math.min(1, t / .3) * Math.PI) * .28 + (other === 'hold' ? ease((t - .3) / .1) * .38 : 0);
}
const SKY = ['#23263f', '#4a3a58', '#8b5560', '#d38a5c'], GROUND = ['#4c5a34', '#3d4a2c', '#2f3a24'];

export function battleGame(state: GameState, army: Pick<Army, 'troops'>, foe: string | null, scouted: boolean, percent: number): Game {
  const ours = troupe(state, state.playerNationId), theirs = troupe(state, foe, foe ? undefined : '#6d5140');
  const ranks = lineOf(army), gap = ranks.some(mounted) ? 27 : 17;
  /** One man of a side, by his place in the line. */
  const man = (us: boolean, j: number): Partial<Actor> => {
    const t = us ? ranks[j % ranks.length]! : null;
    return t && mounted(t) ? { mounted: true } : { trait: t ? KIT[t as keyof typeof KIT] : null };
  };
  /** A line making its call, its front man at `x`. */
  const draw = (ctx: CanvasRenderingContext2D, us: boolean, call: Call, x: number, y: number, k: number, ms: number, t: number, more: (n: number) => Partial<Actor>, men = MEN) => {
    const dir = us ? 1 : -1, moving = t < .4 && call !== 'hold';
    for (const row of [1, 0]) for (let j = men - 1; j >= 0; j--) if (j % 2 === row) {
      const who = man(us, j);
      (us ? ours : theirs)(ctx, { x: Math.round(x - dir * j * (us ? gap : 17) * k), y: y - (j % 2) * Math.round(9 * k), k, flip: !us, beat: ms / 78 + j * 3, motion: moving ? 'walk' : 'drill', ...who,
        ...(call === 'hold' && !who.mounted && t < .4 ? { stance: 'guard' as const, beat: 0 } : {}), ...more(j) });
    }
  };
  const topple = (f: number, dir: number, j: number): Partial<Actor> => ({ dx: dir * f * (26 + (j * 13) % 24), dy: -Math.sin(f * Math.PI) * (20 + (j * 7) % 18), spin: -f * 2.6, fade: f > .75 ? Math.max(0, 1 - (f - .75) * 4) : 1 });
  /** Our call beating the one it is good against, over and over. */
  const lesson = (st: Stage, call: Call) => {
    const W = 104, H = 62, G = 56, { el, ctx } = st.canvas(W, H), prey = CALL_BEATS[call][0], i = CALLS.indexOf(call);
    el.className = '';
    st.loop((ms) => {
      backdrop(ctx, W, H, SKY, GROUND, 40);
      const t = (ms / 2600 + i * .15) % 1, f = Math.max(0, Math.min(1, (t - .42) / .4)), mine = 22 + advance(call, prey, t) * 50, his = 84 - advance(prey, call, t) * 50;
      draw(ctx, false, prey, his, G, .66, ms, t, (j) => (f ? { ...topple(f, 1, j), stance: undefined } : {}), 1);
      draw(ctx, true, call, mine, G, .66, ms, t, () => ({}), 1);
      if (f && f < .6) burst(ctx, (mine + his) / 2, G - 18, f / .6);
    });
    return el;
  };
  return {
    title: 'Battle Lines', glyph: 'swords',
    how: ['Push catches a lure. Lure draws out a hold. Hold stops a push.',
      `You both call at the same moment. Neither sees the other's choice.`,
      `Each call can be made only ${EACH === 2 ? 'twice' : `${EACH} times`}. After ${ROUNDS} clashes, the side that won more takes the day.`,
      ...(scouted ? ['Your scouts have counted this army: now and then they tell you what is not coming.'] : [])],
    demo(st) { const el = document.createElement('div'); el.className = 'mg-demo'; el.append(...CALLS.map((c) => lesson(st, c))); return el; },
    prize: `Up to +${percent}% army strength this turn`,
    reward: (s) => (Math.round(percent * s) ? `+${Math.round(percent * s)}% army strength this turn` : 'No bonus. The army fights as usual.'),
    async play(st) {
      const W = 360, H = 150, G = 138, { el, ctx } = st.canvas(W, H);
      st.el.append(el);
      let clock = 0, act: { t0: number; mine: Call | null; theirs: Call; out: 1 | 0 | -1 } | null = null;
      st.loop((ms) => {
        clock = ms;
        backdrop(ctx, W, H, SKY, GROUND, 92);
        // Both hosts wait at the back, waving.
        for (const us of [true, false]) for (let i = 0; i < 9; i++) (us ? ours : theirs)(ctx, { x: us ? 8 + i * 15 : W - 8 - i * 15, y: 100 + (i % 2) * 5, k: .42, flip: !us, beat: ms / 110 + i * 5, ...man(us, i),
          dy: act && ((act.out > 0) === us) && act.out && ms - act.t0 > 1100 ? -Math.abs(Math.sin(ms / 110 + i)) * 6 : 0 });
        const t = act ? (ms - act.t0) / 2300 : 0;
        if (!act) return;
        const now = act, f = Math.max(0, Math.min(1, (t - .42) / .42)), met = now.out !== 0 || now.mine === 'push';
        const side = (us: boolean) => {
          const call = us ? now.mine : now.theirs, other = us ? now.theirs : now.mine, dir = us ? 1 : -1;
          if (!call) return;
          const loses = now.out === -dir, march = 150 * (1 - ease(t / .16));
          const x = (us ? 114 - march : 114 + FIELD + march) + dir * advance(call, other, t) * FIELD;
          draw(ctx, us, call, x, G, .95, ms, t, (j) => (f && loses ? { ...topple(f, -dir, j), stance: undefined } : f && met && !now.out ? { dx: -dir * Math.sin(f * Math.PI) * 14 } : {}));
        };
        side(false); side(true);
        if (met && t > .4 && t < .72) for (let j = 0; j < 3; j++) burst(ctx, W / 2 + (j - 1) * 24, G - 26 - (j % 2) * 12, (t - .4 - j * .04) / .24, now.out ? '#ffd76a' : '#dff4ff');
      });
      const arts = CALLS.map((c) => lesson(st, c));
      const left = (): Call[] => CALLS.flatMap((c) => Array.from({ length: EACH }, () => c));
      const mineLeft = left(), theirsLeft = left();
      const n = (list: readonly Call[], c: Call): number => list.filter((x) => x === c).length;
      const spend = (list: Call[], k: Call): void => { list.splice(list.indexOf(k), 1); };
      const stock = h('div', 'mg-stock');
      st.el.append(stock);
      const drawStock = () => stock.replaceChildren(h('span', '', 'They can still call'), ...CALLS.map((c) => h('b', n(theirsLeft, c) ? '' : 'out', icon(LOOK[c].glyph), `${LOOK[c].label} ${n(theirsLeft, c)}`)));
      const rounds: Round[] = Array.from({ length: ROUNDS }, () => null);
      let won = 0, lost = 0;
      for (let r = 0; r < ROUNDS; r++) {
        st.tally(rounds);
        drawStock();
        // Theirs is settled before we choose, and stays hidden until we have.
        const theirCall = rivalCall(theirsLeft, mineLeft, WIT, st.rand);
        const absent = CALLS.filter((c) => c !== theirCall && n(theirsLeft, c));
        st.say(scouted && r % 2 === 0 && absent.length ? `Your scouts are sure: they will not ${st.pick(absent)} this time.` : 'What do you call? They choose at the same moment.');
        const moves: Choice[] = CALLS.map((c, i) => ({ label: LOOK[c].label, note: `${n(mineLeft, c)} left. Beats ${CALL_BEATS[c][0]}`, art: arts[i]!, big: true, off: !n(mineLeft, c) }));
        const call = CALLS[await st.ask(moves, SECONDS)] ?? null;
        // Dither, and the field is theirs; one of our calls is spent all the same.
        spend(mineLeft, call ?? mineLeft[0]!);
        spend(theirsLeft, theirCall);
        const out = call ? clash(CALL_BEATS, call, theirCall) : -1;
        act = { t0: clock, mine: call, theirs: theirCall, out };
        await st.wait(950);
        rounds[r] = out > 0 ? true : out ? false : 'even';
        if (out > 0) won++; else if (out < 0) lost++;
        st.tally(rounds);
        st.say(!call ? 'No order came, and they take the field.' : out > 0 ? `Your ${WON[call].replace('%s', 'their')}.` : out ? `Their ${WON[theirCall].replace('%s', 'your')}.`
          : call === 'push' ? 'Both push: neither side gives way.' : call === 'hold' ? 'Both hold: nobody moves.' : 'Both fall back: nobody follows.', out > 0 ? 'good' : out ? 'bad' : '');
        sfx(out > 0 ? 'done' : out ? 'error' : 'seal');
        await st.wait(1650);
        act = null;
      }
      stock.remove();
      const line = won > lost ? `The day is yours, ${won} clashes to ${lost}.` : won < lost ? `They take the day, ${lost} clashes to ${won}.` : `Neither side takes the day: ${won} clashes each.`;
      return { score: margin(won, lost, FULL), line };
    },
  };
}
