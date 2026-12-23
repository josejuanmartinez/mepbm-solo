export { councilChamber as councilTable } from './councilChamber';
import { characterSetting } from '../logic/characterSetting';
import { vista } from '../pixelArt/vistas';
import { motion } from '../logic/motion';
import { calendar, climateAt } from '../../engine/calendar';
import { isWater, TROOP_TYPES, type Army, type Character, type GameState, type Terrain } from '../../engine/types';
import { healthBar } from './widgets';
import { characterPill } from './pillPicker';
import { pcTip } from './placeCard';
import { armySide, TROOP_LABELS } from '../logic/nation';
import { drawSprite, flyStandard, heroCrest, pcArchitecture, shipSprite, unitLook } from '../map/sprites';
import { figure, FIGURE, type Motion, type Trait } from '../map/figures';
import { likeness } from '../map/likeness';
import { hallStyle } from '../pixelArt/retro/halls';
import { paintRoom, SCONCES, type Room } from '../pixelArt/retro/rooms';
import { barsProp, chestProp, deskProp, dummyProp, place, tentProp } from '../pixelArt/retro/props';
import { riderAnchor, riderFigure } from '../map/riders';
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

type Act = { ordered?: boolean; person?: Character | undefined; walk?: boolean; left?: boolean; size?: number; banner?: boolean; hood?: boolean; talk?: boolean; unarmed?: boolean; mounted?: boolean };
/** A person on the stage, modelled at the size they are drawn so that their pixels match the scenery's. */
export function actor(ctx: Brush, state: GameState, id: string, x: number, y: number, t: number, opts: Act = {}) {
  const color = state.nations[id]?.color ?? '#956139';
  const look = opts.hood ? 'shade' : unitLook(id,state.scenarioId,opts.person);
  // Steps of an eighth keep the sprite cache small; the hundredth avoids the map size, which stands on an enamelled base.
  const k = Math.max(.5,Math.round((opts.size ?? 69)*.8/46*8)/8)+.01;
  const seed = [...(opts.person?.id ?? String(Math.round(y)))].reduce((n,c)=>n+c.charCodeAt(0)*7,0), still = motion.matches;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  if (opts.left) ctx.scale(-1,1);
  for(const [j,w] of [[-1,9],[0,13],[1,14],[2,11]] as const) box(ctx,'#0d081066',-w*k,j,w*2*k,1);
  if (opts.mounted) {
    const art = riderFigure(color,{kind:opts.walk?'walk':still?'still':'idle',beat:opts.walk?Math.floor(t*14)%8:Math.floor(t*9)+seed&15});
    ctx.drawImage(art,-riderAnchor.ox,-riderAnchor.oy);
    ctx.restore();
    return;
  }
  const hero = opts.hood ? null : heroCrest(look), coat = hero?.coat ?? look;
  const base = !opts.person || opts.hood ? null : hero ? {key:opts.person.id,long:opts.person.gender==='f'} : likeness(opts.person,coat,false);
  const trait: Trait | null = opts.unarmed ? {...base,key:(base?.key ?? '')+'|unarmed',arm:'none',shield:false} : base;
  const beat = Math.floor(t*9)+seed&15;
  const pose: Motion = opts.walk ? {kind:'walk',beat:Math.floor(t*14)%8} : still ? {kind:'still',beat:0} :
    {kind:opts.ordered?'drill':opts.talk?'speak':'idle',beat};
  if (opts.banner) flyStandard(ctx,color,armySide(state,id),(FIGURE.hand-FIGURE.ox)*k,Math.max(2-y,-(FIGURE.oy+5)*k),0,t,k>1.4?2:1);
  ctx.drawImage(figure(color,coat,pose,k,opts.unarmed?null:hero,opts.banner,trait),-Math.round(FIGURE.ox*k),-Math.round(FIGURE.oy*k));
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
  const owner=pc.ownerKnown ? pc.nationId : null;
  const color=state.nations[owner ?? '']?.color ?? '#92773b';
  const building=owner===state.playerNationId && state.pendingOrders.some(o =>
    ['improve_pc','fortify_pc','build_ships'].includes(o.code) && state.characters[o.characterId]?.hex===hex);
  const siteName=[pc.name,pc.size.replace('_',' '),pc.fortification==='none'?'':pc.fortification,
    pc.capital?'Capital':'',pc.live?'':'Last known'].filter(Boolean).join(' / ');
  const season=calendar(state).season;
  const cold=season==='Winter' && ['Polar','Severe','Cold','Cool'].includes(climateAt(state,state.hexes[hex]!).name);
  const view=vista(pc.name,state.scenarioId,owner,color,pc.size,pc.fortification,state.hexes[hex]?.terrain,pc.docks);
  return inspectedScene(pc.name+' settlement',(ctx,t,mark)=>{
    view.paint(ctx,t);
    mark(siteName,280,149,360,137);
    for(const [name,x,y,w,height] of view.features) mark(name+' / '+pc.name,x,y,w,height);
    if(season==='Autumn' || cold) seasonalAir(ctx,season,t);
    if(pc.docks && view.harbor) mark(pc.docks+' / '+pc.name,300,150,60,34);
    if(building) {
      mark('Construction',370,115,50,59);
      for(let j=0;j<4;j++) box(ctx,'#5e3a22',352+12*j,61,3,52);
      for(let j=0;j<3;j++) box(ctx,'#d29d58',350,66+j*16,44,3);
      sparks(ctx,366,80,t,gold,10);
    }
  });
}

