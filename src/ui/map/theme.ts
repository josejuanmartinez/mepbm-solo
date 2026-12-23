/** Map colours and display labels (UI only). */
import { calendar } from '../../engine/calendar';
import { isWater, type Fortification, type GameState, type Hex, type PcSize, type Terrain } from '../../engine/types';

/** Both imported maps encode Mordor's volcanic plain (3323 to 3726) as desert.
 * Choose its art independently of movement rules and terrain labels. */
export function terrainArtFor(scenario: string, hex: Pick<Hex, 'col' | 'row' | 'terrain'>): Terrain {
  if (hex.terrain === 'desert' && (scenario === '1650' || scenario === '2950')
      && hex.col >= 32 && hex.col <= 36 && hex.row >= 22 && hex.row <= 25) return 'wasteland';
  return hex.terrain;
}

/** Geographic accents are purely visual and independent of intel and ownership.
 * Map files use zero-based offsets. Use the displayed coordinates here. */
export function terrainStyle(scenario: string, hex: Pick<Hex, 'col' | 'row' | 'terrain'>) {
  if (scenario !== '1650' && scenario !== '2950') return 'plain';
  const x = hex.col + 1, y = hex.row + 1;
  switch (hex.terrain) {
    case 'forest':
      if (x >= 23 && x <= 25 && y >= 13 && y <= 14) return 'lorien';
      if (x >= 22 && x <= 24 && y >= 16 && y <= 18) return 'fangorn';
      if (x >= 25 && x <= 31 && y >= 6 && y <= 15) return 'mirkwood';
      break;
    case 'coast':
      if (snowbound(scenario, hex)) return 'tundra';
      break;
    case 'sea': case 'coastalWaters':
      if (inForochel(scenario, hex)) return 'tundra';
      break;
    case 'plains':
      if (snowbound(scenario, hex)) return 'tundra';
      if (x >= 20 && x <= 30 && y >= 23 && y <= 28) return 'gondor';
      if (x >= 21 && x <= 27 && y >= 18 && y <= 21) return 'rohan';
      if (x >= 10 && x <= 13 && y >= 8 && y <= 11) return 'shire';
      break;
    case 'hills':
      if (snowbound(scenario, hex)) return 'tundra';
      break;
    case 'mountains':
      if (x === 31 && y === 7) return 'lonePeak';
      if (x === 22 && y === 11) return 'caradhras';
      if (x >= 31 && x <= 42 && y >= 21 && y <= 27) return 'ash';
      if (snowbound(scenario, hex)) return 'tundra';
      break;
    case 'desert':
      if (x === 34 && y === 24) return 'volcano';
      break;
    case 'swamp':
      if (x >= 28 && x <= 29 && y >= 20 && y <= 22) return 'marshes';
      break;
  }
  return 'plain';
}
export type TerrainStyle = ReturnType<typeof terrainStyle>;

/** Angmar, the Witch-king's cold realm (displayed coordinates 1503 to 2307). */
export function inAngmar(scenario: string, hex: Pick<Hex, 'col' | 'row'>): boolean {
  if (scenario !== '1650' && scenario !== '2950') return false;
  const x = hex.col + 1, y = hex.row + 1;
  return x >= 15 && x <= 23 && y >= 2 && y <= 7;
}

/** Dunland, west of the Misty Mountains' southern end (displayed 1415 to 2020: Larach Duhnnan, Wularan, Treforn). */
export function inDunland(scenario: string, hex: Pick<Hex, 'col' | 'row'>): boolean {
  if (scenario !== '1650' && scenario !== '2950') return false;
  const x = hex.col + 1, y = hex.row + 1;
  return x >= 14 && x <= 20 && y >= 15 && y <= 20;
}

/** Forochel: the frozen cape and Ice Bay in the far north-west (displayed 0101 to 1404), sea included. */
export function inForochel(scenario: string, hex: Pick<Hex, 'col' | 'row'>): boolean {
  if (scenario !== '1650' && scenario !== '2950') return false;
  return hex.col + 1 <= 14 && hex.row + 1 <= 4;
}

/** Ground that lies under snow all year: Forochel, Angmar, the wastes above it and the Withered Heath with its mountains. */
export function snowbound(scenario: string, hex: Pick<Hex, 'col' | 'row'>): boolean {
  if (inForochel(scenario, hex) || inAngmar(scenario, hex) || northOfAngmar(scenario, hex)) return true;
  const x = hex.col + 1, y = hex.row + 1;
  return (scenario === '1650' || scenario === '2950') && x >= 24 && x <= 32 && y <= 4;
}

/** The wastes north of Angmar's mountains (displayed 1501 to 3103, above the range on row 04). */
function northOfAngmar(scenario: string, hex: Pick<Hex, 'col' | 'row'>): boolean {
  if (scenario !== '1650' && scenario !== '2950') return false;
  const x = hex.col + 1, y = hex.row + 1;
  return y <= 3 && x >= 15 && x <= 31;
}

