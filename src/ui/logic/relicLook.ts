/**
 * How an artifact looks: a basic model (sword, ring, cloak...) plus metal, gem, proportions and an effect.
 * Named treasures are described in LORE, others by the words in their name; whatever is left open is
 * drawn from a hash of the name, so every artifact differs yet always looks the same. Pure.
 */
import type { Alliance, Effect } from '../../engine/types';

export const MODELS = ['sword', 'broken', 'dagger', 'scimitar', 'axe', 'hammer', 'mace', 'flail', 'spear', 'trident', 'bow', 'sickle', 'horn',
  'staff', 'sceptre', 'ring', 'amulet', 'collar', 'crown', 'helm', 'cloak', 'robe', 'belt', 'shield', 'plate', 'bracers', 'gauntlets', 'boots',
  'orb', 'book', 'tablets', 'mirror'] as const;
export type Model = typeof MODELS[number];
export const AURAS = ['fire', 'frost', 'storm', 'shadow', 'star', 'sun', 'moon', 'water', 'wind', 'leaf', 'blood', 'venom', 'earth', 'arcane', 'spirit', 'prism'] as const;
export type Aura = typeof AURAS[number];
/** Extra parts a model can wear. */
const TRAITS = ['long', 'short', 'wide', 'slim', 'double', 'dragon', 'skull', 'horns', 'wings', 'serpent', 'plain', 'bone', 'runes'] as const;
export type Trait = typeof TRAITS[number];

const METALS: Record<string, string> = {
  steel: '#a9bccd', silver: '#cfdcea', mithril: '#b8e6f2', gold: '#ecb23a', bronze: '#c6803a', copper: '#cf6a42', iron: '#77808f', black: '#4a4560',
  red: '#c8443a', blue: '#4a78d0', green: '#4f9a4a', white: '#eee8d8', wood: '#9a6231', mallorn: '#d8c06a', ivory: '#e6d6ae', grey: '#8c94a4', purple: '#8450b4',
};
const GEMS: Record<string, string> = {
  ruby: '#e8343c', sapphire: '#3f7cf0', emerald: '#38c070', adamant: '#e4f8ff', amber: '#ffa030', amethyst: '#b060f0', onyx: '#5a4a78', pearl: '#f6e8dc', topaz: '#ffd84a', opal: '#7ce8d8',
};
export const AURA_COLORS: Record<Aura, string> = {
  fire: '#ff7a28', frost: '#7cd8ff', storm: '#8fa8ff', shadow: '#8a4cc8', star: '#cfe4ff', sun: '#ffd04a', moon: '#a8c0f0', water: '#3fb0d8', wind: '#a8ecd8',
  leaf: '#86d050', blood: '#e03038', venom: '#a4e030', earth: '#d09850', arcane: '#c078ff', spirit: '#70f0c0', prism: '#ff90d8',
};
const AURA_GEM: Record<Aura, string> = {
  fire: 'ruby', frost: 'adamant', storm: 'sapphire', shadow: 'onyx', star: 'adamant', sun: 'topaz', moon: 'pearl', water: 'opal', wind: 'opal',
  leaf: 'emerald', blood: 'ruby', venom: 'emerald', earth: 'amber', arcane: 'amethyst', spirit: 'opal', prism: 'amethyst',
};

export interface RelicLook {
  model: Model;
  metal: string;
  trim: string;
  gem: string;
  /** Leather, haft or lining. */
  grip: string;
  aura: Aura;
  traits: Trait[];
  /** 0..1 proportions. */
  length: number;
  width: number;
  /** Small choices of a model (guard, pommel, head...). */
  a: number;
  b: number;
  seed: number;
}