const tent=(ctx:Brush,x:number,y:number,color:string)=>place(ctx,tentProp(color),x,y+3);

export function armyScene(state:GameState,a:Army,pc:KnownPc|null) {
  const base=setting(state,a.hex), color=state.nations[a.nationId]!.color;
  const owner=pc?.ownerKnown ? pc.nationId : null;
  const paintColor=state.nations[owner ?? '']?.color ?? '#92773b';
  const siteName=pc ? [pc.name,PC_SIZE_LABELS[pc.size],pc.capital?'Capital':'',pc.live?'':'Last known'].filter(Boolean).join(' / ') : '';
  const view=pc && vista(pc.name,state.scenarioId,owner,paintColor,pc.size,pc.fortification,state.hexes[a.hex]?.terrain,pc.docks);
  // Keep the formation on the near bank in riverside and lakeside vistas.
  const bank=view && view.bank ? surface() : null;
  if(bank) {
    for(let x=0;x<560;x++) {
      const y=118+Math.round(4*Math.sin(x*.038)+2*Math.sin(x*.12));
      box(bank,'#e1c590',x,y-2,1,3);
      bank.drawImage(base,x,y,1,158-y,x,y,1,158-y);
    }
  }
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
      mark(siteName,280,113,270,112);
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
    if(!sea && (a.troops.heavyCav?.count || a.troops.lightCav?.count)) { ctx.drawImage(riderFigure(color,{kind:motion.matches?'still':'idle',beat:Math.floor(t*7)%16}),465-riderAnchor.ox,109-riderAnchor.oy); mark('Cavalry',465,109,53,56); }
    if(!sea && !pc) { mark('Campfire',332,134,25,37); smoke(ctx,332,120,t); flame(ctx,332,132,t,1.6); }
    for(let row=0;row<ranks;row++) for(let i=row;i<count;i+=ranks) {
      const slot=Math.floor(i/ranks);
      const side=slot%2 ? 1 : -1;
      const x=280+side*(85+Math.floor(slot/2)*32+(ranks-row-1)*9);
      const y=(sea || pc?131:120)-(ranks-row-1)*16;
      const size=54-(ranks-row-1)*7;
      const type=troops[i%troops.length];
      mark(labels[i%labels.length]!,x,y,32,size);
      actor(ctx,state,a.nationId,x,y,t+i,{size,mounted:unitLook(a.nationId,state.scenarioId)==='rider'&&(type==='heavyCav'||type==='lightCav'),left:side>0,banner:slot<2 && row===0 && count>=6});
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
  if(pc) {
    const pill=h('span','pp-pill',icon(PC_SIZE_ICONS[pc.size],'sm'),pc.name);
    pcTip(pill,state,a.hex,siteName??pc.name);
    roster.push(pill);
  }
  return h('div','living-inspection',scene,h('div','scene-roster',...roster),
    h('div','army-summary',stat('army','Troops',total),stat('flag','Morale',a.morale),stat('food','Food',a.food),
      tired ? h('span','',pc?'Resting at '+pc.name:sea?'Resting aboard':'Resting in camp') : null),
  );
}

export function chest(ctx:Brush,x:number,y:number,open:boolean) { place(ctx,chestProp(open),x,y+2); }

const rooms=new Map<string,HTMLCanvasElement>();
/** The inside of a nation's buildings. Each room is painted once and shared. */
function interior(state:GameState,nation:string,kind:Room) {
  const color=state.nations[nation]?.color ?? '#893232', style=pcArchitecture(state.scenarioId,nation), id=[kind,style,color].join('|');
  let room=rooms.get(id);
  if(!room) {
    room=paintRoom(kind,hallStyle(style),color);
    if(rooms.size>=12) rooms.delete(rooms.keys().next().value!);
    rooms.set(id,room);
  }
  return room;
}
export const hall=(state:GameState,nation:string,prison=false)=>interior(state,nation,prison?'prison':'court');

/** Planks running down to the water, widening towards the viewer. */
function jetty(ctx:Brush) {
  const row=(y:number)=>Math.floor(Math.sqrt(Math.max(0,(y-124)/34))*7.99);
  for(let y=124;y<158;y++) {
    const w=Math.round(72+(y-124)*1.95), plank=row(y), seam=row(y-1)!==plank;
    box(ctx,ink,247-w,y,w*2+2,1);
    box(ctx,seam?'#4a2519':['#8c5230','#9b5e36','#83492b'][plank%3]!,248-w,y,w*2,1);
    if(!seam) for(let i=0;i<5;i++) box(ctx,'#b57542',248-w+(plank*83+i*61+y%2*4)%(w*2-14),y,6+i*2,1);
    for(const d of [-1,1]) box(ctx,'#d59a58',248+d*(w-2)-1,y,2,1);
  }
  for(const [x,y] of [[172,126],[324,126],[116,154],[380,154]] as const) { box(ctx,ink,x-4,y-13,9,18); box(ctx,'#7a4326',x-3,y-12,7,16); box(ctx,'#d59a58',x-3,y-12,2,16); box(ctx,'#f2c888',x-3,y-12,7,2); }
}

function candle(ctx:Brush,x:number,y:number,t:number) {
  const h=7+Math.sin(t*11)*1.5;
  box(ctx,'#e8641c',x-2,y-h*.7,4,h*.7); box(ctx,'#ffb53a',x-1,y-h,3,h); box(ctx,'#fffbe0',x,y-h*.5,1,h*.5);
}

export function courtScene(state:GameState,nation:string,guest?:string,accepted?:boolean) {
  const backdrop=hall(state,nation), n=state.nations[nation]!;
  const own=nation===state.playerNationId;
  const hosts=own?Object.values(state.armies).filter(a=>a.nationId===nation).length:0;
  return panorama(n.name+' court',(ctx,t)=>{
    ctx.drawImage(backdrop,0,0);
    for(const x of SCONCES) flame(ctx,x,68,t,2);
    actor(ctx,state,nation,374,106,t,{left:true,size:85,talk:!!guest});
    if (guest) {
      const progress=clamp(t/2);
      const x=accepted===undefined ? 181+Math.sin(t)*6 : accepted ? 135+191*progress : 225-176*progress;
      actor(ctx,state,guest,x,132,t,{banner:true,size:84,walk:accepted!==undefined && progress<1,left:accepted===false});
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
  const town=pc && vista(pc.name,state.scenarioId,owner,color,pc.size,pc.fortification,state.hexes[c.hex]?.terrain,pc.docks);
  // Mages at home are found in their study, with the town beyond the window.
  const study=role==='mage' && town ? interior(state,owner ?? c.nationId,'study') : null;
  const base=role==='prison'?hall(state,c.nationId,true):setting(state,c.hex);
  const label=pc?.name ?? location;
  return panorama(c.name+' - '+label+(commands?' (commander)':''),(ctx,t)=>{
    if(town) {
      // Raise the view so rooftops, not the foreground, fill the window.
      if(study) { ctx.save(); ctx.translate(0,-26); town.paint(ctx,t); ctx.restore(); }
      else town.paint(ctx,t);
    } else ctx.drawImage(base,0,0);
    if(study) ctx.drawImage(study,0,0);
    else if(town?.bank) jetty(ctx);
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
    if(role==='prison') for(const x of SCONCES) flame(ctx,x,68,t,2);
    if(location==='encampment') for(let i=0;i<7;i++) {
      tent(ctx,50+76*i,96,state.nations[c.nationId]!.color);
      actor(ctx,state,c.nationId,50+76*i,116,t+i,{size:44});
    }
    // Spies are about their business after dark.
    if(role==='agent') box(ctx,'#10173b77',0,0,560,158);
    const sneaking=!ordered && role==='agent', training=!ordered && role==='champion';
    const x=role==='prison'?265:sneaking?250+(town?.bank?62:104)*Math.sin(t*.7):study?222:role==='emissary'&&pc?206:training?232:245;
    if(training) { box(ctx,'#0d081066',306,143,66,3); place(ctx,dummyProp(),340,146); }
    if(role==='emissary' && pc) actor(ctx,state,owner ?? c.nationId,306,141,t+3,{left:true,size:112});
    actor(ctx,state,c.nationId,x,role==='prison'?142:145,t,{ordered:training||ordered&&role!=='prison',person:c,size:commands?104:123,banner:commands&&!training,
      walk:sneaking,left:sneaking&&Math.cos(t*.7)<0,talk:role==='emissary'||!!study,unarmed:role==='prison'});
    if(role==='mage' && !study) sparks(ctx,290,74,t,'#74f6ff',18);
    if(study) {
      place(ctx,deskProp(),340,152);
      candle(ctx,391,96,t);
      sparks(ctx,374,96,t,'#74f6ff',15);
    }
    if(role==='prison') {
      actor(ctx,state,'',400+Math.sin(t)*24,144,t,{size:92,walk:true,left:Math.cos(t)<0});
      place(ctx,barsProp(),265,152);
    }
    if(training && Math.floor(t*9)%16===7) sparks(ctx,322,92,t);
    if(c.artifacts.length && role!=='prison') {
      chest(ctx,436,146,true); sparks(ctx,436,122,t,gold,16);
    }
  }).canvas;
}
