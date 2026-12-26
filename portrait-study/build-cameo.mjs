import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
const result = await build({
  entryPoints: ['src/ui/pixelArt/portrait.ts'],
  bundle: true,
  format: 'iife',
  globalName: 'art',
  minify: true,
  write: false,
});
writeFileSync(
  'portrait-study/cameo.html',
  `<!doctype html>
<meta charset="utf-8"><title>VGA portraits</title>
<style>
body{background:#151112;color:#edcc86;text-align:center;font:17px Georgia}
main{display:grid;grid-template-columns:repeat(auto-fit,192px);gap:14px;justify-content:center;max-width:1020px;margin:14px auto}
canvas{width:192px;image-rendering:pixelated;display:block;margin-bottom:4px}
button{background:#302122;color:inherit;font:inherit;border:1px solid;padding:8px 20px}
</style>
<main></main><button>Next portraits</button>
<script>${result.outputFiles[0].text}</script>
<script>
const groups=['Man|1|m','Woman|2|f','Elf|elf|m','Elf|elf|f','Dwarf|8|m','Dwarf|8|f','Mage|3|f|mage','Harad|22|m','East|25|f','Orc|13|m','Orc|14|m']
let page=0
function show(){
 const gallery=document.querySelector('main')
 gallery.replaceChildren()
 const names=['bain','eowyn','elrond','galadriel','dainii','dis','errenis','south','east','gorbag','shagrat']
 groups.concat(art.wraiths.map((_,i)=>'Nazgûl '+(i+1)+'|11|m')).forEach((group,i)=>{
  const [label,origin,gender,role='command']=group.split('|')
  const name=art.wraiths[i-groups.length]??(page?(i>=9?['azog','bolg','gothmog','snaga','ugluk'][(page+i)%5]:'sample'+page+i):names[i])
  const item=document.createElement('div')
  item.append(art.portrait([name,origin,gender,role,['#193bab','#963629','#176342'][i%3]].join('|')),label)
  gallery.append(item)
 })
 page++
}
document.querySelector('button').onclick=show
show()
</script>`,
);
