/** Minimap drawing: cached whole-map image + live viewport rectangle. */
import { hexToPixel } from '../../engine/hex';
import type { Camera, Viewport } from './camera';
import { HEX_SIZE } from './camera';
import { minimapTransform, viewportRectOnMinimap, worldToMinimap, type MinimapTransform } from './minimapMath';
import { knownPcAt, type Scene } from './renderer';
import { COLORS, TERRAIN_COLORS, REGION_COLORS, terrainArtFor, terrainStyle } from './theme';

/** Render the static part (terrain, PCs, fog) into an offscreen canvas of w x h CSS px. */
export function buildMinimapImage(scene: Scene, t: MinimapTransform, w: number, h: number, dpr: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const ctx = cv.getContext('2d');
  if (!ctx) return cv;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, w, h);
  const r = HEX_SIZE * t.scale + 0.35;
  const hexes = Object.values(scene.state.hexes);
  const poly = (x: number, y: number, rr: number): void => {
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6; // pointy-top
      if (i === 0) ctx.moveTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
      else ctx.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
    }
    ctx.closePath();
  };
  const regions = new Map<string, typeof hexes>();
  for (const hx of hexes) {
    const color = REGION_COLORS[terrainStyle(scene.state.scenarioId, hx)] ??
      TERRAIN_COLORS[terrainArtFor(scene.state.scenarioId, hx)];
    if (!regions.has(color)) regions.set(color, []);
    regions.get(color)!.push(hx);
  }
  for (const [color, tiles] of regions) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const hx of tiles) {
      const p = worldToMinimap(t, hexToPixel(hx, HEX_SIZE));
      poly(p.x, p.y, r);
    }
    ctx.fill();
  }
  if (scene.layers.fog) {
    ctx.fillStyle = COLORS.fog;
    ctx.beginPath();
    for (const hx of hexes) {
      if (scene.visible[hx.id]) continue;
      const p = worldToMinimap(t, hexToPixel(hx, HEX_SIZE));
      poly(p.x, p.y, r);
    }
    ctx.fill();
  }
  if (scene.layers.pcs) {
    for (const hx of hexes) {
      const pc = knownPcAt(scene, hx);
      if (!pc) continue;
      const p = worldToMinimap(t, hexToPixel(hx, HEX_SIZE));
      const s = pc.capital ? 3.4 : pc.size === 'city' || pc.size === 'major_town' ? 2.6 : 1.8;
      ctx.fillStyle = '#26170c';
      ctx.fillRect(p.x - s / 2 - 0.6, p.y - s / 2 - 0.6, s + 1.2, s + 1.2);
      ctx.fillStyle = scene.state.nations[pc.nationId ?? '']?.color ?? '#aaa';
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
      if (pc.capital) {
        ctx.strokeStyle = '#f4c542';
        ctx.lineWidth = 1;
        ctx.strokeRect(p.x - s / 2 - 0.5, p.y - s / 2 - 0.5, s + 1, s + 1);
      }
    }
  }
  return cv;
}

export function drawMinimap(
  ctx: CanvasRenderingContext2D,
  image: HTMLCanvasElement | null,
  t: MinimapTransform,
  cam: Camera,
  vp: Viewport,
  w: number,
  h: number,
  dpr: number,
): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (image) ctx.drawImage(image, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const r = viewportRectOnMinimap(t, cam, vp);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,240,200,0.12)';
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = '#26170c';
  ctx.lineWidth = 3;
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = '#f4c542';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.restore();
}

export { minimapTransform };
