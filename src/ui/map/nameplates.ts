import { shade } from './sprites';

/**
 * Town nameplates, carved the way each people would carve them: a frame of their own material around a
 * board in the owner's colour, finials on both ends, and richer work as the place grows.
 */
export type PlateStyle = 'gondor' | 'silver' | 'rohan' | 'woodmen' | 'elven' | 'dwarven' | 'mordor' | 'harad' | 'sea' | 'common';
export interface Plate { w: number; h: number; style: PlateStyle; color: string; tier: number; capital: boolean; focus: boolean; slim: boolean; scale: number; own: boolean }

const INK = '#120b10';
/** Four tones of the frame, dark to light. */
const TONES: Record<PlateStyle, readonly [string, string, string, string]> = {
  gondor: ['#5d6577', '#9ba7b6', '#d3dae0', '#ffffff'],
  silver: ['#3c5388', '#7798cb', '#b5d0ee', '#f6fcff'],
  rohan: ['#6d3c15', '#ad6c29', '#e0a64c', '#ffe693'],
  woodmen: ['#3f2714', '#704827', '#9d6e3d', '#cfa366'],
  elven: ['#22594a', '#559b77', '#9fd99b', '#f0fdc8'],
  dwarven: ['#5a2f1c', '#a0602f', '#de9a4e', '#ffdb98'],
  mordor: ['#1b1622', '#3c3648', '#665d74', '#a99fb8'],
  harad: ['#84400f', '#c98222', '#f5bf43', '#fff3a8'],
  sea: ['#1f4f63', '#3f8f9f', '#86cfcf', '#eafff4'],
  common: ['#3b2c22', '#6e553e', '#9c7e5c', '#d0b18b'],
};
/** Left finials; the right one is mirrored. 1-4 = frame tones, o/O = owner colour, r/e = ember, l/L = leaf. */
const FINIALS: Record<PlateStyle, string[]> = {
  gondor: ['44.........', '3444.......', '.33444.....', '44.33444...', '3444.33444.', '.33444.3344', '44.33444333', '.3444.33432', '..334443322', '....3333222', '......22222'],
  silver: ['.....4.....', '.....4.....', '....343....', '....343..33', '..3344433.3', '44444444433', '..2233322.2', '....232..22', '....232....', '.....2.....', '.....2.....'],
  rohan: ['.....33....', '....3443..3', '...344443.3', '..34k444323', '.3444444322', '34444.44332', '344...34432', '......34432', '.....344322', '....3443222', '....3332222'],
  woodmen: ['..33333.', '.3444443', '34322234', '34244424', '34242424', '34244424', '34322234', '.3444443', '..11111.'],
  elven: ['........33.', '.....lll.33', '...lLLLll33', '.lLLLLLLl32', 'llllllllll2', '.lLLLLLLl32', '...lLLLll32', '.....lll.22', '........22.'],
  dwarven: ['....3333', '..334443', '.3444433', '.34r4322', '34rRr322', '.34r4322', '.3444322', '..333222', '....2222'],
  mordor: ['2..........', '.32........', '..332.....2', '...3332..22', '....3333222', '2...33ee222', '23333eeee22', '2...22ee221', '....2222111', '...2221..11', '..221.....1', '.21........', '1..........'],
  harad: ['..344......', '.344.......', '344......33', '344..4..333', '344.444.332', '344..4..322', '344......22', '.344.......', '..344......'],
  sea: ['...3444....', '.334..344..', '334.44..34.', '34.4..4.344', '34.4.44.334', '334.4..3343', '.334444433.', '..33333332.', '....22222..'],
  common: ['3......33', '.34...343', '..34.3432', '...34432.', '...4333..', '...3432..', '..32.322.', '.32...322', '2......22'],
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Room around the plate for finials, gems, fringe and banners, in art pixels (multiply by the scale). */
export const PLATE_MARGIN = { x: 14, top: 8, bottom: 14 };
export const FINIAL_ROOM = 10;
/** Frame thickness in art pixels. */
export const plateFrame = (tier: number, capital: boolean) => (capital || tier >= 3 ? 3 : 2);

export function plateStyle(nation: string | undefined, scenario: string): PlateStyle {
  const late = scenario.endsWith('2950'), n = Number(nation?.slice(1)) || 0;
  if (n >= 11 && n <= 20) return 'mordor';
  if (n === 24) return late ? 'mordor' : 'common';
  if (n === 5 && late) return 'elven';
  return ({ 1: 'woodmen', 2: 'sea', 3: 'rohan', 4: 'silver', 5: 'silver', 6: 'gondor', 7: 'gondor', 8: 'dwarven', 9: 'elven', 10: 'silver', 21: 'sea', 22: 'harad', 23: 'common', 25: 'harad' } as Record<number, PlateStyle>)[n] ?? 'common';
}

const cache = new Map<string, HTMLCanvasElement>();
export function nameplate(p: Plate): HTMLCanvasElement {
  const key = [p.w, p.h, p.style, p.color, p.tier, +p.capital, +p.focus, +p.slim, p.scale, +p.own].join('|');
  let art = cache.get(key);
  if (!art) {
    art = carve(p);
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
    cache.set(key, art);
  }
  return art;
}

function carve({ w: wide, h: high, style, color, tier, capital, focus, slim, scale, own }: Plate): HTMLCanvasElement {
  const w = Math.round(wide / scale), h = Math.round(high / scale);
  const { x: mx, top: mt, bottom: mb } = PLATE_MARGIN;
  const W = w + mx * 2, H = h + mt + mb;
  const px: (string | undefined)[] = new Array<string | undefined>(W * H);
  const set = (x: number, y: number, c: string) => { if (x >= 0 && y >= 0 && x < W && y < H) px[y * W + x] = c; };
  const at = (x: number, y: number, c: string) => set(x + mx, y + mt, c);
  // Other nations' frames sit back a little, so the player's own shine.
  const tones = own || focus ? TONES[style] : TONES[style].map((c) => shade(c, -.16)), tone = (n: number) => tones[Math.max(0, Math.min(3, n - 1))]!;
  const inkRim = (rim = INK) => {
    const was = px.map(Boolean);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (was[y * W + x]) continue;
      if ((x && was[y * W + x - 1]) || (x < W - 1 && was[y * W + x + 1]) || (y && was[(y - 1) * W + x]) || (y < H - 1 && was[(y + 1) * W + x])) px[y * W + x] = rim;
    }
  };
  const dye: Record<string, string> = { o: color, O: shade(color, .35), e: '#ff7a24', r: '#c62f2c', R: '#ff9a7a', l: '#4d9a45', L: '#94d861', k: INK };
  const grand = tier >= 5 || capital;
  const cut = style === 'dwarven' ? 3 : style === 'elven' || style === 'sea' ? 2 : 1;

  // Swallow-tailed banners hang from the great places.
  if (grand) {
    const long = capital ? 9 : 6;
    for (const x0 of [3, w - 10]) for (let y = -2; y < long; y++) for (let x = 0; x < 7; x++) {
      if (y > long - 4 && Math.abs(x - 3) < y - long + 5) continue;
      at(x0 + x, h + y, x === 0 || x === 6 ? tone(3) : x === 3 && y > 1 && y < long - 4 ? shade(color, .55) : x < 3 ? shade(color, .12) : shade(color, -.22));
    }
    inkRim();
  }
  if (!slim && tier >= 2) {
    const rows = FINIALS[style], y0 = Math.round((h - rows.length) / 2);
    rows.forEach((row, y) => [...row].forEach((v, x) => {
      if (v === '.') return;
      const c = dye[v] ?? tone(Number(v));
      at(x - row.length + 1, y0 + y, c);
      at(w + row.length - 2 - x, y0 + y, dye[v] ?? tone(Number(v) - (Number(v) > 2 ? 1 : 0)));
    }));
  }

  // Frame and board.
  const t = plateFrame(tier, capital);
  const corner = (x: number, y: number) => Math.min(x, w - 1 - x) + Math.min(y, h - 1 - y);
  const body = h - t * 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (corner(x, y) < cut) continue;
    const left = x, right = w - 1 - x, over = y, under = h - 1 - y;
    const d = Math.min(left, right, over, under, corner(x, y) - cut);
    if (d < t) {
      const lit = Math.min(left, over) <= Math.min(right, under);
      let n = d === 0 ? (lit ? 4 : 2) : d === t - 1 ? 1 : lit ? 3 : 2;
      const run = over === d || under === d ? x : y + 40;
      if (d === (t > 2 ? 1 : 0)) {
        if (style === 'sea' && (run + d) % 5 < 2) n = 4;
        else if (style === 'woodmen' && (run * 7 + d * 3) % 11 < 2) n = 1;
        else if (style === 'rohan' && (run + (d % 2 ? 0 : 4)) % 8 < 2) n = 4;
        else if (style === 'harad' && run % 6 === 0) n = 1;
        else if (style === 'gondor' && run % 13 === 0) n = 2;
        else if (style === 'common' && (run * 5 + d) % 17 < 2) n = 1;
        else if (style === 'mordor' && run % 9 === 4) n = 4;
      }
      at(x, y, tone(n));
    } else {
      // The owner's colour, glowing at the heart and dithered into shadow.
      const u = Math.abs(x - (w - 1) / 2) / (w / 2), v = (y - t) / Math.max(1, body - 1);
      const b = (BAYER[(y % 4) * 4 + (x % 4)]! / 16 - .47) * .16;
      const k = Math.max(0, Math.min(1, v * .62 + u * u * .3 + b + (focus ? -.12 : own ? -.06 : .1)));
      at(x, y, shade(color, [-.52, -.6, -.68, -.75, -.82][Math.min(4, Math.floor(k * 5))]!));
    }
  }
  // An inner shadow under the top rail and a glint on the lower lip.
  for (let x = t + cut; x < w - t - cut; x++) { at(x, t, shade(color, -.84)); if (style === 'mordor') at(x, h - t - 1, x % 5 ? '#8a2a18' : '#ff7a24'); else at(x, h - t - 1, shade(color, -.3)); }

  // Edge work of each people.
  if (tier >= 2) for (let x = cut + 3; x < w - cut - 3; x++) {
    const m = (x - cut - 3) % 8, end = w - cut - 3 - x;
    if (style === 'gondor' && x % 6 < 3 && end > 1) { at(x, -1, tone(3)); at(x, -2, tone(4)); }
    if (style === 'mordor' && end > 8 - m) { const deep = [0, 1, 2, 4, 2, 1, 0, 0][m]!; for (let j = 1; j <= deep; j++) { at(x, -j, tone(j === deep ? 4 : 2)); at(x, h - 1 + j, tone(j === deep ? 3 : 1)); } }
    if (style === 'harad' && end > 5 - (x % 6)) { const drop = [1, 2, 3, 3, 2, 1][(x - cut - 3) % 6]!; for (let j = 0; j < drop; j++) at(x, h + j, j === drop - 1 ? tone(4) : Math.floor((x - cut - 3) / 6) % 2 ? shade(color, .2) : tone(3)); }
    if (style === 'woodmen' && (x * 13) % 7 < 3) { const moss = (x * 5) % 4; for (let j = 0; j <= moss; j++) at(x, h - 1 + j, j === moss ? '#3f7436' : '#6fae4b'); at(x, 0, '#7fbf55'); }
    if (style === 'elven' && m > 1 && m < 6) { at(x, -1, m === 3 || m === 4 ? '#c8f58b' : '#5cab55'); if (m === 3 || m === 4) at(x, -2, '#5cab55'); }
    if (style === 'silver' && x % 12 === 6) { for (let j = -1; j <= 1; j++) at(x + j, -1, tone(3)); at(x, -2, tone(4)); }
    if (style === 'rohan' && m < 4) at(x, -1, tone(m === 0 ? 4 : 3));
  }
  if (style === 'dwarven') for (const [x, y] of [[6, 1], [w - 8, 1], [6, h - 3], [w - 8, h - 3]] as const) { at(x, y, tone(4)); at(x + 1, y, tone(1)); at(x, y + 1, tone(1)); }
  inkRim();

  // Jewels on the lower rail count the size, one for a camp to five for a city.
  const gem = capital ? ['#fffbe0', '#ffd23e', '#c07a1c'] : ['#ffffff', shade(color, .5), shade(color, -.1)];
  const start = Math.floor((w - (tier * 5 - 2)) / 2);
  for (let i = 0; i < tier; i++) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
    const far = Math.abs(x) + Math.abs(y);
    if (far <= 2) at(start + i * 5 + 1 + x, h - 1 + y, far === 2 ? INK : x + y < 0 ? gem[0]! : x + y ? gem[2]! : gem[1]!);
  }

  // The player's towns wear a gold line around the whole carving.
  if (own || focus) { inkRim(focus ? '#fff6d6' : '#ffd84f'); inkRim(); }

  const canvas = document.createElement('canvas');
  canvas.width = W * scale; canvas.height = H * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  if (focus || own) { ctx.shadowColor = focus ? '#ffe9a0' : '#ffc93c'; ctx.shadowBlur = focus ? 8 : 5; }
  const flat = document.createElement('canvas');
  flat.width = W; flat.height = H;
  const pen = flat.getContext('2d')!;
  px.forEach((c, i) => { if (c) { pen.fillStyle = c; pen.fillRect(i % W, Math.floor(i / W), 1, 1); } });
  ctx.drawImage(flat, 0, 0, W * scale, H * scale);
  return canvas;
}

