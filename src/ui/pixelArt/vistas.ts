import type { Fortification, PcSize, Terrain } from '../../engine/types';
import { settlement } from './retro/settlements';

type View = ReturnType<typeof settlement>;
const views = new Map<string, View>();

/** The animated scene for a settlement. Panels, cards and stills of one place share a single painting. */
export function vista(name: string, scenario: string, nation: string | null, color: string, size: PcSize, fort: Fortification, terrain: Terrain = 'plains', docks?: string | null): View {
  const key = name.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
  const harbor = !!docks && docks !== 'none';
  const id = [key, scenario, nation, color, size, fort, terrain, harbor].join('|');
  let view = views.get(id);
  if (!view) {
    view = settlement({ key, scenario, nation: Number(nation?.slice(1)) || 0, size, fort, terrain, harbor, color });
    if (views.size >= 48) views.delete(views.keys().next().value!);
    views.set(id, view);
  }
  return view;
}
