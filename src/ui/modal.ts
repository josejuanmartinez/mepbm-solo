/** Modal dialogs, confirmation, toasts and the busy indicator (thin DOM helpers). */
import { icon, type IconName } from './icons';
import { h } from './panels/dom';
import { dress } from './theme/motifs';

export interface ModalButton {
  label: string;
  primary?: boolean;
  danger?: boolean;
  onClick?: () => void | boolean;
}

export interface ModalHandle {
  close(): void;
  root: HTMLElement;
  body: HTMLElement;
}

const openModals: ModalHandle[] = [];
let titles = 0;

/** Close the topmost modal; returns false if none was open. */
export function closeTopModal(): boolean {
  const m = openModals[openModals.length - 1];
  if (!m) return false;
  m.close();
  return true;
}

export function hasOpenModal(): boolean {
  return openModals.length > 0;
}

/**
 * Open a modal dialog. A button's onClick returning `false` keeps the dialog
 * open. Clicking the backdrop or Esc (via closeTopModal) closes it.
 */
export function openModal(title: string, content: Node | string, buttons: ModalButton[] = [{ label: 'Close' }], opts: { wide?: boolean; glyph?: IconName; onClose?: () => void } = {}): ModalHandle {
  const body = h('div', 'modal-body', content);
  const foot = h('div', 'modal-foot');
  const crest = h('span', 'modal-crest', icon(opts.glyph ?? 'scroll'));
  crest.setAttribute('aria-hidden', 'true');
  const heading = h('h2', '', title);
  heading.id = `modal-title-${++titles}`;
  const x = h('button', 'modal-x');
  x.type = 'button';
  x.setAttribute('aria-label', 'Dismiss');
  x.addEventListener('click', () => handle.close());
  const box = h('div', `modal${opts.wide ? ' wide' : ''}`, h('div', 'modal-head', crest, heading, x), body, foot);
  const root = dress(h('div', 'overlay', box));
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', heading.id);
  let closed = false;
  const handle: ModalHandle = {
    root,
    body,
    close() {
      if (closed) return;
      closed = true;
      root.remove();
      const i = openModals.indexOf(handle);
      if (i >= 0) openModals.splice(i, 1);
      opts.onClose?.();
    },
  };
  for (const b of buttons) {
    const btn = h('button', `btn${b.primary ? ' primary' : ''}${b.danger ? ' danger' : ''}`, b.label);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      if (b.onClick?.() === false) return;
      handle.close();
    });
    foot.append(btn);
  }
  root.addEventListener('pointerdown', (e) => {
    if (e.target === root) handle.close();
  });
  document.body.append(root);
  openModals.push(handle);
  const primary = foot.querySelector<HTMLButtonElement>('.btn.primary') ?? foot.querySelector<HTMLButtonElement>('.btn');
  primary?.focus();
  return handle;
}

/** Yes/no confirmation. */
export function confirmDialog(title: string, content: Node | string, okLabel = 'OK', cancelLabel = 'Cancel', glyph: IconName = 'help'): Promise<boolean> {
  return new Promise((resolve) => {
    let answered = false;
    openModal(
      title,
      content,
      [
        { label: cancelLabel, onClick: () => { answered = true; resolve(false); } },
        { label: okLabel, primary: true, onClick: () => { answered = true; resolve(true); } },
      ],
      { glyph, onClose: () => { if (!answered) resolve(false); } },
    );
  });
}

let toastHost: HTMLElement | null = null;
let centerHost: HTMLElement | null = null;

/** Short notification at the bottom centre; `center` shows it as an announcement over the middle of the map. */
export function toast(text: string, kind: 'info' | 'error' | 'ok' = 'info', ms = 3500, opts: { center?: boolean } = {}): void {
  let host: HTMLElement;
  if (opts.center) {
    const map = document.querySelector<HTMLElement>('.map-host');
    if (!centerHost || !centerHost.isConnected || (map && centerHost.parentElement !== map)) {
      centerHost?.remove();
      centerHost = h('div', `toasts center${map ? '' : ' fixed'}`);
      (map ?? document.body).append(centerHost);
    }
    host = centerHost;
  } else {
    if (!toastHost || !toastHost.isConnected) {
      toastHost = h('div', 'toasts');
      document.body.append(toastHost);
    }
    host = toastHost;
  }
  const t = dress(h('div', `toast ${kind}`, icon(kind === 'ok' ? 'check' : kind === 'error' ? 'fail' : 'letter'), h('span', '', text)));
  host.append(t);
  setTimeout(() => t.classList.add('fade'), ms - 400);
  setTimeout(() => t.remove(), ms);
}

/** Full-screen "working" indicator; returns a function that hides it. */
export function showBusy(text: string): () => void {
  const el = h('div', 'overlay busy', h('div', 'busy-box', h('div', 'hourglass', icon('hourglass')), h('div', 'busy-text', text)));
  document.body.append(el);
  return () => el.remove();
}

/** Let the browser paint (e.g. the busy indicator) before heavy synchronous work. */
export function nextPaint(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
}
