import { nationStory } from '../logic/nationStory';
import { abilityCard } from '../panels/abilityCard';
import { councilKey, councilLevel, loadCouncilXp } from '../logic/councilLevel';
import { livingPlace } from '../pixelArt/livingPlace';
import { RULES } from '../../engine/rules';
/**
 * Title screen: animated pixel-art backdrop, game-style main menu (New Campaign,
 * Continue, Load, Import, Sound) and the campaign setup scroll (scenario tomes,
 * nations as emblems grouped by alliance, seed, bot difficulty).
 * Keyboard: arrows move through the menu, Enter activates, Esc goes back.
 */
import { gameTitle, listScenarios, playableNations, scenarioCapital, scenarioLeader, scenarioMapPreview, type NationSummary } from '../../engine/data';
import { TERRAIN_COLORS } from '../map/theme';
import { nationArt } from '../art';
import { portrait } from '../panels/portraits';
import { rankChips } from '../panels/widgets';
import { ALLIANCES } from '../../engine/types';
import { opening, preview } from './opening';
import { scenarioAbilities } from '../../engine/abilities';
import { allianceEmblem } from '../pixelArt/allianceEmblem';
import { nationBadge } from '../heraldry';
import { ALLIANCE_ICON, icon, iconUrl } from '../icons';
import { ALLIANCE_LABELS } from '../logic/nation';
import { AUTOSAVE_SLOT, listSlots, readSlot, type SaveFile } from '../logic/save';
import { toast } from '../modal';
import { h } from '../panels/dom';
import { getStore, importSaveFile, openSaveMenu, slotDescription } from '../saveMenu';
import { musicEnabled, onMusicChange, setMusicEnabled } from '../music';
import { onSoundChange, setSoundEnabled, sfx, soundEnabled } from '../sound';
import { startTitleScene } from './titleScene';
import { characterSprite, idlePose, unitLook } from '../map/sprites';
import { motion } from '../logic/motion';
import './title.css';

export const DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export interface NewGameChoice {
  scenarioId: string;
  nationId: string;
  seed: number;
  difficulty: Difficulty;
  balancedDarkServants?: boolean;
  /** Troops bought with gold, no upkeep (default) vs the rulebook's upkeep economy. */
  simplifiedArmyEconomy?: boolean;
}

export interface TitleOptions {
  onNewGame(choice: NewGameChoice): void;
  onLoad(file: SaveFile): void;
}

const randomSeed = (): number => Math.floor(Math.random() * 1_000_000_000);



type Bit = string | HTMLElement;
const g = (name: Parameters<typeof icon>[0]): HTMLElement => icon(name, 'sm');
/** One glyph line: leading icon + short label, then up to two compact clauses. */
function glyphRow(lead: Parameters<typeof icon>[0], label: string, a: Bit[], b: Bit[]): HTMLElement {
  return h('div', 'glyph-row', h('span', 'glyph-lead', icon(lead, 'sm'), h('span', '', label)),
    h('span', 'glyph-body', h('span', 'glyph-clause', ...a), b.length ? h('span', 'glyph-clause', ...b) : null));
}
/** One glyph per material any troop type needs to be raised (gold first), from rules.troops cost tables. */
function costGlyphs(table: Record<string, Partial<Record<string, number>>>): HTMLElement[] {
  const order = ['gold', 'food', 'timber', 'ore', 'mounts', 'leather', 'rare'] as const;
  const used = new Set(Object.values(table).flatMap((c) => Object.entries(c).filter(([, v]) => (v ?? 0) > 0).map(([k]) => k)));
  return order.filter((k) => used.has(k)).map((k) => g(k));
}
/** Icon + value in one green pill; the tooltip says what it means. */
function chip(name: Parameters<typeof icon>[0], value: string, tip: string): HTMLElement {
  const c = h('span', 'gchip', icon(name, 'sm'), value);
  c.title = tip;
  return c;
}
/** Upkeep discount pill for the chosen difficulty: "You -50%  AI -25%". */
function diffPill(parts: [string, number][]): HTMLElement {
  return h('span', 'diff-pill', ...parts.map(([who, v]) => h('span', 'diff-part', `${who} `, h('b', `gtag ${v ? 'good' : 'bad'}`, g('gold'), v ? `${v}%` : '0%'))));
}

