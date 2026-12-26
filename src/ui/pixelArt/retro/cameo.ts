import type { Person } from './people';

function ramp(base: string, light: string, count: number, warm = false) {
  const channels = (hex: string) =>
    hex
      .replace('#', '')
      .match(/../g)!
      .map((x) => parseInt(x, 16));
  const a = channels(base),
    b = channels(light);
  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1);
    return a
      .map((v, j) =>
        Math.round(
          t < 0.6
            ? 6 + (v - 6) * (t / 0.6) ** (warm ? [0.9, 1.65, 1.25][j]! : 1)
            : v + ((b[j]! - v) * (t - 0.6)) / 0.4,
        )
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  });
}
/** Seeded 64 x 56 portrait. Coordinates below are in native pixels. */
export function cameo(
  seed: number,
  p: Person,
  mouth = 0,
  features: 'east' | 'harad' | 'default' = 'default',
) {
  const east = features === 'east',
    harad = features === 'harad';
  const canvas = document.createElement('canvas');
  const elf = p.kind === 'elf',
    dwarf = p.kind === 'dwarf',
    orc = p.kind === 'orc',
    woman = p.woman;
  const beard = dwarf || (!woman && !orc && !elf && (p.old || p.beast || seed % 4 === 0));

  canvas.width = 64;
  canvas.height = 56;
  const ctx = canvas.getContext('2d')!;
  let state = Math.imul(seed + 123, 2654435761);
  const rand = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
  const { abs, sqrt, sin, exp, floor, hypot } = Math;
  function pick<T>(a: T[]) {
    return a[floor(rand() * a.length)]!;
  }
  const turn = [0, -4, 6, 3, -6, 1][seed % 6]!,
    width = (dwarf || orc ? 20 : elf || woman ? 16 : 17) + rand() * 3;
  const jaw = rand() * 0.32,
    eye = 8 + rand() * 2,
    tilt = rand() * 2 - 1;
  const nose = 34 + rand() * 1.8,
    smile = rand() * 2 - 1,
    long = elf || woman || dwarf || seed % 3 === 2;
  const skin = ramp(p.skin, orc ? 'e4e89a' : 'ffe3cf', 9, !orc);
  const hair = ramp(p.hair, p.old ? 'fff9ea' : 'ffc385', 7);
  const cloth = ramp(p.cloth, 'dddfff', 5);
  const metal = ramp(p.metal ?? (orc ? '#686261' : '#d18a32'), 'fff2af', 7);
  const iris = orc
    ? 'ff9900'
    : harad
      ? pick(['180f0e', '351b12', '562e19', '412017'])
      : pick(['316269', '357648', '354986', '815024']);
  const tone = (p: string[], v: number) => p[Math.max(0, Math.min(p.length - 1, Math.round(v)))]!;
  const dot = (x: number, y: number, c: string) => {
    ctx.fillStyle = '#' + c;
    ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  };
  const oval = (x: number, y: number, w: number, h: number, c: string) => {
    for (let b = -h; b <= h; b++)
      for (let a = -w; a <= w; a++) if ((a / w) ** 2 + (b / h) ** 2 <= 1.05) dot(x + a, y + b, c);
  };
  // Set curl length and volume independently of the face's random sequence.
  const curlLength = 39 + ((seed >>> 6) % 12);
  const volume = 26 + ((seed >>> 10) % 5);
  const curls = ['080610', '110c13', '1e141a', '322025', '4c3030', '66413a', '94604c'];
  // Light the cheekbones, sockets and muzzle with elliptical gradients.
  for (let y = 0; y < 56; y++)
    for (let x = 0; x < 64; x++) {
      const u = x - 32,
        v = y - 29,
        k = abs(u),
        noise = rand() - 0.5;
      let c = tone(
        ['030206', '080627', '0a0956', '0d1090', '141fc7'],
        5 - hypot(u, v - 8) / 7 + noise * 0.55,
      );
      // The jaw turns with the face, but the hair and neck stay centred.
      // Paint the shadowed back of the head first so the sky cannot show between them.
      const fall = harad ? curlLength : long ? 49 : 34;
      const taper = Math.max(0, y - fall);
      const back = width + 2.5 - taper * 0.95;
      if (y >= 13 && k < back && y < 50) {
        const strand = sin(u * 1.7 + y * 0.26);
        c = tone(harad ? curls : hair, 1.1 + strand * 0.58 + noise - k * 0.018);
      }
      if (y >= 33 && k <= 13 + Math.max(0, 40 - y) * 0.55)
        c = tone(skin, 1.4 + (y - 40) * 0.12 - u * 0.055 + noise);
      if (y > 42 + k * 0.29) {
        const fold = abs(k - (y - 40) * 1.45);
        c = tone(cloth, 2 + sin(k * 0.5 + y * 0.35) + noise + (fold < 2 ? 1 : 0));
        if (k < 13 && y < 52 - k * 0.25) c = tone(skin, 1 + (y - 44) * 0.35 + noise);
      }
      const a = abs(u - turn * 0.6),
        t = v / 21;
      const radius = width * sqrt(Math.max(0, 1 - t * t)) * (1 - jaw * Math.max(0, t));
      const dx = u - turn,
        b = abs(dx);
      const g = (i: number, j: number, w: number, h: number) => exp(-((i / w) ** 2 + (j / h) ** 2));
      if ((elf || orc) && k > width - 1 && k < 29 && y > 20 + (29 - k) * 0.67 && y < 22 + (29 - k) * 1.55)
        c = tone(skin, 5 - abs(y - 21 - (29 - k) * 1.15) + noise);
      if (hypot((k - width) / 4, (y - 30) / 7) < 1)
        c = tone(skin, 3 + sin(y * 0.8 + k) - 1.9 * g(k - width, y - 30, 2, 4) + noise);
      if (a < radius) {
        let l = 3.1 + 2.6 * sqrt(1 - (a / radius) ** 2) - u * 0.055 + noise * 0.85;
        l += 2 * g(b - 11, y - 32, 4, 3) + 2 * g(dx, y - 46, 5, 2) - 3 * g(b - eye, y - 26, 6, 4);
        l += 1.8 * g(dx + 2, y - 19, 7, 5) - 2 * g(dx, y - 42.5, 6, 1.4);
        l -= 1.25 * g(b - 5 - (y - nose) * 0.65, y - 39, 1, 4) + 2 * g(b - 13, y - 39, 4, 4);
        l += 2 * g(dx + 1, y - 31, 1.8, 6) - 2 * g(dx - 2, y - 32, 1.6, 5);
        l -= 2 * g(dx, y - nose - 1, 5, 1.5);
        if (p.old && ((y === 19 && b < 8) || (y === 30 && b > 9))) l -= 1.5;
        c = tone(skin, l - 2 * Math.max(0, (a / radius - 0.85) * 7));
      }
      // Curved locks with a shared band of reflected light.
      const lock = u + 4 * sin(y * 0.16 + u * 0.08) + 3 * sin(u * 0.34);
      const edge = 17 + 2 * sin(u * 0.48) + 0.018 * u * u + noise * 2;
      const cap = hypot(u / (width + 5), (y - 21) / 21);
      if (harad) {
        // Stagger the curls along the hairline and light their upper-left rims.
        const wave = sin(y * 0.67 + (seed % 7)) + sin(u * 0.81 + y * 0.3);
        const outer = hypot(u / volume, (y - 23) / 24);
        const fringe = 14 + 0.021 * dx * dx + wave;
        const sides = a > radius + 0.5 + wave && k > 13 && y < curlLength + wave * 2;
        if (
          (outer < 1 + 0.035 * wave || (y > 22 && k < volume - 2 + wave)) &&
          ((y < fringe && y < 25) || sides)
        ) {
          const cx = sin(u * 0.77 + sin(y * 0.45) + (seed % 5));
          const cy = sin(y * 0.86 + sin(u * 0.62));
          const rim = 1.1 * (cx + cy) - abs(cx - cy);
          c = tone(curls, 2.1 + rim + 1.3 * g(u + 9, y - 12, 16, 15) + noise * 1.6);
        }
      } else if (
        !(elf && k > width && y > 21 && y < 34) &&
        ((cap < 1 + noise * 0.045 && (y < edge || k > width + 2)) ||
          (long && k > width + 1 + sin(y * 0.4) && k < 25 + sin(y * 0.6) && y > 17 && y < 49 + noise * 5))
      ) {
        c = tone(
          hair,
          1.2 +
            2.3 * g(u + 5, y - 10 - 0.017 * u * u, 19, 6) +
            sin(lock * 1.6) +
            noise * 2.3 -
            1.6 * Number(cap > 0.94),
        );
      }
      dot(x, y, c);
    }
  const mid = 32 + turn;
  for (const s of [-1, 1]) {
    const x = mid + s * eye - s * Math.max(0, s * turn) * 0.35;
    if (east) {
      // Mirror from inner to outer corner, keeping a narrow opening at native resolution.
      for (let i = -5; i <= 5; i++) {
        const xx = x + s * i;
        const brow = 22 + Number(abs(i) > 3) - Number(woman);
        dot(xx, brow, hair[1]!);
        if (!woman && abs(i) < 4) dot(xx, brow + 1, hair[2]!);
        const lid = i < -3 ? 27 : i < -1 ? 26 : i > 3 ? 24 : 25;
        dot(xx, lid - 1, skin[6]!);
        dot(xx, lid, hair[0]!);
        if (abs(i) < 4) {
          dot(xx, lid + 1, abs(i) < 2 ? '311c19' : 'eac8a7');
          dot(xx, 27, abs(i) < 2 ? '784326' : skin[4]!);
          dot(xx, 28, skin[3]!);
        }
      }
      dot(x - 1, 26, 'fff3d4');
      dot(x, 26, '120d12');
      if (woman) dot(x + s * 5, 23, hair[0]!);
    } else {
      for (let i = -5; i <= 5; i++) {
        const h = abs(i) / 5,
          xx = x + s * i;
        const yy = 22 + (orc ? 2 - i * 0.43 : woman ? -1 : 0) + h * h * 2 - i * tilt * 0.35;
        dot(xx, yy - 1, skin[2]!);
        dot(xx, yy, hair[1]!);
        if (!woman) dot(xx, yy + 1, hair[2]!);
        dot(xx, 27 + h * h * 2, skin[3]!);
        if (abs(i) < 4) dot(xx, 27, orc ? 'df9a26' : i < 0 ? 'ffebcb' : 'dfbbae');
        dot(xx, 25 + h * h * 2, skin[1]!);
        if (abs(i) < 4) dot(xx, 26, skin[6]!);
      }
      oval(x, 26, 2, 2, hair[1]!);
      oval(x, 27, 1, 1, iris);
      if (woman) dot(x + s * 4, 25, hair[0]!);
      dot(x, 26, '090511');
      dot(x - 1, 26, 'ffffff');
    }
    oval(mid + s * 3, nose, 2, 1, skin[4]!);
    oval(mid + s * 3, nose + 1, 1, 1, skin[1]!);
  }
  oval(mid, nose - 1, 2, 1, skin[7]!);
  dot(mid - 1, nose - 1, skin[8]!);
  for (let i = -7; i <= 7; i++) {
    const y = 41 - (smile * i * i) / 36;
    dot(mid + i, y - 1, skin[abs(i) < 4 ? 3 : 4]!);
    if (woman && abs(i) < 6) dot(mid + i, y - 1, 'a22840');
    for (let j = 0; j <= mouth; j++)
      dot(mid + i, y + j, j === 1 && mouth > 1 && abs(i) < 5 ? 'ffdbaa' : '390e19');
    if (abs(i) < 5) dot(mid + i, y + 1 + mouth, woman ? 'db5360' : skin[abs(i) < 3 ? 6 : 4]!);
  }

  if (beard) {
    for (let y = 31; y < 55; y++)
      for (let i = -21; i <= 21; i++) {
        const k = abs(i),
          strand = sin(i * 2 + y * 0.24);
        if (k > width - (y - 34) * 0.32 + strand || y > 55 - k * 0.24 + strand) continue;
        if (y < 38 - k * 0.38 + strand || (k < 8 && y >= 40 && y <= 43 + mouth)) continue;
        dot(mid + i, y, tone(hair, 1.9 + strand + rand() * 1.35 - i * 0.05 - (y > 50 ? 1 : 0)));
      }
    if (dwarf)
      for (const side of [-1, 1])
        for (let j = 0; j < 6; j++) {
          oval(mid + side * (12 + (j % 2)), 38 + j * 3, 3, 2, hair[2]!);
          oval(mid + side * (11 + (j % 2)), 37 + j * 3, 2, 1, j === 4 ? metal[5]! : hair[4]!);
        }
  }
  if (orc)
    for (const side of [-1, 1]) {
      for (let j = 0; j < 6; j++)
        for (let i = 0; i <= j * 0.54; i++)
          dot(mid + side * (7 - i), 37 + j + mouth, i === 0 ? 'aa8752' : 'ffefb5');
    }
  if (elf || p.king || orc || p.role === 'mage') {
    for (let i = -19; i <= 19; i++) {
      const y = 16 - abs(i) * 0.19;
      const h = orc ? 8 : p.king ? 4 + 5 * (1 + sin(i * 0.7)) : 1;
      for (let j = 0; j <= h; j++)
        dot(32 + i, y - j, tone(metal, j === 0 ? 1 : j === 1 ? 5 : 3 + sin(i * 0.4) + rand()));
    }
    oval(32, 16, 3, 3, metal[2]!);
    oval(32, 16, 2, 2, orc ? metal[4]! : p.role === 'mage' ? 'aa38df' : '048e86');
    dot(31, 15, 'fffed7');
  }
  if (woman)
    for (const side of [-1, 1]) {
      oval(32 + side * width, 36, 1, 2, metal[4]!);
      dot(32 + side * width, 35, 'fff8be');
    }
  return canvas;
}