/** One of the player's plates on screen, ready to catch the light. */
export interface Shine { art: HTMLCanvasElement; x: number; y: number; scale: number }
const SHINE = { every: 5200, sweep: 850, twinkle: 520 };
const TWINKLE = [[0, 0], [1, 1], [2, 1], [3, 2], [2, 1], [1, 0]] as const;
let scratch: HTMLCanvasElement | undefined;

/** A band of light crosses the plate, then a star winks on its corner. Returns true while it moves. */
export function shinePlate(ctx: CanvasRenderingContext2D, { art, x, y, scale }: Shine, ms: number): boolean {
  // The light travels over the map from west to east, so neighbours flash in turn.
  const t = (((ms - x * 1.1 - y * 0.35) % SHINE.every) + SHINE.every) % SHINE.every;
  if (t > SHINE.sweep + SHINE.twinkle) return false;
  const w = art.width, h = art.height;
  if (t < SHINE.sweep) {
    scratch ??= document.createElement('canvas');
    if (scratch.width < w) scratch.width = w;
    if (scratch.height < h) scratch.height = h;
    const pen = scratch.getContext('2d')!;
    pen.globalCompositeOperation = 'source-over';
    pen.clearRect(0, 0, scratch.width, scratch.height);
    const head = (t / SHINE.sweep) * (w + h) - h * 0.2;
    // Stepped edges, in the plate's own pixels: a broad warm band and a thin white one behind it.
    for (let row = 0; row < h; row += scale) {
      const left = Math.round((head - row * 0.6) / scale) * scale;
      pen.fillStyle = 'rgba(255,226,130,.38)'; pen.fillRect(left - 9 * scale, row, 9 * scale, scale);
      pen.fillStyle = 'rgba(255,253,235,.72)'; pen.fillRect(left - 7 * scale, row, 4 * scale, scale);
      pen.fillStyle = 'rgba(255,253,235,.5)'; pen.fillRect(left - 13 * scale, row, 2 * scale, scale);
    }
    pen.globalCompositeOperation = 'destination-in';
    pen.drawImage(art, 0, 0);
    ctx.drawImage(scratch, 0, 0, w, h, x, y, w, h);
  } else {
    const [arm, diagonal] = TWINKLE[Math.min(TWINKLE.length - 1, Math.floor(((t - SHINE.sweep) / SHINE.twinkle) * TWINKLE.length))]!;
    const cx = x + w - (PLATE_MARGIN.x + 2) * scale, cy = y + (PLATE_MARGIN.top + 1) * scale;
    const dot = (dx: number, dy: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(cx + dx * scale, cy + dy * scale, scale, scale); };
    for (let i = 1; i <= arm + 1; i++) for (const [a, b] of [[i, 0], [-i, 0], [0, i], [0, -i]] as const) dot(a, b, i > arm ? '#ffd84f' : '#fff6c8');
    for (let i = 1; i <= diagonal; i++) for (const [a, b] of [[i, i], [-i, i], [i, -i], [-i, -i]] as const) dot(a, b, '#ffd84f');
    dot(0, 0, '#ffffff');
  }
  return true;
}
