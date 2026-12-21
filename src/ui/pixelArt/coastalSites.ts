import { brush, ink } from './brush';

export function weathertop() {
  const { canvas, box, line, oval, poly, rnd } = brush(224, 138, 'amonsul');
  oval(112,114,110,21,'#3f4934');
  poly('#737b46',1,114,48,77,64,49,163,49,187,86,223,115,124,132);
  poly('#52583e',110,129,157,49,191,90,222,115);
  for (let i=0;i<36;i++) {
    const x=53+rnd(116), y=62+rnd(42);
    line(x,y,x+(x-112)*.25,y+9+rnd(12),i%3 ? '#66604b' : '#968662',3);
  }
  oval(112,54,51,13,'#abb05c');
  for (let i=0;i<44;i++) {
    const a=i*Math.PI/22;
    const x=112+Math.cos(a)*46, y=54-Math.sin(a)*11;
    const h=i>11 && i<20 ? 22+rnd(16) : 5+rnd(10);
    if (i===32 || i===33) continue;
    box(x-4,y-h,9,h,ink);
    box(x-3,y-h,7,h-1,'#716c64');
    box(x-3,y-h,3,h-1,'#b3a68a');
    box(x-4,y-h,9,2,'#e5d6b7');
  }
  for (let i=0;i<68;i++) {
    const x=111+Math.sin(i*.108)*(6+i*.33);
    box(x-3-i*.08,65+i,6+i*.16,1,i%4 ? '#b49665' : '#7b654b');
  }
  return canvas;
}