/** Treasures whose name does not say what they are: model, then any metal, gem, aura or trait. */
const LORE: Record<string, string> = {
  // Rings and jewels
  'the one ring': 'ring gold ruby fire plain runes', vilya: 'ring gold sapphire wind', nenya: 'ring mithril adamant water', narya: 'ring gold ruby fire',
  'ring of barahir': 'ring silver emerald serpent leaf', 'dwarven ring of power': 'ring gold topaz earth wide runes', nazgauga: 'ring black onyx shadow skull', lorglin: 'amulet gold topaz sun',
  elenya: 'amulet silver adamant star', tinculin: 'amulet mithril sapphire star', gaergil: 'amulet silver opal water', miramarth: 'amulet black ruby blood', maranya: 'amulet copper ruby fire',
  'e mere vardo': 'amulet silver adamant star wings', ossanna: 'amulet copper amber leaf', herufea: 'crown silver sapphire spirit', 'blue ring': 'ring blue sapphire spirit', 'bone ring': 'ring ivory onyx bone',
  'voice of the dark tower': 'horn black ruby fire', pectoral: 'collar gold sapphire sun wide', 'talisman of absorption': 'amulet iron onyx shadow', 'foam-light': 'sceptre silver opal water',
  corantir: 'orb gold topaz sun', suimbalmynas: 'orb silver amethyst arcane', 'orb of dark seeing': 'orb black ruby shadow', 'orb of seeing': 'orb gold opal arcane',
  // Worn
  collohwesta: 'cloak grey opal wind', daecollo: 'cloak black onyx shadow', 'wood-shadow': 'cloak green emerald leaf', 'mantle of doriath': 'cloak green pearl moon', 'cloak of the heavens': 'cloak blue adamant star',
  'cloak of the abyss': 'cloak black amethyst shadow', 'cloak of valacirca': 'cloak blue adamant star wide', 'cloak of duvorn': 'cloak purple onyx shadow', 'robes of aman': 'robe white topaz sun', 'red robes': 'robe red ruby fire',
  'thologaer ciryatano': 'helm silver sapphire water wings', gaerennon: 'helm blue opal water', 'cu-saggha-brath': 'shield bronze amber earth', angbor: 'gauntlets iron amber earth', ulukai: 'helm black ruby fire horns',
  gulthalion: 'shield steel sapphire star', 'ovir crown': 'crown gold amethyst arcane', "durin's armor/shield": 'plate mithril sapphire star', 'dragon helm/armor': 'plate red ruby fire dragon', 'dragon helm of dor-lomin': 'helm gold ruby fire dragon',
  'helm of the mumak-king': 'helm bronze amber earth horns', 'helm of isildur': 'helm silver adamant star wings', 'helm of sen jey': 'helm copper topaz sun', 'helm of the dark': 'helm black ruby fire horns', 'listening helm': 'helm bronze opal wind wings',
  'skull helm': 'helm ivory ruby shadow skull', 'helm of shadow': 'helm iron onyx shadow', 'morgul plate': 'plate black emerald venom', 'boots of iron': 'boots iron amber earth', 'rat gauntlets': 'gauntlets grey ruby venom',
  // Swords and knives
  glamdring: 'sword silver sapphire star long', orcrist: 'sword silver emerald frost dragon', sting: 'dagger silver sapphire frost', ringil: 'sword mithril adamant frost slim', 'shards of narsil': 'broken silver ruby sun',
  aranruth: 'sword gold sapphire sun wide', gurthang: 'sword black opal shadow long', anguirel: 'sword black adamant star', anarmacil: 'sword gold topaz sun', 'ar-sil': 'sword silver pearl moon', 'sil-maegil': 'sword mithril pearl moon slim',
  herugrim: 'sword gold emerald wind horns', guthwine: 'sword steel ruby sun horns', navorn: 'axe black onyx shadow', morlhach: 'sword black amethyst shadow fire', caranlhach: 'sword red ruby fire long', elhach: 'sword silver adamant star fire', runya: 'sword copper ruby fire slim',
  ancaruin: 'sword red amber fire double', 'fuinrauko': 'sword black ruby shadow horns long', morgurth: 'sword black onyx shadow wide', cuiviegurth: 'sword iron emerald venom skull', 'burning blade': 'sword black ruby fire', 'burning bane': 'sword copper ruby fire wide',
  dawnsword: 'sword gold ruby sun', macilromen: 'sword gold amber sun slim', macrilomen: 'sword gold amber sun slim', macirille: 'sword mithril opal wind', vasamacil: 'sword red onyx fire', romoquenaro: 'horn gold ruby sun', tintelpe: 'sword silver topaz storm slim',
  calninque: 'sword white adamant sun', silmaruth: 'sword gold adamant prism', erivagil: 'sword steel pearl star', glosovagil: 'sword white adamant frost', glosvagil: 'sword white adamant frost', helkaluine: 'sword blue adamant frost',
  'e voronwe': 'sword blue pearl water', 'hue changer': 'sword silver opal prism', 'sword of soul reducing': 'sword black amethyst spirit', 'mighty blade': 'sword steel amber earth wide long', 'sword of cleaving': 'sword steel topaz wind wide',
  'forest-blade': 'sword green emerald leaf', "steward's blade": 'sword steel pearl moon horns', "daeron's rapier": 'sword silver opal moon slim long', gurthdur: 'sword iron onyx shadow', gordur: 'mace steel sapphire star', 'orc slayer': 'sword steel ruby blood', elenruth: 'sword silver adamant storm',
  orcruin: 'sword gold ruby fire long', darlachiel: 'sword gold topaz fire slim', "thunder's edge": 'sword blue sapphire storm wide', "fire's edge": 'scimitar copper amber fire', 'foam-cleaver': 'sword blue opal water wide', foamcleaver: 'sword blue opal water wide',
  turantir: 'sword gold sapphire arcane', aercrist: 'sword white topaz sun', durcrist: 'sword black sapphire moon', cirmegil: 'sword steel opal water', erchmar: 'sword bronze amber leaf', gildagor: 'sword silver sapphire star', sulhelka: 'spear blue adamant frost',
  'war-dancer': 'scimitar silver ruby wind slim', bloodrunner: 'scimitar red ruby blood', thrakurghash: 'scimitar iron ruby blood wide', elfbane: 'scimitar black emerald venom', 'stinging tongue': 'dagger iron emerald venom serpent',
  'dagger of green wisdom': 'dagger green emerald leaf', durcarak: 'dagger black amethyst shadow long', ungolrist: 'dagger silver adamant star', fonhrad: 'dagger bronze amber wind', 'night-piercer': 'spear black sapphire star slim',
  // Hafted
  "durin's axe": 'axe mithril sapphire star double', 'axe of braogha': 'axe bronze ruby blood wide', 'moon-axe': 'axe silver pearl moon double', 'air-cleaver': 'axe silver opal wind', 'air cleaver': 'axe silver opal wind', elfhewer: 'axe black ruby blood', kirrauko: 'axe steel ruby sun double',
  gersebroc: 'axe steel amber earth', orcring: 'axe gold ruby blood double', 'troll-cleaver': 'axe steel topaz sun wide', 'troll slayer': 'axe iron amber earth', usriev: 'axe bronze emerald earth double', calris: 'axe gold amethyst fire', maikarama: 'axe copper ruby fire slim', 'craig-olf-ti': 'axe green opal water',
  rauzgnagli: 'hammer black ruby fire', ongrum: 'hammer iron onyx shadow', raukambar: 'hammer gold ruby sun', 'yellow hammer': 'hammer gold topaz sun', 'snow hammer': 'hammer white adamant frost', 'hammer of the deeps': 'hammer iron sapphire water', 'hammer of returning': 'hammer steel opal wind wings', 'hammer of balli': 'hammer bronze ruby earth runes',
  ghostbane: 'mace silver pearl spirit', aratocam: 'mace gold sapphire sun', "believer's bane": 'mace bronze amethyst shadow', 'hatred curse': 'mace black ruby blood horns', 'fire mace': 'mace copper ruby fire', 'stone mace of setmaenen': 'mace grey topaz earth', 'mace of the huntsman': 'mace green amber leaf',
  'skull flail': 'flail ivory ruby spirit skull', 'flail of horseslaying': 'flail iron ruby blood', 'horse-tamer': 'flail bronze amber wind',
  neldelhach: 'trident gold ruby fire', angian: 'spear iron amber earth', aeglin: 'spear silver topaz sun', aedring: 'spear blue sapphire water', dagnirdraug: 'spear steel ruby blood', taurin: 'spear green emerald leaf', 'blood spike': 'spear red ruby blood', 'horse-slayer': 'spear iron onyx shadow', nallagurth: 'spear black amethyst spirit skull',
  'water-skimmer': 'trident silver opal water', 'brodic spear': 'spear bronze opal earth', 'spear of bladorthin': 'spear gold topaz fire', 'spear of following': 'spear silver sapphire arcane',
  aracu: 'bow gold sapphire sun', belthronding: 'bow black emerald leaf long', cubeleg: 'bow wood ruby earth wide', cubragol: 'bow red ruby fire', culok: 'bow silver emerald serpent venom', curaran: 'bow copper ruby blood', 'cloud bow': 'bow white opal wind', 'stormless bow': 'bow blue sapphire storm', 'bow of thunder and bone': 'bow ivory topaz storm bone',
  mothras: 'horn bronze amber earth', 'horn of fear': 'horn ivory onyx shadow',
  // Staves and lore
  'staff of storms': 'staff grey sapphire storm', 'staff of the serpent': 'staff green emerald venom serpent', 'staff of earthmastery': 'staff wood amber earth', 'staff of bronze': 'staff bronze topaz fire', 'mallorn staff': 'staff mallorn emerald leaf', 'staff of the wanderer': 'staff grey adamant star',
  'the black book': 'book black ruby shadow', 'tablets of dark knowledge': 'tablets black amethyst shadow', 'mirror of galadriel': 'mirror silver opal water', 'amulet of sea mastery': 'amulet blue sapphire water', 'amulet of communing': 'amulet copper amethyst spirit', 'headband of slaeg': 'crown copper opal arcane slim',
  'collar of might': 'collar gold ruby earth', 'collar of command': 'collar silver sapphire sun', 'deepwood bracelet': 'bracers wood emerald leaf',
  'palantir of osgiliath': 'orb black sapphire water', 'palantir of minas ithil': 'orb silver emerald moon', 'palantir of minas arnor': 'orb gold topaz sun runes', 'palantir of minas anor': 'orb gold topaz sun runes', 'palantir of orthanc': 'orb black ruby fire',
  'palantir of annuminas': 'orb silver sapphire star', 'palantir of elostirion': 'orb mithril opal water', 'palantir of amon sul': 'orb iron adamant storm',
};

