import { dockSprite } from '../pixelArt/docks';
import { characterSetting } from '../logic/characterSetting';
import { vista } from '../pixelArt/vistas';
import { motion } from '../logic/motion';
import { calendar, climateAt } from '../../engine/calendar';
import { isWater, TROOP_TYPES, type Army, type Character, type GameState, type Terrain } from '../../engine/types';
import { healthBar } from './widgets';
import { characterPill } from './pillPicker';
import { armySide, TROOP_LABELS } from '../logic/nation';
import { armySprite, characterSprite, drawSprite, walkFrames, orderedPose, idlePose, pcArchitecture, pcSprite, shipSprite, unitLook } from '../map/sprites';
import { icon, PC_SIZE_ICONS } from '../icons';
import { PC_SIZE_LABELS, terrainArtFor } from '../map/theme';
import type { KnownPc } from '../map/renderer';
import { h } from './dom';
import { box, landscape, surface } from './landscape';
import './scenery.css';

type Brush = CanvasRenderingContext2D;
export type Painter = (ctx: Brush, seconds: number) => void;
export const clamp = (x: number) => Math.min(1, Math.max(0, x));
const gold = '#ffdb76', ink = '#231828';


// Keep each scene on its own clock and stop when its panel is removed.
export function panorama(label: string, draw: Painter, still = 2.8) {
  const ctx = surface(), canvas = ctx.canvas;
  canvas.className = 'story-canvas';
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',label);
  let frozen = motion.matches;
  let last = 0, elapsed = 0, playing = true;
  function paint(t: number) {
    ctx.save();
    draw(ctx,t);
    ctx.restore();
  }
  function tick(now: number) {
    if (!canvas.isConnected) return;
    if (motion.matches) {
      if (!frozen) paint(still);
      frozen = true;
      setTimeout(() => requestAnimationFrame(tick), 250);
      return;
    }
    frozen = false;
    if (now-last >= 50) {
      if (playing && !document.hidden && canvas.getClientRects().length) {
        elapsed += Math.min(100,now-last);
        paint(elapsed/1000);
      }
      last = now;
    }
    requestAnimationFrame(tick);
  }
  paint(motion.matches ? still : 0);
  requestAnimationFrame(tick);
  const controlled = Object.assign(canvas, {
    pauseStory: (value: boolean) => { playing = !value; },
    replayStory: () => { elapsed = 0; playing = true; paint(motion.matches ? still : 0); },
  });
  return { canvas: controlled };
}

export function setting(state: GameState, hex?: string, fallback: Terrain = 'plains') {
  const tile = hex ? state.hexes[hex] : undefined;
  return landscape(tile ? terrainArtFor(state.scenarioId,tile) : fallback, hex ?? 'court');
}

export function actor(ctx: Brush, state: GameState, id: string, x: number, y: number, t: number,
  opts: { ordered?: boolean; person?: Character | undefined; walk?: boolean; left?: boolean; size?: number; banner?: boolean; hood?: boolean } = {}) {
  const color = state.nations[id]?.color ?? '#956139';
  const look = opts.hood ? 'shade' : unitLook(id,state.scenarioId,opts.person);
  const pose = opts.ordered ? orderedPose(motion.matches ? 0 : 1+Math.floor(t*4)) : opts.walk ? walkFrames[Math.floor(t*14)%walkFrames.length]! : idlePose(Math.floor(t*5),opts.person?.id ?? String(y));
  const sprite = opts.banner ? armySprite(color,armySide(state,id),look,pose) : characterSprite(color,look,pose);
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  if (opts.left) ctx.scale(-1,1);
  drawSprite(ctx,sprite,0,0,opts.size ?? 69);
  ctx.restore();
}

export function sparks(ctx: Brush, x:number, y:number, t:number, color = gold, range = 28) {
  for (let i=0;i<13;i++) {
    const age = (t*1.35+i*.389)%1;
    const dx = x+Math.sin(i*17+t)*range*age;
    const dy = y+Math.cos(i*17+t)*range*age-age*13;
    box(ctx,color,dx-2,dy,5,1);
    box(ctx,color,dx,dy-2,1,5);
    box(ctx,'#fffada',dx,dy,1,1);
  }
}

function smoke(ctx: Brush,x:number,y:number,t:number) {
  ctx.save();
  for(let i=0;i<9;i++) {
    const f = (t*.35+i/9)%1;
    ctx.globalAlpha = .65*(1-f);
    box(ctx,'#efe6cb',x+f*21+Math.sin(7*f)*3,y-f*35,3+6*f,3+6*f);
  }
  ctx.restore();
}

export function flame(ctx: Brush,x:number,y:number,t:number,scale=1) {
  for(let j=0;j<7;j++) {
    const height = scale*(3+Math.sin(t*13+j*3)*2+6-Math.abs(j-3)*2);
    box(ctx,'#f05a20',x+(j-3)*scale,y-height,scale,height);
    box(ctx,'#ffcb46',x+(j-3)*scale,y-height*.56,scale,height*.56);
  }
}

