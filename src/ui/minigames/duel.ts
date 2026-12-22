/** Strike, Parry, Feint: three passes against a rival who gives the game away. */
import type { Character, GameState } from '../../engine/types';
import type { Game, Choice } from './arena';
import { backdrop, burst, troupe } from './actors';
import { sfx } from '../sound';

/** Move i beats move (i + 1) % 3: a strike catches a feint, a feint fools a parry, a parry stops a strike. */
const MOVES: Choice[] = [
  { label: 'Strike', glyph: 'swords', note: 'catches a feint' },
  { label: 'Feint', glyph: 'stealth', note: 'fools a parry' },
  { label: 'Parry', glyph: 'shield', note: 'stops a strike' },
];
const TELLS = [
  ['A shoulder drops, and the knuckles whiten.', 'A loud breath in, through the nose.'],
  ['Your rival stares hard at your left foot. Nobody is that interested in a foot.', 'Your rival winks. It is not a good wink.'],
  ['Your rival sinks back on one heel, blade held across the chest.', 'Your rival has gone very still, and is counting under their breath.'],
];
const WON = ['You strike first. A button flies off.', 'They stab the air where you used to be.', 'Clang! Their sword arm sings like a bell.'];
const LOST = ['A smack with the flat of the blade. Embarrassing.', 'You fall for it completely.', 'Your swing is caught, and handed back.'];

export function duelGame(state: GameState, me: Character, foe: Character, mine: number, theirs: number, percent: number): Game {
  // The better fighter reads the other more surely.
  const sure = Math.round(Math.max(55, Math.min(90, 72 + (mine - theirs) / 4)));
  return {
    title: `${me.name} against ${foe.name}`, glyph: 'challenge',
    how: ['Three passes. Strike catches a feint, a feint fools a parry, a parry stops a strike.', `Watch your rival before you choose: ${me.name} reads them right ${sure}% of the time.`, 'A rival never makes the same move twice running.'],
    prize: `Up to +${percent}% duel strength`,
    reward: (s) => (Math.round(percent * s) ? `+${Math.round(percent * s)}% duel strength against ${foe.name}` : 'No bonus. The duel goes ahead as usual.'),
    async play(st) {
      const W = 300, H = 128, { el, ctx } = st.canvas(W, H), G = 116;
      st.el.append(el);
      const a = troupe(state, me.nationId), b = troupe(state, foe.nationId);
      let clash: { t0: number; me: number; foe: number; out: number } | null = null, clock = 0;
      st.loop((ms) => {
        clock = ms;
        backdrop(ctx, W, H, ['#1d2138', '#33365a', '#6a4c68', '#b87860'], ['#6b5636', '#574529', '#43351f'], 84);
        // A ring of onlookers, bobbing.
        for (let i = 0; i < 13; i++) { ctx.fillStyle = ['#4a3042', '#3b2c44', '#54363c'][i % 3]!; const y = 74 + Math.round(Math.sin(ms / 260 + i * 1.7)); ctx.fillRect(8 + i * 23, y, 11, 14); ctx.fillStyle = '#c08a66'; ctx.fillRect(11 + i * 23, y - 6, 6, 6); }
        const t = clash ? Math.min(1, (ms - clash.t0) / 1300) : 0, near = t < .35 ? t / .35 : t > .75 ? (1 - t) / .25 : 1, beat = clash ? 2 + t * 13 : ms / 100;
        const hurt = (side: number) => (clash && clash.out === -side && t > .4 && t < .95 ? Math.sin(((t - .4) / .55) * Math.PI) : 0);
        const lunge = (m: number) => (m === 2 ? 26 : 54);
        const pose = (m: number) => (clash ? (m === 2 ? 'still' as const : 'drill' as const) : 'idle' as const);
        const h1 = hurt(1), h2 = hurt(-1);
        a(ctx, { x: 76, y: G, k: 1.25, dx: (clash ? near * lunge(clash.me) : 0) - h1 * 34, dy: -h1 * 16, spin: -h1 * .7, beat, motion: pose(clash?.me ?? 0) });
        b(ctx, { x: W - 76, y: G, k: 1.25, flip: true, dx: -(clash ? near * lunge(clash.foe) : 0) + h2 * 34, dy: -h2 * 16, spin: -h2 * .7, beat: beat + 4, motion: pose(clash?.foe ?? 0) });
        if (clash && t > .35 && t < .7) burst(ctx, W / 2, G - 44, (t - .35) / .35, clash.out ? '#ffd76a' : '#dff4ff');
      });
      const rounds: (boolean | null)[] = [null, null, null];
      let points = 0, last = -1;
      for (let r = 0; r < 3; r++) {
        st.tally(rounds);
        const options = [0, 1, 2].filter((m) => m !== last), move = st.pick(options);
        last = move;
        const seen = st.rand() * 100 < sure ? move : st.pick(options.filter((m) => m !== move));
        st.say(st.pick(TELLS[seen]!));
        const pick = await st.ask(MOVES, 9);
        const out = pick < 0 ? -1 : pick === move ? 0 : (pick + 1) % 3 === move ? 1 : -1;
        clash = { t0: clock, me: pick < 0 ? 2 : pick, foe: move, out };
        points += out > 0 ? 1 : out === 0 ? .5 : 0;
        rounds[r] = out > 0 ? true : out < 0 ? false : null;
        await st.wait(480); sfx(out > 0 ? 'done' : out ? 'error' : 'seal');
        st.tally(rounds);
        const them = MOVES[move]!.label.toLowerCase();
        st.say(`${foe.name} chose to ${them}. ` + (out > 0 ? WON[pick]! : out < 0 ? (pick < 0 ? 'You were admiring the view.' : LOST[move]!) : 'Same idea! Blades clang, and both of you nod politely.'), out > 0 ? 'good' : out < 0 ? 'bad' : '');
        await st.wait(2400);
        clash = null;
      }
      return { score: points / 3, line: points >= 3 ? 'Flawless. The onlookers want it done again, slower.' : points >= 2 ? 'You have the measure of this one.' : points >= 1 ? 'Honours roughly even. Your ears are ringing.' : 'You trip over your own scabbard. Your rival is polite enough not to laugh.' };
    },
  };
}
