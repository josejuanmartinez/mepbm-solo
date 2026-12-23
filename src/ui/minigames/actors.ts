/** Little people for the minigame scenes. */
import type { GameState } from '../../engine/types';
import type { Character } from '../../engine/types';
import { armOf, FENCER, FIGURE, figure, type Motion, type Stance, type Trait } from '../map/figures';
import { riderAnchor, riderFigure } from '../map/riders';
import { heroCrest, unitLook } from '../map/sprites';

export interface Actor { x: number; y: number; dx?: number; dy?: number; spin?: number; flip?: boolean; motion?: Motion['kind']; stance?: Stance | undefined; mounted?: boolean; fade?: number; beat?: number; k?: number; trait?: Trait | null }

export function troupe(state: GameState, nationId: string | null, color?: string, person?: Character) {
  const own = nationId ? unitLook(nationId, state.scenarioId, person) : 'northman', look = heroCrest(own)?.coat ?? own;
  const paint = color ?? (nationId ? state.nations[nationId]?.color : undefined) ?? '#7a6a58';
  return (ctx: CanvasRenderingContext2D, a: Actor): void => {
    const k = a.k ?? .62, coat = look === 'rider' ? 'northman' : look, beat = Math.floor(a.beat ?? 0) % (a.motion === 'walk' ? 8 : 16);
    // Swordplay needs a blade and a shield: bows and staves stay at home.
    const blade = ['bow', 'staff', 'none'].includes(armOf(coat)), fencer: Trait = { key: 'fencer', shield: true, ...(blade ? { arm: 'sword' as const } : {}) };
    const frame = a.mounted ? riderAnchor : a.stance ? FENCER : FIGURE;
    const art = a.mounted ? riderFigure(paint, { kind: a.motion ?? 'idle', beat })
      : figure(paint, coat, a.stance ? { kind: 'still', beat: Math.min(7, beat), stance: a.stance } : { kind: a.motion ?? 'idle', beat }, k, null, false, a.trait === undefined && person ? fencer : a.trait ?? null);
    ctx.save();
    if (a.fade !== undefined) ctx.globalAlpha = a.fade;
    ctx.fillStyle = '#0006';
    ctx.fillRect(Math.round(a.x + (a.dx ?? 0) - 12 * k), a.y - 1, Math.round(26 * k), 2);
    ctx.translate(Math.round(a.x + (a.dx ?? 0)), Math.round(a.y + (a.dy ?? 0)));
    if (a.flip) ctx.scale(-1, 1);
    // Tumbling turns about the belt, not the feet.
    if (a.spin) { ctx.translate(0, -22 * k); ctx.rotate(a.spin); ctx.translate(0, 22 * k); }
    if (a.mounted) ctx.drawImage(art, Math.round(-frame.ox * k * 1.1), Math.round(-frame.oy * k * 1.1), art.width * k * 1.1, art.height * k * 1.1);
    else ctx.drawImage(art, Math.round(-frame.ox * k), Math.round(-frame.oy * k));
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

/** Where a blow is coming: a hot streak crossing at its height, from the right edge to the fighter at `x`. */
export function sweep(ctx: CanvasRenderingContext2D, w: number, x: number, y: number, t: number, straight: boolean): void {
  const head = w - (w - x) * t, len = (w - x) * .45;
  ctx.save();
  for (let i = 0; i < 12; i++) {
    const at = head + (i / 12) * len;
    if (at > w) break;
    ctx.globalAlpha = (1 - i / 12) * .85;
    ctx.fillStyle = i < 2 ? '#fff3b8' : i < 6 ? '#ff9a3c' : '#d8402a';
    const h = Math.max(1, Math.round((straight ? 2 : 4) * (1 - i / 14))), bow = straight ? 0 : Math.round(Math.sin((at - x) / (w - x) * Math.PI) * -5);
    ctx.fillRect(Math.round(at), Math.round(y + bow - h / 2), Math.ceil(len / 12) + 1, h);
  }
  ctx.restore();
}
