import { whiteCity } from './skyline';
import { namedVista, vista } from './vistas';
import type { Fortification, PcSize, Terrain } from '../../engine/types';
import { brush, ink, light, gold, hash } from './brush';
import { ICONS, PALETTE, type IconName } from '../icons';
import {
  armySprite,
  characterSprite,
  drawSprite,
  pcArchitecture,
  pcSprite,
  shade,
  shipSprite,
  unitLook,
} from '../map/sprites';
import { landscape } from '../panels/landscape';
import { flyingDragon } from './flyingDragon';

export const colors = (
  '#725035 #245434 #295072 #336b44 #344778 #258076 #264a81 #204269 #a44c22 #42744c #346192 ' +
  '#71385b #863325 #883d26 #563078 #376159 #416491 #79274a #9e3222 #773d21 #6d192c #1b526d #974933 #704c3b #513d55 #a46923'
).split(' ');

const devices: Record<string, IconName> = {
  redsun: 'crown',
  brokenstartower: 'tower',
  swans: 'anchor',
  browntree: 'tForest',
  sauronthedarkeye: 'burningEye',
  hillmen: 'tMountains',
};
export function device(name: string) {
  const { canvas, box, oval, line, poly, star } = brush(48, 48, name);
  const base = ['#213849', '#582431', '#214741', '#3b3062', '#143355'][hash(name) % 5]!;
  box(0, 0, 48, 48, base);
  for (let x = 0; x < 48; x += 8) box(x, 0, 4, 48, shade(base, 0.08));
  if (name === 'greenbowssword') {
    // Ranger longbow at full draw. Both limbs meet the string at the nocks.
    box(0,0,48,48,'#093d32');
    for (const side of [-1,1]) {
      const y = (d:number) => 24 + side*d;
      line(6,23,15,y(19)-1,'#e2efe2',2);
      poly('#edac49',15,y(20),24,y(16),29,y(10),32,y(4),32,24,
        26,24,26,y(6),23,y(12),15,y(18));
      line(15,y(19)-1,23,y(15)-1,'#ffe899',2);
      line(23,y(15)-1,29,y(6)-1,'#ffe899',2);
      box(14,y(19)-1,4,3,'#fff1c1');
      poly('#e7c976',4,24,3,y(5),9,y(5),14,24);
    }
    box(26,19,6,11,'#844423');
    for (const y of [19,28]) box(25,y,8,2,'#ffdc7f');
    box(5,23,34,3,'#fffcea');
    poly('#fffcea',35,17,46,24,35,31,37,24);
    poly('#aecbd1',37,25,45,25,35,31);
  } else if (name === 'greenhorse') {
    // Rohan. Keep the muzzle and neck separated even in a tiny round badge.
    const field='#064a33', ivory='#fffbe3', silver='#a6c8bc';
    box(0,0,48,48,field);
    poly('#eab74c',21,10,30,8,39,14,34,14,44,23,37,21,43,31,34,27,38,38,27,25);
    poly(field,23,11,30,11,39,19,33,17,39,26,34,24,36,35,26,28);
    poly(ivory,15,12,15,4,21,10,25,3,25,10,31,13,35,21,34,30,38,39,
      23,44,15,40,22,32,24,23,19,26,12,28,10,32,5,31,3,26,13,16);
    poly(silver,24,11,30,15,33,22,31,32,35,40,23,43,29,32,30,21);
    poly(silver,10,27,18,22,25,18,22,24,12,28,10,31);
    poly(field,14,18,21,15,18,19,15,20);
    box(6,26,3,2,field);
    poly('#edc05a',15,40,34,34,37,38,22,44);
  } else if (name === 'cardolanTower') {
    box(0,0,48,48,'#104236');
    poly('#ffdf84',24,2,26,8,32,10,26,12,24,17,22,12,16,10,22,8);
    poly('#e7eff4',16,21,32,21,35,39,13,39);
    poly('#8aa9ba',26,22,32,22,35,39,26,39);
    box(13,19,23,5,'#fff9e1');
    for(const x of [13,22,31]) box(x,16,5,4,'#fff9e1');
    box(16,24,17,2,'#597b85');
    oval(24,33,4,4,ink);
    box(20,33,9,7,ink);
    box(11,39,27,2,'#e7eff4');
  } else if (name === 'haradSerpent') {
    box(0,0,48,48,'#230f1b');
    // A frontal cobra with pale fangs that survive the smallest badge crop.
    poly('#fa7a25',4,15,12,7,24,5,36,7,44,15,42,29,32,39,16,39,6,29);
    poly('#bb2020',6,16,14,9,24,7,34,9,42,16,40,28,31,37,17,37,8,28);
    poly('#680e1b',9,14,22,18,26,18,39,14,34,29,24,41,14,29);
    poly('#ed4524',12,10,24,7,36,10,28,20,32,26,16,26,20,20);
    poly(ink,12,25,36,25,31,38,24,42,17,38);
    for(const d of [-1,1]) {
      const x=(n:number)=>24+n*d;
      poly(ink,x(16),12,x(3),17,x(6),23,x(14),21);
      poly('#ffed61',x(14),15,x(5),18,x(8),21,x(12),20);
      poly('#fff8d5',x(11),25,x(5),25,x(6),36);
      box(x(3)-1,22,2,2,ink);
    }
    poly('#ff3830',22,33,26,33,28,44,24,40,20,44);
  } else if (name === 'rhunSun') {
    box(0,0,48,48,'#711831');
    for(let i=0;i<12;i++) {
      const a=i*Math.PI/6;
      const x=Math.cos(a), y=Math.sin(a);
      poly('#ffcf42',24+22*x,24+22*y,24+12*x-3*y,24+12*y+3*x,24+12*x+3*y,24+12*y-3*x);
    }
    oval(24,24,10,10,'#ffa025');
    oval(24,23,9,9,'#ffda45');
    oval(22,20,5,4,'#fff6a3');
  } else if (name === 'whitestarwings') {
    box(0,0,48,48,'#11183e');
    // Eight alternating, faceted rays around a sapphire.
    for(let i=0;i<8;i++) {
      const angle=i*Math.PI/4;
      const dx=Math.cos(angle), dy=Math.sin(angle);
      const r=i%2 ? 18 : 22;
      const x=24+r*dx, y=24+r*dy;
      poly('#97c5eb',24,24,x,y,24+5*dx-4*dy,24+5*dy+4*dx);
      poly('#fffdf0',24,24,x,y,24+5*dx+4*dy,24+5*dy-4*dx);
    }
    poly(gold,24,17,31,24,24,31,17,24);
    poly('#285cbe',24,20,28,24,24,28,20,24);
    box(23,22,2,2,'#eeffff');
  } else if (name === 'bluewhitetree') {
    box(0,0,48,48,'#11284b');
    const white='#fffbee';
    poly(white,21,34,23,11,25,11,27,34,34,39,24,36,14,39);
    for(const d of [-1,1]) {
      for(let j=0;j<3;j++) {
        const y=28-j*6, dx=14-j*4;
        line(23,y,23+d*dx,y-6,white,2);
        line(23+d*dx,y-6,23+d*dx,y-10,white,2);
        box(22+d*(dx+2),y-7,4,2,white);
      }
      line(24,33,24+10*d,35,white,2);
    }
    for(let i=-3;i<=3;i++) box(23+5*i,4+Math.abs(i)*2,2,2,'#ffe19a');
  } else if (name === 'greydwarven') {
    box(0,0,48,48,'#302239');
    line(22,16,36,9,'#eeac50',4);
    poly('#ddeeff',12,9,20,6,26,18,18,22);
    line(13,10,18,20,'#7995bb',3);
    poly('#a0b7d0',5,24,40,24,39,30,31,31,29,35,36,38,36,40,13,40,13,38,19,35,18,31,12,30);
    box(6,23,34,3,'#fff6d3');
    box(20,31,8,3,'#57627c');
    box(13,38,23,2,gold);
  } else if (name === 'elvenleaf') {
    box(0,0,48,48,'#123844');
    poly('#c4ee76',11,35,10,24,16,15,37,6,36,22,29,32,20,36);
    poly('#4ca55d',11,35,37,6,36,22,29,32,20,36);
    line(8,39,35,9,'#fff3a7',2);
    for(let j=0;j<3;j++) {
      line(15+j*6,31-j*7,15+j*6,23-j*7,'#fff3a7',1);
      line(16+j*6,31-j*7,24+j*6,30-j*7,'#fff3a7',1);
    }
  } else if (name === 'sarumanthewhitehand') {
    box(0,0,48,48,'#110f1b');
    const white='#fffef5';
    poly(white,15,20,35,19,35,30,31,36,32,43,19,43,19,37,8,26,6,21,10,21,15,26);
    for(const [x,y,tip,top] of [[15,21,12,9],[20,21,19,5],[26,21,26,6],[32,21,34,11]] as const) {
      line(x,y,tip,top,white,4);
      box(tip+1,top-1,2,1,white);
    }
    line(15,27,19,31,'#bfc4da',1);
    line(22,26,30,24,'#bfc4da',1);
  } else if (name === 'wolfman') {
    box(0,0,48,48,'#262332');
    for(const d of [-1,1]) {
      const x=(n:number)=>24+n*d;
      poly('#bec9d3',24,13,x(7),14,x(16),5,x(15),19,x(19),26,x(14),25,x(16),31,x(7),34,24,42);
      poly('#414253',24,15,x(7),16,x(14),10,x(11),23,x(5),25,24,37);
      poly('#fff4d5',x(15),23,x(5),28,x(3),37,x(12),30,x(9),29);
      line(x(10),20,x(5),23,'#ffb634',2);
    }
    poly(ink,19,33,29,33,26,38,22,38);
  } else if (name === 'khandCamel') {
    box(0,0,48,48,'#602035');
    // Keep the neck clear of the hump, even on the smallest round badge.
    const sand='#ffdb83', shadow='#c98142';
    poly(shadow,18,24,23,26,20,34,23,39,19,39,16,34);
    poly(shadow,30,24,34,24,31,33,34,39,30,39,27,33);
    poly(sand,13,22,18,22,17,31,14,39,16,41,10,41,13,31);
    poly(sand,34,22,38,23,36,31,39,38,34,38,32,31);
    poly(sand,12,23,17,19,21,17,24,11,28,9,31,11,34,17,38,20,38,26,33,29,18,29,13,27);
    poly(sand,9,10,13,11,16,19,20,20,19,27,13,26,10,21);
    poly(sand,4,13,9,9,12,9,14,6,14,13,10,15,4,16);
    box(9,11,2,2,ink);
    line(37,20,41,27,sand,2);
    box(40,27,3,4,shadow);
    line(23,14,27,10,light,2);
  } else if (name === 'swans') {
    for (const d of [-1, 1]) {
      oval(24 + d * 8, 28, 8, 4, light);
      for (let j = 0; j < 4; j++) line(24 + d * 6, 28, 24 + d * (10 + j * 3), 17 + j * 2, light, 2);
      line(24 + d * 5, 26, 24 + d * 8, 15, light, 3);
      oval(24 + d * 6, 15, 3, 3, light);
      box(24 + d * 3 - 1, 16, 3, 2, gold);
    }
    for (let j = 0; j < 3; j++) box(9 + j * 4, 34 + j * 2, 30 - 8 * j, 1, '#76dcff');
  } else if (name === 'bluemoon') {
    oval(23, 23, 14, 14, light);
    oval(29, 19, 12, 12, base);
    star(29, 17, 3);
  } else if (name === 'redsun') {
    for (let i = 0; i < 12; i++) line(24, 24, 24 + 17 * Math.cos(i * 0.524), 24 + 17 * Math.sin(i * 0.524), gold, 2);
    oval(24, 24, 11, 11, '#e8492d');
    oval(24, 24, 8, 8, gold);
  } else if (name === 'bear') {
    // The Woodmen's bear paw: a broad heel pad and four toe pads fanned above it, each toe tipped with
    // a curved claw; inked outline, warm fur-brown fill, a lit upper edge and a shaded lower one.
    const fill = '#c8843a', dark = '#7f4a1f', lit = '#f4c771', claw = '#f6efd6';
    const toes: [number, number, number][] = [[10, 21, -1], [19, 14, -.35], [29, 14, .35], [38, 21, 1]];
    // claws first (the toes overlap their roots)
    for (const [x, y, d] of toes) {
      poly(ink, x - 3, y - 2, x + 3, y - 2, x + d * 5 + 1, y - 11, x + d * 5 - 1, y - 11);
      poly(claw, x - 2, y - 3, x + 2, y - 3, x + d * 5, y - 10);
    }
    for (const [x, y] of toes) oval(x, y, 5, 6, ink);
    // heel pad: two lobes and a rounded point, outlined
    for (const [x, y, w, hgt] of [[17, 33, 8, 7], [31, 33, 8, 7], [24, 36, 9, 7], [24, 30, 10, 6]] as const) oval(x, y, w + 1, hgt + 1, ink);
    for (const [x, y, w, hgt] of [[17, 33, 8, 7], [31, 33, 8, 7], [24, 36, 9, 7], [24, 30, 10, 6]] as const) oval(x, y, w, hgt, dark);
    for (const [x, y, w, hgt] of [[17, 32, 7, 5], [31, 32, 7, 5], [24, 34, 8, 5], [24, 29, 9, 4]] as const) oval(x, y, w, hgt, fill);
    oval(19, 28, 4, 1, lit);
    oval(29, 28, 4, 1, lit);
    for (const [x, y] of toes) {
      oval(x, y, 4, 5, dark);
      oval(x, y - 1, 3, 4, fill);
      box(x - 2, y - 4, 2, 2, lit);
    }
  } else if (name === 'northmenFish') {
    // A leaping silver fish caught on a gold hook.
    const blue='#103c68', silver='#fff9dc', goldFin='#ffca50';
    box(0,0,48,48,blue);
    poly(goldFin,12,17,5,21,6,30,14,28);
    poly(goldFin,18,33,23,42,30,36);
    poly(silver,29,34,32,22,37,28,45,24,41,33,34,36);
    poly(silver,23,9,20,16,24,15,19,23,19,28,24,32,34,32,31,37,
      21,38,13,34,9,27,10,19,15,13);
    poly('#88cde0',23,16,17,23,16,28,21,34,31,36,34,32,24,32,19,27,19,23);
    poly(goldFin,16,24,25,26,21,30,16,28);
    box(14,17,4,4,blue);
    // Keep the open bend wide enough for a circular 18px badge.
    box(30,0,3,16,goldFin);
    oval(31,8,3,3,goldFin);
    oval(31,8,1,1,blue);
    line(30,15,27,18,goldFin,3);
    line(27,18,24,18,goldFin,3);
    line(24,18,22,15,goldFin,3);
    poly(goldFin,22,17,22,10,27,15);
  } else {
    const rows = ICONS[devices[name] ?? 'shield'];
    rows.forEach((row, y) =>
      [...row].forEach((v, x) => {
        if (PALETTE[v]) box(6 + x * 3, 5 + y * 3, 3, 3, v === 'g' ? light : v === 'G' ? gold : PALETTE[v]!);
      }),
    );
  }
  return canvas;
}

