import type { Character, GameState } from '../../engine/types';
import { isArmyMove } from '../logic/orders';
import { motion as reduced } from '../logic/motion';
import { figure, FIGURE, type Motion } from '../map/figures';
import { riderAnchor, riderFigure } from '../map/riders';
import { heroCrest, shade, unitLook } from '../map/sprites';
import { bayer, rgb, type RGB } from '../pixelArt/retro/stage';

/** The header of an order card: the character carrying out the order, on a small pixel stage. */
const W = 160, H = 58, FOOT = 55, WORLD = 240, SHIFT = 66;
interface Set { sky: string; far: string; ground: string }
const sets: Record<string, Set> = {
  Movement: { sky: '#3f6fa8 #6fa0c4 #a9cbd0 #f0e6bc', far: '#4b6c7c #5f8468', ground: '#3a4a2a #6d7a3c #a89a58' },
  Military: { sky: '#3a2148 #7c3350 #c65a48 #f6b064', far: '#4a2844 #38203a', ground: '#2c1a22 #5a3828 #8d5c38' },
  Settlements: { sky: '#4a6aa4 #86a4c4 #d8c8b4 #ffe6ae', far: '#6a7a98 #577058', ground: '#38462a #667438 #9c9450' },
  Economy: { sky: '#6a3c4c #a85c48 #e0944c #ffd88c', far: '#7a4448 #5c343c', ground: '#38201e #744830 #b07c48' },
  Agents: { sky: '#080c20 #111a3a #1e2c56 #38487a', far: '#0c1128 #090c1c', ground: '#0a0d1c #1a2036 #303a58' },
  Administration: { sky: '#1c1220 #321e2e #4c2e36 #6c4640', far: '#281a28 #1e1420', ground: '#1e1018 #4a2420 #86432c' },
  Magic: { sky: '#0c0820 #22124a #44207a #7a3ca4', far: '#180e34 #100a24', ground: '#0e0a20 #281a4c #50347c' },
  Artifacts: { sky: '#0a1018 #14222c #1e3840 #2e5450', far: '#0e1a22 #0a1218', ground: '#0c1218 #22302e #46564a' },
  Hostages: { sky: '#0e0c12 #1c181e #2c262a #40363a', far: '#141016 #100c12', ground: '#0c0a0e #241e20 #443832' },
};
const backs = new Map<string, HTMLCanvasElement>();

function backdrop(section: string): HTMLCanvasElement {
  let canvas = backs.get(section);
  if (canvas) return canvas;
  const set = sets[section] ?? sets['Administration']!;
  const [sky, far, ground] = [set.sky, set.far, set.ground].map(r => r.split(' ').map(rgb)) as [RGB[], RGB[], RGB[]];
  canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!, image = ctx.createImageData(W, H);
  const step = (r: RGB[], v: number, x: number, y: number) => r[Math.max(0, Math.min(r.length - 1, Math.floor(v * r.length + (bayer(x, y) + .5) / 16 - .5)))]!;
  const indoors = section === 'Administration' || section === 'Hostages' || section === 'Artifacts';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = step(sky, y / 44, x, y);
    if (indoors) {
      // Courses of dressed stone.
      const row = Math.floor(y / 8), seam = y % 8 === 0 || (x + (row & 1) * 9) % 18 === 0;
      c = step(sky, .62 - Math.abs(x - 92) / 200 + (y % 8 === 1 ? .16 : 0) - (seam ? .4 : 0), x, y);
    } else {
      const a = 33 + Math.sin(x * .045) * 5 + Math.sin(x * .11 + 2) * 2, b = 40 + Math.sin(x * .07 + 1) * 3;
      if (section !== 'Movement' && y > a) c = far[0]!;
      if (section !== 'Movement' && y > b) c = far[1]!;
    }
    if (y > 47) c = step(ground, .95 - (y - 48) / 16 + Math.sin(x * .3 + y * 3) * .08, x, y);
    const p = (y * W + x) * 4;
    image.data[p] = c[0]; image.data[p + 1] = c[1]; image.data[p + 2] = c[2]; image.data[p + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  backs.set(section, canvas);
  return canvas;
}

type Box = (color: string, x: number, y: number, w: number, h: number) => void;
/** Ordered-dither glow, so light keeps to the pixel grid. */
function glow(box: Box, x: number, y: number, r: number, color: string) {
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    const v = 1 - Math.hypot(i, j) / r, px = Math.round(x + i), py = Math.round(y + j);
    if (v > 0 && v * 11 > bayer(px & 3, py & 3)) box(color, px, py, 1, 1);
  }
}
function flame(box: Box, x: number, y: number, t: number, s = 1) {
  for (let i = 0; i < 9 * s; i++) {
    const p = (i * .37 + t * 1.7) % 1;
    box(p > .6 ? '#e8501c' : p > .3 ? '#ffa030' : '#fff0a0', Math.round(x + Math.sin(i * 7 + t * 5) * (1 - p) * 2 * s), Math.round(y - p * 8 * s), p > .5 ? 1 : 2, 2);
  }
}

