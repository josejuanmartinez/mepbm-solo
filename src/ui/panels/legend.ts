/** Static map legend: terrain colours, PC symbols, units, edges. */
import { TERRAINS } from '../../engine/types';
import { TERRAIN_COLORS, TERRAIN_LABELS } from '../map';
import { h, swatch } from './dom';

function sym(cls: string): HTMLSpanElement {
  return h('span', `lg-sym ${cls}`);
}

export function renderLegend(container: HTMLElement): void {
  container.replaceChildren();
  const terr = h('div', 'legend-grid');
  for (const t of TERRAINS) terr.append(h('div', 'lg-item', swatch(TERRAIN_COLORS[t]), TERRAIN_LABELS[t]));
  const sym2 = h(
    'div',
    'legend-grid',
    h('div', 'lg-item', sym('lg-river'), 'River'),
    h('div', 'lg-item', sym('lg-road'), 'Road'),
    h('div', 'lg-item', sym('lg-bridge'), 'Bridge'),
    h('div', 'lg-item', sym('lg-ford'), 'Ford'),
    h('div', 'lg-item', sym('lg-camp'), 'Camp'),
    h('div', 'lg-item', sym('lg-pc'), 'Village / town'),
    h('div', 'lg-item', sym('lg-city'), 'Major town / city'),
    h('div', 'lg-item', sym('lg-fort'), 'Fortified'),
    h('div', 'lg-item', sym('lg-capital'), 'Capital'),
    h('div', 'lg-item', sym('lg-army'), 'Army'),
    h('div', 'lg-item', sym('lg-char'), 'Character'),
    h('div', 'lg-item', sym('lg-fog'), 'Not observed'),
  );
  container.append(terr, sym2);
}