// Trim the transparent margins once per card, independently of map zoom.
// Some card subjects (notably Barad-d?r) are deliberately off centre.
function buildingCrop(id: string) {
  const canvas = illustration('places', id, true);
  const { width, height } = canvas;
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
  let left = width, right = 0, top = height, bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3]! < 128) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  return { canvas, left, top, width: right - left + 1, height: bottom - top + 1 };
}

const crops = new Map<string, ReturnType<typeof buildingCrop>>();

export function mapBuildings(id: string) {
  const [name = '', year = '', , size] = id.split('|');
  const special = namedVista(name, year) || /minastirith|minasanor|osgiliath|minasithil|gundabad|moria/.test(name);
  if (!special && (size === 'camp' || size === 'village')) return;
  return { id, draw() {
    let crop = crops.get(id);
    if (!crop) {
      crop = buildingCrop(id);
      if (crops.size >= 128) crops.delete(crops.keys().next().value!);
      crops.set(id, crop);
    }
    return crop;
  } };
}

export function illustration(group: string, id: string, buildingsOnly = false) {
  const parts = id.split('|');
  const name = parts[0]!,
    scenario = parts[1] ?? '1650',
    nation = group === 'places' ? parts[2] || null : name;
  const n = Number(nation?.slice(1)) || 0;
  const color = colors[n] ?? colors[0]!;
  const style = pcArchitecture(scenario, nation);
  const port = !!parts[6] && parts[6] !== 'none';
  const terrain: Terrain = parts[7]
    ? (parts[7] as Terrain)
    : /swamp|marsh|dweller/.test(name)
      ? 'swamp'
      : /ford|kheled|mirror/.test(name) || port || n === 21
        ? 'coast'
        : /troll|mountain|smaug|scatha|lamthanc|moria|gundabad|erebor/.test(name) || n === 8
          ? 'mountains'
          : /durinsbane|morgul|baraddur|dead|wight|undead|glaurung/.test(name) || (n >= 11 && n <= 20)
            ? 'wasteland'
            : /spider|shelob|ungoliant|forest|elf|avari|luthien|goldberry|lorien/.test(name) ||
                ['woodland', 'woodmen', 'elven'].includes(style)
              ? 'forest'
              : style === 'harad' || style === 'eastern'
                ? 'desert'
                : hash(id) % 2
                  ? 'hills'
                  : 'plains';
  const { canvas, ctx, box, oval, line, poly, star, rnd } = brush(248, 158, id);
  if (group === 'places') {
    const view = vista(name, scenario, nation, color, parts[3] as PcSize, buildingsOnly ? 'none' : parts[4] as Fortification, buildingsOnly);
    if (view) {
      ctx.translate(-156, 0);
      view.paint(ctx, 0);
      return canvas;
    }
  }
  const offset = rnd(311);
  if (!buildingsOnly) ctx.drawImage(landscape(terrain, name.slice(0, 5) + (hash(id) % 100)), -offset, 0);
  const soldier = (x: number, y: number, size: number, nation: string, army = false, flip = false) => {
    const look = unitLook(nation, scenario),
      coat = colors[Number(nation.slice(1))] ?? color;
    const spr = army
      ? armySprite(coat, nation >= 'n11' && nation <= 'n20' ? 'dark' : 'free', look)
      : characterSprite(coat, look, 'level');
    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);
    drawSprite(ctx, spr, 0, 0, size);
    ctx.restore();
  };
  if (group === 'places') {
    const size = parts[3] as PcSize,
      fort = buildingsOnly ? 'none' : parts[4] as Fortification;
    const scale = { camp: 65, village: 78, town: 87, major_town: 96, city: 104 }[size];
    const x = 110 + rnd(28);
    // Fortified skylines and small outlying dwellings follow the settlement's size.
    if (size === 'city' || size === 'major_town') {
      for (let j = 0; j < 22; j++) {
        const sx = x + rnd(156) - 78,
          sy = 89 + rnd(20);
        if (style === 'woodland' || style === 'woodmen' || style === 'eothraim') {
          box(sx, sy, 4, 21, '#341d21');
          for (let k = 0; k < 4; k++) oval(sx + rnd(10) - 5, sy - rnd(9), 10, 7, k === 3 ? '#689035' : '#21493b');
        } else {
          const wall = style === 'mordor' ? '#41263d' : style === 'gondor' ? '#e7d4be' : '#916249';
          box(sx - 5, sy, 11, 19, wall);
          box(sx, sy, 6, 19, shade(wall, -0.37));
          poly(ink, sx - 7, sy, sx, sy - 9, sx + 7, sy);
          box(sx - 3, sy + 3, 2, 4, gold);
        }
      }
    }
    if (/imladris|osgiliath|gundabad|moria/.test(name)) {
      if (name === 'imladris') {
        for (const sx of [13, 197]) {
          poly('#3c4254', sx - 36, 122, sx + 20, 10, sx + 50, 114);
          box(sx + 15, 37, 13, 85, '#64bec9');
          for (let j = 0; j < 35; j++) box(sx + 15 + rnd(11), 37 + rnd(73), 2, 8, '#c3eeed');
        }
      }
      if (/gundabad|moria/.test(name)) {
        poly('#332c3d', 0, 124, x - 48, 17, x + 5, 49, x + 41, 9, 248, 124);
        for (let j = 0; j < 17; j++) line(8 + j * 14, 123, x + (j - 8) * 6, 56 + rnd(24), '#524458', 4);
        oval(x, 106, 38, 53, ink);
      }
      if (name === 'osgiliath') {
        box(0, 98, 248, 35, '#47718d');
        for (let i = 0; i < 100; i++) box(rnd(248), 98 + rnd(35), 7, 1, '#6998aa');
        box(0, 94, 248, 13, '#dabf91');
        for (let j = 0; j < 6; j++) oval(22 + 40 * j, 108, 14, 9, '#354365');
      }
      for (const d of [-1, 1]) drawSprite(ctx, pcSprite(size, fort, color, false, 64, style), x + 49 * d, 119, 68);
    } else if (/minastirith|minasanor/.test(name)) {
      ctx.drawImage(whiteCity(), x - 80, 0);
    } else {
      if (size !== 'camp')
        for (const d of [-1, 1]) {
          drawSprite(ctx, pcSprite('village', 'none', color, false, 48, style), x + d * 66, 100 + rnd(10), 44);
        }
      drawSprite(ctx, pcSprite(size, fort, color, false, 88, style), x, 99, scale);
    }
    if (/minasmorgul|minasithil|dolguldur/.test(name)) {
      const glow = name === 'minasithil' ? '#ffebae' : '#6dffb2';
      for (let r = 23; r > 4; r -= 3) oval(x, 48, r, r, glow + '17');
      box(x - 6, 43, 13, 59, ink);
      for (let j = 0; j < 4; j++) box(x - 3, 49 + j * 11, 3, 7, glow);
      for (const d of [-1, 1]) line(x + d * 5, 50, x + d * 9, 33, ink, 3);
      oval(x, 39, 4, 5, glow);
      star(x, 39, 3);
    }
    if (buildingsOnly) return canvas;
    if (parts[5] === 'capital') {
      const pole = x - 63;
      box(pole, 51, 2, 69, ink);
      poly(ink, pole, 50, pole + 33, 55, pole + 27, 62, pole + 33, 71, pole, 67);
      poly(color, pole + 2, 52, pole + 30, 56, pole + 24, 62, pole + 30, 69, pole + 2, 65);
      star(pole + 12, 60, 3);
      oval(pole, 49, 2, 2, gold);
    }
    if (!port)
      for (let j = 0; j < 20; j++) {
        const w = 6 + j;
        box(x - w + j, 128 + j, 2 * w, 1, port ? '#335f82' : '#be9460');
        box(x - w + j + rnd(2 * w), 128 + j, 5, 1, port ? '#89bfd2' : '#dfb678');
      }
    if (port) {
      box(0, 136, 248, 3, '#765138');
      box(0, 139, 248, 19, '#335f82');
      for (let j = 0; j < 90; j++) box(rnd(248), 139 + rnd(19), 7, 1, '#89bfd2');
      drawSprite(ctx, shipSprite(color, false, false), 218, 154, 32);
    } else if (nation) soldier(68, 147, 40, nation);
  } else if (group === 'hosts' && nation) {
    if (n === 21) drawSprite(ctx, shipSprite(color, true, true), 172, 110, 93);
    for (let row = 0; row < 3; row++)
      for (let j = 0; j < 9; j++) {
        soldier(10 + j * (28 + row * 6) + rnd(7), 95 + row * 18 + rnd(7), 38 + row * 17, nation, j % 4 === 0);
      }
    soldier(116, 155, 122, nation, true);
  } else if (group === 'cards') {
    soldier(87, 143, 128, 'n06');
    soldier(163, 143, 128, 'n12', false, true);
    star(126, 107, 8);
  } else if (/scatha|glaurung|lamthanc|smaug|slyardach/.test(name)) {
    flyingDragon(ctx, 1.3, 127, 79, 2.1, -1);
    for (let i = 0; i < 90; i++) box(68 + rnd(102), 124 + rnd(15), 3, 2, i % 2 ? gold : light);
  } else if (/spider|ungoliant|shelob/.test(name)) {
    for (let j = 0; j < 12; j++) line(124, 67, j * 24, j % 2 ? 0 : 157, '#fffbdd66');
    for (const d of [-1, 1])
      for (let i = 0; i < 4; i++) {
        line(120, 76, 120 + d * (38 + i * 15), 28 + i * 10, ink, 6);
        line(120 + d * (38 + i * 15), 28 + i * 10, 120 + d * (30 + i * 20), 140 - i * 7, ink, 5);
      }
    oval(124, 58, 32, 34, '#40213a');
    oval(124, 84, 29, 25, ink);
    for (let i = 0; i < 6; i++) oval(106 + i * 7, 82 + Math.abs(i - 2) * 2, 2, 3, '#ff5b24');
    for (const x of [108, 134]) poly(light, x, 100, x + 8, 100, x + 4, 119);
  } else if (/durinsbane|wargking/.test(name)) {
    const fire = name === 'durinsbane';
    for (let j = 0; j < 55; j++) {
      const x = 36 + rnd(185);
      if (fire) poly(j % 2 ? '#e3421c' : gold, x - 6, 145, x + rnd(10), 56 + rnd(79), x + 5, 145);
    }
    for (const d of [-1, 1]) {
      if (fire) {
        poly('#2f192e', 124, 114, 124 + d * 107, 23, 124 + d * 82, 98, 124 + d * 39, 122);
        for (let j = 1; j <= 4; j++) line(124 + d * 39, 87, 124 + d * (62 + j * 9), 129 - j * 24, '#983127', 3);
      }
      poly(ink, 124, 80, 124 + d * 49, 24, 124 + d * 33, 89, 124 + d * 42, 126, 124, 141);
      if (fire) {
        line(124 + d * 25, 58, 124 + d * 60, 35, ink, 9);
        line(124 + d * 60, 35, 124 + d * 46, 7, ink, 7);
      }
      line(124 + d * 10, 81, 124 + d * 26, 74, '#ff4322', 5);
      box(124 + d * 16, 80, 4, 4, light);
      poly(light, 124 + d * 11, 108, 124 + d * 22, 104, 124 + d * 15, 123);
    }
    oval(124, 101, 15, 10, '#442736');
    oval(124, 103, 10, 6, ink);
  } else if (/bird|vampire|fellrider/.test(name)) {
    for (let i = 0; i < 12; i++) {
      const x = rnd(220),
        y = rnd(84),
        w = 6 + rnd(26);
      for (const d of [-1, 1]) poly(ink, x, y, x + d * w, y - w / 2, x + d * w * 0.6, y + 3, x, y + 7);
    }
    soldier(122, 140, 96, 'n11', true);
  } else if (/dweller|marsh/.test(name)) {
    for (let i = 0; i < 7; i++)
      for (let y = 0; y < 53; y++)
        box(45 + i * 25 + Math.sin(y * 0.08 + i) * 11, 72 + y, 2 + Math.floor(y / 5), 2, '#192536');
    oval(122, 110, 37, 22, ink);
    for (const x of [108, 136]) oval(x, 104, 4, 2, gold);
  } else if (/amon|ruin|kheled|ford|mirror|forest/.test(name)) {
    for (const x of [60, 89, 158, 188]) {
      const y = 39 + rnd(40);
      box(x, y, 15, 118 - y, '#575065');
      box(x, y, 5, 118 - y, '#aea688');
      box(x - 3, y, 21, 6, '#ccc39a');
    }
    if (name.includes('mirror')) {
      oval(125, 115, 31, 9, ink);
      oval(125, 112, 29, 7, '#8de0dd');
      star(128, 107, 6);
    }
    soldier(109, 135, 58, 'n04');
  } else {
    const spirit = /wight|undead|dead|hooded/.test(name),
      brute = /troll|giant/.test(name);
    const look = spirit ? 'shade' : brute ? 'orc' : /elf|avari|luthien|goldberry/.test(name) ? 'elf' : 'ranger';
    if (name === 'visionofluthien' || name === 'goldberry') {
      for (let j = 0; j < 32; j++) star(35 + rnd(174), 20 + rnd(118), 1 + rnd(3));
    }
    for (const d of [-1, 1])
      if (/wights|undead|avari|raid|troll|giant/.test(name)) soldier(122 + d * 51, 108, 76, brute ? 'n12' : 'n09');
    drawSprite(
      ctx,
      characterSprite(name === 'goldberry' ? gold : colors[1 + rnd(24)]!, look),
      124,
      145,
      brute ? 192 : 150,
    );
  }
  return canvas;
}
