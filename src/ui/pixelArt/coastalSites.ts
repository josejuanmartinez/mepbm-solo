import { brush, gold, ink, light } from './brush';

// Water that belongs to the settlement stays visible when the backdrop is removed.
export function waterfront(key: string, buildingsOnly: boolean) {
  const { canvas, box, line, oval, poly, rnd } = brush(248, 158, key);
  const lake = key === 'esgaroth';
  const corsair = key === 'havensofumbar';
  const west = key === 'mithlondwest';
  if (buildingsOnly) oval(124, 115, 123, 40, '#163f5e');
  if (buildingsOnly) oval(124, 113, 120, 38, lake ? '#2788a8' : '#237f91');
  for (let i = 0; i < 180; i++) {
    const a = rnd(628) / 100, r = Math.sqrt(rnd(100) / 100);
    box(123 + Math.cos(a) * r * 115, 114 + Math.sin(a) * r * 36, 3 + rnd(8), 1,
      i % 3 ? '#80ced3' : '#185876');
  }
  if (lake) {
    // Reflections of the two decks and their supporting piles.
    for (let i = 0; i < 64; i++) {
      const x = 48 + rnd(149), y = 114 + rnd(22);
      box(x, y, 2 + rnd(6), 2, i % 4 ? '#195479' : '#eead5c');
    }
    return canvas;
  }

  function sail(x: number, y: number, h: number) {
    poly(ink, x-24,y-6, x+23,y-6, x+16,y+2, x-16,y+2);
    box(x-17,y-5,34,2,corsair ? '#b76531' : light);
    box(x,y-h,2,h-5,ink);
    poly(corsair ? '#1d1828' : '#fff5db', x+2,y-h+2, x+20,y-12, x+2,y-9);
    poly(corsair ? '#492534' : '#c6e7ea', x-2,y-h+7, x-18,y-10, x-2,y-12);
    poly(corsair ? '#ce412b' : '#429597', x,y-h, x+13,y-h+3, x,y-h+6);
    line(x-20,y+4,x+21,y+4,'#a5e8e4');
  }
  if (corsair) {
    // The sea gate between the red sandstone bastions of Umbar.
    for (const d of [-1,1]) {
      const x = 124 + d * 59;
      box(x-49,70,98,36,'#73342a');
      box(x-49,71,98,9,'#d78949');
      for (let j = -4; j <= 4; j++) box(x+j*11-3,64,7,9,'#e5a450');
      for (const offset of [-31, 0, 31]) {
        const cx = x + offset, y = offset ? 49 : 28;
        box(cx-12,y,25,108-y,'#542737');
        box(cx-11,y,16,104-y,'#c06437');
        box(cx-10,y,4,103-y,'#f0aa59');
        box(cx-15,y,31,7,'#ffc471');
        poly('#632837',cx-14,y,cx,y-15,cx+14,y);
        for (let j=y+12;j<96;j+=17) box(cx-2,j,5,10,ink);
      }
    }
    oval(124,87,20,19,ink);
    box(104,87,40,20,ink);
    sail(75,130,67);
    sail(177,134,48);
  } else {
    // The western beacon and eastern quays face one another across the gulf.
    const facing = west ? 1 : -1;
    for (let j = -3; j <= 3; j++) {
      const x = 124+j*29;
      box(x-15,80,31,29,'#e1d7b8');
      oval(x,105,11,18,'#22576e');
      box(x-15,79,31,4,light);
    }
    for (let j = -2; j <= 2; j++) {
      const x = 124+j*40*facing, h = [52,22,44,57,68][j+2]!;
      const w = j === -1 ? 12 : 9;
      box(x-w,h,2*w,83-h,'#fff5d5');
      box(x+3,h,w-3,83-h,'#8eacbb');
      poly('#165970',x-w-5,h,x,h-21,x+w+5,h);
      line(x-w-5,h,x,h-21,'#96e5da',2);
      box(x-w-3,h,2*w+6,3,gold);
      for (let y=h+7;y<79;y+=14) box(x-4,y,5,9,'#35637b');
      if (j === -1) box(x-6,h+5,10,9,light);
    }
    sail(124+facing*42,133,61);
    sail(124-facing*63,122,36);
  }
  return canvas;
}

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
