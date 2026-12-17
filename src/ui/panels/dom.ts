/** Tiny DOM helpers for panels (text always set via textContent). */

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

/** Small coloured square for a nation/terrain colour. */
export function swatch(color: string, cls = 'swatch'): HTMLSpanElement {
  const s = h('span', cls);
  s.style.background = color;
  return s;
}
