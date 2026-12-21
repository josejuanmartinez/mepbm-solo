import { describe, expect, it } from 'vitest';
import { ICON_SIZE, ICONS, PALETTE, PHASE_ICONS, RANK_ICONS, RESOURCE_ICONS, SECTION_ICONS } from '../../src/ui/icons';
import { glyph, GLYPHS, GLYPH_SIZE } from '../../src/ui/pixelArt/retro/glyphs';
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

  it('every glyph draws with valid colours', () => {
    for (const name of Object.keys(GLYPHS) as (keyof typeof GLYPHS)[]) {
      const { px, size } = glyph(name);
      expect(size, name).toBe(GLYPH_SIZE);
      expect(px.filter(Boolean).length, name).toBeGreaterThan(40);
      for (const c of px) expect(c === '' || /^#[0-9a-f]{3}([0-9a-f]{3})?$/.test(c), `${name}: ${c}`).toBe(true);
    }
  });

  it('maps every phase, rank, resource and report section to an icon', () => {
    for (const p of PHASES) expect(GLYPHS[PHASE_ICONS[p]], p).toBeDefined();
    for (const r of RANK_KINDS) expect(GLYPHS[RANK_ICONS[r]], r).toBeDefined();
    for (const r of RESOURCE_KINDS) expect(GLYPHS[RESOURCE_ICONS[r]], r).toBeDefined();
    for (const s of REPORT_SECTIONS) expect(GLYPHS[SECTION_ICONS[s]], s).toBeDefined();
  });
});
