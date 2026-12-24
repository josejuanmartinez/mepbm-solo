/** The stage every minigame plays on: rules first, then the game, then the verdict. Leaving early costs nothing. */
import { icon, type IconName } from '../icons';
import { motion } from '../logic/motion';
import { openModal } from '../modal';
import { button, h } from '../panels/dom';
import { sfx } from '../sound';
import './minigames.css';

export interface Choice { label: string; glyph?: IconName; art?: HTMLElement; note?: string; /** The picture is the button. */ big?: boolean; /** Shown, but cannot be chosen. */ off?: boolean }

/** true won, false lost, 'even' drawn, null to come. */
export type Round = boolean | 'even' | null;

export interface Stage {
  /** Everything the game shows goes in here. */
  readonly el: HTMLElement;
  /** Stable dice: the same turn and character always meet the same game. */
  rand(): number;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: readonly T[]): T[];
  /** A pixel canvas, drawn at `scale` times its size. */
  canvas(w: number, h: number): { el: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
  /** Calls `draw` every frame with the time since the start, until the game ends. Returns a stop. */
  loop(draw: (ms: number) => void): () => void;
  wait(ms: number): Promise<void>;
  /** The line under the scene. */
  say(text: string, tone?: '' | 'good' | 'bad'): void;
  /** For screen readers only: what the pictures show. */
  tell(text: string): void;
  /** Buttons (also keys 1-9). With `seconds`, a fuse burns and -1 comes back when it is out. */
  ask(choices: readonly Choice[], seconds?: number): Promise<number>;
  /** Pips for the rounds. */
  tally(rounds: readonly Round[]): void;
}

export interface Game {
  title: string;
  glyph: IconName;
  /** How to play, one short line each. */
  how: string[];
  /** Pictures that explain the game better than words; animated until the intro closes. */
  demo?(stage: Stage): HTMLElement;
  /** What a win is worth, e.g. "Up to +5% strength". */
  prize: string;
  play(stage: Stage): Promise<{ score: number; line: string }>;
  /** What this score earned. */
  reward(score: number): string;
}

/** Set when the game is one of those played as the turn ends. */
export interface TurnStep { who: string; order: string; step: number; of: number; skipAll(): void }

const hash = (s: string) => { let n = 2166136261; for (const c of s) n = Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0; return n; };

