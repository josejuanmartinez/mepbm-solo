import { isWater, type Terrain } from '../../engine/types';
import { settlement } from '../pixelArt/retro/settlements';

const ease = (v: number) => v * v * (3 - 2 * v);
const W = 560, H = 158;
type Brush = CanvasRenderingContext2D;

// Sky, horizon, distant ridge, near ridge, ground, shadow, sunlit details.
const palettes: Record<Terrain, string[]> = {
  plains: ['#587da2','#ffdda0','#968399','#506678','#91a34c','#526333','#d9cd6b'],
  hills: ['#735f97','#ffbe79','#ab7471','#63566a','#a59150','#645235','#f1c96a'],
  mountains: ['#384776','#f8cacf','#887da1','#414866','#a3acb7','#5c6378','#e3edf3'],
  forest: ['#437777','#f2d189','#658060','#294c44','#697f3e','#314f36','#bfd563'],
  swamp: ['#535673','#c1cc99','#6d826f','#375552','#597467','#263d42','#99b478'],
  desert: ['#b65545','#ffe696','#e8a24d','#bd663e','#eba454','#b36338','#ffda7c'],
  wasteland: ['#351f40','#f5753e','#993e38','#492739','#543a45','#291e30','#ea7249'],
  coast: ['#50849f','#ffe4aa','#6992aa','#35647b','#dbb976','#a07f51','#ffebac'],
  sea: ['#394773','#f1aca0','#756f86','#484766','#33778e','#20415f','#89d4cf'],
  coastalWaters: ['#437fa4','#ffcb88','#806d86','#4b5c72','#339498','#1d5469','#91ebe0'],
};

export function surface(width = W) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return ctx;
}

export function box(ctx: Brush, color: string, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

const views = new Map<string, HTMLCanvasElement>();
/** Open country by the painter of the settlement scenes, at a fixed hour (0-72: 20 is night, 55 is day). */
export function wilds(terrain: Terrain, hex: string, hour = 55): HTMLCanvasElement {
  const id = [terrain, hex, hour].join('|');
  let canvas = views.get(id);
  if (!canvas) {
    const ctx = surface();
    settlement({ key: 'wilds' + hex, scenario: '', nation: 4, size: 'camp', fort: 'none', terrain, harbor: false, color: '#956139' }).paint(ctx, 2, 0, W, hour);
    canvas = ctx.canvas;
    if (views.size >= 24) views.delete(views.keys().next().value!);
    views.set(id, canvas);
  }
  return canvas;
}

// The wide strip behind hex cards. Render the scenery once. The seed belongs to this hex, independent of game RNG.
export function landscape(terrain: Terrain, hex: string, width = W) {
  if (width === W) return wilds(terrain, hex);
  const ctx = surface(width);
  const density = width/W;
  let seed = [...hex].reduce((a,c) => a * 31 + c.charCodeAt(0), 1);
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const [sky,haze,far,near,ground,shade,light] = palettes[terrain] as [string,string,string,string,string,string,string];
  const sea = isWater(terrain), coast = terrain === 'coast', barren = terrain === 'wasteland';
  const mountains = terrain === 'mountains', dunes = terrain === 'desert';
  const woods = terrain === 'forest' || terrain === 'swamp';
  const skyFill = ctx.createLinearGradient(0,0,0,74);
  skyFill.addColorStop(0,sky);
  skyFill.addColorStop(1,haze);
  ctx.fillStyle = skyFill;
  ctx.fillRect(0,0,width,80);
  const sun = Math.floor(width/2 - 115 + rand()*230);
  for (let y=-17; y<=17; y++) {
    const dx = Math.round(Math.sqrt(289-y*y));
    box(ctx,barren ? '#ff8b38' : '#fff3bb',sun-dx,36+y,dx*2,1);
  }
  ctx.globalAlpha = .43;
  for (let i=0; i<20*density; i++) {
    const x = rand()*width, y = 8+rand()*39;
    for (let j=0; j<5; j++) box(ctx,barren ? near : haze,x+rand()*36,y-j*2,64-j*11,2);
  }
  ctx.globalAlpha = 1;
  for (const layer of [0,1]) {
    const high = mountains || barren;
    const step = high ? 46 : 84;
    let left = 60;
    for (let x=0; x<width; x+=step) {
      const right = 57 + 12*layer - rand()*(high ? 47 : terrain === 'hills' ? 32 : 20);
      for (let j=0; j<step; j++) {
        const t = high ? j/step : ease(j/step);
        const y = Math.floor(left + (right-left)*t + rand()*(high ? 4 : 1));
        box(ctx,layer ? near : far,x+j,y,1,80-y);
        if (mountains && y<32) box(ctx,layer ? '#bcbacf' : '#f7e3db',x+j,y,1,(32-y)*.65+rand()*4);
        if (dunes && right<left) box(ctx,'#ffcb71',x+j,y,1,2);
      }
      left = right;
    }
  }
  if (coast || sea) {
    box(ctx,coast ? '#37899b' : ground,0,59,width,22);
    for (let i=0; i<105*density; i++) box(ctx,'#aedfd6',rand()*width,60+rand()*19,rand()*13,1);
  } else if (!dunes) {
    for (let i=0; i<(woods ? 230 : 60)*density; i++) {
      const x = Math.floor(rand()*width), height = 4+Math.floor(rand()*(woods ? 46 : 12));
      const color = i%3 ? shade : near;
      box(ctx,color,x,76-height,2,height);
      if (barren) continue;
      for (let j=0; j<height*.84; j+=2) {
        const r = Math.floor(j*.33)+1;
        box(ctx,color,x-r,76-height+j,2*r+1,2);
      }
    }
  }
  box(ctx,ground,0,76,width,H-76);
  for (let i=0; i<520*density; i++) {
    const y = 76+rand()*82, x = rand()*width;
    ctx.globalAlpha = .2+rand()*.45;
    box(ctx,i%3 ? shade : light,x,y,(sea ? 18 : 8)*rand()+1,y>124 ? 2 : 1);
    if (!sea && !dunes && i%5 === 0) box(ctx,shade,x+1,y-2,1,3);
  }
  ctx.globalAlpha = 1;
  if (dunes && width>W) {
    for(let ridge=0;ridge<3;ridge++) {
      const phase=rand()*6;
      const sunlit=['#eeab56','#d98440','#b45930'][ridge]!;
      const dark=['#c36a3a','#a54c32','#753135'][ridge]!;
      for(let x=0;x<width;x++) {
        const wave=phase+x/(45+ridge*13);
        const y=Math.round(87+ridge*27+13*Math.sin(wave)+5*Math.sin(2*wave));
        // A slanting slip face follows each crest down to the next valley.
        const depth=Math.max(0, Math.round(25*(-.15-Math.cos(wave))));
        box(ctx,sunlit,x,y,1,H-y);
        if(depth) box(ctx,dark,x,y,1,depth);
        box(ctx,depth?'#dd834b':'#ffd179',x,y,1,1);
      }
    }
  }
  // Dark foreground silhouettes frame the armies.
  for (let i=0; i<width; i+=2) {
    const height = rand()*5 + Math.max(0, 1-Math.min(i,width-i)/95)*rand()*16;
    box(ctx,shade,i,H-height,2,height);
  }
  return ctx.canvas;
}

