import { hexToPixel } from '../../engine/hex';
import { isWater, type GameState, type RulesConfig } from '../../engine/types';
import { armySide, hasWarships } from '../logic/nation';
import { isArmyMove, isMovementOrder, previewRoute } from '../logic/orders';
import { HEX_SIZE, worldToScreen, type Camera, type Viewport } from './camera';
import { routePoint } from './route';
import { walkFrames, walkIndex, armySprite, characterSprite, drawSprite, shipSprite, unitLook } from './sprites';

type Paint = (ctx: CanvasRenderingContext2D, cam: Camera, vp: Viewport, elapsed: number) => void;

// Separate from replay movement. Rebuilding the order list preserves unchanged clocks.
export class OrderEffects {
  get active() { return this.loops.size > 0; }
  private loops = new Map<string, { start: number; paint: Paint }>();

  sync(state: GameState, rules: RulesConfig) {
    const next = new Map<string, { start: number; paint: Paint }>();
    const now = performance.now();
    const offsets = new Map<string, number>();
    for (const o of state.pendingOrders) {
      const c = state.characters[o.characterId];
      if (!c || c.nationId !== state.playerNationId || !state.hexes[c.hex]) continue;
      const key = JSON.stringify([state.turn, c.hex, o]);
      const start = this.loops.get(key)?.start ?? now;
      const origin = hexToPixel(state.hexes[c.hex]!, HEX_SIZE);
      if (isMovementOrder(o.code)) {
        const plan = previewRoute(state, c, o, rules);
        if (!plan?.reachable.length) continue;
        const path = [plan.route[0]!, ...plan.reachable].map(id => state.hexes[id]!);
        const points = path.map(h => hexToPixel(h, HEX_SIZE));
        const end = points.length - 1;
        const army = isArmyMove(o.code);
        const look = unitLook(c.nationId, state.scenarioId, c);
        const color = state.nations[c.nationId]!.color;
        const side = armySide(state, c.nationId);
        const war = army && hasWarships(c.armyId ? state.armies[c.armyId] : undefined);
        next.set(key, { start, paint(ctx, cam, vp, ms) {
          const step = Math.min(end,(ms / 1150) % (end + .42));
          const i = Math.min(end - 1,Math.floor(step));
          const p = worldToScreen(cam, vp, routePoint(points, step));
          const scale = Math.min(80, cam.zoom * 1.3);
          const water = isWater(path[Math.min(end, Math.round(step))]!.terrain);
          const pose = step === end ? 'rest' : walkFrames[walkIndex(step)]!;
          const sprite = water ? shipSprite(color, war, army, Math.floor(ms / 170) % 4)
            : army ? armySprite(color, side, look, pose) : characterSprite(color, look, pose);
          ctx.globalAlpha = 1;
          ctx.fillStyle = water ? '#cdfaff' : '#ffda76';
          for (let j = 1; j <= 6; j++) {
            const t = step - j * .08;
            if (t <= 0 || t >= end) continue;
            const q = worldToScreen(cam, vp, routePoint(points, t));
            ctx.fillRect(Math.round(q.x), Math.round(q.y + Math.sin(j * 7 + ms / 200) * 3), 2, 2);
          }
          ctx.save();
          ctx.translate(Math.round(p.x),Math.round(p.y));
          if(points[i+1]!.x < points[i]!.x)ctx.scale(-1,1);
          drawSprite(ctx, sprite, 0, 0, scale);
          ctx.restore();
        }});
        continue;
      }
      const spell = /spell|scry|artifact/.test(o.code);
      const battle = /attack|defend|destroy|challenge|assassinate/.test(o.code);
      const spy = /scout|steal|spy|sabotage|kidnap/.test(o.code);
      const color = spell ? '#85faff' : battle ? '#ff784c' : spy ? '#c3a2ff' : '#ffd76d';
      const index = offsets.get(c.hex) ?? 0;
      offsets.set(c.hex, index + 1);
      next.set(key, { start, paint(ctx, cam, vp, ms) {
        const center = worldToScreen(cam, vp, origin);
        const radius = Math.min(46, cam.zoom * .69);
        const t = ms / 1000 + index * 1.37;
        const phase = t % 2.6;
        if (phase > 1.9) return;
        const alpha = Math.sin(Math.PI * phase / 1.9);
        const px = cam.zoom >= 38 ? 2 : 1;
        const dot = (x: number, y: number, w = 1, h = 1) =>
          ctx.fillRect(Math.round(center.x + x), Math.round(center.y + y), px*w, px*h);
        ctx.fillStyle = color;
        ctx.globalAlpha = alpha;
        if (battle) {
          for (const sign of [-1,1]) for (let j = -3; j <= 3; j++)
            dot(sign*j*px, -radius+j*px);
          ctx.fillStyle = '#fff6cb';
          dot(-px,-radius,3);
        } else if (spy) {
          ctx.beginPath();
          ctx.arc(center.x, center.y, radius * phase / 1.9, 0, Math.PI*2);
          ctx.strokeStyle = color;
          ctx.lineWidth = px;
          ctx.stroke();
        } else {
          for (let j = 0; j < (spell ? 9 : 4); j++) {
            const a = t * 2 + j * 2.4;
            const u = (t + j * .37) % 1;
            const x = radius * Math.cos(a), y = radius * (spell ? .58*Math.sin(a)-.65*u : -u);
            ctx.globalAlpha = alpha * Math.sin(Math.PI*u);
            ctx.fillStyle = color;
            dot(x-px,y,3);
            dot(x,y-2*px,1,5);
            ctx.fillStyle = '#fffde3';
            dot(x,y);
          }
        }
      }});
    }
    this.loops = next;
  }

  draw(ctx: CanvasRenderingContext2D, cam: Camera, vp: Viewport, now: number) {
    if (!this.loops.size) return false;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (const { start, paint } of this.loops.values()) paint(ctx, cam, vp, now-start);
    ctx.restore();
    return true;
  }
}
