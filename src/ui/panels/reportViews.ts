import { renderResult, appendValues } from './resultLine';
/** Orders summary (turn sheet), turn report viewer and the keyboard help. */
import { hexLabel } from '../../engine/hex';
import type { HexId, TurnReport } from '../../engine/types';
import type { GameUi } from '../context';
import { ordersSummary } from '../logic/orders';
import { extraHexLinks, groupReport, linkifyHexes, reportSummary, type ReportSection } from '../logic/reports';
import { MAP_SHORTCUTS, SHORTCUTS } from '../logic/shortcuts';
import { icon, SECTION_ICONS, type IconName } from '../icons';
import { portrait } from './portraits';
import { button, h, hexLink } from './dom';

/** Turn sheet: every character with its orders, errors and warnings. */
export function renderOrdersSummary(el: HTMLElement, ui: GameUi, onPick: (characterId: string) => void): { issues: number; idle: number } {
  const rows = ordersSummary(ui.state, ui.registry, ui.rules);
  el.replaceChildren();
  let issues = 0;
  let idle = 0;
  const t = h('table', 'data-table summary-table');
  t.append(h('thead', '', h('tr', '', h('th', '', 'Character'), h('th', '', 'Hex'), h('th', '', 'Orders'), h('th', '', 'Warnings'))));
  const tb = h('tbody');
  for (const r of rows) {
    const orderCell = h('td', 'sum-orders');
    for (const o of r.orders) {
      if (o.errors.length) issues++;
      orderCell.append(
        h(
          'div',
          `sum-order${o.errors.length ? ' invalid' : ''}`,
          h('b', '', o.name),
          o.details ? h('span', 'muted', ` — ${o.details}`) : null,
          ...o.errors.map((e) => h('div', 'err small', e)),
        ),
      );
    }
    if (!r.orders.length) orderCell.append(h('span', 'muted', '—'));
    if (r.warnings.includes('no orders')) idle++;
    const tr = h(
      'tr',
      r.warnings.length ? 'has-warning' : '',
      h('td', '', h('div', 'sum-who', portrait(r.character, ui.state.scenarioId, false), h('div', '', button(r.character.name, 'link-btn', () => onPick(r.character.id)), h('div', 'muted small', `${r.orders.length}/${r.slots} orders`)))),
      h('td', '', hexLink(hexLabel(r.character.hex), () => ui.showHex(r.character.hex, true))),
      orderCell,
      h('td', 'warn-cell', ...r.warnings.map((w) => h('div', 'warn small', w))),
    );
    tb.append(tr);
  }
  t.append(tb);
  el.append(t);
  return { issues, idle };
}

export interface ReportViewOptions {
  history: TurnReport[];
  /** Index into history of the report to show. */
  index: number;
  onHex(hex: HexId): void;
  onClose(): void;
  /** Text of the close button. */
  closeLabel: string;
}

