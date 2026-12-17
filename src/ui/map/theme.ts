/** Map colours and display labels (UI only). */
import type { Fortification, PcSize, Terrain } from '../../engine/types';

export const TERRAIN_COLORS: Record<Terrain, string> = {
  sea: '#1f4e6e',
  coast: '#3a7591',
  plains: '#9fb36a',
  forest: '#4b7a3d',
  hills: '#a88f5c',
  mountains: '#8a8178',
  swamp: '#5f7258',
  desert: '#d8c48a',
  wasteland: '#7d6b5d',
};

/** Colour of glyphs drawn over each terrain. */
export const TERRAIN_GLYPH: Record<Terrain, string> = {
  sea: 'rgba(200,230,255,0.25)',
  coast: 'rgba(220,240,255,0.30)',
  plains: 'rgba(60,80,30,0.35)',
  forest: '#2c5326',
  hills: '#6f5a33',
  mountains: '#4d4740',
  swamp: '#334a35',
  desert: 'rgba(140,110,50,0.55)',
  wasteland: 'rgba(50,40,35,0.6)',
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
  grid: 'rgba(20,24,28,0.35)',
  river: '#3d8fd6',
  riverCasing: 'rgba(15,40,70,0.5)',
  road: '#7a5230',
  roadCasing: 'rgba(240,220,180,0.45)',
  fog: 'rgba(8,10,14,0.6)',
  hover: 'rgba(255,255,255,0.9)',
  selected: '#ffd54a',
  highlight: 'rgba(80,200,255,0.9)',
  label: 'rgba(15,18,22,0.75)',
  labelOnDark: 'rgba(235,240,245,0.8)',
  background: '#0e1116',
};
