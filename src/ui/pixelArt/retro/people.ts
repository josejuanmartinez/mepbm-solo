import { hash } from '../brush';
import { shade } from '../../map/sprites';
import { backdrop, sets, type Backdrop } from './portraitLight';
import { createClay } from './sculpt';
import { bayer, mix, rgb, type RGB } from './stage';

/**
 * Every face but Aragorn's: one modelled head, half turned to the light, varied by people, sex,
 * calling and name. Hair, beards, headgear, dress and weapons are pressed on in clay.
 */
export interface Person {
  name: string; kind: 'man' | 'elf' | 'dwarf' | 'orc' | 'wraith'; woman: boolean; role: string; nation: number;
  cloth: string; skin: string; hair: string; old: boolean; king: boolean; beast: boolean; setting: Backdrop; metal?: string; rank?: number;
}
const W = 112;
const hex = (c: RGB) => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const blend = (a: string, b: string, k: number) => hex(mix(rgb(a), rgb(b), k));
const STEEL = '#1d2438 #3d4a68 #6d7f9c #a6b8c8 #e0ecee #ffffff', IRON = '#0b0a12 #1e1c28 #3a3844 #5f5c66 #918c8c #cfc6b8';
const GOLD = '#4a2417 #8d4d1c #cf8a2a #f7cb57 #fff4b0', BRONZE = '#2c1512 #5e2f1c #985628 #cf8a42 #f6cc84 #fff2c4';

