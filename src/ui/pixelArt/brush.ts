export const ink = '#100d21',
  gold = '#ecab54',
  light = '#fff2af';
export function hash(id: string) {
  let n = 2166136261;
  for (const ch of id) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
  return n >>> 0;
}
export function brush(width: number, height: number, id: string) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  let seed = hash(id);
  function rnd(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * n) / 4294967296);
  }
  function box(x: number, y: number, w: number, h: number, c: string) {
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }
  function oval(x: number, y: number, w: number, h: number, c: string) {
    for (let j = -h; j <= h; j++) {
      let r = Math.round(w * Math.sqrt(1 - (j * j) / (h * h)));
      box(x - r, y + j, 2 * r + 1, 1, c);
    }
  }
  function line(x: number, y: number, u: number, v: number, c: string, w = 1) {
    const n = Math.max(Math.abs(u - x), Math.abs(v - y), 1);
    for (let i = 0; i <= n; i++) box(x + ((u - x) * i) / n, y + ((v - y) * i) / n, w, w, c);
  }
  function poly(c: string, ...p: number[]) {
    ctx.fillStyle = c;
    for (let y = 0; y < height; y++) {
      const xs: number[] = [];
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        if (p[i + 1]! > y != p[j + 1]! > y)
          xs.push(Math.round(p[i]! + ((y - p[i + 1]!) * (p[j]! - p[i]!)) / (p[j + 1]! - p[i + 1]!)));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k < xs.length; k += 2) box(xs[k]!, y, xs[k + 1]! - xs[k]! + 1, 1, c);
    }
  }
  function gem(x: number, y: number, r: number) {
    for (const [s, c] of [
      [r + 2, ink],
      [r + 1, gold],
      [r, '#72247d'],
      [r - 1, '#e248b7'],
    ] as const)
      poly(c, x, y - s - 2, x + s, y, x, y + s + 2, x - s, y);
    line(x - 1, y, x, y - r + 1, '#ffecdb');
  }
  function star(x: number, y: number, r: number) {
    box(x - r, y, 2 * r + 1, 1, '#bdfaff');
    box(x, y - r - 1, 1, 2 * r + 3, 'white');
  }

  return { canvas, ctx, box, oval, line, poly, gem, star, rnd };
}
