import { ruins } from '../pixelArt/ruins';
import {horse} from '../pixelArt/horse';
import { isWater, TROOP_TYPES, type CombatView, type CombatViewFate, type GameState, type TroopType } from '../../engine/types';
import { armySide } from '../logic/nation';
import { armySprite, characterSprite, drawSprite, walkFrames, idlePose, pcArchitecture, pcSprite, shipSprite, unitLook } from '../map/sprites';
import { terrainArtFor } from '../map/theme';

import { box, landscape, surface } from './landscape';

const W = 560;
type Brush = CanvasRenderingContext2D;
const ease = (v: number) => v * v * (3 - 2 * v);
const sides = [0, 1] as const;
type Side = typeof sides[number];

type Figure = {
  side: Side; nation: string; type: TroopType | 'hero'; person?: CombatViewFate;
  row: number; column: number; loss: number; seed: number;
};

function formation(view: CombatView): Figure[] {
  const figures: Figure[] = [];
  for (const side of sides) {
    const groups = view.sides[side].armies.flatMap(a => TROOP_TYPES.flatMap(type => {
      const count = a.before[type] ?? 0;
      return count ? [{ nation: a.nationId, type, count, after: a.after[type] ?? 0 }] : [];
    }));
    const total = groups.reduce((s,g) => s+g.count,0);
    const budget = isWater(view.terrain) ? Math.min(12, Math.ceil(Math.sqrt(total)/5))
      : Math.min(28, Math.ceil(Math.sqrt(total)/2.5));
    // Keep melee in front of the archers, including armies from several nations.
    groups.sort((a,b) => Number(a.type === 'archers') - Number(b.type === 'archers'));
    let index = 0;
    for (const g of groups) {
      const n = Math.max(1, Math.round(budget*g.count/total));
      const survivors = g.after ? Math.max(1, Math.round(n*g.after/g.count)) : 0;
      for (let j=0; j<n; j++,index++) {
        figures.push({ side, nation:g.nation, type:g.type, row:index%4, column:Math.floor(index/4),
          seed:index+side*7, loss:j<survivors ? 2 : (j-survivors+.75)/(n-survivors) });
      }
    }
    const people = view.fates.filter(f => f.side === side);
    const commanders = new Set(view.sides[side].armies.map(a => a.commanderId));
    people.sort((a,b) => Number(commanders.has(b.characterId))-Number(commanders.has(a.characterId)));
    people.forEach((person,i) => figures.push({
      side, nation:person.nationId, person, type:'hero', seed:i+41, row:4-Math.floor(i/9), column:i%9,
      loss:person.kind === 'killed' || person.kind === 'captured' ? .98 : 2,
    }));
  }
  return figures.sort((a,b) => a.row-b.row || b.column-a.column);
}

function flash(ctx: Brush,x:number,y:number,color:string,time:number) {
  for (let j=0; j<9; j++) {
    const t = (time+j*.32)%1;
    const dx = x+Math.cos(j*7)*t*18, dy = y+Math.sin(j*7)*t*15;
    box(ctx,color,dx-1,dy,3,1);
    box(ctx,'#fffada',dx,dy-1,1,3);
  }
}

