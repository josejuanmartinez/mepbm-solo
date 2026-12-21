import { glyph, GLYPHS } from './pixelArt/retro/glyphs';
/**
 * Interface icons. The art is the shaded 24x24 set in pixelArt/retro/glyphs.ts; `icon()` wraps one
 * for the DOM and `iconCanvas()` serves canvases. ICONS holds the few 12x12 grids stamped into map sprites and nation arms.
 */

export const PALETTE: Record<string, string> = {
  k: '#26170c', // outline / ink
  y: '#f4c542', // gold
  Y: '#a8711a', // dark gold
  w: '#fff5cf', // highlight
  g: '#6ea13f', // green
  G: '#3f6a23',
  b: '#9a6334', // brown
  B: '#5e3a1b',
  t: '#e0bd88', // tan / parchment
  T: '#a77d47',
  s: '#a9adb3', // steel
  S: '#62676e',
  W: '#eef1f3', // white
  r: '#c2372d', // red
  R: '#7c1f19',
  u: '#4f86c6', // blue
  U: '#2b4f80',
  p: '#9a6ad6', // purple
  P: '#5e3a99',
  c: '#86e1e6', // crystal
  C: '#3a9aa6',
  h: '#f0c9a0', // skin
  o: '#e57b2c', // fire
};

export const ICONS = {
  crown: [
    '............',
    '............',
    '.k...kk...k.',
    'kyk.kyyk.kyk',
    'kyykyyyykyyk',
    'kyyyyyyyyyyk',
    'kyrykyykyuyk',
    'kyyyyyyyyyyk',
    'kYYYYYYYYYYk',
    'kkkkkkkkkkkk',
    '............',
    '............',
  ],
  swords: [
    'k..........k',
    'kWk......kWk',
    '.kWk....kWk.',
    '..kWk..kWk..',
    '...kWkkWk...',
    '....kWWk....',
    '....kWWk....',
    '...kWkkWk...',
    '.kykk..kkyk.',
    '..ky....yk..',
    '.kBk....kBk.',
    'kk........kk',
  ],
  palantir: [
    '....kkkk....',
    '..kkcccckk..',
    '.kcWWccuUUk.',
    '.kWWccuUPUk.',
    'kcWccWuuUPUk',
    'kccWWWWcuPUk',
    'kcuucWcuuPUk',
    '.kUuuccuUUk.',
    '.kYkUUUUkYk.',
    '..kyYYYYyk..',
    '...kYyyYk...',
    '..kyyyyyyk..',
  ],
  burningEye: [
    '.....o...r..',
    '..r.roy.ro..',
    '.ro.oyy.oy.r',
    '.oyoywwoyo.r',
    'royykkkkoyro',
    'oykkoyyokkyo',
    'koywykkwyyok',
    'kywwykkywwyk',
    '.koywkkwyok.',
    '..koywwyok..',
    '...kkookk...',
    '.....kk.....',
  ],
  anchor: [
    '.....kk.....',
    '....kssk....',
    '....kssk....',
    '.....kk.....',
    '..kkkSSkkk..',
    '..kssSSssk..',
    '..kkkSSkkk..',
    '.....SS.....',
    '.kk..SS..kk.',
    '.kSk.SS.kSk.',
    '..kSSSSSSk..',
    '...kkkkkk...',
  ],
  shield: [
    'kkkkkkkkkkkk',
    'kuuuuuyyyyyk',
    'kuuuuuyyyyyk',
    'kuuuuuyyyyyk',
    'kuuuuuyyyyyk',
    'kyyyyyuuuuuk',
    'kyyyyyuuuuuk',
    '.kyyyyuuuuk.',
    '.kyyyyuuuuk.',
    '..kyyyuuuk..',
    '...kkyuukk..',
    '.....kk.....',
  ],
  tower: [
    '..k.k.k.k...',
    '..kkkkkkk...',
    '..kSsssSk...',
    '...kssSk....',
    '...ksksk....',
    '...ksSSk....',
    '...kssSk....',
    '...kskSk....',
    '...ksSSk....',
    '..kSssSSk...',
    '.kSsskkSSk..',
    '.kkkkkkkkk..',
  ],
  tForest: [
    '.....k......',
    '....kgk.....',
    '...kgggk.k..',
    '..kgggGkkgk.',
    '...kggk.kggk',
    '..kgggGkgggG',
    '.kgggggGkggk',
    '.kkkkbkkkggG',
    '.....b.kkbkk',
    '.....b...b..',
    '....kkk.kkk.',
    '............',
  ],
  tMountains: [
    '............',
    '.....k......',
    '....kWk.....',
    '...kWWsk....',
    '...ksssk.k..',
    '..kssSSskWk.',
    '..ksSSSkssk.',
    '.ksSSSSksSsk',
    '.kSSSSkSSSSk',
    'kSSSSSSSSSSk',
    'kkkkkkkkkkkk',
    '............',
  ],
} satisfies Record<string, readonly string[]>;

