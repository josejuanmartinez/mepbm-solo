import { describe, expect, it } from 'vitest';
import { newGame } from '../../src/engine/data';
import { visibleHexes } from '../../src/engine/state';
import { knownPcAt } from '../../src/ui/map/renderer';
import { ownerPattern } from '../../src/ui/map/ownerStripe';
import { characterSetting } from '../../src/ui/logic/characterSetting';

describe('character scenery',()=>{
  it.each(['2950','1650'] as const)('shows Beneoracer in Buhr Widufiras in %s',year=>{
    const state=newGame(year,'n01',12);
    const c=state.characters.c0101!;
    const pc=knownPcAt({state,viewer:'n01',visible:visibleHexes(state,'n01')},state.hexes[c.hex]!);
    expect(pc).toMatchObject({name:'Buhr Widufiras',size:'major_town',capital:year==='2950'});
    expect(characterSetting(state,c,pc)).toMatchObject({location:'settlement',commands:year==='1650'});
    expect(characterSetting(state,c,null).location).toBe(year==='1650'?'encampment':'field');
    expect(characterSetting(state,{...c,status:'captive'},pc)).toEqual({location:'prison',commands:false,pc:null});
  });
  it('does not give a passenger the army standard',()=>{
    const state=newGame('2950','n01',12);
    const c=state.characters.c0101!;
    const army=Object.values(state.armies).find(a=>a.hex===c.hex)!;
    const sea=Object.values(state.hexes).find(h=>h.terrain==='sea')!;
    expect(characterSetting(state,{...c,armyId:army.id},null).commands).toBe(false);
    expect(characterSetting(state,{...c,hex:sea.id},null).location).toBe('deck');
  });
});

it('uses only simple owner lines across both campaigns',()=>{
  for(const year of ['1650','2950'] as const) {
    const styles=Object.keys(newGame(year,'n01',12).nations).map(ownerPattern);
    expect(new Set(styles)).toEqual(new Set(['solid','dotted','dashed']));
  }
});
