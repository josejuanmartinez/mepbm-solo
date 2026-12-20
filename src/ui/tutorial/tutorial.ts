/** Runs the guided tour: camera, selection, panels and a highlight ring, narrated in the adviser's bubble. */
import { layoutRect, layoutViewport } from '../fitScreen';
import type { GameUi } from '../context';
import { icon } from '../icons';
import { motion } from '../logic/motion';
import { button, h } from '../panels/dom';
import { adviceBlock } from '../panels/adviceText';
import type { TourTab, TutorialStep } from './steps';
import './tutorial.css';

export interface TourHost {
  ui: GameUi;
  /** Where the spotlight looks for its targets (the game screen). */
  scope: HTMLElement;
  openTab(tab: TourTab): void;
  showPanel(side: 'left' | 'bottom'): void;
  /** Unfold the allied plans and open the first letter, or close them again. */
  alliedPlans(open: boolean): void;
  /** Show the letter-writing card at a hex, or close it (null). */
  letter(hex: string | null): void;
  /** Redraw the bubble (the adviser renders the tour inside it). */
  rerender(): void;
  /** The tour ended (finished or skipped). */
  ended(finished: boolean): void;
}

const STORAGE = 'mepbm.tour.v1';
const GLIDE_MS = 900;

/** Whether the player has already finished or dismissed the tour on this device. */
export function tourSeen(): boolean {
  try { return localStorage.getItem(STORAGE) !== null; } catch { return true; }
}
export function markTourSeen(how: 'done' | 'dismissed'): void {
  try { localStorage.setItem(STORAGE, how); } catch { /* Session only */ }
}

export class Tour {
  private index = 0;
  private readonly ring = h('div', 'tour-ring');
  private frame = 0;
  /** Rings on the controls the step's text names (pills with data-target); the hovered one glows. */
  private readonly minor: HTMLElement[] = [];
  private hot: string | null = null;
  private readonly hover = (e: PointerEvent) => {
    this.hot = (e.target as Element | null)?.closest?.<HTMLElement>('.ui-pill[data-target]')?.dataset.target ?? null;
  };
  /** What the player was looking at, given back when the tour ends. */
  private readonly before: { selected: string | null; camera: ReturnType<GameUi['map']['saveCamera']>; hidden: string[] };

  constructor(private readonly host: TourHost, private readonly steps: TutorialStep[]) {
    const shell = host.scope.querySelector('.app-shell');
    this.before = { selected: host.ui.selectedCharacterId(), camera: host.ui.map.saveCamera(),
      hidden: ['hide-left', 'hide-bottom'].filter((c) => shell?.classList.contains(c)) };
    this.ring.setAttribute('aria-hidden', 'true');
    this.ring.hidden = true;
    document.body.append(this.ring);
    document.addEventListener('pointerover', this.hover, true);
    this.go(0);
    const follow = (): void => { this.place(); this.frame = requestAnimationFrame(follow); };
    this.frame = requestAnimationFrame(follow);
  }

  get step(): TutorialStep { return this.steps[this.index]!; }

  /** Move to a step and stage it: panels and selection first, then the camera, then the marks. */
  go(i: number): void {
    if (this.steps[this.index]?.plans) this.host.alliedPlans(false);
    if (this.steps[this.index]?.letter) this.host.letter(null);
    this.index = Math.max(0, Math.min(this.steps.length - 1, i));
    const s = this.step;
    const { ui } = this.host;
    if (s.select) { this.host.showPanel('bottom'); ui.selectCharacter(s.select, false); }
    if (s.show) { this.host.showPanel('bottom'); ui.showHex(s.show, false); }
    if (s.tab) this.host.openTab(s.tab);
    if (s.hex) ui.map.centerOn(s.hex, s.zoom, motion.matches ? 0 : GLIDE_MS);
    ui.map.setMarks(s.mark ?? []);
    // After the camera: opening a letter takes the map to where that move ends.
    if (s.plans) this.host.alliedPlans(true);
    if (s.letter) this.host.letter(s.letter);
    this.host.scope.querySelector('.adviser')?.classList.toggle('tour-dock-left', s.dock === 'left');
    this.target()?.scrollIntoView({ block: 'nearest' });
    this.host.rerender();
  }

