import { describe, expect, it } from 'vitest';
import { endTurn } from '../../src/engine/turn';
import { RULES } from '../../src/engine/rules';
import { addCharacter, addPc, smallWorld } from '../helpers/world';
import { peopleSummary } from '../../src/ui/logic/resultLine';
import { autoStory, storyOf } from '../../src/ui/logic/stories';
import { parseSave, serializeSave } from '../../src/ui/logic/save';

describe('illustrated dispatches',()=>{
  it('uses recorded headcounts and distinguishes estimates from detections',()=>{
    const company = {text:'',orderCode:'create_company',success:true,data:{companyIds:['a','b','c']}};
    expect(storyOf(company)).toBe('company');
    expect(peopleSummary(company)).toBe('3 in company');
    expect(peopleSummary({text:'',data:{spottedIds:[]}})).toBe('0 characters spotted');
    expect(peopleSummary({text:'',data:{spottedArmies:['n11'],estimatedTroops:850}})).toContain('~850 troops');
    expect(peopleSummary({text:'',orderCode:'scout_hex'})).toBe('');
  });

  it('shows caravan results for sales, purchases and incoming deliveries',()=>{
    for(const orderCode of ['market_buy','market_sell','nation_sell','nation_transport','caravan_transport']){
      expect(storyOf({orderCode,data:{resource:'timber'}})).toBe('trade');
    }
    const delivery={category:'economy',data:{received:true,resource:'gold',amount:40}} as const;
    expect(autoStory(delivery,'cinematic')).toBe(true);
    expect(autoStory(delivery,'fast')).toBe(false);
    expect(storyOf({category:'economy',data:{received:true}})).toBeUndefined();
  });

  it('distinguishes automatic playback from manual replays',()=>{
    const spell={orderCode:'cast_spell',success:true};
    expect(autoStory(spell,'cinematic')).toBe(true);
    expect(autoStory(spell,'standard')).toBe(false);
    expect(autoStory({data:{pcFall:true}},'standard')).toBe(true);
    expect(autoStory({data:{pcFall:true}},'fast')).toBe(false);
    expect(storyOf({data:{pcFall:true,observed:true}})).toBeUndefined();
    const march={data:{path:['0,0','1,0']}};
    expect(storyOf(march)).toBe('journey');
    expect(autoStory(march,'cinematic')).toBe(false);
    expect(storyOf({orderCode:'respond_encounter'})).toBeUndefined();
  });

  it.each([
    ['assassinate','infiltration'],['steal_gold','theft'],['kidnap','kidnap'],['execute_hostage','execution'],
    ['recruit','recruit'],['name_character','hero'],['influence_up','influence'],['find_artifact','treasure'],
    ['improve_pc','construction'],['scout_pc','scout'],['train_troops','training'],['rescue','escape'],
  ])('illustrates success and failure for %s',(orderCode,kind)=>{
    for (const success of [true,false]) expect(storyOf({orderCode,success})).toBe(kind);
  });

  it('retains the season summary and encounter outcome in saved reports',()=>{
    const state=smallWorld();
    state.scenarioId='1650';
    state.turn=6;
    state.scenario.victory=[{kind:'turn_limit',turn:60}];
    addPc(state,'0,0','n01').capital=true;
    addPc(state,'9,9','n11').capital=true;
    addCharacter(state,'visitor','n01','0,0');
    state.encounters={n01:{hex:'0,0',characterId:'visitor',index:0,stage:'trail',response:'flee'}};
    const next=endTurn(state,{},{rules:RULES}).state;
    const entries=parseSave(serializeSave(next)).state.history.at(-1)!.entries;
    expect(entries.find(e=>storyOf(e)==='season')?.data).toMatchObject({newSeason:'Summer',year:1650});
    expect(entries.find(e=>storyOf(e)==='encounter')?.data).toMatchObject({sceneStage:'trail',sceneResponse:'flee'});
    const later=endTurn(next,{},{rules:RULES}).state;
    expect(later.history.at(-1)!.entries.some(e=>storyOf(e)==='season')).toBe(false);
  });
});
