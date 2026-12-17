/**
 * Title screen: animated pixel-art backdrop, game-style main menu (New Campaign,
 * Continue, Load, Import, Sound) and the campaign setup scroll (scenario tomes,
 * nations as heraldic shields grouped by alliance, seed, bot difficulty).
 * Keyboard: arrows move through the menu, Enter activates, Esc goes back.
 */
import { listScenarios, playableNations, type NationSummary } from '../../engine/data';
import { ALLIANCES, type Alliance } from '../../engine/types';
import { shieldSvg } from '../heraldry';
import { icon } from '../icons';
import { ALLIANCE_LABELS } from '../logic/nation';
import { AUTOSAVE_SLOT, listSlots, readSlot, type SaveFile } from '../logic/save';
import { toast } from '../modal';
import { h } from '../panels/dom';
import { getStore, importSaveFile, openSaveMenu, slotDescription } from '../saveMenu';
import { onSoundChange, setSoundEnabled, sfx, soundEnabled } from '../sound';
import { startTitleScene } from './titleScene';
import './title.css';

export const DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export interface NewGameChoice {
  scenarioId: string;
  nationId: string;
  seed: number;
  difficulty: Difficulty;
}

export interface TitleOptions {
  onNewGame(choice: NewGameChoice): void;
  onLoad(file: SaveFile): void;
}

const randomSeed = (): number => Math.floor(Math.random() * 1_000_000_000);

const ALLIANCE_ICON: Record<Alliance, 'shield' | 'swords' | 'flag'> = { free: 'shield', dark: 'swords', neutral: 'flag' };

export function renderTitleScreen(root: HTMLElement, o: TitleOptions): void {
  const sky = h('canvas', 'title-sky');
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
        h('div', 'logo-ornament', icon('swords', 'xl')),
        h('h1', '', 'Solo PBM Strategy'),
        h('div', 'logo-sub', 'Write your orders · Seal the turn · Read the dispatches'),
      ),
      stage,
    ),
    h('footer', 'title-foot', '↑ ↓ choose · Enter select · Esc back'),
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

function menuItem(iconName: Parameters<typeof icon>[0], label: string, sub: string | null, onClick: () => void): HTMLButtonElement {
  const b = h('button', 'menu-item', h('span', 'mi-icon', icon(iconName, 'lg')), h('span', 'mi-text', h('span', 'mi-label', label), sub ? h('span', 'mi-sub', sub) : null));
  b.type = 'button';
  b.addEventListener('click', onClick);
  b.addEventListener('mouseenter', () => b.focus({ preventScroll: true }));
  return b;
}

function renderMenu(o: TitleOptions, onNew: () => void): HTMLElement {
  const auto = listSlots(getStore(), [AUTOSAVE_SLOT])[0];
  const cont = menuItem('hourglass', 'Continue', auto?.meta ? slotDescription(auto) : 'No campaign in progress', () => {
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
    soundItem.querySelector('.mi-icon')?.replaceChildren(icon(on ? 'soundOn' : 'soundOff', 'lg'));
    const l = soundItem.querySelector('.mi-label');
    if (l) l.textContent = `Sound: ${on ? 'On' : 'Off'}`;
  });
  const items = [
    menuItem('crown', 'New Campaign', 'Choose a scenario and a nation', () => {
      sfx('open');
      onNew();
    }),
    cont,
    menuItem('chest', 'Load Game', 'Open a saved campaign', () => openSaveMenu({ onLoad: o.onLoad })),
    menuItem('scroll', 'Import Save', 'From a .json save file', async () => {
      const f = await importSaveFile();
      if (f) o.onLoad(f);
    }),
    soundItem,
  ];
  // Continue first when there is a campaign to continue.
  if (auto?.meta) items.splice(0, 2, cont, items[0]!);
  return h('nav', 'main-menu', ...items);
}

