/**
 * Spears stop horses, horses ride down archers, archers shoot spearmen. One enemy troop steps out of the line;
 * the player sends the troop that beats it. Everything is shown, nothing has to be read.
 */
import type { GameState } from '../../engine/types';
import type { Choice, Game, Round, Stage } from './arena';
import { backdrop, burst, troupe, type Actor } from './actors';
import type { Trait } from '../map/figures';
import { KIT } from '../panels/armyRoster';
import { sfx } from '../sound';

const SPEAR: Trait = { key: 'pike', arm: 'spear', shield: true, plate: true };
/** Troop i beats troop (i + 1) % 3. */
const TROOPS: { label: string; tell: string; n: number; gap: number; actor: Partial<Actor> }[] = [
  { label: 'Spears', tell: 'Spearmen step forward.', n: 5, gap: 17, actor: { trait: SPEAR } },
  { label: 'Horses', tell: 'Horsemen ride forward.', n: 3, gap: 36, actor: { mounted: true } },
  { label: 'Bows', tell: 'Archers step forward.', n: 5, gap: 17, actor: { trait: KIT.archers } },
];
const beats = (mine: number, theirs: number) => (mine + 1) % 3 === theirs;
const SKY = ['#23263f', '#4a3a58', '#8b5560', '#d38a5c'], GROUND = ['#4c5a34', '#3d4a2c', '#2f3a24'];

/** An arrow at `t` of its flight from x0 to x1. */
function arrow(ctx: CanvasRenderingContext2D, x0: number, x1: number, y: number, t: number, high: number): void {
  if (t <= 0 || t >= 1) return;
  const x = x0 + (x1 - x0) * t, dir = Math.sign(x1 - x0);
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y - 4 * high * t * (1 - t)));
  ctx.rotate(Math.atan2(-4 * high * (1 - 2 * t), Math.abs(x1 - x0)) * dir);
  ctx.fillStyle = '#2a1810'; ctx.fillRect(-6, -1, 12, 3); ctx.fillStyle = '#ffeec7'; ctx.fillRect(-6, 0, 11, 1); ctx.fillStyle = '#fff'; ctx.fillRect(dir > 0 ? 4 : -7, -1, 3, 3);
  ctx.restore();
}

