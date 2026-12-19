/**
 * Turn report formatting (pure, no DOM): sorts report entries into viewer
 * sections and splits entry text into plain/hex-link segments so the viewer
 * can make every hex mention clickable. Unit-tested in tests/ui/reports.test.ts.
 */
import { hexLabel, parseHexLabel } from '../../engine/hex';
import type { GameState, HexId, ReportCategory, ReportEntry, TurnReport } from '../../engine/types';

export const REPORT_SECTIONS = ['economy', 'orders', 'movement', 'combat', 'intel', 'events'] as const;
export type ReportSection = (typeof REPORT_SECTIONS)[number];

export const SECTION_LABELS: Record<ReportSection, string> = {
  economy: 'Economy',
  orders: 'Orders',
  movement: 'Movement',
  combat: 'Combat',
  intel: 'Intelligence',
  events: 'Events',
};

const CATEGORY_SECTION: Record<ReportCategory, ReportSection> = {
  economy: 'economy',
  order: 'orders',
  magic: 'orders',
  movement: 'movement',
  combat: 'combat',
  intel: 'intel',
  event: 'events',
  diplomacy: 'events',
  rumour: 'intel',
};

export function sectionOf(entry: ReportEntry): ReportSection {
  return CATEGORY_SECTION[entry.category] ?? 'events';
}

export interface ReportSectionView {
  section: ReportSection;
  label: string;
  entries: ReportEntry[];
  failures: number;
}

/** Entries grouped by section in REPORT_SECTIONS order (empty sections omitted unless `keepEmpty`). */
export function groupReport(report: TurnReport, keepEmpty = false): ReportSectionView[] {
  const by = new Map<ReportSection, ReportEntry[]>();
  for (const e of report.entries) {
    const s = sectionOf(e);
    const list = by.get(s) ?? [];
    list.push(e);
    by.set(s, list);
  }
  return REPORT_SECTIONS.filter((s) => keepEmpty || (by.get(s)?.length ?? 0) > 0).map((s) => {
    const entries = by.get(s) ?? [];
    return { section: s, label: SECTION_LABELS[s], entries, failures: entries.filter((e) => e.success === false).length };
  });
}

/** Text right after a 4-digit number that marks it as a quantity, not a hex. */
const AMOUNT_AFTER = /^\s*(gold|troops|food|units|unit|points|men|ships|timber|ore|mounts|leather|rare|%|x\b)/i;

export type TextSegment = { kind: 'text'; text: string } | { kind: 'hex'; text: string; hex: HexId };

/**
 * Split text into plain and hex-link segments. Any 4-digit XXYY label that is
 * a hex of the map (or listed in `hexes`) becomes a link.
 */
export function linkifyHexes(state: GameState, text: string, hexes: readonly HexId[] = []): TextSegment[] {
  const known = new Set(hexes.map((h) => hexLabel(h)));
  const out: TextSegment[] = [];
  const re = /\b(\d{4})\b/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const label = m[1]!;
    let id: HexId | null = null;
    try {
      id = parseHexLabel(label);
    } catch {
      id = null;
    }
    if (!id) continue;
    if (!known.has(label)) {
      // Not one of the entry's hexes: only link real map hexes that don't look like an amount.
      if (!state.hexes[id] || AMOUNT_AFTER.test(text.slice(m.index + label.length, m.index + label.length + 12))) continue;
    }
    if (m.index > last) out.push({ kind: 'text', text: text.slice(last, m.index) });
    out.push({ kind: 'hex', text: label, hex: id });
    last = m.index + label.length;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}

/** Hexes of an entry that are not already mentioned in its text (shown as extra links). */
export function extraHexLinks(entry: ReportEntry): HexId[] {
  const hexes = [...new Set(entry.hexes ?? [])];
  return hexes.filter((h) => !entry.text.includes(hexLabel(h)));
}

/** One-line counts for a report header, e.g. "12 entries · 2 failed". */
export function reportSummary(report: TurnReport): string {
  const n = report.entries.length;
  const failed = report.entries.filter((e) => e.success === false).length;
  return `${n} entr${n === 1 ? 'y' : 'ies'}${failed ? ` · ${failed} failed` : ''}`;
}

/** Plain-text rendering of a whole report (export / clipboard). */
export function reportToText(report: TurnReport): string {
  const lines = [`Turn ${report.turn} report`];
  for (const s of groupReport(report)) {
    lines.push('', `== ${s.label} ==`);
    for (const e of s.entries) lines.push(`${e.success === false ? '[failed] ' : ''}${e.text}`);
  }
  return lines.join('\n');
}
