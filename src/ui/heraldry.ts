/**
 * Generic heraldic shields for nation cards: field in the nation colour plus a
 * simple ordinary picked by index (chief, pale, fess, bend, chevron, cross, ...).
 */
import { luminance } from './map/sprites';

const SHIELD = 'M3 3 H45 V24 C45 40 34 50 24 55 C14 50 3 40 3 24 Z';

const ORDINARIES: string[] = [
  '<rect x="0" y="0" width="48" height="17"/>', // chief
  '<rect x="17" y="0" width="14" height="60"/>', // pale
  '<rect x="0" y="20" width="48" height="13"/>', // fess
  '<path d="M-2 6 L8 -2 L52 44 L42 54 Z"/>', // bend
  '<path d="M0 40 L24 16 L48 40 L48 52 L24 28 L0 52 Z"/>', // chevron
  '<rect x="19" y="0" width="10" height="60"/><rect x="0" y="19" width="48" height="10"/>', // cross
  '<path d="M-2 6 L6 -2 L50 50 L42 58 Z"/><path d="M50 6 L42 -2 L-2 50 L6 58 Z"/>', // saltire
  '<path d="M3 3 H45 V24 C45 40 34 50 24 55 C14 50 3 40 3 24 Z" fill="none" stroke-width="10"/>', // bordure
  '<rect x="0" y="0" width="24" height="26"/><rect x="24" y="26" width="24" height="34"/>', // quarterly
  '<rect x="24" y="0" width="24" height="60"/>', // per pale
  '<path d="M10 0 H38 L24 40 Z"/>', // pile
  '<rect x="0" y="10" width="48" height="6"/><rect x="0" y="24" width="48" height="6"/><rect x="0" y="38" width="48" height="6"/>', // bars
];

/** Inline SVG markup of a shield (colours are validated #rrggbb or replaced). */
export function shieldSvg(color: string, index: number): string {
  const field = /^#[0-9a-f]{6}$/i.test(color) ? color : '#8a7650';
  const tincture = luminance(field) > 0.55 ? '#2a1a0c' : '#f3e6c4';
  const ord = ORDINARIES[((index % ORDINARIES.length) + ORDINARIES.length) % ORDINARIES.length]!;
  const id = `sh${index}_${field.slice(1)}`;
  const ordinary = ord.includes('stroke-width') ? ord.replace('fill="none"', `fill="none" stroke="${tincture}"`) : `<g fill="${tincture}">${ord}</g>`;
  return (
    `<svg viewBox="0 0 48 58" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
    `<defs><clipPath id="${id}"><path d="${SHIELD}"/></clipPath>` +
    `<linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.35"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.3"/></linearGradient></defs>` +
    `<path d="${SHIELD}" fill="${field}"/>` +
    `<g clip-path="url(#${id})">${ordinary}<path d="${SHIELD}" fill="url(#${id}g)"/></g>` +
    `<path d="${SHIELD}" fill="none" stroke="#2a1a0c" stroke-width="3"/>` +
    `<path d="M6 6 H42 V24 C42 38 32 47 24 51" fill="none" stroke="#fff" stroke-opacity="0.25" stroke-width="1.5"/>` +
    `</svg>`
  );
}