export function standard(ctx: Brush,x:number,y:number,t:number,color:string) {
  box(ctx,ink,x-1,y-40,4,42);
  box(ctx,gold,x,y-42,2,43);
  for(let i=0;i<29;i++) {
    const top = y-40+Math.sin(i*.22-t*4)*2;
    const h = 16-Math.max(0,i-20);
    box(ctx,ink,x+2+i,top,1,h+2);
    box(ctx,color,x+2+i,top+1,1,h);
    box(ctx,gold,x+2+i,top+2,1,1);
  }
}

// A long tail, jointed wings and a fire-lit jaw, also used over known dragon sites.
export function dragon(ctx: Brush,x:number,y:number,t:number,scale=1) {
  ctx.save();
  ctx.translate(Math.round(x),Math.round(y));
  ctx.scale(scale,scale);
  const flap = Math.sin(t*4);
  for(let i=0;i<52;i++) box(ctx,'#511b27',i,-10+i*.18+Math.sin(i*.13+t*3)*3,2,Math.max(1,10-i*.2));
  for (const dir of [-1,1]) {
    for(let i=0;i<34;i++) {
      const top = -14-Math.sin(i*.063)*24+flap*i*.44;
      const bottom = -7-i*.3+Math.sin(i*.49)*4+flap*i*.32;
      box(ctx,'#36172a',dir*i,top,2,bottom-top);
      if (i%10>1) box(ctx,dir>0?'#ab3136':'#702335',dir*i,top+2,1,bottom-top-4);
    }
  }
  for(let i=-19;i<=19;i++) {
    const h=Math.round(Math.sqrt(361-i*i)*.56);
    box(ctx,'#391324',i,-9-h,1,2*h+1);
    box(ctx,'#a3312c',i,-8-h,1,Math.max(1,2*h-3));
    if(i%4===0) box(ctx,'#591928',i,-11-h,2,4);
    if(h>4) box(ctx,'#f29643',i,-11+h,1,2);
  }
  for(let i=0;i<18;i++) {
    const x=-14-i+Math.sin(i*.22)*3;
    box(ctx,'#52142a',x-5,-9-i,12,2);
    box(ctx,'#bb392a',x-4,-9-i,8,2);
    box(ctx,'#f19953',x-4,-9-i,2,1);
  }
  for(let i=0;i<9;i++) {
    box(ctx,'#ffb457',-27+i,-28-i*.65,2,2);
    box(ctx,'#57182b',-38+i,-26,2,9);
  }
  box(ctx,'#9b2729',-39,-25,15,7);
  box(ctx,'#641b29',-44,-22,13,6);
  box(ctx,'#ffc347',-35,-25,5,2);
  box(ctx,'#22101b',-34,-25,1,2);
  box(ctx,'#180b18',-42,-21,2,1);
  box(ctx,'#f9dfa2',-41,-16,2,3);
  for(const dx of [-13,6]) {
    box(ctx,'#401627',dx,-5,6,9);
    box(ctx,'#501728',dx-4,2,9,3);
    box(ctx,'#ffd77c',dx-5,4,3,1);
  }
  if (t%4>2.9) {
    for(let i=0;i<30;i++) {
      const y=-15+Math.sin(t*24+i*.23)*2+i*.34;
      box(ctx,'#fe6a20',-42-i,y,2,2+i*.16);
      box(ctx,'#ffe16a',-42-i,y+1,1,2);
    }
  }
  ctx.restore();
}

export function seasonalAir(ctx: Brush,season:string,t:number) {
  if (season==='Summer') {
    ctx.save();
    ctx.globalAlpha=.08+.035*Math.sin(t);
    box(ctx,'#ffbf35',0,0,560,158);
    ctx.restore();
    for(let j=0;j<5;j++) {
      const x=(t*24+j*16)%620-30, y=27+Math.sin(j)*8;
      box(ctx,ink,x,y,3,1);
      box(ctx,ink,x+3,y+Math.sin(t*5+j)*2,3,1);
    }
    return;
  }
  const winter=season==='Winter', spring=season==='Spring';
  for(let i=0;i<(winter?86:34);i++) {
    const x=(i*127+14*t+8*Math.sin(i+3*t))%560;
    const y=(i*53+t*(winter?25:16))%158;
    box(ctx,winter?'#f8feff':spring?'#ffced2':i%2?'#e96e2a':'#ffb235',x,y,i%3+1,2);
  }
}

type Mark = (label:string,x:number,feet:number,width:number,height:number)=>void;

/** Match the canvas drawing order so the frontmost figure gets the tooltip. */
function inspectedScene(label:string, paint:(ctx:Brush,t:number,mark:Mark)=>void) {
  const wrap=h('div','scene-inspection');
  const targets:HTMLElement[]=[];
  let index=0;
  const mark:Mark=(text,x,y,w,height)=>{
    let target=targets[index++];
    if(!target) {
      target=h('span','scene-target');
      target.title=text;
      target.setAttribute('aria-label',text);
      target.setAttribute('role','img');
      targets.push(target);
      wrap.append(target);
    }
    const bounds='left:'+(x-w/2)/5.6+'%;top:'+(y-height)/1.58+'%;width:'+w/5.6+'%;height:'+height/1.58+'%';
    if(target.dataset.bounds!==bounds) {
      target.dataset.bounds=bounds;
      target.style.cssText=bounds;
    }
  };
  const scene=panorama(label,(ctx,t)=>{
    index=0;
    paint(ctx,t,mark);
  });
  wrap.prepend(scene.canvas);
  return wrap;
}

