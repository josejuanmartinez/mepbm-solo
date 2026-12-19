import type { Effect, ScenarioBundle, SpellSchool } from '../../src/engine/types';

// Only expose research/casting for effects the engine can actually resolve.
// Rank thresholds and morale changes are local gameplay approximations.
const playable: Record<string, [SpellSchool, Effect]> = {
  'Minor Heal': ['conjuring', { type: 'heal', amount: 20 }],
  'Major Heal': ['conjuring', { type: 'heal', amount: 35 }],
  'Greater Heal': ['conjuring', { type: 'heal', amount: 50 }],
  'Heal True': ['conjuring', { type: 'heal', amount: 100 }],
  'Reveal Production': ['scrying', { type: 'revealProduction', range: 3 }],
  'Scry Hex': ['scrying', { type: 'scry', target: 'hex', range: 12 }],
  'Scry Pop Center': ['scrying', { type: 'scry', target: 'pc', range: 12 }],
  'Scry Character': ['scrying', { type: 'scry', target: 'character', range: 84 }],
  'Teleport': ['conjuring', { type: 'teleport', range: 84 }],
  'Locate Artifact True': ['scrying', { type: 'locateArtifact' }],
  'Fanaticism': ['conjuring', { type: 'moraleChange', amount: 10 }],
  'Fearful Hearts': ['curse', { type: 'moraleChange', amount: -15 }],
};

export function importMagic(bundle: ScenarioBundle, csv: string): void {
  const magic: NonNullable<ScenarioBundle['magic']> = { spells: [], reference: [] };
  const names: Record<string, string> = {};
  for (const line of csv.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [name, difficulty, order, number, target = '', range = '', description = '', list = ''] =
      line.split(';').map(s => s.trim());
    if (!name || !difficulty || !order || !number) throw new Error(`Invalid spell: ${line}`);
    const id = 'js' + number;
    magic.reference.push({ id, name, difficulty, order, target, range, description, list });
    const spec = playable[name];
    if (!spec) continue;
    const [school, effect] = spec;
    names[id] = name;
    const min = difficulty === 'E' ? 10 : difficulty === 'A' ? 25 : 40;
    magic.spells.push({ id, school, requiredRank: { kind: 'mage', min }, description, effects: [effect] });
  }
  bundle.magic = magic;
  bundle.names.spells = names;
  const teleport = magic.spells.find(s => names[s.id] === 'Teleport');
  for (const a of bundle.artifacts?.artifacts ?? []) {
    if (teleport && /access to teleport/i.test(a.description ?? '')) {
      a.effects.push({ type: 'grantSpell', spellId: teleport.id });
    }
  }
}
