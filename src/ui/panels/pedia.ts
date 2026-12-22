/** The Pedia: a picture book of the scenario. Pictures move while they are on screen and are dropped when scrolled away. */
import { abilitiesOf, abilityText } from '../../engine/abilities';
import { sellPrice } from '../../engine/market';
import { capitalOf, mapOwner } from '../../engine/state';
import { RESOURCE_KINDS, TERRAINS, TROOP_TYPES, type Character, type GameState, type Nation, type RankKind, type ResourceKind } from '../../engine/types';
import type { GameUi } from '../context';
import { nationBadge } from '../heraldry';
import { abilityIcon, ALLIANCE_ICON, icon, RANK_ICONS, RESOURCE_ICONS, TERRAIN_ICONS, TROOP_ICONS, type IconName } from '../icons';
import { ALLIANCE_LABELS, TROOP_LABELS } from '../logic/nation';
import { artifactWhereabouts } from '../logic/startingLore';
import { nationStory } from '../logic/nationStory';
import type { OrderFamily } from '../logic/orderFamilies';
import { abilityScene, CLASS_KEYS, familiesByClass, resourceUses, richGround, tacticFacts, troopFacts, type ClassKey } from '../logic/pedia';
import { PC_SIZE_LABELS, TERRAIN_LABELS } from '../map/theme';
import { openModal } from '../modal';
import { caravan } from '../pixelArt/caravan';
import { abilityBrief } from './abilityCard';
import { troopParade } from './armyRoster';
import { button, h } from './dom';
import { artifactCard, spellCard } from './magicCard';
import { orderVignette } from './orderVignette';
import { actor, panorama, setting, settlementScene } from './scenery';
import { RESOURCE_LABELS } from './widgets';
import './pedia.css';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Tab = 'nations' | 'spells' | 'artifacts' | 'classes' | 'troops' | 'goods';
const TABS: { id: Tab; label: string; glyph: IconName }[] = [
  { id: 'nations', label: 'Nations', glyph: 'crown' }, { id: 'spells', label: 'Spells', glyph: 'mage' }, { id: 'artifacts', label: 'Artifacts', glyph: 'artifact' },
  { id: 'classes', label: 'Classes & orders', glyph: 'command' }, { id: 'troops', label: 'Troops', glyph: 'army' }, { id: 'goods', label: 'Caravans & goods', glyph: 'camel' },
];
let lastTab: Tab = 'nations';

