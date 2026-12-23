import type { Character } from '../../engine/types';
import { HAIR, type Trait } from './figures';

/**
 * The person behind the coat: warriors in helms, spies hooded, envoys and mages bareheaded, each with their own hair.
 * `seated` lays weapons aside; standing, each carries the tool of their trade.
 */
export function likeness(p: Character, coat: string, seated = true): Trait {
  let seed = 7; for (const c of p.id + p.name) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
  const role = (['command', 'mage', 'agent', 'emissary'] as const).reduce((a, b) => p.ranks[b] > p.ranks[a] ? b : a), woman = p.gender === 'f';
  const trait: Trait = seated ? { key: p.id, arm: role === 'mage' ? 'staff' : 'none', shield: false }
    : { key: p.id + '|standing', ...(role === 'mage' ? { arm: 'staff' as const, shield: false } : role === 'emissary' ? { arm: 'none' as const, shield: false } : role === 'agent' ? { arm: coat === 'corsair' || coat === 'desert' ? 'scimitar' as const : 'sword' as const, shield: false } : {}) };
  if (coat === 'shade' || coat === 'orc') return trait;
  if (coat !== 'wizard') trait.hair = HAIR[(seed >> 3) % (coat === 'elf' ? 4 : 5)]!;
  if (role === 'agent') trait.head = 'hood';
  else if (role !== 'command' || seed % 3 === 0) trait.head = coat === 'elf' ? 'circlet' : coat === 'corsair' || coat === 'desert' ? 'turban' : 'bare';
  if (role === 'mage' || role === 'emissary') { trait.plate = false; trait.robe = true; }
  if (woman || coat === 'elf') trait.beard = 0; else if (coat !== 'dwarf' && coat !== 'wizard') trait.beard = [0, 2, 4, 7][(seed >> 6) % 4]!;
  if (woman && trait.head !== 'hood') trait.long = true;
  return trait;
}
