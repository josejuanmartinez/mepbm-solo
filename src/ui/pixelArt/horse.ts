import { box } from '../panels/landscape';
export function horse(ctx: CanvasRenderingContext2D, step: number, heavy: boolean) {
  const coat = heavy ? '#53342d' : '#a65832';
  for (const d of [-1, 1])
    for (const k of [-1, 1]) {
      const x = d * 7 + k * 2;
      box(ctx, '#39242a', x, -8, 2, 5);
      box(ctx, '#241d26', x + Math.round(k * step), -4, 2, 4);
    }
  box(ctx, '#291d23', -12, -15, 23, 9);
  box(ctx, coat, -11, -14, 21, 7);
  box(ctx, '#392127', -15, -14, 4, 8);
  box(ctx, coat, 7, -20, 5, 11);
  box(ctx, heavy ? '#93939b' : '#ce8551', 9, -21, 7, 6);
  box(ctx, coat, 13, -18, 5, 4);
  box(ctx, '#221621', 12, -20, 1, 1);
  box(ctx, '#23191e', 8, -23, 2, 5);
  box(ctx, '#e5bf74', -5, -14, 10, 5);
}