/** Play a game. Resolves with the score (0-1), or null when the player left before the end. */
export function playGame(game: Game, seed: string, turn?: TurnStep): Promise<number | null> {
  return new Promise((resolve) => {
    let live = true, result: number | null = null, state = hash(seed) || 1;
    const el = h('div', 'mg-stage'), line = h('div', 'mg-line'), pips = h('div', 'mg-pips'), choices = h('div', 'mg-choices'), fuse = h('div', 'mg-fuse', h('i', ''));
    line.setAttribute('aria-live', 'polite');
    fuse.hidden = true;
    const box = h('div', 'mg');
    const modal = openModal(game.title, box, [], { wide: true, glyph: game.glyph, onClose: () => { live = false; window.removeEventListener('keydown', leave, true); resolve(result); } });
    modal.root.classList.add('mg-window');
    // Escape leaves wherever the focus is; the game screen ignores keys while a turn is ending.
    function leave(e: KeyboardEvent): void {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) modal.close();
    }
    window.addEventListener('keydown', leave, true);
    // A stray click beside the window must not end a game.
    modal.root.addEventListener('pointerdown', (e) => { if (e.target === modal.root) e.stopImmediatePropagation(); }, true);
    // Other keys belong to the game while it is open.
    modal.root.addEventListener('keydown', (e) => {
      const b = /^[1-9]$/.test(e.key) ? choices.querySelectorAll<HTMLButtonElement>('button')[Number(e.key) - 1] : undefined;
      if (b) { e.preventDefault(); b.click(); }
      e.stopPropagation();
    });
    const rand = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
    const stage: Stage = {
      el, rand,
      pick: (items) => items[Math.floor(rand() * items.length)]!,
      shuffle: (items) => { const a = [...items]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; } return a; },
      canvas(w, height) {
        const c = h('canvas', 'mg-canvas'); c.width = w; c.height = height;
        const ctx = c.getContext('2d')!; ctx.imageSmoothingEnabled = false;
        return { el: c, ctx };
      },
      loop(draw) {
        let on = true; const t0 = performance.now();
        const tick = (now: number) => { if (!on || !live) return; draw(Math.max(0, now - t0)); requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
        return () => { on = false; };
      },
      wait: (ms) => new Promise((r) => setTimeout(() => { if (live) r(); }, ms)),
      tell(text) { line.className = 'mg-line mg-unseen'; line.textContent = text; },
      say(text, tone = '') { line.className = 'mg-line ' + tone; line.textContent = text; },
      ask: (items, seconds) => new Promise((r) => {
        let timer = 0;
        const answer = (i: number) => {
          clearTimeout(timer);
          fuse.hidden = true;
          choices.querySelectorAll('button').forEach((b, n) => { b.disabled = true; b.classList.toggle('picked', n === i); });
          if (live) r(i);
        };
        choices.replaceChildren(...items.map((c, i) => {
          const b = button(h('span', c.big ? 'mg-choice mg-big' : 'mg-choice', h('kbd', '', String(i + 1)), c.art ?? (c.glyph ? icon(c.glyph) : null), h('span', '', h('b', '', c.label), c.note ? h('small', '', c.note) : null)), c.big ? 'mg-btn mg-pic' : 'mg-btn', () => answer(i));
          b.disabled = !!c.off;
          return b;
        }));
        choices.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
        // Reduced motion also means no rush.
        if (seconds && !motion.matches) {
          fuse.hidden = false;
          const bar = fuse.firstElementChild as HTMLElement;
          bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = `mg-burn ${seconds}s linear forwards`;
          timer = window.setTimeout(() => answer(-1), seconds * 1000);
        }
      }),
      tally(rounds) { pips.replaceChildren(...rounds.map((r) => h('i', r === null ? '' : r === 'even' ? 'even' : r ? 'won' : 'lost'))); },
    };
    const start = button('Play', 'btn primary mg-go', () => {
      stopDemo();
      box.replaceChildren(pips, el, line, fuse, choices);
      void game.play(stage).then(({ score, line: verdict }) => {
        if (!live) return;
        result = Math.max(0, Math.min(1, score));
        sfx(result >= .6 ? 'fanfare' : result > 0 ? 'done' : 'error');
        const stars = h('div', 'mg-stars', ...[.3, .6, .95].map((at) => h('i', result! >= at ? 'on' : '')));
        stars.setAttribute('aria-label', `${Math.round(result * 100)}%`);
        fuse.hidden = true;
        choices.replaceChildren(h('div', 'mg-verdict', stars, verdict ? h('p', '', verdict) : null, h('strong', result > 0 ? 'good' : '', game.reward(result))));
        line.textContent = '';
        const done = button('Continue', 'btn primary mg-go', () => modal.close());
        choices.append(done);
        done.focus();
      });
    });
    const stops: (() => void)[] = [], stopDemo = () => stops.forEach((f) => f());
    const demo = game.demo?.({ ...stage, loop: (draw) => { const stop = stage.loop(draw); stops.push(stop); return stop; } });
    const buttons = h('div', 'mg-actions', start);
    if (turn) {
      buttons.append(button('Skip', 'btn mg-skip', () => modal.close()));
      if (turn.step < turn.of) buttons.append(button('Skip all', 'btn mg-skip-all', () => { turn.skipAll(); modal.close(); }));
    }
    box.append(h('div', 'mg-intro',
      turn ? h('div', 'mg-who', h('b', '', turn.who), h('span', '', turn.order), turn.of > 1 ? h('small', '', `${turn.step} of ${turn.of}`) : null) : null, demo ? null : h('div', 'mg-medal', icon(game.glyph)), demo ?? null, game.how.length > 1 ? h('ol', '', ...game.how.map((t) => h('li', '', t))) : h('p', 'mg-one', game.how[0] ?? ''),
      h('div', 'mg-prize', icon('plus', 'sm'), game.prize), h('small', '', 'One try each turn. Losing or leaving costs nothing.'), buttons));
    start.focus();
  });
}
