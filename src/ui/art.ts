import type { Character, GameState, PcSize } from '../engine/types';
import index from './art-index.json';

const faces = new Set(index.faces);
const places = new Set(index.places);
const key = (name: string) => name.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');

export const artUrl = (group: string, id: string) => `${import.meta.env.BASE_URL}pixels/${group}/${id}.webp`;

const placeAliases: Record<string, string> = {
  minasanor: 'minastirith', minasithil: 'minasmorgul', mtgundabad: 'gundabad',
  mithlondwest: 'thegreyhavens', mithlondeast: 'thegreyhavens', angrenost: 'orthanc',
  azanulinbardum: 'azanulimbardum', buhrwidufiras: 'buhrwidu', carrock: 'thecarrock',
  jugrijesha: 'jugrijeisha', galadbrynd: 'galabrynd', aradhrynd: 'thranduilshalls',
};
const portraits: Record<string, string> = {
  aragornii: 'aragorn', denethorii: 'denethor', dainii: 'dain', thorinoakenshield: 'thorin',
  ciridan: 'cirdan', gildor: 'gildoringlorion', haruthramam: 'haruthrammam', grimawormtongue: 'grima',
  ovathaii: 'ovatha', ovathaiv: 'ovatha', kavmakowi: 'kavmakow', celedhrin: 'celedhring',
};
const styles = {
  woods: 'ingomer framwyrmslayer hama tharudan harrygoatleaf gamelin broccach bard',
  men: 'beregond hama thorondir halbarad ingomer castamir celdacil gamelin',
  dark: 'goblinminer goblinking azog morthrog gorbag mauhur lurtz golfimbul',
  elves: 'haldir faemir taladhan galdor erestor gildoringlorion kingoftaurromen celeborn',
  dwarves: 'fili dwalin kili thror nain bombur gloin bork',
  east: 'southronscout troshesnef broccach vardun haruthrammam avasofigath angamaite huz',
  women: 'ioreth tauriel giordia voteli gwyllion faemir arwen itanaovan',
};
const femaleNames = new Set('beawynn alquawen morwen finduilasiii finduilas nimrodel erennis errenis yezmin ejenna elfhild lothiriel dis pelnimloth'.split(' '));

export function femalePortrait(c: Character): boolean {
  if (c.gender) return c.gender === 'f';
  const name = key(c.name);
  return femaleNames.has(name) || ['galadriel','eowyn','giordia','itanaovan','arwen'].includes(name);
}

export function characterArt(c: Character): string {
  const name = key(c.name);
  const match = portraits[name] ?? name;
  if (faces.has(match)) return match;
  const n = Number(c.id.match(/^c(\d\d)/)?.[1] ?? c.nationId.slice(1));
  const style = femalePortrait(c) ? 'women'
    : n === 8 ? 'dwarves' : n === 9 || n === 10 ? 'elves'
    : n >= 11 && n <= 20 ? 'dark' : [21, 22, 25].includes(n) ? 'east'
    : [1, 2, 3, 23, 24].includes(n) ? 'woods' : 'men';
  const pool = styles[style].split(' ');
  // Use the original character slot so changing allegiance does not change the portrait.
  const slot = Number(c.id.slice(3)) || name.length;
  return pool[(slot - 1 + n * 3) % pool.length]!;
}

type Site = { name: string; size: PcSize; nationId: string | null };
const alternatives: Record<PcSize, string[]> = {
  camp: ['rhosgobel', 'fangornscamp', 'theangle'],
  village: ['bywater', 'buckland', 'eastfold'],
  town: ['bree', 'dale', 'westfold'],
  major_town: ['tharbad', 'linhir', 'pelargir'],
  city: ['fornosterain', 'annuminas', 'osgiliath'],
};

export function siteArt(pc: Site): string {
  const name = key(pc.name);
  const id = placeAliases[name] ?? name;
  if (places.has(id)) return id;
  const n = Number(pc.nationId?.slice(1));
  const pool = n >= 11 && n <= 20 ? ['lagorod', 'lagscara', 'laglithlad', 'morannon']
    : n === 8 ? ['norrdum', 'belegost'] : alternatives[pc.size];
  const hash = Array.from(name).reduce((v, ch) => 31 * v + ch.charCodeAt(0) >>> 0, 0);
  return pool[hash % pool.length]!;
}

const hosts = ('woodmen dorwinioninfantry ridersofrohan dunadanrangers menatarms towerguards knightsofdolamroth ' +
  'dwarvenaxemen elvenarchers thegoldenhost angmarin forestorcs mordorwolfriders southronassassins durthangsorcerers ' +
  'cavetrolls haradriminfantry morgulorcs nurncavalry morannongarrison corsairsofumbar haradriminfantry dunlendingwarriors hillmen khandeasterlings').split(' ');
export function hostArt(scenario: GameState['scenarioId'], nation: string): string {
  const n = Number(nation.slice(1));
  if (scenario.endsWith('2950')) {
    if (n === 5) return 'woodelfwarriors';
    if (n === 22) return 'rhuneasterlings';
    if (n === 24) return 'urukhai';
  }
  return hosts[n - 1] ?? 'menatarms';
}
