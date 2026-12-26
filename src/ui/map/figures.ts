import { drawUnit } from './vgaUnit';
import { createClay } from '../pixelArt/retro/sculpt';
import { rgb } from '../pixelArt/retro/stage';
import { expose } from '../pixelArt/retro/studio';
import { shade } from './sprites';

/**
 * Standing figures share one description across the map (k = 1)
 * and the council chamber (k > 1). Sixteen idle beats loop without a seam.
 */
export type Motion = { kind: 'idle' | 'walk' | 'drill' | 'still' | 'speak'; beat: number; stance?: Stance };
/** Fencing (minigames). Beats 0-3 hold the wind-up with a tremble, 4-7 carry it through. */
export type Stance = 'high' | 'low' | 'thrust' | 'guard' | 'parry';
/** Weapon angle (radians from upright, forward positive), grip from the centre line and the ground, squat (1 = upright), lean, shield forward. */
interface Fence { tilt: number; gx: number; gy: number; squat: number; lean: number; guard?: boolean }
function fence(stance: Stance, beat: number): Fence {
  const t = beat < 4 ? 0 : (beat - 3) / 4, shake = beat < 4 ? Math.sin(beat * Math.PI / 2) : 0, mix = (a: number, b: number) => a + (b - a) * t;
  switch (stance) {
    case 'high': return { tilt: mix(-.55, 1.5) + shake * .05, gx: mix(3, 21), gy: mix(47, 27) + shake * .8, squat: 1, lean: mix(-3, 6) };
    case 'low': return { tilt: mix(-1.95, -4.6) + shake * .05, gx: mix(-9, 20), gy: mix(16, 9) + shake * .6, squat: .8, lean: mix(4, 7) };
    case 'thrust': return { tilt: 1.5, gx: mix(-3, 26) + shake, gy: 29, squat: mix(.94, 1), lean: mix(-4, 7) };
    case 'parry': return { tilt: mix(.35, -.5) + shake * .04, gx: mix(7, 17), gy: mix(30, 33), squat: .98, lean: mix(-1, 3) };
    case 'guard': return { tilt: -.5, gx: -6, gy: 22, squat: .96, lean: 2, guard: true };
  }
}
type Head = 'helm' | 'winged' | 'crest' | 'turban' | 'veil' | 'hood' | 'bear' | 'wild' | 'circlet' | 'orc' | 'shade' | 'dwarf' | 'hat' | 'bare';
type Arm = 'spear' | 'axe' | 'bow' | 'sword' | 'staff' | 'scimitar' | 'glaive' | 'none';
export interface Look { mounted?: boolean; head: Head; arm: Arm; skin?: string; hair?: string; beard?: number; robe?: boolean; plate?: boolean; shield?: boolean; tall?: number; wide?: number; hunch?: number; long?: boolean; cloth?: string; heave?: number }

