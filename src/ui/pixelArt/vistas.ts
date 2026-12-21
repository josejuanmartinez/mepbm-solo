import { waterfront, weathertop } from './coastalSites';
import { horse } from './horse';
import { brush, ink, light, gold } from './brush';
import { landscape } from '../panels/landscape';
import { characterSprite, drawSprite, shipSprite, pcSprite, pcArchitecture } from '../map/sprites';
import type { PcSize, Fortification } from '../../engine/types';

const landmarks: Record<string, number> = {
  mithlond: 10,
  mithlondwest: 10,
  mithlondeast: 10,
  havensofumbar: 21,
  amonsul: 4,
  pelargir: 6,
  dolamroth: 7,
  tharbad: 5,
  khazaddum: 8,
  erebor: 8,
  azanulinbardum: 8,
  annuminas: 4,
  fornosterain: 4,
  buhrwaldmarh: 3,
  camethbrin: 24,
  kasshadoul: 22,
  maethelburg: 1,
  buhrwidufiras: 1,
  esgaroth: 2,
  edoras: 3,
  aradhrynd: 5,
  cerinamroth: 9,
  carasgaladhon: 9,
  imladris: 10,
  rivendell: 10,
  carndum: 11,
  minasmorgul: 11,
  dolguldur: 12,
  morannon: 13,
  kalnargil: 14,
  barduath: 14,
  luglurak: 15,
  durthang: 16,
  baradungol: 18,
  tolburuth: 19,
  olbamarl: 19,
  baraddur: 20,
  larachduhnnan: 23,
  orthanc: 24,
  angrenost: 24,
  isengard: 24,
  sturlurtsakhand: 25,
};
export function namedVista(key: string, scenario: string) {
  return key === 'kasshadoul' && scenario !== '1650' ? undefined : landmarks[key];
}

