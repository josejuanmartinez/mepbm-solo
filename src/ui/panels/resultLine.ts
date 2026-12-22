import { hexLabel } from '../../engine/hex';
import type { RankKind } from '../../engine/types';
import { peopleSummary, resultLine, type ResultSource } from '../logic/resultLine';
import { ICONS, icon, type IconName, PHASE_ICONS, RESOURCE_ICONS, RANK_ICONS } from '../icons';
import { rankSymbol } from './widgets';
import { h } from './dom';
import { nationBadge } from '../heraldry';
import type { GameState } from '../../engine/types';
import { storyOf } from '../logic/stories';
import { storyFilm, watchStory } from './stories';
import { showCombatView } from './combatView';
import { rankGains, withoutRankUp } from '../logic/rankGains';
import { rankRoll } from './rankRoll';

/** Nation names in dispatches are drawn as their shields (name kept as tooltip). */
let nationNames: RegExp | null = null;
let nationByName = new Map<string, { id: string; color: string }>();
let scenarioId = '';
let viewState: GameState | null = null;
export function setNationGlyphs(state: GameState) {
  viewState = state;
  scenarioId = state.scenarioId;
  nationByName = new Map(Object.values(state.nations).map(n => [n.name, { id: n.id, color: n.color }]));
  const names = [...nationByName.keys()].filter(Boolean).sort((a, b) => b.length - a.length)
    .map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  nationNames = names.length ? new RegExp('(?:the )?\\b(' + names.join('|') + ')\\b', 'g') : null;
}
function shieldFor(name: string) {
  const n = nationByName.get(name);
  if (!n) return null;
  const el = nationBadge(n.color, n.id, scenarioId);
  el.classList.add('inline-shield');
  el.title = name;
  return el;
}

const symbols: Record<string, IconName> = {
  ...RESOURCE_ICONS, ...RANK_ICONS, gold:'gold', 'rare metal':'rare', mithril:'rare', Mithril:'rare', health:'heart',
  'heavy cavalry':'heavyCav', 'light cavalry':'lightCav', 'heavy infantry':'heavyInf',
  'light infantry':'lightInf', archers:'archers', levies:'levies', troops:'army',
  'movement points':'boot', mp:'boot', morale:'flag', loyalty:'loyalty',
};
const labels = Object.keys(symbols).sort((a,b) => b.length - a.length).join('|');
const tokens = new RegExp(
  // label then number ("command 30"), number then label ("30 command"), a bare label, "a -> b", or a number.
  // Thousands commas only in groups of three, so "30, emissary" is not one amount.
  // Ranges ("+1-5", "1-10 command") stay one value.
  '\\b(?<lab>' + labels + ')\\s+(?<num>[+-]?\\d+(?:-\\d+)?)(?![\\d.%]|\\s*\\u2192)|([+-]?\\d{1,3}(?:,\\d{3})+|[+-]?\\d+(?:-\\d+)?)\\s+(' + labels + ')\\b|\\b(' + labels + ')\\b|\\b(\\d+) \\u2192 (\\d+)\\b|[+-]?\\d+(?:-\\d+(?![\\d,]))?(?:\\.\\d+)?%?', 'gi');

function glyph(name: IconName) {
  if (!Object.hasOwn(RANK_ICONS, name)) return icon(name);
  const img = rankSymbol(name as RankKind);
  img.alt = '';
  return img;
}

export function renderResult(e: ResultSource, fallback?: string, write = appendValues) {
  const r = resultLine(e, fallback);
  const symbol = r.symbol === 'quill' && e.phase ? PHASE_ICONS[e.phase] : r.symbol;
  const title = h('div', 'result-title', glyph(symbol), r.who ? shieldFor(r.who) ?? h('b', '', r.who) : null,
    h('span', 'result-action', r.title), r.status ? h('span', 'result-status', r.status) : null);
  const body = h('div', 'result-detail');
  const rolls = rankGains(e);
  const sunk = e.data?.sunk, drowned = e.data?.drowned;
  if (e.data?.naval && Array.isArray(sunk) && Array.isArray(drowned)) {
    const table = h('table','fleet-losses');
    table.append(h('caption','','Losses'),h('thead','',h('tr','',...['Side','Warships','Transports','Troops'].map(label=>h('th','',label)))));
    const rows = h('tbody');
    for (const own of [true,false]) {
      const index = own === (e.data.viewerSide===1) ? 1 : 0;
      const label = h('th','',own ? 'Yours' : 'Enemy');
      label.scope='row';
      rows.append(h('tr','',label,...[sunk[index*2],sunk[index*2+1],drowned[index]].map(n=>h('td','',String(n)))));
    }
    table.append(rows);
    body.append(table);
    if (e.hexes?.[0]) title.append(h('span','result-status',hexLabel(e.hexes[0])));
  } else write(body, rolls.length ? withoutRankUp(r.detail) : r.detail);
  const found = e.data?.allyFind || e.data?.find || ((e.orderCode === 'find_artifact' || e.orderCode === 'pick_up_artifact') && e.success);
  const extra = found ? ' ally-find' : e.category === 'rumour' ? ' rumour-line' : '';
  const row = h('article', 'result-line ' + r.tone + extra, title, body);
  // The right-hand column: the scene, and the skill dice below it.
  const side = h('div', 'result-side');
  const summary = peopleSummary(e);
  if (summary) row.append(h('div', 'result-headcount', icon(e.data?.spottedArmies ? 'banner' : 'figure', 'sm'), summary));
  const combat = e.combat;
  if (combat && viewState) {
    const st = viewState;
    const watch = h('button', 'pixel-btn small cv-watch', combat.kind === 'challenge' ? 'Watch the duel' : combat.kind === 'assault' ? 'Watch the assault' : 'Watch the battle');
    watch.type = 'button';
    watch.onclick = (ev) => { ev.stopPropagation(); void showCombatView(st, combat); };
    row.append(watch);
  }
  if (viewState && storyOf(e)) {
    // The scene plays in a second column beside the result (several rows animate at once);
    // clicking it opens the large view. Built only once the row scrolls into sight.
    const st = viewState;
    const slot = h('button', 'result-film');
    slot.type = 'button';
    slot.title = 'Watch larger';
    slot.onclick = ev => { ev.stopPropagation(); void watchStory(st,e); };
    row.classList.add('has-film');
    side.append(slot);
    filmWhenSeen(slot, () => storyFilm(st, e));
  }
  if (rolls.length) side.append(h('div', 'rank-rolls', ...rolls.map(rankRoll)));
  if (side.childElementCount) { row.classList.add('has-side'); row.append(side); }
  if (r.cost) {
    const cost = h('div', 'result-cost', 'Spent');
    for (const part of r.cost.split(', ')) appendValues(cost, part);
    row.append(cost);
  }
  return row;
}

