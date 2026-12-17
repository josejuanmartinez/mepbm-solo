/**
 * Pure parsers for Joverseer game-metadata files (text in, plain records out).
 * Formats were derived from Joverseer's Java loader code (org.joverseer.metadata.*);
 * see docs/DATA_SCHEMA.md "Importing from Joverseer". No real data lives here.
 *
 * All readers follow Joverseer's CommentedBufferedReader: a leading BOM is
 * dropped, lines starting with "#" and empty lines are skipped. Malformed lines
 * are not fatal: they are reported in `problems` and skipped.
 */

export interface Parsed<T> {
  records: T[];
  problems: string[];
}

/** Non-comment, non-empty lines with their 1-based line numbers. */
export function dataLines(text: string): { line: string; no: number }[] {
  const out: { line: string; no: number }[] = [];
  text.replace(/^﻿/, '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/\s+$/, '');
    if (line.trim().length === 0 || line.startsWith('#')) return;
    out.push({ line, no: i + 1 });
  });
  return out;
}

const unquote = (s: string | undefined): string => (s ?? '').replace(/"/g, '').trim();
const int = (s: string | undefined): number | null => {
  const t = unquote(s);
  if (!/^-?\d+$/.test(t)) return null;
  return Number(t);
};

function parseWith<T>(file: string, text: string, sep: string, fn: (parts: string[]) => T | string): Parsed<T> {
  const records: T[] = [];
  const problems: string[] = [];
  for (const { line, no } of dataLines(text)) {
    const r = fn(line.split(sep));
    if (typeof r === 'string') problems.push(`${file} line ${no}: ${r}`);
    else records.push(r);
  }
  return { records, problems };
}

// ---------------------------------------------------------------------------
// <type>.terrain : "hexNo",terrainCode[,...]   (comma separated)
// ---------------------------------------------------------------------------
export interface TerrainRecord { hexNo: number; terrain: number }

export function parseTerrain(text: string): Parsed<TerrainRecord> {
  return parseWith('terrain', text, ',', (p) => {
    const hexNo = int(p[0]);
    const terrain = int(p[1]);
    if (hexNo === null || terrain === null) return 'expected "hexNo,terrainCode"';
    return { hexNo, terrain };
  });
}

// ---------------------------------------------------------------------------
// <type>.traffic : "hexNo",0,side(1..6),element   (comma separated)
// ---------------------------------------------------------------------------
export interface TrafficRecord { hexNo: number; side: number; element: number }

export function parseTraffic(text: string): Parsed<TrafficRecord> {
  return parseWith('traffic', text, ',', (p) => {
    const hexNo = int(p[0]);
    const side = int(p[2]);
    const element = int(p[3]);
    if (hexNo === null || side === null || element === null) return 'expected "hexNo,0,side,element"';
    return { hexNo, side, element };
  });
}

// ---------------------------------------------------------------------------
// <type>.pcs : comma separated; used columns:
//   0 hexNo, 2 size (1..5, else ruins), 3 fort (1..5, else none), 4 nationNo,
//   6 harbor code, 7 name, 9 capital ("True"), 12 hidden ("True")
// ---------------------------------------------------------------------------
export interface PcRecord {
  hexNo: number;
  sizeCode: string;
  fortCode: string;
  nationNo: number;
  harborCode: string;
  name: string;
  capital: boolean;
  hidden: boolean;
}

export function parsePcs(text: string): Parsed<PcRecord> {
  return parseWith('pcs', text, ',', (p) => {
    const hexNo = int(p[0]);
    const nationNo = int(p[4]);
    if (hexNo === null) return 'column 0 (hex number) is not a number';
    if (nationNo === null) return 'column 4 (nation number) is not a number';
    return {
      hexNo,
      sizeCode: unquote(p[2]),
      fortCode: unquote(p[3]),
      nationNo,
      harborCode: unquote(p[6]),
      name: unquote(p[7]),
      capital: unquote(p[9]) === 'True',
      hidden: unquote(p[12]) === 'True',
    };
  });
}

// ---------------------------------------------------------------------------
// <type>.chars.csv : nationNo;name;command;agent;emissary;mage;stealth;challenge;?;orders
// ---------------------------------------------------------------------------
export interface CharRecord {
  nationNo: number;
  name: string;
  command: number;
  agent: number;
  emissary: number;
  mage: number;
  stealth: number;
  challenge: number;
  orders: number;
}

export function parseChars(text: string): Parsed<CharRecord> {
  return parseWith('chars.csv', text, ';', (p) => {
    const nums = [0, 2, 3, 4, 5, 6, 7].map((i) => int(p[i]));
    if (nums.some((n) => n === null) || !unquote(p[1])) return 'expected "nation;name;command;agent;emissary;mage;stealth;challenge;..."';
    const [nationNo, command, agent, emissary, mage, stealth, challenge] = nums as number[];
    const orders = p.length > 9 ? int(p[9]) ?? 2 : 2;
    return { nationNo: nationNo!, name: unquote(p[1]), command: command!, agent: agent!, emissary: emissary!, mage: mage!, stealth: stealth!, challenge: challenge!, orders };
  });
}

// ---------------------------------------------------------------------------
// <type>.startchars : hexNo;name;?;nationNo   (not present for every game type)
// ---------------------------------------------------------------------------
export interface StartCharRecord { hexNo: number; name: string; nationNo: number }

export function parseStartChars(text: string): Parsed<StartCharRecord> {
  return parseWith('startchars', text, ';', (p) => {
    if (p.length < 4) return 'expected "hexNo;name;?;nationNo"';
    const hexNo = int(p[0]);
    const nationNo = int(p[3]);
    if (hexNo === null || nationNo === null || !unquote(p[1])) return 'expected "hexNo;name;?;nationNo"';
    return { hexNo, name: unquote(p[1]), nationNo };
  });
}

// ---------------------------------------------------------------------------
// <type>.arties.csv : no;name;alignment;power1;bonus;power2;owner
// ---------------------------------------------------------------------------
export interface ArtifactRecord { no: number; name: string; alignment: string; powers: string[]; owner: string }

export function parseArtifacts(text: string): Parsed<ArtifactRecord> {
  return parseWith('arties.csv', text, ';', (p) => {
    const no = int(p[0]);
    if (no === null || p.length < 3) return 'expected "no;name;alignment;power1;bonus;power2;owner"';
    const power1 = `${p[3] ?? ''} ${p[4] ?? ''}`.trim();
    const power2 = (p[5] ?? '').trim();
    return {
      no,
      name: (p[1] ?? '').trim(),
      alignment: (p[2] ?? '').trim(),
      powers: [power1, power2].filter((s) => s.length > 0),
      owner: (p[6] ?? '').trim().replace(/,$/, '').trim(),
    };
  });
}

// ---------------------------------------------------------------------------
// Armies. Joverseer troop codes (ArmyElementType order):
//   HC, LC, HI, LI, AR, MA, WM (war machines), WA (warships), TR (transports)
// ---------------------------------------------------------------------------
export const TROOP_CODES = ['HC', 'LC', 'HI', 'LI', 'AR', 'MA', 'WM', 'WA', 'TR'] as const;
export type TroopCode = (typeof TROOP_CODES)[number];

export interface ArmyElementRecord { code: TroopCode; count: number; training?: number; weapons?: number; armor?: number }

export interface ArmyRecord {
  hexNo: number;
  nationNo: number;
  commander: string;
  /** 1 free, 2 dark, 3 neutral, null unknown. */
  allegiance: number | null;
  navy: boolean;
  morale?: number;
  elements: ArmyElementRecord[];
  /** Other characters travelling with the army (".armies" column 11). */
  characters: string[];
}

/**
 * <type>.startarmies (DetailArmyReader), semicolon separated:
 *   0 hexNo, 1 commander, 2 allegiance (1 free, 2 dark, else neutral), 3 nationNo,
 *   4 navy ("1"), 7 morale, then per troop type i (TROOP_CODES order) a block of
 *   5 columns starting at 8 + 5*i: [spacer, count, training, weapons, armor].
 */
export function parseStartArmies(text: string): Parsed<ArmyRecord> {
  return parseWith('startarmies', text, ';', (p) => {
    const hexNo = int(p[0]);
    const nationNo = int(p[3]);
    if (hexNo === null || nationNo === null) return 'expected "hexNo;commander;allegiance;nationNo;..."';
    const elements: ArmyElementRecord[] = [];
    TROOP_CODES.forEach((code, i) => {
      const si = 8 + i * 5;
      const count = int(p[si + 1]);
      if (count === null || count <= 0) return;
      const e: ArmyElementRecord = { code, count };
      const tr = int(p[si + 2]), we = int(p[si + 3]), ar = int(p[si + 4]);
      if (tr !== null) e.training = tr;
      if (we !== null) e.weapons = we;
      if (ar !== null) e.armor = ar;
      elements.push(e);
    });
    const al = int(p[2]);
    const r: ArmyRecord = {
      hexNo, nationNo, commander: unquote(p[1]),
      allegiance: al === 1 || al === 2 ? al : 3,
      navy: unquote(p[4]) === '1',
      elements,
      characters: [],
    };
    const morale = int(p[7]);
    if (morale !== null) r.morale = morale;
    return r;
  });
}

/**
 * <type>.armies (ArmyReader), quotes stripped, comma separated:
 *   0 hexNo, 2 nationNo, 3 commander, 4 title, 5 allegiance (1/2/3), 6 size,
 *   8 troops "1200HC 500LI ..." (count + 2-letter code), 9 navy ("True"),
 *   11 other characters separated by "-".
 */
export function parseArmies(text: string): Parsed<ArmyRecord> {
  return parseWith('armies', text.replace(/"/g, ''), ',', (p) => {
    const hexNo = int(p[0]);
    const nationNo = int(p[2]);
    if (hexNo === null || nationNo === null) return 'expected "hexNo,?,nationNo,commander,..."';
    const elements: ArmyElementRecord[] = [];
    for (const tok of (p[8] ?? '').trim().split(/\s+/)) {
      const m = /^(\d+)([A-Z]{2})$/.exec(tok);
      if (!m) continue;
      const code = m[2] as TroopCode;
      if ((TROOP_CODES as readonly string[]).includes(code)) elements.push({ code, count: Number(m[1]) });
    }
    const al = int(p[5]);
    return {
      hexNo, nationNo, commander: (p[3] ?? '').trim(),
      allegiance: al === 1 || al === 2 || al === 3 ? al : null,
      navy: (p[9] ?? '').trim() === 'True',
      elements,
      characters: p.length > 11 ? (p[11] ?? '').split('-').map((s) => s.trim()).filter(Boolean) : [],
    };
  });
}

// ---------------------------------------------------------------------------
// NationReader.java (nation names are hard-coded in Joverseer's Java source):
//   Object[][] nations_<TYPE> = new Object[][] {
//       { "Name", "Short", new Object[] { ... } },   <- row index = nation number (row 0 = placeholder)
//   };
// ---------------------------------------------------------------------------
export interface NationNameRecord { no: number; name: string; short: string }

export function parseNationReaderJava(text: string, gameType: string): NationNameRecord[] {
  const lines = text.split(/\r?\n/);
  const decl = new RegExp(`^\\s*(?:[\\w\\s]*\\s)?Object\\s*\\[\\]\\s*\\[\\]\\s*nations_${gameType}\\s*=`);
  const start = lines.findIndex((l) => !l.trim().startsWith('//') && decl.test(l));
  if (start < 0) return [];
  const out: NationNameRecord[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i] as string;
    const t = l.trim();
    if (t.startsWith('//')) continue;
    if (/^\};?$/.test(t) || t.startsWith('};')) break;
    const m = /^\{\s*"([^"]*)"\s*,\s*"([^"]*)"/.exec(t);
    if (m) out.push({ no: out.length, name: m[1] as string, short: m[2] as string });
  }
  return out;
}
