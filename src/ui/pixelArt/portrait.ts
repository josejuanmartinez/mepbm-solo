import { landscape } from '../panels/landscape';
import { brush, ink, light, gold, hash } from './brush';
import { shade as tint } from '../map/sprites';

export const wraiths = 'murazor khamul dendradwar jiindur akhorahil hoarmurath adunaphel rentheunclean uvatha'.split(
  ' ',
);
const metals = ['#8095ba', '#e39b42', '#a87455', '#b092ce', '#78ad98', '#87d9f4', '#ea718d', '#f94d29', '#aa8c66'];
// Appearance direction for scenario characters without explicit ancestry fields.
const orcs = new Set(
  (
    'gothmog gorbag shagrat grashukh krusnak gurthlug rashkuk lugronk snaga golfimbul azog bolg ' +
    'ashdurbukzalg ashburgnul ashdurgnul gashbuz kruxtogg skargnakh nazog shogmog uklurg uthlug ulzog grishnak bugrug durbuhuk lugdush mauhir ugluk'
  ).split(' '),
);
const complexions: Record<string, string> = {
  bain: '#e1a071',
  beorn: '#b86e45',
  grimbeorn: '#b77450',
  bardi: '#cf8054',
  errenis: '#e99166',
  eowyn: '#f4c597',
  galadriel: '#f6ceac',
  gimli: '#da8958',
  aragornii: '#c28460',
  legolas: '#efbb8d',
  haruthramam: '#824930',
  yezmin: '#995538',
  shamarakatub: '#733e30',
  itanaovan: '#ac6540',
};
export function portrait(id: string) {
  const [name = '', origin = '', gender, role, coat = '#493265', mouth] = id.split('|');
  const { canvas, ctx, box, oval, line, poly, gem, star, rnd } = brush(112, 112, name);
  const index = wraiths.indexOf(name);
  const n = Number(origin);
  const signature = hash(name);
  const cloth =
    index >= 0
      ? tint(metals[index]!, -0.57)
      : name === 'sarumanthewhite'
        ? '#d7cfc9'
        : name === 'aragornii'
          ? '#214934'
          : name === 'errenis'
            ? '#42265c'
            : coat;
  const elf = origin === 'elf' || /elladan|elrohir|galadriel|legolas|elrond/.test(name);
  const dwarf = n === 8,
    woman = gender === 'f',
    mage = role === 'mage' || name === 'errenis';
  const orc = orcs.has(name);
  const woodlord = name === 'beorn' || name === 'grimbeorn';
  const king = name === 'bain' || name === 'bardi' || name === 'girionii';
  const rugged = !woman && !elf && index < 0;
  const fair = /galadriel|legolas|glorfindel|thranduil|eowyn|eomer/.test(name);
  const old = /saruman|theoden|cirdan|dainii|gandalf|denethor/.test(name);
  const hood = index < 0 && (role === 'agent' || name === 'aragornii' || (n === 4 && !elf));
  const hair = woodlord
    ? '#261c1e'
    : king
      ? '#59301f'
      : old
        ? '#c5c2b9'
        : fair
          ? '#ffcd72'
          : name === 'errenis'
            ? '#251c18'
            : /aragorn|arwen|elrond|thorin/.test(name)
              ? '#282321'
              : ['#712f20', '#311b24', '#ae5022', '#382224', '#77452e', '#211c19', '#785238'][rnd(7)]!;
  const skin =
    complexions[name] ??
    (orc
      ? '#99a857'
      : ['#eda472', '#d6895e', '#f2af79', '#cf7855', '#ae6145', '#965342'][
          rnd(elf ? 2 : 4) + (n === 22 || n === 25 ? 2 : 0)
        ]!);
  const shade = tint(skin, -0.28),
    rose = tint(skin, -0.54);
  const trim = name === 'errenis' ? '#583477' : tint(cloth, 0.2);
  const accent = metals[index] ?? (mage ? '#82e4f8' : gold);
  const violet = '#aa67ef',
    wind = rnd(5) - 2;
  if (name === 'errenis' || (mage && index < 0 && n >= 11 && n <= 20)) {
    ['#191938', '#272150', '#3a2a65', '#573c7a', '#94609a', '#e78d94'].forEach((c, i) => box(0, i * 12, 112, 112, c));
    for (let i = 0; i < 73; i++) box(rnd(112), rnd(55), 1, 1, i % 3 ? '#af96d1' : '#fffed4');
    oval(86, 28, 21, 21, '#9678b2');
    oval(86, 28, 19, 19, '#ffdaa5');
    oval(86, 28, 17, 17, '#fff0c1');
    for (let i = 0; i < 23; i++) box(rnd(111), 35 + rnd(28), rnd(20), 1, '#b6759b');
    for (let i = 0; i < 2; i++)
      for (let x = 0; x < 112; x++) {
        const y = Math.round(60 + 12 * i + 6 * Math.sin(x * 0.17 + i) + 5 * Math.sin(x * 0.33) + rnd(4));
        box(x, y, 1, 112, i ? '#241939' : '#543363');
      }
    for (let x of [3, 12, 95, 103, 109]) {
      const y = x === 103 ? 40 : 51 + rnd(14);
      box(x - 3, y, 7, 32, '#251935');
      poly(ink, x - 5, y, x, y - 14, x + 5, y);
      for (let j = 0; j < 3; j++) box(x + 1, y + 3 + j * 5, 1, 2, gold);
    }
  } else {
    const place =
      index >= 0
        ? index === 5
          ? 'mountains'
          : 'wasteland'
        : elf || n === 1 || hood
          ? 'forest'
          : dwarf
            ? 'mountains'
            : n === 21
              ? 'coast'
              : n === 22 || n === 25
                ? 'desert'
                : n >= 11 && n <= 20
                  ? 'wasteland'
                  : (['hills', 'plains', 'coast', 'mountains'] as const)[signature % 4]!;
    ctx.drawImage(landscape(place, String(signature)), rnd(403), 0, 158, 158, 0, 0, 112, 112);
    if (index >= 0 || hood) box(0, 0, 112, 112, '#100d2155');
    if (elf || n === 1) {
      for (const x of [3, 14, 92, 104]) {
        line(x, 77, x + wind * 3, 0, '#2d2925', 4);
        for (let j = 0; j < 20; j++) oval(x + rnd(26) - 13, rnd(32), rnd(6) + 1, 2, j % 2 ? '#2d5445' : '#58794a');
      }
    }
  }
  // The face and mantle share x=49 in the drawing grid. Center them
  // independently of the background and right-hand equipment.
  ctx.save();
  ctx.translate(canvas.width / 2 - 49, 0);
  const helmet = role === 'command' && !elf && !woman && index < 0 && !woodlord && !king && !hood;
  // Tuck the hair under the dome and let it flare out below the hinges.
  if (helmet) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 77);
    ctx.lineTo(24, 43);
    ctx.lineTo(26, 29);
    ctx.lineTo(49, 12);
    ctx.lineTo(72, 29);
    ctx.lineTo(74, 43);
    ctx.lineTo(98, 77);
    ctx.lineTo(112, 77);
    ctx.lineTo(112, 112);
    ctx.lineTo(0, 112);
    ctx.clip();
  }
  // Back hair and high collar
  oval(47, 45, 34, 41, tint(hair, -0.36));
  poly(ink, 15, 37, 77, 31, 86, 80, 107, 99, 112, 112, 0, 112, 0, 87, 11, 72);
  poly('#62254f', 16, 81, 10, 57, 38, 76, 80, 55, 72, 83, 56, 95);
  poly('#482448', 31, 54, 62, 47, 63, 76, 74, 81, 48, 107, 23, 81, 33, 76);
  poly(shade, 35, 57, 61, 56, 61, 74, 70, 81, 48, 99, 28, 80, 35, 75);
  poly(skin, 52, 68, 61, 61, 61, 76, 66, 79, 47, 94, 42, 83);
  // Face planes
  ctx.save();
  const broad = woodlord || dwarf || orc ? 1.18 : woman || elf ? 0.96 : 1.06 + (signature % 8) / 80;
  ctx.translate(49, 44);
  ctx.scale(broad, old ? 1.1 : dwarf ? 0.95 : 1);
  ctx.translate(-49, -44);
  poly(rose, 23, 29, 44, 12, 69, 26, 70, 49, 65, 60, 55, 70, 48, 72, 39, 68, 28, 57);
  poly(skin, 31, 30, 51, 15, 68, 30, 69, 48, 64, 59, 55, 68, 48, 69, 37, 61, 32, 49);
  poly(
    tint(skin, 0.27),
    51,
    23,
    65,
    30,
    67,
    41,
    60,
    40,
    54,
    45,
    55,
    51,
    61,
    50,
    67,
    47,
    63,
    57,
    54,
    67,
    48,
    67,
    43,
    63,
    51,
    63,
    56,
    60,
    52,
    55,
    49,
    51,
    45,
    44,
    33,
    39,
    37,
    30,
  );
  poly(tint(skin, 0.13), 34, 48, 44, 48, 48, 52, 42, 57, 35, 54);
  // Eyes
  const gap = signature % 3;
  const iris = ['#5aa5a4', '#70c6ee', '#9e7447', '#85ae59'][signature % 4]!;
  const brow = (rugged ? 39 : 37) + ((signature >> 3) & 3);
  for (const [x, d] of [
    [44 - gap, -1],
    [56 + gap, 1],
  ] as const) {
    line(x, 41, x + 7 * d, brow, rose, 2);
    line(x, 40, x + 8 * d, brow, rugged ? tint(hair, -0.45) : ink, rugged ? 3 : woman ? 1 : 2);
    line(x, 45, x + 9 * d, 43, shade, 3);

    poly('#ffedcd', x, 46, x + 7 * d, 44, x + 8 * d, 46, x + 5 * d, 48, x + d, 47);
    const pupil = x + 4 * d;
    box(pupil - 2, 44, 5, 4, ink);
    box(pupil - 1, 46, 3, 2, orc ? '#fa5423' : iris);
    box(pupil, 45, 1, 2, ink);
    line(x, 45, x + (rugged ? 8 : 10) * d, rugged ? 45 : 43, ink, rugged ? 1 : 2);
    box(pupil - 1, 46, 1, 1, '#fffbea');
    line(x + 2 * d, 48, x + 6 * d, 48, shade);
  }
  line(49, 46, 47, 53, shade);
  line(47, 54, 52, 54, rose);
  box(50, 52, 3, 1, tint(skin, .32));
  poly(woman ? '#a02d4a' : rose, 43, 59, 48, 57, 50, 58, 53, 57, 57, 59, 51, 62, 47, 61);
  line(44, 59, 55, 59, '#581d39');
  if (woman) box(48, 60, 4, 1, tint(skin, 0.15));
  line(48, 65, 52, 65, tint(skin, .21));
  if (old) {
    line(38, 33, 57, 33, shade);
    line(41, 35, 55, 35, shade);
    line(38, 50, 43, 51, shade);
  }
  if (!woman && !elf && signature % 7 === 1) line(57, 36, 64, 54, '#98473e');
  ctx.restore();
  // A rounded crown fills the gap between the two side locks.
  const fringe = index < 0 && !orc && !woodlord && !helmet;
  if (fringe) {
    oval(49, 14, 24, 13, tint(hair, -0.5));
    oval(49, 14, 23, 12, hair);
  }
  // Layered waves, highlighted along the moonlit edge
  for (let d of [-1, 1]) {
    for (let i = 0; i < 19; i++) {
      let prev = 0;
      for (let y = 6; y < (elf || woman || old ? 94 : 60 + (signature % 27)); y++) {
        const a = Math.min(1, (y - 6) / 31);
        const x = Math.round(
          48 +
            d *
              ((22 + i * 0.68) * Math.sqrt(a) +
                Math.sin(y * 0.16 + i * 0.18) * 3 +
                Math.max(0, y - 54) * 0.27 +
                (wind * a * a * Math.max(0, y - 52)) / 39),
        );
        // Broken glints on the bends, with a dark silhouette against the sky.
        const glint = Math.max(0, Math.cos(y * .15 + i * .18));
        const tone = i === 18 ? -.48 : i % 6 === 2 ? .04 + glint * (d > 0 ? .19 : .11)
          : i % 6 < 2 ? -.32 : -.09;
        const c = tint(hair, tone);
        if (y > 6) line(prev, y - 1, x, y, c, 2);
        prev = x;
      }
    }
  }
  if (elf)
    for (const d of [-1, 1]) {
      poly(shade, 49 + d * 20, 47, 49 + d * 37, 35, 49 + d * 30, 53, 49 + d * 20, 58);
      line(49 + d * 22, 48, 49 + d * 35, 38, skin, 2);
    }
  if (fringe) {
    const part = 49 + (signature % 15) - 7;
    for (let i = 0; i < 5; i++) {
      const x = 34 + i * 7;
      const tip = 27 + ((signature >> (i * 3)) & 3);
      poly(tint(hair, -0.25), x - 5, 20, x + 6, 21, x + (x < part ? -4 : 4), tip + 2);
      poly(hair, x - 5, 18, x + 6, 19, x + (x < part ? -4 : 4), tip);
    }
    // Sweep each layer from the part towards the temples. The tips taper
    // above the brows and the shaded undersides separate adjacent locks.
    for (const d of [-1, 1]) {
      for (let layer = 0; layer < 5; layer++) {
        const length = 28 - layer * 3;
        const root = part + d * (layer - 3);
        const end = 49 + d * (26 - layer * 3);
        const tip = 38 - layer * 3 + ((signature >> (layer + 3)) & 3);
        const base = 7 + layer * 2;
        for (let i = 0; i <= length; i++) {
          const u = i / length;
          const x = root + (end - root) * Math.sin(u * 1.53);
          const y = base + (tip - base) * u * u;
          const w = Math.round((1 - u) * 7) + 1;
          box(x - w / 2, y - 2, w + 1, 4, tint(hair, -0.44));
          if (i < length - 1) box(x - w / 2, y - 3, w, 4, tint(hair, layer % 2 ? 0.04 : -0.08));
          if (u > 0.22 && u < 0.56 && layer % 2 === 0) box(x, y - 3, 2, 2, tint(hair, d > 0 ? 0.17 : 0.09));
        }
      }
    }
  }
  if (helmet) ctx.restore();
  if (index < 0 && !woman && !elf) {
    line(47, 45, 44, 54, shade);
    line(44, 55, 49, 56, rose);
    line(38, 51, 34, 59, shade);
    line(60, 51, 65, 57, shade);
    if (orc) {
      for (const x of [40, 57]) poly(light, x, 62, x + 2, 55, x + 4, 62);
    } else if (woodlord || king || dwarf || old || rnd(4) !== 0 || name === 'aragornii') {
      const end = woodlord ? 104 : king ? 84 : dwarf ? 108 : old ? 100 : 75 + rnd(16);
      // Fill the jaw beneath the strands so skin never shows through the beard.
      poly(tint(hair, -.33), 28, 54, 39, 61, 49, 64, 59, 61, 70, 54,
        65, end - 16, 49, end - 3, 33, end - 16);
      for (let k = -22; k <= 22; k++) {
        const start = 56 + Math.round(7 * Math.cos(k * 0.12)) + rnd(3);
        const length = Math.round(end - Math.abs(k) * 0.7) - rnd(4);
        line(49 + k, start, 49 + k * 0.65, length, tint(hair, (rnd(7) - 4) * 0.085), 3);
      }
      for (const d of [-1, 1]) {
        line(49, 56, 49 + d * 11, 59, tint(hair, -0.25), 4);
        line(49 + d * 11, 59, 49 + d * 16, 70, hair, 3);
        line(49 + d, 57, 49 + d * 10, 60, hair, 2);
        if (dwarf) {
          box(47 + d * 12, 84, 7, 5, gold);
          box(48 + d * 12, 85, 5, 1, light);
        }
      }
    }
  }
  // Draw over the centre of the moustache, keeping the tusks and corners intact.
  if (mouth && index < 0) {
    const y = old ? 62 : dwarf ? 59 : 60;
    const width = mouth === '3' ? 3 : mouth === '2' ? 6 : 5;
    const height = mouth === '1' ? 2 : 4;
    oval(49, y + 1, width, height, '#542333');
    oval(49, y + 1, width - 1, height - 1, '#210f21');
    if (mouth === '2') box(45, y - 1, 9, 2, '#fff0d4');
    if (height === 4) box(48, y + 3, 4, 1, '#d06969');
  }
  if (woodlord) {
    for (let i = 0; i < 38; i++) {
      const x = 21 + rnd(58);
      oval(x, 14 + Math.round(Math.abs(x - 50) * 0.5) - rnd(8), 4, 6, i % 4 ? hair : '#462c22');
    }
    for (const d of [-1, 1])
      for (let i = 0; i < 10; i++) {
        line(49 + d * (23 + i), 37, 49 + d * (21 + i), 69 + rnd(15), i % 3 ? hair : '#442c26', 3);
      }
  } else if (king) {
    for (let x = 22; x < 77; x++) {
      const y = 28 + Math.round(Math.cos((x - 49) * 0.094) * 3);
      box(x, y, 1, 6, '#803922');
      box(x, y, 1, 4, gold);
      if (x % 9 === 4) {
        poly(gold, x - 5, y, x, y - 10, x + 5, y);
        box(x, y - 4, 2, 2, light);
      }
    }
    poly('#9bd5ed', 45, 30, 49, 23, 53, 30, 49, 35);
  } else if (n === 22 || n === 25) {
    for (let j = 0; j < 6; j++) {
      const x = 48 + (j % 2 ? 3 : -3),
        y = 14 + j * 3;
      oval(x, y, 28, 7, j % 2 ? trim : cloth);
      line(x - 21, y + 5, x + 18, y - 3, gold);
    }
    gem(48, 27, 4);
  } else if (hood) {
    for (const d of [-1, 1]) {
      poly(
        tint(cloth, -0.55),
        49,
        3,
        49 + d * 27,
        12,
        49 + d * 40,
        46,
        49 + d * 44,
        79,
        49 + d * 25,
        67,
        49 + d * 19,
        32,
        49,
        19,
      );
      line(49, 18, 49 + d * 19, 31, trim, 2);
      line(49 + d * 19, 31, 49 + d * 27, 68, cloth, 2);
    }
  } else if (helmet) {
    const steel = dwarf ? '#bf7734' : n === 1 ? '#884d31' : '#697998';
    // Match the face transform while leaving the metal details on the pixel grid.
    const radius = Math.round(26 * broad);
    const rim = old ? 33 : dwarf ? 36 : 35;
    const edge = tint(steel, -.69);
    const brass = tint(gold, -.45);
    for (const d of [-1, 1]) {
      const side = (offset: number) => 49 + d * (radius + offset);
      // The inner edges turn in below the eyes, then follow the jaw.
      poly(edge, side(-8), rim, side(1), rim, side(1), 49, side(-6), 65, side(-13), 58, side(-9), 47);
      poly(steel, side(-7), rim, side(0), rim, side(0), 49, side(-6), 63, side(-12), 58, side(-8), 47);
      poly(tint(steel, -.35), side(-3), 36, side(0), 37, side(0), 49, side(-6), 63);
      line(side(-6), 38, side(-7), 48, gold);
      line(side(-7), 48, side(-10), 57, gold);
      line(side(-10), 57, side(-6), 61, brass);
      box(side(-4) - 1, 41, 3, 3, edge);
      box(side(-4), 41, 1, 2, light);
    }
    for (let x = -radius; x <= radius; x++) {
      const t = x / radius;
      const y = rim - Math.round((rim - 7) * Math.sqrt(1 - t * t));
      const bottom = rim + Math.round(5 * t * t);
      const shine = .3 * Math.cos((t - .33) * 5) - .12 * Math.abs(t);
      box(49 + x, y, 1, bottom - y + 2, edge);
      box(49 + x, y + 2, 1, bottom - y - 2, tint(steel, shine));
      box(49 + x, bottom - 4, 1, 5, brass);
      box(49 + x, bottom - 3, 1, 3, gold);
      box(49 + x, bottom - 3, 1, 1, light);
      if (x % 7 === 0) box(49 + x, bottom - 2, 1, 2, edge);
    }
    for (const d of [-1, 1]) {
      line(49 + d * 6, 10, 49 + d * 15, rim - 5, tint(steel, -.45));
      line(49 + d * 7, 11, 49 + d * 16, rim - 5, tint(steel, .26));
    }
    box(47, 7, 5, rim - 6, brass);
    box(48, 7, 3, rim - 6, gold);
    box(50, 8, 1, rim - 9, light);
    poly(brass, 44, rim - 2, 49, rim - 8, 54, rim - 2, 49, rim + 4);
    poly(gold, 45, rim - 2, 49, rim - 7, 53, rim - 2, 49, rim + 2);
    if (dwarf) gem(49, rim - 2, 3);
    else box(48, rim - 4, 3, 3, light);
  } else if (index < 0 && (elf || woman)) {
    // Diadem and earrings
    for (let d of [-1, 1]) {
      for (let j = 0; j <= 25; j++) {
        const y = 31 - Math.round(j * 0.43);
        box(49 + j * d, y, 1, 5, ink);
        box(49 + j * d, y + 1, 1, 2, gold);
        if (j % 5 === 0) box(49 + j * d, y, 2, 2, light);
      }
      line(49, 30, 49 + 13 * d, 15, gold);
      line(49 + 13 * d, 15, 49 + 12 * d, 23, light);
      if (woman) {
        line(49 + 22 * d, 52, 49 + 22 * d, 63, gold);
        gem(49 + 22 * d, 64, 2);
      }
    }
    gem(49, 31, 4);
    star(48, 29, 1);
  }
  // Embroidered mantle
  for (let d of [-1, 1]) {
    poly(tint(cloth, -0.36), 49, 99, 49 + d * 32, 71, 49 + d * 59, 91, 49 + d * 65, 112, 49, 112);
    for (let j = 0; j < 5; j++) line(49 + d * (6 + j * 5), 102, 49 + d * (30 + j * 4), 78 + j * 4, trim, 3);
    line(49, 98, 49 + d * 32, 71, ink, 5);
    line(49, 99, 49 + d * 32, 72, gold, 2);
    for (let j = 0; j < 7; j++) box(49 + 5 * d * j, 98 - Math.round(j * 4.2), 2, 2, light);
  }
  if (index < 0 && (dwarf || n === 1 || n === 23)) {
    for (const d of [-1, 1])
      for (let i = 0; i < 34; i++) {
        const x = 49 + d * (10 + i),
          y = 94 - i * 0.6 + rnd(5);
        line(x, y, x + d * 4, y + 8 + rnd(5), ['#543529', '#925631', '#c0884b', '#e6bd77'][rnd(4)]!, 2);
      }
  } else if (role === 'command' && index < 0) {
    for (const d of [-1, 1])
      for (let j = 0; j < 4; j++) {
        const x = 49 + d * (37 + j * 3),
          y = 82 + 6 * j;
        oval(x, y, 14, 6, ink);
        oval(x, y, 13, 5, j % 2 ? '#77859a' : '#536174');
        line(x - 9, y - 3, x + 7, y - 3, light);
      }
  }
  if (elf) {
    poly(gold, 49, 89, 55, 97, 48, 110, 43, 102);
    line(49, 92, 48, 107, cloth);
  } else if (woman || mage || index >= 0) gem(49, 101, 6);
  else {
    oval(49, 100, 7, 7, ink);
    oval(49, 100, 6, 6, gold);
    oval(49, 100, 4, 4, cloth);
    star(49, 100, 2);
  }
  if (index >= 0) {
    // A black cowl, fluted visor and a different crown silhouette for each lord.
    oval(49, 46, 35, 43, ink);
    for (const d of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const x = 49 + d * (23 + i * 3);
        line(49, 6 + i * 2, x, 35, tint(accent, -0.52 - i * 0.08), 3);
        line(x, 35, x + d * 6, 84, tint(accent, -0.64 - i * 0.06), 3);
      }
      const teeth = 2 + (index % 4);
      for (let j = 0; j < teeth; j++) {
        const x = 49 + d * (5 + Math.round((j * 23) / teeth)),
          y = 3 + ((index * 7 + j * 11) % 24);
        poly(tint(accent, -0.4), x - 6, 37, x + d * (index % 3) * 4, y, x + 6, 37);
        line(x + d * (index % 3) * 4, y, x, 36, accent);
      }
      poly(
        tint(accent, -0.43),
        49,
        34,
        49 + d * 28,
        28,
        49 + d * 20,
        44,
        49 + d * 23,
        69,
        49 + d * 8,
        79,
        49 + d * 14,
        49,
        49,
        44,
      );
      line(49, 42, 49 + d * 24, 34, accent, 2);
      line(49 + d * 6, 48, 49 + d * 14, 45, index === 4 ? '#252037' : '#ff421c', 2);
      if (index !== 4) box(49 + d * 10, 46, 2, 2, light);
      for (let j = 0; j < 3; j++) line(49 + d * (14 + j * 3), 53, 49 + d * (9 + j * 4), 76 - 4 * j, accent);
    }
    if (index === 0 || index === 2 || index === 8) {
      for (const d of [-1, 1]) {
        poly(ink, 49 + d * 22, 40, 49 + d * 41, 7, 49 + d * 35, 39, 49 + d * 24, 53);
        line(49 + d * 22, 40, 49 + d * 41, 7, accent, 2);
      }
    }
    poly(accent, 44, 40, 49, 27, 54, 40, 49, 59);
    gem(49, 35, 3);
  }
  ctx.restore();
  if (index >= 0) return canvas;
  if (mage) {
    // Raised hand and floating witchlight
    const y = 70;
    oval(91, y, 19, 19, '#9b37ff33');
    oval(91, y, 14, 14, '#a04aff55');
    poly(ink, 77, 112, 76, 97, 70, 88, 69, 80, 74, 81, 82, 88, 91, 88, 104, 75, 108, 76, 105, 92, 98, 101, 99, 112);
    poly(rose, 80, 111, 78, 97, 72, 88, 71, 82, 80, 90, 93, 89, 105, 77, 103, 91, 95, 101, 96, 112);
    poly('#e08cb7', 79, 91, 91, 89, 105, 77, 102, 85, 92, 95, 85, 97);
    for (let j = 0; j < 3; j++) {
      line(101 + j * 3, 80 + j, 90 + j * 3, 91 + j, rose, 2);
      line(101 + j * 3, 79 + j, 90 + j * 3, 90 + j, '#ffb3da');
    }
    line(71, 82, 79, 91, '#ffe0f4', 2);
    box(78, 103, 21, 9, ink);
    box(78, 104, 21, 2, gold);
    gem(88, 107, 3);
    for (let j = 0; j < 12; j++) {
      const a = 1.6 + j * 2.4,
        r = 11 + (j % 6);
      box(91 + Math.cos(a) * r, y + Math.sin(a) * r, 2, 2, j % 2 ? violet : '#ffebff');
    }
    oval(91, y, 9, 9, '#7440cf');
    oval(91, y, 8, 8, '#ce85ff');
    oval(91, y, 6, 6, '#8defff');
    oval(91, y, 4, 4, '#f8feff');
    star(91, y, 6);
    star(81, 55 + wind, 2);
  } else {
    const x = 91;
    if (dwarf || n === 1) {
      line(82, 111, 94, 57, '#452221', 5);
      line(83, 111, 95, 57, gold, 2);
      poly('#c6d9db', 91, 61, 108, 58, 107, 84, 89, 76, 80, 78, 80, 55);
      poly('#525371', 92, 65, 104, 61, 102, 79, 91, 73, 83, 74, 83, 59);
      gem(93, 68, 3);
    } else if (role === 'agent' || elf) {
      for (let i = 0; i < 3; i++) {
        line(x + i * 5, 59 + i * 4, x + i * 5 - 6, 110, '#ab7541', 2);
        line(x + i * 5, 59 + i * 4, x + i * 5 + 4, 50 + i * 4, light, 3);
      }
    } else if (role === 'emissary') {
      line(x, 109, x, 65, gold, 4);
      oval(x + 1, 60, 8, 8, gold);
      gem(x + 1, 60, 5);
    } else {
      poly(ink, 82, 112, 89, 55, 96, 39, 100, 58, 94, 112);
      poly('#7f90af', 84, 112, 90, 55, 96, 42, 98, 57, 92, 112);
      line(96, 45, 87, 111, '#e1faff', 2);
      line(76, 98, 104, 101, gold, 4);
      gem(90, 99, 4);
    }
  }
  return canvas;
}
