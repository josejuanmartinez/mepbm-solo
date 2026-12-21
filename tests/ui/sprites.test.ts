import { newGame } from '../../src/engine/data';
import { hasWarships, armySide, showMapCharacter } from '../../src/ui/logic/nation';
import { smallWorld, addArmy } from '../helpers/world';
import { describe, expect, it } from 'vitest';
import { ART_BUCKETS, artBucket, hexMetric, idlePose, luminance, shade, unitLook, pcArchitecture } from '../../src/ui/map/sprites';
import { iconScale } from '../../src/ui/map/renderer';
import { fractalNoise, prng, tileNoise } from '../../src/ui/theme/textures';

describe('map sprite helpers', () => {
  it('uses known owners and campaign-era architecture', () => {
    const early = '1650', late = '2950';
    for (const scenario of [early, late]) {
      expect(pcArchitecture(scenario, 'n01')).toBe('woodmen');
      expect(pcArchitecture(scenario, 'n09')).toBe('woodland');
      expect(pcArchitecture(scenario, 'n10')).toBe('elven');
      expect(pcArchitecture(scenario, 'n21')).toBe('gondor');
      expect(pcArchitecture(scenario, 'n25')).toBe('eastern');
    }
    expect(pcArchitecture(early, 'n03')).toBe('eothraim');
    expect(pcArchitecture(late, 'n03')).toBe('rohan');
    expect(pcArchitecture(early, 'n22')).toBe('harad');
    expect(pcArchitecture(late, 'n22')).toBe('eastern');
    expect(pcArchitecture(early, 'n24')).toBe('common');
    expect(pcArchitecture(late, 'n24')).toBe('isengard');
    expect(pcArchitecture(early, 'n05')).toBe('common');
    expect(pcArchitecture(late, 'n05')).toBe('woodland');
    expect(pcArchitecture(late, null)).toBe('common');
    expect(pcArchitecture('other', 'n08')).toBe('common');
  });

  it('uses the right national figures for both campaigns', () => {
    expect(unitLook('n05','1650')).toBe('guard');
    expect(unitLook('n05','2950')).toBe('elf');
    expect(unitLook('n24','1650')).toBe('ranger');
    expect(unitLook('n24','2950')).toBe('orc');
    expect(unitLook('n24','2950', { id: 'c2402', name: 'Bugrug' })).toBe('orc');
    expect(unitLook('n24','2950', { id: 'c2407', name: 'Saruman the White' })).toBe('hero:Saruman the White');
    expect(unitLook('n01','2950')).toBe('woodsman');
    expect(unitLook('n08','1650')).toBe('dwarf');
    for (let i = 11; i <= 20; i++) expect(unitLook('n' + i,'2950')).toBe('orc');
  });

  it('reserves the hood for the nine starting wraiths in each campaign', () => {
    for (const scenario of ['1650', '2950'] as const) {
      const roster = Object.values(newGame(scenario, 'n11', 42).characters);
      const names = roster.filter(c => unitLook(c.nationId, scenario, c) === 'shade').map(c => c.name);
      expect(names.sort()).toEqual(['Murazor','Khamul','Dendra Dwar','Ji Indur','Akhorahil','Hoarmurath','Adunaphel','Ren the Unclean','Uvatha'].sort());
      expect(unitLook('n12', scenario, { id: 'recruit', name: 'Khamul' })).toBe('orc');
      expect(unitLook('n10', scenario, roster.find(c => c.name === 'Elrond'))).toBe('hero:Elrond');
    }
  });

  it('picks the smallest art bucket covering the device radius, capped at the largest', () => {
    expect(artBucket(1)).toBe(ART_BUCKETS[0]);
    expect(artBucket(ART_BUCKETS[2]!)).toBe(ART_BUCKETS[2]);
    expect(artBucket(ART_BUCKETS[2]! + 0.5)).toBe(ART_BUCKETS[3]);
    expect(artBucket(10_000)).toBe(ART_BUCKETS[ART_BUCKETS.length - 1]);
    for (let i = 1; i < ART_BUCKETS.length; i++) expect(ART_BUCKETS[i]!).toBeGreaterThan(ART_BUCKETS[i - 1]!);
  });

  it('hexMetric is 1 on pointy-top corners and edge midpoints, < 1 inside', () => {
    const r = 10;
    expect(hexMetric(0, 0, r)).toBe(0);
    expect(hexMetric(0, -r, r)).toBeCloseTo(1); // top corner
    expect(hexMetric((Math.sqrt(3) / 2) * r, 0, r)).toBeCloseTo(1); // east edge midpoint
    expect(hexMetric((Math.sqrt(3) / 2) * r, r / 2, r)).toBeCloseTo(1); // lower-right corner
    expect(hexMetric(2, 3, r)).toBeLessThan(1);
    expect(hexMetric(0, -r * 1.1, r)).toBeGreaterThan(1);
  });

  it('colour helpers', () => {
    expect(luminance('#000000')).toBe(0);
    expect(luminance('#ffffff')).toBeCloseTo(1);
    expect(luminance('not-a-colour')).toBe(0.5);
    expect(shade('#808080', 0)).toBe('#808080');
    expect(shade('#808080', -1)).toBe('#000000');
    expect(shade('#808080', 1)).toBe('#ffffff');
  });

  it('icons scale up only when zoomed far out', () => {
    expect(iconScale(40)).toBe(1);
    expect(iconScale(10)).toBeGreaterThan(1);
    expect(iconScale(1)).toBeLessThanOrEqual(1.7);
  });
});

