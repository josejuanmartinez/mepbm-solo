import { getScenarioBundle } from '../../engine/data';
import { DEFAULT_TERRAIN_LEGEND } from '../../engine/worldData';
import type { ScenarioId } from '../../engine/types';
import { h } from '../panels/dom';

export function opening(year:ScenarioId, id:string) {
  const {map, characters} = getScenarioBundle(year);
  const sites = map.pcs.filter(p=>p.nationId===id);
  const team = characters.characters.filter(c=>c.nationId===id);
  const strengths = (['command','mage','agent','emissary'] as const).map(role=>({
    role, score:team.reduce((total,c)=>total+c.ranks[role],0)
  })).sort((a,b)=>b.score-a.score);
  const style = {command:'Field command',mage:'Magic',agent:'Espionage',emissary:'Diplomacy'}[strengths[0]!.role];
  const count = sites.length;
  const difficulty = count >= 7 ? 'Strong start' : count >= 4 ? 'Moderate' : 'Challenging';
  const recommended = count >= 7 && strengths[0]!.role==='command';
  return {map,sites,style,difficulty,recommended};
}

export function preview(year:ScenarioId,id:string) {
  const {map,sites,style,difficulty,recommended} = opening(year,id);
  const canvas=h('canvas','frontier');
  canvas.width=map.terrain[0]!.length*4; canvas.height=map.terrain.length*4;
  const ctx=canvas.getContext('2d')!;
  const legend=map.legend ?? DEFAULT_TERRAIN_LEGEND;
  map.terrain.forEach((row,y)=>Array.from(row).forEach((symbol,x)=>{
    const t=legend[symbol];
    ctx.fillStyle=t==='sea'||t==='coastalWaters'?'#153948':t==='mountains'?'#91846a':t==='forest'?'#324d37':'#5f714e';
    ctx.fillRect(x*4,y*4,4,4);
  }));
  for (const p of sites) {
    const [x,y]=p.hex.split(',').map(Number);
    const r=p.capital?6:3;
    ctx.fillStyle='#201917';ctx.fillRect(x!*4-r,y!*4-r,r*2+2,r*2+2);
    ctx.fillStyle=p.capital?'#ffbf3e':'#fffee6';ctx.fillRect(x!*4-r+1,y!*4-r+1,r*2,r*2);
  }
  canvas.title='Starting settlements in white, capital in gold';
  canvas.setAttribute('aria-label',canvas.title);
  const box=h('div','start-profile',canvas,h('div','',h('strong','',recommended?'First campaign':difficulty),
    h('div','',style),h('div','',sites.length+' settlements')));
  box.title='Estimated difficulty by settlement count. First campaign picks have a large base and strong command ranks.';
  return box;
}

