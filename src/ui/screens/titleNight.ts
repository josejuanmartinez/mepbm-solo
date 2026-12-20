import { brush } from '../pixelArt/brush';

/** Static 16-bit skyline, drawn once behind the two animated side panels. */
export function titleNight() {
  const {canvas,box,rnd}=brush(512,288,'evening');
  canvas.className='title-night';
  canvas.setAttribute('aria-hidden','true');
  const bands = ['#100e1d','#191629','#241c32','#33243e','#523047','#88424c','#c2684d','#eda65c'];
  const starts = [0,37,77,116,139,155,167,176];
  const bayer = [0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
  for (const [i,y] of starts.entries()) {
    const color=bands[i]!;
    box(0,y,512,288-y,color);
    if (!i) continue;
    const spread=i<4?12:5;
    for(let j=-spread;j<spread;j++) for(let x=0;x<512;x++) {
      const threshold=bayer[(x%4)+4*((y+j)%4)]!;
      const upper=threshold>=8+8*j/spread;
      if (upper===(j>=0)) box(x,y+j,1,1,upper?bands[i-1]!:color);
    }
  }
  for(let i=0;i<320;i++) {
    const x=rnd(512),y=rnd(138);
    const bright=rnd(9)===0;
    box(x,y,1,1,bright?'#ffe9ac':rnd(2)?'#83718c':'#564e72');
    if(bright && i%3===0) {
      box(x-1,y,3,1,'#c29b79');
      box(x,y-2,1,5,'#c29b79');
      box(x,y,1,1,'#fff5ce');
    }
  }
  for(let i=0;i<38;i++) {
    const x=rnd(512),y=121+rnd(53);
    for(let j=0;j<4;j++) box(x+rnd(20),y+j,8+rnd(30),1,j===3?'#d7856555':'#39223d77');
  }
  for(let layer=0;layer<3;layer++) {
    const rock=['#58374b','#302338','#191529'][layer]!;
    let noise=0;
    for(let x=0;x<512;x++) {
      noise=noise*.8+rnd(4)-1.5;
      const slope=Math.sin(x*.053+layer*3);
      const y=Math.round(185+layer*21+noise+12*slope+5*Math.sin(x*.14+layer));
      box(x,y,1,288-y,rock);
      if(!layer && slope<-.3) box(x,y,1,1+rnd(4),'#aa6260');
      if(layer===2 && rnd(4)===0) {
        const h=7+rnd(23);
        for(let j=0;j<h;j++) {
          const r=Math.floor(j*.24*(1-(j%6)*.06));
          box(x-r,y-h+j,2*r+1,1,rock);
        }
      }
    }
  }
  for(let x=0;x<512;x++) {
    const y=247+Math.round(7*Math.sin(x*.038));
    box(x,y,1,288-y,'#0c0b15');
    if(rnd(4)===0) {
      const h=10+rnd(32);
      for(let j=0;j<h;j++) {
        const r=Math.floor(j*.19+(j%8)*.35);
        box(x-r,y-h+j,2*r+1,1,'#0c0b15');
      }
    }
  }
  // A separate square sprite keeps the moon round at every aspect ratio.
  const moon=brush(25,25,'moon');
  moon.canvas.className='title-moon';
  moon.canvas.setAttribute('aria-hidden','true');
  moon.oval(12,13,11,11,'#cc8c54');
  moon.oval(12,12,11,11,'#ffecb3');
  moon.ctx.globalCompositeOperation='destination-out';
  moon.oval(16,9,10,10,'#000');
  return [canvas,moon.canvas];
}
