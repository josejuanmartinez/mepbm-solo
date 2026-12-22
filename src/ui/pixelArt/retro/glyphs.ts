import { forge, INK, type Forge } from './forge';

/** Every interface glyph, on a 24×24 grid (keep to 1..23: the outline needs the rim). */
export const GLYPH_SIZE = 24;

const G = '#e9ae35', S = '#a3b4c6', B = '#9a6231', T = '#e6c98f', R = '#d03a31', U = '#3f83d2', N = '#63a83c', M = '#2f7443',
  P = '#9359d2', C = '#45c2d6', H = '#ebb688', F = '#f38b28', W = '#f0e8d4', K = '#4a4f63', Q = '#93919e', D = '#e2b765';
const HI = '#fffbe6';

type Draw = (f: Forge) => void;

function sword(f: Forge, x1: number, y1: number, x2: number, y2: number, grip = G) {
  const n = Math.hypot(x2 - x1, y2 - y1), dx = (x2 - x1) / n, dy = (y2 - y1) / n;
  const at = (k: number, s: number): [number, number] => [x1 + dx * k - dy * s, y1 + dy * k + dx * s];
  f.p(S, ...at(n * 0.26, -1.6), ...at(n - 2, -1.6), ...at(n + 0.6, 0), ...at(n - 2, 1.6), ...at(n * 0.26, 1.6));
  f.l(B, 2.2, ...at(1, 0), ...at(n * 0.24, 0));
  f.l(grip, 2.4, ...at(n * 0.27, -3.6), ...at(n * 0.27, 3.6));
  f.o(grip, ...at(0.6, 0), 1.7);
}
function horse(f: Forge, coat: string, mane: string) {
  f.p(coat, 9, 22.5, 11, 15, 10, 13.5, 6, 15.5, 2.5, 14.5, 2, 11.5, 7, 7, 10.5, 4, 11.5, 1.5, 13.5, 4, 18, 7, 21, 13, 21.5, 22.5);
  f.p(mane, 13, 3.5, 17, 4.5, 21, 8.5, 22.5, 15, 22.5, 20, 19, 14, 16, 8.5);
  f.d(INK, 9, 8, 2, 2); f.d(INK, 3, 12);
}
/** Crenellated block. */
function wall(f: Forge, hex: string, x: number, y: number, w: number, h: number, teeth = Math.max(2, Math.round(w / 4))) {
  const pts = [x, y + h, x, y];
  const step = w / (teeth * 2 - 1);
  for (let i = 0; i < teeth; i++) {
    pts.push(x + step * 2 * i, y, x + step * (2 * i + 1), y);
    if (i < teeth - 1) pts.push(x + step * (2 * i + 1), y + 2, x + step * (2 * i + 2), y + 2);
  }
  f.p(hex, ...pts, x + w, y + h);
}
const gate = (f: Forge, x: number, y: number, w: number, h: number) => {
  f.d(INK, x, y + 1, w, h - 1); f.d(INK, x + 1, y, w - 2, 1); f.d('#ffb347', x + 1, y + 2, w - 2, h - 2);
};
const slit = (f: Forge, x: number, y: number) => f.d(INK, x, y, 1, 3);
const lit = (f: Forge, x: number, y: number) => { f.d(INK, x, y, 2, 3); f.d('#ffd257', x, y + 1, 2, 2); };
function house(f: Forge, x: number, y: number, w: number, h: number, roof = R) {
  f.p(T, x + 1, y + h * 0.45, x + w - 1, y + h * 0.45, x + w - 1, y + h, x + 1, y + h);
  f.p(roof, x - 0.6, y + h * 0.55, x + w * 0.5, y, x + w + 0.6, y + h * 0.55);
}
function spire(f: Forge, x: number, y: number, w: number, h: number, roof = U) {
  f.p(W, x, y + 5, x + w, y + 5, x + w, y + h, x, y + h);
  f.p(roof, x - 1, y + 6, x + w / 2, y, x + w + 1, y + 6);
}
function flagAt(f: Forge, x: number, y: number, hex = R) { f.d(INK, x, y, 1, 4); f.d(hex, x + 1, y, 3, 2); }
function bust(f: Forge, robe: string, x: number, y: number, s = 1) {
  f.p(robe, x - 5.5 * s, y + 13 * s, x - 5 * s, y + 7 * s, x - 2 * s, y + 4 * s, x + 2 * s, y + 4 * s, x + 5 * s, y + 7 * s, x + 5.5 * s, y + 13 * s);
  f.o(H, x, y, 3.6 * s, 4 * s);
}
function rays(f: Forge, cx: number, cy: number, a: number, b: number, n: number, hex = G, from = 0, to = 2) {
  for (let i = 0; i < n; i++) {
    const q = (from + ((to - from) * i) / (to - from === 2 ? n : n - 1)) * Math.PI;
    f.l(hex, 2, cx + a * Math.cos(q), cy + a * Math.sin(q), cx + b * Math.cos(q), cy + b * Math.sin(q));
  }
}
function starShape(cx: number, cy: number, a: number, b: number, n: number, turn = -0.5) {
  const pts: number[] = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? b : a, q = turn * Math.PI + (i * Math.PI) / n;
    pts.push(cx + r * Math.cos(q), cy + r * Math.sin(q));
  }
  return pts;
}
function eyeShape(f: Forge, white: string, iris: string) {
  f.p(white, 1.5, 12, 6, 7, 12, 5, 18, 7, 22.5, 12, 18, 17, 12, 19, 6, 17);
  f.o(iris, 12, 12, 5); f.o(INK, 12, 12, 2.3); f.d(HI, 10, 9, 2, 2);
}
function speaker(f: Forge) { f.p(S, 2, 9, 6, 9, 12, 3, 12, 21, 6, 15, 2, 15); f.d(HI, 10, 7, 1, 5); }
function notes(f: Forge, hex: string) {
  f.p(hex, 8, 3, 21, 1.5, 21, 17, 18.5, 17, 18.5, 7, 10.5, 8, 10.5, 19, 8, 19);
  f.o(hex, 7, 19, 4, 3); f.o(hex, 17.5, 17, 4, 3);
}
const sheet = (f: Forge) => {
  f.p(T, 5, 3, 19, 3, 18, 10, 19, 20, 5, 20, 6, 12); f.l(T, 4, 4.5, 4, 19.5, 4); f.l(T, 4, 4.5, 20, 19.5, 20);
};
/** Terrain sits in a small map hex. */
const HEX = [12, 1, 22, 6.5, 22, 17.5, 12, 23, 2, 17.5, 2, 6.5];
const inHex = (x: number, y: number) => x > 2 && x < 22 && y > 1 + Math.abs(x - 12) * 0.55 && y < 23 - Math.abs(x - 12) * 0.55;
const land = (ground: string, paint: Draw): Draw => (f) => {
  f.p(ground, ...HEX); f.within(inHex); paint(f); f.within();
};
const wave = (f: Forge, x: number, y: number, hex = '#d6f7ff') => { f.t(hex, x, y + 1, x + 1, y); f.t(hex, x + 2, y, x + 4, y + 1); };
const pine = (f: Forge, x: number, y: number, s = 1, hex = M) => {
  f.d('#5b361d', Math.round(x) - 1, Math.round(y + 10 * s), 2, 3);
  f.p(hex, x, y, x + 2.6 * s, y + 5 * s, x + 1.7 * s, y + 5 * s, x + 4.2 * s, y + 10.5 * s, x - 4.2 * s, y + 10.5 * s, x - 1.7 * s, y + 5 * s, x - 2.6 * s, y + 5 * s);
};
const tuft = (f: Forge, x: number, y: number, hex = '#dff08a') => { f.d(hex, x, y - 1, 1, 2); f.d(hex, x + 2, y - 2, 1, 3); f.d(hex, x + 4, y - 1, 1, 2); };

