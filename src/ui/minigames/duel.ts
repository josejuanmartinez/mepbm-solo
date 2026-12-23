/**
 * A duel read with the eyes: the rival winds up in plain sight, high, low or straight, and the player
 * answers with a picture: duck under it, jump over it, or take it on the shield. No reading needed.
 */
import type { Character, GameState } from '../../engine/types';
import type { Stance } from '../map/figures';
import type { Choice, Game, Round, Stage } from './arena';
import { backdrop, burst, sweep, troupe } from './actors';
import { sfx } from '../sound';

/** Attack i is beaten by answer i. `at` = height of the blow, for a fighter 100 tall. */
const BLOWS: { stance: Stance; answer: Stance; label: string; tell: string; at: number }[] = [
  { stance: 'high', answer: 'duck', label: 'Duck', tell: 'A high swing is coming.', at: 78 },
  { stance: 'low', answer: 'jump', label: 'Jump', tell: 'A low sweep is coming.', at: 14 },
  { stance: 'thrust', answer: 'parry', label: 'Parry', tell: 'A straight thrust is coming.', at: 50 },
];
const SKY = ['#1d2138', '#33365a', '#6a4c68', '#b87860'], GROUND = ['#6b5636', '#574529', '#43351f'];
const HOP = 26;

export function duelGame(state: GameState, me: Character, foe: Character, mine: number, theirs: number, percent: number): Game {
  // The better fighter has longer to look, and is fooled less often.
  const edge = Math.max(-1, Math.min(1, (mine - theirs) / 60)), feints = .35 - edge * .25;
  const a = troupe(state, me.nationId, undefined, me), b = troupe(state, foe.nationId, undefined, foe);
  /** A small looping scene: the blow (from the right) and the answer to it. */
  const lesson = (st: Stage, i: number, withFoe: boolean) => {
    const W = 104, H = 74, G = 68, { el, ctx } = st.canvas(W, H), m = BLOWS[i]!;
    el.className = '';
    const x = withFoe ? 30 : 46;
    st.loop((ms) => {
      backdrop(ctx, W, H, SKY, GROUND, 54);
      const t = (ms / 1500 + i * .2) % 1, swing = Math.max(0, Math.min(1, (t - .4) / .25));
      const up = m.answer === 'jump' ? Math.sin(Math.max(0, Math.min(1, (t - .32) / .42)) * Math.PI) * 17 : 0, on = t > .3 && t < .8;
      if (withFoe) b(ctx, { x: 80, y: G, k: .8, flip: true, stance: m.stance, beat: swing ? 3 + swing * 4 : (ms / 90) % 4 });
      a(ctx, { x, y: G, k: .8, dy: -up, beat: ms / 100, ...(on ? { stance: m.answer } : {}) });
      if (!withFoe && t > .3 && t < .75) sweep(ctx, W, x + 13, G - m.at * .55, (t - .3) / .45, i === 2);
      if (i === 2 && t > .52 && t < .8) burst(ctx, x + 18, G - 26, (t - .52) / .28, '#dff4ff');
    });
    return el;
  };
  return {
    title: `${me.name} against ${foe.name}`, glyph: 'challenge',
    how: ['Watch the blade. Pick the right move!'],
    demo(st) { const el = document.createElement('div'); el.className = 'mg-demo'; el.append(...BLOWS.map((_, i) => lesson(st, i, true))); return el; },
    prize: `Up to +${percent}% duel strength`,
    reward: (s) => (Math.round(percent * s) ? `+${Math.round(percent * s)}% duel strength against ${foe.name}` : 'No bonus. The duel goes ahead as usual.'),
    async play(st) {
      const W = 330, H = 158, G = 146, { el, ctx } = st.canvas(W, H);
      st.el.append(el);
      let shown = -1, since = 0, clock = 0, clash: { t0: number; blow: number; answer: number; won: boolean } | null = null;
      st.loop((ms) => {
        clock = ms;
        backdrop(ctx, W, H, SKY, GROUND, 104);
        // A ring of onlookers; they jump when a blow lands.
        const t = clash ? Math.min(1, (ms - clash.t0) / 1700) : 0, roar = clash && t > .3 ? 5 : 1;
        for (let i = 0; i < 15; i++) { ctx.fillStyle = ['#4a3042', '#3b2c44', '#54363c'][i % 3]!; const y = 92 + Math.round(Math.sin(ms / (260 / roar) + i * 1.7) * Math.min(3, roar)); ctx.fillRect(4 + i * 22, y, 12, 16); ctx.fillStyle = '#c08a66'; ctx.fillRect(7 + i * 22, y - 7, 7, 7); }
        const m = BLOWS[clash?.blow ?? shown];
        // t: rival strikes (.0-.3), and then either the counter lands (won) or the blow does (lost).
        const strike = Math.min(1, t / .3), after = Math.max(0, (t - .3) / .7), fly = Math.sin(Math.min(1, after * 1.25) * Math.PI);
        const won = clash?.won, myStance = clash && t < (won ? .42 : .3) ? BLOWS[clash.answer]?.answer : won && t < .8 ? 'thrust' as const : undefined;
        const near = clash ? Math.min(1, t / .22) * (1 - Math.max(0, (t - .8) / .2)) : 0;
        const hop = myStance === 'jump' ? Math.sin(Math.min(1, t / .42) * Math.PI) * HOP : 0;
        const foeHurt = won ? fly * (after < .8 ? 1 : 0) : 0, meHurt = clash && !won ? fly * (after < .8 ? 1 : 0) : 0;
        const reel = (f: number, dir: number) => ({ dy: -f * 26, spin: -f * .9, dx: dir * f * 46 });
        const mine_ = reel(meHurt, -1), theirs_ = reel(foeHurt, 1);
        a(ctx, { x: 96, y: G, k: 1.55, dx: near * 30 + mine_.dx, dy: mine_.dy - hop, spin: mine_.spin, stance: myStance, beat: myStance === 'thrust' ? 3 + Math.min(4, Math.max(0, (t - .42) / .1) * 4) : clash ? 0 : ms / 100 });
        b(ctx, { x: W - 92, y: G, k: 1.55, flip: true, dx: -near * 38 + theirs_.dx, dy: theirs_.dy, spin: theirs_.spin,
          stance: m && !(won && t > .45) ? m.stance : undefined, beat: clash ? 3 + strike * 4 : m ? (ms / 85) % 4 : ms / 100 });
        // The threatened height glows, more urgently as time passes.
        if (m && !clash) sweep(ctx, W, 122, G - m.at * .95, ((ms - since) / 900) % 1, shown === 2);
        if (clash && t > .24 && t < .5) burst(ctx, 146, G - (m?.at ?? 50) * .9, (t - .24) / .26, clash.answer === 2 || !won ? '#ffe28a' : '#dff4ff');
        if (won && t > .5 && t < .8) burst(ctx, 208, G - 52, (t - .5) / .3);
      });
      const arts = BLOWS.map((_, i) => lesson(st, i, false));
      const moves: Choice[] = BLOWS.map((m, i) => ({ label: m.label, art: arts[i]!, big: true }));
      const rounds: Round[] = [null, null, null];
      let won = 0, last = -1;
      for (let r = 0; r < 3; r++) {
        st.tally(rounds);
        const show = (i: number) => { shown = i; since = clock; st.tell(BLOWS[i]!.tell); sfx('select'); };
        let blow = st.pick([0, 1, 2].filter((i) => i !== last));
        const other = st.pick([0, 1, 2].filter((i) => i !== blow)), feint = r > 0 && st.rand() < feints, when = 700 + st.rand() * 900;
        await st.wait(500);
        show(blow);
        // A feint changes in plain sight. What is on screen when the player answers is what counts.
        let open = true;
        if (feint) void st.wait(when).then(() => { if (open) { blow = other; show(blow); } });
        const answer = await st.ask(moves, 6.5 + edge * 2 - r * .8 + (feint ? 1.5 : 0));
        open = false;
        last = blow;
        const ok = answer === blow;
        clash = { t0: clock, blow, answer, won: ok };
        await st.wait(420); sfx(answer === 2 || !ok ? 'seal' : 'select');
        rounds[r] = ok; won += ok ? 1 : 0;
        st.tally(rounds);
        st.tell(ok ? 'You dodge and strike back.' : 'The blow lands.');
        await st.wait(450); sfx(ok ? 'done' : 'error');
        await st.wait(1000);
        clash = null; shown = -1;
      }
      return { score: won / 3, line: '' };
    },
  };
}
