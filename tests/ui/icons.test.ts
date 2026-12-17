import { describe, expect, it } from 'vitest';
import { ICON_SIZE, ICONS, PALETTE, PHASE_ICONS, pixelSvg, RANK_ICONS, RESOURCE_ICONS, SECTION_ICONS } from '../../src/ui/icons';
import { PHASES, RANK_KINDS, RESOURCE_KINDS } from '../../src/engine/types';
import { REPORT_SECTIONS } from '../../src/ui/logic/reports';

describe('pixel icons', () => {
  it('every icon is a square grid of known palette characters', () => {
    for (const [name, rows] of Object.entries(ICONS)) {
      expect(rows.length, name).toBe(ICON_SIZE);
      for (const r of rows) {
        expect(r.length, `${name}: "${r}"`).toBe(ICON_SIZE);
        for (const ch of r) expect(ch === '.' || ch in PALETTE, `${name}: char ${ch}`).toBe(true);
      }
    }
  });

  it('pixelSvg merges horizontal runs and skips transparency', () => {
    const svg = pixelSvg(['kk.', '.yy'], { k: '#000', y: '#ff0' });
    expect(svg).toContain('viewBox="0 0 3 2"');
    expect(svg.match(/<rect/g)?.length).toBe(2);
    expect(svg).toContain('<rect x="0" y="0" width="2" height="1" fill="#000"/>');
    expect(svg).toContain('<rect x="1" y="1" width="2" height="1" fill="#ff0"/>');
  });

  it('maps every phase, rank, resource and report section to an icon', () => {
    for (const p of PHASES) expect(ICONS[PHASE_ICONS[p]], p).toBeDefined();
    for (const r of RANK_KINDS) expect(ICONS[RANK_ICONS[r]], r).toBeDefined();
    for (const r of RESOURCE_KINDS) expect(ICONS[RESOURCE_ICONS[r]], r).toBeDefined();
    for (const s of REPORT_SECTIONS) expect(ICONS[SECTION_ICONS[s]], s).toBeDefined();
  });
});
