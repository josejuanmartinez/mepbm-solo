/**
 * Turn results board: a non-blocking panel over the map with one widget card per
 * battle, scouting result, order outcome, event, victory-condition change and the
 * economy, so the player rarely needs the written dispatches. Cards with a hex
 * centre the map when clicked.
 */
import { hexLabel } from '../../engine/hex';
import type { GameState, HexId } from '../../engine/types';
import { artUrl } from '../art';
import { portrait } from './portraits';
import { icon, RESOURCE_ICONS } from '../icons';
import type { BattleCard, DuelCard, DuelFighter, EconomyCard, OrderCard, ResultCard, ScoutCard } from '../logic/turnResults';
import { h } from './dom';
import { rankSymbol } from './widgets';

export interface TurnBoardOptions {
  turn: number;
  /** For portraits on duel cards. */
  state: GameState;
  onHex(hex: HexId): void;
  onReport(): void;
}

const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

function bar(own: number, enemy: number): HTMLElement {
  const total = Math.max(1, own + enemy);
  const ours = h('span', 'sb-own');
  ours.style.width = `${Math.round((own * 100) / total)}%`;
  return h('div', 'strength-bar', ours, h('span', 'sb-enemy'));
}

function wrap(head: HTMLElement, body: HTMLElement): HTMLElement {
  const frag = h('div', 'card-inner');
  frag.append(head, body);
  return frag;
}

function scoutCard(c: ScoutCard): HTMLElement {
  const body = h('div', 'card-body');
  if (c.pc) {
    body.append(
      h('div', 'card-row', icon('tower'), h('b', '', c.pc.name), h('span', 'muted', `${c.pc.size} · ${c.pc.nation}`)),
      h('div', 'card-row small', `Fort: ${c.pc.fort}`, c.pc.loyalty !== undefined ? ` · loyalty ${c.pc.loyalty}` : ''),
    );
  }
  if (c.armies.length) {
    const troops = c.armies.reduce((s, a) => s + (a.troops ?? 0), 0);
    const unknown = c.armies.some((a) => a.troops === null);
    body.append(h('div', 'card-row', icon('banner'), `${c.armies.length} arm${c.armies.length === 1 ? 'y' : 'ies'} · ${troops ? '~' + troops + (unknown ? '+' : '') : 'unknown'} troops`));
    body.append(h('div', 'chips', ...c.armies.slice(0, 6).map((a) => h('span', 'chip', `${a.nation} ${a.troops === null ? '?' : '~' + a.troops}`))));
  }
  if (c.characters.length) {
    body.append(h('div', 'card-row', icon('figure'), `${c.characters.length} character${c.characters.length === 1 ? '' : 's'}`));
    body.append(h('div', 'chips', ...c.characters.slice(0, 8).map((x) => h('span', 'chip', `${x.name} (${x.nation})`))));
  }
  if (!c.pc && !c.armies.length && !c.characters.length) body.append(h('div', 'muted small', 'Nothing of note found.'));
  const sub = c.hexes > 1 ? `${c.hexes} hexes` : hexLabel(c.hex);
  return wrap(h('div', 'card-head info', icon('stealth'), h('b', '', c.title), h('span', 'muted', `${sub}${c.by ? ' · ' + c.by : ''}`)), body);
}

function orderCard(c: OrderCard): HTMLElement {
  return wrap(
    h('div', `card-head ${c.success ? 'good' : 'bad'}`, c.rank ? rankSymbol(c.rank, 'card-rank') : icon('quill'), h('b', '', c.order), h('span', 'muted', c.who), icon(c.success ? 'check' : 'fail')),
    h('div', 'card-body small', c.text),
  );
}

function economyCard(c: EconomyCard): HTMLElement {
  const body = h('div', 'card-body res-deltas');
  const dg = c.gold.after - c.gold.before;
  body.append(h('span', `res-delta ${dg >= 0 ? 'pos' : 'neg'}`, icon('gold'), `${c.gold.after} (${signed(dg)})`));
  for (const r of c.resources) {
    const d = r.after - r.before;
    body.append(h('span', `res-delta ${d >= 0 ? 'pos' : 'neg'}`, icon(RESOURCE_ICONS[r.kind]), `${r.after} (${signed(d)})`));
  }
  return wrap(h('div', 'card-head gold', icon('chest'), h('b', '', 'Treasury and stores')), body);
}

function fighterEl(state: GameState, f: DuelFighter, won: boolean): HTMLElement {
  const ch = state.characters[f.id];
  const fate = f.killed ? 'Slain' : f.damage > 0 ? `Wounded −${f.damage}` : 'Unhurt';
  return h(
    'div',
    `duel-fighter${won ? ' winner' : ' loser'}${f.killed ? ' slain' : ''}`,
    ch ? portrait(ch, state.scenarioId, false) : h('span', 'duel-noface', icon('figure')),
    h('b', 'duel-name', f.name),
    h('span', 'duel-nation', f.nation),
    h('span', 'duel-value', icon('challenge', 'sm'), ` ${f.value}`),
    h('span', `duel-fate ${f.killed ? 'bad' : f.damage > 0 ? 'warn' : 'good'}`, fate),
  );
}