export const GLYPHS = {
  // stores
  gold: (f) => {
    f.o('#c98222', 16, 17, 6.5, 5.5); f.o(G, 10.5, 10.5, 9, 9);
    f.o('#c98222', 10.5, 10.5, 6.6); f.o(G, 10.5, 10.5, 5.6);
    f.p(HI, ...starShape(10.5, 10.5, 4.6, 1.7, 4)); f.d(HI, 5, 4, 2, 1); f.d(HI, 4, 5, 1, 2);
  },
  food: (f) => {
    for (const [x, y, s] of [[17.5, 3.5, 1], [6.5, 3.5, -1]] as const) {
      f.l('#b9862f', 2, 12 - s * 4, 22.5, x - s * 2, y + 6);
      for (let i = 3; i >= 0; i--) for (const d of [-1, 1]) f.o(G, x - s * i * 1.1 + d * 2.1, y + 1.8 + i * 3.1, 2.1, 2.3);
      f.o('#ffd45e', x + s * 0.3, y - 0.4, 1.6, 2.3);
    }
    f.l(R, 3, 8.5, 18.5, 15.5, 18.5); f.d(HI, 10, 17, 2, 1);
  },
  timber: (f) => {
    for (const [x, y] of [[8.5, 6], [3.6, 0], [13.4, 0]] as const) {
      const cy = y ? 9 : 17.6, cx = x + 1.6;
      f.l(B, 8, cx, cy, cx + 5.4, cy - 3.4); f.t('#5b3518', Math.round(cx + 3), Math.round(cy - 5), Math.round(cx + 7), Math.round(cy - 7));
      f.o(D, cx, cy, 4.2); f.o('#b87a3c', cx, cy, 2.5); f.d('#f7dfa4', Math.round(cx) - 1, Math.round(cy) - 1, 2, 2);
    }
  },
  ore: (f) => {
    f.p(K, 1.5, 21.5, 3, 13, 8, 10, 11, 4, 16, 5, 19, 10, 22.5, 15, 22, 21.5);
    f.p(Q, 5, 14, 9, 11, 11.5, 5, 14, 11, 10, 18); f.p('#6e7186', 14, 11, 16, 6, 21, 14, 17, 19);
    f.p(F, 6, 17, 10, 15, 11, 18, 8, 20); f.p(G, 14, 14, 17, 12, 18.5, 15, 16, 17.5); f.d(HI, 15, 13); f.d(HI, 7, 16, 2, 1);
  },
  mounts: (f) => {
    f.l(S, 5, 5, 20.5, 4, 14, 5, 8, 9, 4.2, 12, 3.6, 15, 4.2, 19, 8, 20, 14, 19, 20.5);
    f.p(G, 2, 19, 8, 19, 8, 22.5, 2, 22.5); f.p(G, 16, 19, 22, 19, 22, 22.5, 16, 22.5);
    for (const [x, y] of [[4, 15], [5, 10], [8, 5], [15, 5], [18, 10], [19, 15]] as const) f.d(INK, x, y, 1, 2);
  },
  leather: (f) => {
    f.p(B, 1.5, 3, 5, 1.5, 9, 6, 12, 4, 15, 6, 19, 1.5, 22.5, 3, 19, 9, 19, 14, 22.5, 20, 19, 22.5, 14.5, 18, 12, 22.5, 9.5, 18, 5, 22.5, 1.5, 20, 5, 14, 5, 9);
    f.p('#c98d4d', 8, 8.5, 12, 7, 16, 8.5, 16, 14, 12, 17, 8, 14);
    for (const [x, y] of [[9, 10], [13, 9], [11, 12], [14, 13]] as const) f.d('#6b3c1c', x, y, 2, 1);
  },
  rare: (f) => {
    f.p(C, 6, 3, 18, 3, 22.5, 9, 12, 22.5, 1.5, 9);
    f.p('#8ff0ee', 6, 3, 9, 9, 1.5, 9); f.p('#2a8fb0', 18, 3, 22.5, 9, 15, 9); f.p('#c4fff6', 9, 9, 12, 3, 15, 9);
    f.p('#2f9cbb', 15, 9, 22.5, 9, 12, 22.5); f.d(HI, 5, 6, 2, 1); f.d('#fff', 3, 2, 1, 3); f.d('#fff', 2, 3, 3, 1);
  },
  // callings
  command: (f) => {
    f.l(N, 2.6, 6, 20, 3, 15, 3, 10, 5, 6); f.l(N, 2.6, 18, 20, 21, 15, 21, 10, 19, 6);
    for (const y of [8, 12, 16]) { f.o(N, y === 16 ? 5 : 4, y, 2.4, 1.6); f.o(N, y === 16 ? 19 : 20, y, 2.4, 1.6); }
    sword(f, 12, 22, 12, 1.5);
  },
  agent: (f) => {
    f.p(S, 9.5, 12, 19, 2, 22.5, 1.5, 22, 5, 12, 14.5); f.t(HI, 11, 12, 20, 3);
    f.l(P, 3, 7.5, 10.5, 13.5, 16.5); f.l(K, 3.4, 9, 15, 4.5, 19.5); f.o(P, 3.8, 20.2, 2.4); f.d(HI, 3, 19);
    f.o('#6fdc4a', 17, 19, 1.8, 2.4); f.d('#d8ffa0', 16, 18);
  },
  emissary: (f) => {
    f.p(T, 1.5, 6, 22.5, 6, 22.5, 20, 1.5, 20); f.t('#8b5d31', 2, 19, 9, 12); f.t('#8b5d31', 21, 19, 14, 12);
    f.p('#f4dfae', 1.5, 6, 22.5, 6, 12, 15.5); f.o(R, 12, 13.5, 4); f.p(G, ...starShape(12, 13.5, 2.6, 1.1, 4));
    f.p(W, 17, 7, 19, 1.5, 22.5, 1, 21, 5);
  },
  mage: (f) => {
    f.l(B, 2.8, 5, 22, 14.5, 10); f.o(G, 15.5, 8.5, 5.5); f.o(P, 16, 7.5, 4.6); f.o('#e7a8ff', 15, 6.5, 1.7);
    for (const [x, y] of [[4, 5], [8, 13], [20, 17]] as const) { f.d('#c78bff', x - 1, y, 3, 1); f.d('#c78bff', x, y - 1, 1, 3); f.d('#fff', x, y); }
  },
  crown: (f) => {
    f.p(G, 2, 20, 1.5, 6, 6.5, 12, 8, 4.5, 12, 11, 16, 4.5, 17.5, 12, 22.5, 6, 22, 20); f.p('#c98222', 2, 16, 22, 16, 22, 21, 2, 21);
    f.o(R, 12, 18.5, 2); f.o(U, 6, 18.5, 1.6); f.o(U, 18, 18.5, 1.6); f.o(HI, 8, 4, 1.6); f.o(HI, 16, 4, 1.6);
  },
  hourglass: (f) => {
    f.p('#bfe5ec', 5, 4, 19, 4, 18, 9, 13.5, 12, 18, 15, 19, 20, 5, 20, 6, 15, 10.5, 12, 6, 9);
    f.p(G, 7, 7.5, 17, 7.5, 12.4, 11.5, 11.6, 11.5); f.p(G, 12, 14.5, 17, 20, 7, 20); f.d(G, 12, 11, 1, 5); f.d('#fff', 7, 5, 1, 3);
    f.p(B, 3, 1.5, 21, 1.5, 21, 5, 3, 5); f.p(B, 3, 19, 21, 19, 21, 22.5, 3, 22.5);
  },
  eye: (f) => eyeShape(f, W, U),
  boot: (f) => {
    f.p(B, 7, 2, 15, 2, 15, 12, 21, 15, 22, 20, 7, 20); f.p('#5b3518', 6, 19, 22.5, 19, 22.5, 22, 6, 22); f.p(G, 6, 2, 16, 2, 16, 5.5, 6, 5.5);
    f.l(G, 2, 8, 13, 14, 12); f.d(HI, 11, 12, 2, 2);
    f.p(W, 1.5, 7, 7, 9, 7, 12); f.p(W, 1.5, 12, 7, 13, 7, 16);
  },
  swords: (f) => { sword(f, 3, 21, 21, 3); sword(f, 21, 21, 3, 3); },
  flag: (f) => { f.l(B, 2.4, 4.5, 3, 4.5, 22); f.o(G, 4.5, 2.6, 1.8); f.p(R, 6, 4, 13, 5.5, 22.5, 4, 19, 9.5, 22.5, 15, 13, 14, 6, 15.5); f.p(G, ...starShape(12.5, 9.8, 3.6, 1.5, 5)); },
  helmet: (f) => {
    f.p(R, 7, 5, 12, 1, 19, 3, 22.5, 10, 18, 8, 12, 5); f.p(S, 3, 14, 4, 8, 8, 4.5, 13, 4, 18, 7, 20.5, 14, 19, 22, 14, 22, 14, 15, 9, 15, 9, 22, 4, 22);
    f.p(G, 3, 11, 20.5, 11, 20.5, 14.5, 3, 14.5); f.p(S, 10.4, 11, 12.8, 11, 12.8, 20, 10.4, 20); f.d(INK, 7, 15, 3, 2); f.d(INK, 13, 15, 3, 2);
  },
  quill: (f) => {
    f.p(W, 6, 17, 8, 9, 14, 3, 22, 1.5, 21.5, 8, 16, 14, 9, 17); f.p('#a9c3dd', 10, 14, 21, 3, 21, 8, 16, 13);
    f.t(B, 4, 20, 17, 6); f.d(INK, 2, 21, 3, 1); f.t(INK, 6, 22, 12, 22); f.t(INK, 14, 21, 17, 22);
  },
  scroll: (f) => { sheet(f); for (const [y, w] of [[8, 9], [11, 8], [14, 6]] as const) f.d('#8b5d31', 8, y, w, 1); f.o(R, 16, 17, 3); f.d('#ffb39a', 15, 16); },
  palantir: (f) => {
    f.p(G, 5, 22.5, 7, 17, 17, 17, 19, 22.5); f.o('#274fae', 12, 10.5, 9); f.within((x, y) => Math.hypot(x - 12, y - 10.5) < 8);
    f.p('#58c4ff', 4, 13, 10, 9, 14, 11, 21, 6, 18, 13, 11, 15); f.within(); f.p(HI, ...starShape(12, 11, 4, 1.1, 4)); f.d('#fff', 7, 5, 3, 1); f.d('#fff', 6, 6, 1, 2);
  },
  burningEye: (f) => {
    f.p(R, 1.5, 14, 3, 6, 6, 9, 7, 2, 11, 6, 13, 1, 16, 6, 19, 3, 19, 9, 22.5, 7, 22.5, 14, 17, 21, 12, 22.5, 7, 21);
    f.p(F, 2.5, 14, 7, 9, 12, 6.5, 17, 9, 21.5, 14, 17, 18, 12, 20, 7, 18); f.o('#ffd84a', 12, 13.2, 5.6, 5.2); f.p(INK, 12, 7.5, 14, 13, 12, 19, 10, 13);
  },
  shield: (f) => {
    const s = [12, 1.5, 21.5, 4, 21, 13, 17, 19, 12, 22.5, 7, 19, 3, 13, 2.5, 4];
    f.p(G, ...s); f.p(U, 12, 4, 19, 6, 18.5, 12.5, 15.5, 17, 12, 19.5, 8.5, 17, 5.5, 12.5, 5, 6); f.p(HI, ...starShape(12, 11, 5.6, 1.9, 4));
  },
  figure: (f) => { bust(f, U, 12, 7.5, 1.12); f.p('#7a4822', 7.5, 7, 8, 3, 12, 1.5, 16, 3, 16.5, 7, 14, 5, 10, 5); f.d(INK, 10, 7); f.d(INK, 13, 7); f.o(G, 12, 14, 1.8); },
  banner: (f) => {
    f.l(B, 2.2, 12, 2, 12, 22); f.l(G, 2.4, 3, 4, 21, 4); f.p(R, 4, 5, 20, 5, 20, 20, 16, 16.5, 12, 20, 8, 16.5, 4, 20);
    f.p(HI, ...starShape(12, 11, 4.6, 1.8, 5)); f.o(G, 12, 2.4, 1.6);
  },
  chest: (f) => {
    f.p(B, 2, 11, 22, 11, 21, 21.5, 3, 21.5); f.p(G, 4, 11, 7, 7, 12, 6, 17, 7, 20, 11); f.p(B, 2, 8, 4, 2.5, 20, 2.5, 22, 8);
    for (const x of [4, 17]) { f.p(G, x, 11, x + 3, 11, x + 3, 21.5, x, 21.5); f.p(G, x, 2.5, x + 3, 2.5, x + 3, 8, x, 8); }
    f.p(S, 10, 11, 14, 11, 14, 16, 10, 16); f.d(INK, 12, 13, 1, 2); f.d(HI, 9, 9, 2, 1); f.d(HI, 14, 8);
  },
  taxes: (f) => {
    f.p(B, 8, 7, 16, 7, 21, 14, 20, 21, 16, 22.5, 8, 22.5, 4, 21, 3, 14); f.p(B, 6, 2, 10, 4, 14, 2, 18, 3, 16, 7, 8, 7); f.l(G, 2.4, 7.5, 7.5, 16.5, 7.5);
    f.o(G, 12, 15, 4.6); f.p('#a4691c', ...starShape(12, 15, 3, 1.2, 4)); f.o(G, 20, 20, 2.8, 2.4);
  },
  plus: (f) => f.p(N, 9, 3, 15, 3, 15, 9, 21, 9, 21, 15, 15, 15, 15, 21, 9, 21, 9, 15, 3, 15, 3, 9, 9, 9),
  minus: (f) => f.p(G, 3, 9, 21, 9, 21, 15, 3, 15),
  fit: (f) => {
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const X = (n: number) => (a ? 24 - n : n), Y = (n: number) => (b ? 24 - n : n);
      f.p(S, X(2), Y(2), X(9), Y(2), X(9), Y(5), X(5), Y(5), X(5), Y(9), X(2), Y(9));
    }
    f.o(G, 12, 12, 3);
  },
  help: (f) => { f.o(U, 12, 12, 10.5); f.l(HI, 3.2, 8.5, 9, 9.5, 6.8, 12, 6, 14.5, 6.8, 15, 9.5, 12, 12, 12, 13.5); f.o(HI, 12, 17.7, 1.8); },
  close: (f) => f.p(S, 2.5, 6, 6, 2.5, 12, 8.5, 18, 2.5, 21.5, 6, 15.5, 12, 21.5, 18, 18, 21.5, 12, 15.5, 6, 21.5, 2.5, 18, 8.5, 12),
  fail: (f) => f.p(R, 2.5, 6, 6, 2.5, 12, 8.5, 18, 2.5, 21.5, 6, 15.5, 12, 21.5, 18, 18, 21.5, 12, 15.5, 6, 21.5, 2.5, 18, 8.5, 12),
  check: (f) => f.p(N, 1.5, 13, 5, 9, 9, 13.5, 19, 2.5, 22.5, 6, 9.5, 21.5),
  dot: (f) => f.o(D, 12, 12, 5),
  soundOn: (f) => { speaker(f); f.l(G, 2.2, 15, 8, 16.5, 12, 15, 16); f.l(G, 2.2, 18.5, 4.5, 21, 12, 18.5, 19.5); },
  dawn: (f) => {
    f.within((_x, y) => y < 15); rays(f, 12, 15, 9.5, 12.2, 7, G, 1, 2); f.o('#ffc83d', 12, 15, 7.5); f.within();
    f.p(U, 1.5, 15, 22.5, 15, 20, 21.5, 4, 21.5); f.d('#ffe9a8', 8, 17, 8, 1); f.d('#ffe9a8', 10, 19, 5, 1);
  },
  dusk: (f) => {
    f.p('#5a3a91', 1.5, 15, 22.5, 15, 20, 21.5, 4, 21.5); f.within((_x, y) => y < 15); f.o(F, 12, 15, 7.5); f.d('#c2412f', 5, 11, 14, 1); f.d('#c2412f', 5, 13, 14, 1); f.within();
    f.d('#ffb06a', 8, 17, 8, 1); f.d('#ffb06a', 10, 19, 5, 1); f.p(HI, ...starShape(19, 4.5, 3, 1, 4)); f.d(HI, 4, 6);
  },
  musicOn: (f) => notes(f, G),
  musicOff: (f) => { notes(f, Q); f.l(R, 3, 3, 3, 21, 21); },
  soundOff: (f) => { speaker(f); f.l(R, 2.8, 15.5, 8.5, 21.5, 15.5); f.l(R, 2.8, 21.5, 8.5, 15.5, 15.5); },
  menu: (f) => { for (const y of [5, 12, 19]) f.l(T, 4, 4, y, 20, y); },
  blood: (f) => { f.p(R, 12, 1, 15, 8, 19.5, 14, 18, 20, 12, 22.5, 6, 20, 4.5, 14, 9, 8); f.o('#ff8d78', 9, 15, 1.7, 2.6); },
  recruitChar: (f) => { bust(f, U, 9, 8.5, 1.05); f.p('#7a4822', 5, 8, 5.5, 4, 9, 2.5, 12.5, 4, 13, 8, 11, 6, 7, 6); f.d(INK, 7, 8); f.d(INK, 10, 8); f.p(N, 17, 2, 20, 2, 20, 5, 23, 5, 23, 8, 20, 8, 20, 11, 17, 11, 17, 8, 14, 8, 14, 5, 17, 5); },
  company: (f) => { bust(f, N, 5.8, 7.5, 0.95); bust(f, R, 18.2, 7.5, 0.95); bust(f, U, 12, 9, 1.05); f.d('#7a4822', 9, 5, 6, 2); f.d(INK, 10, 9); f.d(INK, 13, 9); },
  watch: (f) => { f.p(Q, 6, 9, 18, 9, 20, 22, 4, 22); wall(f, Q, 3, 2, 18, 8, 4); f.p(INK, 8, 6, 16, 6, 16, 9, 8, 9); f.d('#ffd257', 10, 6, 4, 3); f.p(B, 10, 16, 14, 16, 14, 22, 10, 22); },
  torch: (f) => {
    f.p(R, 12, 0.8, 16, 5, 18, 9, 15.5, 13, 8.5, 13, 6, 9, 8, 5, 9.5, 6.5); f.p('#ffd24a', 12, 5, 14.5, 9, 13.5, 12.5, 10.5, 12.5, 9.5, 9);
    f.l(B, 3, 12, 15, 12, 22); f.p(K, 8, 12, 16, 12, 14.5, 16, 9.5, 16); f.d(HI, 12, 9, 1, 3);
  },
  eraser: (f) => { f.p(R, 13, 2, 22.5, 9, 17, 15, 8, 7.5); f.p(U, 8, 7.5, 17, 15, 11, 21.5, 7, 21.5, 1.5, 15.5); f.t('#fff', 10, 7, 14, 3); },
  book: (f) => {
    f.p(W, 5, 4, 21, 4, 21, 21, 5, 21); f.p(P, 3, 2, 19.5, 2, 19.5, 18, 3, 18); f.p(P, 3, 18, 5, 18, 6, 21, 21, 21, 21, 22.5, 4, 22.5);
    f.p(G, 3, 2, 6, 2, 6, 18, 3, 18); f.p(HI, ...starShape(13, 10, 5, 1.8, 4)); f.d(G, 18, 2, 2, 2); f.d(G, 18, 16, 2, 2);
  },
  artifact: (f) => { f.o(G, 12, 15, 8.2, 7.6); f.x(12, 15.5, 4.8, 4.4); f.p(C, 12, 1, 17, 5, 12, 11, 7, 5); f.d('#fff', 10, 4, 2, 1); f.d('#fff', 20, 3); f.d('#fff', 4, 8); },
  camel: (f) => {
    for (const x of [5, 8.5, 14, 17]) f.l(x % 3 ? D : '#b98440', 2.4, x, 14, x, 22);
    f.p(D, 3, 13, 5, 8, 8, 4, 11, 8, 14, 9, 17, 10, 18.5, 4, 19, 2, 22.5, 3, 22.5, 6, 20.5, 6.5, 20, 13, 16.5, 16, 5, 16); f.d(INK, 20, 3); f.p(R, 9, 8, 13.5, 9, 13.5, 14, 9, 14); f.d(G, 9, 13, 5, 1);
  },
  skull: (f) => {
    f.p(W, 7, 14, 17, 14, 16.5, 22, 7.5, 22); f.o(W, 12, 9.5, 9, 8.2); f.o(INK, 8, 11, 2.6); f.o(INK, 16, 11, 2.6); f.p(INK, 12, 13, 13.5, 16, 10.5, 16);
    f.d(R, 8, 11); f.d(R, 15, 11); for (const x of [9, 12, 14]) f.d(INK, x, 18, 1, 4);
  },
  chains: (f) => {
    for (const [x, y] of [[7, 7], [17, 17]] as const) { f.lay(S, (a, b) => { const r = Math.hypot(a - x, b - y); return r < 5.6 && r > 2.9; }); }
    f.l(S, 3.2, 10, 10, 14, 14); f.d(HI, 11, 10);
  },
  loyalty: (f) => { f.p(U, 2, 2, 22, 2, 21, 13, 17, 19, 12, 22.5, 7, 19, 3, 13); f.p(R, 12, 18, 5.5, 11, 6, 7.5, 9, 6.5, 12, 9, 15, 6.5, 18, 7.5, 18.5, 11); f.d('#ffc0ae', 8, 8, 2, 1); },
  heart: (f) => { f.p(R, 12, 22, 2, 12, 1.5, 7, 5, 3, 9, 3, 12, 6.5, 15, 3, 19, 3, 22.5, 7, 22, 12); f.o('#ffa594', 6.5, 7.5, 2.2, 1.6); },
  // places
  camp: (f) => { f.p(D, 12, 3, 22.5, 21, 1.5, 21); f.p('#bb8646', 12, 3, 22.5, 21, 13, 21); f.p(INK, 11, 9, 15, 21, 7.5, 21); f.d(F, 10, 17, 2, 4); f.d('#ffe07a', 10, 19, 2, 2); flagAt(f, 12, 0); },
  village: (f) => { house(f, 3, 5, 14, 16, '#c69542'); f.p(B, 8, 15, 12, 15, 12, 21, 8, 21); lit(f, 14, 15); pine(f, 19.5, 9.5, 0.95); },
  town: (f) => { house(f, 11, 2, 11, 19); house(f, 2, 7, 12, 14, U); f.p(B, 6, 16, 10, 16, 10, 21, 6, 21); lit(f, 16, 14); lit(f, 19, 14); },
  major_town: (f) => {
    spire(f, 9.5, 1, 5, 20, R); house(f, 1.5, 8, 9, 13, U); house(f, 13.5, 8, 9, 13, N); gate(f, 10, 15, 4, 6); lit(f, 5, 16); lit(f, 17, 16); f.d(INK, 11, 9, 2, 2);
  },
  city: (f) => {
    spire(f, 9, 0.8, 6, 20, U); spire(f, 3, 6, 5, 15, R); spire(f, 16, 6, 5, 15, R); wall(f, T, 1.5, 14, 21, 8, 6); gate(f, 10, 17, 4, 5); f.d('#ffd257', 11, 9, 2, 3); f.d('#ffd257', 5, 13, 1, 2); f.d('#ffd257', 18, 13, 1, 2);
  },
  tower: (f) => { f.p(Q, 7, 8, 17, 8, 18.5, 22, 5.5, 22); wall(f, Q, 5, 2, 14, 7, 3); slit(f, 12, 11); gate(f, 10, 17, 4, 5); },
  fort: (f) => {
    const pts = [1.5, 22]; for (let i = 0; i < 6; i++) pts.push(1.5 + i * 3.5, 9, 3.25 + i * 3.5, 6); f.p(B, ...pts, 22.5, 9, 22.5, 22);
    for (let i = 1; i < 6; i++) f.d('#5b3518', Math.round(1.5 + i * 3.5) - 1, 9, 1, 13); f.p(D, 1.5, 12, 22.5, 12, 22.5, 14.5, 1.5, 14.5); gate(f, 9, 15, 6, 7); flagAt(f, 12, 2);
  },
  castle: (f) => { wall(f, Q, 5, 10, 14, 12, 3); wall(f, Q, 1.5, 6, 6.5, 16, 2); wall(f, Q, 16, 6, 6.5, 16, 2); gate(f, 9, 15, 6, 7); slit(f, 4, 11); slit(f, 19, 11); },
  keep: (f) => { wall(f, Q, 6, 2, 12, 20, 3); wall(f, Q, 1.5, 12, 6, 10, 2); wall(f, Q, 16.5, 12, 6, 10, 2); gate(f, 10, 16, 4, 6); lit(f, 9, 7); lit(f, 13, 7); slit(f, 4, 16); slit(f, 19, 16); },
  citadel: (f) => {
    wall(f, W, 8, 4, 8, 14, 2); wall(f, Q, 4, 9, 6, 13, 2); wall(f, Q, 14, 9, 6, 13, 2); wall(f, Q, 1.5, 15, 21, 7.5, 6); gate(f, 10, 17, 4, 5); lit(f, 11, 9); slit(f, 6, 12); slit(f, 17, 12); flagAt(f, 12, 0, G);
  },
  ship: (f) => {
    f.l(B, 2, 12, 2, 12, 17); f.p(W, 13, 3, 21, 9, 21, 14, 13, 14); f.p(W, 11, 4, 3.5, 11, 4, 14, 11, 14); f.p(R, 13, 8, 21, 10, 21, 12, 13, 11);
    f.p(B, 1.5, 15, 22.5, 14, 19, 20, 5, 20); f.d(G, 5, 17, 14, 1); f.p(U, 1.5, 20, 6, 19, 12, 20, 18, 19, 22.5, 20, 21, 22.5, 3, 22.5);
  },
  spring: (f) => { f.l(N, 2.2, 12, 13, 12, 22.5); f.p(N, 12, 20, 5, 19, 3, 15, 9, 16); f.p(N, 12, 20, 19, 19, 21, 15, 15, 16); for (let i = 0; i < 5; i++) { const a = i * 1.257 - 1.57; f.o('#f59bc0', 12 + 4.8 * Math.cos(a), 8 + 4.8 * Math.sin(a), 3.1); } f.o(G, 12, 8, 2.4); },
  summer: (f) => { rays(f, 12, 12, 8.8, 10.6, 8); f.o('#ffc83d', 12, 12, 6.6); },
  autumn: (f) => {
    f.l(B, 2, 12, 16, 11, 22.5); f.p(F, 12, 1.5, 14.5, 6.5, 18, 5, 18, 9, 22.5, 9.5, 19.5, 13, 21, 16.5, 14, 17, 12, 19, 10, 17, 3, 16.5, 4.5, 13, 1.5, 9.5, 6, 9, 6, 5, 9.5, 6.5);
    f.t('#a53a16', 12, 6, 12, 17); f.t('#a53a16', 12, 14, 17, 10); f.t('#a53a16', 12, 14, 7, 10);
  },
  winter: (f) => {
    for (let i = 0; i < 3; i++) { const a = (i * Math.PI) / 3 + Math.PI / 2, x = Math.cos(a) * 10, y = Math.sin(a) * 10; f.l('#a6e4f7', 2.4, 12 - x, 12 - y, 12 + x, 12 + y); }
    for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3 + Math.PI / 2, q = (r: number, s: number): [number, number] => [12 + r * Math.cos(a + s), 12 + r * Math.sin(a + s)]; f.l('#a6e4f7', 1.8, ...q(8.8, 0.36), ...q(5.6, 0), ...q(8.8, -0.36)); }
    f.o(HI, 12, 12, 2.2);
  },
  anchor: (f) => { f.l(S, 3, 12, 7, 12, 21); f.l(S, 3, 3, 14, 5.5, 19, 12, 21.4, 18.5, 19, 21, 14); f.l(G, 3, 7, 9, 17, 9); f.lay(S, (x, y) => { const r = Math.hypot(x - 12, y - 4.4); return r < 3.4 && r > 1.3; }); f.p(S, 1.5, 16, 3, 11.5, 6.5, 15); f.p(S, 22.5, 16, 21, 11.5, 17.5, 15); },
  letter: (f) => { f.p(W, 1.5, 5, 22.5, 5, 22.5, 20, 1.5, 20); f.t(Q, 2, 19, 9, 12); f.t(Q, 21, 19, 14, 12); f.p(W, 1.5, 5, 22.5, 5, 12, 14.5); f.o(R, 12, 13, 3.2); f.d('#ffb39a', 11, 12); },
  stealth: (f) => { f.p('#3a4a6b', 12, 1.5, 18, 5, 20, 13, 22.5, 22, 1.5, 22, 4, 13, 6, 5); f.p(INK, 12, 6, 16, 9, 16, 14, 12, 18, 8, 14, 8, 9); f.d('#8ff3ff', 9, 11, 2, 1); f.d('#8ff3ff', 13, 11, 2, 1); },
  xp: (f) => { f.p(G, ...starShape(12, 12.6, 11.4, 4.9, 5)); f.d(HI, 11, 6, 1, 4); },
  encounter: (f) => { sheet(f); f.l(R, 2.8, 9, 9, 10, 7.6, 12, 7, 14, 7.8, 14.4, 9.6, 12, 11.6, 12, 13); f.o(R, 12, 16.6, 1.6); },
  challenge: (f) => { sword(f, 3, 21, 20, 4); sword(f, 21, 21, 4, 4); f.p(F, ...starShape(12, 10, 5.4, 2.2, 6)); f.o(HI, 12, 10, 1.7); },
  // troops
  heavyCav: (f) => { horse(f, S, R); f.p(G, 8.5, 22.5, 10, 17, 21.5, 17, 21.5, 22.5); f.t(INK, 7, 7, 14, 13); f.d(INK, 12, 9, 1, 2); f.p(G, 10, 4, 12, 0.8, 14, 4.5); },
  lightCav: (f) => { horse(f, B, '#4d2a18'); f.l(G, 1.8, 6, 8, 8, 13); f.l(G, 1.8, 8, 11, 17, 14); },
  heavyInf: (f) => { f.l(B, 2.2, 20, 5, 20, 22); f.p(S, 20, 0.8, 22.4, 5, 20, 8, 17.6, 5); f.p(R, 10, 1.5, 3, 2, 1.5, 9, 5, 7); f.p(S, 3, 9, 6, 3, 10, 2, 14, 4, 16, 9, 15, 13, 4, 13); f.d(INK, 6, 8, 8, 2); f.d(S, 9, 8, 2, 4); f.p(U, 2, 11, 17, 11, 16, 18, 9.5, 22.5, 3, 18); f.p(G, ...starShape(9.5, 15.5, 3.8, 1.5, 4)); },
  lightInf: (f) => { f.l(B, 2.4, 4, 21.5, 18, 6); f.p(S, 22.5, 1.5, 21.5, 7.5, 18.5, 8.5, 16, 6, 17, 3); f.o(N, 9.5, 13.5, 7.4); f.o(G, 9.5, 13.5, 2.6); f.d(HI, 5, 9, 2, 1); },
  archers: (f) => {
    f.t(HI, 5, 2, 5, 21); f.l(B, 2.8, 5, 2, 12, 4, 16.5, 9, 17, 12, 16.5, 15, 12, 20, 5, 22); f.l(D, 1.8, 3, 12, 20, 12); f.p(S, 18.5, 8.5, 23, 12, 18.5, 15.5); f.p(R, 1.2, 9, 5, 11, 5, 13, 1.2, 15); f.d(G, 16, 10, 2, 1); f.d(G, 16, 13, 2, 1);
  },
  levies: (f) => { f.l(B, 2.4, 12, 11, 12, 22.5); f.l(S, 2.4, 6, 2, 6, 8, 9, 11, 15, 11, 18, 8, 18, 2); f.l(S, 2.4, 12, 2, 12, 11); f.p(G, 10, 11, 14, 11, 14, 14, 10, 14); },
  army: (f) => {
    f.l(B, 2, 12, 1.5, 12, 16); f.p(R, 13, 2, 22.5, 3, 19.5, 6, 22.5, 9.5, 13, 9);
    for (const x of [6, 18]) { f.p(U, x - 5, 22.5, x - 4, 17, x + 4, 17, x + 5, 22.5); f.o(S, x, 14.5, 4.2, 4.8); f.p(G, x - 4.6, 13.6, x + 4.6, 13.6, x + 4.6, 15.8, x - 4.6, 15.8); f.d(INK, x - 3, 16, 6, 1); f.l(R, 2, x, 10, x, 8.5); }
  },
  // terrain
  tSea: land('#1f4f9c', (f) => { wave(f, 6, 7); wave(f, 13, 10); wave(f, 5, 13); wave(f, 13, 16); wave(f, 8, 19); }),
  tCoastal: land('#2f8fc0', (f) => { f.p('#5cc7cf', 2, 16, 9, 14, 15, 18, 22, 15, 22, 24, 2, 24); wave(f, 7, 7); wave(f, 13, 11); wave(f, 5, 12); wave(f, 9, 19, '#fff'); }),
  tCoast: land('#2f8fc0', (f) => { f.p('#e8fbff', 2, 1, 22, 1, 22, 11, 16, 14, 9, 12, 2, 16); f.p(D, 2, 1, 22, 1, 22, 9, 16, 12, 9, 10, 2, 14); f.p(N, 2, 1, 22, 1, 22, 6, 15, 8, 8, 6, 2, 10); wave(f, 12, 18); wave(f, 5, 17); }),
  tPlains: land('#94b548', (f) => { f.p('#b9c95a', 2, 14, 10, 12, 22, 16, 22, 24, 2, 24); tuft(f, 5, 10); tuft(f, 13, 8); tuft(f, 8, 18, '#5d8434'); tuft(f, 15, 17, '#5d8434'); }),
  tForest: land('#4d8a3c', (f) => { pine(f, 12, 2, 0.85); pine(f, 6.5, 7, 0.85); pine(f, 17.5, 7, 0.85); pine(f, 12, 10, 0.95, '#3c8a45'); }),
  tHills: land('#93ad4d', (f) => { f.o('#84a043', 16.5, 13, 6.5, 6); f.o('#a0b650', 7.5, 15, 7, 6.5); f.o('#7d9a40', 15, 20.5, 7.5, 6); }),
  tMountains: land('#8c8a72', (f) => {
    f.p('#77758a', 16, 6, 23, 19, 9, 19); f.p('#85839a', 9, 3, 18, 20, 1, 20); f.p('#5c5a75', 9, 3, 18, 20, 11, 20, 9.5, 12); f.p(HI, 9, 3, 12, 9, 10, 8, 9, 10.5, 7.5, 8, 6, 9); f.p(HI, 16, 6, 18.2, 10, 16.5, 9.5, 15, 10.5, 14, 9.5);
  }),
  tSwamp: land('#66763c', (f) => { f.o('#3c7a72', 9, 16, 6.5, 3.6); f.o('#3c7a72', 16, 9, 5, 2.8); f.d('#a4e0c4', 6, 15, 4, 1); f.d('#a4e0c4', 14, 8, 3, 1); for (const [x, y] of [[6, 5], [9, 7], [17, 13], [14, 15]] as const) { f.d('#c8d873', x, y, 1, 6); f.d('#6b3f1d', x, y, 1, 2); } }),
  tDesert: land('#e3bd6c', (f) => { f.o('#ffe07a', 16.5, 6.5, 2.6); f.p('#d29f4c', 2, 13, 9, 9.5, 22, 15, 22, 24, 2, 24); f.p('#eccb80', 2, 18, 13, 14, 22, 19, 22, 24, 2, 24); f.d('#b27f35', 7, 19, 6, 1); }),
  tWaste: land('#6d5650', (f) => { f.l('#3a2525', 2, 8, 16, 8, 8, 5, 5); f.l('#3a2525', 1.8, 8, 11, 12, 7); f.p(F, 13, 13, 15, 15, 14, 18, 18, 21, 15, 21, 12, 18.5); f.d('#ffe07a', 13, 15, 1, 3); f.o(Q, 18, 11, 2.6, 2); f.o(Q, 6, 18, 2, 1.5); }),
} satisfies Record<string, Draw>;

