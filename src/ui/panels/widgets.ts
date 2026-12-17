/** Small retro widgets shared by panels: rank chips, segmented health bar, resource label. */
import { RANK_KINDS, type Character, type RankKind, type ResourceKind } from '../../engine/types';
import { icon, RANK_ICONS, RESOURCE_ICONS } from '../icons';
import { h } from './dom';

export const RANK_TITLES: Record<RankKind, string> = { command: 'Command', agent: 'Agent', emissary: 'Emissary', mage: 'Mage' };
export const RESOURCE_LABELS: Record<ResourceKind, string> = { food: 'Food', timber: 'Timber', ore: 'Ore', mounts: 'Mounts', leather: 'Leather', rare: 'Rare metal' };

/** Non-zero ranks as icon + value chips (or "—"). */
export function rankChips(c: Pick<Character, 'ranks'>): HTMLElement {
  const el = h('span', 'ranks');
  for (const k of RANK_KINDS) {
    const v = c.ranks[k] ?? 0;
    if (!v) continue;
    const chip = h('span', 'rank', icon(RANK_ICONS[k]), String(v));
    chip.title = `${RANK_TITLES[k]} rank ${v}`;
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
  return bar;
}

export function resourceLabel(k: ResourceKind): HTMLElement {
  return h('span', 'res-name', icon(RESOURCE_ICONS[k]), RESOURCE_LABELS[k]);
}