function duelCard(state: GameState, c: DuelCard): HTMLElement {
  const art = h('div', 'duel-art');
  art.style.backgroundImage = `url("${artUrl('cards', 'duel')}")`;
  const total = Math.max(1, c.self.value + c.foe.value);
  const meter = h('div', 'duel-meter');
  const ours = h('span', 'dm-own');
  ours.style.width = `${Math.round((c.self.value * 100) / total)}%`;
  meter.append(ours, h('span', 'dm-foe'));
  art.append(
    h('div', `duel-banner ${c.won ? 'good' : 'bad'}`, c.won ? 'DUEL WON' : 'DUEL LOST'),
    h('div', 'duel-vs', fighterEl(state, c.self, c.won), h('span', 'duel-x', 'VS'), fighterEl(state, c.foe, !c.won)),
  );
  return wrap(
    h('div', `card-head ${c.won ? 'good' : 'bad'}`, icon('challenge'), h('b', '', c.challenger ? 'Challenge issued' : 'Challenged'), h('span', 'muted', hexLabel(c.hex))),
    h('div', 'card-body duel-body', art, meter),
  );
}

export function resultCardEl(c: ResultCard, state: GameState): { el: HTMLElement; hex?: HexId } {
  switch (c.kind) {
    case 'duel':
      return { el: duelCard(state, c), hex: c.hex };
    case 'battle':
      return { el: battleCardEl(c), hex: c.hex };
    case 'scout':
      return { el: scoutCard(c), hex: c.hex };
    case 'order':
      return c.hex ? { el: orderCard(c), hex: c.hex } : { el: orderCard(c) };
    case 'economy':
      return { el: economyCard(c) };
    case 'ivc':
      return { el: wrap(h('div', `card-head ${c.met ? 'good' : 'bad'}`, icon('crown'), h('b', '', c.met ? 'Victory condition met' : 'Victory condition lost')), h('div', 'card-body small', c.text)) };
    case 'event': {
      const el = wrap(h('div', `card-head ${c.tone}`, icon(c.title === 'Encounter' ? 'encounter' : c.title === 'Intelligence' ? 'eye' : 'scroll'), h('b', '', c.title), c.hex ? h('span', 'muted', hexLabel(c.hex)) : null), h('div', 'card-body small', c.text));
      return c.hex ? { el, hex: c.hex } : { el };
    }
  }
}

function battleCardEl(c: BattleCard): HTMLElement {
  const body = h('div', 'card-body');
  if (c.ownStrength !== undefined && c.enemyStrength !== undefined) {
    body.append(h('div', 'card-row', h('span', '', `Ours ${c.ownStrength}`), h('span', '', `~${c.enemyStrength} theirs`)), bar(c.ownStrength, c.enemyStrength));
  }
  body.append(h('div', 'card-row', h('span', 'neg', `Our losses ${c.ownLosses}`), c.enemyLosses !== undefined ? h('span', 'pos', `Theirs ~${c.enemyLosses}`) : null));
  for (const n of c.notes) body.append(h('div', 'card-note', n));
  return wrap(h('div', `card-head ${c.won ? 'good' : 'bad'}`, icon(c.assault ? 'tower' : 'swords'), h('b', '', c.title), h('span', `verdict ${c.won ? 'good' : 'bad'}`, c.won ? 'VICTORY' : 'DEFEAT')), body);
}

const FILTERS: { id: string; label: string; kinds: ResultCard['kind'][] }[] = [
  { id: 'all', label: 'All', kinds: ['battle', 'duel', 'scout', 'order', 'economy', 'ivc', 'event'] },
  { id: 'war', label: 'Combat', kinds: ['battle', 'duel'] },
  { id: 'intel', label: 'Scouting', kinds: ['scout'] },
  { id: 'orders', label: 'Orders', kinds: ['order'] },
  { id: 'other', label: 'Events', kinds: ['event', 'ivc', 'economy'] },
];

/** Build the board (caller appends it to the map host and removes it on close). */
export function renderTurnBoard(cards: ResultCard[], o: TurnBoardOptions, onClose: () => void): HTMLElement {
  const list = h('div', 'tb-cards');
  const tabs = h('div', 'tb-tabs');
  const show = (f: (typeof FILTERS)[number]): void => {
    list.replaceChildren();
    for (const c of cards.filter((x) => f.kinds.includes(x.kind))) {
      const { el, hex } = resultCardEl(c, o.state);
      const card = h('div', `tb-card kind-${c.kind}${hex ? ' linked' : ''}`, el);
      if (hex) {
        card.tabIndex = 0;
        card.title = `Show ${hexLabel(hex)} on the map`;
        card.addEventListener('click', () => o.onHex(hex));
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') o.onHex(hex);
        });
      }
      list.append(card);
    }
    if (!list.childElementCount) list.append(h('p', 'muted small', 'Nothing here this turn.'));
    for (const b of tabs.children) b.classList.toggle('active', (b as HTMLElement).dataset.f === f.id);
  };
  for (const f of FILTERS) {
    const n = cards.filter((x) => f.kinds.includes(x.kind)).length;
    if (f.id !== 'all' && n === 0) continue;
    const b = h('button', 'tb-tab', `${f.label} ${n}`);
    b.type = 'button';
    b.dataset.f = f.id;
    b.addEventListener('click', () => show(f));
    tabs.append(b);
  }
  const close = h('button', 'btn icon tb-close', icon('close'));
  close.type = 'button';
  close.title = 'Close';
  close.addEventListener('click', onClose);
  const report = h('button', 'btn small', icon('scroll'), ' Dispatches');
  report.type = 'button';
  report.addEventListener('click', () => o.onReport());
  const board = h('aside', 'turn-board framed', h('div', 'tb-head', h('h3', '', `Turn ${o.turn} results`), report, close), tabs, list);
  show(FILTERS[0]!);
  return board;
}
