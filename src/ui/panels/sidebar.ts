import { characterTip, pcTip } from './placeCard';
import { nationBadge } from '../heraldry';
import { ivcLine } from './ivcLine';
import { armyPortrait, portrait, settlement } from './portraits';
/** Left sidebar tabs: Nation, Characters, Armies, Intel. */
import { SCENARIOS } from '../../engine/data';
import { artifactChip, spellChip } from './magicCard';
import { hexLabel } from '../../engine/hex';
import { describeSnapshot } from '../../engine/intel';
import { mapOwner, nationName } from '../../engine/state';
import { RESOURCE_KINDS, type Character } from '../../engine/types';
import { courtScene } from './scenery';
import type { GameUi } from '../context';
import { canAct, ordersSummary } from '../logic/orders';
import {
  ALLIANCE_LABELS,
  allianceText,
  armyLine,
  armySide,
  economyForecast,
  RELATION_LABELS,
  relationRows,
  victoryByAlliance,
} from '../logic/nation';
import { nationRankings } from '../../engine/victory';
import { ivcStatus } from '../../engine/ivc';
import { abilityText } from '../../engine/abilities';
import { offerView, visibleOffers } from './offers';
import { victoryConditionShort, victoryRows } from '../logic/endgame';
import { ALLIANCE_ICON, icon, abilityIcon } from '../icons';
import { FORT_LABELS, PC_SIZE_LABELS } from '../map';
import { h, hexLink } from './dom';
import { healthBar, rankChips, resourceLabel, statChips, troopChips } from './widgets';