/** Words in a name that say what it is. The first match of each kind wins. */
const WORDS: [RegExp, string][] = [
  [/palantir|\borb\b/, 'orb'], [/\bring\b/, 'ring'], [/\bstaff\b/, 'staff'], [/sceptre|\brod\b/, 'sceptre'], [/\bhorn\b/, 'horn'], [/\bbow\b/, 'bow'], [/spear|lance/, 'spear'], [/trident/, 'trident'],
  [/flail|whip/, 'flail'], [/hammer/, 'hammer'], [/mace|club/, 'mace'], [/\baxe\b|-axe/, 'axe'], [/sickle|scythe/, 'sickle'], [/dagger|knife/, 'dagger'], [/scimitar/, 'scimitar'], [/sword|blade|rapier/, 'sword'],
  [/helm/, 'helm'], [/crown|headband|circlet/, 'crown'], [/cloak|mantle/, 'cloak'], [/robe/, 'robe'], [/belt|girdle/, 'belt'], [/shield/, 'shield'], [/armor|plate|mail/, 'plate'], [/bracer|bracelet/, 'bracers'],
  [/gauntlet|glove/, 'gauntlets'], [/boots/, 'boots'], [/amulet|talisman|pendant|jewel/, 'amulet'], [/collar|necklace/, 'collar'], [/book|tome/, 'book'], [/tablet/, 'tablets'], [/mirror/, 'mirror'],
  [/iron/, 'iron'], [/bronze/, 'bronze'], [/silver/, 'silver'], [/gold/, 'gold'], [/\bblack|dark/, 'black'], [/\bred\b/, 'red'], [/blue/, 'blue'], [/green/, 'green'], [/bone/, 'ivory bone'], [/skull/, 'skull'], [/dragon/, 'dragon'], [/horse/, 'earth'],
  [/fire|flame|burn/, 'fire'], [/snow|ice|frost/, 'frost'], [/storm|thunder/, 'storm'], [/shadow|abyss|dark|hiding|impersonation/, 'shadow'], [/star|heaven|haeven/, 'star'], [/\bsun\b|dawn/, 'sun'], [/moon/, 'moon'], [/sea|water|foam|deep/, 'water'],
  [/wind|air|cloud|mist/, 'wind'], [/wood|forest|leaf/, 'leaf'], [/blood|bleeding/, 'blood'], [/serpent|sting/, 'venom'], [/earth|stone|durin/, 'earth'], [/binding|magic/, 'arcane'], [/protection/, 'sun'],
];

