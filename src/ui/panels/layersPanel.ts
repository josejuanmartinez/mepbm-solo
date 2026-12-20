/** Layer toggle checkboxes bound to a MapView. */
import type { LayerFlags, MapView } from '../map';
import { h } from './dom';

const ITEMS: { key: keyof LayerFlags; label: string }[] = [
  { key: 'grid', label: 'Grid' },
  { key: 'regions', label: 'Region names (zoomed out)' },
  { key: 'labels', label: 'Hex labels' },
  { key: 'rivers', label: 'Rivers' },
  { key: 'roads', label: 'Roads' },
  { key: 'pcs', label: 'Population centres' },
  { key: 'units', label: 'Armies & characters' },
  { key: 'fog', label: 'Fog of war' },
  { key: 'allyPlans', label: 'Allied plans (routes, letters)' },
];

export function renderLayersPanel(container: HTMLElement, map: MapView): void {
  container.replaceChildren();
  const layers = map.getLayers();
  const grid = h('div', 'layer-grid');
  for (const it of ITEMS) {
    const cb = h('input');
    cb.type = 'checkbox';
    cb.checked = layers[it.key];
    cb.addEventListener('change', () => map.setLayers({ [it.key]: cb.checked }));
    grid.append(h('label', 'layer-toggle', cb, it.label));
  }
  container.append(grid);
}