const FAIR = '#6b3030 #b86c4c #eaa878 #ffd7a6 #fff0cc', TAN = '#3b1a1c #74402c #a86440 #d3915c #f2bf86', DEEP = '#190b0d #35201a #5c3728 #8a583a #bd8456', GOLDEN = '#4a2420 #90583a #c98f5c #ecbd86 #ffe4b4', GREEN = '#1d2a1a #3e5428 #6b8038 #9aaa50 #ccd280';
const DARKHAIR = '#170e14 #33211f #573a2e #86604a', RED = '#3f1512 #7e2f18 #bd5522 #ee8c3c', BLOND = '#6e4822 #b98638 #ecc262 #fff0a4', WHITE = '#6d7488 #a9b0bf #dfe3e4 #ffffff', BROWN = '#23130f #4c2a1c #7c4a2c #ad7444';
const LOOKS: Record<string, Look> = {
  woodsman: { head: 'bear', arm: 'axe', hair: RED, beard: 7, wide: 1.12, heave: 1.2 },
  northman: { head: 'helm', arm: 'spear', hair: BLOND, beard: 5, shield: true, plate: true },
  rider: { head: 'crest', arm: 'spear', hair: BLOND, beard: 3, shield: true, plate: true },
  guard: { head: 'winged', arm: 'spear', hair: DARKHAIR, plate: true, shield: true },
  dwarf: { head: 'dwarf', arm: 'axe', hair: RED, beard: 12, tall: .74, wide: 1.28, plate: true, heave: 1.2 },
  elf: { head: 'circlet', arm: 'bow', hair: BLOND, tall: 1.06, wide: .88, heave: .7 },
  orc: { head: 'orc', arm: 'glaive', skin: GREEN, hair: DARKHAIR, plate: true, hunch: 3.5, wide: 1.15, tall: .92, heave: 1.9 },
  corsair: { head: 'turban', arm: 'scimitar', skin: TAN, hair: DARKHAIR, beard: 3 },
  desert: { head: 'veil', arm: 'scimitar', skin: DEEP, hair: DARKHAIR, robe: true },
  highlander: { head: 'wild', arm: 'axe', hair: BROWN, beard: 7, wide: 1.1 },
  ranger: { head: 'hood', arm: 'sword', hair: DARKHAIR, beard: 2 },
  east: { head: 'crest', arm: 'glaive', skin: GOLDEN, hair: DARKHAIR, plate: true, shield: true },
  wizard: { head: 'hat', arm: 'staff', hair: WHITE, beard: 12, robe: true, cloth: '#5c5868 #8f8c96 #bfbcb8 #e8e4d6 #ffffff #ffffff', heave: .7 },
  shade: { head: 'shade', arm: 'sword', robe: true, tall: 1.1, cloth: '#07060c #13111d #221f31 #353049 #514a68 #746c8c' },
};
export const HAIR = [DARKHAIR, BROWN, RED, BLOND, WHITE];
/** One person's departures from their people's usual dress. */
export interface Trait extends Partial<Look> { key: string }
const cache = new Map<string, HTMLCanvasElement>();
export const FIGURE = { w: 50, h: 74, ox: 21, oy: 69, hand: 36 };
/** Drawing width while a weapon is levelled: its point reaches far beyond the standing figure's edge. */
const LEVEL = 84;
/** Stances swing weapons wide, so their drawing is larger. */
export const FENCER = { w: 112, h: 104, ox: 52, oy: 92, hand: 67 };
export const armOf = (look: string): Arm => (LOOKS[look] ?? LOOKS['ranger']!).arm;