const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));
const SOURCE_LABELS: Record<'scout' | 'magic' | 'sight', string> = { scout: 'scouted', magic: 'divined', sight: 'sighted' };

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
  el.append(courtScene(state,id));
  if (state.balancedDarkServants) el.append(h('div','badge','Balanced Dark Servants'));
  el.append(
    h('div', 'nation-title', nationBadge(n.color, n.id, state.scenarioId), h('span', '', n.name), h('span', `badge alliance-${n.committedAlliance ?? n.alliance}`, icon(ALLIANCE_ICON[n.committedAlliance ?? n.alliance], 'sm'), allianceText(n))),
    h(
      'section',
      'info-sec',
      h('h3', '', 'Treasury'),
      kv('Gold', h('span', '', String(n.gold), icon('gold')), 'big'),
      kv('Income (forecast)', `+${f.income}`),
      ...(f.mined ? [kv('\u00a0\u00a0Taxes', `+${f.income - f.mined}`, 'sub'), kv('\u00a0\u00a0Gold mines', `+${f.mined}`, 'sub')] : []),
      kv('Upkeep (forecast)', `−${f.upkeep}`),
      ...Object.entries(f.upkeepParts).filter(([, v]) => v > 0).map(([k, v]) => kv('\u00a0\u00a0' + k[0]!.toUpperCase() + k.slice(1), `−${v}`, 'sub')),
      kv('Net per turn', signed(f.net), f.net < 0 ? 'neg' : 'pos'),
      kv('Tax rate', `${n.taxRate}%  (loyalty ${signed(f.loyaltyDelta)}/turn)`),
      kv('Characters', `${f.characterCount} / ${f.characterLimit}`),
    ),
  );
  const resRows = RESOURCE_KINDS.map((k) => [resourceLabel(k), String(n.resources[k]), signed(f.resourcesIncome[k] ?? 0), String(state.market.prices[k])]);
  el.append(h('section', 'info-sec', h('h3', '', 'Resources'), table(['', 'Stock', 'Prod.', 'Price'], resRows, 'num')));
  if (f.armyFoodNeed > 0) el.append(h('div', 'muted small', `Armies eat ${f.armyFoodNeed} food per turn.`));

  // Population centres
  const pcs = Object.values(state.pcs)
    .filter((p) => p.nationId === id)
    .sort((a, b) => Number(b.capital) - Number(a.capital) || a.name.localeCompare(b.name));
  const named = (p: (typeof pcs)[number]) => { const el = h('span', 'pc-name', p.name); pcTip(el, state, p.hex, p.name); return el; };
  const pcRows = pcs.map((p) => [
    h('span', '', settlement(state,p), named(p), p.capital ? h('span', 'badge capital', 'Cap') : null, p.hidden ? h('span', 'badge', 'Hid') : null),
    hexLink(hexLabel(p.hex), () => ui.showHex(p.hex, true)),
    PC_SIZE_LABELS[p.size],
    p.fortification === 'none' ? '—' : FORT_LABELS[p.fortification],
    String(p.loyalty),
  ]);
  el.append(h('section', 'info-sec', h('h3', '', `Population centres (${pcs.length})`), table(['Name', 'Hex', 'Size', 'Fort', 'Loy'], pcRows)));

  // Relations
  const bundle = SCENARIOS[state.scenario.id];
  if (bundle?.magic) {
    const { reference } = bundle.magic;
    const spells = h('details', 'info-sec', h('summary', '', `Spellbook (${reference.length})`));
    for (const spell of reference) {
      spells.append(h('div', 'intel-item',
        h('b', '', state.spells[spell.id] ? spellChip(state, state.spells[spell.id]!) : spell.name, ` #${spell.id.slice(2)}`),
        h('div', 'small muted', [spell.list, spell.difficulty, spell.target, spell.range].filter(Boolean).join(' \u00b7 ')),
        h('div', 'small', spell.description),
        state.spells[spell.id] ? null : h('span', 'badge', 'Reference only')));
    }
    const relics = h('details', 'info-sec', h('summary', '', `Artifacts (${Object.keys(state.artifacts).length})`));
    for (const a of bundle.artifacts?.artifacts ?? []) {
      relics.append(h('div', 'intel-item', h('b', '', state.artifacts[a.id] ? artifactChip(state, state.artifacts[a.id]!) : a.id),
        h('div', 'small', a.description)));
    }
    el.append(spells, relics);
  }
  const rel = relationRows(state, id).map((r) => [
    h('span', `rel-nation${r.eliminated ? ' eliminated' : ''}`, nationBadge(r.color, r.nationId, state.scenarioId), r.name),
    r.alliance,
    h('span', `rel rel-${r.ours}`, RELATION_LABELS[r.ours] ?? String(r.ours)),
    h('span', `rel rel-${r.theirs}`, RELATION_LABELS[r.theirs] ?? String(r.theirs)),
  ]);
  el.append(h('section', 'info-sec', h('h3', '', 'Relations'), table(['Nation', 'Side', 'Ours', 'Theirs'], rel, 'relations')));

  // Victory points
  const vp = victoryByAlliance(state);
  const standing = nationRankings(state);
  const pos = standing.findIndex((r) => r.nationId === id) + 1;
  const vpRows = victoryRows(state, id, rules).map((r) => [
    r.label,
    r.rank !== undefined ? `#${r.rank}` : '—',
    r.last ? `+${r.last}` : '0',
    String(r.total),
  ]);
  const leader = standing[0];
  el.append(
    h(
      'section',
      'info-sec vp-sec',
      h('h3', '', 'Victory points'),
      kv(n.name, h('span', '', String(n.victoryPoints), icon('crown')), 'big'),
      kv('Standing', pos > 0 ? `${pos} of ${standing.length}${leader && leader.nationId !== id ? ` · leader ${nationName(state, leader.nationId)} (${leader.victoryPoints})` : ''}` : '—'),
      table(['Category', 'Rank', 'Last turn', 'Total'], vpRows, 'num vp-table'),
      h('div', 'muted small', `Recalculated every turn: in every area the nations are ranked; 1st earns ${rules.victory.rankPoints[0]}, 2nd ${rules.victory.rankPoints[1]}, 3rd ${rules.victory.rankPoints[2]} VP, down to ${rules.victory.rankPoints[rules.victory.rankPoints.length - 1]}.`),
      kv(`${ALLIANCE_LABELS.free} alliance`, String(vp.free)),
      kv(`${ALLIANCE_LABELS.dark} alliance`, String(vp.dark)),
      kv(`${ALLIANCE_LABELS.neutral} (uncommitted)`, String(vp.neutral)),
    ),
  );
  if (n.abilities?.length) {
    el.append(h('details', 'info-sec', h('summary', '', `Nation abilities (${n.abilities.length})`), h('ul', 'ability-list glyph-list', ...n.abilities.map((a) => h('li', '', icon(abilityIcon(a)), h('span', '', abilityText(a, state.scenarioId)))))));
  }
  const offers = visibleOffers(state);
  if (offers.length) {
    el.append(h('section', 'info-sec', h('h3', '', `Allegiance offers (${offers.length})`), ...offers.map((o) => offerView(state, o, rules, () => ui.setPendingOrders(ui.state.pendingOrders)))));
  }
  el.append(...victoryObjectives(ui));
}

