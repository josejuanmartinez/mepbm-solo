/** Small retro widgets shared by panels: rank chips, segmented health bar, resource label. */
import { effectiveRank } from '../../engine/effects';
import { RANK_KINDS, TROOP_TYPES, type Army, type Character, type GameState, type RankKind, type ResourceKind, type TroopType } from '../../engine/types';
import { artUrl } from '../art';
import { icon, RESOURCE_ICONS, TROOP_ICONS } from '../icons';
import { h } from './dom';

export const RANK_TITLES: Record<RankKind, string> = { command: 'Command', agent: 'Agent', emissary: 'Emissary', mage: 'Mage' };
export const RESOURCE_LABELS: Record<ResourceKind, string> = { food: 'Food', timber: 'Timber', ore: 'Ore', mounts: 'Mounts', leather: 'Leather', rare: 'Mithril' };

/** The rank emblem used by the character widget (also for order groups and shortcuts, for consistency). */
export function rankSymbol(k: RankKind, cls = 'rank-symbol'): HTMLImageElement {
  const symbol = h('img', cls);
  symbol.alt = RANK_TITLES[k];
  symbol.src = artUrl('ranks', { command: 'commander', agent: 'agent', emissary: 'emmissary', mage: 'mage' }[k]);
  return symbol;
}

/** Non-zero ranks as icon + value chips (or "—"). */
/** Rank chips; with `state`, artifact/spell bonuses show as "base (boosted)" like the result sheets. */
export function rankChips(c: Pick<Character, 'ranks'>, state?: GameState): HTMLElement {
  const el = h('span', 'ranks');
  for (const k of RANK_KINDS) {
    const v = c.ranks[k] ?? 0;
    if (!v) continue;
    const symbol = rankSymbol(k);
    const full = state && 'id' in c ? effectiveRank(state, c as Character, k) : v;
    const chip = h('span', 'rank', symbol, String(v), full !== v ? h('b', 'rank-boost', ` (${full})`) : null);
    chip.title = `${RANK_TITLES[k]} rank ${v}` + (full !== v ? `, ${full} with artifacts and spells` : '');
    el.append(chip);
  }
  if (!el.childNodes.length) el.append('—');
  return el;
}

/** 10-segment health bar. */
export function healthBar(v: number): HTMLElement {
  const lvl = v >= 70 ? 'ok' : v >= 35 ? 'warn' : 'bad';
  const bar = h('span', 'hbar');
  const on = Math.round(Math.max(0, Math.min(100, v)) / 10);
  for (let i = 0; i < 10; i++) bar.append(h('span', `hbar-seg${i < on ? ` on ${lvl}` : ''}`));
  bar.title = `Health ${v}`;
  return h('span', 'hbar-wrap', icon('heart', 'sm', `Health ${v}`), bar);
}

export const TROOP_TITLES: Record<TroopType, string> = { heavyCav: 'Heavy cavalry', lightCav: 'Light cavalry', heavyInf: 'Heavy infantry', lightInf: 'Light infantry', archers: 'Archers', levies: 'Men-at-arms' };

/** Troop stacks as glyph + count chips. */
export function troopChips(a: Pick<Army, 'troops'>): HTMLElement {
  const el = h('span', 'troop-chips');
  for (const t of TROOP_TYPES) {
    const n = a.troops[t]?.count ?? 0;
    if (!n) continue;
    const chip = h('span', 'troop-chip', icon(TROOP_ICONS[t], 'sm'), String(n));
    chip.title = `${TROOP_TITLES[t]}: ${n}`;
    el.append(chip);
  }
  if (!el.childNodes.length) el.append('no troops');
  return el;
}

/** Stealth and challenge as glyph chips. */
export function statChips(c: Pick<Character, 'stealth' | 'challenge'>): HTMLElement {
  const st = h('span', 'stat-chip', icon('stealth', 'sm'), String(c.stealth ?? 0));
  st.title = `Stealth ${c.stealth ?? 0}`;
  const ch = h('span', 'stat-chip', icon('challenge', 'sm'), String(c.challenge ?? 0));
  ch.title = `Challenge ${c.challenge ?? 0}`;
  return h('span', 'stat-chips', st, ch);
}

export function resourceLabel(k: ResourceKind): HTMLElement {
  return h('span', 'res-name', icon(RESOURCE_ICONS[k]), RESOURCE_LABELS[k]);
}
