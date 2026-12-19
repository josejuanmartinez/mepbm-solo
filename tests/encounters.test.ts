import { expect, it } from 'vitest';
import { addArmy, addCharacter, addPc, smallWorld, stack } from './helpers/world';
import { calendar, climateAt } from '../src/engine/calendar';
import { pcProduction } from '../src/engine/economy';
import { snapshotHex } from '../src/engine/intel';
import { armyStrength } from '../src/engine/combat';
import { ENCOUNTERS, SITES, dragonEligible } from '../src/engine/encounters';
import { RULES } from '../src/engine/rules';
import { endTurn } from '../src/engine/turn';
import { parseSave, serializeSave } from '../src/ui/logic/save';
import { replayScenes } from '../src/ui/logic/replay';

const rules = structuredClone(RULES);
Object.assign(rules.encounters,{characterChance:100,armyChance:100,riddleChance:100,dragonChance:100,dragonMeekChance:100});
function world() {
  const s = smallWorld();
  s.scenarioId = '1650';
  s.scenario.victory = [{kind:'turn_limit',turn:60}];
  addPc(s,'0,0','n01').capital=true;
  addPc(s,'9,9','n11').capital=true;
  addCharacter(s,'traveller','n01','0,0');
  s.artifacts={a:{id:'a',name:'Test',alignment:'neutral',effects:[],location:{kind:'hex',hex:'1,0'},hidden:true,guard:'riddle'}};
  s.pendingOrders=[{characterId:'traveller',code:'move_character',params:{destination:'1,0'}}];
  return s;
}

it('a traveller reaching a riddle-guarded artifact gets its riddle; the answer awards it',()=>{
  const s = endTurn(world(),{},{rules}).state;
  const e = s.encounters!.n01!;
  expect(e.stage).toBe('riddle');
  expect(e.artifactId).toBe('a');
  e.response='answer';
  e.answer='The '+ENCOUNTERS.riddles[e.index]!.answers[0]+'!';
  const next = endTurn(parseSave(serializeSave(s)).state,{},{rules}).state;
  expect(next.characters.traveller!.artifacts).toContain('a');
  expect(next.artifacts.a!.location).toEqual({kind:'character',characterId:'traveller'});
});

it('withdraws by default and lets a second traveller answer a site with a choice',()=>{
  const start = world();
  start.artifacts={};
  const s=endTurn(start,{},{rules}).state;
  const e=s.encounters!.n01!;
  expect(e.stage).toBe('site');
  expect(endTurn(s).state.encounters?.n01).toBeUndefined();
  addCharacter(s,'other','n01',e.hex);
  e.characterId='other';
  e.response='choose';
  e.option=0;
  const out=endTurn(s);
  expect(out.state.encounters?.n01).toBeUndefined();
  const site=SITES[e.index]!;
  expect(out.reports.n01!.entries.some(r=>r.text.includes(site.title))).toBe(true);
});

it('uses campaign eligibility and expires dragon strength after three turns',()=>{
  const start=world();
  start.hexes['1,0']!.terrain='hills';
  addArmy(start,'a','n01','0,0',{heavyInf:stack(100)});
  const s=endTurn(start,{},{rules}).state;
  const e=s.encounters!.n01!;
  expect(e.stage).toBe('dragon');
  const index=(name:string)=>ENCOUNTERS.dragons.findIndex(d=>d.name===name);
  s.scenarioId='2950';
  expect(dragonEligible(s,'n11',index('Smaug'))).toBe(false);
  e.index=index('Scorba');
  e.response='recruit';
  e.armyId='a';
  let next=endTurn(s).state;
  const a=next.armies.a!;
  expect(armyStrength(next,a,{terrain:'plains',tactic:'standard',enemyTactic:'standard',enemyNation:null},rules).dragon).toBe(rules.encounters.dragonStrength);
  next=endTurn(next).state;
  expect(next.armies.a!.dragon).toBeDefined();
  expect(endTurn(next).state.armies.a!.dragon).toBeUndefined();
});

it('resolves army encounters automatically and clips foreign routes in playback',()=>{
  const s=world();
  addArmy(s,'a','n01','0,0',{heavyInf:stack(100)});
  s.pendingOrders=[{characterId:'cmd-a',code:'move_army',params:{destination:'1,0'}}];
  const {state,reports}=endTurn(s,{},{rules});
  expect(reports.n01!.entries.some(e=>e.text.includes('encountered by'))).toBe(true);
  expect(state.encounters?.n01).toBeUndefined();
  reports.n11!.entries.push({category:'movement',phase:'movement',text:'private',armyId:'secret',data:{path:['9,9','1,0','8,8']}});
  expect(replayScenes(s,state,reports).find(x=>x.army==='n11')?.path).toEqual(['1,0']);
});

it('changes actual production with the season and advances the year',()=>{
  const s=world(), pc=s.pcs['pc-0,0']!;
  const spring=pcProduction(s,pc,40,rules);
  s.turn=19;
  expect(climateAt(s,s.hexes[pc.hex]!).name).toBe('Severe');
  expect(pcProduction(s,pc,40,rules).resources.food).toBeLessThan(spring.resources.food);
  s.turn=25;
  expect(calendar(s)).toMatchObject({season:'Spring',year:1651});
});

it('passive sight reveals no foreign characters, not even the commander',()=>{
  const s=world();
  addArmy(s,'foe','n11','1,0',{heavyInf:stack(100)});
  addCharacter(s,'spy','n11','1,0');
  const sight=snapshotHex(s,'1,0','n01',rules,{source:'sight',details:false,includeHidden:false});
  expect(sight.characters).toBeUndefined();
});

it('recaps a visible change of settlement size without showing a distant one',()=>{
  const s=world(), next=structuredClone(s);
  for (const pc of Object.values(next.pcs)) pc.size='city';
  expect(replayScenes(s,next,{}).map(e=>e.path)).toEqual([['0,0']]);
});