describe('procedural textures', () => {
  it('noise is deterministic, in range and tileable', () => {
    const a = tileNoise(32, 32, 4, prng(1));
    const b = tileNoise(32, 32, 4, prng(1));
    expect([...a]).toEqual([...b]);
    for (const v of a) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    const f = fractalNoise(16, 16, [[2, 1], [8, 1]], 3);
    expect(f.length).toBe(256);
    expect(Math.max(...f)).toBeLessThanOrEqual(1);
  });
});

describe('campaign tokens', () => {
  it('uses a warship only for an army with at least one warship', () => {
    expect(hasWarships()).toBe(false);
    expect(hasWarships({})).toBe(false);
    expect(hasWarships({ navy: { transports: 5, warships: 0 } })).toBe(false);
    expect(hasWarships({ navy: { transports: 5, warships: 1 } })).toBe(true);
    expect(hasWarships({ navy: { transports: 0, warships: 2 } })).toBe(true);
  });

  it('staggered idle cycles stop at the neutral pose with motion disabled', () => {
    const cycle = (id: string) => Array.from({ length: 46 }, (_, i) => idlePose(i+1, id));
    expect(idlePose(0, 'c0103')).toBe('rest');
    expect(new Set(cycle('c0103'))).toEqual(new Set(['rest','inhale','blink']));
    expect(cycle('c0103')).not.toEqual(cycle('c0104'));
  });

  it('omits foreign character tokens even when their army is visible', () => {
    const s = smallWorld();
    const a = addArmy(s, 'army', 'n11', '1,1', {}, { name: 'Host of Test' });
    const c = s.characters[a.commanderId]!;
    expect(showMapCharacter(c, 'n01')).toBe(false);
    expect(showMapCharacter(c, 'n11')).toBe(true);
    expect(showMapCharacter({ ...c, status: 'dead' }, 'n11')).toBe(false);
  });

  it('uses the allegiance a neutral nation committed to', () => {
    const s = smallWorld();
    const n = s.nations.n01!;
    n.alliance = 'neutral';
    expect(armySide(s, n.id)).toBe('neutral');
    n.committedAlliance = 'free';
    expect(armySide(s, n.id)).toBe('free');
    n.committedAlliance = 'dark';
    expect(armySide(s, n.id)).toBe('dark');
  });
});
