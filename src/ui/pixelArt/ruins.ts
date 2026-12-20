import { newCanvas, rand, type Sprite } from '../map/sprites';

const cache = new Map<number, Sprite>();

/** A broken gate flanked by the remains of two curtain walls. */
export function ruins(seed: number): Sprite {
  const key = seed & 7;
  const cached = cache.get(key);
  if (cached) return cached;
  const [canvas, ctx] = newCanvas(80, 60);
  const random = rand(key + 743);
  const block = (color:string,x:number,y:number,w:number,h:number) => {
    ctx.fillStyle = color;
    ctx.fillRect(x,y,w,h);
  };
  const stone = (x:number,y:number) => {
    block('#281d25',x,y,7,5);
    block(random()<.5?'#75625b':'#514348',x+1,y+1,5,3);
    block('#b39877',x+1,y+1,4,1);
  };
  for (let i=0;i<70;i++) {
    const x = Math.floor(random()*62)-31;
    const y = Math.floor((random()-.5)*(19-Math.abs(x)*.4));
    block('#321d23a3',38+x,40+y,7,4);
  }
  for (let i=0;i<10;i++) {
    const courses = [2,3,2,6,0,0,5,3,2,1][i]! + Math.floor(random()*3);
    for (let j=0;j<courses;j++) stone(9+i*6+j%2,37-j*4);
  }
  for (let i=0;i<28;i++) {
    const x=8+Math.floor(random()*58), y=39+Math.floor(random()*8);
    if (i%3===0) stone(x,y);
    else block(i%2?'#e0481c':'#ffb439',x,y,3,2);
  }
  const sprite = {canvas,ox:40,oy:30,r:48};
  cache.set(key,sprite);
  return sprite;
}
