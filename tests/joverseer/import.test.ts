import { describe, expect, it } from 'vitest';
import { hexNoToId, idToHexNo, joverseerNeighbor, mapExtent, sideToEdge } from '../../scripts/joverseer/coords';
import {
  alignmentOf,
  convertJoverseer,
  defaultAllegiance,
  docksFor,
  normalizeGameType,
  powerToEffect,
  type JoverseerFiles,
} from '../../scripts/joverseer/convert';
import {
  dataLines,
  parseArmies,
  parseArtifacts,
  parseChars,
  parseNationReaderJava,
  parsePcs,
  parseStartArmies,
  parseTerrain,
  parseTraffic,
} from '../../scripts/joverseer/parse';
import { bundlesFromFiles, CATALOGS } from '../../src/engine/data';
import { hexId, hexLabel, neighborOffset, oppositeEdge, parseHexId } from '../../src/engine/hex';
import { RULES } from '../../src/engine/rules';
import type { HexEdge, ScenarioBundle } from '../../src/engine/types';
import { buildGameState, validateScenarioBundle } from '../../src/engine/worldData';
// Synthetic fixtures written for these tests (same formats as Joverseer, invented content).
import artiesTxt from '../fixtures/joverseer/metadata/1650.arties.csv?raw';
import charsTxt from '../fixtures/joverseer/metadata/1650.chars.csv?raw';
import pcsTxt from '../fixtures/joverseer/metadata/1650.pcs?raw';
import startArmiesTxt from '../fixtures/joverseer/metadata/1650.startarmies?raw';
import startCharsTxt from '../fixtures/joverseer/metadata/1650.startchars?raw';
import terrainTxt from '../fixtures/joverseer/metadata/1650.terrain?raw';
import trafficTxt from '../fixtures/joverseer/metadata/1650.traffic?raw';
import nationJava from '../fixtures/joverseer/src/NationReader.java?raw';

const FILES: JoverseerFiles = {
  terrain: terrainTxt,
  traffic: trafficTxt,
  pcs: pcsTxt,
  chars: charsTxt,
  startchars: startCharsTxt,
  arties: artiesTxt,
  startarmies: startArmiesTxt,
  nationReaderJava: nationJava,
};

const gridNos = (cols: [number, number], rows: [number, number]): number[] => {
  const out: number[] = [];
  for (let c = cols[0]; c <= cols[1]; c++) for (let r = rows[0]; r <= rows[1]; r++) out.push(c * 100 + r);
  return out;
};