function props(section: string, code: string, box: Box, t: number, color: string, troop: (x: number, beat: number) => void) {
  const dark = shade(color, -.45), light = shade(color, .35), ink = '#160c18';
  const flag = (x: number, y: number, w: number, h: number, hang = false) => {
    for (let i = 0; i < w; i++) { const d = hang ? 0 : Math.round(Math.sin(t * 5 - i * .5) * i / w * 1.8); box(i % 5 === 1 ? light : i % 5 > 3 ? dark : color, x + i, y + d, 1, hang ? h + (Math.abs(i - w / 2) < 2 ? 3 : 0) : h); }
  };
  if (section === 'Movement') {
    // Two ranges and the verge slide past at different speeds.
    for (let x = 0; x < WORLD; x++) {
      const a = x + t * 7, b = x + t * 18, y = Math.round(31 - Math.abs(Math.sin(a * .035)) * 13 - Math.abs(Math.sin(a * .083)) * 4), z = Math.round(42 - Math.sin(b * .06) * 3 - Math.abs(Math.sin(b * .8)) * 3);
      box('#6b86a4', x, y, 1, 48 - y); if (y < 23) box('#eef2ea', x, y, 1, 24 - y - (x & 1)); box('#48704c', x, z, 1, 48 - z); box('#75955a', x, z, 1, 1);
      if (Math.floor(x + t * 46) % 23 === 0) box('#d9c784', x, 51 + (x % 4), 4, 1);
    }
    const post = 260 - (t * 46) % 330; box('#3b2218', post, 27, 3, 22); box('#8a5a34', post - 8, 29, 18, 5); box('#d9a860', post - 7, 30, 16, 1);
    if (code.includes('navy')) { box('#2c6d90', 0, 48, WORLD, 10); for (let i = 0; i < 26; i++) box('#9fd8dc', (i * 37 + 400 - Math.floor(t * 40)) % WORLD, 49 + i % 8, 6, 1); }
  } else if (section === 'Military') {
    for (const [x, s] of [[196, 17], [222, 13]] as const) { for (let j = 0; j < s; j++) { box(j % 5 ? '#c9a878' : '#a07c54', x - j * .8, 48 - s + j, j * .8, 1); box('#76523e', x, 48 - s + j, j * .8, 1); } box(ink, x - 2, 48 - s * .5, 3, s * .5); box('#efc46a', x, 44 - s, 1, 5); flag(x + 1, 43 - s, 8, 4); }
    for (let i = 0; i < 5; i++) troop(108 + i * 17, Math.floor(t * 9 + i) % 16);
    glow(box, 180, 44, 8 + Math.sin(t * 8), '#ff8a38'); flame(box, 180, 48, t);
  } else if (section === 'Settlements') {
    const raised = 6 + Math.floor(t * 1.2 % 5);
    for (const [x, y, w] of [[118, 16, 15], [196, 11, 17], [152, 25, 28]] as const) {
      for (let j = y; j < 48; j++) for (let i = 0; i < w; i++) { const seam = (j - y) % 5 === 0 || (i + Math.floor((j - y) / 5) * 4) % 8 === 0; box(seam ? '#7d6c70' : i < 3 ? '#fff0cc' : i > w - 5 ? '#9c8680' : '#d8c4a4', x + i, j, 1, 1); }
      for (let i = 0; i < w; i += 5) box('#e8d6b0', x + i, y - 3, 3, 3); box('#3c2a38', x + w / 2 - 1, y + 7, 3, 6);
    }
    box('#c0ac94', 133, 34, 63, 14); for (let i = 0; i < raised; i++) box('#efe0bc', 134 + i * 9, 30, 8, 4); box('#4b2a24', 160, 36, 11, 12);
    box('#6e4428', 184, 6, 2, 42); box('#6e4428', 158, 7, 34, 2); const drop = 11 + Math.abs(Math.sin(t * .9)) * 12; box('#2c1a1c', 163, 9, 1, drop); box('#f2e2bc', 159, 8 + drop, 9, 5);
    box(ink, 204, -2, 1, 12); flag(205, 0, 14, 7);
  } else if (section === 'Economy') {
    for (const [x, tint] of [[98, color], [162, '#c8943c']] as const) {
      box('#4a2a1c', x, 20, 2, 28); box('#4a2a1c', x + 48, 20, 2, 28); for (let i = 0; i < 52; i++) box(Math.floor(i / 6) & 1 ? '#fff0cc' : tint, x - 1 + i, 13, 1, 9 + (i % 6 > 0 && i % 6 < 5 ? 2 : 0));
      box('#7c4a2a', x, 36, 50, 12); box('#c08048', x, 35, 50, 2); for (let i = 0; i < 6; i++) { box(['#e8b63c', '#c8442c', '#7ea044'][i % 3]!, x + 5 + i * 7, 30, 5, 5); box('#fff0b0', x + 6 + i * 7, 31, 1, 1); }
    }
    for (const [x, n] of [[122, 5], [130, 8], [138, 3]] as const) for (let j = 0; j < n; j++) { box('#8c5a18', x, 53 - j * 2, 7, 2); box('#ffd758', x, 52 - j * 2, 7, 1); }
    const y = Math.abs(Math.sin(t * 2.6)) * 24, wide = Math.abs(Math.cos(t * 8)) * 5 + 1; box('#fff2a0', 134 - wide / 2, 32 - y + 4, wide, 5);
  } else if (section === 'Agents') {
    for (let i = 0; i < 26; i++) if (Math.sin(t * 2 + i * 3) > -.5) box('#c8d4f0', (i * 67) % WORLD, (i * 13) % 24, 1, 1);
    glow(box, 170, 12, 15, '#4a5c92'); for (let j = -8; j <= 8; j++) { const w = Math.sqrt(64 - j * j); box('#f4eccc', 170 - w, 12 + j, w * 2, 1); }
    for (const [x, y, w] of [[88, 23, 30], [122, 15, 24], [150, 27, 36], [190, 30, 50]] as const) { for (let j = 0; j < 9; j++) box('#1b2444', x + w / 2 - j * w / 16, y - 9 + j, j * w / 8, 1); box('#0c1024', x, y, w, 48 - y); box('#33416c', x, y, 1, 48 - y); }
    box('#ffc850', 132, 22, 4, 6); box('#ffc850', 162, 34, 4, 5); const lamp = 172 + Math.sin(t * .8) * 26; glow(box, lamp, 44, 13, '#c88430'); box('#fff0a0', lamp, 42, 2, 4); box('#080a14', lamp + 3, 32, 5, 16); box('#080a14', lamp + 4, 28, 4, 4);
  } else if (section === 'Magic') {
    for (let i = 0; i < 88; i++) { const a = i / 88 * Math.PI * 2, r = i % 11 ? 23 : 26; box(i % 3 ? '#a868f0' : '#ffd8ff', 154 + Math.cos(a + t * .5) * r, 27 + Math.sin(a + t * .5) * r * .85, 1, 1); }
    for (let k = 0; k < 3; k++) for (let i = 0; i < 24; i++) { const a = -t * .7 + k * Math.PI * 2 / 3, b = a + Math.PI * 2 / 3, f = i / 24; box('#7ee8ff', 154 + (Math.cos(a) * (1 - f) + Math.cos(b) * f) * 20, 27 + (Math.sin(a) * (1 - f) + Math.sin(b) * f) * 17, 1, 1); }
    glow(box, 154, 27, 8 + Math.sin(t * 3) * 2, '#d8a0ff'); box('#ffffff', 153, 26, 3, 3);
    for (let i = 0; i < 34; i++) { const p = (t * .35 + i * .137) % 1; box(i % 3 ? '#c888ff' : '#a0f4ff', 80 + (i * 53) % 150 + Math.sin(t + i) * 3, 52 - p * 50, 1, p < .5 ? 2 : 1); }
  } else if (section === 'Artifacts') {
    for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2 + t * .2; for (let r = 8; r < 40; r += 1) if (bayer((r * 3) & 3, k & 3) > r * .36) box('#e8d078', 154 + Math.cos(a) * r, 24 + Math.sin(a) * r * .7, 1, 1); }
    glow(box, 154, 24, 11 + Math.sin(t * 2) * 2, '#ffe080'); const y = 20 + Math.sin(t * 2) * 1.5;
    for (let a = 0; a < 40; a++) { const u = a / 40 * Math.PI * 2; box(Math.cos(u + t * 2) > .5 ? '#fffbe0' : '#e8a020', 154 + Math.cos(u) * 7, y + 4 + Math.sin(u) * 6, 2, 2); }
    box('#8a9488', 142, 36, 26, 3); box('#58645c', 146, 39, 18, 9); box('#38423e', 158, 39, 6, 9); box('#a4b0a0', 140, 47, 30, 2);
    for (let i = 0; i < 18; i++) { box('#d89c28', 176 + i * 2, 48 - Math.sin(i / 18 * Math.PI) * 7, 3, 9); if (Math.sin(t * 3 + i * 2) > .8) box('#ffffff', 177 + i * 2, 47 - Math.sin(i / 18 * Math.PI) * 7, 1, 1); }
  } else if (section === 'Hostages') {
    box('#08060a', 128, 8, 62, 40); glow(box, 159, 24, 17, '#2c3452'); box('#17131c', 153, 30, 12, 18); box('#6c5648', 155, 24, 8, 7); if (Math.sin(t * 1.3) < .96) { box('#f4eccc', 156, 27, 2, 1); box('#f4eccc', 160, 27, 2, 1); }
    for (let i = 0; i < 9; i++) { box('#8b8a94', 128 + i * 7.5, 6, 2, 42); box('#3c3a46', 130 + i * 7.5, 6, 1, 42); } box('#6c6a76', 126, 6, 66, 3); box('#6c6a76', 126, 33, 66, 2);
    for (const x of [108, 212]) { glow(box, x, 20, 12 + Math.sin(t * 9 + x), '#8a3c1c'); box('#54382c', x, 21, 2, 8); flame(box, x, 21, t + x); }
  } else {
    for (const x of [100, 148, 196]) { box('#d8a44c', x - 3, 3, 26, 2); flag(x, 5, 20, 24, true); box('#ffe49c', x + 7, 13, 6, 6); box(dark, x + 9, 15, 2, 2); }
    box('#3c1c16', 112, 40, 96, 8); box('#a8602c', 108, 37, 104, 3); box('#e09a50', 108, 37, 104, 1); box('#fff0cc', 136, 33, 26, 4); for (let i = 0; i < 4; i++) box('#8c6c54', 139 + i * 5, 34, 3, 1); box('#b42824', 158, 34, 4, 4);
    const q = Math.sin(t * 5) * 2; box('#ffffff', 146 + q, 25, 2, 9); box('#ccd8e8', 148 + q, 23, 2, 7);
    for (const x of [116, 202]) { box('#f4e4c0', x, 30, 3, 7); glow(box, x + 1, 27, 9 + Math.sin(t * 9 + x), '#c8742c'); flame(box, x + 1, 30, t + x, .5); }
  }
}