const NEUTRAL_AURAS: Aura[] = ['sun', 'water', 'wind', 'earth', 'arcane', 'spirit', 'moon', 'leaf'];
const FREE_AURAS: Aura[] = ['star', 'sun', 'moon', 'leaf', 'water'];
const DARK_AURAS: Aura[] = ['shadow', 'fire', 'blood', 'venom'];
const GRIPS = ['#7a4a28', '#5a3040', '#3d4a6a', '#40583a', '#6a2a2a', '#8a6a3c'];
const CLOTHS = ['red', 'blue', 'green', 'purple', 'grey', 'white'];

export const plainName = (name: string): string => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

function seedOf(text: string): number {
  let n = 2166136261;
  for (const ch of text) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
  // Final mix: names that differ by one letter must still differ in every trait.
  n = Math.imul(n ^ (n >>> 15), 2246822507);
  n = Math.imul(n ^ (n >>> 13), 3266489909);
  return (n ^ (n >>> 16)) >>> 0;
}

/** What an artifact without a telling name most likely is, by its strongest power. */
function modelFor(effects: readonly Effect[]): Model {
  for (const e of effects) {
    if (e.type === 'combatBonus') return 'sword';
    if (e.type === 'stealthBonus') return 'cloak';
    if (e.type === 'defenseBonus') return 'shield';
    if (e.type === 'rankBonus') return ({ command: 'helm', agent: 'ring', emissary: 'horn', mage: 'amulet' } as const)[e.rank];
  }
  return 'amulet';
}

