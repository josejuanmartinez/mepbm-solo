/**
 * Woven patterns and carved friezes for each people, drawn once as small pixel tiles
 * and handed to the stylesheet as --motif (cloth) and --frieze (edge strip).
 */
import { ornateFrame } from './textures';

type Plot = (x: number, y: number, tone?: number) => void;
interface Motif { size: number; cloth(p: Plot): void; frieze(p: Plot): void }

const stamp = (p: Plot, ox: number, oy: number, rows: string[]) => rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x] !== '.') p(ox + x, oy + y, r[x] === '#' ? 1 : r[x] === '+' ? .6 : .3); });
const STAR = ['...#...', '...#...', '.#.#.#.', '..###..', '#######', '..###..', '.#.#.#.', '...#...', '...#...'];
const motifs: Record<string, Motif> = {
  // White tree under seven stars.
  gondor: { size: 32, cloth(p) {
    stamp(p, 8, 10, ['.......#.......', '...#...#...#...', '....#..#..#....', '.#...#.#.#...#.', '..##..###..##..', '....##.#.##....', '..#...###...#..', '...###.#.###...', '......###......', '.......#.......', '.......#.......', '......###......', '....##.#.##....']);
    for (const [x, y] of [[3, 7], [9, 3], [15, 1], [21, 3], [27, 7]] as const) { p(x, y); p(x - 1, y, .4); p(x + 1, y, .4); p(x, y - 1, .4); p(x, y + 1, .4); }
  }, frieze(p) { for (let x = 0; x < 32; x++) { p(x, 0, .5); p(x, 7, .5); } stamp(p, 2, 1, ['..#..', '#.#.#', '.###.', '..#..', '.###.']); stamp(p, 18, 1, ['..#..', '#.#.#', '.###.', '..#..', '.###.']); p(12, 3); p(28, 3); } },
  // Running horses in knotwork.
  rohan: { size: 40, cloth(p) {
    stamp(p, 4, 8, ['.............##..', '............####.', '..........######.', '.#......#####..#.', '#..##########....', '#.###########....', '..###########....', '..##.....####....', '.##.......#.##...', '##.......#....#..', '#.......#.....#..']);
    for (let i = 0; i < 40; i++) { const a = 29 + Math.round(Math.sin(i / 40 * Math.PI * 4) * 4), b = 29 - Math.round(Math.sin(i / 40 * Math.PI * 4) * 4); p(i, a, .8); if (i % 10 !== 0) p(i, b, .45); }
  }, frieze(p) { for (let i = 0; i < 40; i++) { const s = Math.sin(i / 40 * Math.PI * 8); p(i, 4 + Math.round(s * 3)); p(i, 4 - Math.round(s * 3), .5); } } },
  // Leaves along a climbing stem.
  elven: { size: 32, cloth(p) {
    for (let y = 0; y < 32; y++) p(16 + Math.round(Math.sin(y / 32 * Math.PI * 2) * 6), y, .6);
    for (const [x, y, d] of [[20, 3, 1], [13, 11, -1], [8, 19, -1], [18, 26, 1]] as const) for (let i = 0; i < 9; i++) { const w = Math.round(Math.sin(i / 8 * Math.PI) * 2.4); for (let j = -w; j <= w; j++) p(x + d * i, y - Math.round(i * .5) + j, j === 0 ? .25 : .9); }
  }, frieze(p) { for (let x = 0; x < 32; x++) p(x, 4 + Math.round(Math.sin(x / 32 * Math.PI * 4) * 1.6), .7); for (const [x, up] of [[4, -1], [12, 1], [20, -1], [28, 1]] as const) stamp(p, x - 2, up < 0 ? 0 : 5, up < 0 ? ['...#', '.##.', '##..'] : ['##..', '.##.', '...#']); } },
  // Angular dwarf-work.
  dwarven: { size: 24, cloth(p) {
    for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) { const a = Math.abs(x - 11.5), b = Math.abs(y - 11.5), d = Math.floor(a + b); if (d === 11 || d === 7) p(x, y, d === 11 ? .9 : .5); if (d === 3 || a > 9 && b > 9) p(x, y, .8); }
  }, frieze(p) { for (let x = 0; x < 24; x++) { p(x, 0, .5); p(x, 7, .5); const m = x % 12; if (m < 8) p(x, 2); if (m === 0 || m === 7) for (let y = 2; y < 6; y++) p(x, y); if (m >= 3 && m < 8) p(x, 5); if (m === 3) p(x, 4); } } },
  // Black spears and tongues of flame.
  mordor: { size: 32, cloth(p) {
    for (const [ox, h] of [[4, 22], [15, 28], [26, 19]] as const) for (let y = 0; y < h; y++) { const w = Math.round(3.2 * Math.sin((y / h) * Math.PI * .85)), s = Math.round(Math.sin(y * .5 + ox) * 1.4 * (1 - y / h)); p(ox - w + s, 31 - h + y, .9); p(ox + w + s, 31 - h + y, .9); if (y > h * .55) p(ox + s, 31 - h + y, .5); }
  }, frieze(p) { for (let x = 0; x < 32; x++) { const m = Math.abs(x % 8 - 4); for (let y = m * 2 - 1; y < 8; y++) if (y >= 0) p(x, y, y === m * 2 - 1 ? 1 : .35); } } },
  // The Eye, lidless, over barbs.
  eye: { size: 40, cloth(p) {
    for (let i = -14; i <= 14; i++) { const h = Math.round(7 * Math.cos(i / 14 * Math.PI / 2)); p(20 + i, 14 - h); p(20 + i, 14 + h); if (i % 4 === 0) { p(20 + i, 14 - h - 2, .6); p(20 + i, 14 - h - 3, .4); } }
    for (let y = -6; y <= 6; y++) { const w = Math.round(2 * Math.cos(y / 6 * Math.PI / 2)); for (let x = -w; x <= w; x++) p(20 + x, 14 + y, .9); }
    for (let x = 0; x < 40; x++) p(x, 32 + Math.abs(x % 10 - 5), .5);
  }, frieze(p) { for (let x = 0; x < 40; x++) { const m = x % 20 - 10, h = Math.round(3 * Math.cos(m / 9 * Math.PI / 2)); if (Math.abs(m) < 9) { p(x, 4 - h); p(x, 4 + h); } if (Math.abs(m) < 1) for (let y = 2; y < 7; y++) p(x, y); } } },
  // Suns over dunes.
  harad: { size: 36, cloth(p) {
    for (let a = 0; a < 16; a++) for (let r = 0; r < 12; r++) if (r < 5 || (a % 2 === 0 ? r > 6 : r > 6 && r < 9)) p(18 + Math.round(Math.cos(a / 16 * Math.PI * 2) * r), 13 + Math.round(Math.sin(a / 16 * Math.PI * 2) * r), r < 5 ? .55 : 1);
    for (let x = 0; x < 36; x++) { p(x, 29 + Math.abs(x % 12 - 6) - 3, .8); p(x, 32 + Math.abs(x % 12 - 6) - 3, .4); }
  }, frieze(p) { for (let x = 0; x < 36; x++) { const m = Math.abs(x % 12 - 6); p(x, m + 1); if (m < 3) p(x, m + 4, .6); p(x, 0, .4); } } },
  // Pines and a bear's paw.
  woodmen: { size: 36, cloth(p) {
    for (const [ox, oy] of [[8, 4], [27, 20]] as const) for (let y = 0; y < 13; y++) { const w = y % 5 + Math.floor(y / 5); for (let x = -w; x <= w; x++) p(ox + x, oy + y, Math.abs(x) === w ? .9 : .35); }
    for (const [ox, oy] of [[26, 6], [8, 24]] as const) { for (let y = -2; y <= 2; y++) for (let x = -3; x <= 3; x++) if (x * x + y * y * 2 < 11) p(ox + x, oy + 3 + y, .8); for (const d of [-4, -1.5, 1.5, 4]) { p(ox + d, oy - 2 + Math.abs(d) * .4); p(ox + d, oy - 3 + Math.abs(d) * .4); } }
  }, frieze(p) { for (let x = 0; x < 36; x++) { const m = x % 9; for (let y = 0; y < 8; y++) if (Math.abs(m - 4) <= Math.floor(y / 2) && y < 7) p(x, y, Math.abs(m - 4) === Math.floor(y / 2) ? 1 : .35); p(x, 7, .5); } } },
  // Rolling combers.
  sea: { size: 32, cloth(p) {
    for (const oy of [2, 18]) for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 3.3, r = 7 - i * .15, ox = oy > 9 ? 24 : 8; p(ox + Math.cos(a + 2.6) * r, oy + 7 + Math.sin(a + 2.6) * r, .9); }
    for (let x = 0; x < 32; x++) { p(x, 14 + Math.round(Math.sin(x / 32 * Math.PI * 4) * 1.4), .45); p(x, 30 + Math.round(Math.sin(x / 32 * Math.PI * 4 + 2) * 1.4), .45); }
  }, frieze(p) { for (let x = 0; x < 32; x++) { const m = x % 16; p(x, 6 - Math.round(Math.sin(m / 16 * Math.PI) * 5)); if (m > 9 && m < 14) p(x, 5, .7); p(x, 7, .5); } } },
  // Northern stars.
  stars: { size: 32, cloth(p) { stamp(p, 4, 3, STAR); stamp(p, 21, 18, STAR); for (const [x, y] of [[22, 5], [6, 23], [28, 12], [14, 28], [17, 13]] as const) p(x, y, .6); },
    frieze(p) { for (const x of [0, 16]) { stamp(p, x + 5, 1, ['..#..', '..#..', '#####', '..#..', '..#..']); p(x + 1, 3, .6); p(x + 14, 3, .6); } for (let x = 0; x < 32; x++) p(x, 7, .4); } },
  // Crossed axes on a chequer, for hill folk and hired blades.
  common: { size: 28, cloth(p) { for (let i = 0; i < 15; i++) { p(7 + i, 7 + i, .7); p(21 - i, 7 + i, .7); } stamp(p, 4, 4, ['.###', '##..', '#...', '#...']); stamp(p, 20, 4, ['###.', '..##', '...#', '...#']); for (const [x, y] of [[0, 0], [14, 1], [0, 14], [27, 14], [14, 26]] as const) p(x, y, .7); },
    frieze(p) { for (let x = 0; x < 28; x++) { const m = x % 14; if (m < 8) { p(x, m % 8); p(x, 7 - m % 8, .6); } else p(x, 3, .5); p(x, 7, .35); } } },
};