export function battlefield(state: GameState, view: CombatView) {
  const ctx = surface();
  const hex = state.hexes[view.hex];
  const terrain = hex ? terrainArtFor(state.scenarioId, { ...hex, terrain:view.terrain }) : view.terrain;
  const backdrop = landscape(terrain, view.hex);
  const figures = formation(view).map(f => ({
    ...f,
    color: state.nations[f.nation]?.color ?? '#ad784d',
    look: unitLook(f.nation,state.scenarioId,f.person && {id:f.person.characterId,name:f.person.name}),
    commander: !!f.person && view.sides[f.side].armies.some(a => a.commanderId === f.person!.characterId),
  }));
  const sea = isWater(terrain);
  const duel = view.kind === 'challenge';
  const unopposed = view.kind === 'assault' && !view.sides[1].armies.length;
  const front = unopposed ? 338 : 280;
  const fortX = unopposed ? front + 43 : 435;
  const columns = sides.map(side => Math.max(1,...figures.filter(f => f.side === side).map(f => f.column)));
  const canvas = ctx.canvas;
  canvas.className = 'cv-battlefield';
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label', view.kind + ' on ' + terrain + '. Forces and losses listed below.');

  function paint(ms: number, advance: number, losses: number, finished = false) {
    ctx.drawImage(backdrop,0,0);
    const contact = advance >= 1 && !finished;
    const moving = advance > 0 && advance < 1;
    if (sea) for (let j=0; j<32; j++) box(ctx,'#a8e7e0',(j*97+ms/65)%W,80+j*23%68,6,1);
    if (view.pc && view.kind === 'assault') {
      const pc = view.pc;
      const style = pcArchitecture(state.scenarioId,pc.ownerId);
      const y = unopposed ? 87 : 72, size = unopposed ? 82 : 69;
      const razed = pc.falls && pc.mode === 'raze';
      const collapse = razed ? ease(Math.max(0,(losses-.68)/.32)) : 0;
      if (collapse < 1) {
        ctx.save();
        if (collapse>0) {
          ctx.beginPath();
          ctx.rect(fortX-size,0,2*size,y+size*.45);
          ctx.clip();
        }
        drawSprite(ctx,pcSprite(pc.size,pc.fortification,state.nations[pc.ownerId ?? '']?.color ?? '#aa8050',false,64,style),
          fortX,y+collapse*size,size);
        ctx.restore();
      }
      if (collapse>0) {
        ctx.save();
        ctx.globalAlpha = collapse;
        drawSprite(ctx,ruins((hex?.col ?? 0)*17+(hex?.row ?? 0)),fortX,y,size);
        ctx.restore();
        for (let j=0;j<20;j++) {
          const t = (ms/930+j*.317)%1;
          const x = fortX+Math.sin(j*13)*size*.48-t*t*12;
          const top = y+9-t*collapse*54;
          box(ctx,t>.49?'#37253590':'#da421e',x,top,5+t*9,8);
          if (t<.49) box(ctx,'#ffcb4f',x+2,top+3,3,6);
        }
      } else if (finished && pc.falls) {
        const color = state.nations[view.sides[0].nations[0] ?? '']?.color ?? '#d9ac52';
        box(ctx,'#30202b',fortX-3,5,3,53);
        for (let i=0;i<32;i++) {
          const top = 6+Math.sin(i*.22)*2;
          box(ctx,color,fortX+i,top,1,18-Math.max(0,i-24)*2);
          box(ctx,'#ffdc83',fortX+i,top,1,2);
        }
      }
    }
    if (view.kind==='assault' && view.pc && view.pc.fortification!=='none' && !sea) {
      // Counterweight trebuchet behind the advancing line.
      const cycle = (ms%1950)/1950;
      const shot = Math.min(1,Math.max(0,(cycle-.24)/.6));
      const x=75, y=82;
      ctx.save();
      ctx.translate(x,y);
      for (const s of [-1,1]) {
        box(ctx,'#251720',s*17-6,-6,12,12);
        box(ctx,'#c88a44',s*17-3,-3,6,6);
        ctx.save(); ctx.translate(0,-29); ctx.rotate(s*.47);
        box(ctx,'#432229',-3,0,6,31); box(ctx,'#b67b43',-2,0,2,31); ctx.restore();
      }
      box(ctx,'#623c29',-26,-8,52,5);
      ctx.translate(0,-29);
      ctx.rotate(contact ? -1.42*ease(Math.min(1,cycle/.24))*(1-ease(Math.max(0,(cycle-.72)/.28))) : 0);
      box(ctx,'#382329',-39,-3,55,6); box(ctx,'#d7a65a',-39,-2,55,2);
      box(ctx,'#745340',9,-5,13,14); box(ctx,'#ffd57c',-2,-2,4,4);
      ctx.restore();
      if (contact && shot>0 && shot<1) {
        const sx=x+(fortX-x)*shot, sy=18+43*shot-110*shot*(1-shot);
        box(ctx,'#382d35',sx,sy,7,7); box(ctx,'#bfb5a1',sx,sy,5,2);
      }
      if (contact && cycle>.84) flash(ctx,fortX,61,'#ffc461',(cycle-.84)*3);
    }
    for (const f of figures) {
      if (losses >= f.loss) continue;
      const dir = f.side ? -1 : 1;
      const hero = f.type === 'hero';
      const mounted = f.type === 'heavyCav' || f.type === 'lightCav';
      const bow = f.type === 'archers';
      const wave = ms/132+f.seed*3;
      const swing = Math.sin(wave);
      const gap = Math.min(sea ? 49 : hero ? 36 : 26, 179 / columns[f.side]!);
      const depth = f.column*gap + f.row%2*7;
      const start = duel ? 152 : 196-depth;
      const end = duel ? 258 : front-(sea ? 19 : 10)-depth-(bow ? 12 : 0);
      const retreat = finished && view.winner !== f.side ? 44 : 0;
      const pos = start+(end-start)*ease(mounted && !sea ? Math.min(1,advance*1.28) : advance)-retreat+(contact && !bow ? swing*4 : 0);
      const x = Math.round(f.side ? W-pos : pos);
      const y = duel ? 132 : 84+f.row*15+(f.column%2)*3;
      const { color, look } = f;
      const pose = moving || contact ? walkFrames[Math.floor(ms/65+f.seed)%walkFrames.length]!
        : idlePose(Math.floor(ms/190),String(f.seed));
      ctx.save();
      ctx.translate(x,y);
      if (f.loss - losses < .1) ctx.globalAlpha = Math.min(1, (f.loss-losses)*10);
      ctx.scale(dir,1);
      if (f.commander && !sea) {
        const standard = armySprite(color,armySide(state,f.nation),look,pose);
        const raised = moving ? Math.round(swing*2) : 0;
        ctx.drawImage(standard.canvas,0,0,26,50,-13,-50+raised,26,50);
        if (moving) flash(ctx,0,-43,'#ffb631',ms/850);
      } else if (sea && hero && !duel) {
        drawSprite(ctx,shipSprite(color,true,true,Math.floor(wave/2)%4),0,0,45);
        drawSprite(ctx,characterSprite(color,look,pose),0,-6,39);
      } else if (sea && !hero) {
        drawSprite(ctx,shipSprite(color,f.type === 'heavyInf' || mounted,true,Math.floor(wave/2)%4),0,0,32);
      } else {
        const size = duel ? 2.4 : hero ? 1.13 : .78;
        ctx.scale(size,size);
        box(ctx,sea ? '#bbf6fc' : '#29233288',-10,-2,21,3);
        if (mounted && moving) {
          for (let j=0;j<6;j++) {
            const age = (ms/530+f.seed+j/6)%1;
            box(ctx,age<.55?'#e7c68e9c':'#f1dbb351',-7-age*27,-3-age*(4+j),3+age*5,2+age*2);
          }
        }
        if (mounted) horse(ctx,moving || contact ? swing*2 : 0,f.type === 'heavyCav');
        const sprite = characterSprite(color,look,pose);
        const lift = mounted ? 10 : 0;
        ctx.drawImage(sprite.canvas,0,0,24,mounted ? 23 : 30,-11,-30-lift,24,mounted ? 23 : 30);
        if (mounted) {
          box(ctx,'#472922',-3,-17,6,6);
          box(ctx,'#f1cc86',-3,-12,7,2);
        }
        if (hero && f.person?.battleSpells?.length) {
          box(ctx,'#5c3229',9,-32,2,31);
          box(ctx,'#58eeff',8,-34,4,4);
        } else {
          if (bow) {
            for (let j=-8;j<=8;j++) box(ctx,'#563018',9+4*Math.cos(j*.19),j-15,2,1);
            box(ctx,'#ffe8ba',9,-23,1,17);
          } else {
            const heavy = f.type === 'heavyInf' || f.type === 'heavyCav';
            ctx.save();
            ctx.translate(8,-13-lift);
            ctx.rotate(contact ? .93+swing*.75 : .18);
            const spear = mounted || f.type === 'lightInf';
            box(ctx,'#4e2a1c',0,spear ? -19 : -4,2,spear ? 25 : 8);
            if (f.type !== 'levies') {
              box(ctx,'#f1e4c8',0,spear ? -24 : -17,2,spear ? 6 : 16);
              if (!spear) box(ctx,'#dec173',-2,-2,6,2);
            } else box(ctx,'#81502e',-1,-12,4,9);
            ctx.restore();
            if (heavy) {
              box(ctx,'#2c2331',-9,-18-lift,10,12);
              box(ctx,color,-8,-17-lift,8,10);
              box(ctx,'#fbd374',-5,-15-lift,2,6);
            }
          }
        }
      }
      ctx.restore();
      if (contact && bow && !sea) {
        const t = (ms/800+f.seed*.31)%1;
        const distance = Math.abs(x-front)+(unopposed ? 40 : 64);
        ctx.save();
        ctx.translate(x+dir*t*distance,y-23-160*t*(1-t));
        ctx.scale(dir,1);
        ctx.rotate(Math.atan2(160*(2*t-1),distance));
        box(ctx,'#392332',-9,-1,11,2);
        box(ctx,'#ffeec7',-9,-1,8,1);
        box(ctx,'#d7e8ef',0,-2,3,4);
        box(ctx,'#fffada',3,-1,2,2);
        ctx.restore();
      }
      if (f.person?.battleSpells?.length && !finished && (moving || contact)) {
        flash(ctx,x,y-27,'#58eeff',ms/850);
        if (contact) {
          const t = (ms/1200+f.seed*.11)%1;
          flash(ctx,x+(front-x)*t,y-32-37*Math.sin(t*Math.PI),'#a58bff',t);
        }
      }
    }
    if (contact) {
      for (let i=0; i<(duel ? 1 : 3); i++) {
        const t = (ms/575+i*.31)%1;
        if (t<.45) flash(ctx,front+Math.round(7*Math.sin(ms/200)),duel ? 89 : 80+i*23,'#ffae43',t);
      }
    }
  }
  return { canvas, paint };
}