export function settlementScene(state:GameState, pc:KnownPc, hex:string) {
  const base=setting(state,hex);
  const owner=pc.ownerKnown ? pc.nationId : null;
  const color=state.nations[owner ?? '']?.color ?? '#92773b';
  const style=pcArchitecture(state.scenarioId,owner);
  const site=pcSprite(pc.size,pc.fortification,color,pc.capital,80,style);
  const building=owner===state.playerNationId && state.pendingOrders.some(o =>
    ['improve_pc','fortify_pc','build_ships'].includes(o.code) && state.characters[o.characterId]?.hex===hex);
  const season=calendar(state).season;
  const rank=['camp','village','town','major_town','city'].indexOf(pc.size);
  const siteName=[pc.name,pc.size.replace('_',' '),pc.fortification==='none'?'':pc.fortification,
    pc.capital?'Capital':'',pc.live?'':'Last known'].filter(Boolean).join(' / ');
  const flag=owner ? state.nations[owner]?.name ?? 'Standard' : 'Settlement standard';
  const view=vista(pc.name,state.scenarioId,owner,color,pc.size,pc.fortification);
  if(view)return inspectedScene(pc.name+' settlement',(ctx,t,mark)=>{
    view.paint(ctx,t);
    mark(siteName,280,149,360,137);
    for(const [name,x,y,w,height] of view.features) mark(name+' / '+pc.name,x,y,w,height);
    if(pc.docks) mark(pc.docks,108,122,115,91);
    if(building) mark('Construction',370,115,50,59);
    if(pc.docks) drawSprite(ctx,dockSprite(pc.docks,Math.floor(t*3)),108,102,84);
    if(view.lake){
      if(view.n===2) mark("Resident",228+Math.sin(t*.6)*19,110,19,21);
      if(view.n===2)actor(ctx,state,owner??'',228+Math.sin(t*.6)*19,110,t,{size:21,walk:true,left:Math.cos(t*.6)<0})
    }else if(!view.mounted){
      const pathY=view.n===1||view.n===10?112:139
      for(let i=0;i<3;i++){
        const phase=t*.53+i*2.1
        mark('Patrol',280+Math.sin(phase)*(view.fire?40:76),pathY+i*3,20,24);
        actor(ctx,state,owner??'',280+Math.sin(phase)*(view.fire?40:76),pathY+i*3,t+i,{size:24,walk:true,left:Math.cos(phase)<0})
      }
    }
    if(building){for(let j=0;j<4;j++)box(ctx,'#905435',352+12*j,61,3,52);sparks(ctx,366,80,t,gold,10)}
  });
  const snow=season==='Winter' && ['Polar','Severe','Cold','Cool'].includes(climateAt(state,state.hexes[hex]!).name);
  return inspectedScene(pc.name+' settlement', (ctx,t,mark)=>{
    ctx.drawImage(base,0,0);
    if (snow) box(ctx,'#d7e1df',0,92,560,66);
    if (pc.docks) {
      for(let y=83;y<158;y++){
        const shore=Math.round(150+Math.sin(y*.12)*7+(y-83)*.22);
        box(ctx,'#b89557',0,y,shore+5,1);
        box(ctx,'#377d97',0,y,shore,1);
        box(ctx,'#a4e7e1',shore-3,y,3,1);
      }
      for(let j=0;j<25;j++) box(ctx,'#a4e7e1',(j*37+t*12)%156,86+j*13%70,9,1);
      mark('Transport ship',75+Math.sin(t*.6)*33,126,76,61);
      mark(pc.docks,132,119,78,68);
      drawSprite(ctx,shipSprite(color,false,true,Math.floor(t*5)%4),75+Math.sin(t*.6)*33,117,59);
      drawSprite(ctx,dockSprite(pc.docks,Math.floor(t*3)),132,105,78);
    }
    for(let i=0;i<rank;i++) {
      const x=i%2 ? (pc.docks ? 213 : 168)-i*9 : 385+i*33;
      mark('Outlying buildings',x,107,65,57);
      drawSprite(ctx,pcSprite('camp','none',color,false,40,style),x,82+(i%2)*8,43);
    }
    mark(siteName,278,117,131,110);
    mark(flag,381,99,36,47);
    if(building) mark('Construction',430,118,62,69);
    drawSprite(ctx,site,278,75,79);
    smoke(ctx,268,67-rank*9,t);
    standard(ctx,366,97,t,color);
    if (building) {
      for(let i=0;i<4;i++) box(ctx,'#5e3a22',404+i*16,50,3,65);
      for(let i=0;i<4;i++) box(ctx,'#d29d58',400,53+i*17,60,3);
      if(t%1<.35) sparks(ctx,430,77,t,gold,10);
    }
    for(let i=0;i<=rank+2;i++) {
      const wave=Math.sin(t*(.37+i*.035)+i*4.2);
      mark('Resident',287+wave*(pc.docks?97:185),122+i%3*12,25,31+i%3*6);
      actor(ctx,state,owner ?? '',287+wave*(pc.docks?97:185),122+i%3*12,t+i,{size:31+i%3*6,left:Math.cos(t*(.37+i*.035)+i*4.2)<0,walk:true});
    }
    if (pc.fortification!=='none') for(const x of [198,358]) {
      mark('Gate guard',x,127,33,44);
      actor(ctx,state,owner ?? '',x,127,t,{size:44,left:x>300});
      flame(ctx,x+13,113,t);
    }
    if (season!=='Winter'||snow) seasonalAir(ctx,season,t);
  });
}

