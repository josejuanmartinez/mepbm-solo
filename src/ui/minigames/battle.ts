/** Read the Line: guess the enemy captain's next move from what his men are doing, and counter it. */
import type { GameState } from '../../engine/types';
import type { Game, Choice } from './arena';
import { backdrop, burst, troupe, type Actor } from './actors';
import { sfx } from '../sound';

/** Enemy move i is beaten by answer i. */
const MOVES = [
  { name: 'charged', plan: 'a charge', clues: ['Boots stamp. Someone over there is chewing a shield.', 'The front rank leans forward and starts to growl.', 'Their drummer has lost all self-control.'], win: 'They run straight onto your spears and think better of it.' },
  { name: 'locked shields', plan: 'a shield wall', clues: ['Shields clack together, one after another.', 'They shuffle shoulder to shoulder. Someone complains about elbows.', 'The whole line crouches and goes very quiet.'], win: 'You stroll round the side. The wall is facing the wrong way.' },
  { name: 'tried your flank', plan: 'a flank attack', clues: ['Dust drifts behind the hill on the left.', 'Half their back rank has gone somewhere. Nobody will say where.', 'Three men tiptoe past a bush. The bush has legs too.'], win: 'They creep round the side and meet a wall of grinning shields.' },
] as const;
const ANSWERS: Choice[] = [
  { label: 'Brace spears', glyph: 'levies', note: 'stops a charge' },
  { label: 'Go round them', glyph: 'boot', note: 'beats a shield wall' },
  { label: 'Close ranks', glyph: 'shield', note: 'holds a flank attack' },
];
const LOSS = ['Your line folds up like a wet tent.', 'Several helmets leave without their owners.', 'Your standard-bearer is now holding only the stick.'];

export function battleGame(state: GameState, foe: string | null, scouted: boolean, percent: number): Game {
  return {
    title: 'Read the Line', glyph: 'swords',
    how: ['Three times, a clue shows what the enemy is about to do.', 'Pick the order that beats it before the fuse burns out.', 'Once, their captain bluffs: a captain who looks too pleased means the clue is a lie.',
      ...(scouted ? ['Your scouts have seen this army: they rule out one move in the first round.'] : [])],
    prize: `Up to +${percent}% army strength this turn`,
    reward: (s) => (Math.round(percent * s) ? `+${Math.round(percent * s)}% army strength this turn` : 'No bonus. The army fights as usual.'),
    async play(st) {
      const W = 340, H = 118, { el, ctx } = st.canvas(W, H), G = 106;
      st.el.append(el);
      const ours = troupe(state, state.playerNationId), theirs = troupe(state, foe, foe ? undefined : '#6d5140');
      let act: { t0: number; move: number; won: boolean } | null = null, smug = false, clock = 0;
      const N = 7;
      const spot = (i: number, side: number): Actor => ({ x: side < 0 ? 26 + i * 15 + (i % 2) * 4 : W - 26 - i * 15 - (i % 2) * 4, y: G - (i % 2) * 7, flip: side > 0 });
      st.loop((ms) => {
        clock = ms;
        backdrop(ctx, W, H, ['#23263f', '#4a3a58', '#8b5560', '#d38a5c'], ['#4c5a34', '#3d4a2c', '#2f3a24'], 78);
        const t = act ? (ms - act.t0) / 1700 : 0, beat = ms / 90;
        for (const side of [1, -1]) for (const row of [1, 0]) for (let i = 0; i < N; i++) if (i % 2 === row) {
          const a = spot(i, side), us = side < 0;
          a.beat = beat + i * 5;
          if (act && t < 1) {
            const loser = act.won !== us, attacker = act.move === 1 ? us : !us;
            const rush = Math.min(1, t / .4) * 62 * (attacker ? 1 : .15);
            a.motion = t < .4 && attacker ? 'walk' : 'drill';
            a.dx = -side * rush;
            if (t > .4) {
              const f = (t - .4) / .6;
              if (loser) {
                // Head over heels, back to where they came from.
                a.dx = -side * rush * (1 - f) + side * Math.sin(f * Math.PI) * 14; a.dy = -Math.sin(f * Math.PI) * (18 + (i * 7) % 22); a.spin = f * Math.PI * 2 * -side * (a.flip ? -1 : 1);
              } else { a.dx = -side * rush * (1 - f); a.dy = -Math.abs(Math.sin(f * 14 + i)) * 4; }
            }
          }
          (us ? ours : theirs)(ctx, a);
        }
        if (act && t > .38 && t < .8) burst(ctx, W / 2, G - 20, (t - .38) / .42);
        // Their captain, on a hump behind the line.
        const nod = smug ? Math.sin(ms / 110) * 1.5 : 0;
        ctx.fillStyle = '#39452a'; ctx.fillRect(W - 24, G - 30, 24, 14);
        theirs(ctx, { x: W - 12, y: G - 29, dy: nod, flip: true, k: .7, beat: ms / 120, motion: smug ? 'speak' : 'idle' });
        if (smug) { ctx.fillStyle = '#ffe9a8'; ctx.font = '12px monospace'; ctx.fillText('\u266a', W - 30, G - 62 - Math.abs(nod) * 2); }
        if (act && act.won && t > .5) { ctx.fillStyle = '#c9b27a'; const f = Math.min(1.4, (t - .5) * 2); ctx.fillRect(Math.round(W - 16 - f * 34), Math.round(G - 72 + (f - .5) ** 2 * 60 - 15), 9, 5); }
      });
      const bluff = Math.floor(st.rand() * 3), rounds: (boolean | null)[] = [null, null, null];
      let last = -1;
      for (let r = 0; r < 3; r++) {
        st.tally(rounds);
        let move = Math.floor(st.rand() * 3);
        if (move === last) move = (move + 1 + Math.floor(st.rand() * 2)) % 3;
        last = move;
        const told = r === bluff ? (move + 1 + Math.floor(st.rand() * 2)) % 3 : move;
        smug = r === bluff;
        const spy = scouted && r === 0 ? ` Your scout whispers: "Whatever it is, it's not ${MOVES[(move + (told === (move + 1) % 3 ? 2 : 1)) % 3]!.plan}."` : '';
        st.say(st.pick(MOVES[told]!.clues) + (smug ? ' Their captain is humming, and looks far too pleased.' : '') + spy);
        const pick = await st.ask(ANSWERS, spy ? 14 : 10), won = pick === move;
        smug = false;
        act = { t0: clock, move, won };
        rounds[r] = won;
        st.tally(rounds);
        st.say(`They ${MOVES[move]!.name}. ` + (won ? MOVES[move]!.win : pick < 0 ? 'You were still deciding.' : st.pick(LOSS)), won ? 'good' : 'bad');
        await st.wait(650); sfx(won ? 'done' : 'error');
        await st.wait(2300);
        act = null;
      }
      const wins = rounds.filter(Boolean).length;
      return { score: wins / 3, line: ['Their captain sends you a thank-you note.', 'You saw one coming. The men are politely impressed.', 'Your captains nod. One of them takes notes.', 'You read them like a tavern sign. Their captain has lost his hat.'][wins]! };
    },
  };
}