function renderSetup(o: TitleOptions, onBack: () => void): HTMLElement {
  const scenarios = listScenarios();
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
  const diffSel = h('select', 'input');
  for (const d of DIFFICULTIES) {
    const opt = h('option', '', d[0]!.toUpperCase() + d.slice(1));
    opt.value = d;
    diffSel.append(opt);
  }
  diffSel.value = difficulty;
  diffSel.addEventListener('change', () => (difficulty = diffSel.value as Difficulty));
  const start = h('button', 'btn primary big begin-btn', icon('crown'), 'Begin Campaign');
  start.type = 'button';

  const renderNations = (): void => {
    nationHost.replaceChildren();
    let nations: NationSummary[] = [];
    try {
      nations = playableNations(scenarioId);
    } catch (e) {
      nationHost.append(h('p', 'error', e instanceof Error ? e.message : String(e)));
    }
    if (!nations.some((n) => n.id === nationId)) nationId = nations[0]?.id ?? null;
    for (const a of ALLIANCES) {
      const group = nations.filter((n) => n.alliance === a);
      if (!group.length) continue;
      const grid = h('div', 'shield-grid');
      for (const n of group) {
        const sh = h('span', 'shield');
        sh.innerHTML = shieldSvg(n.color, nations.indexOf(n));
        const b = h('button', `shield-card${n.id === nationId ? ' selected' : ''}`, sh, h('span', 'shield-name', n.name), h('span', 'shield-short', n.short));
        b.type = 'button';
        b.title = n.description ?? n.name;
        b.addEventListener('click', () => {
          nationId = n.id;
          sfx('select');
          renderNations();
        });
        grid.append(b);
      }
      nationHost.append(h('div', `alliance-group alliance-${a}`, h('h3', 'alliance-banner', icon(ALLIANCE_ICON[a]), `${ALLIANCE_LABELS[a]} (${group.length})`), grid));
    }
    const sel = nations.find((n) => n.id === nationId);
    nationInfo.replaceChildren();
    if (sel) {
      const sh = h('span', 'shield big');
      sh.innerHTML = shieldSvg(sel.color, nations.indexOf(sel));
      nationInfo.append(
        sh,
        h(
          'div',
          '',
          h('div', 'ni-name', sel.name),
          h('div', 'ni-side', `${ALLIANCE_LABELS[sel.alliance]}${sel.committedAlliance ? ` — committed to ${ALLIANCE_LABELS[sel.committedAlliance]}` : ''}`),
          sel.description ? h('div', 'ni-desc', sel.description) : null,
        ),
      );
    } else nationInfo.append(h('span', 'muted', 'No playable nation in this scenario.'));
    start.disabled = !sel;
  };

  const renderScenarios = (): void => {
    scenarioList.replaceChildren();
    for (const s of scenarios) {
      const b = h(
        'button',
        `tome${s.id === scenarioId ? ' selected' : ''}`,
        h('span', 'tome-title', s.name),
        h('span', 'tome-desc', s.description),
        h('span', 'tome-meta', `${s.nations.length} nations · ${s.width}×${s.height} hexes`),
      );
      b.type = 'button';
      b.addEventListener('click', () => {
        scenarioId = s.id;
        sfx('select');
        renderScenarios();
        renderNations();
      });
      scenarioList.append(b);
    }
  };

  start.addEventListener('click', () => {
    if (!nationId) return;
    const seed = Math.abs(Math.floor(Number(seedInput.value)));
    sfx('fanfare');
    o.onNewGame({ scenarioId, nationId, seed: Number.isFinite(seed) ? seed : randomSeed(), difficulty });
  });

  renderScenarios();
  renderNations();
  const back = h('button', 'btn', '‹ Back');
  back.type = 'button';
  back.addEventListener('click', onBack);

  return h(
    'section',
    'campaign-setup',
    h('div', 'setup-head', back, h('h2', '', 'New Campaign'), h('span', 'spacer')),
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
        nationInfo,
      ),
      h('div', 'setup-col nations-col', h('h3', 'step', h('span', 'step-no', '2'), 'Nation'), nationHost),
    ),
    h('div', 'setup-foot', start),
  );
}
