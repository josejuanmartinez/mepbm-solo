import { titleNight } from './titleNight';
import { flyingDragon } from '../pixelArt/flyingDragon';
import { motion } from '../logic/motion';
import { vista } from '../pixelArt/vistas';
import { riderAnchor, riderFigure } from '../map/riders';
import { armySprite, characterSprite, idlePose, walkFrames, type Pose } from '../map/sprites';
import { landmarkSprite, type LandmarkKind } from '../map/landmarks';

type Look = NonNullable<Parameters<typeof characterSprite>[1]>;
const company: Look[] = [
  'woodsman', 'hero:Gimli', 'hero:Legolas', 'hero:Eowyn', 'wizard', 'hero:Aragorn II',
  'shade', 'hero:Gothmog', 'hero:Saruman the White', 'east', 'corsair', 'orc',
];
/** The rank behind them. */
const escort: Look[] = [
  'northman', 'hero:Beorn', 'elf', 'hero:Galadriel', 'hero:Boromir', 'guard',
  'orc', 'east', 'shade', 'corsair', 'orc', 'east',
];
const colors = ['#417054','#ae5146','#498566','#558ab1','#909bb3','#335282',
  '#7a3140','#a93528','#927a91','#d68839','#6a4786','#874634'];

// A feathered edge lets adjacent city paintings share a skyline.
function city(name: string, nation: string, color: string) {
  const view = vista(name, '2950', nation, color, 'city', 'citadel')!;
  const layer = document.createElement('canvas');
  layer.width = 560;
  layer.height = 158;
  const brush = layer.getContext('2d')!;
  const mask = brush.createLinearGradient(0, 0, 560, 0);
  mask.addColorStop(.24, 'transparent');
  mask.addColorStop(.39, 'black');
  mask.addColorStop(.61, 'black');
  mask.addColorStop(.76, 'transparent');
  return (ctx: CanvasRenderingContext2D, t: number, x: number, y: number, blend = true) => {
    view.paint(brush, t);
    if (blend) {
      brush.globalCompositeOperation = 'destination-in';
      brush.fillStyle = mask;
      brush.fillRect(0, 0, 560, 158);
      brush.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(layer, x - 280, y);
  };
}

export function startTitleScene(sky: HTMLElement) {
  sky.before(...titleNight());
  const canvas = document.createElement('canvas');
  canvas.width = 760;
  canvas.height = 550;
  // Keep the two wings on one animation clock, with a clear space for the menu.
  function wing(side:string) {
    const panel=document.createElement('canvas');
    panel.width=336;
    panel.height=550;
    panel.className='valley '+side;
    panel.setAttribute('aria-hidden','true');
    sky.before(panel);
    return panel.getContext('2d')!;
  }
  const left=wing('west'), right=wing('east');
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const west = city('Imladris','n10','#539e98');
  const north = city('Erebor','n08','#495d9a');
  const east = city('Barad-dur','n20','#ae3a23');
  const field = city('Edoras','n03','#547a47');
  const desert = city('Khand','n25','#d39442');
  const forest = city('Caras Galadhon','n09','#929838');
  const coast = city('Dol Amroth','n07','#4276af');
  const box = (x: number,y: number,w: number,h: number,c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x),Math.round(y),w,h);
  };
  function wash(y: number, h: number, ...colors: string[]) {
    const g = ctx.createLinearGradient(0,y,0,y+h);
    colors.forEach((c,i) => g.addColorStop(i/(colors.length-1),c));
    ctx.fillStyle = g;
    ctx.fillRect(0,y,760,h);
  }
  function ornament(y: number) {
    for (let x=74;x<760;x++) {
      const d = Math.abs(x-418);
      if (d>15) box(x,y,1,1,'#bd935377');
      if (d<10 || Math.abs(d%95-47)<4) {
        const a = d<10 ? 10-d : 4-Math.abs(d%95-47);
        for (const sign of [-1,1]) box(x,y+sign*a,1,1,'#edc274');
      }
    }
    box(417,y-5,3,11,'#ffe9a8');
    box(413,y-1,11,3,'#ffe9a8');
  }
  function person(look: Look, color: string, pose: Pose, x: number, y: number,
                  direction: number, scale = 1, banner = false) {
    const sprite = banner ? armySprite(color,direction===1?'free':'dark',look,pose)
      : characterSprite(color,look,pose);
    ctx.save();
    ctx.translate(Math.round(x),Math.round(y));
    ctx.scale(direction*scale,scale);
    const h = sprite.canvas.height-5;
    ctx.drawImage(sprite.canvas,0,0,sprite.canvas.width,h,-sprite.ox,-h,sprite.canvas.width,h);
    ctx.restore();
  }
  function battle(t: number) {
    const cycle = t%6;
    const phase = cycle%1.5;
    const turn = Math.floor(cycle/1.5)%2 ? -1 : 1;
    const mid = 427;
    for (const dir of [1,-1]) {
      const good = dir===1;
      const color = good?'#396294':'#9f332b';
      // The whole host edges forward and back together, so it always reads as one formation.
      const push = 6*Math.sin(t*.7+(good?0:1.3));
      const step = Math.floor(t*7);
      const stride = (i: number) => (step+i*3)%8;
      // Front to back: horse (or spears), two ranks of foot, then the bows. Far rank first, so nobody hides the one before.
      const front = good ? [[100,398],[121,372],[146,398]] : [[98,397],[110,373],[124,397],[136,373]];
      const foot = [[176,372],[200,372],[224,372],[164,397],[188,397],[212,397]];
      const bows = [[252,373],[278,373],[240,398],[266,398]];
      const host = [
        ...front.map(([gap,y],i) => ({ kind:'front', gap:gap!, y:y!, i })),
        ...foot.map(([gap,y],i) => ({ kind:'foot', gap:gap!, y:y!, i })),
        ...bows.map(([gap,y],i) => ({ kind:'bow', gap:gap!, y:y!, i })),
      ].sort((p,q) => p.y-q.y || q.gap-p.gap);
      const arrows: [number, number][] = [];
      for (const { kind,gap,y,i } of host) {
        const x = mid-dir*(gap-push);
        if (kind==='front' && good) {
          ctx.save();
          ctx.translate(Math.round(x),y);
          ctx.scale(dir,1);
          ctx.drawImage(riderFigure(color,{ kind:'walk', beat:stride(i) }),-riderAnchor.ox,-riderAnchor.oy);
          ctx.restore();
        } else if (kind==='front') person('east',color,walkFrames[stride(i)]!,x,y,dir);
        else if (kind==='foot') person(good?'guard':'orc',color,walkFrames[stride(i)]!,x,y,dir,1,i===1);
        else {
          // Draw, loose, lower: the arrow leaves as the bow is at full draw.
          const f = (t*.5+i*.27+(good?0:.5))%1;
          const beat = f<.6 ? 9+Math.floor(f/.6*7) : Math.floor((f-.6)/.4*9);
          person(good?'elf':'orc',color,`drill${Math.min(15,beat)}`,x,y,dir);
          const drawn = f<.6 ? 0 : (f-.6)/.4;
          const bx = x+dir*9, top = y-27, end = y-7;
          ctx.strokeStyle='#ffcb76';
          ctx.beginPath();
          ctx.arc(x+dir*2,y-17,12,dir>0?-1.05:Math.PI-1.05,dir>0?1.05:Math.PI+1.05);
          ctx.stroke();
          ctx.strokeStyle='#fff6d8aa';
          ctx.beginPath();
          ctx.moveTo(bx,top);
          ctx.lineTo(bx-dir*7*drawn,y-17);
          ctx.lineTo(bx,end);
          ctx.stroke();
          if (f<.6) {
            const k = f/.6;
            arrows.push([x+dir*(gap+110)*k, y-18-270*k*(1-k)]);
          }
        }
      }
      for (const [px,py] of arrows) {
        box(px,py,6,1,'#ffe09a');
        box(px+(good?6:0),py-1,1,3,'#fff6d8');
      }
      const strike = turn===dir && cycle<4.5;
      const lunge = strike ? Math.max(0,1-Math.abs(phase-.65)*3) : 0;
      const recoil = !strike && cycle<4.5 ? Math.max(0,1-Math.abs(phase-.82)*4) : 0;
      const pose = lunge>.65?'thrust':lunge>.28?'level':lunge || recoil?'lower':'guard';
      person(good?'hero:Boromir':'hero:Gothmog',color,pose,mid-dir*(37-10*lunge+6*recoil),405,dir);
    }
    if (cycle<4.5 && phase>.55 && phase<.98) {
      const r = (phase-.55)*59;
      for(let j=0;j<14;j++) box(mid+turn*9+r*Math.cos(j*2.4),385+r*Math.sin(j*2.4),2,1,j%2?'#fffbd6':'#ffb32a');
    }
  }
  function paint(t: number) {
    const tick = Math.floor(t*4);
    const mark = (kind: LandmarkKind, x: number, y: number, size: number) => {
      const s = landmarkSprite(kind,size,tick);
      ctx.drawImage(s.canvas,Math.round(x)-s.ox,Math.round(y)-s.oy);
    };
    box(0,0,760,550,'#081622');
    west(ctx,t,217,0,false);
    north(ctx,t,416,0);
    east(ctx,t,628,0);
    wash(0,34,'#071522','transparent');
    wash(100,65,'transparent','#07132488','#071324');
    const orbit = t*.42 - .8;
    flyingDragon(ctx,t,418+91*Math.sin(orbit),34+7*Math.sin(orbit*2)+2*Math.cos(t*4.6),
      .8+.15*Math.cos(orbit),Math.tanh(6*Math.cos(orbit)));
    ctx.save();
    ctx.translate(418,0);
    ctx.scale(1.32,1);
    field(ctx,t,0,253,false);
    ctx.restore();
    const edge = ctx.createLinearGradient(0,0,760,0);
    edge.addColorStop(.08,'#081622');
    edge.addColorStop(.27,'transparent');
    edge.addColorStop(.88,'transparent');
    edge.addColorStop(1,'#081622');
    ctx.fillStyle = edge;
    ctx.fillRect(0,253,760,158);
    wash(251,156,'#071324','#10203655','#14252a44','#172027cc');
    desert(ctx,t,645,393,false);
    coast(ctx,t,245,393,false);
    forest(ctx,t,442,393);
    wash(372,21,'transparent','#071624');
    wash(393,65,'#071624','#071624cc','#07162477','transparent');
    wash(536,14,'transparent','#041222aa');
    for (const [i,look] of (['hero:Legolas','hero:Galadriel','elf'] as const).entries()) {
      person(look,'#36845f',idlePose(tick,look),414+i*30,515-i%2*6,i===2?-1:1);
    }
    const travel = (t*7+65)%180;
    ctx.globalAlpha = Math.min(1,travel/20,(180-travel)/20);
    mark('caravan',545+travel,501,43);
    ctx.globalAlpha = 1;
    battle(t);
    wash(140,137,'#07132400','#071324','#071324','#071324','#07132400');
    ornament(154);
    ornament(251);
    // Drawn at the scenery's own pixel size, in two staggered ranks.
    escort.forEach((look,i) => person(look,colors[(i+2)%6+(i<6?0:6)]!,idlePose(tick+i*3,look),(i<6?112:138)+i*53,212,i<6?1:-1));
    company.forEach((look,i) => {
      const x = 128+i*53;
      const color = colors[i]!;
      const glow = ctx.createRadialGradient(x,211,0,x,211,42);
      glow.addColorStop(0,color+'99');
      glow.addColorStop(1,'transparent');
      ctx.fillStyle = glow;
      ctx.fillRect(x-42,169,84,84);
      person(look,color,idlePose(tick,look),x,238,i<6?1:-1);
    });
    for (let i=0;i<68;i++) {
      const f = (i*.618+t*.077)%1;
      box(77+i*83%670+Math.sin(i+t)*5,162+i*31%97-f*18,1,1,'#ffce7466');
    }
  }
  let elapsed = .42;
  let last = performance.now();
  let frozen = false;
  function tick() {
    if (!left.canvas.isConnected) return;
    const now = performance.now();
    const hidden = document.hidden || !left.canvas.getClientRects().length;
    if (!hidden && (!motion.matches || !frozen)) {
      frozen = motion.matches;
      if (!frozen) elapsed += Math.min(150,now-last)/1000;
      paint(frozen ? .42 : elapsed);
      left.drawImage(canvas,84,0,336,550,0,0,336,550);
      right.drawImage(canvas,420,0,336,550,0,0,336,550);
    }
    last = now;
    setTimeout(tick,hidden || frozen ? 500 : 60);
  }
  tick();
}