const byNation: Record<string, string> = { n01: 'woodmen', n02: 'sea', n03: 'rohan', n04: 'stars', n05: 'stars', n06: 'gondor', n07: 'sea', n08: 'dwarven', n09: 'elven', n10: 'stars', n20: 'eye', n21: 'sea', n22: 'harad', n23: 'common', n24: 'common', n25: 'harad' };
const byCraft: Record<string, string> = { mordor: 'mordor', isengard: 'mordor', elven: 'elven', woodland: 'elven', dwarven: 'dwarven', harad: 'harad', eastern: 'harad', rohan: 'rohan', eothraim: 'rohan', woodmen: 'woodmen', gondor: 'gondor' };

/** Matches --metal in council.css. */
const metal: Record<string, string> = { gondor: '#c6e2ea', elven: '#c6e2ea', woodland: '#c6e2ea', dwarven: '#e7a969', isengard: '#e7a969', mordor: '#ed8556', harad: '#ffce81' };

function tile(w: number, h: number, draw: (p: Plot) => void, color: string, strength: number): string {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const seen = new Set<string>();
  draw((x, y, tone = 1) => {
    const px = ((Math.round(x) % w) + w) % w, py = Math.round(y);
    if (py < 0 || py >= h || seen.has(px + ',' + py)) return;
    seen.add(px + ',' + py);
    ctx.globalAlpha = tone * strength; ctx.fillStyle = color; ctx.fillRect(px, py, 1, 1);
  });
  return `url(${canvas.toDataURL()})`;
}

