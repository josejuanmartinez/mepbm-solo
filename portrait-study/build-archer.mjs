import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
const code = (await build({ entryPoints: ['portrait-study/archer.js'], bundle: true, write: false }))
  .outputFiles[0].text;
const b = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const p = await b.newPage({ viewport: { width: 656, height: 360 } });
p.on('pageerror', console.log);
await p.setContent(
  '<style>body{background:#181317;display:grid;grid-template-columns:316px 316px;gap:8px;color:#edcc86;text-align:center;font:18px Georgia}canvas{width:316px;image-rendering:pixelated}</style><div>Current</div><div>VGA study</div>',
);
await p.addScriptTag({ content: code });
await p.screenshot({ path: 'portrait-study/archer.png' });
writeFileSync(
  'portrait-study/archer-unit.png',
  Buffer.from((await p.evaluate(() => window.unit)).split(',')[1], 'base64'),
);
await b.close();
