import { caravan } from '../pixelArt/caravan';
import { motion } from '../logic/motion';
/**
 * Map overlay (top right): this turn's caravan prices with their movement since last
 * turn, and the top three nations by victory points. When the top three change between
 * turns, climbers rise (green), fallers sink (red), newcomers come up from below, dropped
 * nations fade out the bottom, and victory points count to their new totals.
 */
import { sellPrice } from '../../engine/market';
import { nationRankings } from '../../engine/victory';
import { RESOURCE_KINDS, type GameState, type ResourceKind, type RulesConfig } from '../../engine/types';
import { nationShield } from '../heraldry';
import { icon, RESOURCE_ICONS } from '../icons';
import { h } from './dom';

const TITLES: Record<ResourceKind, string> = { food: 'Food', timber: 'Timber', ore: 'Ore', mounts: 'Mounts', leather: 'Leather', rare: 'Mithril' };

/** Top three as last shown with its change animated (per game): the baseline for the next turn. */
let last: { key: string; turn: number; ids: string[]; vp: Record<string, number> } | null = null;

const reducedMotion = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * `settled` is false while a turn is still playing back: the list then shows the new order
 * without animating it, and the change is kept for the first settled render.
 */
export function renderStandings(el: HTMLElement, state: GameState, rules: RulesConfig, settled = true): void {
  const m = state.market;
  const prices = h('div', 'standings-prices');
  let priceChanged = false;
  prices.title = 'Caravan stock and prices this turn: units the caravans hold, what you pay to buy and get when you sell one unit, and the change since last turn';
  const num = (v: number): string => String(Math.round(v));
  const qty = (v: number): string => (v >= 10000 ? Math.round(v / 1000) + 'k' : v >= 1000 ? (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(v));
  prices.append(h('span', 'ph'), h('span', 'ph', 'Stock'), h('span', 'ph', 'Buy'), h('span', 'ph', 'Sell'), h('span', 'ph', '\u0394'));
  for (const k of RESOURCE_KINDS) {
    const now = Math.round(m.prices[k]);
    const sell = sellPrice(rules, m, k);
    const before = Math.round(m.previous?.[k] ?? now);
    if (now !== before) priceChanged = true;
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
  const changed = settled && !!prev && prev.turn !== state.turn;
  const list = h('ol', 'standings-top');
  const vpEls: { el: HTMLElement; from: number; to: number }[] = [];
  ranks.forEach((r, i) => {
    const n = state.nations[r.nationId]!;
    const was = prev ? prev.ids.indexOf(r.nationId) : i;
    const move = changed ? (was < 0 ? 'new' : was > i ? 'up' : was < i ? 'down' : '') : '';
    const oldVp = changed ? prev!.vp[r.nationId] : undefined;
    const dVp = oldVp === undefined ? 0 : r.victoryPoints - oldVp;
    const vpEl = h('b', 'rank-vp', String(r.victoryPoints));
    if (dVp) vpEls.push({ el: vpEl, from: oldVp!, to: r.victoryPoints });
    const row = h('li', `rank-row ${move} ${r.nationId === state.playerNationId ? 'me' : ''}`,
      h('span', 'rank-pos', String(i + 1)), nationShield(n.color, n.id, state.scenarioId), h('span', 'rank-name', n.name), vpEl,
      dVp ? h('small', `rank-delta ${dVp > 0 ? 'up' : 'down'}`, (dVp > 0 ? '+' : '') + dVp) : null,
      move === 'up' || move === 'new' ? h('span', 'rank-arrow', '\u25b2') : move === 'down' ? h('span', 'rank-arrow down', '\u25bc') : null);
    row.dataset.nation = r.nationId;
    row.dataset.from = String(was);
    row.title = `${n.name}: ${r.victoryPoints} victory points, ${r.pcs} settlements, ${r.troops} troops` +
      (move === 'up' ? ` (up from ${was + 1}${ord(was + 1)})` : move === 'down' ? ` (down from ${was + 1}${ord(was + 1)})` : move === 'new' ? ' (new in the top three)' : '');
    list.append(row);
  });
  const arrival = el.querySelector<HTMLCanvasElement>('.caravan-arrival');
  el.replaceChildren(h('div', 'standings-head', icon('crown', 'sm'), ' Top nations'), list, h('div', 'standings-head', icon('gold', 'sm'), ' Caravans'), prices);
  if (changed && priceChanged && state.turn > prev!.turn && !motion.matches) {
    arrival?.remove();
    showCaravan(el, prices);
  } else if (arrival) el.append(arrival);
  if (changed && el.offsetParent !== null && typeof list.animate === 'function' && !reducedMotion()) {
    animateChanges(list, prev!, state, ranks.map((r) => r.nationId), vpEls);
  }
  if (!prev || changed) last = { key, turn: state.turn, ids: ranks.map((r) => r.nationId), vp: Object.fromEntries(ranks.map((r) => [r.nationId, r.victoryPoints])) };
}

const ord = (n: number): string => (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');

/** Climbers rise over the rows they pass, fallers sink, newcomers come up from below, and
 * nations that leave the top three slide out of the bottom as fading ghosts. */
function animateChanges(list: HTMLElement, prev: { ids: string[] }, state: GameState, ids: string[], vpEls: { el: HTMLElement; from: number; to: number }[]): void {
  const rows = [...list.querySelectorAll<HTMLElement>('.rank-row')];
  if (!rows.length) return;
  const pitch = rows.length > 1 ? rows[1]!.offsetTop - rows[0]!.offsetTop : rows[0]!.offsetHeight + 2;
  const delay = 350;
  const ease = 'cubic-bezier(.25,.9,.3,1.15)';
  rows.forEach((row, i) => {
    const was = Number(row.dataset.from);
    if (row.classList.contains('new')) {
      const dy = (Math.max(ids.length, 3) - i) * pitch;
      row.animate([{ transform: `translateY(${dy}px)`, opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }], { duration: 1000, delay, easing: ease, fill: 'backwards' });
    } else if (was !== i) {
      const up = was > i;
      row.style.zIndex = up ? '2' : '1';
      row.animate([
        { transform: `translateY(${(was - i) * pitch}px) scale(1)` },
        { transform: `translateY(${((was - i) * pitch) / 2}px) scale(${up ? 1.08 : 0.96})`, offset: 0.5 },
        { transform: 'translateY(0) scale(1)' },
      ], { duration: 1000, delay, easing: ease, fill: 'backwards' });
    }
  });
  // Nations that fell out of the top three: a ghost of their old row sinks away.
  for (const [was, id] of prev.ids.entries()) {
    if (ids.includes(id)) continue;
    const n = state.nations[id];
    if (!n) continue;
    const ghost = h('li', 'rank-row ghost', h('span', 'rank-pos', String(was + 1)), nationShield(n.color, n.id, state.scenarioId), h('span', 'rank-name', n.name), h('span', 'rank-arrow down', '\u25bc'));
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.top = `${rows[0]!.offsetTop + was * pitch}px`;
    list.append(ghost);
    const dy = (Math.max(ids.length, 3) - was) * pitch;
    ghost.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: `translateY(${dy}px)`, opacity: 0 }], { duration: 1000, delay, easing: 'ease-in', fill: 'both' })
      .finished.then(() => ghost.remove(), () => ghost.remove());
  }
  // Victory points count up (or down) to the new total.
  if (!vpEls.length) return;
  for (const v of vpEls) v.el.textContent = String(v.from);
  const t0 = performance.now() + delay;
  const span = 900;
  const step = (t: number): void => {
    const k = Math.min(1, Math.max(0, (t - t0) / span));
    for (const v of vpEls) if (v.el.isConnected) v.el.textContent = String(Math.round(v.from + (v.to - v.from) * k));
    if (k < 1 && vpEls.some((v) => v.el.isConnected)) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}


// Keep the cart outside the numbers, beside the price rows and below the letters.
function showCaravan(panel: HTMLElement, prices: HTMLElement) {
  const canvas = h('canvas','caravan-arrival');
  canvas.width = 86;
  canvas.height = 40;
  canvas.setAttribute('aria-hidden','true');
  panel.append(canvas);
  const ctx=canvas.getContext('2d')!;
  canvas.style.top=(prices.offsetTop+Math.round(prices.offsetHeight/2)-20)+'px';
  const start=performance.now();
  function tick(now:number) {
    if (!canvas.isConnected) return;
    const elapsed=now-start;
    if (elapsed>=2800 || motion.matches || document.hidden) { canvas.remove(); return; }
    const p=Math.min(1,elapsed/1900);
    const distance=172*(1-(1-p)**1.5);
    canvas.style.transform='translateX('+Math.round(distance-172)+'px)';
    canvas.style.opacity=String(Math.min(1,elapsed/180,(2800-elapsed)/400));

    ctx.clearRect(0,0,86,40);
    ctx.save();
    ctx.translate(42,36);
    caravan(ctx,distance);
    ctx.restore();
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
