import { motion } from '../logic/motion';
﻿import { ambience } from './ambience';
import { shinePlate, type Shine } from './nameplates';
import type { LayerFlags, Marquee } from './renderer';
import { OrderEffects } from './OrderEffects';
import { calendar, climateAt } from '../../engine/calendar';
import { isWater, type GameState, type Hex } from '../../engine/types';
import { worldToScreen, type Camera, type Viewport } from './camera';
import { inAngmar, snowfall } from './theme';
import type { Point } from '../../engine/hex';

/** Violet: no terrain, road or label on the map uses it. */
const SELECT_COLOR = '#cf5cff';
const colors = { good: '#96ffb7', bad: '#ff7041', info: '#a4ebff', gold: '#ffcf55', select: '#d070ff' };
type Burst = { at: Point; start: number; color: string };

/** The chosen hex: its only mark, one hexagon that swells, turns a sixth and shrinks back into the outline. */
function selectionRing(ctx: CanvasRenderingContext2D, at: Point, z: number, ms: number) {
  const cycle = (ms / 2600) % 1, swell = Math.sin(Math.PI * cycle), turn = (cycle - Math.sin(2 * Math.PI * cycle) / (2 * Math.PI)) * Math.PI / 3;
  const hexagon = (r: number, a: number, color: string, width: number) => {
    const pts = Array.from({ length: 6 }, (_, i) => ({ x: at.x + r * Math.cos(Math.PI / 3 * i - Math.PI / 6 + a), y: at.y + r * Math.sin(Math.PI / 3 * i - Math.PI / 6 + a) }));
    ctx.beginPath();
    pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath();
    ctx.strokeStyle = '#08181ecc'; ctx.lineWidth = width + 2; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
    const s = Math.max(3, Math.round(z * .07));
    for (const p of pts) {
      ctx.fillStyle = '#08181e'; ctx.fillRect(Math.round(p.x - s / 2) - 1, Math.round(p.y - s / 2) - 1, s + 2, s + 2);
      ctx.fillStyle = '#fff6d6'; ctx.fillRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
    }
  };
  ctx.save();
  ctx.lineJoin = 'miter';
  ctx.globalAlpha = 1;
  hexagon(z * (.95 + .22 * swell), turn, SELECT_COLOR, 3);
  ctx.restore();
}

/** Transparent CSS-pixel layer. Only the terrain renderer needs a full DPI buffer. */
export class MapEffects {
  readonly orders = new OrderEffects();
  readonly canvas = document.createElement('canvas');
  readonly motion = motion;
  private ctx = this.canvas.getContext('2d')!;
  private bursts: Burst[] = [];
  private frame = 0;
  private last = 0;
  private shining = false;
  private ringed = false;
  private paintTerrain?: (time: number) => void;

  constructor() {
    this.canvas.className = 'map-effects';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.motion.addEventListener('change', this.refresh);
  }

  destroy() {
    this.motion.removeEventListener('change', this.refresh);
    cancelAnimationFrame(this.frame);
  }

  burst(at: Point, tone: keyof typeof colors, delay = 0) {
    if (this.motion.matches) return;
    this.bursts.push({ at, color: colors[tone], start: performance.now() + delay });
    if (this.bursts.length > 48) this.bursts.shift();
    this.schedule();
  }