export function orderVignette(state: GameState, c: Character, section: string, code: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H; canvas.className = 'oe-vignette';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d')!;
  const color = state.nations[c.nationId]?.color ?? '#956139', look = unitLook(c.nationId, state.scenarioId, c), hero = heroCrest(look), base = hero?.coat ?? look;
  const troopLook = heroCrest(unitLook(c.nationId, state.scenarioId))?.coat ?? unitLook(c.nationId, state.scenarioId);
  const box: Box = (fill, x, y, w, h) => { ctx.fillStyle = fill; ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); };
  const mounted = isArmyMove(code) && !code.includes('navy') && base === 'rider';
  const kind: Motion['kind'] = section === 'Movement' ? 'walk' : section === 'Military' ? 'drill' : section === 'Agents' || section === 'Artifacts' ? 'idle' : 'speak';
  // Challenge: two fighters trade blows. Refuse Challenges: the character walks away from the challenger.
  const duel = code === 'challenge', refuse = code === 'refuse_challenges';
  const foe = state.nations[c.nationId]?.alliance === 'dark' ? 'guard' : 'east', foeColor = foe === 'guard' ? '#3f6fb0' : '#a83428';
  const paintDuel = (t: number) => {
    const step = Math.floor(t * 9), beat = step % 32, ours = beat < 16, close = Math.sin(((beat % 16) / 16) * Math.PI) * 5;
    for (const x of [8, 150]) { box('#54382c', x, 32, 2, 22); glow(box, x + 1, 28, 10 + Math.sin(t * 9 + x), '#c8742c'); flame(box, x, 32, t + x); }
    const fighter = (x: number, fill: string, coat: string, crest: typeof hero, strikes: boolean, left: boolean, walk = false) => {
      ctx.save();
      ctx.translate(Math.round(refuse ? x : x + (left ? -1 : 1) * (strikes ? close : -close / 2)), 0);
      if (left) ctx.scale(-1, 1);
      ctx.fillStyle = '#0a061066'; ctx.fillRect(-12, FOOT - 1, 27, 2);
      ctx.drawImage(figure(fill, coat, { kind: walk ? 'walk' : strikes ? 'drill' : 'idle', beat: step % (walk ? 8 : 16) }, .88, crest), Math.round(-FIGURE.ox * .88), Math.round(FOOT - FIGURE.oy * .88));
      ctx.restore();
    };
    if (refuse) {
      // The gauntlet lies where it was thrown; the challenger waves a weapon at our back.
      box('#160c18', 87, 50, 9, 5); box('#c9b28a', 88, 51, 5, 3); box('#fff0cc', 88, 51, 3, 1); box('#8c6c54', 93, 51, 2, 3);
      fighter(120, foeColor, foe, null, true, true);
      fighter(76 - (t * 15) % 98, color, base, hero, false, true, true);
      return;
    }
    fighter(56, color, base, hero, ours, false);
    fighter(104, foeColor, foe, null, !ours, true);
    const hit = beat % 16;
    if (hit > 6 && hit < 12) for (let i = 0; i < 12; i++) {
      const r = (hit - 5) * 2.2;
      box(i % 2 ? '#fffbd6' : '#ffb32a', 80 + (ours ? 5 : -5) + Math.cos(i * 2.4) * r, 30 + Math.sin(i * 2.4) * r, 2, 1);
    }
  };
  const paint = (t: number) => {
    ctx.drawImage(backdrop(section), 0, 0);
    if (duel || refuse) return paintDuel(t);
    ctx.save(); ctx.translate(-SHIFT, 0);
    props(section, code, box, t, color, (x, beat) => ctx.drawImage(figure(color, troopLook, { kind: 'drill', beat }, .56), x, 48 - FIGURE.oy * .56 | 0));
    ctx.restore();
    const motion: Motion = { kind, beat: Math.floor(t * 9) % (kind === 'walk' ? 8 : 16) };
    ctx.fillStyle = '#0a061066'; ctx.fillRect(mounted ? 14 : 22, FOOT - 1, mounted ? 42 : 27, 2);
    if (mounted) ctx.drawImage(riderFigure(color, motion), 34 - riderAnchor.ox, FOOT - riderAnchor.oy);
    else ctx.drawImage(figure(color, base, motion, .88, hero), Math.round(34 - FIGURE.ox * .88), Math.round(FOOT - FIGURE.oy * .88));
  };
  let last = 0, joined = false;
  const start = performance.now();
  const tick = (now: number) => {
    // The card is filled before it is attached; stop once it has come and gone.
    if (!canvas.isConnected) { if (joined || now - start > 4000) return; } else joined = true;
    if (joined && !reduced.matches && now - last > 105 && !document.hidden && canvas.offsetParent) { last = now; paint((now - start) / 1000 + 2); }
    requestAnimationFrame(tick);
  };
  paint(2);
  requestAnimationFrame(tick);
  return canvas;
}
