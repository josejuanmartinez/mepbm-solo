import { brush } from './brush';

let cached: HTMLCanvasElement | undefined;

export function whiteCity() {
  if (cached) return cached;
  const { canvas, box, oval, poly } = brush(161, 134, 'whiteCity');
  const x = 80;
  for (let i = 0; i < 7; i++) {
    const w = 17 + 10 * i,
      y = 42 + 13 * i;
    oval(x, y, w, 13, '#595369');
    oval(x, y - 4, w, 11, '#eaddbd');
    box(x - w, y - 5, w, 8, '#fff8dd');
    for (let j = -w + 3; j < w; j += 7) {
      const arc = y + Math.round(8 * Math.sqrt(1 - (j / w) ** 2));
      box(x + j, arc - 8, 3, 4, '#ffffeb');
      box(x + j, arc - 2, 2, 4, '#755b69');
    }
  }
  box(x - 4, 9, 8, 105, '#fff8dd');
  box(x, 9, 4, 105, '#c7af91');
  poly('#566389', x - 6, 13, x, 1, x + 6, 13);
  for (let j = 18; j < 48; j += 7) box(x - 2, j, 2, 4, '#524259');
  oval(x, 123, 8, 10, '#4c3340');
  box(x - 8, 123, 17, 5, '#4c3340');
  cached = canvas;
  return canvas;
}