export function vista(
  name: string,
  scenario: string,
  nation: string | null,
  color: string,
  size: PcSize,
  fort: Fortification,
  buildingsOnly = false,
) {
  const key = name
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const landmark = namedVista(key, scenario);
  const owner = Number(nation?.slice(1));
  const n =
    landmark ??
    ([1, 8, 9, 10, 11, 12, 14, 15, 16, 18, 23, 25].includes(owner) || (owner === 5 && scenario === '2950') ? owner : 0);
  if (!n || (!landmark && /^(minastirith|minasanor|osgiliath|minasithil|mtgundabad|gundabad|moria)$/.test(key))) return;
  const haven = key.startsWith('mithlond') || key === 'havensofumbar';
  const snow = n === 8 || n === 11 || n === 16,
    fire = n === 18 || n === 20,
    dark = n >= 11 && n <= 20,
    forest = key === 'camethbrin' || (!haven && key !== 'tharbad' && [1, 5, 9, 10, 12].includes(n));
  const harbor = haven || n === 6 || n === 7;
  const lake = harbor || key === 'tharbad' || n === 22 || n === 2 || n === 15 || n === 19;
  const { canvas, ctx, box, oval, line, poly, rnd } = brush(560, 158, key);
  const terrain = forest
    ? 'forest'
    : snow
      ? 'mountains'
      : fire || n === 15
        ? 'wasteland'
        : n === 22 || n === 14 || n === 25
          ? 'desert'
          : harbor || n === 2 || n === 19
            ? 'coast'
            : 'hills';
  ctx.drawImage(landscape(terrain, String(n) + key.slice(0, 5)), 0, 0);
  const windows: [number, number][] = [];
  const waterfalls: [number, number, number][] = [];
  function peak(x: number, y: number, w: number, lit: string, shadow: string) {
    for (let i = -w; i <= w; i++) {
      const top = y + Math.round(Math.abs(i) * 0.97 + Math.sin(i * 0.27) * 3 + rnd(5));
      if (top >= 94) continue;
      box(x + i, top, 1, 94 - top, i < 0 ? lit : shadow);
      if (snow)
        box(
          x + i,
          top,
          1,
          Math.max(1, Math.round((41 - Math.abs(i)) * (0.5 + 0.25 * Math.sin(i * 0.42))) + rnd(4)),
          i < 0 ? '#fff5df' : '#afc9df',
        );
      else if (i % 8 === 0) line(x + i, top, x + i * 1.35, top + 9, '#ffd9a12b');
    }
  }
  if (!forest && (snow || [13, 14, 15, 18, 20, 24, 3].includes(n))) {
    const stone = snow
      ? ['#849abc', '#405277']
      : n === 14
        ? ['#d17942', '#843e35']
        : n === 3 || n === 24
          ? ['#838498', '#4b516a']
          : ['#683343', '#281e34'];
    for (const x of [36, 108, 186, 363, 435, 518]) peak(x, 6 + rnd(28), 81, stone[0]!, stone[1]!);
    box(0, 91, 560, 67, snow ? '#dce9ef' : n === 14 ? '#df8e4a' : n === 3 || n === 24 ? '#738641' : '#302332');
    for (let i = 0; i < 320; i++) box(rnd(560), 94 + rnd(64), rnd(10), 1, i % 2 ? '#ffffff33' : '#23172833');
  }
  if (n === 22 || n === 25 || n === 14) {
    for (let j = 0; j < 4; j++)
      for (let x = 0; x < 560; x++) {
        const y = Math.round(65 + j * 24 + 12 * Math.sin(x * 0.038 + j * 4) + 0.15 * (x % 47));
        box(x, y, 1, 158, j % 2 ? '#de753b' : '#f1a24d');
        box(x, y, 1, 2, '#ffdb85');
        if (Math.cos(x * 0.038 + j * 4) > 0.1) box(x, y + 2, 1, 10, '#b655302e');
      }
  }
  function tree(x: number, y: number, r: number) {
    const palette =
      n === 9
        ? ['#895127', '#c47a21', '#f0b832', '#fff492']
        : n === 12
          ? ['#0b1720', '#152733', '#283944', '#3b5350']
          : ['#13362f', '#19513d', '#498140', '#91b845'];
    line(x, y, x - 1, y - 2 * r, '#352328', Math.ceil(r * 0.23));
    for (let i = 0; i < 32; i++) {
      const dx = rnd(r * 2) - r;
      oval(
        x + dx,
        y - r - rnd(r) + Math.round(((dx * dx) / r) * 0.4) - i * 0.18,
        2 + rnd(Math.ceil(r * 0.55)),
        2 + rnd(Math.ceil(r * 0.35)),
        palette[Math.floor(i / 8)]!,
      );
    }
  }
  if (forest) {
    if (n === 9) box(0, 0, 560, 158, '#ffa42d50');
    if (n === 12) box(0, 0, 560, 158, '#0e12299e');
    for (let i = 0; i < 75; i++) tree(rnd(560), 78 + rnd(27), 7 + rnd(20));
    if (n === 5 || n === 9 || n === 12)
      for (const x of [28, 94, 147, 180, 374, 418, 494, 537]) {
        box(x - 6, 0, 14, 115, '#36242a');
        box(x - 2, 0, 3, 111, '#704631');
        for (const d of [-1, 1]) line(x, 60, x + d * 41, 10, '#37292b', 6);
        tree(x, 65, 32);
      }
  }
  if (n === 23 || n === 3) {
    for (let layer = 0; layer < 3; layer++)
      for (let x = 0; x < 560; x++) {
        const y = Math.round(75 + layer * 24 + 18 * Math.cos(x * 0.029 + layer * 2));
        box(x, y, 1, 158, ['#658149', '#8b9b42', '#526532'][layer]!);
        box(x, y, 1, 2, '#c7c769');
      }
  }
  if (n === 20) {
    const x = 339;
    poly('#25192a', x - 72, 94, x - 8, 26, x + 8, 26, x + 69, 94);
    for (let i = 0; i < 7; i++) {
      for (let j = 0; j < 65; j++)
        box(x + (i - 3) * (2 + j * 0.25) + Math.sin(j * 0.29 + i) * 2, 26 + j, 2, 2, i % 2 ? '#ff6022' : '#ffb62e');
    }
    for (let i = 0; i < 16; i++) oval(x + i * 2, 23 - i * 2, 6 + i, 5 + i, '#301d2bca');
    oval(x, 26, 10, 3, '#ffca4b');
  }
  if (fire)
    for (const d of [-1, 1]) {
      for (let y = 93; y < 158; y++) {
        const x = 280 + d * (68 + (y - 93) * 0.56 + Math.sin(y * 0.14) * 12);
        box(x, y, 17, 1, '#9b251d');
        box(x + 2, y, 11, 1, '#ff5425');
        box(x + 4, y, 4, 1, '#ffce55');
      }
    }
  if (n === 22) {
    for (let x = 0; x < 560; x++) {
      const y = 114 + Math.round(6 * Math.cos(x * 0.06));
      box(x, y, 1, 55, '#1b819b');
      box(x, y, 1, 2, '#b3eee0');
    }
  } else if (lake) {
    box(0, 89, 560, 69, n === 15 ? '#275054' : n === 19 ? '#20567b' : '#276b82');
    for (let j = 0; j < 380; j++) box(rnd(560), 90 + rnd(68), rnd(15), 1, j % 2 ? '#adf0ec66' : '#08263f66');
    if (n === 2) {
      box(0, 77, 560, 12, '#276b82');
      for (let i = 0; i < 82; i++) box(rnd(560), 77 + rnd(11), 7, 1, '#9ccdd3');
    }
    if (!harbor && n !== 2 && key !== 'tharbad') {
      oval(280, 108, 76, 21, '#19202b');
      oval(280, 101, 70, 19, n === 15 ? '#43323d' : '#4c5853');
    }
  }
  if (!haven && (n === 1 || n === 10)) {
    for (let x = 0; x < 560; x++) {
      const y = 125 + Math.round(9 * Math.sin(x * 0.039));
      box(x, y - 3, 1, 44, '#e1c48b');
      box(x, y, 1, 40, '#277c92');
      box(x, y, 1, 2, '#78dddc');
    }
    if (n === 1) {
      box(305, 112, 23, 46, '#593626');
      for (let y = 114; y < 158; y += 4) box(305, y, 23, 3, '#bb8351');
    }
  }
  const features: [string,number,number,number,number][] = [];
  function house(x: number, y: number, w: number, h: number, roof: string, wall: string, steep = 1) {
    features.push([w>=24?'Great hall':'House',x,y,w*2+4,h+w*steep]);
    box(x - w, y - h, 2 * w, h, wall);
    box(x, y - h, w, h, '#321a304a');
    for (let j = x - w + 2; j < x + w - 3; j += 6) {
      box(j, y - h + 2, 4, h - 3, ink);
      box(j + 1, y - h + 4, 2, h - 7, gold);
      windows.push([j + 1, y - h + 4]);
    }
    for (let i = -w - 3; i <= w + 3; i++) {
      const rise = Math.floor(steep * w * (1 - Math.abs(i) / (w + 3)) ** 1.5);
      box(x + i, y - h - rise, 1, rise + 2, roof);
      if (i > 0) box(x + i, y - h - rise, 1, rise + 2, '#180d2044');
      box(x + i, y - h - rise, 1, 1, light);
    }
    box(x - w - 3, y - h, 2 * w + 6, 2, gold);
    box(x - w - 2, y, 2 * w + 4, 3, ink);
  }
  function spire(x: number, y: number, w: number, h: number) {
    features.push(['Tower',x,y,2*w,h+10]);
    const t = y - h,
      metal = snow ? '#536381' : n === 24 ? '#34394b' : '#392838';
    box(x - w, t, w * 2, h, ink);
    box(x - w, t, w - 1, h, metal);
    for (const d of [-1, 1]) {
      poly(ink, x + d * w, t + 9, x + d * (w + 4), t - 14, x + d * (w - 5), t);
      line(x + d * (w - 1), t, x + d * (w - 1), y, snow ? '#90b8cc' : '#805054');
    }
    for (let j = t + 6; j < y - 4; j += 10)
      for (const d of [-1, 1]) {
        box(x + d * Math.floor(w * 0.5), j, 2, 5, snow ? '#85eeff' : '#fa6626');
        windows.push([x + d * Math.floor(w * 0.5), j]);
      }
  }

  function gate(x: number, y: number, glow: string) {
    features.push(['Gate',x,y,23,20]);
    oval(x, y - 8, 11, 11, '#211a2d');
    box(x - 11, y - 8, 23, 9, '#211a2d');
    for (let j = 0; j < 11; j++) {
      const a = (j * Math.PI) / 10;
      box(x - 1 + 9 * Math.cos(a), y - 9 - 9 * Math.sin(a), 3, 3, snow ? '#7885a8' : '#68414b');
    }
    for (let j = -7; j <= 7; j++) {
      const rise = Math.floor(Math.sqrt(49 - j * j));
      box(x + j, y - 8 - rise, 1, 9 + rise, j % 3 === 0 ? ink : glow);
      box(x + j, y - 6, 1, 1, ink);
    }
    for (let j = 0; j < 5; j++) box(x - 9 - j, y + j * 2, 19 + j * 2, 2, j % 2 ? '#624959' : '#241b2a');
  }
  // Preserve the card's random sequence, then isolate the architecture for map hexes.
  if (buildingsOnly) ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (haven) {
    ctx.drawImage(waterfront(key, buildingsOnly), 156, 0);
  } else if (key === 'amonsul') {
    ctx.drawImage(weathertop(), 168, 9);
  } else if (harbor) {
    const swan = key === 'dolamroth';
    box(0, 77, 560, 12, '#276b82');
    for (let i = 0; i < 105; i++) box(rnd(560), 77 + rnd(11), rnd(13), 1, '#93c4c6');
    // Build on solid rock above the waterline. Leave the channel clear for sails.
    const left = swan ? 212 : 174,
      right = swan ? 392 : 371;
    for (let x = left; x < right; x++) {
      const top = swan ? Math.round(68 + Math.abs(x - 302) * 0.39 + Math.sin(x * 0.23) * 3) : 81;
      const stone = ['#524757', '#817071', '#635265', '#aa907b'][Math.floor(x / 7) % 4]!;
      box(x, top, 1, 112 - top, stone);
      box(x, top, 1, 5, swan ? '#758553' : '#b69a72');
    }
    function turret(x: number, y: number, r: number, h: number) {
      const top = y - h;
      box(x - r - 1, top, 2 * r + 3, h, ink);
      box(x - r, top, 2 * r, h - 1, '#eee0bc');
      box(x + 1, top, r, h - 1, '#b1acaf');
      box(x - r + 1, top, 2, h - 1, '#fffada');
      for (let j = top + 6; j < y - 3; j += 12) {
        for (let dx = -r + 3; dx < r; dx += 6) {
          box(x + dx, j, 3, 6, '#35445e');
          box(x + dx, j + 1, 1, 4, light);
        }
      }
      box(x - r - 2, top - 2, 2 * r + 5, 4, '#606078');
      poly('#17294b', x - r - 3, top, x, top - 2 * r - 4, x + r + 3, top);
      poly('#32629b', x - r - 2, top, x, top - 2 * r - 4, x, top);
      line(x - r - 3, top, x, top - 2 * r - 4, light);
      box(x - r - 3, top, 2 * r + 7, 2, gold);
    }
    if (swan) {
      for (const x of [259, 339]) turret(x, 81, 9, 38);
      turret(300, 74, 12, 39);
      for (let i = 0; i < 5; i++) {
        const x = 246 + i * 26;
        house(x, 87, 13, 18, '#295182', '#f7dfb4');
      }
      for (let i = -70; i <= 70; i++) {
        const y = 77 + Math.round(13 * Math.cos(i * 0.022));
        box(300 + i, y, 1, 13, '#c7c1bc');
        box(300 + i, y, 1, 3, '#fff3cf');
        if (i % 7 === 0) box(300 + i, y - 4, 4, 5, '#fff4d8');
      }
      for (const x of [235, 365]) turret(x, 99, 8, 27);
      turret(300, 104, 10, 37);
      oval(300, 101, 5, 8, ink);
      box(300, 94, 1, 11, gold);
      box(329, 19, 1, 41, ink);
      poly('#194774', 330, 19, 359, 23, 353, 29, 359, 36, 330, 34);
      oval(342, 30, 6, 2, light);
      line(346, 29, 346, 24, light, 2);
      box(347, 24, 3, 1, gold);
      for (let i = 0; i < 3; i++) line(342, 29, 335 + i, 24 + i * 2, light);
    } else {
      for (let i = 0; i < 10; i++) house(185 + i * 20, 84, 11, 15 + rnd(16), i % 3 ? '#a4472b' : '#22446a', '#e6ce9a');
      turret(239, 90, 10, 46);
      turret(330, 93, 9, 37);
      house(284, 90, 24, 29, '#275078', '#e9dcb7');
      for (const x of [219, 345]) {
        box(x, 64, 4, 43, '#382634');
        line(x - 18, 62, x + 12, 75, '#69371c', 3);
        line(x - 18, 63, x, 84, ink);
        box(x - 17, 65, 1, 27, ink);
        box(x - 21, 91, 9, 8, '#ce853f');
      }
      for (let i = 0; i < 15; i++) box(246 + rnd(76), 92 + rnd(10), 7, 5, i % 2 ? '#885135' : '#f1ae56');
    }
    box(left, 106, right - left, 8, '#45323c');
    box(left, 106, right - left, 2, '#d3a56e');
    for (let j = left; j < right; j += 9) box(j, 104, 3, 14, '#5e3c2b');
    for (const x of [swan ? 343 : 204, 370]) {
      box(x, 109, 8, 24, '#8e5c37');
      for (let j = 0; j < 7; j++) box(x - 1, 111 + j * 3, 11, 1, '#e1ae6e');
    }
    if (swan) {
      // A detached beacon guards the harbour mouth.
      oval(180, 113, 18, 5, '#374055');
      turret(180, 111, 6, 28);
      box(176, 82, 9, 6, gold);
      windows.push([179, 82]);
    }
  } else if (key === 'minasmorgul') {
    if (!buildingsOnly) box(0, 0, 560, 158, '#09162bc4');
    for (const x of [140, 190, 383, 420]) peak(x, 3 + rnd(13), 69, '#506777', '#1a2a3c');
    for (let r = 65; r > 8; r -= 5) oval(280, 70, r, r, '#5bffa914');
    for (let i = 0; i < 3; i++) {
      const w = 100 - 21 * i,
        y = 105 - i * 17;
      for (let j = -w; j <= w; j++) {
        const top = y - Math.round(13 * (j / w) ** 2);
        box(280 + j, top, 1, 18, '#779d9e');
        box(280 + j, top, 1, 4, '#cdf9d9');
        if (j % 6 === 0) {
          box(280 + j, top - 5, 3, 7, '#b9daca');
          box(280 + j, top + 6, 3, 10, '#183143');
          box(280 + j, top + 8, 1, 7, '#66ff99');
        }
      }
    }
    for (const d of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        const x = 280 + d * (42 + j * 23),
          y = 45 + j * 13;
        box(x - 6, y, 13, 34, '#a4c4bf');
        box(x, y, 7, 34, '#527982');
        poly('#d1f6df', x - 8, y, x, y - 24, x + 8, y);
        box(x - 2, y + 2, 4, 21, ink);
        box(x - 1, y + 3, 2, 17, '#64ffa9');
      }
    }
    box(264, 33, 33, 52, '#bdd6cd');
    box(281, 33, 16, 52, '#649097');
    for (let x = 266; x < 298; x += 7) {
      poly('#ceffe5', x - 4, 36, x, 10 + Math.abs(x - 280), x + 4, 36);
      box(x - 1, 38, 4, 33, ink);
      box(x, 41, 2, 28, '#52ffa9');
    }
    oval(280, 33, 21, 6, '#294256');
    oval(280, 31, 20, 5, '#83ffaf');
    for (let j = 0; j < 8; j++) box(260 + 5 * j, 22, 3, 10, '#a5e8d0');
    oval(280, 19, 6, 6, '#beffda');
    oval(283, 17, 5, 5, '#233c47');
    gate(280, 121, '#76ffc7');
    for (let i = 0; i < 30; i++) box(269 - i, 129 + i, 22 + i * 2, 1, i % 4 ? '#466379' : '#73918e');
  } else if (key === 'tharbad') {
    for (const d of [-1, 1]) {
      const bank = d < 0 ? 0 : 356;
      box(bank, 87, 204, 27, '#856858');
      box(bank, 87, 204, 4, '#e1ba7d');
      for (let j = 0; j < 8; j++) {
        const x = 280 + d * (87 + 22 * j);
        house(x, 85, 11, 15 + rnd(13), j % 2 ? '#a1462b' : '#32485e', '#e6bf87');
        if (j % 2) tree(x, 104, 9);
      }
      house(280 + d * 75, 94, 12, 39, '#254055', '#c89b68', 1.8);
      box(280 + d * 75, 22, 1, 16, ink);
      poly('#aa3c28', 280 + d * 75, 22, 298 + d * 75, 26, 280 + d * 75, 29);
      for (let j = 0; j < 9; j++) box(280 + d * (88 + 5 * j), 96, 3, 23, '#462c2b');
    }
    for (let i = -100; i <= 100; i++) {
      const arc = Math.sqrt(1 - ((i - Math.round(i / 40) * 40) / 20) ** 2);
      const depth = Math.round(32 - 25 * arc);
      box(280 + i, 84, 1, depth + 4, '#513d43');
      box(280 + i, 84, 1, depth, '#ba9275');
      box(280 + i, 83 + depth, 1, 3, '#f3d09a');
      if (i % 5 === 0) box(280 + i, 79, 2, 6, '#896757');
    }
    box(180, 79, 201, 2, light);
    box(180, 85, 201, 2, '#674b3e');
  } else if (n === 8 && landmark) {
    // A single dominant summit above Erebor's gate.
    if (key === 'erebor') {
      poly('#43465c',145,120,280,2,414,120);
      poly('#84839b',145,120,280,2,253,84);
      poly('#60637d',280,2,327,76,290,64,270,115);
      poly('#e8effa',231,45,280,2,332,48,294,28,301,43,275,24,257,42,261,27);
      for (const d of [-1,1]) for (let j=0;j<7;j++)
        line(280+d*(26+j*6),42+j*4,280+d*(55+j*9),114,'#36374c',2);
    } else for (const d of [-1, 1])
      for (let i = 0; i < 5; i++) {
        const x = 280 + d * (18 + i * 24),
          y = 4 + i * 12 + rnd(12);
        poly('#43465c', x - 53, 120, x, y, x + 51, 120);
        poly('#777389', x - 53, 120, x, y, x - 9, 105);
        poly('#e2e4f0', x - 12, y + 27, x, y, x + 12, y + 28, x, y + 19);
        for (let j = 0; j < 7; j++) line(x - j * 4, y + 29 + j * 7, x - j * 5 - 15, 110, '#343449', 2);
      }
    for (let i = 0; i < 5; i++) {
      box(224 + i * 7, 96 - i * 10, 112 - i * 14, 22, '#1c2033');
      box(224 + i * 7, 96 - i * 10, 112 - i * 14, 4, '#aaa4a1');
    }
    for (const d of [-1, 1])
      for (let j = 0; j < 3; j++) {
        const x = 280 + d * (21 + j * 13) - 4;
        box(x, 62 + j * 8, 9, 56 - j * 8, '#67677b');
        box(x, 62 + j * 8, 3, 56 - j * 8, '#a9a5a9');
        box(x - 2, 60 + j * 8, 13, 5, gold);
        for (let k = 0; k < 4; k++) box(x + 3, 72 + j * 8 + k * 7, 2, 3, light);
      }
    poly(ink, 264, 118, 264, 75, 280, 60, 296, 75, 296, 118);
    for (const d of [-1, 1]) {
      line(280, 62, 280 + d * 15, 76, gold, 2);
      box(280 + d * 15, 76, 2, 42, gold);
      for (let i = 0; i < 4; i++) line(280, 77 + i * 8, 280 + d * 10, 84 + i * 8, '#775438', 2);
    }
    box(280, 81, 1, 37, light);
    windows.push([280, 90]);
    for (let i = 0; i < 10; i++) box(260 - i * 3, 118 + 3 * i, 40 + i * 6, 3, i % 2 ? '#505165' : '#888697');
  } else if (n === 4) {
    const ruin = key === 'annuminas';
    if (ruin) {
      box(0, 69, 560, 39, '#437e95');
      for (let i = 0; i < 220; i++) box(rnd(560), 69 + rnd(38), rnd(13), 1, '#93c4c6');
      oval(280, 117, 107, 12, '#627848');
    }
    for (const d of [-1, 1])
      for (let j = 0; j < 3; j++) {
        const x = 280 + d * (22 + 26 * j),
          y = ruin ? 39 + rnd(46) : 37 + j * 14;
        box(x - 9, y, 19, 109 - y, ruin ? '#85877b' : '#e6d4af');
        box(x, y, 10, 109 - y, ruin ? '#565859' : '#a79186');
        if (ruin) {
          for (let k = 0; k < 6; k++) box(x - 9 + k * 3, y - rnd(9), 3, 11, '#797974');
          for (let k = 0; k < 12; k++) box(x - 8 + rnd(15), y + rnd(17), 3, rnd(18), '#47572e');
        } else {
          poly('#183b67', x - 13, y, x, y - 24, x + 13, y);
          line(x - 13, y, x, y - 24, gold);
          box(x, y - 31, 1, 10, ink);
          poly(color, x + 1, y - 31, x + 15, y - 28, x + 1, y - 25);
        }
        for (let k = y + 7; k < 102; k += 12) box(x - 4, k, 4, 8, ink);
      }
    if (!ruin) house(280, 85, 27, 23, '#24538a', '#ffedc8', 0.8);
    for (let j = -4; j <= 4; j++) {
      const x = 280 + j * 23,
        y = 99 + Math.abs(j) * 3;
      if (ruin && j === 2) continue;
      if (ruin) {
        // Only paint the masonry. The opening retains the scenery behind it.
        for (let dx = -11; dx <= 11; dx++) {
          const top = y - Math.round(20 * Math.sqrt(1 - (dx / 15) ** 2));
          const bottom = Math.abs(dx) >= 9 ? y + 16 : y + 4 - Math.round(16 * Math.sqrt(1 - (dx / 9) ** 2));
          box(x + dx, top, 1, bottom - top, dx > 0 ? '#75756c' : '#999788');
          box(x + dx, top, 1, 2, '#c5b999');
          box(x + dx, bottom - 2, 1, 2, '#494942');
        }
      } else {
        oval(x, y, 15, 20, '#f1deb6');
        oval(x, y + 5, 9, 16, '#554659');
      }
      box(x - 15, y, 6, 16, '#ab9e85');
      if (!ruin) box(x - 12, y - 19, 25, 3, gold);
    }
    if (ruin) {
      for (let i = 0; i < 83; i++) box(185 + rnd(180), 112 + rnd(20), 4 + rnd(7), 3, i % 3 ? '#74756a' : '#3e532e');
      for (const x of [198, 254, 332, 367]) tree(x, 125, 10);
    } else {
      gate(280, 118, gold);
      for (const d of [-1, 1]) box(280 + d * 32, 71, 9, 32, '#1d4074');
      for (const x of [252, 316]) {
        line(x - 3, 82, x + 3, 82, light);
        line(x, 77, x, 87, light);
      }
    }
  } else if (n === 3 && key === 'buhrwaldmarh') {
    for (let j = -2; j <= 2; j++) {
      const x = 280 + j * 33,
        y = 78 + Math.abs(j) * 5;
      house(x, y, 15, 20, '#d39432', '#99532b');
      for (let k = 1; k < 19; k += 4) {
        box(x - 15, y - k, 30, 2, '#59291b');
        box(x - 15, y - k, 3, 2, '#eab166');
      }
      box(x - 16, y - 19, 32, 2, '#ffcb68');
      box(x - 4, y - 13, 8, 14, ink);
      box(x, y - 48, 1, 14, ink);
      poly('#a63321', x, y - 48, x + 17, y - 45, x, y - 41);
    }
    for (let i = -21; i <= 21; i++) {
      const x = 280 + i * 5,
        y = 93 - Math.abs(i) * 0.45;
      if (Math.abs(i) < 3) continue;
      box(x, y - 8, 5, 21, '#5e3625');
      poly('#ab6436', x, y - 8, x + 2, y - 14, x + 4, y - 8);
      box(x, y - 8, 2, 20, '#a67243');
    }
    for (const x of [218, 342]) house(x, 101, 12, 31, '#89452d', '#b77142');
  } else if (n === 24 && key === 'camethbrin') {
    drawSprite(ctx, pcSprite(size, fort, color, false, 80, 'common'), 280, 82, 81);
    for (const x of [210, 344]) {
      const skin = x < 280 ? '#7b8163' : '#88725a';
      for (const d of [-1, 1]) {
        line(x + d * 8, 103, x + d * 14, 130, ink, 10);
        line(x + d * 13, 82, x + d * 21, 109, ink, 12);
        line(x + d * 14, 84, x + d * 22, 109, skin, 8);
      }
      oval(x + 4, 98, 19, 24, ink);
      oval(x + 4, 97, 17, 21, skin);
      box(x - 12, 106, 32, 8, '#563527');
      box(x, 106, 7, 6, gold);
      oval(x + 4, 77, 13, 14, ink);
      oval(x + 4, 78, 11, 12, skin);
      box(x - 4, 75, 16, 4, ink);
      box(x - 2, 76, 3, 2, gold);
      box(x + 7, 76, 3, 2, gold);
      box(x - 3, 84, 15, 4, ink);
      box(x - 1, 82, 2, 5, light);
      box(x + 8, 82, 2, 5, light);
      line(x + 29, 111, x + 19, 65, '#4e2f26', 5);
      oval(x + 19, 65, 8, 12, '#693e28');
    }
  } else if (n === 22 && landmark) {
    for (let j = -2; j <= 2; j++) {
      const x = 280 + j * 25,
        y = 58 + Math.abs(j) * 12;
      oval(x, y, 15, 17, '#168584');
      oval(x - 5, y, 8, 14, '#5db7a1');
      box(x - 15, y, 31, 104 - y, '#f3bf73');
      box(x + 5, y, 11, 104 - y, '#be6846');
      box(x, y - 24, 1, 9, gold);
      box(x - 15, y, 31, 3, light);
      for (let i = -1; i <= 1; i++) box(x + i * 7, y + 6, 3, 8, ink);
    }
    for (const x of [189, 362, 373]) {
      line(x, 109, x + 5, 68, '#684026', 4);
      for (let i = -3; i <= 3; i++) line(x + 6, 67, x + i * 7, 53 + Math.abs(i) * 7, '#305437', 4);
    }
    gate(280, 104, '#cc733c');
  } else if (n === 1 && landmark) {
    const central = key === 'maethelburg';
    oval(280, 91, 104, 22, '#536338');
    for (let j = 0; j < 32; j++) box(274 + j, 78+j, 12, 1, '#b7824e');
    for (let j = -2; j <= 2; j++) {
      const x = 280 + j * 41, y = 78 + Math.abs(j) * 7;
      const w = j === 0 ? 27 : 17, h = j === 0 ? 37 : 22;
      house(x, y, w, h, central ? '#673a23' : '#a5672d', '#a76537');
      for (let k = 3; k < h; k += 5) {
        box(x-w-1,y-k,w*2+2,2,'#5d311e');
        box(x-w-2,y-k,4,3,'#e1a865');
      }
      box(x-6,y-17,12,17,ink);
      for (const d of [-1,1]) box(x+d*12-2,y-16,5,8,gold);
    }
    for (let j = -20; j <= 20; j++) {
      if (Math.abs(j) <= 2) continue;
      const x = 280 + j * 5, y = 108 - Math.abs(j)*.42;
      box(x,y-16,5,19,'#532c1d');
      box(x,y-16,3,18,'#ad6936');
      poly('#ebbc7b',x,y-16,x+2,y-23,x+5,y-16);
    }
    features.push(['Palisade',228,105,82,21],['Palisade',332,105,82,21],['Gate',280,108,23,28]);
    const span = central ? 24 : 74;
    for (const d of [-1,1]) {
      const x = 280 + d * span;
      for (const dx of [-9, 6]) box(x+dx,58,4,46,'#512919');
      house(x,72,13,16,'#633621','#bd7c3e');
      features.push(['Watchtower',x,99,24,55]);
      line(x-9,77,x+8,99,'#d39652',3);
      line(x+8,77,x-9,99,'#81502e',3);
    }
  } else if (!landmark) {
    drawSprite(ctx, pcSprite(size, fort, color, false, 80, pcArchitecture(scenario, nation)), 280, 89, 80);
  } else if (n === 2) {
    ctx.drawImage(waterfront(key, buildingsOnly), 156, 0);
    for (const y of [84, 105]) {
      for (let x = 208; x < 353; x += 8) box(x, y, 3, 16, '#3a2630');
      box(201, y, 158, 5, '#6c3b28');
      box(201, y, 158, 1, '#ffb362');
      for (let x = 216; x < 354; x += 22) house(x, y - 2, 10, 12 + rnd(7), rnd(2) ? '#99482d' : '#3e5a65', '#c39152');
    }
    house(280, 83, 15, 32, '#2c596a', '#e9ba78', 1.45);
    box(279, 18, 1, 13, ink);
    poly(color, 280, 18, 302, 22, 280, 25);
    for (let j = 0; j < 39; j++) {
      const x = 292 + j * 2;
      box(x, 113 + j, 32, 1, j % 4 ? '#b57b42' : '#492633');
      if (j % 7 === 0) box(x, 107 + j, 3, 18, ink);
    }
  } else if (n === 3) {
    for (let i = 0; i < 6; i++) oval(280, 84 + i * 9, 45 + i * 16, 17, i % 2 ? '#9c9b3b' : '#758533');
    for (const d of [-1, 1])
      for (let i = 1; i < 4; i++) house(280 + d * (31 + i * 14), 80 + 12 * i, 10, 10, '#8e4727', '#9e6d39');
    house(280, 80, 31, 25, '#d39226', '#884720');
    for (const d of [-1, 1]) {
      line(280, 22, 280 + d * 36, 55, light, 2);
      line(280 + d * 36, 55, 280 + d * 40, 46, gold, 2);
    }
    for (let j = 0; j < 22; j++) box(273 - j, 83 + j * 3, 14 + j * 2, 3, j % 2 ? '#b08a55' : '#f1ce7b');
  } else if (n === 5 || n === 9) {
    for (const x of [217, 280, 343]) {
      const y = x === 280 ? 63 : 85;
      box(x - 8, 20, 16, 101, '#49302a');
      box(x - 5, 20, 4, 99, '#8f5a37');
      tree(x, y - 5, 27);
      oval(x, y + 3, 28, 6, '#44262a');
      house(x, y, 17, 14, n === 9 ? '#d88120' : '#246855', '#e5c884');
      line(x - 27, y, x + 27, y, gold, 2);
      for (let j = 0; j < 15; j++) box(x + 12 * Math.sin(j * 0.55), y + 9 + j * 3, 9, 2, '#c89f58');
    }
    for (const d of [-1, 1])
      for (let i = 0; i < 63; i++) {
        const y = 65 + i * 0.35 + 11 * Math.sin(i * 0.05);
        box(280 + d * i, y, 2, 2, gold);
        box(280 + d * i, y - 6, 1, 1, light);
      }
  } else if (n === 10) {
    for (const x of [200, 352]) {
      poly('#385743', x - 24, 126, x, 36, x + 14, 38, x + 37, 126);
      box(x, 51, 13, 84, '#69bfd0');
      waterfalls.push([x, 51, 78]);
      tree(x + 6, 53, 16);
    }
    for (const x of [235, 324]) house(x, 93, 15, 31, '#286454', '#e6ba86', 1.7);
    house(280, 86, 21, 35, '#15715a', '#f7d09a', 1.4);
    house(279, 107, 38, 21, '#2a7664', '#f3d09f', 0.55);
    for (let i = -54; i <= 54; i++) {
      const y = 116 + Math.round(i * i * 0.005);
      box(280 + i, y, 1, 5 + Math.round(i * i * 0.004), '#b2875e');
      box(280 + i, y, 1, 2, light);
    }
    for (const x of [175, 228, 341, 383]) tree(x, 118, 12);
  } else if (n === 13) {
    for (let x = 160; x < 400; x += 9) {
      box(x, 72, 9, 43, ink);
      poly('#403341', x, 73, x + 4, 55, x + 8, 73);
      box(x, 74, 1, 37, '#8d5846');
    }
    for (const d of [-1, 1]) {
      spire(280 + d * 67, 114, 15, 66);
      spire(280 + d * 43, 115, 9, 49);
      for (let i = 1; i <= 5; i++) {
        box(280 + d * i * 7, 74, 3, 39, '#543942');
        box(280 + d * i * 7, 83, 2, 4, gold);
      }
    }
    for (let i = 0; i < 3; i++) box(244, 80 + i * 11, 73, 3, '#562e37');
    for (const x of [251, 263, 293, 305]) box(x, 78, 2, 33, '#855047');
    line(279, 71, 279, 113, '#ff6832', 2);
    for (let i = 0; i < 43; i++) box(278 - i, 115 + i, 4 + i * 2, 1, '#81513b');
  } else if (n === 19) {
    spire(280, 109, 16, 73);
    spire(280, 50, 10, 29);
    for (const d of [-1, 1]) spire(280 + 32 * d, 110, 7, 30);
    box(254, 91, 52, 21, ink);
    gate(280, 112, gold);
  } else if (n === 24) {
    // Isengard. The rear arc sits behind Orthanc and the gate faces the viewer.
    oval(280, 108, 108, 34, ink);
    oval(280, 103, 107, 31, '#777574');
    oval(280, 105, 99, 27, '#343743');
    oval(280, 109, 98, 24, '#758243');
    for (let j = 0; j < 12; j++) {
      const a = j * Math.PI / 6;
      line(280, 108, 280 + Math.cos(a) * 94, 108 + Math.sin(a) * 23, '#b8a678', 2);
    }
    for (const d of [-1, 1]) {
      for (let j = 0; j < 8; j++) {
        const x = 280 + d * (36 + rnd(50)), y = 93 + rnd(23);
        box(x, y, 4, 7, '#322f29');
        oval(x + 1, y, 5, 6, '#2d4934');
        oval(x, y - 2, 3, 3, '#567444');
      }
    }
    oval(280, 111, 35, 7, '#303338');
    // Four split pinnacles and sharply lit ribs of black stone.
    box(264, 31, 33, 80, '#10131d');
    for (const d of [-1, 1]) {
      const x = (r: number) => 280 + d * r;
      poly('#10131d', x(3), 34, x(11), 3, x(14), 30, x(17), 89, x(31), 111, x(4), 111);
      poly('#454759', x(11), 6, x(10), 30, x(6), 36);
      poly('#0c101b', x(12), 36, x(24), 13, x(21), 85, x(33), 111, x(13), 111);
      poly('#373b4d', x(15), 39, x(23), 17, x(18), 83, x(27), 107, x(15), 96);
      line(x(12), 34, x(14), 96, '#747683', 2);
      line(x(14), 96, x(23), 110, '#747683', 2);
      line(x(6), 39, x(7), 99, '#343548', 2);
      for (let j = 0; j < 4; j++) box(x(10), 49 + j * 12, 1, 4, gold);
    }
    box(271, 32, 19, 3, '#656574');
    for (const x of [275, 279, 283]) box(x, 37, 2, 6, light);
    poly(gold, 276, 111, 276, 103, 280, 98, 284, 103, 284, 111);
    for (let j = 0; j < 6; j++) box(275 - j, 111 + j * 2, 11 + 2 * j, 1, '#d4c399');
    for (let i = -107; i <= 107; i++) {
      const y = 104 + Math.round(30 * Math.sqrt(1 - (i / 107) ** 2));
      box(280 + i, y - 5, 1, 13, ink);
      box(280 + i, y - 4, 1, 10, i % 9 ? '#575865' : '#373845');
      box(280 + i, y - 5, 1, 3, '#bcb29c');
      if (i % 7 === 0) box(280 + i, y - 8, 4, 4, '#88847e');
    }
    for (const d of [-1, 1]) {
      box(275 + d * 13, 118, 11, 24, ink);
      box(276 + d * 13, 120, 8, 19, '#676572');
      box(278 + d * 13, 124, 2, 6, gold);
    }
    oval(280, 134, 7, 9, ink);
    box(273, 134, 15, 10, ink);
    if (!buildingsOnly)
      for (const d of [-1, 1])
        for (let i = 0; i < 5; i++) tree(280 + d * (115 + rnd(52)), 117 + rnd(28), 11 + rnd(9));
  } else if (n === 20) {
    for (const d of [-1, 1]) spire(246 + d * 24, 123, 9, 47);
    spire(246, 120, 17, 58);
    spire(246, 75, 11, 45);
    for (let i = 0; i < 5; i++) box(215 + i * 4, 119 - i * 8, 62 - i * 8, 4, '#553545');
    oval(246, 23, 11, 6, '#ff6121');
    oval(246, 23, 8, 4, '#ffe458');
    oval(246, 23, 2, 5, ink);
  } else if (dark) {
    if (n === 14 || n === 12 || n === 11) {
      for (const d of [-1, 1]) spire(280 + d * (n === 11 ? 23 : 14), 98, 8, n === 11 ? 67 : n === 12 ? 61 : 54);
    }
    if (n === 16)
      for (const d of [-1, 1])
        for (let i = 0; i < 6; i++) {
          const x = 280 + d * (40 + i * 9),
            y = 48 + rnd(47);
          poly('#5698c7', x - 11, 110, x + d * 9, y, x + 12, 110);
          poly('#baf8ff', x - 11, 110, x + d * 9, y, x, 110);
        }
    const w = n === 16 ? 12 : 19;
    spire(280, 107, w, n === 16 ? 82 : 65);
    for (const d of [-1, 1]) {
      spire(280 + 31 * d, 110, 9, 37 + rnd(18));
      spire(280 + 53 * d, 114, 7, 25 + rnd(14));
    }
    box(225, 91, 111, 22, ink);
    for (let i = 0; i < 16; i++) box(225 + i * 7, 87, 4, 7, snow ? '#aabfd7' : '#513742');
    for (let i = 0; i < 40; i++) box(226 + rnd(104), 94 + rnd(17), 3, 1, '#ffffff27');
    gate(280, 113, n === 15 ? '#86f199' : snow ? '#8fdbff' : '#fa6d28');
    if (n === 16) for (let i = 0; i < 22; i++) box(228 + i * 5, 90, 2, 2 + rnd(7), '#abdcff');
    if (n === 15) for (let i = 0; i < 4; i++) oval(280, 57, 4 + i * 2, 4 + i * 2, '#83ec6b25');
    if (n === 12) for (const x of [213, 243, 324, 359]) tree(x, 129, 19);
  } else {
    for (let i = -2; i <= 2; i++)
      drawSprite(
        ctx,
        pcSprite('village', 'none', color, false, 48, pcArchitecture(scenario, nation)),
        280 + 39 * i,
        81 + Math.abs(i) * 16,
        45,
      );
    drawSprite(ctx, pcSprite(size, fort, color, false, 80, pcArchitecture(scenario, nation)), 280, 92, 85);
  }
  function paint(target: CanvasRenderingContext2D, t: number) {
    target.drawImage(canvas, 0, 0);
    if (buildingsOnly) return;
    const dot = (x: number, y: number, w: number, h: number, c: string) => {
      target.fillStyle = c;
      target.fillRect(Math.round(x), Math.round(y), w, h);
    };
    if (key === 'buhrwaldmarh') {
      for (let j = 0; j < 4; j++) {
        target.save();
        target.translate(215 + j * 42 + Math.round(10 * Math.sin(t * 0.8)), 132 + (j % 2) * 13);
        horse(target, 2 * Math.sin(t * 7 + j), j % 2 === 0);
        drawSprite(target, characterSprite(color, 'rider'), 0, -12, 28);
        target.restore();
      }
    }
    if (key === 'minasmorgul') {
      for (let j = 0; j < 40; j++) {
        const u = (t * 0.48 + j * 0.31) % 1;
        dot(259 + (j % 14) * 3, 33 - u * 23, 2, 3, '#95ffb983');
      }
    }
    if (harbor) {
      for (let j = 0; j < 60; j++)
        dot(175 + ((j * 37) % 205) + Math.sin(t * 2 + j) * 4, 116 + ((j * 11) % 41), 6, 1, '#a4e7f382');
      if (key === 'pelargir')
        drawSprite(
          target,
          shipSprite(color, true, false, Math.floor(t * 4) % 4),
          330 + Math.sin(t * 0.36) * 12,
          144,
          52,
        );
    }
    if (lake || n === 1 || n === 10) {
      for (let j = 0; j < 100; j++) {
        const x = (j * 103 + Math.sin(j + t) * 6 + 560) % 560;
        if (n === 1 && x > 291 && x < 330) continue;
        dot(x, 143 + (j % 15), 3 + (j % 9), 1, '#a8f4ff99');
      }
      if (lake)
        drawSprite(
          target,
          shipSprite(color, false, false, Math.floor(t * 4) % 4),
          (harbor ? 260 : key === 'tharbad' ? 280 : 208) + Math.sin(t * 0.4) * 23,
          148 + Math.sin(t * 2),
          42,
        );
    }
    for (const [x, y, h] of waterfalls)
      for (let j = 0; j < 22; j++) dot(x + (j % 12), y + ((j * 13 + t * 49) % h), 1, 5, '#dbffff');
    for (const [x, y] of windows) if (Math.sin(t * 3 + x) > 0.55) dot(x, y, 2, 3, snow ? '#b0efff' : light);
    for (let j = 0; j < 80; j++) {
      const f = (t * (snow ? 0.17 : 0.11) + j * 0.391) % 1;
      if (snow || forest)
        dot(
          ((j * 41) % 560) + Math.sin(t + j) * 8,
          f * 158,
          snow ? 1 : 2,
          1,
          snow ? '#ffffff' : n === 9 ? '#fff878' : '#d6d76aaa',
        );
      if (fire) dot(178 + ((j * 67) % 204) + f * 16, 151 - f * 99, 1, 2, '#ffae43');
      if (n === 25 || n === 14) dot(f * 560, 92 + ((j * 17) % 66), 8, 1, '#ffdc8155');
    }
  }
  return { paint, features, lake, snow, fire, n, mounted: key === 'buhrwaldmarh' };
}