export function openPedia(ui: GameUi): void {
  const { state } = ui;
  const page = h('div', 'pedia-page'), bar = h('nav', 'pedia-tabs'), tools = h('div', 'pedia-tools');
  const makers = new Map<Element, () => Node>();
  // Hundreds of moving pictures: only those near the window exist.
  const watcher = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const make = makers.get(e.target);
      if (e.isIntersecting && make && !e.target.firstChild) e.target.append(make());
      else if (!e.isIntersecting) e.target.replaceChildren();
    }
  }, { root: page, rootMargin: '120px' });
  const lazy = (cls: string, make: () => Node): HTMLElement => { const el = h('div', cls); makers.set(el, make); watcher.observe(el); return el; };
  const reset = () => { watcher.disconnect(); makers.clear(); page.replaceChildren(); tools.replaceChildren(); page.scrollTop = 0; };

  /** A filterable grid: groups as buttons, a search box, and the count. */
  function catalogue<T>(items: readonly T[], groups: readonly string[], groupOf: (x: T) => string, words: (x: T) => string, show: (x: T) => HTMLElement, placeholder: string): void {
    const find = h('input', 'input pedia-find'), count = h('span', 'pedia-count'), grid = h('div', 'pedia-cards');
    find.type = 'search'; find.placeholder = placeholder; find.setAttribute('aria-label', placeholder);
    let group = '';
    const draw = () => {
      for (const el of grid.children) { watcher.unobserve(el); makers.delete(el); }
      const q = find.value.trim().toLowerCase(), hits = items.filter((x) => (!group || groupOf(x) === group) && (!q || words(x).toLowerCase().includes(q)));
      grid.replaceChildren(...hits.map(show));
      if (!hits.length) grid.append(h('p', 'pedia-none', 'Nothing matches. Try another word.'));
      count.textContent = `${hits.length} of ${items.length}`;
      page.scrollTop = 0;
    };
    const pills = ['', ...groups].map((g) => { const b = button(g || 'All', 'pedia-pill', () => { group = g; pills.forEach((x) => x.setAttribute('aria-pressed', String(x === b))); draw(); }); b.setAttribute('aria-pressed', String(!g)); return b; });
    find.addEventListener('input', draw);
    tools.append(find, count, h('div', 'pedia-pills', ...pills));
    page.append(grid);
    draw();
  }

  const pages: Record<Tab, () => void> = {
    nations: () => nationsPage(state, page, lazy),
    spells: () => {
      const all = Object.values(state.spells).sort((a, b) => (a.list ?? '').localeCompare(b.list ?? '') || a.name.localeCompare(b.name));
      catalogue(all, [...new Set(all.map((s) => s.list ?? cap(s.school)))], (s) => s.list ?? cap(s.school), (s) => `${s.name} ${s.list ?? ''} ${s.difficulty ?? ''}`, (s) => lazy('pedia-magic', () => spellCard(state, s)), 'Find a spell');
    },
    artifacts: () => {
      const side = { free: 'Free Peoples', dark: 'Dark Servants', neutral: 'No alignment' } as const;
      const all = Object.values(state.artifacts).sort((a, b) => a.name.localeCompare(b.name));
      catalogue(all, Object.values(side), (a) => side[a.alignment], (a) => `${a.name} ${a.effects.map((e) => ('rank' in e ? e.rank : e.type)).join(' ')}`, (a) => lazy('pedia-magic', () => artifactCard(state, a, [{ text: artifactWhereabouts(state, a.id) }])), 'Find an artifact, or a skill such as mage');
    },
    classes: () => classesPage(ui, page, lazy),
    troops: () => troopsPage(ui, page, lazy),
    goods: () => goodsPage(ui, page, lazy),
  };
  const tabs = TABS.map((t) => { const b = button(h('span', '', icon(t.glyph), t.label), 'pedia-tab', () => go(t.id)); b.dataset.tab = t.id; return b; });
  function go(id: Tab): void {
    lastTab = id;
    reset();
    for (const b of tabs) b.setAttribute('aria-pressed', String(b.dataset.tab === id));
    pages[id]();
  }
  bar.append(...tabs);
  const modal = openModal('Pedia', h('div', 'pedia', bar, tools, page), [{ label: 'Close' }], { wide: true, glyph: 'book', onClose: () => watcher.disconnect() });
  modal.root.classList.add('pedia-window');
  go(lastTab);
}

type Lazy = (cls: string, make: () => Node) => HTMLElement;

/** Somebody of this nation, for scenes that need a person. */
const person = (state: GameState, nationId: string, rank?: RankKind): Character => {
  const own = Object.values(state.characters).filter((c) => c.nationId === nationId && c.status === 'active');
  return (rank ? own.sort((a, b) => b.ranks[rank] - a.ranks[rank]) : own)[0] ?? ({ id: 'pedia', name: '', nationId } as Character);
};