  update(cam: Camera, vp: Viewport, tiles: { hex: Hex; c: Point }[], state: GameState, layers: LayerFlags, countBounds: DOMRect[], marquees: Marquee[] = [], visible: Record<string, unknown> | null = null, plates: DOMRect[] = [], shines: Shine[] = [], selected: Point | null = null) {
    const { canvas, ctx } = this;
    this.ringed = !!selected && !this.motion.matches;
    if (canvas.width !== vp.width) canvas.width = vp.width;
    if (canvas.height !== vp.height) canvas.height = vp.height;
    const z = cam.zoom;
    const { season, year } = calendar(state);
    const sites = z < 22 ? [] : tiles.map(({ hex, c }) => {
      const { col, row, terrain } = hex;
      const seed = ((col * 317 + row * 593 + col * row * 71) % 997) / 997;
      const climate = climateAt(state, hex).name;
      // Broad, stable rain bands move between turns. Never consume the simulation RNG.
      const band = Math.sin(col * .49 + row * .31 + state.turn * .74 + year)
        + .5 * Math.cos(row * .73 - col * .19);
      const wet = band > (season === 'Summer' ? 1.15 : season === 'Autumn' ? .35 : .65)
        - (terrain === 'forest' || terrain === 'swamp' ? .3 : 0);
      const cover = snowfall(state, hex);
      // Snow falls only where snowfall() says (mountains and the far north), never elsewhere.
      const frozen = cover > 0;
      const kind = isWater(terrain) ? 'wave'
        : terrain === 'desert' || terrain === 'wasteland' ? 'sand'
        : frozen ? 'snow' : wet && climate !== 'Hot' ? 'rain' : 'wind';
      return { ...worldToScreen(cam, vp, c), seed, kind, storm: kind==='rain' && band>1.16, heavy: kind === 'snow' && inAngmar(state.scenarioId, hex), thick: cover >= 2 };
    });
    const life = z >= 22 && !this.motion.matches ? ambience(state, cam, vp, tiles, layers, visible) : null;
    const pixel = z >= 60 ? 2 : 1;
    this.paintTerrain = ms => {
      for (const { x, y, seed, kind, storm, heavy, thick } of sites) {
        if (kind === 'rain' || kind === 'snow') {
          // A distant fork in the rain band, without a full-screen flash.
          const age = (ms + seed*17000)%17000;
          if (storm && age<520 && !this.motion.matches) {
            ctx.save();
            ctx.globalAlpha=.78*(1-age/520);
            ctx.strokeStyle='#e7efff';
            ctx.lineWidth=pixel;
            ctx.beginPath();
            ctx.moveTo(x+z*.13,y-z*.6);
            ctx.lineTo(x-z*.07,y-z*.23);
            ctx.lineTo(x+z*.06,y-z*.25);
            ctx.lineTo(x-z*.16,y+z*.12);
            ctx.moveTo(x-z*.07,y-z*.23);
            ctx.lineTo(x-z*.24,y-z*.12);
            ctx.stroke();
            ctx.restore();
          }
          const snow = kind === 'snow';
          // Angmar's snow comes down thick and slanting before the wind.
          const count = heavy ? 22 : snow ? (thick ? 10 : 6) : 8;
          ctx.fillStyle = snow ? '#f5fbff' : '#bce6ff';
          for (let i = 0; i < count; i++) {
            const phase = seed + i * .38197;
            const t = (ms / (heavy ? 1300 + 500 * seed : snow ? 2700 + 800 * seed : 710) + phase) % 1;
            const drift = heavy ? .55 * (t - .5) + .06 * Math.sin(phase * 37 + t * 9) : snow ? .12 * Math.sin(phase * 37 + t * 5) : -.32 * (t - .5);
            const dx = Math.round(x + z * (((phase * 13.3) % 1 - .5) * 1.05 + drift));
            const dy = Math.round(y + z * 1.23 * (t - .5));
            ctx.globalAlpha = Math.sin(Math.PI * t) * (snow ? .88 : .62);
            if (snow) {
              const size = pixel + i % 2 + (heavy ? 1 : 0);
              ctx.fillRect(dx, dy, size, size);
              if (i === 0) {
                ctx.fillRect(dx - pixel, dy, 3 * pixel, pixel);
                ctx.fillRect(dx, dy - pixel, pixel, 3 * pixel);
              }
            } else {
              for (let j = 0; j < 3; j++) ctx.fillRect(dx - j * pixel, dy + j * 2 * pixel, pixel, 2 * pixel);
            }
          }
          continue;
        }

        // Stagger short gusts so the map has quiet stretches between them.
        const wave = kind === 'wave', sand = kind === 'sand';
        const t = (ms / (wave ? 3600 : sand ? 4300 : 6800) + seed) % 1;
        const life = t / (wave ? .58 : sand ? .48 : .22);
        if (life >= 1) continue;
        const strength = Math.sin(Math.PI * life);
        const dx = Math.round(x + z * (life - .5) * (wave ? .62 : 1.04));
        const dy = Math.round(y + z * (.49 * Math.cos(seed * 73) - .09 * life));
        const w = Math.ceil(z * strength * (wave ? .14 : .22));
        ctx.globalAlpha = strength * (wave ? .78 : sand ? .72 : .49);
        ctx.fillStyle = wave ? '#d2faff' : sand ? '#ffe19b' : '#f2ffea';
        ctx.fillRect(dx - w, dy, w * 2, pixel);
        ctx.fillRect(dx - w - pixel * 2, dy + pixel * 3, w, pixel);
        if (wave) {
          ctx.fillRect(dx, dy - pixel, Math.ceil(w * .7), pixel);
        } else if (sand) {
          ctx.fillRect(dx, dy - 3 * pixel, w, pixel);
          for (let j = 0; j < 5; j++) {
            ctx.fillRect(dx - w + j * 2 * pixel, dy + Math.round(5 * pixel * Math.sin(j * 7 + life * 9)), pixel, pixel);
          }
        } else {
          ctx.fillRect(dx + w, dy - 2 * pixel, pixel, 2 * pixel);
          ctx.fillRect(dx + w - 3 * pixel, dy - 3 * pixel, 3 * pixel, pixel);
        }
      }
      life?.(ctx,ms);
      if (selected) selectionRing(ctx, worldToScreen(cam, vp, selected), z, ms);
      this.bursts = this.bursts.filter(b => ms - b.start < 820);
      for (const b of this.bursts) {
        const t = (ms - b.start) / 820;
        if (t < 0) continue;
        const { x, y } = worldToScreen(cam, vp, b.at);
        const r = Math.min(80, z) * (1 - (1 - t) ** 3);
        ctx.strokeStyle = ctx.fillStyle = b.color;
        ctx.globalAlpha = (1 - t) ** 2;
        ctx.lineWidth = 3 - 2 * t;
        ctx.beginPath();
        ctx.ellipse(x, y, r * 1.18, r * .86, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1 - t;
        for (let i = 0; i < 21; i++) {
          const a = i * 2.4, d = r * (.6 + (i % 5) * .19);
          ctx.fillStyle = i % 3 ? b.color : '#fff8dc';
          ctx.fillRect(Math.round(x + Math.cos(a) * d), Math.round(y + Math.sin(a) * d - 24 * t), 2 + i % 2, 3);
        }
      }
      ctx.globalAlpha = 1;
      // Weather and the selection ripple sit behind the settlement lettering.
      for (const plate of plates) ctx.clearRect(plate.x,plate.y,plate.width,plate.height);
      // Light runs over the player's own nameplates.
      this.shining = false;
      for (const shine of shines) if (shinePlate(ctx, shine, ms)) this.shining = true;
      // Teleprompter: long settlement names hold, glide left and come round again.
      for (const m of marquees) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(m.left, m.top, m.width, m.height);
        ctx.clip();
        ctx.font = m.font;
        ctx.fillStyle = m.color;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const w = ctx.measureText(m.text).width, gap = 24, hold = 1400, speed = .028;
        const cycle = hold + (w + gap) / speed;
        const s = (ms + m.left * 7) % cycle;
        const offset = Math.round(s < hold ? 0 : (s - hold) * speed);
        ctx.fillText(m.text, m.left - offset, m.y);
        if (offset > w + gap - m.width) ctx.fillText(m.text, m.left - offset + w + gap, m.y);
        ctx.restore();
      }
      if (this.orders.draw(ctx, cam, vp, ms) || sites.length || this.bursts.length || marquees.length || shines.length || (selected && !this.motion.matches)) this.schedule();
      // Keep the underlying stack badges legible through every animation frame.
      for (const b of countBounds) ctx.clearRect(b.x - 1, b.y - 1, b.width + 2, b.height + 2);
    };
    this.refresh();
  }

  private refresh = () => {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.motion.matches) this.bursts = [];
    else this.paintTerrain?.(this.last = performance.now());
  };

  private schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(now => {
      this.frame = 0;
      if (now - this.last >= (this.bursts.length || this.orders.active || this.shining || this.ringed ? 30 : 60)) this.refresh();
      else this.schedule();
    });
  }
}