function tent(ctx:Brush,x:number,y:number,color:string) {
  for(let i=0;i<30;i++) {
    box(ctx,ink,x-i,y-30+i,2*i+1,1);
    box(ctx,'#d9b677',x-i+2,y-30+i,Math.max(1,i-2),1);
    box(ctx,color,x,y-30+i,Math.max(1,i-1),1);
    if(i>11) box(ctx,ink,x-(i-11)*.4,y-30+i,(i-11)*.8,1);
  }
}

function mount(ctx:Brush,x:number,y:number,t:number) {
  const coat='#863c22';
  for (const d of [-14,-8,8,14]) box(ctx,'#452126',x+d,y-15,4,15);
  box(ctx,coat,x-18,y-25,37,15);
  box(ctx,'#352025',x-6,y-26,15,12);
  box(ctx,coat,x+12,y-33,9,18);
  const nod=Math.round(Math.sin(t*3)*3);
  box(ctx,coat,x+15,y-37+nod,17,11);
  box(ctx,ink,x+20,y-35+nod,2,2);
  box(ctx,ink,x+11,y-36,4,13);
}

export function armyScene(state:GameState,a:Army,pc:KnownPc|null) {
  const base=setting(state,a.hex), color=state.nations[a.nationId]!.color;
  const owner=pc?.ownerKnown ? pc.nationId : null;
  const paintColor=state.nations[owner ?? '']?.color ?? '#92773b';
  const siteName=pc ? [pc.name,PC_SIZE_LABELS[pc.size],pc.capital?'Capital':'',pc.live?'':'Last known'].filter(Boolean).join(' / ') : '';
  const view=pc && vista(pc.name,state.scenarioId,owner,paintColor,pc.size,pc.fortification);
  // Keep the formation on the near bank in riverside and lakeside vistas.
  const bank=view && (view.lake || view.n===1 || view.n===10) ? surface() : null;
  if(bank) {
    for(let x=0;x<560;x++) {
      const y=118+Math.round(4*Math.sin(x*.038)+2*Math.sin(x*.12));
      box(bank,'#e1c590',x,y-2,1,3);
      bank.drawImage(base,x,y,1,158-y,x,y,1,158-y);
    }
  }
  const site=pc && !view && pcSprite(pc.size,pc.fortification,paintColor,pc.capital,80,pcArchitecture(state.scenarioId,owner));
  const troops=TROOP_TYPES.filter(k=>a.troops[k]?.count);
  const total=troops.reduce((s,k)=>s+a.troops[k]!.count,0);
  const campSize=Math.min(8,Math.ceil(Math.sqrt(total)/7));
  const crew=Object.values(state.characters).filter(c=>c.armyId===a.id && c.status!=='dead');
  const commander=state.characters[a.commanderId];
  if(commander && !crew.includes(commander)) crew.unshift(commander);
  const officers=crew.filter(c=>c!==commander);
  // Two staggered wings with a clear foreground for the commander.
  const count=Math.min(total,36,Math.max(troops.length,Math.ceil(Math.sqrt(total)*.8)));
  const ranks=Math.ceil(count/12);
  const sea=isWater(state.hexes[a.hex]?.terrain);
  const tired=a.food<=0 || a.morale<35;
  const labels=troops.map(type=>{
    const name=state.nations[a.nationId]?.troopNames?.[type] || TROOP_LABELS[type];
    return name+' / '+a.troops[type]!.count.toLocaleString()+' troops';
  });
  const scene=inspectedScene(pc?a.name+' at '+pc.name:a.name,(ctx,t,mark)=>{
    if(view) view.paint(ctx,t);
    else ctx.drawImage(base,0,0);
    if(pc) {
      if(site) drawSprite(ctx,site,280,61,83);
      mark(siteName,280,113,view?270:148,112);
      if(pc.docks) {
        drawSprite(ctx,dockSprite(pc.docks,Math.floor(t*3)),108,102,84);
        mark(pc.docks+' / '+pc.name,108,113,95,65);
      }
    } else for(let i=0;i<campSize;i++) {
      const x=280+(i-(campSize-1)/2)*64;
      mark(sea?(a.navy?.warships?'Warship':'Transport ship'):'Camp tent',x,94,60,37);
      if(sea) drawSprite(ctx,shipSprite(color,!!a.navy?.warships,true,Math.floor(t*4+i)%4),x,89,55);
      else tent(ctx,x,88+i%2*4,color);
    }
    if(bank) ctx.drawImage(bank.canvas,0,0);
    if (sea) box(ctx,'#754124',0,117,560,41);
    if(a.dragon) mark('Dragon',400+Math.sin(t*.6)*100,78+Math.cos(t*2)*6,91,67);
    if(a.dragon) dragon(ctx,400+Math.sin(t*.6)*100,43+Math.cos(t*2)*6,t,.86);
    if(!sea && (a.troops.heavyCav?.count || a.troops.lightCav?.count)) { mount(ctx,465,109,t); mark('Cavalry mount',471,109,53,38); }
    if(!sea && !pc) { mark('Campfire',332,134,25,37); smoke(ctx,332,120,t); flame(ctx,332,132,t,1.6); }
    for(let row=0;row<ranks;row++) for(let i=row;i<count;i+=ranks) {
      const slot=Math.floor(i/ranks);
      const side=slot%2 ? 1 : -1;
      const x=280+side*(85+Math.floor(slot/2)*32+(ranks-row-1)*9);
      const y=(sea || pc?131:120)-(ranks-row-1)*16;
      const size=54-(ranks-row-1)*7;
      const type=troops[i%troops.length];
      mark(labels[i%labels.length]!,x,y,32,size);
      actor(ctx,state,a.nationId,x,y,t+i,{size,left:side>0,banner:slot<2 && row===0 && count>=6});
      if(type==='archers') {
        ctx.strokeStyle=gold;
        ctx.lineWidth=2;
        ctx.beginPath();
        ctx.moveTo(x-side*14,y-28);
        ctx.quadraticCurveTo(x-side*25,y-17,x-side*14,y-6);
        ctx.stroke();
      }
    }
    officers.forEach((c,i)=>{
      const side=i%2 ? 1 : -1;
      const x=280+side*(60+Math.floor(i/2)*Math.min(49,184/Math.max(1,Math.ceil(officers.length/2)-1)));
      mark(c.name+' / '+c.health+' HP',x,151,46,57);
      actor(ctx,state,c.nationId,x,151,t+i,{person:c,left:side>0,size:57});
      if(c.health<60) {box(ctx,'#fff1da',x-6,129,13,5);box(ctx,'#c73627',x-1,128,3,7);}
    });
    if(commander) {
      mark(commander.name+' / Commander / '+commander.health+' HP',280,153,75,101);
      actor(ctx,state,commander.nationId,280,153,t,{person:commander,banner:true,size:92});
      if(commander.health<60) {box(ctx,'#fff1da',274,123,13,5);box(ctx,'#c73627',279,122,3,7);}
    }
    if(tired) {ctx.globalAlpha=.27;box(ctx,'#2d2047',0,0,560,158);}
  });
  const roster=[...(commander?[commander]:[]),...officers].map(c=>{
    const pill=characterPill(state,c,state.playerNationId);
    if(c===commander) pill.append(h('small','','Commander'));
    pill.append(healthBar(c.health));
    pill.tabIndex=0;
    return pill;
  });
  const stat=(glyph:'army'|'flag'|'food',label:string,value:number)=>{
    const text=value.toLocaleString();
    return Object.assign(h('span','army-stat',icon(glyph),text),{title:label+' '+text});
  };
  if(pc) roster.push(Object.assign(h('span','pp-pill',icon(PC_SIZE_ICONS[pc.size],'sm'),pc.name),{title:siteName}));
  return h('div','living-inspection',scene,h('div','scene-roster',...roster),
    h('div','army-summary',stat('army','Troops',total),stat('flag','Morale',a.morale),stat('food','Food',a.food),
      tired ? h('span','',pc?'Resting at '+pc.name:sea?'Resting aboard':'Resting in camp') : null),
  );
}