function nationsPage(state: GameState, page: HTMLElement, lazy: Lazy): void {
  const list = h('nav', 'pedia-nations'), sheet = h('article', 'pedia-sheet');
  const nations = Object.values(state.nations).sort((a, b) => a.id.localeCompare(b.id));
  const rows = new Map<string, HTMLButtonElement>();
  for (const side of ['free', 'dark', 'neutral'] as const) {
    list.append(h('div', 'pedia-side', icon(ALLIANCE_ICON[side], 'sm'), ALLIANCE_LABELS[side]));
    for (const n of nations.filter((x) => x.alliance === side)) {
      const b = button(h('span', '', nationBadge(n.color, n.id, state.scenarioId), h('span', '', n.name)), 'pedia-nation', () => show(n));
      rows.set(n.id, b);
      list.append(b);
    }
  }
  const show = (n: Nation) => {
    for (const [id, b] of rows) b.setAttribute('aria-pressed', String(id === n.id));
    const seat = capitalOf(state, n.id), secret = !!seat?.hidden && mapOwner(state, seat) === undefined, abilities = abilitiesOf(state, n.id), story = nationStory(state.scenarioId, n.id);
    const picture = seat && !secret
      ? lazy('pedia-capital', () => settlementScene(state, { ownerKnown: true, live: true, name: seat.name, nationId: n.id, size: seat.size, fortification: seat.fortification, capital: true, hidden: !!seat.hidden }, seat.hex))
      // A hidden capital that is not a starting one stays a secret: its people on neutral ground instead.
      : lazy('pedia-capital', () => { const back = setting(state, undefined, 'hills'); return panorama(n.name, (ctx, t) => { ctx.drawImage(back, 0, 0); for (let i = 0; i < 5; i++) actor(ctx, state, n.id, 150 + i * 65, 138, t + i, { size: 86, banner: i === 2 }); }).canvas; });
    sheet.replaceChildren(
      h('header', 'pedia-title', nationBadge(n.color, n.id, state.scenarioId), h('div', '', h('h3', '', n.name), h('small', '', ALLIANCE_LABELS[n.alliance], seat ? (secret ? ' / Hidden capital' : ` / Capital: ${seat.name}, ${PC_SIZE_LABELS[seat.size].toLowerCase()}`) : ' / No capital'))),
      picture, story ? h('p', 'pedia-lead', story.lead) : '',
      h('h4', 'pedia-head', 'Special abilities'),
      abilities.length ? h('div', 'pedia-abilities', ...abilities.map((a) => {
        const [what, much] = abilityBrief(a, state.scenarioId), [section, code] = abilityScene(a.kind);
        return h('div', 'pedia-ability', lazy('pedia-film', () => orderVignette(state, person(state, n.id), section, code)), h('div', 'pedia-film-text', h('b', '', icon(abilityIcon(a), 'sm'), what), h('strong', '', much), h('small', '', abilityText(a, state.scenarioId))));
      })) : h('p', '', 'None.'));
    page.scrollTop = 0;
  };
  page.append(h('div', 'pedia-split', list, sheet));
  show(state.nations[state.playerNationId] ?? nations[0]!);
}

const CLASSES: Record<ClassKey, { title: string; glyph: IconName; does: string; scene: [string, string] }> = {
  command: { title: 'Commanders', glyph: RANK_ICONS.command, does: 'Lead armies, raise and drill troops, take settlements, and make armies fight better.', scene: ['Military', 'train_troops'] },
  agent: { title: 'Agents', glyph: RANK_ICONS.agent, does: 'Scout, guard, steal, sabotage and strike at enemy characters.', scene: ['Agents', 'assassinate'] },
  emissary: { title: 'Emissaries', glyph: RANK_ICONS.emissary, does: 'Win loyalty, found camps, and make settlements larger.', scene: ['Settlements', 'influence_up'] },
  mage: { title: 'Mages', glyph: RANK_ICONS.mage, does: 'Learn and cast spells, and search for artifacts.', scene: ['Magic', 'cast_spell'] },
  anyone: { title: 'Anyone', glyph: 'figure', does: 'Orders that need no particular skill.', scene: ['Movement', 'move_character'] },
};

