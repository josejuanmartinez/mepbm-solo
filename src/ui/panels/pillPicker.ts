/**
 * Rich pill pickers for order parameters: characters (class ranks, nation, army), population
 * centres (size, owner, loyalty, fortification) and spells (level, proficiency, effects). Each
 * choice is a pill with an in-game tooltip; the list opens under the trigger.
 */
import { spellLevel, spellRank } from '../../engine/arcana';
import { locateChance } from '../../engine/effects';
import { hexLabel } from '../../engine/hex';
import type { Character, GameState, OrderParamSpec, RulesConfig } from '../../engine/types';
import { RANK_KINDS } from '../../engine/types';
import { nationBadge } from '../heraldry';
import { icon, PC_SIZE_ICONS } from '../icons';
import type { Candidate } from '../logic/orders';
import { h } from './dom';
import { artifactKnown } from '../logic/effectText';
import { artifactWhereabouts } from '../logic/startingLore';
import { artifactTip, effectGlyph, spellTip } from './magicCard';
import { characterTip, pcTip } from './placeCard';
import { rankSymbol } from './widgets';

const SIZE_LABEL: Record<string, string> = { camp: 'Camp', village: 'Village', town: 'Town', major_town: 'Major town', city: 'City' };

function shield(state: GameState, id: string | null | undefined): HTMLElement | null {
  const n = id ? state.nations[id] : undefined;
  if (!n) return null;
  const s = nationBadge(n.color, n.id, state.scenarioId);
  s.classList.add('pp-shield');
  return s;
}

export function characterPill(state: GameState, c: Character, viewer: string): HTMLElement {
  const ranks = RANK_KINDS.filter((k) => c.ranks[k] > 0).map((k) => h('span', 'pp-rank', rankSymbol(k), String(c.ranks[k])));
  const army = c.armyId ? state.armies[c.armyId] : undefined;
  const pill = h('span', 'pp-pill', shield(state, c.nationId), h('b', '', c.name), ...ranks,
    army && army.commanderId === c.id ? icon('army', 'sm') : null, h('small', 'pp-hex', hexLabel(c.hex)));
  characterTip(pill, state, c, viewer);
  return pill;
}

function pcPill(state: GameState, id: string): HTMLElement | null {
  const pc = state.pcs[id];
  if (!pc) return null;
  const fort = pc.fortification && pc.fortification !== 'none' ? icon(pc.fortification as never, 'sm') : null;
  const pill = h('span', 'pp-pill', shield(state, pc.nationId), icon(PC_SIZE_ICONS[pc.size], 'sm'), h('b', '', pc.name), fort,
    h('span', 'pp-rank', icon('loyalty', 'sm'), String(pc.loyalty)), h('small', 'pp-hex', hexLabel(pc.hex)));
  pcTip(pill, state, pc.hex, `${pc.name}\n${SIZE_LABEL[pc.size] ?? pc.size}${fort ? ', ' + pc.fortification : ''}${pc.capital ? ', capital' : ''}\nOwner: ${pc.nationId ? state.nations[pc.nationId]?.name ?? '?' : 'none'}\nLoyalty ${pc.loyalty}\nHex ${hexLabel(pc.hex)}`);
  return pill;
}

function spellPill(state: GameState, rules: RulesConfig, caster: Character, id: string): HTMLElement | null {
  const sp = state.spells[id];
  if (!sp) return null;
  const known = caster.spells.includes(id);
  const pill = h('span', 'pp-pill spell', icon('mage', 'sm'), h('b', '', sp.name),
    known ? h('small', '', `Lv${spellLevel(caster, id, rules)} \u00b7 ${spellRank(caster, id)}%`) : h('small', '', sp.difficulty ?? ''));
  spellTip(pill, state, sp, caster, rules);
  return pill;
}

