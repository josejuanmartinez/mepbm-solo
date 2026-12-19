import { describe, expect, it } from 'vitest';
import { newGame } from '../helpers/fixtureData';
import type { TurnReport } from '../../src/engine/types';
import { matchShortcut } from '../../src/ui/logic/shortcuts';
import { extraHexLinks, groupReport, linkifyHexes, reportSummary, reportToText, sectionOf } from '../../src/ui/logic/reports';
import { rankText, relationRows, troopSummary, victoryByAlliance } from '../../src/ui/logic/nation';

const state = newGame('scenario-a', 'n01', 1);

const report: TurnReport = {
  turn: 3,
  nationId: 'n01',
  entries: [
    { category: 'economy', phase: 'economy', text: 'Income 2010 gold.' },
    { category: 'order', phase: 'movement', text: 'C: Move — moved 0101 > 0201.', hexes: ['0,0', '1,0'], success: true },
    { category: 'movement', phase: 'movement', text: 'Army arrives.', hexes: ['4,4'] },
    { category: 'order', phase: 'agent', text: 'Scout failed.', success: false },
    { category: 'diplomacy', phase: 'emissary', text: 'Relations changed.' },
  ],
};

describe('report formatting', () => {
  it('groups entries into sections in fixed order', () => {
    const g = groupReport(report);
    expect(g.map((s) => s.section)).toEqual(['economy', 'orders', 'movement', 'events']);
    expect(g.find((s) => s.section === 'orders')!.failures).toBe(1);
    expect(groupReport(report, true)).toHaveLength(6);
    expect(sectionOf({ category: 'magic', phase: 'mage', text: '' })).toBe('orders');
  });

  it('links hex labels but not amounts', () => {
    const segs = linkifyHexes(state, 'moved 0101 > 0201, paid 2010 gold', ['0,0', '1,0']);
    expect(segs.filter((s) => s.kind === 'hex').map((s) => s.kind === 'hex' && s.hex)).toEqual(['0,0', '1,0']);
    expect(segs.map((s) => s.text).join('')).toBe('moved 0101 > 0201, paid 2010 gold');
    // A map hex not listed in the entry is still linked when it isn't an amount.
    expect(linkifyHexes(state, 'seen at 1010.').some((s) => s.kind === 'hex')).toBe(true);
    expect(linkifyHexes(state, 'year 9999').some((s) => s.kind === 'hex')).toBe(false);
  });

  it('lists hexes not mentioned in the text, and summarises', () => {
    expect(extraHexLinks(report.entries[2]!)).toEqual(['4,4']);
    expect(extraHexLinks(report.entries[1]!)).toEqual([]);
    expect(reportSummary(report)).toBe('5 entries · 1 failed');
    const text = reportToText(report);
    expect(text).toContain('== Orders ==');
    expect(text).toContain('[failed] Scout failed.');
  });
});

describe('nation view helpers & shortcuts', () => {
  it('builds relation rows, VP totals and rank text', () => {
    const rows = relationRows(state, 'n01');
    expect(rows).toHaveLength(Object.keys(state.nations).length - 1);
    expect(rows.every((r) => r.nationId !== 'n01')).toBe(true);
    const vp = victoryByAlliance(state);
    expect(vp.free + vp.dark + vp.neutral).toBe(Object.values(state.nations).reduce((n, x) => n + x.victoryPoints, 0));
    const c = Object.values(state.characters)[0]!;
    expect(rankText({ ...c, ranks: { command: 30, agent: 0, emissary: 0, mage: 20 } })).toBe('C30 M20');
    expect(troopSummary({ ...Object.values(state.armies)[0]!, troops: { lightInf: { count: 5, training: 1, weapons: 1, armor: 1 } } })).toBe('LI 5');
  });

  it('matches shortcuts', () => {
    expect(matchShortcut({ key: '?' })).toBe('help');
    expect(matchShortcut({ key: 'Enter', ctrlKey: true })).toBe('endTurn');
    expect(matchShortcut({ key: 'Tab' })).toBe('nextCharacter');
    expect(matchShortcut({ key: 'Tab', shiftKey: true })).toBe('prevCharacter');
    expect(matchShortcut({ key: 'ArrowRight' })).toBe('nextCharacter');
    expect(matchShortcut({ key: 'ArrowLeft' })).toBe('prevCharacter');
    expect(matchShortcut({ key: 'ArrowLeft', altKey: true })).toBeNull();
    expect(matchShortcut({ key: 'N' })).toBe('nextIdle');
    expect(matchShortcut({ key: 's', ctrlKey: true })).toBe('save');
    expect(matchShortcut({ key: 'x' })).toBeNull();
  });
});