export const ALLIANCE_ICON = { free: 'palantir', dark: 'burningEye', neutral: 'swords' } as const;

export type IconName = keyof typeof GLYPHS;

export const ICON_SIZE = 12;

const drawn = new Map<IconName, { canvas: HTMLCanvasElement; url: string }>();
function render(name: IconName) {
  let art = drawn.get(name);
  if (!art) {
    const canvas = glyph(name).canvas();
    art = { canvas, url: canvas.toDataURL() };
    drawn.set(name, art);
  }
  return art;
}
export const iconCanvas = (name: IconName): HTMLCanvasElement => render(name).canvas;
export const iconUrl = (name: IconName): string => render(name).url;

/** `<span class="px-icon">` holding the icon. */
export function icon(name: IconName, cls = '', title?: string): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = `px-icon${cls ? ` ${cls}` : ''}`;
  if (name === 'stealth') s.style.opacity = '0.72';
  const img = document.createElement('img');
  img.alt = '';
  img.draggable = false;
  img.src = iconUrl(name);
  s.append(img);
  if (title) {
    s.title = title;
    s.setAttribute('role', 'img');
    s.setAttribute('aria-label', title);
  }
  return s;
}

/** Icons for game concepts. */
export const RESOURCE_ICONS = { food: 'food', timber: 'timber', ore: 'ore', mounts: 'mounts', leather: 'leather', rare: 'rare' } as const satisfies Record<string, IconName>;
export const PC_SIZE_ICONS = { camp: 'camp', village: 'village', town: 'town', major_town: 'major_town', city: 'city' } as const satisfies Record<string, IconName>;
export const TERRAIN_ICONS = {
  sea: 'tSea', coastalWaters: 'tCoastal', coast: 'tCoast', plains: 'tPlains', forest: 'tForest', hills: 'tHills',
  mountains: 'tMountains', swamp: 'tSwamp', desert: 'tDesert', wasteland: 'tWaste',
} as const satisfies Record<string, IconName>;
export const FORT_ICONS = { none: undefined, tower: 'tower', fort: 'fort', castle: 'castle', keep: 'keep', citadel: 'citadel' } as const;
export const RANK_ICONS = { command: 'command', agent: 'agent', emissary: 'emissary', mage: 'mage' } as const satisfies Record<string, IconName>;
export const PHASE_ICONS = {
  admin: 'quill',
  emissary: 'emissary',
  agent: 'agent',
  mage: 'mage',
  recruitment: 'helmet',
  movement: 'boot',
  combat: 'swords',
  postCombat: 'flag',
  economy: 'gold',
  ranks: 'crown',
} as const satisfies Record<string, IconName>;
export const TROOP_ICONS = { heavyCav: 'heavyCav', lightCav: 'lightCav', heavyInf: 'heavyInf', lightInf: 'lightInf', archers: 'archers', levies: 'levies' } as const satisfies Record<string, IconName>;
/** Glyphs for recurring game concepts (use with icon()). */
export const CONCEPT_ICONS = {
  stealth: 'stealth', challenge: 'challenge', health: 'heart', xp: 'xp', encounter: 'encounter', movement: 'boot',
  army: 'army', character: 'figure', command: 'command', agent: 'agent', emissary: 'emissary', mage: 'mage',
  free: 'palantir', dark: 'burningEye', neutral: 'swords', gold: 'gold', victory: 'crown',
} as const satisfies Record<string, IconName>;
/** Glyph per nation ability kind (engine NationAbility['kind']). */
export const ABILITY_ICONS = {
  newStealth: 'stealth', newChallenge: 'challenge', scoutDouble: 'eye', scoutBonus: 'eye', scoutMinRank: 'eye',
  agentStrikeBonus: 'agent', nameRank: 'figure', marketTrade: 'gold', recruitTraining: 'helmet', shipTimber: 'timber',
  fortTimber: 'tower', forceMarchNoLoss: 'boot', forceMarchHardy: 'boot', foodlessHardy: 'food', freeArmies: 'army',
  armyMorale: 'flag', uncoverSecrets: 'scroll', stormProof: 'shield', lostSpell: 'mage',
} as const satisfies Record<string, IconName>;
export const SECTION_ICONS = { economy: 'gold', orders: 'quill', movement: 'boot', combat: 'swords', intel: 'eye', events: 'flag' } as const satisfies Record<string, IconName>;

/** Ability line: glyph (rank glyph for nameRank) + text. */
export function abilityIcon(a: { kind: keyof typeof ABILITY_ICONS; rank?: string | number }): IconName {
  if (a.kind === 'nameRank' && typeof a.rank === 'string' && a.rank in RANK_ICONS) return RANK_ICONS[a.rank as keyof typeof RANK_ICONS];
  return ABILITY_ICONS[a.kind];
}