export function chest(ctx:Brush,x:number,y:number,open:boolean) {
  box(ctx,ink,x-16,y-18,32,19);
  box(ctx,'#9b532b',x-14,y-16,28,15);
  for (const i of [-11,8]) box(ctx,gold,x+i,y-16,3,16);
  box(ctx,ink,x-15,y-11,30,2);
  box(ctx,gold,x-3,y-13,6,6);
  if(open) {
    box(ctx,'#542a1e',x-16,y-28,32,12);
    box(ctx,gold,x-16,y-18,32,6);
    box(ctx,'#fff6b8',x-8,y-20,13,3);
  }
}

export function hall(state:GameState,nation:string,prison=false,council=false) {
  const style=pcArchitecture(state.scenarioId,nation);
  const elven=style==='elven'||style==='woodland', dark=style==='mordor'||style==='isengard';
  const dwarven=style==='dwarven', timber=style==='woodmen'||style==='rohan'||style==='eothraim';
  const cloth=state.nations[nation]?.color ?? '#893232';
  const wall=prison?'#333546':dark?'#4b2940':elven?'#265458':dwarven?'#414459':timber?'#714328':'#775457';
  const ctx=surface();
  box(ctx,wall,0,0,560,158);
  for(let j=0;j<10;j++) for(let i=0;i<15;i++) {
    const x=i*41-j%2*20, y=j*12;
    box(ctx,'#100d2738',x,y,40,11);
    box(ctx,'#ffffff11',x,y,40,1);
  }
  for(const x of council ? [21,131,241,351,461] : [38,139,260,381,482]) {
    box(ctx,ink,x,6,40,87);
    for(let i=0;i<20;i++) box(ctx,ink,x+i,6-i*.65,40-2*i,2);
    if(!prison) {
      box(ctx,cloth,x+6,0,28,66);
      for(let j=0;j<14;j++) box(ctx,cloth,x+6+j,66+j,28-2*j,1);
      box(ctx,gold,x+8,0,1,63);
      box(ctx,gold,x+31,0,1,63);
      for(let j=-10;j<=10;j++) box(ctx,gold,x+10+Math.abs(j),31+j,21-2*Math.abs(j),1);
      box(ctx,wall,x+17,25,7,13);
    } else for(let j=0;j<5;j++) box(ctx,'#697078',x+j*9,0,3,94);
  }
  for(let x=0;x<560;x+=110) {
    box(ctx,ink,x,0,24,107);
    box(ctx,wall,x+3,0,17,103);
    box(ctx,'#ffffff40',x+5,0,3,100);
    for(const y of [5,86,96]) box(ctx,prison?'#595767':gold,x-3,y,30,4);
    if(elven) for(let j=0;j<24;j++) box(ctx,'#95c977',x+10+9*Math.sin(j),j*4,5,3);
    if(dark) for(const d of [-1,1]) for(let j=0;j<25;j++) box(ctx,ink,x+12+d*j,j*2,4,8);
    if(dwarven) for(let j=0;j<6;j++) box(ctx,gold,x+10,17+j*10,5,5);
  }
  for(let j=0;j<6;j++) {
    box(ctx,ink,0,104+j*9,560,10);
    box(ctx,wall,0,105+j*9,560,8);
    if(!prison) box(ctx,cloth,100-j*13,104+j*9,360+j*26,9);
  }
  if(!prison) {
    box(ctx,ink,344,37,59,76);
    box(ctx,gold,348,41,51,69);
    box(ctx,'#711f35',352,45,43,60);
    for(let j=0;j<3;j++) box(ctx,'#c39659',334-j*11,106+j*5,80+j*22,5);
  }
  return ctx.canvas;
}

