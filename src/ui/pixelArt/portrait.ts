import { hash } from './brush';
import { sitter, type Person } from './retro/people';
import { cameo } from './retro/cameo';
import type { Backdrop } from './retro/portraitLight';
import { shade as tint } from '../map/sprites';

export const wraiths = 'murazor khamul dendradwar jiindur akhorahil hoarmurath adunaphel rentheunclean uvatha'.split(
  ' ',
);
const metals = ['#8095ba', '#e39b42', '#a87455', '#b092ce', '#78ad98', '#87d9f4', '#ea718d', '#f94d29', '#aa8c66'];
// Appearance direction for scenario characters without explicit ancestry fields.
const orcs = new Set(
  (
    'gothmog gorbag shagrat grashukh krusnak gurthlug rashkuk lugronk snaga golfimbul azog bolg ' +
    'ashdurbukzalg ashburgnul ashdurgnul gashbuz kruxtogg skargnakh nazog shogmog uklurg uthlug ulzog grishnak bugrug durbuhuk lugdush mauhir ugluk'
  ).split(' '),
);
const complexions: Record<string, string> = {
  bain: '#e1a071',
  beorn: '#b86e45',
  grimbeorn: '#b77450',
  bardi: '#cf8054',
  errenis: '#e99166',
  eowyn: '#f4c597',
  galadriel: '#f6ceac',
  gimli: '#da8958',
  aragornii: '#c28460',
  legolas: '#efbb8d',
  haruthramam: '#5f3726',
  yezmin: '#7c4831',
  shamarakatub: '#452a22',
  itanaovan: '#d6a06c',
};
export function portrait(id: string) {
  const [name = '', origin = '', gender, role, coat = '#493265', mouth] = id.split('|');

  const signature = hash(name);
  const pick = (n: number, salt: number) => (Math.imul(signature + salt * 7919, 2654435761) >>> 9) % n;
  const index = wraiths.indexOf(name);
  const n = Number(origin);
  const cloth =
    index >= 0
      ? tint(metals[index]!, -0.57)
      : name === 'sarumanthewhite'
        ? '#d7cfc9'
        : name === 'errenis'
          ? '#42265c'
          : coat;
  const elf = origin === 'elf' || /elladan|elrohir|galadriel|legolas|elrond/.test(name);
  const dwarf = n === 8,
    woman = gender === 'f',
    mage = role === 'mage' || name === 'errenis';
  const orc = orcs.has(name);
  const woodlord = name === 'beorn' || name === 'grimbeorn';
  const king = name === 'bain' || name === 'bardi' || name === 'girionii';
  const fair = /galadriel|legolas|glorfindel|thranduil|eowyn|eomer/.test(name);
  const old = /saruman|theoden|cirdan|dainii|gandalf|denethor/.test(name);
  const hood = index < 0 && (role === 'agent' || (n === 4 && !elf));
  // Haradrim run from brown to black; the Easterlings of the steppe are golden-skinned.
  // The original nation travels with the character when they change allegiance.
  const darkHuman = n >= 11 && n <= 20 && index < 0 && !orc && !elf;
  const east = (n === 25 && !elf) || (darkHuman && pick(2, 8) === 1);
  const harad = (n === 22 && !elf) || (darkHuman && !east);
  const hair = harad || east
    ? (['#1b1518', '#241a1b', '#17151c'] as const)[pick(3, 1)]!
    : woodlord
    ? '#261c1e'
    : king
      ? '#59301f'
      : old
        ? '#c5c2b9'
        : fair
          ? '#ffcd72'
          : name === 'errenis'
            ? '#251c18'
            : /arwen|elrond|thorin/.test(name)
              ? '#282321'
              : ['#712f20', '#311b24', '#ae5022', '#382224', '#77452e', '#211c19', '#785238'][pick(7, 1)]!;
  const skin =
    (darkHuman ? undefined : complexions[name]) ??
    (orc
      ? ['#8a9a4e', '#6f8a4c', '#a09a58', '#7c7a52'][pick(4, 3)]!
      : harad ? ['#7a4a33', '#5c3728', '#452a22', '#8a5539', '#38231e', '#694030'][pick(6, 3)]!
      : east ? ['#e6b884', '#d6a06c', '#c98f5c', '#e0ab76', '#bd8354'][pick(5, 3)]!
      : ['#eda472', '#d6895e', '#f2af79', '#cf7855', '#ae6145', '#965342'][
          pick(elf ? 2 : 4, 2)
        ]!);
  const spellcaster = name === 'errenis' || (mage && index < 0 && n >= 11 && n <= 20);
  const setting: Backdrop = index >= 0 ? (index === 0 || index === 5 ? 'frost' : 'ember')
    : spellcaster ? 'sorcery' : /galadriel|celeborn|haldir/.test(name) || (elf && signature % 3 === 0) ? 'golden'
    : elf || n === 1 || hood ? 'forest' : dwarf ? (signature % 2 ? 'halls' : 'peaks')
    : n === 7 || n === 21 || n === 2 ? 'sea' : n === 22 ? 'desert' : n === 25 || n === 3 ? 'steppe'
    : n === 11 || n === 16 ? 'frost' : n >= 11 && n <= 20 ? 'ember' : (['steppe', 'peaks', 'sea', 'halls'] as const)[signature % 4]!;
  const person: Person = {
    name, kind: index >= 0 ? 'wraith' : orc ? 'orc' : dwarf ? 'dwarf' : elf ? 'elf' : 'man', woman: woman && index < 0, role: mage ? 'mage' : role ?? '', nation: n || 0,
    cloth, skin, hair, old, king, beast: woodlord, setting, ...(index >= 0 ? { metal: metals[index]!, rank: index } : {}),
  };
  const pose = Number(mouth) || 0;
  return person.kind === 'wraith' ? sitter(person, pose) : cameo(signature, person, pose, east ? 'east' : harad ? 'harad' : 'default');
}
