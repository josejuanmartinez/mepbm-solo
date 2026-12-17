/** Map colours and display labels (UI only). */
import type { Fortification, PcSize, Terrain } from '../../engine/types';

/** Flat terrain colours (minimap, legend swatches); the map itself uses the pixel tiles in sprites.ts. */
export const TERRAIN_COLORS: Record<Terrain, string> = {
  sea: '#36616d',
  coast: '#558889',
  plains: '#adb069',
  forest: '#4a6a33',
  hills: '#ae9765',
  mountains: '#8f8475',
  swamp: '#67734e',
  desert: '#ddc68c',
  wasteland: '#887761',
};

export const TERRAIN_LABELS: Record<Terrain, string> = {
  sea: 'Sea',
  coast: 'Coastal waters',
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
  grid: 'rgba(48,30,14,0.28)',
  ink: '#2a1a0c',
  river: '#4d8fae',
  riverCasing: 'rgba(36,26,14,0.85)',
  riverShine: 'rgba(200,230,235,0.55)',
  road: '#5c3d20',
  roadCasing: 'rgba(238,220,176,0.55)',
  shoreSand: 'rgba(228,208,152,0.95)',
  shoreInk: 'rgba(48,32,16,0.8)',
  ripple: 'rgba(222,236,226,0.55)',
  fog: 'rgba(214,194,150,0.7)',
  hover: 'rgba(255,246,214,0.95)',
  selected: '#f4c542',
  highlight: 'rgba(244,197,66,0.95)',
  highlightFill: 'rgba(255,214,110,0.22)',
  label: 'rgba(40,26,12,0.8)',
  labelOnDark: 'rgba(240,232,210,0.85)',
  background: '#1a110a',
};

/** Canvas font stacks (fonts bundled via @fontsource, see main.ts). */
export const MAP_FONTS = {
  label: "'Pixelify Sans', ui-monospace, monospace",
  name: "'MedievalSharp', Georgia, serif",
};
