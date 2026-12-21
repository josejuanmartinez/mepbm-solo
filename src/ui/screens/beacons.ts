import { rand } from '../map/sprites';

// The same pass at the two ends of the night. Work at a fixed pixel resolution.
export function paintPass(canvas: HTMLCanvasElement, dawn: boolean, season: string, banner: string) {
  canvas.width=640;
  canvas.height=300;
  const g=canvas.getContext('2d')!;
  const winter=season==='Winter';
  const warm=season==='Autumn';
  function rect(color:string,x:number,y:number,w:number,h:number) {
    g.fillStyle=color;
    g.fillRect(Math.round(x),Math.round(y),Math.ceil(w),Math.ceil(h));
  }
  function glow(x:number,y:number,r:number,color:string) {
    const light=g.createRadialGradient(x,y,0,x,y,r);
    light.addColorStop(0,color);
    light.addColorStop(1,'transparent');
    g.fillStyle=light;
    g.fillRect(x-r,y-r,r*2,r*2);
  }
  return (t:number)=>{
    const random=rand(7814);
    const rise=Math.min(1,t/2.6);
    const sky=g.createLinearGradient(0,0,0,218);
    sky.addColorStop(0,dawn?'#112039':'#030818');
    sky.addColorStop(.42,dawn?'#455670':'#172942');
    sky.addColorStop(.76,dawn?winter?'#aabfd6':warm?'#ef8f69':'#d99b86':'#495375');
    sky.addColorStop(1,dawn?'#ffe9a8':'#be7771');
    g.fillStyle=sky;
    g.fillRect(0,0,640,300);
    for(let i=0;i<320;i++) {
      const x=random()*640,y=random()*143;
      g.globalAlpha=(.55+.4*Math.sin(i+t*2))*(dawn?.5:1);
      rect('#fff4c4',x,y,i%17?1:2,1);
      if(i%17===0) rect('#fff8e0',x,y-1,1,3);
    }
    g.globalAlpha=1;
    const sunY=dawn?219-54*rise:123;
    const sunX=dawn?353:453;
    glow(sunX,sunY,dawn?150:70,dawn?'#ffd087':'#9bdfff80');
    for(let y=-17;y<=17;y++) {
      const w=Math.sqrt(300-y*y);
      rect(dawn?'#fffbd1':'#fff3d4',sunX-w,sunY+y,dawn?2*w:Math.min(7,w*2),1);
    }
    for(let i=0;i<57;i++) {
      const x=(random()*810+t*(1+i%3))%810-120,y=69+random()*112;
      const w=15+random()*84;
      rect('#ffe7bd22',x,y,w,1);
      rect('#35274721',x+6,y-2,w*.78,2);
    }
    // Crags with snow shelves on the sun-facing slopes.
    for(let layer=0;layer<3;layer++) {
      let noise=0;
      for(let x=0;x<640;x++) {
        const d=Math.abs(x-340);
        noise=noise*.8+random()*4-2;
        const ridge=Math.abs(Math.sin(x*.035+layer*7))*.55+Math.abs(Math.sin(x*.071+layer))*.24+Math.sin(x*.014)*.21;
        const y=188+layer*26-(.24-layer*.055)*d+ridge*Math.min(48,d*.4)+noise;
        const face=dawn?['#776582','#514e6a','#313849']:['#383959','#272b47','#171e33'];
        const lit=(x<340)===(Math.cos(x*.07+layer*14)>0);
        rect(face[layer]!,x,y,1,300-y);
        const snow=Math.max(0,(winter?186:163)-y)*(.18+random()*.2);
        if(layer<2) rect(lit?(dawn?'#ffd7af':'#898da6'):(dawn?'#a59ab1':'#545f82'),x,y,1,snow+(lit?4:0));
        if(lit) rect('#fdd6b321',x,y+snow,1,random()*28);
      }
    }
    // Mist in the valley and a braided, glinting river.
    glow(350,221,115,dawn?'#ffc376bb':'#af91ac77');
    for(let i=0;i<68;i++) {
      const x=(random()*750+t*(2+i%4))%750-100,y=192+random()*52;
      rect('#fff1d41a',x,y,random()*104,1+random()*2);
    }
    for(let y=231;y<300;y++) {
      const k=y-231,x=350+Math.sin(k*.102)*k*1.35;
      rect(dawn?'#bc9590':'#66617d',x-k*.46,y,3+k*.86,1);
      rect(dawn?'#ffe2a5':'#c6afac',x+Math.sin(y*7+t*3)*k*.18,y,1+random()*k*.24,1);
    }
    const ink='#0b1120';
    function tower(x:number,y:number,w:number,h:number,spire=false) {
      rect(ink,x-w/2-1,y,w+2,h);
      rect(dawn?'#65546a':'#32334d',x-w/2,y,w-1,h);
      rect(dawn?'#de9d73':'#756277',x+w/4,y,w/4,h);
      for(let j=5;j<h;j+=10) {
        rect(ink,x-w/2,y+j-2,w,1);
        for(let i=2;i<w-1;i+=4) rect((i+j)%3?'#ffc962':ink,x-w/2+i,y+j,1,3);
      }
      rect(ink,x-w/2-2,y-2,w+4,4);
      if(spire) for(let j=0;j<w*1.7;j++) rect(ink,x-j*.36,y-w*1.7+j,j*.72+1,1);
      else for(let j=0;j<w+2;j+=4) rect(ink,x-w/2-1+j,y-5,2,4);
    }
    tower(131,125,16,76,true);
    tower(107,151,12,54,true);
    tower(149,147,10,57,true);
    tower(170,170,11,45);
    tower(87,166,10,41);
    rect(ink,131,75,1,27);
    for(let i=0;i<32;i++) {
      const y=78+Math.sin(i*.22+t*5)*1.6;
      rect(banner,130-i,y,1,12-i*.28);
      rect('#f1c778',130-i,y,1,1);
    }
    for(let i=0;i<22;i++) {
      const x=58+i*7;
      tower(x,166+Math.abs(x-130)*.37+random()*12,7,48,true);
    }
    // Rows of firs frame the gorge.
    for(let x=0;x<640;x++) {
      const y=Math.min(310,194+Math.max(0,x-125)*.51,153+Math.max(0,546-x)*.63)+random()*5;
      rect(ink,x,y,1,Math.max(0,300-y));
      if(random()<.22 && (x<73 || x>211)) {
        const height=6+random()*(x>575||x<38?74:25);
        for(let j=0;j<height;j++) {
          const w=(.65+Math.sin(j*.52)*.25)*j*.25;
          rect(ink,x-w,y-height+j,w*2+1,1);
        }
      }
    }
    function fire(x:number,y:number,size:number,delay:number) {
      const power=Math.min(1,Math.max(0,(t-delay)*6))*(dawn?.48:1);
      if(!power) return;
      glow(x,y-size*.5,size*3*power,'#ff7600bb');
      for(let j=0;j<24;j++) {
        const p=(j*.37+t*(1.6+j%3*.21))%1;
        rect(p>.58?'#ff7b26':'#ffe370',x+Math.sin(j*13+p*3)*size*.27-p*size*.21,y-p*size*power,size*.15,size*.23);
      }
    }
    tower(529,135,23,36);
    fire(529,130,26,0);
    for(const [x,y,delay] of [[455,189,.22],[400,213,.42],[282,213,.61],[218,192,.78]] as const) {
      for(let j=-45;j<=45;j++) {
        const top=y+9+Math.abs(j)*1.12+random()*5;
        rect(ink,x+j,top,1,Math.max(0,300-top));
        if(Math.abs(j)>6 && random()<.24) {
          const height=5+random()*13;
          for(let k=0;k<height;k++) rect(ink,x+j-k*.17,top-height+k,k*.34+1,1);
        }
      }
      tower(x,y,6,17);
      fire(x,y-5,9,delay);
    }
    fire(170,165,14,.93);
    if(dawn) {
      g.globalAlpha=.44*(1-rise);
      rect('#081025',0,0,640,300);
      g.globalAlpha=1;
      for(let i=0;i<7;i++) {
        const x=216+t*34-i*9,y=155+i*3+Math.sin(t*2+i)*3;
        rect(ink,x,y,2,1);
        const flap=Math.sin(t*8+i)>0?-1:1;
        rect(ink,x-2,y+flap,2,1);
        rect(ink,x+2,y+flap,2,1);
      }
    }
  };
}
