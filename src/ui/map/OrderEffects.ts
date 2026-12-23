import { hexToPixel } from '../../engine/hex';
import { isWater, type GameState, type RulesConfig } from '../../engine/types';
import { armySide, hasWarships } from '../logic/nation';
import { isArmyMove, isMovementOrder, previewRoute } from '../logic/orders';
import { HEX_SIZE, worldToScreen, type Camera, type Viewport } from './camera';
import { routePoint } from './route';
import { walkFrames, walkIndex, armySprite, drawSprite, shipSprite, unitLook, heroCrest } from './sprites';
import { figure, FIGURE } from './figures';
import { mountedSprite } from './mounted';
import { drawPennant, drawPrint, printsAlong, PRINT_GAP, trailShift, type Mover } from './trail';

/** Milliseconds a unit takes to cross a hex. */
const PACE = 760;
type Paint = (ctx: CanvasRenderingContext2D, cam: Camera, vp: Viewport, elapsed: number) => void;

/** A drawn-up move, for the renderer's still trail. */
export interface OrderTrail { characterId: string; path: string[]; mover: Mover; color: string; shift: { x: number; y: number } }

// Separate from replay movement. Rebuilding the order list preserves unchanged clocks.
export class OrderEffects {
  get active() { return this.loops.size > 0; }
  trails: OrderTrail[] = [];
  private loops = new Map<string, { start: number; paint: Paint }>();

  sync(state: GameState, rules: RulesConfig) {
    const next = new Map<string, { start: number; paint: Paint }>();
    const now = performance.now();
    const offsets = new Map<string, number>(), leaving = new Map<string, number>();
    this.trails = [];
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
        const order = leaving.get(c.hex) ?? 0, shift = trailShift(order);
        leaving.set(c.hex, order + 1);
        const points = path.map(h => { const p = hexToPixel(h, HEX_SIZE); return { x: p.x + shift.x, y: p.y + shift.y }; });
        const end = points.length - 1;
        const army = isArmyMove(o.code);
        const look = unitLook(c.nationId, state.scenarioId, c);
        const color = state.nations[c.nationId]!.color;
        const mover: Mover = army ? 'army' : 'character', prints = printsAlong(points, PRINT_GAP);
        this.trails.push({ characterId: c.id, path: path.map(h => h.id), mover, color, shift });
        const coat = heroCrest(look)?.coat ?? look, foot = coat === 'rider' ? 'northman' : coat;
        const isSea = (t: number) => isWater(path[Math.min(end, Math.round(t))]!.terrain);
        const side = armySide(state, c.nationId);
        const war = army && hasWarships(c.armyId ? state.armies[c.armyId] : undefined);
        next.set(key, { start, paint(ctx, cam, vp, ms) {
          // Set out, travel, plant the pennant, then set out again.
          const lap = ms % ((end + 1.1) * PACE), step = Math.min(end, lap / PACE), there = Math.min(1, Math.max(0, (lap / PACE - end) / .55));
          const z = cam.zoom, at = (t: number) => worldToScreen(cam, vp, routePoint(points, Math.max(0, Math.min(end, t))));
          const size = Math.min(84, z * 1.3);
          // Fresh prints glow behind the traveller and cool down.
          for (const p of prints) {
            const age = step - p.t;
            if (age < 0 || age > 1.5) continue;
            const q = worldToScreen(cam, vp, p);
            ctx.globalAlpha = (1 - age / 1.5) * (1 - there);
            drawPrint(ctx, { ...p, x: q.x, y: q.y }, z, mover, isSea(p.t), isSea(p.t) ? '#ffffff' : '#fff3b8', age < .5 ? '#ff9c2e' : null, 1.15);
          }
          // Dust from the hooves, spray from the bow.
          if (step < end) for (let j = 1; j <= 7; j++) {
            const age = (ms / 620 + j / 7) % 1, q = at(step - .1 - age * .3), s = Math.max(1, z * (.03 + age * .05));
            ctx.globalAlpha = (1 - age) * .75;
            ctx.fillStyle = isSea(step) ? '#e6fbff' : j % 2 ? '#e9cf9c' : '#b99763';
            ctx.fillRect(Math.round(q.x + Math.sin(j * 9) * z * .1), Math.round(q.y - age * z * .16 + Math.cos(j * 5) * z * .04), s, s);
          }
          ctx.globalAlpha = 1;
          const put = (t: number, art: (water: boolean, flip: boolean) => void) => {
            const p = at(t), i = Math.max(0, Math.min(end - 1, Math.floor(t))), flip = points[i + 1]!.x < points[i]!.x;
            ctx.save();
            ctx.translate(Math.round(p.x), Math.round(p.y));
            if (flip) ctx.scale(-1, 1);
            art(isSea(t), flip);
            ctx.restore();
          };
          const goal = worldToScreen(cam, vp, points[end]!);
          drawPennant(ctx, { x: goal.x + z * .34, y: goal.y + z * .2 }, z, color, mover, ms, there || 1);
          // The company files in behind its standard.
          if (army && !isSea(step)) for (let j = 4; j >= 1; j--) {
            const t = step - .13 - j * .13;
            if (t > .05 && !isSea(t)) put(t, () => {
              const k = size / 46 * .62, art = figure(color, foot, step === end ? { kind: 'still', beat: 0 } : { kind: 'walk', beat: (walkIndex(step) + j * 3) % 8 }, 1);
              ctx.drawImage(art, -FIGURE.ox * k, -FIGURE.oy * k + (j % 2 ? -z * .09 : z * .05), art.width * k, art.height * k);
            });
          }
          put(step, water => {
            const sprite = water ? shipSprite(color, war, army, Math.floor(ms / 170) % 4)
              : army ? armySprite(color, side, look, step === end ? 'rest' : walkFrames[walkIndex(step)]!) : mountedSprite(color, look, step === end ? 0 : Math.floor(ms / 62) % 8);
            drawSprite(ctx, sprite, 0, water ? 0 : z * .1, size);
          });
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
