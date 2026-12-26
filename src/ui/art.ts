import type { Character, GameState, PopulationCenter, Terrain } from '../engine/types';
import { GLYPHS } from './pixelArt/retro/glyphs';
import { iconUrl, type IconName } from './icons';
import { hash } from './pixelArt/brush';
import { portrait } from './pixelArt/portrait';
import { device, illustration, colors } from './pixelArt/scenes';

const key = (name: string) =>
  name
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const women = new Set(
  (
    'beawynn alquawen morwen finduilasiii finduilas nimrodel erennis errenis yezmin ejenna elfhild lothiriel dis pelnimloth ' +
    'galadriel eowyn giordia itanaovan arwen adunaphel celebrian ioreth goldberry lomelinde feamire shamarakatub'
  ).split(' '),
);
export function femalePortrait(c: Character) {
  return c.gender ? c.gender === 'f' : women.has(key(c.name));
}

export function characterArt(c: Character, scenario: string) {
  const name = key(c.name);
  const origin = c.id.match(/^c(\d\d)\d\d$/)?.[1] ?? c.nationId.slice(1);
  const n = Number(origin);
  const elf = n === 9 || n === 10 || (n === 5 && scenario === '2950') || ['elladan', 'elrohir'].includes(name);
  const role = (['command', 'mage', 'agent', 'emissary'] as const).reduce((a, b) => (c.ranks[a] >= c.ranks[b] ? a : b));
  // n22 is Haradwaith in 1650 but the Rhûn Easterlings in 2950: those share the Easterlings' faces.
  const late = scenario.endsWith('2950');
  // Give some later Corsairs Haradrim features while keeping their own faction colours.
  const corsairHarad = late && n === 21 && hash(name) % 3 === 2;
  const people = elf ? 'elf' : late && n === 22 ? '25' : corsairHarad ? '22' : origin;
  return [name, people, femalePortrait(c) ? 'f' : 'm', role, colors[n]].join('|');
}

type Site = Pick<PopulationCenter, 'name' | 'size' | 'nationId'> &
  Partial<Pick<PopulationCenter, 'capital' | 'fortification' | 'docks'>>;
export function siteArt(pc: Site, scenario: string, terrain?: Terrain) {
  return [
    key(pc.name),
    scenario,
    pc.nationId,
    pc.size,
    pc.fortification ?? 'none',
    pc.capital ? 'capital' : '',
    pc.docks ?? 'none',
    terrain,
  ].join('|');
}
// Nation illustrations can show a landmark even when the administrative capital is elsewhere.
export function nationArt(pc: Site, scenario: string, terrain?: Terrain) {
  const name =
    pc.nationId === 'n05' && scenario === '1650'
      ? 'Tharbad'
      : pc.nationId === 'n04' && scenario === '2950'
        ? 'Annuminas'
        : pc.nationId === 'n02'
          ? 'Esgaroth'
          : pc.nationId === 'n10'
            ? 'Imladris'
            : pc.name;
  return siteArt({ ...pc, name }, scenario, terrain);
}
export function hostArt(scenario: GameState['scenarioId'], nation: string) {
  return [nation, scenario].join('|');
}

// Share one lossless drawing between thumbnails, the large viewer and CSS backgrounds.
const cache = new Map<string, string>();
export function artUrl(group: string, id: string) {
  const k = group + ':' + id;
  const existing = cache.get(k);
  if (existing) return existing;
  let url: string;
  if (group === 'ranks') {
    const rank = id === 'commander' ? 'command' : id === 'emmissary' ? 'emissary' : id;
    url = iconUrl((rank in GLYPHS ? rank : 'figure') as IconName);
  } else {
    const canvas = group === 'faces' ? portrait(id) : group === 'arms' ? device(id) : illustration(group, id);
    url = canvas.toDataURL();
  }
  if (cache.size >= 512) cache.delete(cache.keys().next().value!);
  cache.set(k, url);
  return url;
}