/**
 * How hard it snows (falling flakes only, visual): 0 none, 1 light, 2 heavy, 3 Angmar's blizzard.
 * Snow falls on mountains and over the wastes north of Angmar's mountains, except in summer
 * (heavier in winter); Angmar is always a step heavier and Caradhras never stops.
 */
export function snowfall(state: Pick<GameState, 'turn' | 'scenarioId' | 'scenario'>, hex: Pick<Hex, 'col' | 'row' | 'terrain'>): 0 | 1 | 2 | 3 {
  const style = terrainStyle(state.scenarioId, hex);
  if (style === 'caradhras') return 2;
  if (isWater(hex.terrain) || style === 'ash') return 0;
  if (hex.terrain !== 'mountains' && !northOfAngmar(state.scenarioId, hex) && !inForochel(state.scenarioId, hex)) return 0;
  const season = calendar(state as GameState).season;
  if (season === 'Summer') return 0;
  const base = season === 'Winter' ? 2 : 1;
  return Math.min(3, base + (inAngmar(state.scenarioId, hex) ? 1 : 0)) as 1 | 2 | 3;
}

export const REGION_COLORS: Partial<Record<TerrainStyle, string>> = {
  lorien: '#e5b533', fangorn: '#37522b', mirkwood: '#234b42', rohan: '#c4ae53',
  shire: '#89b453', lonePeak: '#b6bb67', ash: '#51474d', volcano: '#ff7223', marshes: '#365759',
};

/** Flat terrain colours (minimap, legend swatches); the map itself uses the pixel tiles in sprites.ts. */
export const TERRAIN_COLORS: Record<Terrain, string> = {
  sea: '#36616d',
  coastalWaters: '#558889',
  coast: '#d2bc7d',
  plains: '#adb069',
  forest: '#4a6a33',
  hills: '#ae9765',
  mountains: '#8f8475',
  swamp: '#67734e',
  desert: '#e8a45e',
  wasteland: '#733b2c',
};

export const TERRAIN_LABELS: Record<Terrain, string> = {
  sea: 'Open seas',
  coastalWaters: 'Coastal waters',
  coast: 'Shore',
  plains: 'Plains',
  forest: 'Forest',
  hills: 'Hills',
  mountains: 'Mountains',
  swamp: 'Swamp',
  desert: 'Desert',
  wasteland: 'Wasteland',
};

export const PC_SIZE_LABELS: Record<PcSize, string> = {
  camp: 'Camp',
  village: 'Village',
  town: 'Town',
  major_town: 'Major town',
  city: 'City',
};

export const FORT_LABELS: Record<Fortification, string> = {
  none: 'None',
  tower: 'Tower',
  fort: 'Fort',
  castle: 'Castle',
  keep: 'Keep',
  citadel: 'Citadel',
};

/** PC icon radius as a fraction of the hex radius, by size. */
export const PC_RADIUS: Record<PcSize, number> = {
  camp: 0.16,
  village: 0.2,
  town: 0.25,
  major_town: 0.3,
  city: 0.36,
};

export const COLORS = {
  grid: 'rgba(40,25,11,0.48)',
  ink: '#2a1a0c',
  river: '#4d8fae',
  riverCasing: 'rgba(36,26,14,0.85)',
  riverShine: 'rgba(200,230,235,0.55)',
  road: '#5c3d20',
  roadCasing: 'rgba(238,220,176,0.55)',
  shoreSand: 'rgba(228,208,152,0.95)',
  shoreInk: 'rgba(48,32,16,0.8)',
  ripple: 'rgba(222,236,226,0.55)',
  fog: 'rgba(65,49,29,0.4)',
  hover: 'rgba(255,246,214,0.95)',
  selected: '#cf5cff',
  highlight: 'rgba(244,197,66,0.95)',
  highlightFill: 'rgba(255,214,110,0.22)',
  label: 'rgba(40,26,12,0.8)',
  labelOnDark: 'rgba(240,232,210,0.85)',
  background: '#1a110a',
};

/** Canvas font: monogram everywhere (src/style.css loads it). */
export const MAP_FONTS = {
  label: 'monogram, monospace',
  number: 'monogram, monospace',
  name: 'monogram, monospace',
};
/**
 * monogram's x-height is small (5 of 12 pixels), so canvas text is scaled up to match the
 * CSS side (font-size-adjust: ex-height 0.56). No bold: the font has none, and fake bold smears it.
 */
export const PIXEL_FONT_SCALE = 1;
export const canvasFont = (px: number): string => `${Math.round(px * PIXEL_FONT_SCALE)}px ${MAP_FONTS.label}`;