let filmObserver: IntersectionObserver | null = null;
const filmMakers = new WeakMap<Element, () => HTMLCanvasElement>();
function filmWhenSeen(slot: HTMLElement, make: () => HTMLCanvasElement): void {
  filmMakers.set(slot, make);
  filmObserver ??= new IntersectionObserver((seen) => {
    for (const x of seen) {
      if (!x.isIntersecting) continue;
      const maker = filmMakers.get(x.target);
      filmObserver!.unobserve(x.target);
      if (maker) { filmMakers.delete(x.target); x.target.append(maker()); }
    }
  }, { rootMargin: '120px' });
  filmObserver.observe(slot);
}

/** Engine troop keys ("heavyInf") as words, so they get their glyphs. */
const TROOP_KEYS: Record<string, string> = { heavyCav: 'heavy cavalry', lightCav: 'light cavalry', heavyInf: 'heavy infantry', lightInf: 'light infantry' };

/** An element whose text shows resources, troops, ranks, morale... as glyphs (order descriptions, errors, hints). */
export function glyphLine(tag: string, cls: string, text: string): HTMLElement {
  const el = h(tag as 'div', cls);
  const lines = text.replace(/\b(heavyCav|lightCav|heavyInf|lightInf)\b/g, (k) => TROOP_KEYS[k] ?? k).split('\n');
  // One line: inline. Several: the first is prose, the rest compact rows (glyph + number, no repeated word).
  if (lines.length === 1) appendValues(el, lines[0]!);
  else lines.forEach((line, i) => { const row = h('div', i ? 'glyph-row-line' : ''); appendValues(row, line, i > 0); el.append(row); });
  return el;
}

/** keepNames: write the nation's name after its shield (tooltips, where the name is the point).
 *  `{:iconName}` in the text draws that glyph (glossary tooltips list terrains, sizes, forts...). */
export function appendValues(el: HTMLElement, text: string, compact = false, keepNames = false) {
  if (text.includes('{:')) {
    text.split(/\{:([A-Za-z]+)\}/).forEach((part, i) => {
      if (i % 2) { if (Object.hasOwn(ICONS, part)) el.append(icon(part as IconName, 'sm')); }
      else if (part) appendValues(el, part, compact, keepNames);
    });
    return;
  }
  if (nationNames) {
    let at = 0;
    for (const m of text.matchAll(nationNames)) {
      const shield = shieldFor(m[1]!);
      if (!shield) continue;
      appendPlain(el, text.slice(at, m.index), compact);
      el.append(shield);
      if (keepNames) el.append(' ' + m[1]!);
      at = m.index + m[0].length;
    }
    if (at) return appendPlain(el, text.slice(at), compact);
  }
  appendPlain(el, text, compact);
}

function appendPlain(el: HTMLElement, text: string, compact = false) {
  let start = 0;
  for (const m of text.matchAll(tokens)) {
    el.append(text.slice(start, m.index));
    const label = m.groups?.lab ?? m[4] ?? m[5];
    if (label) {
      const n = m.groups?.num ?? m[3];
      const amount = n ? h('span', 'result-value', n) : null;
      const stat = h('span', 'result-stat', glyph(symbols[label.toLowerCase()]!), amount, compact && amount ? null : label);
      if (compact && amount) stat.title = label;
      el.append(stat);
    } else {
      const value = h('span', 'result-value', m[0]);
      const delta = Number(m[7]) - Number(m[6]);
      if (delta && m[6]!.length < 4 && m[7]!.length < 4)
        value.append(h('b', 'result-delta', ' (' + (delta > 0 ? '+' : '') + delta + ')'));
      el.append(value);
    }
    start = m.index + m[0].length;
  }
  el.append(text.slice(start));
}
