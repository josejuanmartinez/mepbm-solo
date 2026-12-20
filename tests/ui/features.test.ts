import {expect,it} from 'vitest';
import {newGame} from '../../src/engine/data';
import {featureRows} from '../../src/ui/panels/features';

it('groups road directions and shows the major river once at 3212',()=>{
  const hex=newGame('2950','n01',12).hexes['31,11']!;
  expect(featureRows(hex)).toEqual(new Map([['major_river',[0,5]],['road',[1,4]]]));
});
it('keeps crossings and flags without assigning a direction to a hex-wide feature',()=>{
  const hex=newGame('2950','n01',12).hexes['11,8']!;
  const rows=featureRows({...hex,flags:['ruins']});
  expect(rows.get('bridge')).toEqual([1]);
  expect(rows.get('river')).toEqual([1]);
  expect(rows.get('road')).toEqual([1,3]);
  expect(rows.get('ruins')).toEqual([]);
});