export function victoryObjectives(ui: GameUi): HTMLElement[] {
  const { state, rules } = ui;
  const id = state.playerNationId;
  const n = state.nations[id]!;
  const sections: HTMLElement[] = [];
  const goals = (n.goals ?? []).map((g, i) => {
    const done = n.goalsDone?.includes(i);
    const text =
      g.kind === 'hold_pcs'
        ? `Hold ${g.pcIds.map((p) => state.pcs[p]?.name ?? p).join(', ')}${g.perTurn ? ' (every turn)' : ''}`
        : g.kind === 'eliminate_nation'
          ? `Eliminate ${nationName(state, g.nationId)}`
          : `Hold ${g.count} population centres`;
    return h('li', done ? 'done' : '', icon(done ? 'check' : g.kind === 'eliminate_nation' ? 'skull' : 'castle'), h('span', '', `${text}: ${g.points} VP`));
  });
  const ivcs = n.ivcs ?? [];
  if (ivcs.length) {
    const statuses = ivcs.map((c) => ({ c, s: ivcStatus(state, id, c) }));
    const metCount = statuses.filter((x) => x.s.met).length;
    const pts = rules.victory.individual.points;
    const scored = n.vp?.total.ivc;
    sections.push(
      h(
        'section',
        'info-sec ivc-sec',
        h('h3', '', 'Individual victory conditions'),
        kv('Currently met', h('span', '', `${metCount} / ${ivcs.length}`, ' | ', h('b', '', `${scored ?? metCount * pts} VP`), scored === undefined ? ' at game end' : ' scored'), 'big'),
        h(
          'ul',
          'ivc-list',
          ...statuses.map(({ c, s }) =>
            h('li', `ivc ${s.met ? 'met' : 'unmet'}`, h('span', 'ivc-mark', s.met ? icon('check') : ''), h('span', 'ivc-text', ivcLine(state, id, c)), h('span', 'ivc-progress', s.progress), h('span', 'ivc-pts', `${pts} VP`)),
          ),
        ),
        h('div', 'muted small', `Each condition still met when the war ends adds ${pts} VP. They are not counted in the running total until then.`),
      ),
    );
  }
  sections.push(
    h(
      'section',
      'info-sec',
      h('h3', '', 'How the war is won'),
      h('ul', 'cond-list glyph-list', ...victoryConditionShort(state).map((c) => {
        const li = h('li', '', icon(c.glyph), h('span', '', c.text));
        if (c.detail) li.title = c.detail;
        return li;
      })),
      goals.length ? h('div', 'small', h('b', '', 'Our goals')) : null,
      goals.length ? h('ul', 'cond-list glyph-list', ...goals) : null,
    ),
  );
  return sections;
}

// ---------------------------------------------------------------------------

