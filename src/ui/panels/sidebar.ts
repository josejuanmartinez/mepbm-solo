/** Left sidebar tabs: Nation, Characters, Armies, Intel. */
import { hexLabel } from '../../engine/hex';
import { describeSnapshot } from '../../engine/intel';
import { nationName } from '../../engine/state';
import { RESOURCE_KINDS, type Character } from '../../engine/types';
import type { GameUi } from '../context';
import { characterOrders, orderSlots } from '../logic/orders';
import {
  ALLIANCE_LABELS,
  allianceText,
  armyLine,
  economyForecast,
  rankText,
  RELATION_LABELS,
  relationRows,
  victoryByAlliance,
} from '../logic/nation';
import { FORT_LABELS, PC_SIZE_LABELS } from '../map';
import { h, hexLink, swatch } from './dom';

const RESOURCE_LABELS: Record<(typeof RESOURCE_KINDS)[number], string> = {
  food: 'Food',
  timber: 'Timber',
  ore: 'Ore',
  mounts: 'Mounts',
  leather: 'Leather',
  rare: 'Rare metal',
};

const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

function kv(k: string, v: Node | string, cls = ''): HTMLElement {
  return h('div', `kv ${cls}`, h('span', 'k', k), h('span', 'v', v));
}

function table(head: string[], rows: (Node | string)[][], cls = ''): HTMLTableElement {
  const t = h('table', `data-table ${cls}`);
  const tr = h('tr');
  for (const c of head) tr.append(h('th', '', c));
  t.append(h('thead', '', tr));
  const tb = h('tbody');
  for (const r of rows) {
    const row = h('tr');
    for (const c of r) row.append(h('td', '', c));
    tb.append(row);
  }
  t.append(tb);
  return t;
}

// ---------------------------------------------------------------------------

export function renderNationTab(el: HTMLElement, ui: GameUi): void {
  const { state, rules } = ui;
  const id = state.playerNationId;
  const n = state.nations[id];
  el.replaceChildren();
  if (!n) return;
  const f = economyForecast(state, id, rules);
  el.append(
    h('div', 'nation-title', swatch(n.color), h('span', '', n.name), h('span', `badge alliance-${n.committedAlliance ?? n.alliance}`, allianceText(n))),
    h(
      'section',
      'info-sec',
      h('h3', '', 'Treasury'),
      kv('Gold', String(n.gold), 'big'),
      kv('Income (forecast)', `+${f.income}`),
      kv('Upkeep (forecast)', `−${f.upkeep}`),
      kv('Net per turn', signed(f.net), f.net < 0 ? 'neg' : 'pos'),
      kv('Tax rate', `${n.taxRate}%  (loyalty ${signed(f.loyaltyDelta)}/turn)`),
      kv('Characters', `${f.characterCount} / ${f.characterLimit}`),
    ),
  );
  const resRows = RESOURCE_KINDS.map((k) => [RESOURCE_LABELS[k], String(n.resources[k]), signed(f.resourcesIncome[k] ?? 0), String(state.market.prices[k])]);
  el.append(h('section', 'info-sec', h('h3', '', 'Resources'), table(['', 'Stock', 'Prod.', 'Price'], resRows, 'num')));
  if (f.armyFoodNeed > 0) el.append(h('div', 'muted small', `Armies eat ${f.armyFoodNeed} food per turn.`));

  // Population centres
  const pcs = Object.values(state.pcs)
    .filter((p) => p.nationId === id)
    .sort((a, b) => Number(b.capital) - Number(a.capital) || a.name.localeCompare(b.name));
  const pcRows = pcs.map((p) => [
    h('span', '', p.name, p.capital ? h('span', 'badge capital', 'Cap') : null, p.hidden ? h('span', 'badge', 'Hid') : null),
    hexLink(hexLabel(p.hex), () => ui.showHex(p.hex, true)),
    PC_SIZE_LABELS[p.size],
    p.fortification === 'none' ? '—' : FORT_LABELS[p.fortification],
    String(p.loyalty),
  ]);
  el.append(h('section', 'info-sec', h('h3', '', `Population centres (${pcs.length})`), table(['Name', 'Hex', 'Size', 'Fort', 'Loy'], pcRows)));

  // Relations
  const rel = relationRows(state, id).map((r) => [
    h('span', `rel-nation${r.eliminated ? ' eliminated' : ''}`, swatch(r.color), r.name),
    r.alliance,
    h('span', `rel rel-${r.ours}`, RELATION_LABELS[r.ours] ?? String(r.ours)),
    h('span', `rel rel-${r.theirs}`, RELATION_LABELS[r.theirs] ?? String(r.theirs)),
  ]);
  el.append(h('section', 'info-sec', h('h3', '', 'Relations'), table(['Nation', 'Side', 'Ours', 'Theirs'], rel, 'relations')));

  // Victory points
  const vp = victoryByAlliance(state);
  el.append(
    h(
      'section',
      'info-sec',
      h('h3', '', 'Victory points'),
      kv(n.name, String(n.victoryPoints)),
      kv(`${ALLIANCE_LABELS.free} alliance`, String(vp.free)),
      kv(`${ALLIANCE_LABELS.dark} alliance`, String(vp.dark)),
      kv(`${ALLIANCE_LABELS.neutral} (uncommitted)`, String(vp.neutral)),
    ),
  );
}

// ---------------------------------------------------------------------------

function healthBar(v: number): HTMLElement {
  const bar = h('span', 'hbar', h('span', 'hbar-fill'));
  const fill = bar.firstChild as HTMLElement;
  fill.style.width = `${Math.max(0, Math.min(100, v))}%`;
  fill.classList.add(v >= 70 ? 'ok' : v >= 35 ? 'warn' : 'bad');
  bar.title = `Health ${v}`;
  return bar;
}