export function courtScene(state:GameState,nation:string,guest?:string,accepted?:boolean) {
  const backdrop=hall(state,nation), n=state.nations[nation]!;
  const own=nation===state.playerNationId;
  const hosts=own?Object.values(state.armies).filter(a=>a.nationId===nation).length:0;
  return panorama(n.name+' court',(ctx,t)=>{
    ctx.drawImage(backdrop,0,0);
    for(const x of [120,448]) flame(ctx,x,68,t,2);
    actor(ctx,state,nation,374,105,t,{left:true,size:85});
    if (guest) {
      const progress=clamp(t/2);
      const x=accepted===undefined ? 181+Math.sin(t)*6 : accepted ? 135+191*progress : 225-176*progress;
      actor(ctx,state,guest,x,132,t,{banner:true,size:79,walk:accepted!==undefined && progress<1,left:accepted===false});
      if(accepted!==false) chest(ctx,264,135,accepted===true && progress>.72);
      if(accepted && progress===1) {
        box(ctx,'#edc39a',340,86,20,5);
        sparks(ctx,350,83,t,gold,12);
      }
    } else if(own) {
      for(let j=0;j<Math.min(5,Math.floor(n.gold/2000));j++) chest(ctx,56+j*35,137,j===0);
      for(let j=0;j<Math.min(5,hosts);j++) actor(ctx,state,nation,495-j*29,145,t+j,{size:56,left:true});
      for(let j=0;j<Math.min(10,Math.floor(n.victoryPoints/100));j++) box(ctx,gold,350+j*5,36,3,4);
      if(n.victoryPoints>0) sparks(ctx,373,44,t);
    }
  }).canvas;
}