export function sitter(p: Person, mouth = 0): HTMLCanvasElement {
  let seed = hash(p.name + 'clay') % 2147483646 + 1;
  const rnd = (n = 1) => { seed = seed * 16807 % 2147483647; return seed / 2147483647 * n; };
  const { nation: n, woman, kind, role } = p;
  const elf = kind === 'elf', dwarf = kind === 'dwarf', orc = kind === 'orc', wraith = kind === 'wraith';
  const dark = n >= 11 && n <= 20, harad = n === 22 && !elf, east = n === 25 && !elf, south = harad || east, wild = n === 1 || n === 23 || n === 24, mage = role === 'mage';
  const soft = woman || elf, hooded = !p.king && !p.beast && (role === 'agent' || n === 4 && !elf || dark && mage && !woman);
  const helm = role === 'command' && !soft && !p.king && !p.beast && !hooded && !south && p.name !== 'sarumanthewhite';
  // Deep skin keeps its colour in the light: gentler highlights, and shadows that never glow.
  const tone = rgb(p.skin), deep = (tone[0] + tone[1] + tone[2]) / 3 < 100;
  const metal = wraith || orc || dark ? IRON : n === 3 || dwarf ? BRONZE : STEEL;
  const cloth = [-.8, -.62, -.38, -.12, .12, .36].map(f => shade(p.cloth, f)).join(' ');
  const lined = [-.6, -.34, -.05, .3, .6].map(f => shade(n % 2 ? '#8a3a34' : '#6b5a8c', f)).join(' ');
  const clay = createClay(W, W, {
    skin: deep ? [blend(p.skin, '#0c0610', .72), blend(p.skin, '#14080f', .5), blend(p.skin, '#200c12', .26), p.skin, blend(p.skin, '#d08a58', .24), blend(p.skin, '#eeb483', .4), blend(p.skin, '#ffdcae', .56)].join(' ') : [blend(p.skin, '#260c22', .76), blend(p.skin, '#4a1626', .54), blend(p.skin, '#7a2a28', .28), p.skin, blend(p.skin, '#ffd9a0', .34), blend(p.skin, '#fff0cc', .66), blend(p.skin, '#fffae4', .86)].join(' '),
    hair: [-.76, -.56, -.3, 0, .24, .52].map(f => shade(p.hair, f)).join(' '),
    beard: [-.72, -.48, -.2, .08, .36].map(f => shade(p.hair, f)).join(' '),
    cloth, lined, steel: metal, gold: wraith || dark ? '#1c1018 #4c2c28 #8a5a3c #cf9a5a #ffe0a0' : GOLD,
    leather: '#1f1014 #3f211c #683a25 #935a34 #c08549', linen: '#4a4250 #81777c #b9aa98 #e6d8ba #fffaea', fur: '#24130f #46291d #74492d #a97644 #dcae72',
    crown: p.metal ? [-.78, -.55, -.25, .1, .45, .78].map(f => shade(p.metal!, f)).join(' ') : GOLD, void: '#030206 #07050b #0d0912', blade: STEEL,
  });
  const { ball, limb, thumb, stain } = clay;
  const path = (pts: [number, number][], r0: number, r1: number, z: number, m: string, z1 = z) => { for (let i = 1; i < pts.length; i++) { const a = (i - 1) / (pts.length - 1), b = i / (pts.length - 1); limb(pts[i - 1]![0], pts[i - 1]![1], r0 + (r1 - r0) * a, pts[i]![0], pts[i]![1], r0 + (r1 - r0) * b, z + (z1 - z) * a, m, z + (z1 - z) * b); } };

  // ---- Dress. -----------------------------------------------------------------------------------
  const wide = dwarf || orc ? 5 : woman ? -4 : elf ? -2 : 0;
  ball(22 - wide, 110, 30, woman ? 26 : 29, 19, -20, 'cloth'); ball(90 + wide, 111, 29, woman ? 24 : 27, 18, -21, 'cloth'); ball(56, 113, 35, 29, 20, -18, 'cloth');
  const plate = role === 'command' && !wraith || wraith;
  if (plate && !(wild && !dark)) {
    ball(57, 112, 27, 24, 21, -14, 'steel'); limb(57, 90, 1.2, 57, 112, 1.2, 8, 'steel');
    for (const [cx, d] of [[17 - wide, -1], [95 + wide, 1]] as const) for (let i = 3; i >= 0; i--) {
      ball(cx + d * i * 1.5, 92 + i * 7, 18 - i, 10, 13, -6 + (3 - i) * 2.2, 'steel');
      limb(cx - 14 + d * i, 97 + i * 7, 1.1, cx + 13 + d * i, 97 + i * 7, 1.1, 6 + (3 - i) * 2, 'gold');
    }
    if (dark && !wraith || orc) for (const cx of [10, 18, 98, 106]) limb(cx, 88, 3, cx + (cx < 50 ? -4 : 4), 74, .6, 6, 'steel');
  }
  if (dwarf || wild || p.beast || n === 16) {
    for (let i = 0; i < 46; i++) { const t = i / 45, x = 2 + t * 108, y = 84 + Math.abs(t - .52) * 14 + rnd(9); limb(x, y, 4.5, x + (t - .5) * 12, y + 11 + rnd(6), 1.2, 4 + rnd(4), 'fur'); }
  } else if (role === 'agent' || n === 4) for (let i = 0; i < 6; i++) { limb(15 + i * 6, 86 + Math.abs(i - 2), 2.6, 2 + i * 7, 116, 4.5, -4 + i * .6, 'cloth'); limb(77 + i * 6, 87 + i, 2.6, 82 + i * 7, 116, 4.5, -5, 'cloth'); }
  if (!wraith) {
    const neck = woman ? 9 : elf ? 10.5 : dwarf || orc ? 16 : 13;
    limb(54, 64, neck, 55, 92, neck + 2, -9, 'skin');
    // Collar: shirt, then the coat's edge, piped with gold for those who can afford it.
    limb(43, 88, 4.5, 57, 101, 3.5, 1, 'linen'); limb(69, 87, 4.5, 57, 101, 3.5, 1, 'linen');
    if (mage || role === 'emissary' || p.king || soft) {
      const deep = woman ? 6 : 0;
      path([[31, 72 + deep], [36, 88 + deep], [57, 107]], 6, 7, 2, 'cloth'); path([[83, 72 + deep], [78, 88 + deep], [57, 107]], 6, 7, 1, 'cloth');
      path([[37, 73 + deep], [42, 87 + deep], [57, 102]], 1.5, 1.5, 9, 'gold'); path([[78, 73 + deep], [72, 87 + deep], [57, 102]], 1.5, 1.5, 8, 'gold');
      for (const x of [20, 28, 86, 94]) limb(x, 92, 1.1, x + (x < 50 ? -3 : 3), 114, 1.1, 2, 'gold');
    } else { limb(27, 77, 8, 44, 96, 8, 0, 'cloth'); limb(86, 77, 8, 70, 96, 8, 0, 'cloth'); limb(44, 96, 8, 58, 104, 6, 1, 'cloth'); limb(70, 96, 8, 58, 104, 6, 1, 'cloth'); }
  }
  ball(58, 104, 6.5, 6.5, 4, 14, 'gold');

  // ---- Head. ------------------------------------------------------------------------------------
  const broad = east ? (woman ? .97 : 1.03) : dwarf ? 1.12 : orc ? 1.1 : woman ? .93 : elf ? .95 : .98 + rnd(.1), long = dwarf || orc ? .93 : elf ? 1.04 : woman ? .97 : .96 + rnd(.08);
  const fx = (x: number) => 59 + (x - 59) * broad, fy = (y: number) => 46 + (y - 46) * long;
  const jaw = woman ? 14.6 : elf ? 15.6 : orc ? 19.5 : 16.5 + rnd(2.4), force = woman ? .35 : east ? (p.old ? .9 : .6) : elf ? .6 : p.old ? 1.25 : 1;
  const nose = east ? (woman ? .68 : .88) : woman ? .72 : elf ? .85 : dwarf ? 1.45 : orc ? 1.3 : .92 + rnd(.35), eyeL = Math.round(fx(50)) - 50, eyeR = Math.round(fx(69)) - 69;
  if (!wraith) {
    ball(55, 40, 22 * broad, 27 * long, 22, 0, 'skin'); ball(fx(58), fy(57), jaw * broad, 19 * long, 19, 1.5, 'skin'); ball(fx(61), fy(68), woman ? 5.5 : orc ? 10 : 7.5, woman ? 6.5 : 8, 8, woman ? 11.5 : 12, 'skin');
    thumb(59, 27, 14, 7, 1.2); thumb(fx(50), 38, 8, 2.6, 2.1 * force * (orc ? 2 : 1)); thumb(fx(69), 38, 6, 2.6, 2.1 * force * (orc ? 2 : 1));
    thumb(fx(50), 44.5, 5.5, 3.4, -4.2 * (soft ? .72 : 1)); thumb(fx(69.5), 44.5, 4.4, 3.4, -4.4 * (soft ? .72 : 1));
    if (east) { thumb(fx(44), 52, 6.5, 4.5, 1.4); thumb(fx(73), 52, 4, 4.5, 1.3); thumb(62, 43, 3.5, 4.5, -1.5); }
    thumb(fx(45), 53, 6.5, 4, soft ? 2.6 : 2.2); thumb(fx(72), 53, 3.8, 4, 2.2);
    thumb(fx(48), 62, 6, 5, woman ? -.7 : -2.1 * force); thumb(fx(71), 61, 3.5, 5, woman ? -.5 : -1.8 * force);
    const nz = orc ? 21 : 23.5;
    limb(61, 39, 2.3 * nose, 64.5, 53, 3.2 * nose, 19.5, 'skin', nz); ball(64.8, 54, 3.9 * nose, 3.3 * nose, 4 * nose, 22.3, 'skin'); ball(60.2, 55, 2.3 * nose, 2.1, 2, 21, 'skin'); ball(68.6, 55, 2 * nose, 2, 2, 20.5, 'skin');
    thumb(62, 67, 7, 1.6, -1.4); thumb(63, 60, 2, 2, -.8);
    if (woman) thumb(62, 64, 5, 2.2, 1.3);
    if (p.old) for (const y of [27, 31]) thumb(58, y, 14, .8, -.9);
    if (elf || orc) { path([[37, 53], [32, 46], [orc ? 16 : 24, orc ? 36 : 31]], 4.2, .8, 21, 'skin', 18); thumb(33, 46, 2, 5, -2); path([[80, 50], [84, 44], [orc ? 97 : 90, orc ? 37 : 33]], 3, .7, 8, 'skin'); }
    else if (!helm && !hooded) { ball(35, 49, 4, 6.5, 5, 12, 'skin'); thumb(35, 49, 1.8, 3.5, -2.5); }
  }

  // ---- Hair and beard. ----------------------------------------------------------------------------
  const lock = (pts: [number, number][], r: number, z: number, m = 'hair') => {
    // Cut the corners twice, so hair falls in curves.
    for (let k = 0; k < 2; k++) pts = [pts[0]!, ...pts.slice(1).flatMap((b, i) => { const a = pts[i]!; return [[a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25], [a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75]] as [number, number][]; }), pts[pts.length - 1]!];
    // Under a hood the hair stays inside its opening instead of pushing through the cloth.
    if (hooded && m === 'hair') {
      const rx = 23 * broad - 2, ry = 27, below = pts.findIndex(q => q[1] > 68);
      if (below >= 0) pts = pts.slice(0, Math.max(2, below));
      pts = pts.map(([x, y]) => { const d = Math.hypot((x - 60) / rx, (y - 48) / ry); return d > 1 ? [60 + (x - 60) / d, 48 + (y - 48) / d] : [x, y]; });
    }
    path(pts, r, r * .45, z, m);
  };
  const shown = (x: number, y: number) => !hooded || ((x - 60) / (23 * broad)) ** 2 + ((y - 48) / 28) ** 2 < 1;
  const hairless = wraith || orc && rnd() < .7, cropped = !soft && !p.old && !p.king && !dwarf && rnd() < .4;
  const fall = woman ? 104 + rnd(8) : elf ? 98 : cropped ? 58 : p.old ? 92 : 72 + rnd(16), wave = east ? .4 : woman ? 3 + rnd(3) : elf ? .6 : 1.5;
  const part = 56 + rnd(9);
  if (!hairless) {
    ball(54, 29, 24, 20, 14, -2, 'hair', shown);
    if (!helm) {
      const crown = woman ? 2 : rnd(2); ball(53, 27 - crown, 27, 21, 15, 1, 'hair', (x, y) => shown(x, y) && (y < 24 || x < 38 || x > 78));
      for (let i = 0; i < 26; i++) {
        const t = i / 25, w = rnd(3), s = Math.sin(i * .9) * wave;
        lock([[part, 14 - t * 3], [47 - t * 4, 18 - t * 8], [37 - t * 8, 32 - t * 9 + w], [33 - t * 8 + w, 50], [33 - t * 10 + s, 50 + (fall - 50) * .5], [(woman ? 35 : 29) - t * 12 + rnd(12) - s, fall - rnd(9)]], 2.3 + rnd(), 17 - t * 7 + rnd(3));
      }
      for (let i = 0; i < 18; i++) {
        const t = i / 17, w = rnd(3), s = Math.sin(i * 1.1) * wave;
        lock([[part, 14 - t * 3], [71 + t * 2, 19 - t * 7], [77 + t * 4, 32 - t * 7], [79 + t * 4 - w, 50], [79 + t * 6 + s, 50 + (fall - 50) * .5], [77 + t * 9 - rnd(8) + s, fall - rnd(9)]], 2.1 + rnd(), 13 - t * 5 + rnd(3));
      }
      // The parting frames the brow.
      for (const [dx, z] of [[0, 24], [3.5, 23]] as const) lock([[part - 1, 14], [51 - dx, 20], [45 - dx, 28], [41 - dx, 38], [39 - dx, cropped ? 46 : 56 + dx]], 2.3, z);
      lock([[part, 14], [part + 6, 18], [74, 26], [77, 37], [77, cropped ? 42 : 52]], 2.1, 20);
      if (!soft && !hooded && rnd() < .5) lock([[part, 14], [part - 4, 20], [part - 6, 27], [part - 4, 33]], 1.4, 25);
    } else if (!cropped) for (let i = 0; i < 12; i++) { lock([[33 - i * .5, 48], [29 - i, 62], [26 - i + rnd(6), fall + 4 - rnd(8)]], 2.6, 8); lock([[80 + i * .3, 48], [83 + i * .6, 62], [84 + i - rnd(5), fall + 2 - rnd(8)]], 2.4, 6); }
    // A braid over the shoulder.
    if (!hooded && (woman && rnd() < .45 || east && !p.old) || n === 3 && !woman && !helm || dwarf) for (let i = 0; i < 9; i++) { const y = 60 + i * 5.4, x = 27 - i * .4; ball(x + (i & 1 ? 2 : -2), y, 5 - i * .22, 4.6, 5, 16, 'hair'); if (i === 8) ball(x, y + 4, 4, 2.5, 5, 18, 'gold'); }
  } else if (orc && rnd() < .5) for (let i = 0; i < 7; i++) lock([[54, 14], [44 - i * 2, 6 - i * .4], [32 - i * 2, 14 + i * 2], [26 - i, 34 + i * 3]], 2.4, 16 - i);

  const bearded = !soft && !wraith && !orc, style = p.beast || dwarf ? 'great' : east ? 'steppe' : p.old ? 'long' : !bearded ? '' : p.king ? 'full' : rnd() < .2 ? 'stubble' : rnd() < .5 ? 'short' : 'full';
  if (bearded && style === 'steppe' && (p.old || rnd() < .75)) {
    // A long, thin moustache and a tuft on the chin.
    const drop = p.old ? 88 : 70 + rnd(8);
    path([[62, 59.5], [55, 61], [51.5, 66], [51, drop]], 1.7, .8, 22, 'beard', 18); path([[66, 59.5], [71, 61], [73.5, 66], [73.5, drop - 1]], 1.6, .8, 21, 'beard', 15);
    for (let k = -3; k <= 3; k += 1.5) path([[62 + k, 71], [62 + k * .7, 77], [61.5 + k * .2, (p.old ? 98 : 82) - Math.abs(k)]], 1.7, .7, 21, 'beard');
  }
  if (bearded && style !== 'stubble' && style !== 'steppe') stain('beard', (x, y, m) => m === 'skin' && ((x - 60) / (20 * broad)) ** 2 + ((y - 55) / 24) ** 2 < 1 && (
    y > 60 + Math.max(0, 1 - Math.abs(x - 62) / 26) * 7.5 + Math.sin(x * 1.9) * 1.2 || x < 43 && y > 50 + (x - 35) * .8 || x > 76 && y > 53
    || y > 57.4 + Math.abs(x - 64) * .28 && y < 60.6 + Math.abs(x - 64) * .3 && x > 53 && x < 74));
  if (bearded && (style === 'full' || style === 'long' || style === 'great')) {
    const end = style === 'great' ? 109 : style === 'long' ? 101 : 79 + rnd(9), half = style === 'great' ? 21 : 17;
    for (let j = 0; j < 3; j++) for (let k = -half; k <= half; k += 1.7) {
      const a = Math.abs(k) / half, x = 61 + k, top = Math.abs(k) < 9 ? 69 : 66 - (a - .5) * 30, z = 17 - a * 9 + rnd(3) - j;
      path([[x, top], [61 + k * .86 + rnd(2), top + (end - top) * .5], [60 + k * .42 + Math.sin(k + j) * 3, end - a * 15 - rnd(6)]], 2.6, .9, z, 'beard');
    }
    path([[63, 58.5], [55, 61], [49, style === 'great' ? 78 : 70]], 2.6, 1, 22, 'beard', 17); path([[65, 58.5], [71, 61], [75, style === 'great' ? 77 : 69]], 2.4, 1, 21, 'beard', 14);
    if (dwarf) for (const x of [50, 70]) { for (let i = 0; i < 6; i++) ball(x + (i & 1 ? 1.6 : -1.6), 80 + i * 5, 4.2, 3.6, 5, 17, 'beard'); limb(x - 3.5, 88, 2, x + 3.5, 88, 2, 22, 'gold'); limb(x - 3, 108, 2, x + 3, 108, 2, 22, 'gold'); }
  }

  // ---- Headgear. ----------------------------------------------------------------------------------
  const rim = (x: number) => 31 + (x - 60) ** 2 * .0075;
  const band = (m: string, dy: number, r: number, z: number, from = 34, to = 80) => { for (let x = from; x < to; x += 3) limb(x, rim(x) + dy, r, x + 3, rim(x + 3) + dy, r, z - Math.abs(x - 58) * .3, m); };
  const cowl = (m: string, rx: number, ry: number) => {
    ball(53, 46, 35, 43, 24, -5, m, (x, y) => ((x - 60) / rx) ** 2 + ((y - 48) / ry) ** 2 > 1 && y < 90);
    ball(24, 92, 21, 14, 14, -4, m); ball(80, 94, 16, 12, 12, -6, m);
    for (let i = 0; i < 30; i++) { const a = Math.PI * (.62 + i / 30 * 1.76), b = a + Math.PI * 1.76 / 30; limb(60 + Math.cos(a) * (rx + 1.5), 48 + Math.sin(a) * (ry + 1.5), 2.7, 60 + Math.cos(b) * (rx + 1.5), 48 + Math.sin(b) * (ry + 1.5), 2.7, 19 - (Math.cos(a) > 0 ? 6 : 0), m); }
    for (let i = 0; i < 5; i++) path([[58 - i * 2, 6 + i], [36 - i * 3, 16 + i * 2], [24 - i * 2, 44], [23 - i * 2.4, 72], [19 - i * 3, 100]], 1.6, 3.4, 16 - i * 2.6, m);
    path([[58, 7], [48, 4], [36, 8]], 3, 1.5, 12, m);
  };
  if (wraith) {
    const r = p.rank ?? 0;
    ball(60, 47, 22, 30, 4, -2, 'void'); cowl('cloth', 21, 29);
    // Each of the Nine wears a crown of his own.
    const points = 5 + r % 4, tall = r === 0 ? 24 : 12 + r * 5 % 11;
    band('crown', -3, 3.4, 27, 32, 84);
    for (let i = 0; i < points; i++) {
      const u = i / (points - 1), x = 33 + u * 50, y = rim(x) - 4, t = tall * (r % 3 === 1 ? (i & 1 ? .55 : 1) : r % 3 === 2 ? .5 + Math.sin(u * Math.PI) * .6 : .75 + Math.abs(u - .5) * .6), lean = (u - .5) * (r & 1 ? 18 : 6);
      path([[x, y], [x + lean * .4, y - t * .6], [x + lean, y - t]], 3.2, .6, 25 - Math.abs(u - .5) * 12, 'crown');
    }
    if (r === 0 || r === 2 || r === 8) { path([[31, 30], [16, 22], [9, 4]], 4.5, .8, 14, 'crown'); path([[85, 30], [98, 22], [104, 4]], 4, .8, 10, 'crown'); }
    if (r % 2 === 1) { path([[61, 32], [62, 44], [62, 58]], 3, 1, 14, 'crown'); path([[43, 34], [42, 48], [50, 66]], 3, 1, 11, 'crown'); path([[78, 34], [79, 48], [72, 65]], 3, 1, 9, 'crown'); }
  } else if (hooded) cowl('cloth', 23 * broad, 29);
  else if (p.beast) {
    // The bear's own head for a hood.
    ball(53, 25, 30, 22, 26, 0, 'fur', (x, y) => y < rim(x) - 1); ball(29, 9, 7, 7, 7, 14, 'fur'); ball(78, 9, 6, 7, 7, 10, 'fur'); thumb(29, 10, 3, 3, -4); thumb(78, 10, 3, 3, -4);
    ball(63, 18, 9, 7, 9, 20, 'fur'); ball(67, 20, 3.4, 2.4, 3, 29, 'void'); ball(51, 14, 1.8, 1.6, 2, 26, 'void'); ball(71, 12, 1.5, 1.5, 2, 24, 'void');
    for (let i = 0; i < 9; i++) limb(43 + i * 4, rim(43 + i * 4) - 2, 1.4, 43.5 + i * 4, rim(43 + i * 4) + 4, .5, 27, 'linen');
    for (let i = 0; i < 26; i++) { const l = i % 2, x = l ? 82 : 27; limb(x + rnd(5) * (l ? 1 : -1), 30 + i * 2, 4, x + (l ? 6 : -7) + rnd(4), 44 + i * 2.4, 1.2, 17 - (l ? 6 : 0) + rnd(3), 'fur'); }
  } else if (p.king) {
    band('gold', -2, 3.4, 27, 33, 82);
    for (let i = 0; i < 7; i++) { const x = 34 + i * 8, h = i & 1 ? 9 : 15; path([[x, rim(x) - 4], [x, rim(x) - h]], 3.2, 1, 25 - Math.abs(i - 3) * 2, 'gold'); ball(x, rim(x) - h, 1.8, 1.8, 2, 27 - Math.abs(i - 3) * 2, 'gold'); }
  } else if (east && !woman) {
    const war = role === 'command';
    if (war) {
      // A tall steppe helmet: ribbed bowl, spike and horsehair, with guards of laced plates.
      ball(55, 30, 26, 24, 25, 0, 'steel', (x, y) => y < rim(x)); path([[56, 9], [56, 3], [56, -2]], 3.4, 1.2, 20, 'gold');
      for (const [a, b] of [[40, 50], [57, 56], [73, 63]] as const) path([[a, 27], [(a + b) / 2, 16], [b, 8]], 1.3, 1, 26, 'gold', 20);
      for (let i = 0; i < 9; i++) path([[56, 4], [44 - i, 1 + i], [30 - i, 12 + i * 2], [21 - i * .5 + rnd(3), 34 + rnd(12)]], 2, .8, 14 - i * .5, 'cloth');
      for (let j = 0; j < 4; j++) for (const [x, d] of [[33, -1], [82, 1]] as const) for (let i = 0; i < 3; i++) limb(x + d * i * 3 + j * d, 42 + j * 7, 1.7, x + d * i * 3 + j * d, 46 + j * 7, 1.7, 17 - i * 2 - (d > 0 ? 4 : 0), 'steel');
    } else {
      // A felt cap with a knob of gold.
      ball(56, 26, 23, 19, 20, 2, 'cloth', (x, y) => y < rim(x)); path([[56, 14], [56, 7]], 8, 3, 14, 'cloth'); ball(56, 4, 3, 3, 3, 19, 'gold');
      for (const [a, b] of [[42, 51], [70, 61]] as const) path([[a, 26], [b, 9]], 1.1, .9, 23, 'gold', 18);
    }
    for (let i = 0; i < 34; i++) { const x = 30 + i * 1.62; limb(x, rim(x) - 5, 4, x + rnd(3) - 1.5, rim(x) + rnd(3), 1.2, 26 - Math.abs(x - 58) * .3, 'fur'); }
    if (!war) for (let i = 0; i < 10; i++) { limb(32 - rnd(3), 34 + i * 2.6, 3.4, 30 - rnd(4), 42 + i * 2.6, 1.2, 16, 'fur'); limb(82 + rnd(2), 34 + i * 2.4, 3, 84 + rnd(3), 41 + i * 2.4, 1.2, 10, 'fur'); }
  } else if (east && !hooded) {
    // Hair pinned high under a jewelled band, with strings of gold at the temples.
    ball(54, 8, 13, 9, 11, 8, 'hair'); limb(38, 9, 1.3, 71, 5, 1.3, 18, 'gold'); ball(37, 9, 2.4, 2.4, 3, 18, 'gold'); ball(72, 5, 2.4, 2.4, 3, 18, 'gold');
    band('gold', -3, 2.2, 27.5, 34, 80);
    for (let i = 0; i < 6; i++) { ball(35, 36 + i * 4.4, 1.6, 1.9, 2, 22, 'gold'); ball(80, 36 + i * 4.2, 1.5, 1.8, 2, 16, 'gold'); }
  } else if (harad && !woman) {
    for (let j = 0; j < 7; j++) { const up = j * 3.6, f = j & 1 ? -1 : 1; path([[31 + j * 1.4, 30 - up + f * 3], [54, 25 - up - f], [80 - j * 1.6, 29 - up - f * 3]], 5.2, 4.6, 24 - j * 1.4, j % 3 === 2 ? 'gold' : j & 1 ? 'linen' : 'cloth'); }
    path([[33, 32], [25, 48], [24, 70], [31, 88]], 6, 4, 13, 'linen');
    ball(60, 24, 4.5, 5, 4, 29, 'gold'); path([[60, 20], [64, 8], [58, 1]], 2.4, 1, 27, 'linen');
    if (role === 'agent') { ball(61, 65, 19, 14, 24, 2, 'cloth', (_x, y) => y > 53); for (const y of [57, 63, 69]) path([[42, y - 4], [62, y + 3], [79, y - 4]], 2, 2, 24, 'cloth'); }
  } else if (helm) {
    ball(55, 31, 26.5 * broad, 27, 26, 0, 'steel', (x, y) => y < rim(x));
    const crested = n === 3, winged = n === 6 || n === 7 || n === 5, spiked = dark || orc;
    band(orc ? 'steel' : 'gold', -1, 2.7, 27, 31, 84);
    path([[34, 40], [33, 52], [39, 65]], 6, 3.4, 19, 'steel'); path([[80, 40], [81, 51], [77, 62]], 4.4, 2.6, 13, 'steel');
    path([[38, 38], [38, 52], [42, 63]], 1.2, 1, 25, orc ? 'steel' : 'gold');
    if (!orc && (signature(p) & 1 || dwarf)) { limb(62, 30, 2.4, 64, 49, 2, 25, 'steel', 27); limb(62, 31, .9, 64, 48, .8, 28, 'gold', 30); }
    path([[58, 30], [57, 16], [52, 5]], 2.6, 2, 27, orc ? 'steel' : 'gold', 14);
    for (const [a, b] of [[45, 39], [71, 72]] as const) path([[a, 28], [b, 12]], 1.2, .9, 25, 'steel', 19);
    if (crested) for (let i = 0; i < 16; i++) path([[58 - i * .5, 5 + i * .3], [38 - i * .6, -1 + i * .8], [18 - i * .4 + rnd(3), 12 + i], [9 + rnd(8), 40 + rnd(16)]], 3, 1, 22 - i * .6, 'linen');
    if (winged) for (let i = 0; i < 7; i++) {
      // Sea-bird wings: long feathers fanned from the temple.
      const a = -2.75 + i * .2, len = 25 + Math.sin(i / 6 * Math.PI) * 5 + i, b = -.42 - i * .2;
      path([[37, 33], [37 + Math.cos(a) * len * .55, 32 + Math.sin(a) * len * .5], [34 + Math.cos(a) * len, 32 + Math.sin(a) * len * 1.12]], 3, 1.5, 22 - i * .9, 'linen');
      if (i < 5) path([[79, 31], [79 + Math.cos(b) * len * .5, 31 + Math.sin(b) * len * .5], [82 + Math.cos(b) * len * .72, 31 + Math.sin(b) * len * 1.1]], 2.6, 1.3, 15 - i * .9, 'linen');
    }
    if (spiked) { path([[32, 28], [18, 20], [13, 3]], 5, .8, 20, 'steel'); path([[82, 27], [95, 19], [100, 3]], 4.4, .8, 14, 'steel'); path([[55, 6], [55, -4]], 3, 1, 20, 'steel'); }
    else if (!crested && !winged) path([[53, 7], [53, -3]], 3.4, .8, 18, dwarf ? 'gold' : 'steel');
    if (n === 1 || n === 23) for (let i = 0; i < 26; i++) { const x = 30 + i * 2.1; limb(x, rim(x) - 4, 3.4, x + rnd(3) - 1.5, rim(x) + 3 + rnd(3), 1, 27 - Math.abs(x - 58) * .3, 'fur'); }
  } else if (soft || role === 'emissary' || mage) {
    if (!orc) { band('gold', -2.5, 1.5, 27.5, 34, 80); if (woman && !elf) { path([[41, 27], [50, 21], [61, 23], [71, 21], [78, 27]], 1.2, 1.2, 26, 'gold'); } }
    else band('steel', -2, 3, 27);
  } else if (rnd() < .5) band('leather', -2.5, 1.8, 26, 34, 80);

  // ---- In hand. -------------------------------------------------------------------------------------
  const grip = (y: number, glove: string) => { ball(92, y + 7, 6, 4, 6, 28, glove); for (let i = 0; i < 4; i++) limb(94, y + i * 5, 2.8, 103, y + i * 5, 2.8, 30, glove); };
  const orb = mage && !wraith ? { x: 97, y: 71 } : null;
  if (orb) {
    // An open palm, the light hanging above it.
    ball(96, 97, 10, 8, 8, 18, 'skin'); for (let i = 0; i < 4; i++) path([[88 + i * 5, 95], [84 + i * 7, 88 - (i % 3)], [87 + i * 6.4, 81 + Math.abs(i - 1)]], 2.5, 1.5, 24, 'skin'); path([[88, 100], [81, 94], [81, 87]], 2.8, 1.6, 26, 'skin');
    limb(97, 104, 8, 100, 116, 9, 16, 'cloth'); limb(88, 105, 1.6, 107, 103, 1.6, 26, 'gold');
  } else if (dwarf || n === 1 || n === 23) {
    limb(98, 8, 2.4, 98, 112, 2.6, 25, 'leather'); for (let i = 0; i < 13; i++) { limb(98, 27, 3, 85 - Math.abs(i - 6) * -.7, 15 + i * 2, 1, 27, 'blade', 24); if (dwarf) limb(98, 27, 3, 110 - Math.abs(i - 6) * .7, 15 + i * 2, 1, 27, 'blade', 24); }
    limb(94, 21, 1.6, 94, 34, 1.6, 31, 'gold'); grip(88, 'leather');
  } else if (elf && role !== 'emissary') {
    path([[92, 6], [104, 24], [106, 52], [100, 72], [104, 92], [95, 114]], 1.8, 2, 24, 'leather'); path([[92, 6], [90, 60], [95, 114]], .7, .7, 20, 'linen'); ball(92, 6, 2.6, 2.6, 3, 24, 'gold'); limb(100, 66, 2.8, 102, 79, 2.8, 26, 'gold');
  } else if (role === 'emissary' && !wraith) {
    limb(98, 22, 2, 98, 114, 2.3, 25, 'gold'); ball(98, 17, 6, 6, 6, 25, dark ? 'steel' : 'gold'); path([[90, 25], [98, 28], [106, 25]], 1.8, 1.8, 27, 'gold'); path([[98, 11], [98, 3]], 2.4, .8, 26, 'gold'); grip(86, 'skin');
  } else if (south || n === 21 || orc) {
    path([[99, 86], [97, 60], [99, 36], [107, 14]], orc ? 5 : 3.6, orc ? 5 : 1, 26, orc ? 'steel' : 'blade'); if (orc) for (const y of [24, 36, 48]) limb(104, y, 3, 110, y - 5, 1, 25, 'steel');
    limb(88, 87, 2.4, 110, 87, 2.4, 29, orc ? 'leather' : 'gold'); limb(98, 91, 2.6, 98, 110, 2.6, 27, 'leather'); grip(94, orc ? 'leather' : 'skin');
  } else {
    const short = role === 'agent' ? 40 : 6;
    limb(98, short, 1, 98, short + 8, 3.4, 26, wraith ? 'steel' : 'blade'); limb(98, short + 8, 3.6, 98, 84, 4, 26, wraith ? 'steel' : 'blade'); limb(84, 87, 2.4, 111, 87, 2.4, 29, 'gold'); ball(98, 87, 4, 4, 4, 30, 'gold');
    limb(98, 91, 2.6, 98, 110, 2.6, 27, 'leather'); grip(94, plate ? 'steel' : 'leather');
  }

  // ---- Fire. ------------------------------------------------------------------------------------------
  const art = clay.fire({ crease: 3.2, ink: '#120b18', relief: .82, tweak: (x, y, m) =>
    (m === 'hair' ? (y < 44 ? Math.sin(Math.atan2(y - 12, x - 61) * 30) : Math.sin(x * 1.8 + y * .22)) * .09 + (Math.abs(Math.hypot(x - 61, (y - 12) * 1.1) - 23) < 4 ? .16 : 0) : m === 'beard' ? (Math.sin(x * 2.3 + y * .5) + Math.sin(y * 2.9 - x)) * .05
      : m === 'fur' ? Math.sin(x * 2.1 + y * .9) * .07 : 0)
    - Math.max(0, x - 66) * (m === 'steel' || m === 'blade' ? 0 : .006) - (m === 'skin' && y > 70 && x < 80 ? Math.max(0, .5 - Math.abs(y - 76) * .024) : 0) - (hooded && m !== 'cloth' && x < 80 && y < 40 ? (40 - y) * .02 : 0) + (woman && m === 'skin' && y < 70 ? .05 : 0) });
  const dot = (x: number, y: number, c: string, a = 1) => { const q = y * W + x; if (x >= 0 && y >= 0 && x < W && y < W) art[q] = mix(art[q] ?? [0, 0, 0], rgb(c), a); };
  const s = p.skin, brow = p.old ? '#a8a7a8' : shade(p.hair, -.6), h = signature(p);
  const eye = east ? ['#3a2218', '#7a4a2a'] : harad ? ['#40261a', '#8a5a34'] : orc ? ['#e8501c', '#ffd040'] : dark && mage ? ['#8a3cc0', '#e0a0ff'] : [['#5f86a4', '#a7cde0'], ['#5a7a48', '#a8cc80'], ['#6e4526', '#c08a4c'], ['#4a8a94', '#a4e4e0'], ['#6b7488', '#c4cedc']][h % 5]!;
  const ink: Record<string, string> = { k: '#180d16', b: blend(brow, '#180d16', .3), B: brow, w: orc ? '#e0c060' : '#d9d6cf', W: orc ? '#ffe890' : '#fffaf0', i: eye[0]!, I: eye[1]!, p: '#0c0a14', s: blend(s, '#4a1626', .5), l: blend(s, '#ffe0b0', .2),
    r: woman ? '#a02840' : blend(s, '#7c1f30', .55), R: woman ? '#e0607a' : blend(s, '#c04850', .5), t: '#efe3cc', m: '#2a0d16', h: '#ffb0b8' };
  const row = (x: number, y: number, line: string) => { for (let i = 0; i < line.length; i++) { const c = ink[line[i]!]; if (c) dot(x + i, y, c); } };
  if (wraith) {
    // No face: two coals, and what light they throw.
    for (const [x, y] of [[51, 45], [70, 45]] as const) { for (let j = -6; j <= 6; j++) for (let i = -8; i <= 8; i++) { const v = 1 - Math.hypot(i / 8, j / 6); if (v * 14 > bayer(x + i, y + j)) dot(x + i, y + j, '#c02408', .5 * v + .15); } for (let i = -4; i <= 4; i++) { const slant = Math.round((x < 60 ? i : -i) * .4); dot(x + i, y + slant, Math.abs(i) < 3 ? '#fff0a0' : '#ff7a24'); dot(x + i, y + slant + 1, '#ff5a18'); } }
  } else {
    const l = eyeL, r = eyeR;
    if (east) {
      // Long, narrow eyes under a smooth lid, the inner corner folded over; straight, light brows.
      if (woman) { row(45 + l, 38, '..BBBBBB'); row(43 + l, 39, '.BBB'); row(65 + r, 38, 'BBBBBB'); row(70 + r, 39, 'BBB'); }
      else { row(43 + l, 38, '..bBBBBBB'); row(42 + l, 39, 'bBBBBBBBB'); row(65 + r, 38, 'BBBBBb'); row(65 + r, 39, 'BBBBBBBb'); }
      row(45 + l, 42, '.llllll'); row(65 + r, 42, 'llllll');
      row(44 + l, 43, woman ? '.kkkkkkkk' : '..kkkkkk'); row(43 + l, 44, 'kkkkkkkkkkk'); row(44 + l, 45, 'kkWpiipWkk'); row(45 + l, 46, 'swIiiIws'); row(46 + l, 47, 'ssssss');
      row(65 + r, 43, woman ? 'kkkkkkk' : '.kkkkkk'); row(63 + r, 44, 'kkkkkkkkkk'); row(64 + r, 45, 'kWpiipWk'); row(65 + r, 46, 'swIiIws'); row(66 + r, 47, 'sssss');
      if (woman) { row(42 + l, 43, 'k'); row(74 + r, 43, 'k'); }
      if (p.old) { row(44 + l, 49, 'sss.s'); row(68 + r, 49, 'sss'); }
    } else if (soft) {
      row(44 + l, 38, woman ? '...BBBBBB' : '..BBBBBBB'); row(43 + l, 39, '.bBB....BB'); row(65 + r, 38, 'BBBBBB'); row(64 + r, 39, 'BB...BBb');
      row(45 + l, 42, '..kkkkkk'); row(44 + l, 43, '.kkkkkkkkk'); row(43 + l, 44, 'kkWpiiIpWk'); row(44 + l, 45, 'kWWippiWwk'); row(45 + l, 46, 'wWIiiiWws'); row(46 + l, 47, 'swIIiws'); row(47 + l, 48, 'lssss');
      row(65 + r, 42, '.kkkkkk'); row(64 + r, 43, 'kkkkkkkkk'); row(64 + r, 44, 'kWpiIpWkk'); row(65 + r, 45, 'WippiWk'); row(65 + r, 46, 'wIiiiWs'); row(66 + r, 47, 'wIIws'); row(67 + r, 48, 'sss');
      if (woman) { row(42 + l, 43, 'k'); row(74 + r, 43, 'k'); }
    } else {
      const thick = dwarf || p.beast || p.old || h % 3 === 0;
      if (thick) { row(43 + l, 37, '..BBBBBBB'); row(66 + r, 37, 'BBBBBB'); }
      row(43 + l, 38, '...bBBBBBBb'); row(42 + l, 39, '.bBBBBBBBBBb'); row(42 + l, 40, 'bBBb....bBBb'); row(65 + r, 38, '.bBBBBBb'); row(64 + r, 39, 'bBBBBBBBb'); row(64 + r, 40, 'bBBb..bBBb');
      row(45 + l, 43, '..kkkkkkk'); row(44 + l, 44, '.kkpiiIpkk'); row(44 + l, 45, 'kswWippiwwk'); row(44 + l, 46, '.swwIiiiwws'); row(45 + l, 47, '.sswiiwss'); row(46 + l, 48, '.lssssl');
      row(65 + r, 43, '.kkkkkkk'); row(65 + r, 44, 'kkIiipkkk'); row(65 + r, 45, 'kwippiwk'); row(65 + r, 46, 'swIiiiws'); row(66 + r, 47, 'sswiiss'); row(67 + r, 48, 'ssss');
      if (p.old) { row(44 + l, 50, 's.sss'); row(68 + r, 50, 'sss'); row(41 + l, 46, 's'); row(40 + l, 48, 's'); }
    }
    row(60, 56, soft ? 's' : 'kk'); row(66, 56, soft ? 's' : 'kk');
    if (!soft && h % 5 === 1) for (const [x, y] of (h % 2 ? [[41, 47], [42, 49], [42, 50], [43, 51], [43, 53]] : [[70, 35], [71, 36], [72, 50], [72, 51], [73, 53]]) as [number, number][]) dot(x, y, '#ffe2c0', .55);
    if (woman) for (const [x, y] of [[44, 54], [46, 55], [45, 53], [73, 54]] as const) dot(x, y, '#e0606a', .28);
    // War paint for the hill folk and the Dog Lord's men.
    if ((n === 23 || n === 24 || n === 13) && !woman && !orc && h % 2) for (let i = 0; i < 12; i++) { dot(42 + i, 51 + (i >> 2), '#2c5a8a', .75); dot(42 + i, 53 + (i >> 2), '#2c5a8a', .75); if (i < 7) dot(69 + i, 53 - (i >> 2), '#2c5a8a', .75); }
    const gap = [0, 1.2, 2.6, 4][mouth] ?? 0;
    {
      if (!woman) row(57, 62, '.srrrrrrrrs');
      if (gap) { for (let j = 0; j < gap; j++) row(58, 63 + j, j ? 'rmmmmmmmr' : 'mttttttmm'); row(58, 63 + Math.ceil(gap), '.RRRRRRr'); }
      else if (woman) { row(58, 62, '.rr.rrr'); row(57, 63, 'rrrrrrrrr'); row(57, 64, 'mmmmmmmmm'); row(58, 65, 'rRhhRRr'); row(59, 66, 'rRRRr'); }
      else { row(orc ? 53 : 56, 63, orc ? 'kkkkmmmmmmmmkkkk' : elf ? '.kkmmmmmkk' : 'kkkmmmmmmkkk'); row(58, 64, 'rRRRRRRr'); row(60, 65, 'RRRR'); }
      if (orc) for (const x of [55, 67]) { row(x, 59, '.t'); row(x, 60, '.tw'); row(x, 61, 'ttw'); row(x, 62, 'ttw'); row(x, 63, 'tww'); }
    }
  }
  // Stones: brow and breast.
  const jewel = (cx: number, cy: number, r: number, c: string) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + 1) dot(cx + x, cy + y, shade(c, x + y < -r * .6 ? .75 : x + y < 1 ? .2 : x + y < r ? -.25 : -.6)); dot(cx - (r >> 1), cy - (r >> 1), '#ffffff'); };
  const stone = orb ? '#8a5cf0' : dark || orc || wraith ? '#d02818' : ['#38a8d8', '#30b070', '#d04848', '#e0a030'][h % 4]!;
  jewel(58, 104, 4, stone);
  if (!hooded && !wraith && (soft || mage || role === 'emissary') && !(south && !woman) && !orc) jewel(60, 29, 2, stone);
  if (p.king || helm && !orc && n !== 1 && n !== 23) jewel(60, 29, 2, stone);
  if (harad && !woman && !hooded) jewel(60, 24, 2, stone);
  if (wraith) jewel(60, 27, 2, '#ff4a18');
  if (woman) for (const y of [58, 61]) { dot(36, y, '#ffe890'); dot(36, y + 1, '#c07a20'); }
  if (role === 'emissary' && !wraith && !elf) jewel(98, 17, 3, stone);

  return develop(art, p.setting, h, orb && { ...orb, color: dark ? '#c060ff' : '#78dcff' });
}
const signature = (p: Person) => hash(p.name);

