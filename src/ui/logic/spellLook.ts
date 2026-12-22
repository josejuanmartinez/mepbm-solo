/** How a spell looks: a scene shared by its family, with its own colour, strength, variant and picture. Pure. */
import type { Spell } from '../../engine/types';
import type { IconName } from '../icons';

export type SpellSceneKind = 'heal' | 'ward' | 'dome' | 'fire' | 'wind' | 'words' | 'omen' | 'curse' | 'conjure' | 'stride' | 'gate' | 'lore' | 'dial' | 'orb' | 'vision';
export interface SpellLook {
  scene: SpellSceneKind;
  color: string;
  /** Which of the family's pictures. */
  mode: number;
  /** 0 easy, 1 average, 2 hard: more and brighter. */
  power: number;
  glyph: IconName;
}

type Row = [SpellSceneKind, string, number, IconName];
const LOOKS: Record<string, Row> = {
  'minor heal': ['heal', '#7ed957', 0, 'heart'], 'major heal': ['heal', '#5fe0a0', 1, 'heart'], 'greater heal': ['heal', '#ffd75a', 2, 'heart'], 'heal true': ['heal', '#ffffff', 3, 'heart'],
  barriers: ['ward', '#58b8ff', 0, 'shield'], deflections: ['ward', '#7ce8ff', 1, 'shield'], shields: ['ward', '#8a9cff', 2, 'shield'], 'barrier walls': ['ward', '#b9e2ff', 3, 'shield'],
  resistances: ['dome', '#5fd8b0', 0, 'figure'], blessings: ['dome', '#ffe07a', 1, 'figure'], protections: ['dome', '#b89cff', 2, 'heavyInf'], 'force walls': ['dome', '#ff9ce0', 3, 'army'],
  'call fire': ['fire', '#ff8a2a', 0, 'torch'], 'wild flames': ['fire', '#ff5a2a', 1, 'torch'], 'wall of fire': ['fire', '#ff7a20', 2, 'torch'], 'fire bolts': ['fire', '#ffb040', 3, 'torch'], 'fire balls': ['fire', '#ff6a1a', 4, 'torch'], 'fire storms': ['fire', '#ff3a20', 5, 'torch'], 'summon fire spirits': ['fire', '#ff9430', 6, 'torch'],
  'call winds': ['wind', '#a8f0d8', 0, 'mage'], 'wild winds': ['wind', '#7ce0c8', 1, 'mage'], 'wall of wind': ['wind', '#c0f4ea', 2, 'mage'], 'chill bolts': ['wind', '#8ad8ff', 3, 'winter'], 'frost balls': ['wind', '#c8f0ff', 4, 'winter'], 'wind storms': ['wind', '#8aa8ff', 5, 'mage'], 'summon wind spirits': ['wind', '#a0e8ff', 6, 'mage'],
  'words of pain': ['words', '#ff5a4a', 0, 'blood'], 'words of calm': ['words', '#6ad0ff', 1, 'spring'], 'words of paralysis': ['words', '#ffe05a', 2, 'chains'], 'words of agony': ['words', '#ff3a7a', 3, 'fail'], 'words of stun': ['words', '#ffc04a', 4, 'xp'], 'words of command': ['words', '#ffb830', 5, 'crown'], 'words of death': ['words', '#a05aff', 6, 'skull'],
  'fearful hearts': ['omen', '#a040e0', 0, 'heart'], 'summon storms': ['omen', '#8a9cff', 1, 'tMountains'], fanaticism: ['omen', '#ff4a20', 2, 'burningEye'],
  weakness: ['curse', '#9aa8c0', 0, 'figure'], sickness: ['curse', '#a4e030', 1, 'figure'], curses: ['curse', '#b050ff', 2, 'skull'],
  'conjure mounts': ['conjure', '#e0a860', 0, 'lightCav'], 'conjure food': ['conjure', '#ffd070', 1, 'food'], 'conjure hordes': ['conjure', '#e04a4a', 2, 'army'],
  'long stride': ['stride', '#9ce070', 0, 'boot'], 'fast stride': ['stride', '#70d8ff', 1, 'boot'], 'path mastery': ['stride', '#ffd860', 2, 'boot'],
  'capital return': ['gate', '#ffd060', 0, 'citadel'], 'major return': ['gate', '#6ab8ff', 1, 'major_town'], 'return true': ['gate', '#8af0a0', 2, 'camp'], teleport: ['gate', '#d080ff', 3, 'figure'],
  'perceive allegiance': ['lore', '#7ab8ff', 0, 'loyalty'], 'perceive relations': ['lore', '#80e0a0', 1, 'letter'], 'perceive nationality': ['lore', '#ff9a6a', 2, 'banner'], 'perceive power': ['lore', '#ffd050', 3, 'swords'], 'perceive mission': ['lore', '#e0c8ff', 4, 'scroll'], 'perceive secrets': ['lore', '#c070ff', 5, 'stealth'],
  'divine army': ['dial', '#ffb850', 0, 'flag'], 'divine algnce forces': ['dial', '#6ac0ff', 1, 'army'], 'divine char w/forces': ['dial', '#ff90b0', 2, 'command'], 'divine nat forces': ['dial', '#90e070', 3, 'banner'], 'divine army true': ['dial', '#fff0a0', 4, 'lightCav'],
  'research artifact': ['lore', '#50e0d0', 6, 'artifact'], 'locate artifact': ['dial', '#50e0d0', 5, 'chest'], 'locate artifact true': ['dial', '#ffe070', 6, 'artifact'],
  'scry pop center': ['orb', '#7cc0ff', 0, 'town'], 'scry hex': ['orb', '#80e090', 1, 'tForest'], 'scry area': ['orb', '#ffc870', 2, 'tMountains'], 'scry character': ['orb', '#e090ff', 3, 'figure'],
  'reveal production': ['vision', '#ffd050', 0, 'ore'], 'reveal character': ['vision', '#70c8ff', 1, 'figure'], 'reveal character true': ['vision', '#ffffff', 2, 'command'], 'reveal pop center': ['vision', '#90f0a0', 3, 'tower'],
};
/** A spell without its own picture borrows its school's. */
const SCHOOLS: Record<Spell['school'], Row> = {
  lore: ['lore', '#7ab8ff', 0, 'book'], scrying: ['orb', '#e090ff', 3, 'palantir'], conjuring: ['conjure', '#ffd070', 1, 'mage'], protection: ['dome', '#b89cff', 2, 'shield'], curse: ['curse', '#b050ff', 2, 'skull'],
};

export const hasOwnLook = (name: string): boolean => name.toLowerCase() in LOOKS;

export function spellLook(s: Pick<Spell, 'name' | 'school' | 'difficulty'>): SpellLook {
  const [scene, color, mode, glyph] = LOOKS[s.name.toLowerCase()] ?? SCHOOLS[s.school];
  return { scene, color, mode, glyph, power: s.difficulty === 'hard' ? 2 : s.difficulty === 'average' ? 1 : 0 };
}