export function relicLook(a: { name: string; alignment: Alliance; effects: readonly Effect[] }): RelicLook {
  const name = plainName(a.name), seed = seedOf(name);
  const pick = <T,>(list: readonly T[], salt: number): T => list[(seed >>> salt) % list.length]!;
  const words = [...(LORE[name] ?? '').split(' '), ...WORDS.filter(([re]) => re.test(name)).flatMap(([, w]) => w.split(' '))].filter(Boolean);
  const first = <T extends string>(set: readonly T[]) => words.find((w): w is T => (set as readonly string[]).includes(w));
  const model = first(MODELS) ?? modelFor(a.effects);
  const aura = first(AURAS) ?? pick(a.alignment === 'free' ? FREE_AURAS : a.alignment === 'dark' ? DARK_AURAS : NEUTRAL_AURAS, 3);
  const cloth = model === 'cloak' || model === 'robe';
  const metal = first(Object.keys(METALS)) ?? (cloth ? pick(CLOTHS, 7)
    : a.alignment === 'dark' ? pick(['black', 'iron', 'red'], 7) : pick(['steel', 'silver', 'bronze', 'gold', 'copper'], 7));
  const gem = first(Object.keys(GEMS)) ?? AURA_GEM[aura];
  const strength = Math.max(0, ...a.effects.map((e) => e.type === 'combatBonus' ? e.amount / 2250 : e.type === 'rankBonus' ? e.amount / 50 : e.type === 'stealthBonus' ? e.amount / 40 : 0));
  const traits = TRAITS.filter((t) => words.includes(t));
  const unit = (salt: number) => ((seed >>> salt) & 15) / 15;
  const lean = (more: Trait, less: Trait) => traits.includes(more) ? 0.4 : traits.includes(less) ? -0.4 : 0;
  const clamp = (n: number) => Math.max(0, Math.min(1, n));
  return {
    model, aura, traits, seed,
    metal: METALS[metal]!, gem: GEMS[gem]!,
    trim: metal === 'gold' || metal === 'mallorn' ? METALS[a.alignment === 'dark' ? 'copper' : 'silver']! : a.alignment === 'dark' ? pick([METALS['copper']!, METALS['iron']!, METALS['gold']!], 11) : METALS['gold']!,
    grip: pick(GRIPS, 14),
    // Stronger artifacts are bigger.
    length: clamp(0.2 + strength * 0.4 + unit(17) * 0.35 + lean('long', 'short')),
    width: clamp(0.3 + unit(21) * 0.45 + lean('wide', 'slim')),
    a: (seed >>> 25) % 4, b: (seed >>> 27) % 4,
  };
}