export function ownCharacters(ui: GameUi): Character[] {
  return Object.values(ui.state.characters)
    .filter((c) => c.nationId === ui.state.playerNationId && c.status !== 'dead')
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function renderCharactersTab(el: HTMLElement, ui: GameUi): void {
  const { state, rules } = ui;
  el.replaceChildren();
  const chars = ownCharacters(ui);
  const sel = ui.selectedCharacterId();
  el.append(h('div', 'muted small tab-hint', `${chars.length} characters · click to select and write orders`));
  for (const c of chars) {
    const slots = orderSlots(rules, c);
    const nOrders = characterOrders(state.pendingOrders, c.id).length;
    const army = c.armyId ? state.armies[c.armyId] : undefined;
    const commands = army?.commanderId === c.id;
    const card = h(
      'div',
      `char-card${c.id === sel ? ' selected' : ''}${c.status !== 'active' ? ` status-${c.status}` : ''}`,
      h(
        'div',
        'char-head',
        h('span', 'char-name', c.name),
        c.champion ? h('span', 'badge champion', 'Champion') : null,
        c.status !== 'active' ? h('span', 'badge', c.status) : null,
        h('span', 'spacer'),
        h('span', `order-count${nOrders === 0 ? ' none' : nOrders < slots ? ' partial' : ' full'}`, `${nOrders}/${slots}`),
      ),
      h('div', 'char-line', h('span', 'ranks', rankText(c)), healthBar(c.health), hexLink(hexLabel(c.hex), () => ui.showHex(c.hex, true))),
    );
    if (army) card.append(h('div', 'char-line muted small', `${commands ? 'Commands' : 'With'} ${army.name}`));
    if (c.artifacts.length) card.append(h('div', 'char-line small', '◆ ', c.artifacts.map((a) => state.artifacts[a]?.name ?? a).join(', ')));
    if (c.spells.length) card.append(h('div', 'char-line small muted', '✦ ', c.spells.map((s) => state.spells[s]?.name ?? s).join(', ')));
    card.addEventListener('click', () => ui.selectCharacter(c.id, true));
    el.append(card);
  }
}

// ---------------------------------------------------------------------------

export function renderArmiesTab(el: HTMLElement, ui: GameUi): void {
  const { state, rules } = ui;
  el.replaceChildren();
  const armies = Object.values(state.armies)
    .filter((a) => a.nationId === state.playerNationId)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!armies.length) {
    el.append(h('p', 'muted', 'No armies.'));
    return;
  }
  for (const a of armies) {
    const l = armyLine(state, a, rules);
    const card = h(
      'div',
      'army-card',
      h('div', 'char-head', h('span', 'char-name', a.name), h('span', 'spacer'), hexLink(l.where, () => ui.showHex(a.hex, true))),
      h('div', 'char-line', h('b', '', `${l.total}`), ' troops · ', l.troops),
      h('div', 'char-line small', `Morale ${a.morale} · Food ${a.food}${l.foodTurns !== null ? ` (${l.foodTurns} turns)` : ''}${a.tactic ? ` · ${a.tactic.replace(/_/g, ' ')}` : ''}`),
      h('div', 'char-line small muted', `Commander: ${l.commander}`),
    );
    if (a.navy && (a.navy.warships || a.navy.transports)) card.append(h('div', 'char-line small muted', `Fleet: ${a.navy.warships} warships, ${a.navy.transports} transports`));
    card.addEventListener('click', () => {
      if (state.characters[a.commanderId]) ui.selectCharacter(a.commanderId, false);
      ui.showHex(a.hex, true);
    });
    el.append(card);
  }
}

// ---------------------------------------------------------------------------

export function renderIntelTab(el: HTMLElement, ui: GameUi, filter = ''): void {
  const { state } = ui;
  el.replaceChildren();
  const input = h('input', 'input');
  input.placeholder = 'Filter (name, hex, nation)…';
  input.value = filter;
  const list = h('div', 'intel-list');
  const draw = (): void => {
    list.replaceChildren();
    const q = input.value.trim().toLowerCase();
    const snaps = Object.values(state.intel[state.playerNationId] ?? {})
      .map((s) => ({ s, text: describeSnapshot(state, s) }))
      .filter(({ s, text }) => !q || text.toLowerCase().includes(q) || hexLabel(s.hex).includes(q))
      .sort((a, b) => b.s.turn - a.s.turn || a.s.hex.localeCompare(b.s.hex));
    if (!snaps.length) list.append(h('p', 'muted', q ? 'No matching intel.' : 'No intelligence gathered yet. Scouting orders and spells add entries here.'));
    for (const { s, text } of snaps.slice(0, 300)) {
      list.append(
        h(
          'div',
          'intel-item',
          h('div', 'intel-head', hexLink(hexLabel(s.hex), () => ui.showHex(s.hex, true)), h('span', 'muted small', `turn ${s.turn}${s.source ? ` · ${s.source}` : ''}`)),
          h('div', 'small', text || 'Nothing of note.'),
        ),
      );
    }
  };
  input.addEventListener('input', draw);
  draw();

  // Known foreign nations summary
  const seen = new Map<string, number>();
  for (const s of Object.values(state.intel[state.playerNationId] ?? {})) {
    if (s.pc?.nationId && s.pc.nationId !== state.playerNationId) seen.set(s.pc.nationId, (seen.get(s.pc.nationId) ?? 0) + 1);
  }
  el.append(input, list);
  if (seen.size) {
    const rows = [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([nid, count]) => [nationName(state, nid), String(count)]);
    el.append(h('section', 'info-sec', h('h3', '', 'Known foreign PCs by nation'), table(['Nation', 'PCs'], rows)));
  }
}
