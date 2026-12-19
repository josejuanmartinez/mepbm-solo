/**
 * Map overlay (top right): this turn's caravan prices with their movement since last
 * turn, and the top three nations by victory points. When a nation climbs past another
 * in the top three, the rows slide into their new places (FLIP) and the climber glows.
 */
import { sellPrice } from '../../engine/market';
import { nationRankings } from '../../engine/victory';
import { RESOURCE_KINDS, type GameState, type ResourceKind, type RulesConfig } from '../../engine/types';
import { nationShield } from '../heraldry';
import { icon, RESOURCE_ICONS } from '../icons';
import { h } from './dom';

const TITLES: Record<ResourceKind, string> = { food: 'Food', timber: 'Timber', ore: 'Ore', mounts: 'Mounts', leather: 'Leather', rare: 'Mithril' };

/** Last rendered top three (per game), to animate changes of place between turns. */
let last: { key: string; turn: number; ids: string[] } | null = null;

export function renderStandings(el: HTMLElement, state: GameState, rules: RulesConfig): void {
  const m = state.market;
  const prices = h('div', 'standings-prices');
  prices.title = 'Caravan stock and prices this turn: units the caravans hold, what you pay to buy and get when you sell one unit, and the change since last turn';
  const num = (v: number): string => String(Math.round(v));
  const qty = (v: number): string => (v >= 10000 ? Math.round(v / 1000) + 'k' : v >= 1000 ? (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(v));
  prices.append(h('span', 'ph'), h('span', 'ph', 'Stock'), h('span', 'ph', 'Buy'), h('span', 'ph', 'Sell'), h('span', 'ph', '\u0394'));
  for (const k of RESOURCE_KINDS) {
    const now = Math.round(m.prices[k]);
    const sell = sellPrice(rules, m, k);
    const before = Math.round(m.previous?.[k] ?? now);
    const pct = before ? Math.round(((now - before) / before) * 100) : 0;
    const trend = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
    const out = !!m.buyout?.[k];
    const tip = `${TITLES[k]}: caravans hold ${m.stock[k]}; buy ${now}, sell ${sell} gold (last turn buy ${before})` +
      (out ? `. BUYOUT: the caravans were emptied last turn, prices are x${rules.market.buyoutFactor}. Sell now!` : '');
    const cells = [
      h('span', 'pk', icon(RESOURCE_ICONS[k], 'sm')),
      h('span', `pq ${out ? 'out' : m.stock[k] < rules.market.targetStock[k] / 4 ? 'low' : ''}`, qty(m.stock[k])),
      h('b', 'pb', num(now)),
      h('span', 'ps', num(sell)),
      out ? h('small', 'pt buyout', '\u{1F680}x' + rules.market.buyoutFactor)
        : h('small', `pt ${trend}`, trend === 'up' ? '\u25b2' + pct + '%' : trend === 'down' ? '\u25bc' + -pct + '%' : '='),
    ];
    for (const c of cells) c.title = tip;
    prices.append(...cells);
  }
  const ranks = nationRankings(state).filter((r) => !r.eliminated).slice(0, 3);
  const key = `${state.scenarioId}|${state.seed}|${state.playerNationId}`;
  const prev = last && last.key === key ? last : null;
  const oldRects = new Map<string, DOMRect>();
  for (const row of el.querySelectorAll<HTMLElement>('.rank-row')) oldRects.set(row.dataset.nation ?? '', row.getBoundingClientRect());
  const list = h('ol', 'standings-top');
  ranks.forEach((r, i) => {
    const n = state.nations[r.nationId]!;
    const was = prev ? prev.ids.indexOf(r.nationId) : i;
    const move = prev && prev.turn !== state.turn ? (was < 0 ? 'new' : was > i ? 'up' : was < i ? 'down' : '') : '';
    const row = h('li', `rank-row ${move} ${r.nationId === state.playerNationId ? 'me' : ''}`,
      h('span', 'rank-pos', String(i + 1)), nationShield(n.color, n.id, state.scenarioId), h('span', 'rank-name', n.name), h('b', 'rank-vp', String(r.victoryPoints)),
      move === 'up' || move === 'new' ? h('span', 'rank-arrow', '\u25b2') : move === 'down' ? h('span', 'rank-arrow down', '\u25bc') : null);
    row.dataset.nation = r.nationId;
    row.title = `${n.name}: ${r.victoryPoints} victory points, ${r.pcs} settlements, ${r.troops} troops`;
    list.append(row);
  });
  el.replaceChildren(h('div', 'standings-head', icon('crown', 'sm'), ' Top nations'), list, h('div', 'standings-head', icon('gold', 'sm'), ' Caravans'), prices);
  // FLIP: rows start where they were and slide to their new place.
  if (prev && prev.turn !== state.turn && typeof list.animate === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const row of list.querySelectorAll<HTMLElement>('.rank-row')) {
      const old = oldRects.get(row.dataset.nation ?? '');
      const now = row.getBoundingClientRect();
      if (old) {
        const dy = old.top - now.top;
        if (dy) row.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], { duration: 900, easing: 'cubic-bezier(.2,.8,.2,1.2)' });
      } else if (row.classList.contains('new')) {
        row.animate([{ transform: 'translateX(40px)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], { duration: 700, easing: 'ease-out' });
      }
    }
  }
  if (!prev || prev.turn !== state.turn) last = { key, turn: state.turn, ids: ranks.map((r) => r.nationId) };
}
