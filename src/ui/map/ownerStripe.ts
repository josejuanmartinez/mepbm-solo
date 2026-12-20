/** Separate similar campaign colours with one uniform stroke style per nation. */
export function ownerPattern(id: string) {
  switch (id) {
    case 'n03': case 'n08': case 'n09': case 'n10': case 'n11':
    case 'n14': case 'n16': case 'n23': return 'dotted';
    case 'n04': case 'n12': case 'n17': case 'n19': case 'n20':
    case 'n21': case 'n22': case 'n24': case 'n25': return 'dashed';
    default: return 'solid';
  }
}

export function ownerStroke(id:string) {
  const pattern=ownerPattern(id);
  return pattern==='solid' ? [] : pattern==='dotted' ? [3,3] : [8,4];
}

export function ownerStripe(ctx:CanvasRenderingContext2D,id:string,color:string,x:number,y:number,width:number) {
  const stroke=ownerStroke(id);
  const span=Math.min(80,width-10);
  if (span<8) return;
  const length=stroke[0] ?? span;
  const gap=stroke[1] ?? 0;
  const count=Math.floor((span+gap)/(length+gap));
  const size=count*(length+gap)-gap;
  const start=Math.round(x-size/2);
  ctx.fillStyle='#100c09';
  ctx.fillRect(start-1,y-1,size+2,5);
  for(let i=0;i<count;i++) {
    const left=start+i*(length+gap);
    ctx.fillStyle=color;
    ctx.fillRect(left,y,length,3);
    ctx.fillStyle='#ffffff66';
    ctx.fillRect(left,y,length,1);
  }
}
