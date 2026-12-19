import { compilePixelArt } from './pixel-art';
import { readdirSync, mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const root = process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? 'E:/Runeboard/Assets/Art';
const run = promisify(execFile);
const queue: string[][] = [];
const normalize = (name: string) => name.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');

function collect(folder: string, group: string, size: number, picked?: string[]) {
  const dst = join('public/art', group);
  mkdirSync(dst, { recursive: true });
  for (const file of readdirSync(join(root, folder))) {
    if (!/\.(png|jpe?g)$/i.test(file)) continue;
    const key = normalize(file.replace(/\.[^.]+$/, ''));
    if (picked && !picked.includes(key)) continue;
    const output = join(dst, key + '.webp');
    if (existsSync(output) && !process.argv.includes('--refresh')) continue;
    queue.push([join(root, folder, file), '-thumbnail', size + 'x' + size + '>', '-strip', '-quality', '86', output]);
  }
}
collect('UI/Alignment/Banners', 'arms', 448, [
  'bear','elk','greenhorse','bluemoon','brokenstartower','bluewhitetree','swans','greydwarven',
  'browntree','whitestarwings','theironcrown','smaug','wolf','greeneye','akhorahil','hoarmurath',
  'adunaphel','fireiron','jiindur','sauronthedarkeye','mumakil','wolfman','greentree',
  'ovatha','greenbowssword','elvenleaf','sarumanthewhitehand','desertwarbanner',
  'redsun','whitegreentree',
].map(name => 'banner' + name));
// bannerhillmen (Rhudaur, 1650) is a 1:2 crop of Cards/Armies/hillmen.jpg (x 300-812), saved by hand to public/art/arms.
collect('Cards/Encounters', 'events', 448, ['barrowwight','smaugathome','scatha','lamthanc','hoodedfigure','thestargazer','giants','thelonelywanderer',
  // character encounters (data/encounters.json sites[].art)
  'durinsbane','barrowwights','spybirds','goldberry','silverelf','thedeepsdweller','glaurung','theavari','visionofluthien',
  'wight','slyardach','spawnofungoliant','shelob','vampire','fellrider','wargking']);
collect('Cards/Armies', 'events', 448, ['cavetrolls','forestspiders','undeads']);
collect('Cards/PC', 'events', 448, ['amonhen','amonlhaw','deadmarshes','druadanforest','khelednala','pathsofthedead']);
collect('Cards/Actions/Events', 'events', 448, ['fordofbruinen','oldruinsofarthedain','raidfromthemountains','cobwebsofmirkwood']);
collect('Cards/Objects', 'events', 448, ['themirrorofgaladriel']);
collect('Cards/Characters', 'faces', 384);
collect('Cards/PC', 'places', 384);
collect('UI/Classes', 'ranks', 64);
collect('Cards/Armies', 'hosts', 288, [
  'woodmen','dorwinioninfantry','ridersofrohan','dunadanrangers','woodelfwarriors','towerguards',
  'knightsofdolamroth','dwarvenaxemen','elvenarchers','thegoldenhost','angmarin','forestorcs',
  'mordorwolfriders','southronassassins','durthangsorcerers','cavetrolls','haradriminfantry',
  'morgulorcs','nurncavalry','morannongarrison','corsairsofumbar','rhuneasterlings',
  'dunlendingwarriors','hillmen','khandeasterlings','urukhai','menatarms','ships',
]);
console.log('Preparing', queue.length, 'web assets');
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) await run('magick', queue.pop()!);
}));

const index = Object.fromEntries(['places', 'faces'].map(group => [
  group, readdirSync(join('public/art', group)).filter(f => f.endsWith('.webp')).map(f => f.slice(0, -5)).sort(),
]));
writeFileSync('src/ui/art-index.json', JSON.stringify(index, null, 2) + '\n');

await compilePixelArt();