function artifactPill(state: GameState, rules: RulesConfig, caster: Character, id: string): HTMLElement | null {
  const a = state.artifacts[id];
  if (!a) return null;
  // The kind of each power is common lore; its figure shows once we carry or have researched the artifact.
  const known = artifactKnown(state, a, caster.nationId);
  const powers = a.effects.filter((e) => !('amount' in e) || e.amount !== 0)
    .map((e) => h('span', 'pp-rank', icon(effectGlyph(e), 'sm'), known && 'amount' in e ? `+${e.amount}` : ''));
  const lead = state.nations[caster.nationId]?.artifactLeads?.[id];
  const place = a.location.kind === 'character' ? state.characters[a.location.characterId] : undefined;
  const holder = place?.nationId === caster.nationId ? place : undefined;
  const pill = h('span', 'pp-pill artifact', icon('chest', 'sm'), h('b', '', a.name), ...powers,
    holder ? h('small', 'pp-hex', holder.id === caster.id ? 'carried' : holder.name) : lead ? h('small', 'pp-hex', (lead.exact ? '' : '~') + hexLabel(lead.hex)) : null);
  const p = caster.ranks.mage > 0 ? locateChance(caster, a, rules) : null;
  artifactTip(pill, state, a, [{ text: artifactWhereabouts(state, id, caster.nationId) },
    p !== null ? { text: `Chance for ${caster.name} to locate it: ${Math.round(p * 100) / 100}%` } : null]);
  return pill;
}

/** Nation badge, name and where they are as far as we know. */
const foreignPill = (state: GameState, c: Candidate): HTMLElement =>
  h('span', 'pp-pill', shield(state, c.nationId), h('b', '', c.name ?? c.label), c.note ? h('small', 'pp-hex', c.note) : null);

/** Pill for one candidate, or null when the type has no rich form (falls back to the label). */
export function candidatePill(state: GameState, rules: RulesConfig, caster: Character, spec: OrderParamSpec, cand: Candidate): HTMLElement | null {
  if (spec.type === 'characterId') {
    const c = state.characters[cand.value];
    if (c?.nationId !== caster.nationId) {
      const pill = foreignPill(state, cand);
      if (c) characterTip(pill, state, c, caster.nationId);
      return pill;
    }
    return characterPill(state, c, caster.nationId);
  }
  if (spec.type === 'armyId') return foreignPill(state, cand);
  if (spec.type === 'nationId') return h('span', 'pp-pill', shield(state, cand.value), h('b', '', cand.label));
  if (spec.type === 'pcId') return pcPill(state, cand.value);
  if (spec.type === 'spellId') return spellPill(state, rules, caster, cand.value);
  if (spec.type === 'artifactId') return artifactPill(state, rules, caster, cand.value);
  return null;
}

export const PILL_TYPES = new Set(['characterId', 'armyId', 'nationId', 'pcId', 'spellId', 'artifactId']);

/** Tallest the open list gets, and the room kept to the window's edge (CSS px). */
const LIST_HEIGHT = 280, LIST_GAP = 8;
/** Lists longer than this get a finder. */
const FINDER_FROM = 12, LIST_WIDE = 330;

