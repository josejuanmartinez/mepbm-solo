import { flyingDragon } from '../pixelArt/flyingDragon';
import { caravan, cargoOf } from '../pixelArt/caravan';
import { motion } from '../logic/motion';
import { isWater, FORTIFICATIONS, type Fortification, PC_SIZES, type Character, type GameState, type PcSize } from '../../engine/types';
import { peopleSummary, resultLine, type ResultSource } from '../logic/resultLine';
import { playback, setPlayback, storyOf, type Playback } from '../logic/stories';
import { shipSprite, drawSprite, pcArchitecture, pcSprite } from '../map/sprites';
import { actor, chest, clamp, flame, hall, panorama, seasonalAir, setting, sparks, standard } from './scenery';
import { landscape, box, wilds } from './landscape';
import { vista } from '../pixelArt/vistas';
import { barsProp, place } from '../pixelArt/retro/props';
import { SCONCES } from '../pixelArt/retro/rooms';
import { button, h } from './dom';

type Brush = CanvasRenderingContext2D;
const ink='#201622', gold='#ffd960';
function ruins(ctx:Brush,t:number) {
  for(const x of [348,404]) {
    box(ctx,ink,x,50,24,69);
    for(let i=0;i<6;i++) box(ctx,'#858385',x+2,51+i*11,20,10);
    box(ctx,'#45404c',x-4,47,32,8);
  }
  box(ctx,'#383342',341,40,94,12);
  for(let i=0;i<6;i++) box(ctx,'#84838b',343+i*15,41,14,9);
  sparks(ctx,388,75,t,'#74faff',17);
}

/** The wall-walk that spies creep along. */
function rampart(ctx:Brush) {
  box(ctx,'#0a0a18',0,124,560,34);
  for(let row=0;row<5;row++) for(let i=-1;i<20;i++) {
    const w=30, x=i*w+(row&1)*15, y=134+row*6, lit=(i*7+row*5)%4;
    box(ctx,['#23243c','#2a2c48','#1e1f36','#303352'][lit]!,x,y,w-1,5); box(ctx,'#454a70',x,y,w-1,1);
  }
  for(let i=0;i<19;i++) { box(ctx,'#3a3e60',i*30,125,29,8); box(ctx,'#6a7298',i*30,125,29,1); box(ctx,'#4c5278',i*30,126,29,2); }
}

function creature(ctx:Brush,stage:string,title:string,t:number) {
  if(stage==='dragon') {
    for(let i=0;i<64;i++) box(ctx,i%2?gold:'#d98722',336+i*1.7,119-Math.sin(i*.05)*9+Math.sin(i*9)*4,6,6);
    flyingDragon(ctx,t+1.6,393+27*Math.cos(t*1.6),64+10*Math.sin(t*2),1.85,-1);
  } else if(/spider/i.test(title)) {
    const y=50+Math.sin(t*2)*28;
    box(ctx,'#e1e9e9',382,0,1,y);
    for(const dir of [-1,1]) for(let i=0;i<4;i++) for(let j=0;j<20;j++)
      box(ctx,ink,382+dir*(j+10),y+i*5+Math.abs(j-10),3,3);
    box(ctx,ink,368,y,28,21);
    for(let i=0;i<4;i++) box(ctx,'#ff5534',372+i*5,y+14,3,3);
  } else {
    ruins(ctx,t);
    if(/pool|spring|vision/i.test(title)) {
      for(let i=-12;i<=12;i++) box(ctx,'#4aa3bf',373-Math.sqrt(144-i*i)*5,116+i,10*Math.sqrt(144-i*i),1);
      sparks(ctx,382,104,t,'#c6fbff',36);
    } else if(stage==='guardian'||/troll|giant|wight|bandit/i.test(title)) {
      const giant=/troll|giant/i.test(title);
      const y=giant?28:61+Math.sin(t*2)*6;
      box(ctx,'#251935',366,y,44,114-y);
      box(ctx,giant?'#859453':'#4c756e',371,y-7,34,32);
      for(const d of [-1,1]) {
        box(ctx,'#ffca50',385+d*8,y+5,6,3);
        box(ctx,'#504154',382+d*28,y+25,12,30);
      }
    }
  }
}

