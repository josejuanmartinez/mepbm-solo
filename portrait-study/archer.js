import { figure } from '../src/ui/map/figures';
import { vista } from '../src/ui/pixelArt/vistas';

// Standing elf study. Pixel-centred lines and scanline fills keep the palette exact.
function archer() {
  const c = document.createElement('canvas');
  c.width = 80;
  c.height = 112;
  const ctx = c.getContext('2d');
  const pal =
    '140e18 37202a 63352a 96532c d48a43 ffc96d fff1ac 553218 925010 c47a11 ecac19 ffda40 fff591 122129 213938 38614b 699055 a5bb66 893f32 cf7350 f2aa6c ffd39a fff3d4'.split(
      ' ',
    );
  function dot(k, x, y) {
    ctx.fillStyle = '#' + pal[k];
    ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
  function line(k, ...p) {
    for (let j = 2; j < p.length; j += 2) {
      const a = p[j - 2],
        b = p[j - 1],
        dx = p[j] - a,
        dy = p[j + 1] - b,
        n = Math.max(1, Math.abs(dx), Math.abs(dy));
      for (let i = 0; i <= n; i++) dot(k, a + (dx * i) / n, b + (dy * i) / n);
    }
  }
  function fill(k, ...p) {
    for (let y = 0; y < 112; y++) {
      const xs = [];
      for (let i = 0; i < p.length; i += 2) {
        const j = (i + 2) % p.length,
          a = p[i + 1],
          b = p[j + 1];
        if (a <= y != b <= y) xs.push(p[i] + ((p[j] - p[i]) * (y - a)) / (b - a));
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i < xs.length; i += 2) for (let x = Math.ceil(xs[i]); x <= xs[i + 1]; x++) dot(k, x, y);
    }
    line(k, ...p, p[0], p[1]);
  }
  // Windblown mantle, layered folds.
  fill(0, 29, 25, 43, 29, 42, 66, 34, 85, 21, 92, 16, 88, 3, 91, 11, 69, 18, 37);
  fill(14, 26, 28, 40, 32, 31, 78, 20, 89, 17, 85, 5, 89, 13, 70, 19, 38);
  fill(15, 26, 29, 18, 68, 6, 87, 16, 53, 19, 38);
  fill(16, 25, 30, 19, 45, 13, 68, 19, 37);
  fill(13, 25, 47, 19, 82, 12, 85, 18, 74);
  line(16, 6, 87, 15, 84, 20, 86, 26, 81);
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
  // Weight on the rear leg, forward boot turned out.
  for (const [x, d] of [
    [39, 6],
    [24, -4],
  ]) {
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
  // Far sleeve, bracer.
  fill(0, 39, 29, 46, 30, 53, 44, 65, 46, 65, 54, 49, 54, 40, 47);
  fill(9, 43, 31, 46, 32, 52, 45, 47, 49, 43, 44);
  fill(2, 51, 46, 62, 47, 61, 52, 49, 52);
  line(4, 52, 46, 60, 47);
  line(5, 59, 47, 58, 51);
  // Saffron tunic.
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
  // Hair, pointed ear and profile.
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
  fill(20, 25, 16, 34, 19, 33, 23);
  line(18, 28, 18, 32, 20, 32, 21);
  dot(6, 32, 23);
  line(3, 27, 21, 23, 28);
  line(6, 29, 22, 26, 27);
  line(5, 34, 16, 35, 23, 32, 30);
  line(1, 24, 14, 42, 12);
  line(15, 24, 15, 43, 13);
  dot(6, 39, 13);
  // Leaf collar.
  fill(13, 20, 32, 27, 26, 35, 30, 42, 27, 39, 36, 34, 37);
  fill(15, 22, 31, 27, 27, 36, 32, 40, 29, 37, 35);
  line(17, 24, 30, 27, 28, 35, 32);
  line(16, 28, 31, 35, 34);
  dot(6, 37, 33);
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
  fill(1, 61, 46, 67, 45, 69, 47, 68, 52, 61, 53);
  fill(20, 62, 47, 66, 46, 68, 47, 67, 51, 62, 51);
  line(21, 62, 48, 65, 46, 67, 46);
  line(18, 65, 49, 68, 49);
  return c;
}
const color = '#f4bf24';
const town = vista('Caras Galadhon', '2950', 'n09', color, 'city', 'castle', 'forest');
const view = document.createElement('canvas');
view.width = 560;
view.height = 158;
town.paint(view.getContext('2d'), 2.8);
for (const [i, sprite] of [figure(color, 'elf', { kind: 'still', beat: 0 }, 2), archer()].entries()) {
  const c = document.createElement('canvas');
  c.width = 158;
  c.height = 158;
  const ctx = c.getContext('2d');
  ctx.drawImage(view, -201, 0);
  ctx.fillStyle = '#26171aa8';
  ctx.beginPath();
  ctx.ellipse(76, 143, 34, 4, 0, 0, 7);
  ctx.fill();
  ctx.imageSmoothingEnabled = false;
  if (i) ctx.drawImage(sprite, 26, 6, 100, 140);
  else ctx.drawImage(sprite, 25, 5);
  document.body.append(c);
  if (i) window.unit = sprite.toDataURL();
}