/** A dropdown whose trigger and options are pills. */
export function pillPicker(opts: {
  cands: Candidate[];
  value: string;
  optional: boolean;
  /** Label of the empty choice of an optional parameter (default "none / default"). */
  emptyLabel?: string;
  render: (c: Candidate) => HTMLElement | null;
  onPick: (value: string) => void;
}): HTMLElement {
  const root = h('div', 'pill-picker');
  const trigger = h('button', 'input pp-trigger');
  trigger.type = 'button';
  const list = h('div', 'pp-list');
  list.popover = 'auto';
  const labelFor = (c: Candidate | undefined): HTMLElement => {
    if (!c) return h('span', 'muted', opts.optional ? `\u2014 ${opts.emptyLabel ?? 'none / default'} \u2014` : '\u2014 choose \u2014');
    return opts.render(c) ?? h('span', '', c.label);
  };
  const current = opts.cands.find((c) => c.value === opts.value);
  trigger.append(labelFor(current), h('span', 'pp-caret', '\u25be'));
  // The list is a popover in the top layer, so neither the order card nor the panel can clip it.
  trigger.popoverTargetElement = list;
  const onScroll = (e: Event): void => {
    if (list.isConnected && list.contains(e.target as Node)) return;
    document.removeEventListener('scroll', onScroll, true);
    if (list.matches(':popover-open')) list.hidePopover();
  };
  list.addEventListener('beforetoggle', (e) => {
    document.removeEventListener('scroll', onScroll, true);
    if ((e as ToggleEvent).newState !== 'open') return;
    document.addEventListener('scroll', onScroll, true);
    // Lengths set on the list are scaled by the panel and page zoom it inherits.
    const zoom = (root as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    const r = trigger.getBoundingClientRect();
    const below = (window.innerHeight - r.bottom) / zoom - LIST_GAP, above = r.top / zoom - LIST_GAP;
    const up = below < LIST_HEIGHT && above > below;
    // Long lists open wider than a narrow trigger, so names are not cut; they stay inside the window.
    const width = Math.max(r.width / zoom, opts.cands.length > FINDER_FROM ? Math.min(LIST_WIDE, window.innerWidth / zoom - 2 * LIST_GAP) : 0);
    list.style.left = `${Math.max(LIST_GAP, Math.min(r.left / zoom, window.innerWidth / zoom - LIST_GAP - width))}px`;
    list.style.width = `${width}px`;
    list.style.top = up ? 'auto' : `${r.bottom / zoom + 2}px`;
    list.style.bottom = up ? `${(window.innerHeight - r.top) / zoom + 2}px` : 'auto';
    list.style.maxHeight = `${Math.min(LIST_HEIGHT, up ? above : below)}px`;
  });
  const choose = (v: string): void => {
    list.hidePopover();
    opts.onPick(v);
  };
  if (opts.optional || !current) {
    const none = h('button', 'pp-option', labelFor(undefined));
    none.type = 'button';
    none.onclick = () => choose('');
    list.append(none);
  }
  const rows: { el: HTMLElement; text: string; head?: HTMLElement; pick?: string }[] = [];
  if (opts.cands.length > FINDER_FROM) {
    const find = h('input', 'input pp-find');
    find.type = 'search';
    find.placeholder = 'Find by name or kind\u2026';
    find.setAttribute('aria-label', 'Find in this list');
    const none = h('div', 'pp-none', 'Nothing matches');
    none.hidden = true;
    const hits = (): typeof rows => {
      const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
      return rows.filter((r) => words.every((w) => r.text.includes(w)));
    };
    find.oninput = () => {
      const shown = new Set(hits());
      const heads = new Set([...shown].map((r) => r.head));
      for (const r of rows) {
        r.el.hidden = !shown.has(r);
        if (r.head) r.head.hidden = !heads.has(r.head);
      }
      none.hidden = shown.size > 0;
      list.scrollTop = 0;
    };
    find.onkeydown = (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const first = find.value.trim() ? hits().find((r) => r.pick !== undefined) : undefined;
      if (first) choose(first.pick!);
    };
    list.prepend(find);
    list.append(none);
    list.addEventListener('toggle', (e) => { if ((e as ToggleEvent).newState === 'open') find.focus({ preventScroll: true }); });
  }
  let heading: string | undefined, head: HTMLElement | undefined;
  for (const c of opts.cands) {
    if (c.heading && c.heading !== heading) list.append(head = h('div', 'pp-heading', c.heading));
    heading = c.heading;
    const pill = labelFor(c);
    const row = h('button', 'pp-option' + (c.value === opts.value ? ' current' : '') + (c.unavailable ? ' locked' : ''), pill);
    row.type = 'button';
    if (c.depth) row.style.paddingLeft = 6 + c.depth * 14 + 'px';
    if (c.context) {
      row.disabled = true;
      row.classList.add('known');
      row.title = c.context;
    } else if (c.unavailable) {
      row.disabled = c.value !== opts.value;
      row.title = 'Locked: ' + c.unavailable;
    }
    row.onclick = () => choose(c.value);
    rows.push({ el: row, text: `${c.label} ${c.heading ?? ''} ${pill.textContent}`.toLowerCase(), ...(c.heading && head ? { head } : {}), ...(row.disabled ? {} : { pick: c.value }) });
    list.append(row);
  }
  root.append(trigger, list);
  return root;
}
