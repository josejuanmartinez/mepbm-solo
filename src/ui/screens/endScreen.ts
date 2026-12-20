/**
 * End-of-campaign proclamation: victory / defeat / stalemate banner, the alliance
 * tally, the hall of nations (ranking) and a chronicle of the player's reign.
 * Buttons: read the final dispatches, keep viewing the map, return to the title.
 */
import { nationName } from '../../engine/state';
import type { GameState } from '../../engine/types';
import { shieldSvg } from '../heraldry';
import { ALLIANCE_ICON, icon } from '../icons';
import { endSummary } from '../logic/endgame';
import { ALLIANCE_LABELS } from '../logic/nation';
import { h } from '../panels/dom';
import { playMusic } from '../music';
import { sfx } from '../sound';
import './end.css';

export interface EndScreenOptions {
  onReport(): void;
  onKeepViewing(): void;
  onTitle(): void;
}

const RANKS_SHOWN = 10;

/** Show the end screen; returns a function that removes it. */
export function showEndScreen(state: GameState, o: EndScreenOptions): () => void {
  const sum = endSummary(state);
  const root = h('div', 'end-screen');
  if (!sum) return () => root.remove();
  root.classList.add(`outcome-${sum.outcome}`);
  root.setAttribute('role', 'dialog');
  const close = (): void => root.remove();
  const shield = (id: string, cls = 'end-shield'): HTMLElement => {
    const el = h('span', cls);
    el.innerHTML = shieldSvg(state.nations[id]?.color ?? '#8a7650', id, state.scenarioId);
    return el;
  };
  const me = state.playerNationId;
  const go = state.gameOver!;

  // alliance tally
  const total = Math.max(1, sum.sides.free + sum.sides.dark);
  const bar = h('div', 'tally-bar', h('span', 'tally-free'), h('span', 'tally-dark'));
  (bar.children[0] as HTMLElement).style.width = `${(sum.sides.free * 100) / total}%`;
  (bar.children[1] as HTMLElement).style.width = `${(sum.sides.dark * 100) / total}%`;
  const winnerSide = go.alliance && go.alliance !== 'draw' ? go.alliance : null;
  const tally = h(
    'div',
    'end-tally',
    h('div', `tally-side free${winnerSide === 'free' ? ' won' : ''}`, icon(ALLIANCE_ICON.free), `${ALLIANCE_LABELS.free} alliance`, h('b', '', String(sum.sides.free))),
    bar,
    h('div', `tally-side dark${winnerSide === 'dark' ? ' won' : ''}`, h('b', '', String(sum.sides.dark)), `${ALLIANCE_LABELS.dark} alliance`, icon(ALLIANCE_ICON.dark)),
  );

  // hall of nations
  const table = h('table', 'data-table end-ranks num');
  table.append(h('thead', '', h('tr', '', h('th', '', '#'), h('th', '', 'Nation'), h('th', '', 'VP'), h('th', '', 'PCs'), h('th', '', 'Troops'))));
  const body = h('tbody');
  const shown = sum.rankings.slice(0, RANKS_SHOWN);
  const mine = sum.rankings.find((r) => r.nationId === me);
  if (mine && !shown.includes(mine)) shown.push(mine);
  for (const r of shown) {
    const pos = sum.rankings.indexOf(r) + 1;
    const tr = h(
      'tr',
      `${r.nationId === me ? 'mine' : ''}${r.eliminated ? ' gone' : ''}`,
      h('td', 'rank-no', pos === 1 ? icon('crown', 'sm') : String(pos)),
      h('td', '', h('span', 'end-nation', shield(r.nationId, 'end-shield sm'), h('span', 'nm', nationName(state, r.nationId)), h('span', `badge alliance-${r.side ?? 'neutral'}`, r.side ? ALLIANCE_LABELS[r.side] : 'Neutral'))),
      h('td', '', String(r.victoryPoints)),
      h('td', '', r.eliminated ? '—' : String(r.pcs)),
      h('td', '', r.eliminated ? '—' : String(r.troops)),
    );
    body.append(tr);
  }
  table.append(body);

  // chronicle
  const st = sum.stats;
  const tile = (ic: Parameters<typeof icon>[0], label: string, value: string): HTMLElement => h('div', 'stat-tile', icon(ic, 'lg'), h('span', 'stat-v', value), h('span', 'stat-k', label));
  const chronicle = h(
    'div',
    'stat-grid',
    tile('hourglass', 'Turns played', String(st.turnsPlayed)),
    tile('crown', 'Victory points', String(st.victoryPoints)),
    tile('swords', 'Battles won', `${st.battlesWon} / ${st.battles}`),
    tile('flag', 'PCs taken / lost', `${st.pcsTaken} / ${st.pcsLost}`),
    tile('tower', 'PCs held', String(st.pcsHeld)),
    tile('helmet', 'Troops', String(st.troops)),
    tile('figure', 'Characters named', String(st.charactersNamed)),
    tile('heart', 'Characters lost', String(st.charactersLost)),
  );

  const btn = (label: Node | string, cls: string, fn: () => void): HTMLButtonElement => {
    const b = h('button', cls, label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };
  const emblem = h('div', 'end-emblem', shield(me, 'end-shield big'), h('span', 'end-emblem-icon', icon(sum.outcome === 'victory' ? 'crown' : sum.outcome === 'defeat' ? 'swords' : 'flag', 'xl')));
  const box = h(
    'div',
    'end-box',
    emblem,
    h('h1', 'end-title', sum.headline),
    h('div', 'end-sub', `${nationName(state, me)} · ${state.scenario.name} · turn ${go.turn}`),
    h('p', 'end-reason', go.reason),
    sum.playerRank > 0 ? h('p', 'end-rank', `Your nation finished ${ordinal(sum.playerRank)} of ${sum.rankings.length}.`) : null,
    tally,
    h('div', 'end-cols', h('section', 'end-col', h('h3', '', icon('banner'), 'Hall of nations'), table), h('section', 'end-col', h('h3', '', icon('scroll'), 'Chronicle of your reign'), chronicle)),
    h(
      'div',
      'end-foot',
      btn(h('span', '', icon('scroll'), ' Final dispatches'), 'btn', () => {
        close();
        o.onReport();
      }),
      btn(h('span', '', icon('eye'), ' Keep viewing the map'), 'btn', () => {
        close();
        o.onKeepViewing();
      }),
      btn(h('span', '', icon('crown'), ' Return to title'), 'btn primary', () => {
        close();
        o.onTitle();
      }),
    ),
  );
  root.append(h('div', 'end-rays'), box);
  document.body.append(root);
  root.querySelector<HTMLButtonElement>('.end-foot .btn.primary')?.focus();
  sfx(sum.outcome === 'defeat' ? 'error' : 'fanfare');
  playMusic('end');
  return close;
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${s}`;
}
