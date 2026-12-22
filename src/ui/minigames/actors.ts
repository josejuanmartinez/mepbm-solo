/** Little people for the minigame scenes. */
import type { GameState } from '../../engine/types';
import { FIGURE, figure, type Motion, type Trait } from '../map/figures';
import { heroCrest, unitLook } from '../map/sprites';

export interface Actor { x: number; y: number; dx?: number; dy?: number; spin?: number; flip?: boolean; motion?: Motion['kind']; beat?: number; k?: number; trait?: Trait | null }

export function troupe(state: GameState, nationId: string | null, color?: string) {
  const own = nationId ? unitLook(nationId, state.scenarioId) : 'northman', look = heroCrest(own)?.coat ?? own;
  const paint = color ?? (nationId ? state.nations[nationId]?.color : undefined) ?? '#7a6a58';
  return (ctx: CanvasRenderingContext2D, a: Actor): void => {
    const k = a.k ?? .62, art = figure(paint, look === 'rider' ? 'northman' : look, { kind: a.motion ?? 'idle', beat: Math.floor(a.beat ?? 0) % 16 }, k, null, false, a.trait ?? null);
    ctx.save();
    ctx.fillStyle = '#0006';
    ctx.fillRect(Math.round(a.x + (a.dx ?? 0) - 12 * k), a.y - 1, Math.round(26 * k), 2);
    ctx.translate(Math.round(a.x + (a.dx ?? 0)), Math.round(a.y + (a.dy ?? 0)));
    if (a.flip) ctx.scale(-1, 1);
    // Tumbling turns about the belt, not the feet.
    if (a.spin) { ctx.translate(0, -22 * k); ctx.rotate(a.spin); ctx.translate(0, 22 * k); }
    ctx.drawImage(art, Math.round(-FIGURE.ox * k), Math.round(-FIGURE.oy * k));
    ctx.restore();
  };
}

/** Banded sky over ground, in two colours. */
export function backdrop(ctx: CanvasRenderingContext2D, w: number, h: number, sky: string[], ground: string[], horizon: number): void {
  sky.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(0, Math.floor((horizon / sky.length) * i), w, Math.ceil(horizon / sky.length) + 1); });
  ground.forEach((c, i) => { ctx.fillStyle = c; const s = (h - horizon) / ground.length; ctx.fillRect(0, Math.floor(horizon + s * i), w, Math.ceil(s) + 1); });
  ctx.fillStyle = '#0002';
  for (let i = 0; i < w / 5; i++) ctx.fillRect((i * 67) % w, horizon + 3 + ((i * 29) % Math.max(1, h - horizon - 4)), 5, 1);
}

export const burst = (ctx: CanvasRenderingContext2D, x: number, y: number, t: number, color = '#ffd76a'): void => {
  if (t < 0 || t > 1) return;
  ctx.fillStyle = color;
  for (let i = 0; i < 10; i++) { const a = i * .63, r = 4 + t * 20, s = t < .5 ? 3 : 2; ctx.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r), s, s); }
};