/**
 * The nation's map figure (its leader's look), idling in the corner of its shield card. One shared
 * timer redraws every figure on screen with the map's idle poses and stops when none are left.
 */
const figures = new Set<{ canvas: HTMLCanvasElement; color: string; look: ReturnType<typeof unitLook>; id: string }>();
let figureTimer = 0;
function drawFigure(f: { canvas: HTMLCanvasElement; color: string; look: ReturnType<typeof unitLook>; id: string }, tick: number): void {
  const s = characterSprite(f.color, f.look, idlePose(tick, f.id));
  const ctx = f.canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, f.canvas.width, f.canvas.height);
  const k = Math.min(f.canvas.width / s.canvas.width, f.canvas.height / s.canvas.height), w = s.canvas.width * k, tall = s.canvas.height * k;
  ctx.drawImage(s.canvas, (f.canvas.width - w) / 2, f.canvas.height - tall, w, tall);
}
function idleFigure(color: string, nationId: string, scenarioId: string): HTMLCanvasElement {
  const canvas = h('canvas', 'shield-figure');
  canvas.width = 48;
  canvas.height = 68;
  const leader = scenarioLeader(scenarioId, nationId);
  const f = { canvas, color, look: unitLook(nationId, scenarioId, leader), id: leader?.id ?? nationId };
  figures.add(f);
  drawFigure(f, 0);
  if (!figureTimer && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    figureTimer = window.setInterval(() => {
      const tick = 1 + Math.floor(performance.now() / 250);
      for (const x of figures) if (x.canvas.isConnected) drawFigure(x, tick); else figures.delete(x);
      if (!figures.size) { clearInterval(figureTimer); figureTimer = 0; }
    }, 250);
  }
  return canvas;
}

/** A setup option: checkbox and title only; clicking the title shows or hides the details. */
function optionCard(input: HTMLInputElement, title: string, details: HTMLElement): HTMLElement {
  const card = h('div', 'dark-balance option-card');
  const head = h('button', 'option-title', h('strong', '', title), h('span', 'option-caret', '\u25b8'));
  head.type = 'button';
  head.setAttribute('aria-expanded', 'false');
  head.addEventListener('click', () => {
    const open = card.classList.toggle('open');
    head.setAttribute('aria-expanded', String(open));
  });
  card.append(input, h('div', 'option-main', head, details));
  return card;
}