export function ownCharacters(ui: GameUi): Character[] {
  return Object.values(ui.state.characters)
    .filter((c) => c.nationId === ui.state.playerNationId && c.status !== 'dead')
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function renderCharactersTab(el: HTMLElement, ui: GameUi): void {
  const { state, rules } = ui;
  el.replaceChildren();
  const rows = ordersSummary(state, ui.registry, rules);
  const sel = ui.selectedCharacterId();
  el.append(h('div', 'muted small tab-hint', 'Tab or arrows to cycle characters'));
  for (const { character: c, orders, slots } of rows) {
    const nOrders = orders.length;
    const invalid = orders.some(o => o.errors.length);
    const status = invalid ? 'invalid' : nOrders === 0 ? 'none' : nOrders < slots ? 'partial' : 'full';
    const counter = h('span', 'order-count ' + status, icon(status === 'full' ? 'check' : 'quill', 'sm'), (invalid ? '! ' : '') + nOrders + '/' + slots);
    counter.title = orders.flatMap(o => o.errors).join('\n') || (status === 'full' ? 'All orders set' : (slots - nOrders) + ' open');
    const army = c.armyId ? state.armies[c.armyId] : undefined;
    const commands = army?.commanderId === c.id;
    const name = h('span', 'char-name', c.name);
    characterTip(name, state, c);
    const card = h(
      'div',
      `char-card${c.id === sel ? ' selected' : ''}${c.status !== 'active' ? ` status-${c.status}` : ''}`,
      portrait(c, state.scenarioId, false,state.playerNationId),
      h(
        'div',
        'char-head',
        name,
        c.champion ? h('span', 'badge champion', 'Champion') : null,
        c.status !== 'active' ? h('span', 'badge', c.status) : null,
        h('span', 'spacer'),
        canAct(c) ? counter : null,
      ),
      h('div', 'char-line', rankChips(c, ui.state), statChips(c), h('span', 'spacer'), hexLink(hexLabel(c.hex), () => ui.showHex(c.hex, true))),
    );
    card.style.setProperty('--nation-color', state.nations[c.nationId]?.color ?? '#999');
    if (army) card.append(h('div', 'char-line muted small', icon(ALLIANCE_ICON[armySide(state, army.nationId)], 'sm'), `${commands ? 'Commands' : 'With'} ${army.name}`));
    if (c.artifacts.length) card.append(h('div', 'char-line small', icon('rare', 'sm'), h('span', 'oe-spells', ...c.artifacts.map((a) => (state.artifacts[a] ? artifactChip(state, state.artifacts[a]) : a)))));
    if (c.spells.length) card.append(h('div', 'char-line small muted', icon('mage', 'sm'), h('span', 'oe-spells', ...c.spells.map((s) => (state.spells[s] ? spellChip(state, state.spells[s], c, ui.rules) : s)))));
    card.append(healthBar(c.health));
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
  const visible = ui.visible();
  for (const a of armies) {
    const l = armyLine(state, a, rules);
    const card = h(
      'div',
      'army-card',
      armyPortrait(state, a, visible),
      h('div', 'char-head', icon(ALLIANCE_ICON[armySide(state, a.nationId)]), h('span', 'char-name', a.name), h('span', 'spacer'), hexLink(l.where, () => ui.showHex(a.hex, true))),
      h('div', 'char-line', icon('army', 'sm'), h('b', '', `${l.total}`), ' troops · ', troopChips(a)),
      h('div', 'char-line small', `Morale ${a.morale} · `, icon('food', 'sm'), `${a.food}${l.foodTurns !== null ? ` (${l.foodTurns} turns)` : ''}${a.tactic ? ` · ${a.tactic.replace(/_/g, ' ')}` : ''}`),
      h('div', 'char-line small muted', icon('command', 'sm'), `Commander: ${l.commander}`),
    );
    card.style.setProperty('--nation-color', state.nations[a.nationId]?.color ?? '#999');
    if (a.dragon) card.append(h('div', 'char-line', icon('burningEye', 'sm'), a.dragon.name + ' through turn ' + a.dragon.throughTurn));
    if (a.navy && (a.navy.warships || a.navy.transports)) card.append(h('div', 'char-line small muted', `Fleet: ${a.navy.warships} warships, ${a.navy.transports} transports`));
    card.addEventListener('click', () => {
      if (state.characters[a.commanderId]) ui.selectCharacter(a.commanderId, true);
      else ui.showHex(a.hex, true);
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
    if (!snaps.length) list.append(h('p', 'muted', q ? 'No matching intel.' : 'No intelligence gathered yet. Foreign units and towns your nation sees at the end of each turn, scouting orders and spells add entries here.'));
    for (const { s, text } of snaps.slice(0, 300)) {
      list.append(
        h(
          'div',
          'intel-item',
          h('div', 'intel-head', hexLink(hexLabel(s.hex), () => ui.showHex(s.hex, true)), h('span', 'muted small', `${SOURCE_LABELS[s.source ?? 'scout']} turn ${s.turn}${s.turn < state.turn - 1 ? ` (${state.turn - 1 - s.turn} turns ago)` : ''}`)),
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
    if (s.pc?.nationId && mapOwner(state, s.pc) && s.pc.nationId !== state.playerNationId) seen.set(s.pc.nationId, (seen.get(s.pc.nationId) ?? 0) + 1);
  }
  el.append(input, list);
  if (seen.size) {
    const rows = [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([nid, count]) => [nationName(state, nid), String(count)]);
    el.append(h('section', 'info-sec', h('h3', '', 'Known foreign PCs by nation'), table(['Nation', 'PCs'], rows)));
  }
}