/** Cache each outfit and motion frame at its requested display scale. */
export function figure(color: string, look: string, motion: Motion, k = 1, crest: { color: string; art: readonly string[] } | null = null, banner = false, trait: Trait | null = null): HTMLCanvasElement {
  const id = [color, look, motion.kind, motion.beat, motion.stance, k, crest?.color, crest?.art.join("/"), banner, trait?.key].join('|');
  let canvas = cache.get(id);
  if (canvas) return canvas;
  const L: Look = { ...(LOOKS[look] ?? LOOKS['ranger']!), ...trait }, pose = motion.stance ? fence(motion.stance, motion.beat) : null, frame = pose ? FENCER : motion.kind === 'drill' ? { ...FIGURE, w: LEVEL } : FIGURE, W = Math.ceil(frame.w * k), H = Math.ceil(frame.h * k);
  // The fencing minigame has its own articulated attack and parry poses.
  if (!pose) {
    canvas = drawUnit(color, look, L, motion, k, crest, banner, W, H);
    if (cache.size > 2600) cache.clear();
    cache.set(id, canvas);
    return canvas;
  }
  const hairDark = (L.hair ?? DARKHAIR).split(' ')[0]!;
  const steel = look === 'orc' ? '#14121a #33303a #5a5558 #8b8478 #c6bca0' : look === 'east' ? '#260c16 #541a24 #8a2c2c #c25038 #f09a5c' : look === 'rider' ? '#2a3038 #56606a #8c98a0 #c4ccc8 #f6f4e4' : '#232c44 #4b5c7a #8095ac #bccbd4 #f2f8f6';
  // On a stage people have natural proportions and studio light; on the map, big heads and flat tones that read when tiny.
  const real = !pose && k !== 1 && k >= .8, HEAD = real ? .86 : 1.18, fine = real ? 2 : 1;
  const clay = createClay(W, H, {
    cloth: L.cloth ?? [-.8, -.6, -.36, -.12, .1, .36].map(f => shade(color, f)).join(' '), under: [-.82, -.66, -.46, -.26].map(f => shade(color, f)).join(' '),
    skin: L.skin ?? FAIR, hair: L.hair ?? DARKHAIR, steel, gold: '#5f2f14 #ae6a1c #eeb03a #ffe487 #fffbdc', leather: '#1c1014 #44251f #75442c #a96d40', wood: '#3f2219 #7f4d2e #bd8148',
    fur: '#24130f #51301f #855330 #b98048 #e2b478', blade: '#33405e #7387a4 #c0d2dc #ffffff', field: crest ? [-.6, -.3, 0, .3].map(f => shade(crest.color, f)).join(' ') : [-.6, -.3, 0, .3].map(f => shade(color, f)).join(' '),
    wrap: '#77706e #aaa295 #d8d1bd #fffbe8', dark: '#050408 #0a0810', gem: '#1c7f94 #3fd0d4 #b8fff0 #ffffff',
  }, fine);
  const wide = (L.wide ?? 1) * (real ? .91 : 1), tall = (L.tall ?? 1) * (pose?.squat ?? 1), cx = frame.ox, foot = frame.oy - 1;
  // Model space: x from the centre line, y up from the ground.
  const X = (x: number) => (cx + x) * k, LEG = real ? 1.26 : 1, Y = (y: number) => (foot - (y < 20 ? y * LEG : y + 20 * (LEG - 1)) * tall) * k;
  type M = Parameters<typeof clay.ball>[6];
  const ball = (x: number, y: number, rx: number, ry: number, z: number, m: M, rz = Math.min(rx, ry)) => clay.ball(X(x), Y(y), rx * k, ry * k, rz * k, z * k, m);
  const limb = (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number, z: number, m: M, z1 = z) => clay.limb(X(x0), Y(y0), r0 * k, X(x1), Y(y1), r1 * k, z * k, m, z1 * k);
  const panel = (x0: number, y0: number, w0: number, x1: number, y1: number, w1: number, z: number, m: M, folds = 0, roll = 3) => clay.panel(X(x0), Y(y0), w0 * k, X(x1), Y(y1), w1 * k, z * k, m, folds, roll * k);
  const turn = motion.beat / (motion.kind === 'walk' ? 8 : 16) * Math.PI * 2, idle = motion.kind === 'idle' || motion.kind === 'speak', heave = L.heave ?? 1;
  const walk = motion.kind === 'walk', drill = motion.kind === 'drill', speak = motion.kind === 'speak';
  const breath = idle ? Math.sin(turn) * .8 * heave : walk ? Math.abs(Math.sin(turn)) * 1.4 : 0;
  // The weight rolls from hip to hip while the shoulders counter it.
  const hip = idle ? Math.sin(turn + .8) * .9 : 0, lean = (idle ? -Math.sin(turn + .8) * .5 : walk ? 1.6 : 0) + (L.hunch ?? 0) + (pose?.lean ?? 0);
  const glance = idle ? [0, 0, 0, 0, 0, 0, 0, 0, 0, -1, -2.4, -3, -3, -2.4, -1, 0][motion.beat & 15]! * (speak ? .4 : 1) : 0;
  const gust = (y: number, a = 1) => (idle || drill ? Math.sin(turn + y) * 1.5 + 1 : walk ? 4 + Math.sin(turn * 2 + y) * 1.6 : .6) * a;
  // Drill: raise, level, thrust and recover.
  const aim = drill ? [.05, .15, .35, .6, .85, 1, 1.02, 1, 1.02, 1, .95, .75, .5, .3, .15, .05][motion.beat & 15]! : 0;
  const lunge = drill ? [0, 0, -1, -1.5, -1, 1, 4, 5, 4.5, 3, 2, 1, .5, 0, 0, 0][motion.beat & 15]! : 0;

  const shoulders = 34 + breath * .8, sw = 6.6 * wide, sx = lean + lunge * .6, waist = 23 + breath * .3;
  // Cloak: one straight fall of cloth from the shoulders.
  if (look !== 'dwarf' || crest) panel(sx - 1, shoulders + 1, 6 * wide, -3.5 - gust(1, 1.2), L.robe ? 3 : 8, 8.5 * wide, -8, look === 'woodsman' ? 'fur' : 'cloth', 3, 2.5);
  // Legs.
  for (const side of [-1, 1]) {
    const s = walk ? Math.sin(turn + (side > 0 ? 0 : Math.PI)) : 0, lift = walk ? Math.max(0, Math.cos(turn + (side > 0 ? 0 : Math.PI))) : 0;
    const hx = side * 3 * wide + hip + lunge * .3, fx = side * (4 + (drill ? 2 : pose ? 3.5 : 0)) * wide + s * 6 + (side > 0 ? lunge * .7 : 0), fy = 2 + lift * 4;
    const kx = (hx + fx) / 2 + 1 + s * 1.4, ky = 11 + lift * 2.5;
    limb(hx, 20, 3 * wide, kx, ky, 2.4, side > 0 ? 1 : -3, 'under'); limb(kx, ky - 1, 2.4, fx, fy + 2, 2.1, side > 0 ? 1.5 : -2.5, 'leather');
    limb(kx - 1.6, ky, 1.2, kx + 1.8, ky, 1.2, side > 0 ? 4 : 0, 'leather'); limb(fx - .4, fy - .4, 2, fx + 3.4, fy - .8, 1.5, side > 0 ? 3 : -1, 'leather');
  }
  // Coat, belt and chest.
  if (L.robe) panel(hip, waist + 1, 5.6 * wide, gust(0, .5) - .6 + (walk ? Math.sin(turn) * 1.6 : 0), 1.4, 10 * wide, 4, 'cloth', 4, 4);
  else panel(hip, waist + 1, 5.6 * wide, hip + gust(0, .3), 12.5, 8 * wide, 4, 'cloth', 3, 3.5);
  panel(sx, shoulders + 1.5, sw + .8, hip, waist - .5, 5.4 * wide, 3, L.plate ? 'steel' : 'cloth', 0, 5);
  if (L.plate) { panel(sx + .4, shoulders + 1.5, 3.4, hip + .4, waist - 9, 3.4, 8, 'cloth', 0, 1.4); }
  else { limb(sx - 5, shoulders, 1.2, hip + 5, waist + 1, 1.2, 9.5, 'leather'); if (look === 'woodsman' || look === 'highlander') for (const d of [-1, 1]) ball(sx + d * 5.6 * wide, shoulders + 1, 4.6, 3.6, 5, 'fur'); }
  limb(hip - 5.4 * wide, waist, 1.4, hip + 5.4 * wide, waist, 1.4, 9, 'leather'); ball(hip + .6, waist, 1.8, 1.7, 11, 'gold');
  for (const d of [-1, 1]) if (!L.robe) ball(sx + d * sw * 1.02, shoulders - .6, 3.3 * wide, 3, 6, L.plate ? 'steel' : 'cloth', 2.4);
  // Head and headgear. Heads are modelled a little larger than life, so a face reads at map size.
  const hx = sx * 1.25 + .8 + glance * .3, hy = 43.5 + breath, f = glance;
  limb(sx, shoulders, 3, hx, hy - 4, 2.8, 3, 'skin');
  const head = L.head;
  const px = hx, py = hy - 5, HX = (x: number) => px + (x - px) * HEAD, HY = (y: number) => py + (y - py) * HEAD;
  const [bodyBall, bodyLimb] = [ball, limb];
  {
  const ball: typeof bodyBall = (x, y, rx, ry, z, m, rz = Math.min(rx, ry)) => bodyBall(HX(x), HY(y), rx * HEAD, ry * HEAD, z, m, rz * HEAD);
  const limb: typeof bodyLimb = (x0, y0, r0, x1, y1, r1, z, m, z1) => bodyLimb(HX(x0), HY(y0), r0 * HEAD, HX(x1), HY(y1), r1 * HEAD, z, m, z1);
  if (L.long) for (const d of [-1, 1]) limb(hx - 1 + d * 5.4, hy + 2, 2.2, hx - 1.6 + d * 5.8 - gust(d, .5), hy - 12, 1.7, d < 0 ? 8.5 : 2.5, 'hair');
  if (head !== 'shade') {
    ball(hx, hy, 5.7, 6.2 / tall, 5, 'skin', 6); ball(hx + 3.4 + f, hy - 1.2, 1.4, 1.5, 10, 'skin');
    ball(hx - 1.2, hy + 1.2, 6.3, 6.4 / tall, 1.6, 'hair', 5.5);
  }
  if (L.beard) {
    const n = L.beard / tall, sway = gust(2, .25);
    limb(hx + 1.6 + f * .7, hy - 3.8, 3.5, hx + 1.4 - sway, hy - 4 - n, L.beard > 6 ? 2.4 : 2.2, 9, 'hair');
    limb(hx + .5 + f, hy - 2.6, 1.1, hx + 5 + f, hy - 2.9, 1, 11.6, 'hair'); limb(hx - 4.6, hy, 1.7, hx - 2.4 + f * .5, hy - 5, 2, 9, 'hair');
  }
  const rim = (y: number, m: M) => limb(hx - 5.8, y, 1.1, hx + 5.6, y, 1.1, 11, m);
  if (head === 'helm' || head === 'winged' || head === 'crest' || head === 'dwarf') {
    ball(hx - .4, hy + 4.4, 6.7, 5.2 / tall, 6.5, 'steel', 6); limb(hx - .2, hy + 7, 2.4, hx - .2, hy + 11, .8, 9, 'steel'); rim(hy + 3.7, 'gold');
    limb(hx - 5.6, hy + 2, 1.8, hx - 4.6, hy - 4, 1.4, 9.5, 'steel');
    if (head === 'winged') for (const d of [-1, 1]) for (let i = 0; i < 3; i++) limb(hx + d * 6, hy + 2.5 - i, 1.4, hx + d * (8.6 + i * .9), hy + 11 - i * 2.6, .8, d < 0 ? 12 : 4, 'blade');
    if (head === 'crest') { limb(hx + 2, hy + 9.6, 1.6, hx - 4, hy + 10.4, 2.1, 11, look === 'east' ? 'field' : 'hair'); limb(hx - 4, hy + 10.4, 2.1, hx - 9 - gust(0, .8), hy + 3 + gust(2, .5), 1.1, 11, look === 'east' ? 'field' : 'hair'); }
    if (head === 'dwarf') limb(hx, hy + 9.6, 1.4, hx + .4, hy + 5, 1.2, 12.5, 'gold');
  } else if (head === 'turban' || head === 'veil') {
    for (let i = 0; i < 3; i++) limb(hx - 5.4 + i, hy + 3.8 + i * 2.1, 2.1, hx + 5 - i, hy + 5 + i * 1.7, 2.1, 9 - i, 'wrap');
    ball(hx + 2, hy + 6.8, 1.5, 1.6, 12.5, 'gem'); limb(hx - 5, hy + 3, 1.9, hx - 7 - gust(1, .7), hy - 8, 1.4, 5, 'wrap');
    if (head === 'veil') limb(hx - 3, hy - 4.6, 2.6, hx + 3 + f, hy - 4.8, 2.5, 9.6, 'under');
  } else if (head === 'hood') {
    limb(hx - 4.6, hy - 5, 3.2, hx - 4.6, hy + 3, 3.3, 7.5, 'cloth'); limb(hx - 4.6, hy + 3, 3.3, hx + .5, hy + 7.4, 3, 7.5, 'cloth'); limb(hx + .5, hy + 7.4, 3, hx + 5.4, hy + 3.6, 2, 8, 'cloth');
    limb(hx + 5.6, hy + 3.4, 1.5, hx + 6, hy - 3, 1.5, 3, 'cloth'); limb(hx - 3, hy - 6.6, 3.2, hx + 5, hy - 7, 2.7, 8.5, 'cloth'); limb(hx - 2, hy + 7.6, 2.4, hx - 7.5 - gust(0, .3), hy + 6, 1.4, 6, 'cloth');
  } else if (head === 'bear') {
    ball(hx - 1, hy + 6, 7.6, 4.8, 6, 'fur', 6); ball(hx + 3.6, hy + 5.6, 3.6, 2.3, 11, 'fur'); ball(hx + 6.2, hy + 5.8, 1.3, 1.2, 14, 'dark');
    for (const d of [-5.6, 2]) ball(hx + d, hy + 9.4, 2.3, 2.3, 7, 'fur'); limb(hx - 6, hy + 2, 3, hx - 7, hy - 8, 3.2, 5, 'fur');
    ball(hx + 2.4, hy + 7.6, .9, .9, 14.4, 'gold');
  } else if (head === 'wild') {
    for (let i = 0; i < 6; i++) limb(hx - 4 + i * 1.7, hy + 5, 2.3, hx - 8 + i * 3 - gust(i, .35), hy + 8.4 - Math.abs(i - 2.5) * .7, 1.1, 7, 'hair');
    limb(hx - 5, hy + 3, 2.4, hx - 7.6 - gust(1, .7), hy - 8, 1.7, 5, 'hair'); rim(hy + 3, 'cloth'); limb(hx - 5.6, hy + 3, 1.2, hx - 10 - gust(0, .8), hy - .5, .9, 11, 'cloth');
  } else if (head === 'circlet') {
    ball(hx - .4, hy + 3.2, 6.4, 4.8, 6, 'hair', 5.4); for (let i = 0; i < 3; i++) limb(hx - 5.2 + i * .7, hy + 1, 2, hx - 7 - i - gust(i, .8), hy - 12 + i * 2, 1.4, 6 - i, 'hair');
    limb(hx + 5.2, hy + 1, 1.2, hx + 5.6, hy - 7, 1, 4, 'hair'); limb(hx - 3, hy - .4, 1.5, hx - 7, hy + 2.8, .6, 11.6, 'skin'); rim(hy + 3.4, 'gold'); ball(hx + 2.4 + f * .6, hy + 4, 1.4, 1.5, 13, 'gem');
  } else if (head === 'orc') {
    ball(hx + 2.6, hy - 3, 4.6, 3.4, 8, 'skin'); for (const d of [-1, 1]) limb(hx + d * 4.6, hy, 1.9, hx + d * 11, hy + 3.4 + Math.sin(turn * 2) * (idle ? .5 : 0), .6, d < 0 ? 9 : 3, 'skin');
    ball(hx, hy + 4, 6.7, 4.4, 6.5, 'steel', 5); rim(hy + 2.6, 'field'); for (let i = -1; i <= 1; i++) limb(hx + i * 4, hy + 6.8, 1.3, hx + i * 5.6, hy + 11.4 - Math.abs(i), .5, 9, 'steel');
  } else if (head === 'bare') {
    ball(hx - .6, hy + 4.6, 6.5, 4.4, 6, 'hair', 5.2); limb(hx - 2, hy + 8, 2, hx + 4.8, hy + 5.8, 1.5, 9.5, 'hair'); limb(hx - 3, hy + 6.8, 1.7, hx - 5, hy + 2.6, 1.3, 10.5, 'hair'); limb(hx - 5, hy + 2, 2.3, hx - 6 - gust(1, .3), hy - 6.5, 1.8, 7, 'hair'); limb(hx + 5.4, hy + 3, 1.2, hx + 5.6, hy - 3, 1, 3, 'hair');
  } else if (head === 'hat') {
    limb(hx - 9.5, hy + 3, 1.7, hx + 9, hy + 3.4, 1.7, 8.5, 'cloth'); limb(hx, hy + 4, 5.8, hx - 1, hy + 10, 3.2, 6, 'cloth'); limb(hx - 1, hy + 10, 3.1, hx - 6, hy + 14.5, .8, 7, 'cloth');
    limb(hx - 5, hy + 4.8, .9, hx + 5, hy + 5.2, .9, 13, 'gem'); limb(hx - 4.8, hy, 2, hx - 6, hy - 9, 1.8, 5, 'hair');
  } else {
    // The cowl holds nothing but two coals.
    ball(hx - .6, hy + 1, 7.4, 8.2, 3, 'cloth', 6); limb(hx - 2, hy + 7, 3.4, hx - 6, hy + 10, 1, 5, 'cloth'); limb(hx - 4, hy - 7, 4, hx + 4, hy - 7, 3.6, 5, 'cloth');
    ball(hx + 2.4 + f * .5, hy - .2, 4.4, 5.4, 9.5, 'dark', .4);
    for (let i = -2; i <= 2; i++) limb(hx + i * 2.4, hy + 7.5 - Math.abs(i) * .5, .9, hx + i * 3.1, hy + 12.5 - Math.abs(i) * 1.4, .4, 10, 'steel');
  }
  }
  // Weapon and near arm, turning together about the grip.
  const tilt = pose ? pose.tilt : (idle ? Math.sin(turn - .5) * .035 : walk ? Math.sin(turn) * .07 : 0) + aim * 1.42 + (L.hunch ? .08 : 0);
  const gx = pose ? pose.gx : FIGURE.hand - cx + (banner ? 0 : (wide - 1) * 6 + lunge * 1.4 - (speak ? 1 : 0)), gy = pose ? pose.gy : (25 + breath * .7 + aim * 3), vx = Math.sin(tilt), vy = Math.cos(tilt) / tall;
  const along = (d: number, side = 0): [number, number] => [gx + vx * d + Math.cos(tilt) * side, gy + vy * d - Math.sin(tilt) * side / tall];
  const rod = (a: number, b: number, r: number, m: M, r1 = r, z = 12) => { const p = along(a), q = along(b); limb(p[0], p[1], r, q[0], q[1], r1, z, m); };
  const edge = (a: number, sa: number, b: number, sb: number, r: number, m: M, r1 = r, z = 13) => { const p = along(a, sa), q = along(b, sb); limb(p[0], p[1], r, q[0], q[1], r1, z, m); };
  if (banner) { /* standardBearer() draws the pole, through this same grip. */ }
  else if (L.arm === 'none') { /* Hands rest on the table. */ }
  else if (L.arm === 'spear') { rod(-22, 21, .9, 'wood'); rod(20, 23, 2, 'blade', 1.8, 13); rod(23, 28, 1.8, 'blade', .4, 13); rod(18, 19.5, 1.5, 'gold'); }
  else if (L.arm === 'axe') { rod(-18, 17, 1, 'wood'); for (let i = 0; i <= 8; i++) { const u = i / 8, half = 2.2 + u * u * 5; edge(12 - half, 1 + u * 6.5, 12 + half * .9, 1 + u * 6.5, .9, 'blade', .9, 13 + (i === 8 ? -.6 : u * .5)); } edge(12, -1, 12, -5, 1.6, 'blade', .5); rod(15, 18, 1.4, 'gold'); }
  else if (L.arm === 'bow') { for (let i = -8; i < 8; i++) { const a = i / 8, b = (i + 1) / 8; edge(a * 19, 4 * (1 - a * a) - 1, b * 19, 4 * (1 - b * b) - 1, 1.1, i === -8 || i === 7 ? 'gold' : 'wood'); } edge(-19, -1, 19, -1, .45, 'wrap'); }
  else if (L.arm === 'staff') { rod(-22, 20, 1.1, 'wood'); for (const d of [-1, 1]) edge(19, 0, 24, d * 3, 1, 'wood', .8); const p = along(24.4); ball(p[0], p[1], 2.7, 2.7, 13, 'gem'); }
  else if (L.arm === 'glaive') { rod(-22, 15, 1, 'wood'); for (let i = 0; i < 6; i++) edge(14 + i * 2, i * i * .12, 16 + i * 2, (i + 1) ** 2 * .12, 2.3 - i * .25, 'blade'); edge(15, -1, 17, -4, 1.1, 'blade', .4); }
  else { const curve = L.arm === 'scimitar' ? .05 : 0; for (let i = 0; i < 10; i++) edge(4 + i * 2, i * i * curve, 6 + i * 2, (i + 1) ** 2 * curve, 1.7 - i * .06, look === 'shade' ? 'steel' : 'blade'); edge(3, -3.4, 3, 3.4, 1.1, 'gold'); rod(-4, 2, 1.1, 'leather'); const p = along(-5); ball(p[0], p[1], 1.5, 1.5, 13, 'gold'); }
  const elbow: readonly [number, number] = pose ? [(sx + sw + gx) / 2 + 1, (shoulders + gy) / 2 - 2] : [sx + sw + 2.5, 27 + breath * .5];
  limb(sx + sw, shoulders - 1, 3, elbow[0], elbow[1], 2.7, 8, 'cloth'); limb(elbow[0], elbow[1], 2.5, gx - .8, gy, 2, 10, L.plate ? 'steel' : 'leather', 13); ball(gx, gy, 2.2, 2.1, 14, 'skin');
  // Off hand: shield, open palm when speaking, or thumb in the belt.
  const ax = sx - sw;
  if (speak) {
    // An open hand, palm up and fingers together, that marks the words with a slow lift.
    const g = Math.sin(turn), ex = ax - 4, px = ax - 7.6 - g * .5, py = 29.5 + g * 1.4;
    limb(ax, shoulders - 1, 3, ex, 27, 2.7, 9, 'cloth'); limb(ex, 27, 2.6, px, py, 1.9, 11, 'cloth', 13); limb(px - .6, py + .6, 1.9, px - 3, py + 1.8, 1.7, 14, 'skin'); limb(px - 3, py + 1.8, 1.6, px - 5.4, py + 3, .8, 14, 'skin'); limb(px - .6, py + 1.6, 1, px - 1.6, py + 3.9, .7, 15, 'skin');
  } else if ((L.shield || crest) && L.arm !== 'bow') {
    const qx = pose?.guard ? sx + sw + 6 : ax - 1.5, qy = pose?.guard ? 28 : 23 + breath * .6;
    if (pose?.guard) limb(sx, shoulders - 2, 2.8, qx, qy, 2.4, 11, 'cloth');
    ball(qx, qy, 7.6, 7.8 / tall, 13, 'gold', 3); ball(qx, qy, 6.4, 6.6 / tall, 14.4, 'field', 3); if (!crest) { ball(qx, qy, 2.1, 2.1 / tall, 17, 'gold'); for (const a of [.8, 2.4, 3.9, 5.5]) ball(qx + Math.cos(a) * 4.8, qy + Math.sin(a) * 4.8, .8, .8, 16.5, 'gold'); }
  } else {
    limb(ax, shoulders - 1, 3, ax - 2.6, 26, 2.6, 9, 'cloth'); limb(ax - 2.6, 26, 2.4, ax + 2, waist + .5, 1.9, 11, L.plate ? 'steel' : 'leather'); ball(ax + 2.6, waist + .4, 2, 1.9, 12.6, 'skin');
  }
  const art = real ? expose(clay, fine, [color, look, L.head, L.arm, crest?.color, trait?.key, banner].join('|')).art : clay.fire({ crease: 2.6 * k, ink: '#140c14', relief: .8, cel: true, tweak: (_x, _y, m) => m === 'skin' ? .2 : m === 'hair' ? .08 : 0 });
  canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  if (k === 1 && !walk) {
    // Owner's colours on a small enamelled base.
    const slab = (rx: number, y: number, c: string) => { ctx.fillStyle = c; for (let j = -3; j <= 3; j++) { const w = Math.round(rx * Math.sqrt(1 - (j / 3.6) ** 2)); ctx.fillRect(cx - w, y + j, w * 2, 1); } };
    const g = foot; slab(14, g + 2, '#160e14'); slab(13, g + 1, shade(color, -.35)); slab(13, g, color); slab(11, g, shade(color, .4)); slab(10, g, '#6f6a48'); slab(9, g, '#8d8a58');
  } else if (k === 1) { ctx.fillStyle = '#170f1866'; ctx.fillRect(cx - 11, foot, 22, 3); ctx.fillRect(cx - 14, foot + 1, 28, 1); }
  const image = ctx.getImageData(0, 0, W, H), on = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && !!art[y * W + x];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = art[y * W + x] ?? (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1) ? rgb('#160d16') : null);
    if (c) image.data.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
  }
  ctx.putImageData(image, 0, 0);
  const box = (x: number, y: number, w: number, h: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(Math.round(X(x)), Math.round(Y(y)), Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))); };
  const blink = idle && (motion.beat === 6), eye = hy + .7;
  // Face marks sit on the enlarged head: position scales about the same pivot as the clay.
  const mark = (x: number, y: number, w: number, h: number, c: string) => box(HX(x), HY(y), w * HEAD, h * HEAD, c);
  if (look === 'shade') { const glow = idle ? .75 + Math.sin(turn) * .25 : 1; for (const e of [.2, 4]) { ctx.globalAlpha = .4 * glow; mark(hx + e + f * .5 - .7, eye + 1, 2.6, 2.4, '#ff3a18'); ctx.globalAlpha = 1; mark(hx + e + f * .5, eye + .3, 1.2, 1, glow > .8 ? '#ffe28a' : '#ff8038'); } }
  else {
    const orc = look === 'orc', detailed = k > 1.3, brow = orc ? '#1c2412' : look === 'wizard' ? '#c9ccd0' : hairDark;
    for (const e of [-.3, 4]) {
      const ex = hx + e + f;
      if (blink) { mark(ex, eye - .2, 2, .7, '#5a2a24'); continue; }
      if (detailed) {
        // Lid, white, iris.
        mark(ex - .2, eye + 1.5, 2.4, .6, '#4a2420'); mark(ex, eye + 1.1, 2, 1.6, orc ? '#ffd23c' : '#fffaf0'); mark(ex + 1, eye + 1.1, .9, 1.6, orc ? '#7a1408' : '#1c2238');
      } else mark(ex + .3, eye + 1, 1.3, 2, orc ? '#ffd23c' : '#1a0f18');
      if (k > .8) mark(ex - .5, eye + 2.9, 2.8, .8, brow);
    }
    if (orc) { mark(hx + .4 + f, hy - 3.6, 5.4, .9, '#2a0f12'); mark(hx + .2 + f, hy - 2.4, 1.1, 1.9, '#fff3cc'); mark(hx + 5 + f, hy - 2.4, 1.1, 1.9, '#fff3cc'); }
    else if (head !== 'veil') {
      const open = speak && motion.beat % 3 > 0, lip = L.beard ? 0 : .5;
      mark(hx + 1.2 + f, hy - 3.3 + lip, 3, open ? 1.7 : .8, detailed ? '#8a2c30' : '#a8483c');
      // A bare chin shows the lower lip.
      if (!L.beard && detailed && !open) mark(hx + 1.7 + f, hy - 4.1 + lip, 2, .5, L.long ? '#d0585c' : '#b8604c');
    }
  }
  if (crest && !speak) crest.art.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const c = ({ v: '#f4f8f4', g: '#ffd66e', m: '#93a6b8', x: '#1a1018', b: '#ffe9a0', a: '#c98f2c', s: '#fff4c4' } as Record<string, string>)[row[i]!]; if (c) box(ax - 1.5 - 4.5 + i, 23 + breath * .6 + (4.5 - j) / tall, 1, 1 / tall, c); } });
  if (cache.size > 2600) cache.clear();
  cache.set(id, canvas);
  return canvas;
}
