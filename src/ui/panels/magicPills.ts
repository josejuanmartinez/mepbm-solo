/** Spell and artifact pills for a character (hover: level, proficiency, effects, why an artifact is inert). */
import { layoutRect, layoutViewport } from '../fitScreen';
import { artifactUsable, spellLevel, spellRank } from '../../engine/arcana';
import { weaponPower, wieldedWeapon } from '../../engine/effects';
import type { Character, GameState, RulesConfig } from '../../engine/types';
import { effectText } from '../logic/effectText';
import { icon } from '../icons';
import { h } from './dom';

/**
 * `onWield` (own characters): weapons get a tick; clicking one makes it the weapon in use.
 * Only one combat artifact counts at a time, so the others are shown asleep.
 */
export function magicPills(state: GameState, c: Character, rules: RulesConfig, onWield?: (artifactId: string) => void): HTMLElement | null {
  if (!c.spells.length && !c.artifacts.length) return null;
  const weapon = wieldedWeapon(state, c);
  const weapons = c.artifacts.filter((id) => weaponPower(state, id) > 0);
  const list = h('div', 'oe-spells', ...c.spells.map((id) => {
          const sp = state.spells[id];
          const chip = h('span', 'spell-chip', icon('mage', 'sm'), sp?.name ?? id, h('small', '', `Lv${spellLevel(c, id, rules)} ${spellRank(c, id)}%`));
          chip.title = `${sp?.name ?? id}: level ${spellLevel(c, id, rules)}, ${spellRank(c, id)}% proficiency`
            + (sp?.effects.length ? '\n' + sp.effects.map((e) => effectText(state, e)).join('; ') : '');
          return chip;
        }), ...c.artifacts.map((id) => {
          const a = state.artifacts[id];
          if (!a) return null;
          // Aligned artifacts only work for their side, and rank bonuses need the base rank.
          const usable = artifactUsable(state, a, c.nationId);
          const rankOk = !a.requiredRank || (c.ranks[a.requiredRank.kind] ?? 0) >= a.requiredRank.min;
          const zero = a.effects.filter((e) => e.type === 'rankBonus' && !(c.ranks[e.rank] > 0)).map((e) => (e as { rank: string }).rank);
          const wasted = zero.length > 0 && zero.length === a.effects.length;
          const isWeapon = weaponPower(state, id) > 0;
          const spare = isWeapon && weapons.length > 1 && id !== weapon;
          const tick = isWeapon && weapons.length > 1 ? h('span', 'wield-tick' + (id === weapon ? ' on' : ''), id === weapon ? '\u2714' : '') : null;
          const chip = h('span', 'spell-chip artifact-chip' + (usable && rankOk && !wasted && !spare ? '' : ' inert') + (tick && onWield ? ' pickable' : ''),
            tick, icon(isWeapon ? 'swords' : 'chest', 'sm'), a.name);
          if (tick && onWield && id !== weapon) chip.addEventListener('click', (ev) => { ev.stopPropagation(); onWield(id); });
          const why = !usable ? `\nNo effect: only ${a.alignment === 'free' ? 'Free People' : a.alignment === 'dark' ? 'Dark Servant' : ''} nations can use it.`
            : !rankOk ? `\nNo effect: needs ${a.requiredRank!.kind} ${a.requiredRank!.min}.` : '';
          chip.title = `${a.name} (artifact, ${a.alignment === 'neutral' ? 'no alignment' : a.alignment})\n`
            + (a.effects.map((e) => effectText(state, e)).join('; ') || 'no known power') + why
            + (isWeapon && weapons.length > 1 ? (id === weapon
              ? `\nIn use: only one weapon counts at a time.`
              : `\nNot in use: only one weapon counts at a time.${onWield ? ' Click to fight with this one instead.' : ''}`) : '')
            + (zero.length ? `\nNo effect for ${c.name}: a ${zero.join('/')} rank of 0 cannot be raised by an artifact. Give it to a character with that skill (Transfer Artifact) to use it.` : '');
          return chip;
        }));
  collapseOverflow(list);
  return list;
}

/**
 * Where CSS caps the list's height (the narrow character card), chips that do not fit are
 * hidden behind a "+N more" pill. Clicking it opens a floating panel (a popover, so the card's
 * own height cannot clip it) holding those chips; they return to the list when it closes.
 */
function collapseOverflow(list: HTMLElement): void {
  const more = h('button', 'spell-chip more-chip');
  more.type = 'button';
  const pop = h('div', 'oe-spells spell-popover');
  pop.popover = 'auto';
  pop.addEventListener('toggle', (ev) => {
    if ((ev as ToggleEvent).newState === 'open') return;
    // Put the chips back in order, then hide again whatever does not fit.
    for (const el of [...pop.children]) list.insertBefore(el, more.isConnected ? more : null);
    pop.remove();
    fit();
  });
  more.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const hidden = [...list.children].filter((el) => el !== more && (el as HTMLElement).hidden) as HTMLElement[];
    if (!hidden.length) return;
    for (const el of hidden) { el.hidden = false; pop.append(el); }
    document.body.append(pop);
    pop.showPopover();
    // Below the pill, or above it when there is no room underneath.
    const r = layoutRect(more), pr = layoutRect(pop), view = layoutViewport();
    pop.style.left = `${Math.max(8, Math.min(r.left, view.width - pr.width - 8))}px`;
    pop.style.top = `${r.bottom + 4 + pr.height > view.height ? Math.max(8, r.top - 4 - pr.height) : r.bottom + 4}px`;
  });
  const fit = (): void => {
    more.remove();
    for (const el of list.children) (el as HTMLElement).hidden = false;
    // In the character card the list may use all the height left below it.
    const body = list.closest<HTMLElement>('.character-profile .profile-body');
    // The card centres its content; when the spells overflow, pin it to the top so the list gets every row.
    const head = list.closest<HTMLElement>('.oe-head');
    head?.classList.add('spells-tight');
    if (body) {
      list.style.maxHeight = 'none';
      list.style.maxHeight = `${Math.max(42, Math.floor(layoutRect(body).bottom - layoutRect(list).top - 4))}px`;
    }
    if (list.scrollHeight <= list.clientHeight + 1) {
      head?.classList.remove('spells-tight');
      if (body) list.style.maxHeight = `${Math.max(42, Math.floor(layoutRect(body).bottom - layoutRect(list).top - 4))}px`;
      return;
    }
    list.append(more);
    // Drop chips from the end until the pill itself fits in the visible rows.
    const chips = [...list.children].filter((el) => el !== more) as HTMLElement[];
    let hidden = 0;
    for (let i = chips.length - 1; i > 0 && list.scrollHeight > list.clientHeight + 1; i--) {
      chips[i]!.hidden = true;
      hidden++;
      more.textContent = `+${hidden} more`;
    }
    more.title = chips.filter((el) => el.hidden).map((el) => el.textContent).join('\n');
  };
  // Re-fit when the width or the card's height changes (hiding chips changes the list's own height).
  let size = '';
  const refit = (): void => {
    const body = list.closest<HTMLElement>('.profile-body');
    const key = `${list.clientWidth}x${body?.clientHeight ?? 0}`;
    if (key === size) return;
    size = key;
    fit();
  };
  const ro = new ResizeObserver(refit);
  ro.observe(list);
  // The card's height is known once the list is in the page.
  requestAnimationFrame(() => { const body = list.closest('.profile-body'); if (body) ro.observe(body); refit(); });
}