export function encounterScene(state:GameState,hex:string,person:Character|undefined,stage:string,title:string,response='',failed=false,reward=false) {
  const base=setting(state,hex);
  return panorama(title,(ctx,t)=>{
    ctx.drawImage(base,0,0);
    const approach=clamp(t/1.5), outcome=clamp((t-1.7)/1.2);
    const retreat=failed||response==='flee';
    const x=67+approach*(response==='fight'?235:160)-Number(retreat)*outcome*154;
    if(stage==='trail') {
      for(let i=0;i<18;i++) box(ctx,'#63442f',255+i*10,107-i*1.5+i%2*5,6,3);
      actor(ctx,state,'',401,95,t,{hood:true,left:true});
    } else {
      ctx.save();
      if(response==='fight'&&!failed) ctx.globalAlpha=1-outcome;
      creature(ctx,stage,title,t);
      ctx.restore();
    }
    actor(ctx,state,person?.nationId ?? state.playerNationId,x,135,t,{person,walk:approach<1||retreat&&outcome<1,left:retreat&&outcome>0,size:98});
    if(response==='look'||response==='answer') sparks(ctx,x+23,77,t,failed?'#ff8b67':'#cbffff',33);
    if(response==='offer') chest(ctx,295,135,false);
    if(response==='fight'&&outcome>0&&outcome<1) sparks(ctx,322,95,t,failed?'#ff643a':gold);
    if (reward&&outcome>.6) {chest(ctx,340,131,true);sparks(ctx,340,88,t);}
    if (failed&&outcome>0) sparks(ctx,x,96,t,'#e74b31',15);
    if ((response==='recruit'||response==='offer')&&!failed&&outcome>.6) standard(ctx,445,100,t,state.nations[state.playerNationId]!.color);
  }).canvas;
}

/** The small animated scene of one result (560×158 canvas), shown beside its line in report panels. */
export function storyFilm(state:GameState,e:ResultSource) { return film(state,e); }

