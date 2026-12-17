/** Side panel describing the selected hex (only what the viewer can see). */
import { EDGE_NAMES, hexLabel } from '../../engine/hex';
import {
  armyTroopCount,
  isArmyVisible,
  isCharacterVisible,
  isPcVisible,
  nationName,
  type HexSet,
} from '../../engine/state';
import type { EdgeFeature, GameState, HexEdge, HexId, NationId } from '../../engine/types';
import { FORT_LABELS, knownPcAt, PC_SIZE_LABELS, TERRAIN_COLORS, TERRAIN_LABELS } from '../map';
import { h, swatch } from './dom';

const FEATURE_LABELS: Record<EdgeFeature, string> = { river: 'River', road: 'Road', bridge: 'Bridge', ford: 'Ford' };

function nationTag(state: GameState, nationId: NationId | null): HTMLElement {
  const color = nationId ? (state.nations[nationId]?.color ?? '#999') : '#9a9a9a';
  return h('span', 'nation-tag', swatch(color), nationName(state, nationId));
}

function row(label: string, value: Node | string): HTMLElement {
  return h('div', 'kv', h('span', 'k', label), h('span', 'v', value));
}

export interface HexInfoOptions {
  state: GameState;
  viewer: NationId;
  visible: HexSet;
  hex: HexId | null;
}

export function renderHexInfo(container: HTMLElement, o: HexInfoOptions): void {
  container.replaceChildren();
  const hex = o.hex ? o.state.hexes[o.hex] : undefined;
  if (!hex) {
    container.append(h('p', 'muted', 'Click a hex on the map to see its details.'));
    return;
  }
  const { state, viewer, visible } = o;
  const seen = visible[hex.id] === true;

  container.append(
    h(
      'div',
      'hex-head',
      h('span', 'hex-label', hexLabel(hex.id)),
      h('span', 'terrain-tag', swatch(TERRAIN_COLORS[hex.terrain]), TERRAIN_LABELS[hex.terrain]),
    ),
  );
  if (hex.label) container.append(h('div', 'hex-region', hex.label));
  if (!seen) container.append(h('div', 'fog-note', 'Not currently observed — showing last known information.'));

  // Edge features
  const edges = (Object.entries(hex.edges) as [string, EdgeFeature[] | undefined][])
    .filter(([, f]) => f && f.length)
    .map(([k, f]) => `${EDGE_NAMES[Number(k) as HexEdge]}: ${(f ?? []).map((x) => FEATURE_LABELS[x]).join(', ')}`);
  if (edges.length || hex.flags.length) {
    const sec = h('section', 'info-sec', h('h3', '', 'Features'));
    for (const e of edges) sec.append(h('div', 'feat', e));
    if (hex.flags.length) sec.append(h('div', 'feat', `Hex: ${hex.flags.map((f) => f.replace('_', ' ')).join(', ')}`));
    container.append(sec);
  }

  // Population centre
  const known = knownPcAt({ state, viewer, visible }, hex);
  if (known) {
    const live = hex.pcId ? state.pcs[hex.pcId] : undefined;
    const own = known.nationId === viewer;
    const sec = h('section', 'info-sec', h('h3', '', 'Population centre'));
    const title = h('div', 'pc-name', known.name);
    if (known.capital) title.append(h('span', 'badge capital', 'Capital'));
    if (known.hidden) title.append(h('span', 'badge', 'Hidden'));
    if (!known.live) title.append(h('span', 'badge', 'Last known'));
    sec.append(title, row('Owner', nationTag(state, known.nationId)), row('Size', PC_SIZE_LABELS[known.size]));
    sec.append(row('Fortification', FORT_LABELS[known.fortification]));
    if (live && known.live && isPcVisible(live, viewer, visible)) {
      if (own || seen) sec.append(row('Loyalty', `${live.loyalty}`));
      if (live.docks !== 'none') sec.append(row('Docks', live.docks === 'port' ? 'Port' : 'Harbor'));
    }
    container.append(sec);
  }

  // Armies
  const armies = Object.values(state.armies).filter((a) => a.hex === hex.id && isArmyVisible(a, viewer, visible));
  if (armies.length) {
    const sec = h('section', 'info-sec', h('h3', '', `Armies (${armies.length})`));
    for (const a of armies) {
      const own = a.nationId === viewer;
      const total = armyTroopCount(a);
      const troops = own ? `${total} troops · morale ${a.morale}` : `~${Math.max(100, Math.round(total / 100) * 100)} troops`;
      const cmd = state.characters[a.commanderId];
      const item = h('div', 'unit', h('div', 'unit-name', a.name), h('div', 'unit-sub', nationTag(state, a.nationId), ` · ${troops}`));
      if (cmd && isCharacterVisible(cmd, viewer, visible)) item.append(h('div', 'unit-sub', `Commander: ${cmd.name}`));
      if (own && a.navy) item.append(h('div', 'unit-sub', `Fleet: ${a.navy.warships} warships, ${a.navy.transports} transports`));
      sec.append(item);
    }
    container.append(sec);
  }

  // Characters
  const chars = Object.values(state.characters).filter((c) => c.hex === hex.id && isCharacterVisible(c, viewer, visible));
  if (chars.length) {
    const sec = h('section', 'info-sec', h('h3', '', `Characters (${chars.length})`));
    for (const c of chars) {
      const own = c.nationId === viewer;
      const item = h('div', 'unit', h('div', 'unit-name', c.name, c.champion ? h('span', 'badge', 'Champion') : null));
      item.append(h('div', 'unit-sub', nationTag(state, c.nationId), c.status !== 'active' ? ` · ${c.status}` : ''));
      if (own) {
        const r = c.ranks;
        item.append(h('div', 'unit-sub ranks', `C ${r.command} · A ${r.agent} · E ${r.emissary} · M ${r.mage} · HP ${c.health}`));
      }
      sec.append(item);
    }
    container.append(sec);
  }

  if (!known && !armies.length && !chars.length) container.append(h('p', 'muted', seen ? 'Nothing of note here.' : 'No information.'));
}
