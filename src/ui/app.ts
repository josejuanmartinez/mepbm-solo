/**
 * App shell: starts a game and shows the map full-screen with a side panel.
 * F8 will add the new-game screen, order editor, reports, save/load.
 */
import { newGame } from '../engine/data';
import { capitalOf, nationName } from '../engine/state';
import type { GameState, NationId, ScenarioId } from '../engine/types';
import { MapView } from './map';
import { h, swatch } from './panels/dom';
import { renderHexInfo } from './panels/hexInfo';
import { renderLayersPanel } from './panels/layersPanel';
import { renderLegend } from './panels/legend';

export interface AppOptions {
  scenarioId?: ScenarioId;
  nationId?: NationId;
  seed?: number;
}

export const DEFAULT_APP_OPTIONS: Required<AppOptions> = { scenarioId: 'scenario-a', nationId: 'n01', seed: 20261217 };

export interface App {
  state: GameState;
  map: MapView;
}

export function startApp(root: HTMLElement, opts: AppOptions = {}): App {
  const o = { ...DEFAULT_APP_OPTIONS, ...opts };
  const state = newGame(o.scenarioId, o.nationId, o.seed);
  const player = state.nations[state.playerNationId];

  const mapHost = h('div', 'map-host');
  const hexInfo = h('div', 'hex-info');
  const layers = h('div', 'layers');
  const legend = h('div', 'legend');

  const header = h(
    'header',
    'topbar',
    h('div', 'brand', 'Solo PBM Strategy'),
    h('div', 'topbar-item', state.scenario.name),
    h('div', 'topbar-item nation', swatch(player?.color ?? '#999'), nationName(state, state.playerNationId)),
    h('div', 'topbar-item', `Turn ${state.turn}`),
    h('div', 'topbar-spacer'),
    h('div', 'topbar-hint', 'Drag / WASD to pan · wheel / +− to zoom · C capital · F fit'),
  );

  const details = (title: string, body: HTMLElement, open: boolean): HTMLDetailsElement => {
    const d = h('details', 'panel-sec', h('summary', '', title), body);
    d.open = open;
    return d;
  };
  const side = h(
    'aside',
    'sidepanel',
    h('section', 'panel-sec panel-main', h('h2', '', 'Hex information'), hexInfo),
    details('Map layers', layers, true),
    details('Legend', legend, false),
  );

  root.replaceChildren(h('div', 'app-shell', header, h('main', 'app-main', mapHost, side)));

  const map = new MapView(mapHost);
  map.setState(state);
  renderLayersPanel(layers, map);
  renderLegend(legend);

  const showHex = (hex: string | null): void =>
    renderHexInfo(hexInfo, { state, viewer: state.playerNationId, visible: map.getVisible(), hex });
  map.onHexClick((hex) => showHex(hex));
  const cap = capitalOf(state, state.playerNationId);
  map.select(cap?.hex ?? null);
  showHex(cap?.hex ?? null);
  return { state, map };
}