function classesPage(ui: GameUi, page: HTMLElement, lazy: Lazy): void {
  const { state, rules, registry } = ui, me = state.playerNationId, groups = familiesByClass(registry, rules);
  const card = (f: OrderFamily, k: ClassKey): HTMLElement => {
    const codes = Object.keys(f.modes), text = h('p', ''), needs = h('small', 'pedia-needs'), film = h('div', '');
    const pills = codes.map((c) => button(f.modes[c]!, 'pedia-pill', () => pick(c)));
    const pick = (code: string) => {
      const info = registry.info(code, rules)!, full = registry.describe(code, state, rules) ?? info.description;
      // "Hard. Besiege ..." opens with the difficulty: show it as a tag.
      const [, grade, rest] = /^(Automatic|Easy|Average|Hard|Varies)\. (.*)$/s.exec(full) ?? [null, '', full];
      text.textContent = rest!;
      needs.replaceChildren(...[grade ? h('span', 'pedia-tag ' + grade.toLowerCase(), grade) : null, info.requiredRank ? h('span', 'pedia-tag', icon(RANK_ICONS[info.requiredRank.kind], 'sm'), `${info.requiredRank.min}+`) : null,
        info.costGold ? h('span', 'pedia-tag', icon('gold', 'sm'), info.costGold.toLocaleString('en-US')) : null].filter((x) => x !== null));
      pills.forEach((b, i) => b.setAttribute('aria-pressed', String(codes[i] === code)));
      film.replaceChildren(lazy('pedia-film', () => orderVignette(state, person(state, me, k === 'anyone' ? undefined : k), f.section, code)));
    };
    pick(codes[0]!);
    return h('article', 'pedia-order', film, h('div', 'pedia-film-text', h('b', '', f.name), needs, codes.length > 1 ? h('div', 'pedia-pills', ...pills) : null, text));
  };
  const jump = h('div', 'pedia-jump');
  page.append(jump);
  for (const k of CLASS_KEYS) {
    const c = CLASSES[k], head = h('header', 'pedia-class', lazy('pedia-film', () => orderVignette(state, person(state, me, k === 'anyone' ? undefined : k), ...c.scene)), h('div', '', h('h3', '', icon(c.glyph), c.title), h('p', '', c.does)));
    head.dataset.skill = k;
    jump.append(button(h('span', '', icon(c.glyph, 'sm'), c.title), 'pedia-pill', () => head.scrollIntoView({ block: 'start' })));
    page.append(head, h('div', 'pedia-orders', ...groups[k].map((f) => card(f, k))));
  }
}

function troopsPage(ui: GameUi, page: HTMLElement, lazy: Lazy): void {
  const { state, rules } = ui, me = state.playerNationId, simple = !!state.armyEconomy?.simplified;
  const top = Math.max(...TROOP_TYPES.flatMap((t) => [rules.combat.troops[t].strength, rules.combat.troops[t].constitution]));
  const meter = (glyph: IconName, label: string, n: number, max: number) => { const el = h('div', 'pedia-meter', icon(glyph, 'sm'), h('span', '', label), h('i', ''), h('b', '', String(n))); el.style.setProperty('--v', (n / max) * 100 + '%'); return el; };
  const ground = (label: string, cls: string, list: readonly (typeof TERRAINS)[number][]) => (list.length ? h('div', 'pedia-ground ' + cls, label, ...list.map((x) => icon(TERRAIN_ICONS[x], '', TERRAIN_LABELS[x]))) : null);
  page.append(h('div', 'pedia-troops', ...TROOP_TYPES.map((t) => {
    const f = troopFacts(t, rules, simple);
    return h('article', 'pedia-troop', lazy('pedia-parade', () => troopParade(state, me, t, 1500)), h('div', 'pedia-troop-body',
      h('h3', '', icon(TROOP_ICONS[t]), TROOP_LABELS[t]), meter('swords', 'Attack', f.attack, top), meter('shield', 'Defence', f.defence, top),
      h('ul', 'pedia-pros', ...f.pros.map((x) => h('li', 'pro', icon('plus', 'sm'), x)), ...f.cons.map((x) => h('li', 'con', icon('minus', 'sm'), x))),
      ground('Good on', 'good', f.good), ground('Poor on', 'poor', f.poor),
      h('div', 'pedia-ground', 'Best tactic ', h('b', '', f.best), ', worst ', h('b', '', f.worst)),
      h('div', 'pedia-ground', 'To raise ', ...(f.cost.length ? f.cost.flatMap(([k, n]) => [icon(k === 'gold' ? 'gold' : RESOURCE_ICONS[k], 'sm', k === 'gold' ? 'Gold' : RESOURCE_LABELS[k]), String(n) + ' ']) : ['free '])),
      f.upkeep ? h('div', 'pedia-ground', 'Each turn ', icon('gold', 'sm', 'Gold'), `${f.upkeep.gold} `, icon('food', 'sm', 'Food'), String(f.upkeep.food), h('small', '', ' before discounts')) : null));
  })));
  const tactics = tacticFacts(rules);
  page.append(h('h4', 'pedia-head', 'Tactics: what works against what'), h('div', 'pedia-tactics', ...tactics.map((t) => h('div', '', h('b', '', cap(t.name)),
    h('span', 'pro', `+${t.swing}% against ${t.strong.join(', ')}`), h('span', 'con', `\u2212${t.swing}% against ${t.weak.join(', ')}`)))),
  h('p', 'pedia-note', 'Each troop type also has a best and a worst tactic of its own, shown on its card.'));
}

