import { EDGE_CORNERS, EDGE_NAMES, hexCorners } from '../../engine/hex';
import type { EdgeFeature, Hex, HexEdge, HexFlag } from '../../engine/types';
import { drawSprite, terrainTile, tileVariant } from '../map/sprites';
import { terrainArtFor, terrainStyle } from '../map/theme';
import { h } from './dom';
import './features.css';

type Feature = EdgeFeature | HexFlag;
const labels: Record<Feature,string> = {
  major_river:'Major river',river:'River',road:'Road',bridge:'Bridge',ford:'Ford',ruins:'Ruins',lair:'Lair',
};
const directions = [0,1,2,3,4,5] as const;

/** Keep hex-wide flags when they add information beyond the edge list. */
export function featureRows(hex:Hex) {
  const rows=new Map<Feature,HexEdge[]>();
  for (const edge of directions) {
    const features=hex.edges[edge] ?? [];
    for (const feature of features) {
      if (feature==='river' && features.includes('major_river')) continue;
      const edges=rows.get(feature) ?? [];
      if (!edges.includes(edge)) edges.push(edge);
      rows.set(feature,edges);
    }
  }
  for (const flag of hex.flags) if (!rows.has(flag)) rows.set(flag,[]);
  return rows;
}

type Pen = CanvasRenderingContext2D;
function line(ctx:Pen, length:number, thickness:number, color:string) {
  ctx.strokeStyle=color;
  ctx.lineWidth=thickness;
  ctx.beginPath();
  ctx.moveTo(-length/2,0);
  ctx.lineTo(length/2,0);
  ctx.stroke();
}

function mark(ctx:Pen, feature:Feature, length:number) {
  ctx.save();
  if (feature==='bridge') {
    ctx.fillStyle='#321c18';
    ctx.fillRect(-12,-7,24,14);
    for(let i=-10;i<=10;i+=4) {
      ctx.fillStyle='#ce854d'; ctx.fillRect(i,-6,3,12);
      ctx.fillStyle='#ffe0a4'; ctx.fillRect(i,-6,2,10);
    }
  } else if (feature==='ford') {
    for(let i=-2;i<=2;i++) {
      ctx.fillStyle='#312828'; ctx.fillRect(i*5-3,(i%2)*2-3,6,6);
      ctx.fillStyle='#f9ebce'; ctx.fillRect(i*5-2,(i%2)*2-2,4,3);
    }
  } else if (feature==='road') {
    line(ctx,length,7,'#4e2f1e');
    line(ctx,length,5,'#ffcd79');
    ctx.setLineDash([2,4]);
    line(ctx,length,2,'#894425');
  } else if (feature==='river' || feature==='major_river') {
    const w=feature==='river'?5:10;
    line(ctx,length,w+3,'#102937');
    line(ctx,length,w,'#268cc1');
    line(ctx,length,2,'#affaff');
  } else {
    ctx.fillStyle='#efb658';
    ctx.fillRect(-5,-5,10,10);
  }
  ctx.restore();
}

function diagram(hex:Hex,scenario:string) {
  const canvas=h('canvas','feature-compass');
  canvas.width=400; canvas.height=316;
  canvas.setAttribute('aria-hidden','true');
  const ctx=canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled=false;
  ctx.scale(2,2);
  ctx.translate(100,79);
  const corners=hexCorners({col:0,row:0},58);
  drawSprite(ctx,terrainTile(terrainArtFor(scenario,hex),tileVariant(hex.col,hex.row),46,terrainStyle(scenario,hex)),0,0,58);
  ctx.lineJoin='round';
  ctx.beginPath();
  for(const p of corners) ctx.lineTo(p.x,p.y);
  ctx.closePath();
  ctx.strokeStyle='#211620'; ctx.lineWidth=5; ctx.stroke();
  ctx.strokeStyle='#f2cb80'; ctx.lineWidth=2; ctx.stroke();
  for (const edge of directions) {
    const [i,j]=EDGE_CORNERS[edge]!;
    const a=corners[i]!, b=corners[j]!;
    const x=(a.x+b.x)/2,y=(a.y+b.y)/2;
    const features=hex.edges[edge] ?? [];
    ctx.save();
    ctx.rotate(Math.atan2(y,x));
    if(features.includes('road')) {
      ctx.save(); ctx.translate(25,0); mark(ctx,'road',51); ctx.restore();
    }
    ctx.translate(50,0);
    if(features.includes('river') || features.includes('major_river')) {
      ctx.save(); ctx.rotate(Math.PI/2);
      mark(ctx,features.includes('major_river')?'major_river':'river',58);
      ctx.restore();
    }
    if(features.includes('bridge')) mark(ctx,'bridge',24);
    if(features.includes('ford')) mark(ctx,'ford',24);
    ctx.restore();
    ctx.fillStyle=features.length?'#ffde91':'#9aa6a6';
    ctx.font='bold 14px monospace';
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(EDGE_NAMES[edge],x*1.53,y*1.53);
  }
  return canvas;
}

export function appendFeatures(container:HTMLElement,hex:Hex,scenario:string) {
  const rows=featureRows(hex);
  if (!rows.size) return;
  const key=h('div','feature-key');
  for(const [feature,edges] of rows) {
    const sample=h('canvas');
    sample.width=36; sample.height=18;
    sample.setAttribute('aria-hidden','true');
    const pen=sample.getContext('2d')!;
    pen.translate(18,9);
    mark(pen,feature,32);
    const places=edges.length ? edges.map(e=>EDGE_NAMES[e]).join(' · ') : 'Hex';
    key.append(h('div','feature-row',sample,h('span','',labels[feature]),h('b','',places)));
  }
  const chart=h('div','feature-chart',diagram(hex,scenario),key);
  container.append(h('section','info-sec hex-features',h('h3','','Features'),chart));
}
