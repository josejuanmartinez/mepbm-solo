import { brush, ink } from './brush';

// Profile in flight, with independent wing joints and a travelling wave along the tail.
function makePainter() {
  const { canvas, ctx, box, line, oval, poly } = brush(108,70,'flight');
  return (target: CanvasRenderingContext2D, t: number, x: number, y: number, scale: number, facing: number) => {
    ctx.clearRect(0,0,108,70);
    const flap = t*4.6;
    const stroke = Math.cos(flap);
    function wing(far: boolean) {
      const root = far ? 60 : 56;
      const wrist = root + 6 + 4*stroke;
      const y = 31 - (far ? 13 : 17)*stroke;
      const tip = wrist - (far ? 22 : 36);
      const high = y - 10*Math.cos(flap-.65);
      const shade = far ? '#52182f' : '#9d2430';
      poly(ink,root,36,wrist,y-2,tip,high,tip+10,y+6,tip+12,y+4,root-15,33,root-12,31,root-7,37);
      poly(shade,root,35,wrist,y,tip+3,high+1,tip+10,y+5,tip+12,y+3,root-15,32,root-12,30,root-7,36);
      line(root,34,wrist,y,ink,2);
      line(wrist,y,tip,high,ink,2);
      if (!far) {
        line(wrist,y,root,33,'#fa7440');
        line(wrist,y,tip+2,high,'#fa7440');
        line(wrist,y,tip+11,y+4,'#db4024');
        line(wrist,y,root-15,32,'#d44024');
      }
    }
    wing(true);
    for (let i=0;i<46;i++) {
      const y=36+Math.sin(i*.15-flap*.65)*(46-i)*.16;
      const r=1+Math.floor(i/14);
      oval(i+3,y,r,r,ink);
      oval(i+3,y,r-1,r-1,'#ae3027');
    }
    for (let i=0;i<29;i++) {
      const y=35-8*Math.sin(i*.064);
      oval(49+i,y,5,4,ink);
      oval(49+i,y,4,3,'#9b2327');
      box(49+i,y+2,1,1,'#ed923c');
      if (i%4===0) line(49+i,y-4,46+i,y-7,ink);
    }
    oval(51,35,13,6,ink);
    oval(51,35,11,5,'#882032');
    line(48,39,39,43,ink,2);
    line(61,38,56,42,ink,2);
    wing(false);
    poly(ink,72,29,67,18,79,23,89,26,89,31,79,30);
    poly('#c43621',73,28,71,22,78,24,87,27,87,29,79,28);
    box(78,25,3,2,'#ffec70');
    box(86,27,1,1,ink);
    const fire = t%7;
    if (fire>3 && fire<4.2) {
      const length = Math.sin((fire-3)*Math.PI/1.2)*18;
      for(let j=0;j<length;j++) oval(89+j,30+j*.48+Math.sin(flap*5+j),1,1+Math.floor(j/5),j<8?'#fff5a6':j<14?'#ff9b1c':'#f44316');
    }
    target.save();
    target.translate(Math.round(x),Math.round(y));
    target.scale(scale*facing,scale);
    target.drawImage(canvas,-54,-35);
    target.restore();
  };
}

// One scratch surface, allocated only when a dragon is actually visible.
let paint: ReturnType<typeof makePainter> | undefined;
export function flyingDragon(target: CanvasRenderingContext2D, t: number, x: number, y: number, scale: number, facing = 1) {
  paint ??= makePainter();
  paint(target,t,x,y,scale,facing);
}
