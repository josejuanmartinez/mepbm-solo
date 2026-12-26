import { build } from 'esbuild';
import { chromium } from 'playwright-core';
const code = (
  await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
import {figure} from './src/ui/map/figures'
import {riderFigure} from './src/ui/map/riders'
const looks='elf ranger guard dwarf wizard shade orc desert woodsman corsair east highlander northman rider'.split(' ')
const colors=['#f4bf24','#48714c','#285cb0','#b44a31','#baaacf','#5e377b','#912328']
for(const [i,l] of looks.entries()){
 const m={kind:'still',beat:0},color=colors[i%7]
 const sprite=l==='rider'?riderFigure(color,m):figure(color,l,m,2)
 const item=document.createElement('div')
 sprite.style.height='148px'
 item.append(sprite,l)
 document.body.append(item)
}
for(const [i,arm] of ['sword','spear','bow','axe','staff','scimitar','glaive'].entries()){
 const item=document.createElement('div')
 for(const kind of ['idle','walk','drill']){
 const sprite=figure(colors[i],'ranger',{kind,beat:6},.8,null,false,{key:arm,arm,shield:i<2,plate:i===0,head:'helm'})
 item.append(sprite)
 }
 document.body.append(item)
}
`,
    },
    bundle: true,
    write: false,
  })
).outputFiles[0].text;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const p = await b.newPage({ viewport: { width: 980, height: 450 } });
p.on('pageerror', console.log);
await p.setContent(
  '<style>body{background:#292131;display:grid;grid-template-columns:repeat(7,1fr);gap:10px;color:#edcc86;text-align:center;font:17px Georgia}div{background:#443b47;text-transform:capitalize}canvas{image-rendering:pixelated}div:nth-child(-n+14) canvas{display:block;margin:auto}</style>',
);
await p.addScriptTag({ content: code });
await p.screenshot({ path: 'portrait-study/units.png', fullPage: true });
await b.close();
