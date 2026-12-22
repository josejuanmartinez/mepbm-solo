/**
 * In-game tooltips. Every element with a `title` (or `data-tip`) shows a styled scroll
 * almost at once instead of the browser's slow native tooltip. The native title is moved
 * to `data-tip` on first hover so the browser never shows its own.
 * First line = heading; the rest is body text. Amounts of resources, troops, ranks, morale etc.
 * are drawn with their glyphs (appendValues).
 */
import { layoutPoint, layoutRect, layoutViewport } from './fitScreen';
import { appendValues } from './panels/resultLine';

const DELAY_MS = 80;

/** Elements whose tip is a built card (spells, artifacts) instead of lines of text. */
const cards = new WeakMap<Element, () => HTMLElement>();
/** Show `build()` as the element's tip. `text` stays as its plain-text title. */
export function cardTip(el: HTMLElement, text: string, build: () => HTMLElement): void {
  el.title = text;
  cards.set(el, build);
}

export function installTooltips(doc: Document = document): () => void {
  const tip = doc.createElement('div');
  tip.className = 'game-tip';
  tip.setAttribute('role', 'tooltip');
  // A manual popover lives in the top layer, so it also shows above modal dialogs.
  const popover = typeof (tip as { showPopover?: unknown }).showPopover === 'function';
  if (popover) tip.setAttribute('popover', 'manual');
  doc.body.append(tip);
  let open = false;
  const reveal = () => {
    if (popover) {
      // Re-entering the top layer puts it above any dialog opened since.
      if (tip.matches(':popover-open')) tip.hidePopover();
      tip.showPopover();
    } else tip.hidden = false;
    open = true;
  };
  const conceal = () => {
    tip.querySelector('.magic-card')?.remove(); // its animation stops with it
    if (popover) { if (tip.matches(':popover-open')) tip.hidePopover(); } else tip.hidden = true;
    open = false;
  };
  conceal();
  let target: HTMLElement | null = null;
  let timer = 0;
  let x = 0, y = 0;

  const textOf = (el: HTMLElement): string => {
    const t = el.getAttribute('title');
    if (t) { el.dataset.tip = t; el.removeAttribute('title'); }
    return el.dataset.tip ?? '';
  };
  const place = () => {
    const pad = 14, r = layoutRect(tip), view = layoutViewport(), at = layoutPoint({ clientX: x, clientY: y });
    let left = at.x + pad, top = at.y + pad + 6;
    if (left + r.width > view.width - 6) left = Math.max(6, at.x - r.width - pad);
    if (top + r.height > view.height - 6) top = Math.max(6, at.y - r.height - pad);
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  };
  const show = () => {
    if (!target || !target.isConnected) return hide();
    const text = textOf(target);
    if (!text) return hide();
    const [head, ...rest] = text.split('\n');
    tip.replaceChildren();
    const card = cards.get(target)?.();
    tip.classList.toggle('card', !!card);
    if (card) {
      tip.append(card);
      appear();
      return;
    }
    const h = doc.createElement('div');
    h.className = 'game-tip-head';
    appendValues(h, head!, false, true); // resources, troops, morale... as glyphs
    tip.append(h);
    for (const line of rest.filter(Boolean)) {
      const p = doc.createElement('div');
      p.className = 'game-tip-line';
      appendValues(p, line, false, true);
      tip.append(p);
    }
    appear();
  };
  const appear = () => {
    reveal();
    tip.classList.remove('in');
    void tip.offsetWidth;
    tip.classList.add('in');
    place();
  };
  const hide = () => {
    clearTimeout(timer);
    target = null;
    conceal();
  };
  const over = (e: PointerEvent) => {
    const el = (e.target as Element | null)?.closest?.('[title],[data-tip]') as HTMLElement | null;
    if (el === target) return;
    clearTimeout(timer);
    target = el;
    if (!el) { conceal(); return; }
    textOf(el);
    x = e.clientX; y = e.clientY;
    timer = window.setTimeout(show, open ? 0 : DELAY_MS);
  };
  const move = (e: PointerEvent) => {
    x = e.clientX; y = e.clientY;
    if (open) place();
  };
  const focus = (e:FocusEvent) => {
    const el = e.target;
    if (!(el instanceof HTMLElement) || !el.matches(':focus-visible') || !(el.title || el.dataset.tip)) return;
    hide();
    target=el;
    const rect=el.getBoundingClientRect();
    x=rect.left; y=rect.bottom;
    timer=window.setTimeout(show,DELAY_MS);
  };
  doc.addEventListener('focusin',focus,true);
  doc.addEventListener('focusout',hide,true);
  doc.addEventListener('pointerover', over, true);
  doc.addEventListener('pointermove', move, { capture: true, passive: true });
  doc.addEventListener('pointerdown', hide, true);
  doc.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);
  return () => {
    hide();
    doc.removeEventListener('focusin',focus,true);
    doc.removeEventListener('focusout',hide,true);
    doc.removeEventListener('pointerover', over, true);
    doc.removeEventListener('pointermove', move, true);
    doc.removeEventListener('pointerdown', hide, true);
    doc.removeEventListener('scroll', hide, true);
    window.removeEventListener('blur', hide);
    tip.remove();
  };
}