function film(state:GameState,e:ResultSource) {
  const kind=storyOf(e), d=e.data, code=e.orderCode ?? '';
  const c=e.characterId ? state.characters[e.characterId] : undefined;
  const id=c?.nationId ?? state.playerNationId, color=state.nations[id]?.color ?? '#9c4a31';
  const hex=e.hexes?.[0], failed=e.success===false;
  const title=resultLine(e).title;
  const party = Array.isArray(d?.companyIds) ? d.companyIds.map(key => state.characters[String(key)]) : [];
  if (kind==='company') {
    const backdrop = setting(state,hex);
    const leaving = code==='leave_company' || code==='disband_company';
    if (!party.length && c) party.push(c);
    const spacing = Math.min(95, 420 / Math.max(1,party.length-1));
    return panorama(title,(ctx,t)=>{
      ctx.drawImage(backdrop,0,0);
      party.forEach((person,i)=>{
        const arriving = code==='create_company' ? i>0 : person===c;
        const moving = code==='disband_company' ? person!==c : arriving;
        const end = 280 + (i-(party.length-1)/2)*spacing;
        const dir = leaving && end<280 ? -1 : 1;
        const p = clamp((t-.12-i*.65/party.length)/1.48);
        const x = end + (moving ? (dir>0 ? 600-end : -40-end)*(leaving?p:1-p) : 0);
        const walk = moving && p<1 && p>0;
        const y = 132-i%2*10;
        if(walk) for(let j=0;j<4;j++) {
          const age=(t*2+j*.25)%1;
          box(ctx,'#e7ce9888',x+dir*(leaving?-1:1)*(12+age*23),y-age*10,5-age*4,3);
        }
        actor(ctx,state,person?.nationId ?? id,x,y,t+i,{person,walk,left:walk ? (leaving ? dir<0 : true) : i>0,
          ordered:!walk && i===0 && t<1.6,size:Math.min(i===0?94:82,spacing*1.35)});
        if (!leaving && moving && p===1 && t<1.95+i*.65/party.length) sparks(ctx,x,y-70,t,gold,9);
      });
    }).canvas;
  }
  if (kind==='naval') {
    const sea = landscape('sea',hex ?? '0,0');
    const nations = Array.isArray(d?.fleetNations) ? d.fleetNations : [];
    const sunk = Array.isArray(d?.sunk) ? d.sunk : [];
    // Show representative vessels, never infer how many ships the enemy has left.
    return panorama('Naval battle. '+e.text,(ctx,t) => {
      ctx.drawImage(sea,0,0);
      for (let j=0;j<52;j++) box(ctx,'#c1f3ea88',(j*79+t*18)%560,81+j*31%76,4+j%9,1);
      for (const side of [0,1]) {
        const index = d?.viewerSide===1 ? 1-side : side;
        const tint = state.nations[String(nations[index])]?.color ?? (side ? '#b43630' : color);
        const dir = side ? -1 : 1;
        const approach = 64*clamp(t/1.6);
        for (const kind of [1,0]) {
          const war = kind===0;
          const hit = Number(sunk[index*2+kind] ?? 0)>0;
          const age = t-1.6-kind*.52-side*.16;
          const sink = hit ? clamp((age-.35)/1.8) : 0;
          const x = (side ? 560 : 0)+dir*((war ? 148 : 38)+approach);
          const y = war ? 138 : 107;
          ctx.save();
          ctx.beginPath(); ctx.rect(0,0,560,y+6); ctx.clip();
          ctx.translate(x,y+sink*sink*126);
          ctx.scale(dir,1);
          ctx.rotate(sink*.8);
          drawSprite(ctx,shipSprite(tint,war,true,Math.floor(t*4+side)%4),0,0,war ? 94 : 66);
          if (hit && age>0 && sink<.94) {
            flame(ctx,-10,-20,t,.9);
            sparks(ctx,0,-28,t,'#ffd44e',12);
          }
          ctx.restore();
          if (sink>0 && age<3) for (let j=0;j<16;j++) {
            const u=(t*1.6+j*.37)%1;
            box(ctx,'#cdf7f1',x+(j-8)*(3+u*2),y-38*u*(1-u),3,2);
          }
          if (age>-.78 && age<0) {
            const p=1+age/.78;
            box(ctx,'#ffe898',x+dir*(war ? 138 : 230)*(1-p),y-20-190*p*(1-p),6,3);
          }
        }
      }
    },2.65).canvas;
  }
  if(kind==='encounter') return encounterScene(state,hex ?? '',c,String(d?.sceneStage),String(d?.sceneTitle),String(d?.sceneResponse ?? ''),d?.sceneFailed===true,d?.sceneReward===true);
  if(kind==='journey' && Array.isArray(d?.path)) {
    const route=d.path.filter((h): h is string=>typeof h==='string' && !!state.hexes[h]);
    const backdrops=route.map(h=>setting(state,h));
    if(route.length) return panorama(title,(ctx,t)=>{
      const progress=clamp(t/3.5);
      const step=Math.min(route.length-1,Math.floor(progress*route.length));
      const x=55+450*progress;
      ctx.drawImage(backdrops[step]!,0,0);
      if(isWater(state.hexes[route[step]!]!.terrain)) drawSprite(ctx,shipSprite(color,false,!!e.armyId,Math.floor(t*4)%4),x,124,94);
      else if (party.length) party.forEach((person,i)=>{
        const offset = i*Math.min(54,300/party.length);
        actor(ctx,state,person?.nationId ?? id,45+offset+(460-Math.min(300,54*party.length))*progress,134-i%2*12,t+i,
          {person,walk:progress<1,size:Math.min(76,460/party.length)});
      });
      else actor(ctx,state,id,x,133,t,{person:c,walk:progress<1,banner:!!e.armyId,size:89});
    },3.5).canvas;
  }
  const target=String(d?.nationId ?? d?.captor ?? id);
  const prison=kind==='execution'||kind==='escape';
  const stealth=kind==='theft'||kind==='infiltration'||kind==='kidnap';
  const base=kind==='diplomacy'||prison ? hall(state,target,prison) : setting(state,hex);
  // Scouting: whoever was found (foreign armies and characters in the scouted hexes) steps out of the scene.
  const found:{nation:string;person?:Character;army:boolean}[]=[];
  if(kind==='scout' && !failed) {
    if(Array.isArray(d?.spottedArmies)) for(const nation of d.spottedArmies) found.push({nation:String(nation),army:true});
    if(Array.isArray(d?.spottedIds)) for(const key of d.spottedIds) {
      const person=state.characters[String(key)];
      if(person) found.push({nation:person.nationId,person,army:false});
    }
  }
  const shown=found.slice(0,12);
  // Spies work in the target's own streets, by night.
  const site=stealth ? state.pcs[state.hexes[hex ?? '']?.pcId ?? ''] : undefined, terrain=hex ? state.hexes[hex]?.terrain : undefined;
  const town=site && vista(site.name,state.scenarioId,site.nationId,state.nations[site.nationId ?? '']?.color ?? '#92773b',site.size,site.fortification,terrain,site.docks);
  const night=stealth ? wilds(terrain ?? 'plains',hex ?? 'court',20) : base;
  return panorama(title,(ctx,t)=>{
    ctx.drawImage(base,0,0);
    if(kind==='trade'){
      const incoming=code==='market_buy'||d?.received===true;
      const progress=clamp(t/2.5);
      const retreat=failed?clamp((t-2.55)/1.4):0;
      const distance=progress*246-retreat*138;
      const cartX=incoming?475-distance:85+distance;
      const merchant=incoming?82:478;
      box(ctx,'#785431',0,134,560,12);
      box(ctx,'#c89552',0,134,560,2);
      actor(ctx,state,id,merchant,134,t,{person:c,left:!incoming,size:94});
      ctx.save();
      ctx.translate(Math.round(cartX),134);
      ctx.scale(2.35,2.35);
      caravan(ctx,distance/2.35,cargoOf(d?.resource),incoming!==!!retreat);
      ctx.restore();
      if(progress===1&&!failed){
        const hue=d?.gold?'#ffd960':'#8cfff3';
        sparks(ctx,merchant,68,t,hue,21);
        if(d?.gold)for(let i=0;i<5;i++){
          const f=clamp((t-2.5-i*.1)/.85);
          if(f<=0||f>=1)continue;
          const x=merchant+(cartX-merchant)*f,y=78-35*Math.sin(f*Math.PI);
          box(ctx,'#a86118',x-4,y-4,9,10);
          box(ctx,gold,x-3,y-4,7,8);
          box(ctx,'#fff7b2',x-2,y-3,2,4);
        }
      }
      return;
    }
    const u=clamp(t/1.55), v=clamp((t-1.68)/1.32);
    const x=64+u*191-(failed?150*v:0);
    const moving=u<1||(failed&&v>0&&v<1);
    const hero=(px=x,py=134)=>actor(ctx,state,id,px,py,t,{person:c,walk:moving,left:failed&&v>0,size:87});
    if(failed&&u>.65) {
      ctx.save();
      ctx.globalAlpha=.25*clamp((u-.65)*4);
      box(ctx,'#930e26',0,0,560,158);
      ctx.restore();
    }
    if(kind==='season') {
      const season=String(d?.newSeason);
      const winter=season==='Winter';
      if (season==='Spring') box(ctx,'#dfeffa',0,124+u*34,560,34);
      if (season==='Autumn') {ctx.save();ctx.globalAlpha=.22;box(ctx,'#ba4118',0,0,560,158);ctx.restore();}
      for(let i=0;i<12;i++) {
        const y=89+(i%3)*16;
        box(ctx,'#663f25',i*50+6,y-30,6,36);
        for(let j=0;j<22;j++) {
          const col=winter?'#e1f3ff':season==='Spring'?'#9bc547':season==='Autumn'?i%2?'#e28d31':'#bf512c':'#468848';
          box(ctx,col,i*50+7-j,y-54+j*2,2*j+2,2);
        }
      }
      if(winter) box(ctx,'#e4f2ff',0,158-37*u,560,37);
      if(season==='Spring') for(let i=0;i<80;i++) box(ctx,i%2?'#ffe992':'#ffa6c8',i*71%560,124+i*13%32,3,Math.max(1,u*4));
      seasonalAir(ctx,season,t);
      return;
    }
    if(kind==='capture'||kind==='construction') {
      const owner=String(d?.previousOwner ?? id);
      const size=PC_SIZES.includes(d?.size as PcSize)?d?.size as PcSize:'town';
      const destroy=d?.destroyed===true;
      const fort=FORTIFICATIONS.includes(d?.fortification as Fortification)?d?.fortification as Fortification:'none';
      const pc=pcSprite(size,fort,color,false,80,pcArchitecture(state.scenarioId,owner));
      ctx.save();
      ctx.beginPath();ctx.rect(0,0,560,134);ctx.clip();
      drawSprite(ctx,pc,346,75+(destroy?v*120:0),82);
      ctx.restore();
      if(kind==='capture') {
        if(!destroy && fort!=='none') {
          box(ctx,ink,331,102,30,30);
          for(let j=0;j<7;j++) box(ctx,'#b49763',333+j*4,102,2,Math.round((1-v)*29));
        }
        if(u<1) standard(ctx,434,85+u*36,t,state.nations[owner]?.color ?? '#766c69');
        if(destroy&&u>.6) for(let j=0;j<13;j++) {
          box(ctx,'#4c3640',275+j*11,123+j%4*3,15,12);
          flame(ctx,280+j*11,130,t+j,2+Math.sin(j)*1.3);
        }
        if(!destroy&&v>0) standard(ctx,434,124-v*56,t,state.nations[String(d?.taker)]?.color ?? color);
        for(let j=0;j<5;j++) {
          const enter=destroy?0:clamp(v*1.6-j*.13);
          actor(ctx,state,String(d?.taker ?? id),30+u*230-j*24+enter*(316-230+j*24),137-10*enter,t+j,
            {banner:j===0,walk:u<1 || (enter>0&&enter<1),size:53-20*enter});
        }
      } else {
        hero();
        for(let j=0;j<4;j++) box(ctx,'#71452c',279+j*28,62,4,69);
        for(let j=0;j<3;j++) box(ctx,'#ca965f',269,67+j*24,116,4);
        if(!failed) sparks(ctx,282,95,t);
      }
      return;
    }
    if(stealth) {
      if(town) town.paint(ctx,t,0,560,20); else ctx.drawImage(night,0,0);
      rampart(ctx);
      const px=40+u*277-v*249;
      actor(ctx,state,id,px,132,t,{hood:true,size:78,walk:moving||v<1,left:v>0});
      if(kind==='theft') {
        chest(ctx,370,132,!failed&&u===1);
        if(!failed&&v>0) {box(ctx,gold,px+12,109,14,16);sparks(ctx,px+16,107,t,gold,12);}
      } else if(code.startsWith('sabotage')) {
        if(!failed&&v>0) flame(ctx,358,125,t,4);
      } else if(failed||kind==='kidnap'||v<.35) {
        actor(ctx,state,'',355-(kind==='kidnap'&&!failed?249*v:0),132,t,{left:true,walk:kind==='kidnap'&&v>0});
      }
      if(failed&&u>.65) {box(ctx,'#ff6441',349,48,6,18);box(ctx,'#ff6441',349,70,6,6);}
      if(!failed&&u===1&&v<.4) {
        if(code==='assassinate') {
          ctx.save();ctx.translate(px+10,107);ctx.rotate(.2+v*5);
          box(ctx,'#fff2d6',0,-32,4,32);box(ctx,gold,-5,-5,13,4);ctx.restore();
        }
        sparks(ctx,336,99,t);
      }
      return;
    }
    if(prison) {
      for(const x of SCONCES) flame(ctx,x,68,t,2);
      const escape=kind==='escape'&&!failed;
      actor(ctx,state,'',395+Math.sin(t)*14,132,t,{size:66,left:true});
      if(escape) actor(ctx,state,id,278-245*v,132,t,{person:c,left:true,walk:v>0});
      else if(failed||v<.5) actor(ctx,state,'',323,132,t,{left:true});
      place(ctx,barsProp(),300+v*Number(escape)*97,150);
      if(!escape) hero();
      if(kind==='execution'&&!failed&&v>.25) box(ctx,'#180f1dcc',0,0,560,158);
      return;
    }
    if(kind==='diplomacy') {
      const committed=d?.committed ?? d?.side;
      actor(ctx,state,target,374,105,t,{left:true,size:80});
      hero(x+u*66);
      if(u===1&&!failed) {box(ctx,'#dda673',336,91,23,5);sparks(ctx,349,86,t,gold,12);}
      if(committed&&v>0) standard(ctx,422,104-32*v,t,committed==='dark'?'#ae2134':'#3e90e4');
      return;
    }
    if(kind==='recruit'||kind==='training'||kind==='influence'||kind==='hero') {
      const pledge=kind==='hero';
      const recruit=typeof d?.newCharacterId==='string' ? state.characters[d.newCharacterId] : undefined;
      if(pledge) drawSprite(ctx,pcSprite('village','none',color,false,64,pcArchitecture(state.scenarioId,id)),374,69,76);
      for(let i=0;i<(pledge?1:7);i++) {
        const enlisted=!failed && v>i*.1;
        const px=pledge?380-u*79:310+i*30+(1-u)*40+(failed?v*115:0);
        actor(ctx,state,enlisted?id:'',px,125+i%2*15-(enlisted?Math.abs(Math.sin(t*6+i))*7:0),t+i,
          {person:recruit,left:!failed||v===0,walk:u<1,banner:enlisted&&(pledge||i===0),size:pledge?86:46});
      }
      hero(x-45);
      if(v>0&&!failed) sparks(ctx,287,78,t);
      return;
    }
    // Guard Location: the population centre being guarded stands behind the guard
    const guarded=code==='guard' ? state.pcs[state.hexes[hex ?? '']?.pcId ?? ''] : undefined;
    if(guarded) drawSprite(ctx,pcSprite(guarded.size,guarded.fortification,state.nations[guarded.nationId ?? '']?.color ?? '#aa8050',
      guarded.capital,64,pcArchitecture(state.scenarioId,guarded.nationId)),392,72,82);
    hero();
    if(kind==='treasure') {
      chest(ctx,340,132,u===1&&!failed);
      if(u===1&&!failed) {
        box(ctx,'#56eacf',333,102-35*v,14,14);
        sparks(ctx,340,102-35*v,t);
      }
    } else if(guarded) {
      if(u===1&&!failed) sparks(ctx,x+30,92,t,gold,14);
    } else if(kind==='scout') {
      if(u===1) for(let i=0;i<4;i++) box(ctx,gold,265+i*19,102-i*8,12,2);
      // Found units appear one after another on the far side, facing the scout.
      shown.forEach((f,i)=>{
        const age=v-i*.62/shown.length;
        if(u<1 || age<0) return;
        const cols=Math.min(6,shown.length);
        const px=324+i%cols*Math.min(58,204/Math.max(1,cols-1)), py=shown.length>6 ? (i<6?91:144) : 133;
        actor(ctx,state,f.nation,px,py,t+i,{left:true,banner:f.army,size:cols>4?48:f.army?72:60,...(f.person?{person:f.person}:{})});
        if(age<.15) sparks(ctx,px,py-40,t,gold,10);
      });
      if(u===1 && found.length>shown.length) box(ctx,gold,540,92,6,6);
    } else {
      const hue=failed?'#ef6040':'#72faff';
      sparks(ctx,x+25,95,t,hue,12+u*12);
      if(u===1&&!failed) {
        sparks(ctx,280+v*143,95-Math.sin(v*Math.PI)*46,t,hue,12+v*33);
        if(v>.75) sparks(ctx,423,99,t,'#e199ff',36);
      }
    }
  }).canvas;
}