export function glyph(name: keyof typeof GLYPHS): Forge {
  const f = forge(GLYPH_SIZE);
  GLYPHS[name](f);
  f.outline();
  return f;
}

/** The same glyph drawn `scale` times larger: the shapes are recut, not blown up. */
export function glyphAt(name: keyof typeof GLYPHS, scale: number): Forge {
  const f = forge(Math.round(GLYPH_SIZE * scale)), k = (pts: number[]) => pts.map((n) => n * scale);
  const flat = (hex: string, x: number, y: number, w = 1, h = 1) => {
    const l = Math.round(x * scale), t = Math.round(y * scale);
    f.d(hex, l, t, Math.max(1, Math.round((x + w) * scale) - l), Math.max(1, Math.round((y + h) * scale) - t));
  };
  GLYPHS[name]({
    ...f,
    lay: (hex, inside, tone) => f.lay(hex, (x, y) => inside(x / scale, y / scale), tone && ((x, y) => tone(x / scale, y / scale))),
    p: (hex, ...pts) => f.p(hex, ...k(pts)),
    o: (hex, x, y, rx, ry = rx) => f.o(hex, x * scale, y * scale, rx * scale, ry * scale),
    l: (hex, w, ...pts) => f.l(hex, w * scale, ...k(pts)),
    d: flat,
    t: (hex, x, y, u, v) => f.l(hex, scale * 0.9, (x + 0.5) * scale, (y + 0.5) * scale, (u + 0.5) * scale, (v + 0.5) * scale),
    x: (x, y, rx, ry = rx) => f.x(x * scale, y * scale, rx * scale, ry * scale),
    within: (inside) => f.within(inside && ((x, y) => inside(x / scale, y / scale))),
  });
  f.outline();
  return f;
}
