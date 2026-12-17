/** Title / new-game screen: continue, load, or start a new game (scenario, nation, seed, difficulty). */
import { listScenarios, playableNations, type NationSummary } from '../../engine/data';
import { ALLIANCES, type Alliance } from '../../engine/types';
import { ALLIANCE_LABELS } from '../logic/nation';
import { AUTOSAVE_SLOT, listSlots, readSlot, type SaveFile } from '../logic/save';
import { toast } from '../modal';
import { h, swatch } from '../panels/dom';
import { getStore, importSaveFile, openSaveMenu, slotDescription } from '../saveMenu';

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

export function renderTitleScreen(root: HTMLElement, o: TitleOptions): void {
  const scenarios = listScenarios();
  let scenarioId = scenarios[0]?.id ?? '';
  let nationId: string | null = null;
  let difficulty: Difficulty = 'normal';

  // ---- left column: continue / load
  const left = h('section', 'title-col title-load');
  const auto = listSlots(getStore(), [AUTOSAVE_SLOT])[0];
  if (auto?.meta) {
    const cont = h('button', 'btn primary big', 'Continue');
    cont.type = 'button';
    cont.addEventListener('click', () => {
      try {
        const f = readSlot(getStore(), AUTOSAVE_SLOT);
        if (f) o.onLoad(f);
      } catch (e) {
        toast(`Cannot load autosave: ${e instanceof Error ? e.message : String(e)}`, 'error', 6000);
      }
    });
    left.append(h('div', 'continue-card', cont, h('div', 'muted', slotDescription(auto))));
  }
  const loadBtn = h('button', 'btn', 'Load game…');
  loadBtn.type = 'button';
  loadBtn.addEventListener('click', () => openSaveMenu({ onLoad: o.onLoad }));
  const importBtn = h('button', 'btn', 'Import save file…');
  importBtn.type = 'button';
  importBtn.addEventListener('click', async () => {
    const f = await importSaveFile();
    if (f) o.onLoad(f);
  });
  left.append(h('div', 'title-actions', loadBtn, importBtn));

  // ---- right column: new game
  const scenarioList = h('div', 'scenario-list');
  const nationHost = h('div', 'nation-pick');
  const nationInfo = h('div', 'nation-info muted');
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
  const start = h('button', 'btn primary big', 'Start game');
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
      const grid = h('div', 'nation-grid');
      for (const n of group) {
        const b = h('button', `nation-btn${n.id === nationId ? ' selected' : ''}`, swatch(n.color), h('span', 'nation-btn-name', n.name), h('span', 'nation-btn-short', n.short));
        b.type = 'button';
        b.title = n.description ?? n.name;
        b.addEventListener('click', () => {
          nationId = n.id;
          renderNations();
        });
        grid.append(b);
      }
      nationHost.append(h('div', `alliance-group alliance-${a}`, h('h3', '', allianceHeading(a, group.length)), grid));
    }
    const sel = nations.find((n) => n.id === nationId);
    nationInfo.textContent = sel
      ? `${sel.name} — ${ALLIANCE_LABELS[sel.alliance]}${sel.committedAlliance ? ` (committed to ${ALLIANCE_LABELS[sel.committedAlliance]})` : ''}${sel.description ? `. ${sel.description}` : ''}`
      : 'No playable nation in this scenario.';
    start.disabled = !sel;
  };

  const renderScenarios = (): void => {
    scenarioList.replaceChildren();
    for (const s of scenarios) {
      const b = h('button', `scenario-card${s.id === scenarioId ? ' selected' : ''}`, h('div', 'scenario-name', s.name), h('div', 'muted small', s.description), h('div', 'muted small', `${s.nations.length} nations · ${s.width}×${s.height} map`));
      b.type = 'button';
      b.addEventListener('click', () => {
        scenarioId = s.id;
        renderScenarios();
        renderNations();
      });
      scenarioList.append(b);
    }
  };

  start.addEventListener('click', () => {
    if (!nationId) return;
    const seed = Math.abs(Math.floor(Number(seedInput.value)));
    o.onNewGame({ scenarioId, nationId, seed: Number.isFinite(seed) ? seed : randomSeed(), difficulty });
  });

  renderScenarios();
  renderNations();

  const right = h(
    'section',
    'title-col title-new',
    h('h2', '', 'New game'),
    h('h3', 'step', '1 · Scenario'),
    scenarioList,
    h('h3', 'step', '2 · Nation'),
    nationHost,
    nationInfo,
    h('h3', 'step', '3 · Options'),
    h(
      'div',
      'options-row',
      h('label', 'field', h('span', 'field-label', 'Seed'), h('span', 'seed-row', seedInput, reroll)),
      h('label', 'field', h('span', 'field-label', 'Bot difficulty'), diffSel),
    ),
    h('div', 'start-row', start),
  );

  root.replaceChildren(
    h(
      'div',
      'title-screen',
      h('header', 'title-head', h('h1', '', 'Solo PBM Strategy'), h('p', 'muted', 'Write orders for your characters, end the turn, read the report.')),
      h('div', 'title-body', left, right),
    ),
  );
}

function allianceHeading(a: Alliance, n: number): string {
  return `${ALLIANCE_LABELS[a]} (${n})`;
}
