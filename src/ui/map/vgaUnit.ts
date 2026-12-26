import type { Look, Motion } from './figures';
import { shade } from './sprites';

/** Layered VGA cutouts, drawn on a common pixel grid before scaling to the scene. */
export function drawUnit(
  color: string,
  look: string,
  L: Look,
  motion: Motion,
  k: number,
  crest: { color: string; art: readonly string[] } | null,
  banner: boolean,
  W: number,
  H: number,
) {
  const c = document.createElement('canvas');
  c.width = motion.kind === 'drill' ? 146 : 88;
  c.height = 124;
  const ctx = c.getContext('2d')!;
  const pal =
    '140e18 37202a 63352a 96532c d48a43 ffc96d fff1ac 553218 925010 c47a11 ecac19 ffda40 fff591 122129 213938 38614b 699055 a5bb66 893f32 cf7350 f2aa6c ffd39a fff3d4'.split(
      ' ',
    );

  const ramp = (start: number, colors: string) =>
    colors.split(' ').forEach((v, i) => (pal[start + i] = v.slice(1)));
  const shades = (base: string, ...levels: number[]) => levels.map((t) => shade(base, t)).join(' ');
  ramp(7, L.cloth ?? shades(color, -0.74, -0.54, -0.32, -0.13, 0.14, 0.53));
  if (L.skin) ramp(18, L.skin);
  ramp(23, L.hair ?? '#26131b #543025 #87543a #ba8952');
  ramp(
    27,
    look === 'orc' ? '#18111d #312933 #554948 #857163 #c5b398' : '#152035 #374662 #71859d #b8cfda #f4fbff',
  );
  if (look !== 'elf') ramp(13, shades(color, -0.85, -0.72, -0.56, -0.39, -0.06));
  ramp(32, shades(crest?.color ?? color, -0.6, -0.22, 0.22));
  const walk = motion.kind === 'walk',
    speak = motion.kind === 'speak';
  const phase = (motion.beat * Math.PI) / (walk ? 4 : 8);
  const stride = walk ? Math.sin(phase) : 0;
  const bob = walk
    ? -Math.round(Math.abs(stride) * 3)
    : motion.kind === 'still'
      ? 0
      : Math.round(Math.sin(phase) * (L.heave ?? 1));
  const aim = motion.kind === 'drill' && !banner ? (1 - Math.cos(phase)) / 2 : 0;
  const gripping = banner || L.arm !== 'none';
  const pixels = new Uint8Array(c.width * c.height);
  const gear = new Uint8Array(pixels.length);
  let torso = true;
  let leg = 0,
    cloak = false,
    head = false,
    weapon = false;
  function dot(k: number, x: number, y: number) {
    if (L.mounted && torso && y > 64) return;
    if (head && k >= 3 && k <= 6) k += 20;
    if (leg) {
      const swing = Math.max(0, (y - 67) / 41);
      x += Math.round(leg * (stride * 12 - 9) * swing);
      y -= Math.round(Math.max(0, leg * Math.cos(phase)) * 6 * swing);
    } else if (!weapon) {
      if (cloak) x -= Math.round(Math.max(0, y - 40) * (0.09 * Math.abs(stride) + bob * 0.025));
      if (head) x += L.hunch ?? 0;
      y += bob;
    }

    const px = Math.round(x) + 4,
      py = Math.round(y) + 8;
    if (px >= 0 && px < c.width && py >= 0 && py < c.height)
      (weapon ? gear : pixels)[py * c.width + px] = k + 1;
  }
  function line(k: number, ...p: number[]) {
    for (let j = 2; j < p.length; j += 2) {
      const a = p[j - 2]!,
        b = p[j - 1]!,
        dx = p[j]! - a,
        dy = p[j + 1]! - b,
        n = Math.max(1, Math.abs(dx), Math.abs(dy));
      for (let i = 0; i <= n; i++) dot(k, a + (dx * i) / n, b + (dy * i) / n);
    }
  }
  function fill(k: number, ...p: number[]) {
    let top = 112,
      bottom = 0;
    for (let i = 1; i < p.length; i += 2) {
      top = Math.min(top, p[i]!);
      bottom = Math.max(bottom, p[i]!);
    }
    const xs: number[] = [];
    for (let y = Math.ceil(top); y < bottom; y++) {
      xs.length = 0;
      for (let i = 0; i < p.length; i += 2) {
        const j = (i + 2) % p.length,
          a = p[i + 1]!,
          b = p[j + 1]!;
        if (a <= y !== b <= y) xs.push(p[i]! + ((p[j]! - p[i]!) * (y - a)) / (b - a));
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i < xs.length; i += 2)
        for (let x = Math.ceil(xs[i]!); x <= xs[i + 1]!; x++) dot(k, x, y);
    }
    line(k, ...p, p[0]!, p[1]!);
  }
  cloak = true;
  // Windblown mantle, layered folds.
  fill(0, 29, 25, 43, 29, 42, 66, 34, 85, 21, 92, 16, 88, 3, 91, 11, 69, 18, 37);
  fill(14, 26, 28, 40, 32, 31, 78, 20, 89, 17, 85, 5, 89, 13, 70, 19, 38);
  fill(15, 26, 29, 18, 68, 6, 87, 16, 53, 19, 38);
  fill(16, 25, 30, 19, 45, 13, 68, 19, 37);
  fill(13, 25, 47, 19, 82, 12, 85, 18, 74);
  line(16, 6, 87, 15, 84, 20, 86, 26, 81);
  cloak = false;
  if (L.arm === 'bow' && !banner) {
    // Quiver and fletching.
    for (let i = 0; i < 3; i++) {
      const x = 7 + i * 4,
        y = 16 - (i % 2) * 4;
      line(1, x, y, x + 13, 42);
      line(5, x + 1, y, x + 14, 42);
      fill(13, x - 2, y, x + 1, y, x + 5, y + 9, x + 1, y + 7);
      line(6, x - 1, y, x + 2, y + 7);
      line(16, x + 1, y + 1, x + 4, y + 7);
    }
    fill(0, 10, 29, 23, 24, 33, 48, 20, 53);
    fill(2, 12, 30, 22, 26, 28, 43, 21, 49);
    line(4, 13, 30, 20, 45);
    line(5, 11, 30, 23, 25);
  }
  // Weight on the rear leg, forward boot turned out.
  for (const [x, d] of [
    [39, 6],
    [24, -4],
  ] as const) {
    leg = walk ? (x === 39 ? 1 : -1) : 0;
    fill(
      0,
      x - 3,
      65,
      x + 9,
      65,
      x + 8 + d,
      84,
      x + 7 + d,
      100,
      x + 15 + d,
      105,
      x + 15 + d,
      108,
      x - 3 + d,
      108,
      x - 2 + d,
      98,
      x - 4 + d,
      83,
    );
    fill(
      2,
      x - 2,
      70,
      x + 7,
      70,
      x + 6 + d,
      85,
      x + 4 + d,
      99,
      x + 13 + d,
      105,
      x + 12 + d,
      106,
      x - 1 + d,
      106,
      x + 1 + d,
      94,
      x - 3 + d,
      83,
    );
    fill(3, x - 2 + d, 82, x + 4 + d, 84, x + d, 98);
    line(4, x - 2 + d, 84, x + d, 94);
    line(3, x + d, 103, x + 4 + d, 101, x + 12 + d, 105);
    for (let i = 0; i < 3; i++) line(1, x + d, 89 + i * 5, x + 6 + d, 87 + i * 5);
    fill(1, x - 5 + d, 76, x + 9 + d, 76, x + 8 + d, 83, x - 4 + d, 85);
    line(4, x - 4 + d, 78, x + 6 + d, 78);
    line(3, x - 3 + d, 79, x + 1 + d, 79, x - 2 + d, 83);
  }
  leg = 0;
  if (!gripping) {
    fill(0, 39, 30, 46, 31, 51, 48, 48, 62, 42, 61);
    fill(9, 43, 33, 45, 33, 49, 46, 44, 47);
    fill(2, 44, 48, 49, 47, 47, 56, 44, 56);
    fill(20, 44, 57, 47, 57, 47, 61, 44, 60);
  } else {
    // Far sleeve, bracer.
    fill(0, 39, 29, 46, 30, 53, 44, 65, 46, 65, 54, 49, 54, 40, 47);
    fill(9, 43, 31, 46, 32, 52, 45, 47, 49, 43, 44);
    fill(2, 51, 46, 62, 47, 61, 52, 49, 52);
    line(4, 52, 46, 60, 47);
    line(5, 59, 47, 58, 51);
  }
  if (L.robe) {
    fill(0, 22, 55, 43, 56, 53, 98, 39, 103, 10, 99);
    fill(8, 24, 57, 42, 58, 51, 97, 39, 101, 12, 98);
    fill(10, 28, 63, 34, 65, 21, 97, 15, 97);
    fill(9, 37, 66, 46, 99, 36, 98);
    line(12, 14, 97, 37, 100, 49, 97);
  }
  // Tunic and belt.
  fill(0, 25, 27, 40, 26, 46, 34, 46, 43, 43, 54, 50, 73, 43, 76, 33, 74, 19, 78, 15, 75, 24, 53, 18, 35);
  fill(8, 26, 28, 40, 28, 45, 35, 42, 53, 48, 72, 43, 74, 33, 72, 18, 76, 26, 53, 20, 36);
  fill(10, 28, 29, 40, 30, 44, 36, 39, 47, 43, 43, 39, 53, 28, 54);
  fill(11, 31, 31, 40, 32, 42, 36, 34, 42);
  line(12, 35, 33, 39, 34, 41, 36);
  fill(10, 26, 55, 40, 56, 46, 72, 37, 70, 32, 71, 20, 74);
  fill(11, 28, 57, 32, 57, 27, 71, 21, 73);
  fill(8, 34, 57, 34, 71, 29, 72);
  fill(11, 36, 59, 40, 70, 37, 70);
  line(12, 27, 61, 23, 70);
  line(7, 18, 73, 32, 70, 44, 72, 47, 71);
  line(5, 19, 74, 32, 71, 44, 73);
  fill(1, 23, 29, 29, 28, 43, 52, 40, 56);
  line(4, 28, 30, 40, 51);
  fill(0, 23, 52, 43, 53, 44, 58, 22, 57);
  line(3, 24, 54, 42, 55);
  line(5, 37, 53, 41, 53, 41, 57, 37, 57, 37, 53);

  if (L.plate) {
    fill(27, 25, 32, 41, 29, 47, 38, 43, 53, 27, 51);
    fill(29, 31, 34, 41, 32, 45, 38, 42, 44, 32, 42);
    fill(30, 34, 34, 41, 33, 43, 36, 37, 40);
    line(31, 35, 34, 41, 33);
    for (let i = 0; i < 3; i++) line(30, 30, 44 + i * 3, 40, 46 + i * 3, 43, 44 + i * 3);
  }
  head = true;
  if (L.long) {
    fill(23, 23, 14, 36, 16, 30, 42, 14, 49, 19, 30);
    fill(25, 24, 19, 30, 21, 25, 37, 17, 45);
    line(26, 25, 22, 20, 36);
  }
  // Hair and profile.
  fill(
    0,
    23,
    12,
    28,
    6,
    37,
    5,
    43,
    9,
    45,
    14,
    44,
    17,
    47,
    21,
    44,
    22,
    43,
    26,
    38,
    27,
    35,
    31,
    27,
    28,
    18,
    33,
    22,
    23,
  );
  fill(4, 24, 12, 30, 7, 37, 6, 42, 10, 43, 14, 35, 19, 30, 27, 20, 31, 24, 21);
  fill(5, 24, 13, 30, 8, 37, 7, 41, 10, 32, 10, 24, 18);
  line(6, 25, 13, 31, 8, 36, 8);
  line(6, 29, 12, 36, 9, 40, 10);
  fill(18, 33, 16, 43, 14, 43, 18, 45, 21, 43, 21, 42, 25, 37, 25, 34, 29, 31, 27);
  fill(20, 36, 15, 42, 14, 42, 19, 45, 21, 41, 21, 39, 24, 36, 21);
  line(21, 37, 16, 42, 15);
  line(1, 38, 17, 43, 16);
  line(22, 39, 18, 41, 18);
  dot(0, 41, 18);
  line(21, 42, 19, 44, 21);
  line(1, 41, 22, 43, 22);
  line(21, 40, 24, 42, 24);
  if (look === 'elf' || look === 'orc') {
    fill(20, 25, 16, 34, 19, 33, 23);
    line(18, 28, 18, 32, 20, 32, 21);
    dot(6, 32, 23);
  }
  line(3, 27, 21, 23, 28);
  line(6, 29, 22, 26, 27);
  line(5, 34, 16, 35, 23, 32, 30);
  if (L.head === 'circlet') {
    line(1, 24, 14, 42, 12);
    line(15, 24, 15, 43, 13);
    dot(6, 39, 13);
  }
  head = false;
  // Leaf collar.
  fill(13, 20, 32, 27, 26, 35, 30, 42, 27, 39, 36, 34, 37);
  fill(15, 22, 31, 27, 27, 36, 32, 40, 29, 37, 35);
  line(17, 24, 30, 27, 28, 35, 32);
  line(16, 28, 31, 35, 34);
  dot(6, 37, 33);

  head = true;
  if (L.beard) {
    const tip = 26 + L.beard * 1.35;
    fill(23, 32, 18, 38, 23, 44, 23, 42, tip - 3, 36, tip, 31, 26);
    fill(24, 33, 21, 39, 25, 43, 24, 38, tip - 2);
    line(25, 34, 23, 37, tip - 4);
    if (look === 'dwarf') line(11, 35, tip - 6, 40, tip - 6);
  }
  if (speak && motion.beat % 3) line(0, 40, 22, 43, 22, 42, 23);
  switch (L.head) {
    case 'hood':
    case 'shade':
    case 'hat':
      fill(0, 16, 31, 21, 10, 31, 3, 41, 6, 46, 14, 36, 13, 31, 26, 34, 31);
      fill(8, 18, 29, 22, 12, 31, 5, 40, 7, 44, 12, 34, 11, 26, 27);
      fill(10, 20, 25, 24, 12, 31, 6, 39, 8, 30, 10);
      if (L.head === 'shade') {
        fill(0, 32, 12, 44, 14, 46, 25, 38, 29, 29, 25);
        line(18, 38, 18, 42, 17);
        dot(21, 41, 17);
      }
      if (L.head === 'hat') {
        fill(0, 14, 15, 24, 10, 28, 0, 36, 1, 42, 10, 51, 14, 26, 17);
        fill(9, 16, 14, 26, 10, 29, 1, 35, 2, 41, 11, 48, 13);
        line(11, 18, 14, 40, 11, 47, 13);
      }
      break;
    case 'veil':
    case 'turban':
      fill(7, 19, 13, 23, 5, 36, 3, 45, 8, 45, 14, 25, 18, 20, 30, 17, 28);
      fill(10, 20, 12, 25, 6, 36, 4, 43, 9, 39, 12, 23, 15);
      line(12, 23, 12, 37, 6, 42, 9);
      line(7, 28, 14, 42, 9);
      if (L.head === 'veil') fill(14, 32, 20, 45, 20, 43, 28, 36, 32, 30, 27);
      break;
    case 'bear':
    case 'wild':
      for (let i = 0; i < 5; i++) fill(24, 20 + i * 4, 17, 20 + i * 4, 5 + (i % 2) * 4, 29 + i * 4, 12);
      break;
    case 'bare':
    case 'circlet':
      break;
    default:
      fill(0, 19, 16, 24, 6, 33, 3, 42, 6, 46, 14, 36, 16, 34, 26, 24, 24);
      fill(28, 21, 15, 25, 7, 33, 4, 41, 7, 44, 13, 34, 15, 32, 24, 25, 22);
      fill(30, 24, 13, 28, 7, 34, 5, 38, 7, 31, 12);
      line(31, 26, 11, 32, 6);
      line(11, 21, 15, 44, 13, 44, 19);
      line(29, 26, 17, 32, 16, 31, 22);
      if (L.head === 'crest') {
        fill(0, 34, 6, 30, 0, 20, 1, 11, 14, 24, 8);
        line(11, 32, 4, 28, 2, 21, 3, 15, 10);
      }
      if (L.head === 'winged')
        for (let i = 0; i < 3; i++) fill(30, 26, 16 + i * 2, 13 + i, 2 + i * 5, 25, 10 + i * 3);
      if (L.head === 'orc') fill(22, 40, 25, 41, 21, 42, 25);
  }
  head = false;
  // Near sleeve and resting hand.
  fill(0, 21, 32, 28, 32, 32, 38, 29, 45, 39, 50, 37, 56, 21, 51, 17, 46);
  fill(9, 22, 33, 27, 33, 31, 38, 26, 46, 19, 44);
  fill(11, 22, 34, 27, 34, 29, 37, 25, 42, 19, 43);
  line(12, 20, 41, 23, 35, 26, 35);
  line(7, 19, 43, 28, 41);
  line(5, 19, 44, 27, 42);
  fill(2, 19, 46, 26, 44, 36, 50, 33, 54, 22, 49);
  line(4, 22, 46, 26, 45, 34, 50);
  line(1, 29, 48, 26, 51);
  line(5, 33, 49, 30, 53);
  fill(18, 35, 49, 39, 49, 43, 52, 41, 55, 35, 54);
  line(21, 36, 50, 39, 50, 41, 52);
  line(20, 35, 51, 39, 53);

  if (L.plate) {
    fill(27, 16, 43, 19, 33, 25, 30, 31, 33, 34, 41, 25, 45);
    fill(29, 18, 41, 21, 34, 26, 32, 31, 36, 32, 40);
    line(31, 19, 39, 22, 34, 27, 33);
    line(11, 18, 42, 27, 43, 33, 40);
  }
  torso = false;
  if (L.mounted) {
    // Seat at (34,62). Thigh forward over the saddle, heel back below the knee.
    fill(0, 20, 60, 37, 56, 55, 67, 57, 73, 49, 89, 58, 92, 58, 96, 39, 96, 38, 91, 42, 76, 23, 70);
    fill(2, 22, 61, 36, 58, 53, 68, 51, 75, 42, 73, 25, 69);
    fill(3, 27, 61, 36, 59, 51, 68, 44, 69);
    line(4, 29, 60, 36, 60, 47, 66);
    fill(1, 43, 71, 55, 71, 48, 90, 55, 93, 41, 94);
    fill(3, 44, 74, 51, 75, 43, 88);
    line(4, 43, 73, 54, 74);
    line(3, 42, 90, 46, 90, 53, 93);
    line(7, 33, 66, 40, 94, 54, 94);
    line(5, 34, 67, 41, 95, 54, 95);
    line(11, 42, 95, 50, 95);
  }
  if ((L.shield || crest) && !speak) {
    fill(0, 10, 44, 23, 39, 37, 44, 35, 60, 24, 70, 12, 61);
    fill(11, 12, 45, 23, 41, 35, 45, 33, 59, 24, 68, 14, 60);
    fill(32, 14, 46, 23, 43, 33, 46, 31, 58, 24, 65, 16, 59);
    fill(33, 16, 47, 23, 44, 23, 63, 17, 58);
    if (crest) {
      const inks: Record<string, number> = { v: 31, g: 11, m: 29, x: 0, b: 6, a: 4, s: 22 };
      crest.art.forEach((row, j) =>
        [...row].forEach((key, i) => {
          const ink = inks[key];
          if (ink === undefined) return;
          for (let l = 0; l < 4; l++) dot(ink, 15 + i * 2 + (l % 2), 45 + j * 2 + Math.floor(l / 2));
        }),
      );
    } else {
      line(11, 23, 44, 23, 63);
      line(11, 15, 51, 32, 51);
      fill(4, 19, 51, 23, 47, 27, 51, 23, 55);
      line(6, 20, 51, 23, 48, 26, 51);
    }
  }
  // Pivot around the gripping hand, including the drill animation.
  weapon = true;
  if (!banner && L.arm === 'bow') {
    // Recurved bow.
    line(6, 59, 12, 58, 47, 59, 93);
    for (let i = -2; i <= 2; i++)
      line(
        i === 0 ? 4 : Math.abs(i) === 1 ? 2 : 0,
        59 + i,
        11,
        59 + i,
        16,
        66 + i,
        27,
        69 + i,
        38,
        66 + i,
        49,
        69 + i,
        62,
        67 + i,
        74,
        60 + i,
        87,
        59 + i,
        94,
      );
    line(5, 60, 18, 66, 28, 68, 37);
    line(4, 68, 63, 66, 73, 61, 83);
    for (const y of [15, 29, 43, 55, 73, 87]) {
      const x = y === 15 || y === 87 ? 59 : 67;
      line(5, x - 1, y, x + 1, y);
    }
  } else if (!banner && L.arm !== 'none') {
    const blade = L.arm === 'sword' || L.arm === 'scimitar';
    const end = blade ? 57 : 91;
    fill(0, 63, 10, 67, 10, 67, end, 63, end);
    line(3, 65, 11, 65, end - 1);
    line(5, 64, 12, 64, end - 2);
    if (blade) {
      const bend = L.arm === 'scimitar' ? 8 : 0;
      fill(0, 61, 43, 62, 15, 65 + bend, 4, 69, 20, 69, 43);
      fill(29, 62, 41, 63, 16, 65 + bend, 7, 68, 20, 68, 41);
      line(31, 63, 40, 64, 16, 65 + bend, 8);
      line(0, 57, 42, 73, 42);
      line(11, 57, 43, 73, 43);
      line(4, 59, 44, 71, 44);
      line(11, 63, 56, 67, 56);
    } else if (L.arm === 'axe') {
      fill(0, 56, 10, 66, 13, 75, 8, 78, 18, 75, 26, 67, 21, 57, 22);
      fill(29, 57, 12, 66, 15, 74, 10, 76, 18, 74, 24, 67, 19, 58, 20);
      line(31, 74, 11, 76, 17, 75, 22);
    } else if (L.arm === 'staff') {
      fill(2, 59, 9, 65, 3, 71, 8, 66, 19);
      fill(17, 61, 9, 65, 5, 69, 9, 65, 14);
      dot(22, 64, 8);
    } else {
      const tip = L.arm === 'glaive' ? 72 : 65;
      fill(0, 60, 16, tip, 0, 70, 16, 65, 22);
      fill(29, 62, 16, tip, 4, 68, 16, 65, 20);
      line(31, 62, 16, tip, 5);
      line(11, 63, 22, 67, 22);
    }
  }
  // Inverse sampling keeps angled hafts solid and preserves the exact palette.
  if (gripping && !banner) {
    const angle = aim * 1.42 + stride * 0.07,
      cos = Math.cos(angle),
      sin = Math.sin(angle);
    for (let y = 0; y < c.height; y++)
      for (let x = 0; x < c.width; x++) {
        const dx = x - 69,
          dy = y - 57 - bob;
        const u = Math.round(69 + dx * cos + dy * sin),
          v = Math.round(57 - dx * sin + dy * cos);
        if (u < 0 || u >= c.width || v < 0 || v >= c.height) continue;
        const ink = gear[v * c.width + u]!;
        if (ink) pixels[y * c.width + x] = ink;
      }
  }
  weapon = false;
  if (gripping) {
    fill(1, 61, 46, 67, 45, 69, 47, 68, 52, 61, 53);
    fill(20, 62, 47, 66, 46, 68, 47, 67, 51, 62, 51);
    line(21, 62, 48, 65, 46, 67, 46);
    line(18, 65, 49, 68, 49);
  }
  const image = ctx.createImageData(c.width, c.height);
  const rgb = pal.map((hex) => parseInt(hex, 16));
  for (let i = 0; i < pixels.length; i++) {
    const ink = pixels[i]!;
    if (!ink) continue;
    const v = rgb[ink - 1]!;
    image.data[i * 4] = v >>> 16;
    image.data[i * 4 + 1] = (v >>> 8) & 255;
    image.data[i * 4 + 2] = v & 255;
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const dst = out.getContext('2d')!;
  dst.imageSmoothingEnabled = false;
  if (k === 1) {
    for (let j = -3; j <= 3; j++) {
      const radius = 14 - Math.floor(j * j * 0.55);
      dst.fillStyle = walk ? '#170f1844' : j === 3 ? '#160e14' : shade(color, j < 0 ? 0.18 : -0.35);
      dst.fillRect(21 - radius, 69 + j, 2 * radius, 1);
    }
  }
  const sx = 0.515 * (L.wide ?? 1) ** 0.55,
    sy = 0.594 * (L.tall ?? 1);
  dst.drawImage(
    c,
    Math.round((21 - 38 * sx) * k),
    L.mounted ? 33 - Math.round(70 * sy * k) : Math.round((69 - 116 * sy) * k),
    Math.round(c.width * sx * k),
    Math.round(c.height * sy * k),
  );
  return out;
}
