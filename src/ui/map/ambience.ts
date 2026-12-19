import { type Hex, type HexEdge, type GameState, isWater } from '../../engine/types';
import { neighborOffset, type Point } from '../../engine/hex';
import { worldToScreen, type Camera, type Viewport } from './camera';
import { edgePts, type LayerFlags } from './renderer';
import { terrainStyle } from './theme';

// Built only for tiles already admitted by the map's visibility and layer filters.
export function ambience(state: GameState, cam: Camera, vp: Viewport, tiles: {hex:Hex;c:Point}[], layers:LayerFlags) {
  const z = cam.zoom;
  const viewer = state.playerNationId;
  const encounter = state.encounters?.[viewer];
  const ruins = new Set(state.history.at(-1)?.entries.filter(e=>e.data?.pcFall && e.data.destroyed).map(e=>e.hexes?.[0]));
  const mounted = new Set(Object.values(state.armies).filter(a=>a.nationId===viewer&&(a.troops.heavyCav?.count||a.troops.lightCav?.count)).map(a=>a.hex));
  const places: (Point & { seed:number; pc:GameState['pcs'][string] | undefined;
    birds:boolean; volcano:boolean; dragon:boolean; horse:boolean; rubble:boolean })[] = [];
  const streams: { a:Point; b:Point; seed:number; shore:boolean; fall:boolean | undefined }[] = [];
  for (const {hex,c} of tiles) {
    const seed = ((hex.col*71+hex.row*103)%119)/119;
    const site = hex.pcId && layers.pcs ? state.pcs[hex.pcId] : undefined;
    const pc = site && site.nationId===viewer ? site : undefined;
    const birds = hex.terrain==='forest' && seed<.16;
    const volcano = terrainStyle(state.scenarioId,hex)==='volcano';
    const dragon = encounter?.stage==='dragon' && encounter.hex===hex.id;
    const horse = layers.units && mounted.has(hex.id) && !isWater(hex.terrain);
    const rubble = layers.pcs && ruins.has(hex.id);
    if (pc || birds || volcano || dragon || horse || rubble) {
      places.push({ ...worldToScreen(cam,vp,c), seed, pc, birds, volcano, dragon, horse, rubble });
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
  return (ctx:CanvasRenderingContext2D,ms:number)=>{
    const t=ms/1000;
    ctx.save();
    const dot=(color:string,x:number,y:number,w=2,h=2)=>{
      ctx.fillStyle=color;
      ctx.fillRect(Math.round(x),Math.round(y),w,h);
    };
    for(const {a,b,seed,shore,fall} of streams) {
      const phase=(t*.33+seed)%1;
      ctx.globalAlpha=Math.sin(phase*Math.PI)*.74;
      const at=.16+.64*phase;
      for(let j=0;j<(shore?6:3);j++) {
        const f=at+j*.027;
        const x=a.x+(b.x-a.x)*f, y=a.y+(b.y-a.y)*f;
        dot('#caffff',x,y,2,1);
        if(fall) dot('#b5fbff',x+j,y+(t*22+j)%8,1,4);
      }
    }
    for(const {x,y,seed,pc,birds,volcano,dragon,horse,rubble} of places) {
      const time=t+seed*49;
      ctx.globalAlpha=.88;
      if (pc && !layers.owners) {
        const px=x+z*.32, py=y-z*.24;
        dot('#39221a',px,py,1,11);
        for(let i=0;i<8;i++) {
          const top=py+Math.sin(time*4-i*.42);
          dot('#21182a',px+i,top,1,6);
          dot(state.nations[viewer]!.color,px+i,top+1,1,4);
        }
        if(pc.fortification!=='none') {
          dot('#ff6722',px,y+2,3,4);
          dot('#ffe294',px+1,y+1+Math.sin(time*9),2,3);
        }
      }
      if((pc && !layers.owners && seed<.57) || rubble || volcano) {
        for(let i=0;i<6;i++) {
          const u=(time*.33+i/6)%1, size=2+Math.floor(u*4);
          ctx.globalAlpha=(1-u)*.58;
          dot(rubble||volcano?'#281d27':'#e5e0c7',x+u*z*.24,y-z*(.21+u*.44),size,size);
        }
        if(volcano && time%10<2) for(let j=0;j<12;j++) {
          const u=(time+j/12)%1;
          ctx.globalAlpha=1-u;
          dot('#ff8130',x+Math.sin(j*8)*u*z*.5,y-z*(.25+u*(1-u)*1.8));
        }
      }
      ctx.globalAlpha=.95;
      if (birds && time%16<4) for(let j=0;j<3;j++) {
        const bx=x+z*((time%16)*.65-1.3)-j*6, by=y-z*.43+Math.sin(j*4)*6;
        dot('#241c29',bx,by,2,1);
        for(const d of [-1,1]) dot('#241c29',bx+2*d,by+Math.sin(time*9+j),2,1);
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
    ctx.restore();
  };
}
