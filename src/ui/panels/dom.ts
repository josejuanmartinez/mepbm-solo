/** Tiny DOM helpers for panels (text always set via textContent). */
import { icon, type IconName } from '../icons';

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    e.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return e;
}

/** A figure and its meaning in a pill, led by a glyph (dialog summaries). */
export function factChip(glyph: IconName, value: string | number, text: string, tone = ''): HTMLSpanElement {
  return h('span', `fact-chip ${tone}`, icon(glyph), h('b', '', String(value)), text);
}

/** Button element with a click handler. */
export function button(label: string | Node, cls: string, onClick: (e: MouseEvent) => void, title?: string): HTMLButtonElement {
  const b = h('button', cls, label);
  b.type = 'button';
  if (title) b.title = title;
  b.addEventListener('click', onClick);
  return b;
}

/** Inline clickable hex label (XXYY) that centres the map. */
export function hexLink(label: string, onClick: () => void): HTMLButtonElement {
  return button(label, 'hex-link', (e) => {
    e.stopPropagation();
    onClick();
  }, 'Show on map');
}

/** Small coloured square for a nation/terrain colour. */
export function swatch(color: string, cls = 'swatch'): HTMLSpanElement {
  const s = h('span', cls);
  s.style.background = color;
  return s;
}