/** Full report viewer: history picker, section tabs, entries with hex links. */
export function renderReportViewer(el: HTMLElement, ui: GameUi, o: ReportViewOptions): void {
  let index = Math.max(0, Math.min(o.index, o.history.length - 1));
  let section: ReportSection | 'all' = 'all';
  el.addEventListener('pointerdown', (e) => {
    if (e.target === el) o.onClose();
  });
  const draw = (): void => {
    el.replaceChildren();
    const scroll = h('div', 'scroll');
    el.append(scroll);
    const report = o.history[index];
    const pick = h('select', 'input');
    o.history.forEach((r, i) => pick.append(new Option(`Turn ${r.turn}`, String(i))));
    pick.value = String(index);
    pick.addEventListener('change', () => {
      index = Number(pick.value);
      section = 'all';
      draw();
    });
    const close = button(o.closeLabel, 'btn primary', () => o.onClose());
    scroll.append(
      h(
        'header',
        'report-head',
        icon('scroll', 'xl'),
        h('h2', '', report ? `Turn ${report.turn} Dispatches` : 'Dispatches'),
        report ? h('span', 'report-sub', reportSummary(report)) : null,
        h('span', 'spacer'),
        h('label', 'field inline', h('span', 'field-label', 'Archive'), pick),
        close,
      ),
    );
    if (!report) {
      scroll.append(h('div', 'report-empty', icon('letter'), h('span', '', 'No dispatches yet. Seal your orders and end a turn first.')));
      return;
    }
    const groups = groupReport(report);
    const nav = h('nav', 'report-nav');
    const mk = (key: ReportSection | 'all', label: string, count: number, failures: number): void => {
      const ic = key === 'all' ? icon('scroll') : icon(SECTION_ICONS[key]);
      const b = button(h('span', '', ic, label, h('span', 'count', String(count)), failures ? h('span', 'count fail', `${failures}✕`) : null), `report-tab${section === key ? ' active' : ''}`, () => {
        section = key;
        draw();
      });
      nav.append(b);
    };
    mk('all', 'All', report.entries.length, report.entries.filter((e) => e.success === false).length);
    for (const g of groups) mk(g.section, g.label, g.entries.length, g.failures);
    const body = h('div', 'report-body');
    if (section==='all') {
      const key = report.entries.filter(e=>e.category==='combat' || e.success===false || e.category==='event' || e.category==='diplomacy');
      const digest=h('div','turn-digest',h('strong','','Turn highlights'),
        h('div','',report.entries.filter(e=>e.success===true).length+' successes   /   '+report.entries.filter(e=>e.success===false).length+' failures   /   '+report.entries.filter(e=>e.category==='intel').length+' intelligence reports'));
      for(const entry of key.slice(0,3)) {
        const row=h('p','',entry.text);
        for (const hex of entry.hexes??[]) row.append(hexLink(hexLabel(hex),()=>o.onHex(hex)));
        digest.append(row);
      }
      body.append(digest);
    }
    for (const g of groups) {
      if (section !== 'all' && g.section !== section) continue;
      const sec = h('section', 'report-sec', h('h3', '', icon(SECTION_ICONS[g.section]), g.label));
      for (const e of g.entries) {
        const row = renderResult(e, undefined, (body, detail) => {
          for (const seg of linkifyHexes(ui.state, detail, e.hexes)) {
            if (seg.kind === 'hex') body.append(hexLink(seg.text, () => o.onHex(seg.hex)));
            else appendValues(body, seg.text);
          }
        });
        const extra = extraHexLinks(e);
        if (extra.length) row.append(h('span', 'entry-hexes', ...extra.map((x) => hexLink(hexLabel(x), () => o.onHex(x)))));
        sec.append(row);
      }
      body.append(sec);
    }
    if (!groups.length) body.append(h('p', 'muted', 'Nothing was reported this turn.'));
    scroll.append(h('div', 'report-main', nav, body), h('footer', 'report-foot', button(o.closeLabel, 'btn primary big', () => o.onClose())));
  };
  draw();
}

export function renderHelp(): HTMLElement {
  // Alternatives ("Tab / Right / ]") each get a keycap of their own.
  const line = (s: { keys: string; description: string }) =>
    h('div', 'help-line', h('span', 'help-keys', ...s.keys.split(' / ').map((k) => h('kbd', '', k))), h('span', '', s.description));
  const group = (glyph: IconName, title: string, rows: readonly { keys: string; description: string }[]) =>
    h('section', 'help-group', h('h3', '', icon(glyph), title), ...rows.map(line));
  const panels = SHORTCUTS.filter((s) => s.action.startsWith('t'));
  return h(
    'div',
    'help-sheet',
    h('div', '', group('quill', 'Orders and dialogs', SHORTCUTS.filter((s) => !panels.includes(s)))),
    h('div', '', group('banner', 'Panels', panels), group('boot', 'Map', MAP_SHORTCUTS)),
    h('p', 'muted small', 'Shortcuts are ignored while typing in a field. While picking a hex for an order, click the map; Esc cancels (or finishes a path).'),
  );
}