/** A caravan on the road, carrying one kind of goods. */
function caravanFilm(state: GameState, cargo: ResourceKind | 'gold', n: number): HTMLCanvasElement {
  const lands = ['plains', 'hills', 'forest', 'mountains', 'desert', 'coast', 'wasteland'] as const, back = setting(state, undefined, lands[n % lands.length]);
  return panorama(cap(cargo) + ' caravan', (ctx, t) => {
    ctx.drawImage(back, 0, 0);
    const way = ((t * 34 + n * 90) % 740) - 90;
    ctx.translate(Math.round(way), 140);
    ctx.scale(1.7, 1.7);
    caravan(ctx, way / 1.7, cargo);
  }).canvas;
}

function goodsPage(ui: GameUi, page: HTMLElement, lazy: Lazy): void {
  const { state, rules } = ui, back = setting(state, undefined, 'plains'), kinds = [...RESOURCE_KINDS];
  page.append(h('section', 'pedia-goods-top', lazy('pedia-capital', () => panorama('Caravans on the road', (ctx, t) => {
    ctx.drawImage(back, 0, 0);
    kinds.slice(0, 4).forEach((k, i) => { const x = ((t * 30 + i * 175) % 740) - 90; ctx.save(); ctx.translate(Math.round(x), 126 + (i % 2) * 18); ctx.scale(1.3, 1.3); caravan(ctx, x / 1.3, k); ctx.restore(); });
  }).canvas), h('ul', 'pedia-points',
    h('li', '', icon('scroll'), 'Every nation trades with the same caravans. Prices rise when goods run short and fall when they pile up.'),
    h('li', '', icon('gold'), `Caravans pay about ${rules.market.sellSpreadPercent}% less than they charge.`),
    h('li', '', icon('camel'), `They also carry goods and gold between settlements, for a fee of ${rules.economy.transport.feePercent}%.`),
    h('li', '', icon('swords'), 'A besieged settlement produces nothing and cannot trade.'))));
  page.append(h('div', 'pedia-goods', ...(['gold', ...kinds] as const).map((k, i) => {
    const rich = k === 'gold' ? [] : richGround(k, rules);
    return h('article', 'pedia-good', lazy('pedia-road', () => caravanFilm(state, k, i)), h('div', 'pedia-good-body',
      h('h3', '', icon(k === 'gold' ? 'gold' : RESOURCE_ICONS[k]), k === 'gold' ? 'Gold' : RESOURCE_LABELS[k]),
      h('ul', '', ...resourceUses(k, rules, state).map((x) => h('li', '', x))),
      k === 'gold' ? h('div', 'pedia-ground', 'Comes from taxes: bigger settlements pay more, camps pay nothing. Mines give up to ',
        ...Object.entries(rules.production.goldMine).flatMap(([t, n], j) => [j ? ', ' : '', `${n} `, icon(TERRAIN_ICONS[t as keyof typeof TERRAIN_ICONS], '', TERRAIN_LABELS[t as keyof typeof TERRAIN_LABELS])]), ' a turn to any settlement there, whatever its size.')
        : h('div', 'pedia-ground good', rich.length ? 'Richest in' : 'Same on all ground', ...rich.flatMap(([t, n]) => [icon(TERRAIN_ICONS[t], '', TERRAIN_LABELS[t]), `x${n} `])),
      k === 'gold' ? null : h('div', 'pedia-price', h('span', '', 'Buy ', h('b', '', String(state.market.prices[k]))), h('span', '', 'Sell ', h('b', '', String(sellPrice(rules, state.market, k)))), h('small', '', 'gold each this turn'))));
  })));
}