export function renderTitleScreen(root: HTMLElement, o: TitleOptions): void {
  const sky = h('div', 'title-sky');
  sky.setAttribute('aria-hidden', 'true');
  const title = gameTitle();
  const edition = 'Play-Solo';
  const heading = h('h1', '', title);
  if (title.endsWith(' ' + edition)) {
    heading.replaceChildren(title.slice(0, -edition.length), h('span', 'title-edition', edition));
  }
  const stage = h('div', 'title-stage');
  const screen = h(
    'div',
    'title-screen',
    sky,
    h(
      'div',
      'title-content',
      h(
        'header',
        'title-logo',
        h('div', 'logo-ornament', emblem()),
        heading,
      ),
      stage,
    ),
    h('footer', 'title-foot', 'Use the arrow keys to choose, Enter to select'),
  );
  root.replaceChildren(screen);
  startTitleScene(sky);

  const showMenu = (): void => {
    screen.classList.remove('setup-mode');
    stage.replaceChildren(renderMenu(o, showSetup));
    stage.querySelector<HTMLButtonElement>('.menu-item:not(:disabled)')?.focus({ preventScroll: true });
  };
  const showSetup = (): void => {
    screen.classList.add('setup-mode');
    stage.replaceChildren(renderSetup(o, showMenu));
  };

  const onKey = (e: KeyboardEvent): void => {
    if (!screen.isConnected) {
      window.removeEventListener('keydown', onKey);
      return;
    }
    if (document.querySelector('.overlay')) return;
    const items = [...stage.querySelectorAll<HTMLButtonElement>('.menu-item:not(:disabled)')];
    if (e.key === 'Escape' && stage.querySelector('.campaign-setup')) {
      e.preventDefault();
      showMenu();
      return;
    }
    if (!items.length || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const j = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
    items[j]?.focus();
    sfx('click');
  };
  window.addEventListener('keydown', onKey);
  showMenu();
}

function emblem(): HTMLElement {
  const box = h('span', 'evenstar');
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = `<svg viewBox="0 0 220 54" fill="none" stroke="currentColor">
    <g id="title-branch"><path d="M92 31Q68 19 42 30T1 32M90 30Q69 43 48 32M74 25Q63 16 52 21Q62 28 74 25ZM46 29Q33 22 23 30Q36 32 46 29Z"/></g>
    <use href="#title-branch" transform="translate(220 0) scale(-1 1)"/>
    <path d="M110 2L114 21L129 27L114 32L110 52L106 32L91 27L106 21Z"/>
    <path fill="currentColor" d="M110 9L111 26L121 27L111 28L110 44L109 28L99 27L109 26Z"/>
    <path d="M98 15L103 20M122 15L117 20M98 39L103 34M122 39L117 34"/>
  </svg>`;
  return box;
}

function menuItem(iconName: 'crown' | 'hourglass' | 'chest' | 'scroll' | 'soundOn' | 'soundOff' | 'musicOn' | 'musicOff', label: string, sub: string | null, onClick: () => void): HTMLButtonElement {
  const b = h('button', 'menu-item', h('span', 'mi-icon', icon(iconName)), h('span', 'mi-text', h('span', 'mi-label', label), sub ? h('span', 'mi-sub', sub) : null));
  b.type = 'button';
  b.addEventListener('click', onClick);
  b.addEventListener('mouseenter', () => b.focus({ preventScroll: true }));
  return b;
}

function renderMenu(o: TitleOptions, onNew: () => void): HTMLElement {
  const auto = listSlots(getStore(), [AUTOSAVE_SLOT])[0];
  const cont = menuItem('hourglass', 'Continue', auto?.meta ? slotDescription(auto) : null, () => {
    try {
      const f = readSlot(getStore(), AUTOSAVE_SLOT);
      if (f) o.onLoad(f);
    } catch (e) {
      toast(`Cannot load autosave: ${e instanceof Error ? e.message : String(e)}`, 'error', 6000);
    }
  });
  cont.disabled = !auto?.meta;
  const soundItem = menuItem(soundEnabled() ? 'soundOn' : 'soundOff', `Sound: ${soundEnabled() ? 'On' : 'Off'}`, null, () => setSoundEnabled(!soundEnabled()));
  const unsub = onSoundChange((on) => {
    if (!soundItem.isConnected) return unsub();
    soundItem.querySelector('.mi-icon')?.replaceChildren(icon(on ? 'soundOn' : 'soundOff'));
    const l = soundItem.querySelector('.mi-label');
    if (l) l.textContent = `Sound: ${on ? 'On' : 'Off'}`;
  });
  const musicItem = menuItem(musicEnabled() ? 'musicOn' : 'musicOff', `Music: ${musicEnabled() ? 'On' : 'Off'}`, null, () => setMusicEnabled(!musicEnabled()));
  const unsubMusic = onMusicChange((on) => {
    if (!musicItem.isConnected) return unsubMusic();
    musicItem.querySelector('.mi-icon')?.replaceChildren(icon(on ? 'musicOn' : 'musicOff'));
    const l = musicItem.querySelector('.mi-label');
    if (l) l.textContent = `Music: ${on ? 'On' : 'Off'}`;
  });
  const items = [
    menuItem('crown', 'New Campaign', null, () => {
      sfx('open');
      onNew();
    }),
    cont,
    menuItem('chest', 'Load Game', null, () => openSaveMenu({ onLoad: o.onLoad })),
    menuItem('scroll', 'Import Save', null, async () => {
      const f = await importSaveFile();
      if (f) o.onLoad(f);
    }),
    soundItem,
    musicItem,
  ];
  // Continue first when there is a campaign to continue.
  if (auto?.meta) items.splice(0, 2, cont, items[0]!);
  const menu=h('nav','main-menu',auto?.meta ? playerBadge(auto.meta.scenarioId, auto.meta.nationId, auto.meta.nationName) : null,...items);
  menu.style.setProperty('--menu-orb','url('+iconUrl('palantir')+')');
  return menu;
}

/** The Council level of one nation in one scenario (councilLevel.ts); each starts at level 1. */
export function playerBadge(scenarioId: string, nationId: string, nationName = ''): HTMLElement {
  const xp = loadCouncilXp(councilKey(scenarioId, nationId));
  const { level, into, need } = councilLevel(xp);
  const fill = h('span', 'pb-fill');
  fill.style.width = Math.round(100 * into / need) + '%';
  // The nation's own emblem, as on its shield card.
  let nation: NationSummary | undefined;
  try { nation = playableNations(scenarioId).find((n) => n.id === nationId); } catch { nation = undefined; }
  const crest = nation ? h('span', 'pb-crest', nation.alliance === 'neutral' ? nationBadge(nation.color, nation.id, scenarioId) : allianceEmblem(nation.alliance, nation.color, nation.id, scenarioId)) : null;
  const badge = h('div', 'player-badge', crest, h('span', 'pb-level', h('small', '', 'Council'), h('strong', '', 'Level ' + level)),
    h('span', 'pb-xp', h('span', 'pb-bar', fill), h('small', '', into + ' / ' + need + ' to level ' + (level + 1))));
  badge.title = `Council level${nationName ? ' of ' + nationName : ''} in ${scenarioId}. It grows as you complete Council suggestions and is kept per nation and scenario: another nation or scenario starts at level 1. Reset it from the game menu.`;
  return badge;
}

/** A small terrain map of a scenario (odd-r hexes as offset cells), capitals dotted in their nation's colour. */
function scenarioThumb(scenarioId: string, nations: { id: string; color: string }[]): HTMLElement {
  const wrap = h('span', 'tome-map');
  const map = scenarioMapPreview(scenarioId);
  if (!map) return wrap;
  const C = 4; // pixels per hex
  const rows = map.terrain.length, cols = Math.max(...map.terrain.map((r) => r.length));
  const canvas = document.createElement('canvas');
  canvas.width = cols * C + C / 2;
  canvas.height = rows * C;
  const g = canvas.getContext('2d')!;
  map.terrain.forEach((row, y) => row.forEach((t, x) => {
    g.fillStyle = TERRAIN_COLORS[t];
    g.fillRect(x * C + (y % 2 === 0 ? C / 2 : 0), y * C, C, C); // even rows sit half a hex right
  }));
  const color = new Map(nations.map((n) => [n.id, n.color]));
  for (const c of map.capitals) {
    const [x, y] = c.hex.split(',').map(Number) as [number, number];
    const px = x * C + (y % 2 === 0 ? C / 2 : 0);
    g.fillStyle = '#1a0d06';
    g.fillRect(px - 1, y * C - 1, C + 2, C + 2);
    g.fillStyle = color.get(c.nationId) ?? '#fff';
    g.fillRect(px, y * C, C, C);
  }
  canvas.setAttribute('aria-hidden', 'true');
  wrap.append(canvas);
  return wrap;
}

function renderSetup(o: TitleOptions, onBack: () => void): HTMLElement {
  // Later campaign years first (2950 is the default).
  const scenarios = listScenarios().sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }));
  let scenarioId = scenarios[0]?.id ?? '';
  let nationId: string | null = null;
  let difficulty: Difficulty = 'normal';

  const scenarioList = h('div', 'tome-list');
  const nationHost = h('div', 'nation-pick');
  const nationInfo = h('div', 'nation-info');
  const seedInput = h('input', 'input');
  seedInput.type = 'number';
  seedInput.min = '0';
  seedInput.step = '1';
  seedInput.value = String(randomSeed());
  const reroll = h('button', 'btn small', '↻');
  reroll.type = 'button';
  reroll.title = 'Random seed';
  reroll.addEventListener('click', () => (seedInput.value = String(randomSeed())));
  const balance = h('input');
  balance.type = 'checkbox';
  balance.id = 'balanced-dark-servants';
  balance.checked = true; // on by default
  const simple = h('input');
  simple.type = 'checkbox';
  simple.id = 'simplified-army-economy';
  simple.checked = true; // on by default
  const diffSel = h('select', 'input');
  for (const d of DIFFICULTIES) {
    const opt = h('option', '', d[0]!.toUpperCase() + d.slice(1));
    opt.value = d;
    diffSel.append(opt);
  }
  diffSel.value = difficulty;
  diffSel.addEventListener('change', () => (difficulty = diffSel.value as Difficulty));
  const start = h('button', 'btn primary big begin-btn', icon('crown'), 'Begin Campaign');
  const badgeSlot = h('span', 'spacer');
  /** The roulette's pick (marked "Suggested"); `spin` cancels a running roulette when it changes. */
  let suggested: string | null = null;
  let spin = 0;
  start.type = 'button';

  const renderNations = (): void => {
    const scroll = nationHost.scrollTop;
    nationHost.replaceChildren();
    let nations: NationSummary[] = [];
    try {
      nations = playableNations(scenarioId);
    } catch (e) {
      nationHost.append(h('p', 'error', e instanceof Error ? e.message : String(e)));
    }
    if (!nations.some((n) => n.id === nationId)) nationId = null; // no preselection: the roulette or the player picks
    for (const a of ALLIANCES) {
      const group = nations.filter((n) => n.alliance === a);
      if (!group.length) continue;
      const grid = h('div', 'shield-grid');
      for (const n of group) {
        const sh = h('span', 'shield');
        if (a==='neutral') sh.append(nationBadge(n.color,n.id,scenarioId));
        else sh.append(allianceEmblem(a,n.color,n.id,scenarioId));
        sh.style.borderBottom = '2px solid ' + n.color;
        const b = h('button', `shield-card${n.id === nationId ? ' selected' : ''}${n.id === suggested ? ' suggested' : ''}`, sh, h('span', 'shield-name', n.name), h('span', 'shield-short', n.short));
        b.dataset.nation = n.id;
        if (n.id === suggested) b.append(h('span', 'suggested-tag', 'Suggested'));
        sh.append(idleFigure(n.color, n.id, scenarioId));
        b.type = 'button';
        const profile = opening(scenarioId,n.id);
        b.title = [n.name,profile.style,profile.difficulty].join(' / ');
        if (profile.recommended) {
          b.append(h('span','start-star','\u2605'));
          b.title += ' / Recommended first campaign';
        }
        b.addEventListener('click', () => {
          spin++; // a choice stops the roulette
          nationId = n.id;
          sfx('select');
          renderNations();
          nationHost.querySelector<HTMLButtonElement>('.selected')?.focus({ preventScroll: true });
        });
        grid.append(b);
      }
      nationHost.append(h('div', `alliance-group alliance-${a}`, h('h3', 'alliance-banner', icon(ALLIANCE_ICON[a]), `${ALLIANCE_LABELS[a]} (${group.length})`), grid));
    }
    nationHost.scrollTop = scroll;
    const sel = nations.find((n) => n.id === nationId);
    badgeSlot.replaceChildren(sel ? playerBadge(scenarioId, sel.id, sel.name) : '');
    nationInfo.replaceChildren();
    if (sel) {
      const sh = h('span', 'shield big');
      if (sel.alliance==='neutral') sh.append(nationBadge(sel.color,sel.id,scenarioId));
      else sh.append(allianceEmblem(sel.alliance,sel.color,sel.id,scenarioId));
      const lead = scenarioLeader(scenarioId, sel.id);
      // Left column: the nation's shield with its leader below.
      const left = h('div', 'ni-left', sh, lead
        ? h('div', 'ni-leader', portrait(lead, scenarioId, false), h('div', 'ni-leader-text',
            h('small', 'ni-leader-role', 'Leader'), h('div', 'ni-leader-name', lead.name),
            lead.champion ? h('span', 'badge champion', 'Champion') : null, rankChips(lead)))
        : null);
      const capital = scenarioCapital(scenarioId, sel.id);
      if (capital) {
        const view = livingPlace(nationArt(capital, scenarioId, capital.terrain));
        view.className = 'ni-capital';
        left.prepend(view);
      }
      nationInfo.scrollTop = 0;
      nationInfo.append(
        left,
        h(
          'div',
          '',
          h('div', 'ni-name', sel.name),
          preview(scenarioId,sel.id),
          h('div', 'ni-side', icon(ALLIANCE_ICON[sel.alliance]), ` ${ALLIANCE_LABELS[sel.alliance]}${sel.committedAlliance ? ` — committed to ${ALLIANCE_LABELS[sel.committedAlliance]}` : ''}`),
          ...(() => {
            const list = scenarioAbilities(scenarioId, sel.id);
            return list.length
              ? [h('div', 'ni-abilities-head', 'Abilities'), h('div', 'realm-tiles', ...list.map((a) => abilityCard(a, scenarioId)))]
              : [];
          })(),
          h('p', 'ni-desc', nationStory(scenarioId, sel.id)?.lead ?? sel.description ?? ''),
        ),
      );
    } else nationInfo.append(h('span', 'muted', nations.length ? 'Choose a nation, or wait for the Council\u2019s suggestion.' : 'No playable nation in this scenario.'));
    start.disabled = !sel;
  };

  const renderScenarios = (): void => {
    scenarioList.replaceChildren();
    for (const s of scenarios) {
      const b = h(
        'button',
        `tome${s.id === scenarioId ? ' selected' : ''}`,
        scenarioThumb(s.id, s.nations),
        h('span', 'tome-text',
          h('span', 'tome-title', s.name),
          h('span', 'tome-desc', s.description),
          h('span', 'tome-meta', `${s.nations.length} nations · ${s.width}×${s.height} hexes`)),
      );
      b.type = 'button';
      b.addEventListener('click', () => {
        scenarioId = s.id;
        sfx('select');
        suggested = null;
        nationId = null;
        renderScenarios();
        renderNations();
        suggestNation();
      });
      scenarioList.append(b);
    }
  };

  start.addEventListener('click', () => {
    if (!nationId) return;
    const seed = Math.abs(Math.floor(Number(seedInput.value)));
    sfx('fanfare');
    o.onNewGame({ scenarioId, nationId, seed: Number.isFinite(seed) ? seed : randomSeed(), difficulty, balancedDarkServants: balance.checked, simplifiedArmyEconomy: simple.checked });
  });

  /**
   * A short roulette over the nation shields that slows down and stops on one, suggested to start
   * with (a recommended first campaign when the scenario has any). Instant with reduced motion.
   */
  const suggestNation = (): void => {
    const run = ++spin;
    const cards = [...nationHost.querySelectorAll<HTMLButtonElement>('.shield-card')];
    const ids = cards.map((c) => c.dataset.nation ?? '');
    if (ids.length < 2) return;
    const pick = ids[Math.floor(Math.random() * ids.length)]!; // every playable nation, equal odds
    const land = () => {
      if (run !== spin) return;
      suggested = nationId = pick;
      sfx('select');
      renderNations();
      nationHost.querySelector('.suggested')?.scrollIntoView({ block: 'nearest', behavior: motion.matches ? 'auto' : 'smooth' });
    };
    if (motion.matches) return land();
    const hops = 8 + Math.floor(Math.random() * 3);
    // Ease-out delays scaled so the whole roulette lasts DURATION ms whatever the hop count.
    const DURATION = 500;
    const raw = Array.from({ length: hops }, (_, i) => 1 + 6 * ((i + 1) / hops) ** 2.4);
    const unit = DURATION / raw.reduce((a, b) => a + b, 0);
    const target = ids.indexOf(pick);
    let at = -1;
    let step = 0;
    let due = performance.now();
    const tick = () => {
      if (run !== spin || !nationHost.isConnected) return;
      for (const c of cards) c.classList.remove('roulette');
      if (step === hops) return land();
      // Jump to a random other shield each hop; the last hop lands on the pick (never twice in a row).
      if (step === hops - 1) at = target;
      else {
        let next = at;
        while (next === at || (step === hops - 2 && next === target)) next = Math.floor(Math.random() * cards.length);
        at = next;
      }
      step++;
      cards[at]!.classList.add('roulette');
      // Fast at first, then slowing down; timed against the clock so slow frames don't stretch it.
      due += raw[step - 1]! * unit;
      setTimeout(tick, Math.max(0, due - performance.now()));
    };
    tick();
  };

  renderScenarios();
  renderNations();
  setTimeout(suggestNation, 150);
  const back = h('button', 'btn', '‹ Back');
  back.type = 'button';
  back.addEventListener('click', onBack);

  return h(
    'section',
    'campaign-setup',
    h('div', 'setup-head', back, h('h2', '', 'New Campaign'), badgeSlot),
    h(
      'div',
      'setup-body',
      h('div', 'setup-col', h('h3', 'step', h('span', 'step-no', '1'), 'Scenario'), scenarioList, h('h3', 'step', h('span', 'step-no', '3'), 'Options'),
        h(
          'div',
          'options-row',
          h('label', 'field', h('span', 'field-label', 'Seed'), h('span', 'seed-row', seedInput, reroll)),
          h('label', 'field', h('span', 'field-label', 'Bot difficulty'), diffSel),
        ),
        optionCard(simple,'Simplified army economy',
          (() => {
            // Only the effect of the current setting (and, when off, the chosen difficulty).
            const d = RULES.troops.upkeepDiscountPercent;
            const box = h('div','balance-list opt-glyphs');
            const paint = (): void => {
              const fortOn = { f: { gold: 1, ...RULES.emissary.fortify.simplifiedResources.citadel } };
              if (simple.checked) box.replaceChildren(
                glyphRow('army', '', [...costGlyphs(RULES.troops.simplifiedCost), ' once'], []),
                glyphRow('fort', '', [...costGlyphs(fortOn), ' once'], []));
              else {
                const x = d[difficulty];
                const parts: [string, number][] = x.player === x.others ? [['All', -x.player]] : [['You', -x.player], ['AI', -x.others]];
                box.replaceChildren(glyphRow('army', '', [g('gold'), '/turn +', ...costGlyphs(RULES.troops.cost)], []),
                  glyphRow('fort', '', [g('gold'), '/turn'], []),
                  h('div','glyph-diff', diffPill(parts)));
              }
            };
            simple.addEventListener('change', paint);
            diffSel.addEventListener('change', paint);
            paint();
            return box;
          })()),
        optionCard(balance,'Balanced Dark Servants',
          (() => {
            const e = RULES.economy, cm = RULES.command;
            const half = Math.round((e.starvationDesertionPercent * e.balancedDarkStarvationFactorPercent) / 100 * 10) / 10;
            const tax = 100 - e.balancedDarkTaxLoyaltyFactorPercent;
            const line = (label: string, ...chips: HTMLElement[]): HTMLElement => h('div', 'chip-row', h('span', 'chip-label', label), ...chips);
            return h('div','balance-list opt-glyphs',
              line('Troops', chip('army', '+25%', 'Starting troops +25%'), chip('gold', '-25%', 'Troop upkeep 25% cheaper')),
              line('Unfed', chip('flag', '0', `No morale loss (others lose ${e.starvationMoraleLoss})`), chip('army', `-${half}%`, `${half}% desert a turn (others ${e.starvationDesertionPercent}%)`)),
              line('Fed', chip('flag', `+${cm.fedMoraleGain}`, `+${cm.fedMoraleGain} morale a turn`), chip('flag', 'max 100', `Morale rises to 100 (others stop at ${cm.fedMoraleCap})`)),
              line('Taxes', chip('loyalty', `-${tax}%`, `Taxes cost ${tax}% less loyalty`)));
          })()),
      ),
      h('div', 'setup-col nations-col', h('h3', 'step', h('span', 'step-no', '2'), 'Nation',h('small','start-key','\u2605 Recommended first campaign')), nationHost),
      nationInfo,
    ),
    h('div', 'setup-foot', start),
  );
}