export function battleGame(state: GameState, foe: string | null, scouted: boolean, percent: number): Game {
  const ours = troupe(state, state.playerNationId), theirs = troupe(state, foe, foe ? undefined : '#6d5140');
  /** A troop of kind `i`, its front man at `x`, facing `dir`. */
  const troop = (ctx: CanvasRenderingContext2D, us: boolean, i: number, x: number, y: number, k: number, more: (n: number) => Partial<Actor>, most = 9) => {
    const T = TROOPS[i]!, dir = us ? 1 : -1, n = Math.min(most, T.n);
    for (const row of [1, 0]) for (let j = n - 1; j >= 0; j--) if (j % 2 === row)
      (us ? ours : theirs)(ctx, { x: Math.round(x - dir * j * T.gap * k), y: y - (j % 2) * Math.round(9 * k), k, flip: !us, ...T.actor, ...more(j) });
  };
  const topple = (f: number, dir: number, j: number): Partial<Actor> => ({ dx: dir * f * (26 + (j * 13) % 24), dy: -Math.sin(f * Math.PI) * (20 + (j * 7) % 18), spin: -f * 2.6, fade: f > .75 ? Math.max(0, 1 - (f - .75) * 4) : 1 });
  /** Our troop beating the one it is good against, over and over. */
  const lesson = (st: Stage, i: number) => {
    const W = 104, H = 62, G = 56, { el, ctx } = st.canvas(W, H), prey = (i + 1) % 3;
    el.className = '';
    st.loop((ms) => {
      backdrop(ctx, W, H, SKY, GROUND, 40);
      const t = (ms / 2300 + i * .15) % 1, run = Math.min(1, t / .4), f = Math.max(0, Math.min(1, (t - .42) / .4)), bow = i === 2;
      troop(ctx, false, prey, (bow ? 92 - run * 14 : 88 - run * (prey === 2 ? 0 : 14)), G, .66, (j) => ({ beat: ms / 80 + j * 3, motion: f ? 'still' : prey === 2 ? 'drill' : 'walk', ...(f ? topple(f, 1, j) : {}) }), 1);
      troop(ctx, true, i, bow ? 26 : 26 + run * (i === 1 ? 30 : 12), G, .66, (j) => ({ beat: ms / 80 + j * 3, motion: bow || run === 1 ? 'drill' : 'walk' }), 1);
      if (bow) for (let j = 0; j < 3; j++) arrow(ctx, 32, 76, G - 18, (t - j * .06) / .4, 10);
      if (f && f < .6) burst(ctx, 64, G - 18, f / .6);
    });
    return el;
  };
  return {
    title: 'Battle Lines', glyph: 'swords',
    how: ['See who comes. Send the troop that beats them!'],
    demo(st) { const el = document.createElement('div'); el.className = 'mg-demo'; el.append(...TROOPS.map((_, i) => lesson(st, i))); return el; },
    prize: `Up to +${percent}% army strength this turn`,
    reward: (s) => (Math.round(percent * s) ? `+${Math.round(percent * s)}% army strength this turn` : 'No bonus. The army fights as usual.'),
    async play(st) {
      const W = 360, H = 150, G = 138, { el, ctx } = st.canvas(W, H);
      st.el.append(el);
      let shown = -1, since = 0, clock = 0, act: { t0: number; mine: number; theirs: number; out: 1 | 0 | -1 } | null = null;
      const ease = (v: number) => { const c = Math.max(0, Math.min(1, v)); return c * c * (3 - 2 * c); };
      st.loop((ms) => {
        clock = ms;
        backdrop(ctx, W, H, SKY, GROUND, 92);
        // Both hosts wait at the back, waving.
        for (const us of [true, false]) for (let i = 0; i < 9; i++) (us ? ours : theirs)(ctx, { x: us ? 8 + i * 15 : W - 8 - i * 15, y: 100 + (i % 2) * 5, k: .42, flip: !us, beat: ms / 110 + i * 5, trait: SPEAR,
          dy: act && ((act.out > 0) === us) && act.out && ms - act.t0 > 1100 ? -Math.abs(Math.sin(ms / 110 + i)) * 6 : 0 });
        const t = act ? (ms - act.t0) / 2300 : 0;
        if (!act) {
          if (shown >= 0) troop(ctx, false, shown, W + 40 - 150 * ease((ms - since) / 650), G, .95, (j) => ({ beat: ms / 85 + j * 3, motion: ms - since < 650 ? 'walk' : 'drill' }));
          return;
        }
        const f = Math.max(0, Math.min(1, (t - .42) / .42)), run = ease(t / .4);
        const side = (us: boolean) => {
          const kind = us ? act!.mine : act!.theirs, other = us ? act!.theirs : act!.mine;
          if (kind < 0) return;
          const loses = act!.out === (us ? -1 : 1), archer = kind === 2;
          // Archers hold their ground; everyone else runs to the middle, or as far as the archers.
          const reach = archer ? 0 : other === 2 ? (loses ? 34 : 112) : other < 0 ? 96 : 52;
          const home = us ? 118 - 150 * (1 - ease(t / .18)) : W - 110, x = home + (us ? 1 : -1) * run * reach;
          troop(ctx, us, kind, x, G, .95, (j) => ({ beat: ms / 75 + j * 3, motion: archer ? 'drill' : t < .4 ? 'walk' : 'drill', ...(loses && f ? topple(f, us ? -1 : 1, j) : {}),
            ...(act!.out === 0 && f ? { dx: (us ? -1 : 1) * Math.sin(f * Math.PI) * 14 } : {}) }));
          if (archer) for (let j = 0; j < 9; j++) arrow(ctx, us ? x : x, us ? x + 130 : x - 130, G - 26 - (j % 3) * 5, (t - .1 - j * .035) / .3, 26);
        };
        side(false); side(true);
        if (t > .4 && t < .72) for (let j = 0; j < 3; j++) burst(ctx, W / 2 + (j - 1) * 24, G - 26 - (j % 2) * 12, (t - .4 - j * .04) / .24, act.out ? '#ffd76a' : '#dff4ff');
      });
      const moves: Choice[] = TROOPS.map((T, i) => ({ label: T.label, art: lesson(st, i), big: true }));
      const rounds: Round[] = [null, null, null];
      let score = 0, last = -1;
      for (let r = 0; r < 3; r++) {
        st.tally(rounds);
        const show = (i: number) => { shown = i; since = clock; st.tell(TROOPS[i]!.tell); sfx('select'); };
        let kind = st.pick([0, 1, 2].filter((i) => i !== last));
        // Their captain may think again, in plain sight; a scouted army has no such surprises.
        const other = st.pick([0, 1, 2].filter((i) => i !== kind)), trick = r > 0 && !scouted && st.rand() < .4, when = 1100 + st.rand() * 900;
        await st.wait(400);
        show(kind);
        let open = true;
        if (trick) void st.wait(when).then(() => { if (open) { kind = other; show(kind); } });
        const pick = await st.ask(moves, [9, 7, 6][r]! + (trick ? 2 : 0));
        open = false;
        last = kind;
        const out = pick < 0 ? -1 : beats(pick, kind) ? 1 : pick === kind ? 0 : -1;
        act = { t0: clock, mine: pick, theirs: kind, out };
        await st.wait(950);
        rounds[r] = out > 0 ? true : out ? false : 'even';
        score += out > 0 ? 1 : out ? 0 : .5;
        st.tally(rounds);
        st.tell(out > 0 ? 'Your troop wins.' : out ? 'Your troop is beaten.' : 'Neither side gives way.');
        sfx(out > 0 ? 'done' : out ? 'error' : 'seal');
        await st.wait(1450);
        act = null; shown = -1;
      }
      return { score: score / 3, line: '' };
    },
  };
}
