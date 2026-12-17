/**
 * Animated pixel-art backdrop for the title screen: a dusk sky with twinkling
 * stars and a moon, layered mountain ridges, a hill-top keep with flickering
 * windows, drifting clouds and rising embers. Rendered at low resolution (one
 * art pixel = PIXEL css px) and upscaled with `image-rendering: pixelated`.
 * The loop stops by itself once the canvas leaves the document.
 */
import { prng } from '../theme/textures';

const PIXEL = 3;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

interface Star { x: number; y: number; phase: number; speed: number; big: boolean }
interface Cloud { x: number; y: number; w: number; speed: number; puffs: [number, number, number][] }
interface Ember { x: number; y: number; vy: number; vx: number; life: number }

const SKY: [number, [number, number, number]][] = [
  [0, [10, 12, 34]],
  [0.35, [30, 26, 66]],
  [0.6, [74, 40, 78]],
  [0.78, [150, 66, 64]],
  [0.9, [214, 128, 70]],
  [1, [240, 182, 104]],
];

function skyAt(t: number): [number, number, number] {
  for (let i = 1; i < SKY.length; i++) {
    const [t1, c1] = SKY[i]!;
    const [t0, c0] = SKY[i - 1]!;
    if (t <= t1) {
      const k = (t - t0) / (t1 - t0);
      return [c0[0] + (c1[0] - c0[0]) * k, c0[1] + (c1[1] - c0[1]) * k, c0[2] + (c1[2] - c0[2]) * k];
    }
  }
  return SKY[SKY.length - 1]![1];
}

/** Midpoint-displacement ridge heights (0..1) of length n. */
function ridge(n: number, rough: number, rnd: () => number): number[] {
  let size = 1;
  while (size < n) size *= 2;
  const h = new Array<number>(size + 1).fill(0);
  h[0] = rnd();
  h[size] = rnd();
  let step = size;
  let amp = 1;
  while (step > 1) {
    const half = step / 2;
    for (let i = half; i < size; i += step) h[i] = (h[i - half]! + h[i + half]!) / 2 + (rnd() - 0.5) * amp;
    step = half;
    amp *= rough;
  }
  const min = Math.min(...h);
  const max = Math.max(...h);
  return h.slice(0, n).map((v) => (v - min) / (max - min || 1));
}

