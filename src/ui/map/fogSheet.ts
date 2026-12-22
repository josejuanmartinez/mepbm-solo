import { hexToPixel } from '../../engine/hex';
import type { HexSet } from '../../engine/state';
import type { GameState } from '../../engine/types';
import { HEX_SIZE } from './camera';
import { hexToRgb, newCanvas, vnoise } from './sprites';

/**
 * The fog of war as one sheet over the whole map, in world space: clouds run on from hex to hex
 * and thin out softly at the edge of what we observe. Rebuilt only when the observed hexes change.
 */
const UNIT = 16, PAD = 2, ALPHA = 140;
interface Sheet { canvas: HTMLCanvasElement; x: number; y: number; w: number; h: number }
const sheets = new WeakMap<HexSet, Sheet>();
const clouds = new Map<string, HTMLCanvasElement>();

/** Drifting parchment clouds, the size of the map. */
function cloud(w: number, h: number): HTMLCanvasElement {
  const id = w + 'x' + h;
  let cv = clouds.get(id);
  if (!cv) {
    const [canvas, ctx] = newCanvas(w, h), img = ctx.createImageData(w, h);
    const dark = hexToRgb('#c9b083'), light = hexToRgb('#efe2c2');
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / UNIT, v = y / UNIT;
      const n = vnoise(u * .42 + v * .1, v * .62, 5) * .55 + vnoise(u * 1.1, v * 1.5, 6) * .3 + vnoise(u * 2.6, v * 3.2, 7) * .15;
      const t = Math.min(1, Math.max(0, (n - .25) * 2)), i = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) img.data[i + k] = dark[k]! + (light[k]! - dark[k]!) * t;
      img.data[i + 3] = ALPHA + t * 24;
    }
    ctx.putImageData(img, 0, 0);
    clouds.set(id, cv = canvas);
  }
  return cv;
}

export function fogSheet(state: GameState, visible: HexSet): Sheet {
  let sheet = sheets.get(visible);
  if (sheet) return sheet;
  const hexes = Object.values(state.hexes), at = hexes.map((x) => hexToPixel(x, HEX_SIZE));
  const x0 = Math.min(...at.map((p) => p.x)) - PAD, y0 = Math.min(...at.map((p) => p.y)) - PAD;
  const w = Math.ceil((Math.max(...at.map((p) => p.x)) + PAD - x0) * UNIT), h = Math.ceil((Math.max(...at.map((p) => p.y)) + PAD - y0) * UNIT);
  const shape = (ctx: CanvasRenderingContext2D, grow: number, keep: (id: string) => boolean) => {
    ctx.beginPath();
    hexes.forEach((hex, i) => {
      if (!keep(hex.id)) return;
      const c = at[i]!, r = HEX_SIZE * grow;
      for (let k = 0; k < 6; k++) {
        const a = Math.PI / 3 * k - Math.PI / 6;
        ctx[k ? 'lineTo' : 'moveTo']((c.x + r * Math.cos(a) - x0) * UNIT, (c.y + r * Math.sin(a) - y0) * UNIT);
      }
      ctx.closePath();
    });
    ctx.fill();
  };
  // Everything is veiled, beyond the map too; the hexes we see are cut out.
  const [mask, m] = newCanvas(w, h);
  m.fillRect(0, 0, w, h);
  m.globalCompositeOperation = 'destination-out';
  shape(m, 1.03, (id) => !!visible[id]);
  // Shrinking and stretching softens the cut edge (works without canvas filters).
  const [small, s] = newCanvas(Math.ceil(w / 5), Math.ceil(h / 5));
  s.imageSmoothingEnabled = true; s.imageSmoothingQuality = 'high';
  s.drawImage(mask, 0, 0, small.width, small.height);
  const [canvas, ctx] = newCanvas(w, h);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, w, h);
  ctx.globalCompositeOperation = 'source-in';
  ctx.drawImage(cloud(w, h), 0, 0);
  // Nothing over the table around the map. Slightly grown hexes overlap, so no seams.
  ctx.globalCompositeOperation = 'destination-in';
  shape(ctx, 1.04, () => true);
  sheet = { canvas, x: x0, y: y0, w: w / UNIT, h: h / UNIT };
  sheets.set(visible, sheet);
  return sheet;
}
