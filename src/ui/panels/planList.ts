/**
 * The unfolded "Allied plans": what allies ask of us this turn (kept after closing, to answer later),
 * then one row per move, saying who goes where and why. Moves that touch
 * the player come first, then answers to the player's letters, then armies, then lone characters.
 */
import type { GameState } from '../../engine/types';
import { hexLabel } from '../../engine/hex';
import type { AllyRoute } from '../logic/allyPlans';
import { nationBadge } from '../heraldry';
import { icon, type IconName } from '../icons';
import { button, h } from './dom';
import { callSummary, type CallStatus } from './letters';
import type { AllyCall } from '../../engine/ai/requests';

export interface PlanListHost {
  state: GameState;
  groups: readonly (readonly AllyRoute[])[];
  /** Requests from allies this turn, answered and put aside ones included. */
  requests: readonly { call: AllyCall; status: CallStatus; open(): void }[];
  needsUs(group: readonly AllyRoute[]): boolean;
  isShown(i: number): boolean;
  /** Shows or hides the move on the map; returns whether it is now shown. */
  toggle(i: number): boolean;
}

/** Movers listed in one row before "and N more". */
const MAX_MOVERS = 4;

type Section = 'need' | 'reply' | 'army' | 'character';
const SECTIONS: readonly [Section, IconName, string][] = [
  ['need', 'flag', 'Where you stand or act'],
  ['reply', 'letter', 'Answers to your letters'],
  ['army', 'army', 'Armies on the march'],
  ['character', 'figure', 'Characters travelling'],
];

function planRow(host: PlanListHost, group: readonly AllyRoute[], i: number, section: Section, refresh: () => void): HTMLElement {
  const { state } = host;
  const lead = group[0]!;
  const nations = [...new Set(group.map((r) => r.nationId))];
  const names = nations.map((id) => state.nations[id]?.name ?? id).join(', ');
  const badges = h('span', 'plan-badges', ...nations.slice(0, 3).map((id) => nationBadge(state.nations[id]?.color ?? '#888', id, state.scenarioId)));
  // Movers bound for the same place share its heading; a long gathering is cut short (the tooltip has it all).
  const places = new Map<string, AllyRoute[]>();
  for (const r of group) {
    const place = r.place ?? hexLabel(r.path[r.path.length - 1]!);
    places.set(place, [...(places.get(place) ?? []), r]);
  }
  let room = MAX_MOVERS;
  const moves: HTMLElement[] = [];
  for (const [place, list] of places) {
    const shown = list.slice(0, room);
    if (!shown.length) break;
    room -= shown.length;
    moves.push(h('span', 'plan-move',
      h('b', 'plan-where', place[0]!.toUpperCase() + place.slice(1)),
      ...shown.map((r) => h('span', 'plan-who', icon(r.army ? 'army' : 'figure', 'sm'),
        h('span', '', h('b', '', r.mover ?? names), ' ', r.onward ? 'on the way to ' + r.onward : r.purpose ?? '')))));
  }
  const hidden = group.length - (MAX_MOVERS - room);
  if (hidden) moves.push(h('span', 'plan-more', `and ${hidden} more`));
  const reply = group.find((r) => r.reply)?.reply;
  const row = button(h('span', 'plan-body', h('span', 'plan-nation', names), ...moves), 'hint-letter plan-row' + (section === 'need' ? ' needs-you' : '') + (reply ? ' reply' : ''), () => {
    host.toggle(i);
    refresh();
  });
  row.prepend(badges);
  row.append(h('span', 'plan-eye', icon('eye', 'sm')));
  row.dataset.plan = String(i);
  row.title = [`${names}`, ...(reply ? [`Answer to your letter: ${reply}`] : []), ...group.map((r) => r.text), 'Click to show or hide the route on the map.'].join('\n');
  row.style.setProperty('--seal', lead.color);
  return row;
}

const CALL_GLYPH: Record<AllyCall['kind'], IconName> = { aid: 'chest', buyout: 'gold', army: 'army', company: 'figure' };
const STATUS: Record<CallStatus, string> = { open: 'Waiting for you', declined: 'Put aside: click to answer after all', answered: 'Answered: the order is set' };

function requestRow(state: GameState, r: PlanListHost['requests'][number]): HTMLElement {
  const n = state.nations[r.call.nationId];
  const glyph = r.call.kind === 'aid' && r.call.orders[0]?.params.resource === 'gold' ? 'gold' : CALL_GLYPH[r.call.kind];
  const row = button(h('span', 'plan-body', h('span', 'plan-nation', n?.name ?? r.call.nationId), h('span', 'plan-who', icon(glyph, 'sm'), h('b', '', callSummary(state, r.call))),
    h('span', 'plan-more', STATUS[r.status])), `hint-letter plan-row request ${r.status}`, () => r.open());
  row.prepend(h('span', 'plan-badges', nationBadge(n?.color ?? '#888', r.call.nationId, state.scenarioId)));
  row.title = `${n?.name ?? ''}\n${r.call.text}`;
  row.style.setProperty('--seal', n?.color ?? '#a33');
  return row;
}

export function planList(host: PlanListHost): HTMLElement {
  const box = h('div', 'hint-letters');
  const rows: HTMLElement[] = [];
  const count = h('span', 'plan-count');
  const all = button('', 'btn small plan-all', () => {
    const show = !host.groups.every((_, i) => host.isShown(i));
    host.groups.forEach((_, i) => { if (host.isShown(i) !== show) host.toggle(i); });
    refresh();
  });
  const refresh = (): void => {
    const shown = host.groups.filter((_, i) => host.isShown(i)).length;
    for (const row of rows) {
      const on = host.isShown(Number(row.dataset.plan));
      row.classList.toggle('open', on);
      row.setAttribute('aria-pressed', String(on));
    }
    count.textContent = shown ? `${shown} of ${host.groups.length} on the map` : host.groups.length ? 'Click a plan to see its route' : 'No ally is on the move';
    all.hidden = !host.groups.length;
    all.textContent = shown === host.groups.length ? 'Hide all' : 'Show all';
  };
  const sectionOf = (g: readonly AllyRoute[]): Section =>
    host.needsUs(g) ? 'need' : g.some((r) => r.reply) ? 'reply' : g.some((r) => r.army) ? 'army' : 'character';
  const list = h('div', 'plan-scroll');
  if (host.requests.length) {
    list.append(h('div', 'plan-section need', icon('letter', 'sm'), h('span', '', 'Requests to us'), h('b', '', String(host.requests.length))),
      ...host.requests.map((r) => requestRow(host.state, r)));
  }
  for (const [key, glyph, title] of SECTIONS) {
    const mine = host.groups.map((g, i) => [g, i] as const).filter(([g]) => sectionOf(g) === key);
    if (!mine.length) continue;
    list.append(h('div', 'plan-section ' + key, icon(glyph, 'sm'), h('span', '', title), h('b', '', String(mine.length))));
    for (const [g, i] of mine) {
      const row = planRow(host, g, i, key, refresh);
      rows.push(row);
      list.append(row);
    }
  }
  box.append(h('div', 'plan-bar', count, all), list);
  refresh();
  return box;
}
