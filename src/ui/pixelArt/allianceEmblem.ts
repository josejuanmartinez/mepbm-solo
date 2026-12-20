import { nationLogo } from '../heraldry';
import { darkEye } from './darkEye';
import { brush, gold, ink, light } from './brush';

/** The seeing stone holds the same device as the nation's map badge. */
export function allianceEmblem(side:'free'|'dark',color:string,id:string,scenario:string) {
  const {canvas,ctx,box,oval,line,poly,star}=brush(56,60,id);
  canvas.className='alliance-emblem';
  canvas.setAttribute('aria-hidden','true');
  if (side==='free') {
    poly(ink,14,39,42,39,36,49,46,56,46,59,10,59,10,56,20,49);
    poly('#99562e',16,40,40,40,34,49,43,56,13,56,22,49);
    box(14,55,29,2,gold);
    box(19,51,19,2,light);
    oval(28,24,24,24,ink);
    oval(28,24,22,22,'#76d4fd');
    oval(28,24,21,21,'#142d54');
    const logo=nationLogo(id,scenario);
    if(logo) {
      const img=new Image();
      img.onload=()=>{
        ctx.save();
        ctx.beginPath();
        ctx.arc(28,24,20.5,0,Math.PI*2);
        ctx.clip();
        ctx.drawImage(img,7,3,42,42);
        const sheen=ctx.createRadialGradient(27,21,10,28,24,21);
        sheen.addColorStop(0,'#00000000');
        sheen.addColorStop(.8,'#03143855');
        sheen.addColorStop(1,'#29bdedaa');
        ctx.fillStyle=sheen;
        ctx.fillRect(6,2,44,44);
        ctx.restore();
        line(12,15,17,9,'#94ecff',2);
        star(15,11,3);
      };
      img.src=logo.url;
    }
    for(const d of [-1,1]) {
      line(28+d*6,48,28+d*18,41,gold,2);
      line(28+d*18,41,28+d*21,34,light,2);
    }
    oval(28,48,5,4,ink);
    oval(28,48,3,3,color);
    box(27,46,2,1,'#fff');
  } else {
    ctx.drawImage(darkEye(id,color),0,0);
  }
  return canvas;
}