export function animationPanel(state: GameState) {
  const selector=h('select','input');
  selector.add(new Option('Use device setting','system'));
  selector.add(new Option('On','on'));
  selector.add(new Option('Reduced','off'));
  selector.value=motion.mode;
  const status=h('small','');
  function update() {
    status.textContent=motion.matches ? 'Reduced motion is active. Choose On to animate the map and scenes.' : 'Map and scene animations are on.';
  }
  selector.onchange=()=>{ motion.set(selector.value); update(); };
  update();
  const person=Object.values(state.characters).find(c=>c.nationId===state.playerNationId);
  const stage=h('div','');
  const choices=h('div','preview-choices');
  const examples: [string, Partial<ResultSource>][]=[
    ['Spellcasting',{orderCode:'cast_spell'}],
    ['Dragon',{data:{sceneStage:'dragon',sceneTitle:'Dragon'}}],
    ['Treasure',{data:{find:'artifact'}}],
    ['Siege',{data:{pcFall:true}}],
    ['Caravan',{orderCode:'nation_sell',data:{resource:'timber',gold:500}}],
  ];
  for(const [label,event] of examples) {
    const show=()=>{
      const scene=film(state,{text:label,characterId:person?.id,hexes:person?[person.hex]:[],...event});
      stage.replaceChildren(scene);
      for(const child of choices.children) child.classList.toggle('primary',child===choice);
    };
    const choice=button(label,'btn',show);
    choices.append(choice);
    if(!stage.childElementCount) show();
  }
  return h('div','atlas-settings',h('h3','','Scene previews'),stage,choices,
    h('label','playback-options',h('strong','','Motion'),selector,status),playbackOptions());
}