  next(): void { if (this.index === this.steps.length - 1) this.end(true); else this.go(this.index + 1); }
  back(): void { this.go(this.index - 1); }

  end(finished: boolean): void {
    cancelAnimationFrame(this.frame);
    document.removeEventListener('pointerover', this.hover, true);
    if (this.step.plans) this.host.alliedPlans(false);
    if (this.step.letter) this.host.letter(null);
    this.host.scope.querySelector('.adviser')?.classList.remove('tour-dock-left');
    this.ring.remove();
    for (const r of this.minor) r.remove();
    this.host.ui.map.setMarks([]);
    if (this.before.selected) this.host.ui.selectCharacter(this.before.selected, false);
    this.host.ui.map.restoreCamera(this.before.camera);
    this.host.scope.querySelector('.app-shell')?.classList.add(...this.before.hidden);
    markTourSeen(finished ? 'done' : 'dismissed');
    this.host.ended(finished);
  }

  private target(): HTMLElement | null {
    const sel = this.step.spot;
    if (!sel) return null;
    const el = this.host.scope.querySelector<HTMLElement>(sel);
    return el && el.getClientRects().length ? el : null;
  }

  private place(): void {
    this.placeRing(this.ring, this.target());
    const named = [...new Set([...document.querySelectorAll<HTMLElement>('.tour-copy .ui-pill[data-target]')].map((p) => p.dataset.target!))];
    named.forEach((sel, i) => {
      const ring = this.minor[i] ?? this.minor[this.minor.push(Object.assign(h('div', 'tour-ring tour-ring-minor'), { hidden: true })) - 1]!;
      if (!ring.isConnected) document.body.append(ring);
      ring.classList.toggle('hot', sel === this.hot);
      const el = [...this.host.scope.querySelectorAll<HTMLElement>(sel)].find((x) => x.getClientRects().length) ?? null;
      this.placeRing(ring, el);
    });
    for (const ring of this.minor.slice(named.length)) ring.hidden = true;
  }

  private placeRing(ring: HTMLElement, el: HTMLElement | null): void {
    const r = el ? layoutRect(el) : undefined;
    if (!r || r.width < 2 || r.height < 2) { ring.hidden = true; return; }
    // Keep the whole ring on screen, even around panels as wide as the window.
    const pad = 4, edge = 3;
    const left = Math.max(edge, r.left - pad), top = Math.max(edge, r.top - pad);
    const view = layoutViewport();
    const right = Math.min(view.width - edge, r.right + pad), bottom = Math.min(view.height - edge, r.bottom + pad);
    ring.hidden = false;
    Object.assign(ring.style, { left: left + 'px', top: top + 'px', width: right - left + 'px', height: bottom - top + 'px' });
  }

  /** The bubble's content for the current step. */
  render(bubble: HTMLElement): void {
    const s = this.step;
    const last = this.index === this.steps.length - 1;
    const skip = button('Skip tour', 'link-btn tour-skip', () => this.end(false));
    const head = h('div', 'tour-head', h('span', 'tour-count', `${this.index + 1} / ${this.steps.length}`), skip);
    const progress = h('div', 'tour-progress');
    progress.style.setProperty('--tour-done', ((this.index + 1) / this.steps.length) * 100 + '%');
    const back = button('Back', 'btn small', () => this.back());
    back.disabled = this.index === 0;
    const next = button(last ? 'Finish' : 'Next', 'btn small tour-next', () => this.next());
    bubble.replaceChildren(
      head, progress,
      h('div', 'advice-copy tour-copy', icon(s.glyph), h('div', '', h('h4', '', s.title), adviceBlock(this.host.ui.rules, s))),
      h('div', 'tour-nav', back, next),
    );
    bubble.scrollTop = 0;
    next.focus({ preventScroll: true });
  }

  /** Arrow keys page through the tour; Escape skips it. Returns true when handled. */
  key(e: KeyboardEvent): boolean {
    if (e.key === 'ArrowRight') this.next();
    else if (e.key === 'ArrowLeft') this.back();
    else if (e.key === 'Escape') this.end(false);
    else return false;
    return true;
  }
}
