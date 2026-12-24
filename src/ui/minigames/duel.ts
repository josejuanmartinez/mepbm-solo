/**
 * A duel of hidden choices: both fighters pick a move at the same moment, then both strike. Each move beats
 * two others and loses to two. First to three hits. The rival's bearing hints at its move, and may lie.
 */
import type { Character, GameState } from '../../engine/types';
import type { Stance } from '../map/figures';
import type { Choice, Game, Round, Stage } from './arena';
import { backdrop, burst, troupe } from './actors';
import { clash, margin, MOVE_BEATS, MOVE_LABEL, MOVES, rivalMove, rivalTell, type Move } from './rival';
import { sfx } from '../sound';

const STANCE: Record<Move, Stance> = { high: 'high', low: 'low', thrust: 'thrust', block: 'guard', parry: 'parry' };
/** Why the first beats the second, told as it happens. */
const WHY: Record<Move, Partial<Record<Move, string>>> = {
  high: { low: 'The high cut lands before the low one arrives.', thrust: 'The high cut falls on the outstretched arm.' },
  low: { block: 'The low cut goes under the shield.', parry: 'The low cut goes under the raised blade.' },
  thrust: { low: 'The thrust catches the stooping fighter.', block: 'The thrust slips past the edge of the shield.' },
  block: { high: 'The shield stops the high cut and shoves back.', parry: 'The shield shoves the waiting blade aside.' },
  parry: { high: 'The parry turns the high cut and answers it.', thrust: 'The parry turns the thrust and answers it.' },
};
const SKY = ['#1d2138', '#33365a', '#6a4c68', '#b87860'], GROUND = ['#6b5636', '#574529', '#43351f'];
/** Hits that win the duel, and the exchanges after which it ends anyway. */
const HITS = 3, MOST = 7, SECONDS = 14;

