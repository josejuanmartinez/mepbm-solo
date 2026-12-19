import { expect, it } from 'vitest';
import { resultLine } from '../../src/ui/logic/resultLine';

it('distinguishes no change from a failed cast', () => {
  const heal = resultLine({ success:true, text:'Elfhild: Cast Spell \u2014 Minor Heal: Elfhild is healed (100 -> 100 health) (chance 68%).' });
  expect(heal).toMatchObject({ who:'Elfhild', title:'Minor Heal', status:'No change', detail:'Health 100 (chance 68%).' });
  expect(resultLine({success:false, text:'Elfhild: Cast Spell failed \u2014 out of range.'})).toMatchObject({ title:'Cast Spell', detail:'out of range.', tone:'failure' });
});

it('keeps combat observations neutral and distinguishes confirmed losses', () => {
  expect(resultLine({category:'combat', text:'An assault.', data:{assault:true, observed:true}}).tone).toBe('neutral');
  expect(resultLine({category:'combat', text:'Defenders held.', data:{assault:true, won:false}}).status).toBe('Defeat');
});

it('separates recruitment costs from troop and settlement names', () => {
  const entry = resultLine({text:'Elfhelm: Recruit Troops \u2014 114 heavyCav recruited at Edoras into Rohan horsemen w/lances for 3420 gold, 114 mounts, 114 leather.'});
  expect(entry.detail).toContain('+114 heavy cavalry at Edoras');
  expect(entry.cost).toBe('3420 gold, 114 mounts, 114 leather');
});

it('keeps experience changes and unfamiliar reports readable', () => {
  expect(resultLine({text:'Elfhild gains experience: mage 41 -> 44.'})).toMatchObject({who:'Elfhild',title:'Experience',detail:'Mage 41 \u2192 44.'});
  const text = 'A messenger arrives from the east.';
  expect(resultLine({text}).detail).toBe(text);
});