export function startTitleScene(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  let W = 0;
  let H = 0;
  let bg: HTMLCanvasElement | null = null;
  let stars: Star[] = [];
  let clouds: Cloud[] = [];
  let windows: { x: number; y: number; on: boolean }[] = [];
  const embers: Ember[] = [];
  let shooting: { x: number; y: number; vx: number; vy: number; life: number } | null = null;
  const rnd = prng(20261217);

  const build = (): void => {
    const cw = Math.max(1, Math.ceil(canvas.clientWidth / PIXEL));
    const ch = Math.max(1, Math.ceil(canvas.clientHeight / PIXEL));
    if (cw === W && ch === H && bg) return;
    W = cw;
    H = ch;
    canvas.width = W;
    canvas.height = H;
    const r = prng(7);
    bg = document.createElement('canvas');
    bg.width = W;
    bg.height = H;
    const b = bg.getContext('2d');
    if (!b) return;
    // dithered sky
    const img = b.createImageData(W, H);
    const horizon = H * 0.72;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const d = (BAYER[(y & 3) * 4 + (x & 3)]! / 16 - 0.5) * 0.06;
        const t = Math.min(1, Math.max(0, y / horizon + d));
        const q = 8; // posterise
        const c = skyAt(Math.round(t * q * 3) / (q * 3));
        const i = (y * W + x) * 4;
        img.data[i] = c[0];
        img.data[i + 1] = c[1];
        img.data[i + 2] = c[2];
        img.data[i + 3] = 255;
      }
    }
    b.putImageData(img, 0, 0);
    // moon
    const mx = Math.round(W * 0.2);
    const my = Math.round(H * 0.2);
    const mr = Math.max(6, Math.round(H * 0.06));
    b.fillStyle = 'rgba(255,240,200,0.08)';
    for (let k = 3; k >= 1; k--) {
      b.beginPath();
      b.arc(mx, my, mr + k * 4, 0, Math.PI * 2);
      b.fill();
    }
    for (let y = -mr; y <= mr; y++) {
      const hw = Math.round(Math.sqrt(mr * mr - y * y));
      b.fillStyle = '#f4e9c8';
      b.fillRect(mx - hw, my + y, hw * 2, 1);
      b.fillStyle = '#d8c9a0';
      b.fillRect(mx + Math.round(hw * 0.35), my + y, Math.max(0, Math.round(hw * 0.65)), 1);
    }
    b.fillStyle = '#cdbd93';
    b.fillRect(mx - Math.round(mr * 0.4), my - Math.round(mr * 0.3), Math.max(1, Math.round(mr * 0.3)), Math.max(1, Math.round(mr * 0.25)));
    b.fillRect(mx + Math.round(mr * 0.1), my + Math.round(mr * 0.3), Math.max(1, Math.round(mr * 0.25)), Math.max(1, Math.round(mr * 0.2)));
    // mountain layers (far to near)
    const layers: { base: number; amp: number; rough: number; col: string; snow?: string }[] = [
      { base: 0.6, amp: 0.2, rough: 0.55, col: '#5a3a5e', snow: '#8e6c86' },
      { base: 0.7, amp: 0.16, rough: 0.5, col: '#3a2645' },
      { base: 0.8, amp: 0.1, rough: 0.45, col: '#24172c' },
    ];
    for (const L of layers) {
      const hts = ridge(W, L.rough, r);
      for (let x = 0; x < W; x++) {
        const top = Math.round(H * (L.base - hts[x]! * L.amp));
        b.fillStyle = L.col;
        b.fillRect(x, top, 1, H - top);
        if (L.snow && hts[x]! > 0.72) {
          b.fillStyle = L.snow;
          b.fillRect(x, top, 1, Math.max(1, Math.round((hts[x]! - 0.72) * H * 0.12)));
        }
      }
      // mist band above the next layer
      b.fillStyle = 'rgba(230,150,120,0.08)';
      b.fillRect(0, Math.round(H * (L.base + 0.02)), W, Math.max(1, Math.round(H * 0.025)));
    }
    // hill with a keep on the right
    const hillX = Math.round(W * 0.74);
    const hillW = Math.round(W * 0.22);
    const hillTop = Math.round(H * 0.7);
    b.fillStyle = '#160d1a';
    for (let x = -hillW; x <= hillW; x++) {
      const t = x / hillW;
      const y = Math.round(hillTop + (H * 0.16) * t * t);
      b.fillRect(hillX + x, y, 1, H - y);
    }
    const u = Math.max(2, Math.round(H / 90));
    const keep = (x: number, w: number, h: number, crenel = true, roof = false): void => {
      const top = hillTop - h;
      b.fillRect(x, top, w, h + 2);
      if (crenel) for (let i = 0; i < w; i += u * 2) b.fillRect(x + i, top - u, u, u);
      if (roof) {
        for (let k = 0; k < w; k++) {
          const hh = Math.round((w / 2 - Math.abs(k - w / 2)) * 1.3);
          b.fillRect(x + k, top - hh, 1, hh);
        }
      }
    };
    b.fillStyle = '#160d1a';
    keep(hillX - 9 * u, 18 * u, 6 * u);
    keep(hillX - 4 * u, 8 * u, 15 * u);
    keep(hillX - 12 * u, 4 * u, 11 * u, false, true);
    keep(hillX + 8 * u, 4 * u, 12 * u, false, true);
    keep(hillX - 1 * u, 2 * u, 19 * u, false, true);
    // banner on the keep
    b.fillRect(hillX, hillTop - 24 * u, Math.max(1, Math.round(u / 2)), 5 * u);
    b.fillStyle = '#a3241c';
    b.fillRect(hillX + Math.max(1, Math.round(u / 2)), hillTop - 24 * u, 3 * u, 2 * u);
    windows = [
      { x: hillX - 2 * u, y: hillTop - 11 * u, on: true },
      { x: hillX + 1 * u, y: hillTop - 11 * u, on: true },
      { x: hillX - 1 * u, y: hillTop - 7 * u, on: false },
      { x: hillX - 11 * u, y: hillTop - 7 * u, on: true },
      { x: hillX + 9 * u, y: hillTop - 8 * u, on: true },
      { x: hillX - 6 * u, y: hillTop - 3 * u, on: true },
      { x: hillX + 4 * u, y: hillTop - 3 * u, on: false },
    ];
    // forest silhouette in front
    const trees = ridge(W, 0.7, r);
    for (let x = 0; x < W; x++) {
      const top = Math.round(H * (0.9 - trees[x]! * 0.05) - ((x * 7) % 5 === 0 ? 3 : 0));
      b.fillStyle = '#0d0810';
      b.fillRect(x, top, 1, H - top);
    }
    for (let i = 0; i < W / 9; i++) {
      const x = Math.round(r() * W);
      const hgt = Math.round(H * (0.05 + r() * 0.05));
      const base = Math.round(H * 0.92);
      for (let k = 0; k < hgt; k++) {
        const hw = Math.round((k / hgt) * hgt * 0.32);
        b.fillRect(x - hw, base - hgt + k, hw * 2 + 1, 1);
      }
    }
    // stars (only in the upper sky)
    stars = Array.from({ length: Math.round((W * H) / 260) }, () => ({
      x: Math.floor(rnd() * W),
      y: Math.floor(rnd() * H * 0.6 * rnd()),
      phase: rnd() * Math.PI * 2,
      speed: 0.6 + rnd() * 2.2,
      big: rnd() < 0.08,
    }));
    clouds = Array.from({ length: 5 }, (_, i) => {
      const w = Math.round(W * (0.1 + rnd() * 0.12));
      return {
        x: rnd() * W,
        y: H * (0.12 + i * 0.09 + rnd() * 0.04),
        w,
        speed: 1.2 + rnd() * 2.5,
        puffs: Array.from({ length: 6 }, () => [rnd() * w, (rnd() - 0.5) * w * 0.12, w * (0.1 + rnd() * 0.12)] as [number, number, number]),
      };
    });
  };

  let last = performance.now();
  let acc = 0;
  let time = 0;
  const frame = (now: number): void => {
    if (!canvas.isConnected) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += dt;
    if (acc < 1 / 30) {
      requestAnimationFrame(frame);
      return;
    }
    time += acc;
    const step = acc;
    acc = 0;
    build();
    if (!bg) return;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bg, 0, 0);
    // stars
    for (const s of stars) {
      const a = 0.45 + 0.55 * Math.sin(time * s.speed + s.phase);
      if (a < 0.15) continue;
      ctx.fillStyle = `rgba(255,246,220,${a.toFixed(2)})`;
      ctx.fillRect(s.x, s.y, 1, 1);
      if (s.big && a > 0.7) {
        ctx.fillStyle = `rgba(255,246,220,${(a * 0.5).toFixed(2)})`;
        ctx.fillRect(s.x - 1, s.y, 1, 1);
        ctx.fillRect(s.x + 1, s.y, 1, 1);
        ctx.fillRect(s.x, s.y - 1, 1, 1);
        ctx.fillRect(s.x, s.y + 1, 1, 1);
      }
    }
    // shooting star
    if (!shooting && rnd() < step * 0.08) shooting = { x: rnd() * W * 0.7 + W * 0.2, y: rnd() * H * 0.25, vx: -W * 0.5, vy: H * 0.18, life: 0.7 };
    if (shooting) {
      shooting.life -= step;
      shooting.x += shooting.vx * step;
      shooting.y += shooting.vy * step;
      for (let k = 0; k < 8; k++) {
        ctx.fillStyle = `rgba(255,240,210,${((1 - k / 8) * Math.max(0, shooting.life)).toFixed(2)})`;
        ctx.fillRect(Math.round(shooting.x - (shooting.vx / W) * k * 3), Math.round(shooting.y - (shooting.vy / W) * k * 3), 1, 1);
      }
      if (shooting.life <= 0) shooting = null;
    }
    // clouds
    for (const c of clouds) {
      c.x += c.speed * step;
      if (c.x > W + c.w) c.x = -c.w * 1.2;
      for (const [px, py, r] of c.puffs) {
        const cx = Math.round(c.x + px);
        const cy = Math.round(c.y + py);
        const rr = Math.max(1, Math.round(r * 0.45));
        for (let y = -rr; y <= rr; y++) {
          const hw = Math.round(Math.sqrt(rr * rr - y * y) * 2.2);
          ctx.fillStyle = y < 0 ? 'rgba(120,90,130,0.22)' : 'rgba(70,46,84,0.25)';
          ctx.fillRect(cx - hw, cy + y, hw * 2, 1);
        }
      }
    }
    // keep windows flicker
    const wu = Math.max(1, Math.round(H / 140));
    for (const w of windows) {
      if (rnd() < step * 0.3) w.on = !w.on;
      ctx.fillStyle = w.on ? (Math.sin(time * 9 + w.x) > -0.6 ? '#f4c542' : '#e57b2c') : '#2a1a10';
      ctx.fillRect(w.x, w.y, wu, wu * 2);
    }
    // embers rising from the forest
    if (embers.length < 28 && rnd() < step * 10) embers.push({ x: rnd() * W, y: H * (0.92 + rnd() * 0.08), vy: -(5 + rnd() * 9), vx: (rnd() - 0.5) * 4, life: 3 + rnd() * 4 });
    for (let i = embers.length - 1; i >= 0; i--) {
      const e = embers[i]!;
      e.life -= step;
      e.y += e.vy * step;
      e.x += (e.vx + Math.sin(time * 2 + i) * 3) * step;
      if (e.life <= 0) {
        embers.splice(i, 1);
        continue;
      }
      ctx.fillStyle = `rgba(255,${150 + Math.round(e.life * 15)},70,${Math.min(1, e.life / 2).toFixed(2)})`;
      ctx.fillRect(Math.round(e.x), Math.round(e.y), 1, 1);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