export function playbackOptions() {
  const select=h('select','input');
  for(const mode of ['cinematic','standard','fast'] as const) select.add(new Option(mode[0]!.toUpperCase()+mode.slice(1),mode));
  select.value=playback();
  select.onchange=()=>setPlayback(select.value as Playback);
  return h('label','playback-options',h('strong','','Turn playback'),select,
    h('small','','Cinematic plays all illustrated results. Standard highlights major events. Fast goes straight to the next turn. Replay events from Dispatches.'));
}

// A native dialog also works above the modal map playback and report viewer.
export function watchStory(state:GameState,e:ResultSource,auto=false):Promise<boolean> {
  let finish: (all:boolean)=>void;
  const scene=film(state,e);
  const title=String(e.data?.sceneTitle ?? e.data?.newSeason ?? (e.data?.escaped?'Escape':
    e.data?.pcFall?(e.data.destroyed?'Settlement razed':'Settlement captured'):resultLine(e).title));
  const close=button(auto?'Next':'Close','btn primary',()=>finish(false));
  const replay=button('Replay','btn',()=>{
    clearTimeout(timer);
    paused=false;
    hold.textContent='Pause';
    scene.replayStory();
    schedule();
  });
  const skip=button('Skip all','btn',()=>finish(true));
  const hold=button('Pause','btn',()=>{
    clearTimeout(timer);
    paused=!paused;
    scene.pauseStory(paused);
    hold.textContent=paused?'Resume':'Pause';
    if(!paused) schedule();
  });
  const summary = peopleSummary(e);
  const dialog=h('dialog','story-dialog',h('h2','',title),scene,summary ? h('strong','',summary) : null,h('p','',e.text),
    h('footer','',auto?skip:null,auto?hold:null,replay,close));
  dialog.setAttribute('aria-label',title);
  let timer=0, paused=false;
  function schedule() {
    if(auto&&!paused) timer=window.setTimeout(()=>finish(false),Math.min(9000,Math.max(4100,e.text.length*41)));
  }
  return new Promise(resolve=>{
    function key(ev:KeyboardEvent) {
      if(!dialog.open) return;
      ev.stopImmediatePropagation();
      if(ev.key==='Escape') {ev.preventDefault();finish(false);}
    }
    finish=all=>{
      clearTimeout(timer);
      window.removeEventListener('keydown',key,true);
      dialog.close();dialog.remove();resolve(all);
    };
    document.body.append(dialog);
    dialog.addEventListener('cancel',ev=>{ev.preventDefault();finish(false);});
    dialog.showModal();
    close.focus();
    window.addEventListener('keydown',key,true);
    schedule();
  });
}
