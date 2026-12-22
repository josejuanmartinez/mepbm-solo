import { layoutRect } from '../fitScreen';
import { openModal } from '../modal';
import { button, h } from './dom';
import './bottom.css';

/** Fit complete rows into the space left by the map. Never split a card at the fold. */
export function bottomPages(bottom: HTMLElement) {
  const decks = bottom.querySelectorAll<HTMLElement>('.order-editor,.hex-info');
  const pages = new WeakMap<HTMLElement, number>();
  let active = 0;
  let frame = 0;
  function layout() {
    frame = 0;
    for (const deck of decks) {
      if (!deck.clientWidth) continue;
      deck.querySelector(':scope > .deck-tabs')?.remove();
      const columns = Array.from(deck.children) as HTMLElement[];
      const narrow = deck.clientWidth < columns.length * 255;
      active = Math.min(active, Math.max(0, columns.length - 1));
      const tabs = h('nav', 'deck-tabs');
      columns.forEach((column, i) => {
        column.classList.toggle('deck-away', narrow && i !== active);
        const header = column.firstElementChild as HTMLElement;
        if (!header) return;
        const label = (header.querySelector('h3') ?? header).firstChild?.textContent ?? '';
        if (narrow) {
          const tab = button(label.replace('Population centre','PC'), 'deck-tab', () => {
            active = i;
            layout();
          });
          tab.setAttribute('aria-pressed', String(i === active));
          tabs.append(tab);
        }
      });
      if (narrow) deck.prepend(tabs);
      for (const column of columns) {
        if (!column.clientWidth) continue;
        const header = column.firstElementChild as HTMLElement;
        if (!header) continue;
        header.querySelector('.deck-pages')?.remove();
        let body = column.children[1] as HTMLElement | undefined;
        if (deck.classList.contains('hex-info') && !body?.classList.contains('deck-body')) {
          body = h('div', 'deck-body');
          body.append(...Array.from(column.children).slice(1));
          for (const grid of body.querySelectorAll('.pc-yields')) {
            const heading = grid.previousElementSibling;
            if (heading?.matches('h3')) {
              const block = h('div', 'deck-resources');
              heading.before(block);
              block.append(heading,grid);
            }
          }
          column.append(body);
        }
        if (!body) continue;
        body.querySelectorAll(':scope > .deck-more').forEach(el => el.remove());
        const items = Array.from(body.children) as HTMLElement[];
        for (const item of items) item.classList.remove('deck-away');
        // A single profile needs no pagination, even during a zero-height layout pass.
        if (body.classList.contains('profile-body') && items.length === 1) continue;
        const groups: HTMLElement[][] = [[]];
        const available = body.clientHeight - parseFloat(getComputedStyle(body).paddingBottom);
        let origin = layoutRect(body).top;
        const padding = parseFloat(getComputedStyle(body).paddingTop);
        for (const item of items) {
          const rect = layoutRect(item);
          if (!rect.height) continue;
          if (rect.bottom - origin > available + .5 && groups.at(-1)!.length) {
            groups.push([]);
            origin = rect.top - padding;
          }
          groups.at(-1)!.push(item);
        }
        const current = Math.min(pages.get(column) ?? 0, groups.length - 1);
        const visible = groups[current]!;
        for (const item of items) item.classList.toggle('deck-away', !visible.includes(item));
        if (groups.length > 1) {
          const turn = (step: number) => {
            pages.set(column, (current + step + groups.length) % groups.length);
            layout();
            header.querySelector<HTMLButtonElement>(step > 0 ? '.page-next' : '.page-prev')?.focus({preventScroll:true});
          };
          const prev = button('\u2039', 'page-prev', () => turn(-1), 'Previous page');
          const next = button('\u203a', 'page-next', () => turn(1), 'Next page');
          header.append(h('span','deck-pages',prev, (current+1) + '/' + groups.length, next));
        }
        // Very short windows can be smaller than one indivisible card.
        if (body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 1) {
          const title = (header.querySelector('h3') ?? header).firstChild?.textContent ?? 'Details';
          const more = button('View ' + title, 'btn deck-more', () => {
            const full = h('div','deck-details');
            const anchor = visible.at(-1)?.nextSibling ?? null;
            full.append(...visible);
            const dialog = openModal(title, full, undefined, {wide:true, glyph:'eye', onClose: () => {
              for (const el of visible) body.insertBefore(el, anchor?.parentNode === body ? anchor : null);
              schedule();
            }});
            full.addEventListener('click', e => {
              if ((e.target as Element).closest('.chip,.nearby-host')) dialog.close();
            });
          });
          for (const item of visible) item.classList.add('deck-away');
          body.append(more);
        }
      }
    }
    // Only observe game-driven changes, not page controls inserted above.
    changes.takeRecords();
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(layout);
  }
  const changes = new MutationObserver(() => { active = 0; schedule(); });
  const sizes = new ResizeObserver(schedule);
  for (const deck of decks) {
    changes.observe(deck, {childList:true});
    sizes.observe(deck);
  }
  document.fonts.addEventListener('loadingdone',schedule);
  schedule();
  return () => {
    changes.disconnect();
    sizes.disconnect();
    document.fonts.removeEventListener('loadingdone',schedule);
    cancelAnimationFrame(frame);
  };
}
