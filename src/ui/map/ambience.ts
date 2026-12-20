import { type Hex, type HexEdge, type GameState, isWater } from '../../engine/types';
import { hexToPixel, neighborOffset, parseHexId, type Point } from '../../engine/hex';
import { HEX_SIZE, worldToScreen, type Camera, type Viewport } from './camera';
import { ROAMING_LANDMARKS, dragonSightings, landmarkSprite, landmarksFor, type LandmarkKind } from './landmarks';
import { artBucket, drawSprite } from './sprites';
import { flyingDragon } from '../pixelArt/flyingDragon';
import { edgePts, type LayerFlags } from './renderer';
import { inDunland, terrainStyle } from './theme';

// Built only for tiles already admitted by the map's visibility and layer filters.
export function ambience(state: GameState, cam: Camera, vp: Viewport, tiles: {hex:Hex;c:Point}[], layers:LayerFlags) {
  const z = cam.zoom;
  const viewer = state.playerNationId;
  const encounter = state.encounters?.[viewer];
  const ruins = new Set(state.history.at(-1)?.entries.filter(e=>e.data?.pcFall && e.data.destroyed).map(e=>e.hexes?.[0]));
  const mounted = new Set(Object.values(state.armies).filter(a=>a.nationId===viewer&&(a.troops.heavyCav?.count||a.troops.lightCav?.count)).map(a=>a.hex));
  const places: (Point & { seed:number; pc:GameState['pcs'][string] | undefined;
    birds:boolean; crebain:boolean; volcano:boolean; dragon:boolean; horse:boolean; rubble:boolean })[] = [];
  const streams: { a:Point; b:Point; seed:number; shore:boolean; fall:boolean | undefined }[] = [];
  for (const {hex,c} of tiles) {
    const seed = ((hex.col*71+hex.row*103)%119)/119;
    const site = hex.pcId && layers.pcs ? state.pcs[hex.pcId] : undefined;
    const pc = site && site.nationId===viewer ? site : undefined;
    const birds = hex.terrain==='forest' && seed<.29;
    // The crebain of Dunland: black birds, spies of Saruman.
    const crebain = birds && inDunland(state.scenarioId,hex);
    const volcano = terrainStyle(state.scenarioId,hex)==='volcano';
    const dragon = encounter?.stage==='dragon' && encounter.hex===hex.id;
    const horse = layers.units && mounted.has(hex.id) && !isWater(hex.terrain);
    const rubble = layers.pcs && ruins.has(hex.id);
    if (pc || birds || volcano || dragon || horse || rubble) {
      places.push({ ...worldToScreen(cam,vp,c), seed, pc, birds, crebain, volcano, dragon, horse, rubble });
    }
    for (let i=0;i<6;i++) {
      const edge=i as HexEdge;
      const river=layers.rivers && hex.edges[edge]?.includes('river');
      let shore=false;
      if (!river && !isWater(hex.terrain)) {
        const n=neighborOffset(hex,edge);
        shore=isWater(state.hexes[n.col+','+n.row]?.terrain);
      }
      if(!river && !shore) continue;
      if(river && i>2 && hex.terrain!=='mountains') continue;
      const [a,b]=edgePts(c,edge);
      streams.push({a:worldToScreen(cam,vp,a),b:worldToScreen(cam,vp,b),seed,shore,fall:river&&hex.terrain==='mountains'});
    }
  }
  // The Withered Heath dragons (scenery, not encounters) circle wide over the heath and the hills
  // around it, one loop per landmark hex. A dragon met there by our characters takes that hex's place.
  const sighted = dragonSightings(state);
  const heath = [...landmarksFor(state.scenarioId)].filter(([id,m])=>m.kind==='heathDragon' && !sighted.has(id))
    .map(([id])=>hexToPixel(parseHexId(id),HEX_SIZE));
  const heathCentre = heath.length ? worldToScreen(cam,vp,{ x:heath.reduce((s,p)=>s+p.x,0)/heath.length, y:heath.reduce((s,p)=>s+p.y,0)/heath.length }) : null;
  // Scenery like every other landmark: the flyers show over the fog of war too.
  const flyers = heathCentre ? heath.map((_,i)=>({
    rx:z*(2.6+i*.9), ry:z*(1.25+i*.35), period:30+i*9, phase:i*2.4, dir:i%2 ? -1 : 1, height:z*(.75+i*.2),
  })) : [];
  // Mûmakil, caravans and chariots wander their region (one walker per landmark hex): a meandering path
  // from mixed sine waves, so it never retraces a loop, with grazing stops. Like all scenery they show
  // over the fog of war.
  const herds = new Map<LandmarkKind, Point[]>();
  if (!layers.owners) for (const [id,m] of landmarksFor(state.scenarioId)) {
    if (m.kind==='heathDragon' || !ROAMING_LANDMARKS.has(m.kind)) continue;
    const list = herds.get(m.kind) ?? [];
    list.push(hexToPixel(parseHexId(id),HEX_SIZE));
    herds.set(m.kind,list);
  }
  const PACE: Partial<Record<LandmarkKind, number>> = { mumakil:.22, caravan:.3, chariot:.75 }; // hexes per second
  const REST: Partial<Record<LandmarkKind, number>> = { mumakil:14, caravan:11 }; // seconds between stops; none for chariots
  const walkers = [...herds].flatMap(([kind,pts])=>{
    const cx = pts.reduce((s,p)=>s+p.x,0)/pts.length, cy = pts.reduce((s,p)=>s+p.y,0)/pts.length;
    const span = Math.max(...pts.map(p=>Math.hypot(p.x-cx,p.y-cy)));
    const rx = span+.6, ry = .7+span*.25;
    return pts.map((_,i)=>({ kind, cx, cy, rx, ry, w:(PACE[kind] ?? .3)/rx, rest:REST[kind] ?? 0, seed:i*2.17+kind.length }));
  });
  const wander = (w: (typeof walkers)[number], t: number) => {
    // Warped time: the walker slows to a halt once per `rest` seconds, then sets off again.
    const s = w.rest ? t - w.rest/(2*Math.PI)*Math.sin(2*Math.PI*t/w.rest) : t;
    const a = w.w*s, k = w.seed;
    const x = w.cx + w.rx*(.62*Math.sin(a+k) + .38*Math.sin(2.31*a+k*1.7));
    const y = w.cy + w.ry*(.58*Math.sin(.83*a+k*2.3) + .42*Math.sin(1.93*a+k*.6));
    const dx = .62*Math.cos(a+k) + .38*2.31*Math.cos(2.31*a+k*1.7);
    return { x, y, s, west: dx < 0 };
  };
  const size = z*.5, R = artBucket(size);
  return (ctx:CanvasRenderingContext2D,ms:number)=>{
    const t=ms/1000;
    ctx.save();
    const dot=(color:string,x:number,y:number,w=2,h=2)=>{
      ctx.fillStyle=color;
      ctx.fillRect(Math.round(x),Math.round(y),w,h);
    };
    for(const {a,b,seed,shore,fall} of streams) {
      const phase=(t*.33+seed)%1;
      ctx.globalAlpha=Math.sin(phase*Math.PI)*.95;
      const at=.16+.64*phase;
      for(let j=0;j<(shore?8:5);j++) {
        const f=at+j*.027;
        const x=a.x+(b.x-a.x)*f, y=a.y+(b.y-a.y)*f;
        dot('#caffff',x,y,3,2);
        if(shore) dot('#fffde3',x,y+3*Math.sin(phase*Math.PI),2,1);
        if(fall) dot('#b5fbff',x+j,y+(t*22+j)%8,1,4);
      }
    }
    for(const {x,y,seed,pc,birds,crebain,volcano,dragon,horse,rubble} of places) {
      const time=t+seed*49;
      ctx.globalAlpha=.88;
      if (pc && !layers.owners) {
        if(z>=48) {
          const step=Math.sin(time*11);
          const vx=x+Math.sin(time*1.35)*z*.26, vy=y+z*.38-Math.abs(step);
          dot('#321e24',vx-3,vy-8,6,8);
          dot('#ffca88',vx-1,vy-7,3,3);
          dot('#ce743b',vx-2,vy-4,4,4);
          for(const d of [-1,1]) dot('#201b24',vx-1+d*(1+step),vy,2,2);
        }
        if(pc.fortification!=='none') {
          const px=x+z*.59; // a torch at the walls' right flank
          dot('#ff6722',px,y+2,3,4);
          dot('#ffe294',px+1,y+1+Math.sin(time*9),2,3);
        }
      }
      if((pc && !layers.owners) || rubble || volcano) {
        for(let i=0;i<6;i++) {
          const u=(time*.33+i/6)%1, size=2+Math.floor(u*z*.2);
          ctx.globalAlpha=(1-u)*.84;
          dot(rubble||volcano?'#281d27':'#e5e0c7',x-z*.19-u*z*.38+Math.sin(7*u+time*3)*2,y-z*(.26+u*.61),size,size);
        }
        if(volcano && time%10<2) for(let j=0;j<12;j++) {
          const u=(time+j/12)%1;
          ctx.globalAlpha=1-u;
          dot('#ff8130',x+Math.sin(j*8)*u*z*.5,y-z*(.25+u*(1-u)*1.8));
        }
      }
      if(volcano) {
        // Mount Doom: a breathing glow in the crater, lava crawling down the flanks,
        // a towering ash plume leaning east, and a fountain of fire every few seconds.
        const rimY=y-z*.36;
        const pulse=.55+.45*Math.sin(t*2.1);
        ctx.globalAlpha=.35+.4*pulse;
        ctx.fillStyle='#ff5a14';
        ctx.fillRect(Math.round(x-z*.2),Math.round(rimY-z*.06),Math.round(z*.4),Math.max(2,Math.round(z*.1)));
        ctx.globalAlpha=.5*pulse;
        dot('#ffe58a',x-z*.1,rimY-z*.03,Math.max(2,Math.round(z*.2)),2);
        for(const [slope,len,speed] of [[-.72,.6,.23],[.44,1,.17],[.04,.34,.29]] as const) {
          for(let j=0;j<4;j++) {
            const u=(t*speed+j/4)%1;
            if(u>len) continue;
            const span=z*(.18+.46*u**1.5);
            const lx=x+span*slope+Math.sin(u*15)*z*.042, ly=rimY+u*z*.76;
            ctx.globalAlpha=1-u/len*.7;
            dot('#ffdb55',lx,ly,2,2);
            dot('#ff6314',lx-1,ly+2,3,1);
          }
        }
        for(let i=0;i<14;i++) {
          const u=(t*.09+i/14)%1, size=2+Math.floor(u*z*.36);
          ctx.globalAlpha=(1-u)*.7;
          dot(i%3?'#3a2b30':'#5e4448',x+u*z*.9+Math.sin(i*2.3+t)*z*.08-size/2,rimY-z*(.15+u*1.5),size,Math.ceil(size*.8));
          if(u<.25 && i%2) { ctx.globalAlpha=(1-u*4)*.6; dot('#ff8130',x+u*z*.4,rimY-z*(.15+u*1.2),2,2); }
        }
        const burst=t%7;
        if(burst<1.6) for(let j=0;j<18;j++) {
          const a=(j/18-.5)*1.6, u=burst/1.6, v=z*(.5+(j%4)*.18);
          ctx.globalAlpha=1-u;
          dot(j%3?'#ff9c25':'#ffe46a',x+Math.sin(a)*v*u,rimY-Math.cos(a)*v*u*1.4+z*u*u*.9,2,2);
        }
      }
      ctx.globalAlpha=.95;
      if (birds && time%9<5) for(let j=0;j<(crebain?6:3);j++) {
        const bx=x+z*((time%9)*.54-1.3)-j*12, by=y-z*.43+Math.sin(j*4)*6;
        const ink = crebain ? '#050407' : '#241c29';
        dot(ink,bx,by,3,3);
        for(const d of [-1,1]) for(let k=1;k<=2;k++) {
          const wing=by+Math.sin(time*8+j)*k*1.6;
          dot(ink,bx+2*d*k,wing,3,3);
          if (!crebain) dot('#fff4cb',bx+2*d*k,wing,3,1);
        }
      }
      if(dragon) {
        const dx=x+Math.sin(t)*z*.66,dy=y+Math.cos(t)*z*.34;
        for(let j=-11;j<=11;j++) dot('#461629',dx+j,dy-Math.abs(j)*.53*Math.sin(6*t),1,Math.max(1,5-Math.floor(Math.abs(j)*.4)));
        dot('#f39639',dx+3,dy,2,2);
      }
      if(horse && !layers.owners && z>46) {
        const hx=x-z*.38, hy=y+z*.22;
        dot('#41212a',hx,hy,11,6);
        for(const i of [1,8]) dot('#291920',hx+i,hy+5,2,4);
        dot('#b46b3a',hx+1,hy+1,8,3);
        dot('#572635',hx+8,hy-3,3,7);
        dot('#864128',hx+8,hy-4+Math.sin(time*2),6,4);
        dot('#fce492',hx+10,hy-3+Math.sin(time*2),1,1);
      }
    }
    const meteor=t%47;
    if(meteor<.75 && places.length) for(let i=0;i<16;i++) {
      ctx.globalAlpha=(1-i/16)*Math.sin(Math.PI*meteor/.75);
      dot('#fff8c6',vp.width*.23+meteor*220-i*3,vp.height*.09+meteor*90-i,3,1);
    }
    if (walkers.length) {
      ctx.save();
      ctx.imageSmoothingEnabled=false;
      ctx.globalAlpha=1;
      for (const w of walkers) {
        const m=wander(w,t);
        const g=worldToScreen(cam,vp,{ x:m.x, y:m.y+.12 });
        if (g.x<-z*2 || g.x>vp.width+z*2 || g.y<-z*2 || g.y>vp.height+z*2) continue;
        // Steps follow the distance walked, so the legs rest while the walker stops.
        const sprite=landmarkSprite(w.kind,R,Math.floor(m.s*(w.kind==='chariot' ? 8 : 4)));
        ctx.save();
        ctx.translate(Math.round(g.x),Math.round(g.y));
        if (m.west) ctx.scale(-1,1); // the sprites face east
        drawSprite(ctx,sprite,0,0,size);
        ctx.restore();
      }
      ctx.restore();
    }
    // Heath dragons last: they fly above everything, their shadows sliding over the ground below.
    if (heathCentre) {
      ctx.save();
      ctx.imageSmoothingEnabled=false;
      const scale=Math.max(.3,z/95);
      for (const f of flyers) {
        const a=f.dir*t*2*Math.PI/f.period+f.phase;
        // A wobbling ellipse, so the loop drifts over different hexes each time round.
        const wob=1+.18*Math.sin(t*2*Math.PI/(f.period*2.7)+f.phase);
        const gx=heathCentre.x+Math.cos(a)*f.rx*wob, gy=heathCentre.y+Math.sin(a)*f.ry*wob;
        const vx=-Math.sin(a)*f.dir;
        const bob=Math.sin(t*4.6+f.phase)*z*.04;
        if (gx<-z*2 || gx>vp.width+z*2 || gy<-z*2 || gy>vp.height+z*2) continue;
        ctx.globalAlpha=.22;
        ctx.fillStyle='#1d1408';
        ctx.beginPath();
        ctx.ellipse(gx,gy,z*.32,z*.07,0,0,Math.PI*2);
        ctx.fill();
        ctx.globalAlpha=1;
        flyingDragon(ctx,t+f.phase,gx,gy-f.height+bob,scale,vx>=0 ? 1 : -1);
      }
      ctx.restore();
    }
    ctx.restore();
  };
}
