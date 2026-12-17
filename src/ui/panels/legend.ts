/** Map legend drawn with the same pixel sprites the map uses. */
import { PC_SIZES, TERRAINS } from '../../engine/types';
import { PC_SIZE_LABELS, TERRAIN_LABELS } from '../map';
import { armySprite, characterSprite, fogTile, pcSprite, terrainTile, type Sprite } from '../map/sprites';
import { h } from './dom';

const SAMPLE_COLOR = '#3d6fb6';

/** A small canvas showing a sprite scaled to fit `box` CSS px (pixelated). */
function thumb(s: Sprite, box: number, crop?: { x: number; y: number; w: number; h: number }): HTMLCanvasElement {
  const c = h('canvas', 'lg-thumb');
  const src = crop ?? { x: 0, y: 0, w: s.canvas.width, h: s.canvas.height };
  const k = Math.min(box / src.w, box / src.h);
  c.width = Math.max(1, Math.round(src.w * k));
  c.height = Math.max(1, Math.round(src.h * k));
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(s.canvas, src.x, src.y, src.w, src.h, 0, 0, c.width, c.height);
  }
  return c;
}

function item(sym: Node, label: string): HTMLElement {
  return h('div', 'lg-item', sym, label);
}

export function renderLegend(container: HTMLElement): void {
  container.replaceChildren();
  try {
    const terr = h('div', 'legend-grid');
    for (const t of TERRAINS) terr.append(item(thumb(terrainTile(t, 1, 12), 24), TERRAIN_LABELS[t]));
    const pcs = h('div', 'legend-grid');
    const pcThumb = (s: Sprite): HTMLCanvasElement => thumb(s, 30, { x: 0, y: Math.round(s.r * 0.55), w: s.canvas.width, h: s.canvas.height - Math.round(s.r * 0.55) });
    for (const size of PC_SIZES) pcs.append(item(pcThumb(pcSprite(size, 'none', SAMPLE_COLOR, false, 24)), PC_SIZE_LABELS[size]));
    pcs.append(
      item(pcThumb(pcSprite('town', 'castle', SAMPLE_COLOR, false, 24)), 'Fortified'),
      item(thumb(pcSprite('village', 'none', SAMPLE_COLOR, true, 24), 30), 'Capital'),
      item(thumb(armySprite(SAMPLE_COLOR, 24), 26), 'Army'),
      item(thumb(characterSprite(SAMPLE_COLOR, 24), 22), 'Character'),
    );
    const lines = h(
      'div',
      'legend-grid',
      item(h('span', 'lg-sym lg-river'), 'River'),
      item(h('span', 'lg-sym lg-road'), 'Road / trail'),
      item(h('span', 'lg-sym lg-coast'), 'Coastline'),
      item(thumb(fogTile(12), 24), 'Not observed'),
    );
    container.append(terr, pcs, lines);
  } catch {
    container.append(h('p', 'muted', 'Legend unavailable.'));
  }
}
