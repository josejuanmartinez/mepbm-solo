/**
 * The one ship drawing of the game's maps and battle scenes: the same hulls that sail in the
 * settlement paintings (`ship` in pixelArt/retro/kit.ts). It never draws water: the ground does.
 */
export type Hull = 'cog' | 'swan' | 'warship' | 'boat';
export interface Rig {
  /** Nation colours, dark to light. */
  flag: readonly [string, string, string];
  scale?: number;
  /** 0..3: swell, sail and oars. */
  phase?: number;
  /** Sail bound to the yard, oars shipped, no wake. */
  furled?: boolean;
  /** A tall standard for an army aboard. */
  standard?: boolean;
}

const INK = '#22131a';
const LOG = ['#2a1619', '#4a2620', '#6f3b27', '#985a33', '#c28348', '#e4b26a'];
const PALE = ['#4b4660', '#7d7a92', '#b1adb8', '#ddd6d0', '#fff6e0'];
const CLOTH = ['#6d5a5c', '#b09a88', '#e2d2b0', '#fff4d6'];
const GOLD = ['#a86c24', '#e0a63a', '#ffdf80'];

/** Paint a ship whose waterline is centred on (x, y), bow to the right. */
export function paintShip(ctx: CanvasRenderingContext2D, x: number, y: number, kind: Hull, rig: Rig): void {
  const { flag, scale = 1, phase = 0, furled = false } = rig;
  const box = (bx: number, by: number, w: number, h: number, c: string): void => {
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x + bx), Math.round(y + by), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  };
  const war = kind === 'warship', wood = kind === 'swan' ? PALE : LOG;
  const len = Math.round((kind === 'boat' ? 10 : 19) * scale), deep = Math.max(4, Math.round((kind === 'boat' ? 5 : 8) * scale));
  const lift = (i: number): number => Math.round((Math.abs(i) / len) ** 3 * (war ? 9 : 6) * scale);
  const breath = furled ? 0 : [0, .7, 1, .5][phase & 3]!;

  const mast = (mx: number, tall: number, half: number, high: number): void => {
    box(mx, -tall - deep + 2, 2, tall, INK);
    box(mx, -tall - deep + 2, 1, tall, LOG[3]!);
    const top = -tall - deep + 5;
    if (furled) {
      for (let i = -half; i <= half; i++) {
        const sag = Math.round(Math.sin((Math.abs(i) / half) * Math.PI) * 2);
        box(mx + i, top, 1, 5 + sag, INK);
        box(mx + i, top + 1, 1, 3 + sag, Math.abs(i) % 5 === 4 ? LOG[3]! : war ? flag[1] : i < 0 ? CLOTH[3]! : CLOTH[2]!);
      }
      return;
    }
    box(mx - half - 1, top - 1, half * 2 + 3, 2, INK);
    for (let j = 0; j < high; j++) {
      const belly = Math.round(Math.sin((j / high) * 3.1) * (2 + breath * 2));
      for (let i = -half; i < half; i++) {
        const v = i < -half * .3 ? 3 : i < half * .5 ? 2 : 1;
        // Warships carry broad stripes; merchants a coloured device on plain cloth.
        const mark = Math.abs(i + .5) + Math.abs(j - high * .48) < half * .5;
        box(mx + i + belly, top + 1 + j, 1, 1, i === -half || i === half - 1 || j === high - 1 ? INK
          : war ? (Math.floor((i + 40) / 4) % 2 ? flag[v > 2 ? 2 : v - 1]! : v > 1 ? CLOTH[v]! : CLOTH[1]!)
          : mark ? flag[v > 1 ? 1 : 0]! : CLOTH[v]!);
      }
    }
  };

  if (kind !== 'boat') {
    const tall = Math.round((war ? 27 : 30) * scale);
    if (war) mast(Math.round(11 * scale), Math.round(20 * scale), Math.round(6 * scale), Math.round(12 * scale));
    const mx = war ? -Math.round(5 * scale) : 0;
    mast(mx, tall, Math.round((war ? 9 : 12) * scale), Math.round((war ? 17 : 20) * scale));
    const long = Math.round((rig.standard ? 12 : 8) * scale), high = rig.standard ? Math.max(3, Math.round(6 * scale)) : 2;
    for (let i = 0; i < long; i++) {
      const wave = Math.round(Math.sin(i * .6 - phase * Math.PI / 2) * 1.1), h = Math.max(1, high - Math.floor(i / 4));
      if (rig.standard) box(mx + 1 + i, -tall - deep + wave - 1, 1, h + 2, INK);
      box(mx + 1 + i, -tall - deep + wave, 1, h, i % 6 > 3 ? flag[0] : flag[2]);
    }
  }
  // Clinker hull: lit gunwale, planks darkening to the keel, stem and stern swept up.
  for (let j = -1; j <= deep; j++) for (let i = -len - 1; i <= len + 1; i++) {
    const reach = len - j * 1.3;
    if (Math.abs(i) > reach + 1) continue;
    const edge = j === -1 || j === deep || Math.abs(i) > reach;
    box(i, j - lift(Math.min(len, Math.abs(i))) - deep, 1, 1, edge ? INK
      : j === 0 ? wood[wood.length - 1]! : j === 2 && kind !== 'boat' ? flag[1]
      : wood[Math.max(1, wood.length - 2 - Math.floor(j / 2) - (i > 0 ? 1 : 0))]!);
  }
  if (kind === 'swan') {
    const neck = -deep - lift(len);
    for (let j = 0; j < 9 * scale; j++) { box(len - 2 + j * .3, neck - j, 4, 1, INK); box(len - 1 + j * .3, neck - j, 2, 1, PALE[4]!); }
    const head = neck - Math.round(9 * scale);
    box(len, head - 2, 6, 4, INK); box(len + 1, head - 1, 4, 2, PALE[4]!); box(len + 5, head, 2, 1, GOLD[2]!);
  }
  if (war) {
    for (let j = 0; j < 7 * scale; j++) { box(len - 1 + j * .4, -deep - lift(len) - j, 4, 1, INK); box(len + j * .4, -deep - lift(len) - j, 2, 1, LOG[4]!); }
    box(len + 2, -deep - lift(len) - Math.round(7 * scale), 3, 2, GOLD[2]!);
    for (let i = -12; i <= 12; i += 6) {
      const sx = Math.round(i * scale), sy = -deep + 1;
      if (!furled) for (let j = 0; j < 7 * scale; j++) box(sx - j * (.35 + breath * .4), sy + 3 + j, 1, 1, LOG[5]!);
      box(sx - 2, sy - 2, 5, 5, INK); box(sx - 1, sy - 1, 3, 3, flag[1]); box(sx, sy, 1, 1, GOLD[2]!);
    }
  }
  if (kind === 'boat') {
    box(-3, -deep - 8, 5, 8, INK); box(-2, -deep - 7, 3, 2, '#d99a68'); box(-2, -deep - 5, 3, 4, flag[1]);
    for (let i = 0; i < 10; i++) box(1 + i, -deep - 3 - i * .5, 1, 1, LOG[5]!);
  }
  if (!furled) for (let i = 0; i < 7; i++) box(-len + 3 - i * 2 - (phase & 1), i % 2, 2, 1, i % 3 ? '#c1f3ea' : '#ecfffb');
}
