import type { Fortification, PcSize } from '../../engine/types';
import { motion } from '../logic/motion';
import { hash } from './brush';
import { colors, illustration } from './scenes';
import { vista } from './vistas';

// Keep the same centre crop as the still illustration. Only visible cards need a painter.
export function livingPlace(id: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 248;
  canvas.height = 158;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const [name, year, nation, size, fort] = id.split('|');
  const offset = hash(id) % 71;
  let paint: ((time: number) => void) | undefined;
  let frozen = false;
  function tick() {
    if (!canvas.isConnected) return;
    if (document.hidden || !canvas.getClientRects().length) {
      setTimeout(tick, 400);
      return;
    }
    if (!paint) {
      const color = colors[Number(nation!.slice(1))] ?? colors[0]!;
      const view = vista(name!, year!, nation || null, color, size as PcSize, fort as Fortification);
      const base = view ? null : illustration('places', id);
      paint = t => {
        if (view) {
          ctx.save();
          ctx.translate(-156, 0);
          view.paint(ctx,t);
          ctx.restore();
        } else {
          ctx.drawImage(base!,0,0);
          for(let j=0;j<7;j++){
            const f=(t*.3+j/7)%1;
            const r=2+Math.floor(f*5);
            ctx.fillStyle='rgba(237,226,207,'+(.65*(1-f))+')';
            ctx.fillRect(Math.round(112+f*23+Math.sin(t*2+f*6)*3),Math.round(58-46*f),r,r);
          }
        }
        // A small flock crosses the skyline between the larger movements.
        const x=((t+offset)*21)%330-28;
        ctx.fillStyle='#221829';
        for(let i=0;i<3;i++){
          const bx=Math.floor(x)-i*9, by=Math.round(24+Math.sin(t+i)*4+i*4);
          const wing=Math.round(2*Math.sin(t*7+i));
          ctx.fillRect(bx,by,3,2);
          for(const d of [-1,1])ctx.fillRect(bx+d*2,by+wing,3,1);
        }
      };
    }
    if (!motion.matches || !frozen) paint(motion.matches ? 0 : performance.now()/1000);
    frozen = motion.matches;
    setTimeout(tick, frozen ? 400 : 100);
  }
  requestAnimationFrame(tick);
  return canvas;
}