export function characterScene(state:GameState,c:Character,known:KnownPc|null) {
  const {location,pc,commands}=characterSetting(state,c,known);
  const role=c.status==='captive'?'prison':c.champion?'champion':
    (['command','mage','agent','emissary'] as const).reduce((a,b)=>c.ranks[a]>=c.ranks[b]?a:b);
  const ordered = c.nationId===state.playerNationId && state.pendingOrders.some(o=>o.characterId===c.id);
  const owner=pc?.ownerKnown ? pc.nationId : null;
  const color=state.nations[owner ?? '']?.color ?? '#92773b';
  const town=pc && vista(pc.name,state.scenarioId,owner,color,pc.size,pc.fortification);
  const site=pc && !town && pcSprite(pc.size,pc.fortification,color,pc.capital,80,pcArchitecture(state.scenarioId,owner));
  const base=role==='prison'?hall(state,c.nationId,true):setting(state,c.hex);
  const label=pc?.name ?? location;
  return panorama(c.name+' - '+label+(commands?' (commander)':''),(ctx,t)=>{
    if(town) town.paint(ctx,t);
    else ctx.drawImage(base,0,0);
    if(site) drawSprite(ctx,site,321,78,100);
    if(town && (town.n===1 || town.lake || pc?.docks)) {
      for(let y=126;y<158;y+=6) {
        const w=74+(y-126)*2;
        box(ctx,ink,248-w,y,w*2,6);
        box(ctx,'#9b5b32',248-w,y,w*2,5);
        box(ctx,'#d69250',248-w,y,w*2,1);
      }
    }
    if(pc?.docks) drawSprite(ctx,dockSprite(pc.docks,Math.floor(t*3)),335,109,66);
    if(location==='deck') {
      // Wave highlights pass behind the ship's rail.
      for(let j=0;j<20;j++) box(ctx,'#b2edeb',(j*91+t*22)%560,80+j*13%46,16,2);
      for(let x=0;x<560;x+=42) box(ctx,'#472922',x,98,7,32);
      box(ctx,'#462222',0,96,560,8);
      box(ctx,'#e0a961',0,96,560,2);
      for(let y=126;y<158;y+=8) {
        box(ctx,'#402022',0,y,560,8);
        box(ctx,'#915631',0,y,560,7);
      }
      box(ctx,'#452626',342,0,15,126);
      box(ctx,'#b57542',344,0,5,126);
      for(let y=0;y<69;y++) box(ctx,'#f1deb6',356,y,94-y*.8+5*Math.sin(t*2+y*.05),1);
    }
    if(role==='prison') for(const x of [120,448]) flame(ctx,x,68,t,2);
    if(location==='encampment') for(let i=0;i<7;i++) {
      tent(ctx,50+76*i,96,state.nations[c.nationId]!.color);
      actor(ctx,state,c.nationId,50+76*i,116,t+i,{size:44});
    }
    if(role==='agent') {
      box(ctx,'#10173b77',0,0,560,158);
      for(let y=-13;y<=13;y++) {
        const w=Math.sqrt(169-y*y);
        box(ctx,'#fff9c1',378-w,26+y,w*2,1);
      }
    }
    const sneaking=!ordered && role==='agent', training=!ordered && role==='champion';
    const x=role==='prison'?265:sneaking?270+116*Math.sin(t*.7):245;
    actor(ctx,state,c.nationId,x,139,t,{ordered,person:c,size:commands?100:125,banner:commands,walk:sneaking||training,left:sneaking&&Math.cos(t*.7)<0});
    if(role==='mage' && !pc) sparks(ctx,290,74,t,'#74f6ff',18);
    if(role==='mage' && pc) {
      box(ctx,ink,323,17,99,89);
      for(let shelf=0;shelf<4;shelf++) {
        const y=36+shelf*21;
        box(ctx,'#905426',324,y,97,3);
        for(let i=0;i<14;i++) {
          const height=11+(i*17+shelf*5)%8;
          box(ctx,['#ac4e3b','#536e80','#34725c','#83526a'][(shelf+i)%4]!,327+i*6,y-height,5,height);
          box(ctx,gold,327+i*6,y-5,5,1);
        }
      }
      box(ctx,ink,280,112,92,27);
      for(let i=0;i<26;i++) for(const d of [-1,1]) box(ctx,'#ffeebb',326+i*d,97-i*.23,2,17);
      sparks(ctx,326,77,t,'#74f6ff',44);
    }
    if(role==='emissary' && pc) actor(ctx,state,c.nationId,373,105,t,{left:true,size:79});
    if(role==='prison') actor(ctx,state,'',376+Math.sin(t)*32,139,t,{size:79,walk:true,left:Math.cos(t)<0});
    if(role==='prison') for(let i=0;i<6;i++) box(ctx,'#121423',208+i*22,17,5,133);
    if(training) {
      box(ctx,'#69401d',337,69,11,69);box(ctx,'#a97b40',313,81,57,12);
      ctx.save();ctx.translate(267,99);ctx.rotate(1.05+Math.sin(t*5)*.8);
      box(ctx,'#fffde6',0,-73,6,73);box(ctx,gold,-10,-6,26,6);ctx.restore();
      if(Math.sin(t*5)>.65) sparks(ctx,334,92,t);
    }
    if(c.artifacts.length && role!=='prison') {
      chest(ctx,457,142,true); sparks(ctx,457,108,t,gold,16);
    }
  }).canvas;
}