export function duelGame(state: GameState, me: Character, foe: Character, mine: number, theirs: number, percent: number): Game {
  // The better fighter reads the rival's bearing more truly, and is read less easily.
  const edge = Math.max(-1, Math.min(1, (mine - theirs) / 60)), truth = .65 + edge * .2, wit = .4 - edge * .25;
  const a = troupe(state, me.nationId, undefined, me), b = troupe(state, foe.nationId, undefined, foe);
  /** A small looping scene of our fighter making a move. */
  const lesson = (st: Stage, m: Move) => {
    const W = 92, H = 66, { el, ctx } = st.canvas(W, H), i = MOVES.indexOf(m);
    el.className = '';
    st.loop((ms) => {
      backdrop(ctx, W, H, SKY, GROUND, 48);
      const t = (ms / 1500 + i * .2) % 1;
      a(ctx, { x: 40, y: 61, k: .8, stance: STANCE[m], beat: t < .45 ? (ms / 90) % 4 : 3 + Math.min(4, (t - .45) / .06) });
    });
    return el;
  };
  const beaten = (m: Move) => 'Beats ' + MOVE_BEATS[m].map((x) => MOVE_LABEL[x].toLowerCase()).join(', ');
  return {
    title: `${me.name} against ${foe.name}`, glyph: 'challenge',
    how: ['You both choose in secret, then strike together. Each move beats two others and loses to two.',
      `First to ${HITS} hits wins. The same move twice is a clash: nobody is hit.`,
      `${foe.name}'s bearing hints at the next move, but it can be a bluff. And your habits are noticed.`],
    demo(st) {
      const el = document.createElement('div');
      el.className = 'mg-demo mg-moves';
      for (const m of MOVES) {
        const box = document.createElement('figure'), name = document.createElement('b'), note = document.createElement('small');
        name.textContent = MOVE_LABEL[m]; note.textContent = beaten(m);
        box.append(lesson(st, m), name, note);
        el.append(box);
      }
      return el;
    },
    prize: `Up to +${percent}% duel strength`,
    reward: (s) => (Math.round(percent * s) ? `+${Math.round(percent * s)}% duel strength against ${foe.name}` : 'No bonus. The duel goes ahead as usual.'),
    async play(st) {
      const W = 330, H = 158, G = 146, { el, ctx } = st.canvas(W, H);
      st.el.append(el);
      let clock = 0, act: { t0: number; mine: Move | null; theirs: Move; out: 1 | 0 | -1 } | null = null;
      st.loop((ms) => {
        clock = ms;
        backdrop(ctx, W, H, SKY, GROUND, 104);
        // A ring of onlookers; they jump when a blow lands.
        const t = act ? Math.min(1, (ms - act.t0) / 1900) : 0, roar = act && t > .3 ? 5 : 1;
        for (let i = 0; i < 15; i++) { ctx.fillStyle = ['#4a3042', '#3b2c44', '#54363c'][i % 3]!; const y = 92 + Math.round(Math.sin(ms / (260 / roar) + i * 1.7) * Math.min(3, roar)); ctx.fillRect(4 + i * 22, y, 12, 16); ctx.fillStyle = '#c08a66'; ctx.fillRect(7 + i * 22, y - 7, 7, 7); }
        // Both step in, both strike at once (t .2-.32), then the loser reels.
        const near = act ? Math.min(1, t / .2) * (1 - Math.max(0, (t - .82) / .18)) : 0;
        const beat = t < .2 ? (ms / 85) % 4 : 3 + Math.min(4, ((t - .2) / .12) * 4);
        const fly = Math.sin(Math.max(0, Math.min(1, (t - .32) / .45)) * Math.PI), even = act?.out === 0;
        const pose = (us: boolean) => {
          const m = act ? (us ? act.mine : act.theirs) : null, hurt = act && act.out === (us ? -1 : 1), dir = us ? -1 : 1;
          return { stance: m && t < .85 && !(hurt && t > .36) ? STANCE[m] : undefined, beat: m ? beat : ms / 100,
            ...(hurt ? { dy: -fly * 26, spin: -fly * .9 } : {}), dx: -dir * near * 34 + dir * fly * (hurt ? 46 : even ? 16 : 0) };
        };
        a(ctx, { x: 96, y: G, k: 1.55, ...pose(true) });
        b(ctx, { x: W - 92, y: G, k: 1.55, flip: true, ...pose(false) });
        if (act && t > .3 && t < .55) {
          burst(ctx, W / 2 + act.out * 22, G - 58, (t - .3) / .25, even ? '#dff4ff' : '#ffe28a');
          if (even) burst(ctx, W / 2, G - 40, (t - .33) / .22, '#ffffff');
        }
      });
      const moves: Choice[] = MOVES.map((m) => ({ label: MOVE_LABEL[m], note: beaten(m), art: lesson(st, m), big: true }));
      const past: Move[] = [], rounds: Round[] = [];
      let won = 0, lost = 0;
      while (won < HITS && lost < HITS && rounds.length < MOST) {
        st.tally([...rounds, null]);
        // Theirs is settled before we choose, and stays hidden until we have.
        const theirMove = rivalMove(past, wit, st.rand), [x, y] = rivalTell(theirMove, truth, st.rand);
        st.say(`${foe.name} looks set for a ${MOVE_LABEL[x].toLowerCase()} or a ${MOVE_LABEL[y].toLowerCase()}. Or is it a bluff?`);
        const pick = await st.ask(moves, SECONDS), move = MOVES[pick] ?? null;
        if (move) past.push(move);
        const out = move ? clash(MOVE_BEATS, move, theirMove) : -1;
        act = { t0: clock, mine: move, theirs: theirMove, out };
        await st.wait(560); sfx('seal');
        if (out > 0) won++; else if (out < 0) lost++;
        rounds.push(out > 0 ? true : out ? false : 'even');
        st.tally(rounds);
        st.say(!move ? `You hesitate, and the ${MOVE_LABEL[theirMove].toLowerCase()} lands.`
          : !out ? `Both choose a ${MOVE_LABEL[move].toLowerCase()}: the blades clash.`
            : out > 0 ? WHY[move][theirMove]! + ' Your hit!' : WHY[theirMove][move]! + ' You are hit.', out > 0 ? 'good' : out ? 'bad' : '');
        await st.wait(420); if (out) sfx(out > 0 ? 'done' : 'error');
        await st.wait(1700);
        act = null;
      }
      const line = won > lost ? `You win, ${won} hits to ${lost}.` : won < lost ? `${foe.name} wins, ${lost} hits to ${won}.` : `Level, ${won} hits each.`;
      return { score: margin(won, lost, HITS), line };
    },
  };
}
