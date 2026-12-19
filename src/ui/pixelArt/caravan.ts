import { RESOURCE_KINDS, type ResourceKind } from '../../engine/types';
import { ICONS, PALETTE, RESOURCE_ICONS } from '../icons';
import { box } from '../panels/landscape';
import { horse } from './horse';

type Cargo = ResourceKind | 'gold';
export function cargoOf(value: unknown): Cargo | undefined {
  return value === 'gold' ? value : RESOURCE_KINDS.find((k) => k === value);
}

// Local ground line is y=0. The wheels follow distance, so they stop with the horse.
export function caravan(ctx: CanvasRenderingContext2D, distance: number, cargo?: Cargo, left = false) {
  const phase = distance / 5;
  const bounce = Math.round(Math.sin(phase * 2) * 0.7);
  const wood = '#a8522c',
    outline = '#241821',
    brass = '#ffca65';
  ctx.save();
  if (left) ctx.scale(-1, 1);
  box(ctx, '#1c112b66', -39, -2, 72, 3);
  box(ctx, outline, -13, -10, 33, 3);
  box(ctx, brass, -13, -10, 33, 1);
  ctx.save();
  ctx.translate(22, 0);
  horse(ctx, Math.sin(phase) * 2, false);
  box(ctx, '#7f2c2d', -6, -15, 11, 6);
  box(ctx, brass, -6, -10, 11, 1);
  ctx.restore();
  ctx.save();
  ctx.translate(-20, bounce);
  if (cargo) {
    const rows = ICONS[cargo === 'gold' ? 'gold' : RESOURCE_ICONS[cargo]];
    ctx.save();
    if (left) ctx.scale(-1, 1);
    rows.forEach((row, y) =>
      [...row].forEach((v, x) => {
        if (PALETTE[v]) box(ctx, PALETTE[v]!, x * 2 - 12, y * 2 - 37, 2, 2);
      }),
    );
    ctx.restore();
  } else {
    for (let i = -16; i <= 16; i++) {
      const h = Math.round(Math.sqrt(256 - i * i));
      box(ctx, outline, i, -16 - h, 1, h + 3);
      if (h > 2) box(ctx, i % 8 === 0 ? '#ab6441' : i < 2 ? '#ffde91' : '#dfaa62', i, -14 - h, 1, h);
    }
    box(ctx, '#513346', -5, -24, 11, 11);
    box(ctx, '#fbba54', -3, -22, 7, 9);
  }
  box(ctx, outline, -19, -16, 38, 10);
  box(ctx, wood, -17, -14, 34, 6);
  box(ctx, brass, -17, -15, 34, 2);
  for (const x of [-15, -5, 5, 14]) box(ctx, '#602a25', x, -14, 2, 6);
  ctx.restore();
  for (const x of [-31, -10]) {
    for (let i = -5; i <= 5; i++) {
      const w = Math.round(Math.sqrt(25 - i * i));
      box(ctx, outline, x - w, -5 + i, w * 2 + 1, 1);
    }
    for (let i = 0; i < 4; i++) {
      const a = phase + (i * Math.PI) / 2;
      for (let j = 1; j <= 4; j++) box(ctx, '#ce8341', x + j * Math.cos(a), -5 + j * Math.sin(a), 1, 1);
    }
    box(ctx, brass, x - 1, -6, 3, 3);
  }
  ctx.restore();
}
