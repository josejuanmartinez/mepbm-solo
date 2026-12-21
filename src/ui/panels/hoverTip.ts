/**
 * One shared floating tooltip for compact controls (order tiles): shown at once on hover or
 * keyboard focus, placed above the control (below if there is no room), kept inside the window.
 * Fixed to the viewport, so scrolling panels never clip it.
 */
import { h } from './dom';

let tip: HTMLElement | null = null;
let owner: HTMLElement | null = null;

function hide(from?: HTMLElement): void {
  if (from && owner !== from) return;
  owner = null;
  if (tip) tip.hidden = true;
}

function show(el: HTMLElement, content: () => Node): void {
  tip ??= document.body.appendChild(h('div', 'hover-tip'));
  tip.setAttribute('role', 'tooltip');
  tip.replaceChildren(content());
  tip.hidden = false;
  owner = el;
  const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect(), gap = 6;
  const left = Math.min(Math.max(4, r.left + r.width / 2 - t.width / 2), window.innerWidth - t.width - 4);
  const top = r.top - t.height - gap >= 4 ? r.top - t.height - gap : r.bottom + gap;
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
  // A tile that re-renders away must not leave its tip behind.
  const watch = () => { if (owner !== el) return; if (!el.isConnected) hide(el); else requestAnimationFrame(watch); };
  requestAnimationFrame(watch);
}

/** Show `content` while the pointer is over `el` or it has keyboard focus. */
export function attachTip(el: HTMLElement, content: () => Node): void {
  el.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') show(el, content); });
  el.addEventListener('pointerleave', () => hide(el));
  el.addEventListener('focus', () => { if (el.matches(':focus-visible')) show(el, content); });
  el.addEventListener('blur', () => hide(el));
  el.addEventListener('click', () => hide(el));
}