describe('Joverseer coordinates (direct 1:1 mapping)', () => {
  it('maps hex sides to our edges: side - 1, opposite sides to opposite edges', () => {
    expect([1, 2, 3, 4, 5, 6].map(sideToEdge)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(sideToEdge(0)).toBeNull();
    expect(sideToEdge(7)).toBeNull();
    const opposite: Record<number, number> = { 1: 4, 2: 5, 3: 6, 4: 1, 5: 2, 6: 3 };
    for (let s = 1; s <= 6; s++) expect(sideToEdge(opposite[s]!)).toBe(oppositeEdge(sideToEdge(s)!));
  });

  it('keeps the Joverseer hex number as our label', () => {
    expect(hexNoToId(101)).toBe('0,0');
    expect(hexNoToId(4439)).toBe('43,38');
    expect(hexNoToId(2213)).toBe('21,12');
    expect(hexNoToId(1000)).toBeNull();
    for (const no of gridNos([1, 44], [1, 39])) {
      expect(hexLabel(hexNoToId(no)!)).toBe(String(no).padStart(4, '0'));
      expect(idToHexNo(hexNoToId(no)!)).toBe(no);
    }
    expect(mapExtent(gridNos([1, 44], [1, 39]))).toEqual({ width: 44, height: 39 });
    expect(mapExtent(gridNos([3, 6], [2, 7]))).toEqual({ width: 6, height: 7 });
  });

  it('preserves every Joverseer adjacency on the full 44x39 grid', () => {
    const nos = gridNos([1, 44], [1, 39]);
    const set = new Set(nos);
    let checked = 0;
    for (const no of nos) {
      const id = hexNoToId(no)!;
      for (let side = 1; side <= 6; side++) {
        const nb = joverseerNeighbor(no, side);
        if (!set.has(nb)) continue;
        const o = neighborOffset(parseHexId(id), sideToEdge(side) as HexEdge);
        expect(hexId(o.col, o.row)).toBe(hexNoToId(nb));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(nos.length * 5);
  });
});

describe('Joverseer parsers', () => {
  it('skips "#" comments, blank lines and a BOM', () => {
    expect(dataLines('﻿# c\n\n"0101",8\r\n  \n"0102",1').map((l) => l.line)).toEqual(['"0101",8', '"0102",1']);
    expect(parseTerrain('"0101",8\n"0102",x').records).toEqual([{ hexNo: 101, terrain: 8 }]);
    expect(parseTerrain('"0101",8\n"0102",x').problems).toHaveLength(1);
  });

  it('parses traffic, pcs, chars and artifacts columns', () => {
    expect(parseTraffic('"0302",0,2,4').records).toEqual([{ hexNo: 302, side: 2, element: 4 }]);
    expect(parsePcs(pcsTxt).records[0]).toEqual({
      hexNo: 301, sizeCode: '5', fortCode: '3', nationNo: 1, harborCode: '0', name: 'Fixture City', capital: true, hidden: false,
    });
    expect(parsePcs(pcsTxt).records[2]!.hidden).toBe(true);
    const chars = parseChars(charsTxt).records;
    expect(chars[0]).toMatchObject({ nationNo: 1, name: 'Fixture Hero', command: 40, emissary: 20, challenge: 15, orders: 3 });
    expect(chars[3]!.orders).toBe(2); // no orders column -> 2
    const arts = parseArtifacts(artiesTxt).records;
    expect(arts[0]).toEqual({ no: 1, name: 'Fixture Blade', alignment: 'Free', powers: ['Command 20'], owner: 'Fixture Hero' });
    expect(arts[1]!.powers).toEqual(['Mage 30', 'Scry']);
  });

  it('parses detailed startarmies blocks (8 + 5*i) and the older armies format', () => {
    const a = parseStartArmies(startArmiesTxt).records;
    expect(a[0]).toMatchObject({ hexNo: 301, commander: 'Fixture Hero', nationNo: 1, allegiance: 1, morale: 70, navy: false });
    expect(a[0]!.elements).toEqual([
      { code: 'HC', count: 500, training: 60, weapons: 30, armor: 20 },
      { code: 'HI', count: 300, training: 50, weapons: 10, armor: 0 },
    ]);
    expect(a[1]!.elements).toEqual([{ code: 'LI', count: 200 }]);
    const old = parseArmies('"0405",x,"12","Cmdr X","General",2,3,x,"1200HC 300AR 5TR 2WM 7ZZ",False,x,Aide A - Aide B').records[0]!;
    expect(old).toMatchObject({ hexNo: 405, nationNo: 12, commander: 'Cmdr X', allegiance: 2, navy: false, characters: ['Aide A', 'Aide B'] });
    expect(old.elements.map((e) => `${e.count}${e.code}`)).toEqual(['1200HC', '300AR', '5TR', '2WM']);
  });

  it('reads nation names from NationReader.java, ignoring commented-out declarations', () => {
    expect(parseNationReaderJava(nationJava, '1650')).toEqual([
      { no: 0, name: 'Unknown', short: 'Un' },
      { no: 1, name: 'Fixture Nation One', short: 'FN1' },
      { no: 2, name: 'Fixture Nation Two', short: 'FN2' },
    ]);
    expect(parseNationReaderJava(nationJava, '2950')).toHaveLength(2);
    expect(parseNationReaderJava(nationJava, 'KS')).toEqual([]);
  });
});

describe('Joverseer mapping tables', () => {
  it('maps game types, allegiance rules, docks, alignment and powers', () => {
    expect(['game2950', 'ks', 'FA', 'cme'].map(normalizeGameType)).toEqual(['2950', 'KS', '1000', 'CME']);
    expect([1, 10, 11, 20, 21, 25].map((n) => defaultAllegiance('2950', n))).toEqual(['free', 'free', 'dark', 'dark', 'neutral', 'neutral']);
    expect(defaultAllegiance('UW', 24)).toBe('dark');
    expect([1, 3, 6].map((n) => defaultAllegiance('BOFA', n))).toEqual(['dark', 'free', 'neutral']);
    expect([1, 2, 11, 3].map((n) => defaultAllegiance('CMF', n))).toEqual(['free', 'free', 'dark', 'neutral']);
    expect([docksFor('1650', '2'), docksFor('1650', '1'), docksFor('2950', '2'), docksFor('KS', '1'), docksFor('1650', '0')])
      .toEqual(['harbor', 'port', 'port', 'harbor', 'none']);
    expect(['Free', 'DS', 'Neutral', ''].map(alignmentOf)).toEqual(['free', 'dark', 'neutral', 'neutral']);
    expect(powerToEffect('Command 20')).toEqual({ type: 'rankBonus', rank: 'command', amount: 20 });
    expect(powerToEffect('Stealth +15')).toEqual({ type: 'stealthBonus', amount: 15 });
    expect(powerToEffect('Scry')).toBeNull();
  });
});

describe('convertJoverseer (synthetic fixture)', () => {
  const result = convertJoverseer(FILES, { gameType: '1650', scenarioId: 'jov-test', rules: RULES, sharedArtifactIds: ['a01'] });
  const { bundle } = result;

  it('produces a scenario that passes validateScenarioBundle and builds a game', () => {
    expect(validateScenarioBundle(bundle, CATALOGS, RULES)).toEqual([]);
    const g = buildGameState(bundle, CATALOGS, RULES, 'n01', 1);
    expect(g.artifacts.ja001!.location).toEqual({ kind: 'character', characterId: 'c0101' });
    expect(g.artifacts.ja001!.name).toBe('Fixture Blade');
    expect(g.hexes['2,1']!.edges[1]).toEqual(['river']); // 0302 Right
    expect(g.hexes['3,1']!.edges[4]).toEqual(['river']); // mirrored: 0402 Left
  });

  it('converts terrain 1:1 (row YY = terrain line, column XX = char)', () => {
    expect(bundle.map.width).toBe(5);
    expect(bundle.map.height).toBe(4);
    expect(bundle.map.terrain).toEqual(['=c.f~', '=.hM=', 'c.sdc', '=f..=']);
    expect(bundle.map.source).toEqual({ format: 'joverseer', gameType: '1650' });
  });

  it('converts traffic into deduplicated edges and flags', () => {
    // canonical side = edge 0..2 (NE/E/SE) of one hex; sorted by row, col, edge
    expect(bundle.map.edges).toEqual([
      { hex: '1,1', edge: 1, features: ['road'] }, // 0202 Right / 0302 Left: one road listed from both sides
      { hex: '2,1', edge: 1, features: ['river'] }, // 0302 Right -> 0402: minor river
      { hex: '1,2', edge: 0, features: ['river', 'bridge'] }, // 0203 TopRight -> 0202: bridge (implies river)
      { hex: '2,2', edge: 2, features: ['river', 'major_river'] }, // 0303 BottomRight -> 0304: major river
      { hex: '3,2', edge: 2, features: ['river', 'ford'] }, // 0404 TopLeft = 0403 BottomRight: ford
    ]);
    expect(bundle.map.flags).toEqual([
      { hex: '2,2', flags: ['major_river', 'ruins'] }, // 0303
      { hex: '2,3', flags: ['major_river'] }, // 0304
    ]);
    expect(result.problems.some((p) => p.includes('unknown side 7'))).toBe(true);
    expect(result.problems.some((p) => p.includes('0504 side 2 leads off the map'))).toBe(true);
  });

  it('converts population centers (owner, size, fort, docks, hidden, capital)', () => {
    expect(bundle.map.pcs).toEqual([
      { id: 'pc0201', hex: '1,0', nationId: 'n01', size: 'town', fortification: 'tower', docks: 'harbor' },
      { id: 'pc0301', hex: '2,0', nationId: 'n01', size: 'city', fortification: 'castle', capital: true },
      { id: 'pc0403', hex: '3,2', nationId: 'n02', size: 'village', fortification: 'none', hidden: true, capital: true },
      { id: 'pc0503', hex: '4,2', nationId: null, size: 'camp', fortification: 'none', docks: 'port' },
    ]);
    // PC ids carry the original Joverseer hex numbers
    expect(bundle.names.pcs).toEqual({ pc0201: 'Fixture Port', pc0301: 'Fixture City', pc0403: 'Fixture Village', pc0503: 'Fixture Camp' });
    expect(result.problems.some((p) => p.includes('"Fixture Sunken"'))).toBe(true);
    expect(result.needsInput.some((p) => p.includes('n02 has no capital'))).toBe(true);
  });

  it('creates nations from PC owners with names from NationReader.java', () => {
    expect(bundle.scenario.nations.map((n) => [n.id, n.short, n.alliance])).toEqual([['n01', 'FN1', 'free'], ['n02', 'FN2', 'free']]);
    expect(bundle.names.nations).toEqual({ n01: 'Fixture Nation One', n02: 'Fixture Nation Two' });
    expect(result.needsInput.some((p) => p.includes('n03') && p.includes('dropped'))).toBe(true);
  });

  it('imports starting characters with ranks, champions and commanders', () => {
    const byName = Object.fromEntries(bundle.characters.characters.map((c) => [bundle.names.characters![c.id], c]));
    expect(byName['Fixture Hero']).toMatchObject({ id: 'c0101', hex: '2,0', ranks: { command: 40, agent: 0, emissary: 20, mage: 0 }, champion: true, artifacts: ['ja001'] });
    expect(byName['Fixture Sailor']).toMatchObject({ hex: '2,0', ranks: { command: 30, agent: 0, emissary: 0, mage: 0 } });
    expect(byName['Fixture Captain']).toMatchObject({ nationId: 'n02', hex: '3,3' });
    expect(byName['Fixture Ghost']).toBeUndefined();
    expect(bundle.armies.armies).toEqual([
      { id: 'army011', nationId: 'n01', commanderId: 'c0101', hex: '2,0', morale: 70, troops: {
        heavyCav: { count: 500, training: 60, weapons: 30, armor: 20 },
        heavyInf: { count: 300, training: 50, weapons: 10, armor: 0 },
      } },
      { id: 'army021', nationId: 'n02', commanderId: byName['Fixture Captain']!.id, hex: '3,3', troops: {
        lightInf: { count: 200, training: 50, weapons: 10, armor: 0 },
      } },
    ]);
  });

  it('imports artifacts as scenario artifacts with guessed effects', () => {
    expect(bundle.artifacts.artifacts.map((a) => [a.id, a.alignment, a.effects])).toEqual([
      ['ja001', 'free', [{ type: 'rankBonus', rank: 'command', amount: 20 }]],
      ['ja002', 'neutral', [{ type: 'rankBonus', rank: 'mage', amount: 30 }]],
      ['ja003', 'dark', [{ type: 'rankBonus', rank: 'mage', amount: 0 }]],
    ]);
    expect(result.needsInput.some((p) => p.includes('could not be mapped'))).toBe(true);
  });

  it('reports missing optional files instead of failing', () => {
    const r = convertJoverseer({ terrain: terrainTxt, pcs: pcsTxt }, { gameType: '1650', scenarioId: 'min', rules: RULES });
    expect(validateScenarioBundle(r.bundle, CATALOGS, RULES)).toEqual([]);
    expect(r.bundle.characters.characters.map((c) => c.id)).toEqual(['c0101', 'c0201']);
    expect(r.needsInput.join('\n')).toMatch(/NationReader\.java not found/);
    expect(r.needsInput.join('\n')).toMatch(/no traffic file/);
  });
});

describe('scenario registry auto-discovery', () => {
  it('groups files by folder, skips incomplete folders and sorts by folder name', () => {
    const files: Record<string, unknown> = {};
    for (const id of ['zeta', 'scenario-b', 'alpha', 'scenario-a', 'broken']) {
      for (const f of ['scenario', 'map', 'characters', 'armies', 'names']) {
        if (id === 'broken' && f === 'names') continue;
        files[`../../data/scenarios/${id}/${f}.json`] = { f, id };
      }
    }
    files['../../data/scenarios/alpha/artifacts.json'] = { artifacts: [] };
    const b = bundlesFromFiles(files);
    expect(Object.keys(b)).toEqual(['alpha', 'scenario-a', 'scenario-b', 'zeta']);
    expect(b.alpha!.artifacts).toEqual({ artifacts: [] });
    expect((b.zeta as ScenarioBundle).artifacts).toBeUndefined();
  });

  it('scenario artifacts must not clash with shared artifact ids', () => {
    const r = convertJoverseer(FILES, { gameType: '1650', scenarioId: 'x', rules: RULES });
    const clash = { ...r.bundle, artifacts: { artifacts: [{ ...r.bundle.artifacts.artifacts[0]!, id: 'a01' }] } };
    expect(validateScenarioBundle(clash, CATALOGS, RULES).join('\n')).toMatch(/a01.*duplicate id/);
  });
});