/** A national chamber with the player's own settlements on the table; the speaker stands forward under a gold marker. */
export function councilTable(state:GameState,people:Character[],speaker:()=>string|undefined) {
  const id=state.playerNationId, base=hall(state,id,false,true), style=pcArchitecture(state.scenarioId,id);
  const wall=base.getContext('2d')!;
  for(const x of [88,198,308,418]) {
    const dark=style==='mordor'||style==='isengard', elven=style==='elven'||style==='woodland';
    const southern=style==='harad'||style==='eastern', wooden=style==='woodmen'||style==='rohan'||style==='eothraim';
    const dwarven=style==='dwarven';
    const frame=dwarven?'#f8bb5a':elven?'#8dc982':dark?'#a04442':southern?'#efc378':'#c3a576';
    const pane=dark?'#db452e':elven?'#79caca':southern?'#ffbf6a':'#7798c3';
    for(let i=0;i<18;i++) {
      const top=18+(dwarven?Math.max(0,i-10):wooden?i:Math.round(i*i/16));
      for(const side of [-1,1]) {
        box(wall,frame,x+side*i,top,1,80-top);
        box(wall,ink,x+side*i,top+3,1,74-top);
        if(i<14&&i>1) box(wall,pane,x+side*i,top+6,1,67-top);
      }
    }
    for(let i=0;i<3;i++) box(wall,ink,x-16,42+i*14,32,2);
    if(dwarven||southern) for(let i=-12;i<=12;i++) box(wall,frame,x+i,36+Math.abs(i),2,18);
    if(elven) for(let i=0;i<16;i++) box(wall,'#517344',x-17+i%3*3,29+i*3,5,4);
    if(dark) for(let i=0;i<7;i++) box(wall,ink,x-15+i*5,61-i*7%17,5,25);
    if(wooden) for(let i=0;i<32;i++) box(wall,'#60391f',x-16+i,72-i,3,4);
    box(wall,frame,x-19,78,38,3);
    // Build the vaulted bays once. Keep the centre clear for the speaker.
    for (const side of [-1,1]) {
      for (let j=0;j<=24;j++) {
        const d = j/24;
        const y = dwarven ? Math.max(0,j-10)*1.6 : wooden ? j*.85 :
          dark ? j*.42 : southern ? 23*(1-Math.sqrt(1-d*d)) : 28*d*d;
        const px = x+side*j;
        box(wall,ink,px,1+y,2,9);
        box(wall,wooden?'#ac6231':frame,px,2+y,2,4);
        box(wall,'#fff0b5',px,2+y,2,1);
        if (dark && j%8===0) box(wall,ink,px,7+y,2,8+j%5);
        if (elven && j%4===0) {
          box(wall,'#355737',px,7+y,6,6);
          box(wall,'#b1da68',px,7+y,4,3);
        }
      }
      if (southern || dwarven) {
        const post = x+side*24;
        box(wall,ink,post-4,24,10,57);
        box(wall,frame,post-2,24,5,55);
        for (let j=0;j<4;j++) box(wall,dwarven?'#613d28':'#23847a',post-3,30+j*12,7,5);
      }
    }
    // Faceted keystone and reflected light below the sill.
    for (let j=-6;j<=6;j++) {
      const w = 7-Math.abs(j);
      box(wall,gold,x-w,9+j,w*2,1);
      if (w>2) box(wall,pane,x-w+2,9+j,w*2-4,1);
    }
    for (let j=0;j<24;j++) box(wall,pane+'22',x-15-j*.55,81+j,30+j,1);
  }
  // The realm on the table: land in sand, own settlements as dots (capital red).
  const own=Object.values(state.pcs).filter(p=>p.nationId===id);
  const land=Object.values(state.hexes).filter(t=>!isWater(t.terrain));
  const cols=Math.max(...land.map(t=>t.col))+1, rows=Math.max(...land.map(t=>t.row))+1;
  const chart=surface();
  for(const t of land) box(chart,'#88824e',204+t.col*150/cols,111+t.row*32/rows,4,1);
  for(const p of own) {
    const t=state.hexes[p.hex]!;
    box(chart,p.capital?'#c73b20':'#173546',204+t.col*150/cols,110+t.row*32/rows,3,3);
  }
  return panorama(state.nations[id]!.name+' council chamber',(ctx,t)=>{
    ctx.drawImage(base,0,0);
    for(const x of [30,110,450,530]) flame(ctx,x,81,t+x,2);
    const voice=speaker();
    const seated=people.slice(0,7);
    const speaking=people.find(p=>p.id===voice);
    if(speaking&&!seated.includes(speaking)) seated[seated.length-1]=speaking;
    seated.forEach((p,i)=>{
      const x=280+(i-(seated.length-1)/2)*58;
      if(p.id===voice) { box(ctx,gold,x-5,25,11,3); box(ctx,gold,x-3,28,7,3); box(ctx,gold,x-1,31,3,3); }
      actor(ctx,state,id,x,115,t,{person:p,left:x>280,size:p.id===voice?84:72});
    });
    const stoneTable=style==='dwarven'||style==='mordor'||style==='isengard';
    for(let i=0;i<48;i++) {
      const half=Math.round(Math.sqrt(1-((i-24)/24)**2)*197);
      box(ctx,ink,280-half,106+i,2*half,7);
      const timber=i>40?'#633022':i%7===0?'#874326':'#a2562d';
      box(ctx,stoneTable?(i>40?'#272532':i%9===0?'#625f69':'#494751'):timber,280-half,102+i,2*half,3);
      if (i===41 || i===46) box(ctx,gold,280-half,102+i,2*half,1);
    }
    for(let i=0;i<33;i++) box(ctx,'#edc980',199-i*.4,111+i,162+i*.8,1);
    ctx.drawImage(chart.canvas,0,0);
    // Folded orders and wax seals flank the atlas.
    for (const x of [180,380]) {
      box(ctx,ink,x-10,119,22,15);
      box(ctx,'#fff0c1',x-10,118,21,13);
      for (let i=0;i<9;i++) box(ctx,'#b98750',x-9+i,118+i*.64,19-2*i,1);
      box(ctx,'#891d26',x-3,122,7,6);
      box(ctx,'#ff8150',x-2,122,4,2);
    }
    for(const x of [158,402]) {
      const glow=ctx.createRadialGradient(x,108,0,x,108,28+Math.sin(t*5+x)*3);
      glow.addColorStop(0,'#ffd56b75');
      glow.addColorStop(1,'#ffb32600');
      ctx.fillStyle=glow;
      ctx.fillRect(x-32,76,64,64);
      box(ctx,ink,x-8,128,17,3);
      box(ctx,'#fff0bb',x-3,113,6,16);
      flame(ctx,x,114,t,1);
    }
  }).canvas;
}