/** Set the lit clay before its country, with a coloured rim on the turned side. */
export function develop(art: (RGB | null)[], setting: Backdrop, seed: number, orb: { x: number; y: number; color: string } | null = null): HTMLCanvasElement {
  const scene = backdrop(setting, seed), rim = rgb(sets[setting].rim), night: RGB = [10, 14, 26], spell = orb && rgb(orb.color);
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = W;
  const ctx = canvas.getContext('2d')!, image = ctx.createImageData(W, W);
  const solid = (x: number, y: number) => x < 0 || x >= W || y >= W || y >= 0 && !!art[y * W + x];
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    let c = art[p] ?? null;
    const cut = !c;
    if (!c) {
      c = scene[p]!;
      if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y + 1) || solid(x, y - 1)) c = night;
      else if (Math.hypot(x - 56, y - 50) > 58 && bayer(x, y) < 8) c = mix(c, night, .4);
    } else if (!solid(x + 1, y) || !solid(x + 1, y - 1)) c = mix(c, rim, .75);
    else if (!solid(x + 2, y - 1) && bayer(x, y) > 6) c = mix(c, rim, .4);
    if (orb && spell) {
      const d = Math.hypot(x - orb.x, y - orb.y), a = Math.atan2(y - orb.y, x - orb.x);
      const glow = (1 - d / 46) * (cut ? 13 : 9);
      if (d > 8 && glow > bayer(x, y)) c = [Math.min(255, c[0] * .85 + spell[0] * .3), Math.min(255, c[1] * .85 + spell[1] * .3), Math.min(255, c[2] * .85 + spell[2] * .34)];
      if (d < 9) c = d < 3.5 ? [255, 255, 255] : d < 5.5 ? mix(spell, [255, 255, 255], .65) : d < 7.5 ? spell : mix(spell, night, .4);
      else if (Math.abs(d - 13 - Math.sin(a * 3) * 2) < .7 && Math.sin(a * 5) > -.2) c = mix(spell, [255, 255, 255], .4);
      else if (d < 27 && d > 15 && (x * 7 + y * 13) % 47 === 0) c = [255, 255, 255];
    }
    image.data.set([c[0], c[1], c[2], 255], p * 4);
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
