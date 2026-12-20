/** Map legend drawn with the same pixel sprites the map uses. */
import { dockSprite } from '../pixelArt/docks';
import { ownerStripe } from '../map/ownerStripe';
import type { GameState } from '../../engine/types';
import { PC_SIZES, TERRAINS } from '../../engine/types';
import { PC_SIZE_LABELS, TERRAIN_LABELS } from '../map';
import { shipSprite, armySprite, characterSprite, fogTile, pcSprite, terrainTile, type Sprite } from '../map/sprites';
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

export function renderLegend(container: HTMLElement, state: GameState): void {
  container.replaceChildren();
  try {
    const owners = h('div','legend-grid');
    owners.style.gridTemplateRows='repeat(5,auto)';
    for (const nation of Object.values(state.nations)) {
      const sample = h('canvas');
      sample.width=64;
      sample.height=9;
      ownerStripe(sample.getContext('2d')!,nation.id,nation.color,32,3,64);
      owners.append(item(sample,nation.name));
    }
    const terr = h('div', 'legend-grid');
    for (const t of TERRAINS) terr.append(item(thumb(terrainTile(t, 1, 12), 24), TERRAIN_LABELS[t]));
    const pcs = h('div', 'legend-grid');
    const pcThumb = (s: Sprite): HTMLCanvasElement => thumb(s, 30, { x: 0, y: Math.round(s.r * 0.55), w: s.canvas.width, h: s.canvas.height - Math.round(s.r * 0.55) });
    for (const size of PC_SIZES) pcs.append(item(pcThumb(pcSprite(size, 'none', SAMPLE_COLOR, false, 24)), PC_SIZE_LABELS[size]));
    pcs.append(
      item(pcThumb(pcSprite('town', 'castle', SAMPLE_COLOR, false, 24)), 'Fortified'),
      item(thumb(pcSprite('village', 'none', SAMPLE_COLOR, true, 24), 30), 'Capital'),
      item(thumb(dockSprite('port'),32),'Port'),
      item(thumb(dockSprite('harbor'),32),'Harbour'),
      item(thumb(armySprite(SAMPLE_COLOR, 'free', 'guard'), 34), 'Free People army'),
      item(thumb(armySprite('#a9241a', 'dark'), 34), 'Dark Servants army'),
      item(thumb(armySprite('#967342', 'neutral', 'corsair'), 34), 'Neutral army'),
      item(thumb(characterSprite('#a9241a', 'shade'), 29), 'Ringwraith'),
      item(thumb(characterSprite(SAMPLE_COLOR, 'hero:Beorn'), 29), 'Personal heraldry'),
      item(thumb(characterSprite(SAMPLE_COLOR), 29), 'Your characters'),
      item(thumb(shipSprite(SAMPLE_COLOR, false, false), 32), 'Character at sea'),
      item(thumb(shipSprite(SAMPLE_COLOR, false, true), 36), 'Army transport'),
      item(thumb(shipSprite(SAMPLE_COLOR, true, true), 36), 'Warship'),
    );
    const buildings = h('div', 'legend-grid');
    for (const [label, style] of [
      ['Dwarves','dwarven'], ['Sinda / Silvan','woodland'], ['Noldo','elven'], ['Dark Servants','mordor'], ['Haradrim','harad'],
      ['Easterlings','eastern'], ['Rohan / Eothraim','rohan'], ['Isengard','isengard'], ['Gondor / Corsairs','gondor'], ['Woodmen','woodmen'],
    ] as const) {
      buildings.append(item(pcThumb(pcSprite('major_town', 'none', SAMPLE_COLOR, false, 24, style)), label));
    }
    const lines = h(
      'div',
      'legend-grid',
      item(h('span', 'lg-sym lg-river'), 'River'),
      item(h('span', 'lg-sym lg-road'), 'Road / trail'),
      item(h('span', 'lg-sym lg-coast'), 'Coastline'),
      item(thumb(fogTile(12), 24), 'Not observed'),
    );
    const regions = h('div', 'legend-grid');
    for (const [label, terrain, style] of [
      ['Lothl\u00f3rien', 'forest', 'lorien'], ['Mirkwood', 'forest', 'mirkwood'],
      ['Fangorn', 'forest', 'fangorn'], ['Shire fields', 'plains', 'shire'],
      ['Rohan grasslands', 'plains', 'rohan'], ['Dead Marshes', 'swamp', 'marshes'],
      ['Lonely Mountain', 'mountains', 'lonePeak'], ['Ash peaks', 'mountains', 'ash'],
      ['Volcanic cone', 'wasteland', 'volcano'],
    ] as const) {
      regions.append(item(thumb(terrainTile(terrain, 5, 24, style), 38), label));
    }
    // Side-by-side sections for the horizontal legend strip; the notes become hover text.
    const sec = (title: string, grid: HTMLElement, note?: string): HTMLElement => {
      const el = h('section', 'lg-sec', h('h4', '', title), grid);
      if (note) el.title = note;
      return el;
    };
    container.append(
      sec('Terrain', terr),
      sec('Settlements & forces', pcs, 'Figures represent nations. A banner marks an army. A number counts your characters in the hex. An A after a number counts armies sharing a banner.'),
      sec('Lines & fog', lines),
      sec('Settlement owners', owners, 'Match the stripe below a settlement name. Hover over the settlement to read its owner.'),
      sec('Architecture', buildings, 'Look for tents, then cottages, one roofed tower for a town, twin towers for a major town and a broad central keep for a city. Fortifications stand in front. Unknown owners use the common style.'),
      sec('Regional scenery', regions, 'These landmarks are decorative. Hover over a hex to see its terrain for movement.'));
  } catch {
    container.append(h('p', 'muted', 'Legend unavailable.'));
  }
}