export function applyMotif(el: HTMLElement, nation: string, scenario: string, craft: string): void {
  const light = metal[craft] ?? '#e6bc74';
  const late = scenario.endsWith('2950');
  const name = late && nation === 'n24' ? 'mordor' : late && nation === 'n05' ? 'elven' : late && nation === 'n04' ? 'stars' : !late && nation === 'n03' ? byCraft[craft] ?? 'rohan' : byNation[nation] ?? byCraft[craft] ?? 'common';
  const m = motifs[name] ?? motifs['common']!;
  el.dataset.motif = name;
  el.style.setProperty('--motif', tile(m.size, m.size, m.cloth, light, .32));
  el.style.setProperty('--motif-size', m.size * 1.5 + 'px');
  el.style.setProperty('--frieze', tile(m.size, 8, m.frieze, light, .95));
  el.style.setProperty('--frieze-px', m.size + 'px');
  el.style.setProperty('--frieze-size', m.size + 'px 8px');
  el.style.setProperty('--frame-ornate', `url(${ornateFrame(light).toDataURL()})`);
}

const LIVERY = ['--livery', '--metal', '--cloth', '--shadow-cloth', '--motif', '--motif-size', '--frieze', '--frieze-size', '--frame-ornate'];

/** Dress a window that lives outside the game shell in the player's livery (no-op on the title screen). */
export function dress<T extends HTMLElement>(el: T): T {
  const shell = document.querySelector('.game[data-motif]');
  if (!shell) return el;
  const style = getComputedStyle(shell);
  for (const name of LIVERY) {
    const value = style.getPropertyValue(name).trim();
    if (value) el.style.setProperty(name, value);
  }
  return el;
}
