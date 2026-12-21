import { wraiths } from './portrait';
import { MASK_KEYS, wraithMasks } from './wraithMasks';
import { brush, ink, light } from './brush';

export function darkEye(id:string,color:string) {
  const {canvas,ctx,box,oval,line,poly,rnd}=brush(56,60,id);
  for(let i=0;i<20;i++) {
    const x=4+rnd(47), y=9+rnd(16);
    poly('#621622',x-4,33,x-2,y+7,x+2,y-6,x+2,y+6,x+5,30);
    poly('#f45a17',x-2,30,x+1,y+1,x+4,30);
  }
  for(let i=-27;i<=27;i++) {
    const r=Math.round(17*(1-(i/27)**2));
    for(const [w,c] of [[r+2,ink],[r,'#b52e16'],[r-3,'#ff912a'],[r-6,'#ffe778']] as const)
      if(w>=0) box(28+i,32-w,1,2*w+1,c);
  }
  const wraith=wraiths[Number(id.slice(1))-11];
  if (wraith) {
    oval(28,32,14,16,color);
    oval(28,32,12,15,ink);
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(28,32,11,14,0,0,Math.PI*2);
    ctx.clip();
    const mask=wraithMasks[wraith]!, tones=mask.palette.split(' ');
    mask.rows.forEach((row,y)=>[...row].forEach((v,x)=>{ if(v!=='.') box(17+x,18+y,1,1,tones[MASK_KEYS.indexOf(v)]!); }));
    ctx.restore();
  } else {
    // The Dark Lieutenants have no individual Ringwraith.
    oval(28,32,12,15,ink);
    oval(28,32,10,14,color);
    poly(ink,28,15,33,29,33,36,28,49,23,36,23,29);
    box(22,23,3,3,light);
  }
  for(const d of [-1,1]) line(28,55,28+d*20,45,'#731b17',2);
  return canvas;
}
