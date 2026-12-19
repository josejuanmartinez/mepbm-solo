import { expect, it } from 'vitest';
import { balanceDarkServants } from '../src/engine/balance';
import { nationUpkeep } from '../src/engine/economy';
import { RULES } from '../src/engine/rules';
import { resolveTurn } from '../src/engine/turn';
import { parseSave, serializeSave } from '../src/ui/logic/save';
import { addArmy, addPc, smallWorld, stack } from './helpers/world';

it('boosts starting dark troops once and discounts ongoing army wages only',()=>{
  const s=smallWorld();
  addArmy(s,'dark','n11','0,0',{heavyInf:stack(400)},{navy:{warships:2,transports:1}});
  addArmy(s,'free','n01','4,4',{heavyInf:stack(400)});
  addArmy(s,'neutral','n21','7,7',{heavyInf:stack(400)});
  const before=nationUpkeep(s,'n11',RULES);
  balanceDarkServants(s);
  const loaded=parseSave(serializeSave(s)).state;
  expect(loaded.balancedDarkServants).toBe(true);
  balanceDarkServants(loaded);
  expect(loaded.armies.dark!.troops.heavyInf!.count).toBe(500);
  expect(loaded.armies.free!.troops.heavyInf!.count).toBe(400);
  expect(loaded.armies.neutral!.troops.heavyInf!.count).toBe(400);
  expect(nationUpkeep(loaded,'n11',RULES)).toMatchObject({armies:Math.round(500*RULES.troops.upkeep.heavyInf.gold*0.75),navy:before.navy,characters:before.characters});
  loaded.nations.n21!.committedAlliance='dark';
  expect(nationUpkeep(loaded,'n21',RULES).armies).toBe(Math.round(400*RULES.troops.upkeep.heavyInf.gold*0.75));
});

it('protects against hunger while marching, with normal desertion and a higher fed ceiling',()=>{
  const s=smallWorld();
  addPc(s,'0,0','n01').capital=true;
  addPc(s,'9,9','n11').capital=true;
  addArmy(s,'hungry','n11','2,2',{heavyInf:stack(400)},{food:0});
  addArmy(s,'fed','n11','9,9',{heavyInf:stack(100)},{morale:99});
  addArmy(s,'other','n01','6,6',{heavyInf:stack(400)},{food:0});
  balanceDarkServants(s);
  const {state}=resolveTurn(s,{n11:[{characterId:'cmd-hungry',code:'move_army',params:{destination:'3,2'}}]});
  expect(state.armies.hungry).toMatchObject({hex:'3,2',morale:50});
  expect(state.armies.hungry!.troops.heavyInf!.count).toBeLessThan(500);
  expect(state.armies.fed!.morale).toBe(100);
  expect(state.armies.other!.morale).toBeLessThan(50);
});
