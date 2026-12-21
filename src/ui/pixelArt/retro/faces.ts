import { backdrop, sets } from './portraitLight';
import { createClay } from './sculpt';
import { mix, rgb, bayer, type RGB } from './stage';

/** Aragorn, painted from scratch: a weathered ranger half turned to the light. */
export function strider(mouth = 0): HTMLCanvasElement {
  const W = 112;
  const clay = createClay(W, W, {
    skin: '#3d1d27 #6b3431 #9c5540 #c67d56 #e3a677 #f8cf9f #ffeac6',
    beard: '#1d1218 #38211f #563428 #7b4e37 #a06d4b',
    hair: '#0b0911 #17111a #261a1f #3b2723 #57392b #7b553a',
    cloak: '#0c1a1c #14302a #1f4a38 #316749 #4d8659 #7aa76c',
    leather: '#1f1014 #3f211c #683a25 #935a34 #c08549',
    steel: '#1d2438 #3d4a68 #6d7f9c #a6b8c8 #e0ecee #ffffff',
    gold: '#4a2417 #8d4d1c #cf8a2a #f7cb57 #fff4b0',
    linen: '#3a3440 #6d6266 #a39584 #d6c7a6',
  });
  const { ball, limb, thumb, stain } = clay;
  // Shoulders under a travelling cloak, the hood thrown back.
  ball(22, 109, 31, 29, 20, -20, 'cloak'); ball(89, 110, 30, 27, 18, -21, 'cloak'); ball(56, 112, 34, 28, 20, -19, 'leather');
  for (let i = 0; i < 6; i++) limb(16 + i * 6, 86 + Math.abs(i - 2), 2.6, 2 + i * 7, 116, 4.5, -5 + i * .6, 'cloak');
  for (let i = 0; i < 5; i++) limb(77 + i * 6, 87 + i, 2.6, 82 + i * 7, 116, 4.5, -6, 'cloak');
  limb(54, 64, 13, 55, 90, 15, -9, 'skin'); limb(44, 87, 5, 57, 100, 4, 0, 'linen'); limb(69, 86, 5, 57, 100, 4, 0, 'linen');
  limb(26, 75, 8, 43, 95, 8, 1, 'cloak'); limb(86, 75, 8, 70, 95, 8, 0, 'cloak'); limb(43, 95, 8, 58, 103, 6, 2, 'cloak'); limb(70, 95, 8, 58, 103, 6, 2, 'cloak');
  // Skull, jaw and the planes of the face.
  ball(55, 40, 22, 27, 22, 0, 'skin'); ball(58, 57, 17.5, 19, 19, 1.5, 'skin'); ball(61, 68, 8, 8, 8, 12, 'skin');
  thumb(59, 27, 14, 7, 1.2); thumb(50, 38, 8, 2.6, 2.1); thumb(69, 38, 6, 2.6, 2.1);
  thumb(50, 44.5, 5.5, 3.4, -4.2); thumb(69.5, 44.5, 4.4, 3.4, -4.4);
  thumb(45, 53, 6.5, 4, 2.3); thumb(72, 53, 3.8, 4, 2.2); thumb(48, 62, 6, 5, -2.2); thumb(71, 61, 3.5, 5, -1.8);
  limb(61, 39, 2.4, 64.5, 53, 3.4, 20, 'skin', 23.5); ball(64.8, 54, 4, 3.4, 4, 22.5, 'skin'); ball(60.2, 55, 2.4, 2.2, 2, 21, 'skin'); ball(68.6, 55, 2, 2, 2, 20.5, 'skin');
  thumb(62, 67, 7, 1.6, -1.4); thumb(63, 60, 2, 2, -.8);
  const gap = [0, 1.2, 2.6, 4][mouth] ?? 0;
  // Beard follows the jaw, a moustache above the lip.
  stain('beard', (x, y, m) => m === 'skin' && ((x - 60) / 20) ** 2 + ((y - 55) / 23.5) ** 2 < 1 && (
    y > 59 + Math.max(0, 1 - Math.abs(x - 62) / 26) * 8 + Math.sin(x * 1.9) * 1.2 || (x < 44 && y > 50 + (x - 36) * .8) || x > 74 && y > 54
    || y > 57.2 + Math.abs(x - 64) * .28 && y < 60.4 + Math.abs(x - 64) * .3 && x > 53 && x < 74));
  // Long dark hair, parted off centre and tucked back, laid in overlapping locks.
  let seed = 11; const rnd = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
  ball(54, 29, 24, 20, 14, -2, 'hair');
  const lock = (pts: [number, number][], r: number, z: number) => { for (let i = 1; i < pts.length; i++) limb(pts[i - 1]![0], pts[i - 1]![1], r * (1 - (i - 1) / pts.length * .5), pts[i]![0], pts[i]![1], r * (1 - i / pts.length * .5), z, 'hair'); };
  for (let i = 0; i < 24; i++) {
    const t = i / 23, w = rnd() * 3;
    lock([[61, 14 - t * 3], [49 - t * 5, 18 - t * 8], [38 - t * 8, 32 - t * 9 + w], [34 - t * 8 + w, 52], [36 - t * 13 + rnd() * 5, 68], [29 - t * 12 + rnd() * 14, 80 + rnd() * 10]], 2.4 + rnd(), 17 - t * 7 + rnd() * 3);
  }
  for (let i = 0; i < 17; i++) {
    const t = i / 16, w = rnd() * 3;
    lock([[61, 14 - t * 3], [70 + t * 2, 19 - t * 7], [77 + t * 4, 32 - t * 7], [79 + t * 4 - w, 52], [77 + t * 9 - w, 67], [75 + t * 13 - rnd() * 8, 77 + rnd() * 10]], 2.2 + rnd(), 13 - t * 5 + rnd() * 3);
  }
  for (const [dx, z] of [[0, 24], [3.5, 23]] as const) lock([[60, 14], [52 - dx, 20], [46 - dx, 28], [42 - dx, 38], [41 - dx, 50 + dx]], 2.2, z);
  lock([[61, 14], [68, 19], [74, 27], [76, 38], [75, 47]], 2.1, 20); lock([[60, 14], [57, 20], [54, 27], [55, 33]], 1.3, 25);
  // Reforged sword held upright, and the Elessar on its chain.
  limb(98, 6, 1, 98, 14, 3.4, 26, 'steel'); limb(98, 14, 3.6, 98, 84, 4, 26, 'steel'); limb(84, 87, 2.4, 111, 87, 2.4, 29, 'gold'); ball(98, 87, 4, 4, 4, 30, 'gold');
  limb(98, 91, 2.6, 98, 110, 2.6, 27, 'leather');
  ball(91, 101, 6, 4, 6, 28, 'leather'); for (let i = 0; i < 4; i++) limb(94, 94 + i * 5, 2.8, 102, 94 + i * 5, 2.8, 30, 'leather');
  ball(58, 101, 7.5, 7.5, 3, 14, 'gold');
  const art = clay.fire({ crease: 3.2, ink: '#120b18', relief: .82, tweak: (x, y, m) =>
    (m === 'hair' ? (y < 44 ? Math.sin(Math.atan2(y - 12, x - 61) * 30) : Math.sin(x * 1.8 + y * .22)) * .09 + (Math.abs(Math.hypot(x - 61, (y - 12) * 1.1) - 23) < 4 ? .16 : 0) : m === 'beard' ? (Math.sin(x * 2.3 + y * 1.1) + Math.sin(y * 2.9 - x)) * .05 : 0)
    - Math.max(0, x - 66) * (m === 'steel' ? 0 : .006) - (m === 'skin' && y > 70 ? Math.max(0, .5 - Math.abs(y - 76) * .024) : 0) });
  const dot = (x: number, y: number, c: string, a = 1) => { const p = y * W + x; art[p] = mix(art[p] ?? [0, 0, 0], rgb(c), a); };
  const row = (x: number, y: number, s: string) => { for (let i = 0; i < s.length; i++) { const c = ({ k: '#180d16', b: '#3a1f22', w: '#d9d6cf', W: '#fffaf0', i: '#5f86a4', I: '#a7cde0', p: '#0c0a14', s: '#7a3c35', l: '#c98560', r: '#8d3f3c', R: '#c4695a', t: '#efe3cc', m: '#2a0d16' } as Record<string, string>)[s[i]!]; if (c) dot(x + i, y, c); } };
  // Heavy brows, level grey eyes.
  row(43, 38, '...bkkkkkkkb'); row(42, 39, '.bkkkkkkkkkkb'); row(42, 40, 'bkkb....bkkkb');
  row(65, 38, '.bkkkkkkb'); row(64, 39, 'bkkkkkkkkb'); row(64, 40, 'bkkb..bkkb');
  row(45, 43, '..kkkkkkk'); row(44, 44, '.kkpiiIpkk'); row(44, 45, 'kswWippiwwk'); row(44, 46, '.swwIiiiwws'); row(45, 47, '.sswiiwss'); row(46, 48, '.lssssl');
  row(65, 43, '.kkkkkkk'); row(65, 44, 'kkIiipkkk'); row(65, 45, 'kwippiwk'); row(65, 46, 'swIiiiws'); row(66, 47, 'sswiiss'); row(67, 48, 'ssss');
  row(46, 51, 's..s'); row(47, 52, '.ss'); row(60, 56, 'kk..'); row(66, 56, 'kk');
  // An old scar over the cheek.
  for (const [x, y] of [[41, 47], [42, 49], [42, 50], [43, 51], [43, 53]] as const) dot(x, y, '#ffe2c0', .55);
  row(57, 62, '.srrrrrrrrs');
  if (gap) { for (let j = 0; j < gap; j++) row(58, 63 + j, j ? 'rmmmmmmmr' : 'mttttttmm'); row(58, 63 + Math.ceil(gap), '.RRRRRRr'); }
  else { row(56, 63, 'kkkmmmmmmkkk'); row(58, 64, 'rRRRRRRr'); row(60, 65, 'RRRR', ); }
  // Green stone of the Elessar.
  for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) if (x * x + y * y < 27) dot(58 + x, 101 + y, x + y < -4 ? '#d6ffd2' : x + y < 0 ? '#5fe08c' : x + y < 4 ? '#1f9a5c' : '#0e5540');
  dot(55, 98, '#ffffff'); dot(56, 98, '#ffffff'); dot(55, 99, '#ffffff');
  for (let y = 12; y < 84; y++) { dot(98, y, '#4d5c7c', .8); dot(95, y, '#ffffff', .7); }
  // Set against the evening wood with a cool rim on the turned side.
  const scene = backdrop('forest', 4), rim: RGB = rgb(sets.forest.rim), night: RGB = [10, 18, 26];
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = W;
  const ctx = canvas.getContext('2d')!, image = ctx.createImageData(W, W);
  const solid = (x: number, y: number) => x < 0 || x >= W || y >= W || y >= 0 && !!art[y * W + x];
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    let c = art[p] ?? null;
    if (!c) {
      c = scene[p]!;
      if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y + 1) || solid(x, y - 1)) c = night;
      else if (Math.hypot(x - 56, y - 50) > 58 && bayer(x, y) < 8) c = mix(c, night, .4);
    } else if (!solid(x + 1, y) || !solid(x + 1, y - 1)) c = mix(c, rim, .75);
    else if (!solid(x + 2, y - 1) && bayer(x, y) > 6) c = mix(c, rim, .4);
    image.data.set([c[0], c[1], c[2], 255], p * 4);
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
