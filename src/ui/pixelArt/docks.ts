import { newCanvas, Px, type Sprite } from '../map/sprites';

type Dock = 'port' | 'harbor';
const sprites = new Map<string,Sprite>();

/** One timber jetty for a port, a second quay and striped light tower for a harbour. */
export function dockSprite(kind:Dock,frame=0):Sprite {
  const phase=frame & 3;
  const key=kind+phase;
  const cached=sprites.get(key);
  if(cached) return cached;
  const [canvas,ctx]=newCanvas(48,40);
  const p=new Px(ctx), ink='#251921';
  const large=kind==='harbor';
  p.oval(24,31,23,8,'#143646');
  p.oval(24,30,22,7,'#26788b');
  for(let j=0;j<7;j++) p.rect(6+(j*11+phase*2)%32,28+j%3*3,5,1,'#93e4de');
  function pier(x:number,y:number,length:number) {
    p.rect(x,y,length,6,ink);
    for(let i=1;i<length-1;i+=3) p.rect(x+i,y+1,2,3,'#da9a54');
    for(let i=1;i<length;i+=8) {
      p.rect(x+i,y-2,3,10,ink);
      p.rect(x+i,y-2,3,2,'#ffe5a2');
    }
  }
  pier(large?25:22,26,18);
  if(large) {
    pier(4,23,13);
    for(let y=0;y<16;y++){
      const w=3+Math.floor(y/6);
      p.rect(10-w,8+y,2*w+2,1,ink);
      p.rect(11-w,8+y,w*2,1,y%9<5?'#fff0c7':'#ce4930');
      p.rect(9+w,8+y,2,1,'#503539');
    }
    p.rect(4,3,13,7,ink);
    p.rect(7,4,7,4,'#ffb932');
    p.rect(8,4,3,3,'#fffaca');
    p.rect(6,1,9,2,'#9b3429');
  }
  const x=large?23:15, y=28+(phase===1?1:phase===3?-1:0);
  p.rect(x-1,y-20,2,20,ink);
  p.rect(x+1,y-20,7,3,'#cf452b');
  for(let j=0;j<13;j++) {
    const w=1+Math.floor(j*.65);
    p.rect(x-1-w,y-15+j,w,1,ink);
    p.rect(x-w,y-15+j,w-1,1,'#fff3ca');
    p.rect(x+1,y-14+j,w*.64,1,'#efca84');
  }
  for(let j=0;j<5;j++) p.rect(x-12+j,y+j,24-j*2,1,ink);
  p.rect(x-9,y+1,18,1,'#b56538');
  p.rect(x-7,y+5,16,1,'#d4fff3');
  const sprite={canvas,ox:24,oy:20,r:40};
  sprites.set(key,sprite);
  return sprite;
}
