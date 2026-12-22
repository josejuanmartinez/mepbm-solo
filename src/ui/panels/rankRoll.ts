/** Skill gains as small tumbling dice, rolling on a loop: they land on what was gained, and the new rank lights up. */
import type { RankKind } from '../../engine/types';
import { motion } from '../logic/motion';
import { diceFor, type RankGain } from '../logic/rankGains';
import { bayer } from '../pixelArt/retro/stage';
import { shade } from '../map/sprites';
import { h } from './dom';
import { RANK_TITLES, rankSymbol } from './widgets';

const DIE = 46, H = 54, ROLL_S = 1.25, REST_S = 2.6, FRAME_MS = 45;
const COLORS: Record<RankKind, string> = { command: '#c8402c', agent: '#4a5878', emissary: '#3c8a4c', mage: '#7a48c0' };
type V = [number, number, number];
/** Pips on the 3x3 grid of a face. */
const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};
const smooth = (t: number) => 1 - (1 - t) ** 3;

/** A cube, traced per pixel: `spin` turns it, 0 = the result faces the viewer. */
function drawDie(ctx: CanvasRenderingContext2D, face: number, cx: number, cy: number, spin: number, color: string, flash: number) {
  const ax = 0.42 + spin * 1.7, ay = -0.5 + spin * 2.3, az = spin * 1.1, S = 13.5;
  const turn = ([x, y, z]: V): V => {
    [x, y] = [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az)];
    [x, z] = [x * Math.cos(ay) + z * Math.sin(ay), z * Math.cos(ay) - x * Math.sin(ay)];
    [y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)];
    return [x, y, z];
  };
  // Opposite faces add to seven; the result is on the front (+z).
  const side = face === 1 || face === 6 ? 2 : 1, up = [1, 2, 3].find((n) => n !== side && n !== face && n !== 7 - face)!;
  const faces: { n: number; at: V; u: V; v: V }[] = [
    { n: face, at: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] }, { n: 7 - face, at: [0, 0, -1], u: [1, 0, 0], v: [0, 1, 0] },
    { n: side, at: [1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] }, { n: 7 - side, at: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
    { n: up, at: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] }, { n: 7 - up, at: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  ];
  const seen = faces.map((f) => ({ n: f.n, at: turn(f.at), u: turn(f.u), v: turn(f.v) })).filter((f) => f.at[2] > 0.02);
  for (let y = -25; y <= 25; y++) for (let x = -25; x <= 25; x++) for (const f of seen) {
    // Solve the screen point for its place (a, b) on this face.
    const px = x / S - f.at[0], py = y / S - f.at[1], det = f.u[0] * f.v[1] - f.u[1] * f.v[0];
    if (Math.abs(det) < 0.03) continue;
    const a = (px * f.v[1] - py * f.v[0]) / det, b = (f.u[0] * py - f.u[1] * px) / det, m = Math.max(Math.abs(a), Math.abs(b));
    if (m > 1) continue;
    const light = f.at[2] * 0.55 - f.at[1] * 0.5 - f.at[0] * 0.25 - (a + b) * 0.06, step = Math.round(light * 3 + (bayer((x + 64) & 3, (y + 64) & 3) / 16 - 0.5) * 0.7);
    const pip = PIPS[f.n]!.some(([i, j]) => Math.hypot(a - i * 0.52, b - j * 0.52) < 0.2);
    ctx.fillStyle = m > 0.93 ? '#1a0f16' : pip ? '#fff6d8' : m > 0.82 ? shade(color, 0.42) : shade(color, Math.max(-0.5, Math.min(0.55, step * 0.17 - 0.12 + flash * 0.5)));
    ctx.fillRect(Math.round(cx) + x, Math.round(cy) + y, 1, 1);
    break;
  }
}

function dice(faces: number[], color: string, landed: () => void): HTMLCanvasElement {
  const canvas = h('canvas', 'rank-dice'), W = DIE * faces.length + 6;
  canvas.width = W; canvas.height = H; canvas.setAttribute('aria-hidden', 'true');
  canvas.style.aspectRatio = `${W}/${H}`;
  const ctx = canvas.getContext('2d')!;
  let done = false;
  const paint = (t: number) => {
    ctx.clearRect(0, 0, W, H);
    faces.forEach((face, i) => {
      const p = Math.max(0, Math.min(1, (t - i * 0.14) / ROLL_S)), k = smooth(p), rest = 3 + DIE * (i + 0.5);
      // Thrown in from the left; each bounce is lower than the last.
      const x = rest - (1 - k) * (rest + 26), hop = Math.abs(Math.cos(p * Math.PI * 2.5)) * (1 - p) ** 1.4 * 26, y = 28 - hop;
      ctx.fillStyle = '#00000066'; for (let j = -2; j <= 2; j++) { const w = (17 - hop * 0.3) * Math.sqrt(1 - (j / 3) ** 2); ctx.fillRect(Math.round(x - w), 49 + j, Math.round(w * 2), 1); }
      drawDie(ctx, face, x, y, (1 - k) * 5, color, Math.max(0, 1 - Math.abs(t - ROLL_S - 0.12 - i * 0.14) * 6));
    });
  };
  const end = ROLL_S + faces.length * 0.14 + 0.35;
  const land = () => { if (!done) { done = true; landed(); } };
  let start = 0, last = 0, joined = false;
  const born = performance.now();
  const tick = (now: number) => {
    if (!canvas.isConnected) { if (joined || now - born > 4000) return; requestAnimationFrame(tick); return; }
    joined = true;
    if (motion.matches) { paint(end); land(); return; }
    // Wait until the row is on screen, then throw.
    const r = canvas.getBoundingClientRect();
    if (!start && (document.hidden || !r.height || r.bottom < 0 || r.top > innerHeight)) { setTimeout(() => requestAnimationFrame(tick), 200); return; }
    start ||= now;
    let t = (now - start) / 1000;
    // Thrown again and again; out of sight it waits.
    if (t >= end + REST_S) { start = 0; t = 0; setTimeout(() => requestAnimationFrame(tick), 60); return; }
    if (now - last >= FRAME_MS || t >= end) { last = now; paint(Math.min(t, end)); }
    if (t >= ROLL_S + (faces.length - 1) * 0.14) land();
    if (t < end) requestAnimationFrame(tick);
    else setTimeout(() => requestAnimationFrame(tick), (end + REST_S - t) * 1000);
  };
  paint(motion.matches ? end : 0);
  requestAnimationFrame(tick);
  return canvas;
}

export function rankRoll(g: RankGain): HTMLElement {
  const score = g.from !== undefined && g.to !== undefined
    ? h('span', 'rr-score', h('span', 'rr-from', String(g.from)), h('span', 'rr-arrow', '\u2192'), h('b', '', String(g.to))) : null;
  const el = h('div', 'rank-roll');
  el.append(dice(diceFor(g.gain), COLORS[g.rank], () => el.classList.add('landed')),
    h('div', 'rr-text', g.who ? h('span', 'rr-who', g.who) : null, h('span', 'rr-rank', rankSymbol(g.rank), RANK_TITLES[g.rank], h('b', 'rr-gain', `+${g.gain}`)), score));
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', `${g.who ? g.who + ': ' : ''}${RANK_TITLES[g.rank]} +${g.gain}${score ? `, ${g.from} to ${g.to}` : ''}`);
  return el;
}
